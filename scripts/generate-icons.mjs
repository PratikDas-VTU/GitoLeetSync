import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const iconsDir = resolve(__dirname, '../public/icons');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function blendPixel(rgba, size, x, y, r, g, b, alpha) {
  if (x < 0 || y < 0 || x >= size || y >= size || alpha <= 0) return;
  const idx = (y * size + x) * 4;
  const a = Math.min(1, Math.max(0, alpha));
  const inv = 1 - a;
  rgba[idx] = Math.round(rgba[idx] * inv + r * a);
  rgba[idx + 1] = Math.round(rgba[idx + 1] * inv + g * a);
  rgba[idx + 2] = Math.round(rgba[idx + 2] * inv + b * a);
  rgba[idx + 3] = Math.min(255, Math.round(rgba[idx + 3] * inv + 255 * a));
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const radius = size * 0.22;
  const margin = size * 0.04;
  const stroke = Math.max(1.2, size * 0.085);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const cx = x + 0.5;
      const cy = y + 0.5;

      // Rounded rect SDF
      const qx = Math.abs(cx - size / 2) - (size / 2 - margin - radius);
      const qy = Math.abs(cy - size / 2) - (size / 2 - margin - radius);
      const sdf = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;

      if (sdf < 0.8) {
        const alpha = Math.min(1, Math.max(0, 0.8 - sdf));
        // Subtle dark slate gradient (#0f172a -> #161b22)
        const t = cy / size;
        const bgR = Math.round(15 + t * 8);
        const bgG = Math.round(23 + t * 5);
        const bgB = Math.round(42 - t * 6);
        blendPixel(rgba, size, x, y, bgR, bgG, bgB, alpha);

        // Subtle border highlight
        if (sdf > -Math.max(1.0, size * 0.04)) {
          blendPixel(rgba, size, x, y, 48, 54, 61, alpha * 0.9);
        }
      }

      // Draw left code chevron "<" in LeetCode amber (#ffc01e)
      const d1 = distanceToSegment(cx, cy, size * 0.36, size * 0.30, size * 0.20, size * 0.50);
      const d2 = distanceToSegment(cx, cy, size * 0.20, size * 0.50, size * 0.36, size * 0.70);
      const leftDist = Math.min(d1, d2) - stroke * 0.52;
      if (leftDist < 0.7) {
        blendPixel(rgba, size, x, y, 255, 192, 30, Math.min(1, 0.7 - leftDist));
      }

      // Draw Git branch / sync right stem & branch in Emerald (#00b8a3)
      const stem = distanceToSegment(cx, cy, size * 0.54, size * 0.27, size * 0.54, size * 0.73);
      const branch = distanceToSegment(cx, cy, size * 0.54, size * 0.62, size * 0.76, size * 0.38);
      const emeraldDist = Math.min(stem, branch) - stroke * 0.52;
      if (emeraldDist < 0.7) {
        blendPixel(rgba, size, x, y, 0, 184, 163, Math.min(1, 0.7 - emeraldDist));
      }

      // Draw crisp circular nodes at Git branch tips
      const nodeRadius = stroke * 0.78;
      const nodes = [
        [size * 0.54, size * 0.27],
        [size * 0.54, size * 0.73],
        [size * 0.76, size * 0.38],
      ];
      for (const [nx, ny] of nodes) {
        const nd = Math.hypot(cx - nx, cy - ny) - nodeRadius;
        if (nd < 0.7) {
          blendPixel(rgba, size, x, y, 0, 212, 186, Math.min(1, 0.7 - nd));
        }
      }
    }
  }

  return encodePng(size, size, rgba);
}

mkdirSync(iconsDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  writeFileSync(resolve(iconsDir, `icon${size}.png`), renderIcon(size));
}
console.log('[GitoLeetSync] Generated icons in public/icons/');
