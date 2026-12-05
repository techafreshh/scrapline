// ME-08 soldier sprite-sheet generator (issues #461, revised #473).
//
// The issue asks for a generated soldier sprite sheet matching
// docs/ui-prompts/results/ME-08-v1.jpg (helmet + cyan visor slit,
// welded pauldron stripe, compact jetpack, slung rifle, hard 1px
// outline) sliced into soldier.* frames. No image model is reachable
// from the build environment, so this tool authors the sheet
// procedurally under the same locks the prompt pack mandates:
// twelve-colour palette only (docs/ui-prompts/README.md section 2),
// strict pixel grid (every logical pixel a hard square, no
// anti-aliasing), flat #FF00FF ground, 1px #0b0f1a outline.
//
// Revision (#473): the first cut read as a near-black silhouette —
// narrow torso, stick limbs, PLATE/INK-led fills averaging ~52
// luminance against a ~37-55 slate backdrop. This cut keeps the
// design language but goes chunky and mid-tone: 24px torso, 21px
// pauldron, 7px limbs, 16px boots, 5px rifle, EDGE/MUTED-led plates
// so the idle card averages in the mid-80s — clear of both the dark
// slate backdrop and the pale platform tops — with the orange stripe
// and cyan visor reading at 80px wide.
//
// Layout: 11 cells in one row, side-on, facing right, 80x110 logical
// each (the committed Soldier card box, so manifest w/h and the
// SOLDIER_SPRITE_SIZE anchor stay untouched):
//   0 idle-a, 1 idle-b, 2..5 run 4-frame cycle, 6..7 jet tuck pair,
//   8 crouch, 9 fall/dangle, 10 dead.
// Pitch is exactly 8 (cells drawn on the logical grid then nearest-
// scaled), so tools/slice-soldier.js measures pitch 8 and recovers the
// logical pixels 1:1. Zero dependencies (node:fs/path only); the PNG
// writer is reused from tools/slice-sheet.js. Deterministic: fixed
// palette order and fixed deflate settings, so committed bytes equal
// rebuilt bytes.
//
// Usage: node tools/gen-soldier-sheet.js [--out <png>]
//   Default output: docs/ui-prompts/results/SH-05-soldier-v1.png
//   Prints an ASCII preview plus per-frame signature stats.
const fs = require("node:fs");
const path = require("node:path");

const slicer = require("./slice-sheet.js");

const ROOT = path.join(__dirname, "..");
const DEFAULT_OUT = path.join(ROOT, "docs", "ui-prompts", "results", "SH-05-soldier-v1.png");

// Logical cell box (the committed Soldier card box).
const CELL_W = 80;
const CELL_H = 110;
// Generation pitch (image px per logical px).
const PITCH = 8;

// Palette lock: the twelve colours only, in canonical order.
const INK = 0; // #0b0f1a outline / boots / visor-off
const PLATE = 1; // #16213a dark fill
const STEEL = 2; // #2a3550 armor
const EDGE = 3; // #4a5a7f armor highlight
const CYAN = 4; // #00E5FF visor slit
const PALE = 5; // #a5f3fc visor glint
const ORANGE = 6; // #FF6B35 pauldron stripe / pack intake
const GOLD = 7; // #eab308 rivets / sight
const LIME = 8; // #a3e635 status lamp
const RED = 9; // #ef4444 dead mark
const TEXT = 10; // #e8ecf4 rifle highlight
const MUTED = 11; // #8a94a8 sleeves / joints

const FRAMES = [
  "idle-a",
  "idle-b",
  "run-0",
  "run-1",
  "run-2",
  "run-3",
  "jet-a",
  "jet-b",
  "crouch",
  "fall",
  "dead",
];

/** Blank logical grid (-1 transparent, else palette index). */
function newGrid() {
  return new Int8Array(CELL_W * CELL_H).fill(-1);
}

function set(g, x, y, c) {
  if (x < 0 || y < 0 || x >= CELL_W || y >= CELL_H) {
    return;
  }
  g[y * CELL_W + x] = c;
}

function rect(g, x, y, w, h, c) {
  for (let j = 0; j < h; j += 1) {
    for (let i = 0; i < w; i += 1) {
      set(g, x + i, y + j, c);
    }
  }
}

