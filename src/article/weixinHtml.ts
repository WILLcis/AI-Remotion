const escapeHtml = (text: string): string =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const inlineFormat = (text: string): string => {
  const escaped = escapeHtml(text);
  return escaped.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
};

const IMAGE_RE = /^!\[([^\]]*)\]\(([^)]+)\)$/;

export type ResolveArticleImageSrc = (src: string, alt: string) => string;

/** Markdown subset → WeChat-safe HTML. No script, no extra CSS. */
export const markdownToWeixinHtml = (
  markdown: string,
  resolveSrc: ResolveArticleImageSrc = (src) => src,
): string => {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (line.trim() === "") {
      index += 1;
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading?.[2]) {
      blocks.push(`<h2>${inlineFormat(heading[2].trim())}</h2>`);
      index += 1;
      continue;
    }

    if (line.trim().startsWith(">")) {
      const quote: string[] = [];
      while (index < lines.length && (lines[index] ?? "").trim().startsWith(">")) {
        quote.push((lines[index] ?? "").replace(/^\s*>\s?/, ""));
        index += 1;
      }
      blocks.push(`<blockquote>${inlineFormat(quote.join(" "))}</blockquote>`);
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*[-*]\s+/.test(lines[index] ?? "")) {
        items.push(
          `<li>${inlineFormat((lines[index] ?? "").replace(/^\s*[-*]\s+/, ""))}</li>`,
        );
        index += 1;
      }
      blocks.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    const image = line.trim().match(IMAGE_RE);
    if (image) {
      const alt = image[1] ?? "";
      const src = resolveSrc((image[2] ?? "").trim(), alt);
      blocks.push(`<p><img alt="${escapeHtml(alt)}" src="${escapeHtml(src)}" /></p>`);
      index += 1;
      continue;
    }

    const para: string[] = [];
    while (
      index < lines.length &&
      (lines[index] ?? "").trim() !== "" &&
      !(lines[index] ?? "").match(/^(#{1,3})\s+/) &&
      !(lines[index] ?? "").trim().startsWith(">") &&
      !/^\s*[-*]\s+/.test(lines[index] ?? "") &&
      !IMAGE_RE.test((lines[index] ?? "").trim())
    ) {
      para.push((lines[index] ?? "").trim());
      index += 1;
    }
    if (para.length > 0) {
      blocks.push(`<p>${inlineFormat(para.join(" "))}</p>`);
    }
  }

  return blocks.join("");
};

export const extractMarkdownImageSrcs = (markdown: string): string[] => {
  const srcs: string[] = [];
  const global = /!\[([^\]]*)\]\(([^)]+)\)/g;
  let match: RegExpExecArray | null = global.exec(markdown);
  while (match) {
    srcs.push(match[2]!.trim());
    match = global.exec(markdown);
  }
  return srcs;
};
