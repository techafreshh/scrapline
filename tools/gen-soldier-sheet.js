// ME-08 soldier sprite-sheet generator (issue #461).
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
 * stripe, exosuit torso, compact jetpack with intake stripe, slung
 * rifle. Everything rides torsoDy (bob / crouch shift).
 */
function upperBody(g, s) {
  const D = s.torsoDy;
  // Jetpack (behind the torso, left side): dark body, twin steel
  // tanks, orange intake stripe, lime status lamp, twin nozzles.
  rect(g, 25, 37 + D, 12, 26, PLATE);
  rect(g, 25, 37 + D, 12, 2, STEEL);
  rect(g, 27, 39 + D, 3, 20, STEEL);
  rect(g, 32, 39 + D, 3, 20, STEEL);
  rect(g, 27, 39 + D, 1, 20, EDGE);
  rect(g, 25, 44 + D, 12, 2, ORANGE);
  set(g, 35, 39 + D, LIME);
  set(g, 35, 40 + D, LIME);
  rect(g, 27, 63 + D, 3, 5, INK);
  rect(g, 32, 63 + D, 3, 5, INK);
  rect(g, 37, 42 + D, 3, 2, MUTED);
  rect(g, 37, 54 + D, 3, 2, MUTED);
  // Torso: steel plate, dark left shade, dithered lower band, pale
  // chest lamp, dark belt with gold buckle.
  rect(g, 40, 32 + D, 16, 28, STEEL);
  rect(g, 40, 32 + D, 3, 28, PLATE);
  rect(g, 41, 32 + D, 14, 2, EDGE);
  dither(g, 43, 52 + D, 11, 8, STEEL, PLATE);
  set(g, 53, 36 + D, LIME);
  set(g, 53, 37 + D, LIME);
  rect(g, 39, 60 + D, 17, 5, INK);
  set(g, 47, 61 + D, GOLD);
  set(g, 48, 61 + D, GOLD);
  // Pauldron (front shoulder): steel dome, pale top edge, welded
  // orange stripe, gold rivet.
  rect(g, 48, 31 + D, 13, 10, STEEL);
  rect(g, 48, 31 + D, 13, 2, EDGE);
  rect(g, 48, 36 + D, 13, 2, ORANGE);
  set(g, 50, 33 + D, GOLD);
  set(g, 51, 33 + D, GOLD);
  // Helmet: steel dome, pale crown, dark jaw, cyan visor slit with a
  // pale glint at the front edge.
  rect(g, 41, 9 + D, 19, 13, STEEL);
  rect(g, 43, 9 + D, 12, 2, EDGE);
  rect(g, 41, 20 + D, 5, 2, PLATE);
  rect(g, 46, 22 + D, 10, 4, STEEL);
  rect(g, 46, 22 + D, 10, 1, PLATE);
  rect(g, 50, 18 + D, 9, 2, CYAN);
  set(g, 57, 18 + D, PALE);
  set(g, 58, 18 + D, PALE);
  rect(g, 47, 26 + D, 5, 6, PLATE);
  // Slung rifle, diagonal across the chest: dark barrel, pale top
  // edge, gold front sight, plate stock, dark grip.
  seg(g, 33, 58 + D, 59, 36 + D, 3, INK);
  seg(g, 33, 57 + D, 59, 35 + D, 1, TEXT);
  rect(g, 30, 56 + D, 5, 6, PLATE);
  rect(g, 30, 56 + D, 5, 1, STEEL);
  rect(g, 52, 44 + D, 3, 6, INK);
  rect(g, 45, 49 + D, 3, 5, STEEL);
  set(g, 59, 34 + D, GOLD);
  set(g, 59, 35 + D, GOLD);
  seg(g, 48, 34 + D, 40, 62 + D, 2, MUTED);
}

/** Back arm (behind torso): muted sleeve, dark glove. */
function backArm(g, s) {
  const D = s.torsoDy;
  const [sx, sy, ex, ey, hx, hy] = s.armB;
  seg(g, sx, sy + D, ex, ey + D, 3, MUTED);
  seg(g, ex, ey + D, hx, hy + D, 3, MUTED);
  disc(g, ex, ey + D, 2, MUTED);
  rect(g, hx - 1, hy + D - 1, 3, 3, INK);
}

/** Back leg: plate trouser, steel knee, dark boot with pale shin cut. */
function backLeg(g, s) {
  const [hx, hy, kx, ky, ax, ay] = s.legB;
  seg(g, hx, hy, kx, ky, 5, PLATE);
  disc(g, kx, ky, 3, STEEL);
  seg(g, kx, ky, ax, ay, 4, PLATE);
  seg(g, kx, ky, ax, ay - 3, 1, EDGE);
  rect(g, ax - 4, ay, 9, 5, INK);
  rect(g, ax - 4, ay, 9, 1, STEEL);
}

/** Front leg: same kit, drawn over the torso hem. */
function frontLeg(g, s) {
  const [hx, hy, kx, ky, ax, ay] = s.legF;
  seg(g, hx, hy, kx, ky, 5, PLATE);
  disc(g, kx, ky, 3, STEEL);
  seg(g, kx, ky, ax, ay, 4, PLATE);
  seg(g, kx, ky, ax, ay - 3, 1, EDGE);
  rect(g, ax - 4, ay, 9, 5, INK);
  rect(g, ax - 4, ay, 9, 1, STEEL);
}

/** Front arm over the rifle (hand rests at the grip). */
function frontArm(g, s) {
  const D = s.torsoDy;
  const [sx, sy, ex, ey, hx, hy] = s.armF;
  seg(g, sx, sy + D, ex, ey + D, 3, MUTED);
  seg(g, ex, ey + D, hx, hy + D, 3, MUTED);
  disc(g, ex, ey + D, 2, MUTED);
  rect(g, hx - 1, hy + D - 1, 3, 3, INK);
}

