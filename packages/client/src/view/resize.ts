// Responsive viewport-fill sizing for the client canvas (issue #459).
// Pure math (unit-testable under node like camera.ts) plus a thin DOM
// applier (null-safe handles like the setDisplay idiom in settings.ts).
// The stage fills the viewport (zero bars); the backing store expands
// past 640x360 on off-16:9 windows at the uniform scale so pixels stay
// square and the camera shows more world instead of stretching.

/** Logical sim/camera coordinate width in px (fixed backing store). */
export const BASE_W = 640;
/** Logical sim/camera coordinate height in px (fixed backing store). */
export const BASE_H = 360;
/** Max renderer pixel ratio (perf guardrail for fill-rate budget). */
export const MAX_DPR = 2;

/** Integer CSS letterbox size in px. */
export interface LetterboxSize {
  width: number;
  height: number;
}

/**
 * Compute the largest integer 16:9 (BASE_W x BASE_H) CSS box that fits
 * inside the viewport, preserving aspect. Non-finite or sub-1 inputs
 * clamp to >= 1 so the result is always a finite usable box.
 * Kept for the letterbox unit contract; the live stage fills the
 * viewport instead (issue #459: computeFillSize + computeBackingStore
 * below), so this helper is no longer wired into main.ts.
 */
export function computeLetterboxFit(
  viewportW: number,
  viewportH: number,
): LetterboxSize {
  const vw =
    Number.isFinite(viewportW) && viewportW > 0 ? viewportW : 1;
  const vh =
    Number.isFinite(viewportH) && viewportH > 0 ? viewportH : 1;
  const scale = Math.min(vw / BASE_W, vh / BASE_H);
  const width = Math.max(1, Math.floor(vw <= 0 ? 1 : BASE_W * scale));
  const height = Math.max(1, Math.floor(vh <= 0 ? 1 : BASE_H * scale));
  return { width, height };
}

/**
 * Uniform CSS scale for a viewport-filling stage (issue #459): the
 * fit scale that keeps pixels square while showing more world on the
 * long axis. Non-finite or sub-1 inputs clamp to a 1px viewport so
 * the result is always a finite positive scale.
 */
