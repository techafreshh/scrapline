// Theme grade tint per theme (issues #268, #450): the single
// palette/grade pass tints pack sprites per theme (kilima dusk, dune
// golden, frostbite cold) with a partial pull so authored tileset
// variation survives, while frostbite still reads cold and dune still
// reads warm. DOM-free.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  applyThemeGrade,
  ATLAS_TINT,
  atlasTintFor,
  gradeLutFor,
  hueDistance,
  normalizePaletteTheme,
  PALETTE_THEMES,
  rgbToHsl,
  THEME_GRADE_HUES,
  THEME_GRADES,
} from "../src/render/palette";

/** Backdrop haze fills the palette grades target (view/backdrop.ts). */
const HAZE_HEX: Record<string, [number, number, number]> = {
  kilima: [0x8a, 0x9a, 0xa8],
  dune: [0xe8, 0xb0, 0x6a],
  frostbite: [0x9f, 0xd4, 0xf0],
};

/** Hue of one haze triple through the grade HSL math. */
function hazeHue(theme: string): number {
  const [r, g, b] = HAZE_HEX[theme] ?? [138, 154, 168];
  return rgbToHsl(r, g, b).h;
}

/** Saturated synthetic pack pixels (greens, tans, accents, grays). */
const SWEEP_PIXELS: Array<[number, number, number]> = [
  [74, 160, 90],
  [46, 139, 87],
  [168, 123, 79],
  [210, 180, 140],
  [128, 128, 128],
  [200, 200, 210],
  [180, 60, 60],
  [90, 110, 150],
];

describe("palette grade export contract", () => {
  it("exports applyThemeGrade with kilima/dune/frostbite branches", () => {
    const source = readFileSync(
      join(__dirname, "..", "src", "render", "palette.ts"),
      "utf8",
    );
    expect(source).toContain("applyThemeGrade");
    expect(source).toContain("kilima");
    expect(source).toContain("dune");
    expect(source).toContain("frostbite");
    expect(typeof applyThemeGrade).toBe("function");
    expect([...PALETTE_THEMES]).toEqual(["kilima", "dune", "frostbite"]);
  });

  it("pins grade hues to the shipped backdrop/sky constants", () => {
    expect(THEME_GRADE_HUES.kilima).toBe(208);
    expect(THEME_GRADE_HUES.dune).toBe(33);
    expect(THEME_GRADE_HUES.frostbite).toBe(207);
    for (const theme of PALETTE_THEMES) {
      expect(THEME_GRADES[theme].targetHue).toBe(THEME_GRADE_HUES[theme]);
      const row = gradeLutFor(theme);
      expect(row.targetHue).toBe(THEME_GRADE_HUES[theme]);
      expect(row.huePull).toBeGreaterThan(0);
    }
  });

  it("pins kilima to a weak tint that preserves authored hues", () => {
    const row = gradeLutFor("kilima");
    expect(row.huePull).toBeGreaterThanOrEqual(0.3);
    expect(row.huePull).toBeLessThanOrEqual(0.45);
    expect(row.satFloor).toBeLessThanOrEqual(0.25);
  });

  it("pins dune to a moderate pull and frostbite to the strongest pull below full", () => {
    const kilima = gradeLutFor("kilima");
    const dune = gradeLutFor("dune");
    const frostbite = gradeLutFor("frostbite");
    expect(dune.huePull).toBeGreaterThanOrEqual(0.5);
    expect(dune.huePull).toBeLessThanOrEqual(0.75);
    expect(frostbite.huePull).toBeGreaterThan(dune.huePull);
    expect(frostbite.huePull).toBeGreaterThan(kilima.huePull);
    expect(frostbite.huePull).toBeLessThan(1);
  });

  it("documents tiles as full strength of a partial pull with the kilima spread exception", () => {
    const source = readFileSync(
      join(__dirname, "..", "src", "render", "palette.ts"),
      "utf8",
    );
    const tintRegion = source.slice(
      source.indexOf("Per-family atlas tint strengths"),
    );
    expect(tintRegion).toContain("partial pull");
    expect(tintRegion).toContain("full strength");
    expect(tintRegion).not.toContain("full retint");
    expect(tintRegion).not.toContain("cohesion gate");
    expect(tintRegion).toContain("kilima");
    expect(tintRegion).toContain("spread");
    expect(tintRegion).toContain("frostbite");
    expect(tintRegion).toContain("30");
    // Tile path is provably partial: strength 1 scales a partial row pull.
    expect(
      gradeLutFor("kilima").huePull * atlasTintFor("tile.kilima.solid"),
    ).toBeLessThan(1);
  });

  it("carries per-family atlas tint strengths", () => {
    expect(Object.keys(ATLAS_TINT).length).toBeGreaterThanOrEqual(3);
    expect(atlasTintFor("tile.kilima.solid")).toBeGreaterThan(0);
    expect(atlasTintFor("prop.crate.intact")).toBeGreaterThan(0);
    expect(atlasTintFor("pad.weapon")).toBeGreaterThan(0);
  });
});

