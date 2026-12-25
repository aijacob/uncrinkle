// Find the sheet of paper in a photo: straight sides first, then the true (possibly curved) edge along each side.
import { shrinkRGB, boxBlur, close, bilinear, robustPoly, clamp, plane, median } from './ops.js';

const WORK = 640;

/**
 * Returns { corners: [tl, tr, br, bl], edges: { top, right, bottom, left }, confidence }
 * in the pixels of `img`. `edges` are lists of points running left to right or top to bottom.
 * `confidence` is 0 when no page outline was found and the whole photo is used.
 */
export function findPage(img) {
  const small = shrinkRGB(img, WORK);
  const { width: w, height: h } = small;
  const up = 1 / small.scale;
  const whole = [[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]];
  const maps = edgeMaps(small);
  const best = bestQuad(maps, w, h);
  const toFull = p => [clamp((p[0] + 0.5) * up - 0.5, -img.width * .25, img.width * 1.25), clamp((p[1] + 0.5) * up - 0.5, -img.height * .25, img.height * 1.25)];
  if (!best || best.score < 0.5) {
    return { corners: whole.map(p => [p[0] ? img.width - 1 : 0, p[1] ? img.height - 1 : 0]), edges: null, confidence: 0 };
  }
  const traced = traceEdges(best, maps, w, h);
  const edges = {};
  for (const k of ['top', 'right', 'bottom', 'left']) edges[k] = traced.edges[k].map(toFull);
  return { corners: traced.corners.map(toFull), edges, confidence: Math.min(1, best.score) };
}

function edgeMaps(small) {
  const { width: w, height: h, planes: [R, G, B] } = small;
  // Two colour differences and brightness. Closing wipes out text so that only big shapes leave edges.
  const L = plane(w, h), A = plane(w, h), C = plane(w, h);
  for (let i = 0; i < w * h; i++) {
    const r = R.data[i], g = G.data[i], b = B.data[i], s = r + g + b + 40;
    L.data[i] = 110 * Math.log((s) / 40);
    A.data[i] = 420 * (r - g) / s;
    C.data[i] = 260 * ((r + g) / 2 - b) / s;
  }
  const chans = [boxBlur(close(L, 3), 1, 2), boxBlur(A, 2, 2), boxBlur(C, 2, 2)];
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h), mag = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    let bx = 0, by = 0, bm = 0;
    for (let c = 0; c < 3; c++) {
      const d = chans[c].data;
      const dx = (d[i + 1 - w] - d[i - 1 - w] + 2 * (d[i + 1] - d[i - 1]) + d[i + 1 + w] - d[i - 1 + w]) / 8;
      const dy = (d[i + w - 1] - d[i - w - 1] + 2 * (d[i + w] - d[i - w]) + d[i + w + 1] - d[i - w + 1]) / 8;
      const m = dx * dx + dy * dy;
      if (m > bm) { bm = m; bx = dx; by = dy; }
    }
    gx[i] = bx; gy[i] = by; mag[i] = Math.sqrt(bm);
  }
  // Even out strong and weak edges: a faint page edge on a pale table matters as much as a bold one.
  const sample = Float32Array.from(mag).sort();
  const noise = Math.max(0.6, sample[Math.floor(sample.length * 0.6)] * 1.6);
  const strength = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) strength[i] = mag[i] <= noise ? 0 : Math.min(1, (mag[i] - noise) / (noise * 1.5 + 3));
  // Thin to ridge lines
  const thin = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (!strength[i]) continue;
    const ax = Math.abs(gx[i]) > Math.abs(gy[i]);
    const a = ax ? mag[i - 1] : mag[i - w], b = ax ? mag[i + 1] : mag[i + w];
    if (mag[i] >= a && mag[i] > b) thin[i] = strength[i];
  }
  return { gx, gy, mag, strength, thin, chans, w, h };
}

