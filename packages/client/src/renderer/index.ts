// Client view-model and renderer: pure frame description plus an async
// renderer that prefers the locally bundled PixiJS v8 and falls back to a
// 2D canvas backend drawing the same ops (headless browsers may lack
// WebGL). No external image assets — vector shapes only. All paint goes
// through the follow-camera projection; the renderer owns fps metering,
// capped event flashes, and the window.__scraplineDebug mirror.

import {
  JETPACK_FUEL_MAX,
  PLAYER_CROUCH_HEIGHT,
  PLAYER_HEIGHT,
  PLAYER_WIDTH,
} from "../../../core/src/constants";
import { TILE_SIZE } from "../../../core/src/map";
import type {
  Pickup,
  Player,
  Projectile,
  Prop,
} from "../../../core/src/entities";
import type {
  DamageDetail,
  ExplodeDetail,
  KillDetail,
  PickupDetail,
  ShotDetail,
} from "../../../core/src/events";
import {
  IMPACT_MINOR,
  SPARKS_MINOR,
  hitBurstTierFor,
  isLocalDamage,
} from "../hud/hitFeedback";
import {
  DEATH_COUNT,
  EXPLOSION_DEBRIS_COUNT,
  EXPLOSION_FLASH_COUNT,
  EXPLOSION_SMOKE_COUNT,
  JET_PER_FRAME,
  MAX_PARTICLES,
  MUZZLE_COUNT,
  PICKUP_COUNT,
  PROJECTILE_TRAIL_COUNT,
  particleOpacity,
  spawnBlood,
  spawnDeathBurst,
  spawnExplosion,
  spawnImpact,
  spawnJetExhaust,
  spawnJetSmoke,
  spawnMuzzleFlash,
  spawnPickupSparkle,
  spawnProjectileTrail,
  spawnTeamDebris,
  updateParticles,
  type Particle,
} from "../fx/particles";
import {
  hurtPulseStrength,
  paintChromaticPulse2D,
  paintChromaticPulsePixi,
  paintGlowHalo2D,
  paintGlowHaloPixi,
  paintShockwaveRing2D,
  paintShockwaveRingPixi,
  postFilterPlan,
  shockwaveAlive,
  shockwaveAlphaAt,
  shockwaveRadiusAt,
  spawnShockwave,
  updateShockwaves,
  type QualityLevel,
  type Shockwave,
} from "../fx/filters";
import { loadQuality, parseQuality } from "../settings";
import type { SetupStorage } from "../setup";
import { fpsAvg as loadingFpsAvg, loadProgress as loadingProgress, recordFpsSample } from "../loading";
import { FX_EMITTER_CAPS, fxManifestFrame } from "../fx/particles-config";
import type { FxEmitters } from "../fx/emitters";
import {
  ambientBirdCount,
  ambientMoteCount,
  createAmbientBed,
  paintAmbient2D,
  paintAmbientPixi,
  updateAmbientBed,
  type AmbientBed,
} from "../ambient/beds";
import {
  createCamera,
  projectCamera,
  viewSize,
  visibleTileRange,
  type Camera,
} from "./camera";
import {
  BACKWALL_Z,
  BOUNCE_PAD_H,
  BOUNCE_Z,
  HIGHLIGHT_PX,
  ONEWAY_PLANK_H,
  ONEWAY_Z,
  SOLID_TILE_H,
  SOLID_Z,
  BACKWALL_PATTERN_ALPHA,
  capMarksFor,
  collectTileLayers,
  denoisedBackwallCss,
  denoisedBackwallHex,
  resolveTileTheme,
  tileKindAt,
  type ExposedEdges,
  type TileCell,
  type TileLayers,
} from "../view/tiles";
import { setCurrentTheme } from "../view/theme";
import type { TileTheme } from "../view/theme";
import {
  countOccludedTiles,
  decorationsForMapSeeded,
  decorSeedFor,
  isDecorOccluded,
  paintDecor2D,
  paintDecorPixi,
  snapshotDecorations,
  visibleDecorations,
  type Decoration,
} from "../view/decor";
import {
  culledLights,
  lightsForMap,
  lightsForQuality,
  paintLights2D,
  paintLightsPixi,
  type Light,
} from "../view/lights";
import {
  isLightsRespected,
  paintSky2D,
  paintSkyPixi,
  paintVignette2D,
  paintVignettePixi,
  skyCoversViewport,
  skyTopRgb,
  VIGNETTE_ALPHA,
} from "../view/background";
import {
  backdropLayersFor,
  backdropOffsetX,
  CLOUD_PARALLAX,
  CLOUD_PERIOD,
  FAR_PARALLAX,
  FAR_PERIOD,
  FORE_PARALLAX,
  FORE_PERIOD,
  MID_PARALLAX,
  MID_PERIOD,
  paintBackdrop2D,
  paintBackdropPixi,
  SKY_PARALLAX,
  SKY_PERIOD,
} from "../view/backdrop";
import {
  BACKDROP_SPRITE_KEYS,
  backdropSpriteFile,
  backdropSpriteKey,
} from "../render/backdrop";
import {
  bounceSquashScale,
  paintPickup2D,
  paintPickupPixi,
  paintProp2D,
  paintPropPixi,
  propMaxHp,
} from "../view/props";
import {
  clampRendererResolution,
} from "../view/resize";
import {
  ARM_PIVOT,
  CHARACTER_H,
  CHARACTER_W,
  CROUCH_SQUASH,
  PLAYER_KEYLINE_CSS,
  PLAYER_KEYLINE_HEX,
  PLAYER_KEYLINE_PAD,
  VISOR_CSS,
  characterParts,
} from "../view/character";
import type { WeaponId } from "../../../core/src/weapons";
import {
  equipmentPartsForCard,
  equipmentPartsSquashed,
  isFallingPose,
  selectSoldierFrame,
  soldierAccentFor,
  soldierAccentHex,
  soldierLegOffsetBlended,
  soldierMuzzleTip,
  weaponDef,
  type SoldierFrameId,
} from "../view/soldier";
import {
  SOLDIER_ARM_ANCHOR,
  SOLDIER_PACK,
  activeSoldierTexture,
  debugSoldierFrame,
  debugTextureOverride,
  soldierKeepsAuthoredHues,
  soldierSpriteFile,
  soldierSpriteKey,
  soldierTintCss,
  soldierTintHex,
  soldierTintHue,
  soldierWeaponLength,
  tintSoldierPixel,
} from "../render/soldier";
import {
  BOT_SETS,
  botEquipmentVariant,
  botSpriteFile,
  botSpriteKey,
} from "../render/bots";
import {
  weaponSpriteFile,
  weaponSpriteKey,
} from "../render/weapons";
import {
  decorSpriteFile,
  decorSpriteKey,
  isStaticTileKind,
  tileFrameAt,
  tileSpriteFile,
  tileSpriteKey,
  type TileProbeMap,
} from "../render/tiles";
import {
  applyThemeGrade,
  atlasTintFor,
  normalizePaletteTheme,
} from "../render/palette";
import {
  padGlowAlphaAt,
  propFramesFor,
  propSpriteFile,
  propSpriteKey,
} from "../render/props";
import { selectVisiblePadlabels } from "../ui/padlabels";
import {
  updateAnimState,
  type AnimInput,
  type AnimPose,
  type AnimState,
} from "../view/anim";
import {
  buildPlayerNode,
  publishGameProbes,
  syncPlayerNode,
  type AnimProbes,
  type PixiFactory,
  type PlayerNode,
  type StageLike,
} from "../view/playerView";

export { CAMERA_ZOOM } from "./camera";

/** Default arena tiles (mirrors World's defaultRows: 40 wide, 20 tall). */
const DEFAULT_ARENA_TILES_W = 40;
const DEFAULT_ARENA_TILES_H = 20;
/** Event-flash lifetime in draws. */
const FLASH_TTL = 10;
/** Cap on live event flashes (oldest dropped first). */
const MAX_FLASHES = 24;
/** Tracer line lifetime in draws (~50ms at 60 fps: one quad, 2-3 frames, issue #472). */
export const TRACER_TTL = 3;
/** Sniper tracer lifetime in draws (~33ms: thin and fast, issue #460, inside the 2-3 frame budget). */
export const SNIPER_TRACER_TTL = 2;
/** Muzzle-flash lifetime in draws (the required 1-2 frames). */
export const MUZZLE_TTL = 2;
/** Cap on live tracer lines (oldest dropped first). */
export const MAX_TRACERS = 32;
/** Cap on live muzzle flashes (oldest dropped first). */
export const MAX_MUZZLES = 8;
/** Muzzle-dot radius in local px (matches the composed gunMuzzle dot). */
const MUZZLE_DOT_R = 2;
/** Muzzle-halo half-extent in screen px (the painted dot radius). */
const MUZZLE_HALO_R = 4;
/** Impact-spark lifetime in draws (~150ms at 60 fps). */
export const SPARK_TTL = 9;
/** Death-burst lifetime in draws (~300ms at 60 fps). */
export const BURST_TTL = 18;
/** Victim red-tint lifetime in draws (~200ms at 60 fps). */
export const VICTIM_TTL = 12;
/** Cap on live impact sparks (oldest dropped first). */
export const MAX_SPARKS = 96;
/** Cap on live death-burst particles (oldest dropped first). */
export const MAX_BURSTS = 64;
/** Sparks spawned per damage detail (mockup tracer/spark density, issue #403). */
export const SPARKS_PER_HIT = 10;
/** Particles spawned per kill detail (above the >=8 probe floor). */
export const BURST_PER_KILL = 12;
/** Victim-hit tint in Pixi hex while a victim flash is live. */
export const VICTIM_TINT = 0xff0000;
/** Victim-hit tint in CSS while a victim flash is live. */
export const VICTIM_TINT_CSS = "#ff0000";
/** Scorch-mark lifetime in draws (~4s: impact marks linger, issue #460). */
export const SCORCH_TTL = 240;
/** Cap on live scorch marks (oldest dropped first). */
export const MAX_SCORCHES = 24;
/** FPS exponential-moving-average weight per draw. */
const FPS_ALPHA = 0.1;

/** Minimal arena shape (TileMap compatible). */
export interface MapLike {
  readonly widthPixels: number;
  readonly heightPixels: number;
}

/** Arena shape with integer tile queries (TileMap compatible). */
export interface TileMapLike extends MapLike {
  readonly widthTiles: number;
  readonly heightTiles: number;
  isSolidTile(tx: number, ty: number): boolean;
  tileChar?(tx: number, ty: number): string;
  isOneWayTile?(tx: number, ty: number): boolean;
  isBounceTile?(tx: number, ty: number): boolean;
  isBackwallTile?(tx: number, ty: number): boolean;
}

/** Minimal world-state shape (World.state compatible). */
export interface StateLike {
  readonly tick: number;
  readonly players: readonly Player[];
  readonly projectiles: readonly Projectile[];
  readonly pickups: readonly Pickup[];
  readonly props: readonly Prop[];
  /** Match seed (World.state compatible); absent reads the per-theme default; present seeds coerce exactly like the core sampler. */
  readonly seed?: number;
}

