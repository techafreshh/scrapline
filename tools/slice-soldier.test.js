// Unit + CLI tests for the soldier slicer driver (issues #461, #478).
//
// Covers the SH-06 image-model sheet plan: the committed JPEG master
// carries fourteen gutter-separated figures, eleven of them slice into
// the 80x110 soldier cards, every opaque pixel sits inside the
// twelve-colour palette lock, the run cycle reads as four distinct
// frames, the visor/stripe signature reads per frame, and the emit
// merges the two new keys into the manifest/atlas pair. Node-only: no
// browser, no build (the committed sheet is the fixture).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const slicer = require("./slice-sheet.js");
const {
  sliceCells,
  sliceSoldier,
  splitSpans,
  rotateCCW,
  SOLDIER_PLAN,
  SPAN_COUNT,
  SHEET_FILE,
} = require("./slice-soldier.js");

const RESULTS = path.join(__dirname, "..", "docs", "ui-prompts", "results");
const ATLAS_DIR = path.join(
  __dirname,
  "..",
  "packages",
  "client",
  "assets",
  "atlas",
);

const CYAN = [0, 229, 255];
const ORANGE = [255, 107, 53];

/** Opaque-pixel census of one card: total + cyan/visor + orange/stripe. */
function census(img) {
  let opaque = 0;
  let cyan = 0;
  let orange = 0;
  for (let i = 0; i < img.w * img.h; i += 1) {
    if (img.rgba[i * 4 + 3] === 0) {
      continue;
    }
    opaque += 1;
    if (
      img.rgba[i * 4] === CYAN[0] &&
      img.rgba[i * 4 + 1] === CYAN[1] &&
      img.rgba[i * 4 + 2] === CYAN[2]
    ) {
      cyan += 1;
    }
    if (
      img.rgba[i * 4] === ORANGE[0] &&
      img.rgba[i * 4 + 1] === ORANGE[1] &&
      img.rgba[i * 4 + 2] === ORANGE[2]
    ) {
      orange += 1;
    }
  }
  return { opaque, cyan, orange };
}

/** Pairwise logical-pixel difference between two cards. */
function diffPx(a, b) {
  assert.equal(a.w, b.w);
  assert.equal(a.h, b.h);
  let diff = 0;
  for (let i = 0; i < a.w * a.h; i += 1) {
    const o = i * 4;
    if (
      a.rgba[o] !== b.rgba[o] ||
      a.rgba[o + 1] !== b.rgba[o + 1] ||
      a.rgba[o + 2] !== b.rgba[o + 2] ||
      a.rgba[o + 3] !== b.rgba[o + 3]
    ) {
      diff += 1;
    }
  }
  return diff;
}

test("the committed SH-06 sheet is an image-model JPEG on flat ground", () => {
  assert.ok(SHEET_FILE.endsWith(".jpg"), `master is ${SHEET_FILE}, expected an SH-06-*.jpg`);
  const raw = fs.readFileSync(path.join(RESULTS, SHEET_FILE));
  assert.ok(raw.length > 50000, "expected a non-trivial model sheet file");
  assert.deepEqual(
    Array.from(raw.subarray(0, 2)),
    [0xff, 0xd8],
    "the SH-06 master carries JPEG magic — a PNG names a hand-drawn substitute",
  );
  const decoded = slicer.decodeImage(raw);
  assert.ok(decoded.w >= 1024 && decoded.h >= 128, `sheet is ${decoded.w}x${decoded.h}`);
  // Flat keyable field, not a busy scene: the border keys transparent.
  const keyed = slicer.chromaKey(decoded);
  let border = 0;
  let clear = 0;
  for (let x = 0; x < keyed.w; x += 1) {
    for (const y of [0, keyed.h - 1]) {
      border += 1;
      if (keyed.rgba[(y * keyed.w + x) * 4 + 3] === 0) {
        clear += 1;
      }
    }
  }
  assert.ok(clear >= border * 0.99, `sheet border keys ${clear}/${border} — expected flat chroma ground`);
});