/** 1-bit dither fill (checker of c1/c2), the pack's only shading. */
function dither(g, x, y, w, h, c1, c2) {
  for (let j = 0; j < h; j += 1) {
    for (let i = 0; i < w; i += 1) {
      set(g, x + i, y + j, (i + j) % 2 === 0 ? c1 : c2);
    }
  }
}

/** Thick segment: walk the long axis, stamp a t-wide brush. */
function seg(g, x0, y0, x1, y1, t, c) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  const r = Math.floor(t / 2);
  for (let s = 0; s <= steps; s += 1) {
    const x = Math.round(x0 + (steps === 0 ? 0 : (dx * s) / steps));
    const y = Math.round(y0 + (steps === 0 ? 0 : (dy * s) / steps));
    for (let j = -r; j <= r; j += 1) {
      for (let i = -r; i <= r; i += 1) {
        set(g, x + i, y + j, c);
      }
    }
  }
}

function disc(g, cx, cy, r, c) {
  for (let y = cy - r; y <= cy + r; y += 1) {
    for (let x = cx - r; x <= cx + r; x += 1) {
      if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r) {
        set(g, x, y, c);
      }
    }
  }
}

/**
 * 1px INK outline around the whole silhouette: every transparent pixel
 * touching an opaque 4-neighbour goes INK. Runs on the logical grid so
 * the outline is exactly one logical pixel, per the ME-08 lock.
 */
function outline(g) {
  const out = Int8Array.from(g);
  const opaque = (x, y) => x >= 0 && y >= 0 && x < CELL_W && y < CELL_H && g[y * CELL_W + x] !== -1;
  for (let y = 0; y < CELL_H; y += 1) {
    for (let x = 0; x < CELL_W; x += 1) {
      if (g[y * CELL_W + x] !== -1) {
        continue;
      }
      if (opaque(x - 1, y) || opaque(x + 1, y) || opaque(x, y - 1) || opaque(x, y + 1)) {
        out[y * CELL_W + x] = INK;
      }
    }
  }
  return out;
}

/**
 * Upper body: helmet + cyan visor slit, pauldron with welded orange
 * stripe, exosuit torso, compact jetpack, slung rifle. Chunky ME-08
 * proportions (issue #473): 24px helmet dome, 21px pauldron, 24px
 * torso, 5px rifle — and mid-tone EDGE/MUTED plates under the 1px
 * outline so the figure holds against dark slate. Everything rides
 * torsoDy (bob / crouch shift).
 */
