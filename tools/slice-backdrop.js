// Backdrop plate generator (issue #488): procedural five-layer plates per
// theme (sky, clouds, far, mid, foreground) committed as atlas frames
// with manifest entries. Zero dependencies (node:fs/path/zlib only, like
// build-atlas.js): emits deterministic PNG-8 plates under
// packages/client/assets/atlas/backdrop/ plus the per-family
// backdrop.json frame map, merging the fifteen keys into manifest.json.
// Vector painters in view/backdrop.ts carry the live depth read; these
// plates ship the layers as real atlas art under the 6 MB cap.
//
// Plates are 64x32: sky carries the quantised dither gradient (top stop
// over bottom stop with a 2px checkerboard dither row, no smooth ramp);
// clouds carry the bank fill with puff rows; far/mid carry the ridge
// fill with a stepped top edge; foreground carries the silhouette fill
// with canopy/stack teeth. Every plate uses at most 3 opaque colours so
// PNG-8 stays byte-small and deterministic (fixed filter-0 rows, single
// deflateSync pass).
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const ROOT = path.join(__dirname, "..");
const DEFAULT_ATLAS_DIR = path.join(ROOT, "packages", "client", "assets", "atlas");

const W = 64;
const H = 32;

/** Hex string to [r, g, b]. */
function hexRgb(hex) {
  const h = hex.replace("#", "");
  return [
    Number.parseInt(h.slice(0, 2), 16),
    Number.parseInt(h.slice(2, 4), 16),
    Number.parseInt(h.slice(4, 6), 16),
  ];
}

/** Per-theme layer fills (mirrors view/backdrop.ts palettes + sky grades). */
const THEMES = {
  kilima: {
    skyTop: "#5A6B7A",
    skyBottom: "#1A2028",
    clouds: "#3f4c58",
    far: "#323e4c",
    mid: "#1e262e",
    foreground: "#141b21",
  },
  dune: {
    skyTop: "#D98A2B",
    skyBottom: "#2A1A0A",
    clouds: "#7a5a3a",
    far: "#5a3a22",
    mid: "#3a2415",
    foreground: "#211408",
  },
  frostbite: {
    skyTop: "#3A7DD5",
    skyBottom: "#0A2540",
    clouds: "#33475e",
    far: "#2a3f5a",
    mid: "#16283c",
    foreground: "#0b1622",
  },
};

const LAYERS = ["sky", "clouds", "far", "mid", "foreground"];

/** CRC-32 (ISO 3309) over a buffer: PNG chunk checksum primitive. */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