export function viewportUniformScale(
  viewportW: number,
  viewportH: number,
): number {
  const vw =
    Number.isFinite(viewportW) && viewportW > 0 ? viewportW : 1;
  const vh =
    Number.isFinite(viewportH) && viewportH > 0 ? viewportH : 1;
  const scale = Math.min(vw / BASE_W, vh / BASE_H);
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

/** Integer backing-store size in px (canvas logical pixels). */
export interface BackingSize {
  width: number;
  height: number;
}

/**
 * Backing store that fills the viewport at the uniform scale (issue
 * #459): viewport divided by the uniform scale, rounded to integer
 * pixels. A 16:9 viewport reads exactly BASE_W x BASE_H; a wider
 * viewport (1262x624 -> 728x360) shows more world horizontally while
 * the CSS scale stays square, so a 32px tile stays 32x32 CSS px at
 * scale 1 instead of stretching. Non-finite inputs read 640x360.
 */
export function computeBackingStore(
  viewportW: number,
  viewportH: number,
): BackingSize {
  const vw =
    Number.isFinite(viewportW) && viewportW > 0 ? viewportW : 1;
  const vh =
    Number.isFinite(viewportH) && viewportH > 0 ? viewportH : 1;
  const scale = viewportUniformScale(vw, vh);
  const width = Math.max(1, Math.round(vw / scale));
  const height = Math.max(1, Math.round(vh / scale));
  return { width, height };
}

/**
 * Stage CSS size that fills the viewport (issue #459): the viewport
 * itself, floored to integer px. Zero bars at any aspect; the backing
 * store above keeps the pixels square. Non-finite inputs clamp to 1px.
 */
export function computeFillSize(
  viewportW: number,
  viewportH: number,
): LetterboxSize {
  const vw =
    Number.isFinite(viewportW) && viewportW > 0 ? viewportW : 1;
  const vh =
    Number.isFinite(viewportH) && viewportH > 0 ? viewportH : 1;
  return {
    width: Math.max(1, Math.floor(vw)),
    height: Math.max(1, Math.floor(vh)),
  };
}

/**
 * Clamp a device pixel ratio into the renderer density: 1 for
 * non-finite or sub-1 values, capped at MAX_DPR so high-DPI phones
 * never blow the integrated-graphics fill-rate budget.
 */
export function clampRendererResolution(dpr: unknown): number {
  if (typeof dpr !== "number" || !Number.isFinite(dpr) || dpr < 1) {
    return 1;
  }
  return Math.min(dpr, MAX_DPR);
}

/**
 * Read the current renderer density through the clamp. Defaults to 1
 * outside a DOM harness (mirrors the browserStorage guard in main.ts).
 */
export function currentRendererResolution(): number {
  if (typeof window === "undefined") {
    return 1;
  }
  return clampRendererResolution(window.devicePixelRatio);
}

/** Logical overlay scale: CSS px per logical px for one axis pair. */
export interface OverlayScale {
  sx: number;
  sy: number;
}

/**
 * Logical-to-CSS scale for a letterboxed overlay: stage CSS size over
 * the logical backing store (mirrors the computeLetterboxFit clamp
 * idiom: non-finite or non-positive inputs read 1).
 */
export function overlayScaleFor(
  size: LetterboxSize,
  logicalW: number = BASE_W,
  logicalH: number = BASE_H,
): OverlayScale {
  const lw =
    typeof logicalW === "number" && Number.isFinite(logicalW) && logicalW > 0
      ? logicalW
      : 1;
  const lh =
    typeof logicalH === "number" && Number.isFinite(logicalH) && logicalH > 0
      ? logicalH
      : 1;
  const w =
    typeof size?.width === "number" && Number.isFinite(size.width) && size.width > 0
      ? size.width
      : lw;
  const h =
    typeof size?.height === "number" && Number.isFinite(size.height) && size.height > 0
      ? size.height
      : lh;
  return { sx: w / lw, sy: h / lh };
}

/**
 * Stretch a logical-px overlay onto its CSS-sized stage: the canvas
 * solves the same problem declaratively via element sizing
 * (applyLetterbox); the overlay mirrors it with a top-left-origin
 * transform scale so logical `left/top` writes land on the sprite.
 * The box itself is stamped at the logical size (issue #419), so the
 * post-transform bounding box equals the stage box instead of
 * overshooting it (an inset-0 layout would scale to stage x scale).
 * Missing handles are no-ops.
 */
export function applyOverlayScale(
  el: unknown,
  size: LetterboxSize,
  logicalW: number = BASE_W,
  logicalH: number = BASE_H,
): void {
  if (typeof el !== "object" || el === null) {
    return;
  }
  const style = (el as StyleLike).style;
  if (typeof style !== "object" || style === null) {
    return;
  }
  const lw =
    typeof logicalW === "number" && Number.isFinite(logicalW) && logicalW > 0
      ? logicalW
      : BASE_W;
  const lh =
    typeof logicalH === "number" && Number.isFinite(logicalH) && logicalH > 0
      ? logicalH
      : BASE_H;
  const { sx, sy } = overlayScaleFor(size, lw, lh);
  (style as Record<string, unknown>)["width"] = `${lw}px`;
  (style as Record<string, unknown>)["height"] = `${lh}px`;
  (style as Record<string, unknown>)["transform"] = `scale(${sx}, ${sy})`;
  (style as Record<string, unknown>)["transformOrigin"] = "0 0";
}

/** Minimal style surface; real HTMLElements satisfy it. */
interface StyleLike {
  style: { width?: unknown; height?: unknown } | unknown;
}

/** Write the letterbox size onto one element's style; null-safe no-op. */
function sizeElement(el: unknown, size: LetterboxSize): void {
  if (typeof el !== "object" || el === null) {
    return;
  }
  const style = (el as StyleLike).style;
  if (typeof style !== "object" || style === null) {
    return;
  }
  (style as Record<string, unknown>)["width"] = `${size.width}px`;
  (style as Record<string, unknown>)["height"] = `${size.height}px`;
}

/**
 * Apply a letterbox size to the canvas and the stage (both get exact
 * px sizes; overlays are absolute inset-0 children of the stage so
 * they align for free). Missing elements are no-ops.
 */
export function applyLetterbox(
  canvas: unknown,
  stage: unknown,
  size: LetterboxSize,
): void {
  sizeElement(canvas, size);
  sizeElement(stage, size);
}
