// Generates assets/icon.png (512x512) — runs on postinstall so the repo stays text-only.
// electron-builder derives .icns / .ico from this PNG at package time.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const out = path.join(__dirname, '..', 'assets', 'icon.png');
if (fs.existsSync(out)) process.exit(0);

const W = 512, H = 512;
const px = Buffer.alloc(W * H * 4);
const blue = [37, 99, 235, 255];
const white = [255, 255, 255, 255];
function set(x, y, c) { const i = (y * W + x) * 4; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = c[3]; }
const cx = 256, cy = 256, R = 230, r2 = R * R;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const dx = x - cx, dy = y - cy;
  if (dx * dx + dy * dy <= r2) set(x, y, blue);
}
const arm = 60, len = 150;
for (let y = cy - arm; y <= cy + arm; y++) for (let x = cx - len; x <= cx + len; x++) set(x, y, white);
for (let y = cy - len; y <= cy + len; y++) for (let x = cx - arm; x <= cx + arm; x++) set(x, y, white);

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  let crc = 0xffffffff; for (const b of body) crc = t[(crc ^ b) & 0xff] ^ (crc >>> 8);
  crc = (crc ^ 0xffffffff) >>> 0;
  const cb = Buffer.alloc(4); cb.writeUInt32BE(crc);
  return Buffer.concat([len, body, cb]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
const raw = Buffer.alloc(H * (W * 4 + 1));
for (let y = 0; y < H; y++) { raw[y * (W * 4 + 1)] = 0; px.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4); }
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))
]);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, png);
console.log('Generated', out);
