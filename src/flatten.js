// Work out where every point of the flat page sits in the photo.
// A map is { aspect: height / width, at(u, v) -> [x, y] } with u and v running 0 to 1 across the flat page.
import { solve, clamp, robustPoly } from './ops.js';

/** Homography taking the unit square (tl, tr, br, bl) to four points. */
export function homography(c) {
  const A = [], b = [], uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (let i = 0; i < 4; i++) {
    const [u, v] = uv[i], [x, y] = c[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
  }
  const h = solve(A, b);
  return h && [...h, 1];
}
const project = (H, u, v) => { const w = H[6] * u + H[7] * v + H[8]; return [(H[0] * u + H[1] * v + H[2]) / w, (H[3] * u + H[4] * v + H[5]) / w]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(...a); return a.map(v => v / l); };

/** Common paper shapes: A series, US Letter, US Legal, bank card, square. */
const SHAPES = [Math.SQRT2, 11 / 8.5, 14 / 8.5, 85.6 / 53.98, 1];
export function snapAspect(a) {
  const tall = a >= 1 ? a : 1 / a;
  let best = tall, d = 0.035;
  for (const s of SHAPES) if (Math.abs(tall / s - 1) < d) { d = Math.abs(tall / s - 1); best = s; }
  return a >= 1 ? best : 1 / best;
}

export function wholeMap(img) {
  const w = img.width - 1, h = img.height - 1;
  return { aspect: img.height / img.width, at: (u, v) => [u * w, v * h], curl: 0 };
}

/** Flat sheet seen at an angle. */
export function quadMap(corners, img, focal) {
  const pose = findPose(corners, img, focal);
  return { aspect: snapAspect(pose.aspect), at: (u, v) => project(pose.H, u, v), curl: 0, pose };
}

/**
 * The camera position follows from the four corners, because opposite sides of a sheet are parallel.
 * Focal length: from the corners when the angle is steep enough, else from the photo's own data, else a typical phone.
 */
function findPose(corners, img, focal) {
  const cx = img.width / 2, cy = img.height / 2, long = Math.max(img.width, img.height);
  const H = homography(corners.map(p => [p[0] - cx, p[1] - cy]));
  const h1 = [H[0], H[3], H[6]], h2 = [H[1], H[4], H[7]], h3 = [H[2], H[5], 1];
  let f = focal || 0.77 * long;
  if (!focal) {
    const denom = h1[2] * h2[2], est = -(h1[0] * h2[0] + h1[1] * h2[1]) / denom;
    if (Math.abs(h1[2]) > 0.09 && Math.abs(h2[2]) > 0.09 && est > 0) { const g = Math.sqrt(est) / long; if (g > 0.55 && g < 1.5) f = g * long; }
  }
  const a = [h1[0] / f, h1[1] / f, h1[2]], b = [h2[0] / f, h2[1] / f, h2[2]], t = [h3[0] / f, h3[1] / f, h3[2]];
  const wide = Math.hypot(...a), tall = Math.hypot(...b);
  const X = unit(a), k = dot(b, X), Y = unit(b.map((v, i) => v - k * X[i])), N = cross3(X, Y);
  return { H: homography(corners), aspect: tall / wide, wide, tall, X, Y, N, t, f, cx, cy };
}

/** Curled sheet: recover its cross section in 3D from the two bent edges, then roll it out flat. */
export function curlMap(page, img, focal) {
  const flat = quadMap(page.corners, img, focal);
  if (!page.edges) return flat;
  const inv = homography(page.corners), bent = {};
  for (const k of ['top', 'right', 'bottom', 'left']) {
    // How far each edge strays from straight, as a share of the page
    const e = page.edges[k], a = e[0], b = e[e.length - 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    bent[k] = Math.max(...e.map(p => Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / len)) / len;
  }
  const h = Math.max(bent.top, bent.bottom), v = Math.max(bent.left, bent.right);
  if (!inv || Math.max(h, v) < 0.004) return flat;
  const roll = h >= v ? rollOut(flat.pose, page.edges.top, page.edges.bottom, page.edges.left, page.edges.right, false)
    : rollOut(flat.pose, page.edges.left, page.edges.right, page.edges.top, page.edges.bottom, true);
  return roll || flat;
}

function rollOut(pose, e0, e1, s0, s1, turned) {
  const { t, f, cx, cy, N } = pose;
  // A runs along the bent edges, R along the straight rulings
  const A = turned ? pose.Y : pose.X, R = turned ? pose.X : pose.Y;
  const long = turned ? pose.tall : pose.wide, rule = turned ? pose.wide : pose.tall;
  const ray = p => [(p[0] - cx) / f, (p[1] - cy) / f, 1];
  const hit = (p, fixed, off, a, b) => {
    // Where the line of sight through p meets the plane "distance along `fixed` equals off"
    const d = ray(p), M = [0, 1, 2].map(i => [a[i], b[i], -d[i]]);
    return solve(M, [0, 1, 2].map(i => -t[i] - off * fixed[i]));
  };
  const profile = (edge, off) => {
    const q = edge.map(p => hit(p, R, off, A, N));
    if (q.some(p => !p)) return null;
    const s = [0];
    for (let i = 1; i < q.length; i++) s.push(s[i - 1] + Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]));
    const total = s[s.length - 1];
    if (!(total < long * 1.6) || q.some(p => Math.abs(p[1]) > long * 0.4)) return null;
    return { total, at: u => { const w = u * total; let i = 1; while (i < s.length - 1 && s[i] < w) i++; const k = clamp((w - s[i - 1]) / (s[i] - s[i - 1] || 1), -1, 2); return [0, 1].map(j => q[i - 1][j] + (q[i][j] - q[i - 1][j]) * k); } };
  };
  const p0 = profile(e0, 0), p1 = profile(e1, rule);
  if (!p0 || !p1 || Math.max(p0.total, p1.total) / Math.min(p0.total, p1.total) > 1.25) return null;
  const toImage = (a, r, z) => {
    const P = [0, 1, 2].map(i => t[i] + a * A[i] + r * R[i] + z * N[i]);
    return [P[0] / P[2] * f + cx, P[1] / P[2] * f + cy];
  };
  // Small leftovers of the straight sides, e.g. a torn or folded edge
  const sideFit = (edge, u) => {
    const [a0, z0] = p0.at(u), [a1, z1] = p1.at(u);
    const pts = edge.map((p, i) => { const g = i / (edge.length - 1), m = toImage(a0 + (a1 - a0) * g, rule * g, z0 + (z1 - z0) * g); return { g, m }; });
    const A0 = edge[0], B0 = edge[edge.length - 1], len = Math.hypot(B0[0] - A0[0], B0[1] - A0[1]) || 1, n = [-(B0[1] - A0[1]) / len, (B0[0] - A0[0]) / len];
    const ds = pts.map((o, i) => (edge[i][0] - o.m[0]) * n[0] + (edge[i][1] - o.m[1]) * n[1]);
    const fit = robustPoly(pts.map(o => o.g), ds, pts.map(() => 1), 4, len * 0.004);
    return g => { const d = clamp(fit(g), -len * 0.05, len * 0.05); return [d * n[0], d * n[1]]; };
  };
  const f0 = sideFit(s0, 0), f1 = sideFit(s1, 1);
  const total = (p0.total + p1.total) / 2;
  const at = (u, v) => {
    const a = turned ? v : u, r = turned ? u : v;
    const [x0, z0] = p0.at(a), [x1, z1] = p1.at(a);
    const p = toImage(x0 + (x1 - x0) * r, rule * r, z0 + (z1 - z0) * r), d0 = f0(r), d1 = f1(r);
    return [p[0] + (1 - a) * d0[0] + a * d1[0], p[1] + (1 - a) * d0[1] + a * d1[1]];
  };
  return { aspect: snapAspect(turned ? total / rule : rule / total), at, curl: Math.max(p0.total, p1.total) / long - 1, pose };
}

