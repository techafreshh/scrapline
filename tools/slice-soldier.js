// Soldier slicer driver (issue #461): the ME-08 act of the slice-sheet
// pipeline. Turns the committed procedurally-authored soldier sheet in
// docs/ui-prompts/results/ into shippable 1x pixel-art PNG-8 soldier.*
// cards plus manifest/atlas entries: key -> pitch -> downscale ->
// quantise -> split -> emit. Every stage reuses the pure slice-sheet
// helpers (chroma key, pitch detect, quantise, crop, PNG-8 encode) so
// the kit inherits the palette lock, the 6 MB budget gate, and the
// dependency-free build; this file only owns the soldier split plan.
//
// The master is a lossless PNG (tools/gen-soldier-sheet.js), so unlike
// the JPEG result sheets there is no compression fringe: the pipeline
// keys (identity on exact #FF00FF) and skips the 1px alpha erode, which
// would only eat true art on a fringe-free master. Pitch is measured,
// not assumed: the driver refuses unless detectPitch reports exactly 8
// (the generation pitch), then asserts the downscaled sheet is exactly
// 11x80 by 110 so cropCells splits one 80x110 card per frame.
//
// Split rule: fixed grid, 11 columns in sheet order (idle-a, idle-b,
// run-0..3, jet-a, jet-b, crouch, fall, dead) onto the in-match
// soldier.* keys. Cells ship verbatim at their authored 80x110 box —
// never re-boxed or re-centered — so every frame shares one screen
// position by construction and the walk cycle cannot pop. Two keys are
// new (soldier.idle.1, soldier.jet.1, the second idle/jet frames); the
// other nine overwrite the vendor Soldier bytes in place under the same
// keys, files, and 80x110 boxes.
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
const SHEET_FILE = "SH-05-soldier-v1.png";
const DEFAULT_ATLAS_DIR = path.join(ROOT, "packages", "client", "assets", "atlas");

// Generation pitch (tools/gen-soldier-sheet.js): measured, then pinned.
const SOLDIER_PITCH = 8;
// Fixed grid: 11 single-row cells, each one 80x110 Soldier card.
const SOLDIER_COLS = 11;
const CARD_W = 80;
const CARD_H = 110;

// Sheet order (tools/gen-soldier-sheet.js FRAMES) onto manifest keys and
// staged files. Nine rows overwrite the vendor Soldier cards in place;
// idle.1/jet.1 are new keys for the second idle/jet frames.
const SOLDIER_PLAN = [
  { key: "soldier.idle", file: "characters/soldier_idle.png" },
  { key: "soldier.idle.1", file: "characters/soldier_idle_b.png" },
  { key: "soldier.run.0", file: "characters/soldier_walk1.png" },
  { key: "soldier.run.1", file: "characters/soldier_walk2.png" },
  { key: "soldier.run.2", file: "characters/soldier_stand.png" },
  { key: "soldier.run.3", file: "characters/soldier_skid.png" },
  { key: "soldier.jet", file: "characters/soldier_jump.png" },
  { key: "soldier.jet.1", file: "characters/soldier_jump_b.png" },
  { key: "soldier.crouch", file: "characters/soldier_duck.png" },
  { key: "soldier.fall", file: "characters/soldier_fall.png" },
  { key: "soldier.dead", file: "characters/soldier_hurt.png" },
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

// Decode the committed sheet through the key/pitch/downscale/quantise
// pipeline and split the fixed 11-cell grid. Refuses loudly on a missing
// sheet, a non-8 pitch, a non-exact downscale, a non-palette pixel, or a
// non-11 split — exactly like the slice-sheet stage errors.
function sliceCells() {
  let raw;
  try {
    raw = fs.readFileSync(path.join(RESULTS, SHEET_FILE));
  } catch (err) {
    fail("decode", `cannot read ${SHEET_FILE}: ${err.message}`);
  }
  let decoded;
  try {
    decoded = slicer.decodeImage(raw);
  } catch (err) {
    fail("decode", err && err.message ? err.message : String(err));
  }
  const keyed = slicer.chromaKey(decoded);
  const found = slicer.detectPitch(keyed);
  if (found.pitch !== SOLDIER_PITCH) {
    fail("pitch", `sheet measures pitch ${found.pitch}, expected ${SOLDIER_PITCH} — refusing to slice.`);
  }
  const down = slicer.downscaleNearest(keyed, found.pitch, found.phaseX, found.phaseY);
  if (down.w !== SOLDIER_COLS * CARD_W || down.h !== CARD_H) {
    fail(
      "downscale",
      `sheet downscales to ${down.w}x${down.h}, expected ${SOLDIER_COLS * CARD_W}x${CARD_H}.`,
    );
  }
  const quant = slicer.quantiseNearest(down);
  // Palette-lock proof: the master is authored in the twelve colours,
  // so quantisation must be the identity. Any remap names the leak.
  for (let i = 0; i < down.w * down.h; i += 1) {
    for (let k = 0; k < 4; k += 1) {
      if (down.rgba[i * 4 + k] !== quant.rgba[i * 4 + k]) {
        fail("palette", `pixel ${i} remaps under quantise — the master leaks outside the palette lock.`);
      }
    }
  }
  const cells = slicer.cropCells(quant, SOLDIER_COLS, 1);
  if (cells.length !== SOLDIER_PLAN.length) {
    fail("crop", `sheet splits into ${cells.length} cells, expected ${SOLDIER_PLAN.length}.`);
  }
  return cells.map((cell) => cell.img);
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

module.exports = { sliceSoldier, sliceCells, SOLDIER_PLAN, SOLDIER_PITCH, SHEET_FILE };
