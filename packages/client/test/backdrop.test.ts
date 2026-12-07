// Per-theme parallax backdrop contract: factors, wrapped offsets,
// luminance profile, painter coverage, and per-theme distinctness.
// Mirrors background.test.ts stub style without touching the DOM or Pixi.
import { afterEach, describe, expect, it } from "vitest";
import {
  luminanceOfHex,
  skyGradeFor,
  THEME_BACKDROP_LAYERS,
} from "../src/view/theme";
import { skyTopRgb } from "../src/view/background";
import {
  BACKDROP_LAYER_FACTORS,
  BACKDROP_PALETTES,
  BACKDROP_SLICE_W,
  BACKDROP_TILE_GAP,
  backdropLayersFor,
  backdropLayerTileGap,
  backdropLayersStayBehindKit,
  backdropOffsetX,
  backdropPaletteFor,
  backdropShiftX,
  backdropThemeFor,
  CLOUD_PARALLAX,
  CLOUD_PERIOD,
  FAR_PARALLAX,
  FAR_PERIOD,
  FORE_PARALLAX,
  FORE_PERIOD,
  FROST_BEACON_CSS,
  FROST_BEACON_HEX,
  FROST_SNOW_CSS,
  FROST_SNOW_HEX,
  HAZE_DITHER_THICKNESS,
  HAZE_HEIGHT_FRACTION,
  HAZE_LIFT,
  HAZE_TOP_FRACTION,
  KILIMA_SUN_CSS,
  KILIMA_SUN_HEX,
  MID_PARALLAX,
  MID_PERIOD,
  SKY_PARALLAX,
  TOP_RESERVE_FRACTION,
  backdropLuminanceProfile,
  hazeLiftPasses,
  paintBackdrop2D,
  paintBackdropPixi,
  skyDitherStep,
  type BackdropPixiGraphics,
} from "../src/view/backdrop";

/** Recording Pixi graphics stub (rect/fill only). */
function stubGraphics(): BackdropPixiGraphics & {
  rects: { x: number; y: number; w: number; h: number }[];
  fills: (number | { color?: number; alpha?: number })[];
} {
  const rects: { x: number; y: number; w: number; h: number }[] = [];
  const fills: (number | { color?: number; alpha?: number })[] = [];
  return {
    rects,
    fills,
    rect(x: number, y: number, w: number, h: number): unknown {
      rects.push({ x, y, w, h });
      return undefined;
    },
    fill(style: number | { color?: number; alpha?: number }): unknown {
      fills.push(style);
      return undefined;
    },
  };
}

/** Minimal 2D canvas stub (fillRect + fillStyle recording). */
function stubCtx(): {
  ctx: CanvasRenderingContext2D;
  rects: { x: number; y: number; w: number; h: number }[];
  styles: string[];
} {
  const rects: { x: number; y: number; w: number; h: number }[] = [];
  const styles: string[] = [];
  let current = "#000000";
  const ctx = {
    get fillStyle(): string {
      return current;
    },
    set fillStyle(value: string) {
      current = String(value);
    },
    fillRect(x: number, y: number, w: number, h: number): void {
      rects.push({ x, y, w, h });
      styles.push(current);
    },
    createLinearGradient(): unknown {
      return { addColorStop(): void {} };
    },
  } as unknown as CanvasRenderingContext2D;
  return { ctx, rects, styles };
}

afterEach(() => {
  delete (globalThis as unknown as Record<string, unknown>)["window"];
});

