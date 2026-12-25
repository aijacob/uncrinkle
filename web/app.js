import { createStage } from './stage.js';
import { readExif, focalPixels } from '../src/exif.js';
import { writePdf } from '../src/pdf.js';
import { cropBox, cropMesh, turnCrop } from '../src/crop.js';

const $ = id => document.getElementById(id), MAXPX = 16e6;
const kb = n => n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(1)} MB`;
const pages = []; let cur = null, uid = 0, demo = true, anim = 0, mode = null;

// ---- worker
const worker = new Worker(URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' })));
const jobs = new Map(); let jobId = 0;
worker.onmessage = ({ data }) => { const j = jobs.get(data.job); jobs.delete(data.job); if (j) data.error ? j.no(new Error(data.error)) : j.yes(data); };
worker.onerror = e => { for (const j of jobs.values()) j.no(new Error(e.message || 'The page engine stopped')); jobs.clear(); };
const ask = (msg, move = []) => new Promise((yes, no) => { const job = ++jobId; jobs.set(job, { yes, no }); worker.postMessage({ ...msg, job }, move); });

// ---- photos
async function openPhoto(blob) {
  const head = new Uint8Array(await blob.slice(0, 262144).arrayBuffer()), exif = readExif(head);
  let bmp;
  try { bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
  catch {
    // Some browsers open more formats through an image element
    bmp = await new Promise((yes, no) => { const i = new Image(), u = URL.createObjectURL(blob); i.onload = () => { yes(i); URL.revokeObjectURL(u); }; i.onerror = () => { URL.revokeObjectURL(u); no(new Error('unreadable')); }; i.src = u; });
  }
  const w0 = bmp.naturalWidth || bmp.width, h0 = bmp.naturalHeight || bmp.height, k = Math.min(1, Math.sqrt(MAXPX / (w0 * h0)));
  const c = document.createElement('canvas'); c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
  return { canvas: c, focal: focalPixels(exif.focal35, c.width, c.height) };
}
const small = (src, side) => { const k = Math.min(1, side / Math.max(src.width, src.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k)); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height); return c; };

/** Run a page through the worker. Only the newest request for a page is kept. */
async function run(p, fresh) {
  const ticket = p.ticket = (p.ticket || 0) + 1;
  p.busy = true; p.error = null; paint(p);
  try {
    const opts = { type: 'page', page: p.id, look: p.look, corners: p.corners, turn: p.turn, crop: p.crop };
    let r = fresh ? { stale: true } : await ask(opts);
    if (r.stale) {
      if (p.ticket !== ticket) return;
      const { canvas, focal } = await openPhoto(p.file);
      p.iw = canvas.width; p.ih = canvas.height; p.photo ||= small(canvas, 1500);
      paint(p);
      const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height); canvas.width = canvas.height = 0;
      r = await ask({ ...opts, focal, image: { data: d.data, width: d.width, height: d.height } }, [d.data.buffer]);
    }
    if (p.ticket !== ticket || p.gone) return;
    const c = document.createElement('canvas'); c.width = r.image.width; c.height = r.image.height; c.getContext('2d').putImageData(new ImageData(r.image.data, c.width, c.height), 0, 0);
    p.full = { scan: small(c, 1800), mesh: r.mesh, aspect: r.aspect };
    Object.assign(p, p.full, { page: r.page, info: r.info });
    if (opts.crop) { const b = cropBox(c.width, c.height, opts.crop), d = document.createElement('canvas'); d.width = b.w; d.height = b.h; d.getContext('2d').drawImage(c, -b.x, -b.y); Object.assign(p, { scan: small(d, 1800), mesh: cropMesh(r.mesh, opts.crop), aspect: r.aspect * (b.h / c.height) / (b.w / c.width) }); d.width = d.height = 0; }
    c.width = c.height = 0;
    p.found ||= r.info.corners;
  } catch (e) {
    if (p.ticket !== ticket) return;
    p.error = e.message === 'unreadable' ? `This browser can't open ${p.name}. If it is a HEIC photo, open this page in Safari or save the photo as JPEG.` : `Something went wrong with ${p.name}: ${e.message}`;
  }
  p.busy = later?.p === p; paint(p, true);
}