function bestQuad(m, w, h) {
  const { gx, gy, thin } = m, T = 180, diag = Math.ceil(Math.hypot(w, h)), NR = diag + 1;
  const acc = new Float32Array(T * NR);
  const cos = new Float32Array(T), sin = new Float32Array(T);
  for (let t = 0; t < T; t++) { cos[t] = Math.cos(t * Math.PI / T); sin[t] = Math.sin(t * Math.PI / T); }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!thin[i]) continue;
    const t0 = Math.round(Math.atan2(gy[i], gx[i]) * T / Math.PI);
    for (let d = -4; d <= 4; d++) {
      const t = ((t0 + d) % T + T) % T;
      acc[t * NR + ((x * cos[t] + y * sin[t] + diag) >> 1)] += thin[i];
    }
  }
  // Strongest lines, split into roughly upright and roughly level
  const pick = upright => {
    const cand = [];
    for (let t = 0; t < T; t++) {
      if ((Math.abs(cos[t]) > Math.SQRT1_2) !== upright) continue;
      for (let r = 1; r < NR - 1; r++) { const v = acc[t * NR + r]; if (v > 12) cand.push([v, t, r]); }
    }
    cand.sort((a, b) => b[0] - a[0]);
    const out = [];
    for (const [v, t, r] of cand) {
      const line = [cos[t], sin[t], r * 2 + 1 - diag];
      if (out.some(o => near(o.line, line, w, h, upright))) continue;
      out.push({ line, v });
      if (out.length >= 16) break;
    }
    // The photo's own border stands in for a side that is out of frame
    for (const c of upright ? [0, w - 1] : [0, h - 1]) out.push({ line: upright ? [1, 0, c] : [0, 1, c], border: true });
    return out;
  };
  const V = pick(true), H = pick(false);
  const vs = pairs(V, h / 2, true), hs = pairs(H, w / 2, false);
  let best = null;
  const all = [], memo = new Map();
  for (const [t, b] of hs) for (const [l, r] of vs) {
    const borders = (t.border | 0) + (b.border | 0) + (l.border | 0) + (r.border | 0);
    if (borders > 2) continue;
    const c = [meet(t.line, l.line), meet(t.line, r.line), meet(b.line, r.line), meet(b.line, l.line)];
    if (c.some(p => !p || p[0] < -w * .2 || p[0] > w * 1.2 || p[1] < -h * .2 || p[1] > h * 1.2)) continue;
    const area = quadArea(c) / (w * h);
    if (area < 0.07 || !convex(c)) continue;
    // Many outlines share a side, so each side is scored once
    const once = (key, ...args) => { let v = memo.get(key); if (v === undefined) memo.set(key, v = side(m, ...args)); return v; };
    const s = [];
    if ((s[0] = once(`t${t.id},${l.id},${r.id}`, c[0], c[1], 0, 1, t.border)) < 0.12) continue;
    if ((s[1] = once(`r${r.id},${t.id},${b.id}`, c[1], c[2], -1, 0, r.border)) < 0.12) continue;
    if ((s[2] = once(`b${b.id},${l.id},${r.id}`, c[3], c[2], 0, -1, b.border)) < 0.12) continue;
    if ((s[3] = once(`l${l.id},${t.id},${b.id}`, c[0], c[3], 1, 0, l.border)) < 0.12) continue;
    const gm = Math.pow(s[0] * s[1] * s[2] * s[3], 0.25);
    const score = gm * Math.pow(Math.min(1, area * 1.6), 0.3) * (1 - 0.06 * borders);
    if (best && score < best.score * 0.85) continue;
    const quad = { corners: c, score, sides: s, borders: { top: !!t.border, right: !!r.border, bottom: !!b.border, left: !!l.border } };
    all.push(quad);
    if (!best || score > best.score) best = quad;
  }
  return best && widen(best, all, m);
}

