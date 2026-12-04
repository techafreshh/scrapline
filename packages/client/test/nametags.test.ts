// Floating name-tag overlay tests: tag text/colors, visibility rules,
// and the per-frame fake-doc reconciler (projection, own highlight,
// OFF-hides-all, dead-hidden). Fake elements only (no jsdom).
import { describe, expect, it } from "vitest";
import { ENEMY_A_CSS, LOCAL_CSS } from "../src/view/character";
import { BOT_NAMES } from "../src/hud/hud";
import type { Camera } from "../src/renderer/camera";
import {
  buildNametags,
  clampSelfToView,
  isOwnTag,
  isSelfTag,
  NAMETAG_ENEMY_RANGE_PX,
  selfIdFor,
  selfPulseFor,
  selfTagTextFor,
  shouldShowTag,
  tagColorFor,
  tagDistancePx,
  tagTextFor,
  updateNametags,
  type NametagHandles,
  type NametagPlayer,
} from "../src/ui/nametags";

/** Minimal fake element with attrs, a style bag, and children. */
interface FakeEl {
  attrs: Map<string, string>;
  style: Record<string, string>;
  textContent: string;
  children: FakeEl[];
  setAttribute(k: string, v: string): void;
  getAttribute(k: string): string | null;
  appendChild(kid: FakeEl): void;
  removeChild(kid: FakeEl): void;
}

/** Minimal fake document resolving ids from a table. */
interface FakeDoc {
  elements: Map<string, FakeEl>;
  createElement(tag: string): FakeEl;
}

function makeEl(doc: FakeDoc): FakeEl {
  const el: FakeEl = {
    attrs: new Map<string, string>(),
    style: {},
    textContent: "",
    children: [],
    setAttribute: (k: string, v: string): void => {
      el.attrs.set(k, v);
    },
    getAttribute: (k: string): string | null => el.attrs.get(k) ?? null,
    appendChild: (kid: FakeEl): void => {
      el.children.push(kid);
    },
    removeChild: (kid: FakeEl): void => {
      const index = el.children.indexOf(kid);
      if (index >= 0) {
        el.children.splice(index, 1);
      }
    },
  };
  void doc;
  return el;
}

function makeHarness(): {
  doc: FakeDoc;
  container: FakeEl;
  handles: NametagHandles;
} {
  const elements = new Map<string, FakeEl>();
  const doc: FakeDoc = {
    elements,
    createElement: (): FakeEl => makeEl(doc),
  };
  const container = makeEl(doc);
  Object.defineProperty(container, "ownerDocument", {
    value: doc,
    enumerable: true,
  });
  // buildNametags duck-types getElementById plus instanceof
  // HTMLElement, which reads null under node: wire the grabbed
  // container straight into handles (the shape buildNametags returns
  // in a real DOM).
  const handles: NametagHandles = {
    container: container as unknown as HTMLElement,
  };
  return { doc, container, handles };
}

/** Head-on camera at the origin, 1x scale, 640x360 backing store. */
function headOnCamera(): Camera {
  return { x: 0, y: 0, scale: 1 } as unknown as Camera;
}

function twoPlayers(): NametagPlayer[] {
  return [
    { id: 0, x: 0, y: 0, alive: true },
    { id: 1, x: 100, y: 50, alive: true },
  ];
}

describe("nametag model", () => {
  it("reads You for the local id and pool names for bots", () => {
    expect(tagTextFor(0)).toBe("You");
    expect(tagTextFor(1)).toBe(BOT_NAMES[0]);
  });

  it("colors tags from the team source, never hardcoded hex", () => {
    expect(tagColorFor(0)).toBe(LOCAL_CSS);
    expect(tagColorFor(1)).toBe(ENEMY_A_CSS);
  });

  it("marks only array index 0 as the own tag", () => {
    expect(isOwnTag(0)).toBe(true);
    expect(isOwnTag(1)).toBe(false);
  });

  it("shows tags only when enabled, alive, and projectable", () => {
    const camera = headOnCamera();
    expect(shouldShowTag(true, true, camera)).toBe(true);
    expect(shouldShowTag(false, true, camera)).toBe(false);
    expect(shouldShowTag(true, false, camera)).toBe(false);
    expect(shouldShowTag(true, true, null)).toBe(false);
  });
});

