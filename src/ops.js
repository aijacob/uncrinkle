// Small image helpers. An image is { data: RGBA bytes, width, height }, the same shape as a browser ImageData.
// A plane is { data: Float32Array, width, height } holding one channel.

export const plane = (width, height) => ({ data: new Float32Array(width * height), width, height });

/** Shrink an RGBA image by averaging, returning three float planes. Never enlarges. */
export function shrinkRGB(img, longSide) {
  const scale = Math.min(1, longSide / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
  const out = [plane(w, h), plane(w, h), plane(w, h)];
  const [R, G, B] = out.map(p => p.data);
  const s = img.data, W = img.width;
  const x0 = new Int32Array(w + 1);
  for (let x = 0; x <= w; x++) x0[x] = Math.min(W, Math.floor(x * W / w));
  for (let y = 0; y < h; y++) {
    const ya = Math.floor(y * img.height / h), yb = Math.max(ya + 1, Math.floor((y + 1) * img.height / h));
    for (let x = 0; x < w; x++) {
      const xa = x0[x], xb = Math.max(xa + 1, x0[x + 1]);
      let r = 0, g = 0, b = 0;
      for (let yy = ya; yy < yb; yy++) {
        let i = (yy * W + xa) * 4;
        for (let xx = xa; xx < xb; xx++, i += 4) { r += s[i]; g += s[i + 1]; b += s[i + 2]; }
      }
      const n = (xb - xa) * (yb - ya), o = y * w + x;
      R[o] = r / n; G[o] = g / n; B[o] = b / n;
    }
  }
  return { planes: out, width: w, height: h, scale: w / W };
}

/** Box blur with edge clamping, `passes` times (3 is close to a Gaussian). */
export function boxBlur(p, radius, passes = 1) {
  const { width: w, height: h } = p;
  let src = p.data, r = Math.max(0, Math.round(radius));
  if (!r) return { data: Float32Array.from(src), width: w, height: h };
  let a = Float32Array.from(src), b = new Float32Array(w * h);
  const n = 2 * r + 1;
  for (let k = 0; k < passes; k++) {
    for (let y = 0; y < h; y++) {
      const o = y * w;
      let sum = a[o] * (r + 1);
      for (let i = 1; i <= r; i++) sum += a[o + Math.min(w - 1, i)];
      for (let x = 0; x < w; x++) {
        b[o + x] = sum / n;
        sum += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let sum = b[x] * (r + 1);
      for (let i = 1; i <= r; i++) sum += b[Math.min(h - 1, i) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = sum / n;
        sum += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
      }
    }
  }
  return { data: a, width: w, height: h };
}

/** Sliding maximum (sign = 1) or minimum (sign = -1) over a square window. */
export function extreme(p, radius, sign = 1) {
  const { width: w, height: h } = p, r = Math.round(radius);
  const run = (src, len, count, step, stride) => {
    const out = new Float32Array(src.length), dq = new Int32Array(len);
    for (let c = 0; c < count; c++) {
      const o = c * stride;
      let head = 0, tail = 0;
      for (let i = 0; i < len + r; i++) {
        if (i < len) {
          const v = src[o + i * step] * sign;
          while (tail > head && src[o + dq[tail - 1] * step] * sign <= v) tail--;
          dq[tail++] = i;
        }
        const at = i - r;
        if (at >= 0) {
          while (dq[head] < at - r) head++;
          out[o + at * step] = src[o + dq[head] * step];
        }
      }
    }
    return out;
  };
  return { data: run(run(p.data, w, h, 1, w), h, w, w, 1), width: w, height: h };
}

/** Closing: removes dark marks thinner than the window and leaves edges where they were. */
export const close = (p, r) => extreme(extreme(p, r, 1), r, -1);

export function bilinear(p, x, y) {
  const w = p.width, h = p.height;
  x = x < 0 ? 0 : x > w - 1 ? w - 1 : x; y = y < 0 ? 0 : y > h - 1 ? h - 1 : y;
  const xi = Math.min(w - 2, x | 0), yi = Math.min(h - 2, y | 0), fx = x - xi, fy = y - yi, i = yi * w + xi, d = p.data;
  if (w < 2 || h < 2) return d[Math.round(y) * w + Math.round(x)];
  return (d[i] * (1 - fx) + d[i + 1] * fx) * (1 - fy) + (d[i + w] * (1 - fx) + d[i + w + 1] * fx) * fy;
}

/** Solve A x = b by Gaussian elimination with pivoting. A is an array of rows. Returns null when singular. */
export function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

/** Weighted polynomial fit that ignores outliers. Returns a function of t in [0, 1]. */
export function robustPoly(ts, ys, ws, degree, scale = 1.5, ridge = 1e-3) {
  let w = ws.slice(), coef = null;
  for (let it = 0; it < 8; it++) {
    const n = degree + 1, A = Array.from({ length: n }, () => new Array(n).fill(0)), b = new Array(n).fill(0);
    let total = 0;
    for (let i = 0; i < ts.length; i++) {
      const T = cheb(ts[i], n);
      total += w[i];
      for (let r = 0; r < n; r++) { b[r] += w[i] * T[r] * ys[i]; for (let c = 0; c < n; c++) A[r][c] += w[i] * T[r] * T[c]; }
    }
    if (total <= 0) return () => 0;
    for (let r = 2; r < n; r++) A[r][r] += total * ridge * r * r;
    coef = solve(A, b);
    if (!coef) return () => 0;
    w = ws.map((wi, i) => { const e = (ys[i] - evalCheb(coef, ts[i])) / (scale * 3); return Math.abs(e) >= 1 ? wi * 1e-4 : wi * (1 - e * e) ** 2; });
  }
  return t => evalCheb(coef, t);
}
function cheb(t, n) { const x = 2 * t - 1, T = [1, x]; for (let i = 2; i < n; i++) T.push(2 * x * T[i - 1] - T[i - 2]); return T.slice(0, n); }
function evalCheb(c, t) { const T = cheb(t, c.length); let s = 0; for (let i = 0; i < c.length; i++) s += c[i] * T[i]; return s; }

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export function median(a) { if (!a.length) return 0; const s = Float64Array.from(a).sort(); return s[s.length >> 1]; }
