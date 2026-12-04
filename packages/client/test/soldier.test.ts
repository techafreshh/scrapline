// Animated CC0 soldier sprites: pose-frame selection, per-weapon gun and
// muzzle geometry, palette-swap tint families, and tracer-muzzle
// coincidence. World-driven fixtures (mirroring tracers.test.ts), no DOM.
import { describe, expect, it } from "vitest";
import { World } from "../../core/src/world";
import { WEAPONS, type WeaponId } from "../../core/src/weapons";
import type { ShotDetail } from "../../core/src/events";
import {
  BARREL_LENGTH,
  barrelEndpoint,
  describeFrame,
  pushFlashes,
  spawnShots,
  type Flash,
  type Frame,
  type Muzzle,
  type Tracer,
} from "../src/renderer/index";
import { characterMuzzleFor } from "../src/view/character";
import {
  SOLDIER_FRAME_FILES,
  SOLDIER_FRAME_IDS,
  selectSoldierFrame,
  soldierAccentFor,
  soldierAccentHex,
  soldierLegOffset,
  soldierMuzzleTip,
  weaponDef,
  weaponLength,
  WEAPON_DEFS,
} from "../src/view/soldier";
import {
  SOLDIER_SPRITE_FILES,
  SOLDIER_SPRITE_KEYS,
  soldierIdleKey,
  soldierJetKey,
  soldierKeepsAuthoredHues,
  soldierSpriteFile,
  soldierSpriteKey,
} from "../src/render/soldier";

function floorY(): number {
  // Default arena: 20 rows, floor top at row 18 => y=576; standing height 58.
  return 18 * 32 - 58;
}

function fireOnce(weapon: WeaponId): { frame: Frame; details: ShotDetail[] } {
  const world = new World({ seed: 5 });
  world.addPlayer({ x: 100, y: floorY() });
  world.players[0].weapon = weapon;
  world.players[0].magAmmo = WEAPONS[weapon].mag;
  world.step([{ fire: true, aim: 0 }]);
  const details = world.drainShotDetails();
  expect(details.length).toBeGreaterThan(0);
  return { frame: describeFrame(world.state, world.map), details };
}

describe("frame selector", () => {
  it("lists seven frames with one atlas card each", () => {
    expect([...SOLDIER_FRAME_IDS]).toEqual([
      "idle",
      "run-a",
      "run-b",
      "jet",
      "crouch",
      "fall",
      "dead",
    ]);
    for (const id of SOLDIER_FRAME_IDS) {
      expect(SOLDIER_FRAME_FILES[id]).toMatch(/^soldier-/);
    }
    expect(SOLDIER_FRAME_FILES["crouch"]).toBe("soldier-crouch");
    expect(SOLDIER_FRAME_FILES["dead"]).toBe("soldier-dead");
  });

  it("selects dead over every other pose flag", () => {
    expect(
      selectSoldierFrame({ deadPose: true, tuck: true, swing: 6, legPhase: 3 }),
    ).toBe("dead");
    expect(selectSoldierFrame({ deadPose: true })).toBe("dead");
  });

  it("selects crouch from the explicit flag or a squashed height scale", () => {
    expect(selectSoldierFrame({ crouching: true })).toBe("crouch");
    expect(selectSoldierFrame({ crouching: true, swing: 6 })).toBe("crouch");
    expect(selectSoldierFrame({ heightScale: 40 / 58 })).toBe("crouch");
    expect(selectSoldierFrame({ heightScale: 1 })).toBe("idle");
  });

  it("selects jet while tucked", () => {
    expect(selectSoldierFrame({ tuck: true })).toBe("jet");
    expect(selectSoldierFrame({ tuck: true, swing: 6, legPhase: 9 })).toBe(
      "jet",
    );
  });

  it("alternates run-a/run-b by legPhase quadrant while swinging", () => {
    expect(selectSoldierFrame({ legPhase: 0, swing: 3 })).toBe("run-a");
    expect(selectSoldierFrame({ legPhase: Math.PI / 2, swing: 3 })).toBe(
      "run-a",
    );
    expect(selectSoldierFrame({ legPhase: Math.PI, swing: 3 })).toBe("run-b");
    expect(
      selectSoldierFrame({ legPhase: (3 * Math.PI) / 2, swing: 3 }),
    ).toBe("run-b");
    expect(selectSoldierFrame({ legPhase: 2 * Math.PI, swing: -3 })).toBe(
      "run-a",
    );
  });

  it("falls back to idle without leg swing", () => {
    expect(selectSoldierFrame({})).toBe("idle");
    expect(selectSoldierFrame({ legPhase: 7, swing: 0 })).toBe("idle");
    expect(selectSoldierFrame({ legPhase: 7, swing: 0.4 })).toBe("idle");
  });

  it("offsets run-a/run-b legs in mirrored opposition", () => {
    const a = soldierLegOffset("run-a", 4, 1);
    const b = soldierLegOffset("run-b", 4, 1);
    expect(a.dy).toBe(4);
    expect(b.dy).toBe(-4);
    expect(a.dx).toBe(0);
    const dead = soldierLegOffset("dead", 0, -1);
    expect(dead.dx).toBeLessThan(0);
    expect(dead.dy).toBeLessThan(0);
    const jet = soldierLegOffset("jet", 0, 1);
    expect(jet.dy).toBeLessThan(0);
  });
});

