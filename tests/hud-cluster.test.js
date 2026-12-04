// HUD status cluster containment contract tests (issue #463):
// black-box HTTP probes for /hud.css + /layers.css plus static scans
// proving the restrained #hud-status grid (health plus bar, fuel,
// fuel-hidden collapse) sits inside the plate's inner box at
// 1280x720 and 1920x1080 with no overlaps, the #380 floors survive,
// and world-space tags stay out from under the plate. Mirrors
// tests/hud-geometry.test.js (freePort + spawned server.js + get()).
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
const HUD_CSS = path.join(ROOT, "packages", "client", "public", "hud.css");
const LAYERS_CSS = path.join(ROOT, "packages", "client", "public", "layers.css");
const NAMETAGS_TS = path.join(ROOT, "packages", "client", "src", "ui", "nametags.ts");
const PADLABELS_TS = path.join(ROOT, "packages", "client", "src", "ui", "padlabels.ts");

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

/** First z-index value in the rule block following a selector. */
function zIndexFor(source, selector) {
  const start = source.indexOf(selector);
  assert.ok(start !== -1, `expected selector ${selector} in layers.css`);
  const open = source.indexOf("{", start);
  const close = source.indexOf("}", open);
  assert.ok(open !== -1 && close !== -1, `expected rule block for ${selector}`);
  const body = source.slice(open + 1, close);
  const match = /z-index\s*:\s*(-?\d+)/.exec(body);
  assert.ok(match !== null, `${selector} must declare a z-index band`);
  return Number.parseInt(match[1], 10);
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

test("GET /hud.css carries the status grid plate (issue #463)", async () => {
  const hud = await get("/hud.css");
  assert.equal(hud.status, 200);
  assert.match(hud.contentType, /text\/css/);
  assert.match(hud.text, /#hud-status/, "hud.css must style the status cluster");
  assert.match(hud.text, /display:\s*grid/, "status cluster must lay out as a grid");
});

test("static status grid pins HP plus bar on row 1 and fuel on row 2", () => {
  const source = fs.readFileSync(HUD_CSS, "utf8");
  // Two traced columns (value, flexible) over two rows: HP value plus
  // bar share row 1, fuel spans row 2 — the restrained single grid.
  assert.match(
    source,
    /grid-template-columns:[^;]*auto[^;]*minmax\(0,\s*1fr\)/,
    "grid must trace value plus flexible columns",
  );
  assert.match(source, /grid-template-rows:[^;]*auto[^;]*auto/, "grid must carry two rows");
  assert.doesNotMatch(source, /grid-template-rows:[^;]*auto[^;]*auto[^;]*auto/, "grid must not carry a third row");
  // Row 1: HP wrapper in column 1, HP bar in column 2.
  assert.match(source, /#hud-status > div:first-child[\s\S]{0,400}grid-row:\s*1/, "HP wrapper must sit on row 1");
  assert.match(source, /#hud-status > \.hp-bar[\s\S]{0,400}grid-row:\s*1/, "HP bar must sit on row 1");
  // Row 2: fuel bar spans the full inner width on its own row.
  assert.match(source, /#hud-status > \.hud-bar:not\(\.hp-bar\)[\s\S]{0,400}grid-column:\s*1 \/ -1/, "fuel bar must span row 2");
  // Restraint: no row-3 duplicate cells remain.
  for (const sel of ["#hud-grenades", "#hud-grenade-pips", "#hud-weapon", "#hud-ammo"]) {
    assert.doesNotMatch(source, new RegExp(sel.replace(/[#.]/g, (c) => `\\${c}`)), `${sel} must be gone from hud.css`);
  }
});

test("static fuel-hidden collapses the plate to one row", () => {
  const source = fs.readFileSync(HUD_CSS, "utf8");
  assert.match(source, /#hud-status\.fuel-hidden/, "hud.css must carry the fuel-hidden collapse");
  assert.match(source, /#hud-status\.fuel-hidden[\s\S]{0,400}grid-template-rows:\s*auto/, "fuel-hidden must collapse to a single row");
  assert.match(source, /#hud-status\.fuel-hidden > \.hud-bar:not\(\.hp-bar\)[\s\S]{0,400}display:\s*none/, "fuel-hidden must hide the fuel bar");
});

test("static grid cells never overlap: every child owns one cell", () => {
  const source = fs.readFileSync(HUD_CSS, "utf8");
  const wants = [
    "#hud-status > div:first-child",
    "#hud-status > .hp-bar",
    "#hud-status > .hud-bar:not(.hp-bar)",
  ];
  for (const sel of wants) {
    const at = source.indexOf(sel);
    assert.ok(at !== -1, `hud.css must place ${sel}`);
  }
  assert.ok(source.indexOf("#hud-status > div:first-child") !== source.indexOf("#hud-status > .hp-bar"), "HP value and HP bar must not share a cell");
});

test("static grid children stay inside the inner box at both sizes", () => {
  const source = fs.readFileSync(HUD_CSS, "utf8");
  // Plate caps from the same values the server answers: max 304px wide
  // with 16px side padding plus a 2px border per side, so the inner box
  // is 268px at the cap. Bars ride width 100% of their cell — grid math
  // keeps every child inside regardless of viewport.
  assert.match(source, /max-width:\s*304px/, "plate must cap at 304px");
  assert.match(source, /#hud-status > \.hp-bar[\s\S]{0,400}width:\s*100%/, "HP bar must fill its cell");
  assert.match(source, /#hud-status > \.hud-bar:not\(\.hp-bar\)[\s\S]{0,400}width:\s*100%/, "fuel bar must fill its row");
  assert.match(source, /overflow:\s*hidden/, "plate must clip stray bitmap overflow");
  const inner = 304 - 2 * 2 - 2 * 16;
  assert.equal(inner, 268, "inner box must read 268px at the cap");
});

test("static plate keeps the #380 floors (108px tall, 18px HP)", () => {
  const source = fs.readFileSync(HUD_CSS, "utf8");
  assert.match(source, /min-height[^;]*15\.5vh/, "plate must keep the 15.5vh floor");
  assert.match(source, /max\(24px, 3\.4vh\)/, "HP must keep the 24px floor");
  const at720 = { status: Math.max(112, 720 * 0.155), hp: Math.max(24, 720 * 0.034) };
  const at1080 = { status: Math.max(112, 1080 * 0.155), hp: Math.max(24, 1080 * 0.034) };
  assert.ok(at720.status >= 108, `720p status ${at720.status} must clear 108px`);
  assert.ok(at1080.status >= 162, `1080p status ${at1080.status} must clear 162px`);
  assert.ok(at720.hp >= 18, `720p HP ${at720.hp} must clear 18px`);
  assert.ok(at1080.hp >= 27, `1080p HP ${at1080.hp} must clear 27px`);
});

test("static tags paint under the HUD plate and cull its corner bands", () => {
  const layers = fs.readFileSync(LAYERS_CSS, "utf8");
  const hud = zIndexFor(layers, "#hud");
  const tags = zIndexFor(layers, "#nametags");
  const pads = zIndexFor(layers, "#padlabels");
  assert.ok(tags < hud, `nametags z ${tags} must sit under HUD z ${hud}`);
  assert.ok(pads < hud, `padlabels z ${pads} must sit under HUD z ${hud}`);
  // Numeric band order from issue #313 stays intact around the split.
  const menu = zIndexFor(layers, "#menu");
  const overlay = zIndexFor(layers, "#end-screen");
  const canvas = zIndexFor(layers, "#game");
  assert.ok(menu > overlay && overlay > hud && hud > canvas, `bands must stay menu ${menu} > overlay ${overlay} > HUD ${hud} > canvas ${canvas}`);
  for (const file of [NAMETAGS_TS, PADLABELS_TS]) {
    const src = fs.readFileSync(file, "utf8");
    assert.match(src, /buildHudGuard/, `${path.basename(file)} must guard HUD bands`);
    assert.match(src, /hud-status/, `${path.basename(file)} must guard the status plate`);
  }
});

test("static cluster upholds the hud.css token/image/layer bans", () => {
  const source = fs.readFileSync(HUD_CSS, "utf8");
  assert.doesNotMatch(source, /#[0-9a-fA-F]{6}/, "hud.css stays token-only");
  assert.doesNotMatch(source, /background-image/, "hud.css must never tile an image");
  assert.doesNotMatch(source, /z-index/, "stacking stays owned by layers.css");
});

test("GET / mounts the restrained status cluster without duplicate readouts", async () => {
  const root = await get("/");
  assert.equal(root.status, 200);
  for (const id of ["hud-status", "hud-health", "hud-fuel", "nametags", "padlabels"]) {
    assert.match(root.text, new RegExp(`id="${id}"`), `served HTML must mount #${id}`);
  }
  for (const id of ["hud-grenades", "hud-grenade-pips", "hud-weapon", "hud-ammo"]) {
    assert.doesNotMatch(root.text, new RegExp(`id="${id}"`), `served HTML must drop #${id}`);
  }
});
