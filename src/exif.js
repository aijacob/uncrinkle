// The two things in a photo's own data that help: which way the phone was held, and the lens.
export function readExif(bytes) {
  const out = { orientation: 1, focal35: 0 };
  try {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (v.getUint16(0) !== 0xffd8) return out;
    let p = 2;
    while (p + 4 < v.byteLength) {
      const mark = v.getUint16(p), len = v.getUint16(p + 2);
      if ((mark & 0xff00) !== 0xff00 || mark === 0xffda) break;
      if (mark === 0xffe1 && v.getUint32(p + 4) === 0x45786966) {
        const t = p + 10, le = v.getUint16(t) === 0x4949, u16 = o => v.getUint16(t + o, le), u32 = o => v.getUint32(t + o, le);
        const dir = o => { const n = Math.min(u16(o), 200); for (let i = 0; i < n; i++) { const e = o + 2 + i * 12, tag = u16(e); if (tag === 0x112) out.orientation = u16(e + 8) || 1; else if (tag === 0xa405) out.focal35 = u16(e + 8); else if (tag === 0x8769) dir(u32(e + 8)); } };
        dir(u32(4));
        break;
      }
      p += 2 + len;
    }
  } catch { /* damaged data: carry on without it */ }
  if (!(out.orientation >= 1 && out.orientation <= 8)) out.orientation = 1;
  return out;
}

/** Focal length in pixels from its 35 mm equivalent. */
export const focalPixels = (focal35, w, h) => focal35 > 8 && focal35 < 200 ? focal35 / 43.27 * Math.hypot(w, h) : 0;

/** Turn an image the way the phone meant it. */
export function orient(img, o) {
  if (o < 2) return img;
  const { width: w, height: h } = img, swap = o > 4, W = swap ? h : w, H = swap ? w : h;
  const a = new Uint32Array(img.data.buffer, img.data.byteOffset, w * h), out = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = [x, x, w - 1 - x, w - 1 - x, x, y, h - 1 - y, h - 1 - y, y][o], Y = [y, y, y, h - 1 - y, h - 1 - y, x, x, w - 1 - x, w - 1 - x][o];
    out[Y * W + X] = a[y * w + x];
  }
  return { data: new Uint8ClampedArray(out.buffer), width: W, height: H };
}
