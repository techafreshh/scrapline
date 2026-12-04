// Scrapline browser client: PixiJS v8 app driving the exact deterministic
// core at 60 Hz. The menu overlay and the input mirror are plain DOM/JS
// wired synchronously at load; the renderer is a bundled progressive
// enhancement (Pixi v8 with a 2D canvas fallback) that never gates input.

import {
  GRENADE_MAX,
  JETPACK_FUEL_MAX,
  PLAYER_CROUCH_HEIGHT,
  PLAYER_HEIGHT,
  PLAYER_WIDTH,
} from "../../core/src/constants";
import {
  BUTTON_FIRE,
  TICK_HZ,
  World,
  type WorldInput,
} from "../../core/src/world";
import type {
  DamageDetail,
  ExplodeDetail,
  KillDetail,
  PickupDetail,
  ShotDetail,
} from "../../core/src/events";
import { BotBrain } from "../../core/src/bots/brain";
import { standingsFor } from "../../core/src/match";
import {
  DEFAULT_PROFILE,
  awardMatchXp,
  bindProfile,
  loadProfile,
  saveProfile,
  updateProfileBadge,
  type Profile,
} from "./meta/profile";
import {
  bindChallenges,
  collectDueXp,
  defaultChallengeState,
  dayIdFor,
  loadChallenges,
  recordKill,
  recordWin,
  saveChallenges,
  updateChallengesPanel,
  type ChallengeState,
} from "./meta/challenges";
import { mapRowsFor } from "./maps";
import { setCurrentTheme } from "./view/theme";
import {
  DEFAULT_SETUP,
  MAP_LIST,
  bindSetup,
  loadSetup,
  parseSetup,
  rawMapFromUrl,
  saveSetup,
  setupSearchParams,
  type SetupConfig,
  type SetupStorage,
} from "./setup";
import {
  DEFAULT_COSMETICS,
  enemyCosmeticsFor,
  loadCosmetics,
  saveCosmetics,
} from "./cosmetics";
import {
  DEFAULT_LOCKER_ID,
  bindLocker,
  loadLockerSelection,
  lockerItemFor,
  lockerLevel,
  updateLockerPanel,
} from "./meta/locker";
import { setLocalAccent } from "./view/soldier";
import {
  bindSettings,
  DEFAULT_MUSIC_VOLUME,
  DEFAULT_QUALITY,
  DEFAULT_SHOW_NAME_TAGS,
  DEFAULT_VOLUME,
  loadQuality,
  loadShake,
  loadShowNameTags,
  parseVolume,
  shakeScaleFor,
  saveFullscreen,
  saveMusicVolume,
  saveQuality,
  saveShowNameTags,
  saveVolume,
} from "./settings";
import { bindMenuScene } from "./menu/scene";
import {
  applyHudChrome,
  bindMenuChrome,
  buildHudSnapshot,
  buildMenuSnapshot,
} from "./ui/chrome";
import {
  destroyStandings,
  ensureStandings,
  OVERLAY_IDS,
  showOnly,
} from "./ui/layers";
import {
  bindOverlayRouter,
  routeFromHash,
  type OverlayRoute,
} from "./overlays/router";
import { bindOnline } from "./net/online";
import { bindCarousel, paintMapThumbnail, recordBestScore } from "./menu/carousel";
import { bindMenuArt } from "./menu/art";
import { bindNetStatus } from "./net/status";
import { bindMenuTips } from "./menu/tips";
import {
  ensureAudioOnGesture,
  groupShotWeapons,
  playBounce,
  playDryFire,
  playExplosion,
  playGrunt,
  playHop,
  playKill,
  playLand,
  playMatchEnd,
  playMatchStart,
  playPickup,
  playReload,
  playShot,
  setJetting,
  setVolume,
} from "./audio/engine";
import {
  musicTensionFor,
  playEndStinger,
  setMusicVolume,
  setTension01,
  startMatchMusic,
  startMenuMusic,
} from "./audio/music";
import {
  applyKeyEvent,
  applyMouseButton,
  applyMouseMove,
  createKeyState,
  stateAim,
  toInput,
  type InputMirror,
} from "./input";
import {
  createGamepadState,
  createGamepadTracker,
  mergeGamepad,
  readGamepad,
  trackConnected,
  trackSwap,
  type GamepadLike,
  type GamepadState,
} from "./gamepad";
import { buildToast, showToast, type ToastHandles } from "./ui/toast";
import { retrofitStaticIcons } from "./ui/iconWells";
import { createRenderer, type Renderer } from "./renderer/index";
import {
  activeSoldierTexture,
  debugSoldierFrame,
  debugTextureOverride,
} from "./render/soldier";
import { weaponSpriteKey } from "./render/weapons";
import { tileFrameAt } from "./render/tiles";
import { loadAtlas } from "./atlas";
import {
  advanceLoading,
  fpsAvg,
  loadAtlasFamilies,
  loadProgress,
  renderLoadingProgress,
} from "./loading";
import { registerServiceWorker } from "./pwa";
import {
  hasWebGLSupport,
  hideNoscript,
  syncNoscriptFallback,
} from "./boot";
import { DISPLAY_FONT_FAMILY, publishFonts } from "./ui/fonts";
import {
  applyLetterbox,
  applyOverlayScale,
  BASE_H,
  BASE_W,
  computeBackingStore,
  computeFillSize,
  currentRendererResolution,
} from "./view/resize";
import {
  addCappedTrauma,
  addTrauma,
  cameraTarget,
  createCamera,
  cycleZoom,
  EXPLODE_SHAKE_RADIUS,
  matchSpawnXs,
  projectCamera,
  rocketLaunchedSince,
  updateCamera,
  viewSize,
  type Camera,
} from "./renderer/camera";
import {
  CHARACTER_H,
  CHARACTER_W,
  ENEMY_A_CSS,
  LOCAL_CSS,
  PART_NAMES,
} from "./view/character";
import {
  buildHud,
  endStandingsRows,
  flashCrosshair,
  flashHpDamage,
  flashKillMarker,
  isSniperScoped,
  killsFromDiff,
  pickupToastFor,
  playerName,
  pushKillfeed,
  updateCrosshairState,
  updateHud,
  type HudHandles,
} from "./hud/hud";
import { hitKickForDamage, shouldPlayHitBundle } from "./hud/hitFeedback";
import { updateAmmo } from "./ui/ammo";
import {
  buildNametags,
  updateNametags,
  type NametagsHandles,
} from "./ui/nametags";
import {
  buildPadlabels,
  updatePadlabels,
  type PadlabelsHandles,
} from "./ui/padlabels";

/** Fixed-timestep sim step in seconds. */
const STEP = 1 / TICK_HZ;
/** Clamp for tab-switch frame gaps. */
const MAX_FRAME_DT = 0.25;
/** Max sim steps per animation frame; overflow resets the accumulator. */
const MAX_STEPS_PER_FRAME = 5;
/** Bot-brain replan cadence in sim ticks (mirrors the 12 Hz REPLAN_HZ). */
const REPLAN_TICKS = 5;
/** Match seeds stay inside the signed 32-bit range. */
const SEED_RANGE = 2147483647;

const GAME_KEYS = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Space",
  "KeyA",
  "KeyD",
  "KeyW",
  "KeyS",
  "KeyG",
  "KeyR",
  "KeyZ",
]);

const el = document.getElementById("game");
if (!(el instanceof HTMLCanvasElement)) {
  throw new Error('scrapline: missing <canvas id="game">');
}
const canvas = el;
// Viewport-fill backing store (issue #459): the bare `<canvas id="game">`
// tag carries no size attrs, so seed the 640x360 default here before the
// lazy Pixi `app.init({ canvas, width: canvas.width, ... })` path or the
// canvas2d fallback reads it; applyResponsiveSize below expands the store
// past 640x360 on off-16:9 windows at a uniform scale so pixels stay
// square and the camera shows more world instead of letterboxing.
/** Live logical backing width in px (viewport fill, uniform scale). */
let backingW = BASE_W;
/** Live logical backing height in px (viewport fill, uniform scale). */
let backingH = BASE_H;
canvas.width = backingW;
canvas.height = backingH;

const keys = createKeyState();
/** Aim origin in canvas CSS pixels (canvas center before match start). */
const aimOrigin = { x: backingW / 2, y: backingH / 2 };

/** Live gamepad edge tracker: the connect toast fires once per plug-in. */
const padTracker = createGamepadTracker();
/** Live toast handles, grabbed once at boot like the HUD binders. */
const toastHandles: ToastHandles = buildToast(document);

/**
 * Fresh pad snapshot from the Gamepad API: resolved anew on every
 * call (never cached) so late-installed virtual-gamepad mocks are
 * seen; first connected pad wins. Never throws.
 */
function readLiveGamepad(): GamepadState {
  try {
    const nav = globalThis.navigator as unknown as
      | { getGamepads?: unknown }
      | undefined;
    const get = nav?.getGamepads;
    if (typeof get !== "function") {
      return createGamepadState();
    }
    const pads = (get as () => unknown).call(nav) as
      | readonly unknown[]
      | null
      | undefined;
    if (pads === null || pads === undefined) {
      return createGamepadState();
    }
    for (const candidate of pads) {
      if (
        candidate !== null &&
        typeof candidate === "object" &&
        (candidate as GamepadLike).connected === true
      ) {
        return readGamepad(candidate as GamepadLike);
      }
    }
  } catch {
    // Gamepad API unavailable: keyboard/mouse stand alone.
  }
  return createGamepadState();
}

/** Quantized local intent: keyboard/mouse merged under the live pad. */
function localInput(): InputMirror {
  const pad = readLiveGamepad();
  const merged = mergeGamepad(keys, pad);
  return toInput({
    moveX: merged.moveX,
    aim: stateAim(keys, aimOrigin.x, aimOrigin.y),
    buttons: merged.buttons,
  });
}

/**
 * Poll the Gamepad API for fresh connect edges (plus the D-pad swap
 * edge for the future inventory slice) and toast once per plug-in.
 */
function checkGamepadToast(): void {
  const pad = readLiveGamepad();
  if (trackConnected(padTracker, pad.connected)) {
    showToast(toastHandles);
  }
  // D-pad swap edge debounced in the tracker for the future inventory
  // slice; the single-slot core performs no sim mutation on this edge.
  trackSwap(padTracker, pad.swapPressed, performance.now());
}

/** Recompute the quantized input mirror from the live key/mouse state. */
function refreshInput(): void {
  window.__scraplineInput = localInput();
}

/** Key identity: `code` when present, else the `key` spelling. */
function eventKey(e: KeyboardEvent): string {
  if (e.code !== undefined && e.code !== "") {
    return e.code;
  }
  if (e.key === " ") {
    return " ";
  }
  return e.key;
}

/** Fullscreen toggle shared by the F key; wired once bindSettings runs below. */
let fullscreenToggle: (() => void) | null = null;

window.addEventListener("keydown", (e: KeyboardEvent) => {
  const id = eventKey(e);
  if (GAME_KEYS.has(id) || id === " ") {
    e.preventDefault();
  }
  // Zoom key: cycle the match camera through 1x / 0.8x / 0.64x.
  // Repeats ignored; pre-match (no camera yet) is a no-op.
  if ((id === "KeyZ" || id === "z" || id === "Z") && !e.repeat) {
    if (camera !== null) {
      cycleZoom(camera);
    }
  }
  // Fullscreen toggle: F shares the Settings button path (persisted
  // intent first, best-effort Fullscreen API, headless-safe). Repeats
  // ignored; the gesture also resumes the AudioContext.
  if ((id === "KeyF" || id === "f" || id === "F") && !e.repeat) {
    ensureAudioOnGesture();
    fullscreenToggle?.();
  }
  applyKeyEvent(keys, id, true);
  refreshInput();
});

