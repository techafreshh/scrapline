// Painted-HD menu type + CTA skin contract tests (issues #381, #496):
// black-box HTTP probes for /menu.css plus static scans proving the CTA
// label clears 24px on a warm rounded face with no pixel frame, the
// wordmark clears 56px as the largest element in clean sans type, the
// six secondaries clear 16px on one consistent inset, and the panel
// lands in the 282-333px band. Mirrors tests/menu-cta.test.js (freePort
// + spawned server.js + get() + ruleBody/declarationValue helpers).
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
const SRC_HTML = path.join(ROOT, "packages", "client", "index.html");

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

/** Slice of the painted-HD tail appended by issue #496. */
function paintedTail(source) {
  const marker = source.indexOf("Painted-HD menu pass (issue #496)");
  assert.ok(marker !== -1, "expected the painted-HD tail in menu.css");
  return source.slice(marker);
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

test("GET /menu.css returns 200 CSS carrying the A9 type hooks", async () => {
  const menu = await get("/menu.css");
  assert.equal(menu.status, 200);
  assert.match(menu.contentType, /text\/css/);
  assert.match(menu.text, /\.menu-logo/);
  assert.match(menu.text, /\.menu-cta/);
  assert.match(menu.text, /\.menu-secondary/);
});

test("static menu.css sets the CTA label past the 24px floor", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  const size = pxNumber(declarationValue(ruleBody(source, ".menu-cta"), "font-size"));
  assert.ok(size !== null, "CTA rule must set font-size");
  assert.ok(size >= 24, `CTA label must be >= 24px, got: ${size}px`);
});

