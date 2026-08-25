import { execFile } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { clipCoverKeyword, splitCoverLines } from "./dreaminaStyle";
import type { HotspotClip } from "../schemas/hotspot";

const execFileAsync = promisify(execFile);

export type OverlayRunner = (
  args: string[],
) => Promise<{ stdout: string; stderr: string }>;

const defaultRunner: OverlayRunner = async (args) => {
  const { stdout, stderr } = await execFileAsync("python3", args);
  return { stdout, stderr };
};

export const literalOverlayScriptPath = (): string =>
  path.resolve(process.cwd(), "src/hotspot/literalOverlay.py");

const probeVideoSize = async (
  videoPath: string,
): Promise<{ width: number; height: number; duration: number }> => {
  const { stdout } = await execFileAsync("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width,height:format=duration",
    "-of",
    "json",
    videoPath,
  ]);
  const parsed = JSON.parse(stdout) as {
    streams?: Array<{ width?: number; height?: number }>;
    format?: { duration?: string };
  };
  const width = Number(parsed.streams?.[0]?.width);
  const height = Number(parsed.streams?.[0]?.height);
  const duration = Number(parsed.format?.duration);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 32) {
    throw new Error(`Could not probe video size: ${videoPath}`);
  }
  return {
    width,
    height,
    duration: Number.isFinite(duration) && duration > 0 ? duration : 15,
  };
};

/** Split spoken copy into caption cues. Glyphs stay exactly as written. */
export const splitSpokenCaptions = (spoken: string): string[] => {
  const trimmed = spoken.replace(/\s+/g, " ").trim();
  if (!trimmed) {
    return [];
  }
  const chunks = trimmed
    .split(/(?<=[。！？!?；;])/)
    .map((part) => part.trim())
    .filter(Boolean);
  const cues: string[] = [];
  for (const chunk of chunks) {
    if ([...chunk].length <= 12) {
      cues.push(chunk);
      continue;
    }
    const clauses = chunk
      .split(/(?<=[，,：:])/)
      .map((part) => part.trim())
      .filter(Boolean);
    let buffer = "";
    for (const clause of clauses) {
      const next = `${buffer}${clause}`;
      if (buffer && [...next].length > 12) {
        cues.push(buffer);
        buffer = clause;
      } else {
        buffer = next;
      }
    }
    if (buffer) {
      cues.push(buffer);
    }
  }
  return cues.length > 0 ? cues : [trimmed];
};

export const wrapCaptionLines = (cue: string, maxChars = 10): string[] => {
  const chars = [...cue];
  if (chars.length <= maxChars) {
    return [cue];
  }
  const pivot = chars.slice(0, maxChars).join("");
  const breakAt = Math.max(
    pivot.lastIndexOf("，"),
    pivot.lastIndexOf(","),
    pivot.lastIndexOf("："),
    Math.floor(chars.length / 2) - 1,
  );
  const index = breakAt > 3 ? breakAt + 1 : maxChars;
  return [chars.slice(0, index).join(""), chars.slice(index).join("")].filter(
    (line) => line.length > 0,
  );
};

const timedCues = (
  spoken: string,
  durationSeconds: number,
): Array<{ start: number; end: number; lines: string[] }> => {
  const cues = splitSpokenCaptions(spoken);
  const weights = cues.map((cue) => Math.max(4, [...cue].length));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let cursor = 0.15;
  const usable = Math.max(1, durationSeconds - 0.2);
  return cues.map((cue, index) => {
    const span = (weights[index]! / total) * usable;
    const start = cursor;
    const end =
      index === cues.length - 1 ? durationSeconds : cursor + Math.max(1.2, span);
    cursor = end;
    return { start, end, lines: wrapCaptionLines(cue) };
  });
};

