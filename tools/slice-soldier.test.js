// Unit + CLI tests for the soldier slicer driver (issue #461, act A1).
//
// Covers the ME-08 sheet plan: the committed sheet slices into exactly
// the eleven 80x110 soldier cards, every opaque pixel sits inside the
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
  SOLDIER_PLAN,
  SOLDIER_PITCH,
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

test("the committed ME-08 sheet exists and measures pitch 8", () => {
  const raw = fs.readFileSync(path.join(RESULTS, SHEET_FILE));
  assert.ok(raw.length > 1000, "expected a non-trivial sheet file");
  const found = slicer.detectPitch(slicer.chromaKey(slicer.decodeImage(raw)));
  assert.equal(found.pitch, SOLDIER_PITCH);
});

test("the sheet slices into the eleven 80x110 soldier cards", () => {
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
  const cells = sliceCells();
  assert.equal(cells.length, 11);
  for (const cell of cells) {
    assert.equal(cell.w, 80);
    assert.equal(cell.h, 110);
  }
});

test("every card pixel sits inside the twelve-colour palette lock", () => {
  const raw = fs.readFileSync(path.join(RESULTS, SHEET_FILE));
  const keyed = slicer.chromaKey(slicer.decodeImage(raw));
  const found = slicer.detectPitch(keyed);
  const quant = slicer.quantiseNearest(
    slicer.downscaleNearest(keyed, found.pitch, found.phaseX, found.phaseY),
  );
  const allowed = new Set(slicer.PALETTE_12.map((c) => c.join(",")));
  for (const cell of slicer.cropCells(quant, 11, 1)) {
    for (let i = 0; i < cell.img.w * cell.img.h; i += 1) {
      if (cell.img.rgba[i * 4 + 3] === 0) {
        continue;
      }
      const triplet = [cell.img.rgba[i * 4], cell.img.rgba[i * 4 + 1], cell.img.rgba[i * 4 + 2]].join(",");
      assert.ok(allowed.has(triplet), `card pixel ${triplet} leaks outside the palette lock`);
    }
  }
});

test("the visor slit and pauldron stripe read on every live card", () => {
  const cells = sliceCells();
  cells.forEach((cell, n) => {
    const key = SOLDIER_PLAN[n].key;
    const { opaque, cyan, orange } = census(cell);
    assert.ok(opaque > 500, `${key} holds a figure (${opaque} opaque px)`);
    assert.ok(orange >= 10, `${key} carries the orange pauldron stripe (${orange}px)`);
    if (key === "soldier.dead") {
      // Downed visor powers off: no cyan on the death card.
      assert.equal(cyan, 0);
    } else {
      assert.ok(cyan >= 8, `${key} carries the cyan visor slit (${cyan}px)`);
    }
  });
});