// Standing arm/leg defaults (idle-a). Hips: front (50,65), back (44,65).
function standingLegs(dyF, dyB) {
  return {
    legF: [50, 65, 52, 82, 52, 97 + (dyF || 0)],
    legB: [44, 65, 43, 82, 42, 97 + (dyB || 0)],
  };
}

function standingArms() {
  return {
    armF: [52, 36, 59, 45, 55, 53],
    armB: [43, 38, 39, 48, 41, 57],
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
        ...standingLegs(-2, 0),
        armF: [52, 36, 59, 44, 56, 52],
        armB: [43, 38, 39, 48, 41, 57],
      };
    case "run-0":
      // Contact, front leg forward-down, back leg toe-off behind.
      return {
        torsoDy: 0,
        legF: [50, 65, 60, 80, 62, 93],
        legB: [44, 65, 38, 80, 33, 89],
        armF: [52, 36, 56, 45, 50, 50],
        armB: [43, 38, 44, 47, 47, 53],
      };
    case "run-1":
      // Mid-stance: front plant bent, back knee driving through.
      return {
        torsoDy: 1,
        legF: [50, 66, 53, 84, 52, 100],
        legB: [44, 66, 48, 80, 52, 88],
        armF: [52, 37, 55, 46, 52, 52],
        armB: [43, 39, 42, 48, 44, 54],
      };
    case "run-2":
      // Opposite contact: back leg forward-down, front leg toe-off.
      return {
        torsoDy: 0,
        legF: [50, 65, 44, 80, 40, 90],
        legB: [44, 65, 54, 80, 58, 93],
        armF: [52, 36, 58, 45, 56, 51],
        armB: [43, 38, 40, 47, 38, 53],
      };
    case "run-3":
      // Swing-through: front knee high, back leg planted, torso up.
      return {
        torsoDy: -1,
        legF: [50, 64, 60, 74, 58, 86],
        legB: [44, 64, 45, 82, 44, 99],
        armF: [52, 35, 57, 44, 53, 50],
        armB: [43, 37, 43, 46, 46, 52],
      };
    case "jet-a":
      // Tuck: both knees up, hands on the pack straps.
      return {
        torsoDy: -1,
        legF: [50, 64, 58, 76, 56, 88],
        legB: [44, 64, 48, 78, 46, 90],
        armF: [52, 35, 57, 42, 56, 44],
        armB: [43, 37, 40, 44, 42, 46],
      };
    case "jet-b":
      // Deeper tuck: heels higher, knees forward.
      return {
        torsoDy: -2,
        legF: [50, 63, 60, 74, 57, 84],
        legB: [44, 63, 50, 76, 47, 86],
        armF: [52, 34, 57, 41, 56, 43],
        armB: [43, 36, 40, 43, 42, 45],
      };
    case "crouch":
      // Folded legs, whole upper body shifted down twelve.
      return {
        torsoDy: 12,
        legF: [50, 77, 62, 80, 60, 99],
        legB: [44, 77, 52, 82, 44, 99],
        armF: [52, 48, 59, 56, 55, 63],
        armB: [43, 50, 39, 59, 41, 67],
      };
    case "fall":
      // Dangle: legs straight down, toes pointed, arms out.
      return {
        torsoDy: 0,
        legF: [50, 65, 53, 85, 53, 100],
        legB: [44, 65, 41, 85, 40, 101],
        armF: [52, 36, 60, 42, 62, 48],
        armB: [43, 38, 37, 44, 35, 50],
      };
    default:
      throw new Error(`unknown frame ${name}`);
  }
}

/** Downed figure: horizontal torso, dark visor, flung limbs. */
function deadFigure(g) {
  // Dropped rifle above the body.
  seg(g, 24, 80, 50, 74, 3, INK);
  seg(g, 24, 79, 50, 73, 1, TEXT);
  rect(g, 20, 78, 5, 6, PLATE);
  set(g, 50, 72, GOLD);
  set(g, 50, 73, GOLD);
  // Torso horizontal, shade band underneath.
  rect(g, 20, 88, 32, 10, STEEL);
  rect(g, 20, 95, 32, 3, PLATE);
  rect(g, 21, 88, 30, 2, EDGE);
  set(g, 30, 90, LIME);
  set(g, 30, 91, LIME);
  dither(g, 36, 92, 12, 4, STEEL, PLATE);
  // Pauldron on top with the welded stripe (identifies the soldier).
  rect(g, 40, 82, 12, 7, STEEL);
  rect(g, 40, 82, 12, 1, EDGE);
  rect(g, 40, 85, 12, 2, ORANGE);
  // Head at the right: helmet dome, visor powered OFF (dark).
  rect(g, 53, 81, 15, 13, STEEL);
  rect(g, 54, 81, 11, 2, EDGE);
  rect(g, 58, 86, 8, 2, INK);
  rect(g, 55, 91, 9, 3, PLATE);
  // Jetpack riding on top of the torso.
  rect(g, 28, 80, 10, 6, PLATE);
  rect(g, 28, 80, 10, 1, STEEL);
  rect(g, 28, 82, 10, 2, ORANGE);
  rect(g, 29, 86, 3, 4, INK);
  // Legs extended left, boots at the far end.
  seg(g, 22, 92, 10, 90, 5, MUTED);
  rect(g, 3, 88, 7, 5, INK);
  seg(g, 22, 96, 11, 96, 5, PLATE);
  rect(g, 4, 94, 7, 5, INK);
  // Draped front arm, small red mark at the hip.
  seg(g, 48, 94, 56, 100, 3, MUTED);
  rect(g, 55, 99, 3, 3, INK);
  rect(g, 30, 93, 3, 2, RED);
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