function upperBody(g, s) {
  const D = s.torsoDy;
  // Jetpack (behind the torso, left side): STEEL body, twin EDGE
  // tanks with a PLATE gutter, MUTED top cap, orange intake band,
  // lime lamp, twin PLATE nozzles, MUTED frame straps.
  rect(g, 22, 36 + D, 13, 28, STEEL);
  rect(g, 23, 38 + D, 4, 22, EDGE);
  rect(g, 30, 38 + D, 4, 22, EDGE);
  rect(g, 28, 38 + D, 2, 22, PLATE);
  rect(g, 22, 36 + D, 13, 3, MUTED);
  rect(g, 22, 44 + D, 13, 3, ORANGE);
  set(g, 33, 38 + D, LIME);
  set(g, 33, 39 + D, LIME);
  rect(g, 24, 64 + D, 4, 4, PLATE);
  rect(g, 30, 64 + D, 4, 4, PLATE);
  rect(g, 35, 42 + D, 2, 3, MUTED);
  rect(g, 35, 54 + D, 2, 3, MUTED);
  // Torso: EDGE plate, STEEL back shade, MUTED collar and chest
  // plate, lime chest lamp, dithered lower band, PLATE belt with a
  // gold buckle.
  rect(g, 36, 32 + D, 24, 30, EDGE);
  rect(g, 36, 32 + D, 4, 30, STEEL);
  rect(g, 38, 32 + D, 20, 3, MUTED);
  rect(g, 42, 37 + D, 12, 9, MUTED);
  set(g, 56, 38 + D, LIME);
  set(g, 56, 39 + D, LIME);
  dither(g, 40, 48 + D, 16, 12, EDGE, STEEL);
  rect(g, 35, 60 + D, 25, 5, PLATE);
  set(g, 46, 61 + D, GOLD);
  set(g, 47, 61 + D, GOLD);
  set(g, 48, 61 + D, GOLD);
  // Neck filler (STEEL) so no daylight shows between jaw and collar.
  // Drawn before the pauldron so the welded stripe wins the overlap.
  rect(g, 46, 25 + D, 8, 7, STEEL);
  // Pauldron (front shoulder): MUTED dome, TEXT top edge, EDGE
  // underside, diagonal welded orange stripe, gold rivets.
  rect(g, 44, 30 + D, 21, 13, MUTED);
  rect(g, 44, 30 + D, 21, 2, TEXT);
  rect(g, 44, 41 + D, 21, 2, EDGE);
  for (let j = 0; j < 12; j += 1) {
    rect(g, 46 + Math.floor(j * 0.55), 31 + D + j, 3, 1, ORANGE);
  }
  set(g, 56, 33 + D, GOLD);
  set(g, 57, 33 + D, GOLD);
  // Helmet: EDGE dome, MUTED crown, PLATE rear vent, STEEL jaw
  // with a dark chin line, full-width cyan visor slit, pale glint.
  rect(g, 38, 8 + D, 24, 16, EDGE);
  rect(g, 40, 8 + D, 18, 3, MUTED);
  rect(g, 38, 12 + D, 3, 6, PLATE);
  rect(g, 44, 21 + D, 15, 4, STEEL);
  rect(g, 44, 24 + D, 15, 1, PLATE);
  rect(g, 47, 16 + D, 15, 3, CYAN);
  set(g, 58, 16 + D, PALE);
  set(g, 59, 16 + D, PALE);
  set(g, 60, 16 + D, PALE);
  set(g, 61, 16 + D, PALE);
  // Slung rifle held across the chest (clear of the pauldron so the
  // stripe survives): 5px STEEL body, TEXT top edge, PLATE stock,
  // STEEL grip and mag, gold front sight, MUTED sling to the belt.
  seg(g, 26, 62 + D, 64, 44 + D, 5, STEEL);
  seg(g, 26, 61 + D, 64, 43 + D, 1, TEXT);
  rect(g, 22, 59 + D, 6, 7, PLATE);
  rect(g, 22, 59 + D, 6, 2, EDGE);
  rect(g, 48, 47 + D, 4, 7, STEEL);
  rect(g, 60, 40 + D, 3, 4, GOLD);
  rect(g, 40, 54 + D, 4, 6, STEEL);
  seg(g, 56, 42 + D, 46, 60 + D, 2, MUTED);
}

/** Back arm (behind torso): EDGE sleeve, PLATE glove. */
function backArm(g, s) {
  const D = s.torsoDy;
  const [sx, sy, ex, ey, hx, hy] = s.armB;
  seg(g, sx, sy + D, ex, ey + D, 5, EDGE);
  seg(g, ex, ey + D, hx, hy + D, 5, EDGE);
  disc(g, ex, ey + D, 2, EDGE);
  rect(g, hx - 2, hy + D - 2, 5, 4, PLATE);
}

/**
 * Back leg: EDGE trouser with a STEEL inner shade, MUTED knee cap
 * and shin cut, STEEL boot with a MUTED toe and PLATE sole.
 */
function backLeg(g, s) {
  const [hx, hy, kx, ky, ax, ay] = s.legB;
  seg(g, hx, hy, kx, ky, 7, EDGE);
  seg(g, hx - 2, hy, kx - 2, ky, 3, STEEL);
  disc(g, kx, ky, 3, MUTED);
  seg(g, kx, ky, ax, ay, 7, EDGE);
  seg(g, kx - 2, ky, ax - 2, ay, 3, STEEL);
  rect(g, ax - 4, ay - 6, 8, 3, MUTED);
  rect(g, ax - 8, ay - 1, 16, 6, STEEL);
  rect(g, ax - 2, ay - 1, 7, 4, MUTED);
  rect(g, ax - 8, ay + 3, 16, 2, PLATE);
}

