// Themed tilesets over the ASCII core (issue #266): pack wiring, per-cell
// frame mapping, 32px draw size, and the atlas manifest wiring. DOM-free.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TileMap, TILE_SIZE } from "../../core/src/map";
import { BACKWALL_BRIGHTNESS, tileManifestKey } from "../src/view/tiles";
import {
  TILE_BACKWALL_DARKEN,
  TILE_DRAW_SIZE,
  TILE_PACK,
  TILE_PACK_EXPANSION,
  TILE_SOURCE_SIZE,
  TILE_SPRITE_FILES,
  TILE_SPRITE_KEYS,
  TILE_THEMES,
  normalizeTileTheme,
  tileFrameAt,
  tileSpriteFile,
  tileSpriteKey,
} from "../src/render/tiles";
import { isAtlasManifest, manifestFrame } from "../src/atlas";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import buildAtlas from "../../../tools/build-atlas.js";

const { decodeSheetPng } = buildAtlas as {
  decodeSheetPng: (buf: Buffer, label: string) => { w: number; h: number; rgba: Buffer };
};

/** Decode a staged 8-bit RGB/RGBA atlas PNG to raw RGBA bytes (the
 * build's sheet decoder only handles palette sheets). Supports all
 * filter types; staged cells are filter-0 rows from cropCellPng. */
function decodeAtlasPng(buf: Buffer, label: string): { w: number; h: number; rgba: Buffer } {
  const inflated = (() => {
    let w = 0;
    let h = 0;
    let colorType = 0;
    const idat: Buffer[] = [];
    let off = 8;
    while (off + 8 <= buf.length) {
      const len = buf.readUInt32BE(off);
      const type = buf.toString("latin1", off + 4, off + 8);
      const data = buf.subarray(off + 8, off + 8 + len);
      if (type === "IHDR") {
        w = data.readUInt32BE(0);
        h = data.readUInt32BE(4);
        colorType = data[9];
      } else if (type === "IDAT") {
        idat.push(Buffer.from(data));
      } else if (type === "IEND") {
        break;
      }
      off += 12 + len;
    }
    if (colorType !== 6 && colorType !== 2) {
      throw new Error(`decodeAtlasPng: ${label} is not an 8-bit RGB/RGBA PNG.`);
    }
    const channels = colorType === 6 ? 4 : 3;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const raw = require("node:zlib").inflateSync(Buffer.concat(idat)) as Buffer;
    const stride = w * channels + 1;
    if (raw.length !== stride * h) {
      throw new Error(`decodeAtlasPng: ${label} has an unexpected scanline size.`);
    }
    const rgba = Buffer.alloc(w * h * 4);
    let prev = Buffer.alloc(w * channels, 0);
    for (let y = 0; y < h; y += 1) {
      const row = raw.subarray(y * stride, (y + 1) * stride);
      const filter = row[0] as number;
      const cur = Buffer.alloc(w * channels, 0);
      for (let x = 0; x < w * channels; x += 1) {
        const a = x >= channels ? cur[x - channels] as number : 0;
        const b = prev[x] as number;
        const c = x >= channels ? (prev[x - channels] as number) : 0;
        let v = row[x + 1] as number;
        if (filter === 1) {
          v = (v + a) & 0xff;
        } else if (filter === 2) {
          v = (v + b) & 0xff;
        } else if (filter === 3) {
          v = (v + ((a + b) >> 1)) & 0xff;
        } else if (filter === 4) {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          v = (v + pr) & 0xff;
        } else if (filter !== 0) {
          throw new Error(`decodeAtlasPng: ${label} uses an unknown filter ${filter}.`);
        }
        cur[x] = v;
      }
      for (let x = 0; x < w; x += 1) {
        rgba[(y * w + x) * 4] = cur[x * channels] as number;
        rgba[(y * w + x) * 4 + 1] = cur[x * channels + 1] as number;
        rgba[(y * w + x) * 4 + 2] = cur[x * channels + 2] as number;
        rgba[(y * w + x) * 4 + 3] = channels === 4 ? (cur[x * channels + 3] as number) : 255;
      }
      prev = cur;
    }
    return { w, h, rgba };
  })();
  return inflated;
}

