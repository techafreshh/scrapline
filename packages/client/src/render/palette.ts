// Theme grade tint per theme (issues #268, #450).
//
// Raw Kenney pack hues (green-heavy platformer tiles, saturated prop/pad
// cards) clash with the per-theme graded backdrops and sky grades, so
// tile/prop zones read as mismatched hue bands against the backdrop. This
// module is the single palette/grade pass that tints tile and prop
// sprites per theme (kilima dusk, dune golden, frostbite cold) at paint
// time in the canvas-2D overlay path, applied strictly *after*
// tileSpriteKey / propSpriteKey / padSpriteKey frame lookup. Each pixel
// lerps in RGB toward the theme's key colour (the shipped haze fills:
// kilima #8a9aa8 pinning hue 208, dune #e8b06a pinning hue 33,
// frostbite #9fd4f0 pinning hue ~207), so the grade tints rather than
// replaces: the straight RGB segment never transits the magenta region,
// and warm pixels desaturate toward the key colour instead of rotating
// backwards through red and magenta (issue #457). Warm pixels (red
// dominates) grade with at least a 0.55 mix so orange dirt reaches
// slate saturation; every other pixel keeps its row pull. Each row mixes only
// partially, so the authored tileset variation (stone grey/green/blue,
// foliage) survives while the frame still reads the theme. Kilima pulls
// weakest (jungle
// keeps its greens/greys), dune moderate, frostbite strongest (it is meant
// to read cold).
//
// DOM/Pixi-free: every helper takes plain numbers and strings, so the
// module stays unit-testable under node like render/soldier.ts. Image
// loading and canvas tinting live in renderer/index.ts; this module only
// names grade rows, atlas tint strengths, and the per-pixel grade math
// the tinted-tile/prop/pad caches drive.

/** Arena theme names carrying a palette grade (menu order). */
export const PALETTE_THEMES = ["kilima", "dune", "frostbite"] as const;

/** One arena theme carrying a palette grade. */
export type PaletteThemeName = (typeof PALETTE_THEMES)[number];

/**
 * Theme hue targets for the grade pass, read off the shipped
 * backdrop/sky constants (backdropPaletteFor haze + skyGradeFor tops in
 * view/theme.ts and view/backdrop.ts): kilima slate-dusk 208, dune
 * golden 33, frostbite cold 207.
 */
export const THEME_GRADE_HUES: Record<PaletteThemeName, number> = {
  kilima: 208,
  dune: 33,
  frostbite: 207,
};

/** Parametric grade row for one theme (the per-theme LUT entry).
 * The grade lerps each pixel in RGB toward `gradeKeyRgb` (the theme's
 * key colour); `targetHue` names the declared theme target the key
 * colour was read off, and `huePull` scales the lerp mix. The
 * `satMult/satFloor/lightMult/lightMin/lightMax` fields are retained as
 * the pinned parametric contract but intentionally not applied on the
 * lerp path: a saturation floor would oppose the warm-band
 * desaturation issue #457 requires (warm dirt must reach sat < 0.25). */
export interface ThemeGradeRow {
  /** Theme key (matches the arena file name). */
  name: PaletteThemeName;
  /** Declared hue target for the theme (0-360, pins the backdrop/sky read). */
  targetHue: number;
  /** Lerp mix toward the key colour in [0, 1] (1 = full retint). */
  huePull: number;
  /** Theme key colour in sRGB 0-255 (the haze fill per theme). */
  gradeKeyRgb: [number, number, number];
  /** Saturation multiplier applied before the floor (keeps pack punch). */
  satMult: number;
  /** Saturation floor so near-gray pack pixels still read the theme hue. */
  satFloor: number;
  /** Lightness multiplier applied before the clamp. */
  lightMult: number;
  /** Lightness clamp floor (keeps hue-defining midtones). */
  lightMin: number;
  /** Lightness clamp ceiling (keeps hue-defining midtones). */
  lightMax: number;
}

/** kilima grade: weak tint toward slate-dusk 208 (jungle keeps greens/greys). */
const KILIMA_GRADE: ThemeGradeRow = {
  name: "kilima",
  targetHue: 208,
  huePull: 0.35,
  gradeKeyRgb: [138, 154, 168],
  satMult: 1,
  satFloor: 0.15,
  lightMult: 1,
  lightMin: 0.32,
  lightMax: 0.72,
};

/** dune grade: moderate tint toward golden 33 (matches haze #e8b06a). */
const DUNE_GRADE: ThemeGradeRow = {
  name: "dune",
  targetHue: 33,
  huePull: 0.65,
  gradeKeyRgb: [232, 176, 106],
  satMult: 1,
  satFloor: 0.3,
  lightMult: 1,
  lightMin: 0.32,
  lightMax: 0.72,
};