describe("self model (issue #418)", () => {
  it("resolves the self id from the frame localId, defaulting to 0", () => {
    expect(selfIdFor({ localId: 3 })).toBe(3);
    expect(selfIdFor({})).toBe(0);
    expect(selfIdFor({ localId: null })).toBe(0);
    expect(selfIdFor(null)).toBe(0);
  });

  it("matches self by id, never by array index", () => {
    expect(isSelfTag(3, { localId: 3 })).toBe(true);
    expect(isSelfTag(0, { localId: 3 })).toBe(false);
    expect(isSelfTag(0, {})).toBe(true);
  });

  it("clamps self anchors inside the edge margins", () => {
    expect(clampSelfToView(-9999, -9999, 640, 360)).toEqual({
      x: 8,
      y: 12,
    });
    expect(clampSelfToView(9999, 9999, 640, 360)).toEqual({
      x: 632,
      y: 348,
    });
    expect(clampSelfToView(333, 174, 640, 360)).toEqual({
      x: 333,
      y: 174,
    });
  });

  it("passes non-finite self anchors through untouched", () => {
    expect(clampSelfToView(Number.NaN, 10, 640, 360)).toEqual({
      x: Number.NaN,
      y: 10,
    });
  });

  it("reads the protection pulse as a stable attribute value", () => {
    expect(selfPulseFor(true)).toBe("true");
    expect(selfPulseFor(false)).toBe("false");
    expect(selfPulseFor(undefined)).toBe("false");
  });

  it("reads You (or the pilot name) for self, roster first", () => {
    expect(selfTagTextFor(3)).toBe("You");
    expect(selfTagTextFor(3, "Ace")).toBe("Ace");
    expect(
      selfTagTextFor(3, "Ace", [
        { id: 3, name: "Bob" },
      ]),
    ).toBe("Bob");
  });
});

describe("updateNametags enabled", () => {
  it("shows one tag per alive player with the own tag highlighted", () => {
    const { handles, container } = makeHarness();
    updateNametags(handles, {
      players: twoPlayers(),
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: true,
    });
    expect(container.children).toHaveLength(3);
    const own = container.children.find(
      (kid) => kid.getAttribute("data-player") === "0",
    ) as FakeEl;
    const bot = container.children.find(
      (kid) => kid.getAttribute("data-player") === "1",
    ) as FakeEl;
    const marker = container.children.find(
      (kid) => kid.getAttribute("data-player") === "self-ground-0",
    ) as FakeEl;
    expect(own.getAttribute("class")).toBe("nametag own self");
    expect(own.textContent).toBe("You");
    expect(own.style["color"]).toBe(LOCAL_CSS);
    expect(own.getAttribute("data-self")).toBe("true");
    expect(bot.getAttribute("class")).toBe("nametag");
    expect(bot.textContent).toBe(BOT_NAMES[0]);
    expect(bot.style["color"]).toBe(ENEMY_A_CSS);
    // Projected above the head: local center (13, -6) lands in view.
    expect(own.style["left"]).toBe("333px");
    // Feet-anchored ground bracket in the local team colour.
    expect(marker.getAttribute("class")).toBe("self-marker");
    expect(marker.getAttribute("data-self")).toBe("true");
    expect(marker.getAttribute("aria-hidden")).toBe("true");
    expect(marker.style["color"]).toBe(LOCAL_CSS);
    expect(marker.style["left"]).toBe("333px");
    expect(marker.style["top"]).toBe("242px");
    expect(container.style["display"]).toBe("");
  });

  it("reconciles positions across frames without duplicating nodes", () => {
    const { handles, container } = makeHarness();
    const frame = {
      players: twoPlayers(),
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: true,
    };
    updateNametags(handles, frame);
    expect(container.children).toHaveLength(3);
    frame.players[1].x = 120;
    updateNametags(handles, frame);
    expect(container.children).toHaveLength(3);
    const bot = container.children.find(
      (kid) => kid.getAttribute("data-player") === "1",
    ) as FakeEl;
    expect(bot.style["left"]).toBe("453px");
  });
});

