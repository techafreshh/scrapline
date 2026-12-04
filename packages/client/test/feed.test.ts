// Kill-feed overlay tests: weapon icon lookup, entry model, and the
// timed fake-doc binder (colored names, icon between them, 3.5s fade,
// removal, 5-entry cap, local-or-last filter, 4s idle hide). Fake
// elements only (no jsdom), mirroring the ammo.test.ts builder style.
import { describe, expect, it } from "vitest";
import { ENEMY_A_CSS, LOCAL_CSS } from "../src/view/character";
import {
  buildFeed,
  buildFeedEntry,
  feedIconFor,
  feedIconKeyFor,
  KILLFEED_FADE_MS,
  KILLFEED_HOLD_MS,
  KILLFEED_IDLE_HIDE_MS,
  KILLFEED_MAX_ENTRIES,
  pushFeed,
  type FeedHandles,
  type FeedModel,
} from "../src/ui/feed";
import {
  weaponSpriteKey,
} from "../src/render/weapons";

/** Fake timer capture: { fn, ms } in scheduled order. */
interface FakeTimers {
  queue: Array<{ fn: () => void; ms: number }>;
}

/** Minimal fake element with attrs, a style bag, and children. */
interface FakeEl {
  tag: string;
  attrs: Map<string, string>;
  style: Record<string, string>;
  textContent: string;
  children: FakeEl[];
  classList: { add(c: string): void; remove(c: string): void };
  ownerDocument: FakeDoc;
  setAttribute(k: string, v: string): void;
  getAttribute(k: string): string | null;
  appendChild(kid: FakeEl): void;
  removeChild(kid: FakeEl): void;
}

/** Minimal fake document with a builder and capturing timers. */
interface FakeDoc {
  timers: FakeTimers;
  createElement(tag: string): FakeEl;
  defaultView: { setTimeout(fn: () => void, ms: number): number };
}

function syncClass(el: FakeEl): void {
  const raw = el.attrs.get("class") ?? "";
  const parts = raw.split(" ").filter((part) => part !== "");
  el.attrs.set("class", parts.join(" "));
}

