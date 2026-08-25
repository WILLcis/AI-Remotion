import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Jimeng stamps a small 「AI生成」chip on 9:16 stills; measured on 1440x2560 covers. */
export const dreaminaAigcBadgePatch = (
  width: number,
  height: number,
): { w: number; h: number; x: number; y: number; srcY: number; rightX: number } => {
  const x = 0;
  const y = 0;
  const w = Math.max(80, Math.round((width * 320) / 1440));
  const h = Math.max(48, Math.round((height * 180) / 2560));
  const srcY = Math.min(height - h, h);
  const rightX = Math.max(0, width - w);
  return { w, h, x, y, srcY, rightX };
};

/** Copy nearby pixels over both top corners so the 「AI生成」chip is gone. */
export const dreaminaAigcBadgeFilter = (width: number, height: number): string => {
  const { w, h, x, y, srcY, rightX } = dreaminaAigcBadgePatch(width, height);
  return [
    "split[main][tmp]",
    "[tmp]split[tl][tr]",
    `[tl]crop=${w}:${h}:${x}:${srcY}[tlp]`,
    `[tr]crop=${w}:${h}:${rightX}:${srcY}[trp]`,
    `[main][tlp]overlay=${x}:${y}[mid]`,
    `[mid][trp]overlay=${rightX}:${y}`,
  ].join(";");
};

const probeSize = async (
  filePath: string,
): Promise<{ width: number; height: number } | undefined> => {
  try {
    const { stdout } = await execFileAsync("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height",
      "-of",
      "csv=p=0",
      filePath,
    ]);
    const [widthRaw, heightRaw] = stdout.trim().split(",");
    const width = Number(widthRaw);
    const height = Number(heightRaw);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 32 || height < 32) {
      return undefined;
    }
    return { width, height };
  } catch {
    return undefined;
  }
};

export const stripDreaminaAigcBadge = async (input: {
  filePath: string;
  outputPath?: string;
}): Promise<string> => {
  if (!existsSync(input.filePath)) {
    return input.filePath;
  }
  const size = await probeSize(input.filePath);
  if (!size) {
    return input.filePath;
  }
  const parsed = path.parse(input.filePath);
  const outputPath =
    input.outputPath ??
    path.join(parsed.dir, `${parsed.name}-no-aigc${parsed.ext || ".png"}`);
  const filter = dreaminaAigcBadgeFilter(size.width, size.height);
  const isVideo = /\.(mp4|mov|webm)$/i.test(parsed.ext);
  try {
    await execFileAsync("ffmpeg", [
      "-y",
      "-i",
      input.filePath,
      "-filter_complex",
      filter,
      ...(isVideo
        ? ["-c:v", "libx264", "-crf", "17", "-preset", "fast", "-c:a", "copy"]
        : ["-frames:v", "1"]),
      outputPath,
    ]);
  } catch {
    return input.filePath;
  }
  return existsSync(outputPath) ? outputPath : input.filePath;
};