describe("updateNametags hidden", () => {
  it("gates bots on the setting while the self marker stays always-on", () => {
    const { handles, container } = makeHarness();
    updateNametags(handles, {
      players: twoPlayers(),
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: true,
    });
    expect(container.children).toHaveLength(3);
    updateNametags(handles, {
      players: twoPlayers(),
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: false,
    });
    // Bots culled, self tag plus ground bracket survive.
    expect(container.children).toHaveLength(2);
    const ids = container.children.map((kid) =>
      kid.getAttribute("data-player"),
    );
    expect(ids).toContain("0");
    expect(ids).toContain("self-ground-0");
    expect(ids).not.toContain("1");
    expect(container.style["display"]).toBe("");
  });

  it("hides the container only when self is dead and bots are gated", () => {
    const { handles, container } = makeHarness();
    const players = twoPlayers();
    players[0].alive = false;
    updateNametags(handles, {
      players,
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: false,
    });
    expect(container.children).toHaveLength(0);
    expect(container.style["display"]).toBe("none");
  });

  it("hides dead players while keeping live tags", () => {
    const { handles, container } = makeHarness();
    const players = twoPlayers();
    players[1].alive = false;
    updateNametags(handles, {
      players,
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: true,
    });
    expect(container.children).toHaveLength(2);
    const liveIds = container.children.map((kid) =>
      kid.getAttribute("data-player"),
    );
    expect(liveIds).toContain("0");
    expect(liveIds).toContain("self-ground-0");
    // The death arriving a frame later drops the stale node.
    players[0].alive = false;
    updateNametags(handles, {
      players,
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: true,
    });
    expect(container.children).toHaveLength(0);
  });

  it("culls tags projected outside the view", () => {
    const { handles, container } = makeHarness();
    updateNametags(handles, {
      players: [
        { id: 0, x: 0, y: 0, alive: true },
        { id: 1, x: 100000, y: 50000, alive: true },
      ],
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: true,
    });
    expect(container.children).toHaveLength(2);
    const culled = container.children.map((kid) =>
      kid.getAttribute("data-player"),
    );
    expect(culled).toContain("0");
    expect(culled).toContain("self-ground-0");
    expect(culled).not.toContain("1");
  });

  it("buildNametags reads null on builder-less docs", () => {
    expect(buildNametags({} as unknown as Document)).toEqual({
      container: null,
    });
    expect(buildNametags(null as unknown as Document)).toEqual({
      container: null,
    });
  });

  it("no-ops on null handles or containers", () => {    const frame = {
      players: twoPlayers(),
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: true,
    };
    expect(() => updateNametags(null, frame)).not.toThrow();
    expect(() => updateNametags({ container: null }, frame)).not.toThrow();
  });
});

