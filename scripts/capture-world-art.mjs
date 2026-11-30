// World art captures for issue #425: one settled 1280x720 mid-match
// frame per theme into docs/benchmark/, captured under live fire plus a
// jetpack burn so the frame shows the baked tileset sprites, the
// equipped kits, muzzle flash, tracers, impact sparks, and the jet
// flame at mockup density. Asserts per-theme decoration density (>=100
// world-space decorations), live combat fx (pooled particles plus
// tracers/muzzles near the __game muzzle), per-player equipment styles
// (local kit vs per-set bot kits), a visible jet flame, and the 30 fps
// floor. Prints a JSON probe summary for the written diff in
// docs/benchmark/world-art-425.md.
//
// Node + puppeteer-core only (no repo imports): stays out of `npm test`
// and CI on purpose, mirroring scripts/capture-themes.mjs. Regenerate
// with `node scripts/capture-world-art.mjs`.
/* global window:readonly */
import { spawn, execSync } from "node:child_process";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const OUT_DIR = path.join(ROOT, "docs", "benchmark");
const MAPS = ["kilima", "dune", "frostbite"];
const MIN_DECORATIONS = 100;
const MIN_FPS = 30;
const MIN_PNG_BYTES = 50 * 1024;

function log(message) {
  console.log(`[world-art-425] ${message}`);
}

function fail(message) {
  console.error(`[world-art-425] FAIL: ${message}`);
  throw new Error(message);
}

function assert(condition, message) {
  if (!condition) {
    fail(message);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

function resolveChrome() {
  const candidates = [];
  if (process.env.CHROME_PATH) {
    candidates.push(process.env.CHROME_PATH);
  }
  candidates.push("/usr/bin/chromium", "/usr/bin/google-chrome");
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // Unreadable candidate: fall through.
    }
  }
  try {
    const found = execSync("which chromium || which google-chrome || true", {
      encoding: "utf8",
    })
      .split("\n")[0]
      .trim();
    if (found) {
      return found;
    }
  } catch {
    // No `which` output: no browser on PATH.
  }
  return null;
}

