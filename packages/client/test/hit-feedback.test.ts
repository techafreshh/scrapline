// Hit-feedback bundle gate (issue #422): timestamp-sequence proofs
// that sustained SMG fire yields at most 4 bundles/second, an isolated
// hit still reads clearly, critical HP bypasses to the loud tier, and
// throttled hits keep the 3-particle minor burst. Pure helpers plus
// spawner counts (node, no jsdom).
import { describe, expect, it } from "vitest";
import type { DamageDetail } from "../../core/src/events";
import {
  HIT_FEEDBACK_WINDOW_MS,
  HIT_TRAUMA_CRITICAL,
  HIT_TRAUMA_SUBTLE,
  IMPACT_MINOR,
  SPARKS_MINOR,
  hitBurstTierFor,
  hitKickForDamage,
  hitTraumaFor,
  isLocalDamage,
  shouldPlayHitBundle,
} from "../src/hud/hitFeedback";
import { addCappedTrauma, createCamera } from "../src/renderer/camera";
import {
  SPARKS_PER_HIT,
  spawnSparks,
  type Spark,
} from "../src/renderer/index";
import {
  IMPACT_COUNT,
  spawnImpact,
  type Particle,
} from "../src/fx/particles";

function localDamageAt(x: number, y: number): DamageDetail {
  return { victim: 0, victimId: 0, amount: 11, x, y, shooter: 1, shooterId: 1 };
}

function remoteDamageAt(x: number, y: number): DamageDetail {
  return { victim: 2, victimId: 2, amount: 11, x, y, shooter: 1, shooterId: 1 };
}

describe("HIT_FEEDBACK_WINDOW_MS", () => {
  it("caps bundles at 4 per second", () => {
    expect(HIT_FEEDBACK_WINDOW_MS).toBe(250);
    expect(1000 / HIT_FEEDBACK_WINDOW_MS).toBe(4);
  });

  it("keeps the minor bursts at 3 particles", () => {
    expect(SPARKS_MINOR).toBe(3);
    expect(IMPACT_MINOR).toBe(3);
  });
});

describe("shouldPlayHitBundle", () => {
  it("fires on the first hit after the window", () => {
    expect(shouldPlayHitBundle(0, -Infinity, 100)).toBe(true);
    expect(shouldPlayHitBundle(300, 0, 100)).toBe(true);
    expect(shouldPlayHitBundle(250, 0, 100)).toBe(true);
  });

  it("holds sustained SMG fire (≈12 rounds/s) to ≤4 bundles/second", () => {
    let last = -Infinity;
    const fired: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      const now = i * 83;
      if (shouldPlayHitBundle(now, last, 100)) {
        fired.push(now);
        last = now;
      }
    }
    expect(fired.length).toBeLessThanOrEqual(4);
    for (let k = 1; k < fired.length; k += 1) {
      expect((fired[k] as number) - (fired[k - 1] as number)).toBeGreaterThanOrEqual(
        HIT_FEEDBACK_WINDOW_MS,
      );
    }
  });

  it("collapses two hits 10ms apart into one bundle", () => {
    expect(shouldPlayHitBundle(0, -Infinity, 100)).toBe(true);
    expect(shouldPlayHitBundle(10, 0, 100)).toBe(false);
  });

  it("throttles full-HP hits inside the window", () => {
    expect(shouldPlayHitBundle(100, 0, 100)).toBe(false);
    expect(shouldPlayHitBundle(249, 0, 100)).toBe(false);
  });

  it("bypasses the window at critical HP (loud tier)", () => {
    expect(shouldPlayHitBundle(10, 0, 10)).toBe(true);
    expect(hitTraumaFor(10)).toBe(HIT_TRAUMA_CRITICAL);
  });

  it("never throws on non-finite clocks and emits no extra bundles", () => {
    expect(shouldPlayHitBundle(NaN, 0, 100)).toBe(false);
    expect(shouldPlayHitBundle(1000, NaN, 100)).toBe(false);
    expect(shouldPlayHitBundle(Infinity, 0, 100)).toBe(false);
    expect(shouldPlayHitBundle(1000, Infinity, 100)).toBe(false);
  });
});

describe("hitTraumaFor", () => {
  it("reads subtle at full HP and critical at low HP", () => {
    expect(HIT_TRAUMA_SUBTLE).toBe(0.25);
    expect(HIT_TRAUMA_CRITICAL).toBe(0.5);
    expect(hitTraumaFor(100)).toBe(HIT_TRAUMA_SUBTLE);
    expect(hitTraumaFor(10)).toBe(HIT_TRAUMA_CRITICAL);
  });

  it("splits on the hpStateFor thirds boundary", () => {
    expect(hitTraumaFor(34)).toBe(HIT_TRAUMA_SUBTLE);
    expect(hitTraumaFor(33)).toBe(HIT_TRAUMA_CRITICAL);
  });
});