/** frostbite grade: strong tint toward cold 207 (meant to read cold). */
const FROSTBITE_GRADE: ThemeGradeRow = {
  name: "frostbite",
  targetHue: 207,
  huePull: 0.85,
  gradeKeyRgb: [159, 212, 240],
  satMult: 1,
  satFloor: 0.4,
  lightMult: 1,
  lightMin: 0.32,
  lightMax: 0.72,
};

/** Pure grade LUT registry (never mutated by callers). */
export const THEME_GRADES: Record<PaletteThemeName, ThemeGradeRow> = {
  kilima: KILIMA_GRADE,
  dune: DUNE_GRADE,
  frostbite: FROSTBITE_GRADE,
};

/**
 * Manifest key prefix for the tile family (built without a quoted
 * dotted literal so the atlas reference scanner only sees full keys,
 * mirroring the TILE_PREFIX idiom in render/tiles.ts).
 */
const TILE_FAMILY = "tile" + ".";
/**
 * Manifest key prefix for the prop family (same scanner-safe idiom as
 * PROP_PREFIX in render/props.ts).
 */
const PROP_FAMILY = "prop" + ".";
/**
 * Manifest key prefix for the pad family (same scanner-safe idiom as
 * PAD_PREFIX in render/props.ts).
 */
const PAD_FAMILY = "pad" + ".";
/**
 * Manifest key prefix for the decor family (issue #425 dressing cells;
 * same scanner-safe idiom as DECOR_PREFIX in render/tiles.ts).
 */
const DECOR_FAMILY = "decor" + ".";

/**
 * Per-family atlas tint strengths in [0, 1]: scales the row hue pull
 * for the `tile.` / `prop.` / `pad.` / `decor.` families. Tiles apply
 * the row pull at full strength (they tile the whole playfield); props,
 * pads, and dressing scale to 0.95 for a breath of pack identity. Every
 * row is itself a partial pull, so the effective pull
 * (`row.huePull * strength` in gradePixelWithRow) stays below 1 and
 * authored variation survives. Only frostbite holds the tight 30-degree
 * gate; kilima intentionally preserves hue spread instead (see the
 * kilima spread gate in the theme-audit suite).
 */
export const ATLAS_TINT: Record<string, number> = {
  [TILE_FAMILY]: 1,
  [PROP_FAMILY]: 0.95,
  [PAD_FAMILY]: 0.95,
  [DECOR_FAMILY]: 0.95,
};

/** Grade strength for one atlas frame key (1 for unknown families). */
export function atlasTintFor(key: unknown): number {
  if (typeof key === "string") {
    if (key.startsWith(PROP_FAMILY)) {
      return ATLAS_TINT[PROP_FAMILY] ?? 1;
    }
    if (key.startsWith(PAD_FAMILY)) {
      return ATLAS_TINT[PAD_FAMILY] ?? 1;
    }
    if (key.startsWith(DECOR_FAMILY)) {
      return ATLAS_TINT[DECOR_FAMILY] ?? 1;
    }
    if (key.startsWith(TILE_FAMILY)) {
      return ATLAS_TINT[TILE_FAMILY] ?? 1;
    }
  }
  return 1;
}

/** True for a palette theme name (case-insensitive, trims whitespace). */
function isPaletteThemeName(value: string): value is PaletteThemeName {
  return (PALETTE_THEMES as readonly string[]).includes(value);
}

/**
 * Normalize a theme reading to a palette theme (unknowns read kilima,
 * mirroring normalizeTileTheme and skyGradeFor).
 */
export function normalizePaletteTheme(theme: unknown): PaletteThemeName {
  if (typeof theme === "string") {
    const key = theme.trim().toLowerCase();
    if (isPaletteThemeName(key)) {
      return key;
    }
  }
  return "kilima";
}

/**
 * Grade LUT row for a theme reading (unknowns read the kilima row).
 * Returns a copy so callers cannot mutate the registry.
 */