// ---- stage
let stage = null;
try { stage = createStage($('stage')); } catch { /* no WebGL: fall back to the scan alone */ }
document.querySelector('.scrub').hidden = !stage;
const plain = !stage && $('stage').getContext('2d'); let plainBox = null, shown = null;
function put(p) {
  shown = p;
  if (!p || !p.photo) return stage?.clear();
  if (mode === 'crop') p = { ...p, ...p.full, pad: 0.05 };
  if (stage) stage.show(p);
  else { const c = $('stage'), s = p.scan || p.photo; c.width = c.clientWidth; c.height = c.clientHeight; const k = Math.min(c.width / s.width, c.height / s.height) * 0.92; plainBox = { x: (1 - s.width * k / c.width) / 2, y: (1 - s.height * k / c.height) / 2, w: s.width * k / c.width, h: s.height * k / c.height }; plain.clearRect(0, 0, c.width, c.height); plain.drawImage(s, (c.width - s.width * k) / 2, (c.height - s.height * k) / 2, s.width * k, s.height * k); }
}
const setT = v => { $('t').value = Math.round(v * 1000); stage?.set(v); };
function unfold(from = 0, to = 1, ms = 1150) {
  cancelAnimationFrame(anim);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) return setT(to);
  let t0 = 0; const tick = now => { t0 ||= now; const k = Math.min(1, (now - t0) / ms); setT(from + (to - from) * k); if (k < 1) anim = requestAnimationFrame(tick); };
  anim = requestAnimationFrame(tick);
}
$('t').addEventListener('input', () => { cancelAnimationFrame(anim); stage?.set($('t').value / 1000); });

