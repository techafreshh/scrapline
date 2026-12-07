// Hitscan tracer/muzzle fx: pure spawn fidelity, fading opacity,
// TTL expiry to zero, cap bound, and shotgun segment count.
import { describe, expect, it } from "vitest";
import { World } from "../../core/src/world";
import { WEAPONS } from "../../core/src/weapons";
import type { ShotDetail } from "../../core/src/events";
import {
  MUZZLE_TTL,
  MAX_MUZZLES,
  MAX_TRACERS,
  SNIPER_TRACER_TTL,
  TRACER_CORE_CSS,
  TRACER_CORE_HEX,
  TRACER_DIM_ALPHA,
  TRACER_TTL,
  ageFx,
  describeFrame,
  firstShotPerShooter,
  isUsableFxImageSize,
  muzzleSizeFor,
  paintTracerBeam2D,
  spawnShots,
  tracerLength,
  tracerOpacity,
  tracerWithinViewport,
  type Frame,
  type Muzzle,
  type Tracer,
} from "../src/renderer/index";

function floorY(): number {
  // Default arena: 20 rows, floor top at row 18 => y=576; standing height 58.
  return 18 * 32 - 58;
}

function rifleShot(): { frame: Frame; details: ShotDetail[] } {
  const world = new World({ seed: 1 });
  world.addPlayer({ x: 100, y: floorY() });
  world.players[0].weapon = "rifle";
  world.players[0].magAmmo = WEAPONS.rifle.mag;
  world.step([{ fire: true, aim: 0 }]);
  const details = world.drainShotDetails();
  expect(details).toHaveLength(1);
  return { frame: describeFrame(world.state, world.map), details };
}

function shotgunShots(): { frame: Frame; details: ShotDetail[] } {
  const world = new World({ seed: 3 });
  world.addPlayer({ x: 100, y: floorY() });
  world.players[0].weapon = "shotgun";
  world.players[0].magAmmo = WEAPONS.shotgun.mag;
  world.step([{ fire: true, aim: -0.15 }]);
  const details = world.drainShotDetails();
  expect(details).toHaveLength(WEAPONS.shotgun.pellets);
  return { frame: describeFrame(world.state, world.map), details };
}

describe("spawnShots", () => {
  it("spawns one tracer per pellet with muzzle-coincident origins and verbatim hit endpoints", () => {
    const { frame, details } = shotgunShots();
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    spawnShots(tracers, muzzles, frame, details);
    expect(tracers).toHaveLength(details.length);
    for (let i = 0; i < details.length; i += 1) {
      const tracer = tracers[i];
      const detail = details[i];
      // Origins ride the shooter's weapon-aware barrel tip (issue #144),
      // while hit endpoints stay verbatim from the sim detail.
      const tip = frame.players[detail.shooter].barrel;
      expect(tracer.x1).toBe(tip.x);
      expect(tracer.y1).toBe(tip.y);
      expect(tracer.x2).toBe(detail.x);
      expect(tracer.y2).toBe(detail.y);
      expect(tracer.ttl).toBe(TRACER_TTL);
      expect(tracer.width).toBeGreaterThanOrEqual(1);
      expect(tracer.width).toBeLessThanOrEqual(2);
    }
  });

  it("rifle fire spawns one tracer and one muzzle at the barrel tip", () => {
    const { frame, details } = rifleShot();
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    spawnShots(tracers, muzzles, frame, details);
    expect(tracers).toHaveLength(1);
    expect(muzzles).toHaveLength(1);
    const tip = frame.players[details[0].shooter].barrel;
    expect(muzzles[0].x).toBe(tip.x);
    expect(muzzles[0].y).toBe(tip.y);
    expect(muzzles[0].ttl).toBe(MUZZLE_TTL);
  });

  it("shotgun fire spawns eight segments sharing one muzzle entry", () => {
    const { frame, details } = shotgunShots();
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    spawnShots(tracers, muzzles, frame, details);
    expect(tracers).toHaveLength(8);
    expect(muzzles).toHaveLength(1);
  });
});

