// Row plate regression (issue #447): the CH-14 list-row plates shipped
// as navy checkerboard with quantisation-snapped red specks because the
// slicer reproduced the mockup's dithered interior and the rules painted
// it with border-image fill. The plates are re-sliced with flat
// interiors, every row rule rides a fill-free 9-slice frame over a flat
// token, and the residue audit below keeps magenta out of all ui/*.png.
// Static scans plus committed-byte proofs only (no browser in CI),
// mirroring the ruleBodies/sliceValues helpers from
// tests/panel-regression.test.js and the decodePng path from
// tests/art-gate.test.js.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { decodePng, scanChromaResidue } = require("../tools/slice-sheet");
const { sliceCells } = require("../tools/slice-chrome");

const ROOT = path.join(__dirname, "..");
const ATLAS_UI = path.join(ROOT, "packages", "client", "assets", "atlas", "ui");
const CHROME_CSS = path.join(ROOT, "packages", "client", "public", "components", "chrome.css");

// Shipped row plates: file, flat interior tone (the token it matches in
// chrome.css), and canvas (the manifest pins 244x36; a resize would churn
// every list surface).
const ROW_PLATES = [
  { file: "row.png", flat: [0x16, 0x21, 0x3a], background: "var(--color-elevated)" },
  { file: "row.hover.png", flat: [0x2a, 0x35, 0x50], background: "var(--color-border)" },
  { file: "row.selected.png", flat: [0x16, 0x21, 0x3a], background: "var(--color-elevated)" },
];

/** Decode one committed atlas PNG to { w, h, rgba }. */
function decodeAtlas(name) {
  return decodePng(fs.readFileSync(path.join(ATLAS_UI, name)));
}

/** Opaque bounding box of an image (the shipped rows carry margins). */
function opaqueBox(img) {
  let minX = img.w;
  let minY = img.h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < img.h; y += 1) {
    for (let x = 0; x < img.w; x += 1) {
      if (img.rgba[(y * img.w + x) * 4 + 3] !== 0) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
  }
  assert.ok(maxX >= 0, "expected opaque pixels");
  return { minX, minY, maxX, maxY };
}

/**
 * Interior pixels: past the 4px border-image frame, above the 4px bottom
 * rule band. This is exactly what the fill used to paint (and speckle);
 * with slice 4 it never paints, so it must read as one flat tone.
 */
function interiorPixels(img, box) {
  const out = [];
  for (let y = 4; y < img.h - 4; y += 1) {
    if (y >= box.maxY - 3) {
      continue;
    }
    for (let x = 4; x < img.w - 4; x += 1) {
      out.push([x, y]);
    }
  }
  return out;
}

function chrome() {
  return fs.readFileSync(CHROME_CSS, "utf8");
}

/** Bodies of every rule block whose declarations mention `fragment`. */
function bodiesMentioning(source, fragment) {
  const out = [];
  for (const chunk of source.split("}")) {
    const brace = chunk.indexOf("{");
    if (brace === -1) {
      continue;
    }
    const body = chunk.slice(brace + 1);
    if (body.includes(fragment)) {
      out.push(body);
    }
  }
  return out;
}

/** Every border-image-slice declaration value inside a merged body. */
function sliceValues(merged) {
  const out = [];
  const pattern = /border-image-slice\s*:\s*([^;]+);/g;
  let found = pattern.exec(merged);
  while (found !== null) {
    out.push(found[1].trim());
    found = pattern.exec(merged);
  }
  return out;
}

test("residue audit: no ui/*.png pixel matches the magenta predicate", () => {
  const files = fs
    .readdirSync(ATLAS_UI)
    .filter((name) => name.endsWith(".png"))
    .sort();
  assert.ok(files.length > 0, "expected shipped ui/*.png assets");
  for (const name of files) {
    const found = scanChromaResidue(decodeAtlas(name));
    assert.equal(
      found.count,
      0,
      `${name} carries ${found.count} chroma-key residue pixels (e.g. ${JSON.stringify(found.sample)}) — magenta must never reach a shipped asset`,
    );
  }
});