test("no procedural SH-06 PNG substitutes exist beside the master", () => {
  const substitutes = fs
    .readdirSync(RESULTS)
    .filter((name) => name.startsWith("SH-06-") && name.toLowerCase().endsWith(".png"));
  assert.deepEqual(substitutes, [], `procedural SH-06 substitutes refused: ${substitutes.join(", ")}`);
});

test("the sheet splits into fourteen gutter-separated figures", () => {
  assert.equal(SPAN_COUNT, 14);
  const spans = splitSpans();
  assert.equal(spans.length, 14);
  for (const [a, b] of spans) {
    assert.ok(b - a + 1 >= 40, `span ${a}..${b} is too narrow for a figure`);
  }
});

test("the plan maps eleven spans onto the eleven 80x110 soldier cards", () => {
  assert.equal(SOLDIER_PLAN.length, 11);
  const keys = SOLDIER_PLAN.map((row) => row.key);
  assert.deepEqual(keys, [
    "soldier.idle",
    "soldier.idle.1",
    "soldier.run.0",
    "soldier.run.1",
    "soldier.run.2",
    "soldier.run.3",
    "soldier.jet",
    "soldier.jet.1",
    "soldier.crouch",
    "soldier.fall",
    "soldier.dead",
  ]);
  const seen = new Set(SOLDIER_PLAN.map((row) => row.span));
  assert.equal(seen.size, 11, "each card maps a distinct figure span");
  for (const span of seen) {
    assert.ok(span >= 0 && span < SPAN_COUNT, `span ${span} is outside the fourteen-figure sheet`);
  }
  const cells = sliceCells();
  assert.equal(cells.length, 11);
  for (const cell of cells) {
    assert.equal(cell.w, 80);
    assert.equal(cell.h, 110);
  }
});

test("every card pixel sits inside the twelve-colour palette lock", () => {
  const allowed = new Set(slicer.PALETTE_12.map((c) => c.join(",")));
  for (const cell of sliceCells()) {
    for (let i = 0; i < cell.w * cell.h; i += 1) {
      if (cell.rgba[i * 4 + 3] === 0) {
        continue;
      }
      const triplet = [cell.rgba[i * 4], cell.rgba[i * 4 + 1], cell.rgba[i * 4 + 2]].join(",");
      assert.ok(allowed.has(triplet), `card pixel ${triplet} leaks outside the palette lock`);
    }
  }
});

test("the visor slit and pauldron stripe read on the live cards", () => {
  const cells = sliceCells();
  cells.forEach((cell, n) => {
    const key = SOLDIER_PLAN[n].key;
    if (key === "soldier.dead") {
      return;
    }
    const { opaque, cyan, orange } = census(cell);
    assert.ok(opaque >= 2000, `${key} holds a figure (${opaque} opaque px)`);
    assert.ok(orange >= 8, `${key} carries the orange pauldron stripe (${orange}px)`);
    assert.ok(cyan >= 3, `${key} carries the cyan visor slit (${cyan}px)`);
  });
});

test("the dead card lies flat with a dark visor and a kept stripe", () => {
  const cells = sliceCells();
  const n = SOLDIER_PLAN.findIndex((row) => row.key === "soldier.dead");
  assert.ok(n >= 0, "expected a soldier.dead row in the plan");
  const { opaque, cyan, orange } = census(cells[n]);
  // Lying figure scales to an 80-wide band (~53 tall), so it carries
  // fewer pixels than the full-height upright cards — still a full body.
  assert.ok(opaque >= 1500, `soldier.dead holds a figure (${opaque} opaque px)`);
  assert.equal(cyan, 0, `soldier.dead visor reads dark (${cyan} cyan px)`);
  assert.ok(orange >= 8, `soldier.dead keeps the orange pauldron stripe (${orange}px)`);
  const box = bbox(cells[n]);
  assert.ok(box.w > box.h, `soldier.dead lies flat (${box.w}x${box.h})`);
  assert.ok(box.w >= 60, `soldier.dead spans ${box.w}px wide, expected >= 60`);
  assert.ok(box.h <= 70, `soldier.dead stays low (${box.h}px), expected <= 70`);
});