describe("tracer weight (issue #489)", () => {
  it("pairs a bright core with a team-colour tail on rifles", () => {
    const { frame, details } = rifleShot();
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    spawnShots(tracers, muzzles, frame, details);
    expect(tracers).toHaveLength(1);
    const tracer = tracers[0];
    expect(tracer.width).toBe(2);
    expect(tracer.color).toBe(0x00e5ff);
    expect(tracer.css).toBe("#00E5FF");
    expect(tracer.dim).toBe(false);
    expect(tracer.ttl).toBe(TRACER_TTL);
    expect(TRACER_TTL).toBe(3);
    expect(TRACER_CORE_HEX).toBe(0xe8ecf4);
    expect(TRACER_CORE_CSS).toBe("#e8ecf4");
  });

  it("dims shotgun pellets: width 1 with the dim marker, one muzzle", () => {
    const { frame, details } = shotgunShots();
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    spawnShots(tracers, muzzles, frame, details);
    expect(tracers).toHaveLength(8);
    for (const tracer of tracers) {
      expect(tracer.width).toBe(1);
      expect(tracer.dim).toBe(true);
      expect(tracer.color).toBe(0x00e5ff);
      expect(tracer.css).toBe("#00E5FF");
      expect(tracer.ttl).toBe(TRACER_TTL);
    }
    expect(muzzles).toHaveLength(1);
    expect(muzzles[0].weapon).toBe("shotgun");
  });

  it("paints the enemy tail warm (#FF6B35)", () => {
    const world = new World({ seed: 7 });
    world.addPlayer({ x: 100, y: floorY() });
    world.addPlayer({ x: 500, y: floorY() });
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
    const frame = describeFrame(world.state, world.map);
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    spawnShots(tracers, muzzles, frame, details);
    const enemy = tracers.find((t) => t.color === 0xff6b35);
    expect(enemy?.css).toBe("#FF6B35");
    expect(enemy?.dim).toBe(false);
  });

  it("sizes the muzzle card from the weapon with an 8px floor", () => {
    // 14-22px gun family times 1.1 at unit scale (issue #489).
    expect(muzzleSizeFor("pistol", 1)).toBeCloseTo(14 * 1.1, 9);
    expect(muzzleSizeFor("shotgun", 1)).toBeCloseTo(19 * 1.1, 9);
    expect(muzzleSizeFor("sniper", 1)).toBeCloseTo(22 * 1.1, 9);
    expect(muzzleSizeFor("rocket", 0.5)).toBeCloseTo(21 * 1.1 * 0.5, 9);
    expect(muzzleSizeFor("pistol", 0.01)).toBe(8);
    expect(muzzleSizeFor(undefined, 1)).toBeCloseTo(14 * 1.1, 9);
    expect(muzzleSizeFor("pistol", Number.NaN)).toBeCloseTo(14 * 1.1, 9);
  });
});

describe("firstShotPerShooter", () => {
  it("dedupes an 8-pellet shotgun volley to one muzzle shot with tracers intact", () => {
    const { details } = shotgunShots();
    expect(details).toHaveLength(WEAPONS.shotgun.pellets);
    const muzzleShots = firstShotPerShooter(details);
    expect(muzzleShots).toHaveLength(1);
    expect(muzzleShots[0]).toBe(details[0]);
  });

  it("returns one shot for a single rifle pellet", () => {
    const { details } = rifleShot();
    expect(firstShotPerShooter(details)).toHaveLength(1);
  });

  it("returns two shots for two shooters firing, preserving first-seen order", () => {
    const { details: volleyA } = shotgunShots();
    const { details: volleyB } = shotgunShots();
    const second = volleyB.map((detail) => ({ ...detail, shooter: detail.shooter + 1 }));
    const combined = [...volleyA, ...second];
    const muzzleShots = firstShotPerShooter(combined);
    expect(muzzleShots).toHaveLength(2);
    expect(muzzleShots[0]).toBe(volleyA[0]);
    expect(muzzleShots[1]).toBe(second[0]);
  });

  it("returns empty for empty input", () => {
    expect(firstShotPerShooter([])).toHaveLength(0);
  });

  it("preserves the shooter-absent ox/oy fallback coordinates", () => {
    const { details } = rifleShot();
    const muzzleShots = firstShotPerShooter(details);
    expect(muzzleShots).toHaveLength(1);
    expect(muzzleShots[0].ox).toBe(details[0].ox);
    expect(muzzleShots[0].oy).toBe(details[0].oy);
  });

  it("falls back to the shot origin when the shooter left the frame", () => {
    const { details } = rifleShot();
    const empty: Frame = {
      tick: 0,
      players: [],
      projectiles: [],
      pickups: [],
      props: [],
      arena: { width: 1280, height: 640 },
    };
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    spawnShots(tracers, muzzles, empty, details);
    expect(tracers).toHaveLength(1);
    expect(muzzles).toHaveLength(1);
    expect(muzzles[0].x).toBe(details[0].ox);
    expect(muzzles[0].y).toBe(details[0].oy);
  });
});

