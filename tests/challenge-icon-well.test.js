// Challenge icon well regression (issue #442): the 40x40 SC-05 icon well
// must ride panel.inset.png as a fill-free 9-slice frame over the flat
// panel token, and the done-state override must inherit it. Static CSS
// scans only (no browser in CI), mirroring the ruleBodies/
// declarationValue/sliceValues helpers from tests/panel-regression.test.js
// and the no-fill idiom from tests/hud-plates.test.js.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const CHROME_CSS = path.join(ROOT, "packages", "client", "public", "components", "chrome.css");

function chrome() {
  return fs.readFileSync(CHROME_CSS, "utf8");
}

/** Escape a selector for literal regex use. */
function escaped(selector) {
  return selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Bodies of every rule block whose selector list contains `selector`
 * (the house `#stage X, X` dual-selector idiom).
 */
function ruleBodies(source, selector) {
  const out = [];
  const chunks = source.split("}");
  for (const chunk of chunks) {
    const brace = chunk.indexOf("{");
    if (brace === -1) {
      continue;
    }
    const head = chunk.slice(0, brace);
    if (new RegExp(escaped(selector)).test(head)) {
      out.push(chunk.slice(brace + 1));
    }
  }
  return out;
}

/** First declaration value for `prop` inside a rule body (or null). */
function declarationValue(body, prop) {
  const match = new RegExp(`${prop}\\s*:\\s*([^;]+);`).exec(body || "");
  return match === null ? null : match[1].trim();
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

test("challenge icon well keeps the inset frame without the dithered fill", () => {
  const source = chrome();
  // ruleBodies also matches the done-state selector (it contains
  // ".challenge-icon"); keep only the base well block by plate rule.
  const base = ruleBodies(source, ".challenge-icon").filter((body) =>
    body.includes("panel.inset.png"),
  );
  assert.ok(base.length >= 1, "chrome.css must plate .challenge-icon with panel.inset.png");
  const merged = base.join("\n");
  assert.match(merged, /panel\.inset\.png/, "icon well must keep the inset plate");
  const slices = sliceValues(merged);
  assert.ok(slices.length >= 1, ".challenge-icon must set border-image-slice");
  for (const value of slices) {
    assert.doesNotMatch(value, /fill/, ".challenge-icon must drop the fill so the well stays flat");
  }
  assert.doesNotMatch(merged, /border-image-slice[^;]*fill/, ".challenge-icon must not fill the centre");
  assert.match(merged, /border-image-slice\s*:\s*8(?!\s*\d)/, "icon well slice must stay 8");
  assert.match(merged, /border-image-width\s*:\s*8px/, "icon well width must stay 8px");
  assert.match(merged, /border-image-repeat\s*:\s*stretch/, "icon well repeat must stay stretch");
  assert.match(merged, /image-rendering\s*:\s*pixelated/, "icon well must stay pixelated");
  assert.match(
    merged,
    /background-color\s*:\s*var\(--color-panel\)/,
    "icon well interior must paint the panel token",
  );
  assert.doesNotMatch(
    merged,
    /background-color\s*:\s*#[0-9a-fA-F]+/,
    "icon well interior must not use a raw hex background",
  );
});

test("challenge icon well interior is a token, never none or transparent", () => {
  const source = chrome();
  const merged = ruleBodies(source, ".challenge-icon")
    .filter((body) => body.includes("border-image-source"))
    .join("\n");
  const background = declarationValue(merged, "background-color");
  assert.ok(background !== null, ".challenge-icon must set background-color");
  assert.match(background, /^var\(--color-[a-z-]+\)$/, "icon well interior must be a var(--color-*) token");
  assert.notEqual(background, "none", "icon well interior must not be none");
  assert.notEqual(background, "transparent", "icon well interior must not be transparent");
});

test("done-state icon keeps the flat well and only recolors the edge", () => {
  const source = chrome();
  const merged = ruleBodies(source, '.challenge-row[data-done="true"] .challenge-icon').join("\n");
  assert.ok(merged.length > 0, "chrome.css must keep the done-state .challenge-icon override");
  assert.doesNotMatch(merged, /border-image-slice[^;]*fill/, "done-state icon must not reintroduce fill");
  assert.equal(
    declarationValue(merged, "border-image-source"),
    null,
    "done-state icon must not swap the inset plate",
  );
  assert.match(merged, /var\(--color-success\)/, "done-state icon must keep the lime edge semantics");
});