test("static menu.css paints the CTA as a warm rounded face with no pixel frame", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  const tail = paintedTail(source);
  for (const selector of [
    "#stage #menu .menu-cta {",
    "#stage #menu .menu-cta:hover",
    "#stage #menu .menu-cta:active",
  ]) {
    const at = tail.indexOf(selector);
    assert.ok(at !== -1, `expected ${selector} in the painted-HD tail`);
    const body = tail.slice(tail.indexOf("{", at) + 1, tail.indexOf("}", tail.indexOf("{", at)));
    assert.equal(
      declarationValue(body, "border-image"),
      "none",
      `${selector} painted skin must clear the pixel frame`,
    );
    assert.match(
      declarationValue(body, "background") || "",
      /var\(--accent/,
      `${selector} painted face must reference the accent token`,
    );
  }
  const baseAt = tail.indexOf("#stage #menu .menu-cta {");
  const base = tail.slice(tail.indexOf("{", baseAt) + 1, tail.indexOf("}", tail.indexOf("{", baseAt)));
  assert.match(
    declarationValue(base, "color") || "",
    /var\(--color-bg/,
    "CTA ink must reference the dark token for contrast on the warm face",
  );
  assert.match(
    declarationValue(base, "border-radius") || "",
    /var\(--radius-14\)|14px/,
    "CTA painted face must round to the 14px token",
  );
  const hoverAt = tail.indexOf("#stage #menu .menu-cta:hover");
  const hover = tail.slice(tail.indexOf("{", hoverAt) + 1, tail.indexOf("}", tail.indexOf("{", hoverAt)));
  assert.match(
    declarationValue(hover, "box-shadow") || "",
    /var\(--shadow-warm\)|255,\s*107,\s*53/,
    "CTA hover must carry the warm glow token",
  );
  const pressAt = tail.indexOf("#stage #menu .menu-cta:active");
  const press = tail.slice(tail.indexOf("{", pressAt) + 1, tail.indexOf("}", tail.indexOf("{", pressAt)));
  assert.match(
    declarationValue(press, "box-shadow") || "",
    /inset/,
    "CTA press must keep the inset press shadow",
  );
});

test("static menu.css paints the flat-glass column, ghost pills, and muted tip", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  const tail = paintedTail(source);
  const columnAt = tail.indexOf("#stage #menu .menu-column {");
  assert.ok(columnAt !== -1, "expected the painted column rule in the tail");
  const column = tail.slice(tail.indexOf("{", columnAt) + 1, tail.indexOf("}", tail.indexOf("{", columnAt)));
  assert.equal(declarationValue(column, "border-image"), "none");
  assert.match(declarationValue(column, "border") || "", /var\(--color-hairline\)/);
  assert.match(declarationValue(column, "background") || "", /var\(--color-glass\)/);
  assert.match(declarationValue(column, "border-radius") || "", /var\(--radius-16\)|16px/);
  assert.match(declarationValue(column, "box-shadow") || "", /var\(--shadow-soft\)/);
  const ghostAt = tail.indexOf("#stage #menu .menu-secondary {");
  assert.ok(ghostAt !== -1, "expected the painted secondary rule in the tail");
  const ghost = tail.slice(tail.indexOf("{", ghostAt) + 1, tail.indexOf("}", tail.indexOf("{", ghostAt)));
  assert.equal(declarationValue(ghost, "border-image"), "none");
  assert.match(declarationValue(ghost, "background") || "", /transparent/);
  assert.match(declarationValue(ghost, "border-radius") || "", /var\(--radius-10\)|10px/);
  const tipAt = tail.indexOf("#stage #menu-tip {");
  assert.ok(tipAt !== -1, "expected the painted tip rule in the tail");
  const tip = tail.slice(tail.indexOf("{", tipAt) + 1, tail.indexOf("}", tail.indexOf("{", tipAt)));
  assert.equal(declarationValue(tip, "border-image"), "none");
  assert.match(declarationValue(tip, "color") || "", /var\(--color-muted\)/);
  assert.match(declarationValue(tip, "border-left") || "", /var\(--color-warm\)/);
  const titleAt = tail.indexOf("#stage #menu .menu-scene-title {");
  assert.ok(titleAt !== -1, "expected the painted scene title in the tail");
  const title = tail.slice(tail.indexOf("{", titleAt) + 1, tail.indexOf("}", tail.indexOf("{", titleAt)));
  assert.match(declarationValue(title, "font-family") || "", /var\(--font-ui\)/);
  assert.equal(pxNumber(declarationValue(title, "font-size")), 44);
  assert.equal(declarationValue(title, "letter-spacing"), "-0.5px");
  assert.match(tail, /#stage #menu #profile-badge\s*\{[^}]*background:\s*var\(--color-warm\)/);
  assert.match(tail, /#stage #menu #profile-name,[\s\S]*?border-bottom:\s*1px solid var\(--color-hairline\)/);
  assert.match(tail, /#stage #menu \.carousel-dot\s*\{[^}]*border-radius:\s*50%/);
  assert.match(tail, /#stage #menu \.map-card\.selected\s*\{[^}]*border-color:\s*var\(--color-warm\)/);
});

test("static menu.css makes the wordmark the largest element past 56px", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  const height = pxNumber(declarationValue(ruleBody(source, ".menu-logo"), "min-height"));
  assert.ok(height !== null, "wordmark rule must set min-height");
  assert.ok(height >= 56, `wordmark must be >= 56px tall, got: ${height}px`);
  const tail = paintedTail(source);
  const logoAt = tail.indexOf("#stage #menu .menu-logo {");
  assert.ok(logoAt !== -1, "expected the painted wordmark rule in the tail");
  const logo = tail.slice(tail.indexOf("{", logoAt) + 1, tail.indexOf("}", tail.indexOf("{", logoAt)));
  assert.match(
    declarationValue(logo, "background") || "",
    /none/,
    "painted wordmark must clear the art plate for clean sans type",
  );
  assert.match(
    declarationValue(logo, "color") || "",
    /var\(--color-text\)/,
    "painted wordmark must read in the text token",
  );
  assert.match(tail, /font-family:\s*var\(--font-ui\)/, "painted tail must set the UI sans stack");
  const cta = pxNumber(declarationValue(ruleBody(source, ".menu-cta"), "font-size"));
  assert.ok(height > (cta ?? 0), "wordmark box must outscale the CTA label");
});

test("static menu.css keeps every secondary label at 16px on one inset", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  const body = ruleBody(source, ".menu-secondary");
  const size = declarationValue(body, "font-size") || "";
  const resolved = size.includes("var(--font-body)") ? 16 : pxNumber(size);
  assert.ok(resolved !== null && resolved >= 16, `secondary labels must be >= 16px, got: ${size}`);
  assert.equal(
    declarationValue(body, "margin-left"),
    declarationValue(body, "margin-right"),
    "the six secondaries must share one consistent lateral inset",
  );
  assert.match(declarationValue(body, "margin-left") || "", /var\(--spacing/, "inset must ride the spacing scale");
});

test("static menu.css lands the panel inside the 282-333px band", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  const columns = declarationValue(ruleBody(source, ".menu-grid"), "grid-template-columns") || "";
  const track = pxNumber((columns.split(/\s+minmax\(0, 1fr\)/)[0].match(/,\s*([\d.]+px)\s*\)/) || [])[1] ?? null);
  assert.ok(track !== null, `grid first track must cap in px, got: ${columns}`);
  assert.ok(track >= 282 && track <= 333, `panel track must land 282-333px, got: ${track}px`);
  const cap = pxNumber(declarationValue(ruleBody(source, ".menu-column"), "max-width"));
  assert.ok(cap !== null, "menu column must set max-width");
  assert.ok(cap >= 282 && cap <= 333, `panel must land 282-333px, got: ${cap}px`);
  // 320px reads 25% of the 1280px viewport: inside the 22-26% mockup band.
  assert.ok(cap / 1280 >= 0.22 && cap / 1280 <= 0.26, `panel must read 22-26% of 1280px, got: ${(cap / 1280 * 100).toFixed(1)}%`);
});

test("static menu.css keeps the CTA summary chip inside the plate", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  const qp = ruleBody(source, "#quick-play");
  assert.equal(declarationValue(qp, "padding-left"), "var(--spacing-12)");
  assert.equal(declarationValue(qp, "padding-right"), "var(--spacing-12)");
  const chip = ruleBody(source, "#quick-play-chip");
  assert.equal(pxNumber(declarationValue(chip, "font-size")), 11);
  const pad = declarationValue(chip, "padding") || "";
  assert.match(pad, /var\(--spacing-8\)/);
});

