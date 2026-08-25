import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { FlagKey } from "../../flags/feature-flags";
import { FLAGS } from "../../flags/feature-flags";
import {
  articleDraftResultSchema,
  articleMetaSchema,
  type ArticleDraftResult,
} from "../schemas/article";
import { writeArticleAudit } from "./audit";
import { markdownToWeixinHtml } from "./weixinHtml";
import {
  addWeixinDraft,
  addWeixinThumbMaterial,
  createFetchWeixinMpClient,
  getWeixinAccessToken,
  uploadWeixinArticleImage,
  type WeixinMpClient,
  type WeixinMpCredentials,
} from "./weixinMp";

export type ArticleFlagCheck = (key: FlagKey) => Promise<boolean>;

const blocked = (
  articleDir: string,
  title: string,
  code: string,
  message: string,
): ArticleDraftResult =>
  articleDraftResultSchema.parse({
    status: "blocked",
    media_id: null,
    title,
    article_dir: articleDir,
    error_code: code,
    message,
  });

export const runArticleDraft = async (input: {
  articleDir: string;
  approveDraft: boolean;
  isEnabled: ArticleFlagCheck;
  credentials: WeixinMpCredentials;
  client?: WeixinMpClient;
  auditPath: string;
}): Promise<ArticleDraftResult> => {
  const articleDir = path.resolve(input.articleDir);
  const metaPath = path.join(articleDir, "article.json");
  const markdownPath = path.join(articleDir, "article.md");
  const titleFallback = existsSync(metaPath)
    ? String((JSON.parse(readFileSync(metaPath, "utf8")) as { title?: string }).title ?? "untitled")
    : "untitled";

  if (!(await input.isEnabled(FLAGS.ARTICLE))) {
    const result = blocked(
      articleDir,
      titleFallback,
      "flag_article",
      'Article pipeline is disabled. Set FLAG_article=\'{"enabled":true}\' after explicit approval.',
    );
    writeArticleAudit(result, input.auditPath);
    return result;
  }
  if (!(await input.isEnabled(FLAGS.ARTICLE_WEIXIN_MP))) {
    const result = blocked(
      articleDir,
      titleFallback,
      "flag_article_weixin_mp",
      'Weixin MP drafts are disabled. Set FLAG_article_weixin_mp=\'{"enabled":true}\' after explicit approval.',
    );
    writeArticleAudit(result, input.auditPath);
    return result;
  }
  if (!input.approveDraft) {
    throw new Error(
      "Refusing to write a Weixin MP draft without --i-approve-draft (current-session human approval).",
    );
  }
  if (!input.credentials.appId || !input.credentials.appSecret) {
    const result = blocked(
      articleDir,
      titleFallback,
      "missing_credentials",
      "Weixin MP AppID and AppSecret are required in the local env file.",
    );
    writeArticleAudit(result, input.auditPath);
    return result;
  }
  if (!existsSync(metaPath) || !existsSync(markdownPath)) {
    const result = blocked(
      articleDir,
      titleFallback,
      "missing_article",
      "article.md and article.json are required before draft/add.",
    );
    writeArticleAudit(result, input.auditPath);
    return result;
  }

  const meta = articleMetaSchema.parse(JSON.parse(readFileSync(metaPath, "utf8")));
  if (!meta.cover.path || !existsSync(meta.cover.path)) {
    const result = blocked(
      articleDir,
      meta.title,
      "missing_cover",
      "Cover image is missing. Run article build first.",
    );
    writeArticleAudit(result, input.auditPath);
    return result;
  }

  const client = input.client ?? createFetchWeixinMpClient();
  try {
    const accessToken = await getWeixinAccessToken(input.credentials, client);
    const thumbMediaId = await addWeixinThumbMaterial({
      accessToken,
      filePath: meta.cover.path,
      client,
    });
    const urlBySlot = new Map<string, string>();
    urlBySlot.set(`slot:${meta.cover.slot}`, await uploadWeixinArticleImage({
      accessToken,
      filePath: meta.cover.path,
      client,
    }));
    for (const figure of meta.figures) {
      if (!figure.path || !existsSync(figure.path)) {
        continue;
      }
      const url = await uploadWeixinArticleImage({
        accessToken,
        filePath: figure.path,
        client,
      });
      urlBySlot.set(`slot:${figure.slot}`, url);
      urlBySlot.set(figure.slot, url);
    }
    const markdown = readFileSync(markdownPath, "utf8");
    const content = markdownToWeixinHtml(
      markdown,
      (src) => urlBySlot.get(src) ?? src,
    );
    const mediaId = await addWeixinDraft({
      accessToken,
      client,
      article: {
        title: meta.title,
        author: meta.author,
        digest: meta.digest,
        content,
        thumbMediaId,
      },
    });
    const weixinDir = path.join(articleDir, "weixin");
    mkdirSync(weixinDir, { recursive: true });
    writeFileSync(path.join(weixinDir, "content.html"), content, "utf8");
    writeFileSync(
      path.join(weixinDir, "draft.json"),
      `${JSON.stringify({ media_id: mediaId, title: meta.title }, null, 2)}\n`,
      "utf8",
    );
    const result = articleDraftResultSchema.parse({
      status: "drafted",
      media_id: mediaId,
      title: meta.title,
      article_dir: articleDir,
      error_code: null,
      message:
        "Weixin MP draft written. drafted is not published to followers; publish from the official MP admin.",
    });
    writeArticleAudit(result, input.auditPath);
    return result;
  } catch (error) {
    const result = articleDraftResultSchema.parse({
      status: "failed",
      media_id: null,
      title: meta.title,
      article_dir: articleDir,
      error_code: "weixin_mp",
      message: error instanceof Error ? error.message : String(error),
    });
    writeArticleAudit(result, input.auditPath);
    return result;
  }
};
