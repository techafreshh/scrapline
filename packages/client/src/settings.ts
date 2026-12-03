// Settings model: persisted master volume plus a thin DOM binder for the
// settings overlay. Parsing is DOM-free (unit-testable under node like
// setup.ts); the binder grabs handles structurally (no DOM globals at
// module scope) so missing elements are no-ops and the same fake-doc
// style covers it under node without jsdom.

import type { SetupStorage } from "./setup";

/** localStorage key for the persisted master volume. */
export const SETTINGS_VOLUME_KEY = "scrapline.settings.volume";

/** localStorage key for the persisted music volume. */
export const SETTINGS_MUSIC_VOLUME_KEY = "scrapline.settings.music";

/** localStorage key for the persisted fullscreen intent ("1" = ON). */
export const FULLSCREEN_KEY = "scrapline.fullscreen";

/** First-visit (and corrupt-storage) default master volume. */
export const DEFAULT_VOLUME = 0.8;

/** First-visit (and corrupt-storage) default music volume. */
export const DEFAULT_MUSIC_VOLUME = 0.7;

/**
 * Tolerantly normalize an unknown value into a 0–1 volume: numbers and
 * numeric strings clamp into range, everything else falls back to 0.8.
 */
export function parseVolume(value: unknown): number {
  let n: number;
  if (typeof value === "number") {
    n = value;
  } else if (typeof value === "string") {
    if (value.trim() === "") {
      return DEFAULT_VOLUME;
    }
    n = Number(value);
  } else {
    return DEFAULT_VOLUME;
  }
  if (!Number.isFinite(n)) {
    return DEFAULT_VOLUME;
  }
  if (n < 0) {
    return 0;
  }
  if (n > 1) {
    return 1;
  }
  return n;
}

/**
 * Tolerantly normalize an unknown value into a 0–1 music volume:
 * numbers and numeric strings clamp into range, everything else falls
 * back to 0.7 (the parseVolume clamp idiom with the music default).
 */
export function parseMusicVolume(value: unknown): number {
  let n: number;
  if (typeof value === "number") {
    n = value;
  } else if (typeof value === "string") {
    if (value.trim() === "") {
      return DEFAULT_MUSIC_VOLUME;
    }
    n = Number(value);
  } else {
    return DEFAULT_MUSIC_VOLUME;
  }
  if (!Number.isFinite(n)) {
    return DEFAULT_MUSIC_VOLUME;
  }
  if (n < 0) {
    return 0;
  }
  if (n > 1) {
    return 1;
  }
  return n;
}

/**
 * Tolerantly normalize an unknown value into a fullscreen intent:
 * "1"/"true"/"on" (any case, trimmed) plus 1/true mean ON, everything
 * else (missing, "0", corrupt) means OFF.
 */
export function parseFullscreen(value: unknown): boolean {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return value === 1;
  }
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    return text === "1" || text === "true" || text === "on";
  }
  return false;
}

/** localStorage key for the post-effect quality level. */
export const SETTINGS_QUALITY_KEY = "scrapline.settings.quality";

/** localStorage key for the floating name-tag overlay ("1" = ON). */
export const SHOW_NAMETAGS_KEY = "scrapline.settings.nametags";

/** Post-effect quality level (high = full glow/shockwave/chromatic). */
export type Quality = "high" | "low";

/** First-visit (and corrupt-storage) default quality. */
export const DEFAULT_QUALITY: Quality = "high";

/**
 * Tolerantly normalize an unknown value into a quality level: only
 * "low" variants (any case, trimmed, plus "0"/"off"/"false") mean low,
 * everything else (missing, corrupt, "high") means high.
 */
export function parseQuality(value: unknown): Quality {
  if (typeof value === "boolean") {
    return value ? "high" : "low";
  }
  if (typeof value === "number") {
    return value === 0 ? "low" : "high";
  }
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    if (
      text === "low" ||
      text === "l" ||
      text === "0" ||
      text === "off" ||
      text === "false"
    ) {
      return "low";
    }
  }
  return "high";
}

/** First-visit (and corrupt-storage) default name-tag visibility. */
export const DEFAULT_SHOW_NAME_TAGS = true;

