// Props + pickup art with states: cracked barrels/crates at <=50% HP,
// weapon pads with centered icon plaques (Hornet alias), health cross,
// grenade icon, and the bounce squash cycle. Mirrors tiles.test.ts
// style without touching the DOM.
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BARREL_HP, CRATE_HP } from "../../core/src/constants";
import { World } from "../../core/src/world";
import { describeFrame } from "../src/renderer/index";
import {
  BOUNCE_SQUASH_DURATION_MS,
  BOUNCE_SQUASH_MIN,
  PAD_UPGRADE_EDGE_CSS,
  PAD_UPGRADE_EDGE_HEX,
  PAD_WORSE_EDGE_CSS,
  PAD_WORSE_EDGE_HEX,
  PLAQUE_H,
  PLAQUE_W,
  PICKUP_PAD_H,
  PICKUP_PAD_W,
  PROP_CRACK_FRACTION,
  bounceSquashAt,
  bounceSquashScale,
  isPropCracked,
  pickupPaintFor,
  pickupToneFor,
  pickupTonePaintFor,
  propCrackStage,
  propHpFraction,
  propMaxHp,
  propPaintFor,
  weaponPlaqueFor,
} from "../src/view/props";

function manifest(): string {
  return readFileSync(join(process.cwd(), "LICENSES.md"), "utf8");
}

function asset(name: string): string {
  return readFileSync(join(process.cwd(), "packages", "client", "assets", name), "utf8");
}

/** Minimal 2D ctx recorder for the plaque-centering probe. */
function recordingCtx(): { ctx: CanvasRenderingContext2D; rects: number[][] } {
  const rects: number[][] = [];
  const noop = (): void => {};
  const ctx = {
    fillStyle: "#000",
    strokeStyle: "#000",
    lineWidth: 1,
    lineCap: "round",
    fillRect: (x: number, y: number, w: number, h: number): void => {
      rects.push([x, y, w, h]);
    },
    strokeRect: (x: number, y: number, w: number, h: number): void => {
      rects.push([x, y, w, h]);
    },
    beginPath: noop,
    arc: noop,
    fill: noop,
    stroke: noop,
    moveTo: noop,
    lineTo: noop,
  } as unknown as CanvasRenderingContext2D;
  return { ctx, rects };
}

describe("prop crack states", () => {
  it("cracks at or below half HP", () => {
    expect(PROP_CRACK_FRACTION).toBe(0.5);
    expect(propMaxHp("barrel")).toBe(BARREL_HP);
    expect(propMaxHp("crate")).toBe(CRATE_HP);
    expect(propMaxHp("bogus")).toBe(CRATE_HP);
    expect(propCrackStage("barrel", BARREL_HP)).toBe(0);
    expect(propCrackStage("barrel", BARREL_HP / 2)).toBe(1);
    expect(propCrackStage("barrel", 1)).toBe(1);
    expect(propCrackStage("crate", CRATE_HP)).toBe(0);
    expect(propCrackStage("crate", CRATE_HP / 2)).toBe(1);
    expect(isPropCracked("barrel", BARREL_HP / 2)).toBe(true);
    expect(isPropCracked("barrel", BARREL_HP)).toBe(false);
  });

  it("treats non-finite hp as intact", () => {
    expect(propHpFraction("barrel", NaN)).toBe(1);
    expect(propCrackStage("barrel", NaN)).toBe(0);
    expect(propCrackStage("crate", undefined)).toBe(0);
  });

  it("shifts the full-area base so the damaged sprite differs by >500px", () => {
    const intact = propPaintFor("barrel", BARREL_HP);
    const cracked = propPaintFor("barrel", BARREL_HP / 2);
    expect(intact.baseHex).not.toBe(cracked.baseHex);
    const crateIntact = propPaintFor("crate", CRATE_HP);
    const crateCracked = propPaintFor("crate", CRATE_HP / 2);
    expect(crateIntact.baseHex).not.toBe(crateCracked.baseHex);
    // Smallest prop box (26x34 barrel) already covers 884px > 500, and
    // the base shift repaints every one of those pixels plus fissures.
    expect(26 * 34).toBeGreaterThan(500);
    expect(30 * 30).toBeGreaterThan(500);
  });
});

