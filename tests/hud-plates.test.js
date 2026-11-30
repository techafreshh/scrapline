// HUD plate frames (issue #424): the four mid-match clusters ride
// their sliced art as CSS 9-slice `border-image` frames (slice 12,
// width 12px, round repeat, pixelated) instead of a stretched inline
// `background-size: 100% 100%` plate that halves the bevel and skews
// the rivets. Static CSS scans only (no browser in CI): each cluster
// resolves the right plate, no served stylesheet pairs a ui/ image
// with a fractional stretch, and the #380 geometry floors stay put.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT, "packages", "client", "public");
const CHROME_CSS = path.join(PUBLIC_DIR, "components", "chrome.css");
const HUD_CSS = path.join(PUBLIC_DIR, "hud.css");
const SRC_HTML = path.join(ROOT, "packages", "client", "index.html");
const ATLAS_DIR = path.join(ROOT, "packages", "client", "assets", "atlas");

function css() {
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

test("status, center, and killfeed ride the panel plate as a 9-slice frame", () => {
  const source = css();
  for (const selector of ["#hud-status", "#hud-center", "#killfeed"]) {
    const bodies = ruleBodies(source, `${selector}.hud-module`);
    assert.ok(bodies.length >= 1, `chrome.css must frame ${selector}.hud-module`);
    const merged = bodies.join("\n");
    assert.match(
      merged,
      /url\("\.\.\/assets\/atlas\/ui\/panel\.png"\)/,
      `${selector} frame must be ui/panel.png`,
    );
    assert.match(merged, /border-image-slice\s*:\s*12(?!\s*\d)/, `${selector} slice must be 12`);
    assert.match(merged, /border-image-width\s*:\s*12px/, `${selector} width must be 12px`);
    assert.match(merged, /border-image-repeat\s*:\s*round/, `${selector} repeat must be round`);
    assert.match(merged, /image-rendering\s*:\s*pixelated/, `${selector} frame must stay pixelated`);
    // The centre stays the token fill from hud.css: the 9-slice rule
    // must not set background or fill the middle.
    assert.doesNotMatch(merged, /border-image-slice\s*:[^;]*fill/, `${selector} must not fill the centre`);
    assert.equal(declarationValue(merged, "background"), null, `${selector} frame must not set background`);
  }
});

test("ammo module rides the inset plate as a 9-slice frame", () => {
  const source = css();
  const bodies = ruleBodies(source, "#ammo-module.hud-module");
  assert.ok(bodies.length >= 1, "chrome.css must frame #ammo-module.hud-module");
  const merged = bodies.join("\n");
  assert.match(
    merged,
    /url\("\.\.\/assets\/atlas\/ui\/panel\.inset\.png"\)/,
    "ammo frame must be ui/panel.inset.png",
  );
  assert.match(merged, /border-image-slice\s*:\s*12(?!\s*\d)/, "ammo slice must be 12");
  assert.match(merged, /border-image-width\s*:\s*12px/, "ammo width must be 12px");
  assert.match(merged, /border-image-repeat\s*:\s*round/, "ammo repeat must be round");
  assert.match(merged, /image-rendering\s*:\s*pixelated/, "ammo frame must stay pixelated");
  assert.doesNotMatch(merged, /border-image-slice\s*:[^;]*fill/, "ammo must not fill the centre");
  assert.equal(declarationValue(merged, "background"), null, "ammo frame must not set background");
});

test("no served stylesheet stretches a ui/ plate with 100% 100%", () => {
  const victims = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith(".css")) {
        const source = fs.readFileSync(full, "utf8");
        for (const chunk of source.split("}")) {
          const brace = chunk.indexOf("{");
          if (brace === -1) {
            continue;
          }
          const body = chunk.slice(brace + 1);
          if (
            /url\("[^"]*atlas\/ui\/[^"]*"\)/.test(body) &&
            /background-size\s*:\s*100%\s+100%/.test(body)
          ) {
            const head = chunk.slice(0, brace).trim().split("\n").pop().trim();
            victims.push(`${path.relative(ROOT, full)} :: ${head}`);
          }
        }
      }
    }
  };
  walk(PUBLIC_DIR);
  // The inline <style> block in index.html ships with the same
  // stylesheets: a ui/ plate stretched there would hit the same path.
  const html = fs.readFileSync(SRC_HTML, "utf8");
  const blocks = html.match(/<style[^>]*>([\s\S]*?)<\/style>/g) || [];
  for (const block of blocks) {
    for (const chunk of block.split("}")) {
      const brace = chunk.indexOf("{");
      if (brace === -1) {
        continue;
      }
      const body = chunk.slice(brace + 1);
      if (
        /atlas\/ui\/|assets\/ui\//.test(body) &&
        /background-size\s*:\s*100%\s+100%/.test(body)
      ) {
        victims.push("packages/client/index.html :: <style>");
      }
    }
  }
  assert.deepEqual(victims, [], `ui/ plates must never stretch 100% 100%: ${victims.join("; ")}`);
});

test("hud geometry floors stay put (issue #380)", () => {
  const source = fs.readFileSync(HUD_CSS, "utf8");
  const status = ruleBodies(source, "#hud-status.hud-module").join("\n");
  assert.match(status, /min-height\s*:\s*max\(112px,\s*15\.5vh\)/, "status must keep the 15.5vh floor");
  const ammo = ruleBodies(source, "#ammo-module.hud-module").join("\n");
  assert.match(ammo, /min-height\s*:\s*max\(88px,\s*12\.5vh\)/, "ammo must keep the 12.5vh floor");
});

test("framed art stays on disk and index mounts every cluster", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(ATLAS_DIR, "manifest.json"), "utf8"),
  );
  assert.equal(manifest["ui.panel"] && manifest["ui.panel"].file, "ui/panel.png");
  assert.equal(manifest["ui.slot"] && manifest["ui.slot"].file, "ui/panel.inset.png");
  for (const file of ["ui/panel.png", "ui/panel.inset.png"]) {
    assert.ok(fs.existsSync(path.join(ATLAS_DIR, file)), `${file} must exist on disk`);
  }
  const html = fs.readFileSync(SRC_HTML, "utf8");
  for (const id of ["hud-status", "hud-center", "killfeed", "ammo-module"]) {
    assert.ok(html.includes(`id="${id}"`), `index.html must keep mounting #${id}`);
  }
});