describe("parallax factors and offsets", () => {
  it("pins the five-layer fractional camera rates (issue #488)", () => {
    expect(SKY_PARALLAX).toBe(0.0);
    expect(CLOUD_PARALLAX).toBe(0.05);
    expect(FAR_PARALLAX).toBe(0.15);
    expect(MID_PARALLAX).toBe(0.35);
    expect(FORE_PARALLAX).toBe(0.7);
    expect(BACKDROP_LAYER_FACTORS).toEqual({
      sky: 0.0,
      clouds: 0.05,
      far: 0.15,
      mid: 0.35,
      foreground: 0.7,
    });
    expect(HAZE_LIFT).toBe(1.1);
  });

  it("shifts sky 0, clouds 10, far 30, mid 70, foreground 140 for 200px", () => {
    expect(backdropShiftX(0, 200, SKY_PARALLAX, 1)).toBeCloseTo(0, 10);
    expect(backdropShiftX(0, 200, CLOUD_PARALLAX, CLOUD_PERIOD)).toBeCloseTo(10, 10);
    expect(backdropShiftX(0, 200, FAR_PARALLAX, FAR_PERIOD)).toBeCloseTo(30, 10);
    expect(backdropShiftX(0, 200, MID_PARALLAX, MID_PERIOD)).toBeCloseTo(70, 10);
    expect(backdropShiftX(0, 200, FORE_PARALLAX, FORE_PERIOD)).toBeCloseTo(140, 10);
    // Play layer never fights the dressing: the fastest dressing layer
    // (0.7) still lags the play layer (1.0).
    expect(FORE_PARALLAX).toBeLessThan(1.0);
    expect(SKY_PARALLAX).toBeLessThan(CLOUD_PARALLAX);
    expect(CLOUD_PARALLAX).toBeLessThan(FAR_PARALLAX);
    expect(FAR_PARALLAX).toBeLessThan(MID_PARALLAX);
    expect(MID_PARALLAX).toBeLessThan(FORE_PARALLAX);
  });

  it("wraps offsets by positive modulo", () => {
    expect(backdropOffsetX(0, FAR_PARALLAX, FAR_PERIOD)).toBe(0);
    expect(backdropOffsetX(200, SKY_PARALLAX, 1)).toBe(0);
    // Negative cam side stays in [0, period).
    const neg = backdropOffsetX(-200, FAR_PARALLAX, FAR_PERIOD);
    expect(neg).toBeGreaterThanOrEqual(0);
    expect(neg).toBeLessThan(FAR_PERIOD);
    expect(neg).toBeCloseTo(30, 10);
    // Wrap seam: one full period of camera travel returns to the seam.
    const seam = backdropOffsetX(FAR_PERIOD / FAR_PARALLAX, FAR_PARALLAX, FAR_PERIOD);
    expect(seam).toBeCloseTo(0, 10);
    // Period-sized shift is seamless (minimal distance 0).
    expect(backdropShiftX(0, FAR_PERIOD / FAR_PARALLAX, FAR_PARALLAX, FAR_PERIOD)).toBeCloseTo(
      0,
      10,
    );
    // Non-finite inputs read 0, never NaN.
    expect(backdropOffsetX(Number.NaN, FAR_PARALLAX, FAR_PERIOD)).toBe(0);
    expect(backdropOffsetX(10, FAR_PARALLAX, 0)).toBe(0);
    expect(backdropOffsetX(10, FAR_PARALLAX, -4)).toBe(0);
  });

  it("quantises the sky dither gradient (no smooth ramp)", () => {
    expect(skyDitherStep(0)).toBe(0);
    expect(skyDitherStep(1)).toBe(1);
    const mid = skyDitherStep(0.5);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    // Only SKY_DITHER_LEVELS distinct stops across the full ramp.
    const stops = new Set(
      Array.from({ length: 33 }, (_, i) => skyDitherStep(i / 32)),
    );
    expect(stops.size).toBeLessThanOrEqual(8);
    expect(stops.size).toBeGreaterThan(1);
  });
});

