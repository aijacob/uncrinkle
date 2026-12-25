import { createStage } from './stage.js';
import { readExif, focalPixels } from '../src/exif.js';
import { writePdf } from '../src/pdf.js';

const $ = id => document.getElementById(id), MAXPX = 16e6;
const kb = n => n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(1)} MB`;
const pages = []; let cur = null, uid = 0, demo = true, anim = 0, fixing = false;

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
    const opts = { type: 'page', page: p.id, look: p.look, corners: p.corners, turn: p.turn };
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
    p.scan = small(c, 1800); c.width = c.height = 0;
    Object.assign(p, { page: r.page, info: r.info, mesh: r.mesh, aspect: r.aspect });
    p.found ||= r.info.corners;
  } catch (e) {
    if (p.ticket !== ticket) return;
    p.error = e.message === 'unreadable' ? `This browser can't open ${p.name}. If it is a HEIC photo, open this page in Safari or save the photo as JPEG.` : `Something went wrong with ${p.name}: ${e.message}`;
  }
  p.busy = false; paint(p, true);
}

// ---- stage
let stage = null;
try { stage = createStage($('stage')); } catch { /* no WebGL: fall back to the scan alone */ }
document.querySelector('.scrub').hidden = !stage;
const plain = !stage && $('stage').getContext('2d');
function put(p) {
  if (!p || !p.photo) return stage?.clear();
  if (stage) stage.show(p);
  else { const c = $('stage'), s = p.scan || p.photo; c.width = c.clientWidth; c.height = c.clientHeight; const k = Math.min(c.width / s.width, c.height / s.height) * 0.96; plain.clearRect(0, 0, c.width, c.height); plain.drawImage(s, (c.width - s.width * k) / 2, (c.height - s.height * k) / 2, s.width * k, s.height * k); }
}
const setT = v => { $('t').value = Math.round(v * 1000); stage?.set(v); };
function unfold(from = 0, to = 1, ms = 1150) {
  cancelAnimationFrame(anim);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) return setT(to);
  let t0 = 0; const tick = now => { t0 ||= now; const k = Math.min(1, (now - t0) / ms); setT(from + (to - from) * k); if (k < 1) anim = requestAnimationFrame(tick); };
  anim = requestAnimationFrame(tick);
}
$('t').addEventListener('input', () => { cancelAnimationFrame(anim); if (fixing) stopFixing(); stage?.set($('t').value / 1000); });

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
    $('busy').hidden = !p.busy; $('busy').textContent = p.scan ? 'Updating' : 'Flattening';
    $('t').disabled = !p.scan || !stage;
    if (!p.busy || !p.scan) { const first = done && p.scan && !p.seen; put(p); if (first) { p.seen = true; setT(0); setTimeout(() => cur === p && !fixing && unfold(), 250); } else if (!fixing) setT(p.scan ? 1 : 0); }
    $('caption').textContent = p.busy && !demo ? '' : p.error || say(p);
    if (p.error) toast(p.error);
    for (const r of document.querySelectorAll('[name=look]')) r.checked = r.value === p.look;
    $('auto').hidden = !p.corners; $('fix').hidden = !stage; $('fix').disabled = $('turn').disabled = !p.photo || (p.busy && !p.scan);
    if (fixing && !p.busy) drawCorners();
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
function select(p) { if (fixing) stopFixing(true); cancelAnimationFrame(anim); cur = p; paint(p); if (p.scan && !p.seen) { p.seen = true; setT(0); unfold(); } }