window.addEventListener("keyup", (e: KeyboardEvent) => {
  applyKeyEvent(keys, eventKey(e), false);
  refreshInput();
});

window.addEventListener("mousemove", (e: MouseEvent) => {
  applyMouseMove(keys, e.clientX, e.clientY, canvas.getBoundingClientRect());
  refreshInput();
});

window.addEventListener("mousedown", (e: MouseEvent) => {
  applyMouseButton(keys, e.button, true);
  refreshInput();
});

window.addEventListener("mouseup", (e: MouseEvent) => {
  applyMouseButton(keys, e.button, false);
  refreshInput();
});

window.addEventListener("blur", () => {
  const fresh = createKeyState();
  fresh.mouseX = keys.mouseX;
  fresh.mouseY = keys.mouseY;
  fresh.hasMouse = keys.hasMouse;
  Object.assign(keys, fresh);
  refreshInput();
});

// Gamepad auto-detect: the hot-plug events funnel into the same
// edge-guarded toast path as the per-frame poll, so real hardware
// toasts even between frames; disconnects re-arm the edge.
window.addEventListener("gamepadconnected", () => {
  if (trackConnected(padTracker, true)) {
    showToast(toastHandles);
  }
});
window.addEventListener("gamepaddisconnected", () => {
  trackConnected(padTracker, false);
});
// Backstop poll for throttled-frame surfaces (background tabs): the
// edge guard keeps it to one toast per plug-in. Never gates boot.
try {
  window.setInterval(checkGamepadToast, 250);
} catch {
  // Shorn timers: the frame loop above still polls every frame.
}

canvas.addEventListener("contextmenu", (e: MouseEvent) => {
  e.preventDefault();
});

window.__scraplineTick = 0;
window.__scraplineWorld = null;
window.__matchConfig = null;
window.__camera = null;
// Sprite-swap probe hook (`platformer-characters` Soldier set):
// window.__scrapline.debugFrame("soldier.run.3") forces the active
// soldier texture so canvas and mirror probes read a soldier run key
// while running. The renderer refreshes activeTexture every draw; this
// seed keeps the hook live before the first draw. Never gates boot.
try {
  const scope = window as unknown as Record<string, unknown>;
  const seed = scope["__scrapline"] as Record<string, unknown> | undefined;
  const debugFrame = (key: unknown): string => {
    try {
      const next = debugSoldierFrame(key, "soldier.idle");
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
      return "soldier.idle";
    }
  };
  // Pre-draw in-hand sprite key (issue #264): reads the live world so
  // the probe exists before the first draw; the renderer refreshes the
  // closure every draw. Never throws.
  const currentWeaponSprite = (): string => {
    try {
      const world = scope["__scraplineWorld"] as unknown as {
        players?: readonly { weapon?: unknown }[];
      } | null;
      return weaponSpriteKey(world?.players?.[0]?.weapon ?? "pistol");
    } catch {
      return weaponSpriteKey("pistol");
    }
  };
  // Pre-draw bot silhouette keys (issue #265): no bots exist before
  // the first draw, so the seed reads empty; the renderer replaces
  // the closure every draw with live data. Never throws.
  const botSprites = (): string[] => [];
  // Live HUD chrome snapshot (issue #270): ceiled HP plus clamped mag
  // digits with the `ui.*` frame key. Reads the live world when a
  // match runs; pre-match (or on hostile shims) falls back to the
  // bitmap/DOM digits, then to zeros. Never throws.
  const hudSnapshot = (): {
    healthText: string;
    ammoText: string;
    hudFrameKey: string;
  } => {
    try {
      const world = scope["__scraplineWorld"] as unknown as {
        players?: readonly { hp?: unknown; magAmmo?: unknown }[];
      } | null;
      const first = world?.players?.[0];
      if (first !== undefined && first !== null) {
        return buildHudSnapshot(first.hp, first.magAmmo);
      }
    } catch {
      // World unreadable: the DOM fallback below still carries digits.
    }
    try {
      if (typeof document !== "undefined") {
        const healthEl = document.getElementById("hud-health");
        const ammoEl = document.getElementById("ammo-counts");
        const hpText =
          healthEl?.getAttribute?.("data-value") ??
          healthEl?.textContent ??
          "";
        const ammoText = (ammoEl?.textContent ?? "").split("/")[0] ?? "";
        return buildHudSnapshot(Number(hpText), Number(ammoText.trim()));
      }
    } catch {
      // Shorn DOM: the zero snapshot below stands.
    }
    return buildHudSnapshot(0, 0);
  };
  // Live menu chrome snapshot (issue #270): the `ui.*` panel plus
  // button frame keys, the button key flipping to the hover tile
  // while any menu button hovers. Pure; never throws.
  const menuSnapshot = (): {
    panelFrameKey: string;
    buttonFrameKey: string;
  } => buildMenuSnapshot();
  // Pre-draw themed tile frame probe (issue #266): resolves the live
  // world map (null before the first match reads theme-prefixed solid)
  // with the live theme mirrors; the renderer replaces the closure
  // every draw with the drawn map. Never throws.
  const tileFrameAtSeed = (tx: unknown, ty: unknown): string => {
    try {
      const world = scope["__scraplineWorld"] as unknown as {
        map?: {
          isSolidTile(tx: number, ty: number): boolean;
          tileChar?(tx: number, ty: number): string;
        } | null;
      } | null;
      return tileFrameAt(world?.map ?? null, tx, ty);
    } catch {
      return "tile.kilima.solid";
    }
  };
  // Pre-draw particle-pack emitter probe (issue #269): zeroed totals so
  // `window.__scrapline.emitterCounts()` exists before the first draw;
  // the renderer replaces the closure every draw with live totals.
  const emitterCountsSeed = (): Record<string, number | string> => ({
    muzzle: 0,
    impact: 0,
    explosionFlash: 0,
    explosionSmoke: 0,
    debris: 0,
    trail: 0,
    death: 0,
    pickup: 0,
    impactTint: 0xfef08a,
    impactTintHex: 0xfef08a,
    impactCss: "#fef08a",
    flash: 0,
    smoke: 0,
    jet: 0,
    burst: 0,
    sparkle: 0,
    explosion: 0,
  });
  if (seed === undefined || seed === null || typeof seed !== "object") {
    scope["__scrapline"] = {
      debugFrame,
      activeTexture: debugTextureOverride() ?? "soldier.idle",
      activeFrame: debugTextureOverride() ?? "soldier.idle",
      lastTexture: debugTextureOverride() ?? "soldier.idle",
      currentWeaponSprite,
      botSprites,
      tileFrameAt: tileFrameAtSeed,
      emitterCounts: emitterCountsSeed,
      hudSnapshot,
      menuSnapshot,
      // Atlas-family loader progress + fps guardrail (issue #271):
      // published synchronously so cold-load polls see 0..100.
      loadProgress,
      fpsAvg,
    };
  } else {
    seed["debugFrame"] = debugFrame;
    if (seed["activeTexture"] === undefined) {
      const current = debugTextureOverride() ?? "soldier.idle";
      seed["activeTexture"] = current;
      seed["activeFrame"] = current;
      seed["lastTexture"] = current;
    }
    if (seed["currentWeaponSprite"] === undefined) {
      seed["currentWeaponSprite"] = currentWeaponSprite;
    }
    if (seed["botSprites"] === undefined) {
      seed["botSprites"] = botSprites;
    }
    if (seed["tileFrameAt"] === undefined) {
      seed["tileFrameAt"] = tileFrameAtSeed;
    }
    if (seed["emitterCounts"] === undefined) {
      seed["emitterCounts"] = emitterCountsSeed;
    }
    if (seed["hudSnapshot"] === undefined) {
      seed["hudSnapshot"] = hudSnapshot;
    }
    if (seed["menuSnapshot"] === undefined) {
      seed["menuSnapshot"] = menuSnapshot;
    }
    // Atlas-family loader progress + fps guardrail (issue #271):
    // attach on the existing-mirror path too so reloaded harnesses
    // that pre-seed __scrapline still poll a monotonic 0..100.
    if (seed["loadProgress"] === undefined) {
      seed["loadProgress"] = loadProgress;
    }
    if (seed["fpsAvg"] === undefined) {
      seed["fpsAvg"] = fpsAvg;
    }
  }
  void activeSoldierTexture;
} catch {
  // Shorn harnesses: the renderer-owned hook below still lands.
}
/**
 * Fresh window.__game value with composed-sprite probe seeds. The
 * renderer merges live players/colors/bounds/muzzle over these seeds
 * every draw (Object.assign, never replaced), so the seeds only show
 * before the first draw of a match.
 */
function seedGame(
  state: "menu" | "playing",
  playerCount: number,
  theme: string = "kilima",
): typeof window.__game {
  return {
    state,
    playerCount,
    tick: 0,
    rendererResolution: currentRendererResolution(),
    players: [],
    spritePartCount: PART_NAMES.length,
    localPlayerColor: LOCAL_CSS,
    firstEnemyColor: ENEMY_A_CSS,
    playerBounds: {
      w: CHARACTER_W,
      h: CHARACTER_H,
      width: CHARACTER_W,
      height: CHARACTER_H,
    },
    muzzle: { x: 0, y: 0 },
    weaponTip: { x: 0, y: 0 },
    muzzleX: 0,
    muzzleY: 0,
    weaponTipX: 0,
    weaponTipY: 0,
    legPhase: 0,
    isFlameVisible: false,
    isFlickerRectVisible: false,
    playerHeightScale: 1,
    isHurtFlash: false,
    gaitBlend: 0,
    airBlend: 0,
    crouchWeight: 0,
    aimSmoothed: 0,
    landSquash: 1,
    scaleY: 1,
    spawnEase: 1,
    deathEase: 1,
    enemyCosmetics: [],
    playerCosmetics: { ...DEFAULT_COSMETICS },
    theme,
    tileDrawCalls: 0,
    tilesDrawn: 0,
    bouncePadCount: 0,
    backwallCount: 0,
    oneWayCount: 0,
    backwallZ: 0,
    solidZ: 1,
    bounceZ: 2,
    oneWayZ: 2,
    bounceTileH: 8,
    oneWayTileH: 8,
    solidTileH: 32,
    tileSize: 32,
    decorationCount: 0,
    occludedTiles: 0,
    lightCount: 0,
    skyTop: { r: 0x5a, g: 0x6b, b: 0x7a },
    vignetteAlpha: 0.25,
    lightsRespected: true,
    skyCoversViewport: true,
    fps: 60,
    quality: "high",
    shockwaveCount: 0,
    hurtPulse: 0,
  };
}

window.__game = seedGame("menu", 0);
// Publish the display/bitmap font manifest for canvas/computed-font
// probes: the bundle now carries the Orbitron family name by import.
void DISPLAY_FONT_FAMILY;
publishFonts();
refreshInput();

/** Live overlay handles; rebuilt idempotently on every match start. */
let hud: HudHandles = buildHud(document);
/** Live name-tag handles; rebuilt idempotently on every match start. */
let nametags: NametagsHandles = buildNametags(document);
/** Live pad-label handles; rebuilt idempotently on every match start. */
let padlabels: PadlabelsHandles = buildPadlabels(document);

/** Cached canvas CSS rect: refreshAimOrigin runs every frame, so the
 * layout read is cached and only refreshed on resize (plus once). */
let cachedRect: { left: number; top: number; width: number; height: number } | null = null;
/**
 * Cached name-tag visibility: frame() runs at 60 Hz, so the persisted
 * flag is read once at boot (plus on toggle/match-start) instead of
 * hitting synchronous storage on every frame.
 */