function say(p) {
  if (demo) return p.scan ? 'A phone photo of an old cookbook. Drag the slider.' : 'Working on a sample photo';
  if (!p.scan) return '';
  const i = p.info, bits = [];
  if (!i.found && !p.corners) bits.push('No page edges found, so the whole photo is used. Move the corners if that is wrong.');
  else { if (i.curl > 0.004) bits.push('curl flattened'); if (i.lines) bits.push(`${i.lines} lines straightened`); if (i.turned && p.turn == null) bits.push('turned upright'); }
  const s = bits.join(', '); return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Show the state of page p, if it is the one on screen, and refresh the lists. */
function paint(p, done) {
  if (p === cur) {
    $('busy').hidden = !p.busy || mode === 'crop'; $('busy').textContent = p.scan ? 'Updating' : 'Flattening';
    $('t').disabled = !p.scan || !stage;
    if (!p.busy || !p.scan || shown !== p) { const first = done && p.scan && !p.seen; put(p); if (first) { p.seen = true; setT(0); setTimeout(() => cur === p && !mode && unfold(), 250); } else if (!mode) setT(p.scan ? 1 : 0); }
    $('caption').textContent = mode ? HINT[mode] : p.busy && !demo ? '' : p.error || say(p);
    if (p.error) toast(p.error);
    for (const r of document.querySelectorAll('[name=look]')) r.checked = r.value === p.look;
    $('crop').disabled = !p.full; $('fix').hidden = !stage; $('fix').disabled = $('turn').disabled = !p.photo || (p.busy && !p.scan);
    if (mode && !p.busy) { if (mode === 'corners' && done && !p.corners) p.edit = fromInfo(p); $('reset').disabled = !(mode === 'crop' ? p.crop : p.corners); draw(); }
  }
  if (!demo) lists();
}
function lists() {
  const ol = $('pages'), focused = document.activeElement?.closest?.('#pages') ? cur : null;
  ol.replaceChildren(...pages.map((p, i) => {
    const li = document.createElement('li'), b = document.createElement('button'), n = document.createElement('span');
    b.type = 'button'; b.setAttribute('aria-label', `Page ${i + 1}, ${p.name}${p.busy ? ', working' : p.error ? ', could not be opened' : ''}`); if (p === cur) b.setAttribute('aria-current', 'true');
    if (p.scan || p.photo) b.append(small(p.scan || p.photo, 130)); n.className = 'n'; n.textContent = p.error ? '!' : i + 1; b.append(n); b.onclick = () => select(p); li.append(b);
    if (p === focused) queueMicrotask(() => b.focus());
    return li;
  }));
  const ready = pages.filter(p => p.page && !p.busy), waiting = pages.some(p => p.busy), i = pages.indexOf(cur);
  $('pdf').disabled = !ready.length || waiting; $('png').disabled = !cur?.page || cur.busy;
  $('pdf').textContent = ready.length > 1 ? `Save PDF, ${ready.length} pages` : 'Save PDF';
  $('size').textContent = waiting ? `Working on ${pages.filter(p => p.busy).length} of ${pages.length}` : ready.length ? `${kb(ready.reduce((s, p) => s + p.page.data.length + 420, 700))}, from ${kb(ready.reduce((s, p) => s + p.file.size, 0))} of photos` : '';
  $('all').hidden = !cur || pages.every(p => p.look === cur.look);
  $('earlier').hidden = $('later').hidden = pages.length < 2; $('earlier').disabled = i < 1; $('later').disabled = i < 0 || i >= pages.length - 1;
}
function select(p) { if (mode) stop(true); cancelAnimationFrame(anim); cur = p; paint(p); if (p.scan && !p.seen) { p.seen = true; setT(0); unfold(); } }

// ---- adding and queueing: one photo at a time keeps memory flat
const queue = []; let pumping = false;
async function pump() { if (pumping) return; pumping = true; while (queue.length) { const p = queue.shift(); if (!p.gone) await run(p, true); } pumping = false; }
const natural = new Intl.Collator(undefined, { numeric: true }).compare;
function add(files) {
  const list = [...files].filter(f => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|avif|bmp|gif|tiff?)$/i.test(f.name));
  if (!list.length) { if (files.length) toast([...files].some(f => /pdf$/i.test(f.type)) ? 'That is a PDF. uncrinkle works on photos.' : 'Those files are not photos.'); return; }
  list.sort((a, b) => natural(a.name, b.name));
  if (demo) { demo = false; if (cur) cur.gone = true; cur = null; document.body.classList.add('working'); for (const id of ['panel', 'tray', 'save']) $(id).hidden = false; $('intro').hidden = true; stage?.clear(); requestAnimationFrame(() => stage?.resize()); }
  const look = cur?.look || 'clean', made = list.map(file => ({ id: ++uid, file, name: file.name || 'photo.jpg', look, corners: null, crop: null, turn: null, busy: true }));
  pages.push(...made); queue.push(...made); select(made[0]); pump();
}
$('choose').onclick = $('more').onclick = () => $('file').click(); $('camera').onclick = () => $('shot').click();
for (const id of ['file', 'shot']) $(id).onchange = e => { add(e.target.files); e.target.value = ''; };
let depth = 0; const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; $('drop').hidden = false; } }); addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('dragover', e => hasFiles(e) && e.preventDefault()); addEventListener('drop', e => { if (!hasFiles(e)) return; e.preventDefault(); depth = 0; $('drop').hidden = true; add(e.dataTransfer.files); });
addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])]; if (f.length) add(f); });

// ---- options
for (const r of document.querySelectorAll('[name=look]')) r.onchange = () => { if (!cur) return; cur.look = r.value; if (cur.page || cur.error) run(cur); lists(); };
$('all').onclick = () => { for (const p of pages) if (p !== cur && p.look !== cur.look) { p.look = cur.look; if (p.page && !queue.includes(p)) { p.busy = true; queue.push(p); } } lists(); pump(); };
$('turn').onclick = () => { const c = cur; if (!c?.info) return; if (mode) stop(true); c.turn = ((c.turn ?? c.info.turned) + 1) % 4; if (c.crop) c.crop = turnCrop(c.crop); run(c, true); };
$('remove').onclick = () => { const i = pages.indexOf(cur); if (i < 0) return; if (mode) stop(true); cur.gone = true; pages.splice(i, 1); if (!pages.length) return location.reload(); select(pages[Math.min(i, pages.length - 1)]); };
const shift = d => { const i = pages.indexOf(cur), j = i + d; if (i < 0 || j < 0 || j >= pages.length) return; pages.splice(i, 1); pages.splice(j, 0, cur); lists(); };
$('earlier').onclick = () => shift(-1); $('later').onclick = () => shift(1);

