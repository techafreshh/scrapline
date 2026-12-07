// Issue #460: hitscan tracers carry team paint (thin/fast sniper, no
// scoped line), projectiles expose velocity plus a smoke trail, and
// impacts leave blood plus a lingering scorch — all inside the #422
// feedback budget (capped transients, capped pooled particles).
// Issue #489: tracers gain a bright core plus team-colour tail, a
// weapon-scaled additive muzzle, and single-frame impact flares with a
// team-colour debris puff on flesh hits.
import { describe, expect, it } from "vitest";
import { World } from "../../core/src/world";
import { WEAPONS } from "../../core/src/weapons";
import {
  BLOOD_COUNT,
  BLOOD_TTL,
  MAX_PARTICLES,
  PROJECTILE_TRAIL_COUNT,
  PROJECTILE_TRAIL_TTL,
  TEAM_DEBRIS_COUNT,
  TEAM_DEBRIS_TTL,
  spawnBlood,
  spawnProjectileTrail,
  spawnTeamDebris,
} from "../src/fx/particles";
import {
  FLARE_TTL,
  FULL_IMPACT_COUNT,
  MAX_FLARES,
  MAX_SCORCHES,
  MAX_TRACERS,
  MUZZLE_TTL,
  SCORCH_TTL,
  SNIPER_TRACER_TTL,
  TRACER_CORE_HEX,
  TRACER_DIM_ALPHA,
  TRACER_TTL,
  ageFlare,
  ageScorch,
  describeFrame,
  isScopedShot,
  muzzleSizeFor,
  spawnFlares,
  spawnScorch,
  spawnShots,
  tracerOpacity,
  type Flare,
  type Frame,
  type Scorch,
  type Tracer,
} from "../src/renderer/index";

function floorY(): number {
  return 18 * 32 - 58;
}

function twoPlayerFrame(): { world: World; frame: Frame } {
  const world = new World({ seed: 7 });
  world.addPlayer({ x: 100, y: floorY() });
  world.addPlayer({ x: 500, y: floorY() });
  world.step([{ fire: false, aim: 0 }, { fire: false, aim: Math.PI }]);
  return { world, frame: describeFrame(world.state, world.map) };
}

function fireWeapon(world: World, weapon: "pistol" | "smg" | "rifle" | "shotgun" | "sniper", aim = 0) {
  world.players[0].weapon = weapon;
  world.players[0].magAmmo = WEAPONS[weapon].mag;
  world.players[0].cooldownTicks = 0;
  world.step([{ fire: true, aim }, { fire: false, aim: Math.PI }]);
  return world.drainShotDetails();
}

describe("isScopedShot", () => {
  it("is true only for a crouched sniper", () => {
    expect(isScopedShot("sniper", true)).toBe(true);
    expect(isScopedShot("sniper", false)).toBe(false);
    expect(isScopedShot("rifle", true)).toBe(false);
    expect(isScopedShot("rifle", false)).toBe(false);
  });
});

describe("tracer team paint", () => {
  it("paints the local tail cyan and the enemy tail warm orange-red", () => {
    const { world, frame } = twoPlayerFrame();
    world.players[0].weapon = "rifle";
    world.players[0].magAmmo = WEAPONS.rifle.mag;
    world.players[0].cooldownTicks = 0;
    world.players[1].weapon = "rifle";
    world.players[1].magAmmo = WEAPONS.rifle.mag;
    world.players[1].cooldownTicks = 0;
    world.step([
      { fire: true, aim: 0 },
      { fire: true, aim: Math.PI },
    ]);
    const details = world.drainShotDetails();
    expect(details.length).toBeGreaterThanOrEqual(2);
    const next = describeFrame(world.state, world.map);
    const tracers: Tracer[] = [];
    const muzzles: { x: number; y: number; ttl: number; life: number }[] = [];
    spawnShots(tracers, muzzles, next, details);
    // Roster tints (issue #489): local #00E5FF, enemy #FF6B35.
    const local = tracers.find((t) => t.weapon === "rifle" && t.color === 0x00e5ff);
    const enemy = tracers.find((t) => t.color === 0xff6b35);
    expect(local?.css).toBe("#00E5FF");
    expect(enemy?.css).toBe("#FF6B35");
    expect(TRACER_CORE_HEX).toBe(0xe8ecf4);
    void frame;
  });

  it("rifle tracers keep the full 3-draw life with width 2", () => {
    const world = new World({ seed: 1 });
    world.addPlayer({ x: 100, y: floorY() });
    const details = fireWeapon(world, "rifle");
    expect(details).toHaveLength(1);
    const frame = describeFrame(world.state, world.map);
    const tracers: Tracer[] = [];
    const muzzles: { x: number; y: number; ttl: number; life: number }[] = [];
    spawnShots(tracers, muzzles, frame, details);
    expect(tracers).toHaveLength(1);
    expect(tracers[0].width).toBe(2);
    expect(tracers[0].ttl).toBe(TRACER_TTL);
  });
});