let cachedShowNameTags = true;
/** Re-read the persisted name-tag flag into the frame-loop cache. */
function refreshShowNameTags(): void {
  try {
    cachedShowNameTags = loadShowNameTags(storage);
  } catch {
    // Storage unreadable: keep the previous cached value.
  }
}
/**
 * Cached local profile: frame() runs at 60 Hz, so the persisted name
 * and palette are read once at boot (plus on editor/match-start)
 * instead of hitting synchronous storage on every frame.
 */
let cachedProfile: Profile = { ...DEFAULT_PROFILE };
/** Re-read the persisted profile into the frame-loop cache. */
function refreshCachedProfile(): void {
  try {
    cachedProfile = loadProfile(storage);
  } catch {
    // Storage unreadable: keep the previous cached value.
  }
}
let renderer: Renderer | null = null;
/** Viewport-fill the canvas/stage to the window (issue #459), refresh density. */
function applyResponsiveSize(): void {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const fill = computeFillSize(vw, vh);
  const backing = computeBackingStore(vw, vh);
  backingW = backing.width;
  backingH = backing.height;
  if (renderer !== null) {
    try {
      renderer.setBackingSize(backingW, backingH);
    } catch {
      // Backing update never gates the CSS fill below.
    }
  } else {
    try {
      canvas.width = backingW;
      canvas.height = backingH;
    } catch {
      // Shorn canvas: the CSS fill below still removes the bars.
    }
  }
  applyLetterbox(canvas, document.getElementById("stage"), fill);
  // Logical-px overlays stretch onto the CSS-sized stage (issue #392):
  // skipped when the node is missing, like the renderer null guard.
  // The stamp uses the live backing (issue #459) so nametag anchors
  // land on the widened world instead of the 640x360 default.
  applyOverlayScale(document.getElementById("nametags"), fill, backingW, backingH);
  // Sibling overlay drifts the same way (issue #398): same scale stamp.
  applyOverlayScale(document.getElementById("padlabels"), fill, backingW, backingH);
  cachedRect = null;
  if (renderer !== null) {
    renderer.setResolution(currentRendererResolution());
  }
  window.__game.rendererResolution = currentRendererResolution();
}
window.addEventListener("resize", applyResponsiveSize);
window.addEventListener("orientationchange", applyResponsiveSize);

/** Reveal the canvas and drop the loading screen once the renderer
 * backend (lazy Pixi chunk or canvas2d fallback) is ready to paint. */
function revealCanvas(): void {
  canvas.style.visibility = "visible";
  const loading = document.getElementById("loading");
  if (loading instanceof HTMLElement) {
    loading.style.display = "none";
  }
}

// Progress text while the lazy Pixi chunk is in flight: the static
// "Loading..." HTML paints before any JS runs (slow-network cold
// load), this upgrade names the engine chunk while it fetches.
try {
  const loading = document.getElementById("loading");
  if (loading instanceof HTMLElement) {
    loading.textContent = "Loading PixiJS engine... 0%";
  }
} catch {
  // Non-DOM harnesses: the renderer bootstrap below still proceeds.
}
try {
  const loading = document.getElementById("loading");
  if (loading instanceof HTMLElement) {
    loading.textContent = "Loading sprite atlas... 0%";
  }
} catch {
  // Non-DOM harnesses: the atlas fetch below still proceeds.
}
// Atlas families stream behind the same loading screen (issue #271):
// paint the monotonic percent immediately so the `#loading` element
// carries `%` text from 0% until the loader reaches 100%.
try {
  renderLoadingProgress();
} catch {
  // Overlay paint never gates boot.
}
// Noscript fallback (issue #160): the static "JavaScript is disabled"
// paragraph renders before any JS runs, so hide it the moment the client
// boots. The renderer-settle continuation below re-syncs (re-showing it
// when no WebGL context exists or a non-Pixi backend won).
try {
  hideNoscript(document);
} catch {
  // Non-DOM harnesses: the renderer bootstrap below still proceeds.
}
// Atlas preload races renderer init behind the same loading screen: the
// assets/atlas.json fetch fires before the first frame, and the canvas
// only reveals once both settle (either may fail without hanging boot).
// Atlas families (issue #271) stream through the same gate: the legacy
// index plus the per-family characters/tiles/particles/props/pads/UI
// jsons share LOADER_TOTAL_STEPS with the engine chunk, so
// window.__scrapline.loadProgress() climbs 0..100 monotonically and the
// #loading element keeps `%` text plus the progress bar until 100.
void Promise.allSettled([createRenderer(canvas).then(
  (r) => {
    try {
      advanceLoading(1);
    } catch {
      // Progress best-effort only.
    }
    return r;
  },
  (err) => {
    try {
      advanceLoading(1);
    } catch {
      // Progress best-effort only.
    }
    throw err;
  },
), loadAtlas().then(
  (index) => {
    try {
      advanceLoading(1);
    } catch {
      // Progress best-effort only.
    }
    return index;
  },
  (err) => {
    try {
      advanceLoading(1);
    } catch {
      // Progress best-effort only.
    }
    throw err;
  },
), loadAtlasFamilies(undefined, () => {
  try {
    renderLoadingProgress();
  } catch {
    // Overlay paint never gates boot.
  }
})]).then(
  ([rendererResult]) => {
    if (rendererResult.status === "fulfilled") {
      const r: Renderer = rendererResult.value;
      renderer = r;
      // Seed the post-effect quality from storage next to the
      // responsive-size wiring; the settings toggle forwards later.
      try {
        r.setQuality(loadQuality(storage));
      } catch {
        // Storage unreadable: the renderer default (high) stands.
      }
      applyResponsiveSize();
      if (world === null) {
        renderer.draw(new World({ seed: 0 }).state);
      }
    } else {
      renderer = null;
    }
    // Re-sync the noscript fallback once the backend settles: hidden
    // if and only if a real WebGL context exists and the Pixi backend
    // won; any other outcome (null/stubbed context, canvas2d fallback,
    // failed init) restores the fallback text. Never gates boot.
    try {
      const webgl = hasWebGLSupport();
      const pixiWon =
        rendererResult.status === "fulfilled" &&
        renderer !== null &&
        renderer.mode === "pixi";
      syncNoscriptFallback(document, !(webgl && pixiWon));
    } catch {
      // Visibility sync failed: the canvas reveal below still proceeds.
    }
    // Canvas2d fallback unavailable (no 2d context): still drop the
    // loading screen so the failure surfaces instead of hanging.
    revealCanvas();
    // Painted-menu gate (issue #462): the reveal above unhides the
    // canvas unconditionally, so re-hide it when the menu owns the
    // screen (plain load) and keep it for auto-joined matches.
    syncMenuCanvas();
  },
);

let world: World | null = null;
let camera: Camera | null = null;
let running = false;
let rafId = 0;
let last = 0;
let accumulator = 0;
/** Rendered-frame counter: HUD DOM writes are throttled to every 3rd
 * frame (~20 Hz) so per-frame style/layout work never drags the 60 Hz
 * sim+paint loop below 55fps on integrated graphics. */
let hudFrame = 0;

const menu = document.getElementById("menu");
const playButton = document.getElementById("play");

/**
 * Painted-menu canvas gate (issue #462): no live-game render sits
 * behind the menu. The menu scene is a full-bleed painted plate, so the
 * canvas hides while the menu owns the screen and returns for matches.
 * Every show/hide path funnels through menu.style.display, so one
 * observer keeps the canvas in sync with no per-path edits.
 */
function syncMenuCanvas(): void {
  try {
    if (!(menu instanceof HTMLElement)) {
      return;
    }
    if (!(canvas instanceof HTMLCanvasElement)) {
      return;
    }
    canvas.style.visibility = menu.style.display === "none" ? "visible" : "hidden";
  } catch {
    // Visibility sync best-effort: the menu still shows.
  }
}
try {
  if (menu instanceof HTMLElement && typeof MutationObserver !== "undefined") {
    const menuWatcher = new MutationObserver(() => {
      syncMenuCanvas();
    });
    menuWatcher.observe(menu, { attributes: true, attributeFilter: ["style"] });
  }
} catch {
  // Observer optional: the boot sync below still lands.
}

/**
 * Cached shake comfort multiplier: frame() runs at 60 Hz, so the
 * persisted level is read once at boot (plus on toggle/match-start)
 * instead of hitting synchronous storage on every frame.
 */
let cachedShakeScale = 1;
/** Re-read the persisted shake level into the frame-loop cache. */
function refreshShakeScale(): void {
  try {
    cachedShakeScale = shakeScaleFor(loadShake(storage));
  } catch {
    // Storage unreadable: keep the previous cached value.
  }
}

/** Ease the shared camera toward the local player plus aim look-ahead. */
function updateCameraFromLocal(dtSeconds: number): void {
  if (world === null || camera === null) {
    return;
  }
  const local = world.players[0];
  if (local === undefined) {
    return;
  }
  // Comfort scale rides the shared camera (issue #417): Off zeroes
  // the offset in updateCamera, Reduced halves it. Set per frame so
  // mid-session toggles land without touching storage in the loop.
  camera.shakeScale = cachedShakeScale;
  const height = local.crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_HEIGHT;
  const target = cameraTarget(
    local.x + PLAYER_WIDTH / 2,
    local.y + height / 2,
    local.aim,
  );
  updateCamera(
    camera,
    target.x,
    target.y,
    world.map.widthPixels,
    world.map.heightPixels,
    dtSeconds,
    backingW,
    backingH,
  );
}

/**
 * Point the aim origin at the local player's screen position (canvas CSS
 * pixels, matching the stored mouse coordinates). Canvas center before
 * any match starts. The CSS rect is cached across frames (invalidated on
 * resize) to avoid a forced layout on every 60 Hz frame.
 */
function refreshAimOrigin(): void {
  if (cachedRect === null) {
    const rect = canvas.getBoundingClientRect();
    cachedRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  }
  const rect = cachedRect;
  const local = world?.players[0];
  if (world === null || world === undefined || local === undefined || camera === null) {
    aimOrigin.x = rect.width / 2;
    aimOrigin.y = rect.height / 2;
    return;
  }
  const height = local.crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_HEIGHT;
  const center = projectCamera(
    camera,
    backingW,
    backingH,
    local.x + PLAYER_WIDTH / 2,
    local.y + height / 2,
  );
  aimOrigin.x = (center.x * rect.width) / backingW;
  aimOrigin.y = (center.y * rect.height) / backingH;
}

/** Per-frame hitscan shot details drained from the sim; cleared after each draw. */
const shotsThisFrame: ShotDetail[] = [];
/** Per-frame damage details drained from the sim; cleared after each draw. */
const damagesThisFrame: DamageDetail[] = [];
/** Per-frame kill details drained from the sim; cleared after each draw. */
const killsThisFrame: KillDetail[] = [];
/** Per-frame explosion blast centers drained from the sim; cleared after each draw. */
const explodesThisFrame: ExplodeDetail[] = [];
/** Last wall-clock ms the local-hit bundle fired (issue #422): grunt +
 * HP flash + shake share one 250ms window, so sustained fire reads at
 * most 4 bundles/second. Reset on match start. */
let lastHitBundleAtMs = -Infinity;
/** Per-frame pickup pad positions drained from the sim; cleared after each draw. */
const pickupsThisFrame: PickupDetail[] = [];

/**
 * Wall clock in ms for the hit-feedback bundle gate: performance.now
 * under browsers, Date.now under node fakes (the engine nowMs idiom).
 */
function wallNowMs(): number {
  if (
    typeof performance !== "undefined" &&
    typeof performance.now === "function"
  ) {
    return performance.now();
  }
  return Date.now();
}

/**
 * Advance one fixed 60 Hz step; attribute kills to the killfeed and
 * show the end screen on matchEnd. Returns the step's sim events
 * for the renderer's fx flashes.
 */