// ---- crop and corners by hand: the same 4 corners and 4 sides, on the flat page or on the photo
const NS = 'http://www.w3.org/2000/svg', el = (n, a) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); return e; };
const PARTS = ['Top left corner', 'Top right corner', 'Bottom right corner', 'Bottom left corner', 'Top side', 'Right side', 'Bottom side', 'Left side'];
const KEYS = matchMedia('(pointer: coarse)').matches ? '' : ' Arrow keys work too.', HINT = { crop: `Drag any side or corner.${KEYS}`, corners: `Drag the sides and corners onto the page.${KEYS}` };
const SMALLEST = 0.04, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), inPhoto = (p, [x, y]) => [clamp(x, 0, p.iw), clamp(y, 0, p.ih)];
const handles = []; let later = null;
const fromInfo = p => (p.corners || p.info?.corners || [[0, 0], [p.iw, 0], [p.iw, p.ih], [0, p.ih]]).map(q => inPhoto(p, q));

function start(m) {
  if (!cur?.photo || (m === 'crop' ? !cur.full : !stage)) return;
  if (mode) stop(true);
  mode = m; cancelAnimationFrame(anim); cur.edit = m === 'crop' ? [...(cur.crop || [0, 0, 0, 0])] : fromInfo(cur);
  put(cur); setT(m === 'crop' ? 1 : 0); editing(); $('desk').scrollIntoView({ block: 'nearest' }); $('caption').textContent = HINT[m]; draw();
}
function stop(quiet) {
  const was = mode, held = $('editbar').contains(document.activeElement) || $('corners').contains(document.activeElement);
  mode = null; $('loupe').hidden = true; editing(); if (held) $(was === 'crop' ? 'crop' : 'fix').focus({ preventScroll: true });
  if (later) { clearTimeout(later.timer); const { p } = later; later = null; run(p); }
  if (quiet) return;
  $('caption').textContent = cur.busy ? '' : say(cur); put(cur);
  if (was === 'corners' && !cur.busy) unfold(); else setT(1);
}
function editing() {
  $('editbar').hidden = !mode; document.querySelector('.scrub').hidden = !!mode || !stage;
  if (mode) $('corners').removeAttribute('hidden'); else $('corners').setAttribute('hidden', '');
  $('corners').classList.toggle('crop', mode === 'crop'); $('crop').setAttribute('aria-pressed', mode === 'crop'); $('fix').setAttribute('aria-pressed', mode === 'corners');
  if (mode) { $('reset').textContent = mode === 'crop' ? 'Whole page' : 'Find corners again'; $('reset').disabled = !(mode === 'crop' ? cur.crop : cur.corners); }
}
$('crop').onclick = () => mode === 'crop' ? stop() : start('crop'); $('fix').onclick = () => mode === 'corners' ? stop() : start('corners'); $('done').onclick = () => stop();
$('reset').onclick = () => { if (mode === 'crop') { cur.edit = [0, 0, 0, 0]; draw(); apply(); } else { cur.corners = cur.found = null; uncrop(cur); run(cur, true); } };
addEventListener('keydown', e => { if (e.key === 'Escape' && mode) stop(); });

const units = () => mode === 'crop' ? [1, 1] : [cur.iw, cur.ih];
function toScreen([x, y]) { const b = mode === 'crop' ? stage ? stage.sheetBox : plainBox : stage.photoBox, [U, V] = units(); return [(b.x + x / U * b.w) * $('stage').clientWidth, (b.y + y / V * b.h) * $('stage').clientHeight]; }
function toUnits(dx, dy) { const [x0, y0] = toScreen([0, 0]), [U, V] = units(), [x1, y1] = toScreen([U, V]); return [dx / (x1 - x0) * U, dy / (y1 - y0) * V]; }
const shape = () => { if (mode !== 'crop') return cur.edit; const [t, r, b, l] = cur.edit; return [[l, t], [1 - r, t], [1 - r, 1 - b], [l, 1 - b]]; };