/**
 * Tolerantly normalize an unknown value into a name-tag intent: only
 * "0" variants (0/false/off/no, any case, trimmed) mean OFF, everything
 * else (missing, corrupt, "1") means ON (default true).
 */
export function parseShowNameTags(value: unknown): boolean {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return value !== 0;
  }
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    if (
      text === "0" ||
      text === "false" ||
      text === "off" ||
      text === "no"
    ) {
      return false;
    }
  }
  return true;
}

/** Null-safe read: storage errors (or absence) yield null. */
function safeGet(
  storage: SetupStorage | null | undefined,
  key: string,
): string | null {
  if (storage === null || storage === undefined) {
    return null;
  }
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Load the persisted master volume; missing, corrupt, or unreadable
 * values fall back to DEFAULT_VOLUME.
 */
export function loadVolume(
  storage: SetupStorage | null | undefined,
): number {
  const raw = safeGet(storage, SETTINGS_VOLUME_KEY);
  if (raw === null) {
    return DEFAULT_VOLUME;
  }
  return parseVolume(raw);
}

/** Persist the (normalized) master volume; storage errors are swallowed. */
export function saveVolume(
  storage: SetupStorage | null | undefined,
  volume: number,
): void {
  if (storage === null || storage === undefined) {
    return;
  }
  // Integers serialize with one decimal ("0.0", "1.0") so a muted
  // profile reads back from localStorage unambiguously; other values
  // keep their plain form ("0.5"). Both parse back via loadVolume.
  const normalized = parseVolume(volume);
  const text = Number.isInteger(normalized)
    ? normalized.toFixed(1)
    : String(normalized);
  try {
    storage.setItem(SETTINGS_VOLUME_KEY, text);
  } catch {
    // Private-mode storage: the menu still works, just not persisted.
  }
}

/**
 * Load the persisted music volume; missing, corrupt, or unreadable
 * values fall back to DEFAULT_MUSIC_VOLUME.
 */
export function loadMusicVolume(
  storage: SetupStorage | null | undefined,
): number {
  const raw = safeGet(storage, SETTINGS_MUSIC_VOLUME_KEY);
  if (raw === null) {
    return DEFAULT_MUSIC_VOLUME;
  }
  return parseMusicVolume(raw);
}

/** Persist the (normalized) music volume; storage errors are swallowed. */
export function saveMusicVolume(
  storage: SetupStorage | null | undefined,
  volume: number,
): void {
  if (storage === null || storage === undefined) {
    return;
  }
  // Integers serialize with one decimal ("0.0", "1.0") so a muted
  // profile reads back from localStorage unambiguously; other values
  // keep their plain form ("0.5"). Both parse back via loadMusicVolume.
  const normalized = parseMusicVolume(volume);
  const text = Number.isInteger(normalized)
    ? normalized.toFixed(1)
    : String(normalized);
  try {
    storage.setItem(SETTINGS_MUSIC_VOLUME_KEY, text);
  } catch {
    // Private-mode storage: the menu still works, just not persisted.
  }
}

/**
 * Load the persisted fullscreen intent; missing, corrupt, or unreadable
 * values fall back to OFF (false). Never auto-enters fullscreen: the
 * intent only pre-renders the button label until a user gesture toggles.
 */
export function loadFullscreen(
  storage: SetupStorage | null | undefined,
): boolean {
  const raw = safeGet(storage, FULLSCREEN_KEY);
  if (raw === null) {
    return false;
  }
  return parseFullscreen(raw);
}

/** Persist the fullscreen intent as "1"/"0"; storage errors are swallowed. */
export function saveFullscreen(
  storage: SetupStorage | null | undefined,
  on: boolean,
): void {
  if (storage === null || storage === undefined) {
    return;
  }
  try {
    storage.setItem(FULLSCREEN_KEY, on ? "1" : "0");
  } catch {
    // Private-mode storage: the toggle still works, just not persisted.
  }
}

/**
 * Load the persisted name-tag intent; missing, corrupt, or unreadable
 * values fall back to DEFAULT_SHOW_NAME_TAGS (true).
 */
export function loadShowNameTags(
  storage: SetupStorage | null | undefined,
): boolean {
  const raw = safeGet(storage, SHOW_NAMETAGS_KEY);
  if (raw === null) {
    return DEFAULT_SHOW_NAME_TAGS;
  }
  return parseShowNameTags(raw);
}

/** Persist the name-tag intent as "1"/"0"; storage errors are swallowed. */
export function saveShowNameTags(
  storage: SetupStorage | null | undefined,
  on: boolean,
): void {
  if (storage === null || storage === undefined) {
    return;
  }
  try {
    storage.setItem(SHOW_NAMETAGS_KEY, on ? "1" : "0");
  } catch {
    // Private-mode storage: the toggle still works, just not persisted.
  }
}

/**
 * Load the persisted shake level; missing, corrupt, or unreadable
 * values fall back to DEFAULT_SHAKE (full).
 */
export function loadShake(
  storage: SetupStorage | null | undefined,
): ShakeIntensity {
  const raw = safeGet(storage, SETTINGS_SHAKE_KEY);
  if (raw === null) {
    return DEFAULT_SHAKE;
  }
  return parseShake(raw);
}

/** Persist the shake level as "off"/"reduced"/"full"; errors swallowed. */
export function saveShake(
  storage: SetupStorage | null | undefined,
  shake: ShakeIntensity,
): void {
  if (storage === null || storage === undefined) {
    return;
  }
  try {
    storage.setItem(SETTINGS_SHAKE_KEY, parseShake(shake));
  } catch {
    // Private-mode storage: the toggle still works, just not persisted.
  }
}

/**
 * Load the persisted post-effect quality; missing, corrupt, or
 * unreadable values fall back to DEFAULT_QUALITY (high).
 */
export function loadQuality(
  storage: SetupStorage | null | undefined,
): Quality {
  const raw = safeGet(storage, SETTINGS_QUALITY_KEY);
  if (raw === null) {
    return DEFAULT_QUALITY;
  }
  return parseQuality(raw);
}

/** Persist the quality level as "high"/"low"; storage errors are swallowed. */
export function saveQuality(
  storage: SetupStorage | null | undefined,
  quality: Quality,
): void {
  if (storage === null || storage === undefined) {
    return;
  }
  try {
    storage.setItem(
      SETTINGS_QUALITY_KEY,
      parseQuality(quality) === "low" ? "low" : "high",
    );
  } catch {
    // Private-mode storage: the toggle still works, just not persisted.
  }
}

/** localStorage key for the screen-shake comfort level. */
export const SETTINGS_SHAKE_KEY = "scrapline.settings.shake";

/** Screen-shake comfort level (issue #417). */
export type ShakeIntensity = "off" | "reduced" | "full";

/** First-visit (and corrupt-storage) default shake level. */
export const DEFAULT_SHAKE: ShakeIntensity = "full";

/** Shake amplitude multiplier per comfort level (off kills the offset). */
export const SHAKE_SCALES: Record<ShakeIntensity, number> = {
  off: 0,
  reduced: 0.5,
  full: 1,
};

/** Numeric shake multiplier for a comfort level; unknown reads full. */
export function shakeScaleFor(intensity: unknown): number {
  const level = parseShake(intensity);
  return SHAKE_SCALES[level] ?? 1;
}

/**
 * Tolerantly normalize an unknown value into a shake level: only
 * "off" variants (any case, trimmed, plus "0"/"off"/"false"/"no")
 * mean off and "reduced" variants ("reduced"/"low"/"half"/"medium")
 * mean reduced; booleans/numbers follow the quality idiom
 * (false/0 -> off, true/1 -> full); everything else (missing,
 * corrupt, "full") means full.
 */
export function parseShake(value: unknown): ShakeIntensity {
  if (typeof value === "boolean") {
    return value ? "full" : "off";
  }
  if (typeof value === "number") {
    if (value === 0) {
      return "off";
    }
    return "full";
  }
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    if (
      text === "off" ||
      text === "0" ||
      text === "false" ||
      text === "no" ||
      text === "none"
    ) {
      return "off";
    }
    if (
      text === "reduced" ||
      text === "reduce" ||
      text === "low" ||
      text === "half" ||
      text === "medium" ||
      text === "med"
    ) {
      return "reduced";
    }
  }
  return "full";
}