/** Turn a map by quarter turns clockwise. */
export function turnMap(map, quarters) {
  const q = ((quarters % 4) + 4) % 4;
  if (!q) return map;
  const at = [null, (u, v) => map.at(v, 1 - u), (u, v) => map.at(1 - u, 1 - v), (u, v) => map.at(1 - v, u)][q];
  return { ...map, at, aspect: q % 2 ? 1 / map.aspect : map.aspect };
}

/** Sample a map on a grid so that it is cheap to evaluate for every pixel. */
export function meshOf(map, cols = 129, rows = 129) {
  const xs = new Float32Array(cols * rows), ys = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const p = map.at(i / (cols - 1), j / (rows - 1)); xs[j * cols + i] = p[0]; ys[j * cols + i] = p[1]; }
  const at = (u, v) => {
    const x = clamp(u, 0, 1) * (cols - 1), y = clamp(v, 0, 1) * (rows - 1), i = Math.min(cols - 2, x | 0), j = Math.min(rows - 2, y | 0), a = x - i, b = y - j, k = j * cols + i;
    const mix = d => (d[k] * (1 - a) + d[k + 1] * a) * (1 - b) + (d[k + cols] * (1 - a) + d[k + cols + 1] * a) * b;
    return [mix(xs), mix(ys)];
  };
  return { ...map, at, mesh: { xs, ys, cols, rows } };
}