describe("sniper thin/fast and scoped suppression", () => {
  it("draws a thin fast line standing (width 1, shorter than rifle)", () => {
    const world = new World({ seed: 1 });
    world.addPlayer({ x: 100, y: floorY() });
    const details = fireWeapon(world, "sniper");
    expect(details).toHaveLength(1);
    const frame = describeFrame(world.state, world.map);
    const tracers: Tracer[] = [];
    const muzzles: { x: number; y: number; ttl: number; life: number }[] = [];
    spawnShots(tracers, muzzles, frame, details);
    expect(tracers).toHaveLength(1);
    expect(tracers[0].width).toBe(1);
    expect(tracers[0].ttl).toBe(SNIPER_TRACER_TTL);
    expect(SNIPER_TRACER_TTL).toBeLessThan(TRACER_TTL);
    expect(tracerOpacity(tracers[0])).toBe(1);
  });

  it("draws no line when scoped (crouched sniper) but keeps the muzzle", () => {
    const world = new World({ seed: 1 });
    world.addPlayer({ x: 100, y: floorY() });
    const shooter = world.players[0];
    shooter.weapon = "sniper";
    shooter.magAmmo = WEAPONS.sniper.mag;
    shooter.cooldownTicks = 0;
    world.step([{ fire: true, aim: 0, crouch: true }, {}]);
    const details = world.drainShotDetails();
    expect(details).toHaveLength(1);
    const frame = describeFrame(world.state, world.map);
    expect(frame.players[0].crouching).toBe(true);
    const tracers: Tracer[] = [];
    const muzzles: { x: number; y: number; ttl: number; life: number }[] = [];
    spawnShots(tracers, muzzles, frame, details);
    expect(tracers).toHaveLength(0);
    expect(muzzles).toHaveLength(1);
  });
});

describe("shotgun pellet spread", () => {
  it("draws one short dim tracer per pellet sharing one muzzle", () => {
    const world = new World({ seed: 3 });
    world.addPlayer({ x: 100, y: floorY() });
    const details = fireWeapon(world, "shotgun", -0.15);
    expect(details).toHaveLength(WEAPONS.shotgun.pellets);
    const frame = describeFrame(world.state, world.map);
    const tracers: Tracer[] = [];
    const muzzles: { x: number; y: number; ttl: number; life: number; weapon?: string }[] = [];
    spawnShots(tracers, muzzles, frame, details);
    expect(tracers).toHaveLength(WEAPONS.shotgun.pellets);
    expect(muzzles).toHaveLength(1);
    expect(muzzles[0].weapon).toBe("shotgun");
    // Shorter and dimmer (issue #489): thin plus the dim marker.
    for (const t of tracers) {
      expect(t.width).toBe(1);
      expect(t.dim).toBe(true);
      expect(t.color).toBe(0x00e5ff);
    }
    expect(TRACER_DIM_ALPHA).toBeLessThan(1);
  });
});

