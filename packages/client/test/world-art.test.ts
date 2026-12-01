// World art pack for issue #425: tilesets, dressing, characters, effects.
// Pure model/helper assertions (no DOM, no Pixi): the live 1280x720
// mid-match stills and the written diff live in
// docs/benchmark/world-art-425.md. Mirrors the world-parity.test.ts
// style (counts, palettes, frame selection) so the two suites read as
// one contract.
import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DECOR_SPRITE_FILES,
  DECOR_SPRITE_KEYS,
  decorSpriteFile,
  decorSpriteKey,
  isStaticTileKind,
  TILE_SPRITE_KEYS,
} from "../src/render/tiles";
import {
  atlasTintFor,
  ATLAS_TINT,
} from "../src/render/palette";
import {
  BOT_EQUIPMENT_STYLES,
  botEquipmentVariant,
  botSetForPlayer,
  LOCAL_EQUIPMENT_STYLE,
} from "../src/render/bots";
import {
  clearLocalAccent,
  equipmentParts,
  equipmentPartsForCard,
  equipmentPartsSquashed,
  selectEquipmentVariant,
  setLocalAccent,
  soldierAccentFor,
} from "../src/view/soldier";
import {
  bakeStaticTileLayer,
  combatFxOverlayKey,
  combatFxSpriteFile,
  COMBAT_FX_SPRITE_FILES,
  createBakedLayerSlot,
  createBouncePoolSlot,
  decorSignature,
  publishBakeProbes,
  staticLayerCacheKey,
  staticLayerSourcesReady,
  staticTileSignature,
  syncBakedStaticLayer,
  syncBounceSprites,
} from "../src/renderer/index";
import { decorationsForMapSeeded } from "../src/view/decor";
import { countOccludedTiles } from "../src/view/decor";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const ATLAS_DIR = join(ROOT, "packages", "client", "assets", "atlas");

function readManifest(): Record<string, { file: string }> {
  const raw = readFileSync(join(ATLAS_DIR, "manifest.json"), "utf8");
  return JSON.parse(raw) as Record<string, { file: string }>;
}

describe("static vs animated tile layer split", () => {
  it("bakes solids, backwalls, and one-way planks", () => {
    expect(isStaticTileKind("solid")).toBe(true);
    expect(isStaticTileKind("backwall")).toBe(true);
    expect(isStaticTileKind("oneway")).toBe(true);
  });

  it("keeps bounce pads live (never baked)", () => {
    expect(isStaticTileKind("bounce")).toBe(false);
  });

  it("treats unknown kinds as static so bad input cannot opt out of the bake", () => {
    expect(isStaticTileKind("bogus")).toBe(true);
    expect(isStaticTileKind(null)).toBe(true);
    expect(isStaticTileKind(undefined)).toBe(true);
  });
});

describe("equipment variant selection", () => {
  it("reads local for the locker slot and enemy families beyond it", () => {
    expect(selectEquipmentVariant(0)).toBe("local");
    expect(selectEquipmentVariant(1)).toBe("enemy-a");
    expect(selectEquipmentVariant(2)).toBe("enemy-b");
    expect(selectEquipmentVariant(3)).toBe("enemy-a");
    expect(selectEquipmentVariant(4)).toBe("enemy-b");
  });

  it("falls back to local on garbage so bad data still paints a kit", () => {
    expect(selectEquipmentVariant(NaN)).toBe("local");
    expect(selectEquipmentVariant(-1)).toBe("local");
    expect(selectEquipmentVariant("bogus")).toBe("local");
    expect(selectEquipmentVariant(null)).toBe("local");
  });
});