describe("tracer fading", () => {
  it("opacity is below 1 after one age tick and strictly decreases", () => {
    const { frame, details } = rifleShot();
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    spawnShots(tracers, muzzles, frame, details);
    ageFx(tracers, muzzles);
    const first = tracerOpacity(tracers[0]);
    expect(first).toBeLessThan(1);
    expect(first).toBeGreaterThan(0);
    ageFx(tracers, muzzles);
    const second = tracerOpacity(tracers[0]);
    expect(second).toBeLessThan(first);
  });

  it("thirty age ticks drain every tracer and muzzle to zero", () => {
    const { frame, details } = shotgunShots();
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    spawnShots(tracers, muzzles, frame, details);
    expect(tracers.length).toBeGreaterThan(0);
    expect(muzzles.length).toBeGreaterThan(0);
    for (let i = 0; i < 30; i += 1) {
      ageFx(tracers, muzzles);
    }
    expect(tracers).toHaveLength(0);
    expect(muzzles).toHaveLength(0);
  });

  it("muzzle entries expire within two draws", () => {
    const { frame, details } = rifleShot();
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    spawnShots(tracers, muzzles, frame, details);
    expect(muzzles).toHaveLength(1);
    ageFx(tracers, muzzles);
    expect(muzzles).toHaveLength(1);
    ageFx(tracers, muzzles);
    expect(muzzles).toHaveLength(0);
  });

  it("sustained fire never exceeds the caps", () => {
    const { frame, details } = rifleShot();
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    const detail = details[0];
    const volley: ShotDetail[] = [];
    for (let i = 0; i < 100; i += 1) {
      volley.push({ ...detail });
    }
    spawnShots(tracers, muzzles, frame, volley);
    expect(tracers.length).toBeLessThanOrEqual(MAX_TRACERS);
    expect(tracers).toHaveLength(MAX_TRACERS);
    expect(muzzles.length).toBeLessThanOrEqual(MAX_MUZZLES);
    // Oldest dropped first: the survivors are the tail of the volley.
    expect(tracers[0].x2).toBe(detail.x);
    ageFx(tracers, muzzles);
    expect(tracers.length).toBeLessThanOrEqual(MAX_TRACERS);
  });
});

describe("tracer frame budget (issue #472)", () => {
  it("keeps the 2-3 frame life with snipers shorter than rifles", () => {
    expect(TRACER_TTL).toBeGreaterThanOrEqual(2);
    expect(TRACER_TTL).toBeLessThanOrEqual(3);
    expect(SNIPER_TRACER_TTL).toBeGreaterThanOrEqual(1);
    expect(SNIPER_TRACER_TTL).toBeLessThan(TRACER_TTL);
  });

  it("three age ticks drain every tracer to zero", () => {
    const { frame, details } = rifleShot();
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    spawnShots(tracers, muzzles, frame, details);
    expect(tracers).toHaveLength(1);
    for (let i = 0; i < TRACER_TTL; i += 1) {
      ageFx(tracers, muzzles);
    }
    expect(tracers).toHaveLength(0);
  });
});

describe("tracer viewport-diagonal guard (issue #472)", () => {
  it("measures the straight muzzle-to-impact length", () => {
    expect(tracerLength({ x1: 0, y1: 0, x2: 3, y2: 4 })).toBe(5);
    expect(tracerLength({ x1: 10, y1: 10, x2: 10, y2: 10 })).toBe(0);
  });

  it("keeps short segments and drops full-screen ones", () => {
    const short = { x1: 0, y1: 0, x2: 30, y2: 40 };
    const long = { x1: 0, y1: 0, x2: 2000, y2: 0 };
    expect(tracerWithinViewport(short, 100)).toBe(true);
    expect(tracerWithinViewport(long, 100)).toBe(false);
    expect(tracerWithinViewport(long, 2000)).toBe(true);
  });

  it("rejects non-finite endpoints and keeps tracers when no bound is known", () => {
    const bad = { x1: 0, y1: 0, x2: Number.NaN, y2: 0 };
    expect(tracerWithinViewport(bad, 10000)).toBe(false);
    const inf = { x1: 0, y1: 0, x2: Number.POSITIVE_INFINITY, y2: 0 };
    expect(tracerWithinViewport(inf, 10000)).toBe(false);
    const short = { x1: 0, y1: 0, x2: 30, y2: 40 };
    expect(tracerWithinViewport(short, Number.NaN)).toBe(true);
    expect(tracerWithinViewport(short, -5)).toBe(true);
  });

  it("drops a cross-map streak but keeps the muzzle so the shot stays visible", () => {
    const { frame, details } = rifleShot();
    const far = { ...details[0], x: details[0].x + 5000, y: details[0].y };
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    spawnShots(tracers, muzzles, frame, [far], 100);
    expect(tracers).toHaveLength(0);
    expect(muzzles).toHaveLength(1);
  });

  it("kept tracers stay straight and terminate at the verbatim impact point", () => {
    const { frame, details } = rifleShot();
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    spawnShots(tracers, muzzles, frame, details, 10000);
    expect(tracers).toHaveLength(details.length);
    for (let i = 0; i < details.length; i += 1) {
      const tracer = tracers[i];
      const detail = details[i];
      expect(tracer.x2).toBe(detail.x);
      expect(tracer.y2).toBe(detail.y);
      expect(tracerLength(tracer)).toBeLessThanOrEqual(10000);
    }
  });

  it("the default arena-diagonal bound keeps normal in-arena shots", () => {
    const { frame, details } = shotgunShots();
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    spawnShots(tracers, muzzles, frame, details);
    expect(tracers).toHaveLength(details.length);
  });
});