describe("luminance profile", () => {
  it("decreases top to foreground over five bands then lifts the haze", () => {
    for (const name of ["kilima", "dune", "frostbite"] as const) {
      const profile = backdropLuminanceProfile(name);
      expect(profile.theme).toBe(name);
      expect(profile.top).toBeGreaterThan(profile.clouds);
      expect(profile.clouds).toBeGreaterThan(profile.far);
      expect(profile.far).toBeGreaterThan(profile.mid);
      expect(profile.mid).toBeGreaterThan(profile.foreground);
      expect(profile.haze / profile.mid).toBeGreaterThanOrEqual(HAZE_LIFT);
      expect(hazeLiftPasses(name)).toBe(true);
      // Spot-check the Rec.601 helper agrees with the palette entries.
      expect(profile.far).toBeCloseTo(luminanceOfHex(BACKDROP_PALETTES[name].farHex), 10);
      expect(profile.mid).toBeCloseTo(luminanceOfHex(BACKDROP_PALETTES[name].midHex), 10);
      expect(profile.clouds).toBeCloseTo(luminanceOfHex(BACKDROP_PALETTES[name].cloudHex), 10);
      expect(profile.foreground).toBeCloseTo(
        luminanceOfHex(BACKDROP_PALETTES[name].foreHex),
        10,
      );
    }
  });

  it("keeps every non-haze layer 18/255 behind the platform tiles", () => {
    expect(BACKDROP_TILE_GAP).toBe(18);
    for (const name of ["kilima", "dune", "frostbite"] as const) {
      expect(backdropLayersStayBehindKit(name)).toBe(true);
      const palette = BACKDROP_PALETTES[name];
      for (const hex of [palette.cloudHex, palette.farHex, palette.midHex, palette.foreHex]) {
        expect(backdropLayerTileGap(hex, name)).toBeGreaterThanOrEqual(18);
      }
    }
  });

  it("keeps every haze lift above the 1.10 floor", () => {
    expect(hazeLiftPasses("kilima")).toBe(true);
    expect(hazeLiftPasses("dune")).toBe(true);
    expect(hazeLiftPasses("frostbite")).toBe(true);
  });
});

describe("theme resolution", () => {
  it("falls back to kilima tolerantly", () => {
    expect(backdropThemeFor("DUNE")).toBe("dune");
    expect(backdropThemeFor(" frostbite ")).toBe("frostbite");
    expect(backdropThemeFor("bogus")).toBe("kilima");
    expect(backdropThemeFor(undefined)).toBe("kilima");
    expect(backdropPaletteFor("bogus").name).toBe("kilima");
    expect(backdropPaletteFor(undefined).farHex).toBe(BACKDROP_PALETTES.kilima.farHex);
    const first = backdropPaletteFor("dune");
    const second = backdropPaletteFor("dune");
    expect(first).not.toBe(second);
    expect(first).toEqual(second);
  });

  it("ships distinct per-theme palettes and seeds", () => {
    expect(BACKDROP_PALETTES.frostbite.farHex).not.toBe(BACKDROP_PALETTES.kilima.farHex);
    expect(BACKDROP_PALETTES.frostbite.midHex).not.toBe(BACKDROP_PALETTES.kilima.midHex);
    expect(BACKDROP_PALETTES.frostbite.hazeHex).not.toBe(BACKDROP_PALETTES.kilima.hazeHex);
    expect(BACKDROP_PALETTES.frostbite.seed).not.toBe(BACKDROP_PALETTES.kilima.seed);
    expect(BACKDROP_PALETTES.dune.seed).not.toBe(BACKDROP_PALETTES.kilima.seed);
  });
});