/** Live binder state returned by bindSettings. */
export interface SettingsBinder {
  /** Current master volume (updated by the slider). */
  volume: number;
  /** Current music volume (updated by the slider). */
  music: number;
  /** Current fullscreen intent (updated by the toggle). */
  fullscreen: boolean;
  /** Current post-effect quality (updated by the toggle). */
  quality: Quality;
  /** Current screen-shake comfort level (updated by the toggle). */
  shake: ShakeIntensity;
  /** Current name-tag visibility (updated by the toggle). */
  showNameTags: boolean;
  /** Reveal the overlay, prefilling the slider and toggles from storage. */
  show(): void;
  /** Hide the overlay. */
  hide(): void;
  /** Flip the persisted fullscreen intent (shared button + F-key path). */
  toggleFullscreen(): Promise<boolean>;
  /** Flip the persisted post-effect quality (shared button path). */
  toggleQuality(): Promise<Quality>;
  /** Cycle the persisted shake level full -> reduced -> off (shared path). */
  toggleShake(): Promise<ShakeIntensity>;
  /** Flip the persisted name-tag visibility (shared button path). */
  toggleShowNameTags(): Promise<boolean>;
}

/** Minimal slider surface; the real HTMLInputElement satisfies it. */
interface SliderLike {
  value: string;
  addEventListener(type: string, listener: () => void): void;
}