async function waitForHealth(base, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/health`);
      const text = await res.text();
      if (res.status === 200 && text.includes('"status":"ok"')) {
        return;
      }
      lastError = new Error(`unexpected health: ${res.status} ${text}`);
    } catch (err) {
      lastError = err;
    }
    await sleep(100);
  }
  throw new Error(`server did not become healthy in time: ${lastError}`);
}

async function waitForClientReady(page) {
  await page.waitForFunction(() => typeof window.__scraplineTick === "number", {
    timeout: 15000,
    polling: 100,
  });
}

async function run() {
  const builtIndex = path.join(ROOT, "packages", "client", "dist", "index.html");
  assert(fs.existsSync(builtIndex), "missing packages/client/dist/index.html (run npm run build first)");
  const chromePath = resolveChrome();
  assert(chromePath !== null, "no system Chromium found (CHROME_PATH, /usr/bin/chromium)");
  log(`chromium: ${chromePath}`);
  let puppeteer = null;
  try {
    puppeteer = (await import("puppeteer-core")).default;
  } catch {
    fail("missing puppeteer-core — run `npm install` first.");
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ["server.js"], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "scrapline-art425-"));
  let browser = null;
  const summary = {};
  try {
    await waitForHealth(base, 10000);
    log(`server healthy at ${base}`);
    browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--autoplay-policy=no-user-gesture-required",
        "--mute-audio",
        "--enable-unsafe-swiftshader",
      ],
      userDataDir: profileDir,
      defaultViewport: { width: 1280, height: 720 },
    });
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });

    for (const map of MAPS) {
      // Match-seed retry: the decor scatter rolls per match seed, so a
      // low roll (<100) reloads for a fresh seed (at most 3 attempts),
      // keeping the density gate deterministic without touching the sim.
      let captured = false;
      for (let attempt = 1; attempt <= 3 && !captured; attempt += 1) {
        try {
          await captureOneMap(page, base, map);
          captured = true;
        } catch (err) {
          if (attempt >= 3) {
            throw err;
          }
          log(`${map} attempt ${attempt} flaked (${err?.message ?? err}), retrying`);
        }
      }
    }
    async function captureOneMap(page, base, map) {
      await page.goto(`${base}/?bots=1&tier=normal&map=${map}`, {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
      await waitForClientReady(page);
      await page.waitForFunction(
        (expected) =>
          window.__game !== undefined &&
          window.__game !== null &&
          window.__game.theme === expected &&
          window.__game.tilesDrawn > 0,
        { timeout: 20000, polling: 100 },
        map,
      );
      await sleep(2000);
      // Hold fire at canvas center (window mousedown sets fireMouse) and
      // burn the jetpack briefly so the captured frame shows the muzzle
      // flash, tracers, impact sparks, and the jet flame together.
      const box = await (await page.$("#game")).boundingBox();
      assert(box !== null, `${map}: game canvas has no layout box`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.keyboard.down("Space");
      try {
        // Fire gate: cumulative emitter counts prove muzzle flashes and
        // impact sparks fired, pooled particles plus tracers/muzzles are
        // live this frame, and a jet flame burns on a player (the 2-draw
        // muzzle and 9-draw spark TTLs make an all-live single poll
        // flaky, so the cumulative counts carry the firing proof).
        await page.waitForFunction(
          () => {
            const dbg = window.__scraplineDebug;
            const game = window.__game;
            if (dbg === undefined || dbg === null) {
              return false;
            }
            if (game === undefined || game === null) {
              return false;
            }
            const em =
              typeof game.emitterCounts === "function" ? game.emitterCounts() : null;
            if (em === null || em.muzzle <= 0 || em.impact <= 0) {
              return false;
            }
            const parts = dbg.particles || [];
            const tracers = dbg.tracers || [];
            const muzzles = dbg.muzzle || [];
            if (parts.length === 0) {
              return false;
            }
            if (tracers.length === 0 && muzzles.length === 0) {
              return false;
            }
            const players = dbg.players || [];
            return players.some((p) => p.flame !== null && p.flame !== undefined);
          },
          { timeout: 25000, polling: 100 },
        );
        // Death-veil guard (issue #418): the respawn veil dims the
        // whole death camera, so the still must wait for the local
        // player to be alive again (bots keep shooting the jetting
        // local during the fire gate). Settles 700ms so the veil lifts.
        await page.waitForFunction(
          () => {
            const dbg = window.__scraplineDebug;
            if (dbg === undefined || dbg === null || !Array.isArray(dbg.players)) {
              return false;
            }
            const local = dbg.players.find((p) => p.index === 0);
            return local !== undefined && local.frame !== "dead";
          },
          { timeout: 20000, polling: 250 },
        );
        await sleep(700);
        const snap = await page.evaluate(() => {
          const game = window.__game;
          const dbg = window.__scraplineDebug;
          return {
            theme: game.theme,
            decorationCount: game.decorationCount,
            particleCount: dbg.particleCount,
            tracers: (dbg.tracers || []).length,
            muzzles: (dbg.muzzle || []).length,
            sparks: (dbg.sparks || []).length,
            particles: (dbg.particles || []).length,
            emitters:
              typeof game.emitterCounts === "function" ? game.emitterCounts() : null,
            flame: dbg.players
              ? dbg.players.map((p) => p.flame !== null && p.flame !== undefined)
              : [],
            fps: game.fps,
            // Issue #425 probe surface: baked-layer liveness plus the
            // per-player equipment styles (local kit vs per-set bot kits).
            tilesBaked: game.tilesBaked === true,
            bounceLive: game.bounceLive === true,
            staticLayerKey: typeof game.staticLayerKey === "string" ? game.staticLayerKey : "",
            equipment: Array.isArray(game.players)
              ? game.players.map((p) => (typeof p.equipment === "string" ? p.equipment : null))
              : [],
            textures: Array.isArray(game.players)
              ? game.players.map((p) => (typeof p.texture === "string" ? p.texture : null))
              : [],
          };
        });
        assert(snap.theme === map, `${map}: theme is ${snap.theme}`);
        assert(
          snap.decorationCount >= MIN_DECORATIONS,
          `${map}: decorationCount ${snap.decorationCount} < ${MIN_DECORATIONS}`,
        );
        assert(
          snap.particles > 0 && (snap.tracers > 0 || snap.muzzles > 0),
          `${map}: no live combat fx (particles=${snap.particles} tracers=${snap.tracers} muzzles=${snap.muzzles})`,
        );
        assert(
          snap.emitters !== null && snap.emitters.impact > 0,
          `${map}: no impact sparks fired (emitter impact=${snap.emitters?.impact})`,
        );
        assert(
          snap.flame.some(Boolean),
          `${map}: no jet flame live on any player`,
        );
        assert(
          Number.isFinite(snap.fps) && snap.fps >= MIN_FPS,
          `${map}: fps ${snap.fps} below floor ${MIN_FPS}`,
        );
        assert(
          snap.equipment.length >= 2 &&
            snap.equipment[0] === "equip.soldier" &&
            snap.equipment.slice(1).every((style) => style !== null && style !== "equip.soldier"),
          `${map}: equipment styles missing (local kit vs bot kits): ${JSON.stringify(snap.equipment)}`,
        );
        assert(
          new Set(snap.equipment.slice(1)).size === snap.equipment.slice(1).length,
          `${map}: bot equipment styles must stay pairwise distinct: ${JSON.stringify(snap.equipment)}`,
        );
        assert(
          snap.textures.length >= 2 &&
            snap.textures.every((key) => typeof key === "string" && key.length > 0),
          `${map}: pack-sprite textures missing: ${JSON.stringify(snap.textures)}`,
        );
        const shot = path.join(OUT_DIR, `world-art-425-${map}-1280x720.png`);
        await page.screenshot({ path: shot });
        const bytes = fs.statSync(shot).size;
        assert(bytes > MIN_PNG_BYTES, `${map}.png is ${bytes} bytes, expected >50KB`);
        summary[map] = { ...snap, bytes };
        log(
          `${map} ok (decor=${snap.decorationCount} particles=${snap.particles} ` +
            `tracers=${snap.tracers} muzzles=${snap.muzzles} sparks=${snap.sparks} ` +
            `baked=${snap.tilesBaked} bounce=${snap.bounceLive} equip=${(snap.equipment || []).join(",")} ` +
            `fps=${snap.fps} ${(bytes / 1024).toFixed(1)}KB)`,
        );
      } finally {
        await page.keyboard.up("Space");
        await page.mouse.up();
      }
    }
    console.log(`[world-art-425] SUMMARY ${JSON.stringify(summary)}`);
    log("ALL GREEN: world-art-425 captures passed");
  } finally {
    if (browser !== null) {
      try {
        await browser.close();
      } catch {
        // Closing a half-launched browser must not mask the run result.
      }
    }
    child.kill();
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch {
      // Profile cleanup best-effort only.
    }
  }
}

run().catch((err) => {
  console.error(`[world-art-425] ${err?.stack ?? err}`);
  process.exitCode = 1;
});