/** Front leg: same kit, drawn over the torso hem. */
function frontLeg(g, s) {
  const [hx, hy, kx, ky, ax, ay] = s.legF;
  seg(g, hx, hy, kx, ky, 7, EDGE);
  seg(g, hx - 2, hy, kx - 2, ky, 3, STEEL);
  disc(g, kx, ky, 3, MUTED);
  seg(g, kx, ky, ax, ay, 7, EDGE);
  seg(g, kx - 2, ky, ax - 2, ay, 3, STEEL);
  rect(g, ax - 4, ay - 6, 8, 3, MUTED);
  rect(g, ax - 8, ay - 1, 16, 6, STEEL);
  rect(g, ax - 2, ay - 1, 7, 4, MUTED);
  rect(g, ax - 8, ay + 3, 16, 2, PLATE);
}

/** Front arm over the rifle (hand rests at the grip). */
function frontArm(g, s) {
  const D = s.torsoDy;
  const [sx, sy, ex, ey, hx, hy] = s.armF;
  seg(g, sx, sy + D, ex, ey + D, 5, EDGE);
  seg(g, ex, ey + D, hx, hy + D, 5, EDGE);
  disc(g, ex, ey + D, 2, EDGE);
  rect(g, hx - 2, hy + D - 2, 5, 5, PLATE);
}

// Standing arm/leg defaults (idle-a). Hips: front (52,65), back (42,65).
function standingLegs() {
  return {
    legF: [52, 65, 54, 82, 54, 97],
    legB: [42, 65, 40, 82, 39, 97],
  };
}

function standingArms() {
  return {
    armF: [54, 38, 59, 46, 51, 50],
    armB: [40, 38, 35, 49, 37, 58],
  };
}

/** Per-frame pose spec (joints in logical px). */
function poseSpec(name) {
  switch (name) {
    case "idle-a":
      return { torsoDy: 0, ...standingLegs(), ...standingArms() };
    case "idle-b":
      // Breath: torso up one, front heel lifted, front hand shifted.
      return {
        torsoDy: -1,
        legF: [52, 64, 54, 81, 54, 95],
        legB: [42, 64, 40, 81, 39, 96],
        armF: [54, 38, 59, 46, 52, 49],
        armB: [40, 38, 35, 49, 37, 58],
      };
    case "run-0":
      // Contact, front leg forward-down, back leg toe-off behind.
      return {
        torsoDy: 0,
        legF: [52, 65, 62, 80, 64, 93],
        legB: [42, 65, 36, 80, 31, 89],
        armF: [54, 38, 57, 47, 51, 52],
        armB: [40, 38, 38, 48, 42, 54],
      };
    case "run-1":
      // Mid-stance: front plant bent, back knee driving through.
      return {
        torsoDy: 1,
        legF: [52, 66, 55, 84, 54, 100],
        legB: [42, 66, 46, 80, 50, 88],
        armF: [54, 39, 56, 48, 52, 54],
        armB: [40, 39, 38, 49, 41, 55],
      };
    case "run-2":
      // Opposite contact: back leg forward-down, front leg toe-off.
      return {
        torsoDy: 0,
        legF: [52, 65, 42, 80, 38, 90],
        legB: [42, 65, 56, 80, 60, 93],
        armF: [54, 38, 59, 47, 57, 53],
        armB: [40, 38, 37, 47, 35, 53],
      };
    case "run-3":
      // Swing-through: front knee high, back leg planted, torso up.
      return {
        torsoDy: -1,
        legF: [52, 64, 62, 74, 60, 86],
        legB: [42, 64, 43, 82, 42, 99],
        armF: [54, 37, 59, 45, 55, 51],
        armB: [40, 37, 38, 47, 42, 53],
      };
    case "jet-a":
      // Tuck: both knees up, hands on the pack straps.
      return {
        torsoDy: -1,
        legF: [52, 64, 60, 76, 58, 88],
        legB: [42, 64, 46, 78, 44, 90],
        armF: [54, 37, 58, 43, 57, 45],
        armB: [40, 37, 37, 44, 39, 46],
      };
    case "jet-b":
      // Deeper tuck: heels higher, knees forward.
      return {
        torsoDy: -2,
        legF: [52, 63, 62, 74, 59, 84],
        legB: [42, 63, 48, 76, 45, 86],
        armF: [54, 36, 58, 42, 57, 44],
        armB: [40, 36, 37, 43, 39, 45],
      };
    case "crouch":
      // Folded legs, whole upper body shifted down twelve.
      return {
        torsoDy: 12,
        legF: [52, 77, 64, 80, 62, 99],
        legB: [42, 77, 52, 82, 42, 99],
        armF: [54, 38, 60, 48, 57, 56],
        armB: [40, 38, 36, 49, 38, 58],
      };
    case "fall":
      // Dangle: legs straight down, toes pointed, arms out.
      return {
        torsoDy: 0,
        legF: [52, 65, 55, 85, 55, 100],
        legB: [42, 65, 39, 85, 37, 101],
        armF: [54, 38, 62, 44, 64, 50],
        armB: [40, 38, 34, 44, 32, 50],
      };
    default:
      throw new Error(`unknown frame ${name}`);
  }
}