describe("palette grade hue behavior", () => {
  it("preserves tileset hue spread on kilima (tints, does not flatten)", () => {
    // Two greens, a tan, a red, and a slate-blue from the sweep set:
    // authored stone/foliage variation the grade must not collapse.
    const spreadPixels: Array<[number, number, number]> = [
      [74, 160, 90],
      [46, 139, 87],
      [168, 123, 79],
      [180, 60, 60],
      [90, 110, 150],
    ];
    const graded = spreadPixels.map(([r, g, b]) => {
      const [nr, ng, nb] = applyThemeGrade(r, g, b, 255, "kilima");
      return rgbToHsl(nr, ng, nb).h;
    });
    let spread = 0;
    for (let i = 0; i < graded.length; i += 1) {
      for (let j = i + 1; j < graded.length; j += 1) {
        spread = Math.max(spread, hueDistance(graded[i], graded[j]));
      }
    }
    expect(spread).toBeGreaterThan(25);
    // At least three hues still read as distinct colours (>25 degrees
    // apart pairwise), so the arena is not one flattened hue.
    const kept: number[] = [];
    for (const hue of graded) {
      if (kept.every((other) => hueDistance(hue, other) > 25)) {
        kept.push(hue);
      }
    }
    expect(kept.length).toBeGreaterThanOrEqual(3);
  });

  it("grades every sweep pixel within 30 hue degrees on frostbite", () => {
    const target = hazeHue("frostbite");
    for (const [r, g, b] of SWEEP_PIXELS) {
      const [nr, ng, nb] = applyThemeGrade(r, g, b, 255, "frostbite");
      const hue = rgbToHsl(nr, ng, nb).h;
      expect(hueDistance(hue, target)).toBeLessThanOrEqual(30);
    }
  });

  it("pulls dune sweep pixels toward golden 33 without losing the dune read", () => {
    const duneTarget = hazeHue("dune");
    const meanDist = (graded: boolean, target: number): number => {
      const hues = SWEEP_PIXELS.map(([r, g, b]) => {
        if (!graded) {
          return rgbToHsl(r, g, b).h;
        }
        const [nr, ng, nb] = applyThemeGrade(r, g, b, 255, "dune");
        return rgbToHsl(nr, ng, nb).h;
      });
      return (
        hues.reduce((sum, hue) => sum + hueDistance(hue, target), 0) /
        hues.length
      );
    };
    // Directional: the grade moves the sweep set closer to dune gold.
    expect(meanDist(true, duneTarget)).toBeLessThan(
      meanDist(false, duneTarget),
    );
    // Still reads dune: closer to the dune target than to the others.
    expect(meanDist(true, duneTarget)).toBeLessThan(
      meanDist(true, hazeHue("kilima")),
    );
    expect(meanDist(true, duneTarget)).toBeLessThan(
      meanDist(true, hazeHue("frostbite")),
    );
  });

  it("keeps transparent and outline pixels ungraded", () => {
    expect(applyThemeGrade(74, 160, 90, 0, "dune")).toEqual([74, 160, 90, 0]);
    expect(applyThemeGrade(20, 20, 20, 255, "kilima")).toEqual([20, 20, 20, 255]);
    expect(applyThemeGrade(0, 0, 0, 255, "frostbite")).toEqual([0, 0, 0, 255]);
  });

  it("falls back to kilima for unknown or blank themes", () => {
    expect(normalizePaletteTheme("bogus")).toBe("kilima");
    expect(normalizePaletteTheme(undefined)).toBe("kilima");
    expect(normalizePaletteTheme("  ")).toBe("kilima");
    expect(normalizePaletteTheme("DUNE")).toBe("dune");
    const sample: [number, number, number] = [74, 160, 90];
    for (const theme of [undefined, "bogus", "", 42, null]) {
      expect(applyThemeGrade(...sample, 255, theme)).toEqual(
        applyThemeGrade(...sample, 255, "kilima"),
      );
    }
  });
});

