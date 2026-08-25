import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  generateTextWithProvider,
  type FetchLike,
} from "../agent/providers/llm";
import type { LlmRuntimeConfig } from "../config/runtimeConfig";
import {
  articleBriefSchema,
  articleFigureSchema,
  articleMetaSchema,
  type ArticleBrief,
  type ArticleFigure,
  type ArticleMeta,
} from "../schemas/article";

const clip = (text: string, max: number): string => {
  const chars = [...text.trim()];
  return chars.length <= max ? chars.join("") : chars.slice(0, max).join("");
};

const llmPayloadSchema = z.object({
  title: z.string().trim().min(1),
  digest: z.string().trim().min(1),
  author: z.string().trim().min(1).optional(),
  markdown: z.string().trim().min(1),
  cover: articleFigureSchema.optional(),
  figures: z.array(articleFigureSchema).optional(),
});

const SYSTEM_PROMPT = `你是公众号图文编辑。只根据给定事实写文章，禁止编造数字、机构、日期或结论。不确定就写「待核实」。
封面和配图提示词只描述画面，禁止要求画面里出现汉字或英文。
只输出 JSON：{"title":"...","digest":"...","author":"...","markdown":"...","cover":{"slot":"cover","alt":"...","source":"dreamina","prompt":"...","ratio":"16:9"},"figures":[{"slot":"fig-1","alt":"...","source":"dreamina","prompt":"...","ratio":"16:9"}]}
markdown 用 # / ##、段落、列表、引用、**加粗**，配图写成 ![说明](slot:cover) 或 ![说明](slot:fig-1)。`;

const parseJsonObject = (text: string): unknown => {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = (fenced?.[1] ?? text).trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("Article compose did not return JSON.");
  }
  return JSON.parse(raw.slice(start, end + 1)) as unknown;
};

const completeFigure = (
  figure: Partial<ArticleFigure> & { alt: string },
  input: { slot: string; source: ArticleFigure["source"]; topic: string },
): ArticleFigure => {
  const source = figure.source ?? input.source;
  const prompt =
    figure.prompt?.trim() ||
    (source === "dreamina"
      ? `无字场景静帧，主题：${input.topic}。禁止任何汉字、英文、数字、水印。`
      : undefined);
  return articleFigureSchema.parse({
    slot: figure.slot ?? input.slot,
    alt: figure.alt,
    source,
    path: figure.path,
    prompt,
    ratio: figure.ratio ?? (input.slot === "cover" ? "16:9" : "3:4"),
  });
};

export const buildDeterministicArticle = (
  briefInput: z.input<typeof articleBriefSchema>,
  defaultAuthor: string,
): { markdown: string; meta: ArticleMeta } => {
  const brief = articleBriefSchema.parse(briefInput);
  const source = brief.image_mode;
  const cover = completeFigure(
    {
      alt: brief.cover?.alt ?? brief.topic,
      source: brief.cover?.source ?? source,
      path: brief.cover?.path,
      prompt: brief.cover?.prompt,
      ratio: brief.cover?.ratio ?? "16:9",
      slot: brief.cover?.slot ?? "cover",
    },
    { slot: "cover", source, topic: brief.topic },
  );
  const figures = brief.figures.map((figure, index) =>
    completeFigure(
      {
        alt: figure.alt,
        source: figure.source ?? source,
        path: figure.path,
        prompt: figure.prompt,
        ratio: figure.ratio ?? "16:9",
        slot: figure.slot ?? `fig-${String(index + 1).padStart(2, "0")}`,
      },
      {
        slot: figure.slot ?? `fig-${String(index + 1).padStart(2, "0")}`,
        source,
        topic: brief.topic,
      },
    ),
  );
  const questions: string[] = [];
  if (cover.source === "user" && !cover.path) {
    questions.push("待核实：请提供封面图本地路径。");
  }
  for (const figure of figures) {
    if (figure.source === "user" && !figure.path) {
      questions.push(`待核实：请提供配图 ${figure.slot} 的本地路径。`);
    }
  }
  const body = brief.facts.map((fact) => fact.trim()).join("\n\n");
  const imageLines = [
    `![${cover.alt}](slot:${cover.slot})`,
    ...figures.map((figure) => `![${figure.alt}](slot:${figure.slot})`),
  ].join("\n\n");
  const audience = brief.audience ? `\n\n（面向：${brief.audience}）` : "";
  const markdown = `# ${brief.topic}\n\n${body}${audience}\n\n${imageLines}\n`;
  const meta = articleMetaSchema.parse({
    title: clip(brief.topic, 64),
    digest: clip(brief.facts[0] ?? brief.topic, 120),
    author: brief.author?.trim() || defaultAuthor,
    cover,
    figures,
    questions,
  });
  return { markdown, meta };
};

export const composeArticle = async (input: {
  brief: ArticleBrief;
  outDir: string;
  llm: LlmRuntimeConfig;
  defaultAuthor?: string;
  request?: FetchLike;
}): Promise<{ markdownPath: string; metaPath: string; meta: ArticleMeta }> => {
  const parsedBrief = articleBriefSchema.parse(input.brief);
  const defaultAuthor = input.defaultAuthor?.trim() || "编辑";
  const deterministic = () =>
    JSON.stringify({
      ...buildDeterministicArticle(parsedBrief, defaultAuthor).meta,
      markdown: buildDeterministicArticle(parsedBrief, defaultAuthor).markdown,
    });

  let markdown: string;
  let meta: ArticleMeta;

  if (input.llm.provider === "deterministic") {
    const built = buildDeterministicArticle(parsedBrief, defaultAuthor);
    markdown = built.markdown;
    meta = built.meta;
  } else {
    const result = await generateTextWithProvider({
      config: { ...input.llm, fallbackToDeterministic: false },
      deterministicText: deterministic,
      request: input.request,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: JSON.stringify({
            topic: parsedBrief.topic,
            audience: parsedBrief.audience,
            facts: parsedBrief.facts,
            author: parsedBrief.author ?? defaultAuthor,
            image_mode: parsedBrief.image_mode,
            cover: parsedBrief.cover,
            figures: parsedBrief.figures,
          }),
        },
      ],
    });
    const payload = llmPayloadSchema.parse(parseJsonObject(result.text));
    const source = parsedBrief.image_mode;
    const cover = completeFigure(
      payload.cover ?? {
        alt: parsedBrief.cover?.alt ?? parsedBrief.topic,
        source,
        path: parsedBrief.cover?.path,
        prompt: parsedBrief.cover?.prompt,
        slot: "cover",
        ratio: "16:9",
      },
      { slot: "cover", source, topic: parsedBrief.topic },
    );
    const figures = (payload.figures ?? parsedBrief.figures ?? []).map((figure, index) =>
      completeFigure(
        {
          ...figure,
          alt: figure.alt,
        },
        {
          slot: figure.slot ?? `fig-${String(index + 1).padStart(2, "0")}`,
          source: figure.source ?? source,
          topic: parsedBrief.topic,
        },
      ),
    );
    markdown = payload.markdown;
    meta = articleMetaSchema.parse({
      title: clip(payload.title, 64),
      digest: clip(payload.digest, 120),
      author: payload.author?.trim() || parsedBrief.author?.trim() || defaultAuthor,
      cover,
      figures,
      questions: [],
    });
  }

  mkdirSync(input.outDir, { recursive: true });
  const markdownPath = path.join(input.outDir, "article.md");
  const metaPath = path.join(input.outDir, "article.json");
  writeFileSync(markdownPath, markdown, "utf8");
  writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`, "utf8");
  return { markdownPath, metaPath, meta };
};