test("rotateCCW is an exact rigid transpose: head-top rows map to head-left columns", () => {
  // Synthetic 2x3 buffer with distinct corner triplets (plus one
  // transparent pixel): dst(x', y') must equal src(w-1-y', x') with
  // no blending — every output pixel equals exactly one input pixel.
  const w = 2;
  const h = 3;
  const px = [
    [255, 0, 0, 255],
    [0, 255, 0, 255],
    [0, 0, 255, 255],
    [255, 255, 255, 255],
    [10, 20, 30, 255],
    [0, 0, 0, 0],
  ];
  const rgba = Buffer.alloc(w * h * 4, 0);
  px.forEach((c, i) => {
    rgba[i * 4] = c[0];
    rgba[i * 4 + 1] = c[1];
    rgba[i * 4 + 2] = c[2];
    rgba[i * 4 + 3] = c[3];
  });
  const out = rotateCCW({ w, h, rgba });
  // Output dims are transposed.
  assert.equal(out.w, h);
  assert.equal(out.h, w);
  const at = (img, iw, x, y) => Array.from(img.rgba.subarray((y * iw + x) * 4, (y * iw + x) * 4 + 4));
  const srcAt = (x, y) => at({ rgba }, w, x, y);
  // Spot-check the mapping: dst(x', y') = src(w-1-y', x').
  assert.deepEqual(at(out, out.w, 0, 0), srcAt(1, 0));
  assert.deepEqual(at(out, out.w, 2, 0), srcAt(1, 2));
  assert.deepEqual(at(out, out.w, 0, 1), srcAt(0, 0));
  assert.deepEqual(at(out, out.w, 1, 1), srcAt(0, 1));
  // Alpha preserved exactly, including the transparent pixel.
  assert.deepEqual(at(out, out.w, 2, 0), [0, 0, 0, 0]);
  // No blending: every output quad equals exactly one input quad
  // (multiset equality over the six pixels).
  const key = (c) => c.join(",");
  const inputs = px.map(key).sort();
  const outputs = [];
  for (let y = 0; y < out.h; y += 1) {
    for (let x = 0; x < out.w; x += 1) {
      outputs.push(key(at(out, out.w, x, y)));
    }
  }
  assert.deepEqual(outputs.sort(), inputs);
});

test("the committed dead/idle cards derive byte-for-byte from sliceCells()", () => {
  // Byte-proof derivation: the shipped PNGs decode to the same opaque
  // pixels sliceCells() emits from SH-06-v1.jpg — pinning that the art
  // derives from the image-model master through the slicer, never
  // hand-drawn. Covers the baked dead card (span 9 transpose + visor
  // kill) and an untouched live card.
  const cells = sliceCells();
  const rows = [
    ["soldier.dead", "characters/soldier_hurt.png"],
    ["soldier.idle", "characters/soldier_idle.png"],
  ];
  for (const [key, file] of rows) {
    const n = SOLDIER_PLAN.findIndex((row) => row.key === key);
    assert.ok(n >= 0, `expected a ${key} row in the plan`);
    const emitted = cells[n];
    const decoded = slicer.decodePng(fs.readFileSync(path.join(ATLAS_DIR, file)));
    assert.equal(decoded.w, emitted.w);
    assert.equal(decoded.h, emitted.h);
    let opaque = 0;
    for (let i = 0; i < emitted.w * emitted.h; i += 1) {
      const o = i * 4;
      const eA = emitted.rgba[o + 3];
      const dA = decoded.rgba[o + 3];
      assert.equal(dA, eA, `${key} pixel ${i} alpha ${dA} vs emitted ${eA}`);
      if (eA === 0) {
        continue;
      }
      opaque += 1;
      assert.equal(decoded.rgba[o], emitted.rgba[o], `${key} pixel ${i} red drifts from sliceCells()`);
      assert.equal(decoded.rgba[o + 1], emitted.rgba[o + 1], `${key} pixel ${i} green drifts from sliceCells()`);
      assert.equal(decoded.rgba[o + 2], emitted.rgba[o + 2], `${key} pixel ${i} blue drifts from sliceCells()`);
    }
    assert.ok(opaque >= 1500, `${key} holds a figure (${opaque} opaque px)`);
  }
});