describe("backdrop layer registry", () => {
  it("declares the exact five layers per theme (issue #488)", () => {
    expect(backdropLayersFor("kilima")).toEqual([
      "sky",
      "cloud-bank",
      "far-savanna",
      "mid-savanna",
      "foreground-acacia",
    ]);
    expect(backdropLayersFor("dune")).toEqual([
      "sky",
      "cloud-bank",
      "dune-far",
      "dune-mid",
      "foreground-refinery",
    ]);
    expect(backdropLayersFor("frostbite")).toEqual([
      "sky",
      "cloud-bank",
      "far-ridge",
      "mid-ridge",
      "foreground-gantry",
    ]);
    for (const name of ["kilima", "dune", "frostbite"] as const) {
      expect(backdropLayersFor(name)).toHaveLength(5);
    }
  });

  it("contains the probe ids per map and never city", () => {
    expect(backdropLayersFor("kilima")).toContain("cloud-bank");
    expect(backdropLayersFor("kilima")).toContain("far-savanna");
    expect(backdropLayersFor("kilima")).toContain("foreground-acacia");
    expect(backdropLayersFor("dune")).toContain("dune-far");
    expect(backdropLayersFor("dune")).toContain("foreground-refinery");
    expect(backdropLayersFor("frostbite")).toContain("far-ridge");
    expect(backdropLayersFor("frostbite")).toContain("foreground-gantry");
    for (const name of ["kilima", "dune", "frostbite", "bogus", undefined]) {
      expect(backdropLayersFor(name)).not.toContain("city");
      expect(backdropLayersFor(name)).toContain("sky");
      expect(backdropLayersFor(name)).toContain("cloud-bank");
    }
  });

  it("resolves tolerantly with a kilima fallback and fresh copies", () => {
    expect(backdropLayersFor("DUNE")).toEqual(backdropLayersFor("dune"));
    expect(backdropLayersFor(" frostbite ")).toEqual(
      backdropLayersFor("frostbite"),
    );
    expect(backdropLayersFor("bogus")).toEqual(backdropLayersFor("kilima"));
    expect(backdropLayersFor(undefined)).toEqual(backdropLayersFor("kilima"));
    const first = backdropLayersFor("dune");
    const second = backdropLayersFor("dune");
    expect(first).not.toBe(second);
    expect(first).toEqual(second);
    first.push("city");
    expect(backdropLayersFor("dune")).not.toContain("city");
  });

  it("matches the theme-declared registry", () => {
    expect(backdropLayersFor("kilima")).toEqual([
      ...THEME_BACKDROP_LAYERS.kilima,
    ]);
    expect(backdropLayersFor("dune")).toEqual([
      ...THEME_BACKDROP_LAYERS.dune,
    ]);
    expect(backdropLayersFor("frostbite")).toEqual([
      ...THEME_BACKDROP_LAYERS.frostbite,
    ]);
  });
});

