// Animated menu art scene plus the Quick Play summary chip. Pure math
// (hover loop, chip text) stays DOM-free and unit-testable under node;
// the thin binder mirrors the setup.ts/hud.ts pattern (null-safe byId
// lookups, missing elements are no-ops, listeners attach once). The
// scene reuses the theme backdrop palette (view/backdrop.ts) and the
// soldier accent source (view/soldier.ts) so the menu soldier and the
// match sprites stay on the same team colors by construction. The
// soldier itself is a DOM figure above the canvas: the match canvas
// keeps painting the theme backdrop behind the semi-transparent menu
// overlay, while this loop bobs the jet-hover figure every frame.

import {
  MATCH_SCORE_LIMIT,
  MATCH_TIME_LIMIT_TICKS,
  TICK_HZ,
} from "../../../core/src/constants";
import { backdropPaletteFor } from "../view/backdrop";
import {
  MAP_LIST,
  TIER_LIST,
  loadSetup,
  parseSetup,
  type SetupConfig,
  type SetupMap,
  type SetupStorage,
} from "../setup";

/** Jet-hover peak offset from the rest pose in CSS px (>= 6px probe). */
export const MENU_HOVER_AMPLITUDE_PX = 14;
/** Jet-hover loop period in ms (1.5s samples land on opposite phases). */
export const MENU_HOVER_PERIOD_MS = 2000;
/** Quick Play chip element id (child of #quick-play). */
export const MENU_CHIP_ID = "quick-play-chip";
/** Menu scene container id (child of #menu). */
export const MENU_SCENE_ID = "menu-scene";
/** Hovering soldier figure id (child of the scene container). */
export const MENU_SOLDIER_ID = "menu-soldier";
/** Jet-flame flicker element id (child of the soldier figure). */
export const MENU_FLAME_ID = "menu-flame";
/** Hero portrait element id (child of the soldier figure). */
export const MENU_HERO_IMG_ID = "menu-hero-img";
/** Painted scene layer container id (first child of #menu). */
export const MENU_PAINT_ID = "menu-paint";
/** Scene title element id (the map display name at h1 scale). */
export const MENU_SCENE_TITLE_ID = "menu-scene-title";
/** Scene description element id (the one-line map line). */
export const MENU_SCENE_DESC_ID = "menu-scene-desc";
/** Painted menu backdrop art (the ME-03 plate, staged under ui/). */
export const MENU_SCENE_ART_SRC = "./assets/ui/menu-scene.jpg";
/** Hero art (the ME-08 jet-frame soldier, staged in the atlas). */
export const MENU_HERO_ART_SRC =
  "./assets/atlas/characters/soldier_jump.png";
/** Pointer parallax travel cap in CSS px (few-px drift, fps-safe). */
export const MENU_PARALLAX_MAX_PX = 14;
/** Live chip refresh cadence in ms (well inside the 500ms probe). */
export const MENU_CHIP_POLL_MS = 100;

/**
 * Vertical hover offset in CSS px for a wall-clock timestamp. Sine loop
 * anchored at 0: t=0 reads 0, t=1500ms reads -amplitude, so the
 * 1.5s-spaced capture pair always differs by the full amplitude
 * (14px) on the anchored phase. Non-finite inputs read 0, never NaN.
 */
export function menuHoverOffsetY(nowMs: unknown): number {
  if (typeof nowMs !== "number" || !Number.isFinite(nowMs)) {
    return 0;
  }
  const phase =
    ((nowMs % MENU_HOVER_PERIOD_MS) + MENU_HOVER_PERIOD_MS) %
    MENU_HOVER_PERIOD_MS;
  return (
    MENU_HOVER_AMPLITUDE_PX *
    Math.sin((phase / MENU_HOVER_PERIOD_MS) * Math.PI * 2)
  );
}

/**
 * Absolute soldier screen y for a rest-flow y plus the hover offset.
 * Non-finite rest anchors fall back to the offset alone.
 */
export function menuSoldierScreenY(baseY: unknown, nowMs: unknown): number {
  const offset = menuHoverOffsetY(nowMs);
  if (typeof baseY !== "number" || !Number.isFinite(baseY)) {
    return offset;
  }
  return baseY + offset;
}

/** Skyscrap-style display names per arena (issue #462). */
export const MAP_DISPLAY_NAMES: Record<SetupMap, string> = {
  kilima: "Kilima Outpost",
  dune: "Dune Refinery",
  frostbite: "Frostbite Station",
};

/** One-line scene descriptions per arena (issue #462). */
export const MAP_DESCRIPTIONS: Record<SetupMap, string> = {
  kilima: "Dusk-savanna ruins strung with cranes and acacias.",
  dune: "Sun-baked refinery ruins under a hazy amber sky.",
  frostbite: "Frozen gantries and antennas under polar aurora.",
};

