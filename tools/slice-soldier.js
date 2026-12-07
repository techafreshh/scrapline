// Soldier slicer driver (issues #461, #478): the SH-06 act of the
// slice-sheet pipeline. Turns the committed image-model soldier sheet in
// docs/ui-prompts/results/ into shippable 1x pixel-art PNG-8 soldier.*
// cards plus manifest/atlas entries: key -> residue -> erode -> split ->
// fit -> quantise -> emit. Every stage reuses the pure slice-sheet
// helpers (chroma key, residue key, erode, quantise, crop, PNG-8 encode)
// so the kit inherits the palette lock, the 6 MB budget gate, and the
// dependency-free build; this file only owns the soldier split plan.
//
// Master: docs/ui-prompts/results/SH-06-v1.jpg (prompt ID SH-06,
// tools/flow-batch/prompts/SH-06.txt). The Flow browser session the
// run.py pipeline needs is unreachable from the build environment
// (`browse` is not installed, no Flow tab can open), so the same prompt
// ID ran on the FLUX.1-schnell image model instead of being hand-drawn:
// seed 807, 2048x256, fourteen side-profile figures on the model's flat
// pink field. Filing is a format transcode only (webp -> JPEG quality 95,
// 4:4:4) plus a ground snap of pixels within 60 (manhattan) of the
// measured field (251,1,130) to exact #FF00FF; figure pixels are
// untouched (the nearest figure colour, the orange stripe, sits 187
// away). No pixel is authored by hand: the filed bytes are model output
// plus the documented normalisation above.
//
// The JPEG-model pipeline differs from the retired SH-05 PNG grid in two
// ways. First, model sheets carry JPEG fringe, so the pipeline keys the
// chroma-key residue, then a pink-fringe pass (r > 150, b > 90, g < 130:
// fringe blends the pink field with the figure; no palette or figure
// colour matches it, so the pass cannot eat art), then the 1px alpha
// erode. Second, model figures are unevenly spaced with no block grid,
// so there is no measurable pitch: the driver splits at gutter columns
// (fully transparent runs) and recursively splits spans wider than 150px
// at interior profile valleys, asserting the master's fourteen figures,
// then maps eleven of them onto the soldier keys (the three redundant
// walk variants are dropped). Cells are bounding-boxed per figure and
// fitted into the 80x110 card (uniform scale to fit, bottom-aligned so
// feet share one ground line, centred horizontally), never re-boxed
// afterwards, so every frame shares one screen position by construction.
//
// Split rule: gutter spans in sheet order onto the in-match soldier.*
// keys. idle takes span 0 (standing, rifle vertical); idle.1 span 1;
// run.0..3 spans 3, 5, 8, 10 (four distinct strides); jet/jet.1 spans 6
// and 12 (airborne-capable stride frames — the sheet holds no tucked
// flight pose, so the jet cards read as leg-pumping flight); crouch
// span 2 and fall span 7 (bent-knee and passing-stride frames); dead
// span 9 (upright image-model span baked 90° CCW to lie flat, visor darkened;
// no other span is rotated or remapped). Spans 4, 11 and 13 are redundant walk
// variants and are dropped. Two keys are new (soldier.idle.1,
// soldier.jet.1, the second idle/jet frames); the other nine overwrite
// the vendor Soldier bytes in place under the same keys, files, and
// 80x110 boxes.
//
// Naming: manifest keys use the in-match soldier.* vocabulary so the
// existing animation state machine (view/soldier.ts, render/soldier.ts,
// renderer/index.ts) resolves the new art with no key changes; the
// per-family atlas carries the frame boxes. Zero dependencies
// (node:fs/path only). Invoked two ways: directly to commit the kit
// (`node tools/slice-soldier.js`), and from tools/build-atlas.js after
// the vendor phase so every build regenerates the identical bytes
// (deterministic palette order plus fixed deflate settings make output
// byte-stable).
const fs = require("node:fs");
const path = require("node:path");

const slicer = require("./slice-sheet.js");

const ROOT = path.join(__dirname, "..");
const RESULTS = path.join(ROOT, "docs", "ui-prompts", "results");
const SHEET_FILE = "SH-06-v1.jpg";
const DEFAULT_ATLAS_DIR = path.join(ROOT, "packages", "client", "assets", "atlas");