describe("projectile visibility", () => {
  it("describeFrame threads velocity for the oriented sprite", () => {
    const world = new World({ seed: 1 });
    world.addPlayer({ x: 100, y: floorY() });
    const shooter = world.players[0];
    shooter.weapon = "rocket";
    shooter.magAmmo = WEAPONS.rocket.mag;
    shooter.cooldownTicks = 0;
    world.step([{ fire: true, aim: 0 }, {}]);
    expect(world.projectiles.length).toBeGreaterThanOrEqual(1);
    const frame = describeFrame(world.state, world.map);
    expect(frame.projectiles.length).toBe(world.projectiles.length);
    for (let i = 0; i < frame.projectiles.length; i += 1) {
      expect(Number.isFinite(frame.projectiles[i].vx)).toBe(true);
      expect(Number.isFinite(frame.projectiles[i].vy)).toBe(true);
      expect(frame.projectiles[i].kind).toBe(world.projectiles[i].kind);
    }
  });

  it("spawnProjectileTrail emits a fading tail behind flight", () => {
    const rocket: { x: number; y: number; vx: number; vy: number; ttl: number; life: number; size: number; color: number; css: string; drag: number; grav: number }[] = [];
    spawnProjectileTrail(rocket, 100, 200, 600, 0, "rocket");
    expect(rocket).toHaveLength(PROJECTILE_TRAIL_COUNT);
    for (const p of rocket) {
      expect(p.ttl).toBe(PROJECTILE_TRAIL_TTL);
      expect(p.x).toBeLessThan(100);
    }
    const shell: { x: number; y: number; vx: number; vy: number; ttl: number; life: number; size: number; color: number; css: string; drag: number; grav: number }[] = [];
    spawnProjectileTrail(shell, 100, 200, 0, 0, "grenade");
    expect(shell).toHaveLength(1);
  });
});

describe("impact blood and scorch", () => {
  it("spawnBlood emits a red puff inside the particle cap", () => {
    expect(BLOOD_COUNT).toBeGreaterThanOrEqual(4);
    const out: { x: number; y: number; vx: number; vy: number; ttl: number; life: number; size: number; color: number; css: string; drag: number; grav: number }[] = [];
    spawnBlood(out, 50, 60);
    expect(out).toHaveLength(BLOOD_COUNT);
    for (const p of out) {
      expect(p.ttl).toBe(BLOOD_TTL);
      expect(Math.hypot(p.x - 50, p.y - 60)).toBeLessThanOrEqual(1);
    }
  });

  it("scorch marks linger and cap at MAX_SCORCHES", () => {
    expect(SCORCH_TTL).toBeGreaterThanOrEqual(60);
    const scorches: Scorch[] = [];
    for (let i = 0; i < MAX_SCORCHES + 10; i += 1) {
      spawnScorch(scorches, i, 0, 5);
    }
    expect(scorches).toHaveLength(MAX_SCORCHES);
    for (let i = 0; i < SCORCH_TTL; i += 1) {
      ageScorch(scorches);
    }
    expect(scorches).toHaveLength(0);
  });
});

describe("weapon-scaled muzzle (issue #489)", () => {
  it("keeps MUZZLE_TTL at 2 draws and carries the firing weapon", () => {
    expect(MUZZLE_TTL).toBe(2);
    const world = new World({ seed: 1 });
    world.addPlayer({ x: 100, y: floorY() });
    const details = fireWeapon(world, "rifle");
    const frame = describeFrame(world.state, world.map);
    const tracers: Tracer[] = [];
    const muzzles: { x: number; y: number; ttl: number; life: number; weapon?: string }[] = [];
    spawnShots(tracers, muzzles, frame, details);
    expect(muzzles).toHaveLength(1);
    expect(muzzles[0].ttl).toBe(MUZZLE_TTL);
    expect(muzzles[0].weapon).toBe("rifle");
    // Larger guns flash larger: shotgun > pistol at unit scale.
    expect(muzzleSizeFor("shotgun", 1)).toBeGreaterThan(muzzleSizeFor("pistol", 1));
    expect(muzzleSizeFor("sniper", 1)).toBeGreaterThan(muzzleSizeFor("smg", 1));
  });
});

