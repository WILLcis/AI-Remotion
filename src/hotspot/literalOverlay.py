#!/usr/bin/env python3
"""Paint exact Unicode onto a cover still or a transparent caption PNG."""

from __future__ import annotations

import argparse
import json
import sys
from glob import glob as glob_files
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

FONT_DIRS = [
    Path("/System/Library/Fonts"),
    Path("/System/Library/Fonts/Supplemental"),
    Path("/Library/Fonts"),
    Path("/usr/share/fonts"),
    Path("/System/Library/AssetsV2"),
]

CALLIGRAPHY_NAMES = ("xingkai.ttc", "kaiti.ttc", "stkaiti.ttf", "stkaiti.ttc")
GOTHIC_NAMES = (
    "hiragino sans gb.ttc",
    "stheiti medium.ttc",
    "stheiti.ttf",
    "pingfang.ttc",
    "noto sans cjk sc-regular.otf",
)
SERIF_NAMES = ("songti.ttc", "stsong.ttf", "noto serif cjk sc-regular.otf", "simsun.ttc")

STABLE_FONTS = [
    Path("/System/Library/Fonts/Hiragino Sans GB.ttc"),
    Path("/System/Library/Fonts/STHeiti Medium.ttc"),
    Path("/System/Library/Fonts/Supplemental/Songti.ttc"),
]
ASSET_FONT_GLOBS = (
    "/System/Library/AssetsV2/com_apple_MobileAsset_Font8/*/AssetData/Xingkai.ttc",
    "/System/Library/AssetsV2/com_apple_MobileAsset_Font8/*/AssetData/Kaiti.ttc",
)


def find_font(names: tuple[str, ...]) -> Path:
    wanted = {name.lower() for name in names}
    for path in STABLE_FONTS:
        if path.is_file() and path.name.lower() in wanted:
            return path
    for pattern in ASSET_FONT_GLOBS:
        for match in glob_files(pattern):
            path = Path(match)
            if path.is_file() and path.name.lower() in wanted:
                return path
    for root in FONT_DIRS:
        if not root.exists() or root.name == "AssetsV2":
            continue
        try:
            for path in root.glob("*"):
                if path.is_file() and path.name.lower() in wanted:
                    return path
        except OSError:
            continue
    raise FileNotFoundError(f"No CJK font matching {names}")


def load_font(path: Path, size: int, index: int = 0) -> ImageFont.FreeTypeFont:
    try:
        return ImageFont.truetype(str(path), size=size, index=index)
    except OSError:
        return ImageFont.truetype(str(path), size=size, index=0)


def draw_text(
    draw: ImageDraw.ImageDraw,
    xy: tuple[float, float],
    text: str,
    font: ImageFont.FreeTypeFont,
    fill: tuple[int, int, int, int],
    stroke: tuple[int, int, int, int] | None = None,
    stroke_width: int = 0,
    anchor: str = "mm",
) -> None:
    x, y = xy
    if stroke and stroke_width > 0:
        for dx in range(-stroke_width, stroke_width + 1):
            for dy in range(-stroke_width, stroke_width + 1):
                if dx * dx + dy * dy > stroke_width * stroke_width:
                    continue
                draw.text((x + dx, y + dy), text, font=font, fill=stroke, anchor=anchor)
    draw.text((x, y), text, font=font, fill=fill, anchor=anchor)


def text_size(font: ImageFont.FreeTypeFont, text: str) -> tuple[int, int]:
    left, top, right, bottom = font.getbbox(text)
    return right - left, bottom - top


def fit_font(
    path: Path,
    text: str,
    max_width: int,
    start_size: int,
    index: int = 0,
    min_size: int = 28,
) -> ImageFont.FreeTypeFont:
    size = start_size
    while size >= min_size:
        font = load_font(path, size, index)
        width, _ = text_size(font, text)
        if width <= max_width:
            return font
        size -= 2
    return load_font(path, min_size, index)


def overlay_cover(payload: dict) -> None:
    image = Image.open(payload["image_path"]).convert("RGBA")
    width, height = image.size
    draw = ImageDraw.Draw(image)
    calligraphy_path = find_font(CALLIGRAPHY_NAMES)
    gothic_path = find_font(GOTHIC_NAMES)
    keyword = payload["keyword"]
    line1, line2 = payload["line1"], payload["line2"]
    max_text_width = int(width * 0.86)
    calligraphy = fit_font(
        calligraphy_path,
        keyword,
        max_text_width,
        max(110, int(height * 0.095)),
        min_size=64,
    )
    gothic = fit_font(
        gothic_path,
        max(line1, line2, key=len),
        max_text_width,
        max(78, int(height * 0.064)),
        index=1,
        min_size=48,
    )
    draw_text(
        draw,
        (width / 2, height * 0.085),
        keyword,
        calligraphy,
        fill=(240, 196, 74, 255),
        stroke=(72, 42, 8, 255),
        stroke_width=max(4, int(height * 0.005)),
    )
    yellow = (255, 212, 0, 255)
    black = (8, 8, 8, 255)
    stroke_w = max(10, int(height * 0.01))
    for text, y_ratio in ((line1, 0.70), (line2, 0.78)):
        draw_text(
            draw,
            (width / 2, height * y_ratio),
            text,
            gothic,
            fill=yellow,
            stroke=black,
            stroke_width=stroke_w,
        )
    image.convert("RGB").save(payload["output_path"])


def render_caption(payload: dict) -> None:
    width, height = int(payload["width"]), int(payload["height"])
    image = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    lines: list[str] = payload["lines"]
    longest = max(lines, key=len) if lines else ""
    serif = fit_font(
        find_font(SERIF_NAMES),
        longest,
        int(width * 0.90),
        max(36, int(height * 0.038)),
        min_size=28,
    )
    line_h = max(int(height * 0.05), text_size(serif, longest or "字")[1] + 10)
    base_y = height - int(height * 0.07) - line_h * (len(lines) - 1)
    for index, line in enumerate(lines):
        draw_text(
            draw,
            (width / 2, base_y + index * line_h),
            line,
            serif,
            fill=(255, 255, 255, 255),
            stroke=(12, 12, 12, 255),
            stroke_width=max(4, int(height * 0.004)),
        )
    image.save(payload["output_path"])


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=("cover", "caption"), required=True)
    parser.add_argument("--payload", required=True)
    args = parser.parse_args()
    payload = json.loads(Path(args.payload).read_text(encoding="utf-8"))
    if args.mode == "cover":
        overlay_cover(payload)
    else:
        render_caption(payload)
    return 0


if __name__ == "__main__":
    sys.exit(main())