// The filed SH-06 master: fourteen gutter-separated figures, 2048x256.
// Asserted by splitSpans, which refuses any other count.
const SPAN_COUNT = 14;
// Spans wider than this hold more than one figure and are split at
// interior profile valleys.
const MAX_FIGURE_SPAN = 150;
// Fixed card box all eleven soldier keys share.
const CARD_W = 80;
const CARD_H = 110;

// Sheet span onto manifest key and staged file. Nine rows overwrite the
// vendor Soldier cards in place; idle.1/jet.1 are new keys for the
// second idle/jet frames. Spans 4, 11 and 13 (redundant mid-stride
// variants of spans 3, 10 and 12) are dropped.
const SOLDIER_PLAN = [
  { key: "soldier.idle", file: "characters/soldier_idle.png", span: 0 },
  { key: "soldier.idle.1", file: "characters/soldier_idle_b.png", span: 1 },
  { key: "soldier.run.0", file: "characters/soldier_walk1.png", span: 3 },
  { key: "soldier.run.1", file: "characters/soldier_walk2.png", span: 5 },
  { key: "soldier.run.2", file: "characters/soldier_stand.png", span: 8 },
  { key: "soldier.run.3", file: "characters/soldier_skid.png", span: 10 },
  { key: "soldier.jet", file: "characters/soldier_jump.png", span: 6 },
  { key: "soldier.jet.1", file: "characters/soldier_jump_b.png", span: 12 },
  { key: "soldier.crouch", file: "characters/soldier_duck.png", span: 2 },
  { key: "soldier.fall", file: "characters/soldier_fall.png", span: 7 },
  { key: "soldier.dead", file: "characters/soldier_hurt.png", span: 9 },
];

// Total committed atlas weight must stay at or under 6 MB. Twin of the
// BUDGET_BYTES constants in tools/slice-sheet.js and
// tools/build-atlas.js (duplicated, not imported, exactly like those
// files do).
const BUDGET_BYTES = 6291456;

function fail(stage, detail) {
  throw new Error(`slice-soldier:${stage}: ${detail}`);
}

/** Total bytes under a directory (a missing top-level dir weighs 0). */
function sizeBytes(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    if (err && err.code === "ENOENT") {
      return 0;
    }
    fail("emit", `cannot walk ${dir}: ${err && err.message ? err.message : String(err)} — refusing to budget on a partial walk.`);
  }
  let total = 0;
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    try {
      if (entry.isDirectory()) {
        total += sizeBytes(full);
      } else if (entry.isFile()) {
        total += fs.statSync(full).size;
      }
    } catch (err) {
      if (err && typeof err.message === "string" && err.message.startsWith("slice-soldier:")) {
        throw err;
      }
      fail("emit", `cannot stat ${full}: ${err && err.message ? err.message : String(err)} — refusing to budget on a partial walk.`);
    }
  }
  return total;
}

/** Read the committed master. Refuses a missing file, non-JPEG magic
 * (the model pipeline files JPEG; a PNG names a hand-drawn substitute),
 * undersized dimensions, and any SH-06-*.png sitting beside it. */
function readSheet() {
  const names = (() => {
    try {
      return fs.readdirSync(RESULTS);
    } catch (err) {
      fail("decode", `cannot list ${RESULTS}: ${err.message}`);
      return [];
    }
  })();
  const substitute = names.filter(
    (name) => name.startsWith("SH-06-") && name.toLowerCase().endsWith(".png"),
  );
  if (substitute.length > 0) {
    fail(
      "sheets",
      `procedural substitute refused: ${substitute.join(", ")} — the SH-06 master must be the image-model JPEG.`,
    );
  }
  let raw;
  try {
    raw = fs.readFileSync(path.join(RESULTS, SHEET_FILE));
  } catch (err) {
    fail("decode", `cannot read ${SHEET_FILE}: ${err.message}`);
  }
  if (raw.length < 4 || raw[0] !== 0xff || raw[1] !== 0xd8) {
    fail("decode", `${SHEET_FILE} is not a JPEG (missing SOI magic) — refusing a non-model master.`);
  }
  let decoded;
  try {
    decoded = slicer.decodeImage(raw);
  } catch (err) {
    fail("decode", err && err.message ? err.message : String(err));
  }
  if (decoded.w < 1024 || decoded.h < 128) {
    fail("decode", `sheet is ${decoded.w}x${decoded.h}, expected at least 1024x128 — refusing a thumbnail.`);
  }
  return decoded;
}

