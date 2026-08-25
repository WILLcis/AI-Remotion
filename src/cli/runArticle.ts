import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { flags, FLAGS, type FlagKey } from "../../flags/feature-flags";
import { loadRuntimeConfig } from "../config/runtimeConfig";
import { composeArticle } from "../article/compose";
import { buildArticleImages } from "../article/buildImages";
import { runArticleDraft } from "../article/draft";
import { articleBriefSchema } from "../schemas/article";

const usage = `Usage:
  npm run article -- compose --brief <yaml> --out <dir>
  npm run article -- build --dir <dir> [--i-approve-paid]
  npm run article -- draft --dir <dir> --i-approve-draft

compose: write article.md + article.json from a brief (LLM if configured, else deterministic from facts).
build: copy user images or generate Dreamina stills (no on-image text), write weixin/content.html.
draft: official Weixin MP draft/add only. Does not freepublish. Needs FLAG_article + FLAG_article_weixin_mp and current-session --i-approve-draft.
「用即梦配图」is paid-image consent only, not draft consent.
`;

const getFlagValue = (args: string[], name: string): string | undefined => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

const main = async (): Promise<void> => {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes("-h") || args.includes("--help")) {
    console.log(usage.trim());
    return;
  }

  const command = args[0];
  const cwd = process.cwd();
  const isEnabled = (key: FlagKey) =>
    flags.isEnabled(key, { isTeamMember: true });

  if (!(await isEnabled(FLAGS.ARTICLE))) {
    throw new Error(
      'Article pipeline is disabled. Set FLAG_article=\'{"enabled":true}\' after explicit approval.',
    );
  }

  if (command === "compose") {
    const briefPath = getFlagValue(args, "--brief");
    const outDir = getFlagValue(args, "--out");
    if (!briefPath || !outDir) {
      throw new Error(usage);
    }
    const brief = articleBriefSchema.parse(
      parseYaml(readFileSync(path.resolve(briefPath), "utf8")),
    );
    const runtime = loadRuntimeConfig();
    const composed = await composeArticle({
      brief,
      outDir: path.resolve(outDir),
      llm: runtime.llm,
      defaultAuthor: process.env.AI_REMOTION_WEIXIN_MP_AUTHOR,
    });
    console.log(JSON.stringify({ ok: true, command: "compose", ...composed }, null, 2));
    return;
  }

  if (command === "build") {
    const dir = getFlagValue(args, "--dir");
    if (!dir) {
      throw new Error(usage);
    }
    const articleDir = path.resolve(dir);
    if (!existsSync(path.join(articleDir, "article.json"))) {
      throw new Error(`article.json not found in ${articleDir}`);
    }
    const needsDreamina = JSON.stringify(
      JSON.parse(readFileSync(path.join(articleDir, "article.json"), "utf8")),
    ).includes('"dreamina"');
    if (needsDreamina && !args.includes("--i-approve-paid")) {
      throw new Error(
        "Refusing Dreamina article images without --i-approve-paid (user asked 即梦配图 this session).",
      );
    }
    if (needsDreamina && !(await isEnabled(FLAGS.DREAMINA_MEDIA))) {
      throw new Error(
        'Dreamina article images need FLAG_dreamina_media=\'{"enabled":true}\'.',
      );
    }
    const built = await buildArticleImages({
      articleDir,
      approvePaid: args.includes("--i-approve-paid"),
    });
    console.log(
      JSON.stringify(
        {
          ok: true,
          command: "build",
          html_path: built.htmlPath,
          questions: built.questions,
          cover: built.meta.cover.path,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (command === "draft") {
    const dir = getFlagValue(args, "--dir");
    if (!dir) {
      throw new Error(usage);
    }
    const result = await runArticleDraft({
      articleDir: path.resolve(dir),
      approveDraft: args.includes("--i-approve-draft"),
      isEnabled,
      credentials: {
        appId: process.env.AI_REMOTION_WEIXIN_MP_APP_ID?.trim() ?? "",
        appSecret: process.env.AI_REMOTION_WEIXIN_MP_APP_SECRET?.trim() ?? "",
      },
      auditPath: path.resolve(
        getFlagValue(args, "--audit") ?? path.join(cwd, "state/article/audit.jsonl"),
      ),
    });
    console.log(JSON.stringify(result, null, 2));
    if (result.status === "blocked" || result.status === "failed") {
      process.exitCode = 1;
    }
    return;
  }

  throw new Error(usage);
};

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