describe("updateNametags HUD guard scaling (issue #392)", () => {
  it("hides a tag inside the scaled cluster band while keeping others visible", () => {
    // 1109x624 stage over the 640x360 logical base: the guard maps
    // anchors with the overlay scale (issue #392), so the bot anchor at
    // logical (433, 224) reads viewport (850, 438) — inside the
    // padded cluster — while the old 1:1 mapping would read (533, 274)
    // and show both tags. The local anchor at logical (333, 174) reads
    // viewport (677, 352), clear of the band, and stays visible.
    const elements = new Map<string, FakeEl>();
    const doc: FakeDoc = {
      elements,
      createElement: (): FakeEl => makeEl(doc),
    };
    const cluster = { left: 820, top: 400, right: 880, bottom: 470 };
    (doc as unknown as Record<string, unknown>)["getElementById"] = (
      id: string,
    ): FakeEl | null => {
      if (id !== "hud-status") {
        return null;
      }
      const el = makeEl(doc);
      (el as unknown as Record<string, unknown>)["getBoundingClientRect"] =
        () => ({ ...cluster });
      return el;
    };
    const container = makeEl(doc);
    Object.defineProperty(container, "ownerDocument", {
      value: doc,
      enumerable: true,
    });
    (container as unknown as Record<string, unknown>)[
      "getBoundingClientRect"
    ] = () => ({ left: 100, top: 50, width: 1109, height: 624 });
    const handles: NametagHandles = {
      container: container as unknown as HTMLElement,
    };
    updateNametags(handles, {
      players: twoPlayers(),
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: true,
    });
    expect(container.children).toHaveLength(2);
    const guarded = container.children.map((kid) =>
      kid.getAttribute("data-player"),
    );
    expect(guarded).toContain("0");
    expect(guarded).toContain("self-ground-0");
  });

  it("still hides over the cluster when the rect is post-transform scaled", () => {
    // Live at 1109x624 the stamped scale(1.7328, 1.7333) makes
    // getBoundingClientRect return the post-transform box (~1921x1081).
    // The guard must read the layout size via offsetWidth/offsetHeight
    // (1109x624, unaffected by transforms) so the bot anchor still maps
    // to viewport (850, 438) — inside the padded cluster — and hides.
    // Reading the rect width would yield sx ~3.0, fling the anchor to
    // ~(1407, 724) outside the band, and wrongly show both tags.
    const elements = new Map<string, FakeEl>();
    const doc: FakeDoc = {
      elements,
      createElement: (): FakeEl => makeEl(doc),
    };
    const cluster = { left: 820, top: 400, right: 880, bottom: 470 };
    (doc as unknown as Record<string, unknown>)["getElementById"] = (
      id: string,
    ): FakeEl | null => {
      if (id !== "hud-status") {
        return null;
      }
      const el = makeEl(doc);
      (el as unknown as Record<string, unknown>)["getBoundingClientRect"] =
        () => ({ ...cluster });
      return el;
    };
    const container = makeEl(doc);
    Object.defineProperty(container, "ownerDocument", {
      value: doc,
      enumerable: true,
    });
    (container as unknown as Record<string, unknown>)[
      "getBoundingClientRect"
    ] = () => ({
      left: 100,
      top: 50,
      width: (1109 * 1109) / 640,
      height: (624 * 624) / 360,
    });
    Object.defineProperty(container, "offsetWidth", {
      value: 1109,
      enumerable: true,
    });
    Object.defineProperty(container, "offsetHeight", {
      value: 624,
      enumerable: true,
    });
    const handles: NametagHandles = {
      container: container as unknown as HTMLElement,
    };
    updateNametags(handles, {
      players: twoPlayers(),
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: true,
    });
    expect(container.children).toHaveLength(2);
    const scaled = container.children.map((kid) =>
      kid.getAttribute("data-player"),
    );
    expect(scaled).toContain("0");
    expect(scaled).toContain("self-ground-0");
  });
});