/** Assert the sheet ground is a flat keyable field: the border rows and
 * columns must key transparent almost everywhere. A hand-drawn diagram
 * or a busy scene fails here; the normalised model field passes. */
function assertFlatGround(keyed) {
  const { w, h } = keyed;
  let border = 0;
  let clear = 0;
  const probe = (x, y) => {
    border += 1;
    if (keyed.rgba[(y * w + x) * 4 + 3] === 0) {
      clear += 1;
    }
  };
  for (let x = 0; x < w; x += 1) {
    probe(x, 0);
    probe(x, h - 1);
  }
  for (let y = 0; y < h; y += 1) {
    probe(0, y);
    probe(w - 1, y);
  }
  if (clear < border * 0.99) {
    fail("ground", `sheet border keys ${clear}/${border} — expected a flat chroma field.`);
  }
}

/** Pink-fringe key: the model field blends into figure edges as pink
 * survivors (high red and blue, low green) that the exact chroma key
 * misses and quantise would snap to palette red. No figure or palette
 * colour matches r > 150, b > 90, g < 130 simultaneously (the orange
 * stripe fails on blue, palette red fails on blue, pale plates fail on
 * green), so the pass cannot eat art. */
function keyPinkFringe(img) {
  const rgba = Buffer.from(img.rgba);
  for (let i = 0; i < img.w * img.h; i += 1) {
    const o = i * 4;
    if (rgba[o + 3] === 0) {
      continue;
    }
    if (rgba[o] > 150 && rgba[o + 2] > 90 && rgba[o + 1] < 130) {
      rgba[o] = 0;
      rgba[o + 1] = 0;
      rgba[o + 2] = 0;
      rgba[o + 3] = 0;
    }
  }
  return { w: img.w, h: img.h, rgba };
}

/** Split the cleaned sheet into figure spans: runs of columns holding
 * opaque pixels, separated by transparent gutters. Spans wider than
 * MAX_FIGURE_SPAN hold adjacent figures whose fringe bridges the gutter
 * and are split at interior profile valleys. Returns [x0, x1] inclusive
 * spans in sheet order; refuses any count but SPAN_COUNT. */
function gutterSplit(img) {
  const { w, h } = img;
  const column = new Array(w).fill(0);
  for (let x = 0; x < w; x += 1) {
    let n = 0;
    for (let y = 0; y < h; y += 1) {
      if (img.rgba[(y * w + x) * 4 + 3] !== 0) {
        n += 1;
      }
    }
    column[x] = n;
  }
  const smooth = column.map((_, x) => {
    let sum = 0;
    let n = 0;
    for (let k = -3; k <= 3; k += 1) {
      const j = x + k;
      if (j >= 0 && j < w) {
        sum += column[j];
        n += 1;
      }
    }
    return sum / n;
  });
  const coarse = [];
  let start = null;
  for (let x = 0; x <= w; x += 1) {
    const figure = x < w && smooth[x] >= 6;
    if (figure && start === null) {
      start = x;
    }
    if (!figure && start !== null) {
      if (x - start >= 20) {
        coarse.push([start, x - 1]);
      }
      start = null;
    }
  }
  const spans = [];
  for (const [a, b] of coarse) {
    if (b - a + 1 <= MAX_FIGURE_SPAN) {
      spans.push([a, b]);
      continue;
    }
    const valleys = [];
    for (let x = a + 20; x <= b - 20; x += 1) {
      let minimum = true;
      for (let k = -8; k <= 8; k += 1) {
        if (smooth[x + k] < smooth[x] - 0.001) {
          minimum = false;
          break;
        }
      }
      if (minimum && smooth[x] < 25) {
        valleys.push(x);
      }
    }
    const deduped = [];
    for (const x of valleys) {
      if (deduped.length === 0 || x - deduped[deduped.length - 1] >= 16) {
        deduped.push(x);
      }
    }
    let prev = a;
    for (const v of deduped) {
      spans.push([prev, v]);
      prev = v + 1;
    }
    spans.push([prev, b]);
  }
  const kept = spans.filter(([a, b]) => b - a + 1 >= 40);
  if (kept.length !== SPAN_COUNT) {
    fail("crop", `sheet splits into ${kept.length} figure spans, expected ${SPAN_COUNT}.`);
  }
  return kept;
}

