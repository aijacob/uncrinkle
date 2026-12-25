// Use the lines of writing themselves: straighten what is still bent, and find which way is up.
import { plane, boxBlur, solve, median, clamp, bilinear } from './ops.js';

/** Letters as boxes, from an RGBA image. */
export function letters(img, transposed = false) {
  const W = img.width, H = img.height, w = transposed ? H : W, h = transposed ? W : H;
  const g = plane(w, h), s = img.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; g.data[transposed ? (W - 1 - x) * w + y : y * W + x] = 0.35 * s[i] + 0.5 * s[i + 1] + 0.15 * s[i + 2]; }
  const mean = boxBlur(g, Math.round(Math.max(w, h) / 70), 2);
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) ink[i] = g.data[i] < mean.data[i] - Math.max(9, mean.data[i] * 0.11) ? 1 : 0;
  const boxes = [], stack = new Int32Array(w * h), lim = Math.max(w, h) / 14;
  for (let i = 0; i < w * h; i++) {
    if (ink[i] !== 1) continue;
    let top = 0, x0 = w, x1 = 0, y0 = h, y1 = 0, n = 0;
    stack[top++] = i; ink[i] = 2;
    while (top) {
      const k = stack[--top], x = k % w, y = (k / w) | 0; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const q = yy * w + xx;
        if (ink[q] === 1) { ink[q] = 2; stack[top++] = q; }
      }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (n < 10 || bh < 5 || bh > lim || bw > lim * 2.5 || bw < 2 || bw / bh > 9) continue;
    if (x0 < 3 || y0 < 3 || x1 > w - 4 || y1 > h - 4) continue;
    boxes.push({ x0, x1: x1 + 1, y0, y1: y1 + 1, h: bh, w: bw });
  }
  return { boxes, width: w, height: h };
}

/** Join letters into lines of writing. */
export function lines({ boxes }) {
  if (boxes.length < 12) return [];
  const mh = median(boxes.map(b => b.h));
  const L = boxes.filter(b => b.h > mh * 0.5 && b.h < mh * 2.6).sort((a, b) => a.x0 - b.x0);
  const next = new Array(L.length).fill(-1), prev = new Array(L.length).fill(-1), bestIn = new Array(L.length).fill(Infinity);
  for (let i = 0; i < L.length; i++) {
    const a = L[i]; let bc = Infinity, bj = -1;
    for (let j = i + 1; j < L.length; j++) {
      const b = L[j], gap = b.x0 - a.x1;
      if (gap > mh * 2.4) break;
      if (gap < -mh * 0.4 || b.x1 <= a.x1) continue;
      const over = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (over < 0.45 * Math.min(a.h, b.h)) continue;
      const c = Math.max(0, gap) + 1.2 * Math.min(Math.abs(a.y1 - b.y1), Math.abs(a.y0 - b.y0));
      if (c < bc) { bc = c; bj = j; }
    }
    if (bj >= 0 && bc < bestIn[bj]) { if (prev[bj] >= 0) next[prev[bj]] = -1; prev[bj] = i; next[i] = bj; bestIn[bj] = bc; }
  }
  const out = [];
  for (let i = 0; i < L.length; i++) {
    if (prev[i] >= 0) continue;
    const line = [];
    for (let k = i; k >= 0; k = next[k]) line.push(L[k]);
    if (line.length >= 6 && line[line.length - 1].x1 - line[0].x0 > mh * 8) out.push(line);
  }
  return out;
}

const NX = 9, NY = 3; // shape of the bend: up to x^9, changing smoothly down the page
function basis(x, v) {
  const T = [1, x]; for (let i = 2; i <= NX; i++) T.push(2 * x * T[i - 1] - T[i - 2]);
  const V = [1, v, 2 * v * v - 1], out = [];
  for (let j = 0; j < NY; j++) for (let i = 1; i <= NX; i++) out.push(T[i] * V[j]);
  return out;
}

/**
 * Fit one smooth bend that makes every line level at once.
 * Returns { shift(u, v) -> share of page height, before, after } or null when there is too little writing.
 */