/**
 * Display name for an arena (tolerant; unknown values read kilima).
 * Never throws.
 */
export function mapDisplayNameFor(map: unknown): string {
  try {
    if (typeof map === "string") {
      const key = map.trim().toLowerCase();
      if ((MAP_LIST as readonly string[]).includes(key)) {
        return MAP_DISPLAY_NAMES[key as SetupMap];
      }
    }
  } catch {
    // Tolerant read: the kilima fallback below stands.
  }
  return MAP_DISPLAY_NAMES.kilima;
}

/**
 * One-line scene description for an arena (tolerant; unknown values
 * read the kilima line). Never throws.
 */
export function mapDescriptionFor(map: unknown): string {
  try {
    if (typeof map === "string") {
      const key = map.trim().toLowerCase();
      if ((MAP_LIST as readonly string[]).includes(key)) {
        return MAP_DESCRIPTIONS[key as SetupMap];
      }
    }
  } catch {
    // Tolerant read: the kilima fallback below stands.
  }
  return MAP_DESCRIPTIONS.kilima;
}

/** Minimal rect surface the parallax helper needs. */
export interface ParallaxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Pointer parallax offset for a client point inside a rect: -MAX..MAX
 * per axis from the rect centre (clamped), so the paint layers drift a
 * few px toward the pointer. Degenerate rects and non-finite inputs
 * read {x:0,y:0}. Deterministic: pure math, no DOM, no clock.
 */
export function menuParallaxFor(
  clientX: unknown,
  clientY: unknown,
  rect: ParallaxRect | null | undefined,
): { x: number; y: number } {
  try {
    if (
      typeof clientX !== "number" ||
      !Number.isFinite(clientX) ||
      typeof clientY !== "number" ||
      !Number.isFinite(clientY) ||
      rect === null ||
      rect === undefined ||
      typeof rect !== "object"
    ) {
      return { x: 0, y: 0 };
    }
    const { left, top, width, height } = rect as ParallaxRect;
    for (const dim of [left, top, width, height]) {
      if (typeof dim !== "number" || !Number.isFinite(dim)) {
        return { x: 0, y: 0 };
      }
    }
    if (width <= 0 || height <= 0) {
      return { x: 0, y: 0 };
    }
    const nx = ((clientX - left) / width - 0.5) * 2;
    const ny = ((clientY - top) / height - 0.5) * 2;
    const clamp = (v: number): number => Math.max(-1, Math.min(1, v));
    return { x: clamp(nx) * MENU_PARALLAX_MAX_PX, y: clamp(ny) * MENU_PARALLAX_MAX_PX };
  } catch {
    return { x: 0, y: 0 };
  }
}

/** Match length in whole minutes from the sim time-limit ticks. */
export function menuTimeMinutes(): number {
  const seconds = MATCH_TIME_LIMIT_TICKS / TICK_HZ;
  const minutes = Math.round(seconds / 60);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : 5;
}

/**
 * Quick Play summary chip text for a setup: `3 bots · normal ·
 * first to 25 · 5 min`. Score and length read the sim constants by
 * default (overridable for tests); the bot noun pluralizes.
 */
export function formatQuickPlaySummary(
  config: SetupConfig,
  scoreLimit: number = MATCH_SCORE_LIMIT,
  minutes: number = menuTimeMinutes(),
): string {
  const parsed = parseSetup(config);
  const score =
    typeof scoreLimit === "number" &&
    Number.isFinite(scoreLimit) &&
    scoreLimit > 0
      ? Math.floor(scoreLimit)
      : MATCH_SCORE_LIMIT;
  const mins =
    typeof minutes === "number" && Number.isFinite(minutes) && minutes > 0
      ? Math.floor(minutes)
      : menuTimeMinutes();
  const bots = `${parsed.bots} bot${parsed.bots === 1 ? "" : "s"}`;
  return `${bots} \u00b7 ${parsed.tier} \u00b7 first to ${score} \u00b7 ${mins} min`;
}

/** Minimal text surface for the bots readout. */
interface TextTarget {
  textContent: string | null;
}

/** Minimal attribute surface for tier/map pressed states. */
interface PressedTarget {
  getAttribute(name: string): string | null;
}

/**
 * Read the live bots count: the setup stepper readout (#bots-value)
 * wins when it holds a 1-7 int, then the `?bots=` URL override, then
 * storage. Missing surfaces fall through silently.
 */