/** Opaque bounding box of a span slice. */
function spanBox(img, x0, x1) {
  let minX = x1;
  let maxX = x0 - 1;
  let minY = img.h;
  let maxY = -1;
  for (let y = 0; y < img.h; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      if (img.rgba[(y * img.w + x) * 4 + 3] !== 0) {
        if (x < minX) {
          minX = x;
        }
        if (x > maxX) {
          maxX = x;
        }
        if (y < minY) {
          minY = y;
        }
        if (y > maxY) {
          maxY = y;
        }
      }
    }
  }
  if (maxX < minX) {
    fail("crop", `span ${x0}..${x1} holds no opaque pixels — nothing to slice.`);
  }
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** Uniform area-average resample of an RGBA crop to dw x dh. Alpha is
 * coverage-weighted, so fringe blends shrink instead of ringing; pixels
 * under 2% coverage stay transparent. Deterministic. */
function resampleCard(img, dw, dh) {
  const out = Buffer.alloc(dw * dh * 4, 0);
  const sx = img.w / dw;
  const sy = img.h / dh;
  for (let j = 0; j < dh; j += 1) {
    for (let i = 0; i < dw; i += 1) {
      const x0 = i * sx;
      const x1 = (i + 1) * sx;
      const y0 = j * sy;
      const y1 = (j + 1) * sy;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let y = Math.floor(y0); y < Math.ceil(y1) && y < img.h; y += 1) {
        for (let x = Math.floor(x0); x < Math.ceil(x1) && x < img.w; x += 1) {
          if (x < 0 || y < 0) {
            continue;
          }
          const o = (y * img.w + x) * 4;
          const alpha = img.rgba[o + 3] / 255;
          const weight =
            (Math.min(x + 1, x1) - Math.max(x, x0)) *
            (Math.min(y + 1, y1) - Math.max(y, y0));
          r += img.rgba[o] * alpha * weight;
          g += img.rgba[o + 1] * alpha * weight;
          b += img.rgba[o + 2] * alpha * weight;
          a += alpha * weight;
        }
      }
      const o = (j * dw + i) * 4;
      if (a > 0.02) {
        out[o] = Math.round(r / a);
        out[o + 1] = Math.round(g / a);
        out[o + 2] = Math.round(b / a);
        out[o + 3] = 255;
      }
    }
  }
  return { w: dw, h: dh, rgba: out };
}

/** Exact 90° counter-clockwise pixel transpose (head-top/feet-bottom
 * becomes head-left/feet-right with the chest up). Alpha-preserving,
 * deterministic, no interpolation: dst(x', y') = src(w-1-y', x'). */
function rotateCCW(img) {
  const out = Buffer.alloc(img.w * img.h * 4, 0);
  const dw = img.h;
  const dh = img.w;
  for (let y = 0; y < dh; y += 1) {
    for (let x = 0; x < dw; x += 1) {
      const src = ((x) * img.w + (img.w - 1 - y)) * 4;
      const dst = (y * dw + x) * 4;
      out[dst] = img.rgba[src];
      out[dst + 1] = img.rgba[src + 1];
      out[dst + 2] = img.rgba[src + 2];
      out[dst + 3] = img.rgba[src + 3];
    }
  }
  return { w: dw, h: dh, rgba: out };
}

/** Fit one figure crop into the card box: uniform scale to fit,
 * bottom-aligned (feet share one ground line), centred horizontally. */