export function levelLines(found, width, height) {
  const mh = median(found.flatMap(l => l.map(b => b.h)));
  const sets = found.map(l => l.map(b => ({ x: (b.x0 + b.x1) / width - 1, y: b.y1 })));
  const count = sets.reduce((s, l) => s + l.length, 0);
  if (sets.length < 3 || count < 40) return null;
  const xs = sets.flat().map(p => p.x).sort((a, b) => a - b), ys = sets.flat().map(p => p.y).sort((a, b) => a - b);
  const xa = xs[Math.floor(xs.length * .002)], xb = xs[Math.ceil(xs.length * .998) - 1], ya = ys[0], yb = ys[ys.length - 1];
  if (xb - xa < 0.4) return null;
  const vn = y => clamp((y - ya) / (yb - ya || 1), 0, 1) * 2 - 1;
  const P = NX * NY, tune = Math.max(1, mh * 0.16);
  let coef = new Array(P).fill(0), level = sets.map(l => median(l.map(p => p.y))), weights = sets.map(l => l.map(() => 1));
  const bend = (x, v) => { const B = basis(clamp(x, xa, xb), v); let s = 0; for (let i = 0; i < P; i++) s += B[i] * coef[i]; return s; };
  for (let it = 0; it < 14; it++) {
    const A = Array.from({ length: P }, () => new Array(P).fill(0)), b = new Array(P).fill(0);
    sets.forEach((l, k) => {
      const v = vn(level[k]), B = l.map(p => basis(p.x, v)), w = weights[k], W = w.reduce((s, q) => s + q, 0) || 1e-9;
      const m = new Array(P).fill(0); let my = 0;
      l.forEach((p, i) => { my += w[i] * p.y; for (let r = 0; r < P; r++) m[r] += w[i] * B[i][r]; });
      my /= W; for (let r = 0; r < P; r++) m[r] /= W;
      l.forEach((p, i) => { if (w[i] < 1e-3) return; const d = B[i]; for (let r = 0; r < P; r++) { const q = w[i] * (d[r] - m[r]); b[r] += q * (p.y - my); for (let c = 0; c < P; c++) A[r][c] += q * (d[c] - m[c]); } });
    });
    for (let j = 0; j < NY; j++) for (let i = 1; i <= NX; i++) { const r = j * NX + i - 1; A[r][r] += count * 2e-5 * (i - 1) ** 2 * (1 + j * 3) + 1e-6 + (j ? count * 4e-4 * j : 0); }
    const next = solve(A, b);
    if (!next) return null;
    coef = next;
    const tight = it < 3 ? mh * 1.4 : it < 6 ? mh * 0.7 : tune * 3;
    sets.forEach((l, k) => {
      const v = vn(level[k]), res = l.map(p => p.y - bend(p.x, v));
      level[k] = median(res);
      weights[k] = res.map(r => { const e = (r - level[k]) / tight; return Math.abs(e) >= 1 ? 0 : (1 - e * e) ** 2; });
    });
  }
  // Average slope left along the lines, before and after, on the letters that sit on a baseline
  let before = 0, after = 0, n = 0, kept = 0;
  sets.forEach((l, k) => {
    const v = vn(level[k]), on = l.filter((p, i) => weights[k][i] > 0.2);
    kept += on.length;
    if (on.length < 5) return;
    const m0 = median(on.map(p => p.y)), a = on.map(p => p.y - bend(p.x, v)), m1 = median(a);
    on.forEach((p, i) => { before += Math.abs(p.y - m0); after += Math.abs(a[i] - m1); n++; });
  });
  if (!n || kept < count * 0.4) return null;
  // Real sheets bend gently. Anything wild means the lines were not lines.
  let steep = 0;
  for (let i = 0; i < 20; i++) for (const v of [-1, 0, 1]) { const x = xa + (xb - xa) * i / 20, e = (xb - xa) / 20; steep = Math.max(steep, Math.abs(bend(x + e, v) - bend(x, v)) / (e * width / 2)); }
  if (steep > 0.6) return null;
  const rest = leftover(sets, level, bend, vn, mh, height);
  return { shift: (u, v) => (bend(u * 2 - 1, vn(v * height)) + rest(u, v)) / height, before: before / n / mh, after: after / n / mh, lines: sets.length, letters: count };
}

/** What the smooth bend missed, mostly the last few letters beside a spine: a local average over neighbouring lines. */
function leftover(sets, level, bend, vn, mh, height) {
  const C = 41, R = 25, grid = new Float32Array(C * R), pts = [];
  sets.forEach((l, k) => { const v = vn(level[k]); for (const p of l) { const r = p.y - bend(p.x, v) - level[k]; if (Math.abs(r) < mh * 1.6) pts.push([(p.x + 1) / 2, level[k] / height, r]); } });
  const sx = 0.022, sy = 0.035;
  for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) {
    const u = i / (C - 1), v = j / (R - 1), near = [];
    for (const p of pts) { const a = (p[0] - u) / sx, b = (p[1] - v) / sy, d = a * a + b * b; if (d < 9) near.push([Math.exp(-d / 2), p[2]]); }
    if (near.length < 4) continue;
    let m = median(near.map(q => q[1])), W = 0;
    for (let it = 0; it < 3; it++) { let s = 0; W = 0; for (const [w, r] of near) { const e = (r - m) / (mh * 0.3), k = Math.abs(e) >= 1 ? 0 : w * (1 - e * e) ** 2; s += k * r; W += k; } if (W) m = s / W; }
    grid[j * C + i] = m * W / (W + 0.6);
  }
  const p = boxBlur({ data: grid, width: C, height: R }, 1, 1);
  return (u, v) => bilinear(p, clamp(u, 0, 1) * (C - 1), clamp(v, 0, 1) * (R - 1));
}

/**
 * In most languages written in Latin letters, small letters reach up (b d h k l t) far more often than down (g p q y).
 * When it is clearly the other way round, the page is upside down.
 */
export function uprightVotes(found) {
  let up = 0, down = 0, all = 0; const widths = [];
  for (const l of found) {
    if (l.length < 12) continue;
    const mid = l.map((b, i) => { const near = l.slice(Math.max(0, i - 9), i + 10); return { top: modeOf(near.map(b => b.y0)), bot: modeOf(near.map(b => b.y1)) }; });
    l.forEach((b, i) => {
      const xh = mid[i].bot - mid[i].top; if (xh < 4) return;
      all++;
      const t = (mid[i].top - b.y0) / xh, d = (b.y1 - mid[i].bot) / xh;
      if (t > 0.2 && t < 0.9 && Math.abs(d) < 0.12) up++;
      if (d > 0.2 && d < 0.9 && Math.abs(t) < 0.12) { down++; widths.push(b.w / xh); }
    });
  }
  const wide = median(widths);
  // Only flip on strong evidence. Cyrillic, Greek, Polish, Korean, Malayalam and Tamil have many tails when the right way up.
  return { up, down, all, wide, flip: down >= 40 && down > all * 0.175 && down > up * 2.3 && wide < 1.25 };
}
function modeOf(a) { let best = a[0], n = -1; for (const v of a) { let c = 0; for (const q of a) if (Math.abs(q - v) <= 1) c++; if (c > n) { n = c; best = v; } } return best; }