describe("impact flare (issue #489)", () => {
  it("emits one flare per kept hit and paints it for exactly one frame", () => {
    expect(FLARE_TTL).toBe(2);
    expect(MAX_FLARES).toBe(32);
    const flares: Flare[] = [];
    spawnFlares(flares, [{ x: 10, y: 20 }]);
    expect(flares).toHaveLength(1);
    expect(flares[0].ttl).toBe(FLARE_TTL);
    expect(tracerOpacity(flares[0])).toBe(1);
    // Renderer order (trackDraw): spawn then same-tick age, then paint.
    // The newborn must survive the first age to reach the paint slice.
    ageFlare(flares);
    expect(flares).toHaveLength(1);
    expect(tracerOpacity(flares[0])).toBeGreaterThan(0);
    ageFlare(flares);
    expect(flares).toHaveLength(0);
  });

  it("caps flares at MAX_FLARES and skips non-finite points", () => {
    const flares: Flare[] = [];
    const points = [];
    for (let i = 0; i < MAX_FLARES + 10; i += 1) {
      points.push({ x: i, y: 0 });
    }
    spawnFlares(flares, points);
    expect(flares).toHaveLength(MAX_FLARES);
    spawnFlares(flares, [{ x: Number.NaN, y: 0 }]);
    expect(flares).toHaveLength(MAX_FLARES);
  });

  it("keeps full-tier impacts at 4-6 sparks and particles", () => {
    expect(FULL_IMPACT_COUNT).toBeGreaterThanOrEqual(4);
    expect(FULL_IMPACT_COUNT).toBeLessThanOrEqual(6);
    expect(FULL_IMPACT_COUNT).toBe(5);
  });
});

describe("team-colour debris on flesh hits (issue #489)", () => {
  it("emits a small victim-tinted puff inside the particle cap", () => {
    expect(TEAM_DEBRIS_COUNT).toBeGreaterThanOrEqual(2);
    expect(TEAM_DEBRIS_COUNT).toBeLessThanOrEqual(3);
    const out: { x: number; y: number; ttl: number; life: number; color: number; css: string }[] = [];
    spawnTeamDebris(out, 50, 60, 0xff6b35, "#FF6B35");
    expect(out).toHaveLength(TEAM_DEBRIS_COUNT);
    for (const p of out) {
      expect(p.ttl).toBe(TEAM_DEBRIS_TTL);
    }
    expect(out.some((p) => p.css === "#FF6B35")).toBe(true);
    // Local cyan by default.
    const local: { x: number; y: number; ttl: number; life: number; color: number; css: string }[] = [];
    spawnTeamDebris(local, 50, 60);
    expect(local[0].css).toBe("#00E5FF");
  });
});

describe("effect budget", () => {
  it("sustained volleys stay within the #422 feedback caps", () => {
    const world = new World({ seed: 1 });
    world.addPlayer({ x: 100, y: floorY() });
    const details = fireWeapon(world, "rifle");
    const frame = describeFrame(world.state, world.map);
    const tracers: Tracer[] = [];
    const muzzles: { x: number; y: number; ttl: number; life: number }[] = [];
    const volley = [];
    for (let i = 0; i < 100; i += 1) {
      volley.push({ ...details[0] });
    }
    spawnShots(tracers, muzzles, frame, volley);
    expect(tracers.length).toBeLessThanOrEqual(MAX_TRACERS);
    const scorches: Scorch[] = [];
    for (let i = 0; i < 100; i += 1) {
      spawnScorch(scorches, i, 0, 5);
    }
    expect(scorches.length).toBeLessThanOrEqual(MAX_SCORCHES);
    const pooled: { x: number; y: number; vx: number; vy: number; ttl: number; life: number; size: number; color: number; css: string; drag: number; grav: number }[] = [];
    for (let i = 0; i < 100; i += 1) {
      spawnBlood(pooled, i, 0);
      spawnProjectileTrail(pooled, i, 0, 600, 0, "rocket");
    }
    expect(pooled.length).toBeLessThanOrEqual(MAX_PARTICLES);
  });
});