describe("per-weapon muzzle table", () => {
  it("keeps the pistol row on the canonical BARREL_LENGTH", () => {
    expect(BARREL_LENGTH).toBe(14);
    expect(WEAPON_DEFS["pistol"].length).toBe(BARREL_LENGTH);
    expect(weaponLength("pistol")).toBe(BARREL_LENGTH);
    expect(WEAPON_DEFS["pistol"].muzzleX).toBe(BARREL_LENGTH);
  });

  it("covers every weapon id with a positive length and width", () => {
    const ids = Object.keys(WEAPONS) as WeaponId[];
    expect(ids).toHaveLength(6);
    for (const id of ids) {
      const def = weaponDef(id);
      expect(def.length).toBeGreaterThan(0);
      expect(def.width).toBeGreaterThanOrEqual(2);
      expect(def.muzzleX).toBe(def.length);
      expect(def.colorCss).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  it("lies on the aim ray at the documented length for every weapon", () => {
    const ids = Object.keys(WEAPONS) as WeaponId[];
    for (const id of ids) {
      const length = WEAPON_DEFS[id].length;
      for (const aim of [0, 0.7, Math.PI / 2, Math.PI, -Math.PI / 2, -2.1]) {
        const tip = soldierMuzzleTip(100, 100, aim, id);
        expect(Math.hypot(tip.x - 100, tip.y - 100)).toBeCloseTo(length, 10);
        expect(tip.x - 100).toBeCloseTo(Math.cos(aim) * length, 10);
        expect(tip.y - 100).toBeCloseTo(Math.sin(aim) * length, 10);
      }
    }
  });

  it("matches barrelEndpoint for the pistol default via both aliases", () => {
    for (const aim of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      expect(soldierMuzzleTip(100, 100, aim)).toEqual(
        barrelEndpoint(100, 100, aim),
      );
      expect(characterMuzzleFor(100, 100, aim)).toEqual(
        barrelEndpoint(100, 100, aim),
      );
      expect(characterMuzzleFor(100, 100, aim, "pistol")).toEqual(
        barrelEndpoint(100, 100, aim),
      );
    }
  });

  it("extends the rifle tip past the pistol tip on a shared aim", () => {
    const pistol = soldierMuzzleTip(100, 100, 0, "pistol");
    const rifle = soldierMuzzleTip(100, 100, 0, "rifle");
    expect(rifle.x).toBeGreaterThan(pistol.x);
    expect(rifle.y).toBe(pistol.y);
    expect(rifle.x - 100).toBeCloseTo(WEAPON_DEFS["rifle"].length, 10);
  });
});

describe("describeFrame weapon plumbing", () => {
  it("defaults to the pistol and reports the pistol-length barrel", () => {
    const world = new World({ seed: 9 });
    world.addPlayer({ x: 100, y: floorY() });
    const frame = describeFrame(world.state, world.map);
    expect(frame.players[0].weapon).toBe("pistol");
    const p = frame.players[0];
    const cx = p.x + p.w / 2;
    const cy = p.y + p.h / 2;
    expect(Math.hypot(p.barrel.x - cx, p.barrel.y - cy)).toBeCloseTo(
      BARREL_LENGTH,
      10,
    );
  });

  it("carries the equipped rifle into the rifle-length barrel tip", () => {
    const world = new World({ seed: 12 });
    world.addPlayer({ x: 100, y: floorY() });
    world.players[0].weapon = "rifle";
    world.players[0].aim = 0;
    const frame = describeFrame(world.state, world.map);
    expect(frame.players[0].weapon).toBe("rifle");
    const p = frame.players[0];
    const cx = p.x + p.w / 2;
    const cy = p.y + p.h / 2;
    expect(p.barrel.x).toBeCloseTo(cx + WEAPON_DEFS["rifle"].length, 10);
    expect(p.barrel.y).toBeCloseTo(cy, 10);
  });
});

describe("tracer-muzzle coincidence", () => {
  it("rifle tracer origins equal the shooter barrel tip", () => {
    const { frame, details } = fireOnce("rifle");
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    spawnShots(tracers, muzzles, frame, details);
    expect(tracers).toHaveLength(1);
    expect(muzzles).toHaveLength(1);
    const tip = frame.players[details[0].shooter].barrel;
    expect(tracers[0].x1).toBe(tip.x);
    expect(tracers[0].y1).toBe(tip.y);
    expect(muzzles[0].x).toBe(tip.x);
    expect(muzzles[0].y).toBe(tip.y);
    // Hit endpoints stay verbatim from the sim detail.
    expect(tracers[0].x2).toBe(details[0].x);
    expect(tracers[0].y2).toBe(details[0].y);
  });

  it("shotgun tracer origins share the single muzzle entry", () => {
    const { frame, details } = fireOnce("shotgun");
    expect(details).toHaveLength(WEAPONS["shotgun"].pellets);
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    spawnShots(tracers, muzzles, frame, details);
    expect(tracers).toHaveLength(8);
    expect(muzzles).toHaveLength(1);
    for (const tracer of tracers) {
      expect(tracer.x1).toBe(muzzles[0].x);
      expect(tracer.y1).toBe(muzzles[0].y);
    }
  });

  it("shot event flashes land on the barrel tip and the spawnShots muzzle", () => {
    for (const weapon of ["pistol", "smg", "rifle", "shotgun", "sniper"] as const) {
      const { frame, details } = fireOnce(weapon);
      const flashes: Flash[] = [];
      pushFlashes(flashes, frame, ["shot"]);
      expect(flashes).toHaveLength(1);
      const tip = (frame.players[0] as Frame["players"][number]).barrel;
      expect(flashes[0].kind).toBe("shot");
      expect(flashes[0].x).toBe(tip.x);
      expect(flashes[0].y).toBe(tip.y);
      const tracers: Tracer[] = [];
      const muzzles: Muzzle[] = [];
      spawnShots(tracers, muzzles, frame, details);
      expect(muzzles).toHaveLength(1);
      expect(flashes[0].x).toBe(muzzles[0].x);
      expect(flashes[0].y).toBe(muzzles[0].y);
    }
  });

  it("rocket shot flashes land on the barrel tip (projectile delivery emits no ShotDetails)", () => {
    const world = new World({ seed: 5 });
    world.addPlayer({ x: 100, y: floorY() });
    world.players[0].weapon = "rocket";
    world.players[0].magAmmo = WEAPONS["rocket"].mag;
    world.step([{ fire: true, aim: 0 }]);
    expect(world.drainShotDetails()).toHaveLength(0);
    const frame = describeFrame(world.state, world.map);
    const tip = (frame.players[0] as Frame["players"][number]).barrel;
    const flashes: Flash[] = [];
    pushFlashes(flashes, frame, ["shot"]);
    expect(flashes).toHaveLength(1);
    expect(flashes[0].kind).toBe("shot");
    expect(flashes[0].x).toBe(tip.x);
    expect(flashes[0].y).toBe(tip.y);
    // A rocket detail still spawns its tracer muzzle at the same tip.
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    spawnShots(tracers, muzzles, frame, [
      {
        ox: tip.x,
        oy: tip.y,
        x: tip.x + 10,
        y: tip.y,
        weapon: "rocket",
        shooterId: 0,
        shooter: 0,
        tick: 0,
      },
    ]);
    expect(muzzles).toHaveLength(1);
    expect(flashes[0].x).toBe(muzzles[0].x);
    expect(flashes[0].y).toBe(muzzles[0].y);
  });

  it("dead-player shot flashes fall back to the body center", () => {
    const { frame } = fireOnce("rifle");
    const local = frame.players[0];
    local.alive = false;
    const flashes: Flash[] = [];
    pushFlashes(flashes, frame, ["shot"]);
    expect(flashes).toHaveLength(1);
    expect(flashes[0].x).toBe(local.x + local.w / 2);
    expect(flashes[0].y).toBe(local.y + local.h / 2);
  });

  it("bounce event flashes stay on the body-center anchor", () => {
    const { frame } = fireOnce("rifle");
    const local = frame.players[0];
    const flashes: Flash[] = [];
    pushFlashes(flashes, frame, ["bounce"]);
    expect(flashes).toHaveLength(1);
    expect(flashes[0].x).toBe(local.x + local.w / 2);
    expect(flashes[0].y).toBe(local.y + local.h / 2);
  });
});

describe("tint families", () => {
  it("returns the cyan local and warm enemy families for indices 0/1/2", () => {
    expect(soldierAccentFor(0)).toBe("#00E5FF");
    expect(soldierAccentFor(1)).toBe("#FF6B35");
    expect(soldierAccentFor(2)).toBe("#FFB347");
    expect(soldierAccentHex(0)).toBe(0x00e5ff);
    expect(soldierAccentHex(1)).toBe(0xff6b35);
    expect(soldierAccentHex(2)).toBe(0xffb347);
  });

  it("keeps at least two distinct hues across three players", () => {
    const hues = new Set(
      [0, 1, 2].map((index) =>
        soldierAccentFor(index).toLowerCase(),
      ),
    );
    expect(hues.size).toBeGreaterThanOrEqual(2);
  });
});

describe("ME-08 sheet wiring (issue #461)", () => {
  it("names the second idle/jet frames with staged atlas files", () => {
    expect(SOLDIER_SPRITE_KEYS.idle1).toBe("soldier.idle.1");
    expect(SOLDIER_SPRITE_KEYS.jet1).toBe("soldier.jet.1");
    expect(SOLDIER_SPRITE_FILES["soldier.idle.1"]).toBe(
      "characters/soldier_idle_b.png",
    );
    expect(SOLDIER_SPRITE_FILES["soldier.jet.1"]).toBe(
      "characters/soldier_jump_b.png",
    );
    expect(soldierSpriteFile("soldier.idle.1")).toBe(
      "characters/soldier_idle_b.png",
    );
    expect(soldierSpriteFile("soldier.jet.1")).toBe(
      "characters/soldier_jump_b.png",
    );
    expect(soldierSpriteFile("soldier.run.3")).toBe(
      "characters/soldier_skid.png",
    );
    expect(soldierSpriteFile("soldier.nope")).toBeNull();
  });

  it("keeps authored hues on soldier cards and tints bot cards", () => {
    for (const key of Object.values(SOLDIER_SPRITE_KEYS)) {
      expect(soldierKeepsAuthoredHues(key)).toBe(true);
    }
    expect(soldierKeepsAuthoredHues("adventurer.idle")).toBe(false);
    expect(soldierKeepsAuthoredHues("fx.flame.0")).toBe(false);
    expect(soldierKeepsAuthoredHues("soldier.run.9")).toBe(true);
    expect(soldierKeepsAuthoredHues(null)).toBe(false);
    expect(soldierKeepsAuthoredHues(42)).toBe(false);
  });

  it("breathes idle across the slow tick window", () => {
    expect(soldierIdleKey(undefined)).toBe("soldier.idle");
    expect(soldierIdleKey(Number.NaN)).toBe("soldier.idle");
    expect(soldierIdleKey(0)).toBe("soldier.idle");
    expect(soldierIdleKey(44)).toBe("soldier.idle");
    expect(soldierIdleKey(45)).toBe("soldier.idle.1");
    expect(soldierIdleKey(89)).toBe("soldier.idle.1");
    expect(soldierIdleKey(90)).toBe("soldier.idle");
    expect(soldierSpriteKey({})).toBe("soldier.idle");
    expect(soldierSpriteKey({ tick: 0 })).toBe("soldier.idle");
    expect(soldierSpriteKey({ tick: 45 })).toBe("soldier.idle.1");
  });

  it("flickers the jet tuck on the flame cadence", () => {
    expect(soldierJetKey(undefined)).toBe("soldier.jet");
    expect(soldierJetKey(0)).toBe("soldier.jet");
    expect(soldierJetKey(5)).toBe("soldier.jet");
    expect(soldierJetKey(6)).toBe("soldier.jet.1");
    expect(soldierJetKey(11)).toBe("soldier.jet.1");
    expect(soldierJetKey(12)).toBe("soldier.jet");
    expect(soldierSpriteKey({ tuck: true })).toBe("soldier.jet");
    expect(soldierSpriteKey({ tuck: true, tick: 6 })).toBe("soldier.jet.1");
  });

  it("keeps dead/crouch/fall on single cards across ticks", () => {
    for (const tick of [undefined, 0, 6, 45, 1000]) {
      expect(soldierSpriteKey({ deadPose: true, tick })).toBe("soldier.dead");
      expect(soldierSpriteKey({ crouching: true, tick })).toBe(
        "soldier.crouch",
      );
      expect(soldierSpriteKey({ falling: true, tick })).toBe("soldier.fall");
      expect(soldierSpriteKey({ hurtFlash: true, tick })).toBe("soldier.fall");
    }
    // The 4-frame run cycle still advances by leg phase, not tick.
    expect(soldierSpriteKey({ swing: 4, legPhase: 0, tick: 45 })).toBe(
      "soldier.run.0",
    );
    expect(soldierSpriteKey({ swing: 4, legPhase: Math.PI, tick: 45 })).toBe(
      "soldier.run.2",
    );
  });

  it("stages all eleven ME-08 cards in the committed atlas", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const url = await import("node:url");
    const here = path.dirname(url.fileURLToPath(import.meta.url));
    const atlasDir = path.resolve(here, "..", "assets", "atlas");
    const manifest = JSON.parse(
      fs.readFileSync(path.join(atlasDir, "manifest.json"), "utf8"),
    ) as Record<string, { file: string; atlas: string; w: number; h: number }>;
    const characters = JSON.parse(
      fs.readFileSync(path.join(atlasDir, "characters.json"), "utf8"),
    ) as { frames: Record<string, { file: string; x: number; y: number; w: number; h: number }> };
    for (const key of Object.values(SOLDIER_SPRITE_KEYS)) {
      const file = soldierSpriteFile(key);
      expect(file, `${key} stages a file`).not.toBeNull();
      expect(manifest[key]).toEqual({
        file,
        atlas: "characters.json",
        w: 80,
        h: 110,
      });
      expect(characters.frames[key]).toEqual({ file, x: 0, y: 0, w: 80, h: 110 });
      expect(
        fs.existsSync(path.join(atlasDir, file as string)),
        `${file} exists on disk`,
      ).toBe(true);
    }
  });
});

describe("roster variants stay distinguishable (issue #461)", () => {
  function rgb(css: string): [number, number, number] {
    const n = Number.parseInt(css.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function luma(css: string): number {
    const f = (c: number): number => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const [r, g, b] = rgb(css);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }

  function rgbDistance(a: string, b: string): number {
    const [r1, g1, b1] = rgb(a);
    const [r2, g2, b2] = rgb(b);
    return Math.hypot(r1 - r2, g1 - g2, b1 - b2);
  }

  it("separates the three roster accents at full colour", () => {
    const accents = [soldierAccentFor(0), soldierAccentFor(1), soldierAccentFor(2)];
    // Pairwise RGB distance clears 50 (orange vs amber is the closest
    // pair at 57; cyan clears 300 against both warm families).
    for (let a = 0; a < accents.length; a += 1) {
      for (let b = a + 1; b < accents.length; b += 1) {
        expect(rgbDistance(accents[a], accents[b])).toBeGreaterThanOrEqual(50);
      }
    }
  });

  it("separates the three roster accents in greyscale", () => {
    const accents = [soldierAccentFor(0), soldierAccentFor(1), soldierAccentFor(2)];
    // Pairwise relative-luminance delta clears 0.08 (cyan vs amber is
    // the closest pair at ~0.09), so the variants survive a
    // desaturated read as well as a colour one.
    for (let a = 0; a < accents.length; a += 1) {
      for (let b = a + 1; b < accents.length; b += 1) {
        expect(Math.abs(luma(accents[a]) - luma(accents[b]))).toBeGreaterThanOrEqual(
          0.08,
        );
      }
    }
  });
});
