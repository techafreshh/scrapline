// Painted menu scene contract tests (issue #462): black-box HTTP
// probes for the ME-03 plate plus static scans proving the painted
// per-map scene (paint layers, hero, scene title/desc, orange CTA,
// bottom carousel strip, hidden live canvas) while the earlier menu
// contracts (CTA order, six secondaries, panel band, token bans) hold.
// Mirrors tests/menu-layout.test.js (freePort + spawned server.js +
// get() + ruleBody/declarationValue helpers).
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
const TOKENS_CSS = path.join(ROOT, "packages", "client", "public", "tokens.css");
const SRC_HTML = path.join(ROOT, "packages", "client", "index.html");
const SCENE_TS = path.join(ROOT, "packages", "client", "src", "menu", "scene.ts");
const MAIN_TS = path.join(ROOT, "packages", "client", "src", "main.ts");
const COMBINED = path.join(ROOT, "packages", "server", "src", "server.ts");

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

async function getBytes(pathname) {
  const res = await fetch(base + pathname);
  return {
    status: res.status,
    contentType: res.headers.get("content-type") || "",
    buffer: Buffer.from(await res.arrayBuffer()),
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

test("GET /assets/ui/menu-scene.jpg serves the ME-03 plate as JPEG", async () => {
  const res = await getBytes("/assets/ui/menu-scene.jpg");
  assert.equal(res.status, 200);
  assert.match(res.contentType, /image\/jpeg/);
  assert.deepEqual(
    Array.from(res.buffer.subarray(0, 2)),
    [0xff, 0xd8],
    "expected the JPEG SOI marker",
  );
  assert.ok(res.buffer.length > 10 * 1024, `plate is ${res.buffer.length} bytes, expected >10KB`);
});

test("GET /assets/atlas/characters/soldier_jump.png serves the hero frame", async () => {
  const res = await getBytes("/assets/atlas/characters/soldier_jump.png");
  assert.equal(res.status, 200);
  assert.match(res.contentType, /image\/png/);
  assert.deepEqual(
    Array.from(res.buffer.subarray(0, 8)),
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    "expected the PNG signature",
  );
});

test("GET / mounts the painted scene, hero, and title hooks", async () => {
  const root = await get("/");
  assert.equal(root.status, 200);
  assert.match(root.text, /id="menu-paint"/);
  assert.match(root.text, /menu-paint-sky/);
  assert.match(root.text, /menu-paint-mid/);
  assert.match(root.text, /id="menu-scene-title"/);
  assert.match(root.text, /Kilima Outpost/);
  assert.match(root.text, /id="menu-scene-desc"/);
  assert.match(root.text, /id="menu-hero-img"/);
  assert.match(root.text, /soldier_jump\.png/);
});

test("GET / keeps the brand lockup, CTA stack, and display-name cards", async () => {
  const root = await get("/");
  assert.equal(root.status, 200);
  assert.match(root.text, /<h1 class="menu-logo">Scrapline<\/h1>/);
  assert.match(root.text, /deterministic jetpack arena/);
  const ids = [
    "quick-play",
    "play",
    "play-online",
    "challenges-open",
    "locker-open",
    "settings-open",
    "howto-open",
  ];
  let cursor = -1;
  for (const id of ids) {
    const at = root.text.indexOf(`id="${id}"`);
    assert.ok(at !== -1, `expected id="${id}" in /`);
    assert.ok(at > cursor, `id="${id}" must follow the previous CTA in /`);
    cursor = at;
  }
  for (const name of ["Kilima Outpost", "Dune Refinery", "Frostbite Station"]) {
    assert.ok(root.text.includes(name), `expected card label "${name}" in /`);
  }
});

test("static index.html paints before the scrim with the hero in the soldier", () => {
  const source = fs.readFileSync(SRC_HTML, "utf8");
  const paint = source.indexOf('id="menu-paint"');
  const scrim = source.indexOf('class="menu-scrim"');
  assert.ok(paint !== -1 && scrim !== -1 && paint < scrim, "paint must precede the scrim veil");
  const soldier = source.indexOf('id="menu-soldier"');
  const hero = source.indexOf('id="menu-hero-img"');
  const flame = source.indexOf('id="menu-flame"');
  assert.ok(soldier !== -1 && hero > soldier && flame > hero, "hero portrait must ride inside the soldier figure");
  const stage = source.indexOf('<div class="menu-stage">');
  const column = source.indexOf("menu-column");
  const head = source.indexOf('id="menu-scene-title"');
  const desc = source.indexOf('id="menu-scene-desc"');
  const quick = source.indexOf('id="quick-play"');
  const carousel = source.indexOf('id="map-carousel"');
  assert.ok(stage !== -1 && carousel > stage, "carousel must stay in the stage");
  // Scene head rides the column (issue #497): title plus description sit
  // between the tagline and the CTA, never in the stage track.
  assert.ok(column !== -1 && head > column, "scene title must ride the menu column");
  assert.ok(desc > head, "scene description must follow the title");
  assert.ok(quick > desc, "scene head must sit above Quick Play");
  assert.ok(head < stage, "scene head must not ride the stage");
});

test("static menu.css boxes the full-bleed paint layers", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  const paint = ruleBody(source, ".menu-paint");
  assert.equal(declarationValue(paint, "position"), "absolute");
  assert.equal(declarationValue(paint, "inset"), "0");
  const layer = ruleBody(source, ".menu-paint-layer");
  assert.match(declarationValue(layer, "object-fit") || "", /cover/);
  assert.match(ruleBody(source, ".menu-paint-sky"), /--menu-px/);
  assert.match(ruleBody(source, ".menu-paint-mid"), /--menu-px/);
});

test("static menu.css sets the scene title past the 44px floor", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  const title = ruleBody(source, ".menu-scene-title");
  assert.equal(pxNumber(declarationValue(title, "font-size")), 44);
  assert.match(declarationValue(title, "color") || "", /var\(--color-text\)/);
  const desc = ruleBody(source, ".menu-scene-desc");
  assert.ok(declarationValue(desc, "font-size") !== null, "desc must set font-size");
  // justify-content rides the later scene-rhythm rule: scan every
  // .menu-stage block since ruleBody reads the first (base) one.
  const stageBlocks = [];
  for (const match of source.matchAll(/\.menu-stage[^{]*{([^}]*)}/g)) {
    stageBlocks.push(match[1]);
  }
  assert.ok(stageBlocks.length >= 2, "expected base plus scene-rhythm .menu-stage rules");
  assert.ok(
    stageBlocks.some((body) => /justify-content\s*:\s*space-between/.test(body)),
    "one .menu-stage rule must pin the carousel strip to the bottom",
  );
});