describe("combat-fx image validation (issue #472)", () => {
  it("accepts finite positive extents and rejects zero-size or corrupt frames", () => {
    expect(isUsableFxImageSize(512, 512)).toBe(true);
    expect(isUsableFxImageSize(1, 1)).toBe(true);
    expect(isUsableFxImageSize(0, 512)).toBe(false);
    expect(isUsableFxImageSize(512, 0)).toBe(false);
    expect(isUsableFxImageSize(-4, 10)).toBe(false);
    expect(isUsableFxImageSize(Number.NaN, 10)).toBe(false);
    expect(isUsableFxImageSize(Number.POSITIVE_INFINITY, 10)).toBe(false);
    expect(isUsableFxImageSize(undefined, 10)).toBe(false);
    expect(isUsableFxImageSize("512", 512)).toBe(false);
  });
});

describe("tracer beam (issue #492)", () => {
  /** Recording 2d stub: captures each stroke's segment, style, and width. */
  function stubBeamCtx(): {
    ctx: CanvasRenderingContext2D;
    moves: { x: number; y: number }[];
    lines: { x: number; y: number }[];
    strokes: { style: unknown; width: number; alpha: number; cap: unknown }[];
    calls: string[];
  } {
    const moves: { x: number; y: number }[] = [];
    const lines: { x: number; y: number }[] = [];
    const strokes: { style: unknown; width: number; alpha: number; cap: unknown }[] = [];
    const calls: string[] = [];
    const ctx = {
      globalAlpha: 1,
      strokeStyle: "#000000",
      lineWidth: 1,
      lineCap: "butt",
      save(): void {
        calls.push("save");
      },
      restore(): void {
        calls.push("restore");
      },
      beginPath(): void {
        calls.push("beginPath");
      },
      moveTo(x: number, y: number): void {
        moves.push({ x, y });
      },
      lineTo(x: number, y: number): void {
        lines.push({ x, y });
      },
      stroke(): void {
        strokes.push({
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          style: (this as any).strokeStyle,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          width: (this as any).lineWidth,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          alpha: (this as any).globalAlpha,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          cap: (this as any).lineCap,
        });
      },
      drawImage(): void {
        calls.push("drawImage");
      },
      translate(): void {
        calls.push("translate");
      },
      rotate(): void {
        calls.push("rotate");
      },
    } as unknown as CanvasRenderingContext2D;
    return { ctx, moves, lines, strokes, calls };
  }

  function beamTracer(): Tracer {
    return {
      x1: 100,
      y1: 200,
      x2: 400,
      y2: 260,
      width: 2,
      ttl: TRACER_TTL,
      life: TRACER_TTL,
      color: 0x00e5ff,
      css: "#00E5FF",
      dim: false,
    };
  }

  const px = (v: number): number => v * 2;
  const py = (v: number): number => v * 2 + 10;

  it("paints one continuous segment per stroke from muzzle to hit", () => {
    const { ctx, moves, lines, strokes } = stubBeamCtx();
    const tracer = beamTracer();
    paintTracerBeam2D(ctx, px, py, tracer, 1);
    // Two strokes (tail + core), each a single moveTo->lineTo: no dash
    // batching, no gaps for beading to hide in.
    expect(strokes).toHaveLength(2);
    expect(moves).toHaveLength(2);
    expect(lines).toHaveLength(2);
    for (const [move, line] of [[moves[0], lines[0]], [moves[1], lines[1]]] as const) {
      expect(move?.x).toBe(px(tracer.x1));
      expect(move?.y).toBe(py(tracer.y1));
      expect(line?.x).toBe(px(tracer.x2));
      expect(line?.y).toBe(py(tracer.y2));
    }
  });

  it("stays on the muzzle-to-hit vector with no sprite anchor offset", () => {
    const { ctx, moves, lines, calls } = stubBeamCtx();
    const tracer = beamTracer();
    paintTracerBeam2D(ctx, px, py, tracer, 1);
    // Straight within 1px of the muzzle->hit vector by construction:
    // endpoints are exactly the projected tracer endpoints, and no
    // translate/rotate anchor ever shifts the line off-axis.
    for (const [move, line] of [[moves[0], lines[0]], [moves[1], lines[1]]] as const) {
      const dx = (line?.x ?? 0) - (move?.x ?? 0);
      const dy = (line?.y ?? 0) - (move?.y ?? 0);
      const len = Math.hypot(dx, dy);
      expect(len).toBeGreaterThan(0);
      // Midpoint of a straight segment lies on the vector (deviation 0).
      const mx = ((move?.x ?? 0) + (line?.x ?? 0)) / 2;
      const my = ((move?.y ?? 0) + (line?.y ?? 0)) / 2;
      const cross = Math.abs(dy * (mx - (move?.x ?? 0)) - dx * (my - (move?.y ?? 0))) / len;
      expect(cross).toBeLessThanOrEqual(1);
    }
    expect(calls).not.toContain("translate");
    expect(calls).not.toContain("rotate");
    expect(calls).not.toContain("drawImage");
  });

  it("keeps the core at least 2px with a brighter core over a dim tail", () => {
    for (const scale of [0.5, 1, 2]) {
      const { ctx, strokes } = stubBeamCtx();
      const tracer = beamTracer();
      paintTracerBeam2D(ctx, px, py, tracer, scale);
      expect(strokes).toHaveLength(2);
      const core = Math.max(2, tracer.width * scale);
      const [tail, bright] = strokes;
      expect(tail?.width).toBe(core + 2);
      expect(bright?.width).toBe(core);
      expect(bright?.width).toBeGreaterThanOrEqual(2);
      expect(tail?.style).toBe(tracer.css);
      expect(bright?.style).toBe(TRACER_CORE_CSS);
      expect(tail?.cap).toBe("round");
      expect(bright?.cap).toBe("round");
      // Tail rides the 0.35 fade under the full-alpha core.
      expect(bright?.alpha).toBeCloseTo(tracerOpacity(tracer), 9);
      expect(tail?.alpha).toBeCloseTo(tracerOpacity(tracer) * 0.35, 9);
    }
  });

  it("dims shotgun pellets through the shared dim factor", () => {
    const { ctx, strokes } = stubBeamCtx();
    const tracer: Tracer = { ...beamTracer(), width: 1, dim: true };
    paintTracerBeam2D(ctx, px, py, tracer, 1);
    expect(strokes).toHaveLength(2);
    const dimmed = tracerOpacity(tracer) * TRACER_DIM_ALPHA;
    expect(strokes[0]?.alpha).toBeCloseTo(dimmed * 0.35, 9);
    expect(strokes[1]?.alpha).toBeCloseTo(dimmed, 9);
    // Even a 1-wide pellet keeps the 2px core floor.
    expect(strokes[1]?.width).toBe(2);
  });

  it("never touches images on the tracer path", () => {
    const { ctx, calls } = stubBeamCtx();
    paintTracerBeam2D(ctx, px, py, beamTracer(), 1);
    expect(calls).not.toContain("drawImage");
  });

  it("keeps spawn endpoints at the barrel tip and the verbatim hit", () => {
    const { frame, details } = rifleShot();
    const tracers: Tracer[] = [];
    const muzzles: Muzzle[] = [];
    spawnShots(tracers, muzzles, frame, details);
    expect(tracers).toHaveLength(1);
    const tracer = tracers[0] as Tracer;
    const tip = frame.players[details[0]?.shooter ?? 0]?.barrel;
    expect(tracer.x1).toBe(tip?.x);
    expect(tracer.y1).toBe(tip?.y);
    expect(tracer.x2).toBe(details[0]?.x);
    expect(tracer.y2).toBe(details[0]?.y);
    expect(tracerLength(tracer)).toBeLessThanOrEqual(10000);
  });
});
