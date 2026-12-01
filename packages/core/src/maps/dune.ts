// Dune refinery dressing: static per-map decoration rects in world pixels
// (y-down, TILE_SIZE 32, arena 1280x640). Pure data: relative core imports
// only, JSON-serializable, deterministic order. Every rect rests flush on
// a solid surface (bottom edge exactly on a solid tile top, issue #434) so
// no dressing floats; the scatter companion upholds the same contract.
import { generateScatterDecorations } from "./scatter";
export interface Decoration {
  /** Decoration kind key (resolved to a palette in client view/decor). */
  kind: string;
  /** Left edge in world px. */
  x: number;
  /** Top edge in world px. */
  y: number;
  /** Width in world px. */
  w: number;
  /** Height in world px. */
  h: number;
}

/** Dune decorations: pipes, vats, catwalk-rails, plus scrub foliage
 * and hanging vines resting on the refinery platforms and ground row
 * at mockup edge density (issue #403, surface-snapped #434). */
export const decorations: Decoration[] = [
  { kind:"pipes", x: 768, y: 136, w: 160, h: 24 },
  { kind:"vats", x: 928, y: 192, w: 64, h: 64 },
  { kind:"catwalk-rails", x: 160, y: 400, w: 160, h: 16 },
  { kind:"foliage", x: 448, y: 320, w: 64, h: 32 },
  { kind:"vines", x: 1088, y: 208, w: 24, h: 48 },
  { kind:"foliage", x: 608, y: 296, w: 64, h: 24 },
  { kind:"vines", x: 288, y: 224, w: 24, h: 32 },
];

/**
 * Static rects plus deterministic micro-scatter for `rows`/`seed`: the
 * static array is never mutated, so the 7-rect contract stays byte-stable.
 */
export function decorationsWithScatter(rows: string[] | string, seed: number): Decoration[] {
  return [...decorations, ...generateScatterDecorations("dune", rows, seed)];
}