test("static menu.css scopes the orange CTA to the menu", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  assert.match(source, /--accent\s*:\s*var\(--color-warm\)/);
  const body = ruleBody(source, ".menu-cta");
  assert.match(declarationValue(body, "background") || "", /var\(--accent/);
});

test("static tokens.css defines the per-theme scene washes", () => {
  const source = fs.readFileSync(TOKENS_CSS, "utf8");
  assert.match(source, /--color-scene\s*:/);
  assert.match(source, /--color-scene-dune\s*:/);
  assert.match(source, /--color-scene-frostbite\s*:/);
  const menu = fs.readFileSync(MENU_CSS, "utf8");
  assert.match(menu, /var\(--color-scene\)/);
  assert.match(menu, /var\(--color-scene-dune\)/);
  assert.match(menu, /var\(--color-scene-frostbite\)/);
});

test("static scene.ts names every arena and exports the scene kit", () => {
  const source = fs.readFileSync(SCENE_TS, "utf8");
  assert.match(source, /Kilima Outpost/);
  assert.match(source, /Dune Refinery/);
  assert.match(source, /Frostbite Station/);
  for (const name of [
    "export function mapDisplayNameFor",
    "export function mapDescriptionFor",
    "export function menuParallaxFor",
    "export function ensureMenuPaint",
    "export function updateSceneTitle",
    "MENU_PARALLAX_MAX_PX",
    "MENU_PAINT_ID",
    "MENU_HERO_IMG_ID",
  ]) {
    assert.ok(source.includes(name), `expected ${name} in scene.ts`);
  }
});

test("static main.ts hides the live canvas while the menu owns the screen", () => {
  const source = fs.readFileSync(MAIN_TS, "utf8");
  assert.match(source, /syncMenuCanvas/);
  assert.match(source, /MutationObserver/);
  assert.match(source, /canvas\.style\.visibility/);
});

test("combined server source serves JPEG plates beside the PNG kit", () => {
  const source = fs.readFileSync(COMBINED, "utf8");
  assert.match(source, /\.jpg/);
  assert.match(source, /image\/jpeg/);
});

test("static scene rules uphold the token/image/stacking bans", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  assert.doesNotMatch(source, /#[0-9a-fA-F]{6}/, "menu.css stays token-only");
  assert.doesNotMatch(source, /background-image/, "menu.css must never tile an image");
  assert.doesNotMatch(source, /z-index/, "stacking stays owned by layers.css");
});
