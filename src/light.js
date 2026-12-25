// Even out the light: estimate what blank paper would look like at every point, then divide it away.
import { plane, close, boxBlur, clamp, extreme } from './ops.js';

/** The colour of blank paper across the page, as three small planes, plus how sure we are of the paper colour. */
export function paperOf(img) {
  const cell = Math.max(4, Math.round(Math.max(img.width, img.height) / 190));
  const w = Math.max(3, Math.ceil(img.width / cell)), h = Math.max(3, Math.ceil(img.height / cell)), s = img.data;
  const P = [plane(w, h), plane(w, h), plane(w, h)], hist = new Uint32Array(256);
  for (let cy = 0; cy < h; cy++) for (let cx = 0; cx < w; cx++) {
    // Mean of the brighter part of each cell: ink is darker than paper, noise averages out
    const x0 = Math.min(cx * cell, img.width - cell), y0 = Math.min(cy * cell, img.height - cell);
    hist.fill(0); let n = 0;
    for (let y = y0; y < y0 + cell; y++) { let i = (y * img.width + x0) * 4; for (let x = 0; x < cell; x++, i += 4) { hist[(s[i] * 77 + s[i + 1] * 150 + s[i + 2] * 29) >> 8]++; n++; } }
    let cut = 255, c = 0; while (cut > 0 && (c += hist[cut]) < n * 0.4) cut--;
    let r = 0, g = 0, b = 0, m = 0;
    for (let y = y0; y < y0 + cell; y++) { let i = (y * img.width + x0) * 4; for (let x = 0; x < cell; x++, i += 4) if (((s[i] * 77 + s[i + 1] * 150 + s[i + 2] * 29) >> 8) >= cut) { r += s[i]; g += s[i + 1]; b += s[i + 2]; m++; } }
    const o = cy * w + cx; P[0].data[o] = r / m; P[1].data[o] = g / m; P[2].data[o] = b / m;
  }
  const lum = plane(w, h);
  for (let i = 0; i < w * h; i++) lum.data[i] = 0.3 * P[0].data[i] + 0.59 * P[1].data[i] + 0.11 * P[2].data[i];
  // Paper is the most common tint among the brighter cells
  const bright = boxBlur(extreme(lum, Math.round(w * 0.12), 1), Math.round(w * 0.1), 2);
  const bins = new Map();
  for (let i = 0; i < w * h; i++) {
    if (lum.data[i] < bright.data[i] * 0.72 || lum.data[i] < 25) continue;
    const t = P[0].data[i] + P[1].data[i] + P[2].data[i], k = Math.round(P[0].data[i] / t * 60) * 1000 + Math.round(P[2].data[i] / t * 60);
    const e = bins.get(k) || [0, 0, 0]; e[0]++; e[1] += P[0].data[i] / t; e[2] += P[2].data[i] / t; bins.set(k, e);
  }
  let top = null; for (const e of bins.values()) if (!top || e[0] > top[0]) top = e;
  const tint = top ? [top[1] / top[0], top[2] / top[0]] : [1 / 3, 1 / 3];
  // A cell counts as paper when it has the paper tint and is not far darker than its surroundings
  const ok = new Uint8Array(w * h), rs = plane(w, h), bs = plane(w, h);
  for (let i = 0; i < w * h; i++) { const t = P[0].data[i] + P[1].data[i] + P[2].data[i] + 1; rs.data[i] = P[0].data[i] / t; bs.data[i] = P[2].data[i] / t; }
  let good = 0, tr = null, tb = null;
  // The first pass uses one tint for the page, the second lets it drift, as it does near a book spine or under mixed lamps
  for (const base of [0.032, 0.017]) {
    good = 0;
    for (let i = 0; i < w * h; i++) {
      const t = P[0].data[i] + P[1].data[i] + P[2].data[i] + 1, d = Math.hypot(rs.data[i] - (tr ? tr[i] : tint[0]), bs.data[i] - (tb ? tb[i] : tint[1]));
      ok[i] = d < base + 1.6 / t && lum.data[i] > bright.data[i] * 0.3 ? 1 : 0; // dark cells have noisy colour
      good += ok[i];
    }
    if (tr || good < w * h * 0.1) break;
    const r = Math.max(2, Math.round(Math.max(w, h) * 0.07)), k = boxBlur({ data: Float32Array.from(ok), width: w, height: h }, r, 2).data;
    const local = (p, all) => { const m = boxBlur({ data: p.data.map((v, i) => ok[i] ? v : 0), width: w, height: h }, r, 2).data; return m.map((v, i) => k[i] > 0.15 ? v / k[i] : all); };
    tr = local(rs, tint[0]); tb = local(bs, tint[1]);
  }
  if (good < w * h * 0.1) ok.fill(1);
  else {
    // Off-tint paper that runs off the page is a spine or a page stack, not a picture: light it like paper
    const queue = [];
    const visit = i => { if (ok[i]) return; const d = Math.hypot(rs.data[i] - tint[0], bs.data[i] - tint[1]); if (d < 0.075 && lum.data[i] > bright.data[i] * 0.35) { ok[i] = 1; queue.push(i); } };
    for (let x = 0; x < w; x++) { visit(x); visit((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { visit(y * w); visit(y * w + w - 1); }
    while (queue.length) { const i = queue.pop(), x = i % w; if (x) visit(i - 1); if (x < w - 1) visit(i + 1); if (i >= w) visit(i - w); if (i < w * (h - 1)) visit(i + w); }
    // Settle lone cells by majority so that a tinted table row is treated as one piece
    const near = boxBlur({ data: Float32Array.from(ok), width: w, height: h }, 2, 1).data;
    for (let i = 0; i < w * h; i++) ok[i] = near[i] > 0.5 ? 1 : 0;
  }
  const planes = P.map(p => {
    const c = close(p, 2), f = fillHoles(c, ok);
    return boxBlur(f, 1, 2);
  });
  return { planes, cell, tint, ok, width: w, height: h };
}

/** Fill cells that are not paper from their paper neighbours, coarse to fine. */
function fillHoles(p, ok) {
  const levels = [{ v: p.data.map((v, i) => ok[i] ? v : 0), k: Float32Array.from(ok), w: p.width, h: p.height }];
  while (levels[levels.length - 1].w > 2 || levels[levels.length - 1].h > 2) {
    const a = levels[levels.length - 1], w = Math.ceil(a.w / 2), h = Math.ceil(a.h / 2), v = new Float32Array(w * h), k = new Float32Array(w * h);
    for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) { const i = y * a.w + x, o = (y >> 1) * w + (x >> 1); v[o] += a.v[i] * a.k[i]; k[o] += a.k[i]; }
    for (let i = 0; i < w * h; i++) { if (k[i]) v[i] /= k[i]; k[i] = Math.min(1, k[i]); }
    levels.push({ v, k, w, h });
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const a = levels[l], b = levels[l + 1];
    for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
      const i = y * a.w + x; if (a.k[i] >= 1) continue;
      const fx = clamp((x - 0.5) / 2, 0, b.w - 1), fy = clamp((y - 0.5) / 2, 0, b.h - 1), xi = Math.min(Math.max(0, b.w - 2), fx | 0), yi = Math.min(Math.max(0, b.h - 2), fy | 0);
      const ax = fx - xi, ay = fy - yi, x1 = Math.min(b.w - 1, xi + 1), y1 = Math.min(b.h - 1, yi + 1);
      const m = (b.v[yi * b.w + xi] * (1 - ax) + b.v[yi * b.w + x1] * ax) * (1 - ay) + (b.v[y1 * b.w + xi] * (1 - ax) + b.v[y1 * b.w + x1] * ax) * ay;
      a.v[i] = a.v[i] * a.k[i] + m * (1 - a.k[i]);
    }
  }
  return { data: levels[0].v, width: p.width, height: p.height };
}

/** White paper, even light, colours kept. Changes the image in place and returns it. */
export function cleanLight(img, { gray = false, strength = 1 } = {}) {
  const paper = paperOf(img), { planes, cell, width: w, height: h } = paper, s = img.data;
  const [R, G, B] = planes.map(p => p.data);
  // Pictures and solid colour areas get a gentle curve, writing gets a strong one
  const art = boxBlur(extreme({ data: Float32Array.from(paper.ok, v => 1 - v), width: w, height: h }, 1, -1), 1, 1);
  const grown = boxBlur(extreme({ data: art.data.map(v => v > 0.3 ? 1 : 0), width: w, height: h }, 2, 1), 1, 1).data;
  // First pass finds how dark the ink gets, so that pencil and pen both end up readable
  const hist = new Uint32Array(256);
  let soft = 0;
  const row = (y, fn) => {
    const gy = clamp((y + 0.5) / cell - 0.5, 0, h - 1), yi = Math.min(h - 2, gy | 0), ay = gy - yi;
    for (let x = 0; x < img.width; x++) {
      const gx = clamp((x + 0.5) / cell - 0.5, 0, w - 1), xi = Math.min(w - 2, gx | 0), ax = gx - xi, k = yi * w + xi;
      const a = (1 - ax) * (1 - ay), b = ax * (1 - ay), c = (1 - ax) * ay, d = ax * ay;
      soft = grown[k] * a + grown[k + 1] * b + grown[k + w] * c + grown[k + w + 1] * d;
      fn((y * img.width + x) * 4, R[k] * a + R[k + 1] * b + R[k + w] * c + R[k + w + 1] * d, G[k] * a + G[k + 1] * b + G[k + w] * c + G[k + w + 1] * d, B[k] * a + B[k + 1] * b + B[k + w] * c + B[k + w + 1] * d);
    }
  };
  const step = Math.max(1, Math.floor(img.height / 400));
  for (let y = 0; y < img.height; y += step) row(y, (i, r, g, b) => { if (soft < 0.5) hist[Math.min(255, (0.3 * s[i] / r + 0.59 * s[i + 1] / g + 0.11 * s[i + 2] / b) * 255 | 0)]++; });
  let total = 0, inkN = 0; for (let i = 0; i < 256; i++) { total += hist[i]; if (i < 200) inkN += hist[i]; }
  let black = 0, c = 0; const want = Math.max(total * 0.0015, inkN * 0.12); while (black < 160 && (c += hist[black]) < want) black++;
  const lo = clamp(black / 255, 0.02, 0.5) * strength, hi = 0.9;
  const curve = new Uint8ClampedArray(1025);
  for (let i = 0; i <= 1024; i++) { const v = i / 1024 * 1.25, t = clamp((v - lo) / (hi - lo), 0, 1); curve[i] = Math.round(255 * (t * 0.45 + (t * t * (3 - 2 * t)) * 0.55)); }
  const q = 1024 / 1.25;
  for (let y = 0; y < img.height; y++) row(y, (i, r, g, b) => {
    const rr = s[i] / r, gg = s[i + 1] / g, bb = s[i + 2] / b, l = 0.3 * rr + 0.59 * gg + 0.11 * bb;
    const m = curve[Math.min(1024, l * q | 0)];
    if (gray) { const v = soft ? m + (Math.min(255, l * 258) - m) * soft : m; s[i] = s[i + 1] = s[i + 2] = v; return; }
    // Move brightness along the curve and carry the colour with it
    const keep = 255 * Math.min(1.15, 0.55 + 1.2 * (1 - m / 255));
    let R1 = m + (rr - l) * keep, G1 = m + (gg - l) * keep, B1 = m + (bb - l) * keep;
    if (soft) { R1 += (rr * 252 - R1) * soft; G1 += (gg * 252 - G1) * soft; B1 += (bb * 252 - B1) * soft; }
    s[i] = R1; s[i + 1] = G1; s[i + 2] = B1;
  });
  trimEdges(img);
  return img;
}

/** Pure black and white, one byte per pixel (1 = ink). Expects an image that has been through cleanLight. */
export function toInk(img) {
  const w = img.width, h = img.height, g = plane(w, h), s = img.data;
  for (let i = 0; i < w * h; i++) g.data[i] = 0.3 * s[i * 4] + 0.59 * s[i * 4 + 1] + 0.11 * s[i * 4 + 2];
  const r = Math.max(6, Math.round(Math.max(w, h) / 140)), mean = boxBlur(g, r, 1);
  const sq = boxBlur({ data: g.data.map(v => v * v), width: w, height: h }, r, 1), ink = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const m = mean.data[i], sd = Math.sqrt(Math.max(0, sq.data[i] - m * m));
    ink[i] = g.data[i] < Math.min(205, m * (1 + 0.18 * (sd / 128 - 1))) && g.data[i] < 215 ? 1 : 0;
  }
  // Drop lone specks
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; if (ink[i] !== 1) continue;
    if (!(ink[i - 1] | ink[i + 1] | ink[i - w] | ink[i + w] | ink[i - w - 1] | ink[i - w + 1] | ink[i + w - 1] | ink[i + w + 1])) ink[i] = 0;
  }
  return { data: ink, width: w, height: h };
}

/** Slivers of table that peek in along the border turn white. Anything thicker is left alone. */
function trimEdges(img) {
  const { data: s, width: w, height: h } = img, lim = Math.round(Math.max(w, h) * 0.013), pad = Math.max(1, Math.round(lim / 9));
  const dark = i => s[i] + s[i + 1] + s[i + 2] < 690;
  const run = (start, step, len) => {
    let n = 0, clear = 0, last = 0;
    while (n < lim && n < len) { if (dark(start + n * step)) { last = n + 1; clear = 0; } else if (++clear > pad * 2) break; n++; }
    if (!last || n >= lim) return;
    for (let k = 0; k < Math.min(len, last + pad); k++) { const i = start + k * step; s[i] = s[i + 1] = s[i + 2] = 255; }
  };
  for (let y = 0; y < h; y++) { run(y * w * 4, 4, w); run((y * w + w - 1) * 4, -4, w); }
  for (let x = 0; x < w; x++) { run(x * 4, w * 4, h); run(((h - 1) * w + x) * 4, -w * 4, h); }
}
