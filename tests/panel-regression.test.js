// Panel regression proofs (issue #439): every overlay panel frame must be
// a 9-slice frame WITHOUT the dithered centre fill, sliders need a
// visible WebKit track plus thumb at 1x art geometry, toggles lock to
// the 2:1 art box, and all six overlay roots centre with internal
// scroll. Static CSS scans only (no browser in CI), mirroring the
// ruleBody/declarationValue helpers from tests/primitives.test.js and
// the assert.doesNotMatch fill idiom from tests/hud-plates.test.js.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const CHROME_CSS = path.join(ROOT, "packages", "client", "public", "components", "chrome.css");
const SETTINGS_CSS = path.join(ROOT, "packages", "client", "public", "overlays", "settings.css");
const LAYERS_CSS = path.join(ROOT, "packages", "client", "public", "layers.css");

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

test("large panel frames drop the dithered fill and paint a token interior", () => {
  const source = chrome();
  const frames = [
    { selector: "#settings .sl-panel", plate: "panel.elevated.png", slice: "12" },
    { selector: "#end-screen .sl-panel", plate: "panel.hazard.png", slice: "12" },
    { selector: "#end-standings", plate: "panel.inset.png", slice: "12" },
    { selector: ".locker-grid", plate: "panel.inset.png", slice: "12" },
    { selector: "#net-status .net-card", plate: "panel.elevated.png", slice: "12" },
    { selector: "#net-status .net-well", plate: "panel.inset.png", slice: "8" },
    { selector: "#respawn-card", plate: "panel.hazard.png", slice: "12" },
  ];
  for (const { selector, plate, slice } of frames) {
    const bodies = ruleBodies(source, selector).filter((body) => body.includes(plate));
    assert.ok(bodies.length >= 1, `chrome.css must plate ${selector} with ${plate}`);
    const merged = bodies.join("\n");
    const slices = sliceValues(merged);
    assert.ok(slices.length >= 1, `${selector} must set border-image-slice`);
    for (const value of slices) {
      assert.doesNotMatch(value, /fill/, `${selector} must drop the fill so the face stays flat`);
    }
    assert.match(
      merged,
      new RegExp(`border-image-slice\\s*:\\s*${slice}(?!\\s*\\d)`),
      `${selector} slice must stay ${slice}`,
    );
    assert.match(merged, /border-image-repeat\s*:\s*stretch/, `${selector} repeat must stay stretch`);
    assert.match(
      merged,
      /background-color\s*:\s*var\(--color-panel\)/,
      `${selector} interior must paint the panel token`,
    );
  }
});

test("toast stack frame drops the fill while entries keep their strip", () => {
  const source = chrome();
  const bodies = ruleBodies(source, "#toast").filter((body) => body.includes("panel.png"));
  assert.ok(bodies.length >= 1, "chrome.css must plate #toast with ui/panel.png");
  const merged = bodies.join("\n");
  assert.match(merged, /border-image-slice\s*:\s*12(?!\s*\d)/, "toast stack slice must be 12");
  assert.doesNotMatch(merged, /border-image-slice[^;]*fill/, "toast stack must not fill the centre");
  assert.match(merged, /border-image-width\s*:\s*12px/, "toast stack width must be 12px");
  assert.match(merged, /border-image-repeat\s*:\s*stretch/, "toast stack repeat must be stretch");
  // Entries keep their existing strip plate (untouched by this lap).
  const entries = ruleBodies(source, "#toast .toast-entry").join("\n");
  assert.match(entries, /url\("\.\.\/assets\/atlas\/ui\/toast\.png"\)/, "toast entries must keep ui/toast.png");
});

test("WebKit slider track mirrors the moz track at 1x art geometry", () => {
  const source = chrome();
  const bodies = ruleBodies(source, 'input[type="range"]::-webkit-slider-runnable-track');
  assert.ok(bodies.length >= 1, "chrome.css must carry a ::-webkit-slider-runnable-track rule");
  const merged = bodies.join("\n");
  assert.match(merged, /slider\.track\.png/, "WebKit track must ride slider.track.png");
  assert.match(merged, /184px 32px/, "WebKit track must size at the 184x32 art box");
  assert.match(merged, /height\s*:\s*32px/, "WebKit track must stand 32px tall");
  assert.match(merged, /image-rendering\s*:\s*pixelated/, "WebKit track must stay pixelated");
  // The 24px thumb centres in the 32px track with a 4px top offset.
  const thumbs = ruleBodies(source, "#music-volume::-webkit-slider-thumb").join("\n");
  assert.match(thumbs, /width\s*:\s*48px/, "WebKit thumb must stay 48px wide");
  assert.match(thumbs, /height\s*:\s*24px/, "WebKit thumb must stay 24px tall");
  assert.match(thumbs, /margin-top\s*:\s*4px/, "WebKit thumb must centre with a 4px top offset");
  // Generic thumb keeps future range inputs off the native WebKit thumb.
  const genericThumbs = ruleBodies(source, 'input[type="range"]::-webkit-slider-thumb').join("\n");
  assert.ok(genericThumbs.length >= 1, "chrome.css must carry a generic ::-webkit-slider-thumb rule");
  assert.match(genericThumbs, /slider\.thumb\.png/, "generic WebKit thumb must ride slider.thumb.png");
  assert.match(genericThumbs, /width\s*:\s*48px/, "generic WebKit thumb must stay 48px wide");
  assert.match(genericThumbs, /height\s*:\s*24px/, "generic WebKit thumb must stay 24px tall");
  assert.match(genericThumbs, /margin-top\s*:\s*4px/, "generic WebKit thumb must centre with a 4px top offset");
  assert.match(genericThumbs, /appearance\s*:\s*none/, "generic WebKit thumb must kill the native appearance");
  assert.match(genericThumbs, /image-rendering\s*:\s*pixelated/, "generic WebKit thumb must stay pixelated");
});