// ---- adding and queueing: one photo at a time keeps memory flat
const queue = []; let pumping = false;
async function pump() { if (pumping) return; pumping = true; while (queue.length) { const p = queue.shift(); if (!p.gone) await run(p, true); } pumping = false; }
const natural = new Intl.Collator(undefined, { numeric: true }).compare;
function add(files) {
  const list = [...files].filter(f => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|avif|bmp|gif|tiff?)$/i.test(f.name));
  if (!list.length) { if (files.length) toast([...files].some(f => /pdf$/i.test(f.type)) ? 'That is a PDF. uncrinkle works on photos.' : 'Those files are not photos.'); return; }
  list.sort((a, b) => natural(a.name, b.name));
  if (demo) { demo = false; if (cur) cur.gone = true; cur = null; document.body.classList.add('working'); for (const id of ['panel', 'tray', 'save']) $(id).hidden = false; $('intro').hidden = true; stage?.clear(); requestAnimationFrame(() => stage?.resize()); }
  const look = cur?.look || 'clean', made = list.map(file => ({ id: ++uid, file, name: file.name || 'photo.jpg', look, corners: null, turn: null, busy: true }));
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
$('turn').onclick = () => { const c = cur; if (!c?.info) return; c.turn = ((c.turn ?? c.info.turned) + 1) % 4; run(c, true); };
$('remove').onclick = () => { const i = pages.indexOf(cur); if (i < 0) return; if (fixing) stopFixing(true); cur.gone = true; pages.splice(i, 1); if (!pages.length) return location.reload(); select(pages[Math.min(i, pages.length - 1)]); };
const shift = d => { const i = pages.indexOf(cur), j = i + d; if (i < 0 || j < 0 || j >= pages.length) return; pages.splice(i, 1); pages.splice(j, 0, cur); lists(); };
$('earlier').onclick = () => shift(-1); $('later').onclick = () => shift(1);
$('auto').onclick = () => { cur.corners = null; cur.found = null; run(cur, true); };

// ---- corners by hand
const NS = 'http://www.w3.org/2000/svg', el = (n, a) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); return e; };
const NAMES = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];
$('fix').onclick = () => fixing ? stopFixing() : startFixing();
function startFixing() { if (!cur?.photo || !stage) return; fixing = true; $('fix').setAttribute('aria-pressed', 'true'); $('fix').textContent = 'Done'; cancelAnimationFrame(anim); setT(0); $('desk').scrollIntoView({ block: 'nearest' }); cur.edit = (cur.corners || cur.info?.corners || [[0, 0], [cur.iw, 0], [cur.iw, cur.ih], [0, cur.ih]]).map(p => [Math.min(cur.iw, Math.max(0, p[0])), Math.min(cur.ih, Math.max(0, p[1]))]); $('corners').removeAttribute('hidden'); $('caption').textContent = 'Drag the corners onto the page. Arrow keys work too.'; drawCorners(); }
function stopFixing(quiet) { fixing = false; $('fix').setAttribute('aria-pressed', 'false'); $('fix').textContent = 'Move corners'; $('corners').setAttribute('hidden', ''); $('loupe').hidden = true; if (!quiet) { $('caption').textContent = say(cur); if (!cur.busy) unfold(); } }
function geo() { const b = stage.photoBox, w = $('stage').clientWidth, h = $('stage').clientHeight; return { to: p => [(b.x + p[0] / cur.iw * b.w) * w, (b.y + p[1] / cur.ih * b.h) * h], from: (x, y) => [Math.min(cur.iw, Math.max(0, (x / w - b.x) / b.w * cur.iw)), Math.min(cur.ih, Math.max(0, (y / h - b.y) / b.h * cur.ih))] }; }
function drawCorners() {
  if (!fixing) return;
  const svg = $('corners'), g = geo(), pts = cur.edit.map(g.to);
  if (!svg.firstChild) {
    svg.append(el('polygon', {}));
    NAMES.forEach((name, i) => {
      const h = el('g', { tabindex: 0, role: 'button', 'aria-label': `${name} corner` }); h.append(el('circle', { r: 26, class: 'hit' }), el('circle', { r: 10 })); svg.append(h);
      h.addEventListener('pointerdown', e => { e.preventDefault(); h.setPointerCapture(e.pointerId); h.focus({ preventScroll: true }); h.dataset.drag = 1; move(e); });
      const move = e => { if (!h.dataset.drag) return; const r = svg.getBoundingClientRect(); cur.edit[i] = geo().from(e.clientX - r.left, e.clientY - r.top); drawCorners(); loupe(i); };
      h.addEventListener('pointermove', move);
      const end = () => { if (!h.dataset.drag) return; delete h.dataset.drag; $('loupe').hidden = true; apply(); };
      h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
      let wait = 0; h.addEventListener('keydown', e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault(); const s = cur.iw / 1000 * (e.shiftKey ? 20 : 3); cur.edit[i] = [Math.min(cur.iw, Math.max(0, cur.edit[i][0] + d[0] * s)), Math.min(cur.ih, Math.max(0, cur.edit[i][1] + d[1] * s))]; drawCorners(); clearTimeout(wait); wait = setTimeout(apply, 600); });
    });
  }
  svg.firstChild.setAttribute('points', pts.map(p => p.join()).join(' '));
  [...svg.querySelectorAll('g')].forEach((h, i) => h.setAttribute('transform', `translate(${pts[i][0]} ${pts[i][1]})`));
}
function loupe(i) {
  const c = $('loupe'), g = c.getContext('2d'), p = cur.edit[i], k = cur.photo.width / cur.iw, s = 44, [x, y] = geo().to(p), W = $('stage').clientWidth;
  c.hidden = false; g.fillStyle = '#174539'; g.fillRect(0, 0, 132, 132); g.drawImage(cur.photo, p[0] * k - s / 2, p[1] * k - s / 2, s, s, 0, 0, 132, 132);
  g.strokeStyle = '#ffd034'; g.lineWidth = 2; g.beginPath(); g.moveTo(66, 46); g.lineTo(66, 86); g.moveTo(46, 66); g.lineTo(86, 66); g.stroke();
  c.style.left = `${Math.min(W - 138, Math.max(0, x < W / 2 ? x + 36 : x - 174))}px`; c.style.top = `${Math.max(0, y - 150)}px`;
}
const good = c => { let s = 0; for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4], d = c[(i + 2) % 4], z = (b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0]); if (Math.abs(z) < 400 || (s && Math.sign(z) !== s)) return false; s = Math.sign(z); } return true; };
function apply() { if (!fixing) return; if (!good(cur.edit)) return toast('Those corners cross over. Keep them in order around the page.'); cur.corners = cur.edit.map(p => [...p]); run(cur, true); }