/** If a slightly weaker outline lies further out and the gap between them is more paper, take the outer one. Never crop writing. */
function widen(best, all, m) {
  const mid = (c, i, t) => [c[i][0] + (c[(i + 1) % 4][0] - c[i][0]) * t, c[i][1] + (c[(i + 1) % 4][1] - c[i][1]) * t];
  let pick = best, size = quadArea(best.corners);
  for (const q of all) {
    if (q.score < best.score * 0.85 || quadArea(q.corners) < size * 1.02) continue;
    let ok = true, grew = false;
    for (let i = 0; i < 4 && ok; i++) {
      const gaps = [];
      let out = 0;
      for (let t = 0.1; t < 0.95; t += 0.1) {
        const a = mid(best.corners, i, t), b = mid(q.corners, i, t), ctr = mid(best.corners, (i + 2) % 4, 1 - t);
        const L = Math.hypot(ctr[0] - a[0], ctr[1] - a[1]) || 1, n = [(a[0] - ctr[0]) / L, (a[1] - ctr[1]) / L];
        const d = (b[0] - a[0]) * n[0] + (b[1] - a[1]) * n[1];
        if (d < -4) out--;
        if (d > 12) {
          const p = [a[0] + n[0] * d * 0.6, a[1] + n[1] * d * 0.6], r = [a[0] - n[0] * 14, a[1] - n[1] * 14];
          let e = 0; for (const ch of m.chans) e += (bilinear(ch, p[0], p[1]) - bilinear(ch, r[0], r[1])) ** 2;
          gaps.push(Math.sqrt(e));
        }
      }
      if (out < -2) ok = false;
      if (gaps.length > 3) { grew = true; if (median(gaps) > 15 || best.sides[i] > 0.6) ok = false; }
    }
    if (ok && grew) { pick = q; size = quadArea(q.corners); }
  }
  return pick;
}

function near(a, b, w, h, upright) {
  // Compare where both lines cross the two photo borders
  const at = (l, s) => upright ? (l[2] - l[1] * s) / l[0] : (l[2] - l[0] * s) / l[1];
  const end = upright ? h : w;
  return Math.abs(at(a, 0) - at(b, 0)) < 9 && Math.abs(at(a, end) - at(b, end)) < 9;
}
function pairs(lines, mid, upright) {
  const pos = lines.map((o, id) => ({ ...o, id, p: upright ? (o.line[2] - o.line[1] * mid) / o.line[0] : (o.line[2] - o.line[0] * mid) / o.line[1] })).sort((a, b) => a.p - b.p);
  const out = [];
  for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) if (pos[j].p - pos[i].p > mid * 0.2) out.push([pos[i], pos[j]]);
  return out;
}
function meet(a, b) {
  const d = a[0] * b[1] - a[1] * b[0];
  if (Math.abs(d) < 0.2) return null;
  return [(a[2] * b[1] - a[1] * b[2]) / d, (a[0] * b[2] - a[2] * b[0]) / d];
}
export function quadArea(c) { let s = 0; for (let i = 0; i < 4; i++) { const p = c[i], q = c[(i + 1) % 4]; s += p[0] * q[1] - q[0] * p[1]; } return Math.abs(s) / 2; }
export function convex(c) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = c[i], b = c[(i + 1) % 4], d = c[(i + 2) % 4];
    const u = [b[0] - a[0], b[1] - a[1]], v = [d[0] - b[0], d[1] - b[1]];
    const z = (u[0] * v[1] - u[1] * v[0]) / (Math.hypot(...u) * Math.hypot(...v) + 1e-9);
    if (Math.abs(z) < 0.35 || (sign && Math.sign(z) !== sign)) return false;
    sign = Math.sign(z);
  }
  return true;
}