for (const { file, flat } of ROW_PLATES) {
  test(`${file} carries no quantisation-snapped red`, () => {
    const img = decodeAtlas(file);
    for (let i = 0; i < img.w * img.h; i += 1) {
      const o = i * 4;
      if (img.rgba[o + 3] === 0) {
        continue;
      }
      assert.ok(
        !(img.rgba[o] === 239 && img.rgba[o + 1] === 68 && img.rgba[o + 2] === 68),
        `${file} still ships palette red at (${i % img.w}, ${Math.floor(i / img.w)}) — re-slice from CH-14 with a flat interior`,
      );
    }
  });

  test(`${file} interior is one flat tone past the frame and rule`, () => {
    const img = decodeAtlas(file);
    assert.equal(img.w, 244, `${file} width must stay 244 (manifest pins it)`);
    assert.equal(img.h, 36, `${file} height must stay 36 (manifest pins it)`);
    const box = opaqueBox(img);
    const seen = new Set();
    for (const [x, y] of interiorPixels(img, box)) {
      const o = (y * img.w + x) * 4;
      assert.equal(img.rgba[o + 3], 255, `${file} interior must be opaque at (${x}, ${y})`);
      seen.add(`${img.rgba[o]},${img.rgba[o + 1]},${img.rgba[o + 2]}`);
    }
    assert.deepEqual(
      [...seen],
      [`${flat[0]},${flat[1]},${flat[2]}`],
      `${file} interior must be flat ${flat.map((v) => v.toString(16).padStart(2, "0")).join("")}`,
    );
  });
}

test("row slicer cells ship flat interiors with no snapped red", () => {
  const cells = sliceCells().filter((cell) => cell.id === "row");
  assert.equal(cells.length, 3, "CH-14 must slice into exactly default/hover/selected");
  const flats = {
    "": [0x16, 0x21, 0x3a],
    hover: [0x2a, 0x35, 0x50],
    selected: [0x16, 0x21, 0x3a],
  };
  for (const cell of cells) {
    const flat = flats[cell.suffix];
    assert.ok(flat, `unexpected row suffix ${JSON.stringify(cell.suffix)}`);
    assert.equal(cell.img.w, 244, `row cell ${cell.suffix || "base"} width`);
    assert.equal(cell.img.h, 36, `row cell ${cell.suffix || "base"} height`);
    const box = opaqueBox(cell.img);
    const seen = new Set();
    for (const [x, y] of interiorPixels(cell.img, box)) {
      const o = (y * cell.img.w + x) * 4;
      assert.equal(cell.img.rgba[o + 3], 255, "row cell interior must be opaque");
      assert.ok(
        !(cell.img.rgba[o] === 239 && cell.img.rgba[o + 1] === 68 && cell.img.rgba[o + 2] === 68),
        `row cell ${cell.suffix || "base"} still carries snapped red`,
      );
      seen.add(`${cell.img.rgba[o]},${cell.img.rgba[o + 1]},${cell.img.rgba[o + 2]}`);
    }
    assert.deepEqual([...seen], [`${flat[0]},${flat[1]},${flat[2]}`]);
  }
});

for (const { file, background } of ROW_PLATES) {
  test(`${file} rules ride a fill-free frame over a flat token`, () => {
    const source = chrome();
    const bodies = bodiesMentioning(source, `ui/${file}`);
    assert.ok(bodies.length >= 1, `chrome.css must plate rules with ui/${file}`);
    const merged = bodies.join("\n");
    const slices = sliceValues(merged);
    assert.ok(slices.length >= 1, `ui/${file} rules must set border-image-slice`);
    for (const value of slices) {
      assert.doesNotMatch(value, /fill/, `ui/${file} must drop the fill so the dither never paints`);
      assert.equal(value, "4", `ui/${file} slice must stay 4`);
    }
    assert.match(
      merged,
      new RegExp(`background-color\\s*:\\s*${background.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
      `ui/${file} interior must paint ${background}`,
    );
    assert.doesNotMatch(
      merged,
      /background-color\s*:\s*(transparent|none)/,
      `ui/${file} interior must not be transparent or none`,
    );
  });
}