function readBots(
  doc: Document,
  storage: SetupStorage | null | undefined,
  stored: number,
): number {
  try {
    const el = (doc as unknown as { getElementById?: unknown }).getElementById;
    if (typeof el === "function") {
      const node = (el as (id: string) => unknown).call(doc, "bots-value") as
        | TextTarget
        | null;
      if (node !== null && typeof node === "object" && "textContent" in node) {
        const raw = String(node.textContent ?? "").trim();
        if (raw !== "") {
          const n = Number(raw);
          if (Number.isFinite(n)) {
            const floored = Math.floor(n);
            if (floored >= 1 && floored <= 7) {
              return floored;
            }
          }
        }
      }
    }
  } catch {
    // DOM readout unreadable: fall through to URL/storage.
  }
  try {
    if (typeof window !== "undefined") {
      const search = (window as unknown as { location?: { search?: unknown } })
        .location?.search;
      if (typeof search === "string" && search.length > 1) {
        const query = new URLSearchParams(search);
        const raw = query.get("bots");
        if (raw !== null && raw.trim() !== "") {
          const n = Number(raw);
          if (Number.isFinite(n)) {
            const floored = Math.floor(n);
            if (floored >= 1 && floored <= 7) {
              return floored;
            }
          }
        }
      }
    }
  } catch {
    // Non-URL harness: storage stands.
  }
  void storage;
  return stored;
}

/**
 * Read the live tier: the pressed setup button wins, then `?tier=`,
 * then storage. Unknown values fall through to the stored tier.
 */
function readTier(
  doc: Document,
  storage: SetupStorage | null | undefined,
  stored: SetupConfig["tier"],
): SetupConfig["tier"] {
  try {
    const query = (doc as unknown as { querySelector?: unknown }).querySelector;
    if (typeof query === "function") {
      const q = query as (sel: string) => unknown;
      for (const tier of TIER_LIST) {
        const node = q.call(doc, `[data-tier="${tier}"]`) as
          | PressedTarget
          | null;
        if (node !== null && typeof node === "object") {
          try {
            if (node.getAttribute("aria-pressed") === "true") {
              return tier;
            }
          } catch {
            // Unreadable button: keep scanning.
          }
        }
      }
    }
  } catch {
    // querySelector shorn: fall through to URL/storage.
  }
  try {
    if (typeof window !== "undefined") {
      const search = (window as unknown as { location?: { search?: unknown } })
        .location?.search;
      if (typeof search === "string" && search.length > 1) {
        const value = new URLSearchParams(search).get("tier");
        if (value !== null) {
          const key = value.trim().toLowerCase();
          if ((TIER_LIST as readonly string[]).includes(key)) {
            return key as SetupConfig["tier"];
          }
        }
      }
    }
  } catch {
    // Non-URL harness: storage stands.
  }
  void storage;
  return stored;
}

/**
 * Read the live map: the pressed setup button wins, then `?map=`,
 * then storage. Unknown values fall through to the stored map.
 */
function readMap(
  doc: Document,
  storage: SetupStorage | null | undefined,
  stored: SetupConfig["map"],
): SetupConfig["map"] {
  try {
    const query = (doc as unknown as { querySelector?: unknown }).querySelector;
    if (typeof query === "function") {
      const q = query as (sel: string) => unknown;
      for (const map of MAP_LIST) {
        const node = q.call(doc, `[data-map="${map}"]`) as
          | PressedTarget
          | null;
        if (node !== null && typeof node === "object") {
          try {
            if (node.getAttribute("aria-pressed") === "true") {
              return map;
            }
          } catch {
            // Unreadable button: keep scanning.
          }
        }
      }
    }
  } catch {
    // querySelector shorn: fall through to URL/storage.
  }
  try {
    if (typeof window !== "undefined") {
      const search = (window as unknown as { location?: { search?: unknown } })
        .location?.search;
      if (typeof search === "string" && search.length > 1) {
        const value = new URLSearchParams(search).get("map");
        if (value !== null) {
          const key = value.trim().toLowerCase();
          if ((MAP_LIST as readonly string[]).includes(key)) {
            return key as SetupConfig["map"];
          }
        }
      }
    }
  } catch {
    // Non-URL harness: storage stands.
  }
  void storage;
  return stored;
}

/**
 * Live menu config: storage seeds every field, then the setup overlay
 * DOM (stepper readout, pressed tier/map buttons) and the URL query
 * override per field. Tolerantly normalized, never throws.
 */
export function readMenuConfig(
  doc: Document,
  storage: SetupStorage | null | undefined,
): SetupConfig {
  const stored = loadSetup(storage);
  return parseSetup({
    bots: readBots(doc, storage, stored.bots),
    tier: readTier(doc, storage, stored.tier),
    map: readMap(doc, storage, stored.map),
  });
}

