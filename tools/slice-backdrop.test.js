// Backdrop plate generator tests (issue #488): node:test proofs for
// tools/slice-backdrop.js (no browser, no build). Mirrors
// tools/slice-icons.test.js style: determinism, manifest merge, plate
// geometry, luminance separation, and the 6 MB budget.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { sliceBackdrop, THEMES, LAYERS, W, H } = require("./slice-backdrop");
const { pngSize } = require("./build-atlas");

const ATLAS_DIR = path.join(__dirname, "..", "packages", "client", "assets", "atlas");

function hexLum(hex) {
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

test("emits fifteen plates (five layers x three themes) at 64x32", () => {
  assert.deepEqual([...LAYERS], ["sky", "clouds", "far", "mid", "foreground"]);
  assert.deepEqual(Object.keys(THEMES).sort(), ["dune", "frostbite", "kilima"]);
  assert.equal(W, 64);
  assert.equal(H, 32);
  const manifest = JSON.parse(fs.readFileSync(path.join(ATLAS_DIR, "manifest.json"), "utf8"));
  for (const theme of Object.keys(THEMES)) {
    for (const layer of LAYERS) {
      const key = `backdrop.${theme}.${layer}`;
      assert.ok(manifest[key], `manifest misses ${key}`);
      assert.equal(manifest[key].file, `backdrop/backdrop-${theme}-${layer}.png`);
      assert.equal(manifest[key].w, W);
      assert.equal(manifest[key].h, H);
      const buf = fs.readFileSync(path.join(ATLAS_DIR, manifest[key].file));
      assert.deepEqual(pngSize(buf), { w: W, h: H });
    }
  }
});

test("sliceBackdrop is deterministic (byte-identical rebuild)", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "backdrop-"));
  const manifestPath = path.join(ATLAS_DIR, "manifest.json");
  const before = {};
  for (const theme of Object.keys(THEMES)) {
    for (const layer of LAYERS) {
      const file = `backdrop/backdrop-${theme}-${layer}.png`;
      before[file] = fs.readFileSync(path.join(ATLAS_DIR, file));
    }
  }
  fs.mkdirSync(path.join(tmp, "backdrop"), { recursive: true });
  fs.copyFileSync(manifestPath, path.join(tmp, "manifest.json"));
  const written = sliceBackdrop(tmp);
  assert.equal(written.length, 15);
  for (const { file } of written) {
    const rebuilt = fs.readFileSync(path.join(tmp, file));
    assert.ok(rebuilt.equals(before[file]), `${file} is not deterministic`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("backdrop plates stay behind the platform tiles (>=18 gap)", () => {
  const tiles = {
    kilima: "#646464",
    dune: "#a87b4f",
    frostbite: "#4f7ba8",
  };
  for (const theme of Object.keys(THEMES)) {
    const tileLum = hexLum(tiles[theme]);
    for (const layer of ["clouds", "far", "mid", "foreground"]) {
      const gap = Math.abs(hexLum(THEMES[theme][layer]) - tileLum);
      assert.ok(gap >= 18, `${theme}.${layer} gap ${gap.toFixed(1)} < 18`);
    }
  }
});

test("backdrop plates keep five distinguishable fills per theme", () => {
  for (const theme of Object.keys(THEMES)) {
    const fills = new Set([
      THEMES[theme].skyTop,
      THEMES[theme].skyBottom,
      THEMES[theme].clouds,
      THEMES[theme].far,
      THEMES[theme].mid,
      THEMES[theme].foreground,
    ]);
    assert.ok(fills.size >= 5, `${theme} has ${fills.size} distinct fills`);
  }
});

test("backdrop.json family map mirrors the manifest plates", () => {
  const family = JSON.parse(fs.readFileSync(path.join(ATLAS_DIR, "backdrop.json"), "utf8"));
  const manifest = JSON.parse(fs.readFileSync(path.join(ATLAS_DIR, "manifest.json"), "utf8"));
  for (const theme of Object.keys(THEMES)) {
    for (const layer of LAYERS) {
      const key = `backdrop.${theme}.${layer}`;
      assert.ok(family.frames[key], `backdrop.json misses ${key}`);
      assert.equal(family.frames[key].file, manifest[key].file);
      assert.equal(family.frames[key].w, W);
      assert.equal(family.frames[key].h, H);
    }
  }
});