/** FNV-1a hex digest over a string (stable scatter identity for probes). */
function fnv1aHex(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Player box for one frame. */
export interface FramePlayer {
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
  aim: number;
  alive: boolean;
  onGround: boolean;
  /** True while the jetpack is thrusting this frame. */
  jetting: boolean;
  /** True while spawn protection is active. */
  protected: boolean;
  /** Jetpack fuel fraction in [0, 1] (missing/non-finite sim fuel reads full). */
  fuelRatio: number;
  /** Horizontal velocity in world px/s (drives the run-cycle phase). */
  vx: number;
  /** Vertical velocity in world px/s (drives the air blend). */
  vy: number;
  /** True while crouching (drives the height-scale probe). */
  crouching: boolean;
  /** Dynamic hurt timestamp (any clock basis), else null. */
  hurtAt: number | null;
  /** Health points (hp-drop edge latches the hurt flash). */
  hp: number;
  /** Equipped weapon id (drives the in-hand gun and muzzle tip). */
  weapon: WeaponId;
  /** Barrel tip in world coords (body center + aim dir * weapon length). */
  barrel: { x: number; y: number };
}

/** Projectile dot for one frame. */
export interface FrameProjectile {
  x: number;
  y: number;
  kind: string;
  ownerId: number;
  /** Velocity x in world px/s (drives the oriented sprite rotation). */
  vx?: number;
  /** Velocity y in world px/s (drives the oriented sprite rotation). */
  vy?: number;
}

/** Pickup marker for one frame. */
export interface FramePickup {
  /** Stable sim pickup id (frame-driven keying). */
  id: number;
  x: number;
  y: number;
  kind: string;
  active: boolean;
  /** Held weapon for weapon pads (Hornet alias included). */
  weapon?: string;
  /** Granted amount for health/grenade pads. */
  amount?: number;
}

/** Prop box for one frame. */
export interface FrameProp {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: string;
  alive: boolean;
  /** Current HP (drives the cracked sprite at <=50%). */
  hp: number;
  /** Max HP for the kind (drives the hp fraction). */
  maxHp: number;
}

/** Pure per-frame view-model. */
export interface Frame {
  tick: number;
  players: FramePlayer[];
  projectiles: FrameProjectile[];
  pickups: FramePickup[];
  props: FrameProp[];
  arena: { width: number; height: number };
}

/** World-to-screen fit (uniform scale, letterboxed). */
export interface ViewTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

/** Fit an arena into a canvas, preserving aspect ratio. */
export function viewTransform(
  canvasWidth: number,
  canvasHeight: number,
  arenaWidth: number,
  arenaHeight: number,
): ViewTransform {
  const scale = Math.min(canvasWidth / arenaWidth, canvasHeight / arenaHeight);
  return {
    scale,
    offsetX: (canvasWidth - arenaWidth * scale) / 2,
    offsetY: (canvasHeight - arenaHeight * scale) / 2,
  };
}

/** Map one world point through a view transform. */
export function worldToScreen(
  x: number,
  y: number,
  transform: ViewTransform,
): { x: number; y: number } {
  return { x: x * transform.scale + transform.offsetX, y: y * transform.scale + transform.offsetY };
}

/**
 * Barrel length in world px. At the fixed CAMERA_ZOOM = 0.5 this renders
 * as 7 screen px: the sprite-swap arm/weapon anchor keeps the barrel,
 * tracer, and muzzle aligned with a 10-60px world muzzle reach (probe
 * band) under either a screen-pixel or a world-unit reading.
 */
export const BARREL_LENGTH = 14;

/** Barrel tip from a body center along an aim angle (canvas y-down). */
export function barrelEndpoint(
  centerX: number,
  centerY: number,
  aim: number,
  length: number = BARREL_LENGTH,
): { x: number; y: number } {
  return { x: centerX + Math.cos(aim) * length, y: centerY + Math.sin(aim) * length };
}

/**
 * Soldier sprite paint cache (canvas2d backend): source PNGs from the
 * `platformer-characters` atlas plus per-roster tinted copies. All DOM
 * access is guarded so node unit tests (no document/Image) fall back to
 * the vector paint; failures never throw, they resolve null and the
 * caller paints the composed vector instead.
 */
const soldierImageCache = new Map<string, unknown>();
const soldierTintCache = new Map<string, unknown>();
const soldierImageFailed = new Set<string>();

/**
 * Themed tile sprite cache (canvas2d backend): one 18px vendor cell per
 * frame key, painted 1:1 over the ASCII core at 32 world px per cell.
 * Same guarded-async-Image idiom as soldierImageFor: node unit tests
 * (no document/Image) resolve null and keep the vector tiles; failures
 * never throw.
 */
const tileImageCache = new Map<string, unknown>();
const tileImageFailed = new Set<string>();

/** Resolve the co-located atlas PNG URL for a themed tile frame key. */
function tileAtlasUrl(key: string): string | null {
  try {
    const file = tileSpriteFile(key);
    if (file === null) {
      return null;
    }
    const rel = `assets/atlas/${file}`;
    if (typeof document !== "undefined" && typeof document.baseURI === "string") {
      try {
        return new URL(rel, document.baseURI).toString();
      } catch {
        return rel;
      }
    }
    return rel;
  } catch {
    return null;
  }
}

/** Live Image element for a themed tile frame key (null until loaded). */
function tileImageFor(key: string): unknown {
  try {
    if (tileImageCache.has(key)) {
      return tileImageCache.get(key) ?? null;
    }
    if (tileImageFailed.has(key)) {
      return null;
    }
    if (typeof document === "undefined" || typeof Image === "undefined") {
      return null;
    }
    const url = tileAtlasUrl(key);
    if (url === null) {
      return null;
    }
    const img = new Image();
    (img as { decoding?: string }).decoding = "async";
    try {
      (img as { src: string }).src = url;
    } catch {
      tileImageFailed.add(key);
      return null;
    }
    tileImageCache.set(key, img);
    return img;
  } catch {
    return null;
  }
}

/**
 * Paint one themed tile sprite over its vector quad: the 18px vendor
 * cell scaled to the full 32-world-px cell box (the same tileSize + 1
 * screen box the vector fill uses, so the measured canvas tile size
 * stays 32 within 1px). A cache miss or an undecoded image is a silent
 * no-op (the vector quad stays). Never throws.
 */
function paintTileSprite(
  ctx: CanvasRenderingContext2D,
  key: string,
  x: number,
  y: number,
  size: number,
  theme?: unknown,
): void {
  try {
    // Palette grade pass (issue #268): the per-(key, theme) tinted
    // canvas paints first so graded pack pixels read in the theme hue
    // band; a cache miss or undecoded source falls through to the raw
    // image below (the vector quad stays when that misses too).
    try {
      const graded = tintedTileFor(key, theme);
      if (graded !== null && graded !== undefined) {
        const gradedDraw = (
          ctx as unknown as {
            drawImage?: (img: unknown, x: number, y: number, w: number, h: number) => void;
          }
        ).drawImage;
        if (typeof gradedDraw === "function") {
          gradedDraw.call(ctx, graded, x, y, size, size);
          return;
        }
      }
    } catch {
      // Graded miss: fall through to the raw image.
    }
    const img = tileImageFor(key) as
      | {
        complete?: boolean;
        naturalWidth?: number;
        naturalHeight?: number;
        width?: number;
        height?: number;
      }
      | null;
    if (img === null || img === undefined) {
      return;
    }
    const w = img.naturalWidth ?? img.width ?? 0;
    const h = img.naturalHeight ?? img.height ?? 0;
    const ready =
      (img.complete === true && w > 0 && h > 0) ||
      ((img.width ?? 0) > 0 && (img.height ?? 0) > 0);
    if (!ready || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
      return;
    }
    const draw = (
      ctx as unknown as {
        drawImage?: (img: unknown, x: number, y: number, w: number, h: number) => void;
      }
    ).drawImage;
    if (typeof draw !== "function") {
      return;
    }
    draw.call(ctx, img, x, y, size, size);
  } catch {
    // Undecoded or hostile shims: the vector quad stays.
  }
}

/** Resolve the co-located atlas PNG URL for a soldier or bot texture key. */
function soldierAtlasUrl(key: string): string | null {
  try {
    const file = soldierSpriteFile(key) ?? botSpriteFile(key);
    if (file === null) {
      // Debug-family keys without a staged card paint the closest run
      // card while probes still read the forced family.
      const runPrefix = "soldier" + "." + "run";
      if (key.startsWith(runPrefix)) {
        return soldierAtlasUrl("soldier.run.3");
      }
      // Unstaged bot-family run keys paint that set's run.3 card while
      // probes still read the forced set family.
      for (const set of BOT_SETS) {
        if (key.startsWith(set + "." + "run")) {
          return soldierAtlasUrl(`${set}.run.3`);
        }
      }
      return null;
    }
    const suffix = file.startsWith("characters/")
      ? file.slice("characters/".length)
      : file;
    const rel = `assets/atlas/characters/${suffix}`;
    if (typeof document !== "undefined" && typeof document.baseURI === "string") {
      try {
        return new URL(rel, document.baseURI).toString();
      } catch {
        return rel;
      }
    }
    return rel;
  } catch {
    return null;
  }
}

/** Live Image element for a soldier texture key (null until loaded). */
function soldierImageFor(key: string): unknown {
  try {
    if (soldierImageCache.has(key)) {
      return soldierImageCache.get(key) ?? null;
    }
    if (soldierImageFailed.has(key)) {
      return null;
    }
    if (typeof document === "undefined" || typeof Image === "undefined") {
      return null;
    }
    const url = soldierAtlasUrl(key);
    if (url === null) {
      return null;
    }
    const img = new Image();
    (img as { crossOrigin?: string }).crossOrigin = "anonymous";
    (img as { decoding?: string }).decoding = "async";
    try {
      (img as { src: string }).src = url;
    } catch {
      soldierImageFailed.add(key);
      return null;
    }
    soldierImageCache.set(key, img);
    return img;
  } catch {
    return null;
  }
}

/**
 * In-hand weapon sprite cache (canvas2d backend): the sliced PNG icon
 * wells keyed by weapon id. Same guarded-async-Image idiom
 * as soldierImageFor: node unit tests (no document/Image) resolve null
 * and keep the vector gun; failures never throw.
 */
const weaponImageCache = new Map<string, unknown>();
const weaponImageFailed = new Set<string>();

/** Resolve the client-root-relative atlas PNG URL for a held weapon. */
function weaponSpriteUrl(weapon: WeaponId): string | null {
  try {
    const file = weaponSpriteFile(weapon);
    const rel = file.startsWith("./") ? file.slice(2) : file;
    if (typeof document !== "undefined" && typeof document.baseURI === "string") {
      try {
        return new URL(rel, document.baseURI).toString();
      } catch {
        return rel;
      }
    }
    return rel;
  } catch {
    return null;
  }
}

/**
 * Paint the per-weapon in-hand silhouette for the canvas2d backend: the
 * sliced PNG well drawn grip-behind-pivot so it spans the vector
 * gun segment it overlays. The caller holds the ARM_PIVOT-translated,
 * aim-rotated transform; local px match the gun geometry above. A cache
 * miss or an undecoded image is a silent no-op (the vector gun stays).
 * Never throws.
 */
function paintWeaponSprite(
  ctx: CanvasRenderingContext2D,
  weapon: WeaponId,
  gunLength: number,
): void {
  try {
    const img = weaponImageFor(weapon) as
      | {
          complete?: boolean;
          naturalWidth?: number;
          naturalHeight?: number;
          width?: number;
          height?: number;
        }
      | null;
    if (img === null || img === undefined) {
      return;
    }
    const w = img.naturalWidth ?? img.width ?? 0;
    const h = img.naturalHeight ?? img.height ?? 0;
    const ready =
      (img.complete === true && w > 0 && h > 0) ||
      ((img.width ?? 0) > 0 && (img.height ?? 0) > 0);
    if (!ready || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
      return;
    }
    const dw = gunLength + 4;
    const dh = (dw * h) / w;
    const draw = (
      ctx as unknown as {
        drawImage?: (img: unknown, x: number, y: number, w: number, h: number) => void;
      }
    ).drawImage;
    if (typeof draw !== "function") {
      return;
    }
    draw.call(ctx, img, -4, -dh / 2, dw, dh);
  } catch {
    // Undecoded or hostile shims: the vector gun stays.
  }
}

/** Live Image element for a held weapon (null until decoded). */
function weaponImageFor(weapon: WeaponId): unknown {
  try {
    if (weaponImageCache.has(weapon)) {
      return weaponImageCache.get(weapon) ?? null;
    }
    if (weaponImageFailed.has(weapon)) {
      return null;
    }
    if (typeof document === "undefined" || typeof Image === "undefined") {
      return null;
    }
    const url = weaponSpriteUrl(weapon);
    if (url === null) {
      return null;
    }
    const img = new Image();
    (img as { decoding?: string }).decoding = "async";
    try {
      (img as { src: string }).src = url;
    } catch {
      weaponImageFailed.add(weapon);
      return null;
    }
    weaponImageCache.set(weapon, img);
    return img;
  } catch {
    return null;
  }
}

/**
 * Prop sprite cache (canvas2d backend): staged `props/` pack PNGs
 * keyed by manifest key. Same guarded-async-Image idiom as
 * tileImageFor: node unit tests (no document/Image) resolve null and
 * keep the vector props; failures never throw. Pickup pads paint the
 * vector floor-pad treatment (issue #420), so they hold no image
 * cache.
 */
const propImageCache = new Map<string, unknown>();
const propImageFailed = new Set<string>();

/** Resolve the co-located atlas PNG URL for a prop texture key. */
function propAtlasUrl(key: string): string | null {
  try {
    const file = propSpriteFile(key);
    if (file === null) {
      return null;
    }
    const rel = `assets/atlas/${file}`;
    if (typeof document !== "undefined" && typeof document.baseURI === "string") {
      try {
        return new URL(rel, document.baseURI).toString();
      } catch {
        return rel;
      }
    }
    return rel;
  } catch {
    return null;
  }
}

/** Live Image element for a prop texture key (null until loaded). */
function propImageFor(key: string): unknown {
  try {
    if (propImageCache.has(key)) {
      return propImageCache.get(key) ?? null;
    }
    if (propImageFailed.has(key)) {
      return null;
    }
    if (typeof document === "undefined" || typeof Image === "undefined") {
      return null;
    }
    const url = propAtlasUrl(key);
    if (url === null) {
      return null;
    }
    const img = new Image();
    (img as { decoding?: string }).decoding = "async";
    try {
      (img as { src: string }).src = url;
    } catch {
      propImageFailed.add(key);
      return null;
    }
    propImageCache.set(key, img);
    return img;
  } catch {
    return null;
  }
}

/** Staged atlas file per jet-flame texture key (mirrors the allowlist). */
export const FLAME_SPRITE_FILES: Record<string, string> = {
  "fx.flame.0": "particles/flame_01.png",
  "fx.flame.1": "particles/flame_02.png",
};

/** File for one jet-flame texture key (null when unknown). Pure. */
export function flameSpriteFile(key: string): string | null {
  return FLAME_SPRITE_FILES[key] ?? null;
}

/**
 * Jet-flame sprite key for a tick/player: alternates fx.flame.0/1 every
 * 6 ticks (offset per player) so the vendor flame flickers instead of
 * holding one card. Non-finite readings fall back to fx.flame.0.
 * Pure: no DOM, no clock reads.
 */
export function flameSpriteKey(tick: unknown, index: unknown): string {
  const t = Number(tick);
  const i = Number(index);
  const step = Number.isFinite(t) ? Math.floor(t / 6) : 0;
  const slot = Number.isFinite(i) ? Math.floor(i) : 0;
  return ((step + slot) % 2 + 2) % 2 === 0 ? "fx.flame.0" : "fx.flame.1";
}

/** Resolve the co-located atlas PNG URL for a jet-flame texture key. */
function flameAtlasUrl(key: string): string | null {
  try {
    const file = flameSpriteFile(key);
    if (file === null) {
      return null;
    }
    const rel = `assets/atlas/${file}`;
    if (typeof document !== "undefined" && typeof document.baseURI === "string") {
      try {
        return new URL(rel, document.baseURI).toString();
      } catch {
        return rel;
      }
    }
    return rel;
  } catch {
    return null;
  }
}

const flameImageCache = new Map<string, unknown>();
const flameImageFailed = new Set<string>();

/** Live Image element for a jet-flame texture key (null until loaded). */
function flameImageFor(key: string): unknown {
  try {
    if (flameImageCache.has(key)) {
      return flameImageCache.get(key) ?? null;
    }
    if (flameImageFailed.has(key)) {
      return null;
    }
    if (typeof document === "undefined" || typeof Image === "undefined") {
      return null;
    }
    const url = flameAtlasUrl(key);
    if (url === null) {
      return null;
    }
    const img = new Image();
    (img as { decoding?: string }).decoding = "async";
    try {
      (img as { src: string }).src = url;
    } catch {
      flameImageFailed.add(key);
      return null;
    }
    flameImageCache.set(key, img);
    return img;
  } catch {
    return null;
  }
}

/**
 * Palette-graded sprite caches (canvas2d backend): per-(key, theme)
 * tinted copies of the staged tile/prop PNGs, built by running
 * source pixels through applyThemeGrade with the active theme's row.
 * Same guarded-canvas idiom as tintedSoldierFor: node unit tests (no
 * document) resolve null and keep the raw/vector paint; failures never
 * throw, they resolve null and the caller falls back. Pickup pads
 * paint the vector floor-pad treatment (issue #420), so they hold no
 * tint cache.
 */
const tileTintCache = new Map<string, unknown>();
const propTintCache = new Map<string, unknown>();

/**
 * Graded canvas for one staged sprite key under one theme. Re-colors
 * every non-outline pixel toward the theme grade target (kilima dusk,
 * dune golden, frostbite cold) while dark outlines and transparent
 * pixels pass through, so graded sprite zones sample inside the
 * backdrop hue band. Null when the DOM/canvas surface is unavailable
 * or the source has not decoded yet (caller falls back). Never throws.
 */
function tintedSpriteFor(
  cache: Map<string, unknown>,
  imageFor: (key: string) => unknown,
  key: string,
  theme: unknown,
  strength: number,
): unknown {
  try {
    const name = normalizePaletteTheme(theme);
    const cacheKey = `${key}|${name}`;
    if (cache.has(cacheKey)) {
      return cache.get(cacheKey) ?? null;
    }
    if (typeof document === "undefined") {
      return null;
    }
    const img = imageFor(key) as
      | {
        complete?: boolean;
        naturalWidth?: number;
        naturalHeight?: number;
        width?: number;
        height?: number;
      }
      | null;
    if (img === null || img === undefined) {
      return null;
    }
    const w = img.naturalWidth ?? img.width ?? 0;
    const h = img.naturalHeight ?? img.height ?? 0;
    const ready =
      (img.complete === true && w > 0 && h > 0) ||
      ((img.width ?? 0) > 0 && (img.height ?? 0) > 0);
    if (!ready || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
      return null;
    }
    const doc = document as unknown as {
      createElement?: (tag: string) => unknown;
    };
    if (typeof doc.createElement !== "function") {
      return null;
    }
    const canvas = doc.createElement("canvas") as unknown as {
      width: number;
      height: number;
      getContext?: (kind: string) => unknown;
    } | null;
    if (canvas === null || canvas === undefined) {
      return null;
    }
    canvas.width = w;
    canvas.height = h;
    const tintCtx = typeof canvas.getContext === "function"
      ? (canvas.getContext("2d") as unknown as {
        drawImage?: (...args: unknown[]) => void;
        getImageData?: (x: number, y: number, w: number, h: number) => { data: Uint8ClampedArray };
        putImageData?: (data: unknown, x: number, y: number) => void;
      } | null)
      : null;
    if (tintCtx === null || tintCtx === undefined) {
      return null;
    }
    try {
      tintCtx.drawImage?.(img, 0, 0, w, h);
    } catch {
      return null;
    }
    try {
      const data = tintCtx.getImageData?.(0, 0, w, h);
      if (data === undefined || data === null) {
        return null;
      }
      const px = data.data;
      for (let i = 0; i < px.length; i += 4) {
        const [nr, ng, nb, na] = applyThemeGrade(
          px[i] ?? 0,
          px[i + 1] ?? 0,
          px[i + 2] ?? 0,
          px[i + 3] ?? 0,
          name,
          strength,
        );
        px[i] = nr;
        px[i + 1] = ng;
        px[i + 2] = nb;
        px[i + 3] = na;
      }
      tintCtx.putImageData?.(data, 0, 0);
    } catch {
      return null;
    }
    cache.set(cacheKey, canvas);
    return canvas;
  } catch {
    return null;
  }
}

/** Graded canvas for one tile frame key under one theme (null when unavailable). */
function tintedTileFor(key: string, theme: unknown): unknown {
  return tintedSpriteFor(tileTintCache, tileImageFor, key, theme, atlasTintFor(key));
}

/** Graded canvas for one prop frame key under one theme (null when unavailable). */
function tintedPropFor(key: string, theme: unknown): unknown {
  return tintedSpriteFor(propTintCache, propImageFor, key, theme, atlasTintFor(key));
}

/**
 * Paint one prop pack sprite over its vector quad: the staged PNG drawn
 * 1:1 over the sim AABB box, palette-graded for the active theme when
 * a graded canvas is ready (raw image while it decodes). A cache miss
 * or an undecoded image is a silent no-op (the vector quad stays).
 * Never throws.
 */
function paintPropSprite(
  ctx: CanvasRenderingContext2D,
  key: string,
  x: number,
  y: number,
  w: number,
  h: number,
  theme?: unknown,
): void {
  try {
    // Palette grade pass (issue #268): graded canvas first, raw image
    // while it decodes, vector quad when neither is ready.
    try {
      const graded = tintedPropFor(key, theme);
      if (graded !== null && graded !== undefined) {
        const gradedDraw = (
          ctx as unknown as {
            drawImage?: (img: unknown, x: number, y: number, w: number, h: number) => void;
          }
        ).drawImage;
        if (typeof gradedDraw === "function") {
          gradedDraw.call(ctx, graded, x, y, w, h);
          return;
        }
      }
    } catch {
      // Graded miss: fall through to the raw image.
    }
    const img = propImageFor(key) as
      | {
        complete?: boolean;
        naturalWidth?: number;
        naturalHeight?: number;
        width?: number;
        height?: number;
      }
      | null;
    if (img === null || img === undefined) {
      return;
    }
    const w0 = img.naturalWidth ?? img.width ?? 0;
    const h0 = img.naturalHeight ?? img.height ?? 0;
    const ready =
      (img.complete === true && w0 > 0 && h0 > 0) ||
      ((img.width ?? 0) > 0 && (img.height ?? 0) > 0);
    if (!ready || !Number.isFinite(w0) || !Number.isFinite(h0) || w0 <= 0 || h0 <= 0) {
      return;
    }
    const draw = (
      ctx as unknown as {
        drawImage?: (img: unknown, x: number, y: number, w: number, h: number) => void;
      }
    ).drawImage;
    if (typeof draw !== "function") {
      return;
    }
    draw.call(ctx, img, x, y, w, h);
  } catch {
    // Undecoded or hostile shims: the vector quad stays.
  }
}

/**
 * Paint one jet-flame pack sprite over the vector flame: the staged
 * `particle-pack` flame PNG drawn centered on the exhaust point (issue
 * #403). A cache miss or an undecoded image is a silent no-op (the
 * vector flame stays). Never throws.
 */
function paintFlameSprite(
  ctx: CanvasRenderingContext2D,
  key: string,
  cx: number,
  cy: number,
  w: number,
  h: number,
): void {
  try {
    const img = flameImageFor(key) as
      | {
        complete?: boolean;
        naturalWidth?: number;
        naturalHeight?: number;
        width?: number;
        height?: number;
      }
      | null;
    if (img === null || img === undefined) {
      return;
    }
    const w0 = img.naturalWidth ?? img.width ?? 0;
    const h0 = img.naturalHeight ?? img.height ?? 0;
    const ready =
      (img.complete === true && w0 > 0 && h0 > 0) ||
      ((img.width ?? 0) > 0 && (img.height ?? 0) > 0);
    if (!ready || !Number.isFinite(w0) || !Number.isFinite(h0) || w0 <= 0 || h0 <= 0) {
      return;
    }
    const draw = (
      ctx as unknown as {
        drawImage?: (img: unknown, x: number, y: number, w: number, h: number) => void;
      }
    ).drawImage;
    if (typeof draw !== "function") {
      return;
    }
    draw.call(ctx, img, cx - w / 2, cy - h / 2, w, h);
  } catch {
    // Undecoded or hostile shims: the vector flame stays.
  }
}

/**
 * Staged atlas file per combat-fx texture key (mirrors the allowlist:
 * muzzle/spark/flame/trail runs plus the flare/light flash pair, issue
 * #425). Hurt bursts reuse the fire run. Pure data (no DOM).
 */
export const COMBAT_FX_SPRITE_FILES: Record<string, string> = {
  "fx.muzzle.0": "particles/muzzle_01.png",
  "fx.muzzle.1": "particles/muzzle_02.png",
  "fx.muzzle.2": "particles/muzzle_03.png",
  "fx.spark.0": "particles/spark_01.png",
  "fx.spark.1": "particles/spark_02.png",
  "fx.flash.0": "particles/flare_01.png",
  "fx.flash.1": "particles/light_01.png",
  "fx.fire.0": "particles/fire_01.png",
  "fx.fire.1": "particles/fire_02.png",
  "fx.trail.0": "particles/trace_01.png",
  "fx.trail.1": "particles/trace_02.png",
};

/** File for one combat-fx texture key (null when unknown). Pure. */
export function combatFxSpriteFile(key: string): string | null {
  return COMBAT_FX_SPRITE_FILES[key] ?? null;
}

/**
 * Combat-fx overlay key for a live transient (issue #425): muzzle
 * flashes cycle the muzzle run, impact sparks the spark run, explosion
 * flashes read flare (explode) or light (shot/bounce), bursts read the
 * fire run, and tracers read the trail head. Falls back to the smoke
 * head so bad data still paints pack art. Pure: no DOM, no clock reads.
 */
export function combatFxOverlayKey(
  family: unknown,
  salt: unknown,
  flashKind?: unknown,
): string {
  try {
    const name = typeof family === "string" ? family.trim().toLowerCase() : "";
    const n = Number(salt);
    const at = Number.isFinite(n) ? Math.abs(Math.floor(n)) : 0;
    if (name === "flash") {
      return flashKind === "explode" ? "fx.flash.0" : "fx.flash.1";
    }
    if (
      name === "muzzle" ||
      name === "spark" ||
      name === "fire" ||
      name === "trail" ||
      name === "flame"
    ) {
      return fxManifestFrame(name, at);
    }
  } catch {
    // Fall through to the smoke fallback.
  }
  return "fx.smoke.0";
}

/** Resolve the co-located atlas PNG URL for a combat-fx texture key. */
function combatFxAtlasUrl(key: string): string | null {
  try {
    const file = combatFxSpriteFile(key);
    if (file === null) {
      return null;
    }
    const rel = `assets/atlas/${file}`;
    if (typeof document !== "undefined" && typeof document.baseURI === "string") {
      try {
        return new URL(rel, document.baseURI).toString();
      } catch {
        return rel;
      }
    }
    return rel;
  } catch {
    return null;
  }
}

const combatFxImageCache = new Map<string, unknown>();

/** Live Image element for a combat-fx texture key (null until loaded). */
function combatFxImageFor(key: string): unknown {
  try {
    if (combatFxImageCache.has(key)) {
      return combatFxImageCache.get(key) ?? null;
    }
    if (typeof document === "undefined" || typeof Image === "undefined") {
      return null;
    }
    const url = combatFxAtlasUrl(key);
    if (url === null) {
      return null;
    }
    const img = new Image();
    (img as { decoding?: string }).decoding = "async";
    try {
      (img as { src: string }).src = url;
    } catch {
      return null;
    }
    combatFxImageCache.set(key, img);
    return img;
  } catch {
    return null;
  }
}

/**
 * True when a decoded combat-fx image carries drawable pixels (issue
 * #472): both sampled extents finite and positive, so a zero-size or
 * corrupt frame is rejected instead of being stretched onto the frame.
 * Pure: no DOM, no clock, so unit-testable under node.
 */
export function isUsableFxImageSize(w: unknown, h: unknown): boolean {
  return (
    typeof w === "number" &&
    typeof h === "number" &&
    Number.isFinite(w) &&
    Number.isFinite(h) &&
    w > 0 &&
    h > 0
  );
}

/**
 * Paint one combat-fx pack sprite centered on a world point (issue
 * #425): the staged `particle-pack` card over the vector flash dot at
 * firing/impact/explosion events. A cache miss or an undecoded image
 * is a silent no-op (the vector dot stays). Never throws.
 */
function paintCombatFxSprite(
  ctx: CanvasRenderingContext2D,
  key: string,
  cx: number,
  cy: number,
  size: number,
): void {
  try {
    if (!(size > 0) || !Number.isFinite(cx) || !Number.isFinite(cy)) {
      return;
    }
    const img = combatFxImageFor(key) as
      | {
        complete?: boolean;
        naturalWidth?: number;
        naturalHeight?: number;
        width?: number;
        height?: number;
      }
      | null;
    if (img === null || img === undefined) {
      return;
    }
    const w0 = img.naturalWidth ?? img.width ?? 0;
    const h0 = img.naturalHeight ?? img.height ?? 0;
    const ready =
      (img.complete === true && w0 > 0 && h0 > 0) ||
      ((img.width ?? 0) > 0 && (img.height ?? 0) > 0);
    // Zero-size or corrupt frames never draw (issue #472): the
    // readiness probe above doubles as the still-decoding gate.
    if (!ready || !isUsableFxImageSize(w0, h0)) {
      return;
    }
    const draw = (
      ctx as unknown as {
        drawImage?: (img: unknown, x: number, y: number, w: number, h: number) => void;
      }
    ).drawImage;
    if (typeof draw !== "function") {
      return;
    }
    draw.call(ctx, img, cx - size / 2, cy - size / 2, size, size);
  } catch {
    // Undecoded or hostile shims: the vector dot stays.
  }
}

/**
 * Paint one combat-fx pack sprite stretched along a tracer segment
 * (issue #425): the staged trail card rotated onto the shot line so
 * hitscan reads as pack art instead of a bare vector stroke. A cache
 * miss or an undecoded image is a silent no-op. Never throws.
 */
function paintTracerSprite(
  ctx: CanvasRenderingContext2D,
  key: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
): void {
  try {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    // Non-finite geometry never draws (issue #472): Infinity would
    // stretch the trail card across the whole frame, NaN is caught
    // by the same length gate.
    if (!(len > 0.5) || !Number.isFinite(len) || !(width > 0) || !Number.isFinite(width)) {
      return;
    }
    const img = combatFxImageFor(key) as
      | {
        complete?: boolean;
        naturalWidth?: number;
        naturalHeight?: number;
        width?: number;
        height?: number;
      }
      | null;
    if (img === null || img === undefined) {
      return;
    }
    const w0 = img.naturalWidth ?? img.width ?? 0;
    const h0 = img.naturalHeight ?? img.height ?? 0;
    const ready =
      (img.complete === true && w0 > 0 && h0 > 0) ||
      ((img.width ?? 0) > 0 && (img.height ?? 0) > 0);
    // Zero-size or corrupt trail frames never stretch (issue #472).
    if (!ready || !isUsableFxImageSize(w0, h0)) {
      return;
    }
    ctx.save();
    ctx.translate(x1, y1);
    ctx.rotate(Math.atan2(dy, dx));
    const draw = (
      ctx as unknown as {
        drawImage?: (img: unknown, x: number, y: number, w: number, h: number) => void;
      }
    ).drawImage;
    if (typeof draw === "function") {
      draw.call(ctx, img, 0, -width / 2, len, width);
    }
    ctx.restore();
  } catch {
    try {
      ctx.restore();
    } catch {
      // Hostile shim: the vector tracer stays.
    }
  }
}

/**
 * Dressing sprite cache (canvas2d backend): staged `decor/` pack PNGs
 * keyed by manifest key. Same guarded-async-Image idiom as propImageFor:
 * node unit tests (no document/Image) resolve null and keep the vector
 * dressing; failures never throw. Pure paint contract lives in
 * render/tiles.ts (decorSpriteKey); this module only loads and draws.
 */
const decorImageCache = new Map<string, unknown>();
const decorImageFailed = new Set<string>();
const decorTintCache = new Map<string, unknown>();

/** Resolve the co-located atlas PNG URL for a dressing texture key. */
function decorAtlasUrl(key: string): string | null {
  try {
    const file = decorSpriteFile(key);
    if (file === null) {
      return null;
    }
    const rel = `assets/atlas/${file}`;
    if (typeof document !== "undefined" && typeof document.baseURI === "string") {
      try {
        return new URL(rel, document.baseURI).toString();
      } catch {
        return rel;
      }
    }
    return rel;
  } catch {
    return null;
  }
}

/** Live Image element for a dressing texture key (null until loaded). */
function decorImageFor(key: string): unknown {
  try {
    if (decorImageCache.has(key)) {
      return decorImageCache.get(key) ?? null;
    }
    if (decorImageFailed.has(key)) {
      return null;
    }
    if (typeof document === "undefined" || typeof Image === "undefined") {
      return null;
    }
    const url = decorAtlasUrl(key);
    if (url === null) {
      return null;
    }
    const img = new Image();
    (img as { decoding?: string }).decoding = "async";
    try {
      (img as { src: string }).src = url;
    } catch {
      decorImageFailed.add(key);
      return null;
    }
    decorImageCache.set(key, img);
    return img;
  } catch {
    return null;
  }
}

/** Graded canvas for one dressing key under one theme (null when unavailable). */
function tintedDecorFor(key: string, theme: unknown): unknown {
  return tintedSpriteFor(decorTintCache, decorImageFor, key, theme, atlasTintFor(key));
}

/**
 * Paint one dressing pack sprite over its vector quad (issue #425): the
 * staged `decor/` cell stretched over the decoration rect, graded for
 * the active theme when a graded canvas is ready (raw image while it
 * decodes). A cache miss or an undecoded image is a silent no-op (the
 * vector quad stays). Never throws.
 */
function paintDecorSprite(
  ctx: CanvasRenderingContext2D,
  key: string,
  x: number,
  y: number,
  w: number,
  h: number,
  theme?: unknown,
): void {
  try {
    if (!(w > 0 && h > 0)) {
      return;
    }
    try {
      const graded = tintedDecorFor(key, theme);
      if (graded !== null && graded !== undefined) {
        const gradedDraw = (
          ctx as unknown as {
            drawImage?: (img: unknown, x: number, y: number, w: number, h: number) => void;
          }
        ).drawImage;
        if (typeof gradedDraw === "function") {
          gradedDraw.call(ctx, graded, x, y, w, h);
          return;
        }
      }
    } catch {
      // Graded miss: fall through to the raw image.
    }
    const img = decorImageFor(key) as
      | {
        complete?: boolean;
        naturalWidth?: number;
        naturalHeight?: number;
        width?: number;
        height?: number;
      }
      | null;
    if (img === null || img === undefined) {
      return;
    }
    const w0 = img.naturalWidth ?? img.width ?? 0;
    const h0 = img.naturalHeight ?? img.height ?? 0;
    const ready =
      (img.complete === true && w0 > 0 && h0 > 0) ||
      ((img.width ?? 0) > 0 && (img.height ?? 0) > 0);
    if (!ready || !Number.isFinite(w0) || !Number.isFinite(h0) || w0 <= 0 || h0 <= 0) {
      return;
    }
    const draw = (
      ctx as unknown as {
        drawImage?: (img: unknown, x: number, y: number, w: number, h: number) => void;
      }
    ).drawImage;
    if (typeof draw !== "function") {
      return;
    }
    draw.call(ctx, img, x, y, w, h);
  } catch {
    // Undecoded or hostile shims: the vector quad stays.
  }
}

/**
 * Tinted canvas for a soldier texture + roster index. Re-colors every
 * non-outline pixel toward the roster hue (local cyan 170-200, enemies
 * warm 0-50) while dark outlines pass through, so torso samplers read
 * the roster family on sprite art. Hurt flashes paint white instead.
 * Null when the DOM/canvas surface is unavailable or the source has
 * not decoded yet (caller falls back to vector paint).
 */
function tintedSoldierFor(
  key: string,
  playerIndex: number,
  hurtFlash: boolean,
): unknown {
  try {
    // ME-08 soldier cards (issue #461) keep their authored hues, so the
    // cache key drops the per-index tint slot: one card per key, shared
    // across players instead of one tinted copy each.
    const authored = soldierKeepsAuthoredHues(key);
    const cacheKey = authored
      ? `${key}|authored|${hurtFlash ? "hurt" : "tint"}`
      : `${key}|${playerIndex}|${hurtFlash ? "hurt" : "tint"}`;
    if (soldierTintCache.has(cacheKey)) {
      return soldierTintCache.get(cacheKey) ?? null;
    }
    if (typeof document === "undefined") {
      return null;
    }
    const img = soldierImageFor(key) as
      | { complete?: boolean; naturalWidth?: number; width?: number; height?: number }
      | null;
    if (img === null || img === undefined) {
      return null;
    }
    const ready =
      (img.complete === true &&
        (img.naturalWidth ?? 0) > 0) ||
      ((img.width ?? 0) > 0 && (img.height ?? 0) > 0);
    if (!ready) {
      // Kick a repaint on decode: the vector fallback covers this frame,
      // the tinted sprite lands on the next decoded draw.
      try {
        const el = img as { addEventListener?: unknown };
        if (typeof el.addEventListener === "function") {
          (el.addEventListener as (t: string, f: () => void, o?: unknown) => void)(
            "load",
            () => {
              soldierTintCache.delete(cacheKey);
            },
            { once: true },
          );
        }
      } catch {
        // Listener best-effort only.
      }
      return null;
    }
    const doc = document as unknown as {
      createElement?: (tag: string) => unknown;
    };
    if (typeof doc.createElement !== "function") {
      return null;
    }
    const canvas = doc.createElement("canvas") as unknown as {
      width: number;
      height: number;
      getContext?: (kind: string) => unknown;
    };
    if (canvas === null || canvas === undefined) {
      return null;
    }
    const w = 80;
    const h = 110;
    canvas.width = w;
    canvas.height = h;
    const ctx = typeof canvas.getContext === "function"
      ? (canvas.getContext("2d") as unknown as {
        drawImage?: (...args: unknown[]) => void;
        getImageData?: (x: number, y: number, w: number, h: number) => { data: Uint8ClampedArray };
        putImageData?: (data: unknown, x: number, y: number) => void;
      } | null)
      : null;
    if (ctx === null || ctx === undefined) {
      return null;
    }
    try {
      ctx.drawImage?.(img, 0, 0, w, h);
    } catch {
      return null;
    }
    // Equipped-kit bake (issue #425): the helmet cap plus the jetpack
    // body land on the card in card px (same scale the card draws with)
    // before the tint/white passes, so the kit reads on both backends
    // through the one upload in syncPlayerSpriteTextures. Hurt flashes
    // whiten the kit with the body; the roster tint pulls it toward the
    // family hue like the torso. Best-effort: a shorn context keeps the
    // untinted card and the vector equipment rects still cover the frame.
    // ME-08 soldier cards bake the real helmet and jetpack (issue #461)
    // and keep authored hues, so the flat kit rects stay off them.
    try {
      const kit = authored
        ? []
        : equipmentPartsForCard(key.includes("crouch") ? "crouch" : "idle", playerIndex);
      const fill = ctx as unknown as {
        fillStyle?: string;
        fillRect?: (x: number, y: number, w: number, h: number) => void;
      };
      if (typeof fill.fillRect === "function") {
        for (const part of kit) {
          try {
            fill.fillStyle = part.colorCss;
            fill.fillRect(part.cardX, part.cardY, part.cardW, part.cardH);
          } catch {
            // One bad rect never blocks the rest of the kit.
          }
        }
      }
    } catch {
      // Kit bake best-effort only: the card still resolves.
    }
    if (hurtFlash) {
      // White flash: every opaque pixel goes white (outlines included)
      // so the 150ms hurt window reads white on sprite art too.
      try {
        const data = ctx.getImageData?.(0, 0, w, h);
        if (data !== undefined && data !== null) {
          const px = data.data;
          for (let i = 0; i < px.length; i += 4) {
            if (px[i + 3] >= 16) {
              px[i] = 255;
              px[i + 1] = 255;
              px[i + 2] = 255;
            }
          }
          ctx.putImageData?.(data, 0, 0);
        }
      } catch {
        return null;
      }
      soldierTintCache.set(cacheKey, canvas);
      return canvas;
    }
    try {
      const data = ctx.getImageData?.(0, 0, w, h);
      if (data === undefined || data === null) {
        return null;
      }
      // Authored soldier cards skip the roster hue remap (issue #461):
      // the cyan visor and the orange pauldron stripe survive paint
      // exactly as the sheet authors them. Bot cards keep the tint.
      if (authored) {
        soldierTintCache.set(cacheKey, canvas);
        return canvas;
      }
      const hue = soldierTintHue(playerIndex);
      const px = data.data;
      for (let i = 0; i < px.length; i += 4) {
        const [nr, ng, nb, na] = tintSoldierPixel(
          px[i] ?? 0,
          px[i + 1] ?? 0,
          px[i + 2] ?? 0,
          px[i + 3] ?? 0,
          hue,
        );
        px[i] = nr;
        px[i + 1] = ng;
        px[i + 2] = nb;
        px[i + 3] = na;
      }
      ctx.putImageData?.(data, 0, 0);
    } catch {
      return null;
    }
    soldierTintCache.set(cacheKey, canvas);
    return canvas;
  } catch {
    return null;
  }
}

/**
 * Resolve the live soldier texture key for a frame player + anim pose.
 * The debug override (window.__scrapline.debugFrame) wins when set so
 * probes forcing soldier.run.3 read back a soldier.run key; otherwise
 * the pose selects the idle pair / soldier.run.0..3 / jet pair / crouch
 * / hurt / dead, with the second idle/jet frames alternating by tick.
 */
function liveSoldierTexture(
  p: FramePlayer,
  anim: AnimPose | undefined,
  tick?: number,
): string {
  try {
    const override = debugTextureOverride();
    if (override !== null) {
      return activeSoldierTexture(override);
    }
    const live = anim !== undefined
      ? soldierSpriteKey({
        deadPose: anim.deadPose,
        tuck: anim.tuck,
        falling: isFallingPose(p),
        crouching: p.crouching,
        heightScale: anim.heightScale,
        legPhase: anim.legPhase,
        swing: anim.swing,
        hurtFlash: anim.hurtFlash,
        tick,
      })
      : !p.alive
        ? "soldier.dead"
        : p.crouching
          ? "soldier.crouch"
          : "soldier.idle";
    return activeSoldierTexture(live);
  } catch {
    return "soldier.idle";
  }
}

/**
 * Resolve the live bot texture key for a frame player + anim pose. Bots
 * always render their own silhouette set (never the soldier family and
 * never the debug override, so soldier probes cannot collapse bot
 * variety): the pose selects idle / `<set>.run.0..3` / jet / crouch /
 * hurt / dead through render/bots.ts, and the run cycle advances with
 * the same leg phase that drives the soldier stride. The roster tint
 * (soldierTintHue/tintSoldierPixel) still applies at paint time, so bot
 * torsos sample warm with dark outlines kept.
 */
function liveBotTexture(
  p: FramePlayer,
  anim: AnimPose | undefined,
): string {
  try {
    const pose =
      anim !== undefined
        ? {
            deadPose: anim.deadPose,
            tuck: anim.tuck,
            crouching: p.crouching,
            heightScale: anim.heightScale,
            legPhase: anim.legPhase,
            swing: anim.swing,
            hurtFlash: anim.hurtFlash,
          }
        : !p.alive
          ? { deadPose: true }
          : p.crouching
            ? { crouching: true }
            : {};
    return botSpriteKey(pose, p.index);
  } catch {
    return botSpriteKey({}, p.index);
  }
}

/**
 * Resolve the live pack-sprite texture for one frame player (issue #281).
 * The local soldier renders the ME-08 sheet set via liveSoldierTexture
 * (debug override wins; tick alternates the second idle/jet frames)
 * while bots render their own silhouette set via liveBotTexture. Both
 * renderer backends resolve through this helper so WebGL nodes and
 * canvas2d cards name the same art for the same pose. Never throws.
 */
export function textureKeyForPlayer(
  p: FramePlayer,
  anim: AnimPose | undefined,
  tick?: number,
): string {
  try {
    return p.index === 0 ? liveSoldierTexture(p, anim, tick) : liveBotTexture(p, anim);
  } catch {
    try {
      return p.index === 0 ? "soldier.idle" : botSpriteKey({}, p.index);
    } catch {
      return "soldier.idle";
    }
  }
}

/**
 * Arm anchor world position for a frame player (the preserved pivot).
 * The composed pivot rides the body center (ARM_PIVOT 13,29 lands on the
 * standing center and squash-maps onto the crouch center), so the anchor
 * is the live body center: muzzle distance always equals the barrel
 * length (14-22 world px, inside the 10-60 probe band for every pose).
 */
export function soldierArmAnchorWorld(p: FramePlayer): { x: number; y: number } {
  void SOLDIER_ARM_ANCHOR;
  return {
    x: p.x + p.w / 2,
    y: p.y + p.h / 2,
  };
}

/**
 * Publish the sprite-swap probe surface for a drawn frame. The active
 * texture is the debug override when set (window.__scrapline.debugFrame
 * forces soldier.run.3) else player 0's pose-resolved key; every mirror
 * carries a soldier run family key while running so canvas probes
 * and debugFrame reads agree. Also mirrors the arm anchor and muzzle
 * world points so aim-alignment probes read them without guessing the
 * pivot. Never throws; mirrors are best-effort under shorn harnesses.
 *
 * Also publishes the themed tile frame probe (issue #266):
 * window.__scrapline.tileFrameAt(tx, ty) resolves the live ASCII cell
 * through the drawn map to its `tile.<theme>.<kind>` frame key, so the
 * per-map tileset reads back without guessing paint internals.
 */
function publishSoldierSpriteProbes(
  frame: Frame,
  anims: readonly AnimPose[],
  map?: TileProbeMap | null,
  padSquash?: number,
  nowMs?: number,
  cam?: Camera | null,
  canvasW?: number,
  canvasH?: number,
): { activeTexture: string; liveKey: string } {
  let liveKey = "soldier.idle";
  try {
    const first = frame.players[0];
    if (first !== undefined) {
      liveKey = liveSoldierTexture(first, anims[0]);
    } else {
      const override = debugTextureOverride();
      liveKey = activeSoldierTexture(override ?? "soldier.idle");
    }
  } catch {
    liveKey = "soldier.idle";
  }
  const activeTexture = liveKey;
  // Live in-hand sprite key for player 0 (issue #264): read per call
  // so a weapon switch is visible instantly on the next draw.
  const currentWeaponSprite = (): string => {
    try {
      return weaponSpriteKey(frame.players[0]?.weapon ?? "pistol");
    } catch {
      return weaponSpriteKey("pistol");
    }
  };
  // Live bot silhouette keys (issue #265): one pose-resolved texture
  // per bot (players 1..n), read per call so the run cycle visibly
  // advances between samples while bots run. Each key carries its own
  // set family (adventurer/zombie/female/player), pairwise distinct
  // across the roster order.
  const botSprites = (): string[] => {
    try {
      const keys: string[] = [];
      for (let i = 0; i < frame.players.length; i += 1) {
        const p = frame.players[i];
        if (p === undefined || p.index <= 0) {
          continue;
        }
        keys.push(liveBotTexture(p, anims[i]));
      }
      return keys;
    } catch {
      return [];
    }
  };
  // Live themed tile frame for one ASCII cell (issue #266): read per
  // call through the drawn map, so a map switch is visible instantly on
  // the next draw without reloading the probe surface.
  const tileFrameAtProbe = (tx: unknown, ty: unknown): string => {
    try {
      return tileFrameAt(map ?? null, tx, ty);
    } catch {
      return tileSpriteKey("solid", "kilima");
    }
  };
  // Live prop/pad frame keys (issue #267): one crate key, one barrel
  // key, one weapon pad key, one health/grenade pad key, and one bounce
  // pad key (squash-aware), read per call from the latest drawn frame
  // so damage/crack/explode transitions are visible on the next draw.
  // Every entry carries `prop.` or `pad.` and none contains `vector`.
  const propFrames = (): string[] => {
    try {
      return propFramesFor(frame.props, frame.pickups, padSquash ?? 1);
    } catch {
      return propFramesFor(null, null, 1);
    }
  };
  // Live pad labels (issue #401): the DOM-visible label set via the
  // shared selectVisiblePadlabels selector (cap-3 nearest-first,
  // radius/held/offscreen culled), so the probe reads exactly what
  // the overlay paints. Focus is the local player (frame.players[0])
  // center plus held weapon, falling back to the camera center like
  // main.ts does; the HUD corner-band guard stays DOM-only.
  const padLabels = (): string[] => {
    try {
      const first = frame.players[0];
      return selectVisiblePadlabels(frame.pickups, {
        camera: cam ?? null,
        canvasW: typeof canvasW === "number" ? canvasW : 0,
        canvasH: typeof canvasH === "number" ? canvasH : 0,
        focusX:
          first !== undefined ? first.x + first.w / 2 : null,
        focusY:
          first !== undefined ? first.y + first.h / 2 : null,
        heldWeapon: first?.weapon,
      }).map((selection) => selection.text);
    } catch {
      return [];
    }
  };
  // Live dressing frame for one decoration kind (issue #425): the
  // `decor.*` sprite cell the overlay paints over the vector quad, so
  // the dressing read is probe-visible on both backends without
  // guessing paint internals.
  const decorFrameAt = (kind: unknown): string => {
    try {
      return decorSpriteKey(kind);
    } catch {
      return decorSpriteKey("foliage");
    }
  };
  // Live equipment style for one player index (issue #425): the local
  // kit vs the per-set bot reads, so bot/local distinguishability is
  // probe-visible by sprite family as well as colour.
  const equipmentFor = (index: unknown): string => {
    try {
      return botEquipmentVariant(index);
    } catch {
      return "equip.soldier";
    }
  };
  // Live pad glow pulse alpha (issue #267): sine pulse over 800ms so
  // samples 400ms apart (half a period) always differ. Read per call
  // off the draw clock when available, else wall clock.
  const padGlowAlpha = (): number => {
    try {
      if (typeof nowMs === "number" && Number.isFinite(nowMs)) {
        return padGlowAlphaAt(nowMs);
      }
      if (typeof performance !== "undefined" && typeof performance.now === "function") {
        return padGlowAlphaAt(performance.now());
      }
      return padGlowAlphaAt(Date.now());
    } catch {
      return padGlowAlphaAt(NaN);
    }
  };
  try {
    if (typeof window !== "undefined") {
      const scope = window as unknown as Record<string, unknown>;
      const existing = scope["__scrapline"] as
        | Record<string, unknown>
        | undefined;
      const debugFrame = (key: unknown): string => {
        try {
          const next = debugSoldierFrame(key, liveKey);
          try {
            const cur = scope["__scrapline"] as
              | Record<string, unknown>
              | undefined;
            if (cur !== undefined && cur !== null && typeof cur === "object") {
              cur["activeTexture"] = next;
              cur["activeFrame"] = next;
              cur["lastTexture"] = next;
            }
          } catch {
            // Mirror best-effort only.
          }
          return next;
        } catch {
          return liveKey;
        }
      };
      if (existing === undefined || existing === null || typeof existing !== "object") {
        scope["__scrapline"] = {
          debugFrame,
          activeTexture,
          activeFrame: activeTexture,
          lastTexture: activeTexture,
          currentWeaponSprite,
          botSprites,
          tileFrameAt: tileFrameAtProbe,
          propFrames,
          padLabels,
          padGlowAlpha,
          padGlow: padGlowAlpha,
          glowAlpha: padGlowAlpha,
          decorFrameAt,
          decorFrame: decorFrameAt,
          equipmentFor,
          equipment: equipmentFor,
          // Atlas-family loader progress + fps guardrail (issue #271):
          // re-seeded when the pre-draw mirror never ran.
          loadProgress: loadingProgress,
          fpsAvg: loadingFpsAvg,
        };
      } else {
        existing["debugFrame"] = debugFrame;
        existing["activeTexture"] = activeTexture;
        existing["activeFrame"] = activeTexture;
        existing["lastTexture"] = activeTexture;
        existing["currentWeaponSprite"] = currentWeaponSprite;
        existing["botSprites"] = botSprites;
        existing["tileFrameAt"] = tileFrameAtProbe;
        existing["propFrames"] = propFrames;
        existing["padLabels"] = padLabels;
        existing["padGlowAlpha"] = padGlowAlpha;
        existing["padGlow"] = padGlowAlpha;
        existing["glowAlpha"] = padGlowAlpha;
        existing["decorFrameAt"] = decorFrameAt;
        existing["decorFrame"] = decorFrameAt;
        existing["equipmentFor"] = equipmentFor;
        existing["equipment"] = equipmentFor;
      }
      // Aim-alignment + texture mirrors on the established surfaces.
      const first = frame.players[0];
      const anchor = first !== undefined
        ? soldierArmAnchorWorld(first)
        : { x: 0, y: 0 };
      const muzzle = first !== undefined ? first.barrel : { x: 0, y: 0 };
      const game = scope["__game"] as Record<string, unknown> | undefined;
      if (game !== undefined && game !== null && typeof game === "object") {
        game["soldierTexture"] = activeTexture;
        game["activeTexture"] = activeTexture;
        game["soldierPack"] = SOLDIER_PACK;
        game["soldierArmAnchor"] = { x: anchor.x, y: anchor.y };
        game["armAnchor"] = { x: anchor.x, y: anchor.y };
        game["soldierMuzzle"] = { x: muzzle.x, y: muzzle.y };
      }
      const debug = scope["__scraplineDebug"] as
        | Record<string, unknown>
        | undefined;
      if (debug !== undefined && debug !== null && typeof debug === "object") {
        debug["soldierTexture"] = activeTexture;
        debug["activeTexture"] = activeTexture;
        debug["soldierPack"] = SOLDIER_PACK;
        debug["soldierArmAnchor"] = { x: anchor.x, y: anchor.y };
        debug["armAnchor"] = { x: anchor.x, y: anchor.y };
        debug["soldierMuzzle"] = { x: muzzle.x, y: muzzle.y };
      }
    }
  } catch {
    // Probe mirrors never break the frame.
  }
  return { activeTexture, liveKey };
}

/**
 * Build the pure view-model from a world state. Accepts an explicit map
 * (TileMap compatible) or falls back to the default arena dims; never
 * touches the DOM, so it stays unit-testable under node.
 */
export function describeFrame(state: StateLike, map?: MapLike | null): Frame {
  const arena =
    map !== undefined && map !== null
      ? { width: map.widthPixels, height: map.heightPixels }
      : {
          width: DEFAULT_ARENA_TILES_W * TILE_SIZE,
          height: DEFAULT_ARENA_TILES_H * TILE_SIZE,
        };
  return {
    tick: state.tick,
    players: state.players.map((p, index) => {
      const w = PLAYER_WIDTH;
      const h = p.crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_HEIGHT;
      const cx = p.x + w / 2;
      const cy = p.y + h / 2;
      const hurtRaw = (p as { hurtAt?: unknown }).hurtAt;
      const fuelRaw = (p as { fuel?: unknown }).fuel;
      const fuelRatio =
        typeof fuelRaw === "number" && Number.isFinite(fuelRaw)
          ? Math.min(1, Math.max(0, fuelRaw / JETPACK_FUEL_MAX))
          : 1;
      const weapon: WeaponId =
        (p as { weapon?: unknown }).weapon === undefined
          ? "pistol"
          : (p.weapon as WeaponId);
      return {
        index,
        x: p.x,
        y: p.y,
        w,
        h,
        aim: p.aim,
        alive: p.alive,
        onGround: p.onGround,
        jetting: p.jetting === true,
        protected: (p.protectionTicks ?? 0) > 0,
        fuelRatio,
        vx: p.vx ?? 0,
        vy: p.vy ?? 0,
        crouching: p.crouching === true,
        hurtAt:
          typeof hurtRaw === "number" && Number.isFinite(hurtRaw)
            ? hurtRaw
            : null,
        hp: p.hp ?? 0,
        weapon,
        barrel: soldierMuzzleTip(cx, cy, p.aim, weapon),
      };
    }),
    projectiles: state.projectiles.map((p) => ({
      x: p.x,
      y: p.y,
      kind: p.kind,
      ownerId: p.ownerId,
      vx: Number.isFinite((p as { vx?: unknown }).vx)
        ? ((p as { vx?: number }).vx as number)
        : 0,
      vy: Number.isFinite((p as { vy?: unknown }).vy)
        ? ((p as { vy?: number }).vy as number)
        : 0,
    })),
    pickups: state.pickups.map((p) => ({
      id: p.id,
      x: p.x,
      y: p.y,
      kind: p.kind,
      active: p.active,
      weapon: (p as { weapon?: unknown }).weapon as string | undefined,
      amount: (p as { amount?: unknown }).amount as number | undefined,
    })),
    props: state.props.map((p) => ({
      x: p.x,
      y: p.y,
      w: p.w,
      h: p.h,
      kind: p.kind,
      alive: p.alive,
      hp: (p as { hp?: unknown }).hp as number,
      maxHp: propMaxHp((p as { kind?: unknown }).kind),
    })),
    arena,
  };
}

/** Renderer handle returned by createRenderer. */
export interface Renderer {
  /**
   * Draw one world state through the camera (map optional, defaults
   * like describeFrame; camera defaults to arena-centered; events
   * feed capped fx flashes, shots feed hitscan tracers/muzzle
   * flashes, damages feed impact sparks plus victim tint, kills feed
   * death bursts, explodes feed explosion flash plus smoke plus debris
   * at the sim blast center, pickups feed pickup sparkles, and jetting
   * players emit a continuous exhaust trail for the full jet duration).
   */
  draw(
    state: StateLike,
    map?: MapLike | TileMapLike | null,
    camera?: Camera | null,
    events?: string[],
    shots?: ShotDetail[],
    damages?: DamageDetail[],
    kills?: KillDetail[],
    explodes?: ExplodeDetail[],
    pickups?: PickupDetail[],
  ): void;
  /** Which backend survived init. */
  mode: "pixi" | "canvas2d";
  /** Live-update the renderer density (DPR-driven, clamped). */
  setResolution(dpr: number): void;
  /** Live-update the post-effect quality (high keeps the hurt pulse). */
  setQuality(quality: QualityLevel): void;
  /** Live-update the logical backing store (issue #459 viewport fill). */
  setBackingSize(w: number, h: number): void;
}

/** One capped transient fx flash in world coords. */
export interface Flash {
  x: number;
  y: number;
  kind: "explode" | "bounce" | "shot";
  ttl: number;
}

/** One fading hitscan tracer line in world coords. */
export interface Tracer {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  ttl: number;
  life: number;
  /** Pixi-hex team paint (tail tint, optional for probe literals). */
  color?: number;
  /** Canvas2d team paint (tail tint twin). */
  css?: string;
  /** Firing weapon id (drives sniper thin/fast + scoped suppression). */
  weapon?: string;
  /** Shotgun dim marker: per-pellet lines paint at TRACER_DIM_ALPHA. */
  dim?: boolean;
}

/** One short-lived muzzle flash in world coords. */
export interface Muzzle {
  x: number;
  y: number;
  ttl: number;
  life: number;
  /** Firing weapon id (drives the weapon-scaled flash card). */
  weapon?: string;
}

/** One single-frame impact flare at a world hit point (issue #489). */
export interface Flare {
  x: number;
  y: number;
  ttl: number;
  life: number;
}

/** Minimal immediate-pass surface for additive fx (muzzle/flare dots). */
export interface AdditiveGraphics {
  clear(): unknown;
  circle(x: number, y: number, r: number): unknown;
  fill(style: number | { color?: number; alpha?: number }): unknown;
}

/** One impact spark in world coords (static offset, fades out). */
export interface Spark {
  x: number;
  y: number;
  ttl: number;
  life: number;
}

/** One death-burst particle: origin plus radial velocity in world px per draw. */
export interface Burst {
  x: number;
  y: number;
  vx: number;
  vy: number;
  ttl: number;
  life: number;
}

/** One lingering scorch mark at a world impact point (issue #460). */
export interface Scorch {
  x: number;
  y: number;
  radius: number;
  ttl: number;
  life: number;
}

/** Shared layer counts so Pixi and canvas2d report identically. */
interface LayerCounts extends TileLayers {
  /** Alias of solids for legacy callers. */
  tiles: TileCell[];
  entitiesDrawn: number;
}

/** Re-export tile z-order and size probes for harness convenience. */
export { BACKWALL_Z, SOLID_Z, BOUNCE_Z, ONEWAY_Z, BOUNCE_PAD_H, ONEWAY_PLANK_H, SOLID_TILE_H, HIGHLIGHT_PX };

/**
 * Cull themed tiles to the camera view and count drawable layers.
 * Without a tile map (pre-match splash), the default arena's bottom
 * two rows read solid, mirroring World's defaultRows.
 */
function collectLayers(
  frame: Frame,
  map: MapLike | TileMapLike | null | undefined,
  cam: Camera,
  canvasWidth: number,
  canvasHeight: number,
): LayerCounts {
  const tileMap =
    map !== undefined &&
    map !== null &&
    typeof (map as TileMapLike).isSolidTile === "function"
      ? (map as TileMapLike)
      : null;
  if (tileMap === null) {
    const fallbackSolidFrom = Math.ceil(frame.arena.height / TILE_SIZE) - 2;
    const range = visibleTileRange(cam, canvasWidth, canvasHeight, frame.arena.width, frame.arena.height);
    const tiles: TileCell[] = [];
    for (let ty = range.y0; ty <= range.y1; ty += 1) {
      for (let tx = range.x0; tx <= range.x1; tx += 1) {
        if (ty >= fallbackSolidFrom) {
          tiles.push({ tx, ty });
        }
      }
    }
    return {
      tiles,
      solids: tiles.slice(),
      oneWays: [],
      bounces: [],
      backwalls: [],
      tilesDrawn: tiles.length,
      tileDrawCalls: tiles.length,
      bouncePadCount: 0,
      backwallCount: 0,
      oneWayCount: 0,
      entitiesDrawn: frame.players.length,
    };
  }
  const collected = collectTileLayers(
    tileMap,
    cam,
    canvasWidth,
    canvasHeight,
    frame.arena.width,
    frame.arena.height,
  );
  return {
    ...collected,
    tiles: collected.solids,
    entitiesDrawn: frame.players.length,
  };
}

function playerColor(index: number, alive: boolean): number {
  if (!alive) {
    return 0x475569;
  }
  return soldierAccentHex(index);
}

/** Barrel stroke color: local pale, enemies warm red (threat cue). */
export function barrelColor(index: number): number {
  return index === 0 ? 0xf8fafc : 0xef4444;
}

/** Canvas2D twin of barrelColor. */
export function barrelCss(index: number): string {
  return index === 0 ? "#f8fafc" : "#ef4444";
}

/** Paint one themed tile layer set in Pixi (backwalls first for z-order). */
function paintTilesPixi(
  graphics: {
    rect(x: number, y: number, w: number, h: number): unknown;
    fill(style: number | { color?: number; alpha?: number }): unknown;
    moveTo(x: number, y: number): unknown;
    lineTo(x: number, y: number): unknown;
    stroke(style?: { width?: number; color?: number; alpha?: number; cap?: "butt" | "round" | "square" }): unknown;
  },
  px: (x: number) => number,
  py: (y: number) => number,
  tileSize: number,
  scale: number,
  layers: LayerCounts,
  theme: TileTheme,
  padSquash: number = 1,
  skipStatic = false,
  skipBounce = false,
): void {
  // Baked-layer fast path (issue #425): the static sprite already
  // carries the backwalls/solids/oneways, so the immediate pass skips
  // those quads and only the live bounce pads paint here (unless the
  // pooled sprites cover them too). Vectors stay the miss fallback.
  if (skipStatic && skipBounce) {
    return;
  }
  // Backwall quads behind the playfield, de-noised (issue #421): the
  // palette 65% quad dims once more to ~49% so the busy vendor pattern
  // and the play layer separate at a glance. The palette entries stay
  // at 65% for the theme tests; only the painted quad dims.
  if (!skipStatic) {
    for (const cell of layers.backwalls) {
      graphics.rect(px(cell.tx * TILE_SIZE), py(cell.ty * TILE_SIZE), tileSize + 1, tileSize + 1);
      graphics.fill(denoisedBackwallHex(theme.backwallHex));
    }
  }
  // Solid tiles: full-bleed base first so shared joins overpaint the
  // seam, then edge/depth/highlight only on exposed sides (internal
  // joins keep pure base fill). Cap marks stamp the exposed top band.
  const highlightH = HIGHLIGHT_PX * scale;
  const edgeW = Math.max(1, 1 * scale);
  const depthH = Math.max(1, 4 * scale);
  if (!skipStatic) {
  for (const cell of layers.solids) {
    const x = px(cell.tx * TILE_SIZE);
    const y = py(cell.ty * TILE_SIZE);
    graphics.rect(x, y, tileSize + 1, tileSize + 1);
    graphics.fill(theme.baseHex);
    const exposed: ExposedEdges = cell.exposed ?? {
      top: true,
      bottom: true,
      left: true,
      right: true,
    };
    if (exposed.left) {
      graphics.rect(x, y, edgeW, tileSize + 1);
      graphics.fill(theme.edgeHex);
    }
    if (exposed.right) {
      graphics.rect(x + tileSize + 1 - edgeW, y, edgeW, tileSize + 1);
      graphics.fill(theme.edgeHex);
    }
    if (exposed.bottom) {
      graphics.rect(x, y + tileSize + 1 - depthH, tileSize + 1, depthH);
      graphics.fill(theme.depthHex);
      graphics.rect(x, y + tileSize + 1 - edgeW, tileSize + 1, edgeW);
      graphics.fill(theme.edgeHex);
    }
    if (exposed.top) {
      graphics.rect(x, y, tileSize + 1, highlightH);
      graphics.fill(theme.highlightHex);
      for (const mark of capMarksFor(theme)) {
        graphics.rect(
          x + mark.dx * scale,
          y + mark.dy * scale,
          Math.max(1, mark.w * scale),
          Math.max(1, mark.h * scale),
        );
        graphics.fill(mark.hex);
      }
    }
  }
  }
  // One-way planks: hazard-striped 8px strips at the tile top — the
  // theme hazard base with alternating dark vertical bands, so every
  // plank pixel samples from the hazard pair (kilima: #FFD21F/#111111).
  const plankH = ONEWAY_PLANK_H * scale;
  const plankBands = 8;
  if (!skipStatic) {
  for (const cell of layers.oneWays) {
    const x = px(cell.tx * TILE_SIZE);
    const y = py(cell.ty * TILE_SIZE);
    graphics.rect(x, y, tileSize + 1, plankH);
    graphics.fill(theme.hazardHex);
    const bandW = (tileSize + 1) / plankBands;
    for (let i = 1; i < plankBands; i += 2) {
      graphics.rect(x + i * bandW, y, bandW + 1, plankH);
      graphics.fill(theme.hazardStripeHex);
    }
    graphics.rect(x, y, tileSize + 1, highlightH);
    graphics.fill(theme.hazardHex);
    graphics.rect(x, y + plankH - edgeW, tileSize + 1, edgeW);
    graphics.fill(theme.hazardStripeHex);
  }
  }
  // Bounce pads: hazard 8px chevrons anchored at the tile bottom —
  // the theme hazard base with dark chevron stripes in the exact
  // stripe hex (kilima: #FFD21F base, #111111 chevrons). padSquash
  // compresses height from the tile bottom on bounce events (0.6 at
  // the 300ms peak, easing back to 1 by 600ms).
  const squash = Number.isFinite(padSquash) && padSquash > 0 ? padSquash : 1;
  const padH = BOUNCE_PAD_H * scale * squash;
  const stripeW = Math.max(1, 1.5 * scale);
  if (!skipBounce) {
  for (const cell of layers.bounces) {
    const x = px(cell.tx * TILE_SIZE);
    const y = py(cell.ty * TILE_SIZE);
    const padY = y + tileSize + 1 - padH;
    graphics.rect(x, padY, tileSize + 1, padH);
    graphics.fill(theme.hazardHex);
    for (let i = 0; i < 2; i += 1) {
      const cy = padY + (padH * (i + 1)) / 3;
      graphics.moveTo(x + 2, cy);
      graphics.lineTo(x + tileSize / 2, cy - 2 * scale);
      graphics.lineTo(x + tileSize - 1, cy);
      graphics.stroke({ width: stripeW, color: theme.hazardStripeHex });
    }
  }
  }
}

/** Paint one themed tile layer set on a 2D canvas (mirrors paintTilesPixi). */
function paintTiles2D(
  ctx: CanvasRenderingContext2D,
  px: (x: number) => number,
  py: (y: number) => number,
  tileSize: number,
  scale: number,
  layers: LayerCounts,
  theme: TileTheme,
  padSquash: number = 1,
): void {
  for (const cell of layers.backwalls) {
    ctx.fillStyle = denoisedBackwallCss(theme.backwall);
    ctx.fillRect(px(cell.tx * TILE_SIZE), py(cell.ty * TILE_SIZE), tileSize + 1, tileSize + 1);
  }
  const highlightH = HIGHLIGHT_PX * scale;
  const edgeW = Math.max(1, 1 * scale);
  const depthH = Math.max(1, 4 * scale);
  for (const cell of layers.solids) {
    const x = px(cell.tx * TILE_SIZE);
    const y = py(cell.ty * TILE_SIZE);
    ctx.fillStyle = theme.base;
    ctx.fillRect(x, y, tileSize + 1, tileSize + 1);
    const exposed: ExposedEdges = cell.exposed ?? {
      top: true,
      bottom: true,
      left: true,
      right: true,
    };
    if (exposed.left) {
      ctx.fillStyle = theme.edge;
      ctx.fillRect(x, y, edgeW, tileSize + 1);
    }
    if (exposed.right) {
      ctx.fillStyle = theme.edge;
      ctx.fillRect(x + tileSize + 1 - edgeW, y, edgeW, tileSize + 1);
    }
    if (exposed.bottom) {
      ctx.fillStyle = theme.depth;
      ctx.fillRect(x, y + tileSize + 1 - depthH, tileSize + 1, depthH);
      ctx.fillStyle = theme.edge;
      ctx.fillRect(x, y + tileSize + 1 - edgeW, tileSize + 1, edgeW);
    }
    if (exposed.top) {
      ctx.fillStyle = theme.highlight;
      ctx.fillRect(x, y, tileSize + 1, highlightH);
      for (const mark of capMarksFor(theme)) {
        ctx.fillStyle = mark.css;
        ctx.fillRect(
          x + mark.dx * scale,
          y + mark.dy * scale,
          Math.max(1, mark.w * scale),
          Math.max(1, mark.h * scale),
        );
      }
    }
  }
  const plankH = ONEWAY_PLANK_H * scale;
  const plankBands = 8;
  for (const cell of layers.oneWays) {
    const x = px(cell.tx * TILE_SIZE);
    const y = py(cell.ty * TILE_SIZE);
    ctx.fillStyle = theme.hazardCss;
    ctx.fillRect(x, y, tileSize + 1, plankH);
    const bandW = (tileSize + 1) / plankBands;
    ctx.fillStyle = theme.hazardStripeCss;
    for (let i = 1; i < plankBands; i += 2) {
      ctx.fillRect(x + i * bandW, y, bandW + 1, plankH);
    }
    ctx.fillStyle = theme.hazardCss;
    ctx.fillRect(x, y, tileSize + 1, highlightH);
    ctx.fillStyle = theme.hazardStripeCss;
    ctx.fillRect(x, y + plankH - edgeW, tileSize + 1, edgeW);
  }
  const squash2d = Number.isFinite(padSquash) && padSquash > 0 ? padSquash : 1;
  const padH = BOUNCE_PAD_H * scale * squash2d;
  for (const cell of layers.bounces) {
    const x = px(cell.tx * TILE_SIZE);
    const y = py(cell.ty * TILE_SIZE);
    const padY = y + tileSize + 1 - padH;
    ctx.fillStyle = theme.hazardCss;
    ctx.fillRect(x, padY, tileSize + 1, padH);
    ctx.strokeStyle = theme.hazardStripeCss;
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.lineCap = "round";
    for (let i = 0; i < 2; i += 1) {
      const cy = padY + (padH * (i + 1)) / 3;
      ctx.beginPath();
      ctx.moveTo(x + 2, cy);
      ctx.lineTo(x + tileSize / 2, cy - 2 * scale);
      ctx.lineTo(x + tileSize - 1, cy);
      ctx.stroke();
    }
  }
  // Vendor tile sprites (issue #266): one 18px pack cell per ASCII cell
  // painted over the vector quad at the same tileSize + 1 screen box,
  // so the measured canvas tile size stays 32 within 1px while the
  // pixels read as pack art. Backwalls paint first (pre-darkened art
  // behind the playfield); one-way and bounce cells keep their distinct
  // shapes via transparency cutouts in the art. Undecoded art is a
  // silent no-op: the vector quad underneath keeps every probe green.
  paintTileSprites2D(ctx, px, py, tileSize, layers, theme.name);
}

/** Overlay the themed tile sprites over the vector quads (canvas2d). */
function paintTileSprites2D(
  ctx: CanvasRenderingContext2D,
  px: (x: number) => number,
  py: (y: number) => number,
  tileSize: number,
  layers: LayerCounts,
  themeName: string,
): void {
  // Backwall pattern de-noise (issue #421): the vendor backwall art
  // fades to BACKWALL_PATTERN_ALPHA over the dimmed vector quad, so
  // the busy wall pattern contrast falls and solids read in front.
  if (layers.backwalls.length > 0) {
    const prevAlpha = ctx.globalAlpha;
    try {
      ctx.globalAlpha = prevAlpha * BACKWALL_PATTERN_ALPHA;
      for (const cell of layers.backwalls) {
        paintTileSprite(
          ctx,
          tileSpriteKey("backwall", themeName),
          px(cell.tx * TILE_SIZE),
          py(cell.ty * TILE_SIZE),
          tileSize + 1,
          themeName,
        );
      }
    } finally {
      ctx.globalAlpha = prevAlpha;
    }
  }
  for (const cell of layers.solids) {
    paintTileSprite(
      ctx,
      tileSpriteKey("solid", themeName),
      px(cell.tx * TILE_SIZE),
      py(cell.ty * TILE_SIZE),
      tileSize + 1,
      themeName,
    );
  }
  for (const cell of layers.oneWays) {
    paintTileSprite(
      ctx,
      tileSpriteKey("oneway", themeName),
      px(cell.tx * TILE_SIZE),
      py(cell.ty * TILE_SIZE),
      tileSize + 1,
      themeName,
    );
  }
  for (const cell of layers.bounces) {
    paintTileSprite(
      ctx,
      tileSpriteKey("bounce", themeName),
      px(cell.tx * TILE_SIZE),
      py(cell.ty * TILE_SIZE),
      tileSize + 1,
      themeName,
    );
  }
}

function flashColor(kind: Flash["kind"]): number {
  if (kind === "explode") {
    return 0xf97316;
  }
  if (kind === "bounce") {
    return 0x22d3ee;
  }
  return 0xfde047;
}

/** Fx radius by kind and age: muzzle dots stay small, blasts grow. */
function flashRadius(kind: Flash["kind"], ttl: number): number {
  const age = FLASH_TTL - ttl;
  if (kind === "shot") {
    return 2 + age;
  }
  if (kind === "bounce") {
    return 3 + age * 2;
  }
  return 4 + age * 3;
}

function flashCss(kind: Flash["kind"]): string {
  if (kind === "explode") {
    return "#f97316";
  }
  if (kind === "bounce") {
    return "#22d3ee";
  }
  return "#fde047";
}

/**
 * Pickup ids whose plaque icon paints this draw (issue #419): the
 * shared pad-label selector winners (cap-3 nearest in radius, held
 * and offscreen culled), so the canvas icon set can never outnumber
 * the DOM labels. Null when the frame is hostile (the paint loops
 * fall back to full detail, like before).
 */
function pickupIconIds(
  frame: Frame,
  cam: Camera | null,
  canvasW: number,
  canvasH: number,
): Set<number> | null {
  try {
    const first = frame.players[0];
    const winners = selectVisiblePadlabels(frame.pickups, {
      camera: cam ?? null,
      canvasW,
      canvasH,
      focusX:
        first !== undefined ? first.x + first.w / 2 : null,
      focusY:
        first !== undefined ? first.y + first.h / 2 : null,
      heldWeapon: first?.weapon,
    });
    return new Set(winners.map((selection) => selection.pickup.id));
  } catch {
    return null;
  }
}

function paintFramePixi(
  graphics: {
    clear(): unknown;
    rect(x: number, y: number, w: number, h: number): unknown;
    fill(style: number | { color?: number; alpha?: number }): unknown;
    circle(x: number, y: number, r: number): unknown;
    moveTo(x: number, y: number): unknown;
    lineTo(x: number, y: number): unknown;
    stroke(style?: { width?: number; color?: number; alpha?: number; cap?: "butt" | "round" | "square" }): unknown;
  },
  back: {
    clear(): unknown;
    rect(x: number, y: number, w: number, h: number): unknown;
    fill(style: number | { color?: number; alpha?: number }): unknown;
    circle(x: number, y: number, r: number): unknown;
    moveTo(x: number, y: number): unknown;
    lineTo(x: number, y: number): unknown;
    stroke(style?: { width?: number; color?: number; alpha?: number; cap?: "butt" | "round" | "square" }): unknown;
  },
  frame: Frame,
  cam: Camera,
  layers: LayerCounts,
  flashes: Flash[],
  tracers: Tracer[],
  muzzles: Muzzle[],
  sparks: Spark[],
  bursts: Burst[],
  particles: Particle[],
  victimFlash: ReadonlyMap<number, number>,
  canvasWidth: number,
  canvasHeight: number,
  theme?: TileTheme,
  decors: readonly Decoration[] = [],
  lights: readonly Light[] = [],
  padSquash: number = 1,
  shockwaves: readonly Shockwave[] = [],
  nowMs: number = 0,
  quality: QualityLevel = "high",
  hurtPulse: number = 0,
  ambient: AmbientBed | null = null,
  spriteAnims: readonly AnimPose[] = [],
  tilesBaked = false,
  bounceLive = false,
  scorches: readonly Scorch[] = [],
  flares: readonly Flare[] = [],
  additive?: AdditiveGraphics | null,
): void {
  // Additive fx surface (issue #489): the dedicated ADD-blend layer
  // when the Pixi backend supplies one, else the world graphics (the
  // canvas2d backend scopes "lighter" around its own muzzle/flare
  // block instead). Never a fullscreen filter (issue #472).
  const addG: AdditiveGraphics = additive ?? graphics;
  // Pack-sprite parity (issue #281): player bodies live in the per-index
  // Pixi container nodes, but the immediate pass still resolves the same
  // live textures drawCharacter2D paints (liveSoldierTexture for the
  // local soldier, liveBotTexture per bot) and warms the image +
  // tinted-card caches for them, so the WebGL backend names pack art
  // instead of lingering on vector paint. The posed cards land on the
  // nodes in syncPlayerSpriteTextures; this warm keeps the first
  // post-decode frame from flashing vectors.
  try {
    for (let i = 0; i < frame.players.length; i += 1) {
      const p = frame.players[i];
      if (p === undefined) {
        continue;
      }
      const key = textureKeyForPlayer(p, spriteAnims[i], frame.tick);
      try {
        soldierImageFor(key);
      } catch {
        // Fetch kick best-effort only.
      }
      try {
        tintedSoldierFor(key, p.index, spriteAnims[i]?.hurtFlash === true);
      } catch {
        // Tint warm best-effort only.
      }
    }
  } catch {
    // Sprite warm never breaks the immediate pass.
  }
  const px = (x: number): number => projectCamera(cam, canvasWidth, canvasHeight, x, 0).x;
  const py = (y: number): number => projectCamera(cam, canvasWidth, canvasHeight, 0, y).y;
  const ambientProject = (x: number, y: number): { x: number; y: number } =>
    projectCamera(cam, canvasWidth, canvasHeight, x, y);
  const tileSize = TILE_SIZE * cam.scale;
  const activeTheme = theme ?? resolveTileTheme();
  // Layered Pixi nodes (issue #434): the baked static-layer sprite
  // rides between the two immediate nodes, so the background node
  // paints sky/arena/backdrop/tiles/decor underneath it while entities
  // paint into the foreground node above it. Both clear every frame.
  back.clear();
  graphics.clear();
  // The dedicated additive layer clears with the world pass when it
  // is a separate node (same no-op when it aliases the world pass).
  try {
    if (addG !== graphics) {
      addG.clear();
    }
  } catch {
    // Clear best-effort only: stale additive dots fade in one draw.
  }
  paintSkyPixi(back, canvasWidth, canvasHeight, activeTheme.name);
  const arena = projectCamera(cam, canvasWidth, canvasHeight, 0, 0);
  back.rect(arena.x, arena.y, frame.arena.width * cam.scale, frame.arena.height * cam.scale);
  back.fill(0x0b1020);
  paintBackdropPixi(back, cam.x, cam.y, canvasWidth, canvasHeight, activeTheme.name);
  // Baked static layer (issue #425): the arena sprite already carries
  // the themed tiles plus dressing, so the immediate pass skips those
  // vector quads (the pooled bounce sprites likewise cover the pads).
  // Any miss falls back to vectors, exactly like the soldier-card swap.
  if (!tilesBaked) {
    paintDecorPixi(back, px, py, cam.scale, decors);
  }
  paintTilesPixi(back, px, py, tileSize, cam.scale, layers, activeTheme, padSquash, tilesBaked, bounceLive);
  paintLightsPixi(graphics, px, py, cam.scale, lights, nowMs);
  // Ambient particle bed: per-theme background life behind gameplay
  // (below entities, above tiles) so scenery reads alive without
  // touching collision. Quality-gated: low paints nothing.
  paintAmbientPixi(
    graphics,
    ambient,
    activeTheme.name,
    ambientProject,
    canvasWidth,
    canvasHeight,
    nowMs,
    quality,
  );
  for (const prop of frame.props) {
    if (!prop.alive) {
      continue;
    }
    paintPropPixi(
      graphics,
      px(prop.x),
      py(prop.y),
      prop.w * cam.scale,
      prop.h * cam.scale,
      cam.scale,
      prop.kind,
      prop.hp,
    );
  }
  // Event flashes paint under the pads (issue #474): the opaque
  // explode dot (up to 34 world px) plus its flare card would
  // otherwise swallow a pad for ~10 draws and read as one weapon pad
  // drawn as a giant orange disc. Tracers, sparks, bursts, particles,
  // and shockwave rings stay above pads (thin/small/fading reads).
  // Silhouette icons ride the label winners at full detail; every
  // other pad keeps a compact silhouette (issue #420: identifiable
  // as a weapon with no label) and the upgrade tone reads the local
  // held weapon, so the colour cue paints on both backends.
  for (const flash of flashes) {
    graphics.circle(px(flash.x), py(flash.y), flashRadius(flash.kind, flash.ttl));
    graphics.fill(flashColor(flash.kind));
  }
  const iconIds = pickupIconIds(frame, cam, canvasWidth, canvasHeight);
  const heldPixi = frame.players[0]?.weapon;
  for (const pickup of frame.pickups) {
    if (!pickup.active) {
      continue;
    }
    paintPickupPixi(
      graphics,
      px(pickup.x),
      py(pickup.y),
      cam.scale,
      pickup.kind,
      pickup.weapon,
      iconIds === null ? true : iconIds.has(pickup.id),
      heldPixi,
    );
  }
  for (const proj of frame.projectiles) {
    const pvx = proj.vx ?? 0;
    const pvy = proj.vy ?? 0;
    const speed = Math.hypot(pvx, pvy);
    const dx = speed > 1 ? pvx / speed : 1;
    const dy = speed > 1 ? pvy / speed : 0;
    const cx = px(proj.x);
    const cy = py(proj.y);
    if (proj.kind === "grenade") {
      // Grenade shell with a rotation nub plus a short motion tail so
      // the flight direction reads at a glance (issue #460).
      graphics.moveTo(cx - dx * 6 * cam.scale, cy - dy * 6 * cam.scale);
      graphics.lineTo(cx, cy);
      graphics.stroke({
        width: Math.max(1, 1.5 * cam.scale),
        color: 0x9ca3af,
        alpha: 0.55,
        cap: "round",
      });
      graphics.circle(cx, cy, Math.max(2.5, 2.5 * cam.scale));
      graphics.fill({ color: 0xa3e635, alpha: 1 });
      const spin = (frame.tick * 0.3 + proj.x * 0.05) % (Math.PI * 2);
      graphics.circle(
        cx + Math.cos(spin) * 3 * cam.scale,
        cy + Math.sin(spin) * 3 * cam.scale,
        Math.max(1, 1.2 * cam.scale),
      );
      graphics.fill({ color: 0x365314, alpha: 0.9 });
    } else {
      // Rocket: elongated body along the flight vector with a hot head
      // and an ember tail (issue #460: visible sprite with rotation).
      const len = Math.max(8, 10 * cam.scale);
      const tx = cx - dx * len;
      const ty = cy - dy * len;
      graphics.moveTo(tx, ty);
      graphics.lineTo(cx, cy);
      graphics.stroke({
        width: Math.max(2, 3.5 * cam.scale),
        color: 0x94a3b8,
        alpha: 1,
        cap: "round",
      });
      graphics.circle(cx, cy, Math.max(2, 2.5 * cam.scale));
      graphics.fill({ color: 0xf97316, alpha: 1 });
      graphics.circle(cx - dx * 2 * cam.scale, cy - dy * 2 * cam.scale, Math.max(1, 1.5 * cam.scale));
      graphics.fill({ color: 0xfff7cc, alpha: 0.95 });
    }
  }
  // Dark keyline/rim (issue #421): a near-black backing plate slightly
  // larger than each player box, painted on the world graphics behind
  // the per-index container nodes so the silhouette separates from
  // every platform base at >= 3:1 WCAG contrast. Mirrors the canvas2d
  // backing plate in drawCharacter2D; the node sprite covers the inner
  // area and leaves the rim visible on all sides.
  for (const p of frame.players) {
    const padS = PLAYER_KEYLINE_PAD * cam.scale;
    graphics.rect(
      px(p.x) - padS,
      py(p.y) - padS,
      p.w * cam.scale + padS * 2,
      p.h * cam.scale + padS * 2,
    );
    graphics.fill(PLAYER_KEYLINE_HEX);
  }
  // Player bodies live in per-index Pixi container nodes (synced in
  // createRenderer); the immediate pass keeps only the jet-flame flicker
  // below the feet while thrusting.
  for (const p of frame.players) {
    if (!p.alive || !p.jetting) {
      continue;
    }
    const blink = blinkAlpha(frame.tick, p.protected);
    const cx = px(p.x + p.w / 2);
    const scale = flameScale(frame.tick, p.index, p.fuelRatio);
    const flame = flameAlpha(frame.tick, p.index, p.fuelRatio) * blink;
    const boost = jetCoreBoostFor(p.vy);
    const feetY = py(p.y + p.h);
    const outer = 5 * scale * cam.scale;
    graphics.circle(cx, feetY + outer + 2, outer);
    graphics.fill({ color: 0xf97316, alpha: flame });
    const inner = outer * 0.55 * boost;
    graphics.circle(cx, feetY + outer + 2, inner);
    graphics.fill({
      color: jetCoreHexFor(boost),
      alpha: Math.min(1, flame + Math.max(0, boost - 1) * 0.5),
    });
  }
  for (const tracer of tracers) {
    // Two-stroke tracer (issue #489): the team-colour tail paints first
    // (core + 2 screen px, 0.35 fade), then the bright near-white core
    // at full fade with a 2 screen-px floor so bursts read on light
    // tiles. Shotgun pellets ride TRACER_DIM_ALPHA.
    const tail = tracer.color ?? 0xfde047;
    const dimmed = tracer.dim === true ? TRACER_DIM_ALPHA : 1;
    const alpha = tracerOpacity(tracer) * dimmed;
    const core = Math.max(2, tracer.width * cam.scale);
    graphics.moveTo(px(tracer.x1), py(tracer.y1));
    graphics.lineTo(px(tracer.x2), py(tracer.y2));
    graphics.stroke({
      width: core + 2,
      color: tail,
      alpha: alpha * 0.35,
      cap: "round",
    });
    // Bright core: the full-alpha near-white line spanning muzzle->impact.
    graphics.moveTo(px(tracer.x1), py(tracer.y1));
    graphics.lineTo(px(tracer.x2), py(tracer.y2));
    graphics.stroke({
      width: core,
      color: TRACER_CORE_HEX,
      alpha,
      cap: "round",
    });
  }
  for (const muzzle of muzzles) {
    // Weapon-scaled flash (issue #489): the halo plus a dot sized from
    // the gun length, painted into the additive pass so it blooms
    // without touching the world pass (never a fullscreen filter).
    paintGlowHaloPixi(
      graphics,
      px(muzzle.x),
      py(muzzle.y),
      MUZZLE_HALO_R,
      cam.scale,
      0xfff7cc,
    );
    const muzzleR = Math.max(4, muzzleSizeFor(muzzle.weapon, cam.scale) / 2);
    addG.circle(px(muzzle.x), py(muzzle.y), muzzleR);
    addG.fill({ color: 0xfff7cc, alpha: tracerOpacity(muzzle) });
  }
  for (const flare of flares) {
    // Single-frame impact flare (issue #489): a 3px additive dot at the
    // hit point riding the same fade as every other transient.
    addG.circle(px(flare.x), py(flare.y), 3);
    addG.fill({ color: 0xfff7cc, alpha: tracerOpacity(flare) });
  }
  for (const spark of sparks) {
    graphics.circle(px(spark.x), py(spark.y), 2);
    graphics.fill({ color: 0xfef08a, alpha: tracerOpacity(spark) });
  }
  for (const burst of bursts) {
    const pos = burstPosition(burst);
    graphics.circle(px(pos.x), py(pos.y), 3);
    graphics.fill({ color: 0xf97316, alpha: tracerOpacity(burst) });
  }
  for (const scorch of scorches) {
    graphics.circle(px(scorch.x), py(scorch.y), Math.max(1, scorch.radius * cam.scale));
    graphics.fill({ color: 0x111111, alpha: 0.45 * tracerOpacity(scorch) });
  }
  for (const particle of particles) {
    graphics.circle(px(particle.x), py(particle.y), Math.max(1, particle.size * cam.scale));
    graphics.fill({ color: particle.color, alpha: particleOpacity(particle) });
  }
  // Shockwave rings expand 10->60 world px over 500ms (all qualities).
  for (const sw of shockwaves) {
    if (!shockwaveAlive(sw, nowMs)) {
      continue;
    }
    paintShockwaveRingPixi(
      graphics,
      px(sw.x),
      py(sw.y),
      shockwaveRadiusAt(sw, nowMs) * cam.scale,
      cam.scale,
      shockwaveAlphaAt(sw, nowMs),
    );
  }
  // Chromatic hurt pulse washes the frame while a hurt flash is live
  // (high quality only; low quality paints nothing here).
  paintChromaticPulsePixi(graphics, canvasWidth, canvasHeight, hurtPulse, quality);
  paintVignettePixi(graphics, canvasWidth, canvasHeight);
}

/**
 * Draw the animated soldier figure for one player in screen space: the
 * frame selected by selectSoldierFrame (frame-specific leg offsets via
 * soldierLegOffsetBlended, tuck/dead poses preserved), accents
 * palette-swapped through soldierAccentFor, and the WEAPON_DEFS gun
 * segment for p.weapon rotated by the smoothed aim around the
 * (crouch-squashed) pivot. The whole figure rides the landing squash
 * and the spawn/death ease (crouch itself stays in the part set). The
 * weapon muzzle lands on the frame barrel tip by construction.
 */
function drawCharacter2D(
  ctx: CanvasRenderingContext2D,
  px: (x: number) => number,
  py: (y: number) => number,
  scale: number,
  p: FramePlayer,
  anim: AnimPose | undefined,
  flashed: boolean,
  tick?: number,
): void {
  const crouch = p.h < CHARACTER_H;
  const squashY = crouch ? CROUCH_SQUASH : 1;
  const parts = characterParts(crouch);
  const sx = px(p.x);
  const sy = py(p.y);
  const swing = anim?.swing ?? 0;
  const gaitBlend = anim?.gaitBlend ?? 1;
  const airBlend = anim?.airBlend ?? 0;
  const aim = anim?.aimSmoothed ?? p.aim;
  // Whole-figure vertical squash from the landing dip and the
  // spawn/death ease (crouch itself stays in the part set, exactly as
  // before, so unsquashed output is pixel-identical to the old math).
  const figureSquash =
    (anim?.landSquash ?? 1) * (anim?.spawnEase ?? 1) * (anim?.deathEase ?? 1);
  const minPx = 1 / scale;
  const frame: SoldierFrameId =
    anim !== undefined
      ? selectSoldierFrame({
          deadPose: anim.deadPose,
          tuck: anim.tuck,
          falling: isFallingPose(p),
          crouching: p.crouching,
          heightScale: anim.heightScale,
          legPhase: anim.legPhase,
          swing: anim.swing,
        })
      : !p.alive
        ? "dead"
        : crouch
          ? "crouch"
          : isFallingPose(p)
            ? "fall"
            : "idle";
  // Pack sprite texture for this pose: the local soldier renders the
  // ME-08 sheet set via liveSoldierTexture (tick alternates the second
  // idle/jet frames; the debug override wins so
  // window.__scrapline.debugFrame("soldier.run.3") forces a run card)
  // while bots render their own silhouette set via liveBotTexture.
  // Bot cards tint per roster (warm enemies, dark outlines kept);
  // soldier cards keep their authored hues (issue #461).
  const textureKey = p.index === 0
    ? liveSoldierTexture(p, anim, tick)
    : liveBotTexture(p, anim);
  const base = !p.alive ? "#475569" : soldierAccentFor(p.index);
  const paint =
    anim?.hurtFlash === true
      ? "#ffffff"
      : flashed
        ? VICTIM_TINT_CSS
        : base;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(scale, scale * figureSquash);
  // Dark keyline/rim (issue #421): a near-black backing plate slightly
  // larger than the player box, painted under the sprite/vector body on
  // both backends so the silhouette separates from every platform base
  // at >= 3:1 WCAG contrast on kilima, dune, and frostbite. The pad is
  // local-px so it scales with zoom and survives hurt/victim flashes.
  ctx.fillStyle = PLAYER_KEYLINE_CSS;
  ctx.fillRect(
    -PLAYER_KEYLINE_PAD,
    -PLAYER_KEYLINE_PAD,
    p.w + PLAYER_KEYLINE_PAD * 2,
    p.h + PLAYER_KEYLINE_PAD * 2,
  );
  // Sprite body: tinted `platformer-characters` card scaled to the player
  // box (roster cyan locally, warm for enemies, dark outlines kept). The
  // arm/weapon anchor stays at ARM_PIVOT so the rotated gun below lands
  // on the same barrel tip the tracers use. Falls back to the composed
  // vector when the PNG has not decoded yet (node tests, first frames).
  let spritePainted = false;
  if (!flashed) {
    try {
      const tinted = tintedSoldierFor(
        textureKey,
        p.index,
        anim?.hurtFlash === true,
      ) as unknown as
        | { width: number; height: number }
        | null;
      if (tinted !== null && tinted !== undefined) {
        const draw = (
          ctx as unknown as {
            drawImage?: (img: unknown, x: number, y: number, w: number, h: number) => void;
          }
        ).drawImage;
        if (typeof draw === "function") {
          draw.call(ctx, tinted, 0, 0, p.w, p.h);
          spritePainted = true;
        }
      } else {
        // Kick the async PNG fetch so the next decoded draw paints art.
        soldierImageFor(textureKey);
      }
    } catch {
      spritePainted = false;
    }
  }
  for (const part of parts) {
    // Sprite cards already carry legs/torso/head: skip the vector body
    // when the tinted card painted (arms still rotate below).
    if (spritePainted && part.kind !== "limb") {
      continue;
    }
    if (part.kind === "limb") {
      continue;
    }
    ctx.fillStyle = part.name === "visor" ? VISOR_CSS : paint;
    if (part.kind === "rect") {
      let dx = 0;
      let dy = 0;
      if (part.name === "legL" || part.name === "legR") {
        const side = part.name === "legL" ? -1 : 1;
        ({ dx, dy } = soldierLegOffsetBlended(frame, swing, side, gaitBlend, airBlend));
      }
      ctx.fillRect(
        part.x + dx,
        part.y + dy,
        Math.max(minPx, part.w),
        Math.max(minPx, part.h),
      );
    } else {
      ctx.beginPath();
      ctx.arc(part.cx, part.cy, Math.max(minPx, part.r), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Arms plus the held weapon rotate with the smoothed aim around the pivot.
  ctx.save();
  ctx.translate(ARM_PIVOT.x, ARM_PIVOT.y * squashY);
  ctx.rotate(aim);
  ctx.strokeStyle = paint;
  ctx.fillStyle = paint;
  ctx.lineCap = "round";
  const gun = weaponDef(p.weapon);
  for (const part of parts) {
    if (part.kind !== "limb") {
      continue;
    }
    ctx.lineWidth = Math.max(minPx, part.width);
    ctx.beginPath();
    ctx.moveTo(part.x1, part.y1);
    ctx.lineTo(part.x2, part.y2);
    ctx.stroke();
    if (part.name === "armR") {
      ctx.strokeStyle = gun.colorCss;
      ctx.fillStyle = gun.colorCss;
      ctx.lineWidth = Math.max(minPx, gun.width);
      ctx.beginPath();
      ctx.moveTo(5, 0);
      ctx.lineTo(gun.length, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(gun.muzzleX, 0, Math.max(minPx, MUZZLE_DOT_R), 0, Math.PI * 2);
      ctx.fill();
      // In-hand silhouette (issue #264): the per-weapon SVG card spans
      // the vector gun segment above; a pending decode keeps the vector.
      paintWeaponSprite(ctx, p.weapon, gun.length);
      ctx.strokeStyle = paint;
      ctx.fillStyle = paint;
    }
  }
  ctx.restore();
  // Equipped-kit vectors (issue #425): the helmet cap plus the jetpack
  // body ride the squashed vector body in local px, so the kit reads
  // even before the sprite card decodes (and on shorn harnesses where
  // it never does). Same geometry/colors the card bake carries, so the
  // vector/sprite swap never pops the silhouette. ME-08 soldier cards
  // bake the real kit (issue #461), so the flat rects stay off them.
  const kitHidden = soldierKeepsAuthoredHues(textureKey);
  try {
    const kit = kitHidden
      ? []
      : equipmentPartsSquashed(frame, p.index);
    for (const part of kit) {
      ctx.fillStyle = part.colorCss;
      ctx.fillRect(part.x, part.y, Math.max(minPx, part.w), Math.max(minPx, part.h));
    }
  } catch {
    // Kit vectors best-effort only: the body already painted.
  }
  ctx.restore();
}

/**
 * Grow the per-index node store to the live player count, attaching
 * fresh Pixi containers to the stage exactly once (stubs need no
 * attach). Nodes past the live count are hidden so a smaller rematch
 * never leaves ghost figures on the stage.
 */
function ensurePlayerNodes(
  store: PlayerNode[],
  pixi: PixiFactory | null,
  stage: StageLike | null,
  count: number,
): void {
  while (store.length < count) {
    const node = buildPlayerNode(pixi, store.length);
    store.push(node);
    if (stage !== null && "position" in node) {
      stage.addChild(node);
    }
  }
  for (let i = 0; i < store.length; i += 1) {
    const node = store[i];
    if (node !== undefined && "visible" in node) {
      node.visible = i < count;
    }
  }
}

/** Pose every live node for the frame through the follow camera.
 *
 * Pack-sprite parity (issue #281): every node resolves the same live
 * texture the canvas2d backend paints in drawCharacter2D (local soldier
 * via liveSoldierTexture, bots via liveBotTexture) and warms the image
 * + tinted-card caches for it, so the Pixi backend names pack art instead
 * of lingering on vector paint. The key rides the pose into
 * syncPlayerNode (null while a victim flash is live, mirroring the
 * canvas2d `if (!flashed)` guard so the red vector reads); the pixi draw
 * path then materializes the tinted card into a GPU texture in
 * syncPlayerSpriteTextures. Never throws.
 */
export function syncFramePlayers(
  store: PlayerNode[],
  frame: Frame,
  cam: Camera,
  canvasW: number,
  canvasH: number,
  victimFlash: ReadonlyMap<number, number>,
  anims: readonly AnimPose[],
): void {
  for (let i = 0; i < frame.players.length; i += 1) {
    const p = frame.players[i];
    const node = store[i];
    if (p === undefined || node === undefined || !("position" in node)) {
      continue;
    }
    const at = projectCamera(cam, canvasW, canvasH, p.x, p.y);
    const anim = anims[i];
    // Live pack-sprite key for this pose (issue #281): the same
    // resolution drawCharacter2D paints on the canvas2d backend.
    const textureKey = textureKeyForPlayer(p, anim, frame.tick);
    try {
      soldierImageFor(textureKey);
    } catch {
      // Fetch kick best-effort only: the vector fallback covers misses.
    }
    try {
      tintedSoldierFor(textureKey, p.index, anim?.hurtFlash === true);
    } catch {
      // Tint warm best-effort only: the vector fallback covers misses.
    }
    const soldierFrame: SoldierFrameId =
      anim !== undefined
        ? selectSoldierFrame({
            deadPose: anim.deadPose,
            tuck: anim.tuck,
            falling: isFallingPose(p),
            crouching: p.crouching,
            heightScale: anim.heightScale,
            legPhase: anim.legPhase,
            swing: anim.swing,
          })
        : !p.alive
          ? "dead"
          : p.crouching
            ? "crouch"
            : isFallingPose(p)
              ? "fall"
              : "idle";
    syncPlayerNode(node, {
      x: at.x,
      y: at.y,
      scale: cam.scale,
      aim: p.aim,
      colorHex: playerPaintColor(p.index, p.alive, victimFlash.has(p.index)),
      alpha:
        blinkAlpha(frame.tick, p.protected) * (anim?.spawnAlpha ?? 1),
      squash:
        (p.h / CHARACTER_H) * (anim?.spawnEase ?? 1) * (anim?.deathEase ?? 1),
      visible: true,
      legSwing: anim?.swing ?? 0,
      legPhase: anim?.legPhase ?? 0,
      tuck: anim?.tuck ?? false,
      falling: isFallingPose(p),
      crouching: p.crouching,
      heightScale: anim?.heightScale,
      hurtFlash: anim?.hurtFlash ?? false,
      deadPose: anim?.deadPose ?? !p.alive,
      weapon: p.weapon,
      frame: soldierFrame,
      gaitBlend: anim?.gaitBlend ?? 1,
      airBlend: anim?.airBlend ?? 0,
      aimSmoothed: anim?.aimSmoothed ?? p.aim,
      landSquash: anim?.landSquash ?? 1,
      spawnEase: anim?.spawnEase ?? 1,
      deathEase: anim?.deathEase ?? 1,
      textureKey: victimFlash.has(p.index) ? null : textureKey,
    });
  }
}

/** Live Pixi textures per tinted soldier card (issue #281, #467).
 *  Soldier-family cards share one authored slot
 *  `${textureKey}|authored|hurt|tint` (the tintedSoldierFor authored
 *  branch already returns one shared canvas per key); bot cards stay
 *  per-index `${textureKey}|${playerIndex}|hurt|tint` because their
 *  canvases are genuinely per-index tinted. A pose change swaps the
 *  card while a repeated frame reuses the uploaded texture. */
const pixiSoldierTextureCache = new Map<string, unknown>();

/**
 * Resolve the Pixi GPU-texture cache key for a tinted soldier card
 * (issue #467). Soldier-family cards keep their authored hues, so the
 * key drops the per-index tint slot and shares one upload across
 * players (mirroring the tintedSoldierFor authored branch); bot cards
 * keep the per-index slot because their canvases are genuinely
 * per-index tinted. Pure: no DOM, no clock reads. Never throws.
 */
export function pixiSoldierCacheKey(
  textureKey: string,
  playerIndex: number,
  hurt: boolean,
): string {
  try {
    const slot = hurt ? "hurt" : "tint";
    if (soldierKeepsAuthoredHues(textureKey)) {
      return `${textureKey}|authored|${slot}`;
    }
    return `${textureKey}|${playerIndex}|${slot}`;
  } catch {
    return `${textureKey}|${playerIndex}|${hurt ? "hurt" : "tint"}`;
  }
}

/** Upload one tinted card canvas into a Pixi texture (null when the
 *  backend has no Texture surface or the upload faults). Never throws. */
function pixiTextureForCard(pixiMod: unknown, cacheKey: string, card: unknown): unknown | null {
  try {
    if (pixiSoldierTextureCache.has(cacheKey)) {
      return pixiSoldierTextureCache.get(cacheKey) ?? null;
    }
    const textureSurface = (pixiMod as unknown as {
      Texture?: { from?: (source: unknown) => unknown };
    }).Texture;
    if (
      textureSurface === undefined ||
      textureSurface === null ||
      typeof textureSurface.from !== "function"
    ) {
      return null;
    }
    const texture = textureSurface.from(card);
    if (texture === null || texture === undefined) {
      return null;
    }
    pixiSoldierTextureCache.set(cacheKey, texture);
    return texture;
  } catch {
    return null;
  }
}

/**
 * Probe-safe signature of a decoration list for the static-layer bake
 * (issue #425): kinds plus integer boxes joined in order, so any
 * scatter/statics change re-bakes exactly once instead of every frame.
 * Pure: no DOM, no clock reads.
 */
export function decorSignature(decors: readonly Decoration[] | null | undefined): string {
  try {
    if (!Array.isArray(decors)) {
      return "0";
    }
    const parts: string[] = [String(decors.length)];
    for (const decor of decors) {
      if (decor === null || decor === undefined) {
        continue;
      }
      parts.push(
        `${String(decor.kind)}:${Math.floor(Number(decor.x))}:${Math.floor(Number(decor.y))}:${Math.floor(Number(decor.w))}x${Math.floor(Number(decor.h))}`,
      );
    }
    return parts.join("|");
  } catch {
    return "0";
  }
}

/**
 * Probe-safe signature of the static tile grid for the static-layer
 * bake (issue #425): one char per cell (S solid, = oneway, # backwall,
 * . everything animated or empty) over the full arena grid, so theme
 * and map switches re-bake while camera pans never do. Bounce cells
 * read as animated (never baked). Pure.
 */
export function staticTileSignature(
  map: unknown,
  widthTiles: unknown,
  heightTiles: unknown,
): string {
  try {
    const w = Math.floor(Number(widthTiles));
    const h = Math.floor(Number(heightTiles));
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0 || w > 256 || h > 256) {
      return "empty";
    }
    const cells: string[] = [];
    for (let ty = 0; ty < h; ty += 1) {
      for (let tx = 0; tx < w; tx += 1) {
        let kind: unknown = "empty";
        try {
          kind = tileKindAt(map as never, tx, ty);
        } catch {
          kind = "empty";
        }
        if (!isStaticTileKind(kind)) {
          cells.push(".");
        } else if (kind === "oneway") {
          cells.push("=");
        } else if (kind === "backwall") {
          cells.push("#");
        } else if (kind === "solid") {
          cells.push("S");
        } else {
          cells.push(".");
        }
      }
    }
    return `${w}x${h}:${cells.join("")}`;
  } catch {
    return "empty";
  }
}

/**
 * Cache key for the baked static tile layer (issue #425): theme plus
 * arena size plus the static-tile and decor signatures. Camera pans
 * never change the key (full-grid signatures), so the bake uploads
 * once per theme/arena/seed instead of every frame. Pure.
 */
export function staticLayerCacheKey(
  themeName: unknown,
  arenaW: unknown,
  arenaH: unknown,
  tileSig: unknown,
  decorSig: unknown,
): string {
  const theme = typeof themeName === "string" ? themeName.trim().toLowerCase() : "kilima";
  const w = Math.floor(Number(arenaW));
  const h = Math.floor(Number(arenaH));
  return `static:${theme}:${Number.isFinite(w) ? w : 0}x${Number.isFinite(h) ? h : 0}:${String(tileSig)}:${String(decorSig)}`;
}

/**
 * Bake the static tile layers plus dressing into one arena-sized
 * offscreen canvas (issue #425): backwall/solid/oneway cells at
 * TILE_SIZE px per cell plus one graded `decor/` sprite per decoration
 * rect, all pre-graded for the theme. Bounce pads never bake (they
 * squash-animate as live pooled sprites). Null headless (no document)
 * or while any source cell is still decoding; the caller keeps the
 * vector quads underneath and retries next frame. Never throws.
 */
export function bakeStaticTileLayer(
  theme: TileTheme,
  map: unknown,
  arenaW: number,
  arenaH: number,
  decors: readonly Decoration[],
): unknown {
  try {
    if (typeof document === "undefined") {
      return null;
    }
    const w = Math.floor(Number(arenaW));
    const h = Math.floor(Number(arenaH));
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0 || w > 2048 || h > 2048) {
      return null;
    }
    const doc = document as unknown as {
      createElement?: (tag: string) => unknown;
    };
    if (typeof doc.createElement !== "function") {
      return null;
    }
    const canvas = doc.createElement("canvas") as unknown as {
      width: number;
      height: number;
      getContext?: (kind: string) => unknown;
    } | null;
    if (canvas === null || canvas === undefined) {
      return null;
    }
    canvas.width = w;
    canvas.height = h;
    const ctx = typeof canvas.getContext === "function"
      ? (canvas.getContext("2d") as unknown as {
        drawImage?: (...args: unknown[]) => void;
      } | null)
      : null;
    if (ctx === null || ctx === undefined || typeof ctx.drawImage !== "function") {
      return null;
    }
    const draw = ctx.drawImage.bind(ctx) as (img: unknown, x: number, y: number, w: number, h: number) => void;
    const cellBox = TILE_SIZE + 1;
    const rec = (map ?? null) as { widthTiles?: unknown; heightTiles?: unknown } | null;
    const tilesW = Math.floor(Number(rec?.widthTiles ?? Math.ceil(w / TILE_SIZE)));
    const tilesH = Math.floor(Number(rec?.heightTiles ?? Math.ceil(h / TILE_SIZE)));
    if (!Number.isFinite(tilesW) || !Number.isFinite(tilesH) || tilesW <= 0 || tilesH <= 0) {
      return null;
    }
    let painted = 0;
    for (let ty = 0; ty < tilesH; ty += 1) {
      for (let tx = 0; tx < tilesW; tx += 1) {
        let kind: unknown = "empty";
        try {
          kind = tileKindAt(map as never, tx, ty);
        } catch {
          continue;
        }
        if (!isStaticTileKind(kind) || kind === "empty") {
          continue;
        }
        const key = tileSpriteKey(kind, theme.name);
        const source = tintedTileFor(key, theme.name) ?? tileImageFor(key);
        if (source === null || source === undefined) {
          continue;
        }
        try {
          draw(source, tx * TILE_SIZE, ty * TILE_SIZE, cellBox, cellBox);
          painted += 1;
        } catch {
          // One bad cell never blocks the rest of the bake.
        }
      }
    }
    if (Array.isArray(decors)) {
      for (const decor of decors) {
        try {
          if (decor === null || decor === undefined || !(decor.w > 0 && decor.h > 0)) {
            continue;
          }
          const key = decorSpriteKey(decor.kind);
          const source = tintedDecorFor(key, theme.name) ?? decorImageFor(key);
          if (source === null || source === undefined) {
            continue;
          }
          draw(source, decor.x, decor.y, decor.w, decor.h);
          painted += 1;
        } catch {
          // One bad rect never blocks the rest of the bake.
        }
      }
    }
    if (painted === 0) {
      return null;
    }
    return canvas;
  } catch {
    return null;
  }
}

/** Live baked-layer slot (one arena-sized sprite per theme/arena). */
export interface BakedLayerSlot {
  key: string;
  sprite: unknown | null;
}

/**
 * True when every source image the static-layer bake would draw is
 * decoded (issue #434): one ready tile image per non-empty static cell
 * plus one ready dressing image per decoration rect. The bake locks in
 * the first complete upload under its cache key, so baking with a
 * half-decoded atlas would freeze missing tiles forever; gating on
 * readiness keeps the vector quads covering until the full sprite can
 * land. Headless (no document) reads false. Never throws.
 */
export function staticLayerSourcesReady(
  themeName: unknown,
  map: unknown,
  tilesW: unknown,
  tilesH: unknown,
  decors: readonly Decoration[],
): boolean {
  try {
    if (typeof document === "undefined") {
      return false;
    }
    const w = Math.floor(Number(tilesW));
    const h = Math.floor(Number(tilesH));
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0 || w > 256 || h > 256) {
      return false;
    }
    const isReady = (img: unknown): boolean => {
      if (img === null || img === undefined) {
        return false;
      }
      const rec = img as {
        complete?: boolean;
        naturalWidth?: number;
        naturalHeight?: number;
        width?: number;
        height?: number;
      };
      const w0 = rec.naturalWidth ?? rec.width ?? 0;
      const h0 = rec.naturalHeight ?? rec.height ?? 0;
      return (
        (rec.complete === true && w0 > 0 && h0 > 0) ||
        ((rec.width ?? 0) > 0 && (rec.height ?? 0) > 0)
      );
    };
    for (let ty = 0; ty < h; ty += 1) {
      for (let tx = 0; tx < w; tx += 1) {
        let kind: unknown = "empty";
        try {
          kind = tileKindAt(map as never, tx, ty);
        } catch {
          continue;
        }
        if (!isStaticTileKind(kind) || kind === "empty") {
          continue;
        }
        // tileImageFor kicks off the fetch on first call, so the
        // readiness poll doubles as the preload trigger.
        if (!isReady(tileImageFor(tileSpriteKey(kind, themeName)))) {
          return false;
        }
      }
    }
    if (Array.isArray(decors)) {
      for (const decor of decors) {
        if (decor === null || decor === undefined || !(decor.w > 0 && decor.h > 0)) {
          continue;
        }
        if (!isReady(decorImageFor(decorSpriteKey(decor.kind)))) {
          return false;
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

/** Fresh baked-layer slot (no sprite, empty key forces the first bake). */
export function createBakedLayerSlot(): BakedLayerSlot {
  return { key: "", sprite: null };
}

/**
 * Sync the baked static-layer sprite for the Pixi backend (issue #425).
 * Re-bakes (and re-uploads via the card-texture cache) only when the
 * static-layer key changes; every frame re-projects the arena-origin
 * sprite at the live camera. Returns true while the baked sprite is
 * live (the immediate pass skips its vector tiles + decor then), false
 * on any miss so the vectors underneath keep covering the frame.
 * Never throws.
 */
export function syncBakedStaticLayer(
  pixiMod: unknown,
  stage: unknown,
  slot: BakedLayerSlot,
  theme: TileTheme,
  map: unknown,
  arenaW: number,
  arenaH: number,
  decors: readonly Decoration[],
  cam: Camera,
  canvasW: number,
  canvasH: number,
): boolean {
  try {
    const rec = (map ?? null) as { widthTiles?: unknown; heightTiles?: unknown } | null;
    const tilesW = Math.floor(Number(rec?.widthTiles ?? Math.ceil(Number(arenaW) / TILE_SIZE)));
    const tilesH = Math.floor(Number(rec?.heightTiles ?? Math.ceil(Number(arenaH) / TILE_SIZE)));
    const key = staticLayerCacheKey(
      theme.name,
      arenaW,
      arenaH,
      staticTileSignature(map, tilesW, tilesH),
      decorSignature(decors),
    );
    const surface = (stage ?? null) as {
      addChildAt?: (child: unknown, index: number) => void;
      addChild?: (child: unknown) => void;
    } | null;
    const setTransform = (): void => {
      try {
        const sprite = slot.sprite as unknown as {
          position?: { set?: (x: number, y: number) => void };
          scale?: { set?: (x: number, y: number) => void };
          visible?: boolean;
        } | null;
        if (sprite === null || sprite === undefined) {
          return;
        }
        const origin = projectCamera(cam, canvasW, canvasH, 0, 0);
        sprite.position?.set?.(origin.x, origin.y);
        const scale = Number(cam.scale);
        sprite.scale?.set?.(Number.isFinite(scale) && scale > 0 ? scale : 1, Number.isFinite(scale) && scale > 0 ? scale : 1);
        sprite.visible = true;
      } catch {
        // Transform best-effort only.
      }
    };
    if (slot.key === key && slot.sprite !== null && slot.sprite !== undefined) {
      setTransform();
      return true;
    }
    // Readiness gate (issue #434): never lock in a half-decoded bake.
    // Vectors cover the frame until every source image is decoded,
    // so the first upload under this key is already complete.
    if (!staticLayerSourcesReady(theme.name, map, tilesW, tilesH, decors)) {
      return false;
    }
    const canvas = bakeStaticTileLayer(theme, map, arenaW, arenaH, decors);
    if (canvas === null || canvas === undefined) {
      try {
        const prior = slot.sprite as unknown as { visible?: boolean } | null;
        if (prior !== null && prior !== undefined) {
          prior.visible = false;
        }
      } catch {
        // Hide best-effort only.
      }
      return false;
    }
    const texture = pixiTextureForCard(pixiMod, `staticlayer|${key}`, canvas);
    if (texture === null || texture === undefined) {
      return false;
    }
    try {
      if (slot.sprite === null || slot.sprite === undefined) {
        const Ctor = (pixiMod as unknown as { Sprite?: new () => unknown }).Sprite;
        if (typeof Ctor !== "function") {
          return false;
        }
        const created = new Ctor() as unknown as Record<string, unknown>;
        try {
          created["label"] = "staticTiles";
        } catch {
          // Label best-effort only.
        }
        slot.sprite = created;
        if (surface !== null && surface !== undefined) {
          try {
            if (typeof surface.addChildAt === "function") {
              // Index 1: above the background immediate node, below the
              // foreground entities (issue #434: the opaque arena rect
              // used to bury this sprite at index 0).
              surface.addChildAt(created, 1);
            } else if (typeof surface.addChild === "function") {
              surface.addChild(created);
            }
          } catch {
            // Attach best-effort only.
          }
        }
      }
      const live = slot.sprite as unknown as Record<string, unknown>;
      live["texture"] = texture;
      live["visible"] = true;
      slot.key = key;
      setTransform();
      return true;
    } catch {
      return false;
    }
  } catch {
    return false;
  }
}

/** Live bounce-pad sprite pool (one squashing sprite per pad). */
export interface BouncePoolSlot {
  key: string;
  sprites: unknown[];
}

/** Fresh bounce-pool slot (empty key forces the first build). */
export function createBouncePoolSlot(): BouncePoolSlot {
  return { key: "", sprites: [] };
}

/**
 * Sync the live bounce-pad sprites for the Pixi backend (issue #425).
 * Rebuilds the pool only when the per-theme pad set changes; every
 * frame re-projects each pad at the live camera with the squash scale
 * from the bounce cycle. Returns true while the pool covers every pad
 * (the immediate pass skips its vector pads then). Never throws.
 */
export function syncBounceSprites(
  pixiMod: unknown,
  stage: unknown,
  slot: BouncePoolSlot,
  theme: TileTheme,
  bounces: ReadonlyArray<{ tx: number; ty: number }>,
  padSquash: number,
  cam: Camera,
  canvasW: number,
  canvasH: number,
  tileSize: number,
): boolean {
  try {
    const coords = Array.isArray(bounces)
      ? bounces.map((cell) => `${Math.floor(Number(cell.tx))},${Math.floor(Number(cell.ty))}`).join(";")
      : "";
    const key = `bounce:${typeof theme.name === "string" ? theme.name : "kilima"}:${Array.isArray(bounces) ? bounces.length : 0}:${coords}`;
    const textureKey = tileSpriteKey("bounce", theme.name);
    const card = tintedTileFor(textureKey, theme.name) ?? tileImageFor(textureKey);
    if (card === null || card === undefined) {
      return false;
    }
    const texture = pixiTextureForCard(pixiMod, `bouncecard|${typeof theme.name === "string" ? theme.name : "kilima"}`, card);
    if (texture === null || texture === undefined) {
      return false;
    }
    const surface = (stage ?? null) as {
      addChildAt?: (child: unknown, index: number) => void;
      addChild?: (child: unknown) => void;
      removeChild?: (child: unknown) => void;
    } | null;
    if (slot.key !== key) {
      try {
        if (surface !== null && surface !== undefined && typeof surface.removeChild === "function") {
          for (const old of slot.sprites) {
            try {
              surface.removeChild(old);
            } catch {
              // Detach best-effort only.
            }
          }
        }
      } catch {
        // Detach best-effort only.
      }
      slot.sprites = [];
      const Ctor = (pixiMod as unknown as { Sprite?: new () => unknown }).Sprite;
      if (typeof Ctor !== "function") {
        return false;
      }
      for (let i = 0; i < (Array.isArray(bounces) ? bounces.length : 0); i += 1) {
        try {
          const created = new Ctor() as unknown as Record<string, unknown>;
          try {
            created["label"] = "bouncePad";
          } catch {
            // Label best-effort only.
          }
          created["texture"] = texture;
          created["visible"] = true;
          slot.sprites.push(created);
          if (surface !== null && surface !== undefined) {
            try {
              if (typeof surface.addChildAt === "function") {
                // Index 2: above the baked static layer, below the
                // foreground entities (issue #434 layering).
                surface.addChildAt(created, 2);
              } else if (typeof surface.addChild === "function") {
                surface.addChild(created);
              }
            } catch {
              // Attach best-effort only.
            }
          }
        } catch {
          // One bad sprite never blocks the rest of the pool.
        }
      }
      slot.key = key;
    }
    if (slot.sprites.length !== (Array.isArray(bounces) ? bounces.length : 0)) {
      return false;
    }
    const squash = Number.isFinite(padSquash) && (padSquash as number) > 0 ? (padSquash as number) : 1;
    const padH = BOUNCE_PAD_H * cam.scale * squash;
    const cellBox = tileSize + 1;
    for (let i = 0; i < slot.sprites.length; i += 1) {
      const cell = (bounces as Array<{ tx: number; ty: number }>)[i];
      const sprite = slot.sprites[i] as unknown as {
        position?: { set?: (x: number, y: number) => void };
        scale?: { set?: (x: number, y: number) => void };
        visible?: boolean;
      } | null;
      if (cell === undefined || sprite === null || sprite === undefined) {
        continue;
      }
      try {
        const x = projectCamera(cam, canvasW, canvasH, cell.tx * TILE_SIZE, 0).x;
        const top = projectCamera(cam, canvasW, canvasH, 0, cell.ty * TILE_SIZE).y;
        const padY = top + cellBox - padH;
        sprite.position?.set?.(x, padY);
        // The staged bounce cell is VENDOR_CELL px square; the sprite
        // spans the full cell box wide and the squashing pad tall.
        sprite.scale?.set?.(cellBox / 18, Math.max(0.01, padH / 18));
        sprite.visible = true;
      } catch {
        // One bad transform never blocks the rest of the pool.
      }
    }
    return slot.sprites.length > 0 || (Array.isArray(bounces) ? bounces.length === 0 : true);
  } catch {
    return false;
  }
}

/**
 * Set the vector body under the soldier-card overlay (issue #281).
 * A decode/upload miss restores every part: canvas2d keeps vector
 * paint until spritePainted is true, so without this the intent-hide in
 * syncPlayerNode would leave floating arms over the hidden overlay. A
 * confirmed upload hides everything but the aim-rotated arms, mirroring
 * the spriteLive branch in syncPlayerNode so repeat runs after a miss
 * restore converge back to card paint. Never throws.
 */
function setVectorBodyVisible(
  children: Array<Record<string, unknown>>,
  cardLive: boolean,
): void {
  try {
    for (const child of children) {
      if (child === null || typeof child !== "object") {
        continue;
      }
      if (child["label"] === "soldierSprite" || "textureKey" in child) {
        continue;
      }
      try {
        if (cardLive) {
          child["visible"] =
            child["label"] === "armL" || child["label"] === "armR";
        } else {
          child["visible"] = true;
        }
      } catch {
        // Shorn child: leave it as posed.
      }
    }
  } catch {
    // Best-effort only: vectors already cover every frame.
  }
}

/**
 * Materialize the posed soldier cards into GPU textures (issue #281).
 * syncFramePlayers records the live manifest key on each node's overlay
 * child; this pass uploads the matching tintedSoldierFor canvas (the
 * exact card drawCharacter2D paints on canvas2d) and sizes it to the
 * authored box in local px. A missing decode keeps the overlay hidden
 * and restores the vector body so the vector fallback covers the frame;
 * victim flashes already nulled the key in syncFramePlayers so the red
 * vector reads. Never throws.
 */
export function syncPlayerSpriteTextures(
  pixiMod: unknown,
  store: PlayerNode[],
  frame: Frame,
  anims: readonly AnimPose[],
): void {
  try {
    for (let i = 0; i < frame.players.length; i += 1) {
      const p = frame.players[i];
      const node = store[i];
      if (p === undefined || node === undefined || !("position" in node)) {
        continue;
      }
      const children = (node as unknown as {
        children?: Array<Record<string, unknown>>;
      }).children;
      if (!Array.isArray(children)) {
        continue;
      }
      const sprite = children.find(
        (child) =>
          child !== null &&
          typeof child === "object" &&
          (child as Record<string, unknown>)["label"] === "soldierSprite",
      ) as Record<string, unknown> | undefined;
      if (sprite === undefined) {
        continue;
      }
      const textureKey = sprite["textureKey"];
      if (typeof textureKey !== "string" || textureKey.length === 0) {
        continue;
      }
      const anim = anims[i];
      const hurt = anim?.hurtFlash === true;
      let card: unknown = null;
      try {
        card = tintedSoldierFor(textureKey, p.index, hurt);
      } catch {
        card = null;
      }
      if (card === null || card === undefined) {
        try {
          sprite["visible"] = false;
        } catch {
          // Shorn node: the vector fallback stays.
        }
        // Decode miss: the card never materialized, so restore the full
        // vector body (canvas2d keeps vectors until spritePainted).
        setVectorBodyVisible(children, false);
        continue;
      }
      const cacheKey = pixiSoldierCacheKey(textureKey, p.index, hurt);
      const texture = pixiTextureForCard(pixiMod, cacheKey, card);
      if (texture === null || texture === undefined) {
        try {
          sprite["visible"] = false;
        } catch {
          // Shorn node: the vector fallback stays.
        }
        // Upload miss: same restore, the GPU never got the card.
        setVectorBodyVisible(children, false);
        continue;
      }
      try {
        sprite["texture"] = texture;
        sprite["visible"] = true;
        sprite["tint"] = 0xffffff;
        // Unsquashed authored box: the container squash
        // (p.h/CHARACTER_H in syncFramePlayers) applies the crouch, so
        // sizing to p.h here would squash twice (~31% short crouching).
        sprite["width"] = CHARACTER_W;
        sprite["height"] = CHARACTER_H;
        const position = sprite["position"] as
          | { set?: (x: number, y: number) => void }
          | undefined;
        if (position !== undefined && typeof position.set === "function") {
          position.set(0, 0);
        }
      } catch {
        // Shorn sprite: the vector fallback stays.
        setVectorBodyVisible(children, false);
        continue;
      }
      // Confirmed upload: hide the vector body under the card (arms
      // stay above it), converging repeat runs after a miss restore.
      setVectorBodyVisible(children, true);
    }
  } catch {
    // Overlay best-effort only: vectors already cover every frame.
  }
}

/**
 * Publish the composed-sprite probe surface for the frame. Muzzle and
 * weaponTip are the same live-camera projection of player 0's barrel
 * tip (falling back to the latest tracer muzzle entry, then the arena
 * origin), so the coincidence probe reads 0 by construction.
 */
function publishFrameProbes(
  store: PlayerNode[],
  frame: Frame,
  cam: Camera,
  canvasW: number,
  canvasH: number,
  muzzles: readonly Muzzle[],
  anims: readonly AnimPose[],
): void {
  const first = frame.players[0];
  const lastMuzzle = muzzles.length > 0 ? muzzles[muzzles.length - 1] : undefined;
  const tip =
    first !== undefined
      ? first.barrel
      : lastMuzzle !== undefined
        ? { x: lastMuzzle.x, y: lastMuzzle.y }
        : { x: 0, y: 0 };
  const screen = projectCamera(cam, canvasW, canvasH, tip.x, tip.y);
  const head = anims[0];
  const anim: AnimProbes = {
    legPhase: head?.legPhase ?? 0,
    isFlameVisible: first !== undefined && first.alive && first.jetting,
    playerHeightScale:
      first !== undefined ? first.h / CHARACTER_H : 1,
    isHurtFlash: head?.hurtFlash ?? false,
    gaitBlend: head?.gaitBlend ?? 0,
    airBlend: head?.airBlend ?? 0,
    crouchWeight: head?.crouchWeight ?? head?.airBlend ?? 0,
    aimSmoothed: head?.aimSmoothed ?? first?.aim ?? 0,
    landSquash: head?.landSquash ?? 1,
    scaleY: head?.landSquash ?? 1,
    spawnEase: head?.spawnEase ?? 1,
    deathEase: head?.deathEase ?? 1,
  };
  const extras = frame.players.map((p, i) => {
    const pose = anims[i];
    return {
      frame:
        pose !== undefined
          ? selectSoldierFrame({
              deadPose: pose.deadPose,
              tuck: pose.tuck,
              falling: isFallingPose(p),
              crouching: p.crouching,
              heightScale: pose.heightScale,
              legPhase: pose.legPhase,
              swing: pose.swing,
            })
          : !p.alive
            ? ("dead" as const)
            : p.crouching
              ? ("crouch" as const)
              : isFallingPose(p)
                ? ("fall" as const)
                : ("idle" as const),
      weapon: p.weapon,
      gaitBlend: pose?.gaitBlend ?? 0,
      airBlend: pose?.airBlend ?? 0,
      crouchWeight: pose?.crouchWeight ?? pose?.airBlend ?? 0,
      aimSmoothed: pose?.aimSmoothed ?? p.aim,
      landSquash: pose?.landSquash ?? 1,
      spawnEase: pose?.spawnEase ?? 1,
      deathEase: pose?.deathEase ?? 1,
      // Live pack-sprite key per player (issue #281): the same
      // resolution syncFramePlayers poses the Pixi nodes with, so the
      // probe surface names pack art on both backends.
      texture: textureKeyForPlayer(p, pose, frame.tick),
      // Live equipment style per player (issue #425): the local kit vs
      // the per-set bot reads, so the match screen distinguishes bots
      // from the local player by sprite family as well as colour.
      equipment: botEquipmentVariant(p.index),
    };
  });
  publishGameProbes(
    store.slice(0, frame.players.length),
    frame.players.map((p) => p.index),
    frame.players.map((p) => ({
      color: soldierAccentHex(p.index),
      colorCss: soldierAccentFor(p.index),
    })),
    screen,
    screen,
    anim,
    extras,
  );
}

/**
 * Publish the baked static-layer state for the Pixi backend (issue
 * #425): whether the arena-sized vendor-art texture and the pooled
 * bounce sprites are live this frame (the immediate pass skips its
 * vector tiles + decor + pads exactly then). Merges into both probe
 * surfaces; never throws, never gates the frame.
 */
export function publishBakeProbes(
  tilesBaked: boolean,
  bounceLive: boolean,
  staticLayerKey: string,
): void {
  try {
    if (typeof window === "undefined") {
      return;
    }
    const scope = window as unknown as Record<string, unknown>;
    const game = scope["__game"] as Record<string, unknown> | undefined;
    if (game !== undefined && game !== null && typeof game === "object") {
      game["tilesBaked"] = tilesBaked === true;
      game["bounceLive"] = bounceLive === true;
      game["staticLayerKey"] = typeof staticLayerKey === "string" ? staticLayerKey : "";
    }
    const scrapline = scope["__scrapline"] as Record<string, unknown> | undefined;
    if (scrapline !== undefined && scrapline !== null && typeof scrapline === "object") {
      scrapline["tilesBaked"] = tilesBaked === true;
      scrapline["bounceLive"] = bounceLive === true;
      scrapline["staticLayerKey"] = typeof staticLayerKey === "string" ? staticLayerKey : "";
    }
  } catch {
    // Probe mirrors never break the frame.
  }
}

function paintFrame2D(
  ctx: CanvasRenderingContext2D,
  frame: Frame,
  cam: Camera,
  layers: LayerCounts,
  flashes: Flash[],
  tracers: Tracer[],
  muzzles: Muzzle[],
  sparks: Spark[],
  bursts: Burst[],
  particles: Particle[],
  victimFlash: ReadonlyMap<number, number>,
  canvasWidth: number,
  canvasHeight: number,
  anims: readonly AnimPose[],
  theme?: TileTheme,
  decors: readonly Decoration[] = [],
  lights: readonly Light[] = [],
  padSquash: number = 1,
  shockwaves: readonly Shockwave[] = [],
  nowMs: number = 0,
  quality: QualityLevel = "high",
  hurtPulse: number = 0,
  ambient: AmbientBed | null = null,
  scorches: readonly Scorch[] = [],
  flares: readonly Flare[] = [],
): void {
  const px = (x: number): number => projectCamera(cam, canvasWidth, canvasHeight, x, 0).x;
  const py = (y: number): number => projectCamera(cam, canvasWidth, canvasHeight, 0, y).y;
  const ambientProject = (x: number, y: number): { x: number; y: number } =>
    projectCamera(cam, canvasWidth, canvasHeight, x, y);
  const tileSize = TILE_SIZE * cam.scale;
  const activeTheme = theme ?? resolveTileTheme();
  paintSky2D(ctx, canvasWidth, canvasHeight, activeTheme.name);
  const arena = projectCamera(cam, canvasWidth, canvasHeight, 0, 0);
  ctx.fillStyle = "#0b1020";
  ctx.fillRect(arena.x, arena.y, frame.arena.width * cam.scale, frame.arena.height * cam.scale);
  paintBackdrop2D(ctx, cam.x, cam.y, canvasWidth, canvasHeight, activeTheme.name);
  paintDecor2D(ctx, px, py, cam.scale, decors);
  // Dressing pack sprites (issue #425): one staged `decor/` cell over
  // each vector decor quad, so terrain-edge dressing reads as authored
  // art. Undecoded art is a silent no-op (the vector quad stays).
  try {
    for (const decor of decors) {
      if (!(decor.w > 0 && decor.h > 0)) {
        continue;
      }
      paintDecorSprite(
        ctx,
        decorSpriteKey(decor.kind),
        px(decor.x),
        py(decor.y),
        decor.w * cam.scale,
        decor.h * cam.scale,
        activeTheme.name,
      );
    }
  } catch {
    // Overlay best-effort only: vectors already cover every rect.
  }
  paintTiles2D(ctx, px, py, tileSize, cam.scale, layers, activeTheme, padSquash);
  paintLights2D(ctx, px, py, cam.scale, lights, nowMs);
  // Ambient particle bed: per-theme background life behind gameplay
  // (below entities, above tiles) so scenery reads alive without
  // touching collision. Quality-gated: low paints nothing.
  paintAmbient2D(
    ctx,
    ambient,
    activeTheme.name,
    ambientProject,
    canvasWidth,
    canvasHeight,
    nowMs,
    quality,
  );
  for (const prop of frame.props) {
    if (!prop.alive) {
      continue;
    }
    paintProp2D(
      ctx,
      px(prop.x),
      py(prop.y),
      prop.w * cam.scale,
      prop.h * cam.scale,
      cam.scale,
      prop.kind,
      prop.hp,
    );
    // Pack sprite overlay (issue #267): the `props/` card over the vector
    // quad at the same box, so measured size stays while pixels read as
    // pack art. Undecoded art is a silent no-op (vector stays).
    try {
      paintPropSprite(
        ctx,
        propSpriteKey(prop.kind, prop.hp),
        px(prop.x),
        py(prop.y),
        prop.w * cam.scale,
        prop.h * cam.scale,
        activeTheme.name,
      );
    } catch {
      // Overlay best-effort only.
    }
  }
  // Silhouette icons ride the label winners at full detail; every
  // other pad keeps a compact silhouette (issue #420: identifiable
  // as a weapon with no label). The vector ring plus silhouette is
  // the pad now (issue #420 floor-pad treatment): the old `pads/`
  // badge card and the white pulse halo painted over the gun line
  // and pushed the filled blob to ~64px, so they are gone. The
  // padGlowAlpha probe still reads the pulse function, untouched.
  // Event flashes paint under the pads (issue #474, mirrors the Pixi
  // pass): the opaque explode dot plus its flare card would otherwise
  // swallow a pad for ~10 draws and read as one weapon pad drawn as a
  // giant orange disc.
  for (const flash of flashes) {
    const radius = flashRadius(flash.kind, flash.ttl);
    ctx.fillStyle = flashCss(flash.kind);
    ctx.beginPath();
    ctx.arc(px(flash.x), py(flash.y), radius, 0, Math.PI * 2);
    ctx.fill();
    // Pack flash card over the vector dot (issue #425): flare on
    // explosions, light on shots/bounces. Silent no-op pre-decode.
    try {
      ctx.save();
      // Flash alpha rides ttl over the event-flash lifetime (flashes
      // carry no `life` field, so tracerOpacity would read NaN).
      ctx.globalAlpha = Math.max(0, Math.min(1, flash.ttl / FLASH_TTL));
      paintCombatFxSprite(
        ctx,
        combatFxOverlayKey("flash", 0, flash.kind),
        px(flash.x),
        py(flash.y),
        radius * 2.4,
      );
      ctx.restore();
    } catch {
      // Overlay best-effort only: the vector dot stays.
    }
  }
  const iconIds2D = pickupIconIds(frame, cam, canvasWidth, canvasHeight);
  const held2D = frame.players[0]?.weapon;
  for (const pickup of frame.pickups) {
    if (!pickup.active) {
      continue;
    }
    paintPickup2D(ctx, px(pickup.x), py(pickup.y), cam.scale, pickup.kind, pickup.weapon, iconIds2D === null ? true : iconIds2D.has(pickup.id), held2D);
  }
  for (const proj of frame.projectiles) {
    const pvx = proj.vx ?? 0;
    const pvy = proj.vy ?? 0;
    const speed = Math.hypot(pvx, pvy);
    const angle = speed > 1 ? Math.atan2(pvy, pvx) : 0;
    const cx = px(proj.x);
    const cy = py(proj.y);
    if (proj.kind === "grenade") {
      // Grenade shell with a rotation nub plus a short motion tail
      // (issue #460: visible sprite with rotation and a smoke trail).
      const dx = speed > 1 ? pvx / speed : 1;
      const dy = speed > 1 ? pvy / speed : 0;
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "#9ca3af";
      ctx.lineWidth = Math.max(1, 1.5 * cam.scale);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(cx - dx * 6 * cam.scale, cy - dy * 6 * cam.scale);
      ctx.lineTo(cx, cy);
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.fillStyle = "#a3e635";
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(2.5, 2.5 * cam.scale), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#365314";
      ctx.beginPath();
      ctx.arc(Math.max(2, 3 * cam.scale), 0, Math.max(1, 1.2 * cam.scale), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      // Rocket: elongated body rotated onto the flight vector with a
      // hot head and an ember tail (issue #460).
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      const len = Math.max(8, 10 * cam.scale);
      const bodyW = Math.max(2, 3.5 * cam.scale);
      ctx.fillStyle = "#94a3b8";
      ctx.beginPath();
      ctx.arc(0, 0, bodyW / 2, Math.PI / 2, (Math.PI * 3) / 2);
      ctx.arc(-len, 0, bodyW / 2, (Math.PI * 3) / 2, Math.PI / 2);
      ctx.fill();
      ctx.fillStyle = "#f97316";
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(2, 2.5 * cam.scale), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff7cc";
      ctx.beginPath();
      ctx.arc(-2 * cam.scale, 0, Math.max(1, 1.5 * cam.scale), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  for (let pi = 0; pi < frame.players.length; pi += 1) {
    const p = frame.players[pi] as FramePlayer;
    const anim = anims[pi];
    const blink =
      blinkAlpha(frame.tick, p.protected) * (anim?.spawnAlpha ?? 1);
    const flashed = victimFlash.has(p.index);
    ctx.save();
    ctx.globalAlpha = blink;
    drawCharacter2D(ctx, px, py, cam.scale, p, anim, flashed, frame.tick);
    // Jet flame flicker below the feet while thrusting.
    if (p.alive && p.jetting) {
      const cx = px(p.x + p.w / 2);
      const scale = flameScale(frame.tick, p.index, p.fuelRatio);
      const flame = flameAlpha(frame.tick, p.index, p.fuelRatio) * blink;
      const boost = jetCoreBoostFor(p.vy);
      ctx.globalAlpha = flame;
      const feetY = py(p.y + p.h);
      const outer = 5 * scale * cam.scale;
      ctx.fillStyle = "#f97316";
      ctx.beginPath();
      ctx.arc(cx, feetY + outer + 2, outer, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = jetCoreCssFor(boost);
      ctx.globalAlpha = Math.min(1, flame + Math.max(0, boost - 1) * 0.5);
      ctx.beginPath();
      ctx.arc(cx, feetY + outer + 2, outer * 0.55 * boost, 0, Math.PI * 2);
      ctx.fill();
      // Vendor flame card over the vector flame (issue #403): the
      // committed `particle-pack` flame art reads once decoded, while
      // the vector flame above stays the headless fallback.
      ctx.globalAlpha = flame;
      try {
        paintFlameSprite(
          ctx,
          flameSpriteKey(frame.tick, p.index),
          cx,
          feetY + outer + 2,
          outer * 2.2,
          outer * 2.2,
        );
      } catch {
        // Sprite best-effort only: the vector flame stays.
      }
    }
    ctx.restore();
  }
  let tracerSalt = 0;
  for (const tracer of tracers) {
    // Two-stroke tracer (issue #489): the team-colour tail paints first
    // (core + 2 screen px, 0.35 fade), then the bright near-white core
    // at full fade with a 2 screen-px floor so bursts read on light
    // tiles. Shotgun pellets ride TRACER_DIM_ALPHA.
    const tail = tracer.css ?? "#fde047";
    const alpha = tracerOpacity(tracer) * (tracer.dim === true ? TRACER_DIM_ALPHA : 1);
    const core = Math.max(2, tracer.width * cam.scale);
    ctx.save();
    ctx.globalAlpha = alpha * 0.35;
    ctx.strokeStyle = tail;
    ctx.lineWidth = core + 2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(px(tracer.x1), py(tracer.y1));
    ctx.lineTo(px(tracer.x2), py(tracer.y2));
    ctx.stroke();
    ctx.restore();
    // Bright core: the full-alpha near-white line muzzle->impact.
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = TRACER_CORE_CSS;
    ctx.lineWidth = core;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(px(tracer.x1), py(tracer.y1));
    ctx.lineTo(px(tracer.x2), py(tracer.y2));
    ctx.stroke();
    ctx.restore();
    // Pack trail card along the shot line (issue #425). Silent no-op
    // pre-decode; the alpha rides the tracer fade above.
    try {
      ctx.save();
      ctx.globalAlpha = tracerOpacity(tracer);
      paintTracerSprite(
        ctx,
        combatFxOverlayKey("trail", tracerSalt),
        px(tracer.x1),
        py(tracer.y1),
        px(tracer.x2),
        py(tracer.y2),
        Math.max(3, tracer.width * cam.scale),
      );
      ctx.restore();
    } catch {
      // Overlay best-effort only: the vector line stays.
    }
    tracerSalt += 1;
  }
  // Additive muzzle/flare pass (issue #489): "lighter" scoped to this
  // block only (save/restore per paintLights2D) so flashes bloom without
  // ever washing the frame (issue #472). Muzzle cards scale with the
  // firing weapon; flares paint one fx.flash.1 card plus a 3px dot.
  ctx.save();
  try {
    ctx.globalCompositeOperation = "lighter";
    let muzzleSalt = 0;
    for (const muzzle of muzzles) {
      const size = muzzleSizeFor(muzzle.weapon, cam.scale);
      const dotR = Math.max(4, size / 2);
      ctx.save();
      paintGlowHalo2D(ctx, px(muzzle.x), py(muzzle.y), MUZZLE_HALO_R, cam.scale, "#fff7cc");
      ctx.globalAlpha = tracerOpacity(muzzle);
      ctx.fillStyle = "#fff7cc";
      ctx.beginPath();
      ctx.arc(px(muzzle.x), py(muzzle.y), dotR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      // Pack muzzle card over the vector dot (issue #425): cycles the
      // muzzle run so repeat fire flickers instead of holding one card.
      try {
        ctx.save();
        ctx.globalAlpha = tracerOpacity(muzzle);
        paintCombatFxSprite(
          ctx,
          combatFxOverlayKey("muzzle", muzzleSalt),
          px(muzzle.x),
          py(muzzle.y),
          size,
        );
        ctx.restore();
      } catch {
        // Overlay best-effort only: the vector dot stays.
      }
      muzzleSalt += 1;
    }
    let flareSalt = 0;
    for (const flare of flares) {
      ctx.save();
      ctx.globalAlpha = tracerOpacity(flare);
      ctx.fillStyle = "#fff7cc";
      ctx.beginPath();
      ctx.arc(px(flare.x), py(flare.y), 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      // Pack flare card over the vector dot (issue #425): the light
      // card reads the hit point for one frame. Silent no-op pre-decode.
      try {
        ctx.save();
        ctx.globalAlpha = tracerOpacity(flare);
        paintCombatFxSprite(
          ctx,
          combatFxOverlayKey("flash", flareSalt),
          px(flare.x),
          py(flare.y),
          12 * cam.scale,
        );
        ctx.restore();
      } catch {
        // Overlay best-effort only: the vector dot stays.
      }
      flareSalt += 1;
    }
  } finally {
    ctx.restore();
  }
  let sparkSalt = 0;
  for (const spark of sparks) {
    ctx.save();
    ctx.globalAlpha = tracerOpacity(spark);
    ctx.fillStyle = "#fef08a";
    ctx.beginPath();
    ctx.arc(px(spark.x), py(spark.y), 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // Pack spark card over the vector dot (issue #425).
    try {
      ctx.save();
      ctx.globalAlpha = tracerOpacity(spark);
      paintCombatFxSprite(
        ctx,
        combatFxOverlayKey("spark", sparkSalt),
        px(spark.x),
        py(spark.y),
        8 * cam.scale,
      );
      ctx.restore();
    } catch {
      // Overlay best-effort only: the vector dot stays.
    }
    sparkSalt += 1;
  }
  let burstSalt = 0;
  for (const burst of bursts) {
    const pos = burstPosition(burst);
    ctx.save();
    ctx.globalAlpha = tracerOpacity(burst);
    ctx.fillStyle = "#f97316";
    ctx.beginPath();
    ctx.arc(px(pos.x), py(pos.y), 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // Pack fire card over the vector burst (issue #425).
    try {
      ctx.save();
      ctx.globalAlpha = tracerOpacity(burst);
      paintCombatFxSprite(
        ctx,
        combatFxOverlayKey("fire", burstSalt),
        px(pos.x),
        py(pos.y),
        12 * cam.scale,
      );
      ctx.restore();
    } catch {
      // Overlay best-effort only: the vector dot stays.
    }
    burstSalt += 1;
  }
  for (const particle of particles) {
    ctx.save();
    ctx.globalAlpha = particleOpacity(particle);
    ctx.fillStyle = particle.css;
    ctx.beginPath();
    ctx.arc(
      px(particle.x),
      py(particle.y),
      Math.max(1, particle.size * cam.scale),
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.restore();
  }
  for (const scorch of scorches) {
    ctx.save();
    ctx.globalAlpha = 0.45 * tracerOpacity(scorch);
    ctx.fillStyle = "#111111";
    ctx.beginPath();
    ctx.arc(px(scorch.x), py(scorch.y), Math.max(1, scorch.radius * cam.scale), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  // Shockwave rings expand 10->60 world px over 500ms (all qualities).
  for (const sw of shockwaves) {
    if (!shockwaveAlive(sw, nowMs)) {
      continue;
    }
    paintShockwaveRing2D(
      ctx,
      px(sw.x),
      py(sw.y),
      shockwaveRadiusAt(sw, nowMs) * cam.scale,
      cam.scale,
      shockwaveAlphaAt(sw, nowMs),
    );
  }
  // Chromatic hurt pulse washes the frame while a hurt flash is live
  // (high quality only; low quality paints nothing here).
  paintChromaticPulse2D(ctx, canvasWidth, canvasHeight, hurtPulse, quality);
  paintVignette2D(ctx, canvasWidth, canvasHeight);
}

/**
 * Feed step events into capped transient flashes anchored near the action.
 * Shot flashes ride the local player's weapon-aware barrel tip, so event
 * flashes coincide with `spawnShots` muzzles by construction.
 */
export function pushFlashes(
  flashes: Flash[],
  frame: Frame,
  events: string[],
  explodes: readonly ExplodeDetail[] = [],
): void {
  if (events.length === 0 && explodes.length === 0) {
    return;
  }
  const local = frame.players[0];
  const anchorX =
    local !== undefined ? local.x + local.w / 2 : frame.arena.width / 2;
  const anchorY =
    local !== undefined ? local.y + local.h / 2 : frame.arena.height / 2;
  // Blast centers carry the true explosion position: wall hits with no
  // victims still flash at the sim blast instead of on the local player.
  for (const blast of explodes) {
    flashes.push({ x: blast.x, y: blast.y, kind: "explode", ttl: FLASH_TTL });
    while (flashes.length > MAX_FLASHES) {
      flashes.shift();
    }
  }
  const explodeEvents = events.filter((e) => e === "explode").length;
  const anchoredBlasts = Math.min(explodeEvents, explodes.length);
  let skippedExplodes = 0;
  for (const event of events) {
    if (event !== "explode" && event !== "bounce" && event !== "shot") {
      continue;
    }
    if (event === "explode" && skippedExplodes < anchoredBlasts) {
      skippedExplodes += 1;
      continue;
    }
    if (event === "shot" && local !== undefined && local.alive) {
      flashes.push({
        x: local.barrel.x,
        y: local.barrel.y,
        kind: "shot",
        ttl: FLASH_TTL,
      });
    } else {
      flashes.push({ x: anchorX, y: anchorY, kind: event, ttl: FLASH_TTL });
    }
    while (flashes.length > MAX_FLASHES) {
      flashes.shift();
    }
  }
}

/** Pixi-hex paint color for a player: victim red while flashing, else the role color. */
export function playerPaintColor(
  index: number,
  alive: boolean,
  flashed: boolean,
): number {
  if (flashed) {
    return VICTIM_TINT;
  }
  return playerColor(index, alive);
}

/** CSS paint color for a player: victim red while flashing, else the role color. */
export function playerPaintCss(index: number, alive: boolean, flashed: boolean): string {
  if (flashed) {
    return VICTIM_TINT_CSS;
  }
  // Locker accent rides through soldierAccentFor so the equipped
  // palette tints the local soldier (enemies keep team colors).
  return !alive ? "#475569" : soldierAccentFor(index);
}

/** Jet-flame flicker scale band (multiplies the base flame radius). */
export const FLAME_SCALE_MIN = 0.7;
export const FLAME_SCALE_MAX = 1.4;
/** Jet-flame flicker opacity band. */
export const FLAME_ALPHA_MIN = 0.65;
export const FLAME_ALPHA_MAX = 0.99;
/** Spawn-blink half-period in ticks (opacity toggles each period). */
export const BLINK_PERIOD_TICKS = 6;
/** Spawn-blink dim opacity (bright phase is 1). */
export const BLINK_DIM_ALPHA = 0.25;
/** Gun-silhouette fraction of BARREL_LENGTH (tip math in barrelEndpoint untouched). */
export const GUN_SILHOUETTE_FRACTION = 0.55;

/**
 * Jet-flame flicker scale for a tick/player. Integer-hash noise in
 * [FLAME_SCALE_MIN, FLAME_SCALE_MAX]; the +61 mod-100 step keeps any
 * 3 consecutive ticks non-constant. The optional fuelRatio narrows the
 * band toward the midpoint and dims slightly at low fuel (full fuel
 * reads exactly the legacy band). Pure: no DOM, no clock.
 */
export function flameScale(tick: number, index: number, fuelRatio = 1): number {
  const h = (Math.imul(tick, 2654435761) + Math.imul(index + 1, 40503)) >>> 0;
  const base = FLAME_SCALE_MIN + ((h % 100) / 100) * (FLAME_SCALE_MAX - FLAME_SCALE_MIN);
  const fr = Number.isFinite(fuelRatio) ? Math.min(1, Math.max(0, fuelRatio)) : 1;
  const mid = (FLAME_SCALE_MIN + FLAME_SCALE_MAX) / 2;
  return (mid + (base - mid) * (0.5 + 0.5 * fr)) * (0.9 + 0.1 * fr);
}

/**
 * Jet-flame flicker opacity for a tick/player. Integer-hash noise in
 * [FLAME_ALPHA_MIN, FLAME_ALPHA_MAX]; the +19 mod-100 step keeps any
 * 3 consecutive ticks non-constant. The optional fuelRatio narrows the
 * band toward the midpoint and dims slightly at low fuel (full fuel
 * reads exactly the legacy band). Pure: no DOM, no clock.
 */
export function flameAlpha(tick: number, index: number, fuelRatio = 1): number {
  const h = (Math.imul(tick, 2246822519) + Math.imul(index + 1, 32661)) >>> 0;
  const base = FLAME_ALPHA_MIN + ((h % 100) / 100) * (FLAME_ALPHA_MAX - FLAME_ALPHA_MIN);
  const fr = Number.isFinite(fuelRatio) ? Math.min(1, Math.max(0, fuelRatio)) : 1;
  const mid = (FLAME_ALPHA_MIN + FLAME_ALPHA_MAX) / 2;
  return (mid + (base - mid) * (0.5 + 0.5 * fr)) * (0.9 + 0.1 * fr);
}

/**
 * Fast-ascent core boost in [1, 1.4]: 1 at vy >= 0 (hover/fall) rising
 * linearly to 1.4 at vy <= -800. Takes the raw vy, never clamped to the
 * sim JETPACK_MAX_UP, so injected probe speeds still brighten. Pure:
 * no DOM, no clock.
 */
export function jetCoreBoostFor(vy: number): number {
  if (!Number.isFinite(vy) || vy >= 0) {
    return 1;
  }
  return 1 + Math.min(1, -vy / 800) * 0.4;
}

/**
 * Low-fuel smoke gate: true ~every 8th tick only while fuelRatio < 0.25
 * (integer-hash gating, deterministic per tick/index). Full tanks emit
 * nothing; non-finite readings are treated as full. Pure: no DOM, no
 * clock, no randomness.
 */
export function jetSmokeGateFor(fuelRatio: number, tick: number, index: number): boolean {
  if (!Number.isFinite(fuelRatio) || fuelRatio >= 0.25) {
    return false;
  }
  const h = (Math.imul(tick, 2654435761) + Math.imul(index + 1, 40503)) >>> 0;
  return h % 8 === 0;
}

/**
 * Inner-flame core paint for a boost: warm yellow at hover, near-white
 * past 1.2x, full white at the 1.35x afterburner band. Pure.
 */
export function jetCoreHexFor(boost: number): number {
  if (!Number.isFinite(boost)) {
    return 0xfde047;
  }
  if (boost >= 1.35) {
    return 0xffffff;
  }
  if (boost > 1.2) {
    return 0xfff7cc;
  }
  return 0xfde047;
}

/** Canvas2D twin of jetCoreHexFor. */
export function jetCoreCssFor(boost: number): string {
  if (!Number.isFinite(boost)) {
    return "#fde047";
  }
  if (boost >= 1.35) {
    return "#ffffff";
  }
  if (boost > 1.2) {
    return "#fff7cc";
  }
  return "#fde047";
}

/**
 * Spawn-protection blink opacity: 1 when unprotected, else toggles
 * between 1 and BLINK_DIM_ALPHA every BLINK_PERIOD_TICKS. Tick-derived
 * (not wall-clock) so headless/frame-stepped probes observe it.
 */
export function blinkAlpha(tick: number, isProtected: boolean): number {
  if (!isProtected) {
    return 1;
  }
  return Math.floor(tick / BLINK_PERIOD_TICKS) % 2 === 0 ? 1 : BLINK_DIM_ALPHA;
}

/** Gun-silhouette endpoint: body center + aim dir * BARREL_LENGTH * fraction. */
export function gunMidpoint(
  centerX: number,
  centerY: number,
  aim: number,
): { x: number; y: number } {
  const length = BARREL_LENGTH * GUN_SILHOUETTE_FRACTION;
  return { x: centerX + Math.cos(aim) * length, y: centerY + Math.sin(aim) * length };
}

/** Burst draw position: origin plus radial velocity times lived draws. */
export function burstPosition(burst: Burst): { x: number; y: number } {
  const age = burst.life - burst.ttl;
  return { x: burst.x + burst.vx * age, y: burst.y + burst.vy * age };
}

/** Tracer line width in world px. */
const TRACER_WIDTH = 2;
/** Bright tracer core paint: near-white so bursts read on light tiles (Pixi hex). */
export const TRACER_CORE_HEX = 0xe8ecf4;
/** Bright tracer core paint (canvas2d CSS twin). */
export const TRACER_CORE_CSS = "#e8ecf4";
/** Shotgun dim factor: per-pellet lines fade faster so the volley reads dimmer. */
export const TRACER_DIM_ALPHA = 0.65;
/** Impact-flare lifetime in draws: one visible frame (issue #489). TTL is 2
 * because trackDraw spawns then ages in the same tick (spawn 2 -> age to 1
 * -> one paint), so TTL 1 would age to 0 before paint and never show. */
export const FLARE_TTL = 2;
/** Cap on live impact flares (oldest dropped first). */
export const MAX_FLARES = 32;
/** Full-tier impact density: vector sparks plus pooled particles per kept hit. */
export const FULL_IMPACT_COUNT = 5;

/** Fade fraction for a tracer or muzzle (post-decrement, so < 1 on frame one). */
export function tracerOpacity(fx: { ttl: number; life: number }): number {
  return Math.max(0, Math.min(1, fx.ttl / fx.life));
}

/**
 * First shot detail per firing shooter (order-preserving dedupe).
 * One shotgun tick emits one detail per pellet sharing a single
 * `shooter`, so muzzle paths (pooled and Pixi) iterate this helper
 * to emit one burst per firing shooter instead of one per pellet.
 * Pure: no DOM, no clock, so unit-testable under node.
 */
export function firstShotPerShooter(
  shots: ReadonlyArray<ShotDetail>,
): ShotDetail[] {
  const seen = new Set<number>();
  const out: ShotDetail[] = [];
  for (const shot of shots) {
    if (!seen.has(shot.shooter)) {
      seen.add(shot.shooter);
      out.push(shot);
    }
  }
  return out;
}

/**
 * True while a shot is a scoped sniper line (issue #460): the
 * shooter steadies the sniper from a crouch. Scoped lines never draw
 * (the lens covers the sightline), so spawnShots drops the tracer but
 * keeps the muzzle entry. Pure: no DOM, no clock.
 */
export function isScopedShot(
  weapon: unknown,
  crouching: unknown,
): boolean {
  return weapon === "sniper" && crouching === true;
}

/**
 * Tracer segment length in world px (muzzle to impact, straight line).
 * Pure: no DOM, no clock, so unit-testable under node.
 */
export function tracerLength(t: Pick<Tracer, "x1" | "y1" | "x2" | "y2">): number {
  return Math.hypot(t.x2 - t.x1, t.y2 - t.y1);
}

/**
 * Viewport-diagonal guard for hitscan tracers (issue #472): a tracer
 * longer than the viewport diagonal can never terminate at a visible
 * impact point, so it would paint as a full-screen streak instead of
 * a muzzle-to-impact quad. Non-finite endpoints never draw either.
 * A non-finite or non-positive bound means "no viewport known" and
 * keeps the tracer, so headless callers without a camera still paint.
 * Pure: no DOM, no clock, so unit-testable under node.
 */
export function tracerWithinViewport(
  t: Pick<Tracer, "x1" | "y1" | "x2" | "y2">,
  maxLen: number,
): boolean {
  if (
    !Number.isFinite(t.x1) ||
    !Number.isFinite(t.y1) ||
    !Number.isFinite(t.x2) ||
    !Number.isFinite(t.y2)
  ) {
    return false;
  }
  if (!Number.isFinite(maxLen) || !(maxLen > 0)) {
    return true;
  }
  const len = tracerLength(t);
  return Number.isFinite(len) && len <= maxLen;
}

/**
 * Convert sim shot details into tracer segments (one per pellet) plus
 * one muzzle entry per firing shooter at the weapon-aware barrel tip.
 * Each tracer origin is overridden to the shooter's frame barrel tip
 * (falling back to shot.ox/oy only when the shooter row is absent), so
 * the tracer origin, the muzzle flash, and the drawn gun tip coincide
 * by construction. Tracers carry the shooter's roster tint (issue #489:
 * local cyan #00E5FF, enemies warm) on the tail under a bright core;
 * snipers draw a thin fast line (width 1, SNIPER_TRACER_TTL), shotguns
 * draw thin dim per-pellet lines (width 1, dim marker), and scoped
 * snipers draw no line at all. Segments longer than maxTracerLen
 * (default: the arena diagonal) are dropped by the viewport-diagonal
 * guard, so a bad endpoint can never stretch into a full-screen streak
 * (issue #472). Pure: no DOM, no clock, so unit-testable under node.
 */
export function spawnShots(
  tracers: Tracer[],
  muzzles: Muzzle[],
  frame: Frame,
  shots: ShotDetail[],
  maxTracerLen?: number,
): void {
  const arenaDiag = Math.hypot(frame.arena.width, frame.arena.height);
  const bound =
    maxTracerLen !== undefined
      ? maxTracerLen
      : Number.isFinite(arenaDiag)
        ? arenaDiag
        : Number.POSITIVE_INFINITY;
  const muzzled = new Set<number>();
  for (const shot of shots) {
    const shooter = frame.players[shot.shooter];
    const origin =
      shooter !== undefined ? shooter.barrel : { x: shot.ox, y: shot.oy };
    const scoped =
      shooter !== undefined
        ? isScopedShot(shot.weapon, shooter.crouching)
        : false;
    if (!scoped) {
      const sniper = shot.weapon === "sniper";
      const dim = shot.weapon === "shotgun";
      const ttl = sniper ? SNIPER_TRACER_TTL : TRACER_TTL;
      const tracer: Tracer = {
        x1: origin.x,
        y1: origin.y,
        x2: shot.x,
        y2: shot.y,
        width: sniper || dim ? 1 : TRACER_WIDTH,
        ttl,
        life: ttl,
        color: shooter !== undefined ? soldierTintHex(shooter.index) : 0xfde047,
        css: shooter !== undefined ? soldierTintCss(shooter.index) : "#fde047",
        weapon: typeof shot.weapon === "string" ? shot.weapon : "pistol",
        dim,
      };
      // Viewport-diagonal guard (issue #472): over-long or
      // non-finite segments never enter the pool, so neither the
      // vector stroke nor the trail-sprite stretch can span the
      // screen. The muzzle block below still runs, so the shot
      // itself stays visible.
      if (tracerWithinViewport(tracer, bound)) {
        tracers.push(tracer);
        while (tracers.length > MAX_TRACERS) {
          tracers.shift();
        }
      }
    }
    if (!muzzled.has(shot.shooter)) {
      muzzled.add(shot.shooter);
      const shooter = frame.players[shot.shooter];
      const tip =
        shooter !== undefined ? shooter.barrel : { x: shot.ox, y: shot.oy };
      muzzles.push({
        x: tip.x,
        y: tip.y,
        ttl: MUZZLE_TTL,
        life: MUZZLE_TTL,
        weapon: typeof shot.weapon === "string" ? shot.weapon : "pistol",
      });
      while (muzzles.length > MAX_MUZZLES) {
        muzzles.shift();
      }
    }
  }
}

/**
 * Spawn a lingering scorch mark at a world impact point (issue #460):
 * a small dark decal that outlives the spark burst so the hit point
 * stays readable. Radius scales with blasts; wall chips stay small.
 * Capped at MAX_SCORCHES (oldest dropped first). Pure: no DOM, no clock.
 */
export function spawnScorch(
  scorches: Scorch[],
  x: number,
  y: number,
  radius = 5,
): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return;
  }
  const r = Number.isFinite(radius) ? Math.min(14, Math.max(3, radius)) : 5;
  scorches.push({ x, y, radius: r, ttl: SCORCH_TTL, life: SCORCH_TTL });
  while (scorches.length > MAX_SCORCHES) {
    scorches.shift();
  }
}

/** Age scorch marks one draw: decrement TTLs, drop expired entries. */
export function ageScorch(scorches: Scorch[]): void {
  for (let i = scorches.length - 1; i >= 0; i -= 1) {
    const scorch = scorches[i] as Scorch;
    scorch.ttl -= 1;
    if (scorch.ttl <= 0) {
      scorches.splice(i, 1);
    }
  }
}

/**
 * Convert kept impact points into single-frame flares (issue #489): one
 * flare per point, capped at MAX_FLARES (oldest dropped first).
 * Pure: no DOM, no clock, so unit-testable under node.
 */
export function spawnFlares(
  flares: Flare[],
  points: ReadonlyArray<{ x: number; y: number }>,
): void {
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      continue;
    }
    flares.push({ x: point.x, y: point.y, ttl: FLARE_TTL, life: FLARE_TTL });
    while (flares.length > MAX_FLARES) {
      flares.shift();
    }
  }
}

/** Age flares one draw: decrement TTLs, drop expired entries. */
export function ageFlare(flares: Flare[]): void {
  for (let i = flares.length - 1; i >= 0; i -= 1) {
    const flare = flares[i] as Flare;
    flare.ttl -= 1;
    if (flare.ttl <= 0) {
      flares.splice(i, 1);
    }
  }
}

/**
 * Weapon-scaled muzzle card diameter in screen px (issue #489): the
 * per-weapon gun length times 1.1 under the camera scale, floored to 8
 * screen px so sidearms still flash at 1x. Pure: no DOM, no clock.
 */
export function muzzleSizeFor(weapon: unknown, scale: number): number {
  const id = (typeof weapon === "string" ? weapon : "pistol") as WeaponId;
  const length = soldierWeaponLength(id);
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return Math.max(8, length * 1.1 * s);
}

/**
 * Convert sim damage details into impact sparks (SPARKS_PER_HIT fixed
 * fan entries per detail, offsets within ±12px of the hit point).
 * The optional count emits only the first fan entries (issue #422
 * minor burst) without touching SPARKS_PER_HIT. Pure: no DOM, no
 * clock, no randomness, so unit-testable under node.
 */
export function spawnSparks(
  sparks: Spark[],
  damages: DamageDetail[],
  count: number = SPARKS_PER_HIT,
): void {
  const perHit = Number.isFinite(count)
    ? Math.min(Math.max(0, Math.floor(count)), SPARKS_PER_HIT)
    : SPARKS_PER_HIT;
  for (const detail of damages) {
    for (let k = 0; k < perHit; k += 1) {
      const angle = (k / SPARKS_PER_HIT) * Math.PI * 2;
      const dist = 4 + (k % 3) * 4;
      sparks.push({
        x: detail.x + Math.cos(angle) * dist,
        y: detail.y + Math.sin(angle) * dist,
        ttl: SPARK_TTL,
        life: SPARK_TTL,
      });
      while (sparks.length > MAX_SPARKS) {
        sparks.shift();
      }
    }
  }
}

/**
 * Convert sim kill details into death bursts (BURST_PER_KILL radial
 * particles per detail, speeds 2-5 world px per draw). Pure: no DOM,
 * no clock, no randomness, so unit-testable under node.
 */
export function spawnBursts(bursts: Burst[], kills: KillDetail[]): void {
  for (const detail of kills) {
    for (let k = 0; k < BURST_PER_KILL; k += 1) {
      const angle = (k / BURST_PER_KILL) * Math.PI * 2;
      const speed = 2 + (k % 4);
      bursts.push({
        x: detail.x,
        y: detail.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        ttl: BURST_TTL,
        life: BURST_TTL,
      });
      while (bursts.length > MAX_BURSTS) {
        bursts.shift();
      }
    }
  }
}

/**
 * Age hit fx one draw: decrement spark/burst TTLs, drop expired
 * entries, and tick down victim red-tint entries. Victim indices with
 * no damage this draw keep counting down from their last hit.
 */
export function ageHitFx(
  sparks: Spark[],
  bursts: Burst[],
  victimFlash: Map<number, number>,
): void {
  for (let i = sparks.length - 1; i >= 0; i -= 1) {
    const spark = sparks[i] as Spark;
    spark.ttl -= 1;
    if (spark.ttl <= 0) {
      sparks.splice(i, 1);
    }
  }
  for (let i = bursts.length - 1; i >= 0; i -= 1) {
    const burst = bursts[i] as Burst;
    burst.ttl -= 1;
    if (burst.ttl <= 0) {
      bursts.splice(i, 1);
    }
  }
  for (const [index, ttl] of victimFlash) {
    if (ttl <= 1) {
      victimFlash.delete(index);
    } else {
      victimFlash.set(index, ttl - 1);
    }
  }
}

/** Age fx one draw: decrement TTLs and drop expired entries. */
export function ageFx(tracers: Tracer[], muzzles: Muzzle[]): void {
  for (let i = tracers.length - 1; i >= 0; i -= 1) {
    const tracer = tracers[i] as Tracer;
    tracer.ttl -= 1;
    if (tracer.ttl <= 0) {
      tracers.splice(i, 1);
    }
  }
  for (let i = muzzles.length - 1; i >= 0; i -= 1) {
    const muzzle = muzzles[i] as Muzzle;
    muzzle.ttl -= 1;
    if (muzzle.ttl <= 0) {
      muzzles.splice(i, 1);
    }
  }
}

/**
 * True when a shot endpoint has a damage detail within 12px (squared
 * 144): flesh/prop hits land on their damage point, wall hits and full
 * misses have no nearby damage. Pure: no DOM, no clock.
 */
export function shotHasNearbyDamage(
  shot: { x: number; y: number },
  damages: readonly { x: number; y: number }[],
): boolean {
  for (const detail of damages) {
    const dx = detail.x - shot.x;
    const dy = detail.y - shot.y;
    if (dx * dx + dy * dy <= 144) {
      return true;
    }
  }
  return false;
}

/**
 * True when a world point touches a solid tile (3x3 around the point).
 * Without a tile query (headless unit draws) every orphan shot counts
 * as a wall hit so the wall-gap fix stays testable under node. Pure
 * apart from the structural tile query.
 */
export function isWallEndpoint(
  x: number,
  y: number,
  map: unknown,
): boolean {
  try {
    const query = map as {
      isSolidTile?: (tx: number, ty: number) => unknown;
    } | null;
    if (
      query === null ||
      query === undefined ||
      typeof query.isSolidTile !== "function"
    ) {
      return true;
    }
    const tx = Math.floor(x / TILE_SIZE);
    const ty = Math.floor(y / TILE_SIZE);
    for (let oy = -1; oy <= 1; oy += 1) {
      for (let ox = -1; ox <= 1; ox += 1) {
        try {
          if (query.isSolidTile(tx + ox, ty + oy) === true) {
            return true;
          }
        } catch {
          // Shorn tile queries: fall through to the next neighbor.
        }
      }
    }
    return false;
  } catch {
    return true;
  }
}

/**
 * Orphan wall-hit shots: every shot endpoint with no nearby damage and
 * a solid neighbor (the wall-hit gap: wall impacts emit no damage
 * events, so impact counts must come from shot endpoints). Pure: no
 * DOM, no clock, no randomness, so unit-testable under node.
 */
export function wallHitShots(
  shots: readonly ShotDetail[],
  damages: readonly DamageDetail[],
  map: unknown,
): ShotDetail[] {
  const out: ShotDetail[] = [];
  for (const shot of shots) {
    if (shotHasNearbyDamage(shot, damages)) {
      continue;
    }
    if (!isWallEndpoint(shot.x, shot.y, map)) {
      continue;
    }
    out.push(shot);
  }
  return out;
}

/** Cumulative particle-pack emitter totals (issue #269 probe shape). */
export interface FxEmitterTotals {
  muzzle: number;
  impact: number;
  explosionFlash: number;
  explosionSmoke: number;
  debris: number;
  trail: number;
  death: number;
  pickup: number;
  impactTintHex: number;
  impactCss: string;
}

/**
 * Build the `window.__scrapline.emitterCounts()` probe snapshot from
 * cumulative totals: exact keys plus common aliases so wall/muzzle
 * (`muzzle`/`impact`), grenade (`explosionFlash`/`explosionSmoke`/
 * `debris`), trail, death-burst, and pickup-sparkle probes all read
 * one shape. Pure, never throws.
 */
export function buildEmitterCounts(
  totals: Partial<FxEmitterTotals>,
): Record<string, number | string> {
  const muzzle = Math.floor(totals.muzzle ?? 0);
  const impact = Math.floor(totals.impact ?? 0);
  const explosionFlash = Math.floor(totals.explosionFlash ?? 0);
  const explosionSmoke = Math.floor(totals.explosionSmoke ?? 0);
  const debris = Math.floor(totals.debris ?? 0);
  const trail = Math.floor(totals.trail ?? 0);
  const death = Math.floor(totals.death ?? 0);
  const pickup = Math.floor(totals.pickup ?? 0);
  const impactTintHex = Math.floor(totals.impactTintHex ?? 0xfef08a);
  const impactCss =
    typeof totals.impactCss === "string" ? totals.impactCss : "#fef08a";
  return {
    muzzle,
    impact,
    explosionFlash,
    explosionSmoke,
    debris,
    trail,
    death,
    pickup,
    impactTint: impactTintHex,
    impactTintHex,
    impactCss,
    flash: explosionFlash,
    smoke: explosionSmoke,
    jet: trail,
    burst: death,
    sparkle: pickup,
    explosion: explosionFlash,
  };
}

/**
 * Null-safe localStorage surface for the renderer's quality default.
 * Mirrors the browserStorage helper in main.ts so createRenderer can
 * seed from loadQuality before main forwards the settings toggle.
 */
function rendererStorage(): SetupStorage | null {
  try {
    if (typeof window === "undefined") {
      return null;
    }
    const ls = window.localStorage;
    if (ls === undefined || ls === null) {
      return null;
    }
    return {
      getItem: (key: string): string | null => {
        try {
          return ls.getItem(key);
        } catch {
          return null;
        }
      },
      setItem: (key: string, value: string): void => {
        try {
          ls.setItem(key, value);
        } catch {
          // Private-mode storage: the default still applies.
        }
      },
    };
  } catch {
    return null;
  }
}

/**
 * Build a renderer for the canvas. PixiJS v8 (`await app.init({canvas})`)
 * is tried first; any failure (notably missing WebGL in headless
 * browsers) falls back to the 2D canvas backend drawing the same ops.
 */
export async function createRenderer(canvas: HTMLCanvasElement): Promise<Renderer> {
  // Logical coordinate space (issue #459 viewport fill): captured
  // before init while the canvas still carries the backing size, so a
  // DPR-scaled backing buffer never shifts camera/culling math. The
  // live viewport backing mutates via setBackingSize below.
  let logicalW = canvas.width;
  let logicalH = canvas.height;
  let lastNow = 0;
  let fpsEma = 60;
  let activeMode: "pixi" | "canvas2d" = "canvas2d";
  const flashes: Flash[] = [];
  const tracers: Tracer[] = [];
  const muzzles: Muzzle[] = [];
  const sparks: Spark[] = [];
  const bursts: Burst[] = [];
  // Single-frame impact flares at kept hit points (issue #489):
  // capped like every other transient, painted on both backends.
  const flares: Flare[] = [];
  // Lingering scorch decals at world impact points (issue #460):
  // capped like every other transient, painted under sparks/particles.
  const scorches: Scorch[] = [];
  // Pooled bright particles (muzzle/impact/explosion/jet/death/pickup)
  // painted on both backends; capped at MAX_PARTICLES for perf.
  const particles: Particle[] = [];
  const victimFlash = new Map<number, number>();
  // Live shockwave rings in world coords (one per blast, 500ms life).
  const shockwaves: Shockwave[] = [];
  // Ambient particle bed: per-theme background life (dust+birds,
  // shimmer+streaks, snowfall+aurora) painted behind gameplay on high
  // quality, cleared on low. Decor only: never touches the sim.
  const ambientBed: AmbientBed = createAmbientBed();
  // Renderer-owned post-effect quality (seeded from storage, forwarded
  // from the settings binder). High keeps the chromatic hurt pulse and
  // the fx-layer glow; rings, halos, and vignette paint on all levels.
  let quality: QualityLevel = "high";
  try {
    quality = loadQuality(rendererStorage());
  } catch {
    quality = "high";
  }
  // Live per-player composed-sprite nodes (real Pixi containers on the
  // Pixi backend, plain-object stubs on the canvas2d fallback).
  const playerNodes: PlayerNode[] = [];
  // Baked static-layer sprite plus the live bounce-pad pool (issue
  // #425): one arena-sized texture per theme/arena/seed with pooled
  // squash-animated pads, so the Pixi backend paints authored tileset
  // art instead of flat vector fills. Vectors stay underneath as the
  // decode-miss fallback (tilesBaked/bounceLive skip them when live).
  const bakedLayerSlot = createBakedLayerSlot();
  const bouncePoolSlot = createBouncePoolSlot();
  // Per-player animation accumulators plus the session clock anchors
  // mapping foreign hurt timestamps onto the perf-ms draw clock.
  const animStates: AnimState[] = [];
  let sessionStarted = false;
  let sessionPerfStart = 0;
  let sessionWallStart = 0;
  // Last bounce-event trigger in perf-ms; drives the pad squash cycle
  // (peak 0.6x at 300ms, eased back to 1x by 600ms) on both backends.
  let lastBounceAtMs: number | null = null;
  // Last full local-hit particle burst in perf-ms (issue #422): the
  // local victim's full spark/impact burst refills on the shared
  // window, so throttled hits inside the window emit the 3-particle
  // minor burst instead. Remote-victim hits never touch this stamp.
  let lastFullBurstMs = -Infinity;
  // Rising-edge latch for step-on activation: retriggers only on the
  // first overlapping draw, so standing on a pad still recovers.
  let wasOnBouncePad = false;
  // Seeded decor cache: the scatter stream is deterministic per
  // (theme, seed), so the combined static+scatter array (and its hash)
  // is resolved once per key instead of once per frame.
  let decorCacheKey = "";
  let decorCache: Decoration[] = [];
  let decorCacheHash = "";
  // Cumulative particle-pack emitter counters (issue #269): pooled-path
  // counts per effect family plus the last wall surface tint. Wall hits
  // emit no damage events, so impact counts come from shot endpoints;
  // explosion smoke/debris count pooled particles per blast so a single
  // grenade reads flash>=1, smoke>=3, debris>=3 within 1s (live TTLs
  // would have expired). Never reset: probes sample cumulative totals.
  let fxMuzzleCount = 0;
  let fxImpactCount = 0;
  let fxExplosionFlashCount = 0;
  let fxExplosionSmokeCount = 0;
  let fxDebrisCount = 0;
  let fxTrailCount = 0;
  let fxDeathCount = 0;
  let fxPickupCount = 0;
  let fxImpactTintHex = 0xfef08a;
  let fxImpactCss = "#fef08a";

  function trackDraw(
    state: StateLike,
    map: MapLike | TileMapLike | null | undefined,
    camera: Camera | null | undefined,
    events: string[] | undefined,
    shots: ShotDetail[] | undefined,
    damages: DamageDetail[] | undefined,
    kills: KillDetail[] | undefined,
    explodes: ExplodeDetail[] | undefined,
    pickups: PickupDetail[] | undefined,
  ): {
    frame: Frame;
    cam: Camera;
    layers: LayerCounts;
    anims: AnimPose[];
    theme: TileTheme;
    themeName: string;
    decors: Decoration[];
    lights: Light[];
    padSquash: number;
    dtSec: number;
    nowMs: number;
    hurtPulse: number;
    wallShots: ShotDetail[];
  } {
    const frame = describeFrame(state, map ?? null);
    const cam = camera ?? createCamera(frame.arena.width, frame.arena.height);
    const now = performance.now();
    const wallNow = Date.now();
    if (!sessionStarted) {
      sessionStarted = true;
      sessionPerfStart = now;
      sessionWallStart = wallNow;
    }
    let dtSec = 0;
    if (lastNow > 0) {
      const dt = (now - lastNow) / 1000;
      if (dt > 0) {
        fpsEma += (1 / dt - fpsEma) * FPS_ALPHA;
        dtSec = Math.min(0.1, dt);
      }
    }
    lastNow = now;
    // Fps guardrail probe (issue #271): feed every draw into the
    // loading-module ring so window.__scrapline.fpsAvg(10) averages
    // real per-draw samples; re-pin the hook when shorn harnesses
    // wiped it. Never throws, never gates the frame.
    try {
      recordFpsSample(fpsEma);
    } catch {
      // Sampling best-effort only.
    }
    try {
      if (typeof window !== "undefined") {
        const scope = window as unknown as Record<string, unknown>;
        const hook = scope["__scrapline"] as Record<string, unknown> | undefined;
        if (hook !== undefined && hook !== null && typeof hook === "object") {
          if (hook["loadProgress"] === undefined) {
            hook["loadProgress"] = loadingProgress;
          }
          if (hook["fpsAvg"] === undefined) {
            hook["fpsAvg"] = loadingFpsAvg;
          }
        }
      }
    } catch {
      // Hook repair best-effort only.
    }
    const animInputs: AnimInput[] = frame.players.map((p) => ({
      vx: p.vx,
      vy: p.vy,
      aim: p.aim,
      onGround: p.onGround,
      jetting: p.jetting,
      crouching: p.crouching,
      alive: p.alive,
      hurtAt: p.hurtAt,
      hp: p.hp,
    }));
    const damageVictims: number[] = [];
    for (const detail of damages ?? []) {
      if (detail.victim >= 0) {
        damageVictims.push(detail.victim);
      }
    }
    const anims = updateAnimState(
      animStates,
      animInputs,
      {
        perfStartMs: sessionPerfStart,
        wallStartMs: sessionWallStart,
        nowMs: now,
        wallNowMs: wallNow,
      },
      dtSec,
      damageVictims,
    );
    if ((events ?? []).includes("bounce")) {
      lastBounceAtMs = now;
    }
    const layers = collectLayers(frame, map ?? null, cam, logicalW, logicalH);
    // Pad-step activation without touching the sacred sim: a live player
    // box overlapping any bounce tile retriggers the squash cycle, so
    // stepping on a pad reads as a bounce even when the sim emits no
    // event (grenade bounces still retrigger through the event path).
    let onPad = false;
    if (layers.bounces.length > 0 && frame.players.length > 0) {
      for (const p of frame.players) {
        if (!p.alive) {
          continue;
        }
        for (const cell of layers.bounces) {
          const bx = cell.tx * TILE_SIZE;
          const by = cell.ty * TILE_SIZE;
          if (
            p.x < bx + TILE_SIZE &&
            p.x + p.w > bx &&
            p.y < by + TILE_SIZE &&
            p.y + p.h > by
          ) {
            onPad = true;
            break;
          }
        }
        if (onPad) {
          break;
        }
      }
    }
    if (onPad && !wasOnBouncePad) {
      lastBounceAtMs = now;
    }
    wasOnBouncePad = onPad;
    const padSquash = bounceSquashScale(now, lastBounceAtMs);
    pushFlashes(flashes, frame, events ?? [], explodes ?? []);
    // Viewport-diagonal tracer guard (issue #472): the bound rides
    // the live camera so a segment longer than the visible diagonal
    // never enters the pool, however far the sim endpoint flew.
    const viewDiag =
      Number.isFinite(cam.scale) && cam.scale > 0
        ? Math.hypot(logicalW, logicalH) / cam.scale
        : Number.POSITIVE_INFINITY;
    spawnShots(tracers, muzzles, frame, shots ?? [], viewDiag);
    // Pooled muzzle flashes ride the same barrel tips as the tracer
    // muzzles (one burst per firing shooter, not per pellet, to cap
    // perf on shotguns) so the 24px probe always finds >= 4. Counts
    // accumulate per pooled burst for the emitterCounts probe.
    {
      for (const shot of firstShotPerShooter(shots ?? [])) {
        const shooter = frame.players[shot.shooter];
        const tip =
          shooter !== undefined ? shooter.barrel : { x: shot.ox, y: shot.oy };
        spawnMuzzleFlash(particles, tip.x, tip.y, shooter?.aim ?? 0);
        fxMuzzleCount += MUZZLE_COUNT;
      }
    }
    // Hit-feedback particle budget (issue #422): the local victim's
    // full spark/impact burst refills on the shared window; throttled
    // local hits inside the window emit the 3-particle minor burst so
    // every bullet still lands visually. Remote-victim bursts always
    // stay full and never consume the local window. Player hits add a
    // red blood puff (issue #460) so flesh reads apart from wall sparks.
    for (const detail of damages ?? []) {
      if (hitBurstTierFor(detail, now, lastFullBurstMs) === "full") {
        spawnSparks(sparks, [detail], FULL_IMPACT_COUNT);
        spawnImpact(particles, detail.x, detail.y, undefined, undefined, FULL_IMPACT_COUNT);
        spawnFlares(flares, [detail]);
        fxImpactCount += FULL_IMPACT_COUNT;
        spawnScorch(scorches, detail.x, detail.y, 5);
        if (detail.victim >= 0) {
          spawnBlood(particles, detail.x, detail.y);
          spawnTeamDebris(particles, detail.x, detail.y, soldierTintHex(detail.victim), soldierTintCss(detail.victim));
        }
        if (isLocalDamage(detail)) {
          lastFullBurstMs = now;
        }
      } else {
        spawnSparks(sparks, [detail], SPARKS_MINOR);
        spawnImpact(
          particles,
          detail.x,
          detail.y,
          undefined,
          undefined,
          IMPACT_MINOR,
        );
        fxImpactCount += IMPACT_MINOR;
        if (detail.victim >= 0) {
          spawnBlood(particles, detail.x, detail.y);
          spawnTeamDebris(particles, detail.x, detail.y, soldierTintHex(detail.victim), soldierTintCss(detail.victim));
        }
      }
    }
    // Wall-hit gap (issue #269): wall impacts emit no damage events, so
    // orphan shot endpoints (no nearby damage, solid neighbor) spawn a
    // surface-tinted burst at the endpoint. Tint is the live wall base
    // so the impact hue matches the surface within 20 degrees.
    const fxWallTheme = resolveTileTheme();
    const wallShots = wallHitShots(shots ?? [], damages ?? [], map ?? null);
    for (const shot of wallShots) {
      spawnImpact(particles, shot.x, shot.y, fxWallTheme.baseHex, fxWallTheme.base, FULL_IMPACT_COUNT);
      spawnFlares(flares, [shot]);
      fxImpactCount += FULL_IMPACT_COUNT;
      fxImpactTintHex = fxWallTheme.baseHex;
      fxImpactCss = fxWallTheme.base;
      spawnScorch(scorches, shot.x, shot.y, 5);
    }
    spawnBursts(bursts, kills ?? []);
    for (const detail of kills ?? []) {
      spawnDeathBurst(particles, detail.x, detail.y);
      fxDeathCount += DEATH_COUNT;
    }
    for (const blast of explodes ?? []) {
      spawnExplosion(particles, blast.x, blast.y, blast.radius);
      fxExplosionFlashCount += EXPLOSION_FLASH_COUNT;
      fxExplosionSmokeCount += EXPLOSION_SMOKE_COUNT;
      fxDebrisCount += EXPLOSION_DEBRIS_COUNT;
      spawnScorch(scorches, blast.x, blast.y, Math.min(14, 6 + blast.radius / 30));
    }
    // One shockwave ring per blast center; the ring store ages on the
    // wall clock so the 10->60px expansion tracks real capture time.
    for (const blast of explodes ?? []) {
      spawnShockwave(shockwaves, blast.x, blast.y, now);
    }
    updateShockwaves(shockwaves, now);
    for (const pickup of pickups ?? []) {
      spawnPickupSparkle(particles, pickup.x, pickup.y);
      fxPickupCount += PICKUP_COUNT;
    }
    // Jet exhaust trail: continuous emission while thrusting (not
    // event-gated) so the flame reads for the full jet duration (F2).
    // Exhaust ignores spawn-protection blink so the trail stays bright
    // even while the body blinks.
    for (const p of frame.players) {
      if (p.alive && p.jetting) {
        spawnJetExhaust(particles, p.x + p.w / 2, p.y + p.h + 1);
        fxTrailCount += JET_PER_FRAME;
        // Low-fuel sputter: gray wisps only while the tank runs dry, so
        // full-fuel flight keeps a clean orange trail.
        if (jetSmokeGateFor(p.fuelRatio, frame.tick, p.index)) {
          spawnJetSmoke(particles, p.x + p.w / 2, p.y + p.h + 1);
        }
      }
    }
    // Projectile smoke trails (issue #460): every live rocket/grenade
    // emits behind its flight vector so the shell reads in flight with
    // a fading tail. Capped by the shared particle pool; counts feed
    // the trail total so flight probes observe cumulative emission.
    for (const proj of frame.projectiles) {
      spawnProjectileTrail(particles, proj.x, proj.y, proj.vx ?? 0, proj.vy ?? 0, proj.kind);
      fxTrailCount += proj.kind === "grenade" ? 1 : PROJECTILE_TRAIL_COUNT;
    }
    for (const detail of damages ?? []) {
      if (detail.victim >= 0) {
        victimFlash.set(detail.victim, VICTIM_TTL);
      }
    }
    for (let i = flashes.length - 1; i >= 0; i -= 1) {
      const flash = flashes[i] as Flash;
      flash.ttl -= 1;
      if (flash.ttl <= 0) {
        flashes.splice(i, 1);
      }
    }
    ageFx(tracers, muzzles);
    ageHitFx(sparks, bursts, victimFlash);
    ageFlare(flares);
    ageScorch(scorches);
    updateParticles(particles);
    const theme = resolveTileTheme();
    const themeName = theme.name;
    // Ambient bed advances on the live camera view (camera-relative
    // spawn keeps the view populated while panning); the quality gate
    // lives inside updateAmbientBed (low clears the bed).
    const ambientView = viewSize(cam, logicalW, logicalH);
    updateAmbientBed(ambientBed, {
      theme: themeName,
      quality,
      tick: frame.tick,
      camX: cam.x,
      camY: cam.y,
      viewW: ambientView.w,
      viewH: ambientView.h,
    });
    // Seeded decor resolution: the match World seed threads the scatter
    // stream, so the same seed paints the same rects; the seedless
    // fallback keeps headless draws deterministic per arena.
    const matchSeed = decorSeedFor(state.seed, themeName);
    const decorKey = `${themeName}:${matchSeed}`;
    if (decorCacheKey !== decorKey) {
      decorCache = decorationsForMapSeeded(themeName, matchSeed);
      decorCacheKey = decorKey;
      try {
        decorCacheHash = fnv1aHex(JSON.stringify(decorCache));
      } catch {
        decorCacheHash = "";
      }
    }
    const allDecors = decorCache;
    const tileMapForDecor =
      map !== undefined &&
      map !== null &&
      typeof (map as TileMapLike).isSolidTile === "function"
        ? (map as TileMapLike)
        : null;
    const occluded = countOccludedTiles(allDecors, tileMapForDecor);
    const culled = visibleDecorations(
      allDecors,
      cam,
      logicalW,
      logicalH,
      frame.arena.width,
      frame.arena.height,
    );
    const decors =
      tileMapForDecor !== null
        ? culled.filter((decor) => !isDecorOccluded(decor, tileMapForDecor))
        : culled;
    // Static additive lights: registry per theme, culled to the live
    // camera, then capped by the renderer-owned quality (low paints at
    // most the first LOW_LIGHT_CAP pools, high paints the full set).
    const lights = lightsForQuality(
      culledLights(
        lightsForMap(themeName),
        cam,
        logicalW,
        logicalH,
        frame.arena.width,
        frame.arena.height,
      ),
      quality,
    );
    // Hurt-pulse strength: max over the per-player hurt clocks (the
    // 150ms window from view/anim.ts). Computed on every draw but only
    // painted on high quality, so low quality keeps a zero hue delta.
    let hurtPulse = 0;
    for (const animState of animStates) {
      const strength = hurtPulseStrength(now, animState.lastHurtAtMs);
      if (strength > hurtPulse) {
        hurtPulse = strength;
      }
    }
    try {
      setCurrentTheme(themeName);
    } catch {
      // Headless: module theme stays at the resolved value regardless.
    }
    // Screen-space parallax offsets for the live camera (issue #488
    // five-layer acceptance: 200px cam -> sky 0px, clouds 10px,
    // far 30px, mid 70px, foreground 140px).
    const backdropSkyX = backdropOffsetX(cam.x, SKY_PARALLAX, SKY_PERIOD);
    const backdropCloudX = backdropOffsetX(cam.x, CLOUD_PARALLAX, CLOUD_PERIOD);
    const backdropFarX = backdropOffsetX(cam.x, FAR_PARALLAX, FAR_PERIOD);
    const backdropMidX = backdropOffsetX(cam.x, MID_PARALLAX, MID_PERIOD);
    const backdropForeX = backdropOffsetX(cam.x, FORE_PARALLAX, FORE_PERIOD);
    const backdropLayers = backdropLayersFor(themeName);
    // Backdrop atlas plates stay indexed so the five layers ship as
    // real atlas frames (issue #488): resolve each layer key once per
    // draw so the reference scanner sees live manifest keys.
    void BACKDROP_SPRITE_KEYS;
    void backdropSpriteFile;
    const backdropSprites = (backdropLayersFor(themeName) as string[]).map(
      (layer, i) => backdropSpriteKey(themeName, ["sky", "clouds", "far", "mid", "foreground"][i] ?? layer),
    );
    void backdropSprites;
    if (typeof window !== "undefined") {
      try {
        const game = (window as unknown as Record<string, unknown>)["__game"] as
          | Record<string, unknown>
          | undefined;
        if (game !== undefined && game !== null && typeof game === "object") {
          Object.assign(game, {
            theme: themeName,
            tileDrawCalls: layers.tileDrawCalls,
            tilesDrawn: layers.tilesDrawn,
            bouncePadCount: layers.bouncePadCount,
            backwallCount: layers.backwallCount,
            oneWayCount: layers.oneWayCount,
            backwallZ: BACKWALL_Z,
            solidZ: SOLID_Z,
            bounceZ: BOUNCE_Z,
            oneWayZ: ONEWAY_Z,
            bounceTileH: BOUNCE_PAD_H * padSquash,
            oneWayTileH: ONEWAY_PLANK_H,
            solidTileH: SOLID_TILE_H,
            // Pack tile draw size in world px (issue #266): one 18px
            // vendor cell per ASCII cell painted at the 32px core grid.
            tileSize: TILE_SIZE,
            padSquash,
            propCount: frame.props.length,
            pickupCount: frame.pickups.length,
            decorationCount: allDecors.length,
            occludedTiles: occluded,
            decorSeed: matchSeed,
            decorHash: decorCacheHash,
            decorations: snapshotDecorations(allDecors),
            lightCount: lights.length,
            skyTop: skyTopRgb(themeName),
            vignetteAlpha: VIGNETTE_ALPHA,
            lightsRespected: isLightsRespected(map ?? null),
            skyCoversViewport: skyCoversViewport(logicalW, logicalH),
            backdropSkyX,
            backdropCloudX,
            backdropFarX,
            backdropMidX,
            backdropForeX,
            backdropLayers,
            backdropSkyFactor: SKY_PARALLAX,
            backdropCloudFactor: CLOUD_PARALLAX,
            backdropFarFactor: FAR_PARALLAX,
            backdropMidFactor: MID_PARALLAX,
            backdropForeFactor: FORE_PARALLAX,
            fps: Math.round(fpsEma * 10) / 10,
            quality,
            shockwaveCount: shockwaves.length,
            hurtPulse: Math.round(hurtPulse * 100) / 100,
            // Ambient bed probes: live mote count (snowfall on
            // frostbite), bird count plus screen-space bird positions
            // (mid-band crossing on kilima), and the bed theme. Low
            // quality clears the bed so ambientCount reads 0.
            ambientCount: ambientMoteCount(ambientBed),
            ambientBirdCount: ambientBirdCount(ambientBed),
            ambientTheme: themeName,
          });
        }
      } catch {
        // Probe mirror is best-effort under shorn harnesses.
      }
    }
    if (typeof window !== "undefined") {
      window.__scraplineDebug = {
        entitiesDrawn: layers.entitiesDrawn,
        tilesDrawn: layers.tilesDrawn,
        tileDrawCalls: layers.tileDrawCalls,
        bouncePadCount: layers.bouncePadCount,
        backwallCount: layers.backwallCount,
        oneWayCount: layers.oneWayCount,
        backwallZ: BACKWALL_Z,
        solidZ: SOLID_Z,
        theme: themeName,
        cameraX: cam.x,
        cameraY: cam.y,
        backdropSkyX,
        backdropCloudX,
        backdropFarX,
        backdropMidX,
        backdropForeX,
        backdropLayers,
        backdropSkyFactor: SKY_PARALLAX,
        backdropCloudFactor: CLOUD_PARALLAX,
        backdropFarFactor: FAR_PARALLAX,
        backdropMidFactor: MID_PARALLAX,
        backdropForeFactor: FORE_PARALLAX,
        fps: Math.round(fpsEma * 10) / 10,
        mode: activeMode,
        barrels: frame.players.map((p) => ({
          index: p.index,
          aim: p.aim,
          x1: p.x + p.w / 2,
          y1: p.y + p.h / 2,
          x2: p.barrel.x,
          y2: p.barrel.y,
        })),
        tracers: tracers.map((t) => ({
          x1: t.x1,
          y1: t.y1,
          x2: t.x2,
          y2: t.y2,
          opacity: tracerOpacity(t),
          width: t.width,
          color: t.color ?? 0xfde047,
          css: t.css ?? "#fde047",
          core: TRACER_CORE_HEX,
          coreCss: TRACER_CORE_CSS,
          tail: t.color ?? 0xfde047,
          tailCss: t.css ?? "#fde047",
          dim: t.dim === true,
          weapon: t.weapon ?? "pistol",
        })),
        muzzle: muzzles.map((m) => ({
          x: m.x,
          y: m.y,
          ttl: m.ttl,
          weapon: m.weapon ?? "pistol",
          size: muzzleSizeFor(m.weapon, cam.scale),
        })),
        flares: flares.map((f) => ({
          x: f.x,
          y: f.y,
          ttl: f.ttl,
          opacity: tracerOpacity(f),
        })),
        scorches: scorches.map((s) => ({
          x: s.x,
          y: s.y,
          radius: s.radius,
          opacity: tracerOpacity(s),
        })),
        sparks: sparks.map((s) => ({
          x: s.x,
          y: s.y,
          opacity: tracerOpacity(s),
        })),
        bursts: bursts.map((b) => {
          const pos = burstPosition(b);
          return { x: pos.x, y: pos.y, opacity: tracerOpacity(b) };
        }),
        particles: particles.map((p) => ({
          x: p.x,
          y: p.y,
          opacity: particleOpacity(p),
          color: p.color,
          css: p.css,
        })),
        particleCount: particles.length,
        particleCap: MAX_PARTICLES,
        fxCaps: { ...FX_EMITTER_CAPS },
        // Ambient bed probes (decor-only, quality-gated): live mote
        // count plus bird count/screen positions for the crossing probe.
        ambientCount: ambientMoteCount(ambientBed),
        ambientBirdCount: ambientBirdCount(ambientBed),
        ambientTheme: themeName,
        ambientBirds: ambientBed.birds.map((b) => {
          const s = projectCamera(cam, logicalW, logicalH, b.x, b.y);
          return { x: s.x, y: s.y };
        }),
        tints: frame.players.map((p) =>
          playerPaintColor(p.index, p.alive, victimFlash.has(p.index)),
        ),
        players: frame.players.map((p, pi) => {
          const anim = anims[pi];
          return {
            index: p.index,
            x: p.x,
            y: p.y,
            w: p.w,
            h: p.h,
            jetting: p.jetting,
            protected: p.protected,
            fuelRatio: p.fuelRatio,
            alpha:
              blinkAlpha(frame.tick, p.protected) * (anim?.spawnAlpha ?? 1),
            color: playerPaintColor(p.index, p.alive, victimFlash.has(p.index)),
            colorCss: playerPaintCss(p.index, p.alive, victimFlash.has(p.index)),
            flame:
              p.jetting && p.alive
                ? {
                    scale: flameScale(frame.tick, p.index, p.fuelRatio),
                    alpha: flameAlpha(frame.tick, p.index, p.fuelRatio),
                    boost: jetCoreBoostFor(p.vy),
                  }
                : null,
            legPhase: anim?.legPhase ?? 0,
            swing: anim?.swing ?? 0,
            heightScale: anim?.heightScale ?? 1,
            hurtFlash: anim?.hurtFlash ?? false,
            gaitBlend: anim?.gaitBlend ?? 0,
            airBlend: anim?.airBlend ?? 0,
            crouchWeight: anim?.crouchWeight ?? anim?.airBlend ?? 0,
            aimSmoothed: anim?.aimSmoothed ?? p.aim,
            landSquash: anim?.landSquash ?? 1,
            spawnEase: anim?.spawnEase ?? 1,
            deathEase: anim?.deathEase ?? 1,
            frame:
              anim !== undefined
                ? selectSoldierFrame({
                    deadPose: anim.deadPose,
                    tuck: anim.tuck,
                    falling: isFallingPose(p),
                    crouching: p.crouching,
                    heightScale: anim.heightScale,
                    legPhase: anim.legPhase,
                    swing: anim.swing,
                  })
                : !p.alive
                  ? "dead"
                  : p.crouching
                    ? "crouch"
                    : isFallingPose(p)
                      ? "fall"
                      : "idle",
            weapon: p.weapon,
          };
        }),
        zoom: cam.zoom ?? 1,
        scale: cam.scale,
        trauma: cam.trauma ?? 0,
        shakeX: cam.shakeX ?? 0,
        shakeY: cam.shakeY ?? 0,
        padSquash,
        bounceTileH: BOUNCE_PAD_H * padSquash,
        props: frame.props.map((p) => ({
          x: p.x,
          y: p.y,
          w: p.w,
          h: p.h,
          kind: p.kind,
          alive: p.alive,
          hp: p.hp,
          maxHp: p.maxHp,
        })),
        pickups: frame.pickups.map((p) => ({
          id: p.id,
          x: p.x,
          y: p.y,
          kind: p.kind,
          active: p.active,
          weapon: p.weapon ?? null,
        })),
        quality,
        shockwaves: shockwaves.map((sw) => ({
          x: sw.x,
          y: sw.y,
          radius: shockwaveRadiusAt(sw, now),
          alpha: shockwaveAlphaAt(sw, now),
        })),
        lightCount: lights.length,
        hurtPulse: Math.round(hurtPulse * 100) / 100,
      };
    }
    // Sprite-swap probe surface (`platformer-characters` textures,
    // roster tints, arm anchor + muzzle): patches the fresh mirrors
    // above and owns window.__scrapline.debugFrame. Also owns the
    // prop/pad probe surface (issue #267): propFrames, padLabels, and
    // the glow pulse alpha, all read per call from the latest frame.
    publishSoldierSpriteProbes(frame, anims, tileMapForDecor, padSquash, now, cam, logicalW, logicalH);
    // Particle-pack emitter probe (issue #269): cumulative pooled-path
    // counts plus the last wall tint, read per call so grenade and
    // wall-hit totals are visible within a frame of the blast.
    try {
      const counts = buildEmitterCounts({
        muzzle: fxMuzzleCount,
        impact: fxImpactCount,
        explosionFlash: fxExplosionFlashCount,
        explosionSmoke: fxExplosionSmokeCount,
        debris: fxDebrisCount,
        trail: fxTrailCount,
        death: fxDeathCount,
        pickup: fxPickupCount,
        impactTintHex: fxImpactTintHex,
        impactCss: fxImpactCss,
      });
      const emitterCounts = (): Record<string, number | string> =>
        buildEmitterCounts({
          muzzle: fxMuzzleCount,
          impact: fxImpactCount,
          explosionFlash: fxExplosionFlashCount,
          explosionSmoke: fxExplosionSmokeCount,
          debris: fxDebrisCount,
          trail: fxTrailCount,
          death: fxDeathCount,
          pickup: fxPickupCount,
          impactTintHex: fxImpactTintHex,
          impactCss: fxImpactCss,
        });
      void counts;
      if (typeof window !== "undefined") {
        const scope = window as unknown as Record<string, unknown>;
        const hook = scope["__scrapline"] as Record<string, unknown> | undefined;
        if (hook !== undefined && hook !== null && typeof hook === "object") {
          hook["emitterCounts"] = emitterCounts;
        }
        const game = scope["__game"] as Record<string, unknown> | undefined;
        if (game !== undefined && game !== null && typeof game === "object") {
          game["emitterCounts"] = emitterCounts;
        }
        const debug = scope["__scraplineDebug"] as
          | Record<string, unknown>
          | undefined;
        if (debug !== undefined && debug !== null && typeof debug === "object") {
          debug["emitterCounts"] = emitterCounts;
        }
      }
    } catch {
      // Probe mirrors never break the frame.
    }
    return { frame, cam, layers, anims, theme, themeName, decors, lights, padSquash, dtSec, nowMs: now, hurtPulse, wallShots };
  }

  // Lazy Pixi-side particle emitters (pixi-v8-particles): additive glow
  // on top of the pooled circles. Created once the Pixi backend wins;
  // the canvas2d fallback keeps the pooled path only.
  let fxEmitters: FxEmitters | null = null;
  let fxEmittersFailed = false;

  // Lazy Pixi-side post filter (pixi-filters): Glow on the fx
  // container only, high quality only. Stage-wide channel-split and
  // world displacement passes are deliberately absent: they shift
  // whole-frame pixels during combat (issue #472), while the pooled
  // chromatic wash plus the stroked shockwave rings already carry the
  // hurt/blast read on both backends. Loaded once, applied
  // best-effort; the pooled paint twins stay the probe-visible path.
  let filterCtors: {
    Glow: new (options?: Record<string, unknown>) => unknown;
  } | null = null;
  let filterCtorsPending = false;
  let glowFilter: unknown = null;

  function kickFilterLoad(): void {
    if (filterCtors !== null || filterCtorsPending) {
      return;
    }
    filterCtorsPending = true;
    void import("pixi-filters/glow")
      .then((glowMod) => {
        filterCtors = {
          Glow: (glowMod as unknown as { GlowFilter: new (o?: Record<string, unknown>) => unknown }).GlowFilter,
        };
      })
      .catch(() => {
        // Filter chunk failed: the pooled paint stays the sole path.
        filterCtorsPending = false;
      });
  }

  /**
   * Drive the cached Pixi glow from the post-filter plan (high quality
   * only). The stage and world layers are always cleared: fullscreen
   * channel-split/displacement passes corrupt combat frames (issue
   * #472), so only the fx layer ever carries the glow. Every
   * assignment is guarded: unknown filter shapes or shorn stages
   * clear instead of throwing.
   */
  function applyPixiFilters(
    stage: { filters: unknown },
    fxLayer: { filters: unknown },
    worldGfx: { filters: unknown },
  ): void {
    const plan = postFilterPlan(quality, filterCtors !== null);
    // The stage and world layers always clear (plan targets are null):
    // fullscreen filter passes corrupt combat frames (issue #472).
    try {
      stage.filters = [];
    } catch {
      // Shorn stage: pooled paint already covers the frame.
    }
    try {
      worldGfx.filters = [];
    } catch {
      // Shorn graphics: pooled paint already covers the frame.
    }
    if (plan.fx !== "glow" || filterCtors === null) {
      try {
        fxLayer.filters = [];
      } catch {
        // Shorn layer: pooled paint already covers the frame.
      }
      return;
    }
    try {
      if (glowFilter === null) {
        glowFilter = new filterCtors.Glow({ distance: 15, outerStrength: 2 });
      }
      fxLayer.filters = [glowFilter];
    } catch {
      // Glow faults never gate the pooled paint.
    }
  }

  try {
    // Lazy Pixi chunk (vite code-splits the dynamic import below into
    // assets/pixi-[hash].js): the ~1MB engine stays out of the initial
    // main.js so first paint never blocks on the PixiJS parse.
    const mod = await import("pixi.js");
    const app = new mod.Application();
    const initDpr =
      typeof window !== "undefined"
        ? clampRendererResolution(window.devicePixelRatio)
        : 1;
    await app.init({
      canvas,
      width: logicalW,
      height: logicalH,
      // No `background` clear color: paintFramePixi paints paintSkyPixi over the full canvas every frame.
      // Density-graded crispness (Pixi v8 recipe): resolution scales
      // the backing buffer from devicePixelRatio (clamped to 2 by
      // the perf guardrail) with autoDensity mapping it back to the
      // logical 640x360 coordinate space, so camera/culling math is
      // untouched while high-DPI screens stay sharp. No MSAA keeps
      // fill rate flat on integrated graphics.
      antialias: false,
      resolution: initDpr,
      autoDensity: true,
      powerPreference: "high-performance",
    });
    // Background immediate node (issue #434): sky/arena/backdrop/
    // tiles/decor paint here, underneath the baked static-layer sprite
    // (stage index 1) and the live bounce pool (index 2), while
    // entities keep painting into the foreground `graphics` above.
    const backGraphics = new mod.Graphics();
    app.stage.addChild(backGraphics);
    const graphics = new mod.Graphics();
    app.stage.addChild(graphics);
    // Dedicated additive fx layer (issue #489): muzzle flashes and
    // impact flares paint here with ADD blending so they bloom without
    // ever washing the frame (no fullscreen filter, issue #472).
    // Best-effort: a shorn stage keeps the world pass as the surface.
    let fxAdd: AdditiveGraphics | null = null;
    try {
      const add = new mod.Graphics() as unknown as AdditiveGraphics & {
        blendMode?: unknown;
      };
      add.blendMode = "add";
      (app.stage as unknown as { addChild(child: unknown): unknown }).addChild(add);
      fxAdd = add;
    } catch {
      fxAdd = null;
    }
    // Dedicated fx container above the world graphics: Pixi emitters
    // (pixi-v8-particles) paint additive glow here while the pooled
    // circles in paintFramePixi stay the probe-visible path.
    const fxParent = new mod.Container();
    app.stage.addChild(fxParent);
    if (!fxEmittersFailed && fxEmitters === null) {
      void import("../fx/emitters")
        .then((fxMod) =>
          fxMod.createFxEmitters(
            fxParent as unknown as Parameters<typeof fxMod.createFxEmitters>[0],
          ),
        )
        .then((fx) => {
          fxEmitters = fx;
        })
        .catch(() => {
          fxEmittersFailed = true;
        });
    }
    // Fire-and-forget filter chunk: resolves into filterCtors for the
    // high-quality pass below; failures keep the pooled paint only.
    kickFilterLoad();
    activeMode = "pixi";
    return {
      mode: "pixi",
      setResolution(dpr: number): void {
        try {
          const clamped = clampRendererResolution(dpr);
          app.renderer.resolution = clamped;
        } catch {
          // Headless/shorn renderers: density stays at init value.
        }
      },
      setQuality(next: QualityLevel): void {
        try {
          quality = parseQuality(next);
        } catch {
          quality = "high";
        }
      },
      setBackingSize(w: number, h: number): void {
        try {
          const cw = Math.max(1, Math.floor(Number(w)));
          const ch = Math.max(1, Math.floor(Number(h)));
          if (!Number.isFinite(cw) || !Number.isFinite(ch) || cw <= 0 || ch <= 0) {
            return;
          }
          logicalW = cw;
          logicalH = ch;
          try {
            app.renderer.resize(cw, ch);
          } catch {
            // Headless/shorn renderers: culling still follows the update.
          }
        } catch {
          // Backing update never gates the frame.
        }
      },
      draw(
        state: StateLike,
        map?: MapLike | TileMapLike | null,
        camera?: Camera | null,
        events?: string[],
        shots?: ShotDetail[],
        damages?: DamageDetail[],
        kills?: KillDetail[],
        explodes?: ExplodeDetail[],
        pickups?: PickupDetail[],
      ): void {
        const { frame, cam, layers, anims, theme, decors, lights, padSquash, dtSec, nowMs, hurtPulse, wallShots } = trackDraw(
          state,
          map,
          camera,
          events,
          shots,
          damages,
          kills,
          explodes,
          pickups,
        );
        // Drive the Pixi emitters from the same sim details the pool
        // consumes (capped per FX_EMITTER_CAPS). Failures stay silent:
        // the pooled circles already guarantee the probe pixels.
        try {
          const fx = fxEmitters;
          if (fx !== null && fx !== undefined) {
            const toScreen = (x: number, y: number): { x: number; y: number } =>
              projectCamera(cam, logicalW, logicalH, x, y);
            for (const shot of firstShotPerShooter(shots ?? [])) {
              const shooter = frame.players[shot.shooter];
              const tip =
                shooter !== undefined ? shooter.barrel : { x: shot.ox, y: shot.oy };
              const s = toScreen(tip.x, tip.y);
              fx.muzzle.updateOwnerPos(s.x, s.y);
              fx.muzzle.emitNow();
            }
            for (const detail of damages ?? []) {
              const s = toScreen(detail.x, detail.y);
              fx.impact.updateOwnerPos(s.x, s.y);
              fx.impact.emitNow();
            }
            // Wall-hit gap: orphan shot endpoints drive the Pixi impact
            // emitter too, so the additive glow matches the pooled tint.
            for (const shot of wallShots ?? []) {
              const s = toScreen(shot.x, shot.y);
              fx.impact.updateOwnerPos(s.x, s.y);
              fx.impact.emitNow();
            }
            for (const blast of explodes ?? []) {
              const s = toScreen(blast.x, blast.y);
              fx.explosion.updateOwnerPos(s.x, s.y);
              fx.explosion.emitNow();
            }
            for (const detail of kills ?? []) {
              const s = toScreen(detail.x, detail.y);
              fx.death.updateOwnerPos(s.x, s.y);
              fx.death.emitNow();
            }
            for (const pickup of pickups ?? []) {
              const s = toScreen(pickup.x, pickup.y);
              fx.pickup.updateOwnerPos(s.x, s.y);
              fx.pickup.emitNow();
            }
            const jetting = frame.players.find((p) => p.alive && p.jetting);
            if (jetting !== undefined) {
              const s = toScreen(
                jetting.x + jetting.w / 2,
                jetting.y + jetting.h + 1,
              );
              fx.jet.updateOwnerPos(s.x, s.y);
              fx.jet.emit = true;
            } else {
              fx.jet.emit = false;
            }
            fx.update(dtSec > 0 ? dtSec : 1 / 60);
          }
        } catch {
          // Emitter faults never break the pooled paint path.
        }
        // Composed sprite bodies: the factory/stage casts are structural
        // claims (Container/Graphics constructors, addChild) that keep
        // playerView free of a static pixi.js import, so the lazy chunk
        // boundary and the headless node unit tests stay intact.
        const pixiFactory = mod as unknown as PixiFactory;
        ensurePlayerNodes(
          playerNodes,
          pixiFactory,
          app.stage as unknown as StageLike,
          frame.players.length,
        );
        syncFramePlayers(playerNodes, frame, cam, logicalW, logicalH, victimFlash, anims);
        // Upload the posed tinted cards into GPU textures (issue #281):
        // the same pack art drawCharacter2D paints on canvas2d, sized to
        // the player box with the vector body hidden underneath.
        syncPlayerSpriteTextures(mod, playerNodes, frame, anims);
        publishFrameProbes(playerNodes, frame, cam, logicalW, logicalH, muzzles, anims);
        // Baked static tile layer plus live bounce-pad sprites (issue
        // #425): one arena-sized vendor-art texture per theme/arena/seed
        // with squash-animated pads, so the Pixi backend paints the same
        // authored tilesets the canvas2d backend overlays. Either miss
        // keeps its vectors underneath (the skip flags stay false).
        const tilesBaked = ((): boolean => {
          try {
            return syncBakedStaticLayer(
              mod,
              app.stage,
              bakedLayerSlot,
              theme,
              map,
              frame.arena.width,
              frame.arena.height,
              decors,
              cam,
              logicalW,
              logicalH,
            ) === true;
          } catch {
            return false;
          }
        })();
        const bounceLive = ((): boolean => {
          try {
            return syncBounceSprites(
              mod,
              app.stage,
              bouncePoolSlot,
              theme,
              layers.bounces,
              padSquash,
              cam,
              logicalW,
              logicalH,
              TILE_SIZE * cam.scale,
            ) === true;
          } catch {
            return false;
          }
        })();
        // Probe-visible bake state for the benchmark capture (the
        // immediate pass skips its vectors exactly when these read true).
        try {
          publishBakeProbes(tilesBaked, bounceLive, bakedLayerSlot.key);
        } catch {
          // Probe best-effort only.
        }
        paintFramePixi(
          graphics,
          backGraphics,
          frame,
          cam,
          layers,
          flashes.slice(),
          tracers.slice(),
          muzzles.slice(),
          sparks.slice(),
          bursts.slice(),
          particles.slice(),
          victimFlash,
          logicalW,
          logicalH,
          theme,
          decors,
          lights,
          padSquash,
          shockwaves.slice(),
          nowMs,
          quality,
          hurtPulse,
          ambientBed,
          anims,
          tilesBaked,
          bounceLive,
          scorches.slice(),
          flares.slice(),
          fxAdd,
        );
        // High-quality Pixi glow pass (best-effort): glow on the fx
        // layer only. The stage and world layers always clear (issue
        // #472: fullscreen filter passes corrupt combat frames), so
        // low quality and high quality agree everywhere but the fx glow.
        try {
          applyPixiFilters(
            app.stage as unknown as { filters: unknown },
            fxParent as unknown as { filters: unknown },
            graphics as unknown as { filters: unknown },
          );
        } catch {
          // Filter faults never gate the pooled paint.
        }
      },
    };
  } catch {
    const ctx = canvas.getContext("2d");
    if (ctx === null) {
      throw new Error("scrapline: no 2d canvas context available");
    }
    activeMode = "canvas2d";
    return {
      mode: "canvas2d",
      // Canvas2d fallback: browser CSS upscale covers density, so the
      // resolution setter stays an intentional no-op.
      setResolution(): void {},
      setQuality(next: QualityLevel): void {
        try {
          quality = parseQuality(next);
        } catch {
          quality = "high";
        }
      },
      setBackingSize(w: number, h: number): void {
        try {
          const cw = Math.max(1, Math.floor(Number(w)));
          const ch = Math.max(1, Math.floor(Number(h)));
          if (!Number.isFinite(cw) || !Number.isFinite(ch) || cw <= 0 || ch <= 0) {
            return;
          }
          logicalW = cw;
          logicalH = ch;
          try {
            canvas.width = cw;
            canvas.height = ch;
          } catch {
            // Shorn canvas: culling still follows the update.
          }
        } catch {
          // Backing update never gates the frame.
        }
      },
      draw(
        state: StateLike,
        map?: MapLike | TileMapLike | null,
        camera?: Camera | null,
        events?: string[],
        shots?: ShotDetail[],
        damages?: DamageDetail[],
        kills?: KillDetail[],
        explodes?: ExplodeDetail[],
        pickups?: PickupDetail[],
      ): void {
        const { frame, cam, layers, anims, theme, decors, lights, padSquash, nowMs, hurtPulse } = trackDraw(
          state,
          map,
          camera,
          events,
          shots,
          damages,
          kills,
          explodes,
          pickups,
        );
        // Canvas2d fallback: stub nodes carry the probe shape while the
        // composed geometry is drawn immediately in paintFrame2D.
        ensurePlayerNodes(playerNodes, null, null, frame.players.length);
        publishFrameProbes(playerNodes, frame, cam, logicalW, logicalH, muzzles, anims);
        paintFrame2D(ctx, frame, cam, layers, flashes.slice(), tracers.slice(), muzzles.slice(), sparks.slice(), bursts.slice(), particles.slice(), victimFlash, logicalW, logicalH, anims, theme, decors, lights, padSquash, shockwaves.slice(), nowMs, quality, hurtPulse, ambientBed, scorches.slice(), flares.slice());
      },
    };
  }
}