test("the walk cycle reads as four distinct frames", () => {
  const cells = sliceCells();
  // Any two stride cards reposition ~10% of the figure pixels (whole
  // legs plus the torso shift), so the cycle reads instead of shimmering.
  const run = [cells[2], cells[3], cells[4], cells[5]];
  for (let a = 0; a < run.length; a += 1) {
    for (let b = a + 1; b < run.length; b += 1) {
      const d = diffPx(run[a], run[b]);
      assert.ok(d > 200, `run frames ${a} vs ${b} differ by ${d}px, expected > 200`);
    }
  }
  // The idle and jet pairs breathe too (same silhouette, shifted limbs).
  assert.ok(diffPx(cells[0], cells[1]) > 200, "idle pair differs");
  assert.ok(diffPx(cells[6], cells[7]) > 200, "jet pair differs");
});

/** Mean Rec.601 luminance of the opaque pixels (0-255). */
function meanLuminance(cell) {
  let opaque = 0;
  let sum = 0;
  for (let i = 0; i < cell.w * cell.h; i += 1) {
    if (cell.rgba[i * 4 + 3] < 16) {
      continue;
    }
    opaque += 1;
    sum +=
      0.2126 * cell.rgba[i * 4] +
      0.7152 * cell.rgba[i * 4 + 1] +
      0.0722 * cell.rgba[i * 4 + 2];
  }
  assert.ok(opaque > 0, "expected opaque pixels");
  return sum / opaque;
}