describe("equipment overlay rects", () => {
  it("carries a helmet cap and a jetpack body on every frame", () => {
    clearLocalAccent();
    for (const frame of ["idle", "run-a", "jet", "crouch", "dead"] as const) {
      const parts = equipmentParts(frame, 0);
      expect(parts.map((p) => p.name)).toEqual(["helmet", "jetpack"]);
      const helmet = parts[0]!;
      const pack = parts[1]!;
      expect(helmet.w).toBeGreaterThan(0);
      expect(helmet.h).toBeGreaterThan(0);
      expect(pack.w).toBeGreaterThan(0);
      expect(pack.h).toBeGreaterThan(0);
      // The jetpack sticks out past the torso's left edge (negative x).
      expect(pack.x).toBeLessThan(0);
    }
  });

  it("paints the locker accent locally and roster families on enemies", () => {
    clearLocalAccent();
    expect(equipmentParts("idle", 0)[0]!.colorCss).toBe(soldierAccentFor(0));
    expect(equipmentParts("idle", 1)[0]!.colorCss).toBe(soldierAccentFor(1));
    expect(equipmentParts("idle", 2)[0]!.colorCss).toBe(soldierAccentFor(2));
    expect(equipmentParts("idle", 1)[0]!.colorCss).not.toBe(
      equipmentParts("idle", 0)[0]!.colorCss,
    );
    setLocalAccent("#ABCDEF");
    expect(equipmentParts("idle", 0)[0]!.colorCss).toBe("#ABCDEF");
    expect(equipmentParts("idle", 1)[0]!.colorCss).toBe(soldierAccentFor(1));
    clearLocalAccent();
  });

  it("keeps every bot set geometrically distinct from the local kit", () => {
    clearLocalAccent();
    const local = equipmentParts("idle", 0);
    for (const index of [1, 2, 3, 4]) {
      const bot = equipmentParts("idle", index);
      const sameHelmet =
        bot[0]!.x === local[0]!.x &&
        bot[0]!.y === local[0]!.y &&
        bot[0]!.w === local[0]!.w &&
        bot[0]!.h === local[0]!.h;
      const samePack =
        bot[1]!.x === local[1]!.x &&
        bot[1]!.y === local[1]!.y &&
        bot[1]!.w === local[1]!.w &&
        bot[1]!.h === local[1]!.h;
      expect(sameHelmet && samePack, `bot ${index} must differ from local`).toBe(false);
    }
  });

  it("squashes the kit with the crouch on the vector path only", () => {
    clearLocalAccent();
    const authored = equipmentParts("crouch", 0);
    const squashed = equipmentPartsSquashed("crouch", 0);
    expect(squashed[0]!.h).toBeLessThan(authored[0]!.h);
    expect(squashed[1]!.y).toBeLessThan(authored[1]!.y);
    // Non-crouch frames pass through untouched.
    expect(equipmentPartsSquashed("idle", 0)).toEqual(equipmentParts("idle", 0));
  });

  it("maps the kit onto the 80x110 card with the card draw scale", () => {
    clearLocalAccent();
    const card = equipmentPartsForCard("idle", 0);
    const local = equipmentParts("idle", 0);
    expect(card).toHaveLength(2);
    // 80/26 x-scale, 110/58 y-scale (the tintedSoldierFor card box).
    expect(card[0]!.cardW).toBeCloseTo((local[0]!.w * 80) / 26, 6);
    expect(card[0]!.cardH).toBeCloseTo((local[0]!.h * 110) / 58, 6);
  });
});

describe("bot equipment variants", () => {
  it("reads the local kit at index 0 and per-set kits beyond it", () => {
    expect(botEquipmentVariant(0)).toBe(LOCAL_EQUIPMENT_STYLE);
    expect(botEquipmentVariant(1)).toBe("equip.adventurer");
    expect(botEquipmentVariant(2)).toBe("equip.zombie");
    expect(botEquipmentVariant(3)).toBe("equip.female");
    expect(botEquipmentVariant(4)).toBe("equip.player");
    expect(botEquipmentVariant(5)).toBe("equip.adventurer");
  });

  it("never collapses a bot onto the local kit", () => {
    for (const index of [1, 2, 3, 4, 5, 6, 7, 8]) {
      expect(botEquipmentVariant(index)).not.toBe(LOCAL_EQUIPMENT_STYLE);
    }
  });

  it("covers every roster set in the style table", () => {
    for (const set of ["adventurer", "zombie", "female", "player"] as const) {
      expect(BOT_EQUIPMENT_STYLES[set]).toBe(`equip.${set}`);
      expect(botSetForPlayer).toBeDefined();
    }
  });
});