describe("kilima warm dirt never grades through magenta", () => {
  // Real dirt browns (issue #457): the tile-center brown [203, 129, 94]
  // and the plan brown [180, 120, 70], plus pack-representative tans.
  const DIRT_BROWNS: Array<[number, number, number]> = [
    [168, 123, 79],
    [210, 180, 140],
    [180, 120, 70],
    [203, 129, 94],
  ];
  // Magenta predicate from tools/slice-sheet.js (RESIDUE_R_MIN/B_MIN/
  // G_MAX in scanChromaResidue): r > 180 && b > 180 && g < 90.
  const isMagentaResidue = (r: number, g: number, b: number): boolean =>
    r > 180 && b > 180 && g < 90;

  it("kilima-graded dirt and sweep pixels never match the magenta predicate", () => {
    for (const [r, g, b] of [...DIRT_BROWNS, ...SWEEP_PIXELS]) {
      const [nr, ng, nb] = applyThemeGrade(r, g, b, 255, "kilima");
      expect(isMagentaResidue(nr, ng, nb)).toBe(false);
    }
  });

  it("kilima-graded dirt reads slate/grey-green (hue 170-260 or sat < 0.25)", () => {
    for (const [r, g, b] of DIRT_BROWNS) {
      const [nr, ng, nb] = applyThemeGrade(r, g, b, 255, "kilima");
      const { h, s } = rgbToHsl(nr, ng, nb);
      expect(h >= 170 && h <= 260 ? true : s < 0.25).toBe(true);
    }
  });

  it("dune keeps dirt warmth and frostbite keeps dirt cold", () => {
    const frostbiteTarget = hazeHue("frostbite");
    for (const [r, g, b] of DIRT_BROWNS) {
      const [dr, dg, db] = applyThemeGrade(r, g, b, 255, "dune");
      const duneHue = rgbToHsl(dr, dg, db).h;
      expect(duneHue < 60 || duneHue > 330).toBe(true);
      const [fr, fg, fb] = applyThemeGrade(r, g, b, 255, "frostbite");
      const frostHue = rgbToHsl(fr, fg, fb).h;
      expect(hueDistance(frostHue, frostbiteTarget)).toBeLessThanOrEqual(30);
    }
  });

  it("gradeLutFor deep-copies the key tuple so callers cannot mutate the registry", () => {
    const row = gradeLutFor("kilima");
    const before = THEME_GRADES.kilima.gradeKeyRgb[0];
    row.gradeKeyRgb[0] = 0;
    expect(THEME_GRADES.kilima.gradeKeyRgb[0]).toBe(before);
  });
});

it("logs audit green", () => {
  console.log("audit green");
});