/** How much of this side has a real edge under it, facing the right way (paper lighter than table). */
function side(m, a, b, inx, iny, border) {
  if (border) return 0.42;
  const { strength, gx, gy, mag, chans, w, h } = m;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(12, Math.round(len / 7));
  let nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
  if (nx * inx + ny * iny < 0) { nx = -nx; ny = -ny; }
  const reach = Math.max(3, Math.round(len * 0.028));
  let sum = 0, cnt = 0, same = 0;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
    if (x < 1 || y < 1 || x > w - 2 || y > h - 2) { sum += 0.3; cnt++; continue; }
    let top = 0;
    for (let d = -reach; d <= reach; d++) {
      const xx = Math.round(x + nx * d), yy = Math.round(y + ny * d);
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const k = yy * w + xx;
      if (!strength[k]) continue;
      const dot = (gx[k] * nx + gy[k] * ny) / (mag[k] + 1e-6);
      if (Math.abs(dot) < 0.8) continue;
      const far = Math.max(0, Math.abs(d) - 2) / reach;
      if (strength[k] * (dot > 0 ? 1 : 0.4) <= top) continue;
      // A printed line has paper on both sides. A page edge does not.
      let diff = 0;
      for (const c of chans) diff += (bilinear(c, xx + nx * 11, yy + ny * 11) - bilinear(c, xx - nx * 11, yy - ny * 11)) ** 2;
      const edge = clamp((Math.sqrt(diff) - 5) / 9, 0.2, 1);
      const v = strength[k] * (dot > 0 ? 1 : 0.4) * (1 - 0.65 * far) * edge;
      if (v > top) top = v;
    }
    sum += top; cnt++;
    // Still paper well beyond the line? Then this is a ruled line or a fold, not the end of the page.
    const fx = x - nx * 24, fy = y - ny * 24;
    if (fx > 2 && fy > 2 && fx < w - 3 && fy < h - 3) {
      let d = 0; for (const c of chans) d += (bilinear(c, x + nx * 14, y + ny * 14) - bilinear(c, fx, fy)) ** 2;
      if (d < 170) same++;
    }
  }
  return sum / cnt * (1 - 0.75 * Math.max(0, same / cnt - 0.25));
}