// ---- saving
function give(bytes, name, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
const stem = n => n.replace(/\.[^.]+$/, '') || 'scan';
$('pdf').onclick = () => { const r = pages.filter(p => p.page), name = r.length > 1 ? 'scan' : stem(r[0].name); give(writePdf(r.map(p => p.page), { title: name }), `${name}.pdf`, 'application/pdf'); };
$('png').onclick = async () => { const p = cur; $('png').disabled = true; try { let r = await ask({ type: 'png', page: p.id, look: p.look }); if (r.stale) { await run(p, true); r = await ask({ type: 'png', page: p.id, look: p.look }); } give(r.bytes, `${stem(p.name)}.png`, 'image/png'); } catch (e) { toast(e.message); } lists(); };

let toastTimer = 0;
function toast(t) { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 7000); }
let sizing = 0; new ResizeObserver(() => { cancelAnimationFrame(sizing); sizing = requestAnimationFrame(() => { stage ? stage.resize() : cur && put(cur); drawCorners(); }); }).observe($('stagewrap'));

// ---- the sample on the front page runs through the same engine
(async () => {
  const bin = atob(SAMPLE), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  const p = { id: ++uid, file: new Blob([b], { type: 'image/jpeg' }), name: 'cookbook.jpg', look: 'clean', corners: null, turn: null };
  cur = p; await run(p, true);
})();
globalThis.uncrinkleState = () => ({ demo, pages: pages.map(p => ({ name: p.name, busy: p.busy, error: p.error, look: p.look, bytes: p.page?.data.length, info: p.info, aspect: p.aspect })), current: pages.indexOf(cur), t: stage?.t });