test("the walk cycle reads as four distinct frames", () => {
  const cells = sliceCells();
  // Any two stride cards reposition ~10% of the ~2800px figure (whole
  // legs plus the torso bob), so the cycle reads instead of shimmering.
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

/** Backdrop ridge hexes per theme, parsed from the renderer source of truth. */
function backdropRidgeHexes() {
  const src = fs.readFileSync(
    path.join(__dirname, "..", "packages", "client", "src", "view", "backdrop.ts"),
    "utf8",
  );
  const themes = ["KILIMA", "DUNE", "FROSTBITE"];
  const out = {};
  for (const theme of themes) {
    const block = src.split(`const ${theme}_BACKDROP`)[1].split(";")[0];
    const hex = (name) => {
      const m = block.match(new RegExp(`${name}:\\s*0x([0-9a-fA-F]+)`));
      assert.ok(m?.[1] !== undefined, `expected ${name} in ${theme}_BACKDROP`);
      return Number.parseInt(m[1], 16);
    };
    out[theme.toLowerCase()] = { far: hex("farHex"), mid: hex("midHex") };
  }
  return out;
}

/** Kilima backdrop slate hexes, parsed from the renderer source of truth. */
function kilimaBackdropHexes() {
  return backdropRidgeHexes().kilima;
}

function luminanceOfHex(hex) {
  return (
    0.2126 * ((hex >> 16) & 255) + 0.7152 * ((hex >> 8) & 255) + 0.0722 * (hex & 255)
  );
}

test("the idle card reads chunky, not thin (issue #473)", () => {
  const cells = sliceCells();
  const box = bbox(cells[0]);
  // Chunky ME-08 shoulders: 47px wide at the same 96px height (the
  // thin cut measured 39px), torso 24px with 7px limbs and 16px boots.
  assert.ok(box.w >= 44, `idle silhouette spans ${box.w}px, expected >= 44`);
  assert.ok(box.h >= 90 && box.h <= 100, `idle height ${box.h}px holds the card box`);
  const { opaque } = census(cells[0]);
  assert.ok(opaque >= 2400, `idle figure fills ${opaque}px, expected >= 2400`);
});

test("the kit holds mid-tone value and clears the contrast bars (issue #473)", () => {
  const cells = sliceCells();
  const keys = SOLDIER_PLAN.map((row) => row.key);
  // Mid-tone plates (EDGE/MUTED-led): every live card averages in
  // the upper-70s/low-80s, the downed card in the low-70s — clear of
  // both the near-black first cut (~52) and the pale platform tops.
  cells.forEach((cell, n) => {
    const lum = meanLuminance(cell);
    if (keys[n] === "soldier.dead") {
      assert.ok(lum >= 65 && lum <= 95, `dead luminance ${lum.toFixed(1)} inside [65, 95]`);
    } else {
      assert.ok(lum >= 74 && lum <= 95, `${keys[n]} luminance ${lum.toFixed(1)} inside [74, 95]`);
    }
  });
  // In-game bars: >= 25 clear of the platform tops behind the sprite
  // (kilima solid/oneway tiles) and >= 18 clear of the dark slate
  // backdrop (kilima far/mid ridges).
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
  const backdrop = kilimaBackdropHexes();
  for (const [name, hex] of Object.entries(backdrop)) {
    const backLum = luminanceOfHex(hex);
    assert.ok(
      Math.abs(idle - backLum) >= 18,
      `idle ${idle.toFixed(1)} vs backdrop ${name} ${backLum.toFixed(1)}: expected >= 18`,
    );
  }
});

// New-kit idle reference for the backwall bar (issue #480): the SH-06
// image-model idle measured 49.2 Rec.709 over opaque pixels as wired on
// the #478 attempt branch. The in-tree SH-05 idle is the legacy kit
// #478 replaces, so the backwall bar pins the incoming kit value — not
// the live sliceCells idle — and every theme backwall must clear it by
// the same 25 platform bar the solid/oneway tiles hold above.
const NEW_KIT_IDLE_LUM = 49.2;

test("the backwall tiles clear the new-kit idle by the platform bar (issue #480)", () => {
  const tilesDir = path.join(
    __dirname,
    "..",
    "packages",
    "client",
    "assets",
    "atlas",
    "tiles",
  );
  for (const tile of [
    "tile-kilima-backwall.png",
    "tile-dune-backwall.png",
    "tile-frostbite-backwall.png",
  ]) {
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
      Math.abs(tileLum - NEW_KIT_IDLE_LUM) >= 25,
      `${tile} ${tileLum.toFixed(1)} vs new-kit idle ${NEW_KIT_IDLE_LUM.toFixed(1)}: expected >= 25`,
    );
  }
});

test("the far ridges clear the new-kit idle by the ridge bar (issue #481)", () => {
  // Distant-ridge bar is 8 (the play-layer 25 bar is for tiles/backwalls):
  // every theme's far+mid ridge must clear the incoming SH-06 idle
  // (NEW_KIT_IDLE_LUM) by 8 Rec.709 so the figure holds against the far
  // backdrop in dark scenes. Hexes come from the backdrop.ts source of
  // truth, never hardcoded.
  const ridges = backdropRidgeHexes();
  for (const [theme, hexes] of Object.entries(ridges)) {
    for (const [ridge, hex] of Object.entries(hexes)) {
      const backLum = luminanceOfHex(hex);
      assert.ok(
        Math.abs(backLum - NEW_KIT_IDLE_LUM) >= 8,
        `idle ${NEW_KIT_IDLE_LUM.toFixed(1)} vs backdrop ${theme}-${ridge} ${backLum.toFixed(1)}: expected >= 8`,
      );
    }
  }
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

test("unreadable atlas entry fails the budget walk loudly", () => {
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
  const planted = path.join(tmp, "characters", "soldier_idle.png");
  fs.writeFileSync(planted, Buffer.from("processing"));
  const origStat = fs.statSync;
  const boom = new Error(`EACCES: permission denied, stat '${planted}'`);
  boom.code = "EACCES";
  fs.statSync = (p, ...args) => {
    if (p === planted) {
      throw boom;
    }
    return origStat(p, ...args);
  };
  try {
    assert.throws(() => sliceSoldier(tmp), /slice-soldier:emit/);
    assert.ok(
      !fs.existsSync(path.join(tmp, "characters", "soldier_walk1.png")),
      "the gate refuses before writing any card",
    );
  } finally {
    fs.statSync = origStat;
  }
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