function stepOnce(): string[] {
  if (world === null) {
    return [];
  }
  const local = localInput();
  window.__scraplineInput = local;
  // Bots replan at 12 Hz (every REPLAN_TICKS sim ticks); between replans
  // the cached inputs carry the match (ffa-full.test.ts pattern).
  if (world.tick % REPLAN_TICKS === 0) {
    botCached = brains.map((brain, k) => brain.tick(world, k + 1));
  }
  const inputs: WorldInput[] = [local, ...botCached];
  // SFX snapshot: reload/dry-fire intents diff pre- vs post-step without
  // touching the sacred sim (prevProjectileIds snapshot idiom).
  const focus = world.players[0];
  const preMagAmmo = focus?.magAmmo ?? -1;
  const preReloading = focus?.reloading === true;
  const preAlive = focus?.alive === true;
  const fireHeld = (local.buttons & BUTTON_FIRE) !== 0;
  const prevScores = world.scores.slice();
  const prevAlive = world.players.map((p) => p.alive);
  // Projectile ids before the step: rocket launches never emit
  // ShotDetails, so local fire is detected as a new owned projectile.
  const prevProjectileIds = new Set<number>();
  for (const proj of world.projectiles) {
    prevProjectileIds.add(proj.id);
  }
  const events = world.step(inputs);
  // Dry-fire clicks when the trigger is held on an empty magazine;
  // reload blips on the false->true edge (throttled in the engine).
  const postFocus = world.players[0];
  if (fireHeld && preMagAmmo === 0 && preAlive) {
    playDryFire();
  } else if (
    postFocus !== undefined &&
    postFocus.reloading &&
    !preReloading
  ) {
    playReload();
  }
  const stepShots: ShotDetail[] = [];
  const stepDamages: DamageDetail[] = [];
  // True once this step's local-hit bundle fires: a same-step nearby
  // explosion folds into the bundle budget (max, not sum) instead of
  // stacking extra trauma on top of the hit kick.
  let bundleFiredThisStep = false;
  for (const shot of world.drainShotDetails()) {
    shotsThisFrame.push(shot);
    stepShots.push(shot);
  }
  // One SFX play per firing, never per pellet: group drained details by
  // shooter (the spawnShots muzzled-set idiom) into a single playShot.
  for (const weapon of groupShotWeapons(stepShots)) {
    playShot(weapon);
  }
  for (const damage of world.drainDamageDetails()) {
    damagesThisFrame.push(damage);
    stepDamages.push(damage);
    // Crosshair confirm: the local player (shooter id 0) dealt damage.
    if (damage.shooterId === 0) {
      flashCrosshair(document);
    }
    // Damage grunt plus camera kick when the local player is hit,
    // rate-limited to one bundle per window (issue #422): an isolated
    // hit still reads clearly (one flash + one grunt + one shake),
    // while sustained fire keeps a minor particle spark per bullet
    // (renderer draw path) and fires at most 4 bundles/second.
    if (damage.victimId === 0) {
      const now = wallNowMs();
      if (shouldPlayHitBundle(now, lastHitBundleAtMs, postFocus?.hp)) {
        lastHitBundleAtMs = now;
        bundleFiredThisStep = true;
        playGrunt();
        flashHpDamage(document);
        if (camera !== null) {
          // Damage-scaled, sustained-capped kick (issue #417): chip
          // damage rattles instead of stacking trauma to 1.0, while a
          // heavy hit still kicks (critical HP keeps the loud tier).
          addCappedTrauma(
            camera,
            hitKickForDamage(damage.amount, postFocus?.hp),
          );
        }
      }
    }
  }
  // Camera kick: the local player fired the rocket. Projectile
  // weapons never produce ShotDetails, so detect the new rocket
  // projectile owned by player 0 instead of scanning drained shots.
  if (
    camera !== null &&
    rocketLaunchedSince(prevProjectileIds, world.projectiles, 0)
  ) {
    playShot("rocket");
    addTrauma(camera, 0.25);
  }
  // Camera kick: a nearby explosion rattles the local player. Trauma
  // scales down with distance; with no damage position known the
  // explosion stays too far to feel, so no fallback shake is added.
  if (events.includes("explode") && camera !== null) {
    const localPlayer = world.players[0];
    if (localPlayer !== undefined && stepDamages.length > 0) {
      const height = localPlayer.crouching
        ? PLAYER_CROUCH_HEIGHT
        : PLAYER_HEIGHT;
      const cx = localPlayer.x + PLAYER_WIDTH / 2;
      const cy = localPlayer.y + height / 2;
      let minDist = Infinity;
      for (const detail of stepDamages) {
        minDist = Math.min(minDist, Math.hypot(detail.x - cx, detail.y - cy));
      }
      if (minDist <= EXPLODE_SHAKE_RADIUS && !bundleFiredThisStep) {
        addTrauma(camera, 0.35 * (1 - minDist / EXPLODE_SHAKE_RADIUS));
        // A lone explosion rattle consumes the bundle window, so the
        // next bullet inside 250ms stays a minor spark (max, not sum).
        lastHitBundleAtMs = wallNowMs();
      }
    }
  }
  // Grenade voices are local-player-agnostic (audible at any distance,
  // like the shake anchor fallback): bounce blips, explosion booms.
  if (events.includes("bounce")) {
    playBounce();
  }
  if (events.includes("explode")) {
    playExplosion();
  }
  // Movement and pickup cues ride the same event idiom: hop up-chirps,
  // land thuds, and the mid-band pickup chime (any distance, like grenades).
  if (events.includes("hop")) {
    playHop();
  }
  if (events.includes("land")) {
    playLand();
  }
  if (events.includes("pickup")) {
    playPickup();
  }
  for (const kill of world.drainKillDetails()) {
    killsThisFrame.push(kill);
    // Kill-confirm blip plus reticle kill marker (HU-09) when the
    // local player lands the kill; the hit marker rides damage above.
    if (kill.killerId === 0) {
      playKill();
      flashKillMarker(document);
    }
    // Feed entries carry the sim-recorded killing weapon (fallback to
    // the killer's live weapon when the detail predates the field),
    // with per-player colors resolved from the array indices.
    const killerIdx =
      kill.killerId === null
        ? null
        : world.players.findIndex((p) => p.id === kill.killerId);
    const knownKiller = killerIdx !== null && killerIdx >= 0;
    const victimIdx = world.players.findIndex((p) => p.id === kill.victimId);
    const liveWeapon =
      knownKiller && killerIdx !== null
        ? (world.players[killerIdx]?.weapon ?? null)
        : null;
    pushKillfeed(
      hud,
      kill.killerId === null
        ? null
        : playerName(kill.killerId, cachedProfile.name),
      playerName(kill.victimId, cachedProfile.name),
      kill.weapon ?? liveWeapon,
      knownKiller ? killerIdx : null,
      victimIdx >= 0 ? victimIdx : null,
    );
    // Daily challenges (issue #211): only local-player kills progress
    // the kill rows (bot-vs-bot kills never count); freshly
    // completed rows bank their one-shot XP immediately.
    try {
      const store = challengeStore();
      if (recordKill(store, kill)) {
        saveChallenges(storage, store);
        updateChallengesPanel(document, store);
        bankChallengeXp(store);
      }
    } catch {
      // Challenge progress best-effort: the feed still renders.
    }
  }
  // Blast centers plus pickup pads drive the pooled explosion and
  // sparkle particles (positions the string event bus never carried).
  for (const blast of world.drainExplodeDetails()) {
    explodesThisFrame.push(blast);
  }
  for (const pickup of world.drainPickupDetails()) {
    pickupsThisFrame.push(pickup);
    // Pickup toast (HU-15) for the local player only: the pad kind
    // reads its short gain label with the pickup accent. Bots and
    // unknown kinds stay silent so the feed never spams.
    if (pickup.player === 0) {
      const toast = pickupToastFor(pickup.kind);
      if (toast !== null) {
        showToast(toastHandles, toast, pickup.kind);
      }
    }
  }
  // The jet loop follows the local player's jetting state plus fuel:
  // a missing or dead player silences it (match end below re-silences).
  const jetPlayer = world.players[0];
  const jetting =
    jetPlayer !== undefined &&
    jetPlayer.alive &&
    jetPlayer.jetting === true;
  const fuelRatio =
    jetPlayer === undefined
      ? 0
      : Math.min(1, Math.max(0, jetPlayer.fuel / JETPACK_FUEL_MAX));
  setJetting(jetting, fuelRatio);
  const kills = killsFromDiff(
    prevScores,
    world.scores,
    prevAlive,
    world.players.map((p) => p.alive),
  );
  for (const kill of kills) {
    const killer =
      kill.killerId === null
        ? null
        : playerName(kill.killerId, cachedProfile.name);
    if (kill.victimId === 0) {
      lastLocalKiller = killer;
    }
    while (deaths.length < world.players.length) {
      deaths.push(0);
    }
    deaths[kill.victimId] = (deaths[kill.victimId] ?? 0) + 1;
  }
  // Match-end stinger plays once on the matchEnd edge (not on the sticky
  // matchOver flag); the jet loop is silenced with the final whistle.
  // Progression awards once on the same authoritative edge: the local
  // kill count plus the win/complete bonuses persist to the profile and
  // repaint the menu badge (the sticky matchOver flag below cannot
  // double-award: running flips false and the loop stops stepping).
  if (events.includes("matchEnd")) {
    playMatchEnd();
    playEndStinger();
    setJetting(false, 0);
    try {
      const ids = world.players.map((p) => p.id);
      const win = standingsFor(world.scores, ids)[0] === 0;
      const localKills = world.scores[0] ?? 0;
      const next = awardMatchXp(loadProfile(storage), {
        win,
        kills: localKills,
        completed: true,
      });
      saveProfile(storage, next);
      cachedProfile = next;
      updateProfileBadge(document, next);
      // Daily challenges (issue #211): a win row completes only on a
      // win in its running setup; due rewards auto-award
      // once via their claimed flags (kill rows banked mid-match above
      // re-collect to 0 here by construction).
      try {
        const store = challengeStore();
        if (recordWin(store, { win, map: matchConfig.map })) {
          saveChallenges(storage, store);
          updateChallengesPanel(document, store);
        }
        bankChallengeXp(store);
      } catch {
        // Challenge banking best-effort: the end screen still shows.
      }
      // Map best (issue #316): persist the local player's max kills for
      // the running arena so the carousel repaint shows `Best: N`.
      try {
        recordBestScore(storage, matchConfig.map, localKills);
      } catch {
        // Best-score persistence best-effort: the end screen still shows.
      }
    } catch {
      // Progression best-effort: the end screen still shows.
    }
  }
  if (events.includes("matchEnd") || world.matchOver) {
    running = false;
    window.__game.state = "over";
    showEndScreen();
  }
  return events;
}