const runOverlayScript = async (input: {
  mode: "cover" | "caption";
  payload: Record<string, unknown>;
  workDir: string;
  run?: OverlayRunner;
}): Promise<void> => {
  mkdirSync(input.workDir, { recursive: true });
  const payloadPath = path.join(input.workDir, `${input.mode}-payload.json`);
  writeFileSync(payloadPath, JSON.stringify(input.payload), "utf8");
  const run = input.run ?? defaultRunner;
  await run([literalOverlayScriptPath(), "--mode", input.mode, "--payload", payloadPath]);
};

export const overlayCoverText = async (input: {
  imagePath: string;
  outputPath?: string;
  clip: HotspotClip;
  run?: OverlayRunner;
}): Promise<string> => {
  if (!existsSync(input.imagePath)) {
    throw new Error(`Cover image not found: ${input.imagePath}`);
  }
  const parsed = path.parse(input.imagePath);
  const outputPath =
    input.outputPath ?? path.join(parsed.dir, `${parsed.name}-lettered.png`);
  mkdirSync(path.dirname(outputPath), { recursive: true });
  const [line1, line2] = splitCoverLines(input.clip.cover);
  await runOverlayScript({
    mode: "cover",
    workDir: parsed.dir,
    run: input.run,
    payload: {
      image_path: input.imagePath,
      output_path: outputPath,
      keyword: clipCoverKeyword(input.clip.cover_keyword),
      line1,
      line2,
    },
  });
  if (!existsSync(outputPath)) {
    throw new Error(`Cover overlay did not write ${outputPath}`);
  }
  return outputPath;
};

export const burnSpokenCaptions = async (input: {
  videoPath: string;
  spoken: string;
  outputPath?: string;
  coverPath?: string;
  run?: OverlayRunner;
}): Promise<string> => {
  if (!existsSync(input.videoPath)) {
    throw new Error(`Video not found: ${input.videoPath}`);
  }
  const parsed = path.parse(input.videoPath);
  const outputPath =
    input.outputPath ?? path.join(parsed.dir, `${parsed.name}-captioned.mp4`);
  const size = await probeVideoSize(input.videoPath);
  const cues = timedCues(input.spoken, size.duration);
  const workDir = path.join(parsed.dir, "caption-overlays");
  mkdirSync(workDir, { recursive: true });
  const overlayInputs: string[] = [];
  for (const [index, cue] of cues.entries()) {
    const pngPath = path.join(workDir, `cue-${String(index).padStart(2, "0")}.png`);
    await runOverlayScript({
      mode: "caption",
      workDir,
      run: input.run,
      payload: {
        width: size.width,
        height: size.height,
        lines: cue.lines,
        output_path: pngPath,
      },
    });
    overlayInputs.push(pngPath);
  }

  const args = ["-y", "-i", input.videoPath];
  if (input.coverPath && existsSync(input.coverPath)) {
    args.push("-i", input.coverPath);
  }
  for (const pngPath of overlayInputs) {
    args.push("-i", pngPath);
  }

  const filters: string[] = [];
  let last = "[0:v]";
  let inputIndex = 1;
  if (input.coverPath && existsSync(input.coverPath)) {
    filters.push(
      `[${inputIndex}:v]scale=${size.width}:${size.height}[cover]`,
      `${last}[cover]overlay=0:0:enable='lt(t,0.12)'[vcover]`,
    );
    last = "[vcover]";
    inputIndex += 1;
  }
  for (const [index, cue] of cues.entries()) {
    const label = `v${index}`;
    filters.push(
      `${last}[${inputIndex}:v]overlay=0:0:enable='between(t,${cue.start.toFixed(3)},${cue.end.toFixed(3)})'[${label}]`,
    );
    last = `[${label}]`;
    inputIndex += 1;
  }

  args.push(
    "-filter_complex",
    filters.join(";"),
    "-map",
    last,
    "-map",
    "0:a?",
    "-c:v",
    "libx264",
    "-crf",
    "17",
    "-preset",
    "fast",
    "-c:a",
    "copy",
    "-shortest",
    outputPath,
  );
  await execFileAsync("ffmpeg", args);
  if (!existsSync(outputPath)) {
    throw new Error(`Caption overlay did not write ${outputPath}`);
  }
  return outputPath;
};
