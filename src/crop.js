import { paperSize } from './pdf.js';

// A crop is how much to cut off the [top, right, bottom, left] of the flat page, as shares of its height or width.

/** The part that is kept, in pixels. */
export function cropBox(w, h, [top, right, bottom, left]) {
  const x = Math.min(w - 1, Math.max(0, Math.round(left * w))), y = Math.min(h - 1, Math.max(0, Math.round(top * h)));
  return { x, y, w: Math.max(1, Math.min(w, Math.round((1 - right) * w)) - x), h: Math.max(1, Math.min(h, Math.round((1 - bottom) * h)) - y) };
}

/** The same crop after the page is turned a quarter clockwise: what was on the left is now on top. */
export const turnCrop = ([top, right, bottom, left]) => [left, top, right, bottom];

/** Cut a flat page. Printed at 100%, what is left keeps the size it had on the paper. */
export function crop(img, cuts) {
  if (!cuts || !cuts.some(v => v > 0)) return img;
  const b = cropBox(img.width, img.height, cuts), [pw, ph] = img.paper || paperSize(img.width, img.height);
  const cut = (data, n) => { const out = new data.constructor(b.w * b.h * n); for (let y = 0; y < b.h; y++) { const at = ((b.y + y) * img.width + b.x) * n; out.set(data.subarray(at, at + b.w * n), y * b.w * n); } return out; };
  const out = { data: cut(img.data, 4), width: b.w, height: b.h, paper: [pw * b.w / img.width, ph * b.h / img.height] };
  if (img.ink) out.ink = { ...img.ink, data: cut(img.ink.data, 1), width: b.w, height: b.h };
  return out;
}

/** The mesh of a cropped page, for the preview. */
export function cropMesh({ xs, ys, n }, [top, right, bottom, left]) {
  const X = new Float32Array(n * n), Y = new Float32Array(n * n), m = n - 1;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = (left + (1 - left - right) * i / m) * m, v = (top + (1 - top - bottom) * j / m) * m, a = Math.min(m - 1, Math.floor(u)), b = Math.min(m - 1, Math.floor(v)), k = b * n + a;
    const mix = s => (s[k] * (1 - u + a) + s[k + 1] * (u - a)) * (1 - v + b) + (s[k + n] * (1 - u + a) + s[k + n + 1] * (u - a)) * (v - b);
    X[j * n + i] = mix(xs); Y[j * n + i] = mix(ys);
  }
  return { xs: X, ys: Y, n };
}