/** Move part k (0 to 3 corners, 4 to 7 sides) by dx, dy from where everything was. */
function nudge(k, dx, dy, was) {
  if (mode === 'crop') {
    for (const s of k < 4 ? [k, (k + 3) % 4] : [k - 4]) cur.edit[s] = clamp(was[s] + [dy, -dx, -dy, dx][s], 0, 1 - SMALLEST - was[(s + 2) % 4]);
  } else if (k < 4) cur.edit[k] = inPhoto(cur, [was[k][0] + dx, was[k][1] + dy]);
  else {
    // A side slides along its two neighbours, so the other three sides stay on the paper
    const i = k - 4, j = (i + 1) % 4, a = was[i], b = was[j], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = [(a[1] - b[1]) / len, (b[0] - a[0]) / len], off = dx * n[0] + dy * n[1];
    const slide = (p, q) => { const d = [p[0] - q[0], p[1] - q[1]], along = d[0] * n[0] + d[1] * n[1]; return inPhoto(cur, Math.abs(along) < Math.hypot(...d) * 0.3 ? [p[0] + n[0] * off, p[1] + n[1] * off] : [p[0] + d[0] * off / along, p[1] + d[1] * off / along]); };
    cur.edit[i] = slide(a, was[(i + 3) % 4]); cur.edit[j] = slide(b, was[(i + 2) % 4]);
  }
}
const copyEdit = () => cur.edit.map(v => Array.isArray(v) ? [...v] : v);

function build(svg) {
  svg.append(el('path', { class: 'shade' }), el('polygon', {}));
  for (const k of [4, 5, 6, 7, 0, 1, 2, 3]) {
    const h = handles[k] = el('g', { tabindex: 0, role: 'button', 'aria-label': PARTS[k] });
    if (k < 4) h.append(el('circle', { r: 24, class: 'hit' }), el('circle', { r: 10 })); else h.append(el('line', {}), el('line', { class: 'edge' }), el('line', { class: 'grip' }));
    let from = null;
    h.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); h.setPointerCapture(e.pointerId); h.focus({ preventScroll: true }); from = { x: e.clientX, y: e.clientY, was: copyEdit(), moved: false }; });
    h.addEventListener('pointermove', e => { if (!from || !mode) return; from.moved = true; nudge(k, ...toUnits(e.clientX - from.x, e.clientY - from.y), from.was); draw(); const r = svg.getBoundingClientRect(); loupe(k, e.clientX - r.left, e.clientY - r.top); });
    const end = () => { const f = from; from = null; $('loupe').hidden = true; if (f?.moved && mode) apply(); };
    h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
    let wait = 0; h.addEventListener('keydown', e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault(); const s = units()[0] * (e.shiftKey ? 0.02 : 0.003); nudge(k, d[0] * s, d[1] * s, copyEdit()); draw(); clearTimeout(wait); if (mode === 'crop') apply(); else wait = setTimeout(apply, 600); });
    svg.append(h);
  }
}
function draw() {
  if (!mode) return;
  const svg = $('corners'); if (!svg.firstChild) build(svg);
  const pts = shape().map(toScreen), crop = mode === 'crop', ring = q => 'M' + q.map(p => p.join()).join('L') + 'Z';
  svg.querySelector('.shade').setAttribute('d', crop ? ring([[0, 0], [1, 0], [1, 1], [0, 1]].map(toScreen)) + ring(pts) : '');
  svg.querySelector('polygon').setAttribute('points', pts.map(p => p.join()).join(' '));
  handles.forEach((h, k) => {
    h.style.cursor = crop ? ['nwse-resize', 'nesw-resize', 'nwse-resize', 'nesw-resize', 'ns-resize', 'ew-resize', 'ns-resize', 'ew-resize'][k] : 'grab';
    if (k < 4) return h.setAttribute('transform', `translate(${pts[k][0]} ${pts[k][1]})`);
    const a = pts[k - 4], b = pts[(k - 3) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, g = Math.min(17, len * 0.16) / len, at = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    [...h.children].forEach((l, i) => { const [p, q] = i ? [at(0.5 - g), at(0.5 + g)] : [a, b]; for (const [n, v] of [['x1', p[0]], ['y1', p[1]], ['x2', q[0]], ['y2', q[1]]]) l.setAttribute(n, v); });
  });
}
/** A magnified look at the spot under the finger. */
function loupe(k, px, py) {
  const c = $('loupe'), g = c.getContext('2d'), [U, V] = units(), src = mode === 'crop' ? cur.full.scan : cur.photo, s = 44, W = $('stage').clientWidth;
  let p = shape()[k % 4];
  if (k > 3) { const q = shape()[(k - 3) % 4], A = toScreen(p), B = toScreen(q), d = [B[0] - A[0], B[1] - A[1]], t = clamp(((px - A[0]) * d[0] + (py - A[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1), 0, 1); p = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; }
  const [x, y] = toScreen(p);
  c.hidden = false; g.fillStyle = '#174539'; g.fillRect(0, 0, 132, 132); g.drawImage(src, p[0] / U * src.width - s / 2, p[1] / V * src.height - s / 2, s, s, 0, 0, 132, 132);
  g.strokeStyle = '#ffd034'; g.lineWidth = 2; g.beginPath(); g.moveTo(66, 46); g.lineTo(66, 86); g.moveTo(46, 66); g.lineTo(86, 66); g.stroke();
  c.style.left = `${Math.min(W - 138, Math.max(0, x < W / 2 ? x + 36 : x - 174))}px`; c.style.top = `${Math.max(0, y - 150)}px`;
}
const good = c => { let s = 0; for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4], d = c[(i + 2) % 4], z = (b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0]); if (Math.abs(z) < 400 || (s && Math.sign(z) !== s)) return false; s = Math.sign(z); } return true; };
const uncrop = p => { if (p.crop) { p.crop = null; toast('The page edges changed, so the crop was cleared.'); } };
function apply() {
  if (!mode) return;
  if (mode === 'crop') {
    // Wait for a pause, so that several quick drags make one update
    const p = cur; p.crop = p.edit.some(v => v > 0.0005) ? [...p.edit] : null; $('reset').disabled = !p.crop;
    clearTimeout(later?.timer); later = { p, timer: setTimeout(() => { later = null; run(p); }, 350) }; p.busy = true; return paint(p);
  }
  if (!good(cur.edit)) return toast('Those corners cross over. Keep them in order around the page.');
  cur.corners = copyEdit(); uncrop(cur); $('reset').disabled = false; run(cur, true);
}

