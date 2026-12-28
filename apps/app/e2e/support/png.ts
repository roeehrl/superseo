/** Pure-Node PNG codec, box-filter downsampler, and block-averaged diff helper (no external deps). */
import { deflateSync, inflateSync } from 'node:zlib';

export interface RawImage {
  readonly width: number;
  readonly height: number;
  /** Packed RGB bytes, 3 bytes per pixel (row-major). */
  readonly rgb: Uint8Array;
}

export interface CompareResult {
  readonly ok: boolean;
  readonly maxBlockDiff: number;
  readonly meanBlockDiff: number;
  readonly reason: string;
}

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    const byte = buf[i] ?? 0;
    c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Uint8Array): Buffer {
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, 4, 'ascii');
  Buffer.from(data).copy(chunk, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  chunk.writeUInt32BE(crc, 8 + data.length);
  return chunk;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** Decodes an 8-bit RGB or RGBA (non-interlaced) PNG buffer into packed RGB bytes. */
export function decodePng(buffer: Uint8Array): RawImage {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error('Invalid PNG signature');
  }
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatParts: Buffer[] = [];
  let offset = 8;
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buf.length) throw new Error(`Truncated PNG chunk: ${type}`);
    if (type === 'IHDR') {
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8] ?? 0;
      colorType = buf[dataStart + 9] ?? 0;
      interlace = buf[dataStart + 12] ?? 0;
    } else if (type === 'IDAT') {
      idatParts.push(buf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }
  if (width <= 0 || height <= 0) throw new Error('PNG missing valid IHDR');
  if (bitDepth !== 8) throw new Error(`Unsupported PNG bit depth: ${bitDepth}`);
  if (interlace !== 0) throw new Error('Interlaced PNGs are not supported');
  const channels = colorType === 2 ? 3 : colorType === 6 ? 4 : 0;
  if (channels === 0) throw new Error(`Unsupported PNG color type: ${colorType}`);

  const raw = inflateSync(Buffer.concat(idatParts));
  const stride = width * channels;
  if (raw.length < height * (stride + 1)) throw new Error('PNG IDAT payload shorter than expected');

  const pixels = new Uint8Array(height * stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)] ?? 0;
    const srcStart = y * (stride + 1) + 1;
    const dstStart = y * stride;
    const prevStart = (y - 1) * stride;
    for (let x = 0; x < stride; x += 1) {
      const value = raw[srcStart + x] ?? 0;
      const a = x >= channels ? (pixels[dstStart + x - channels] ?? 0) : 0;
      const b = y > 0 ? (pixels[prevStart + x] ?? 0) : 0;
      const c = y > 0 && x >= channels ? (pixels[prevStart + x - channels] ?? 0) : 0;
      let recon = value;
      if (filter === 1) recon = value + a;
      else if (filter === 2) recon = value + b;
      else if (filter === 3) recon = value + ((a + b) >> 1);
      else if (filter === 4) recon = value + paeth(a, b, c);
      pixels[dstStart + x] = recon & 0xff;
    }
  }

  if (channels === 3) return { width, height, rgb: pixels };
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; i < width * height; i += 1, j += 4) {
    const r = pixels[j] ?? 0;
    const g = pixels[j + 1] ?? 0;
    const b = pixels[j + 2] ?? 0;
    const a = (pixels[j + 3] ?? 255) / 255;
    rgb[i * 3] = Math.round(r * a + 255 * (1 - a));
    rgb[i * 3 + 1] = Math.round(g * a + 255 * (1 - a));
    rgb[i * 3 + 2] = Math.round(b * a + 255 * (1 - a));
  }
  return { width, height, rgb };
}

