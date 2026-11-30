// Menu scrollbar contract tests (issue #389, thin overlay #416): Firefox
// parity for the menu column. chrome.css groups .sl-panel and
// .menu-column for the ::-webkit-scrollbar faces but previously declared
// the standard scrollbar-color/scrollbar-width face for .sl-panel only,
// leaving Firefox on the default-width native bar. These probes assert the
// standard face covers .menu-column with the same token pair and thin
// width, WebKit grouping stays intact, and the served bytes carry it.
// Issue #416 narrows the menu column to a floating 8px WebKit thumb over
// a slim 4px frame with an auto (non-reserving) gutter, so the 34px
// of reserved chrome returns to 8px and content to 312px; the probes
// below pin that override, the slim frame, and the served bytes.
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
const CHROME_CSS = path.join(ROOT, "packages", "client", "public", "components", "chrome.css");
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
  assert.ok(start !== -1, `expected selector ${selector} in chrome.css`);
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

/**
 * Bodies of every rule whose selector list names the standard scrollbar
 * face (declares scrollbar-width). Scans raw rule blocks instead of the
 * first literal hit so the grouped .sl-panel/.menu-column standard rule
 * is found even beside the .locker-grid standard rule.
 */
function standardBodies(source) {
  const bodies = [];
  for (const match of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/scrollbar-width\s*:/.test(match[2])) {
      bodies.push({ selectors: match[1], body: match[2] });
    }
  }
  assert.ok(bodies.length > 0, "expected at least one scrollbar-width rule in chrome.css");
  return bodies;
}

/** The standard-face rule covering .sl-panel (and, fixed, .menu-column). */
function panelStandardRule(source) {
  const candidates = standardBodies(source).filter(({ selectors }) =>
    selectors.includes(".sl-panel"),
  );
  assert.ok(candidates.length > 0, "expected a .sl-panel scrollbar-width rule in chrome.css");
  return candidates[0];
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

test("static .menu-column carries the Firefox standard face with token-only values", () => {
  const source = fs.readFileSync(CHROME_CSS, "utf8");
  const { selectors, body } = panelStandardRule(source);
  assert.ok(selectors.includes(".menu-column"), "standard scrollbar rule must list .menu-column");
  assert.ok(
    selectors.includes("#stage .menu-column"),
    "standard scrollbar rule must list #stage .menu-column",
  );
  assert.equal(
    declarationValue(body, "scrollbar-color"),
    "var(--color-edge) var(--color-track)",
    "Firefox thumb/groove must stay the edge-over-track token pair",
  );
  assert.equal(declarationValue(body, "scrollbar-width"), "thin", "Firefox width must stay thin");
  assert.doesNotMatch(body, /#[0-9a-fA-F]{6}/, "scrollbar face stays token-only");
});

test("static WebKit faces still group .sl-panel and .menu-column", () => {
  const source = fs.readFileSync(CHROME_CSS, "utf8");
  const widthBody = ruleBody(source, "#stage .sl-panel::-webkit-scrollbar,");
  assert.equal(declarationValue(widthBody, "width"), "12px");
  for (const face of ["::-webkit-scrollbar", "::-webkit-scrollbar-track", "::-webkit-scrollbar-thumb"]) {
    const start = source.indexOf(`#stage .sl-panel${face},`);
    assert.ok(start !== -1, `expected grouped WebKit ${face} rule in chrome.css`);
    const open = source.indexOf("{", start);
    const selectors = source.slice(start, open);
    assert.ok(selectors.includes(".sl-panel"), `WebKit ${face} rule must list .sl-panel`);
    assert.ok(selectors.includes(".menu-column"), `WebKit ${face} rule must list .menu-column`);
  }
  const trackBody = ruleBody(source, "#stage .sl-panel::-webkit-scrollbar-track,");
  assert.equal(declarationValue(trackBody, "background-color"), "var(--color-track)");
  const thumbBody = ruleBody(source, "#stage .sl-panel::-webkit-scrollbar-thumb,");
  assert.equal(declarationValue(thumbBody, "background-color"), "var(--color-edge)");
});

test("static .menu-column floats an 8px WebKit thumb over the slim frame", () => {
  const source = fs.readFileSync(CHROME_CSS, "utf8");
  // Every width rule whose selector names the bare scrollbar face for
  // .menu-column (not the -track/-thumb faces, which share the prefix).
  const widths = [];
  for (const match of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/\.menu-column::-webkit-scrollbar(?!-)/.test(match[1]) && /(?<![-\w])width\s*:/.test(match[2])) {
      widths.push(match[2]);
    }
  }
  assert.ok(widths.length >= 2, "expected the shared groove plus the .menu-column override");
  assert.equal(declarationValue(widths[0], "width"), "12px", "shared groove stays 12px");
  assert.equal(
    declarationValue(widths[widths.length - 1], "width"),
    "8px",
    "later .menu-column override floats an 8px thumb",
  );
});

test("static .menu-column keeps the panel art on a slim 4px frame", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  const body = ruleBody(source, ".menu-column");
  assert.equal(declarationValue(body, "border-width"), "4px", "frame reserves 4px a side");
  assert.equal(
    declarationValue(body, "border-image-width"),
    "4px",
    "9-slice art tracks the slim frame",
  );
});