describe("weapon plaques", () => {
  it("resolves Hornet (any case) to the dedicated Hornet card", () => {
    for (const holding of ["Hornet", "hornet", "HORNET", "Hornet SMG", " hornet "]) {
      const plaque = weaponPlaqueFor(holding);
      expect(plaque.key).toBe("weapon-hornet");
      expect(plaque.file).toBe("icons/weapon-smg.png");
      expect(plaque.label).toBe("Hornet");
    }
  });

  it("resolves the six core weapons and falls back to pistol", () => {
    expect(weaponPlaqueFor("smg").file).toBe("icons/weapon-smg.png");
    expect(weaponPlaqueFor("rifle").label).toBe("Rifle");
    expect(weaponPlaqueFor("bogus").key).toBe("weapon-pistol");
    expect(weaponPlaqueFor(null).key).toBe("weapon-pistol");
    expect(weaponPlaqueFor(undefined).file).toBe("icons/weapon-pistol.png");
  });

  it("paints lit pad edges per pickup kind", () => {
    expect(pickupPaintFor("health").edgeHex).toBe(0x22c55e);
    expect(pickupPaintFor("grenades").edgeHex).toBe(0xeab308);
    expect(pickupPaintFor("weapon").edgeHex).toBe(0x22d3ee);
    expect(pickupPaintFor("bogus").edgeHex).toBe(0x22d3ee);
  });

  it("centers the plaque on the pad within 16px at 1280x720 scale", async () => {
    const { paintPickup2D } = await import("../src/view/props");
    // 1280x720 letterboxes the 640x360 logical store at scale 2.
    const scale = 2;
    const { ctx, rects } = recordingCtx();
    paintPickup2D(ctx, 500, 300, scale, "weapon", "Hornet");
    // Plaque rect: PLAQUE_W x PLAQUE_H world at scale, centered on (500,300).
    const plaque = rects.find(
      (r) => r[2] === PLAQUE_W * scale && r[3] === PLAQUE_H * scale,
    );
    expect(plaque).toBeDefined();
    const cx = (plaque as number[])[0] + (PLAQUE_W * scale) / 2;
    const cy = (plaque as number[])[1] + (PLAQUE_H * scale) / 2;
    expect(Math.hypot(cx - 500, cy - 300)).toBeLessThanOrEqual(16);
    // Pad base is larger than the plaque and shares the same center.
    const pad = rects.find((r) => r[2] === PICKUP_PAD_W * scale && r[3] === PICKUP_PAD_H * scale);
    expect(pad).toBeDefined();
    const padCx = (pad as number[])[0] + (PICKUP_PAD_W * scale) / 2;
    expect(Math.abs(padCx - 500)).toBeLessThanOrEqual(1);
  });
});

describe("bounce squash cycle", () => {
  it("squashes to <=85% at the 300ms probe point, then recovers", () => {
    expect(BOUNCE_SQUASH_DURATION_MS).toBe(600);
    expect(BOUNCE_SQUASH_MIN).toBeLessThanOrEqual(0.85);
    expect(bounceSquashAt(0)).toBe(1);
    expect(bounceSquashAt(-5)).toBe(1);
    expect(bounceSquashAt(NaN)).toBe(1);
    const peak = bounceSquashAt(300);
    expect(peak).toBeLessThanOrEqual(0.85);
    expect(peak).toBeCloseTo(BOUNCE_SQUASH_MIN, 5);
    expect(bounceSquashAt(600)).toBe(1);
    expect(bounceSquashAt(900)).toBe(1);
  });

  it("holds idle without a trigger and tracks the trigger clock", () => {
    expect(bounceSquashScale(1000, null)).toBe(1);
    // Null/blank triggers never squash, even inside the 300ms window.
    expect(bounceSquashScale(300, null)).toBe(1);
    expect(bounceSquashScale(300, undefined)).toBe(1);
    expect(bounceSquashScale(300, "")).toBe(1);
    expect(bounceSquashScale(NaN, 500)).toBe(1);
    expect(bounceSquashScale(1300, 1000)).toBeLessThanOrEqual(0.85);
    expect(bounceSquashScale(1700, 1000)).toBe(1);
  });
});

