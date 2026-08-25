import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildArticleImages } from "../src/article/buildImages";
import { runArticleDraft } from "../src/article/draft";
import { assertWeixinOk, type WeixinMpClient } from "../src/article/weixinMp";
import { FLAGS } from "../flags/feature-flags";
import type { FlagKey } from "../flags/feature-flags";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const tempArticle = (): string => {
  const dir = mkdtempSync(path.join(tmpdir(), "ai-remotion-article-"));
  writeFileSync(
    path.join(dir, "article.md"),
    ["# 宇树科技为什么能赢", "", "一块钱的期权，值三千万。", "", "![封面](slot:cover)"].join(
      "\n",
    ),
    "utf8",
  );
  writeFileSync(
    path.join(dir, "article.json"),
    JSON.stringify({
      title: "宇树科技为什么能赢",
      digest: "一块钱的期权，值三千万。",
      author: "编辑",
      cover: {
        slot: "cover",
        alt: "封面",
        source: "user",
        path: path.join(dir, "cover.png"),
        ratio: "16:9",
      },
      figures: [],
      questions: [],
    }),
    "utf8",
  );
  writeFileSync(path.join(dir, "cover.png"), PNG);
  return dir;
};

const enabled =
  (on: Partial<Record<FlagKey, boolean>>): ((key: FlagKey) => Promise<boolean>) =>
  async (key) =>
    on[key] === true;

describe("weixin mp draft", () => {
  it("kill switch blocks draft/add", async () => {
    const dir = tempArticle();
    const result = await runArticleDraft({
      articleDir: dir,
      approveDraft: true,
      isEnabled: enabled({}),
      credentials: { appId: "wx", appSecret: "secret" },
      auditPath: path.join(dir, "audit.jsonl"),
    });
    expect(result.status).toBe("blocked");
    expect(result.error_code).toBe("flag_article");
    expect(result.message).toMatch(/FLAG_article/);
  });

  it("kill switch blocks draft/add when Weixin MP flag is off", async () => {
    const dir = tempArticle();
    const result = await runArticleDraft({
      articleDir: dir,
      approveDraft: true,
      isEnabled: enabled({ [FLAGS.ARTICLE]: true }),
      credentials: { appId: "wx", appSecret: "secret" },
      auditPath: path.join(dir, "audit.jsonl"),
    });
    expect(result.status).toBe("blocked");
    expect(result.error_code).toBe("flag_article_weixin_mp");
  });

  it("refuses without --i-approve-draft", async () => {
    const dir = tempArticle();
    await expect(
      runArticleDraft({
        articleDir: dir,
        approveDraft: false,
        isEnabled: enabled({
          [FLAGS.ARTICLE]: true,
          [FLAGS.ARTICLE_WEIXIN_MP]: true,
        }),
        credentials: { appId: "wx", appSecret: "secret" },
        auditPath: path.join(dir, "audit.jsonl"),
      }),
    ).rejects.toThrow(/i-approve-draft/);
  });

  it("sends exact title and digest to draft/add", async () => {
    const dir = tempArticle();
    await buildArticleImages({ articleDir: dir, approvePaid: false });
    const posts: unknown[] = [];
    const client: WeixinMpClient = {
      getJson: async () => ({ access_token: "token-token" }),
      postJson: async (_url, body) => {
        posts.push(body);
        return { media_id: "draft-media-1" };
      },
      postFile: async (url) => {
        if (url.includes("add_material")) {
          return { media_id: "thumb-1" };
        }
        return { url: "https://mmbiz.qpic.cn/img.png" };
      },
    };
    const result = await runArticleDraft({
      articleDir: dir,
      approveDraft: true,
      isEnabled: enabled({
        [FLAGS.ARTICLE]: true,
        [FLAGS.ARTICLE_WEIXIN_MP]: true,
      }),
      credentials: { appId: "wxAPP", appSecret: "wxSECRET" },
      client,
      auditPath: path.join(dir, "audit.jsonl"),
    });
    expect(result.status).toBe("drafted");
    expect(result.media_id).toBe("draft-media-1");
    const payload = posts[0] as {
      articles: Array<{ title: string; digest: string; content: string }>;
    };
    expect(payload.articles[0]?.title).toBe("宇树科技为什么能赢");
    expect(payload.articles[0]?.digest).toBe("一块钱的期权，值三千万。");
    expect(payload.articles[0]?.content).toContain("一块钱的期权，值三千万。");
    expect(payload.articles[0]?.content).toContain("https://mmbiz.qpic.cn/img.png");
    const audit = readFileSync(path.join(dir, "audit.jsonl"), "utf8");
    expect(audit).not.toMatch(/wxSECRET|token-token/);
    expect(JSON.parse(readFileSync(path.join(dir, "weixin/draft.json"), "utf8"))).toEqual({
      media_id: "draft-media-1",
      title: "宇树科技为什么能赢",
    });
  });

  it("surfaces Weixin errcode without treating HTTP 200 as success", () => {
    expect(() =>
      assertWeixinOk({ errcode: 40164, errmsg: "invalid ip 1.2.3.4" }),
    ).toThrow(/40164/);
  });

  it("copies user images into images/ and keeps glyphs in preview html", async () => {
    const dir = tempArticle();
    const built = await buildArticleImages({ articleDir: dir, approvePaid: false });
    expect(built.meta.cover.path).toMatch(/images\/cover\.png$/);
    expect(readFileSync(built.htmlPath, "utf8")).toContain("一块钱的期权，值三千万。");
    expect(built.questions).toEqual([]);
  });

  it("records a Dreamina TNS failure without stopping later slots", async () => {
    const dir = tempArticle();
    writeFileSync(
      path.join(dir, "article.json"),
      JSON.stringify({
        title: "宇树科技为什么能赢",
        digest: "一块钱的期权，值三千万。",
        author: "编辑",
        cover: {
          slot: "cover",
          alt: "封面",
          source: "dreamina",
          prompt: "无字办公室场景",
          ratio: "16:9",
        },
        figures: [
          {
            slot: "fig-01",
            alt: "配图",
            source: "dreamina",
            prompt: "无字城市天际线",
            ratio: "3:4",
          },
        ],
        questions: [],
      }),
      "utf8",
    );
    let calls = 0;
    const built = await buildArticleImages({
      articleDir: dir,
      approvePaid: true,
      parseSubmitId: () => "submit-1",
      text2image: async () => {
        calls += 1;
        if (calls === 1) {
          return { code: 1, stdout: '{"msg":"TNS not pass"}', stderr: "" };
        }
        return { code: 0, stdout: '{"submit_id":"submit-1"}', stderr: "" };
      },
      queryResult: async ({ downloadDir }) => {
        writeFileSync(path.join(downloadDir, "ok.png"), PNG);
        return { code: 0, stdout: "ok", stderr: "" };
      },
    });
    expect(calls).toBe(2);
    expect(built.questions).toEqual(["配图 cover 即梦失败（审核未通过）。"]);
    expect(built.meta.figures[0]?.path).toMatch(/images\/fig-01\.png$/);
    expect(built.meta.cover.path).toBeUndefined();
  });
});
