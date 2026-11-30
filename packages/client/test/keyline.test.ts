// Player keyline/rim contrast separation (issue #421): a consistent
// dark plate behind every silhouette that survives all three theme
// grades at >= 3:1 WCAG contrast against the platform base.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PLAYER_KEYLINE_CSS,
  PLAYER_KEYLINE_HEX,
  PLAYER_KEYLINE_MIN_CONTRAST,
  PLAYER_KEYLINE_PAD,
  keylineContrastOfHex,
  keylineLuminanceOfHex,
  keylinePassesAgainst,
} from "../src/view/character";
import { THEMES } from "../src/view/theme";

describe("player keyline constants", () => {
  it("pins a near-black rim with a 2px pad", () => {
    expect(PLAYER_KEYLINE_HEX).toBe(0x0b1220);
    expect(PLAYER_KEYLINE_CSS).toBe("#0B1220");
    expect(PLAYER_KEYLINE_PAD).toBe(2);
    expect(PLAYER_KEYLINE_MIN_CONTRAST).toBe(3);
    // Near-black: relative luminance well under 0.02.
    expect(keylineLuminanceOfHex(PLAYER_KEYLINE_HEX)).toBeLessThan(0.02);
  });

  it("computes WCAG luminance and contrast sanely", () => {
    expect(keylineLuminanceOfHex(0xffffff)).toBeCloseTo(1, 2);
    expect(keylineLuminanceOfHex(0x000000)).toBeCloseTo(0, 5);
    expect(keylineContrastOfHex(0xffffff, 0xffffff)).toBeCloseTo(1, 5);
    expect(keylineContrastOfHex(0xffffff, 0x000000)).toBeGreaterThan(15);
    expect(keylineContrastOfHex(0x0b1220, 0x0b1220)).toBeCloseTo(1, 5);
  });
});

describe("keyline contrast per theme", () => {
  it("separates the rim from every platform base at >= 3:1", () => {
    for (const name of ["kilima", "dune", "frostbite"] as const) {
      const base = THEMES[name].baseHex;
      const ratio = keylineContrastOfHex(PLAYER_KEYLINE_HEX, base);
      expect(ratio).toBeGreaterThanOrEqual(3);
      expect(keylinePassesAgainst(base)).toBe(true);
    }
  });

  it("beats the old cyan-on-platform read on the warm theme", () => {
    // The camouflage case: cyan #00E5FF on dune sand fails the 3:1
    // floor, while the dark rim clears it on the same base.
    const cyanVsDune = keylineContrastOfHex(0x00e5ff, THEMES.dune.baseHex);
    expect(cyanVsDune).toBeLessThan(3);
    expect(keylineContrastOfHex(PLAYER_KEYLINE_HEX, THEMES.dune.baseHex)).toBeGreaterThanOrEqual(3);
  });
});

describe("keyline paint wiring (source)", () => {
  const rendererSrc = readFileSync(
    join(__dirname, "..", "src", "renderer", "index.ts"),
    "utf8",
  );
  const playerViewSrc = readFileSync(
    join(__dirname, "..", "src", "view", "playerView.ts"),
    "utf8",
  );

  it("paints a backing plate on both backends", () => {
    expect(rendererSrc).toContain("PLAYER_KEYLINE_CSS");
    expect(rendererSrc).toContain("PLAYER_KEYLINE_HEX");
    expect(rendererSrc).toContain("PLAYER_KEYLINE_PAD");
    expect(playerViewSrc).toContain("PLAYER_KEYLINE_HEX");
    expect(playerViewSrc).toContain("keylineHex");
  });
});