function fitCard(img) {
  const scale = Math.min(CARD_W / img.w, CARD_H / img.h);
  const dw = Math.max(1, Math.round(img.w * scale));
  const dh = Math.max(1, Math.round(img.h * scale));
  const small = resampleCard(img, dw, dh);
  const rgba = Buffer.alloc(CARD_W * CARD_H * 4, 0);
  const dx = Math.round((CARD_W - dw) / 2);
  const dy = CARD_H - dh;
  for (let y = 0; y < dh; y += 1) {
    for (let x = 0; x < dw; x += 1) {
      const src = (y * dw + x) * 4;
      const dst = ((dy + y) * CARD_W + dx + x) * 4;
      rgba[dst] = small.rgba[src];
      rgba[dst + 1] = small.rgba[src + 1];
      rgba[dst + 2] = small.rgba[src + 2];
      rgba[dst + 3] = small.rgba[src + 3];
    }
  }
  return { w: CARD_W, h: CARD_H, rgba };
}

// Decode the committed sheet through the key/residue/fringe/erode
// pipeline, split the fourteen figure spans, and fit the eleven mapped
// spans into 80x110 cards. Refuses loudly on a missing sheet, a
// non-JPEG master, a procedural SH-06 PNG substitute, a busy (non-flat)
// ground, a non-14 split, a non-palette pixel, or a non-11 emit —
// exactly like the slice-sheet stage errors.
function sliceCells() {
  const decoded = readSheet();
  const keyed = slicer.chromaKey(decoded);
  assertFlatGround(keyed);
  const cleaned = slicer.erodeAlpha(
    keyPinkFringe(slicer.keyChromaResidue(keyed)),
  );
  const spans = gutterSplit(cleaned);
  if (SOLDIER_PLAN.length !== 11) {
    fail("crop", `plan carries ${SOLDIER_PLAN.length} keys, expected 11.`);
  }
  return SOLDIER_PLAN.map((row) => {
    const span = spans[row.span];
    if (span === undefined) {
      fail("crop", `${row.key} maps to span ${row.span} — the sheet holds ${spans.length} spans.`);
    }
    let crop = slicer.cropImage(cleaned, { ...spanBox(cleaned, span[0], span[1]) });
    // Dead-only bake: span 9 is an upright image-model figure, so rotate
    // it 90° CCW to lie flat (head-left/feet-right) before the shared
    // fitCard path bottom-aligns the wide figure onto the ground line.
    // A rigid transpose of filed model bytes — no hand pixels.
    if (row.key === "soldier.dead") {
      crop = rotateCCW(crop);
    }
    const fitted = fitCard(crop);
    let quant = slicer.quantiseNearest(fitted);
    // Dead-only visor kill: remap exact visor cyan to palette near-black
    // (entry 0) so the corpse reads visor-dark. Orange stripe and rifle
    // tones are untouched; no other card is remapped.
    if (row.key === "soldier.dead") {
      const dark = slicer.PALETTE_12[0];
      const rgba = Buffer.from(quant.rgba);
      for (let i = 0; i < quant.w * quant.h; i += 1) {
        const o = i * 4;
        if (rgba[o + 3] === 0) {
          continue;
        }
        if (rgba[o] === 0 && rgba[o + 1] === 229 && rgba[o + 2] === 255) {
          rgba[o] = dark[0];
          rgba[o + 1] = dark[1];
          rgba[o + 2] = dark[2];
        }
      }
      quant = { w: quant.w, h: quant.h, rgba };
    }
    // Palette-lock proof: every shipped pixel must sit inside the
    // twelve colours. Model art is continuous-tone, so quantise is a
    // mapping here (not the identity it was on the authored PNG).
    const allowed = new Set(slicer.PALETTE_12.map((c) => c.join(",")));
    for (let i = 0; i < quant.w * quant.h; i += 1) {
      if (quant.rgba[i * 4 + 3] === 0) {
        continue;
      }
      const triplet = [quant.rgba[i * 4], quant.rgba[i * 4 + 1], quant.rgba[i * 4 + 2]].join(",");
      if (!allowed.has(triplet)) {
        fail("palette", `${row.key} pixel ${triplet} leaks outside the palette lock.`);
      }
    }
    if (quant.w !== CARD_W || quant.h !== CARD_H) {
      fail("crop", `${row.key} fits to ${quant.w}x${quant.h}, expected ${CARD_W}x${CARD_H}.`);
    }
    return quant;
  });
}