/** Minimal button surface; the real HTMLButtonElement satisfies it. */
interface ButtonLike {
  textContent: string | null;
  addEventListener(type: string, listener: () => void): void;
}

/** Narrow an unknown handle to the slider surface; else null (no-op). */
function asSlider(el: unknown): SliderLike | null {
  if (typeof el !== "object" || el === null) {
    return null;
  }
  const candidate = el as {
    value?: unknown;
    addEventListener?: unknown;
  };
  if (typeof candidate.value !== "string") {
    return null;
  }
  if (typeof candidate.addEventListener !== "function") {
    return null;
  }
  return candidate as SliderLike;
}

/** Narrow an unknown handle to the button surface; else null (no-op). */
function asButton(el: unknown): ButtonLike | null {
  if (typeof el !== "object" || el === null) {
    return null;
  }
  const candidate = el as {
    textContent?: unknown;
    addEventListener?: unknown;
  };
  if (
    typeof candidate.textContent !== "string" &&
    candidate.textContent !== null
  ) {
    return null;
  }
  if (typeof candidate.addEventListener !== "function") {
    return null;
  }
  return candidate as ButtonLike;
}

/** Assign display on an unknown handle when it carries a style bag. */
function setDisplay(el: unknown, display: string): void {
  if (typeof el !== "object" || el === null) {
    return;
  }
  const style = (el as { style?: unknown }).style;
  if (typeof style !== "object" || style === null) {
    return;
  }
  (style as Record<string, unknown>)["display"] = display;
}

/** Prefill the slider from the binder volume; missing slider is a no-op. */
function render(doc: Document, volume: number): void {
  const slider = asSlider(doc.getElementById("volume"));
  if (slider !== null) {
    slider.value = String(volume);
  }
}

/** Prefill the music slider from the binder volume; missing is a no-op. */
function renderMusic(doc: Document, volume: number): void {
  const slider = asSlider(doc.getElementById("music-volume"));
  if (slider !== null) {
    slider.value = String(volume);
  }
}

/**
 * Sync the value-driven fill layer behind the native thumb: the slider
 * track art is the control background, so the cyan fill width must meet
 * the thumb's leading edge at `value * (width - thumb)`. Missing or
 * style-less elements are no-ops (the fake-doc guard idiom).
 */
function syncRangeFill(el: unknown): void {
  const slider = asSlider(el);
  if (slider === null) {
    return;
  }
  const surface = el as {
    min?: unknown;
    max?: unknown;
    value?: unknown;
    style?: unknown;
  };
  const toNumber = (raw: unknown, fallback: number): number => {
    const n =
      typeof raw === "number"
        ? raw
        : typeof raw === "string"
          ? Number(raw)
          : Number.NaN;
    return Number.isFinite(n) ? (n as number) : fallback;
  };
  const min = toNumber(surface.min, 0);
  const max = toNumber(surface.max, 1);
  const current = toNumber(surface.value, min);
  const span = max - min;
  let fraction = span > 0 ? (current - min) / span : 0;
  if (!Number.isFinite(fraction)) {
    fraction = 0;
  }
  if (fraction < 0) {
    fraction = 0;
  }
  if (fraction > 1) {
    fraction = 1;
  }
  const style = surface.style;
  if (typeof style !== "object" || style === null) {
    return;
  }
  const set = (style as { setProperty?: unknown }).setProperty;
  if (typeof set !== "function") {
    return;
  }
  try {
    (set as (name: string, value: string) => void).call(
      style as object,
      "--sl-fill",
      String(fraction),
    );
  } catch {
    // Style shims without setProperty: the track art still renders.
  }
}