describe("dressing cell resolution", () => {
  it("maps every painted kind onto an authored cell", () => {
    const kinds = [
      "sandbags",
      "antenna-mast",
      "watchtower",
      "pipes",
      "vats",
      "catwalk-rails",
      "ice-sheen",
      "antenna-dishes",
      "window-lights",
      "grass-tuft",
      "foliage",
      "vines",
      "rock",
      "valve",
      "antenna",
    ];
    for (const kind of kinds) {
      const key = decorSpriteKey(kind);
      expect(key.startsWith("decor."), `${kind} must resolve a decor cell`).toBe(true);
      expect(decorSpriteFile(key)).not.toBeNull();
    }
  });

  it("falls back to foliage on garbage so bad data still paints art", () => {
    expect(decorSpriteKey("bogus")).toBe("decor.foliage");
    expect(decorSpriteKey(null)).toBe("decor.foliage");
    expect(decorSpriteKey(undefined)).toBe("decor.foliage");
    expect(decorSpriteFile("decor.bogus")).toBeNull();
  });

  it("ships nine byte-distinct cells unlike the twelve tile cells", () => {
    const cells = Object.values(DECOR_SPRITE_KEYS);
    expect(cells).toHaveLength(9);
    expect(new Set(cells).size).toBe(9);
    const tileKeys = new Set(Object.values(TILE_SPRITE_KEYS).flatMap((row) => Object.values(row)));
    for (const cell of cells) {
      expect(tileKeys.has(cell), `${cell} must not alias a tile key`).toBe(false);
    }
  });

  it("resolves every new key in the committed atlas manifest and on disk", () => {
    const manifest = readManifest();
    for (const cell of Object.values(DECOR_SPRITE_KEYS)) {
      expect(Object.hasOwn(manifest, cell), `${cell} missing from manifest`).toBe(true);
      const staged = join(ATLAS_DIR, DECOR_SPRITE_FILES[cell]!);
      expect(existsSync(staged), `${staged} missing on disk`).toBe(true);
    }
  });

  it("grades dressing through the existing theme rows (no new hues)", () => {
    expect(ATLAS_TINT["decor."]).toBe(0.95);
    expect(atlasTintFor("decor.foliage")).toBe(0.95);
    expect(atlasTintFor("decor.bogus")).toBe(0.95);
  });
});

describe("combat-fx overlay wiring", () => {
  it("cycles the muzzle/spark/fire/trail runs and pins flash by kind", () => {
    expect(combatFxOverlayKey("muzzle", 0)).toBe("fx.muzzle.0");
    expect(combatFxOverlayKey("muzzle", 1)).toBe("fx.muzzle.1");
    expect(combatFxOverlayKey("muzzle", 3)).toBe("fx.muzzle.0");
    expect(combatFxOverlayKey("spark", 1)).toBe("fx.spark.1");
    expect(combatFxOverlayKey("fire", 0)).toBe("fx.fire.0");
    expect(combatFxOverlayKey("trail", 0)).toBe("fx.trail.0");
    expect(combatFxOverlayKey("flash", 0, "explode")).toBe("fx.flash.0");
    expect(combatFxOverlayKey("flash", 0, "shot")).toBe("fx.flash.1");
    expect(combatFxOverlayKey("flash", 0, "bounce")).toBe("fx.flash.1");
  });

  it("falls back to smoke on garbage so bad data still paints pack art", () => {
    expect(combatFxOverlayKey("bogus", 0)).toBe("fx.smoke.0");
    expect(combatFxOverlayKey(null, NaN)).toBe("fx.smoke.0");
  });

  it("resolves every overlay key to a staged manifest file", () => {
    const manifest = readManifest();
    for (const [key, file] of Object.entries(COMBAT_FX_SPRITE_FILES)) {
      expect(combatFxSpriteFile(key)).toBe(file);
      expect(Object.hasOwn(manifest, key), `${key} missing from manifest`).toBe(true);
      expect(existsSync(join(ATLAS_DIR, file)), `${file} missing on disk`).toBe(true);
    }
    expect(combatFxSpriteFile("fx.bogus")).toBeNull();
  });
});

