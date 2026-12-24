const zlib = require("zlib");

// Compact 5x7 bitmap font for digits 0-9 (high readability, zero native deps)
const DIGIT_FONT = {
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "10000", "11110", "00001", "00001", "11110"],
  "6": ["01110", "10000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
};

const INK_PALETTE = [
  [18, 42, 92],
  [22, 74, 88],
  [76, 28, 92],
  [112, 30, 44],
  [24, 58, 118],
];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function randInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function clampByte(n) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function generateCaptchaPng(code) {
  const text = String(code || "").replace(/\D/g, "").slice(0, 8) || "12345";
  const width = 260;
  const height = 96;
  const stride = width * 3;
  const pixels = Buffer.alloc(stride * height);

  // Subtle light gradient background with soft diagonal bands
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const band = ((x + y) % 24 < 2) ? -10 : 0;
      const r = clampByte(236 + (x / width) * 12 - (y / height) * 14 + band);
      const g = clampByte(241 + (y / height) * 8 - (x / width) * 8 + band);
      const b = clampByte(250 - (y / height) * 12 + band);
      const idx = y * stride + x * 3;
      pixels[idx] = r;
      pixels[idx + 1] = g;
      pixels[idx + 2] = b;
    }
  }

  const setPixel = (x, y, r, g, b, alpha = 1) => {
    const px = Math.round(x);
    const py = Math.round(y);
    if (px < 0 || py < 0 || px >= width || py >= height) return;
    const idx = py * stride + px * 3;
    if (alpha >= 1) {
      pixels[idx] = r;
      pixels[idx + 1] = g;
      pixels[idx + 2] = b;
    } else {
      pixels[idx] = clampByte(pixels[idx] * (1 - alpha) + r * alpha);
      pixels[idx + 1] = clampByte(pixels[idx + 1] * (1 - alpha) + g * alpha);
      pixels[idx + 2] = clampByte(pixels[idx + 2] * (1 - alpha) + b * alpha);
    }
  };

  // Faint background noise specks
  for (let i = 0; i < 220; i++) {
    const nx = randInt(0, width - 1);
    const ny = randInt(0, height - 1);
    const shade = randInt(155, 210);
    setPixel(nx, ny, shade, shade + 4, Math.min(255, shade + 16), 0.75);
  }

  // Faint wave lines behind text
  for (let w = 0; w < 2; w++) {
    const baseY = randInt(22, height - 22);
    const amp = randInt(6, 12);
    const freq = 0.03 + Math.random() * 0.025;
    const phase = Math.random() * Math.PI * 2;
    const color = INK_PALETTE[randInt(0, INK_PALETTE.length - 1)];
    for (let x = 0; x < width; x++) {
      const y = baseY + Math.sin(x * freq + phase) * amp;
      setPixel(x, y, color[0], color[1], color[2], 0.28);
      setPixel(x, y + 1, color[0], color[1], color[2], 0.18);
    }
  }

  // Draw crisp jittered digits
  const scale = 6;
  const charWidth = 5 * scale;
  const charHeight = 7 * scale;
  const spacing = Math.floor((width - 36 - text.length * charWidth) / Math.max(1, text.length - 1));
  let startX = 18;

  for (let i = 0; i < text.length; i++) {
    const glyph = DIGIT_FONT[text[i]] || DIGIT_FONT["0"];
    const ink = INK_PALETTE[randInt(0, INK_PALETTE.length - 1)];
    const offsetY = Math.floor((height - charHeight) / 2) + randInt(-10, 10);
    const shear = (Math.random() - 0.5) * 0.24;
    const jitterX = randInt(-3, 3);

    for (let row = 0; row < glyph.length; row++) {
      for (let col = 0; col < glyph[row].length; col++) {
        if (glyph[row][col] !== "1") continue;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const localY = row * scale + sy - charHeight / 2;
            const px = startX + jitterX + col * scale + sx + localY * shear;
            const py = offsetY + row * scale + sy;
            setPixel(px, py, ink[0], ink[1], ink[2], 0.96);
          }
        }
      }
    }

    startX += charWidth + Math.max(6, spacing);
  }

  // One light foreground curve line across the digits
  {
    const baseY = randInt(28, height - 28);
    const amp = randInt(8, 15);
    const freq = 0.032 + Math.random() * 0.02;
    const phase = Math.random() * Math.PI * 2;
    const color = INK_PALETTE[randInt(0, INK_PALETTE.length - 1)];
    for (let x = 0; x < width; x++) {
      const y = baseY + Math.sin(x * freq + phase) * amp;
      setPixel(x, y, color[0], color[1], color[2], 0.42);
      setPixel(x, y + 1, color[0], color[1], color[2], 0.25);
    }
  }

  // Subtle border frame
  for (let x = 0; x < width; x++) {
    setPixel(x, 0, 180, 196, 222, 1);
    setPixel(x, height - 1, 180, 196, 222, 1);
  }
  for (let y = 0; y < height; y++) {
    setPixel(0, y, 180, 196, 222, 1);
    setPixel(width - 1, y, 180, 196, 222, 1);
  }

  // Encode raw scanlines with filter byte 0 per row
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB color
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = zlib.deflateSync(raw, { level: 6 });

  return Buffer.concat([
    signature,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", compressed),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

module.exports = {
  generateCaptchaPng,
};