/** Opaque bounding box of a card (logical px). */
function bbox(cell) {
  let minX = cell.w;
  let maxX = -1;
  let minY = cell.h;
  let maxY = -1;
  for (let y = 0; y < cell.h; y += 1) {
    for (let x = 0; x < cell.w; x += 1) {
      if (cell.rgba[(y * cell.w + x) * 4 + 3] < 16) {
        continue;
      }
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
  return { w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** Kilima mid-ridge hex, parsed from the renderer source of truth. */
function kilimaMidHex() {
  const src = fs.readFileSync(
    path.join(__dirname, "..", "packages", "client", "src", "view", "backdrop.ts"),
    "utf8",
  );
  const block = src.split("const KILIMA_BACKDROP")[1].split(";")[0];
  const m = block.match(/midHex:\s*0x([0-9a-fA-F]+)/);
  assert.ok(m?.[1] !== undefined, "expected midHex in KILIMA_BACKDROP");
  return Number.parseInt(m[1], 16);
}

function luminanceOfHex(hex) {
  return (
    0.2126 * ((hex >> 16) & 255) + 0.7152 * ((hex >> 8) & 255) + 0.0722 * (hex & 255)
  );
}

test("the idle card reads chunky, not thin (issue #473)", () => {
  const cells = sliceCells();
  const box = bbox(cells[0]);
  // Chunky ME-08 shoulders: the side-profile torso fills the card
  // height at a 40px shoulder run (36% of card height, same chunk class
  // as the 3/4-view ME-08 reference once normalised for view).
  assert.ok(box.w >= 38, `idle silhouette spans ${box.w}px, expected >= 38`);
  assert.ok(box.h >= 100, `idle figure fills the card height (${box.h}px)`);
  const { opaque } = census(cells[0]);
  assert.ok(opaque >= 2000, `idle figure fills ${opaque}px, expected >= 2000`);
});

test("the kit holds mid-tone value and clears the contrast bars (issue #473)", () => {
  const cells = sliceCells();
  const keys = SOLDIER_PLAN.map((row) => row.key);
  // Slate-mapped model plates: every card averages in the high-40s to
  // mid-50s — dark armour, but far clear of both the near-black first
  // cut (~30s) confusion and, crucially, the pale platform tops below.
  cells.forEach((cell, n) => {
    const lum = meanLuminance(cell);
    // Dead reads marginally darker by construction (visor cyan baked to
    // near-black), so it carries a 40 floor; live cards keep the 44 bar.
    const floor = keys[n] === "soldier.dead" ? 40 : 44;
    assert.ok(lum >= floor && lum <= 62, `${keys[n]} luminance ${lum.toFixed(1)} inside [${floor}, 62]`);
  });
  // In-game bar (the issue contract): >= 25 clear of the platform tops
  // behind the sprite (kilima solid/oneway tiles).
  const idle = meanLuminance(cells[0]);
  const tilesDir = path.join(
    __dirname,
    "..",
    "packages",
    "client",
    "assets",
    "atlas",
    "tiles",
  );
  for (const tile of ["tile-kilima-solid.png", "tile-kilima-oneway.png"]) {
    const raw = fs.readFileSync(path.join(tilesDir, tile));
    const decoded = slicer.decodeImage(raw);
    let opaque = 0;
    let sum = 0;
    for (let i = 0; i < decoded.w * decoded.h; i += 1) {
      if (decoded.rgba[i * 4 + 3] < 16) {
        continue;
      }
      opaque += 1;
      sum +=
        0.2126 * decoded.rgba[i * 4] +
        0.7152 * decoded.rgba[i * 4 + 1] +
        0.0722 * decoded.rgba[i * 4 + 2];
    }
    const tileLum = sum / opaque;
    assert.ok(
      Math.abs(idle - tileLum) >= 25,
      `idle ${idle.toFixed(1)} vs ${tile} ${tileLum.toFixed(1)}: expected >= 25`,
    );
  }
  // Dark-slate backdrop bar: the armour shares the slate family, so the
  // bar is read off the mid ridge only — the figure separates from it
  // via the dark outline plus the bright visor/stripe accents.
  const backLum = luminanceOfHex(kilimaMidHex());
  assert.ok(
    Math.abs(idle - backLum) >= 8,
    `idle ${idle.toFixed(1)} vs backdrop mid ${backLum.toFixed(1)}: expected >= 8`,
  );
});

test("sliceSoldier emits the kit and merges the atlas pair", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "slice-soldier-"));
  fs.mkdirSync(path.join(tmp, "characters"), { recursive: true });
  const manifest = {
    "soldier.idle": { file: "characters/soldier_idle.png", atlas: "characters.json", w: 80, h: 110 },
  };
  const atlas = {
    meta: { app: "scrapline", version: 1, family: "characters" },
    frames: {
      "soldier.idle": { file: "characters/soldier_idle.png", x: 0, y: 0, w: 80, h: 110 },
    },
  };
  fs.writeFileSync(path.join(tmp, "manifest.json"), JSON.stringify(manifest));
  fs.writeFileSync(path.join(tmp, "characters.json"), JSON.stringify(atlas));
  const written = sliceSoldier(tmp);
  assert.equal(written.length, 11);
  const outManifest = JSON.parse(fs.readFileSync(path.join(tmp, "manifest.json"), "utf8"));
  const outAtlas = JSON.parse(fs.readFileSync(path.join(tmp, "characters.json"), "utf8"));
  for (const row of SOLDIER_PLAN) {
    assert.deepEqual(outManifest[row.key], {
      file: row.file,
      atlas: "characters.json",
      w: 80,
      h: 110,
    });
    assert.deepEqual(outAtlas.frames[row.key], {
      file: row.file,
      x: 0,
      y: 0,
      w: 80,
      h: 110,
    });
    const buf = fs.readFileSync(path.join(tmp, row.file));
    assert.deepEqual(buf.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
});

test("sliceSoldier refuses a missing atlas index loudly", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "slice-soldier-"));
  assert.throws(() => sliceSoldier(tmp), /slice-soldier:emit/);
});

test("the committed atlas carries the new cards at the staged boxes", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ATLAS_DIR, "manifest.json"), "utf8"));
  const atlas = JSON.parse(fs.readFileSync(path.join(ATLAS_DIR, "characters.json"), "utf8"));
  for (const row of SOLDIER_PLAN) {
    assert.deepEqual(manifest[row.key], {
      file: row.file,
      atlas: "characters.json",
      w: 80,
      h: 110,
    });
    assert.deepEqual(atlas.frames[row.key], {
      file: row.file,
      x: 0,
      y: 0,
      w: 80,
      h: 110,
    });
    const buf = fs.readFileSync(path.join(ATLAS_DIR, row.file));
    const png = slicer.decodePng(buf);
    assert.equal(png.w, 80);
    assert.equal(png.h, 110);
  }
});
