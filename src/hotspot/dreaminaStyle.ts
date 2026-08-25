/**
 * Shared Dreamina prompt fragments. Covers and clips must include 口型匹配.
 * Glyphs for cover/captions are painted locally from the exact copy; Dreamina must not draw text.
 */

export const DREAMINA_LIPSYNC_REQUIREMENT =
  "口型匹配：嘴唇明显开合、下颌活动，口型必须对准中文口播对白；禁止闭嘴静止，禁止只眨眼不张嘴。";

export const DREAMINA_IDENTITY_REQUIREMENT =
  "@Image 1 是封面静帧，必须作为视频第一帧。保持 @Image 1 的人物服装、发型、眼镜、姿势、机位和布光，禁止换成T恤或改发型。禁止重绘或改写画面上已有的汉字，禁止另造字幕或英文。人物开口说话后封面两行黄字必须消失，不要整段视频都叠着封面黄字。@Image 2 只复制人脸五官，禁止复制照片里的衣服、T恤图案、发型、体态、背景。保持同一张脸但明显美颜变年轻：约28到32岁，皮肤光滑透亮，轻度磨皮，法令纹几乎不可见，去掉眼袋和黑眼圈，胡茬淡，禁止沧桑显老、禁止皱纹和眼周细纹。穿深色正装衬衫或西装，禁止T恤。@Audio 1 只控制音色和表达方式，不要继承样本中的原句。";

/** Cover from the approved look still: keep the person, only swap overlay text. */
export const DREAMINA_COVER_IDENTITY_LOCK_REQUIREMENT =
  "输入图是已过审的人物形象静帧。必须保持同一人物：同一张脸、同一发型、同一副眼镜、同一深色正装、同一姿势、同一机位、同一布光、同一背景。禁止重画五官，禁止换成T恤，禁止改变年龄或脸型。去掉已有封面字，不要写新字。";

export const DREAMINA_IDENTITY_LIPSYNC_REQUIREMENT =
  "口型匹配：嘴唇对准花括号里的口播对白，不要对准参考音频里的原句；禁止闭嘴静止，禁止只眨眼不张嘴。";

/** Cover is a still: mouth slightly open so image2video can start lip-sync. */
export const DREAMINA_COVER_LIPSYNC_REQUIREMENT =
  "口型匹配：人物嘴唇自然微启、可见口型，不要紧闭双唇，不要张大嘴喊话。这是封面静帧，为后续口型匹配做第一帧。";

export const DREAMINA_VIDEO_CAPTION_REQUIREMENT =
  "禁止出字幕，禁止英文，禁止烧录任何汉字、数字、水印、播放按钮、进度条。不要「AI生成」角标。字幕由本地按口播原文叠字，即梦画面里不要写字。";

export const DREAMINA_COVER_NO_TEXT_REQUIREMENT =
  "禁止任何汉字、英文、数字、标题、字幕、水印、角标。不要写标题字，不要半透明底条。只画人物和背景。封面字由本地按原文叠字。";

export const stripPresenterLook = (presenter: string): string =>
  presenter
    .split("，")
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !/说话|口型|字幕|闭嘴/.test(part))
    .join("，");

export const splitCoverLines = (cover: string): [string, string] => {
  const parts = cover
    .split(/[，,]/)
    .map((part) => part.trim())
    .filter(Boolean);
  const clipLine = (text: string): string =>
    [...text].slice(0, 12).join("");
  if (parts.length >= 2) {
    return [clipLine(parts[0]!), clipLine(parts[1]!)];
  }
  const chars = [...cover.replace(/\s/g, "")];
  const line1 = chars.slice(0, 12).join("") || cover.trim();
  const line2 = chars.slice(12, 24).join("") || line1;
  return [line1, line2];
};

export const clipCoverKeyword = (keyword: string): string => {
  const chars = [...keyword.replace(/\s/g, "")].slice(0, 4);
  return chars.join("") || "热点";
};

export const shortenCoverCopy = (cover: string): string => {
  const [line1, line2] = splitCoverLines(cover);
  return `${line1}，${line2}`;
};

export const coverKeywordFromTags = (topic: string, tags: string): string | undefined => {
  const topicCompact = topic.replace(/\s/g, "");
  for (const raw of tags.split(/\s+/)) {
    const tag = raw.replace(/^#/, "").trim();
    const chars = [...tag];
    if (chars.length >= 2 && chars.length <= 4 && tag !== topicCompact) {
      return tag;
    }
  }
  return undefined;
};
