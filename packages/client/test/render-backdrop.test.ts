// Backdrop atlas mapping contract (issue #488): fifteen plates (five
// layers x three themes) committed as atlas frames with manifest entries.
// Mirrors render/tiles.ts test style without touching the DOM or Pixi.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BACKDROP_LAYERS,
  BACKDROP_SPRITE_FILES,
  BACKDROP_SPRITE_KEYS,
  BACKDROP_THEMES,
  backdropSpriteFile,
  backdropSpriteKey,
} from "../src/render/backdrop";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..", "..");
const ATLAS_DIR = path.join(ROOT, "packages", "client", "assets", "atlas");

function readManifest(): Record<string, { file: string; w: number; h: number }> {
  return JSON.parse(fs.readFileSync(path.join(ATLAS_DIR, "manifest.json"), "utf8"));
}

describe("backdrop atlas keys", () => {
  it("ships five layers per theme (fifteen plates)", () => {
    expect([...BACKDROP_LAYERS]).toEqual(["sky", "clouds", "far", "mid", "foreground"]);
    expect([...BACKDROP_THEMES]).toEqual(["kilima", "dune", "frostbite"]);
    expect(BACKDROP_SPRITE_KEYS).toHaveLength(15);
    for (const theme of BACKDROP_THEMES) {
      for (const layer of BACKDROP_LAYERS) {
        expect(BACKDROP_SPRITE_KEYS).toContain(`backdrop.${theme}.${layer}`);
      }
    }
  });

  it("resolves keys per theme/layer with tolerant fallbacks", () => {
    expect(backdropSpriteKey("kilima", "sky")).toBe("backdrop.kilima.sky");
    expect(backdropSpriteKey("dune", "foreground")).toBe("backdrop.dune.foreground");
    expect(backdropSpriteKey("frostbite", "clouds")).toBe("backdrop.frostbite.clouds");
    expect(backdropSpriteKey("DUNE", " far ")).toBe("backdrop.dune.far");
    expect(backdropSpriteKey("bogus", "mid")).toBe("backdrop.kilima.mid");
    expect(backdropSpriteKey(undefined, undefined)).toBe("backdrop.kilima.mid");
    expect(backdropSpriteKey("kilima", "bogus-layer")).toBe("backdrop.kilima.mid");
  });

  it("maps every key to a staged file (null for unknown)", () => {
    for (const key of BACKDROP_SPRITE_KEYS) {
      const file = backdropSpriteFile(key);
      expect(file).toBe(BACKDROP_SPRITE_FILES[key]);
      expect(file).toMatch(/^backdrop\/backdrop-.*\.png$/);
    }
    expect(backdropSpriteFile("backdrop.bogus.sky")).toBeNull();
    expect(backdropSpriteFile("tile.kilima.solid")).toBeNull();
  });

  it("manifest carries all fifteen plates with on-disk art", () => {
    const manifest = readManifest();
    for (const key of BACKDROP_SPRITE_KEYS) {
      const entry = manifest[key] as { file?: unknown; w?: unknown; h?: unknown } | undefined;
      expect(entry, key).toBeDefined();
      expect(typeof entry?.file).toBe("string");
      expect(entry?.file).toBe(BACKDROP_SPRITE_FILES[key]);
      expect(entry?.w).toBe(64);
      expect(entry?.h).toBe(32);
      expect(fs.existsSync(path.join(ATLAS_DIR, entry?.file as string))).toBe(true);
    }
  });

  it("no runtime source imports vendor art for backdrops", () => {
    const src = fs.readFileSync(
      path.join(ROOT, "packages", "client", "src", "render", "backdrop.ts"),
      "utf8",
    );
    expect(src).not.toMatch(/vendor\//);
  });
});