/** Assign text on an unknown handle when it carries textContent. */
function setText(el: unknown, text: string): void {
  if (typeof el !== "object" || el === null) {
    return;
  }
  if ("textContent" in el) {
    (el as { textContent: unknown }).textContent = text;
  }
}

/** Write one style property on an unknown handle's style bag. */
function setStyle(el: unknown, name: string, value: string): void {
  if (typeof el !== "object" || el === null) {
    return;
  }
  const style = (el as { style?: unknown }).style;
  if (typeof style !== "object" || style === null) {
    return;
  }
  (style as Record<string, unknown>)[name] = value;
}

/**
 * Write one custom property (`--menu-px` and kin) on an unknown
 * handle: setProperty when the style bag offers it (real DOM custom
 * properties never land through index assignment), plain assignment
 * otherwise (fake-doc style bags). Never throws.
 */
function setVar(el: unknown, name: string, value: string): void {
  try {
    if (typeof el !== "object" || el === null) {
      return;
    }
    const style = (el as { style?: unknown }).style;
    if (typeof style !== "object" || style === null) {
      return;
    }
    const setter = (style as { setProperty?: unknown }).setProperty;
    if (typeof setter === "function") {
      (setter as (n: string, v: string) => void).call(style, name, value);
      return;
    }
  } catch {
    // setProperty path best-effort: fall through to assignment.
  }
  setStyle(el, name, value);
}

/**
 * Ensure the Quick Play summary chip exists as a child of #quick-play.
 * Creates `<span id="quick-play-chip">` on first call (idempotent);
 * missing parents or shorn documents read null instead of throwing.
 */