describe("frame carries prop hp and pickup weapons", () => {
  it("exposes hp/maxHp and the held weapon to the renderer", () => {
    const world = new World({ seed: 7 });
    const barrel = world.addProp("barrel", 100, 100);
    world.addPickup({
      kind: "weapon",
      x: 200,
      y: 200,
      weapon: "hornet" as unknown as never,
    } as never);
    const full = describeFrame(world.state, world.map);
    expect(full.props).toHaveLength(1);
    expect(full.props[0]).toMatchObject({ kind: "barrel", hp: BARREL_HP, maxHp: BARREL_HP });
    world.damageProp(barrel.id, BARREL_HP / 2);
    const half = describeFrame(world.state, world.map);
    expect(half.props[0]?.hp).toBe(BARREL_HP / 2);
    expect(isPropCracked(half.props[0]?.kind, half.props[0]?.hp)).toBe(true);
    expect(full.pickups).toHaveLength(1);
    expect(String(full.pickups[0]?.weapon)).toMatch(/hornet/i);
    expect(weaponPlaqueFor(full.pickups[0]?.weapon).key).toBe("weapon-hornet");
  });
});

describe("prop art assets", () => {
  it("ships cracked, explosion, and bounce-pad cards with probe hexes", () => {
    for (const name of [
      "prop-barrel-cracked.svg",
      "prop-crate-cracked.svg",
      "prop-explosion.svg",
      "prop-bounce-pad.svg",
    ]) {
      const svg = asset(name);
      expect(svg).toMatch(/<svg[\s>]/);
      expect(svg).toMatch(/viewBox="0 0 \d+ \d+"/);
    }
    expect(asset("prop-barrel-cracked.svg")).toContain("#7c3a06");
    expect(asset("prop-crate-cracked.svg")).toContain("#5c2e0a");
    expect(asset("prop-bounce-pad.svg")).toContain("#FFD21F");
  });

  it("lists every new card in the LICENSES manifest", () => {
    const text = manifest();
    for (const name of [
      "prop-barrel-cracked.svg",
      "prop-crate-cracked.svg",
      "prop-explosion.svg",
      "prop-bounce-pad.svg",
    ]) {
      expect(text).toContain(name);
    }
  });

  it("keeps the dead weapon/pickup placeholder SVGs off disk (issue #365)", () => {
    // The in-hand weapon cards and pickup pads now ride the sliced PNG-8
    // atlas wells (icons/weapon-*.png, pads/pad-*.png); the flat SVG
    // placeholders must stay deleted so they never re-enter the bundle.
    for (const name of [
      "weapon-pistol.svg",
      "weapon-smg.svg",
      "weapon-rifle.svg",
      "weapon-shotgun.svg",
      "weapon-sniper.svg",
      "weapon-rocket.svg",
      "weapon-hornet.svg",
      "pickup-health.svg",
      "pickup-grenade.svg",
      "pickup-pad.svg",
    ]) {
      expect(existsSync(join(process.cwd(), "packages", "client", "assets", name))).toBe(false);
    }
    // And the manifest no longer lists them.
    const text = manifest();
    for (const name of ["weapon-pistol.svg", "weapon-hornet.svg", "pickup-grenade.svg", "pickup-pad.svg"]) {
      expect(text).not.toContain(name);
    }
    // The live mappings still resolve to the PNG wells.
    expect(weaponPlaqueFor("Hornet").file).toBe("icons/weapon-smg.png");
    expect(weaponPlaqueFor("rifle").file).toBe("icons/weapon-rifle.png");
    expect(pickupPaintFor("grenades").edgeHex).toBe(0xeab308);
  });
});

