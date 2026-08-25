import { describe, expect, it } from "vitest";
import {
  dreaminaAigcBadgeFilter,
  dreaminaAigcBadgePatch,
} from "../src/hotspot/aigcBadge";

describe("Dreamina AIGC badge strip", () => {
  it("covers both top corners on a 9:16 2k cover", () => {
    const patch = dreaminaAigcBadgePatch(1440, 2560);
    expect(patch).toMatchObject({ x: 0, y: 0, w: 320, h: 180, srcY: 180, rightX: 1120 });
    const filter = dreaminaAigcBadgeFilter(1440, 2560);
    expect(filter).toContain(`crop=${patch.w}:${patch.h}:${patch.x}:${patch.srcY}`);
    expect(filter).toContain(`overlay=${patch.x}:${patch.y}`);
    expect(filter).toContain(`overlay=${patch.rightX}:${patch.y}`);
  });
});
