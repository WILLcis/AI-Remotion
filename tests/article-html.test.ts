import { describe, expect, it } from "vitest";
import { buildDeterministicArticle } from "../src/article/compose";
import { extractMarkdownImageSrcs, markdownToWeixinHtml } from "../src/article/weixinHtml";

describe("weixin article html", () => {
  it("keeps exact glyphs and maps slot images", () => {
    const html = markdownToWeixinHtml(
      ["# 宇树科技为什么能赢", "", "一块钱的期权，值三千万。", "", "![封面](slot:cover)"].join(
        "\n",
      ),
      (src) => (src === "slot:cover" ? "https://mmbiz.qpic.cn/cover.png" : src),
    );
    expect(html).toContain("<h2>宇树科技为什么能赢</h2>");
    expect(html).toContain("一块钱的期权，值三千万。");
    expect(html).toContain('src="https://mmbiz.qpic.cn/cover.png"');
    expect(html).not.toMatch(/宇村|枝权|<script/i);
    expect(extractMarkdownImageSrcs("![封面](slot:cover)")).toEqual(["slot:cover"]);
  });

  it("renders lists, quotes, and bold without inventing tags", () => {
    const html = markdownToWeixinHtml(
      ["> 待核实", "", "- 事实一", "- 事实二", "", "这是 **重点**。"].join("\n"),
    );
    expect(html).toContain("<blockquote>待核实</blockquote>");
    expect(html).toContain("<ul><li>事实一</li><li>事实二</li></ul>");
    expect(html).toContain("<strong>重点</strong>");
  });
});

describe("article compose", () => {
  it("writes markdown from supplied facts only", () => {
    const { markdown, meta } = buildDeterministicArticle(
      {
        topic: "宇树科技为什么能赢",
        facts: ["一块钱的期权，值三千万。"],
        image_mode: "dreamina",
      },
      "编辑",
    );
    expect(meta.title).toBe("宇树科技为什么能赢");
    expect(meta.digest).toContain("一块钱的期权");
    expect(markdown).toContain("一块钱的期权，值三千万。");
    expect(markdown).toContain("![宇树科技为什么能赢](slot:cover)");
    expect(meta.cover.source).toBe("dreamina");
    expect(meta.cover.prompt).toMatch(/禁止任何汉字/);
    expect(meta.cover.ratio).toBe("16:9");
  });
});