/** Write the toggle label: the inner `.toggle-text` when the chrome-kit
 * row markup is present, else the button text itself (fake-doc shape). */
function renderToggleLabel(button: ButtonLike, text: string): void {
  try {
    const query = (button as unknown as { querySelector?: unknown }).querySelector;
    if (typeof query === "function") {
      const slot = (query as (sel: string) => unknown).call(button, ".toggle-text");
      if (slot !== null && typeof slot === "object" && "textContent" in slot) {
        (slot as { textContent: unknown }).textContent = text;
        return;
      }
    }
  } catch {
    // Slot unreadable: the button text below still lands.
  }
  try {
    button.textContent = text;
  } catch {
    // Text-less shims: the toggle class below still lands.
  }
}

/** Sync the chrome-kit toggle plate plus the switch semantics. */
function renderToggleState(button: ButtonLike, on: boolean): void {
  try {
    const query = (button as unknown as { querySelector?: unknown }).querySelector;
    if (typeof query === "function") {
      const plate = (query as (sel: string) => unknown).call(button, ".sl-toggle");
      if (plate !== null && typeof plate === "object") {
        const cls = (plate as { classList?: unknown }).classList as
          | { add?: unknown; remove?: unknown }
          | undefined;
        if (cls !== undefined && cls !== null) {
          if (typeof cls.add === "function" && typeof cls.remove === "function") {
            if (on) {
              (cls.add as (name: string) => void).call(cls, "on");
            } else {
              (cls.remove as (name: string) => void).call(cls, "on");
            }
          }
        }
      }
    }
  } catch {
    // Plate optional: the label above already landed.
  }
  try {
    const set = (button as unknown as { setAttribute?: unknown }).setAttribute;
    if (typeof set === "function") {
      (set as (name: string, value: string) => void).call(
        button,
        "aria-checked",
        on ? "true" : "false",
      );
    }
  } catch {
    // Attribute best-effort only.
  }
}

/** Render the fullscreen button label; missing button is a no-op. */
function renderFullscreen(doc: Document, on: boolean): void {
  const button = asButton(doc.getElementById("btn-fullscreen"));
  if (button !== null) {
    renderToggleLabel(button, on ? "Fullscreen: ON" : "Fullscreen: OFF");
    renderToggleState(button, on);
  }
}

/** Render the quality button label; missing button is a no-op. */
function renderQuality(doc: Document, quality: Quality): void {
  const button = asButton(doc.getElementById("btn-quality"));
  if (button !== null) {
    const low = parseQuality(quality) === "low";
    renderToggleLabel(button, low ? "Quality: LOW" : "Quality: HIGH");
    renderToggleState(button, !low);
  }
}

/** Shake button label per comfort level. */
function shakeLabelFor(shake: ShakeIntensity): string {
  const level = parseShake(shake);
  if (level === "off") {
    return "Shake: OFF";
  }
  if (level === "reduced") {
    return "Shake: REDUCED";
  }
  return "Shake: FULL";
}

/** Render the shake button label; missing button is a no-op. */
function renderShake(doc: Document, shake: ShakeIntensity): void {
  const button = asButton(doc.getElementById("btn-shake"));
  if (button !== null) {
    renderToggleLabel(button, shakeLabelFor(shake));
    renderToggleState(button, parseShake(shake) !== "off");
  }
}

/** Render the name-tags button label; missing button is a no-op. */
function renderNametags(doc: Document, on: boolean): void {
  const button = asButton(doc.getElementById("btn-nametags"));
  if (button !== null) {
    renderToggleLabel(button, on ? "Name Tags: ON" : "Name Tags: OFF");
    renderToggleState(button, on);
  }
}

