// Backwall de-noise (issue #421): the palette stays at 60% for the
// theme tests while the painted quad dims once more and the vendor
// pattern fades, so solids read in front.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { THEMES } from "../src/view/theme";
import {
  BACKWALL_DENOISE_DIM,
  BACKWALL_PATTERN_ALPHA,
  denoisedBackwallCss,
  denoisedBackwallHex,
} from "../src/view/tiles";

describe("backwall de-noise constants", () => {
  it("pins the dim factor and pattern alpha", () => {
    expect(BACKWALL_DENOISE_DIM).toBeCloseTo(0.75, 5);
    expect(BACKWALL_PATTERN_ALPHA).toBeCloseTo(0.35, 5);
  });

  it("dims every theme backwall below its palette quad", () => {
    for (const name of ["kilima", "dune", "frostbite"] as const) {
      const palette = THEMES[name].backwallHex;
      const dimmed = denoisedBackwallHex(palette);
      expect(dimmed).not.toBe(palette);
      const pr = (palette >> 16) & 0xff;
      const pg = (palette >> 8) & 0xff;
      const pb = palette & 0xff;
      const dr = (dimmed >> 16) & 0xff;
      const dg = (dimmed >> 8) & 0xff;
      const db = dimmed & 0xff;
      expect(dr).toBeLessThanOrEqual(pr);
      expect(dg).toBeLessThanOrEqual(pg);
      expect(db).toBeLessThanOrEqual(pb);
      expect(dr + dg + db).toBeLessThan(pr + pg + pb);
    }
  });

  it("mirrors the dimmed hex in CSS", () => {
    for (const name of ["kilima", "dune", "frostbite"] as const) {
      const css = THEMES[name].backwall;
      const dimmedCss = denoisedBackwallCss(css);
      expect(dimmedCss).toMatch(/^#[0-9a-f]{6}$/);
      const hex = Number.parseInt(dimmedCss.slice(1), 16);
      expect(hex).toBe(denoisedBackwallHex(THEMES[name].backwallHex));
    }
    expect(denoisedBackwallCss("bogus")).toBe("#000000");
  });
});

describe("backwall de-noise wiring (source)", () => {
  const rendererSrc = readFileSync(
    join(__dirname, "..", "src", "renderer", "index.ts"),
    "utf8",
  );

  it("paints dimmed quads and fades the pattern overlay", () => {
    expect(rendererSrc).toContain("denoisedBackwallHex");
    expect(rendererSrc).toContain("denoisedBackwallCss");
    expect(rendererSrc).toContain("BACKWALL_PATTERN_ALPHA");
  });
});
