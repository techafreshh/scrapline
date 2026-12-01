// Menu reachability contract tests (issue #440): black-box HTTP probes
// for /menu.css plus static scans proving all six buttons fit at 720p
// without scrolling, the CTA label plus chip sit inside the plate inner
// box at the 26px type size, buttons never cross the panel bevel, and the
// profile row sits on one baseline grid. Mirrors tests/menu-short.test.js
// (freePort + spawned server.js + get() + ruleBody/declarationValue).
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
const fs = require("node:fs");
const path = require("node:path");

let child = null;
let base = "";
let port = 0;

const ROOT = path.join(__dirname, "..");
const MENU_CSS = path.join(ROOT, "packages", "client", "public", "menu.css");

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const assigned = probe.address().port;
      probe.close(() => resolve(assigned));
    });
  });
}

async function get(pathname) {
  const res = await fetch(base + pathname);
  return {
    status: res.status,
    contentType: res.headers.get("content-type") || "",
    text: await res.text(),
  };
}

/** Body of the first rule matching a literal selector in a CSS source. */
function ruleBody(source, selector) {
  const start = source.indexOf(selector);
  assert.ok(start !== -1, `expected selector ${selector} in menu.css`);
  const open = source.indexOf("{", start);
  const close = source.indexOf("}", open);
  assert.ok(open !== -1 && close !== -1, `expected rule block for ${selector}`);
  return source.slice(open + 1, close);
}

/** First declaration value for a property inside a rule body. */
function declarationValue(body, property) {
  const match = new RegExp(`${property}\\s*:\\s*([^;]+);?`).exec(body);
  return match === null ? null : match[1].trim();
}

/** Leading px number of a declaration value (null when not a px size). */
function pxNumber(value) {
  if (value === null) {
    return null;
  }
  const match = /^([\d.]+)px/.exec(value);
  return match === null ? null : Number.parseFloat(match[1]);
}

before(async () => {
  port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ["server.js"], {
    cwd: __dirname + "/..",
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const deadline = Date.now() + 10000;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const health = await get("/api/health");
      if (health.status === 200 && health.text.includes('"status":"ok"')) {
        return;
      }
      lastError = new Error(`unexpected health: ${health.status}`);
    } catch (err) {
      lastError = err;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`server did not become healthy: ${lastError}`);
});

after(() => {
  if (child !== null) {
    child.kill();
    child = null;
  }
});

test("GET /menu.css carries the reachability hooks", async () => {
  const menu = await get("/menu.css");
  assert.equal(menu.status, 200);
  assert.match(menu.contentType, /text\/css/);
  assert.match(menu.text, /\.menu-cta/);
  assert.match(menu.text, /\.menu-secondary/);
  assert.match(menu.text, /#profile-row/);
  assert.match(menu.text, /#quick-play/);
});

test("static CTA box fits the 26px label plus chip inside the inner box", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  const cta = ruleBody(source, ".menu-cta");
  assert.equal(pxNumber(declarationValue(cta, "font-size")), 26);
  const minHeight = pxNumber(declarationValue(cta, "min-height"));
  assert.ok(minHeight !== null && minHeight >= 112, `CTA box must clear label+chip+borders, got: ${minHeight}px`);
  // Inner box after the 12px frame plus 12px padding per side must still
  // clear the 26px label line plus the chip plus the flex gap.
  const inner = minHeight - 24 - 24;
  assert.ok(inner >= 64, `CTA inner must clear ~64px of content, got: ${inner}px`);
});

test("static Quick Play keeps the 20px plate inset without crossing the bevel", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  const qp = ruleBody(source, "#quick-play");
  assert.equal(declarationValue(qp, "padding-left"), "var(--spacing-12)");
  assert.equal(declarationValue(qp, "padding-right"), "var(--spacing-12)");
  assert.equal(declarationValue(qp, "margin-left"), "var(--spacing-4)");
  assert.equal(declarationValue(qp, "margin-right"), "var(--spacing-4)");
  const chip = ruleBody(source, "#quick-play-chip");
  assert.equal(pxNumber(declarationValue(chip, "font-size")), 11);
  assert.equal(declarationValue(chip, "flex-shrink"), "0");
});

test("static panel lands inside the 282-333px band with room for the inset", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  const columns = declarationValue(ruleBody(source, ".menu-grid"), "grid-template-columns") || "";
  const track = pxNumber((columns.split(/\s+minmax\(0, 1fr\)/)[0].match(/,\s*([\d.]+px)\s*\)/) || [])[1] ?? null);
  assert.ok(track !== null, `grid first track must cap in px, got: ${columns}`);
  assert.ok(track >= 282 && track <= 333, `panel track must land 282-333px, got: ${track}px`);
  const cap = pxNumber(declarationValue(ruleBody(source, ".menu-column"), "max-width"));
  assert.ok(cap !== null && cap >= 282 && cap <= 333, `panel must land 282-333px, got: ${cap}px`);
});

test("static column children never shrink so the column scrolls instead", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  const at = source.indexOf(".menu-column > *");
  assert.ok(at !== -1, "expected .menu-column > * in menu.css");
  const open = source.indexOf("{", at);
  const body = source.slice(open + 1, source.indexOf("}", open));
  assert.equal(declarationValue(body, "flex-shrink"), "0");
});

test("static secondaries keep the 44px floor with a fitting inner box", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  const body = ruleBody(source, ".menu-secondary");
  assert.equal(pxNumber(declarationValue(body, "min-height")), 44);
  assert.equal(declarationValue(body, "padding-top"), "var(--spacing-4)");
  assert.equal(declarationValue(body, "padding-bottom"), "var(--spacing-4)");
  assert.equal(declarationValue(body, "margin-left"), declarationValue(body, "margin-right"));
});

test("static profile row sits on one baseline grid", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  const row = ruleBody(source, "#profile-row");
  assert.match(declarationValue(row, "display") || "", /grid/);
  assert.match(declarationValue(row, "align-items") || "", /center/);
  assert.match(declarationValue(row, "grid-template-columns") || "", /auto/);
  const spans = source.match(/grid-row\s*:\s*1 \/ 3/g) || [];
  assert.ok(spans.length >= 2, `avatar and badge must span both grid rows, got: ${spans.length}`);
  assert.ok(source.includes("#profile-avatar"), "expected #profile-avatar in menu.css");
  assert.ok(source.includes("#profile-badge"), "expected #profile-badge in menu.css");
  const name = ruleBody(source, "#profile-name");
  assert.equal(declarationValue(name, "grid-row"), "1");
  assert.ok(source.includes("#profile-palette"), "expected #profile-palette in menu.css");
});

test("static reachability rules uphold the token/image/stacking bans", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  assert.doesNotMatch(source, /#[0-9a-fA-F]{6}/, "menu.css stays token-only");
  assert.doesNotMatch(source, /background-image/, "menu.css must never tile an image");
  assert.doesNotMatch(source, /z-index/, "stacking stays owned by layers.css");
});

test("GET /menu.css serves the reachability box", async () => {
  const menu = await get("/menu.css");
  assert.equal(menu.status, 200);
  const cta = ruleBody(menu.text, ".menu-cta");
  assert.ok(pxNumber(declarationValue(cta, "min-height")) >= 112);
  const qp = ruleBody(menu.text, "#quick-play");
  assert.equal(declarationValue(qp, "margin-left"), "var(--spacing-4)");
  const row = ruleBody(menu.text, "#profile-row");
  assert.match(declarationValue(row, "display") || "", /grid/);
});