function frame(now: number): void {
  if (!running || world === null) {
    return;
  }
  // Gamepad auto-detect: polled every animation frame so a late-plugged
  // (or virtual) controller toasts within a frame of arrival.
  checkGamepadToast();
  const dt = Math.min(MAX_FRAME_DT, Math.max(0, (now - last) / 1000));
  last = now;
  accumulator += dt;
  let steps = 0;
  const eventsThisFrame: string[] = [];
  while (accumulator >= STEP && steps < MAX_STEPS_PER_FRAME) {
    const stepEvents = stepOnce();
    for (const event of stepEvents) {
      eventsThisFrame.push(event);
    }
    if (!running) {
      break;
    }
    accumulator -= STEP;
    steps += 1;
  }
  if (steps >= MAX_STEPS_PER_FRAME) {
    accumulator = 0;
  }
  if (camera === null) {
    camera = createCamera(world.map.widthPixels, world.map.heightPixels, backingW, backingH);
  }
  updateCameraFromLocal(dt);
  refreshAimOrigin();
  if (renderer !== null && camera !== null) {
    // Shaken copy for paint only: the aim origin above stays jitter-free
    // while the drawn frame (and the debug cameraX/Y mirror) kicks.
    const renderCam: Camera = {
      ...camera,
      x: camera.x + camera.shakeX / camera.scale,
      y: camera.y + camera.shakeY / camera.scale,
    };
    renderer.draw(
      world.state,
      world.map,
      renderCam,
      eventsThisFrame,
      shotsThisFrame,
      damagesThisFrame,
      killsThisFrame,
      explodesThisFrame,
      pickupsThisFrame,
    );
  }
  // Authoritative camera probe mirror (zoom multiplier, scale, trauma,
  // screen-px shake, and the clamped world-px view size).
  if (camera !== null) {
    window.__camera = {
      x: camera.x,
      y: camera.y,
      scale: camera.scale,
      zoom: camera.zoom,
      targetZoom: camera.targetZoom,
      trauma: camera.trauma,
      shakeX: camera.shakeX,
      shakeY: camera.shakeY,
      view: viewSize(camera, backingW, backingH),
    };
  }
  shotsThisFrame.length = 0;
  damagesThisFrame.length = 0;
  killsThisFrame.length = 0;
  explodesThisFrame.length = 0;
  pickupsThisFrame.length = 0;
  const local = world.players[0];
  hudFrame += 1;
  if (local !== undefined && hudFrame % 3 === 1) {
    if (local.alive) {
      lastLocalKiller = null;
    }
    updateHud(
      hud,
      {
        hp: local.hp,
        fuel: local.fuel,
        magAmmo: local.magAmmo,
        weaponName: local.weapon,
        grenades: local.grenades ?? 0,
        killedBy: lastLocalKiller,
        scores: world.scores,
        ids: world.players.map((p) => p.id),
        tick: world.tick,
        timeLimitTicks: world.timeLimitTicks,
        localAlive: local.alive,
        respawnTicks: local.respawnTicks,
        thrusting: local.jetting === true,
      },
      cachedProfile.name,
    );
  }
  // Bottom-right weapon module (issue #152): mirrored every
  // animation frame (change-guarded in the binder) so mag and grenade
  // deltas land within a frame, well inside the 500ms probe budget.
  // Floating name tags (issue #153): reconciled every animation frame
  // from the live player rows, gated by the cached setting flag
  // (issue #184: refreshed on toggle/match-start, never read from
  // storage here so the 60 Hz loop stays storage-free).
  if (local !== undefined) {
    updateAmmo(
      {
        module: hud.ammoModule,
        icon: hud.ammoIcon,
        name: hud.ammoName,
        counts: hud.ammoCounts,
        pips: hud.ammoPips,
        mags: hud.ammoMags ?? null,
      },
      {
        magAmmo: local.magAmmo,
        weapon: local.weapon,
        grenades: local.grenades ?? GRENADE_MAX,
      },
    );
    // Per-weapon reticle plus sniper scope (HU-09/HU-11): the skin
    // follows the held weapon every frame (change-guarded inside),
    // and a steadied (crouched) sniper raises the lens overlay.
    updateCrosshairState(
      document,
      local.weapon,
      local.alive === true &&
        isSniperScoped(local.weapon, local.crouching),
    );
  }
  if (world !== null) {
    // Restrained name tags (issue #463): enemy labels cull past 400px
    // from the local-player center, mirroring the pad-label focus block
    // below; without a local player the camera-center fallback inside
    // the binder applies.
    const tagFocus =
      local !== undefined
        ? {
            focusX: local.x + PLAYER_WIDTH / 2,
            focusY:
              local.y +
              (local.crouching
                ? PLAYER_CROUCH_HEIGHT
                : PLAYER_HEIGHT) /
                2,
          }
        : { focusX: undefined, focusY: undefined };
    updateNametags(nametags, {
      players: world.players.map((row, rowIndex) =>
        rowIndex === 0
          ? { ...row, protected: (row.protectionTicks ?? 0) > 0 }
          : row,
      ),
      camera,
      canvasW: backingW,
      canvasH: backingH,
      show: cachedShowNameTags,
      localId: 0,
      localName: cachedProfile.name,
      localPalette: cachedProfile.palette,
      focusX: tagFocus.focusX,
      focusY: tagFocus.focusY,
    });
    // Floating pad labels (issue #154): reconciled every animation
    // frame from the live pickup rows (change-guarded in the binder)
    // so weapon swaps land within a frame, well inside the 500ms probe
    // budget. Issue #393: labels gate on the local-player center plus
    // the held weapon; without a local player the camera-center
    // fallback inside the binder applies.
    if (local !== undefined) {
      const focusHeight = local.crouching
        ? PLAYER_CROUCH_HEIGHT
        : PLAYER_HEIGHT;
      updatePadlabels(padlabels, {
        pickups: world.pickups,
        camera,
        canvasW: backingW,
        canvasH: backingH,
        focusX: local.x + PLAYER_WIDTH / 2,
        focusY: local.y + focusHeight / 2,
        heldWeapon: local.weapon,
      });
    } else {
      updatePadlabels(padlabels, {
        pickups: world.pickups,
        camera,
        canvasW: backingW,
        canvasH: backingH,
      });
    }
  }
  window.__scraplineTick = world.tick;
  // Generative soundtrack tension follows match progress (clock plus
  // the leader's score fraction); best-effort next to the HUD write.
  try {
    let top = 0;
    for (const score of world.scores) {
      if (score > top) {
        top = score;
      }
    }
    setTension01(
      musicTensionFor(world.tick, world.scoreLimit, world.timeLimitTicks, top),
    );
  } catch {
    // Soundtrack best-effort: the sim and HUD still advance.
  }
  // Merge, never replace: the renderer-published probe fields
  // (players, colors, bounds, muzzle) share this same object.
  Object.assign(window.__game, { tick: world.tick });
  if (running) {
    rafId = requestAnimationFrame(frame);
  }
}

/**
 * Paint the end-screen winner banner (SC-09): the trophy well plus the
 * `Winner: X` callout survive standings destruction (which wipes the
 * container text), so both spans are rebuilt here when missing and the
 * label repainted every end. Missing builders are no-ops.
 */
function paintWinner(winnerEl: HTMLElement, label: string): void {
  try {
    const doc = winnerEl.ownerDocument;
    let trophy: HTMLElement | null = null;
    let text: HTMLElement | null = null;
    try {
      trophy = winnerEl.querySelector(":scope > .winner-trophy");
      text = winnerEl.querySelector(":scope > .winner-text");
    } catch {
      trophy = null;
      text = null;
    }
    if (trophy === null && typeof doc?.createElement === "function") {
      try {
        trophy = doc.createElement("span");
        trophy.setAttribute("class", "winner-trophy");
        trophy.setAttribute("aria-hidden", "true");
        trophy.textContent = "\u2605";
        winnerEl.appendChild(trophy);
      } catch {
        trophy = null;
      }
    }
    if (text === null && typeof doc?.createElement === "function") {
      try {
        text = doc.createElement("span");
        text.setAttribute("class", "winner-text");
        winnerEl.appendChild(text);
      } catch {
        text = null;
      }
    }
    if (text !== null) {
      text.textContent = label;
    } else {
      // Span-less shims: the container text still carries the callout.
      winnerEl.textContent = label;
    }
  } catch {
    try {
      winnerEl.textContent = label;
    } catch {
      // Winner paint never gates the standings below.
    }
  }
}

/**
 * Fill the end screen with the winner callout plus a kills/deaths
 * standings table. The standings container is rebuilt when a previous
 * Menu return destroyed it; the overlay persists until the player picks
 * Play again or Menu.
 */
function showEndScreen(): void {
  if (world === null) {
    return;
  }
  while (deaths.length < world.players.length) {
    deaths.push(0);
  }
  const rows = endStandingsRows(
    world.scores,
    deaths,
    world.players.map((p) => p.id),
    cachedProfile.name,
  );
  const winnerEl = document.getElementById("end-winner");
  if (winnerEl instanceof HTMLElement) {
    const winner = rows[0];
    paintWinner(
      winnerEl,
      winner === undefined ? "Winner: -" : `Winner: ${winner.name}`,
    );
  }
  // Rebuild the standings container destroyed on the last Menu return,
  // refreshing the binder handle that still points at the detached node.
  ensureStandings(document);
  try {
    const fresh = document.getElementById("end-standings");
    if (fresh instanceof HTMLElement) {
      hud.endStandings = fresh;
    }
  } catch {
    // Builder-less shims: the previous handle still renders detached.
  }
  if (hud.endStandings !== null) {
    hud.endStandings.replaceChildren();
    const doc = hud.endStandings.ownerDocument;
    const table = doc.createElement("table");
    table.setAttribute("class", "standings");
    const head = doc.createElement("thead");
    const headRow = doc.createElement("tr");
    for (const label of ["#", "Player", "Score", "Kills", "Deaths"]) {
      const cell = doc.createElement("th");
      cell.textContent = label;
      headRow.appendChild(cell);
    }
    head.appendChild(headRow);
    table.appendChild(head);
    const body = doc.createElement("tbody");
    rows.forEach((row, index) => {
      const tr = doc.createElement("tr");
      // SC-08 row states: the local pilot reads the cyan marker while
      // the leader keeps the winner highlight (both when they coincide).
      const base = row.winner ? "standings-row winner" : "standings-row";
      tr.setAttribute("class", row.id === 0 ? `${base} local` : base);
      tr.setAttribute("data-player", String(row.id));
      tr.setAttribute("data-local", row.id === 0 ? "true" : "false");
      const rankCell = doc.createElement("td");
      rankCell.setAttribute("class", "rank");
      rankCell.textContent = String(index + 1);
      tr.appendChild(rankCell);
      const nameCell = doc.createElement("td");
      nameCell.textContent = row.name;
      const scoreCell = doc.createElement("td");
      scoreCell.setAttribute("class", "score");
      scoreCell.textContent = String(row.kills);
      const killsCell = doc.createElement("td");
      killsCell.textContent = String(row.kills);
      const deathsCell = doc.createElement("td");
      deathsCell.textContent = String(row.deaths);
      tr.appendChild(nameCell);
      tr.appendChild(scoreCell);
      tr.appendChild(killsCell);
      tr.appendChild(deathsCell);
      body.appendChild(tr);
    });
    table.appendChild(body);
    hud.endStandings.appendChild(table);
  }
  if (hud.hud !== null) {
    hud.hud.style.display = "none";
  }
  // HU-07 top-centre chip (issue #349): a stage child since the HUD
  // strip only hugs the top-left, so it hides on its own handle.
  const centerGone = hud.center ?? null;
  if (centerGone !== null) {
    centerGone.style.display = "none";
  }
  if (hud.ammoModule !== null) {
    hud.ammoModule.style.display = "none";
  }
  if (hud.respawn !== null) {
    hud.respawn.style.display = "none";
  }
  if (menu instanceof HTMLElement) {
    menu.style.display = "none";
  }
  // Exclusive overlay: only the end screen stays visible (issue #313).
  showOverlay("end-screen");
}

/** Null-safe localStorage surface; null when storage is unavailable. */
function browserStorage(): SetupStorage | null {
  try {
    const ls = window.localStorage;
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
          // Private-mode storage: the match still starts, just not persisted.
        }
      },
    };
  } catch {
    return null;
  }
}

/** Last chosen setup; restart replays it, first visit uses defaults. */
let matchConfig: SetupConfig = { ...DEFAULT_SETUP };
/** Per-bot brains for the running match (index k drives player k + 1). */
let brains: BotBrain[] = [];
/** Cached bot inputs between 12 Hz replans. */
let botCached: WorldInput[] = [];
/** Per-match death counts indexed by player id/position. */
let deaths: number[] = [];
/** Display name of the local player's most recent killer; cleared on respawn. */
let lastLocalKiller: string | null = null;
/** In-memory daily-challenge progress (local-day identity, persisted). */
let challengeState: ChallengeState | null = null;

