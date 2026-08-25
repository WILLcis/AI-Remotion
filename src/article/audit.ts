import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import type { ArticleDraftResult } from "../schemas/article";

export const writeArticleAudit = (
  result: ArticleDraftResult,
  auditPath: string,
): void => {
  mkdirSync(path.dirname(auditPath), { recursive: true });
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    status: result.status,
    media_id: result.media_id,
    title: result.title,
    article_dir: result.article_dir,
    error_code: result.error_code,
    message: result.message,
  });
  if (/token|secret|cookie|access_token|appsecret/i.test(line)) {
    throw new Error("Article audit refused to write a line that looks like a secret.");
  }
  appendFileSync(auditPath, `${line}\n`, "utf8");
};