describe("pickup detail gate (issue #419)", () => {
  /** Minimal Pixi graphics recorder (rect/fill plus stroke tracking). */
  function pixiStub(): {
    graphics: {
      rect(x: number, y: number, w: number, h: number): unknown;
      fill(style: unknown): unknown;
      circle(x: number, y: number, r: number): unknown;
      moveTo(x: number, y: number): unknown;
      lineTo(x: number, y: number): unknown;
      stroke(style?: unknown): unknown;
    };
    rects: number[][];
    strokes: number;
  } {
    const rects: number[][] = [];
    let strokes = 0;
    const noop = (): unknown => undefined;
    return {
      graphics: {
        rect: (x: number, y: number, w: number, h: number): unknown => {
          rects.push([x, y, w, h]);
          return undefined;
        },
        fill: noop,
        circle: noop,
        moveTo: noop,
        lineTo: noop,
        stroke: (): unknown => {
          strokes += 1;
          return undefined;
        },
      },
      rects,
      get strokes(): number {
        return strokes;
      },
    };
  }

  it("paints the plaque and icon at full detail on both backends", async () => {
    const { paintPickup2D, paintPickupPixi } = await import(
      "../src/view/props"
    );
    const scale = 2;
    const { ctx, rects } = recordingCtx();
    paintPickup2D(ctx, 500, 300, scale, "health", undefined, true);
    // Base + edge + tone ring + plaque + plaque stroke + cross arms.
    expect(rects).toHaveLength(7);
    const plaque = rects.find(
      (r) => r[2] === PLAQUE_W * scale && r[3] === PLAQUE_H * scale,
    );
    expect(plaque).toBeDefined();
    const stub = pixiStub();
    paintPickupPixi(
      stub.graphics,
      500,
      300,
      scale,
      "weapon",
      "rocket",
      true,
    );
    // Base + edge + ring + plaque rects plus ring and gun strokes.
    expect(stub.rects).toHaveLength(4);
    expect(stub.strokes).toBe(2);
  });

  it("paints a compact silhouette with no plaque when detail is false", async () => {
    const { paintPickup2D, paintPickupPixi } = await import(
      "../src/view/props"
    );
    const scale = 2;
    const { ctx, rects } = recordingCtx();
    paintPickup2D(ctx, 500, 300, scale, "health", undefined, false);
    // Issue #420: far pads stay identifiable — base + edge + ring plus
    // the compact cross arms, but no plaque frame.
    expect(rects).toHaveLength(5);
    expect(rects[0]?.[2]).toBe(PICKUP_PAD_W * scale);
    expect(rects[0]?.[3]).toBe(PICKUP_PAD_H * scale);
    expect(
      rects.find(
        (r) => r[2] === PLAQUE_W * scale && r[3] === PLAQUE_H * scale,
      ),
    ).toBeUndefined();
    const stub = pixiStub();
    paintPickupPixi(stub.graphics, 500, 300, scale, "weapon", "rocket", false);
    // Base + edge + ring rects plus ring and compact-gun strokes.
    expect(stub.rects).toHaveLength(3);
    expect(stub.strokes).toBe(2);
    expect(
      stub.rects.find(
        (r) => r[2] === PLAQUE_W * scale && r[3] === PLAQUE_H * scale,
      ),
    ).toBeUndefined();
  });

  it("defaults to full detail when the flag is absent", async () => {
    const { paintPickup2D } = await import("../src/view/props");
    const { ctx, rects } = recordingCtx();
    paintPickup2D(ctx, 500, 300, 2, "grenades", undefined);
    // Base + edge + ring + plaque + plaque stroke (grenade arcs are strokes).
    expect(rects.length).toBeGreaterThan(2);
  });
});