/**
 * Rollover-safe challenge store: reloads from storage whenever the
 * local day id drifted (a midnight crossing mid-session resets
 * progress). Never throws; falls back to fresh zeros.
 */
function challengeStore(): ChallengeState {
  try {
    const today = dayIdFor();
    if (challengeState !== null && challengeState.dayId === today) {
      return challengeState;
    }
    challengeState = loadChallenges(storage);
    if (challengeState.dayId !== today) {
      challengeState = defaultChallengeState(today);
    }
    return challengeState;
  } catch {
    try {
      challengeState = defaultChallengeState(dayIdFor());
    } catch {
      challengeState = defaultChallengeState("1970-01-01");
    }
    return challengeState;
  }
}

/**
 * Bank freshly completed challenge rewards onto the persisted profile:
 * sums done-but-unclaimed rows (each pays once per day via its claimed
 * flag) and repaints the badge. No-op when nothing newly completed.
 */
function bankChallengeXp(store: ChallengeState): void {
  const due = collectDueXp(store);
  if (due <= 0) {
    return;
  }
  saveChallenges(storage, store);
  updateChallengesPanel(document, store);
  const current = loadProfile(storage);
  const boosted: Profile = { ...current, xp: current.xp + due };
  saveProfile(storage, boosted);
  cachedProfile = boosted;
  updateProfileBadge(document, boosted);
}

/**
 * Optional `?seed=` override for the match seed: a finite int query value
 * wins so harnesses can reload a deterministic scatter layout; absent or
 * corrupt values fall back to the random match seed below.
 */
