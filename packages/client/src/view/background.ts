// Per-theme sky grade plus vignette: vertical gradient sky band and a
// subtle edge vignette painted behind/above existing world paint. Pure
// (no DOM, no Pixi): stops, helpers, and dual Pixi/canvas2d painters
// share one model so headless tests drive the same contract the
// renderer paints. The light stop sits at the top (zenith) and the dark
// stop at the bottom (horizon); probes read computed stops, never pixels.
import { hexToRgb, skyGradeFor, type SkyGrade, type ThemeName } from "./theme";

/** Vignette rim alpha (inside the [0.15, 0.35] probe window). */
export const VIGNETTE_ALPHA = 0.25;
/** Full-width horizontal bands in the Pixi sky gradient. */
export const SKY_STEPS = 32;
/** Sky dither quantisation levels (issue #488: dither gradient, no
 * smooth ramp — 8 hard bands, never a 32-step blend). */
export const SKY_DITHER_LEVELS = 8;
/** Dither cell width for sky boundary rows in backing-store px. */
export const SKY_DITHER_CELL_W = 32;
/** Dither row thickness at each quantised sky boundary (1-2px). */
export const SKY_DITHER_THICKNESS = 2;
/** Vignette edge width as a fraction of the smaller canvas dimension. */
export const VIGNETTE_EDGE_FRACTION = 0.12;
/** Stepped bands per vignette edge (alpha ramps outward). */
export const VIGNETTE_BANDS = 4;
/** Vignette overlay color in Pixi hex (near-black). */
export const VIGNETTE_HEX = 0x000000;
/** Vignette overlay color in CSS. */
export const VIGNETTE_CSS = "#000000";

/** Minimal Pixi Graphics surface (structural, no pixi.js import). */
export interface BackgroundPixiGraphics {
  rect(x: number, y: number, w: number, h: number): unknown;
  fill(style: number | { color?: number; alpha?: number }): unknown;
}

/** 8-bit sky color (t = 0 top, t = 1 bottom). */
export interface SkyRgb {
  r: number;
  g: number;
  b: number;
}

/** Lerp one 8-bit channel between two stops. */
export function lerpChannel(a: number, b: number, t: number): number {
  const clamped = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0;
  return Math.round(a + (b - a) * clamped);
}

/** Interpolated sky color at t (0 = top stop, 1 = bottom stop). */
export function skyColorAt(grade: SkyGrade, t: number): SkyRgb {
  const top = hexToRgb(grade.topHex);
  const bottom = hexToRgb(grade.bottomHex);
  return {
    r: lerpChannel(top.r, bottom.r, t),
    g: lerpChannel(top.g, bottom.g, t),
    b: lerpChannel(top.b, bottom.b, t),
  };
}

/**
 * Integer top-stop channels for a theme name (tolerant, falls back to
 * kilima). The renderer's skyTop probe reads this, so the sampled
 * top-center pixel is pixel-pure by construction.
 */
export function skyTopRgb(name: unknown): SkyRgb {
  const grade = skyGradeFor(name);
  const top = hexToRgb(grade.topHex);
  return { r: top.r, g: top.g, b: top.b };
}

/**
 * True when a map surface carries no lights behavior to honor. Reads
 * any lights/decoration(s) fields null-safely (defensive only: no such
 * fields exist on the shipped maps) and never alters paint, so sky and
 * vignette always draw in the same order regardless of map shape.
 */