describe("backdrop painters", () => {
  it("paints a full-width haze band at 62-72% height", () => {
    for (const name of ["kilima", "dune", "frostbite"] as const) {
      const graphics = stubGraphics();
      paintBackdropPixi(graphics, 0, 320, 640, 360, name);
      const palette = BACKDROP_PALETTES[name];
      const hazeIdx = graphics.fills.findIndex((fill) => fill === palette.hazeHex);
      expect(hazeIdx).toBeGreaterThanOrEqual(0);
      const hazeRect = graphics.rects[hazeIdx];
      expect(hazeRect.x).toBe(0);
      expect(hazeRect.w).toBe(640);
      expect(hazeRect.y).toBeCloseTo(360 * HAZE_TOP_FRACTION, 0);
      expect(hazeRect.h).toBeCloseTo(360 * HAZE_HEIGHT_FRACTION + 1, 0);
      expect(hazeRect.y / 360).toBeGreaterThanOrEqual(0.6);
      expect((hazeRect.y + hazeRect.h) / 360).toBeLessThanOrEqual(0.75);
    }
  });

  it("keeps the top strip as pure sky (first fill is the sky top stop)", () => {
    for (const name of ["kilima", "dune", "frostbite"] as const) {
      const graphics = stubGraphics();
      paintBackdropPixi(graphics, 0, 320, 640, 360, name);
      const top = skyTopRgb(name);
      const first = graphics.fills[0] as number;
      expect((first >> 16) & 0xff).toBe(top.r);
      expect((first >> 8) & 0xff).toBe(top.g);
      expect(first & 0xff).toBe(top.b);
      // No silhouette column starts inside the reserve (peaks below 15%).
      const reserve = 360 * TOP_RESERVE_FRACTION;
      const grade = skyGradeFor(name);
      void grade;
      for (let i = 0; i < graphics.rects.length; i += 1) {
        const fill = graphics.fills[i];
        const rect = graphics.rects[i];
        if (fill === BACKDROP_PALETTES[name].farHex || fill === BACKDROP_PALETTES[name].midHex) {
          expect(rect.y).toBeGreaterThanOrEqual(reserve - 1);
        }
      }
    }
  });

  it("tiles ridgelines across the canvas width", () => {
    const graphics = stubGraphics();
    paintBackdropPixi(graphics, 0, 320, 640, 360, "kilima");
    let covered = 0;
    for (const rect of graphics.rects) {
      covered = Math.max(covered, rect.x + rect.w);
    }
    expect(covered).toBeGreaterThanOrEqual(640);
    // Stepped columns use the slice lattice.
    const slices = graphics.rects.filter(
      (rect, i) =>
        graphics.fills[i] === BACKDROP_PALETTES.kilima.farHex && rect.w === BACKDROP_SLICE_W + 1,
    );
    expect(slices.length).toBeGreaterThan(0);
  });

  it("shifts far and mid columns with the camera", () => {
    const before = stubGraphics();
    const after = stubGraphics();
    paintBackdropPixi(before, 0, 320, 640, 360, "kilima");
    paintBackdropPixi(after, 200, 320, 640, 360, "kilima");
    const farBefore = before.rects
      .filter((rect, i) => before.fills[i] === BACKDROP_PALETTES.kilima.farHex)
      .map((rect) => `${rect.x}:${Math.round(rect.y)}:${Math.round(rect.h)}`);
    const farAfter = after.rects
      .filter((rect, i) => after.fills[i] === BACKDROP_PALETTES.kilima.farHex)
      .map((rect) => `${rect.x}:${Math.round(rect.y)}:${Math.round(rect.h)}`);
    expect(farBefore).not.toEqual(farAfter);
    const midBefore = before.rects
      .filter((rect, i) => before.fills[i] === BACKDROP_PALETTES.kilima.midHex)
      .map((rect) => `${rect.x}:${Math.round(rect.y)}:${Math.round(rect.h)}`);
    const midAfter = after.rects
      .filter((rect, i) => after.fills[i] === BACKDROP_PALETTES.kilima.midHex)
      .map((rect) => `${rect.x}:${Math.round(rect.y)}:${Math.round(rect.h)}`);
    expect(midBefore).not.toEqual(midAfter);
  });

  it("paints distinct fills per theme on both backends", () => {
    const kilimaPixi = stubGraphics();
    const frostPixi = stubGraphics();
    paintBackdropPixi(kilimaPixi, 0, 320, 640, 360, "kilima");
    paintBackdropPixi(frostPixi, 0, 320, 640, 360, "frostbite");
    expect(kilimaPixi.fills).not.toEqual(frostPixi.fills);
    const kilima2D = stubCtx();
    const frost2D = stubCtx();
    paintBackdrop2D(kilima2D.ctx, 0, 320, 640, 360, "kilima");
    paintBackdrop2D(frost2D.ctx, 0, 320, 640, 360, "frostbite");
    expect(kilima2D.styles).not.toEqual(frost2D.styles);
    // Haze fills differ across themes on both painters.
    expect(kilimaPixi.fills).toContain(BACKDROP_PALETTES.kilima.hazeHex);
    expect(frostPixi.fills).toContain(BACKDROP_PALETTES.frostbite.hazeHex);
    expect(kilima2D.styles).toContain(BACKDROP_PALETTES.kilima.hazeCss);
    expect(frost2D.styles).toContain(BACKDROP_PALETTES.frostbite.hazeCss);
  });

  it("paints the 2D haze band full-width at the expected fraction", () => {
    const stub = stubCtx();
    paintBackdrop2D(stub.ctx, 0, 320, 640, 360, "dune");
    const hazeIdx = stub.styles.findIndex((style) => style === BACKDROP_PALETTES.dune.hazeCss);
    expect(hazeIdx).toBeGreaterThanOrEqual(0);
    const hazeRect = stub.rects[hazeIdx];
    expect(hazeRect.x).toBe(0);
    expect(hazeRect.w).toBe(640);
    expect(hazeRect.y).toBeCloseTo(360 * HAZE_TOP_FRACTION, 0);
    // 2D painter restores the caller's fillStyle.
    expect(stub.ctx.fillStyle).toBe("#000000");
  });

  it("falls back to kilima fills for unknown themes", () => {
    const bogus = stubGraphics();
    const kilima = stubGraphics();
    paintBackdropPixi(bogus, 0, 320, 640, 360, "bogus-theme");
    paintBackdropPixi(kilima, 0, 320, 640, 360, "kilima");
    expect(bogus.fills).toEqual(kilima.fills);
    expect(bogus.rects).toEqual(kilima.rects);
  });

  it("no-ops on non-finite dims", () => {
    const graphics = stubGraphics();
    paintBackdropPixi(graphics, 0, 0, 0, 360, "kilima");
    paintBackdropPixi(graphics, 0, 0, Number.NaN, 360, "kilima");
    paintBackdropPixi(graphics, 0, 0, 640, -1, "kilima");
    expect(graphics.rects).toHaveLength(0);
    const stub = stubCtx();
    paintBackdrop2D(stub.ctx, 0, 0, 0, 360, "kilima");
    paintBackdrop2D(stub.ctx, 0, 0, 640, Number.NaN, "kilima");
    expect(stub.rects).toHaveLength(0);
  });
});