export function ensureQuickPlayChip(doc: Document): unknown {
  try {
    const byId = (doc as unknown as { getElementById?: unknown }).getElementById;
    if (typeof byId !== "function") {
      return null;
    }
    const get = byId as (id: string) => unknown;
    const existing = get.call(doc, MENU_CHIP_ID);
    if (existing !== null && typeof existing === "object") {
      return existing;
    }
    const play = get.call(doc, "quick-play");
    if (play === null || typeof play !== "object") {
      return null;
    }
    const creator = (doc as unknown as { createElement?: unknown }).createElement;
    if (typeof creator !== "function") {
      return null;
    }
    const chip = (creator as (tag: string) => unknown).call(doc, "span");
    if (chip === null || typeof chip !== "object") {
      return null;
    }
    try {
      const setAttr = (
        chip as { setAttribute?: (name: string, value: string) => void }
      ).setAttribute;
      if (typeof setAttr === "function") {
        setAttr.call(chip, "id", MENU_CHIP_ID);
      }
      (chip as { id?: unknown }).id = MENU_CHIP_ID;
    } catch {
      // Id assignment best-effort: the text update below still lands.
    }
    try {
      const appender = (play as { appendChild?: unknown }).appendChild;
      if (typeof appender === "function") {
        (appender as (kid: unknown) => void).call(play, chip);
        return chip;
      }
    } catch {
      return null;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Refresh the chip text from a config (defaults to the live
 * readMenuConfig). Returns the rendered text (empty when the chip is
 * absent). Never throws.
 */
export function updateQuickPlayChip(
  doc: Document,
  config?: SetupConfig,
  storage?: SetupStorage | null,
): string {
  try {
    const chip = ensureQuickPlayChip(doc);
    if (chip === null || typeof chip !== "object") {
      return "";
    }
    const resolved =
      config !== undefined ? parseSetup(config) : readMenuConfig(doc, storage ?? null);
    const text = formatQuickPlaySummary(resolved);
    setText(chip, text);
    return text;
  } catch {
    return "";
  }
}

/**
 * Ensure the menu scene container exists inside #menu with a soldier
 * figure plus a jet-flame child. Idempotent; missing parents read
 * null. The hero portrait reuses the shipped ME-08 jet-frame soldier
 * PNG (the same art the match renderer tints per team) and the scene
 * glow reuses the backdrop haze for the live map, so both match the
 * renderer palette by construction.
 */
export function ensureMenuScene(doc: Document, map?: unknown): unknown {
  try {
    const api = doc as unknown as {
      getElementById?: unknown;
      createElement?: unknown;
    };
    if (typeof api.getElementById !== "function" || typeof api.createElement !== "function") {
      return null;
    }
    const get = api.getElementById as (id: string) => unknown;
    const make = api.createElement as (tag: string) => unknown;
    const existing = get.call(doc, MENU_SCENE_ID);
    if (existing !== null && typeof existing === "object") {
      // The scene stays transparent over the live match canvas (the
      // menu backdrop): no panel stamp, so the tiled plate can never
      // repeat across the stage (issue #348).
      return existing;
    }
    const menu = get.call(doc, "menu");
    if (menu === null || typeof menu !== "object") {
      return null;
    }
    const scene = make.call(doc, "div");
    if (scene === null || typeof scene !== "object") {
      return null;
    }
    try {
      const setAttr = (
        scene as { setAttribute?: (name: string, value: string) => void }
      ).setAttribute;
      if (typeof setAttr === "function") {
        setAttr.call(scene, "id", MENU_SCENE_ID);
        setAttr.call(scene, "aria-hidden", "true");
      }
      (scene as { id?: unknown }).id = MENU_SCENE_ID;
    } catch {
      // Id/aria best-effort only.
    }
    const soldier = make.call(doc, "div");
    if (soldier !== null && typeof soldier === "object") {
      try {
        const setAttr = (
          soldier as { setAttribute?: (name: string, value: string) => void }
        ).setAttribute;
        if (typeof setAttr === "function") {
          setAttr.call(soldier, "id", MENU_SOLDIER_ID);
        }
        (soldier as { id?: unknown }).id = MENU_SOLDIER_ID;
      } catch {
        // Id best-effort only.
      }
      setStyle(soldier, "background", "transparent");
      // Hero portrait (issue #462): the ME-08 jet-frame soldier rides
      // inside the hovering figure above the flame; retrofitStaticIcons
      // copies data-src to src at boot, so the static source stays
      // bundler-invisible while live DOM carries the atlas PNG.
      const hero = make.call(doc, "img");
      if (hero !== null && typeof hero === "object") {
        try {
          const setAttr = (
            hero as { setAttribute?: (name: string, value: string) => void }
          ).setAttribute;
          if (typeof setAttr === "function") {
            setAttr.call(hero, "id", MENU_HERO_IMG_ID);
            setAttr.call(hero, "class", "menu-hero-img");
            setAttr.call(hero, "data-src", MENU_HERO_ART_SRC);
            setAttr.call(hero, "alt", "");
          }
          (hero as { id?: unknown }).id = MENU_HERO_IMG_ID;
        } catch {
          // Hero attrs best-effort only.
        }
        try {
          const appender = (soldier as { appendChild?: unknown }).appendChild;
          if (typeof appender === "function") {
            (appender as (kid: unknown) => void).call(soldier, hero);
          }
        } catch {
          // Hero optional: the flame still jitters.
        }
      }
      const flame = make.call(doc, "div");
      if (flame !== null && typeof flame === "object") {
        try {
          const setAttr = (
            flame as { setAttribute?: (name: string, value: string) => void }
          ).setAttribute;
          if (typeof setAttr === "function") {
            setAttr.call(flame, "id", MENU_FLAME_ID);
          }
          (flame as { id?: unknown }).id = MENU_FLAME_ID;
        } catch {
          // Id best-effort only.
        }
        try {
          const appender = (soldier as { appendChild?: unknown }).appendChild;
          if (typeof appender === "function") {
            (appender as (kid: unknown) => void).call(soldier, flame);
          }
        } catch {
          // Flame optional: the soldier still hovers.
        }
      }
      try {
        const appender = (scene as { appendChild?: unknown }).appendChild;
        if (typeof appender === "function") {
          (appender as (kid: unknown) => void).call(scene, soldier);
        }
      } catch {
        return null;
      }
    }
    try {
      const palette = backdropPaletteFor(map ?? "kilima");
      setStyle(scene, "color", palette.hazeCss);
      // The scene stays transparent over the live match canvas (the
      // menu backdrop): no panel stamp, so the tiled plate can never
      // repeat across the stage (issue #348).
      const setAttr = (
        scene as { setAttribute?: (name: string, value: string) => void }
      ).setAttribute;
      if (typeof setAttr === "function") {
        setAttr.call(scene, "data-theme", palette.name);
      }
    } catch {
      // Theme glow best-effort only.
    }
    try {
      const appender = (menu as { appendChild?: unknown }).appendChild;
      if (typeof appender !== "function") {
        return null;
      }
      // Scene sits behind the buttons: prepend when the DOM offers it.
      const prepender = (menu as { prepend?: unknown }).prepend;
      if (typeof prepender === "function") {
        (prepender as (kid: unknown) => void).call(menu, scene);
      } else {
        (appender as (kid: unknown) => void).call(menu, scene);
      }
      return scene;
    } catch {
      return null;
    }
  } catch {
    return null;
  }
}

/** True while the menu overlay is on screen (inline-style check). */
export function isMenuVisible(doc: Document): boolean {
  try {
    const byId = (doc as unknown as { getElementById?: unknown }).getElementById;
    if (typeof byId !== "function") {
      return false;
    }
    const menu = (byId as (id: string) => unknown).call(doc, "menu") as {
      style?: { display?: unknown };
    } | null;
    if (menu === null || typeof menu !== "object") {
      return false;
    }
    const display = menu.style?.display;
    return display !== "none";
  } catch {
    return false;
  }
}

/** Live binder state returned by bindMenuScene. */
export interface MenuSceneBinder {
  /** Latest chip config (refreshed on every poll). */
  config: SetupConfig;
  /** Refresh the chip text now; returns the rendered text. */
  refresh(): string;
  /** Stop the poll interval, the hover loop, and the parallax hook. */
  stop(): void;
}

/**
 * Ensure the painted scene layers exist as the first child of #menu:
 * a `.menu-paint` container holding the sky plus mid ME-03 plates.
 * Idempotent; missing parents or shorn documents read null. The static
 * skeleton ships the same nodes; dynamic documents backstop them here.
 */
export function ensureMenuPaint(doc: Document): unknown {
  try {
    const api = doc as unknown as {
      getElementById?: unknown;
      createElement?: unknown;
    };
    if (typeof api.getElementById !== "function" || typeof api.createElement !== "function") {
      return null;
    }
    const get = api.getElementById as (id: string) => unknown;
    const make = api.createElement as (tag: string) => unknown;
    const existing = get.call(doc, MENU_PAINT_ID);
    if (existing !== null && typeof existing === "object") {
      return existing;
    }
    const menu = get.call(doc, "menu");
    if (menu === null || typeof menu !== "object") {
      return null;
    }
    const paint = make.call(doc, "div");
    if (paint === null || typeof paint !== "object") {
      return null;
    }
    try {
      const setAttr = (
        paint as { setAttribute?: (name: string, value: string) => void }
      ).setAttribute;
      if (typeof setAttr === "function") {
        setAttr.call(paint, "id", MENU_PAINT_ID);
        setAttr.call(paint, "aria-hidden", "true");
      }
      (paint as { id?: unknown }).id = MENU_PAINT_ID;
    } catch {
      // Id/aria best-effort only.
    }
    for (const layer of ["menu-paint-sky", "menu-paint-mid"]) {
      try {
        const img = make.call(doc, "img");
        if (img === null || typeof img !== "object") {
          continue;
        }
        try {
          const setAttr = (
            img as { setAttribute?: (name: string, value: string) => void }
          ).setAttribute;
          if (typeof setAttr === "function") {
            setAttr.call(img, "class", `menu-paint-layer ${layer}`);
            setAttr.call(img, "data-src", MENU_SCENE_ART_SRC);
            setAttr.call(img, "alt", "");
          }
        } catch {
          // Layer attrs best-effort only.
        }
        try {
          const appender = (paint as { appendChild?: unknown }).appendChild;
          if (typeof appender === "function") {
            (appender as (kid: unknown) => void).call(paint, img);
          }
        } catch {
          // One missing layer never blocks the other.
        }
      } catch {
        // Layer backstop best-effort only.
      }
    }
    try {
      const prepender = (menu as { prepend?: unknown }).prepend;
      if (typeof prepender === "function") {
        (prepender as (kid: unknown) => void).call(menu, paint);
      } else {
        const appender = (menu as { appendChild?: unknown }).appendChild;
        if (typeof appender !== "function") {
          return null;
        }
        (appender as (kid: unknown) => void).call(menu, paint);
      }
      return paint;
    } catch {
      return null;
    }
  } catch {
    return null;
  }
}

/**
 * Repaint the scene title block from an arena: the display name plus
 * the one-line description. Missing nodes are no-ops; returns the
 * rendered display name. Never throws.
 */
export function updateSceneTitle(doc: Document, map?: unknown): string {
  const display = mapDisplayNameFor(map);
  const desc = mapDescriptionFor(map);
  try {
    const byId = (doc as unknown as { getElementById?: unknown }).getElementById;
    if (typeof byId !== "function") {
      return display;
    }
    const get = byId as (id: string) => unknown;
    setText(get.call(doc, MENU_SCENE_TITLE_ID), display);
    setText(get.call(doc, MENU_SCENE_DESC_ID), desc);
  } catch {
    // Title repaint best-effort: the returned name still stands.
  }
  return display;
}

/**
 * Wire the animated menu scene: ensure the chip plus the scene DOM,
 * repaint the chip and the scene title from the live config every
 * MENU_CHIP_POLL_MS, bob the soldier figure on requestAnimationFrame
 * while the menu is visible, and drift the paint layers on pointer
 * move. Missing elements are no-ops; the poll/loop start only in
 * a DOM harness and stop() always tears them down. Never touches the
 * sim or the match renderer (the canvas backdrop stays owned by the
 * match loop; the soldier rides above it as DOM).
 */
export function bindMenuScene(
  doc: Document,
  storage: SetupStorage | null | undefined,
): MenuSceneBinder {
  const binder: MenuSceneBinder = {
    config: loadSetup(storage),
    refresh: (): string => "",
    stop: (): void => {},
  };
  try {
    ensureMenuScene(doc, binder.config.map);
  } catch {
    // Scene optional: the chip still binds.
  }
  try {
    ensureMenuPaint(doc);
  } catch {
    // Paint optional: the scrim veil still reads.
  }
  const refresh = (): string => {
    try {
      const live = readMenuConfig(doc, storage);
      binder.config = live;
      const text = updateQuickPlayChip(doc, live);
      // Scene title follows the live carousel selection (issue #462).
      let title = "";
      try {
        title = updateSceneTitle(doc, live.map);
      } catch {
        title = mapDisplayNameFor(live.map);
      }
      try {
        if (typeof window !== "undefined") {
          const game = (window as unknown as Record<string, unknown>)[
            "__menuScene"
          ] as Record<string, unknown> | undefined;
          const surface: Record<string, unknown> = {
            chip: text,
            bots: live.bots,
            tier: live.tier,
            map: live.map,
            title,
            visible: isMenuVisible(doc),
          };
          if (game !== undefined && game !== null && typeof game === "object") {
            Object.assign(game, surface);
          } else {
            (window as unknown as Record<string, unknown>)["__menuScene"] =
              surface;
          }
        }
      } catch {
        // Probe mirror best-effort only.
      }
      return text;
    } catch {
      return "";
    }
  };
  binder.refresh = refresh;

  let interval: unknown = null;
  let rafId = 0;
  let stopped = false;
  let detachParallax: (() => void) | null = null;
  const canLoop =
    typeof window !== "undefined" &&
    typeof doc !== "undefined" &&
    doc !== null;
  try {
    refresh();
  } catch {
    // Initial paint best-effort only.
  }
  if (canLoop) {
    try {
      const schedule = (
        window as unknown as {
          setInterval?: typeof setInterval;
          requestAnimationFrame?: (cb: (t: number) => void) => number;
        }
      ).setInterval;
      if (typeof schedule === "function") {
        interval = schedule.call(window, () => {
          if (stopped) {
            return;
          }
          refresh();
        }, MENU_CHIP_POLL_MS);
        try {
          const timer = interval as { unref?: () => void };
          if (typeof timer.unref === "function") {
            timer.unref();
          }
        } catch {
          // Browser timers lack unref: harmless.
        }
      }
    } catch {
      interval = null;
    }
    const tick = (now: number): void => {
      if (stopped) {
        return;
      }
      try {
        if (isMenuVisible(doc)) {
          const stamp = typeof now === "number" && Number.isFinite(now)
            ? now
            : Date.now();
          const offset = menuHoverOffsetY(stamp);
          try {
            const byId = (
              doc as unknown as { getElementById?: (id: string) => unknown }
            ).getElementById;
            const soldier =
              typeof byId === "function"
                ? (byId.call(doc, MENU_SOLDIER_ID) as {
                    style?: Record<string, unknown>;
                  } | null)
                : null;
            if (soldier !== null && typeof soldier === "object") {
              if (soldier.style !== undefined && soldier.style !== null) {
                soldier.style["transform"] =
                  `translate(-50%, ${offset.toFixed(2)}px)`;
              } else {
                setStyle(soldier, "transform", `translate(-50%, ${offset.toFixed(2)}px)`);
              }
            }
            const flameById = (
              doc as unknown as { getElementById?: (id: string) => unknown }
            ).getElementById;
            const flame =
              typeof flameById === "function"
                ? (flameById.call(doc, MENU_FLAME_ID) as {
                    style?: Record<string, unknown>;
                  } | null)
                : null;
            if (flame !== null && typeof flame === "object") {
              const flicker =
                0.7 + 0.3 * Math.abs(Math.sin(stamp / 110));
              setStyle(flame, "opacity", flicker.toFixed(3));
            }
          } catch {
            // Pose write best-effort: the next frame retries.
          }
          try {
            if (typeof window !== "undefined") {
              const surface = (window as unknown as Record<string, unknown>)[
                "__menuScene"
              ] as Record<string, unknown> | undefined;
              if (surface !== undefined && surface !== null && typeof surface === "object") {
                surface["hoverY"] = offset;
              }
            }
          } catch {
            // Probe mirror best-effort only.
          }
        }
      } catch {
        // Visibility/read faults never break the loop.
      }
      try {
        const raf = (
          window as unknown as {
            requestAnimationFrame?: (cb: (t: number) => void) => number;
          }
        ).requestAnimationFrame;
        if (typeof raf === "function") {
          rafId = raf.call(window, tick);
        }
      } catch {
        // rAF shorn mid-session: the hover freezes, the chip persists.
      }
    };
    try {
      const raf = (
        window as unknown as {
          requestAnimationFrame?: (cb: (t: number) => void) => number;
        }
      ).requestAnimationFrame;
      if (typeof raf === "function") {
        rafId = raf.call(window, tick);
      }
    } catch {
      // No rAF (headless import): chip polling still covers the text.
    }
    // Pointer parallax (issue #462): the paint layers drift a few px
    // toward the pointer through --menu-px/--menu-py. Two custom-prop
    // writes per move, no layout reads in the loop (the rect reads once
    // per event), so the 30fps floor holds with headroom. Honors
    // prefers-reduced-motion; detached by stop().
    try {
      const byId = (doc as unknown as { getElementById?: unknown }).getElementById;
      const menuEl =
        typeof byId === "function"
          ? ((byId as (id: string) => unknown).call(doc, "menu") as {
              addEventListener?: unknown;
              removeEventListener?: unknown;
              getBoundingClientRect?: unknown;
            } | null)
          : null;
      if (
        menuEl !== null &&
        typeof menuEl === "object" &&
        typeof menuEl.addEventListener === "function" &&
        typeof menuEl.removeEventListener === "function"
      ) {
        const onMove = (ev: unknown): void => {
          try {
            if (stopped || !isMenuVisible(doc)) {
              return;
            }
            try {
              const media = (
                window as unknown as { matchMedia?: (q: string) => { matches?: unknown } }
              ).matchMedia;
              if (typeof media === "function") {
                const query = media.call(window, "(prefers-reduced-motion: reduce)");
                if (query !== null && typeof query === "object" && query.matches === true) {
                  return;
                }
              }
            } catch {
              // Media query unreadable: the drift still lands.
            }
            const point = ev as { clientX?: unknown; clientY?: unknown };
            let rect: ParallaxRect | null = null;
            try {
              if (typeof menuEl.getBoundingClientRect === "function") {
                const box = (menuEl.getBoundingClientRect as () => unknown).call(menuEl) as {
                  left?: unknown;
                  top?: unknown;
                  width?: unknown;
                  height?: unknown;
                } | null;
                if (box !== null && typeof box === "object") {
                  rect = {
                    left: Number(box.left ?? 0),
                    top: Number(box.top ?? 0),
                    width: Number(box.width ?? 0),
                    height: Number(box.height ?? 0),
                  };
                }
              }
            } catch {
              rect = null;
            }
            const { x, y } = menuParallaxFor(point.clientX, point.clientY, rect);
            setVar(menuEl, "--menu-px", `${x.toFixed(2)}px`);
            setVar(menuEl, "--menu-py", `${y.toFixed(2)}px`);
            try {
              const surface = (window as unknown as Record<string, unknown>)[
                "__menuScene"
              ] as Record<string, unknown> | undefined;
              if (surface !== undefined && surface !== null && typeof surface === "object") {
                surface["parallaxX"] = x;
                surface["parallaxY"] = y;
              }
            } catch {
              // Probe mirror best-effort only.
            }
          } catch {
            // Pointer/read faults never break the loop.
          }
        };
        (menuEl.addEventListener as (t: string, l: (e: unknown) => void) => void).call(
          menuEl,
          "pointermove",
          onMove,
        );
        detachParallax = (): void => {
          try {
            (menuEl.removeEventListener as (t: string, l: (e: unknown) => void) => void).call(
              menuEl,
              "pointermove",
              onMove,
            );
          } catch {
            // Listener teardown best-effort only.
          }
        };
      }
    } catch {
      // Parallax hook optional: the hover loop still runs.
    }
  }
  binder.stop = (): void => {
    stopped = true;
    try {
      detachParallax?.();
    } catch {
      // Parallax teardown best-effort only.
    }
    detachParallax = null;
    try {
      if (interval !== null && typeof clearInterval === "function") {
        clearInterval(interval as Parameters<typeof clearInterval>[0]);
      }
    } catch {
      // Timer teardown best-effort only.
    }
    try {
      if (rafId !== 0 && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
      }
    } catch {
      // rAF teardown best-effort only.
    }
    interval = null;
    rafId = 0;
  };
  return binder;
}