// ---- saving
function give(bytes, name, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
const stem = n => n.replace(/\.[^.]+$/, '') || 'scan';
$('pdf').onclick = () => { const r = pages.filter(p => p.page), name = r.length > 1 ? 'scan' : stem(r[0].name); give(writePdf(r.map(p => p.page), { title: name }), `${name}.pdf`, 'application/pdf'); };
$('png').onclick = async () => { const p = cur; $('png').disabled = true; try { let r = await ask({ type: 'png', page: p.id, look: p.look, crop: p.crop }); if (r.stale) { await run(p, true); r = await ask({ type: 'png', page: p.id, look: p.look, crop: p.crop }); } give(r.bytes, `${stem(p.name)}.png`, 'image/png'); } catch (e) { toast(e.message); } lists(); };

let toastTimer = 0;
function toast(t) { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 7000); }
let sizing = 0; new ResizeObserver(() => { cancelAnimationFrame(sizing); sizing = requestAnimationFrame(() => { stage ? stage.resize() : cur && put(cur); draw(); }); }).observe($('stagewrap'));

// ---- the sample on the front page runs through the same engine
(async () => {
  const bin = atob(SAMPLE), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  const p = { id: ++uid, file: new Blob([b], { type: 'image/jpeg' }), name: 'cookbook.jpg', look: 'clean', corners: null, turn: null };
  cur = p; await run(p, true);
})();
globalThis.uncrinkleState = () => ({ demo, pages: pages.map(p => ({ name: p.name, busy: p.busy, error: p.error, look: p.look, bytes: p.page?.data.length, info: p.info, aspect: p.aspect, crop: p.crop })), current: pages.indexOf(cur), t: stage?.t });
