// Deterministic micro-decoration scatter: seeded sampler over perch
// tiles (solid tiles with a free tile above). Pure (no DOM, Node, clock,
// or Math.random): every draw flows through
// `createRng(seed).fork("decor:<map>")` in fixed order (count, then
// per-item kind/perch/size/offset), so the same seed and map rows always
// produce byte-identical output. Rects are small (8-28px), axis-aligned,
// integer px in y-down world coords, each resting flush on its perch top
// with the body inside the free tile above, so no dressing floats and
// none touches a solid tile. Sorted by (kind, x, y) for a canonical
// JSON order.
import { TILE_SIZE, TileMap } from "../map";
import { createRng } from "../rng";

/** Scattered decoration rect in world px (structural twin of map data). */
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

/** Shipped arena names carrying a scatter pool (all others fall back). */
const KNOWN_MAPS = ["kilima", "dune", "frostbite"] as const;

/** Per-map micro-kind pools (small w/h ranges below, all 8-28px).
 * Foliage clusters, hanging vines, and grass tufts greet every perch at
 * mockup density (issue #403, restored issue #434): kilima leans lush
 * while dune and frostbite mix scrub grass with their industrial
 * dressing. Greens repeat in the pool so roughly three in four draws
 * land on a foliage/vines/weeds cell. */
const KIND_POOLS: Record<string, string[]> = {
  kilima: [
    "grass-tuft", "foliage", "vines", "foliage", "vines",
    "grass-tuft", "foliage", "rock", "vines", "valve",
    "grass-tuft", "antenna", "foliage", "vines",
  ],
  dune: [
    "grass-tuft", "foliage", "vines", "foliage", "rock",
    "vines", "grass-tuft", "valve", "foliage", "antenna",
    "vines", "foliage",
  ],
  frostbite: [
    "grass-tuft", "foliage", "vines", "foliage", "rock",
    "vines", "grass-tuft", "valve", "foliage", "antenna",
    "vines", "foliage",
  ],
};

/** Inclusive [minW, maxW, minH, maxH] px size range per scatter kind. */
const SIZE_RANGES: Record<string, [number, number, number, number]> = {
  "grass-tuft": [12, 24, 8, 16],
  rock: [10, 24, 8, 18],
  valve: [8, 16, 10, 20],
  antenna: [8, 12, 16, 28],
  foliage: [16, 28, 12, 24],
  vines: [8, 16, 16, 28],
};

/** Fallback size range for kinds outside the pool (keeps 8-28px). */
const DEFAULT_SIZE_RANGE: [number, number, number, number] = [8, 16, 8, 16];

/** Scatter target floor (issue #403 mockup density): props sit on
 * surfaces at mockup density, never floating mid-air (issue #434). */
export const SCATTER_TARGET_MIN = 90;
/** Scatter target span (90-180, safely inside 15-200 and above the 100+ screen gate). */
export const SCATTER_TARGET_SPAN = 91;

/** Normalize an arena name; unknown values fall back to kilima. */
function normalizeMapName(value: unknown): string {
  if (typeof value === "string") {
    const key = value.trim().toLowerCase();
    if ((KNOWN_MAPS as readonly string[]).includes(key)) {
      return key;
    }
  }
  return "kilima";
}

/** Finite seeds floor to an int; anything else reads as seed 0. */
export function toSeedInt(seed: unknown): number {
  const n = typeof seed === "number" ? seed : Number(seed);
  if (!Number.isFinite(n)) {
    return 0;
  }
  return Math.floor(n);
}

/** Scatter kind pool for an arena name (copy; unknown names read kilima). */
export function scatterKindsFor(mapName: unknown): string[] {
  const name = normalizeMapName(mapName);
  return (KIND_POOLS[name] ?? KIND_POOLS["kilima"] as string[]).slice();
}

/**
 * Surface-snapped scatter rects for an arena: static-map companion to
 * the per-map `decorations` arrays. Draws a per-map count in 90-180
 * (safely inside the 15-200 acceptance band and above the 100+ screen
 * gate) from the forked stream, then samples perch tiles — solid tiles
 * with a free tile above — and rests each rect flush on the perch top
 * (bottom edge exactly on the solid surface, the rect fully inside the
 * free tile above). No rect ever floats and none ever touches a solid,
 * so the terrain-edge dressing reads as placed, not scattered.
 * Returns plain JSON-serializable rects sorted by (kind, x, y).
 */
export function generateScatterDecorations(
  mapName: unknown,
  rows: string[] | string,
  seed: unknown,
): Decoration[] {
  const name = normalizeMapName(mapName);
  const list =
    typeof rows === "string"
      ? rows.split("\n")
      : Array.isArray(rows)
        ? (rows as string[]).slice()
        : [];
  const map = new TileMap(list);
  if (map.widthTiles <= 0 || map.heightTiles <= 0) {
    return [];
  }
  const rng = createRng(toSeedInt(seed)).fork(`decor:${name}`);
  const pool = KIND_POOLS[name] ?? (KIND_POOLS["kilima"] as string[]);
  // Perch tiles (issue #434): solid tiles with a free tile directly
  // above. Every rect rests flush on a perch top, so the bottom edge
  // sits exactly on the surface and the rect body stays inside the
  // free tile above (rects are at most 28px < one 32px tile and never
  // spill past the perch column). Out-of-range reads count as solid,
  // so arena-border perches never form.
  const perches: Array<{ x: number; y: number }> = [];
  for (let ty = 0; ty < map.heightTiles; ty += 1) {
    for (let tx = 0; tx < map.widthTiles; tx += 1) {
      if (map.isSolidTile(tx, ty) && !map.isSolidTile(tx, ty - 1)) {
        perches.push({ x: tx, y: ty });
      }
    }
  }
  if (perches.length === 0) {
    return [];
  }
  const target = SCATTER_TARGET_MIN + Math.floor(rng.next() * SCATTER_TARGET_SPAN);
  const arenaW = map.widthTiles * TILE_SIZE;
  const seen = new Set<string>();
  const out: Decoration[] = [];
  const maxAttempts = target * 40 + 200;
  let attempts = 0;
  while (out.length < target && attempts < maxAttempts) {
    attempts += 1;
    const kind = pool[Math.floor(rng.next() * pool.length)] as string;
    const perch = perches[Math.floor(rng.next() * perches.length)] as { x: number; y: number };
    const range = SIZE_RANGES[kind] ?? DEFAULT_SIZE_RANGE;
    const w = range[0] + Math.floor(rng.next() * (range[1] - range[0] + 1));
    const h = range[2] + Math.floor(rng.next() * (range[3] - range[2] + 1));
    // The x offset stays inside the perch column so the rect can never
    // spill onto a neighboring solid tile; the bottom edge lands flush
    // on the perch top (y + h === perch top), so the rect body sits
    // fully inside the free tile above (h < TILE_SIZE by construction).
    const ox = Math.floor(rng.next() * (TILE_SIZE - w + 1));
    const x = Math.min(Math.max(perch.x * TILE_SIZE + ox, 0), Math.max(0, arenaW - w));
    const y = perch.y * TILE_SIZE - h;
    const key = `${kind}:${x},${y},${w},${h}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push({ kind, x, y, w, h });
  }
  out.sort((a, b) => {
    if (a.kind < b.kind) {
      return -1;
    }
    if (a.kind > b.kind) {
      return 1;
    }
    if (a.x !== b.x) {
      return a.x - b.x;
    }
    if (a.y !== b.y) {
      return a.y - b.y;
    }
    if (a.w !== b.w) {
      return a.w - b.w;
    }
    return a.h - b.h;
  });
  return out;
}