test("static short block floats the overlay with the fade affordance", () => {
  const source = fs.readFileSync(MENU_CSS, "utf8");
  const at = source.indexOf("@media (max-height: 700px)");
  assert.ok(at !== -1, "expected @media (max-height: 700px) in menu.css");
  const block = source.slice(at);
  const colAt = block.indexOf(".menu-column");
  assert.ok(colAt !== -1, "expected .menu-column in the short block");
  const open = block.indexOf("{", colAt);
  const body = block.slice(open + 1, block.indexOf("}", open));
  assert.equal(declarationValue(body, "overflow-y"), "auto", "stack stays scrollable");
  assert.equal(declarationValue(body, "scrollbar-gutter"), "auto", "groove reserves nothing");
  assert.match(declarationValue(body, "mask-image") || "", /linear-gradient\(to bottom/);
});

test("GET /components/chrome.css serves the .menu-column 8px override", async () => {
  const chrome = await get("/components/chrome.css");
  assert.equal(chrome.status, 200);
  assert.match(chrome.contentType, /text\/css/);
  const widths = [];
  for (const match of chrome.text.matchAll(/([^{}]+)\{([^{}]*?)\}/g)) {
    if (/\.menu-column::-webkit-scrollbar(?!-)/.test(match[1]) && /(?<![-\w])width\s*:/.test(match[2])) {
      widths.push(match[2]);
    }
  }
  assert.ok(widths.length >= 2, "served chrome.css must carry the override");
  assert.equal(declarationValue(widths[widths.length - 1], "width"), "8px");
});

test("GET /menu.css serves the slim frame with the overlay gutter", async () => {
  const menu = await get("/menu.css");
  assert.equal(menu.status, 200);
  assert.match(menu.contentType, /text\/css/);
  const body = ruleBody(menu.text, ".menu-column");
  assert.equal(declarationValue(body, "border-width"), "4px");
  const at = menu.text.indexOf("@media (max-height: 700px)");
  assert.ok(at !== -1, "expected the short query in served menu.css");
  assert.match(menu.text.slice(at), /scrollbar-gutter:\s*auto/);
});

test("GET /components/chrome.css serves the .menu-column standard face", async () => {
  const chrome = await get("/components/chrome.css");
  assert.equal(chrome.status, 200);
  assert.match(chrome.contentType, /text\/css/);
  const { selectors, body } = panelStandardRule(chrome.text);
  assert.ok(selectors.includes(".menu-column"), "served chrome.css must list .menu-column");
  assert.equal(
    declarationValue(body, "scrollbar-color"),
    "var(--color-edge) var(--color-track)",
  );
  assert.equal(declarationValue(body, "scrollbar-width"), "thin");
});