function makeEl(doc: FakeDoc, tag: string): FakeEl {
  const el: FakeEl = {
    tag,
    attrs: new Map<string, string>(),
    style: {},
    textContent: "",
    children: [],
    classList: {
      add: (c: string): void => {
        const raw = el.attrs.get("class") ?? "";
        const parts = raw.split(" ").filter((part) => part !== "");
        if (!parts.includes(c)) {
          parts.push(c);
        }
        el.attrs.set("class", parts.join(" "));
      },
      remove: (c: string): void => {
        const raw = el.attrs.get("class") ?? "";
        const parts = raw
          .split(" ")
          .filter((part) => part !== "" && part !== c);
        el.attrs.set("class", parts.join(" "));
      },
    },
    ownerDocument: doc,
    setAttribute: (k: string, v: string): void => {
      el.attrs.set(k, v);
      if (k === "class") {
        syncClass(el);
      }
      if (k === "src" || k === "alt") {
        // Direct-prop mirror (matches the writeAttr idiom).
      }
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
  return el;
}

function makeDoc(): FakeDoc {
  const timers: FakeTimers = { queue: [] };
  const doc: FakeDoc = {
    timers,
    createElement: (tag: string): FakeEl => makeEl(doc, tag),
    defaultView: {
      setTimeout: (fn: () => void, ms: number): number => {
        timers.queue.push({ fn, ms });
        return timers.queue.length;
      },
    },
  };
  return doc;
}

function makeFeed(doc: FakeDoc): { handles: FeedHandles; feed: FakeEl } {
  const feed = makeEl(doc, "div");
  return { handles: { feed: feed as unknown as HTMLElement }, feed };
}

describe("feed timing constants", () => {
  it("holds entries 3.5s, then fades ~0.5s before removal, idle-hides at 4s", () => {
    expect(KILLFEED_HOLD_MS).toBe(3500);
    expect(KILLFEED_FADE_MS).toBe(500);
    expect(KILLFEED_IDLE_HIDE_MS).toBe(4000);
    expect(KILLFEED_MAX_ENTRIES).toBe(5);
  });
});

describe("feedIconFor", () => {
  it("maps the SMG and Hornet spellings to the Hornet card", () => {
    expect(feedIconFor("smg")).toBe("./assets/atlas/icons/weapon-smg-small.png");
    expect(feedIconFor("Hornet")).toBe("./assets/atlas/icons/weapon-smg-small.png");
    expect(feedIconFor("Hornet SMG")).toBe("./assets/atlas/icons/weapon-smg-small.png");
  });

  it("maps every other gun to its own card", () => {
    expect(feedIconFor("pistol")).toBe("./assets/atlas/icons/weapon-pistol-small.png");
    expect(feedIconFor("rifle")).toBe("./assets/atlas/icons/weapon-rifle-small.png");
    expect(feedIconFor("shotgun")).toBe("./assets/atlas/icons/weapon-shotgun-small.png");
    expect(feedIconFor("sniper")).toBe("./assets/atlas/icons/weapon-sniper-small.png");
    expect(feedIconFor("rocket")).toBe("./assets/atlas/icons/weapon-rocket-small.png");
  });

  it("maps grenade kills to the pickup art", () => {
    expect(feedIconFor("grenade")).toBe("./assets/atlas/icons/pickup-grenade.png");
  });

  it("reads null for missing or unknown weapons (text-only entries)", () => {
    expect(feedIconFor(null)).toBe(null);
    expect(feedIconFor(undefined)).toBe(null);
    expect(feedIconFor("")).toBe(null);
    expect(feedIconFor("banana")).toBe(null);
  });
});

describe("buildFeedEntry", () => {
  it("resolves the icon plus both player colors for killer blows", () => {
    const entry = buildFeedEntry("Raptor", "You", "smg", 1, 0);
    expect(entry.suicide).toBe(false);
    expect(entry.icon).toBe("./assets/atlas/icons/weapon-smg-small.png");
    expect(entry.killerColor).toBe(ENEMY_A_CSS);
    expect(entry.victimColor).toBe(LOCAL_CSS);
  });

  it("marks unattributed deaths suicide with no icon or colors", () => {
    const entry = buildFeedEntry(null, "You", null, null, 0);
    expect(entry.suicide).toBe(true);
    expect(entry.icon).toBe(null);
    expect(entry.killerColor).toBe(null);
  });

  it("marks local involvement either side (issue #463)", () => {
    expect(buildFeedEntry("You", "Raptor", "rifle", 0, 1).local).toBe(true);
    expect(buildFeedEntry("Raptor", "You", "rifle", 1, 0).local).toBe(true);
    expect(buildFeedEntry("Raptor", "Viper", "rifle", 1, 2).local).toBe(false);
    expect(buildFeedEntry(null, "You", null, null, 0).local).toBe(true);
    expect(buildFeedEntry(null, "Viper", null, null, 2).local).toBe(false);
  });

  it("leaves colors null when the indices are unknown", () => {
    const entry = buildFeedEntry("Raptor", "You", "rifle", null, null);
    expect(entry.icon).toBe("./assets/atlas/icons/weapon-rifle-small.png");
    expect(entry.killerColor).toBe(null);
    expect(entry.victimColor).toBe(null);
  });
});

describe("pushFeed structured entries", () => {
  it("renders killer span, weapon img, separator, victim span in order with colors", () => {
    const doc = makeDoc();
    const { handles, feed } = makeFeed(doc);
    const entry: FeedModel = buildFeedEntry("Raptor", "You", "smg", 1, 0);
    pushFeed(handles, entry);
    expect(feed.children).toHaveLength(1);
    const node = feed.children[0] as FakeEl;
    // The separator span keeps the structured textContent on the shared
    // `Killer ▸ Victim` line (issue #217: online equals offline).
    expect(node.children).toHaveLength(4);
    const [killer, icon, sep, victim] = node.children as [FakeEl, FakeEl, FakeEl, FakeEl];
    expect(killer.getAttribute("class")).toBe("killer");
    expect(killer.textContent).toBe("Raptor");
    expect(killer.style["color"]).toBe(ENEMY_A_CSS);
    expect(icon.tag).toBe("img");
    expect(icon.getAttribute("class")).toBe("kill-weapon");
    expect(icon.getAttribute("src")).toBe("./assets/atlas/icons/weapon-smg-small.png");
    expect(sep.getAttribute("class")).toBe("kill-sep");
    expect(sep.textContent).toContain("\u25B8");
    expect(victim.getAttribute("class")).toBe("victim");
    expect(victim.textContent).toBe("You");
    expect(victim.style["color"]).toBe(LOCAL_CSS);
  });

  it("keeps the flat `Killer ▸ Victim` line for icon-less killer blows", () => {
    const doc = makeDoc();
    const { handles, feed } = makeFeed(doc);
    pushFeed(handles, buildFeedEntry("Raptor", "You", null, 1, 0));
    const node = feed.children[0] as FakeEl;
    expect(node.children).toHaveLength(0);
    expect(node.textContent).toBe("Raptor \u25B8 You");
  });

  it("renders unattributed deaths as `X died` with no icon", () => {
    const doc = makeDoc();
    const { handles, feed } = makeFeed(doc);
    pushFeed(handles, buildFeedEntry(null, "You", null, null, 0));
    const node = feed.children[0] as FakeEl;
    expect(node.children).toHaveLength(0);
    expect(node.textContent).toBe("You died");
  });
});

describe("pushFeed timing", () => {
  it("pops flash, fades at 3.5s, removes after the fade, idle-hides at 4s", () => {
    const doc = makeDoc();
    const { handles, feed } = makeFeed(doc);
    pushFeed(
      handles,
      buildFeedEntry("Raptor", "You", "smg", 1, 0),
      700,
    );
    expect(feed.children).toHaveLength(1);
    const node = feed.children[0] as FakeEl;
    expect(node.getAttribute("class")).toContain("flash");
    expect(doc.timers.queue.map((timer) => timer.ms)).toEqual([
      700,
      KILLFEED_HOLD_MS,
      KILLFEED_HOLD_MS + KILLFEED_FADE_MS,
      KILLFEED_IDLE_HIDE_MS,
    ]);
    // Flash pop settles; the entry stays visible.
    doc.timers.queue[0].fn();
    expect(node.getAttribute("class")).not.toContain("flash");
    expect(feed.children).toContain(node);
    // At 3.5s the entry fades to opacity 0.
    doc.timers.queue[1].fn();
    expect(node.getAttribute("class")).toContain("fade");
    expect(node.style["opacity"] ?? node.getAttribute("data-opacity")).toBe(
      "0",
    );
    expect(feed.children).toContain(node);
    // After the fade the entry leaves the DOM (opacity 0 or removed).
    doc.timers.queue[2].fn();
    expect(feed.children).not.toContain(node);
  });
});

describe("pushFeed cap", () => {
  it("keeps local rows up to the 5-entry cap", () => {
    const doc = makeDoc();
    const { handles, feed } = makeFeed(doc);
    for (let i = 0; i < 7; i += 1) {
      pushFeed(handles, buildFeedEntry(`You${i}`, "Raptor", null, 0, 1));
    }
    expect(feed.children).toHaveLength(5);
  });
});

describe("pushFeed restraint (issue #463)", () => {
  it("keeps remote bursts to one row: the last kill", () => {
    const doc = makeDoc();
    const { handles, feed } = makeFeed(doc);
    for (let i = 0; i < 4; i += 1) {
      pushFeed(handles, buildFeedEntry(`Raptor${i}`, `Viper${i}`, null, 1, 2));
    }
    expect(feed.children).toHaveLength(1);
    expect((feed.children[0] as FakeEl).textContent).toBe(
      "Raptor3 \u25B8 Viper3",
    );
  });

  it("accumulates local rows while remote rows collapse to the last", () => {
    const doc = makeDoc();
    const { handles, feed } = makeFeed(doc);
    pushFeed(handles, buildFeedEntry("You", "Viper", null, 0, 2));
    pushFeed(handles, buildFeedEntry("Raptor", "Viper", null, 1, 2));
    pushFeed(handles, buildFeedEntry("Raptor", "Blitz", null, 1, 3));
    pushFeed(handles, buildFeedEntry("You", "Blitz", null, 0, 3));
    expect(feed.children).toHaveLength(3);
    const texts = feed.children.map((kid) => (kid as FakeEl).textContent);
    expect(texts).toContain("You \u25B8 Viper");
    expect(texts).toContain("You \u25B8 Blitz");
    expect(texts).toContain("Raptor \u25B8 Blitz");
    expect(texts).not.toContain("Raptor \u25B8 Viper");
  });

  it("hides the container after 4s idle and re-shows on the next push", () => {
    const doc = makeDoc();
    const { handles, feed } = makeFeed(doc);
    pushFeed(handles, buildFeedEntry("You", "Viper", null, 0, 2));
    expect(feed.style["display"]).toBe("");
    // Hold (3500) and idle-hide (4000) collide at 4000ms: the idle hide
    // is the last 4000ms timer in the queue.
    const idles = doc.timers.queue.filter((timer) => timer.ms === KILLFEED_IDLE_HIDE_MS);
    expect(idles.length).toBeGreaterThanOrEqual(1);
    const hide = idles.at(-1);
    expect(hide).toBeDefined();
    hide?.fn();
    expect(feed.style["display"]).toBe("none");
    pushFeed(handles, buildFeedEntry("You", "Blitz", null, 0, 3));
    expect(feed.style["display"]).toBe("");
  });

  it("never hides a re-armed feed on a stale timer", () => {
    const doc = makeDoc();
    const { handles, feed } = makeFeed(doc);
    pushFeed(handles, buildFeedEntry("You", "Viper", null, 0, 2));
    const first = doc.timers.queue.find((timer) => timer.ms === KILLFEED_IDLE_HIDE_MS);
    pushFeed(handles, buildFeedEntry("You", "Blitz", null, 0, 3));
    first?.fn();
    expect(feed.style["display"]).toBe("");
    const last = doc.timers.queue.filter((timer) => timer.ms === KILLFEED_IDLE_HIDE_MS).at(-1);
    last?.fn();
    expect(feed.style["display"]).toBe("none");
  });
});

describe("pushFeed tolerance", () => {
  it("no-ops on null handles, null feeds, and null entries", () => {
    expect(() =>
      pushFeed(null, buildFeedEntry("A", "B", "smg", 1, 0)),
    ).not.toThrow();
    expect(() =>
      pushFeed({ feed: null }, buildFeedEntry("A", "B", "smg", 1, 0)),
    ).not.toThrow();
    const doc = makeDoc();
    const { handles } = makeFeed(doc);
    expect(() => pushFeed(handles, null)).not.toThrow();
  });

  it("buildFeed reads null on builder-less docs", () => {
    expect(buildFeed(null as unknown as Document)).toEqual({ feed: null });
    expect(
      buildFeed({} as unknown as Document),
    ).toEqual({ feed: null });
  });
});

describe("feedIconFor weapon delegation (issue #270)", () => {
  it("reads the 16px small well for all six gun ids including rifle", () => {
    for (const id of [
      "pistol",
      "smg",
      "rifle",
      "shotgun",
      "sniper",
      "rocket",
    ] as const) {
      expect(feedIconFor(id)).toBe(`./assets/atlas/icons/weapon-${id}-small.png`);
    }
    expect(feedIconFor("rifle")).toBe("./assets/atlas/icons/weapon-rifle-small.png");
  });

  it("keeps the grenade art plus null/unknown behavior identical", () => {
    expect(feedIconFor("grenade")).toBe("./assets/atlas/icons/pickup-grenade.png");
    expect(feedIconFor(null)).toBe(null);
    expect(feedIconFor("")).toBe(null);
    expect(feedIconFor("banana")).toBe(null);
  });

  it("feedIconKeyFor reads the weapon key for guns, null otherwise", () => {
    expect(feedIconKeyFor("rifle")).toBe("weapon.rifle");
    expect(feedIconKeyFor("smg")).toBe(weaponSpriteKey("smg"));
    expect(feedIconKeyFor("Hornet")).toBe("weapon.smg");
    expect(feedIconKeyFor("grenade")).toBe(null);
    expect(feedIconKeyFor(null)).toBe(null);
    expect(feedIconKeyFor("banana")).toBe(null);
  });
});

describe("pushFeed data-icon (issue #270)", () => {
  it("stamps the gun icon with its `weapon.<id>` key", () => {
    const doc = makeDoc();
    const { handles, feed } = makeFeed(doc);
    pushFeed(handles, buildFeedEntry("Raptor", "You", "rifle", 1, 0));
    const node = feed.children[0] as FakeEl;
    const icon = node.children[1] as FakeEl;
    expect(icon.tag).toBe("img");
    expect(icon.getAttribute("src")).toBe("./assets/atlas/icons/weapon-rifle-small.png");
    expect(icon.getAttribute("data-icon")).toBe("weapon.rifle");
  });

  it("carries no data-icon on grenade icons", () => {
    const doc = makeDoc();
    const { handles, feed } = makeFeed(doc);
    pushFeed(handles, buildFeedEntry("Raptor", "You", "grenade", 1, 0));
    const node = feed.children[0] as FakeEl;
    const icon = node.children[1] as FakeEl;
    expect(icon.getAttribute("src")).toBe("./assets/atlas/icons/pickup-grenade.png");
    expect(icon.getAttribute("data-icon")).toBe(null);
  });
});