/** Encode an {w, h, rgba} image as PNG-8 (transparent-first palette). */
function encodePng8(img) {
  if (!img || img.w <= 0 || img.h <= 0 || img.rgba.length !== img.w * img.h * 4) {
    throw new Error("slice-backdrop: image has unusable dimensions.");
  }
  let hasTransparent = false;
  const opaqueSet = new Set();
  for (let i = 0; i < img.w * img.h; i += 1) {
    if (img.rgba[i * 4 + 3] === 0) {
      hasTransparent = true;
    } else {
      opaqueSet.add((img.rgba[i * 4] << 16) | (img.rgba[i * 4 + 1] << 8) | img.rgba[i * 4 + 2]);
    }
  }
  const opaque = Array.from(opaqueSet).sort((a, b) => a - b);
  if (opaque.length > 12) {
    throw new Error(`slice-backdrop: image uses ${opaque.length} colours, expected <= 12.`);
  }
  const entries = [];
  const trns = [];
  const indexOf = new Map();
  if (hasTransparent) {
    entries.push([0, 0, 0]);
    trns.push(0);
    indexOf.set(-1, 0);
  }
  for (const c of opaque) {
    indexOf.set(c, entries.length);
    entries.push([(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff]);
    trns.push(255);
  }
  const indices = Buffer.alloc(img.w * img.h);
  for (let i = 0; i < img.w * img.h; i += 1) {
    if (img.rgba[i * 4 + 3] === 0) {
      indices[i] = indexOf.get(-1);
    } else {
      indices[i] = indexOf.get((img.rgba[i * 4] << 16) | (img.rgba[i * 4 + 1] << 8) | img.rgba[i * 4 + 2]);
    }
  }
  const rawRows = Buffer.alloc((img.w + 1) * img.h);
  for (let y = 0; y < img.h; y += 1) {
    rawRows[y * (img.w + 1)] = 0;
    indices.copy(rawRows, y * (img.w + 1) + 1, y * img.w, (y + 1) * img.w);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.w, 0);
  ihdr.writeUInt32BE(img.h, 4);
  ihdr[8] = 8;
  ihdr[9] = 3;
  ihdr[12] = 0;
  const plte = Buffer.from(entries.flat());
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("PLTE", plte),
    pngChunk("tRNS", Buffer.from(trns)),
    pngChunk("IDAT", zlib.deflateSync(rawRows)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Blank image filled with one hex. */
function blank(hex) {
  const [r, g, b] = hexRgb(hex);
  const rgba = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i += 1) {
    rgba[i * 4] = r;
    rgba[i * 4 + 1] = g;
    rgba[i * 4 + 2] = b;
    rgba[i * 4 + 3] = 255;
  }
  return { w: W, h: H, rgba };
}

/** Set one pixel. */
function setPx(img, x, y, hex) {
  if (x < 0 || y < 0 || x >= img.w || y >= img.h) {
    return;
  }
  const [r, g, b] = hexRgb(hex);
  const i = (y * img.w + x) * 4;
  img.rgba[i] = r;
  img.rgba[i + 1] = g;
  img.rgba[i + 2] = b;
  img.rgba[i + 3] = 255;
}

/** Build one plate image for a theme/layer. */
function plateImage(theme, layer) {
  const fills = THEMES[theme];
  if (layer === "sky") {
    // Quantised dither gradient: top stop over bottom stop with a 2px
    // checkerboard dither row at the mid line (no smooth ramp).
    const img = blank(fills.skyTop);
    for (let y = H / 2; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        setPx(img, x, y, fills.skyBottom);
      }
    }
    for (let x = 0; x < W; x += 1) {
      const upper = x % 2 === 0;
      setPx(img, x, H / 2 - 1, upper ? fills.skyTop : fills.skyBottom);
      setPx(img, x, H / 2, upper ? fills.skyBottom : fills.skyTop);
    }
    return img;
  }
  if (layer === "clouds") {
    // Bank fill with two puff rows (ellipses via stepped widths).
    const img = blank(fills.skyBottom);
    for (let y = 10; y < 22; y += 1) {
      for (let x = 6; x < 58; x += 1) {
        setPx(img, x, y, fills.clouds);
      }
    }
    for (let x = 12; x < 52; x += 1) {
      setPx(img, x, 8, fills.clouds);
      setPx(img, x, 9, fills.clouds);
      setPx(img, x, 22, fills.clouds);
    }
    for (let x = 0; x < W; x += 2) {
      setPx(img, x, 23, fills.clouds);
    }
    return img;
  }
  if (layer === "far") {
    // Ridge fill with a stepped ridgeline top edge.
    const img = blank(fills.skyBottom);
    for (let x = 0; x < W; x += 1) {
      const top = 10 + ((x * 7 + 3) % 9);
      for (let y = top; y < H; y += 1) {
        setPx(img, x, y, fills.far);
      }
    }
    return img;
  }
  if (layer === "mid") {
    // Treeline fill with teeth caps on every other column.
    const img = blank(fills.far);
    for (let x = 0; x < W; x += 1) {
      const top = 12 + ((x * 5 + 1) % 8);
      for (let y = top; y < H; y += 1) {
        setPx(img, x, y, fills.mid);
      }
      if (x % 2 === 0) {
        setPx(img, x, top - 1, fills.mid);
        setPx(img, x, top - 2, fills.mid);
      }
    }
    return img;
  }
  // Foreground: darkest silhouette fill with per-theme teeth.
  const img = blank(fills.mid);
  for (let x = 0; x < W; x += 1) {
    const top = 14 + ((x * 11 + 5) % 10);
    for (let y = top; y < H; y += 1) {
      setPx(img, x, y, fills.foreground);
    }
  }
  if (theme === "kilima") {
    for (let x = 8; x < W; x += 16) {
      for (let y = 6; y < 14; y += 1) {
        setPx(img, x, y, fills.foreground);
      }
      for (let dx = -4; dx <= 4; dx += 1) {
        setPx(img, x + dx, 5, fills.foreground);
      }
    }
  } else if (theme === "dune") {
    for (let x = 6; x < W; x += 16) {
      for (let y = 4; y < 16; y += 1) {
        setPx(img, x, y, fills.foreground);
        setPx(img, x + 1, y, fills.foreground);
      }
    }
  } else {
    for (let x = 6; x < W; x += 16) {
      for (let y = 4; y < 16; y += 1) {
        setPx(img, x, y, fills.foreground);
      }
      for (let dx = -3; dx <= 3; dx += 1) {
        setPx(img, x + dx, 8, fills.foreground);
      }
    }
  }
  return img;
}

/** Slice all fifteen backdrop plates into the atlas dir. */
function sliceBackdrop(atlasDir = DEFAULT_ATLAS_DIR) {
  fs.mkdirSync(path.join(atlasDir, "backdrop"), { recursive: true });
  const written = [];
  const manifestPath = path.join(atlasDir, "manifest.json");
  const atlasPath = path.join(atlasDir, "backdrop.json");
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch {
    manifest = {};
  }
  let atlas = { meta: { app: "scrapline", version: 1, family: "backdrop" }, frames: {} };
  try {
    const existing = JSON.parse(fs.readFileSync(atlasPath, "utf8"));
    if (existing && typeof existing === "object" && existing.frames) {
      atlas = existing;
    }
  } catch {
    // Fresh family file below.
  }
  for (const theme of Object.keys(THEMES)) {
    for (const layer of LAYERS) {
      const key = `backdrop.${theme}.${layer}`;
      const file = `backdrop/backdrop-${theme}-${layer}.png`;
      const buf = encodePng8(plateImage(theme, layer));
      fs.writeFileSync(path.join(atlasDir, file), buf);
      const entry = { file, atlas: "backdrop.json", w: W, h: H };
      manifest[key] = entry;
      atlas.frames[key] = { file, x: 0, y: 0, w: W, h: H };
      written.push({ key, file, w: W, h: H });
    }
  }
  written.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(atlasPath, `${JSON.stringify(atlas, null, 2)}\n`);
  return written;
}

if (require.main === module) {
  try {
    const dir = process.env.SLICE_BACKDROP_ATLAS_DIR || DEFAULT_ATLAS_DIR;
    const written = sliceBackdrop(dir);
    for (const w of written) {
      console.log(`slice-backdrop: ${w.key} -> ${w.file} (${w.w}x${w.h})`);
    }
  } catch (err) {
    console.error(err && err.message ? err.message : err);
    process.exitCode = 1;
  }
}

module.exports = { sliceBackdrop, THEMES, LAYERS, W, H };
