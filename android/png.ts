import { inflateSync } from 'node:zlib';

/**
 * Reads the emulator's screenshots (8-bit RGB or RGBA PNG, as Android's
 * screencap writes them) into pixels, for the checks that judge a picture:
 * A49 (is the screenshot black, is the recent-apps card blank) and H41 (are
 * the scan button's corners back as they were). The pictures are read in
 * memory and never kept.
 */
export interface Pixels {
  width: number;
  height: number;
  /** RGBA, four bytes a pixel, row by row. */
  data: Uint8Array;
}

export function decodePng(png: Buffer): Pixels {
  if (png.readUInt32BE(0) !== 0x89504e47) throw new Error('Not a PNG.');
  let width = 0, height = 0, colorType = 0, bitDepth = 0;
  const idat: Buffer[] = [];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      bitDepth = body[8]!;
      colorType = body[9]!;
      if (body[12] !== 0) throw new Error('Interlaced PNGs are not read.');
    } else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    at += 12 + length;
  }
  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) throw new Error(`PNG colour type ${colorType}/${bitDepth} is not read.`);
  const channels = colorType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = new Uint8Array(width * height * 4);
  const prev = new Uint8Array(stride);
  const row = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? row[i - channels]! : 0;
      const b = prev[i]!;
      const c = i >= channels ? prev[i - channels]! : 0;
      const x = line[i]!;
      let v: number;
      switch (filter) {
        case 0: v = x; break;
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default: throw new Error(`PNG filter ${filter} is not read.`);
      }
      row[i] = v & 0xff;
    }
    for (let px = 0; px < width; px++) {
      const o = (y * width + px) * 4;
      out[o] = row[px * channels]!;
      out[o + 1] = row[px * channels + 1]!;
      out[o + 2] = row[px * channels + 2]!;
      out[o + 3] = channels === 4 ? row[px * channels + 3]! : 255;
    }
    prev.set(row);
  }
  return { width, height, data: out };
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Average brightness (0 to 255) and how much it varies, over a box or the whole picture. */
export function brightness(p: Pixels, box: Box = { x: 0, y: 0, width: p.width, height: p.height }): { mean: number; spread: number } {
  let sum = 0, sq = 0, n = 0;
  const x0 = Math.max(0, Math.round(box.x)), y0 = Math.max(0, Math.round(box.y));
  const x1 = Math.min(p.width, Math.round(box.x + box.width)), y1 = Math.min(p.height, Math.round(box.y + box.height));
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      const o = (y * p.width + x) * 4;
      const l = 0.299 * p.data[o]! + 0.587 * p.data[o + 1]! + 0.114 * p.data[o + 2]!;
      sum += l;
      sq += l * l;
      n++;
    }
  }
  const mean = n ? sum / n : 0;
  return { mean, spread: n ? Math.sqrt(Math.max(0, sq / n - mean * mean)) : 0 };
}

/** How different two pictures are inside a box: the mean colour difference per pixel, 0 to 255. */
export function difference(a: Pixels, b: Pixels, box: Box): number {
  let sum = 0, n = 0;
  const x0 = Math.max(0, Math.round(box.x)), y0 = Math.max(0, Math.round(box.y));
  const x1 = Math.min(a.width, b.width, Math.round(box.x + box.width));
  const y1 = Math.min(a.height, b.height, Math.round(box.y + box.height));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const o = (y * a.width + x) * 4;
      const q = (y * b.width + x) * 4;
      sum += (Math.abs(a.data[o]! - b.data[q]!) + Math.abs(a.data[o + 1]! - b.data[q + 1]!) + Math.abs(a.data[o + 2]! - b.data[q + 2]!)) / 3;
      n++;
    }
  }
  return n ? sum / n : 0;
}
