// Hit-feedback rate limiter (issue #422): gates the loud local-hit
// bundle (grunt + HP flash + camera shake) behind a shared wall-clock
// window so sustained SMG fire (≈12 rounds/s) reads as at most 4
// bundles/second instead of stacking every effect per bullet. Pure:
// no DOM, no clock reads — callers pass timestamps in, so the gate
// stays unit-testable under node. Critical HP bypasses the window and
// escalates to the existing loud tier (hp-low CSS + hurt pulse).
import { hpStateFor } from "./hud";
import { traumaForDamage } from "../renderer/camera";

/** Bundle window in ms: at most 4 grunt+flash+shake bundles/second. */
export const HIT_FEEDBACK_WINDOW_MS = 250;
/** Camera trauma for a throttled-window hit (matches rocket kick). */
export const HIT_TRAUMA_SUBTLE = 0.25;
/** Camera trauma at critical HP (the existing loud hit value). */
export const HIT_TRAUMA_CRITICAL = 0.5;
/** Impact sparks per throttled local hit (first fan entries of a burst). */
export const SPARKS_MINOR = 3;
/** Pooled impact particles per throttled local hit. */
export const IMPACT_MINOR = 3;

/** Minimal damage identity for the local-victim checks below. */
export interface DamageLike {
  readonly victim?: unknown;
  readonly victimId?: unknown;
}

/** True for damage dealt to the local player (index and id 0 in FFA). */
export function isLocalDamage(detail: DamageLike | null | undefined): boolean {
  if (detail === null || detail === undefined) {
    return false;
  }
  try {
    return detail.victimId === 0 || detail.victim === 0;
  } catch {
    return false;
  }
}

/**
 * True when a local hit should fire the full bundle this step: the
 * first hit after the window elapsed, or any hit while HP reads low
 * (critical bypass — the escalation tier). NaN clocks never throw and
 * never emit extra bundles; -Infinity lastBundleMs is the unfired
 * sentinel, so the first hit always bundles. Non-finite HP reads low
 * via hpStateFor, keeping the loud tier.
 */
export function shouldPlayHitBundle(
  nowMs: number,
  lastBundleMs: number,
  hp: unknown,
): boolean {
  if (hpStateFor(hp) === "low") {
    return true;
  }
  if (!Number.isFinite(nowMs) || Number.isNaN(lastBundleMs)) {
    return false;
  }
  return nowMs - (lastBundleMs as number) >= HIT_FEEDBACK_WINDOW_MS;
}

/** Camera trauma for a bundle hit: loud tier at critical HP. */
export function hitTraumaFor(hp: unknown): number {
  return hpStateFor(hp) === "low" ? HIT_TRAUMA_CRITICAL : HIT_TRAUMA_SUBTLE;
}

/**
 * Camera kick for a bundled local hit (issue #417): the damage-scaled
 * kick (SMG 11 -> ~0.09, sniper 95 -> 0.5), floored to the loud tier
 * at critical HP so the #422 low-HP escalation still reads. Pure:
 * the caller routes the result through addCappedTrauma, which keeps
 * sustained chip fire at the 0.35 band.
 */
export function hitKickForDamage(amount: unknown, hp: unknown): number {
  const scaled = traumaForDamage(amount);
  if (hpStateFor(hp) === "low") {
    return Math.max(HIT_TRAUMA_CRITICAL, scaled);
  }
  return scaled;
}

/** Per-damage particle tier for the draw path. */
export type HitBurstTier = "full" | "minor";

/**
 * Particle tier for one damage detail: remote-victim and prop hits
 * always read full; local-victim hits read full only once the shared
 * window elapsed since the last full burst, else the 3-particle minor
 * burst so every bullet still lands visually. NaN clocks read minor
 * (never an extra full burst) and never throw; -Infinity lastFullMs
 * is the unfired sentinel, so the first burst reads full.
 */
export function hitBurstTierFor(
  detail: DamageLike | null | undefined,
  nowMs: number,
  lastFullMs: number,
): HitBurstTier {
  if (!isLocalDamage(detail)) {
    return "full";
  }
  if (!Number.isFinite(nowMs) || Number.isNaN(lastFullMs)) {
    return "minor";
  }
  return nowMs - (lastFullMs as number) >= HIT_FEEDBACK_WINDOW_MS
    ? "full"
    : "minor";
}