test("toggle plate locks to the 2:1 art box and never stretches", () => {
  const source = chrome();
  const merged = ruleBodies(source, ".sl-toggle,").join("\n");
  assert.ok(merged.length > 0, "chrome.css must plate .sl-toggle");
  assert.equal(declarationValue(merged, "width"), "58px", "toggle must span the 58px art width");
  assert.equal(declarationValue(merged, "height"), "28px", "toggle must stand the 28px art height");
  assert.match(declarationValue(merged, "flex") || "", /0\s+0/, "toggle must never flex-stretch");
  assert.match(merged, /toggle\.off\.png/, "toggle must ride the off plate");
  const on = ruleBodies(source, ".sl-toggle.on").join("\n");
  assert.match(on, /toggle\.on\.png/, "toggled switch must swap to the on plate");
});

test("settings range box matches the 1x track art", () => {
  const source = fs.readFileSync(SETTINGS_CSS, "utf8");
  const start = source.indexOf("#settings .setting-row input");
  assert.ok(start !== -1, "settings.css must scope the setting-row range");
  const body = source.slice(source.indexOf("{", start) + 1, source.indexOf("}", source.indexOf("{", start)));
  assert.equal(declarationValue(body, "width"), "184px", "range box must equal the 184px track art");
});

test("all six overlay roots centre with internal scroll containment", () => {
  const source = fs.readFileSync(LAYERS_CSS, "utf8");
  const start = source.indexOf("#end-screen");
  assert.ok(start !== -1, "layers.css must own the overlay band");
  const body = source.slice(source.indexOf("{", start) + 1, source.indexOf("}", source.indexOf("{", start)));
  assert.match(declarationValue(body, "inset") || "", /0/, "overlay roots must pin inset 0");
  assert.match(declarationValue(body, "display") || "", /flex/, "overlay roots must flex-centre");
  assert.match(declarationValue(body, "justify-content") || "", /center/, "overlay roots must centre");
  assert.match(declarationValue(body, "overflow-y") || "", /auto/, "overlay roots must scroll internally");
  for (const id of ["#setup", "#settings", "#howto", "#challenges", "#locker", "#end-screen"]) {
    assert.ok(source.includes(id), `layers.css band must carry ${id}`);
  }
});

test("slider input box layers a value-driven fill over the track art (issue #451)", () => {
  const source = chrome();
  const merged = ruleBodies(source, "#volume").join("\n");
  assert.ok(merged.length >= 1, "chrome.css must keep the #volume track-art rule");
  assert.match(merged, /slider\.track\.png/, "slider box must ride slider.track.png");
  assert.match(merged, /linear-gradient/, "slider box must layer the cyan fill gradient over the track");
  assert.match(
    merged,
    /background-color\s*:\s*transparent/,
    "slider box bed must stay transparent so the groove reads",
  );
  assert.match(merged, /--sl-fill/, "slider fill width must scale with --sl-fill");
  assert.match(merged, /184px - 48px/, "slider fill must span the (184px - 48px) thumb travel");
  assert.match(merged, /184px 32px/, "slider track layer must keep the 184x32 art box");
});

test("slider runnable-track beds stay transparent behind the art (issue #451)", () => {
  const source = chrome();
  for (const selector of [
    'input[type="range"]::-moz-range-track',
    'input[type="range"]::-webkit-slider-runnable-track',
  ]) {
    const merged = ruleBodies(source, selector).join("\n");
    assert.ok(merged.length >= 1, `chrome.css must carry a ${selector} rule`);
    assert.match(
      declarationValue(merged, "background-color") || "",
      /transparent/,
      `${selector} bed must stay transparent`,
    );
    assert.match(merged, /slider\.track\.png/, `${selector} must keep the track art`);
    assert.match(merged, /184px 32px/, `${selector} must keep the 184x32 art box`);
  }
});

test("panel card caps to the viewport with internal scroll and a bottom fade (issue #451)", () => {
  const panelPath = path.join(ROOT, "packages", "client", "public", "components", "panel.css");
  const source = fs.readFileSync(panelPath, "utf8");
  const merged = ruleBodies(source, ".sl-panel").join("\n");
  assert.ok(merged.length >= 1, "panel.css must carry a .sl-panel rule");
  assert.match(merged, /100vh - 48px/, "panel must cap at calc(100vh - 48px)");
  assert.match(merged, /100dvh - 48px/, "panel must cap at calc(100dvh - 48px)");
  assert.match(declarationValue(merged, "overflow-y") || "", /auto/, "panel must scroll internally");
  assert.match(
    declarationValue(merged, "overscroll-behavior") || "",
    /contain/,
    "panel must contain overscroll",
  );
  for (const prop of ["-webkit-mask-image", "mask-image"]) {
    const value = declarationValue(merged, prop) || "";
    assert.match(value, /linear-gradient\(to bottom/, `${prop} must fade to the bottom edge`);
    assert.match(value, /transparent/, `${prop} must fade to transparent`);
  }
});