/**
 * Downed figure: horizontal torso, dark visor, flung limbs. Chunky
 * like the live frames: EDGE torso with a MUTED top plate, MUTED
 * pauldron with the welded stripe, EDGE helmet, STEEL limbs.
 */
function deadFigure(g) {
  // Dropped rifle above the body.
  seg(g, 20, 80, 52, 72, 5, STEEL);
  seg(g, 20, 79, 52, 71, 1, TEXT);
  rect(g, 16, 77, 5, 7, PLATE);
  rect(g, 47, 68, 3, 4, GOLD);
  // Torso horizontal, MUTED top plate, PLATE shade underneath.
  rect(g, 18, 88, 36, 11, EDGE);
  rect(g, 18, 88, 36, 3, MUTED);
  rect(g, 18, 96, 36, 3, PLATE);
  dither(g, 34, 91, 12, 4, EDGE, STEEL);
  // Pauldron on top with the welded stripe (identifies the soldier).
  rect(g, 38, 81, 14, 8, MUTED);
  rect(g, 38, 81, 14, 2, TEXT);
  rect(g, 38, 84, 14, 3, ORANGE);
  rect(g, 38, 87, 14, 2, EDGE);
  // Head at the right: EDGE helmet, MUTED crown, visor powered OFF.
  rect(g, 55, 80, 16, 14, EDGE);
  rect(g, 55, 80, 16, 3, MUTED);
  rect(g, 60, 85, 9, 3, INK);
  rect(g, 57, 91, 10, 3, PLATE);
  rect(g, 52, 86, 4, 6, STEEL);
  // Jetpack riding on top of the torso.
  rect(g, 26, 79, 12, 7, STEEL);
  rect(g, 26, 79, 12, 2, MUTED);
  rect(g, 26, 82, 12, 3, ORANGE);
  rect(g, 30, 85, 6, 4, PLATE);
  // Legs extended left, STEEL boots at the far end.
  seg(g, 20, 91, 10, 89, 7, EDGE);
  seg(g, 18, 91, 10, 89, 3, STEEL);
  rect(g, 2, 87, 9, 6, STEEL);
  rect(g, 2, 91, 9, 2, PLATE);
  seg(g, 20, 96, 11, 95, 7, EDGE);
  seg(g, 18, 96, 11, 95, 3, STEEL);
  rect(g, 3, 93, 9, 6, STEEL);
  rect(g, 3, 97, 9, 2, PLATE);
  // Draped front arm, small red mark at the hip.
  seg(g, 48, 96, 58, 101, 5, EDGE);
  rect(g, 57, 100, 4, 4, PLATE);
  rect(g, 28, 93, 3, 2, RED);
}

function drawFrame(name) {
  let g = newGrid();
  if (name === "dead") {
    deadFigure(g);
  } else {
    const s = poseSpec(name);
    upperBody(g, s);
    backArm(g, s);
    backLeg(g, s);
    frontLeg(g, s);
    frontArm(g, s);
  }
  g = outline(g);
  return g;
}

