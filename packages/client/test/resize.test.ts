// Letterbox-fit math tests: computeLetterboxFit stays 16:9 inside the
// viewport, clampRendererResolution grades DPR into [1, 2], and
// applyLetterbox writes exact px sizes (or no-ops on nulls). Mirrors
// the packages/client/test/camera.test.ts builder style (small local
// builders, behavior assertions, no jsdom).
import { describe, expect, it } from "vitest";
import {
  applyLetterbox,
  applyOverlayScale,
  BASE_H,
  BASE_W,
  clampRendererResolution,
  computeBackingStore,
  computeFillSize,
  computeLetterboxFit,
  overlayScaleFor,
  viewportUniformScale,
} from "../src/view/resize";

const ASPECT = 16 / 9;

function aspectOf(size: { width: number; height: number }): number {
  return size.width / size.height;
}

describe("computeLetterboxFit", () => {
  it("fills 1920x1080 exactly", () => {
    expect(computeLetterboxFit(1920, 1080)).toEqual({
      width: 1920,
      height: 1080,
    });
  });

  it("fits 800x600 inside the viewport at 16:9", () => {
    const size = computeLetterboxFit(800, 600);
    expect(size).toEqual({ width: 800, height: 450 });
    expect(size.width).toBeLessThanOrEqual(800);
    expect(size.height).toBeLessThanOrEqual(600);
    expect(Math.abs(aspectOf(size) - ASPECT)).toBeLessThan(0.02);
  });

  it("letterboxes a portrait 390x844 viewport at 16:9", () => {
    const size = computeLetterboxFit(390, 844);
    expect(size.width).toBe(390);
    expect(Math.abs(aspectOf(size) - ASPECT)).toBeLessThan(0.02);
    expect(size.height).toBeLessThanOrEqual(844);
  });

  it("fits a square 500x500 viewport at 16:9", () => {
    const size = computeLetterboxFit(500, 500);
    expect(size.width).toBeLessThanOrEqual(500);
    expect(size.height).toBeLessThanOrEqual(500);
    expect(Math.abs(aspectOf(size) - ASPECT)).toBeLessThan(0.02);
  });

  it("stays finite at >= 1px for zero/negative viewports", () => {
    for (const size of [
      computeLetterboxFit(0, 0),
      computeLetterboxFit(-800, -600),
      computeLetterboxFit(NaN, 600),
    ]) {
      expect(Number.isFinite(size.width)).toBe(true);
      expect(Number.isFinite(size.height)).toBe(true);
      expect(size.width).toBeGreaterThanOrEqual(1);
      expect(size.height).toBeGreaterThanOrEqual(1);
    }
  });

  it("exposes the 640x360 logical base", () => {
    expect(BASE_W).toBe(640);
    expect(BASE_H).toBe(360);
  });
});

describe("clampRendererResolution", () => {
  it.each([
    { dpr: 1, expected: 1 },
    { dpr: 2, expected: 2 },
    { dpr: 3, expected: 2 },
    { dpr: 0.5, expected: 1 },
    { dpr: NaN, expected: 1 },
    { dpr: 0, expected: 1 },
    { dpr: Infinity, expected: 1 },
    { dpr: undefined, expected: 1 },
    { dpr: "2", expected: 1 },
  ])("maps $dpr to $expected", ({ dpr, expected }) => {
    expect(clampRendererResolution(dpr)).toBe(expected);
  });
});

describe("applyLetterbox", () => {
  function fakeEl(): { style: Record<string, unknown> } {
    return { style: {} };
  }

  it("writes exact px sizes to canvas and stage", () => {
    const canvas = fakeEl();
    const stage = fakeEl();
    applyLetterbox(canvas, stage, { width: 800, height: 450 });
    expect(canvas.style["width"]).toBe("800px");
    expect(canvas.style["height"]).toBe("450px");
    expect(stage.style["width"]).toBe("800px");
    expect(stage.style["height"]).toBe("450px");
  });

  it("no-ops on null handles", () => {
    expect(() =>
      applyLetterbox(null, undefined, { width: 800, height: 450 }),
    ).not.toThrow();
  });
});

describe("overlayScaleFor", () => {
  it("maps the 1109x624 acceptance stage to the logical base", () => {
    const { sx, sy } = overlayScaleFor({ width: 1109, height: 624 });
    expect(sx).toBeCloseTo(1109 / 640, 9);
    expect(sy).toBeCloseTo(624 / 360, 9);
  });

  it("maps the 1280x720 acceptance viewport to a uniform 2x", () => {
    const { sx, sy } = overlayScaleFor({ width: 1280, height: 720 });
    expect(sx).toBe(2);
    expect(sy).toBe(2);
  });

  it("maps 1920x1080 to exactly 3x", () => {
    const { sx, sy } = overlayScaleFor({ width: 1920, height: 1080 });
    expect(sx).toBe(3);
    expect(sy).toBe(3);
  });

  it("falls back to 1 per axis for non-finite or non-positive inputs", () => {
    // Bad CSS sizes fall back to the logical size on that axis.
    expect(overlayScaleFor({ width: 0, height: 0 })).toEqual({
      sx: 1,
      sy: 1,
    });
    const nanW = overlayScaleFor({ width: NaN, height: 624 });
    expect(nanW.sx).toBe(1);
    expect(nanW.sy).toBeCloseTo(624 / 360, 9);
    // Bad logical dims fall back to 1px on that axis.
    const badBase = overlayScaleFor({ width: 1109, height: 624 }, 0, -1);
    expect(badBase.sx).toBe(1109);
    expect(badBase.sy).toBe(624);
  });
});