describe("hitKickForDamage", () => {
  it("scales the bundle kick by damage at full HP", () => {
    // SMG chip rattles, sniper bodyshot kicks (issue #417).
    expect(hitKickForDamage(11, 100)).toBeCloseTo(0.5 * (11 / 60), 9);
    expect(hitKickForDamage(95, 100)).toBeCloseTo(0.5, 9);
    expect(hitKickForDamage(60, 100)).toBeCloseTo(0.5, 9);
    expect(hitKickForDamage(200, 100)).toBeCloseTo(0.5, 9);
  });

  it("floors the kick to the loud tier at critical HP", () => {
    expect(hitKickForDamage(11, 10)).toBe(HIT_TRAUMA_CRITICAL);
    expect(hitKickForDamage(95, 10)).toBeCloseTo(0.5, 9);
  });

  it("keeps sustained SMG bundles at or under 0.4 trauma", () => {
    const cam = createCamera(1280, 640);
    // Worst case: every bundle lands with no decay between them.
    for (let i = 0; i < 50; i += 1) {
      addCappedTrauma(cam, hitKickForDamage(11, 100));
    }
    expect(cam.trauma).toBeLessThanOrEqual(0.4);
  });

  it("reads 0 for garbage damage outside the critical tier", () => {
    expect(hitKickForDamage(0, 100)).toBe(0);
    expect(hitKickForDamage(NaN, 100)).toBe(0);
    expect(hitKickForDamage(undefined, 100)).toBe(0);
  });
});

describe("isLocalDamage", () => {
  it("flags the local victim and ignores remote, prop, and null hits", () => {
    expect(isLocalDamage(localDamageAt(0, 0))).toBe(true);
    expect(isLocalDamage(remoteDamageAt(0, 0))).toBe(false);
    expect(
      isLocalDamage({ victim: -1, victimId: -1, amount: 11, x: 0, y: 0, shooter: 0, shooterId: 0 }),
    ).toBe(false);
    expect(isLocalDamage(null)).toBe(false);
    expect(isLocalDamage(undefined)).toBe(false);
  });
});

describe("hitBurstTierFor", () => {
  it("throttles local hits inside the window to the minor burst", () => {
    expect(hitBurstTierFor(localDamageAt(0, 0), 100, 0)).toBe("minor");
    expect(hitBurstTierFor(localDamageAt(0, 0), 249, 0)).toBe("minor");
  });

  it("restores the full burst once the window elapses", () => {
    expect(hitBurstTierFor(localDamageAt(0, 0), 250, 0)).toBe("full");
    expect(hitBurstTierFor(localDamageAt(0, 0), 0, -Infinity)).toBe("full");
  });

  it("keeps remote-victim and prop bursts full inside the window", () => {
    expect(hitBurstTierFor(remoteDamageAt(0, 0), 100, 0)).toBe("full");
    expect(
      hitBurstTierFor(
        { victim: -1, victimId: -1, amount: 11, x: 0, y: 0, shooter: 0, shooterId: 0 },
        100,
        0,
      ),
    ).toBe("full");
    expect(hitBurstTierFor(null, 100, 0)).toBe("full");
  });

  it("reads minor on non-finite clocks instead of an extra full burst", () => {
    expect(hitBurstTierFor(localDamageAt(0, 0), NaN, 0)).toBe("minor");
    expect(hitBurstTierFor(localDamageAt(0, 0), 100, NaN)).toBe("minor");
  });
});

describe("minor bursts", () => {
  it("emits exactly the first 3 spark fan entries within 24px", () => {
    const detail = localDamageAt(100, 200);
    const full: Spark[] = [];
    spawnSparks(full, [detail]);
    expect(full).toHaveLength(SPARKS_PER_HIT);
    const minor: Spark[] = [];
    spawnSparks(minor, [detail], SPARKS_MINOR);
    expect(minor).toHaveLength(SPARKS_MINOR);
    expect(minor).toEqual(full.slice(0, SPARKS_MINOR));
    for (const spark of minor) {
      expect(Math.hypot(spark.x - 100, spark.y - 200)).toBeLessThanOrEqual(24);
    }
  });

  it("emits exactly the first 3 impact particles within 24px", () => {
    const full: Particle[] = [];
    spawnImpact(full, 10, 20);
    expect(full).toHaveLength(IMPACT_COUNT);
    const minor: Particle[] = [];
    spawnImpact(minor, 10, 20, undefined, undefined, IMPACT_MINOR);
    expect(minor).toHaveLength(IMPACT_MINOR);
    expect(minor).toEqual(full.slice(0, IMPACT_MINOR));
    for (const p of minor) {
      expect(Math.hypot(p.x - 10, p.y - 20)).toBeLessThanOrEqual(24);
    }
  });
});