/** Follow the real edge near each straight side, then move the corners to where those edges meet. */
function traceEdges(q, m, w, h) {
  const c = q.corners;
  const cx = (c[0][0] + c[1][0] + c[2][0] + c[3][0]) / 4, cy = (c[0][1] + c[1][1] + c[2][1] + c[3][1]) / 4;
  const defs = { top: [0, 1], right: [1, 2], bottom: [3, 2], left: [0, 3] };
  const curves = {};
  for (const [name, [i, j]] of Object.entries(defs)) {
    const a = c[i], b = c[j], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
    if (nx * (cx - a[0]) + ny * (cy - a[1]) < 0) { nx = -nx; ny = -ny; }
    const base = { a, b, nx, ny, len, f: () => 0 };
    curves[name] = base;
    if (q.borders[name]) continue;
    const across = name === 'top' || name === 'bottom' ? Math.hypot(c[0][0] - c[3][0], c[0][1] - c[3][1]) : Math.hypot(c[0][0] - c[1][0], c[0][1] - c[1][1]);
    const R = Math.max(6, Math.round(Math.min(len, across) * 0.12)), N = Math.max(24, Math.round(len / 6)), D = 2 * R + 1;
    const gain = new Float32Array(N * D);
    for (let s = 0; s < N; s++) {
      const t = s / (N - 1), x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
      for (let d = -R; d <= R; d++) {
        const xx = Math.round(x + nx * d), yy = Math.round(y + ny * d);
        if (xx < 1 || yy < 1 || xx >= w - 1 || yy >= h - 1) continue;
        const k = yy * w + xx, dot = (m.gx[k] * nx + m.gy[k] * ny) / (m.mag[k] + 1e-6);
        if (dot > 0.55) gain[s * D + d + R] = m.strength[k] * dot * (m.thin[k] ? 1.25 : 0.8) - Math.abs(d) / R * 0.08;
        else if (dot < -0.55) gain[s * D + d + R] = 0.25 * m.strength[k] * -dot;
      }
    }
    // Best smooth path from one end to the other
    const cost = new Float32Array(N * D), from = new Int16Array(N * D);
    for (let d = 0; d < D; d++) cost[d] = gain[d];
    for (let s = 1; s < N; s++) for (let d = 0; d < D; d++) {
      let bv = -1e9, bd = d;
      for (let e = -4; e <= 4; e++) { const p = d + e; if (p < 0 || p >= D) continue; const v = cost[(s - 1) * D + p] - Math.abs(e) * 0.08; if (v > bv) { bv = v; bd = p; } }
      cost[s * D + d] = bv + gain[s * D + d]; from[s * D + d] = bd;
    }
    let d = 0;
    for (let k = 1; k < D; k++) if (cost[(N - 1) * D + k] > cost[(N - 1) * D + d]) d = k;
    const ts = [], ys = [], ws = [];
    let support = 0;
    for (let s = N - 1; s >= 0; s--) {
      const g = Math.max(0, gain[s * D + d]);
      ts.push(s / (N - 1)); ys.push(d - R); ws.push(g + 1e-3); support += Math.min(1, g);
      d = from[s * D + d];
    }
    support /= N;
    if (support < 0.25) continue;
    const straight = robustPoly(ts, ys, ws, 1, 1.2), curved = robustPoly(ts, ys, ws, 9, 1.2, 2e-6);
    const err = f => { let e = 0, W = 0; for (let k = 0; k < ts.length; k++) { e += ws[k] * Math.min(9, (ys[k] - f(ts[k])) ** 2); W += ws[k]; } return e / W; };
    base.f = err(straight) < err(curved) * 1.6 + 0.35 || support < 0.4 ? straight : curved;
    base.bent = base.f === curved;
    base.support = support;
  }
  const at = (k, t) => { const o = curves[k], f = o.f(clamp(t, -0.03, 1.03)); return [o.a[0] + (o.b[0] - o.a[0]) * t + o.nx * f, o.a[1] + (o.b[1] - o.a[1]) * t + o.ny * f]; };
  // Corner = where two neighbouring edges cross, found by a few Newton steps
  const cross = (p, tp, q2, tq) => {
    let a = tp, b = tq;
    for (let i = 0; i < 12; i++) {
      const P = at(p, a), Q = at(q2, b), e = 0.01;
      const dP = [(at(p, a + e)[0] - at(p, a - e)[0]) / (2 * e), (at(p, a + e)[1] - at(p, a - e)[1]) / (2 * e)];
      const dQ = [(at(q2, b + e)[0] - at(q2, b - e)[0]) / (2 * e), (at(q2, b + e)[1] - at(q2, b - e)[1]) / (2 * e)];
      const det = -dP[0] * dQ[1] + dQ[0] * dP[1];
      if (Math.abs(det) < 1e-6) break;
      const rx = Q[0] - P[0], ry = Q[1] - P[1];
      a += (-rx * dQ[1] + dQ[0] * ry) / det; b += (dP[0] * ry - dP[1] * rx) / det;
      a = clamp(a, tp - 0.15, tp + 0.15); b = clamp(b, tq - 0.15, tq + 0.15);
    }
    return [a, b];
  };
  const [tT0, tL0] = cross('top', 0, 'left', 0), [tT1, tR0] = cross('top', 1, 'right', 0);
  const [tB1, tR1] = cross('bottom', 1, 'right', 1), [tB0, tL1] = cross('bottom', 0, 'left', 1);
  const walk = (k, t0, t1) => Array.from({ length: 65 }, (_, i) => at(k, t0 + (t1 - t0) * i / 64));
  const edges = { top: walk('top', tT0, tT1), right: walk('right', tR0, tR1), bottom: walk('bottom', tB0, tB1), left: walk('left', tL0, tL1) };
  const corners = [edges.top[0], edges.top[64], edges.bottom[64], edges.bottom[0]];
  if (!convex(corners) || quadArea(corners) < 0.6 * quadArea(c)) {
    const line = (p, r) => Array.from({ length: 65 }, (_, i) => [p[0] + (r[0] - p[0]) * i / 64, p[1] + (r[1] - p[1]) * i / 64]);
    return { corners: c, edges: { top: line(c[0], c[1]), right: line(c[1], c[2]), bottom: line(c[3], c[2]), left: line(c[0], c[3]) } };
  }
  return { corners, edges };
}