/** Swallow a Fullscreen API result that may be a promise (or thenable). */
function swallowFullscreenResult(result: unknown): void {
  if (result === null || result === undefined) {
    return;
  }
  try {
    if (result instanceof Promise) {
      result.catch(() => {
        // Headless denials: intent is already persisted + rendered.
      });
      return;
    }
    const thenable = result as { catch?: unknown };
    if (typeof thenable.catch === "function") {
      (thenable.catch as (onRejected: () => void) => void).call(
        result,
        () => {},
      );
    }
  } catch {
    // Non-promise shims: nothing to settle.
  }
}

/**
 * Shared fullscreen toggle: flip the persisted intent first (so headless
 * denials still persist + render), re-render the button label from the
 * intent immediately, then best-effort enter/exit fullscreen on
 * documentElement with all rejections swallowed. Resolves the new intent.
 */
export function toggleFullscreen(
  doc: Document,
  storage: SetupStorage | null | undefined,
): Promise<boolean> {
  const next = !loadFullscreen(storage);
  saveFullscreen(storage, next);
  renderFullscreen(doc, next);
  try {
    const surface = doc as unknown as {
      documentElement?: {
        requestFullscreen?: () => unknown;
      };
      exitFullscreen?: () => unknown;
    };
    if (next) {
      const request = surface.documentElement?.requestFullscreen;
      if (typeof request === "function") {
        swallowFullscreenResult(
          request.call(surface.documentElement as Element),
        );
      }
    } else {
      const exit = surface.exitFullscreen;
      if (typeof exit === "function") {
        swallowFullscreenResult(exit.call(doc as object));
      }
    }
  } catch {
    // Fullscreen API absent or throwing synchronously: intent stands.
  }
  return Promise.resolve(next);
}

/**
 * Shared shake toggle: cycle the persisted level full -> reduced ->
 * off -> full, re-render the button label from the new level
 * immediately, and resolve it. Storage errors keep the in-memory
 * flip (headless-safe).
 */
export function toggleShake(
  doc: Document,
  storage: SetupStorage | null | undefined,
): Promise<ShakeIntensity> {
  const current = loadShake(storage);
  const next: ShakeIntensity =
    current === "full" ? "reduced" : current === "reduced" ? "off" : "full";
  saveShake(storage, next);
  renderShake(doc, next);
  return Promise.resolve(next);
}

/**
 * Shared quality toggle: flip the persisted level (low <-> high),
 * re-render the button label from the new level immediately, and
 * resolve it. Storage errors keep the in-memory flip (headless-safe).
 */
export function toggleQuality(
  doc: Document,
  storage: SetupStorage | null | undefined,
): Promise<Quality> {
  const next: Quality = loadQuality(storage) === "low" ? "high" : "low";
  saveQuality(storage, next);
  renderQuality(doc, next);
  return Promise.resolve(next);
}

/**
 * Shared name-tags toggle: flip the persisted visibility (on <-> off),
 * re-render the button label from the new value immediately, and
 * resolve it. Storage errors keep the in-memory flip (headless-safe).
 */
export function toggleShowNameTags(
  doc: Document,
  storage: SetupStorage | null | undefined,
): Promise<boolean> {
  const next = !loadShowNameTags(storage);
  saveShowNameTags(storage, next);
  renderNametags(doc, next);
  return Promise.resolve(next);
}

/**
 * Wire the settings overlay: prefill the volume slider from storage,
 * persist every slider input, expose show/hide for the overlay. Missing
 * elements are no-ops; listeners attach once.
 */