/** Encodes packed RGB bytes as an 8-bit non-interlaced PNG buffer. */
export function encodePng(image: RawImage): Buffer {
  const { width, height, rgb } = image;
  if (rgb.length !== width * height * 3) {
    throw new Error(`RGB length ${rgb.length} does not match ${width}x${height}x3`);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 3;
  const filtered = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    const dst = y * (stride + 1);
    filtered[dst] = 0; // filter None
    Buffer.from(rgb.subarray(y * stride, (y + 1) * stride)).copy(filtered, dst + 1);
  }
  const compressed = deflateSync(filtered, { level: 9 });
  return Buffer.concat([
    PNG_SIG,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Downsamples an RGB image by an integer box-filter factor (flooring output dimensions). */
export function downsample(image: RawImage, factor: number): RawImage {
  if (!Number.isInteger(factor) || factor < 1) throw new Error(`Invalid downsample factor: ${factor}`);
  if (factor === 1) return image;
  const outWidth = Math.floor(image.width / factor);
  const outHeight = Math.floor(image.height / factor);
  const out = new Uint8Array(outWidth * outHeight * 3);
  const area = factor * factor;
  for (let oy = 0; oy < outHeight; oy += 1) {
    for (let ox = 0; ox < outWidth; ox += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let dy = 0; dy < factor; dy += 1) {
        const sy = oy * factor + dy;
        for (let dx = 0; dx < factor; dx += 1) {
          const idx = (sy * image.width + (ox * factor + dx)) * 3;
          r += image.rgb[idx] ?? 0;
          g += image.rgb[idx + 1] ?? 0;
          b += image.rgb[idx + 2] ?? 0;
        }
      }
      const oidx = (oy * outWidth + ox) * 3;
      out[oidx] = Math.round(r / area);
      out[oidx + 1] = Math.round(g / area);
      out[oidx + 2] = Math.round(b / area);
    }
  }
  return { width: outWidth, height: outHeight, rgb: out };
}

/** Counts whether the image has more than one distinct RGB color (catches blank captures). */
export function hasMultipleColors(image: RawImage): boolean {
  if (image.rgb.length < 6) return false;
  const r0 = image.rgb[0] ?? 0;
  const g0 = image.rgb[1] ?? 0;
  const b0 = image.rgb[2] ?? 0;
  for (let i = 3; i < image.rgb.length; i += 3) {
    if ((image.rgb[i] ?? 0) !== r0 || (image.rgb[i + 1] ?? 0) !== g0 || (image.rgb[i + 2] ?? 0) !== b0) {
      return true;
    }
  }
  return false;
}

/**
 * Compares two RGB images via 8x8 block-averaged channel differences.
 * Tolerates minor font-rasterization differences (CoreText vs FreeType) while failing on
 * missing sections, shifted layouts, or color/state regressions.
 */
export function comparePngs(
  expected: RawImage,
  actual: RawImage,
  options: {
    readonly blockSize?: number;
    readonly maxBlockTolerance?: number;
    readonly meanBlockTolerance?: number;
  } = {},
): CompareResult {
  const { blockSize = 8, maxBlockTolerance = 32, meanBlockTolerance = 5 } = options;
  if (expected.width !== actual.width || expected.height !== actual.height) {
    return {
      ok: false,
      maxBlockDiff: 255,
      meanBlockDiff: 255,
      reason: `dimension mismatch: expected ${expected.width}x${expected.height}, got ${actual.width}x${actual.height}`,
    };
  }
  let maxBlockDiff = 0;
  let totalDiff = 0;
  let blocks = 0;
  for (let by = 0; by < expected.height; by += blockSize) {
    const bh = Math.min(blockSize, expected.height - by);
    for (let bx = 0; bx < expected.width; bx += blockSize) {
      const bw = Math.min(blockSize, expected.width - bx);
      const count = bw * bh;
      let er = 0;
      let eg = 0;
      let eb = 0;
      let ar = 0;
      let ag = 0;
      let ab = 0;
      for (let dy = 0; dy < bh; dy += 1) {
        const y = by + dy;
        for (let dx = 0; dx < bw; dx += 1) {
          const idx = (y * expected.width + (bx + dx)) * 3;
          er += expected.rgb[idx] ?? 0;
          eg += expected.rgb[idx + 1] ?? 0;
          eb += expected.rgb[idx + 2] ?? 0;
          ar += actual.rgb[idx] ?? 0;
          ag += actual.rgb[idx + 1] ?? 0;
          ab += actual.rgb[idx + 2] ?? 0;
        }
      }
      const dr = Math.abs(er - ar) / count;
      const dg = Math.abs(eg - ag) / count;
      const db = Math.abs(eb - ab) / count;
      const diff = (dr + dg + db) / 3;
      if (diff > maxBlockDiff) maxBlockDiff = diff;
      totalDiff += diff;
      blocks += 1;
    }
  }
  const meanBlockDiff = blocks === 0 ? 0 : totalDiff / blocks;
  if (maxBlockDiff > maxBlockTolerance || meanBlockDiff > meanBlockTolerance) {
    return {
      ok: false,
      maxBlockDiff,
      meanBlockDiff,
      reason: `block diff exceeded (max ${maxBlockDiff.toFixed(2)} > ${maxBlockTolerance} or mean ${meanBlockDiff.toFixed(2)} > ${meanBlockTolerance})`,
    };
  }
  return { ok: true, maxBlockDiff, meanBlockDiff, reason: 'ok' };
}