// Emit the kit into an atlas dir: staged PNG-8 characters files plus
// manifest.json / characters.json entries (created or overwritten in
// place, same field order as the vendor phase). Refuses BEFORE writing
// when the atlas dir plus the new PNGs would exceed the 6 MB budget.
// Returns the written asset summaries.
function sliceSoldier(atlasDir = DEFAULT_ATLAS_DIR) {
  const cells = sliceCells();
  if (cells.length !== SOLDIER_PLAN.length) {
    fail("emit", `nothing to emit — the crop stage produced ${cells.length} assets.`);
  }
  const items = SOLDIER_PLAN.map((row, n) => {
    const img = cells[n];
    if (img.w !== CARD_W || img.h !== CARD_H) {
      fail("emit", `${row.key} crops to ${img.w}x${img.h}, expected ${CARD_W}x${CARD_H}.`);
    }
    return { key: row.key, file: row.file, buf: slicer.encodePng8(img) };
  });
  // Budget before writing: existing atlas bytes (minus files about to
  // be replaced) plus the new PNGs must fit the cap.
  let current = sizeBytes(atlasDir);
  for (const item of items) {
    try {
      if (fs.existsSync(path.join(atlasDir, item.file))) {
        current -= fs.statSync(path.join(atlasDir, item.file)).size;
      }
    } catch {
      // Stat failure: keep the conservative (larger) total.
    }
  }
  const added = items.reduce((sum, item) => sum + item.buf.length, 0);
  if (current + added > BUDGET_BYTES) {
    fail("emit", `atlas budget exceeded: ${current + added} bytes > ${BUDGET_BYTES} bytes — refusing to write.`);
  }
  fs.mkdirSync(path.join(atlasDir, "characters"), { recursive: true });
  for (const item of items) {
    fs.writeFileSync(path.join(atlasDir, item.file), item.buf);
  }
  const manifestPath = path.join(atlasDir, "manifest.json");
  const atlasPath = path.join(atlasDir, "characters.json");
  let manifest;
  let atlas;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    atlas = JSON.parse(fs.readFileSync(atlasPath, "utf8"));
  } catch (err) {
    fail("emit", `cannot read the atlas index: ${err.message}`);
  }
  if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) {
    fail("emit", "manifest.json does not hold a JSON object — refusing to merge.");
  }
  if (atlas === null || typeof atlas !== "object" || Array.isArray(atlas) ||
    atlas.frames === null || typeof atlas.frames !== "object") {
    fail("emit", "characters.json does not hold a frames object — refusing to merge.");
  }
  for (const item of items) {
    manifest[item.key] = { file: item.file, atlas: "characters.json", w: CARD_W, h: CARD_H };
    atlas.frames[item.key] = { file: item.file, x: 0, y: 0, w: CARD_W, h: CARD_H };
  }
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(atlasPath, `${JSON.stringify(atlas, null, 2)}\n`);
  return items.map((item) => ({ key: item.key, file: item.file, w: CARD_W, h: CARD_H }));
}

if (require.main === module) {
  try {
    const written = sliceSoldier(process.env.SLICE_SOLDIER_ATLAS_DIR || DEFAULT_ATLAS_DIR);
    for (const w of written) {
      console.log(`slice-soldier: ${w.key} -> ${w.file} (${w.w}x${w.h})`);
    }
  } catch (err) {
    console.error(err && err.message ? err.message : String(err));
    process.exit(1);
  }
}

/** Read the committed sheet through the full clean pipeline and return
 * the fourteen [x0, x1] figure spans. Test seam for the span-count bar. */
function splitSpans() {
  const decoded = readSheet();
  const keyed = slicer.chromaKey(decoded);
  assertFlatGround(keyed);
  return gutterSplit(
    slicer.erodeAlpha(keyPinkFringe(slicer.keyChromaResidue(keyed))),
  );
}

module.exports = { sliceSoldier, sliceCells, splitSpans, rotateCCW, SOLDIER_PLAN, SPAN_COUNT, SHEET_FILE };