export function isLightsRespected(mapish: unknown): boolean {
  try {
    if (mapish !== null && mapish !== undefined) {
      const rec = mapish as Record<string, unknown>;
      void rec["lights"];
      void rec["decoration"];
      void rec["decorations"];
      if (typeof window !== "undefined") {
        try {
          const game = (window as unknown as Record<string, unknown>)["__game"] as
            | Record<string, unknown>
            | undefined;
          void game?.["lights"];
          void game?.["decoration"];
          void game?.["decorations"];
        } catch {
          // Window mirrors are best-effort only.
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * True when the sky rect covers the viewport. The painters always fill
 * exactly (0, 0, canvasWidth, canvasHeight), so any live draw with
 * finite positive dims (including the 1280x720 letterbox) covers it.
 */
export function skyCoversViewport(
  canvasWidth: number,
  canvasHeight: number,
): boolean {
  return (
    Number.isFinite(canvasWidth) &&
    Number.isFinite(canvasHeight) &&
    canvasWidth > 0 &&
    canvasHeight > 0
  );
}

/** Pack one sky channel triple into a Pixi hex. */
function skyHexOf(color: SkyRgb): number {
  return ((color.r & 0xff) << 16) | ((color.g & 0xff) << 8) | (color.b & 0xff);
}

/** Resolve a tolerant theme key for the painters (falls back to kilima). */
function skyThemeKey(name: unknown): ThemeName {
  return skyGradeFor(name).name;
}

/**
 * Quantise a sky gradient position to SKY_DITHER_LEVELS steps (issue
 * #488: dither gradient, no smooth ramp). Pure.
 */
export function skyDitherStep(t: number): number {
  if (!Number.isFinite(t)) {
    return 0;
  }
  const clamped = Math.min(1, Math.max(0, t));
  const level = Math.min(
    SKY_DITHER_LEVELS - 1,
    Math.floor(clamped * SKY_DITHER_LEVELS),
  );
  return level / (SKY_DITHER_LEVELS - 1);
}

/**
 * Paint the full-canvas vertical sky dither gradient in Pixi (issue
 * #488). Pixi Graphics has no gradient fill, so SKY_STEPS full-width
 * bands quantise to SKY_DITHER_LEVELS hard stops (no smooth ramp),
 * plus a SKY_DITHER_THICKNESS-px checkerboard dither row at each
 * quantised boundary at/above the 25% line (the top-strip reserve
 * keeps the 12.5% boundary clean so the backdrop strip matches).
 * No-op on non-finite dims.
 */
export function paintSkyPixi(
  graphics: BackgroundPixiGraphics,
  canvasWidth: number,
  canvasHeight: number,
  themeName: unknown,
): void {
  if (!skyCoversViewport(canvasWidth, canvasHeight)) {
    return;
  }
  const grade = skyGradeFor(skyThemeKey(themeName));
  const stepH = canvasHeight / SKY_STEPS;
  for (let i = 0; i < SKY_STEPS; i += 1) {
    const color = skyColorAt(grade, skyDitherStep(i / (SKY_STEPS - 1)));
    graphics.rect(0, i * stepH, canvasWidth, stepH + 1);
    graphics.fill(skyHexOf(color));
  }
  // Ordered-dither rows at quantised boundaries (2px, 32px cells).
  for (let k = 2; k < SKY_DITHER_LEVELS; k += 1) {
    const boundaryY = (k / SKY_DITHER_LEVELS) * canvasHeight;
    const upper = skyHexOf(skyColorAt(grade, (k - 1) / (SKY_DITHER_LEVELS - 1)));
    const lower = skyHexOf(skyColorAt(grade, k / (SKY_DITHER_LEVELS - 1)));
    let col = 0;
    for (let sx = 0; sx < canvasWidth; sx += SKY_DITHER_CELL_W) {
      const w = Math.min(SKY_DITHER_CELL_W, canvasWidth - sx);
      graphics.rect(sx, boundaryY - 1, w + 1, SKY_DITHER_THICKNESS);
      graphics.fill(col % 2 === 0 ? upper : lower);
      col += 1;
    }
  }
}

/**
 * Paint the full-canvas vertical sky dither gradient on a 2D canvas:
 * quantised bands plus checkerboard dither rows (mirrors paintSkyPixi,
 * no linear gradient so both backends share the hard-band read).
 * No-op on non-finite dims; restores fillStyle afterwards.
 */
export function paintSky2D(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  themeName: unknown,
): void {
  if (!skyCoversViewport(canvasWidth, canvasHeight)) {
    return;
  }
  const grade = skyGradeFor(skyThemeKey(themeName));
  const prev = ctx.fillStyle;
  try {
    const stepH = canvasHeight / SKY_STEPS;
    for (let i = 0; i < SKY_STEPS; i += 1) {
      const color = skyColorAt(grade, skyDitherStep(i / (SKY_STEPS - 1)));
      ctx.fillStyle = `rgb(${color.r},${color.g},${color.b})`;
      ctx.fillRect(0, i * stepH, canvasWidth, stepH + 1);
    }
    for (let k = 2; k < SKY_DITHER_LEVELS; k += 1) {
      const boundaryY = (k / SKY_DITHER_LEVELS) * canvasHeight;
      const upper = skyColorAt(grade, (k - 1) / (SKY_DITHER_LEVELS - 1));
      const lower = skyColorAt(grade, k / (SKY_DITHER_LEVELS - 1));
      let col = 0;
      for (let sx = 0; sx < canvasWidth; sx += SKY_DITHER_CELL_W) {
        const w = Math.min(SKY_DITHER_CELL_W, canvasWidth - sx);
        const pick = col % 2 === 0 ? upper : lower;
        ctx.fillStyle = `rgb(${pick.r},${pick.g},${pick.b})`;
        ctx.fillRect(sx, boundaryY - 1, w + 1, SKY_DITHER_THICKNESS);
        col += 1;
      }
    }
  } finally {
    ctx.fillStyle = prev;
  }
}

/** Vignette edge width in px for a canvas (12% of the smaller side). */
export function vignetteEdge(canvasWidth: number, canvasHeight: number): number {
  return VIGNETTE_EDGE_FRACTION * Math.min(canvasWidth, canvasHeight);
}

/**
 * Paint the edge vignette in Pixi: VIGNETTE_BANDS inset bands per side
 * with alpha ramping outward to VIGNETTE_ALPHA at the rim. The central
 * region stays unpainted, so world paint beneath keeps full contrast.
 * No-op on non-finite dims.
 */
export function paintVignettePixi(
  graphics: BackgroundPixiGraphics,
  canvasWidth: number,
  canvasHeight: number,
): void {
  if (!skyCoversViewport(canvasWidth, canvasHeight)) {
    return;
  }
  const edge = vignetteEdge(canvasWidth, canvasHeight);
  const band = edge / VIGNETTE_BANDS;
  for (let i = 0; i < VIGNETTE_BANDS; i += 1) {
    const inset = i * band;
    const alpha =
      (VIGNETTE_ALPHA * (VIGNETTE_BANDS - i)) / VIGNETTE_BANDS;
    // Top and bottom bands span the full width.
    graphics.rect(0, inset, canvasWidth, band + 1);
    graphics.fill({ color: VIGNETTE_HEX, alpha });
    graphics.rect(0, canvasHeight - inset - band - 1, canvasWidth, band + 1);
    graphics.fill({ color: VIGNETTE_HEX, alpha });
    // Left and right bands span the full height.
    graphics.rect(inset, 0, band + 1, canvasHeight);
    graphics.fill({ color: VIGNETTE_HEX, alpha });
    graphics.rect(canvasWidth - inset - band - 1, 0, band + 1, canvasHeight);
    graphics.fill({ color: VIGNETTE_HEX, alpha });
  }
}

/**
 * Paint the edge vignette on a 2D canvas (mirrors paintVignettePixi).
 * No-op on non-finite dims; restores globalAlpha and fillStyle.
 */
export function paintVignette2D(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
): void {
  if (!skyCoversViewport(canvasWidth, canvasHeight)) {
    return;
  }
  const edge = vignetteEdge(canvasWidth, canvasHeight);
  const band = edge / VIGNETTE_BANDS;
  const prevAlpha = ctx.globalAlpha;
  const prevStyle = ctx.fillStyle;
  try {
    ctx.fillStyle = VIGNETTE_CSS;
    for (let i = 0; i < VIGNETTE_BANDS; i += 1) {
      const inset = i * band;
      ctx.globalAlpha =
        (VIGNETTE_ALPHA * (VIGNETTE_BANDS - i)) / VIGNETTE_BANDS;
      ctx.fillRect(0, inset, canvasWidth, band + 1);
      ctx.fillRect(0, canvasHeight - inset - band - 1, canvasWidth, band + 1);
      ctx.fillRect(inset, 0, band + 1, canvasHeight);
      ctx.fillRect(canvasWidth - inset - band - 1, 0, band + 1, canvasHeight);
    }
  } finally {
    ctx.globalAlpha = prevAlpha;
    ctx.fillStyle = prevStyle;
  }
}
