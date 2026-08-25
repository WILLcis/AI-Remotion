import { describe, expect, it } from "vitest";
import {
  splitSpokenCaptions,
  wrapCaptionLines,
} from "../src/hotspot/literalOverlay";

describe("literal overlay copy", () => {
  it("keeps spoken glyphs and splits on sentence punctuation", () => {
    const spoken =
      "宇树科技为什么能赢？一块钱的期权，值三千万。这就是 1+2 超级企业范式的资本引擎：用资本绑定人才，用 AI 降本，用商业模式放大。你的行业怎么重做？评论区告诉我";
    const normalized = spoken.replace(/\s+/g, " ").trim();
    const cues = splitSpokenCaptions(spoken);
    expect(cues.length).toBeGreaterThan(2);
    for (const cue of cues) {
      expect(normalized).toContain(cue);
    }
    expect(cues.join("")).toMatch(/宇树/);
    expect(cues.join("")).toMatch(/期权/);
    expect(cues.join("")).not.toMatch(/宇村|枝权|尚业|Rebotics|yuard/);
  });

  it("does not invent English or alter characters", () => {
    expect(splitSpokenCaptions("用商业模式放大。")).toEqual(["用商业模式放大。"]);
    const optionCue = "一块钱的期权，值三千万。";
    const lines = wrapCaptionLines(optionCue);
    expect(lines.join("")).toBe(optionCue);
    expect(lines.every((line) => [...line].length <= 10 || line.includes("，"))).toBe(
      true,
    );
  });

  it("wraps long cues without changing glyphs", () => {
    const cue = "这就是1+2超级企业范式的资本引擎";
    const lines = wrapCaptionLines(cue, 10);
    expect(lines.join("")).toBe(cue);
    expect(lines.length).toBeGreaterThan(1);
  });
});