describe("theme silhouette ornaments", () => {
  it("paints a kilima sun disc and acacias (absent on other themes)", () => {
    const kilima = stubGraphics();
    paintBackdropPixi(kilima, 0, 320, 640, 360, "kilima");
    expect(kilima.fills).toContain(KILIMA_SUN_HEX);
    const dune = stubGraphics();
    paintBackdropPixi(dune, 0, 320, 640, 360, "dune");
    expect(dune.fills).not.toContain(KILIMA_SUN_HEX);
    const frostbite = stubGraphics();
    paintBackdropPixi(frostbite, 0, 320, 640, 360, "frostbite");
    expect(frostbite.fills).not.toContain(KILIMA_SUN_HEX);
    // 2D twin paints the same sun fill.
    const kilima2D = stubCtx();
    paintBackdrop2D(kilima2D.ctx, 0, 320, 640, 360, "kilima");
    expect(kilima2D.styles).toContain(KILIMA_SUN_CSS);
  });

  it("paints dune chimneys with haze plumes and no city blocks", () => {
    const dune = stubGraphics();
    paintBackdropPixi(dune, 0, 320, 640, 360, "dune");
    const plumes = dune.fills.filter(
      (fill): fill is { color?: number; alpha?: number } =>
        typeof fill === "object" &&
        (fill as { color?: number }).color ===
          BACKDROP_PALETTES.dune.hazeHex,
    );
    expect(plumes).toHaveLength(3);
    // The extra dune swell ridgeline adds far columns over the base ridge.
    const kilima = stubGraphics();
    paintBackdropPixi(kilima, 0, 320, 640, 360, "kilima");
    const duneFar = dune.rects.filter(
      (rect, i) => dune.fills[i] === BACKDROP_PALETTES.dune.farHex,
    );
    const kilimaFar = kilima.rects.filter(
      (rect, i) => kilima.fills[i] === BACKDROP_PALETTES.kilima.farHex,
    );
    expect(duneFar.length).toBeGreaterThan(kilimaFar.length);
  });

  it("paints frostbite aurora bands, antenna beacons, and snow", () => {
    const frostbite = stubGraphics();
    paintBackdropPixi(frostbite, 0, 320, 640, 360, "frostbite");
    const bands = frostbite.fills.filter((fill) => typeof fill === "object");
    expect(bands).toHaveLength(3);
    expect(frostbite.fills).toContain(FROST_BEACON_HEX);
    expect(frostbite.fills).toContain(FROST_SNOW_HEX);
    const kilima = stubGraphics();
    paintBackdropPixi(kilima, 0, 320, 640, 360, "kilima");
    expect(kilima.fills).not.toContain(FROST_BEACON_HEX);
    expect(kilima.fills).not.toContain(FROST_SNOW_HEX);
    expect(kilima.fills.filter((fill) => typeof fill === "object")).toHaveLength(
      0,
    );
    // 2D twin paints the same beacon and snow fills.
    const frostbite2D = stubCtx();
    paintBackdrop2D(frostbite2D.ctx, 0, 320, 640, 360, "frostbite");
    expect(frostbite2D.styles).toContain(FROST_BEACON_CSS);
    expect(frostbite2D.styles).toContain(FROST_SNOW_CSS);
  });

  it("keeps Pixi+2D rect parity and haze fills per theme", () => {
    for (const name of ["kilima", "dune", "frostbite"] as const) {
      const pixi = stubGraphics();
      paintBackdropPixi(pixi, 120, 320, 640, 360, name);
      const two = stubCtx();
      paintBackdrop2D(two.ctx, 120, 320, 640, 360, name);
      expect(two.rects).toEqual(pixi.rects);
      expect(pixi.fills).toContain(BACKDROP_PALETTES[name].hazeHex);
      expect(two.styles).toContain(BACKDROP_PALETTES[name].hazeCss);
    }
  });

  it("keeps every silhouette below the top-strip reserve", () => {
    for (const name of ["kilima", "dune", "frostbite"] as const) {
      const graphics = stubGraphics();
      paintBackdropPixi(graphics, 0, 320, 640, 360, name);
      const palette = BACKDROP_PALETTES[name];
      const reserve = 360 * TOP_RESERVE_FRACTION;
      const silhouettes = new Set<number>([
        palette.cloudHex,
        palette.farHex,
        palette.midHex,
        palette.foreHex,
        KILIMA_SUN_HEX,
        FROST_BEACON_HEX,
        FROST_SNOW_HEX,
      ]);
      for (let i = 0; i < graphics.rects.length; i += 1) {
        const fill = graphics.fills[i];
        if (typeof fill === "object" || silhouettes.has(fill as number)) {
          expect(graphics.rects[i].y).toBeGreaterThanOrEqual(reserve - 1);
        }
      }
    }
  });
});