/** Theme per solid/backwall source sheet (issue #434: kilima and dune
 * crop pixel-platformer, frostbite crops the industrial expansion). */
const SOLID_SHEETS: Record<string, string> = {
  kilima: "pixel-platformer/Tilemap/tilemap_packed.png",
  dune: "pixel-platformer/Tilemap/tilemap_packed.png",
  frostbite: "pixel-platformer-industrial-expansion/Tilemap/tilemap_packed.png",
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ATLAS_DIR = path.resolve(HERE, "..", "assets", "atlas");

function readManifest(): Record<string, { file: string; atlas: string; w: number; h: number }> {
  const raw = fs.readFileSync(path.join(ATLAS_DIR, "manifest.json"), "utf8");
  return JSON.parse(raw) as Record<string, { file: string; atlas: string; w: number; h: number }>;
}

describe("themed tileset pack wiring", () => {
  it("names the pixel-platformer packs in the module", () => {
    expect(TILE_PACK).toBe("pixel-platformer");
    expect(TILE_PACK_EXPANSION).toBe("pixel-platformer-industrial-expansion");
    const source = readFileSync(
      join(__dirname, "..", "src", "render", "tiles.ts"),
      "utf8",
    );
    expect(source).toContain("pixel-platformer");
    expect(source).toContain("industrial");
  });

  it("never references vendor art directly", () => {
    const source = readFileSync(
      join(__dirname, "..", "src", "render", "tiles.ts"),
      "utf8",
    );
    expect(source.includes("vendor/")).toBe(false);
  });

  it("paints one pack tile per ASCII cell at 32px from 18px sheet cells", () => {
    expect(TILE_DRAW_SIZE).toBe(32);
    expect(TILE_DRAW_SIZE).toBe(TILE_SIZE);
    expect(TILE_SOURCE_SIZE).toBe(18);
    expect(TILE_BACKWALL_DARKEN).toBeCloseTo(BACKWALL_BRIGHTNESS, 5);
    expect(TILE_BACKWALL_DARKEN).toBeCloseTo(0.65, 5);
  });

  it("covers kilima/dune/frostbite with four kinds each", () => {
    expect([...TILE_THEMES]).toEqual(["kilima", "dune", "frostbite"]);
    for (const theme of TILE_THEMES) {
      const table = TILE_SPRITE_KEYS[theme] as Record<string, string>;
      expect(Object.keys(table).sort()).toEqual(
        ["backwall", "bounce", "oneway", "solid"],
      );
      for (const kind of ["solid", "oneway", "bounce", "backwall"] as const) {
        expect(table[kind]).toBe(`tile.${theme}.${kind}`);
        expect(tileSpriteFile(table[kind])).not.toBeNull();
      }
      // One-way and bounce cells never alias the solid cell or each other.
      expect(table["oneway"]).not.toBe(table["solid"]);
      expect(table["bounce"]).not.toBe(table["solid"]);
      expect(table["bounce"]).not.toBe(table["oneway"]);
      expect(table["backwall"]).not.toBe(table["solid"]);
    }
  });

  it("resolves sprite keys tolerantly with a kilima/solid fallback", () => {
    expect(tileSpriteKey("solid", "kilima")).toBe("tile.kilima.solid");
    expect(tileSpriteKey("oneway", "dune")).toBe("tile.dune.oneway");
    expect(tileSpriteKey("bounce", "FROSTBITE")).toBe("tile.frostbite.bounce");
    expect(tileSpriteKey("backwall", "  dune ")).toBe("tile.dune.backwall");
    expect(tileSpriteKey("bogus-kind", "kilima")).toBe("tile.kilima.solid");
    expect(tileSpriteKey("bounce", "bogus-theme")).toBe("tile.kilima.bounce");
    expect(tileSpriteKey(undefined, undefined)).toBe("tile.kilima.solid");
    expect(tileSpriteKey(null, null)).toBe("tile.kilima.solid");
    expect(normalizeTileTheme("dune")).toBe("dune");
    expect(normalizeTileTheme("bogus")).toBe("kilima");
  });

  it("stays in sync with the view tileManifestKey table", () => {
    for (const theme of TILE_THEMES) {
      for (const kind of ["solid", "oneway", "bounce", "backwall"] as const) {
        expect(tileSpriteKey(kind, theme)).toBe(tileManifestKey(kind, theme));
      }
    }
  });
});

describe("per-cell frame mapping", () => {
  it("maps every ASCII kind through a live TileMap", () => {
    const map = new TileMap(["#=^", ":B.", "S.."]);
    expect(tileFrameAt(map, 0, 0, "kilima")).toBe("tile.kilima.solid");
    expect(tileFrameAt(map, 1, 0, "kilima")).toBe("tile.kilima.oneway");
    expect(tileFrameAt(map, 2, 0, "kilima")).toBe("tile.kilima.bounce");
    expect(tileFrameAt(map, 0, 1, "kilima")).toBe("tile.kilima.backwall");
    expect(tileFrameAt(map, 1, 1, "kilima")).toBe("tile.kilima.bounce");
    expect(tileFrameAt(map, 0, 2, "kilima")).toBe("tile.kilima.solid");
  });

  it("prefixes the frame with the active theme on any cell", () => {
    const map = new TileMap(["...", "..."]);
    for (const theme of TILE_THEMES) {
      expect(tileFrameAt(map, 2, 2, theme).startsWith(`tile.${theme}.`)).toBe(true);
    }
    // Null map and out-of-range coords still carry the theme prefix.
    expect(tileFrameAt(null, 2, 2, "dune")).toBe("tile.dune.solid");
    expect(tileFrameAt(undefined, 2, 2, "frostbite")).toBe("tile.frostbite.solid");
    expect(tileFrameAt(map, 99, 99, "kilima").startsWith("tile.kilima.")).toBe(true);
    expect(tileFrameAt(map, NaN, 0, "kilima")).toBe("tile.kilima.solid");
  });

  it("follows the default theme without an explicit override", () => {
    const map = new TileMap(["#"]);
    expect(tileFrameAt(map, 0, 0)).toBe("tile.kilima.solid");
  });
});

describe("tile atlas manifest wiring", () => {
  it("ships all twelve tile frames with on-disk 18px art", () => {
    const manifest = readManifest();
    expect(isAtlasManifest(manifest)).toBe(true);
    for (const theme of TILE_THEMES) {
      for (const kind of ["solid", "oneway", "bounce", "backwall"] as const) {
        const name = `tile.${theme}.${kind}`;
        const entry = manifestFrame(manifest, name);
        expect(entry, name).not.toBeNull();
        expect(entry?.w).toBe(TILE_SOURCE_SIZE);
        expect(entry?.h).toBe(TILE_SOURCE_SIZE);
        expect(fs.existsSync(path.join(ATLAS_DIR, entry?.file ?? ""))).toBe(true);
        expect(entry?.file).toBe(TILE_SPRITE_FILES[name]);
      }
    }
  });

  it("keeps every staged tile file byte-distinct (backwalls pre-darkened)", () => {
    const seen = new Map<string, string>();
    for (const [name, file] of Object.entries(TILE_SPRITE_FILES)) {
      const buf = fs.readFileSync(path.join(ATLAS_DIR, file));
      const hex = buf.toString("hex");
      expect(seen.has(hex), `${name} duplicates staged art`).toBe(false);
      seen.set(hex, name);
    }
  });
});

describe("world-art-434 terrain texture", () => {
  it("ships textured (non-flat) tile art on every theme/kind", () => {
    for (const theme of TILE_THEMES) {
      for (const kind of ["solid", "oneway", "bounce", "backwall"] as const) {
        const name = `tile.${theme}.${kind}`;
        const buf = fs.readFileSync(path.join(ATLAS_DIR, TILE_SPRITE_FILES[name] as string));
        const sheet = decodeAtlasPng(buf, name);
        expect(sheet.w).toBe(TILE_SOURCE_SIZE);
        expect(sheet.h).toBe(TILE_SOURCE_SIZE);
        const colors = new Set<string>();
        let opaque = 0;
        for (let i = 0; i < sheet.w * sheet.h; i += 1) {
          colors.add(
            `${sheet.rgba[i * 4]},${sheet.rgba[i * 4 + 1]},${sheet.rgba[i * 4 + 2]},${sheet.rgba[i * 4 + 3]}`,
          );
          if (sheet.rgba[i * 4 + 3] > 128) {
            opaque += 1;
          }
        }
        // Flat salmon fills (the #425 regression) carry ~3 colors; real
        // vendor segments carry at least four with mostly-opaque pixels.
        expect(colors.size, `${name} reads flat (${colors.size} colors)`).toBeGreaterThanOrEqual(4);
        expect(opaque, `${name} is mostly transparent (${opaque}/324)`).toBeGreaterThan(200);
      }
    }
  });

  it("reads every staged tile as a vendor sheet segment (issue #434)", () => {
    const ROOT = path.resolve(HERE, "..", "..", "..");
    const VENDOR = path.join(ROOT, "packages", "client", "assets", "vendor");
    for (const theme of TILE_THEMES) {
      const sheetBuf = fs.readFileSync(path.join(VENDOR, SOLID_SHEETS[theme] as string));
      const vendor = decodeSheetPng(sheetBuf, `vendor:${theme}`);
      for (const kind of ["solid", "oneway", "bounce", "backwall"] as const) {
        const name = `tile.${theme}.${kind}`;
        const buf = fs.readFileSync(path.join(ATLAS_DIR, TILE_SPRITE_FILES[name] as string));
        const staged = decodeAtlasPng(buf, name);
        const darkened = kind === "backwall" ? TILE_BACKWALL_DARKEN : 1;
        // Vendor sheets lay cells on 18px grids (packed) or 19px strides
        // (unpacked tilemap.png with 1px gutters); staged crops sit on
        // those grid points, so matching strides is exact and instant.
        const matchAt = (ox: number, oy: number): boolean => {
          for (let y = 0; y < 18; y += 1) {
            for (let x = 0; x < 18; x += 1) {
              const s = (y * 18 + x) * 4;
              const v = ((oy + y) * vendor.w + (ox + x)) * 4;
              const alpha = vendor.rgba[v + 3];
              if (alpha !== staged.rgba[s + 3]) {
                return false;
              }
              if (alpha === 0) {
                continue;
              }
              for (let c = 0; c < 3; c += 1) {
                if (Math.round(vendor.rgba[v + c] * darkened) !== staged.rgba[s + c]) {
                  return false;
                }
              }
            }
          }
          return true;
        };
        let found = false;
        for (const stride of [18, 19]) {
          for (let oy = 0; oy + 18 <= vendor.h && !found; oy += stride) {
            for (let ox = 0; ox + 18 <= vendor.w && !found; ox += stride) {
              if (matchAt(ox, oy)) {
                found = true;
              }
            }
          }
        }
        expect(found, `${name} is not a segment of its vendor sheet`).toBe(true);
      }
    }
  });

  it("tiles every bounce cell as a horizontal strip (no diagonal slopes)", () => {
    for (const theme of TILE_THEMES) {
      const name = `tile.${theme}.bounce`;
      const buf = fs.readFileSync(path.join(ATLAS_DIR, TILE_SPRITE_FILES[name] as string));
      const staged = decodeAtlasPng(buf, name);
      for (let y = 0; y < 18; y += 1) {
        let minX = 18;
        let maxX = -1;
        for (let x = 0; x < 18; x += 1) {
          if (staged.rgba[(y * 18 + x) * 4 + 3] > 128) {
            if (x < minX) {
              minX = x;
            }
            if (x > maxX) {
              maxX = x;
            }
          }
        }
        if (maxX < 0) {
          continue;
        }
        // A slope/corner piece narrows to a diagonal wedge; a pad strip
        // spans nearly the full cell width on every painted row.
        expect(maxX - minX, `${name} row ${y} is a diagonal wedge`).toBeGreaterThanOrEqual(11);
      }
    }
  });
});
