// Draws the app's logo, an M on a dark rounded square, and writes it as a Windows .ico with PNG pictures inside
// (src/renderer/brand/app-icon.ico) and as src/renderer/brand/logo.svg for the app's own pages. Both come from the shapes
// below; no font and no outside picture is used.
import { crc32, deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SIZES = [16, 24, 32, 48, 64, 128, 256];
const TILE = [27, 32, 38], LEG = [240, 242, 245], FOLD = [69, 227, 151];
/** The M (0–1): two legs, and the fold between them drawn over the legs; every line has round ends. */
const THICK = 0.125;
const LEGS = [[0.255, 0.3, 0.255, 0.72], [0.745, 0.3, 0.745, 0.72]];
const FOLDS = [[0.255, 0.3, 0.5, 0.575], [0.5, 0.575, 0.745, 0.3]];

/** Is this point (0–1) inside the rounded square? */
const inTile = (x, y) => {
  const m = 0.04, r = 0.2, dx = Math.max(m + r - x, x - (1 - m - r), 0), dy = Math.max(m + r - y, y - (1 - m - r), 0);
  return dx * dx + dy * dy <= r * r;
};

const onLine = (x, y, [ax, ay, bx, by]) => {
  const dx = bx - ax, dy = by - ay, t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy) <= THICK / 2;
};
const colourAt = (x, y) => (FOLDS.some((l) => onLine(x, y, l)) ? FOLD : LEGS.some((l) => onLine(x, y, l)) ? LEG : TILE);

function picture(size) {
  const row = size * 4 + 1, raw = Buffer.alloc(row * size), N = 8;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let tile = 0;
    const sum = [0, 0, 0];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const u = (x + (i + 0.5) / N) / size, v = (y + (j + 0.5) / N) / size;
      if (!inTile(u, v)) continue;
      tile++;
      const c = colourAt(u, v);
      for (let k = 0; k < 3; k++) sum[k] += c[k];
    }
    const at = y * row + 1 + x * 4;
    for (let c = 0; c < 3; c++) raw[at + c] = tile ? Math.round(sum[c] / tile) : TILE[c];
    raw[at + 3] = Math.round(tile / (N * N) * 255);
  }
  return raw;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]), out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function png(size) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4);
  head[8] = 8; head[9] = 6; // 8 bits, RGBA
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head),
    chunk('IDAT', deflateSync(picture(size), { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const pngs = SIZES.map(png), head = Buffer.alloc(6 + 16 * SIZES.length);
head.writeUInt16LE(1, 2); head.writeUInt16LE(SIZES.length, 4);
let at = head.length;
SIZES.forEach((s, i) => {
  const e = 6 + i * 16;
  head[e] = s % 256; head[e + 1] = s % 256;
  head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
  head.writeUInt32LE(pngs[i].length, e + 8); head.writeUInt32LE(at, e + 12);
  at += pngs[i].length;
});
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'renderer', 'brand', 'app-icon.ico');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.concat([head, ...pngs]));
const rgb = (c) => `#${c.map((n) => n.toString(16).padStart(2, '0')).join('')}`, n = (v) => +(v * 256).toFixed(2);
const lines = (list, c) => `<path d="${list.map(([ax, ay, bx, by]) => `M${n(ax)} ${n(ay)}L${n(bx)} ${n(by)}`).join('')}" stroke="${rgb(c)}"/>`;
writeFileSync(join(dirname(out), 'logo.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect x="${n(0.04)}" y="${n(0.04)}" width="${n(0.92)}" height="${n(0.92)}" rx="${n(0.2)}" fill="${rgb(TILE)}"/><g fill="none" stroke-width="${n(THICK)}" stroke-linecap="round">${lines(LEGS, LEG)}${lines(FOLDS, FOLD)}</g></svg>\n`);
if (process.argv[2]) writeFileSync(process.argv[2], pngs.at(-1));
console.log(`make-icon: app-icon.ico (${SIZES.join(', ')} px) and logo.svg made.`);