describe("five-layer depth (issue #488)", () => {
  it("paints the cloud bank between sky and far ridge", () => {
    for (const name of ["kilima", "dune", "frostbite"] as const) {
      const graphics = stubGraphics();
      paintBackdropPixi(graphics, 0, 320, 640, 360, name);
      const palette = BACKDROP_PALETTES[name];
      const cloudIdx = graphics.fills.findIndex((fill) => fill === palette.cloudHex);
      expect(cloudIdx).toBeGreaterThanOrEqual(0);
      const cloudRect = graphics.rects[cloudIdx];
      // Bank sits in the sky band, above the far ridge base.
      expect(cloudRect.y).toBeGreaterThanOrEqual(360 * TOP_RESERVE_FRACTION);
      expect(cloudRect.y).toBeLessThan(360 * HAZE_TOP_FRACTION);
      // 2D twin paints the same cloud fill.
      const two = stubCtx();
      paintBackdrop2D(two.ctx, 0, 320, 640, 360, name);
      expect(two.styles).toContain(palette.cloudCss);
    }
  });

  it("paints the foreground behind the mid ridge at the bottom strip", () => {
    for (const name of ["kilima", "dune", "frostbite"] as const) {
      const graphics = stubGraphics();
      paintBackdropPixi(graphics, 0, 320, 640, 360, name);
      const palette = BACKDROP_PALETTES[name];
      const foreIdx = graphics.fills.findIndex((fill) => fill === palette.foreHex);
      expect(foreIdx).toBeGreaterThanOrEqual(0);
      const foreRect = graphics.rects[foreIdx];
      // Foreground grounds near the canvas bottom, below the mid base.
      expect(foreRect.y + foreRect.h).toBeGreaterThan(360 * 0.9);
      // 2D twin paints the same foreground fill.
      const two = stubCtx();
      paintBackdrop2D(two.ctx, 0, 320, 640, 360, name);
      expect(two.styles).toContain(palette.foreCss);
    }
  });

  it("scrolls clouds and foreground at 0.05 and 0.7", () => {
    const before = stubGraphics();
    const after = stubGraphics();
    paintBackdropPixi(before, 0, 320, 640, 360, "kilima");
    paintBackdropPixi(after, 200, 320, 640, 360, "kilima");
    for (const hex of [BACKDROP_PALETTES.kilima.cloudHex, BACKDROP_PALETTES.kilima.foreHex]) {
      const a = before.rects
        .filter((rect, i) => before.fills[i] === hex)
        .map((rect) => `${Math.round(rect.x)}:${Math.round(rect.y)}`);
      const b = after.rects
        .filter((rect, i) => after.fills[i] === hex)
        .map((rect) => `${Math.round(rect.x)}:${Math.round(rect.y)}`);
      expect(a).not.toEqual(b);
    }
    expect(backdropShiftX(0, 200, CLOUD_PARALLAX, CLOUD_PERIOD)).toBeCloseTo(10, 0);
    expect(backdropShiftX(0, 200, FORE_PARALLAX, FORE_PERIOD)).toBeCloseTo(140, 0);
  });

  it("paints 1-2px haze dither bands at each ridge base", () => {
    for (const name of ["kilima", "dune", "frostbite"] as const) {
      const graphics = stubGraphics();
      paintBackdropPixi(graphics, 0, 320, 640, 360, name);
      const palette = BACKDROP_PALETTES[name];
      const ditherRects = graphics.rects.filter(
        (rect, i) =>
          graphics.fills[i] === palette.hazeHex &&
          rect.h <= HAZE_DITHER_THICKNESS + 1 &&
          rect.w < 640,
      );
      // Two ridge bases x ~80 cells each: well over a dozen dither cells.
      expect(ditherRects.length).toBeGreaterThan(12);
      // 2D twin paints the same dither fills.
      const two = stubCtx();
      paintBackdrop2D(two.ctx, 0, 320, 640, 360, name);
      const ditherStyles = two.rects.filter(
        (rect, i) => two.styles[i] === palette.hazeCss && rect.h <= HAZE_DITHER_THICKNESS + 1 && rect.w < 640,
      );
      expect(ditherStyles.length).toBeGreaterThan(12);
    }
  });

  it("samples five distinguishable bands down a vertical strip", () => {
    for (const name of ["kilima", "dune", "frostbite"] as const) {
      const profile = backdropLuminanceProfile(name);
      const bands = [profile.top, profile.clouds, profile.far, profile.mid, profile.foreground];
      // Five strictly decreasing bands: sky, clouds, far, mid, foreground.
      for (let i = 0; i < bands.length - 1; i += 1) {
        expect(bands[i]).toBeGreaterThan(bands[i + 1]);
      }
      const distinct = new Set(bands.map((lum) => Math.round(lum)));
      expect(distinct.size).toBeGreaterThanOrEqual(4);
    }
  });
});
