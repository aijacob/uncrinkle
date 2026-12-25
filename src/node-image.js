// Read JPEG and PNG files in Node without native modules.
import { inflateSync } from 'node:zlib';
import jpeg from 'jpeg-js';
import { readExif, focalPixels, orient } from './exif.js';

export class UnsupportedImage extends Error {}

export function decodeImage(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const exif = readExif(bytes); let raw;
    try { raw = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 4096, maxResolutionInMP: 220, tolerantDecoding: true }); }
    catch (e) { throw new UnsupportedImage(/exceeded|limit/i.test(e.message) ? 'this photo is too large (over 220 megapixels)' : 'the JPEG is damaged or incomplete'); }
    const data = raw.data.byteOffset % 4 ? raw.data.slice() : raw.data;
    const img = orient({ data, width: raw.width, height: raw.height }, exif.orientation);
    return { img, focal: focalPixels(exif.focal35, img.width, img.height) };
  }
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return { img: decodePng(bytes), focal: 0 };
  const box = String.fromCharCode(...bytes.subarray(4, 12));
  if (/^ftyp(hei|hev|mif|msf)/.test(box)) throw new UnsupportedImage('HEIC photos are not supported here. Save it as JPEG first, or on iPhone set Camera > Formats to Most Compatible');
  if (/^RIFF/.test(String.fromCharCode(...bytes.subarray(0, 4)))) throw new UnsupportedImage('WebP is not supported on the command line. The web app opens it');
  if (String.fromCharCode(...bytes.subarray(0, 4)) === '%PDF') throw new UnsupportedImage('this is a PDF. uncrinkle works on photos (JPEG or PNG)');
  throw new UnsupportedImage('not a JPEG or PNG photo');
}

export function decodePng(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), idat = [];
  let p = 8, w = 0, h = 0, depth = 8, type = 6, lace = 0, plte = null, trns = null;
  while (p + 12 <= b.length) {
    const len = v.getUint32(p), name = String.fromCharCode(...b.subarray(p + 4, p + 8)), d = b.subarray(p + 8, p + 8 + len);
    if (name === 'IHDR') { w = v.getUint32(p + 8); h = v.getUint32(p + 12); depth = d[8]; type = d[9]; lace = d[12]; }
    else if (name === 'PLTE') plte = d; else if (name === 'tRNS') trns = d; else if (name === 'IDAT') idat.push(d); else if (name === 'IEND') break;
    p += 12 + len;
  }
  if (lace) throw new UnsupportedImage('interlaced PNG is not supported. Save it again without interlacing');
  if (!w || !h || w * h > 2.2e8) throw new UnsupportedImage('the PNG is damaged or too large');
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type], bpp = Math.max(1, ch * depth >> 3), row = Math.ceil(w * ch * depth / 8);
  let raw; try { raw = inflateSync(Buffer.concat(idat), { maxOutputLength: (row + 1) * h + 1024 }); } catch { raw = []; }
  if (raw.length < (row + 1) * h) throw new UnsupportedImage('the PNG is damaged or incomplete');
  const out = new Uint8ClampedArray(w * h * 4);
  let prev = new Uint8Array(row);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)], cur = raw.subarray(y * (row + 1) + 1, (y + 1) * (row + 1));
    for (let i = 0; i < cur.length; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, u = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      if (f === 1) cur[i] += a; else if (f === 2) cur[i] += u; else if (f === 3) cur[i] += (a + u) >> 1;
      else if (f === 4) { const q = a + u - c, pa = Math.abs(q - a), pb = Math.abs(q - u), pc = Math.abs(q - c); cur[i] += pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
    }
    prev = cur;
    const get = k => depth === 8 ? cur[k] : depth === 16 ? cur[k * 2] : cur[k * depth >> 3] >> (8 - depth - (k * depth & 7)) & ((1 << depth) - 1);
    const up = depth < 8 ? 255 / ((1 << depth) - 1) : 1;
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4; let r, g, bl, al = 255;
      if (type === 3) { const k = get(x); r = plte[k * 3]; g = plte[k * 3 + 1]; bl = plte[k * 3 + 2]; al = trns && k < trns.length ? trns[k] : 255; }
      else if (ch < 3) { r = g = bl = get(x * ch) * up; if (ch === 2) al = get(x * ch + 1); }
      else { r = get(x * ch); g = get(x * ch + 1); bl = get(x * ch + 2); if (ch === 4) al = get(x * ch + 3); }
      const t = al / 255; out[o] = r * t + 255 * (1 - t); out[o + 1] = g * t + 255 * (1 - t); out[o + 2] = bl * t + 255 * (1 - t); out[o + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

export const encodeJpeg = (img, q) => new Uint8Array(jpeg.encode(img, q).data);
