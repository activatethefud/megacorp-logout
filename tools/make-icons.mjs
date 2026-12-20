// Generates the PNG icons with zero dependencies (zlib + hand-rolled PNG encoder).
// Run: node tools/make-icons.mjs
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crcBuf]);
}

function png(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter: none
    for (let x = 0; x < width; x += 1) {
      const src = (y * width + x) * 4;
      const dst = rowStart + 1 + x * 4;
      raw[dst] = rgba[src];
      raw[dst + 1] = rgba[src + 1];
      raw[dst + 2] = rgba[src + 2];
      raw[dst + 3] = rgba[src + 3];
    }
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function render(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const bg = [15, 23, 42]; // slate-900
  const shield = [248, 250, 252]; // slate-50
  const amber = [245, 158, 11]; // amber-500
  const radius = 0.2 * size;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      // rounded rectangle mask
      const dx = Math.max(radius - px, 0, px - (size - radius));
      const dy = Math.max(radius - py, 0, py - (size - radius));
      const insideBg = dx * dx + dy * dy <= radius * radius;
      if (!insideBg) {
        rgba.set([0, 0, 0, 0], (y * size + x) * 4);
        continue;
      }
      let color = bg;

      // shield shape in normalized coordinates
      const u = px / size;
      const v = py / size;
      let shieldHalf = 0;
      if (v >= 0.17 && v <= 0.45) {
        shieldHalf = 0.29;
      } else if (v > 0.45 && v <= 0.83) {
        const t = (v - 0.45) / (0.83 - 0.45);
        shieldHalf = 0.29 * (1 - t);
      }
      // round the top corners of the shield a bit
      let insideShield = false;
      if (shieldHalf > 0) {
        const cx = u - 0.5;
        const topRound = v < 0.24 ? 0.06 : 0;
        const cornerLimit = shieldHalf - topRound;
        if (Math.abs(cx) <= cornerLimit) {
          insideShield = true;
        } else if (topRound > 0) {
          const ex = Math.abs(cx) - cornerLimit;
          const ey = 0.24 - v;
          if (ex * ex + ey * ey <= topRound * topRound) insideShield = true;
        }
      }
      if (insideShield) {
        color = shield;
        // amber horizontal "sign-out" gate bar on the lower-middle of the shield
        if (v >= 0.5 && v <= 0.6 && Math.abs(u - 0.5) <= 0.13) {
          color = amber;
        }
      }

      const offset = (y * size + x) * 4;
      rgba[offset] = Math.round(color[0]);
      rgba[offset + 1] = Math.round(color[1]);
      rgba[offset + 2] = Math.round(color[2]);
      rgba[offset + 3] = 255;
    }
  }
  return rgba;
}

const outDir = resolve(root, "icons");
mkdirSync(outDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const buf = png(size, size, render(size));
  writeFileSync(resolve(outDir, `icon-${size}.png`), buf);
}
console.log("icons written to", outDir);