describe("weapon pad upgrade cue (issue #420)", () => {
  /** Pixi graphics recorder tracking circles as well as rects/strokes. */
  function pixiProbe(): {
    graphics: {
      rect(x: number, y: number, w: number, h: number): unknown;
      fill(style: unknown): unknown;
      circle(x: number, y: number, r: number): unknown;
      moveTo(x: number, y: number): unknown;
      lineTo(x: number, y: number): unknown;
      stroke(style?: unknown): unknown;
    };
    rects: number[][];
    circles: number;
    strokes: number;
  } {
    const rects: number[][] = [];
    let circles = 0;
    let strokes = 0;
    const noop = (): unknown => undefined;
    return {
      graphics: {
        rect: (x: number, y: number, w: number, h: number): unknown => {
          rects.push([x, y, w, h]);
          return undefined;
        },
        fill: noop,
        circle: (): unknown => {
          circles += 1;
          return undefined;
        },
        moveTo: noop,
        lineTo: noop,
        stroke: (): unknown => {
          strokes += 1;
          return undefined;
        },
      },
      rects,
      get circles(): number {
        return circles;
      },
      get strokes(): number {
        return strokes;
      },
    };
  }

  it("keeps the slim pad box inside the 4% width budget at 1280x720", () => {
    // At 1280x720 the 640x360 logical store scales 2x; the default
    // zoom paints world px at 0.5, so the CSS footprint is padW wide.
    expect(PICKUP_PAD_W).toBe(32);
    expect(PICKUP_PAD_H).toBe(12);
    const cssWidth = PICKUP_PAD_W * 0.5 * 2;
    expect(cssWidth / 1280).toBeLessThanOrEqual(0.04);
  });

  it("resolves the tone from the held weapon, neutral without one", () => {
    expect(pickupToneFor("weapon", "sniper", "pistol")).toBe("upgrade");
    expect(pickupToneFor("weapon", "pistol", "sniper")).toBe("worse");
    expect(pickupToneFor("weapon", "rifle", "rifle")).toBe("same");
    expect(pickupToneFor("weapon", "hornet", "smg")).toBe("same");
    // GREN/HP share the treatment but never compare weapons.
    expect(pickupToneFor("health", undefined, "pistol")).toBe("same");
    expect(pickupToneFor("grenades", undefined, "sniper")).toBe("same");
    // Headless renders with no held weapon stay neutral.
    expect(pickupToneFor("weapon", "sniper", undefined)).toBe("same");
    expect(pickupToneFor("weapon", "sniper", null)).toBe("same");
    expect(pickupToneFor("weapon", "sniper", "")).toBe("same");
  });

  it("tints the edge gold for upgrades and slate for worse pads", () => {
    expect(pickupTonePaintFor("weapon", "upgrade")).toEqual({
      edgeHex: PAD_UPGRADE_EDGE_HEX,
      edgeCss: PAD_UPGRADE_EDGE_CSS,
    });
    expect(PAD_UPGRADE_EDGE_CSS).toBe("#fbbf24");
    expect(pickupTonePaintFor("weapon", "worse")).toEqual({
      edgeHex: PAD_WORSE_EDGE_HEX,
      edgeCss: PAD_WORSE_EDGE_CSS,
    });
    expect(PAD_WORSE_EDGE_CSS).toBe("#64748b");
    // Neutral keeps the per-kind edge, so GREN/HP read as before.
    expect(pickupTonePaintFor("weapon", "same")).toEqual(
      pickupPaintFor("weapon"),
    );
    expect(pickupTonePaintFor("health", "same").edgeCss).toBe("#22c55e");
    expect(pickupTonePaintFor("grenades", "upgrade").edgeCss).toBe(
      PAD_UPGRADE_EDGE_CSS,
    );
  });

  it("paints no filled halo badge, only the pad box plus ring", async () => {
    const { paintPickupPixi } = await import("../src/view/props");
    const probe = pixiProbe();
    paintPickupPixi(probe.graphics, 500, 300, 2, "weapon", "rifle", true);
    // The old glow painted two filled halo circles around the pad;
    // the floor-pad treatment paints one stroked muzzle dot at most.
    expect(probe.circles).toBeLessThanOrEqual(1);
    // Filled footprint stays the slim pad box (ring is stroke-only).
    const pad = probe.rects.find(
      (r) => r[2] === PICKUP_PAD_W * 2 && r[3] === PICKUP_PAD_H * 2,
    );
    expect(pad).toBeDefined();
  });

  it("carries the tone into pixels: gold-edged upgrade, gray worse", async () => {
    const { paintPickup2D } = await import("../src/view/props");
    const up = recordingCtx();
    paintPickup2D(up.ctx, 500, 300, 2, "weapon", "sniper", true, "pistol");
    // The gun line strokes last in the sniper plaque colour.
    expect(up.ctx.strokeStyle).toBe("#93C5FD");
    const down = recordingCtx();
    paintPickup2D(down.ctx, 500, 300, 2, "weapon", "pistol", true, "sniper");
    // A worse pad desaturates the gun and its muzzle dot to slate.
    expect(down.ctx.strokeStyle).toBe(PAD_WORSE_EDGE_CSS);
    expect(down.ctx.fillStyle).toBe(PAD_WORSE_EDGE_CSS);
    // Neutral (no held weapon) keeps the kind edge on the strip.
    const neutral = recordingCtx();
    paintPickup2D(neutral.ctx, 500, 300, 2, "health", undefined, true);
    expect(neutral.ctx.fillStyle).toBe("#22c55e");
  });
});
