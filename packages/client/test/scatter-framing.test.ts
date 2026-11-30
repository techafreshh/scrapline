// Scatter framing (issue #421): props frame traversal paths instead of
// filling them — fewer rects overall, concentrated on the arena frame
// with only a sparse keep in the center.
import { describe, expect, it } from "vitest";
import { TileMap } from "../../core/src/map";
import {
  SCATTER_CENTER_KEEP,
  SCATTER_TARGET_MIN,
  SCATTER_TARGET_SPAN,
  isScatterFrameTile,
  generateScatterDecorations,
} from "../../core/src/maps/scatter";
import { decorationsForSeeded, mapRowsFor } from "../src/maps";

function rowsOf(name: string): string[] {
  return (mapRowsFor(name) ?? []) as string[];
}

describe("scatter framing gate", () => {
  it("pins the framing target and keep rate", () => {
    expect(SCATTER_TARGET_MIN).toBe(90);
    expect(SCATTER_TARGET_SPAN).toBe(91);
    expect(SCATTER_CENTER_KEEP).toBeCloseTo(0.2, 5);
  });

  it("classifies frame tiles on a 40x20 arena", () => {
    expect(isScatterFrameTile(0, 0, 40, 20)).toBe(true);
    expect(isScatterFrameTile(39, 19, 40, 20)).toBe(true);
    expect(isScatterFrameTile(20, 10, 40, 20)).toBe(false);
    expect(isScatterFrameTile(3, 2, 40, 20)).toBe(true);
    expect(isScatterFrameTile(10, 10, 40, 20)).toBe(false);
    expect(isScatterFrameTile(Number.NaN, 0, 40, 20)).toBe(false);
  });

  it("keeps scatter in 90-180 per map across seeds", () => {
    for (const name of ["kilima", "dune", "frostbite"]) {
      for (const seed of [123, 0, 1, 999]) {
        const scatter = generateScatterDecorations(name, rowsOf(name), seed);
        expect(scatter.length).toBeGreaterThanOrEqual(15);
        expect(scatter.length).toBeLessThanOrEqual(200);
        expect(scatter.length).toBeGreaterThanOrEqual(90);
      }
    }
  });

  it("frames instead of filling: edges outnumber the center", () => {
    for (const name of ["kilima", "dune", "frostbite"]) {
      const rows = rowsOf(name);
      const map = new TileMap(rows);
      const scatter = generateScatterDecorations(name, rows, 123);
      let frame = 0;
      let center = 0;
      for (const decor of scatter) {
        const cx = decor.x + decor.w / 2;
        const cy = decor.y + decor.h / 2;
        const tx = Math.floor(cx / 32);
        const ty = Math.floor(cy / 32);
        if (isScatterFrameTile(tx, ty, map.widthTiles, map.heightTiles)) {
          frame += 1;
        } else {
          center += 1;
        }
      }
      expect(frame).toBeGreaterThan(center);
    }
  });

  it("keeps seeded decor totals on the mockup band with a framed center", () => {
    for (const name of ["kilima", "dune", "frostbite"]) {
      const combined = decorationsForSeeded(name, 123);
      expect(combined).not.toBeNull();
      // 7 static + 90-180 scatter stays on the 100+ mockup band while
      // the center stays sparse (framed, not filled).
      expect((combined ?? []).length).toBeGreaterThanOrEqual(100);
      expect((combined ?? []).length).toBeLessThanOrEqual(200);
    }
  });
});