describe("self marker always-on (issue #418)", () => {
  it("clamps the self tag to the edge instead of culling it", () => {
    const { handles, container } = makeHarness();
    updateNametags(handles, {
      players: [{ id: 0, x: -9999, y: -9999, alive: true }],
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: true,
    });
    const own = container.children.find(
      (kid) => kid.getAttribute("data-player") === "0",
    ) as FakeEl;
    expect(own).toBeDefined();
    expect(own.style["left"]).toBe("8px");
    expect(own.style["top"]).toBe("12px");
    const marker = container.children.find(
      (kid) => kid.getAttribute("data-player") === "self-ground-0",
    ) as FakeEl;
    expect(marker).toBeDefined();
    expect(marker.style["left"]).toBe("8px");
    expect(marker.style["top"]).toBe("12px");
  });

  it("exempts self from the HUD corner-band guard that hides bots", () => {
    // Cluster swallows both anchors: the bot tag drops while the self
    // tag plus ground bracket stay visible at their clamped anchors.
    const doc: FakeDoc = {
      elements: new Map<string, FakeEl>(),
      createElement: (): FakeEl => makeEl(doc),
    };
    const cluster = { left: 600, top: 300, right: 900, bottom: 500 };
    (doc as unknown as Record<string, unknown>)["getElementById"] = (
      id: string,
    ): FakeEl | null => {
      if (id !== "hud-status") {
        return null;
      }
      const el = makeEl(doc);
      (el as unknown as Record<string, unknown>)["getBoundingClientRect"] =
        () => ({ ...cluster });
      return el;
    };
    const container = makeEl(doc);
    Object.defineProperty(container, "ownerDocument", {
      value: doc,
      enumerable: true,
    });
    (container as unknown as Record<string, unknown>)[
      "getBoundingClientRect"
    ] = () => ({ left: 100, top: 50, width: 1109, height: 624 });
    const handles: NametagHandles = {
      container: container as unknown as HTMLElement,
    };
    updateNametags(handles, {
      players: twoPlayers(),
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: true,
    });
    expect(container.children).toHaveLength(2);
    const ids = container.children.map((kid) =>
      kid.getAttribute("data-player"),
    );
    expect(ids).toContain("0");
    expect(ids).toContain("self-ground-0");
    expect(ids).not.toContain("1");
  });

  it("mirrors the protection flag on both self nodes", () => {
    const { handles, container } = makeHarness();
    const players: NametagPlayer[] = [
      { id: 0, x: 0, y: 0, alive: true, protected: true },
      { id: 1, x: 100, y: 50, alive: true },
    ];
    updateNametags(handles, {
      players,
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: true,
    });
    const own = container.children.find(
      (kid) => kid.getAttribute("data-player") === "0",
    ) as FakeEl;
    const marker = container.children.find(
      (kid) => kid.getAttribute("data-player") === "self-ground-0",
    ) as FakeEl;
    expect(own.getAttribute("data-protected")).toBe("true");
    expect(marker.getAttribute("data-protected")).toBe("true");
    players[0].protected = false;
    updateNametags(handles, {
      players,
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: true,
    });
    expect(own.getAttribute("data-protected")).toBe("false");
    expect(marker.getAttribute("data-protected")).toBe("false");
  });

  it("drops the ground bracket when self dies", () => {
    const { handles, container } = makeHarness();
    const players: NametagPlayer[] = [{ id: 0, x: 0, y: 0, alive: true }];
    updateNametags(handles, {
      players,
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: true,
    });
    expect(container.children).toHaveLength(2);
    players[0].alive = false;
    updateNametags(handles, {
      players,
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: true,
    });
    expect(container.children).toHaveLength(0);
    expect(container.style["display"]).toBe("none");
  });

  it("tracks a non-zero localId by id, not by array index", () => {
    const { handles, container } = makeHarness();
    updateNametags(handles, {
      players: [
        { id: 7, x: 100, y: 50, alive: true },
        { id: 3, x: 0, y: 0, alive: true },
      ],
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: false,
      localId: 3,
    });
    const ids = container.children.map((kid) =>
      kid.getAttribute("data-player"),
    );
    // Bots gated off; self id 3 keeps its tag plus ground bracket.
    expect(ids).toContain("3");
    expect(ids).toContain("self-ground-3");
    expect(ids).not.toContain("7");
    const own = container.children.find(
      (kid) => kid.getAttribute("data-player") === "3",
    ) as FakeEl;
    expect(own.getAttribute("class")).toBe("nametag own self");
    expect(own.textContent).toBe("You");
    expect(own.style["color"]).toBe(LOCAL_CSS);
  });
});

describe("enemy range cull (issue #463)", () => {
  it("exposes the 400px enemy range contract", () => {
    expect(NAMETAG_ENEMY_RANGE_PX).toBe(400);
    expect(tagDistancePx(3, 4, 0, 0)).toBe(5);
    expect(tagDistancePx(0, 0, Number.NaN, 0)).toBe(
      Number.POSITIVE_INFINITY,
    );
  });

  it("shows enemies inside 400px and drops those past it", () => {
    const { handles, container } = makeHarness();
    // Focus at the local center (0, 0); enemy center at (399, 0) reads
    // 399px and stays, at (401, 0) reads 401px and drops. The
    // PLAYER_WIDTH/2 offset (13px) is accounted in the placement. The
    // 2000px-wide canvas keeps both anchors onscreen so only the range
    // cull decides.
    const wide = { x: 0, y: 0, scale: 1 } as unknown as Parameters<typeof updateNametags>[1]["camera"];
    updateNametags(handles, {
      players: [
        { id: 0, x: -13, y: -29, alive: true },
        { id: 1, x: 386, y: -29, alive: true },
      ],
      camera: wide,
      canvasW: 2000,
      canvasH: 1000,
      show: true,
      focusX: 0,
      focusY: 0,
    });
    expect(
      container.children.map((kid) => kid.getAttribute("data-player")),
    ).toContain("1");
    updateNametags(handles, {
      players: [
        { id: 0, x: -13, y: -29, alive: true },
        { id: 1, x: 388, y: -29, alive: true },
      ],
      camera: wide,
      canvasW: 2000,
      canvasH: 1000,
      show: true,
      focusX: 0,
      focusY: 0,
    });
    const ids = container.children.map((kid) =>
      kid.getAttribute("data-player"),
    );
    expect(ids).toContain("0");
    expect(ids).not.toContain("1");
  });

  it("exempts self from the range cull at any distance", () => {
    const { handles, container } = makeHarness();
    updateNametags(handles, {
      players: [{ id: 0, x: 100000, y: 50000, alive: true }],
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: true,
      focusX: 0,
      focusY: 0,
    });
    const ids = container.children.map((kid) =>
      kid.getAttribute("data-player"),
    );
    expect(ids).toContain("0");
    expect(ids).toContain("self-ground-0");
  });
});