test("static A9 type scale reads wordmark > CTA > secondary", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  const wordmark = pxNumber(declarationValue(ruleBody(source, ".menu-logo"), "min-height"));
  const cta = pxNumber(declarationValue(ruleBody(source, ".menu-cta"), "font-size"));
  const secondaryBody = ruleBody(source, ".menu-secondary");
  const secondaryRaw = declarationValue(secondaryBody, "font-size") || "";
  const secondary = secondaryRaw.includes("var(--font-body)") ? 16 : pxNumber(secondaryRaw);
  assert.ok(wordmark !== null && cta !== null && secondary !== null);
  assert.ok(wordmark > cta, "wordmark must outscale the CTA label");
  assert.ok(cta > secondary, "CTA label must outscale the secondary labels");
});

test("static menu.css upholds the token/image/stacking bans", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  assert.doesNotMatch(source, /#[0-9a-fA-F]{6}/, "menu.css stays token-only");
  assert.doesNotMatch(source, /background-image/, "menu.css must never tile an image");
  assert.doesNotMatch(source, /z-index/, "stacking stays owned by layers.css");
});

test("source index.html still mounts the wordmark, CTA, and six secondaries", () => {
  const source = fs.readFileSync(SRC_HTML, "utf8");
  assert.match(source, /<h1 class="menu-logo">Scrapline<\/h1>/);
  assert.match(source, /id="quick-play"/);
  const matches = source.match(/menu-secondary/g) || [];
  assert.equal(matches.length, 6, `expected 6 menu-secondary hits, got ${matches.length}`);
});