function matchSeedFromUrl(): number | null {
  try {
    const search = typeof window !== "undefined" ? window.location.search : "";
    if (typeof search !== "string" || search.length < 2) {
      return null;
    }
    const raw = new URLSearchParams(search).get("seed");
    if (raw === null || raw.trim() === "") {
      return null;
    }
    const parsed = Math.floor(Number(raw));
    if (!Number.isFinite(parsed)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/** Hide the menu, build the offline World plus tiered bots, start. */
function startMatch(config: SetupConfig, options?: { persist?: boolean }): void {
  // Gesture unlock: the AudioContext is created/resumed here, never at
  // import time. Click-driven starts unlock autoplay; the load-time
  // auto-join safely yields a suspended context (or null headless) and
  // the one-shot gesture listeners resume it on first input.
  ensureAudioOnGesture();
  playMatchStart();
  startMatchMusic();
  setTension01(0);
  cancelAnimationFrame(rafId);
  const parsed = parseSetup(config);
  matchConfig = parsed;
  window.__matchConfig = {
    bots: parsed.bots,
    tier: parsed.tier,
    map: parsed.map,
  };
  try {
    setCurrentTheme(parsed.map);
  } catch {
    // Headless/shorn theme store: the renderer falls back to __game.theme.
  }
  // Theme-scoped DOM dressing (issue #425): the pad-label rings and
  // menu-adjacent glows ride the per-theme accent tokens below, so the
  // DOM layer matches the graded pack art per arena. Best-effort: a
  // shorn stage keeps the default (kilima) token values.
  try {
    const stage = document.getElementById("stage");
    const name = String(parsed.map ?? "kilima").trim().toLowerCase();
    stage?.setAttribute(
      "data-theme",
      name === "dune" || name === "frostbite" ? name : "kilima",
    );
  } catch {
    // Stage theming best-effort only.
  }
  window.__game = seedGame("playing", parsed.bots + 1, parsed.map);
  const seed = matchSeedFromUrl() ?? Math.floor(Math.random() * SEED_RANGE);
  try {
    const query = setupSearchParams(parsed);
    // Unknown-map preservation (issue #319 acceptance `?map=arena2`):
    // the sim still runs the kilima fallback, but the live URL keeps
    // the verbatim map string so a reload still reads `map=arena2` in
    // the query and the setup panel keeps the verbatim selection.
    let outQuery = query;
    try {
      const raw = rawMapFromUrl();
      if (raw !== null && !(MAP_LIST as readonly string[]).includes(raw.trim().toLowerCase())) {
        outQuery = query.replace(/map=[^&]*/, `map=${encodeURIComponent(raw.trim())}`);
      }
    } catch {
      // Query preservation best-effort: the normalized query still lands.
    }
    // The seed rides the URL so a reload replays the same match seed
    // (and the same scatter layout) instead of rolling a fresh one.
    // Preserve the live hash so a `#setup` deep-link survives the
    // auto-join rewrite (issue #319 hash routes share the query).
    let suffix = "";
    try {
      const hash =
        typeof window !== "undefined" ? window.location.hash : "";
      if (typeof hash === "string" && hash !== "") {
        suffix = hash.startsWith("#") ? hash : `#${hash}`;
      }
    } catch {
      // Hash preservation best-effort: the query still lands.
    }
    window.history.replaceState(null, "", `${window.location.pathname}?${outQuery}&seed=${seed}${suffix}`);
  } catch {
    // Non-http hosts (file://): the mirror still carries the config.
  }
  if (options?.persist !== false) {
    saveSetup(browserStorage(), parsed);
  }
  // Seeded enemy identity plus the local persisted pick: merged, never
  // replacing window.__game, so tick/state probes survive the publish.
  // Cosmetics locker (issue #212): the equipped locker row owns the
  // local soldier accent (helmet tint); the legacy cosmetics pick is
  // the fallback when no locker row resolves. The accent override is
  // applied before the first draw so both backends tint identically.
  const enemyCosmetics = enemyCosmeticsFor(seed, parsed.bots);
  let playerCosmetics = loadCosmetics(browserStorage());
  try {
    const lockerId = loadLockerSelection(browserStorage());
    const lockerItem = lockerItemFor(lockerId) ?? lockerItemFor(DEFAULT_LOCKER_ID);
    if (lockerItem !== undefined) {
      setLocalAccent(lockerItem.palette);
      playerCosmetics = {
        helmet: lockerItem.helmet as typeof playerCosmetics.helmet,
        visor: lockerItem.visor as typeof playerCosmetics.visor,
        palette: lockerItem.palette,
      };
      try {
        saveCosmetics(browserStorage(), playerCosmetics);
      } catch {
        // Legacy sync best-effort: the __game mirror below still lands.
      }
    }
  } catch {
    // Locker unreadable: the legacy cosmetics pick stands.
  }
  Object.assign(window.__game, { enemyCosmetics, playerCosmetics });
  const rows = mapRowsFor(parsed.map);
  const match = rows !== null ? new World({ seed, map: rows }) : new World({ seed });
  // Clustered spawns inside one camera view; index 0 stays the local player.
  for (const x of matchSpawnXs(match.map.widthPixels, parsed.bots + 1)) {
    match.addPlayer({ x });
  }
  brains = [];
  for (let i = 0; i < parsed.bots; i += 1) {
    brains.push(
      new BotBrain({ tier: parsed.tier, seed: seed + i + 1, id: i + 1 }),
    );
  }
  botCached = brains.map((brain, k) => brain.tick(match, k + 1));
  world = match;
  window.__scraplineWorld = world;
  hud = buildHud(document);
  // Pixel-pack HUD frame (issue #270): re-stamp the fresh handles so
  // the new match opens on the `ui.*` tiles (updateHud re-stamps the
  // same keys change-guarded every 3rd frame thereafter).
  try {
    applyHudChrome(hud);
  } catch {
    // Chrome stamping best-effort: the HUD digits still mirror.
  }
  nametags = buildNametags(document);
  // Backstop (issue #184): pick up a mid-session external write to the
  // persisted name-tag flag at match start; steady-state frames use the
  // cache without touching storage.
  refreshShowNameTags();
  // Same backstop for the shake comfort level (issue #417).
  refreshShakeScale();
  // Menu profile edits land in storage via the binder; re-read them here
  // so the opening nametags already carry the fresh pilot name.
  refreshCachedProfile();
  padlabels = buildPadlabels(document);
  // Exclusive overlays: every overlay id (including #end-screen) hides
  // before the HUD returns, never just the end screen (issue #313).
  for (const overlayId of OVERLAY_IDS) {
    hideOverlay(overlayId);
  }
  if (hud.hud !== null) {
    hud.hud.style.display = "";
  }
  const centerBack = hud.center ?? null;
  if (centerBack !== null) {
    centerBack.style.display = "";
  }
  if (hud.ammoModule !== null) {
    hud.ammoModule.style.display = "";
  }
  if (hud.killfeed !== null) {
    hud.killfeed.replaceChildren();
  }
  deaths = new Array(match.players.length).fill(0);
  lastLocalKiller = null;
  camera = createCamera(world.map.widthPixels, world.map.heightPixels, backingW, backingH);
  window.__camera = {
    x: camera.x,
    y: camera.y,
    scale: camera.scale,
    zoom: camera.zoom,
    targetZoom: camera.targetZoom,
    trauma: camera.trauma,
    shakeX: camera.shakeX,
    shakeY: camera.shakeY,
    view: viewSize(camera, backingW, backingH),
  };
  // Snap the fresh camera onto the local player so the match opens
  // framed (updateCamera eases 10%/frame; ~120 steps converges fully).
  const local = world.players[0];
  if (local !== undefined) {
    const target = cameraTarget(
      local.x + PLAYER_WIDTH / 2,
      local.y + PLAYER_HEIGHT / 2,
      local.aim,
    );
    for (let i = 0; i < 120; i += 1) {
      updateCamera(
        camera,
        target.x,
        target.y,
        world.map.widthPixels,
        world.map.heightPixels,
        1 / 60,
        backingW,
        backingH,
      );
    }
  }
  if (menu instanceof HTMLElement) {
    menu.style.display = "none";
  }
  refreshAimOrigin();
  window.__scraplineTick = 0;
  accumulator = 0;
  hudFrame = 0;
  lastHitBundleAtMs = -Infinity;
  last = performance.now();
  running = true;
  rafId = requestAnimationFrame(frame);
}

const storage = browserStorage();
matchConfig = loadSetup(storage);
const setupBinder = bindSetup(document, storage, (config: SetupConfig) => {
  startMatch(config);
});
const settingsBinder = bindSettings(document, storage);
// Seed the frame-loop name-tag cache once at boot (issue #184): the
// persisted default/ON fallback is captured here, before the first
// frame() — the 60 Hz loop below never touches storage itself.
refreshShowNameTags();
// Seed the frame-loop shake comfort cache once at boot (issue #417).
refreshShakeScale();
// Local profile editor plus the `Lv N` menu badge (issue #210): prefill
// from storage, persist edits, repaint the badge, and keep the
// frame-loop cache fresh via the change callback. Never gates boot.
refreshCachedProfile();
try {
  void bindProfile(document, storage, (next) => {
    cachedProfile = next;
  });
} catch {
  // Editor optional: defaults still render as You / Lv 1.
}
// Animated menu art scene plus the Quick Play summary chip (issue
// #155): owns the #menu-scene hover loop and repaints the chip from
// the live setup (stepper readout, pressed buttons, URL, storage)
// every 100ms, well inside the 500ms probe budget. Canvas backdrop
// stays owned by the match renderer; the soldier rides above it.
const menuScene = bindMenuScene(document, storage);
void menuScene;
// Pixel-pack menu chrome (issue #270): stamp the menu/setup panels
// plus every menu button with their `ui.*` tiles and wire the hover
// swaps; bitmap digits and the scene hover loop stay untouched.
try {
  bindMenuChrome(document);
} catch {
  // Chrome optional: the menu still binds above.
}
// Honest-mode online room (issue #216): `Play online` hides the menu,
// hellos the same-origin /room endpoint, sends quantized inputs at
// 60 Hz, and paints snapshot-interpolated states through the live
// renderer with no local prediction. The offline frame loop is parked
// while a session owns the canvas (mirrors the matchEnd edge above).
try {
  void bindOnline(document, {
    getRenderer: () => renderer,
    getView: () => matchConfig.map,
    // Roster identity (issue #217): the persisted pilot name hellos
    // with the session so the server roster reads Alice/Bob and every
    // remote soldier renders its server nametag.
    getName: () => cachedProfile.name,
    sampleInput: () => {
      const intent = localInput();
      return { moveX: intent.moveX, aim: intent.aim, buttons: intent.buttons };
    },
    onStart: () => {
      running = false;
      cancelAnimationFrame(rafId);
      // The handshake landed: the connecting card stands down.
      try {
        netStatus?.hide();
      } catch {
        // Card optional: the session already owns the renderer.
      }
    },
    onStop: () => {
      // Session torn down: never leave the card stranded.
      try {
        netStatus?.hide();
      } catch {
        // Card optional: the menu restore below still lands.
      }
    },
  });
} catch {
  // Online entry optional: offline Quick Play still boots.
}
// Map carousel with live headless thumbnails (issue #156): builds one
// card per arena inside #menu, paints each thumbnail synchronously
// from core map data, and persists card clicks as the setup default so
// Quick Play loads the selected map. Arrows, dots, and arrow keys cycle
// the same selection (issue #348). Never gates boot: a shorn DOM or
// missing 2d context degrades to unpainted cards.
try {
  void bindCarousel(document, storage);
} catch {
  // Carousel optional: Quick Play still loads the stored setup.
}
// Menu art readiness gate (issue #348): preload the sliced ME-* plates
// and stamp menu-art-ready on #menu so the fallbacks swap to art.
// Never gates boot: missing art keeps the text treatments.
try {
  void bindMenuArt(document);
} catch {
  // Art optional: the menu still binds above.
}
// Rotating menu tips (issue #157): one small mechanics line under the
// menu buttons, advancing every 10s with a fade while the menu is
// visible (paused while hidden). Never gates boot.
try {
  void bindMenuTips(document);
} catch {
  // Tips optional: the static skeleton already names a mechanic.
}
// Sliced icon wells (issue #351): populate every static `<img data-src>`
// well so live DOM carries the atlas PNG while the source HTML stays
// bundler-invisible (Vite would otherwise flatten them to dist/assets).
// Never gates boot.
try {
  void retrofitStaticIcons(document);
} catch {
  // Static wells optional: dynamic builders still paint their icons.
}
// Daily challenges panel (issue #211, five rows since issue #350):
// fixed local-day set progressed from sim kill/match-end edges with
// one-shot XP banking. Never gates boot.
try {
  void bindChallenges(document, storage);
} catch {
  // Challenges optional: the static skeleton still lists the rows.
}
/**
 * Paint the setup arena thumbnails (SC-02): one headless map render
 * per `[data-setup-thumb]` canvas behind the map pick buttons.
 * Missing canvases or headless 2d contexts are no-ops; never throws.
 */
function paintSetupThumbs(): void {
  try {
    const thumbs = document.querySelectorAll("[data-setup-thumb]");
    for (let i = 0; i < thumbs.length; i += 1) {
      const thumb = thumbs[i];
      try {
        if (!(thumb instanceof HTMLCanvasElement)) {
          continue;
        }
        const map = thumb.getAttribute("data-setup-thumb") ?? "kilima";
        const ctx = thumb.getContext("2d");
        if (ctx === null) {
          continue;
        }
        paintMapThumbnail(ctx, map, thumb.width, thumb.height);
      } catch {
        // One bad canvas never blocks the rest.
      }
    }
  } catch {
    // Thumbs decorative: the map buttons still select.
  }
}
// Connecting / error card (issue #350, SC-10): the small centred card
// behind the online handshake. Cancel hides it; Retry hides it and
// re-fires the online join. Never gates boot.
let netStatus: {
  connecting(): unknown;
  error(detail?: unknown): unknown;
  hide(): void;
} | null = null;
try {
  netStatus = bindNetStatus(document, () => {
    try {
      document.getElementById("play-online")?.click();
    } catch {
      // Retry best-effort: the card already hid.
    }
  });
} catch {
  netStatus = null;
}
// The online join raises the connecting card while the handshake runs;
// the session onStart/onStop above stands it back down.
const playOnlineButton = document.getElementById("play-online");
if (playOnlineButton instanceof HTMLButtonElement) {
  playOnlineButton.addEventListener("click", () => {
    try {
      netStatus?.connecting();
    } catch {
      // Card optional: the session still starts underneath.
    }
  });
}
// Cosmetics locker (issue #212): level/challenge-gated grid with the
// setup-reused preview; equips persist to `scrapline.cosmetic` and own
// the local soldier accent at the next match start. Never gates boot.
try {
  const locker = bindLocker(document, storage);
  void locker;
  // Apply the stored pick before the first draw so a reloaded equip
  // tints the opening match without waiting for a locker click.
  try {
    const item = lockerItemFor(loadLockerSelection(storage));
    if (item !== undefined) {
      setLocalAccent(item.palette);
    }
  } catch {
    // Accent seeding best-effort: startMatch re-applies it anyway.
  }
} catch {
  // Locker optional: the static skeleton still lists the rows.
}
// The F key and the Settings button share one persisted toggle path.
fullscreenToggle = () => {
  void settingsBinder.toggleFullscreen();
};
// The settings slider stays the single volume surface: seed the engine
// gain from the persisted volume and track the slider live (0 mutes).
setVolume(settingsBinder.volume);
// The music slider stays the single music surface: seed the generative
// bus from the persisted music volume (0 silences, never suspends).
setMusicVolume(settingsBinder.music);
// The quality button owns storage + label (bindSettings); forward the
// persisted level to the live renderer after every toggle.
const qualityButton = document.getElementById("btn-quality");
if (qualityButton instanceof HTMLButtonElement) {
  qualityButton.addEventListener("click", () => {
    if (renderer !== null) {
      try {
        renderer.setQuality(loadQuality(storage));
      } catch {
        // Storage unreadable mid-toggle: keep the renderer level.
      }
    }
  });
}
const volumeSlider = document.getElementById("volume");
// The name-tags button owns storage + label (bindSettings); refresh the
// frame-loop cache after every toggle (issue #184). This listener is
// attached after bindSettings, so the binder-owned toggle (which
// persists synchronously) has already run and the next frame sees it.
const nametagsButton = document.getElementById("btn-nametags");
if (nametagsButton instanceof HTMLButtonElement) {
  nametagsButton.addEventListener("click", () => {
    refreshShowNameTags();
  });
}
// The shake button owns storage + label (bindSettings); refresh the
// frame-loop cache after every toggle (issue #417). Attached after
// bindSettings, so the binder-owned toggle (which persists
// synchronously) has already run and the next frame sees it.
const shakeButton = document.getElementById("btn-shake");
if (shakeButton instanceof HTMLButtonElement) {
  shakeButton.addEventListener("click", () => {
    refreshShakeScale();
  });
}
if (volumeSlider instanceof HTMLInputElement) {
  volumeSlider.addEventListener("input", () => {
    setVolume(parseVolume(volumeSlider.value));
  });
}
const musicSlider = document.getElementById("music-volume");
if (musicSlider instanceof HTMLInputElement) {
  musicSlider.addEventListener("input", () => {
    setMusicVolume(parseVolume(musicSlider.value));
  });
}
// Autoplay-guard fallback: unlock on the first gesture even outside
// startMatch (creation still only ever happens in a gesture stack).
// The same gesture starts the loop for the live state: the auto-join
// match is already running underneath, otherwise the menu loop plays.
function unlockMusicForState(): void {
  if (running && world !== null && !world.matchOver) {
    startMatchMusic();
  } else {
    startMenuMusic();
  }
}
window.addEventListener(
  "pointerdown",
  () => {
    ensureAudioOnGesture();
    unlockMusicForState();
  },
  { once: true },
);
window.addEventListener(
  "keydown",
  () => {
    ensureAudioOnGesture();
    unlockMusicForState();
  },
  { once: true },
);

/**
 * Reveal a menu overlay exclusively: every other overlay id hides
 * first, so only one overlay is ever visible (issue #313). Missing
 * elements are no-ops.
 */
function showOverlay(id: string): void {
  showOnly(document, id);
}

/** Hide a menu overlay by id; missing elements are no-ops. */
function hideOverlay(id: string): void {
  const overlay = document.getElementById(id);
  if (overlay instanceof HTMLElement) {
    overlay.style.display = "none";
  }
}

/**
 * Reset the menu column scroll (issue #359): returning to the menu
 * re-shows the title at the top even after opening a low button
 * scrolled it out of view. Null-safe; never throws.
 */
function resetMenuScroll(): void {
  try {
    const column = document.querySelector(".menu-column");
    if (column instanceof HTMLElement) {
      column.scrollTop = 0;
    }
  } catch {
    // Scroll reset best-effort: the menu still shows.
  }
}

const quickPlayButton = document.getElementById("quick-play");
if (quickPlayButton instanceof HTMLButtonElement) {
  quickPlayButton.addEventListener("click", () => {
    startMatch(loadSetup(storage));
  });
}

if (playButton instanceof HTMLButtonElement) {
  playButton.addEventListener("click", () => {
    if (menu instanceof HTMLElement) {
      menu.style.display = "none";
    }
    showOnly(document, "setup");
    setupBinder.show();
    // SC-02 arena thumbnails paint behind the map picks.
    paintSetupThumbs();
  });
}

const settingsOpen = document.getElementById("settings-open");
if (settingsOpen instanceof HTMLButtonElement) {
  settingsOpen.addEventListener("click", () => {
    if (menu instanceof HTMLElement) {
      menu.style.display = "none";
    }
    showOnly(document, "settings");
    settingsBinder.show();
  });
}

const settingsClose = document.getElementById("settings-close");
/** Shared settings dismiss: hide the overlay, reveal the menu. */
function dismissSettings(): void {
  try {
    settingsBinder.hide();
  } catch {
    // Hide best-effort: the menu still shows.
  }
  if (menu instanceof HTMLElement) {
    menu.style.display = "";
  }
  resetMenuScroll();
}
if (settingsClose instanceof HTMLButtonElement) {
  settingsClose.addEventListener("click", () => {
    dismissSettings();
  });
}
// Settings primary action (issue #350): Done mirrors the head close.
const settingsDone = document.getElementById("settings-done");
if (settingsDone instanceof HTMLButtonElement) {
  settingsDone.addEventListener("click", () => {
    dismissSettings();
  });
}
// Settings reset (issue #350): restore the first-visit defaults,
// persist them, and repaint the sliders plus toggle plates.
const settingsReset = document.getElementById("settings-reset");
if (settingsReset instanceof HTMLButtonElement) {
  settingsReset.addEventListener("click", () => {
    try {
      saveVolume(storage, DEFAULT_VOLUME);
      saveMusicVolume(storage, DEFAULT_MUSIC_VOLUME);
      saveFullscreen(storage, false);
      saveQuality(storage, DEFAULT_QUALITY);
      saveShowNameTags(storage, DEFAULT_SHOW_NAME_TAGS);
      settingsBinder.show();
      setVolume(DEFAULT_VOLUME);
      setMusicVolume(DEFAULT_MUSIC_VOLUME);
    } catch {
      // Reset best-effort: the panel already shows.
    }
  });
}

const howtoOpen = document.getElementById("howto-open");
if (howtoOpen instanceof HTMLButtonElement) {
  howtoOpen.addEventListener("click", () => {
    if (menu instanceof HTMLElement) {
      menu.style.display = "none";
    }
    showOverlay("howto");
  });
}

const howtoClose = document.getElementById("howto-close");
/** Shared How-to dismiss: hide the overlay, reveal the menu. */
function dismissHowto(): void {
  hideOverlay("howto");
  if (menu instanceof HTMLElement) {
    menu.style.display = "";
  }
  resetMenuScroll();
}
if (howtoClose instanceof HTMLButtonElement) {
  howtoClose.addEventListener("click", () => {
    dismissHowto();
  });
}
// How-to primary action (issue #350): Got it mirrors the head close.
const howtoDone = document.getElementById("howto-done");
if (howtoDone instanceof HTMLButtonElement) {
  howtoDone.addEventListener("click", () => {
    dismissHowto();
  });
}

// Panel header closes (issue #319): each overlay carries an h2 plus a
// `.panel-close` button that returns to the menu synchronously, well
// inside the 500ms probe budget. The shared router delegation below
// owns the actual hide/show; these direct handlers keep the legacy
// `settings-close`/`howto-close` wiring shape for the layer tests and
// preserve the query string while clearing the hash.
function closePanelToMenu(id: string): void {
  hideOverlay(id);
  if (menu instanceof HTMLElement) {
    menu.style.display = "";
  }
  resetMenuScroll();
  try {
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${window.location.search}`,
    );
  } catch {
    try {
      window.location.hash = "";
    } catch {
      // Hash clear best-effort: the menu already shows.
    }
  }
}
const setupClose = document.getElementById("setup-close");
if (setupClose instanceof HTMLButtonElement) {
  setupClose.addEventListener("click", () => {
    setupBinder.hide();
    closePanelToMenu("setup");
  });
}
const challengesClose = document.getElementById("challenges-close");
if (challengesClose instanceof HTMLButtonElement) {
  challengesClose.addEventListener("click", () => {
    closePanelToMenu("challenges");
  });
}
// Challenges primary action (issue #350): Done mirrors the head close.
const challengesDone = document.getElementById("challenges-done");
if (challengesDone instanceof HTMLButtonElement) {
  challengesDone.addEventListener("click", () => {
    closePanelToMenu("challenges");
  });
}
const lockerClose = document.getElementById("locker-close");
if (lockerClose instanceof HTMLButtonElement) {
  lockerClose.addEventListener("click", () => {
    closePanelToMenu("locker");
  });
}
// Hash routes keep the query string intact: opening via button also
// stamps the hash so deep-links (`#setup`, `#challenges`, ...) and
// button opens stay in sync without adding history entries.
function stampHash(route: OverlayRoute): void {
  try {
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${window.location.search}#${route}`,
    );
  } catch {
    // Hash stamp best-effort: the overlay already shows.
  }
}
// Overlay hash router (issue #319): `#setup`/`#settings`/`#howto`/
// `#challenges`/`#locker` show their Panel overlay exclusively while
// preserving `?bots=&tier=&map=` query behavior. Unknown or empty
// hashes leave the running match untouched. Never throws.
function applyHashRoute(): OverlayRoute | null {
  try {
    const route = routeFromHash(
      typeof window !== "undefined" ? window.location.hash : "",
    );
    if (route === null) {
      return null;
    }
    if (menu instanceof HTMLElement) {
      menu.style.display = "none";
    }
    showOnly(document, route);
    if (route === "setup") {
      setupBinder.show();
      paintSetupThumbs();
    } else if (route === "settings") {
      settingsBinder.show();
    } else if (route === "challenges") {
      try {
        updateChallengesPanel(document, challengeStore());
      } catch {
        // Panel repaint best-effort: the overlay still shows.
      }
    } else if (route === "locker") {
      try {
        updateLockerPanel(
          document,
          lockerLevel(storage),
          loadChallenges(storage),
          loadLockerSelection(storage),
        );
      } catch {
        // Panel repaint best-effort: the overlay still shows.
      }
    }
    return route;
  } catch {
    return null;
  }
}
try {
  window.addEventListener("hashchange", () => {
    applyHashRoute();
  });
} catch {
  // Hash listener best-effort: direct opens still land.
}
// Shared close delegation: any `.panel-close` click closes to the menu
// synchronously (direct handlers above stay for the layer-test shape).
try {
  bindOverlayRouter(document, {
    show: (id: string) => {
      showOnly(document, id);
    },
    hide: (id: string) => {
      hideOverlay(id);
    },
    showMenu: () => {
      if (menu instanceof HTMLElement) {
        menu.style.display = "";
      }
      resetMenuScroll();
    },
    hideMenu: () => {
      if (menu instanceof HTMLElement) {
        menu.style.display = "none";
      }
    },
    onRoute: (route: OverlayRoute) => {
      if (route === "setup") {
        setupBinder.show();
      } else if (route === "settings") {
        settingsBinder.show();
      }
    },
  });
} catch {
  // Router delegation best-effort: direct handlers still close.
}

// Button-to-hash sync (issue #319): opening via click also stamps the
// hash so the URL stays deep-linkable while preserving the query string.
// Separate listeners keep the layer-test wiring slices above intact.
try {
  if (playButton instanceof HTMLButtonElement) {
    playButton.addEventListener("click", () => {
      stampHash("setup");
    });
  }
} catch {
  // Stamp best-effort: the overlay already shows.
}
try {
  if (settingsOpen instanceof HTMLButtonElement) {
    settingsOpen.addEventListener("click", () => {
      stampHash("settings");
    });
  }
} catch {
  // Stamp best-effort only.
}
try {
  if (howtoOpen instanceof HTMLButtonElement) {
    howtoOpen.addEventListener("click", () => {
      stampHash("howto");
    });
  }
} catch {
  // Stamp best-effort only.
}
// Challenges/Locker overlays (issue #319): the menu buttons open the
// Panel overlays exclusively (the inner `#challenges-panel` toggle owned
// by bindChallenges/bindLocker stays for backward compat, but the menu
// hides so the overlay reads as the surface). Never throws.
try {
  const challengesOpen = document.getElementById("challenges-open");
  if (challengesOpen instanceof HTMLButtonElement) {
    challengesOpen.addEventListener("click", () => {
      if (menu instanceof HTMLElement) {
        menu.style.display = "none";
      }
      showOnly(document, "challenges");
      try {
        updateChallengesPanel(document, challengeStore());
      } catch {
        // Repaint best-effort: the overlay still shows.
      }
      stampHash("challenges");
    });
  }
} catch {
  // Challenges open best-effort: the hash route still lands.
}
try {
  const lockerOpen = document.getElementById("locker-open");
  if (lockerOpen instanceof HTMLButtonElement) {
    lockerOpen.addEventListener("click", () => {
      if (menu instanceof HTMLElement) {
        menu.style.display = "none";
      }
      showOnly(document, "locker");
      try {
        updateLockerPanel(
          document,
          lockerLevel(storage),
          loadChallenges(storage),
          loadLockerSelection(storage),
        );
      } catch {
        // Repaint best-effort: the overlay still shows.
      }
      stampHash("locker");
    });
  }
} catch {
  // Locker open best-effort: the hash route still lands.
}
const restartButton = document.getElementById("restart");
if (restartButton instanceof HTMLButtonElement) {
  restartButton.addEventListener("click", () => {
    startMatch(matchConfig);
  });
}

const endMenuButton = document.getElementById("end-menu");
/** Shared Menu return from the end screen (Play-again sibling).
 * Destroys (never hides) the stale standings so no `standings`
 * substring survives in body HTML, then shows the menu exclusively. */
function returnToMenuFromEnd(): void {
  try {
    destroyStandings(document);
  } catch {
    // Destruction best-effort: the menu still shows.
  }
  for (const overlayId of OVERLAY_IDS) {
    hideOverlay(overlayId);
  }
  if (menu instanceof HTMLElement) {
    menu.style.display = "";
  }
  resetMenuScroll();
  // Back on the menu: the calm loop resumes behind the overlay.
  try {
    startMenuMusic();
  } catch {
    // Soundtrack best-effort: the menu still shows.
  }
  // Daily challenges (issue #211): a midnight crossing while the
  // end screen sat open resets the rows before the panel reopens.
  try {
    updateChallengesPanel(document, challengeStore());
  } catch {
    // Panel optional: the menu still shows.
  }
}
if (endMenuButton instanceof HTMLButtonElement) {
  endMenuButton.addEventListener("click", () => {
    returnToMenuFromEnd();
  });
}
// End-screen head close (issue #350): the skeleton close mirrors the
// Menu footer action, so keyboard/AT users keep one dismiss path.
const endCloseButton = document.getElementById("end-close");
if (endCloseButton instanceof HTMLButtonElement) {
  endCloseButton.addEventListener("click", () => {
    returnToMenuFromEnd();
  });
}

// Viewport-fill before the first frame (issue #459) so probes read the
// full-window CSS box synchronously on load (the async renderer
// continuation re-applies density plus backing once the backend exists).
applyResponsiveSize();
// Aim origin in CSS pixels (rect-based) before the first event or frame.
refreshAimOrigin();
refreshInput();
// Offline-first PWA (issue #159): register the service worker behind
// the loading screen. Fire-and-forget by contract — the helper resolves
// false (warn-only) instead of rejecting, so boot never blocks on it.
void registerServiceWorker().catch(() => {
  // Unreachable by contract (already warned inside); guards the type.
});

/**
 * Explicit match-query gate (issue #414): a plain `/` load (including
 * `?seed=`-only or hash-only loads) stays on the menu with no match
 * started. Only a URL that explicitly asks for a match — a `bots`,
 * `tier`, or `map` key present in the query string, even empty/invalid
 * (value validation still falls back per field via `parseSetup`) —
 * auto-joins. DOM-free and never throwing so boot never blocks on it.
 */
function hasExplicitSetupQuery(): boolean {
  try {
    if (typeof window === "undefined") {
      return false;
    }
    const search = window.location.search;
    if (typeof search !== "string" || search.length < 2) {
      return false;
    }
    const query = new URLSearchParams(search);
    return (
      query.get("bots") !== null ||
      query.get("tier") !== null ||
      query.get("map") !== null
    );
  } catch {
    return false;
  }
}
/**
 * Auto-join setup: the walking-skeleton 1-bot kilima default, overridden
 * by a valid `?map=` (`?bots=&tier=&map=`) query so harnesses can load an
 * arena directly via URL. Invalid values fall back per field.
 */
function autoJoinSetup(): SetupConfig {
  const fallback: SetupConfig = { bots: 1, tier: "normal", map: "kilima" };
  try {
    const search =
      typeof window !== "undefined" ? window.location.search : "";
    if (typeof search !== "string" || search.length < 2) {
      return fallback;
    }
    const query = new URLSearchParams(search);
    const rawMap = query.get("map");
    const rawBots = query.get("bots");
    const rawTier = query.get("tier");
    if (rawMap === null && rawBots === null && rawTier === null) {
      return fallback;
    }
    const parsed = parseSetup({
      bots: rawBots === null ? 1 : Number(rawBots),
      tier: rawTier,
      map: rawMap,
    });
    if (rawBots === null) {
      parsed.bots = 1;
    }
    if (rawTier === null) {
      parsed.tier = "normal";
    }
    return parsed;
  } catch {
    return fallback;
  }
}

// Boot gate (issue #414): a plain load stays on the menu (`window.__game`
// keeps its `menu` seed above, `#menu` visible, `#hud` hidden). Only an
// explicit match query (`?bots=`/`?tier=`/`?map=`) auto-joins, preserving
// the harness/probe contract. The setup screen keeps its own persisted
// defaults; this auto-join never writes them (`persist: false`).
if (hasExplicitSetupQuery()) {
  startMatch(autoJoinSetup(), { persist: false });
}
// Hash deep-link (issue #319): a `#setup`/`#settings`/`#howto`/
// `#challenges`/`#locker` hash on load shows that Panel overlay over the
// menu (or over the auto-joined match for an explicit-query load) while
// keeping `?map=` query behavior.
try {
  applyHashRoute();
} catch {
  // Deep-link best-effort: the match still runs.
}