describe("self marker static CSS (issue #418)", () => {
  it("parks the respawn card in the upper third with a compact card", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const { fileURLToPath } = await import("node:url");
    const here = path.dirname(fileURLToPath(import.meta.url));
    const html = fs.readFileSync(
      path.join(here, "..", "index.html"),
      "utf8",
    );
    // Upper third: flex-start plus top padding, never centered.
    expect(html).toMatch(/#respawn\s*\{[^}]*align-items:\s*flex-start/);
    expect(html).toMatch(/#respawn\s*\{[^}]*padding-top:\s*9%/);
    expect(html).not.toMatch(/#respawn\s*\{[^}]*align-items:\s*center/);
    // Compact card: max-width stays at or under 320px.
    const cards = html.match(/#respawn-card[^}]*max-width:\s*(\d+)px/g) ?? [];
    expect(cards.length).toBeGreaterThan(0);
    for (const rule of cards) {
      const width = Number(/(\d+)px/.exec(rule)?.[1] ?? "9999");
      expect(width).toBeLessThanOrEqual(320);
    }
    // Self base rules ride beside the nametag block.
    expect(html).toContain(".nametag.self::after");
    expect(html).toContain(".self-marker");
  });

  it("plates the self selectors and pulses on the protected flag", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const { fileURLToPath } = await import("node:url");
    const here = path.dirname(fileURLToPath(import.meta.url));
    const chrome = fs.readFileSync(
      path.join(here, "..", "public", "components", "chrome.css"),
      "utf8",
    );
    expect(chrome).toContain("#nametags > div.self");
    expect(chrome).toContain("#nametags > div.self-marker");
    const hud = fs.readFileSync(
      path.join(here, "..", "public", "hud.css"),
      "utf8",
    );
    expect(hud).toContain(".nametag.self");
    expect(hud).toContain(".self-marker");
    expect(hud).toContain('data-protected="true"');
    expect(hud).toContain("@keyframes self-protected-pulse");
  });
});

describe("HUD guard on stamped overlays (issue #419)", () => {
  it("hides guarded bots when the layout carries the logical box", () => {
    // Stamped regime: offsetWidth/offsetHeight read the logical 640x360
    // box while the bounding rect already equals the stage (1109x624
    // at left 100, top 50). The bot anchor at logical (433, 224) maps
    // to viewport (850, 438) — inside the padded cluster — and hides;
    // the always-on self id keeps its tag plus ground bracket.
    const doc: FakeDoc = {
      elements: new Map<string, FakeEl>(),
      createElement: (): FakeEl => makeEl(doc),
    };
    const cluster = { left: 820, top: 400, right: 880, bottom: 470 };
    (doc as unknown as Record<string, unknown>)["getElementById"] = (
      id: string,
    ): FakeEl | null => {
      if (id !== "hud-status") {
        return null;
      }
      const el = makeEl(doc);
      (el as unknown as Record<string, unknown>)["getBoundingClientRect"] =
        () => ({ ...cluster });
      return el;
    };
    const container = makeEl(doc);
    Object.defineProperty(container, "ownerDocument", {
      value: doc,
      enumerable: true,
    });
    (container as unknown as Record<string, unknown>)[
      "getBoundingClientRect"
    ] = () => ({ left: 100, top: 50, width: 1109, height: 624 });
    Object.defineProperty(container, "offsetWidth", {
      value: 640,
      enumerable: true,
    });
    Object.defineProperty(container, "offsetHeight", {
      value: 360,
      enumerable: true,
    });
    const handles: NametagHandles = {
      container: container as unknown as HTMLElement,
    };
    updateNametags(handles, {
      players: twoPlayers(),
      camera: headOnCamera(),
      canvasW: 640,
      canvasH: 360,
      show: true,
    });
    expect(container.children).toHaveLength(2);
    const ids = container.children.map((kid) =>
      kid.getAttribute("data-player"),
    );
    expect(ids).toContain("0");
    expect(ids).toContain("self-ground-0");
    expect(ids).not.toContain("1");
  });
});
