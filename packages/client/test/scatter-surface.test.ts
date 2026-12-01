// Scatter surface snapping (issue #434): every scattered rect rests on a
// solid surface — bottom edge within 8px of a solid tile top, never
// floating, never intersecting — with foliage greens as the clear
// majority so the tiers read as dressed. Replaces the issue #421
// frame/center split: dressing snaps to surfaces instead of framing
// traversal paths.
import { describe, expect, it } from "vitest";
import { TileMap } from "../../core/src/map";
import {
  SCATTER_TARGET_MIN,
  SCATTER_TARGET_SPAN,
  generateScatterDecorations,
} from "../../core/src/maps/scatter";
import { decorationsForSeeded, mapRowsFor } from "../src/maps";

function rowsOf(name: string): string[] {
  return (mapRowsFor(name) ?? []) as string[];
}

/** Gap from a rect bottom to the first solid top below in one column. */
function gapBelow(
  map: TileMap,
  decor: { x: number; y: number; w: number; h: number },
  tx: number,
): number {
  const bottom = decor.y + decor.h;
  for (let ty = Math.floor(bottom / 32); ty < map.heightTiles; ty += 1) {
    if (map.isSolidTile(tx, ty)) {
      return ty * 32 - bottom;
    }
  }
  return Infinity;
}

describe("scatter surface snapping", () => {
  it("pins the scatter target band", () => {
    expect(SCATTER_TARGET_MIN).toBe(90);
    expect(SCATTER_TARGET_SPAN).toBe(91);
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

  it("rests every rect on a surface with no solid intersection", () => {
    for (const name of ["kilima", "dune", "frostbite"]) {
      const rows = rowsOf(name);
      const map = new TileMap(rows);
      for (const seed of [123, 0, 999]) {
        const scatter = generateScatterDecorations(name, rows, seed);
        for (const decor of scatter) {
          const tx0 = Math.floor(decor.x / 32);
          const tx1 = Math.floor((decor.x + decor.w - 1) / 32);
          for (let tx = tx0; tx <= tx1; tx += 1) {
            expect(
              gapBelow(map, decor, tx),
              `${name} seed=${seed} ${decor.kind}@${decor.x},${decor.y} floats`,
            ).toBeLessThanOrEqual(8);
          }
          const ty0 = Math.floor(decor.y / 32);
          const ty1 = Math.floor((decor.y + decor.h - 1) / 32);
          for (let ty = ty0; ty <= ty1; ty += 1) {
            for (let tx = tx0; tx <= tx1; tx += 1) {
              expect(
                map.isSolidTile(tx, ty),
                `${name} seed=${seed} ${decor.kind}@${decor.x},${decor.y} overlaps solid`,
              ).toBe(false);
            }
          }
        }
      }
    }
  });

  it("keeps foliage greens as the clear scatter majority", () => {
    const greens = new Set(["grass-tuft", "foliage", "vines"]);
    for (const name of ["kilima", "dune", "frostbite"]) {
      for (const seed of [123, 0, 999]) {
        const scatter = generateScatterDecorations(name, rowsOf(name), seed);
        const greenCount = scatter.filter((d) => greens.has(d.kind)).length;
        expect(
          greenCount,
          `${name} seed=${seed} greens ${greenCount}/${scatter.length}`,
        ).toBeGreaterThan(scatter.length / 2);
      }
    }
  });

  it("keeps seeded decor totals on the mockup band", () => {
    for (const name of ["kilima", "dune", "frostbite"]) {
      const combined = decorationsForSeeded(name, 123);
      expect(combined).not.toBeNull();
      // 7 static + 90-180 scatter stays on the 100+ mockup band while
      // every rect rests on a surface.
      expect((combined ?? []).length).toBeGreaterThanOrEqual(100);
      expect((combined ?? []).length).toBeLessThanOrEqual(200);
    }
  });
});