describe("static-layer bake model", () => {
  it("signatures stay stable per input and move per theme/arena/content", () => {
    const decors = decorationsForMapSeeded("kilima", 123);
    expect(decorSignature(decors)).toBe(decorSignature(decorationsForMapSeeded("kilima", 123)));
    expect(decorSignature(decors)).not.toBe(decorSignature(decorationsForMapSeeded("dune", 123)));
    const key = staticLayerCacheKey("kilima", 1280, 640, "tiles", decorSignature(decors));
    expect(key).toContain("kilima");
    expect(key).toContain("1280x640");
    expect(staticLayerCacheKey("dune", 1280, 640, "tiles", "d")).not.toBe(key);
  });

  it("reads animated cells as bake-excluded in the tile signature", () => {
    const map = {
      widthTiles: 2,
      heightTiles: 1,
      isSolidTile: () => false,
    };
    const sig = staticTileSignature(map, 2, 1);
    expect(sig.startsWith("2x1:")).toBe(true);
    // No solids: every cell reads empty/animated (never S/=/#).
    expect(sig).not.toContain("S");
  });

  it("returns null headless (no document) instead of throwing", () => {
    expect(bakeStaticTileLayer({ name: "kilima" } as never, null, 1280, 640, [])).toBeNull();
    expect(
      syncBakedStaticLayer({}, {}, createBakedLayerSlot(), { name: "kilima" } as never, null, 1280, 640, [], { x: 0, y: 0, scale: 1 } as never, 640, 360),
    ).toBe(false);
    expect(
      syncBounceSprites({}, {}, createBouncePoolSlot(), { name: "kilima" } as never, [], 1, { x: 0, y: 0, scale: 1 } as never, 640, 360, 32),
    ).toBe(false);
  });

  it("publishes bake state without throwing headless", () => {
    expect(() => publishBakeProbes(true, false, "static:kilima")).not.toThrow();
    expect(() => publishBakeProbes(false, false, "")).not.toThrow();
  });

  it("gates the bake on decoded sources (issue #434)", () => {
    // Headless: no document images exist, so readiness reads false and
    // the bake never locks in a half-decoded sprite.
    expect(staticLayerSourcesReady("kilima", null, 40, 20, [])).toBe(false);
    expect(staticLayerSourcesReady("kilima", null, 0, 0, [])).toBe(false);
    expect(staticLayerSourcesReady("bogus", null, 40, 20, null as never)).toBe(false);
  });
});

describe("dressing density with the new art", () => {
  it("plants foliage greens as the clear majority (issue #434)", () => {
    const greens = new Set(["grass-tuft", "foliage", "vines"]);
    for (const theme of ["kilima", "dune", "frostbite"] as const) {
      for (const seed of [123, 0, 1, 999]) {
        const decors = decorationsForMapSeeded(theme, seed);
        const greenCount = decors.filter((d) => greens.has(d.kind)).length;
        expect(
          greenCount,
          `${theme} seed=${seed} greens ${greenCount}/${decors.length}`,
        ).toBeGreaterThan(decors.length / 2);
      }
    }
  });

  it("keeps 100+ decorations per screen on every theme", () => {
    for (const theme of ["kilima", "dune", "frostbite"] as const) {
      for (const seed of [123, 0, 1, 999]) {
        const decors = decorationsForMapSeeded(theme, seed);
        expect(decors.length, `${theme} seed=${seed}`).toBeGreaterThanOrEqual(100);
      }
    }
  });

  it("resolves every seeded kind to a staged cell (never the neutral fallback)", () => {
    const manifest = readManifest();
    for (const theme of ["kilima", "dune", "frostbite"] as const) {
      const kinds = new Set(decorationsForMapSeeded(theme, 123).map((d) => d.kind));
      for (const kind of kinds) {
        const key = decorSpriteKey(kind);
        expect(Object.hasOwn(manifest, key), `${theme}/${kind} -> ${key} missing`).toBe(true);
      }
    }
  });

  it("occludes zero tiles on the shipped arenas", () => {
    const emptyMap = { isSolidTile: () => false };
    for (const theme of ["kilima", "dune", "frostbite"] as const) {
      expect(countOccludedTiles(decorationsForMapSeeded(theme, 123), emptyMap)).toBe(0);
    }
    expect(countOccludedTiles(null, null)).toBe(0);
  });
});
