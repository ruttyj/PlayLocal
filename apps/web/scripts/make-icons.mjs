// Draws the PWA icons into public/icons as PNGs, with no image library: the icon is two cards
// on the ink background (the same picture as public/icons/icon.svg), rasterised here with 4x4
// supersampling and written with node:zlib. Run with `npm run icons -w @play/web` after changing
// the design; the PNGs are committed.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const OUT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/icons');
const SAMPLES_PER_AXIS = 4;

// --- Colours ------------------------------------------------------------

function hex(value) {
    return [parseInt(value.slice(1, 3), 16), parseInt(value.slice(3, 5), 16), parseInt(value.slice(5, 7), 16)];
}

const INK = hex('#070a12');
const TOP_LIGHT = hex('#1f2a4d');
const BACK_FACE = hex('#1d2640');
const ACCENT = hex('#8b7cff');
const PAPER = hex('#f7f2e7');
const COIN = hex('#e8b04b');

// --- Shapes (all in a 512-unit design space) ------------------------------

// Signed distance from a point to a rounded rectangle centred at the origin.
function roundedRectDistance(x, y, halfWidth, halfHeight, radius) {
    const qx = Math.abs(x) - halfWidth + radius;
    const qy = Math.abs(y) - halfHeight + radius;
    const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
    const inside = Math.min(Math.max(qx, qy), 0);
    return outside + inside - radius;
}

// The point in a card's own coordinates (centre at 0,0, unrotated).
function toCardSpace(x, y, card) {
    const dx = x - card.cx;
    const dy = y - card.cy;
    const cos = Math.cos(-card.angle);
    const sin = Math.sin(-card.angle);
    return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
}

const CARD_HALF_WIDTH = 92;
const CARD_HALF_HEIGHT = 129;
const CARD_RADIUS = 20;

const BACK_CARD = { cx: 206, cy: 272, angle: (-13 * Math.PI) / 180 };
const FRONT_CARD = { cx: 304, cy: 254, angle: (10 * Math.PI) / 180 };

function backCardColor(local) {
    const distance = roundedRectDistance(local.x, local.y, CARD_HALF_WIDTH, CARD_HALF_HEIGHT, CARD_RADIUS);
    if (distance > 0) {
        return null;
    }
    const isRing = distance > -20 && distance < -12;
    if (isRing) {
        return ACCENT;
    }
    if (Math.hypot(local.x, local.y) < 30) {
        return ACCENT;
    }
    return BACK_FACE;
}

function frontCardColor(local) {
    const distance = roundedRectDistance(local.x, local.y, CARD_HALF_WIDTH, CARD_HALF_HEIGHT, CARD_RADIUS);
    if (distance > 0) {
        return null;
    }
    const bandBottom = -CARD_HALF_HEIGHT + CARD_HALF_HEIGHT * 2 * 0.3;
    if (local.y < bandBottom) {
        if (Math.hypot(local.x + 50, local.y + 90) < 20) {
            return COIN;
        }
        return ACCENT;
    }
    if (Math.hypot(local.x, local.y - 40) < 36) {
        return ACCENT;
    }
    return PAPER;
}

/** The colour at a design-space point, or null outside the icon's rounded square (when masked). */
function sampleDesign(x, y, { rounded }) {
    if (rounded && roundedRectDistance(x - 256, y - 256, 256, 256, 112) > 0) {
        return null;
    }

    const front = frontCardColor(toCardSpace(x, y, FRONT_CARD));
    if (front) {
        return front;
    }
    const back = backCardColor(toCardSpace(x, y, BACK_CARD));
    if (back) {
        return back;
    }

    // A soft light from the top centre, as on every screen.
    const light = Math.max(0, 1 - Math.hypot(x - 256, y + 40) / 460);
    return INK.map((channel, index) => channel + (TOP_LIGHT[index] - channel) * light);
}

// --- Rasterising ----------------------------------------------------------

/**
 * RGBA pixels for a `size` square. `scale` shrinks the design about the centre (maskable icons
 * keep their picture inside the safe circle); `rounded` cuts the corners to transparent.
 */
function rasterise(size, { scale = 1, rounded }) {
    const pixels = Buffer.alloc(size * size * 4);
    const toDesign = 512 / size;
    const sampleCount = SAMPLES_PER_AXIS * SAMPLES_PER_AXIS;

    for (let py = 0; py < size; py += 1) {
        for (let px = 0; px < size; px += 1) {
            const total = [0, 0, 0, 0];
            for (let sy = 0; sy < SAMPLES_PER_AXIS; sy += 1) {
                for (let sx = 0; sx < SAMPLES_PER_AXIS; sx += 1) {
                    const x = (px + (sx + 0.5) / SAMPLES_PER_AXIS) * toDesign;
                    const y = (py + (sy + 0.5) / SAMPLES_PER_AXIS) * toDesign;
                    const designX = 256 + (x - 256) / scale;
                    const designY = 256 + (y - 256) / scale;
                    const color = sampleDesign(designX, designY, { rounded });
                    if (!color) {
                        continue;
                    }
                    total[0] += color[0];
                    total[1] += color[1];
                    total[2] += color[2];
                    total[3] += 255;
                }
            }

            const offset = (py * size + px) * 4;
            const covered = total[3] / 255;
            for (let channel = 0; channel < 3; channel += 1) {
                pixels[offset + channel] = covered === 0 ? 0 : Math.round(total[channel] / covered);
            }
            pixels[offset + 3] = Math.round(total[3] / sampleCount);
        }
    }
    return pixels;
}

// --- PNG encoding ---------------------------------------------------------

const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
        let c = n;
        for (let k = 0; k < 8; k += 1) {
            if (c & 1) {
                c = 0xedb88320 ^ (c >>> 1);
            } else {
                c >>>= 1;
            }
        }
        table[n] = c >>> 0;
    }
    return table;
})();

function crc32(buffer) {
    let crc = 0xffffffff;
    for (const byte of buffer) {
        crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(typeAndData));
    return Buffer.concat([length, typeAndData, crc]);
}

function encodePng(size, pixels) {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(size, 0);
    header.writeUInt32BE(size, 4);
    header[8] = 8; // bit depth
    header[9] = 6; // RGBA
    // Each row starts with filter type 0 (none).
    const rows = Buffer.alloc(size * (size * 4 + 1));
    for (let row = 0; row < size; row += 1) {
        pixels.copy(rows, row * (size * 4 + 1) + 1, row * size * 4, (row + 1) * size * 4);
    }
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', header),
        chunk('IDAT', zlib.deflateSync(rows, { level: 9 })),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

// --- Output ---------------------------------------------------------------

const ICONS = [
    { file: 'icon-192.png', size: 192, rounded: true },
    { file: 'icon-512.png', size: 512, rounded: true },
    { file: 'icon-maskable-512.png', size: 512, rounded: false, scale: 0.78 },
    { file: 'apple-touch-icon.png', size: 180, rounded: false, scale: 0.9 },
];

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const icon of ICONS) {
    const pixels = rasterise(icon.size, icon);
    fs.writeFileSync(path.join(OUT_DIR, icon.file), encodePng(icon.size, pixels));
    console.log(`Wrote ${icon.file}`);
}