describe("viewportUniformScale", () => {
  it("returns the fit scale that keeps pixels square", () => {
    expect(viewportUniformScale(1280, 720)).toBe(2);
    expect(viewportUniformScale(1920, 1080)).toBe(3);
    expect(viewportUniformScale(1262, 624)).toBeCloseTo(624 / 360, 9);
    expect(viewportUniformScale(2560, 1080)).toBe(3);
  });

  it("clamps non-finite viewports to a finite positive scale", () => {
    for (const scale of [
      viewportUniformScale(0, 0),
      viewportUniformScale(-800, -600),
      viewportUniformScale(NaN, 600),
    ]) {
      expect(Number.isFinite(scale)).toBe(true);
      expect(scale).toBeGreaterThan(0);
    }
  });
});

describe("computeFillSize", () => {
  it.each([
    [1262, 624],
    [1280, 720],
    [1920, 1080],
    [2560, 1080],
  ])("fills the %ix%i viewport with zero bars", (vw, vh) => {
    expect(computeFillSize(vw, vh)).toEqual({ width: vw, height: vh });
  });

  it("stays finite at >= 1px for zero/negative viewports", () => {
    for (const size of [
      computeFillSize(0, 0),
      computeFillSize(-800, -600),
      computeFillSize(NaN, 600),
    ]) {
      expect(Number.isFinite(size.width)).toBe(true);
      expect(Number.isFinite(size.height)).toBe(true);
      expect(size.width).toBeGreaterThanOrEqual(1);
      expect(size.height).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("computeBackingStore", () => {
  it("keeps 16:9 viewports on the 640x360 base", () => {
    expect(computeBackingStore(1280, 720)).toEqual({ width: 640, height: 360 });
    expect(computeBackingStore(1920, 1080)).toEqual({ width: 640, height: 360 });
  });

  it("widens the store on off-16:9 windows to keep pixels square (issue #459)", () => {
    expect(computeBackingStore(1262, 624)).toEqual({ width: 728, height: 360 });
    expect(computeBackingStore(2560, 1080)).toEqual({ width: 853, height: 360 });
  });

  it("tallens the store on portrait/square viewports", () => {
    expect(computeBackingStore(500, 500)).toEqual({ width: 640, height: 640 });
    expect(computeBackingStore(390, 844)).toEqual({ width: 640, height: 1385 });
  });

  it("keeps the stage-to-backing scale uniform (no stretched sprites)", () => {
    for (const [vw, vh] of [
      [1262, 624],
      [1280, 720],
      [1920, 1080],
      [2560, 1080],
    ] as const) {
      const fill = computeFillSize(vw, vh);
      const backing = computeBackingStore(vw, vh);
      const { sx, sy } = overlayScaleFor(fill, backing.width, backing.height);
      expect(Math.abs(sx - sy) / Math.max(sx, sy)).toBeLessThan(0.002);
      expect(sx).toBeCloseTo(viewportUniformScale(vw, vh), 2);
      expect(sy).toBeCloseTo(viewportUniformScale(vw, vh), 2);
    }
  });

  it("stays finite at >= 1px for zero/negative viewports", () => {
    for (const size of [
      computeBackingStore(0, 0),
      computeBackingStore(-800, -600),
      computeBackingStore(NaN, 600),
    ]) {
      expect(Number.isFinite(size.width)).toBe(true);
      expect(Number.isFinite(size.height)).toBe(true);
      expect(size.width).toBeGreaterThanOrEqual(1);
      expect(size.height).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("applyOverlayScale", () => {
  function fakeEl(): { style: Record<string, unknown> } {
    return { style: {} };
  }

  it("writes the scaled transform with a top-left origin", () => {
    const el = fakeEl();
    applyOverlayScale(el, { width: 1109, height: 624 });
    expect(el.style["transform"]).toBe(
      `scale(${1109 / 640}, ${624 / 360})`,
    );
    expect(el.style["transformOrigin"]).toBe("0 0");
  });

  it("stamps the logical box so the post-transform bounds equal the stage (issue #419)", () => {
    const el = fakeEl();
    applyOverlayScale(el, { width: 1109, height: 624 });
    expect(el.style["width"]).toBe("640px");
    expect(el.style["height"]).toBe("360px");
    // Bounding math: logical box x overlay scale = stage box, so a
    // getBoundingClientRect probe reads the stage, not an overshoot.
    const w = Number.parseFloat(String(el.style["width"]));
    const h = Number.parseFloat(String(el.style["height"]));
    const { sx, sy } = overlayScaleFor({ width: 1109, height: 624 });
    expect(w * sx).toBeCloseTo(1109, 6);
    expect(h * sy).toBeCloseTo(624, 6);
  });

  it("stamps custom logical dims for non-default bases", () => {
    const el = fakeEl();
    applyOverlayScale(el, { width: 1109, height: 624 }, 320, 180);
    expect(el.style["width"]).toBe("320px");
    expect(el.style["height"]).toBe("180px");
    expect(el.style["transform"]).toBe(
      `scale(${1109 / 320}, ${624 / 180})`,
    );
  });

  it("no-ops on null or style-less handles", () => {
    expect(() =>
      applyOverlayScale(null, { width: 1109, height: 624 }),
    ).not.toThrow();
    expect(() =>
      applyOverlayScale({}, { width: 1109, height: 624 }),
    ).not.toThrow();
  });
});