export function gradeLutFor(theme: unknown): ThemeGradeRow {
  const name = normalizePaletteTheme(theme);
  if (name === "dune") {
    return {
      ...THEME_GRADES.dune,
      gradeKeyRgb: [...THEME_GRADES.dune.gradeKeyRgb] as [
        number,
        number,
        number,
      ],
    };
  }
  if (name === "frostbite") {
    return {
      ...THEME_GRADES.frostbite,
      gradeKeyRgb: [...THEME_GRADES.frostbite.gradeKeyRgb] as [
        number,
        number,
        number,
      ],
    };
  }
  if (name === "kilima") {
    return {
      ...THEME_GRADES.kilima,
      gradeKeyRgb: [...THEME_GRADES.kilima.gradeKeyRgb] as [
        number,
        number,
        number,
      ],
    };
  }
  return {
    ...THEME_GRADES.kilima,
    gradeKeyRgb: [...THEME_GRADES.kilima.gradeKeyRgb] as [
      number,
      number,
      number,
    ],
  };
}

/**
 * RGB (0-255) to HSL (h 0-360, s/l 0-1). Pure (mirrors render/soldier.ts).
 */
export function rgbToHsl(
  r: number,
  g: number,
  b: number,
): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) {
    return { h: 0, s: 0, l };
  }
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) {
    h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  } else if (max === gn) {
    h = ((bn - rn) / d + 2) * 60;
  } else {
    h = ((rn - gn) / d + 4) * 60;
  }
  return { h, s, l };
}

/**
 * HSL (h 0-360, s/l 0-1) to RGB (0-255). Pure (mirrors render/soldier.ts).
 */
export function hslToRgb(
  h: number,
  s: number,
  l: number,
): [number, number, number] {
  const hh = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 60) {
    r = c;
    g = x;
  } else if (hh < 120) {
    r = x;
    g = c;
  } else if (hh < 180) {
    g = c;
    b = x;
  } else if (hh < 240) {
    g = x;
    b = c;
  } else if (hh < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

/**
 * Shortest-arc hue distance in degrees (0-180). Pure.
 */
export function hueDistance(a: number, b: number): number {
  return Math.abs(((((a - b) % 360) + 540) % 360) - 180);
}

/**
 * Grade one sprite pixel toward a theme row: transparent pixels
 * (alpha under 16) and near-black outlines (max channel under 48) pass
 * through untouched, mirroring tintSoldierPixel; everything else lerps
 * in RGB toward the row key colour by the row's partial mix (a mix of 1
 * would fully replace the source colour; the shipped rows all mix below
 * 1 so authored variation survives). The straight RGB segment from
 * source to key colour never swings through the high-R/high-B/low-G
 * magenta region, so warm pixels (orange dirt) desaturate toward slate
 * instead of rotating backwards through red and magenta (issue #457).
 * Warm pixels (red dominates: r >= g && r > b, which also keeps
 * achromatic greys off the warm path) grade with at least a 0.55 mix
 * (scaled by strength) so orange dirt desaturates past sat 0.25;
 * every other pixel keeps the row pull, and dune (0.65) / frostbite
 * (0.85) already exceed the floor so their outputs are unchanged.
 * Pure.
 */
export function gradePixelWithRow(
  r: number,
  g: number,
  b: number,
  a: number,
  row: ThemeGradeRow,
  strength = 1,
): [number, number, number, number] {
  if (a < 16) {
    return [r, g, b, a];
  }
  if (Math.max(r, g, b) < 48) {
    return [r, g, b, a];
  }
  const pull = Math.min(1, Math.max(0, row.huePull * strength));
  // Issue #457: warm pixels get the stronger mix so orange dirt
  // desaturates toward the key colour instead of lingering saturated.
  const warm = r >= g && r > b;
  const mix = warm ? Math.max(pull, 0.55 * strength) : pull;
  const [kr, kg, kb] = row.gradeKeyRgb;
  const nr = Math.round(r + (kr - r) * mix);
  const ng = Math.round(g + (kg - g) * mix);
  const nb = Math.round(b + (kb - b) * mix);
  return [nr, ng, nb, a];
}

/**
 * Grade one pack sprite pixel for a theme: the single palette/grade
 * pass over tile/prop/pad art, applied at paint time after
 * tileSpriteKey / propSpriteKey / padSpriteKey frame lookup. Unknown or
 * blank themes fall back to kilima. Pure.
 */
export function applyThemeGrade(
  r: number,
  g: number,
  b: number,
  a: number,
  theme: unknown,
  strength = 1,
): [number, number, number, number] {
  const name = normalizePaletteTheme(theme);
  if (name === "kilima") {
    return gradePixelWithRow(r, g, b, a, THEME_GRADES.kilima, strength);
  }
  if (name === "dune") {
    return gradePixelWithRow(r, g, b, a, THEME_GRADES.dune, strength);
  }
  if (name === "frostbite") {
    return gradePixelWithRow(r, g, b, a, THEME_GRADES.frostbite, strength);
  }
  return gradePixelWithRow(r, g, b, a, THEME_GRADES.kilima, strength);
}
