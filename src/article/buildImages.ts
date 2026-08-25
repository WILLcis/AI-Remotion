import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  dreaminaQueryResult,
  dreaminaText2Image,
  parseDreaminaSubmitId,
} from "../media/dreaminaCli";
import { latestImage } from "../hotspot/cover";
import { isDreaminaTnsFailure } from "../hotspot/generateClip";
import { DREAMINA_COVER_NO_TEXT_REQUIREMENT } from "../hotspot/dreaminaStyle";
import { articleMetaSchema, type ArticleFigure, type ArticleMeta } from "../schemas/article";
import { markdownToWeixinHtml } from "./weixinHtml";

const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg"]);

const waitForImage = async (input: {
  downloadDir: string;
  submitId: string;
  queryResult: typeof dreaminaQueryResult;
}): Promise<string | undefined> => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await input.queryResult({
      submitId: input.submitId,
      downloadDir: input.downloadDir,
    });
    const found = latestImage(input.downloadDir);
    if (found) {
      return found;
    }
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
  return undefined;
};

const copyIntoImages = (sourcePath: string, destPath: string): string => {
  if (!existsSync(sourcePath)) {
    throw new Error(`Article image not found: ${sourcePath}`);
  }
  const ext = path.extname(sourcePath).toLowerCase();
  if (!IMAGE_EXT.has(ext)) {
    throw new Error(`Article images must be png or jpg: ${sourcePath}`);
  }
  mkdirSync(path.dirname(destPath), { recursive: true });
  copyFileSync(sourcePath, destPath);
  return destPath;
};

const figurePrompt = (figure: ArticleFigure): string =>
  `${figure.prompt?.trim() ?? ""} ${DREAMINA_COVER_NO_TEXT_REQUIREMENT}`.trim();

export const buildArticleImages = async (input: {
  articleDir: string;
  approvePaid: boolean;
  text2image?: typeof dreaminaText2Image;
  queryResult?: typeof dreaminaQueryResult;
  parseSubmitId?: typeof parseDreaminaSubmitId;
}): Promise<{ meta: ArticleMeta; htmlPath: string; questions: string[] }> => {
  const articleDir = input.articleDir;
  const metaPath = path.join(articleDir, "article.json");
  const markdownPath = path.join(articleDir, "article.md");
  if (!existsSync(metaPath) || !existsSync(markdownPath)) {
    throw new Error(`article.md and article.json are required in ${articleDir}`);
  }
  const meta = articleMetaSchema.parse(JSON.parse(readFileSync(metaPath, "utf8")));
  const markdown = readFileSync(markdownPath, "utf8");
  const imagesDir = path.join(articleDir, "images");
  mkdirSync(imagesDir, { recursive: true });
  const text2image = input.text2image ?? dreaminaText2Image;
  const queryResult = input.queryResult ?? dreaminaQueryResult;
  const parseSubmitId = input.parseSubmitId ?? parseDreaminaSubmitId;
  const questions = [...meta.questions];

  const resolveOne = async (figure: ArticleFigure): Promise<ArticleFigure> => {
    if (figure.source === "user") {
      if (!figure.path) {
        questions.push(`待核实：配图 ${figure.slot} 缺少本地路径。`);
        return figure;
      }
      const resolved = path.isAbsolute(figure.path)
        ? figure.path
        : path.resolve(articleDir, figure.path);
      const dest = path.join(
        imagesDir,
        `${figure.slot}${path.extname(resolved).toLowerCase() || ".png"}`,
      );
      try {
        const copied = copyIntoImages(resolved, dest);
        return { ...figure, path: copied };
      } catch (error) {
        questions.push(
          `待核实：配图 ${figure.slot} 复制失败（${error instanceof Error ? error.message : String(error)}）。`,
        );
        return figure;
      }
    }

    if (!input.approvePaid) {
      throw new Error(
        "Dreamina article images are a paid cloud call. Pass --i-approve-paid only after the user asked for 即梦配图.",
      );
    }
    const downloadDir = path.join(imagesDir, `.dreamina-${figure.slot}`);
    mkdirSync(downloadDir, { recursive: true });
    try {
      const result = await text2image({
        approvePaid: true,
        downloadDir,
        prompt: figurePrompt(figure),
        ratio: figure.ratio ?? (figure.slot === "cover" ? "16:9" : "3:4"),
        resolutionType: "2k",
        pollSeconds: 0,
      });
      if (isDreaminaTnsFailure(result.stdout, result.stderr)) {
        questions.push(`配图 ${figure.slot} 即梦失败（审核未通过）。`);
        return figure;
      }
      const submitId = parseSubmitId(`${result.stdout}\n${result.stderr}`);
      if (!submitId) {
        questions.push(`配图 ${figure.slot} 即梦失败（无 submit_id）。`);
        return figure;
      }
      const found = await waitForImage({ downloadDir, submitId, queryResult });
      if (!found) {
        questions.push(`配图 ${figure.slot} 即梦失败（未下载到图片）。`);
        return figure;
      }
      const copied = copyIntoImages(
        found,
        path.join(imagesDir, `${figure.slot}${path.extname(found).toLowerCase() || ".png"}`),
      );
      return { ...figure, path: copied };
    } catch (error) {
      questions.push(
        `配图 ${figure.slot} 即梦失败（${error instanceof Error ? error.message : String(error)}）。`,
      );
      return figure;
    }
  };

  const cover = await resolveOne(meta.cover);
  const figures: ArticleFigure[] = [];
  for (const figure of meta.figures) {
    figures.push(await resolveOne(figure));
  }

  const next = articleMetaSchema.parse({
    ...meta,
    cover,
    figures,
    questions,
  });
  writeFileSync(metaPath, `${JSON.stringify(next, null, 2)}\n`, "utf8");

  const bySlot = new Map<string, string>();
  if (next.cover.path) {
    bySlot.set(`slot:${next.cover.slot}`, next.cover.path);
    bySlot.set(next.cover.slot, next.cover.path);
  }
  for (const figure of next.figures) {
    if (figure.path) {
      bySlot.set(`slot:${figure.slot}`, figure.path);
      bySlot.set(figure.slot, figure.path);
    }
  }
  const html = markdownToWeixinHtml(markdown, (src) => bySlot.get(src) ?? src);
  const weixinDir = path.join(articleDir, "weixin");
  mkdirSync(weixinDir, { recursive: true });
  const htmlPath = path.join(weixinDir, "content.html");
  writeFileSync(htmlPath, html, "utf8");
  return { meta: next, htmlPath, questions };
};