export function bindSettings(
  doc: Document,
  storage: SetupStorage | null | undefined,
): SettingsBinder {
  const binder: SettingsBinder = {
    volume: loadVolume(storage),
    music: loadMusicVolume(storage),
    fullscreen: loadFullscreen(storage),
    quality: loadQuality(storage),
    shake: loadShake(storage),
    showNameTags: loadShowNameTags(storage),
    show(): void {
      binder.volume = loadVolume(storage);
      render(doc, binder.volume);
      syncRangeFill(doc.getElementById("volume"));
      binder.music = loadMusicVolume(storage);
      renderMusic(doc, binder.music);
      syncRangeFill(doc.getElementById("music-volume"));
      binder.fullscreen = loadFullscreen(storage);
      renderFullscreen(doc, binder.fullscreen);
      binder.quality = loadQuality(storage);
      renderQuality(doc, binder.quality);
      binder.shake = loadShake(storage);
      renderShake(doc, binder.shake);
      binder.showNameTags = loadShowNameTags(storage);
      renderNametags(doc, binder.showNameTags);
      setDisplay(doc.getElementById("settings"), "");
    },
    hide(): void {
      setDisplay(doc.getElementById("settings"), "none");
    },
    toggleFullscreen(): Promise<boolean> {
      const result = toggleFullscreen(doc, storage);
      return result.then((next) => {
        binder.fullscreen = next;
        return next;
      });
    },
    toggleQuality(): Promise<Quality> {
      const result = toggleQuality(doc, storage);
      return result.then((next) => {
        binder.quality = next;
        return next;
      });
    },
    toggleShake(): Promise<ShakeIntensity> {
      const result = toggleShake(doc, storage);
      return result.then((next) => {
        binder.shake = next;
        return next;
      });
    },
    toggleShowNameTags(): Promise<boolean> {
      const result = toggleShowNameTags(doc, storage);
      return result.then((next) => {
        binder.showNameTags = next;
        return next;
      });
    },
  };

  const slider = asSlider(doc.getElementById("volume"));
  if (slider !== null) {
    slider.value = String(binder.volume);
    syncRangeFill(doc.getElementById("volume"));
    slider.addEventListener("input", () => {
      binder.volume = parseVolume(slider.value);
      saveVolume(storage, binder.volume);
      syncRangeFill(slider);
    });
  }

  const musicSlider = asSlider(doc.getElementById("music-volume"));
  if (musicSlider !== null) {
    musicSlider.value = String(binder.music);
    syncRangeFill(doc.getElementById("music-volume"));
    musicSlider.addEventListener("input", () => {
      binder.music = parseMusicVolume(musicSlider.value);
      saveMusicVolume(storage, binder.music);
      syncRangeFill(musicSlider);
    });
  }

  const fullscreenButton = asButton(doc.getElementById("btn-fullscreen"));
  if (fullscreenButton !== null) {
    fullscreenButton.addEventListener("click", () => {
      void binder.toggleFullscreen();
    });
  }

  const qualityButton = asButton(doc.getElementById("btn-quality"));
  if (qualityButton !== null) {
    qualityButton.addEventListener("click", () => {
      void binder.toggleQuality();
    });
  }

  const shakeButton = asButton(doc.getElementById("btn-shake"));
  if (shakeButton !== null) {
    shakeButton.addEventListener("click", () => {
      void binder.toggleShake();
    });
  }

  const nametagsButton = asButton(doc.getElementById("btn-nametags"));
  if (nametagsButton !== null) {
    nametagsButton.addEventListener("click", () => {
      void binder.toggleShowNameTags();
    });
  }

  // Live-state sync: when real fullscreen state changes (including an
  // Esc-driven exit), persist it to storage so show()'s loadFullscreen
  // prefill cannot resurrect a stale ON. Fake docs without the property
  // keep the persisted intent (headless denials already render it).
  try {
    const addListener = (
      doc as unknown as { addEventListener?: unknown }
    ).addEventListener;
    if (typeof addListener === "function") {
      (
        doc as unknown as {
          addEventListener(type: string, listener: () => void): void;
        }
      ).addEventListener("fullscreenchange", () => {
        let current: unknown;
        try {
          current = (doc as unknown as Record<string, unknown>)[
            "fullscreenElement"
          ];
        } catch {
          return;
        }
        if (current === undefined) {
          return;
        }
        const on = current !== null;
        saveFullscreen(storage, on);
        binder.fullscreen = on;
        renderFullscreen(doc, on);
      });
    }
  } catch {
    // Docs without addEventListener: the intent render stands.
  }

  render(doc, binder.volume);
  renderMusic(doc, binder.music);
  syncRangeFill(doc.getElementById("volume"));
  syncRangeFill(doc.getElementById("music-volume"));
  renderFullscreen(doc, binder.fullscreen);
  renderQuality(doc, binder.quality);
  renderShake(doc, binder.shake);
  renderNametags(doc, binder.showNameTags);
  return binder;
}