/** How many photo pixels the page covers, used to choose the output size. */
export function mapSize(map) {
  const len = (f) => { let s = 0, p = f(0); for (let i = 1; i <= 24; i++) { const q = f(i / 24); s += Math.hypot(q[0] - p[0], q[1] - p[1]); p = q; } return s; };
  return { width: 1 + Math.max(len(t => map.at(t, 0.1)), len(t => map.at(t, 0.5)), len(t => map.at(t, 0.9))), height: 1 + Math.max(len(t => map.at(0.1, t)), len(t => map.at(0.5, t)), len(t => map.at(0.9, t))) };
}

/** Draw the flat page. Averages when shrinking, uses a sharp cubic filter otherwise. */
export function render(img, map, width, height) {
  const { xs, ys, cols, rows } = (map.mesh ? map : meshOf(map)).mesh;
  let src = img, sx = 1;
  const size = mapSize(map), ratio = Math.min(size.width / width, size.height / height);
  if (ratio >= 1.9) { const k = Math.floor(ratio + 0.1); src = halve(img, k); sx = 1 / k; }
  const out = new Uint8ClampedArray(width * height * 4), S = src.data, W = src.width, H = src.height;
  const lut = cubicTable();
  for (let y = 0; y < height; y++) {
    const gy = height > 1 ? y / (height - 1) * (rows - 1) : 0, j = Math.min(rows - 2, gy | 0), b = gy - j;
    let o = y * width * 4;
    for (let x = 0; x < width; x++, o += 4) {
      const gx = width > 1 ? x / (width - 1) * (cols - 1) : 0, i = Math.min(cols - 2, gx | 0), a = gx - i, k = j * cols + i;
      const w0 = (1 - a) * (1 - b), w1 = a * (1 - b), w2 = (1 - a) * b, w3 = a * b;
      let px = xs[k] * w0 + xs[k + 1] * w1 + xs[k + cols] * w2 + xs[k + cols + 1] * w3;
      let py = ys[k] * w0 + ys[k + 1] * w1 + ys[k + cols] * w2 + ys[k + cols + 1] * w3;
      px = (px + 0.5) * sx - 0.5; py = (py + 0.5) * sx - 0.5;
      const ix = Math.floor(px), iy = Math.floor(py), fx = ((px - ix) * 64) | 0, fy = ((py - iy) * 64) | 0;
      let r = 0, g = 0, bl = 0;
      if (ix >= 1 && iy >= 1 && ix < W - 2 && iy < H - 2) {
        for (let m = 0; m < 4; m++) {
          const wy = lut[fy * 4 + m]; let q = ((iy + m - 1) * W + ix - 1) * 4, rr = 0, gg = 0, bb = 0;
          for (let n = 0; n < 4; n++, q += 4) { const wx = lut[fx * 4 + n]; rr += S[q] * wx; gg += S[q + 1] * wx; bb += S[q + 2] * wx; }
          r += rr * wy; g += gg * wy; bl += bb * wy;
        }
      } else {
        const q = (clamp(Math.round(py), 0, H - 1) * W + clamp(Math.round(px), 0, W - 1)) * 4;
        r = S[q]; g = S[q + 1]; bl = S[q + 2];
      }
      out[o] = r; out[o + 1] = g; out[o + 2] = bl; out[o + 3] = 255;
    }
  }
  return { data: out, width, height };
}
let table = null;
function cubicTable() {
  if (table) return table;
  table = new Float32Array(65 * 4);
  for (let i = 0; i <= 64; i++) { const t = i / 64, a = -0.5; table.set([a * t * (1 - t) ** 2, (a + 2) * t ** 3 - (a + 3) * t * t + 1, (a + 2) * (1 - t) ** 3 - (a + 3) * (1 - t) ** 2 + 1, a * (1 - t) * t * t], i * 4); }
  return table;
}
function halve(img, k) {
  const w = Math.floor(img.width / k), h = Math.floor(img.height / k), out = new Uint8ClampedArray(w * h * 4), s = img.data, n = k * k;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let yy = 0; yy < k; yy++) { let i = ((y * k + yy) * img.width + x * k) * 4; for (let xx = 0; xx < k; xx++, i += 4) { r += s[i]; g += s[i + 1]; b += s[i + 2]; } }
    const o = (y * w + x) * 4; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
  }
  return { data: out, width: w, height: h };
}