/** Nearest-scale one logical grid to image px. */
function scaleUp(g) {
  const w = CELL_W * PITCH;
  const h = CELL_H * PITCH;
  const rgba = Buffer.alloc(w * h * 4, 0);
  for (let y = 0; y < CELL_H; y += 1) {
    for (let x = 0; x < CELL_W; x += 1) {
      const c = g[y * CELL_W + x];
      if (c === -1) {
        continue;
      }
      const [r, gg, b] = slicer.PALETTE_12[c];
      for (let j = 0; j < PITCH; j += 1) {
        for (let i = 0; i < PITCH; i += 1) {
          const o = ((y * PITCH + j) * w + x * PITCH + i) * 4;
          rgba[o] = r;
          rgba[o + 1] = gg;
          rgba[o + 2] = b;
          rgba[o + 3] = 255;
        }
      }
    }
  }
  return { w, h, rgba };
}

const ASCII = {
  [-1]: " ",
  [INK]: "#",
  [PLATE]: ".",
  [STEEL]: "+",
  [EDGE]: "=",
  [CYAN]: "C",
  [PALE]: "c",
  [ORANGE]: "O",
  [GOLD]: "G",
  [LIME]: "L",
  [RED]: "R",
  [TEXT]: "W",
  [MUTED]: "m",
};

function asciiPreview(g) {
  const lines = [];
  for (let y = 0; y < CELL_H; y += 2) {
    let line = "";
    for (let x = 0; x < CELL_W; x += 1) {
      const a = g[y * CELL_W + x];
      const b = y + 1 < CELL_H ? g[(y + 1) * CELL_W + x] : -1;
      line += a !== -1 ? ASCII[a] : b !== -1 ? ASCII[b].toLowerCase() : " ";
    }
    lines.push(line);
  }
  return lines.join("\n");
}

function main(argv) {
  let out = DEFAULT_OUT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--out" && argv[i + 1] !== undefined) {
      out = argv[i + 1];
      i += 1;
    }
  }
  const cells = FRAMES.map(drawFrame);
  // Signature stats: opaque count, per-colour census, pairwise
  // distinctness (the run cycle must read as 4 frames).
  for (let n = 0; n < cells.length; n += 1) {
    let opaque = 0;
    const census = new Array(12).fill(0);
    for (const v of cells[n]) {
      if (v !== -1) {
        opaque += 1;
        census[v] += 1;
      }
    }
    console.log(
      `gen-soldier: ${FRAMES[n]} opaque=${opaque} cyan=${census[CYAN]} orange=${census[ORANGE]} ink=${census[INK]}`,
    );
  }
  for (const [a, b] of [[2, 3], [3, 4], [4, 5], [5, 2], [0, 1], [6, 7]]) {
    let diff = 0;
    for (let i = 0; i < CELL_W * CELL_H; i += 1) {
      if (cells[a][i] !== cells[b][i]) {
        diff += 1;
      }
    }
    console.log(`gen-soldier: diff ${FRAMES[a]} vs ${FRAMES[b]} = ${diff}px`);
  }
  if (process.env.GEN_SOLDIER_PREVIEW === "1") {
    for (let n = 0; n < cells.length; n += 1) {
      console.log(`--- ${FRAMES[n]} ---`);
      console.log(asciiPreview(cells[n]));
    }
  }
  const sheetW = CELL_W * PITCH * cells.length;
  const sheetH = CELL_H * PITCH;
  const rgba = Buffer.alloc(sheetW * sheetH * 4, 0);
  // Flat #FF00FF ground (the chroma the slicer keys on).
  for (let i = 0; i < sheetW * sheetH; i += 1) {
    rgba[i * 4] = 255;
    rgba[i * 4 + 1] = 0;
    rgba[i * 4 + 2] = 255;
    rgba[i * 4 + 3] = 255;
  }
  cells.forEach((g, n) => {
    const up = scaleUp(g);
    const dx = n * up.w;
    for (let y = 0; y < up.h; y += 1) {
      up.rgba.copy(rgba, ((y * sheetW) + dx) * 4, y * up.w * 4, (y + 1) * up.w * 4);
    }
  });
  const png = slicer.encodePng8({ w: sheetW, h: sheetH, rgba });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, png);
  console.log(`gen-soldier: ${FRAMES.length} frames -> ${out} (${png.length} bytes)`);
}

if (require.main === module) {
  main(process.argv.slice(2));
}

module.exports = { FRAMES, CELL_W, CELL_H, PITCH, drawFrame };
