#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { existsSync, readdirSync, statSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { writePdf, LOOKS } from '../src/index.js';

const HELP = `uncrinkle: turn photos of paper into clean, flat scans

  uncrinkle page.jpg                    makes page.pdf
  uncrinkle 1.jpg 2.jpg -o notes.pdf    several photos, one PDF
  uncrinkle ./photos --separate         one PDF for each photo in a folder

Options
  -o, --out <file or folder>  where to save
  -l, --look <name>           clean (default), gray, bw (smallest), photo (flatten only)
      --png                   save PNG images instead of a PDF
      --separate              one PDF for each photo
      --turn <0|90|180|270>   turn clockwise. Default: work it out from the writing
      --corners <x,y x,y ..>  four page corners in photo pixels, from top left, clockwise
      --crop <t,r,b,l>        percent to cut off the top, right, bottom and left. One number does all four
      --no-straighten         leave bent lines of writing alone
      --max <pixels>          longest side of the result (default 3508, A4 at 300 dpi)
      --title <text>          title stored in the PDF
      --force                 replace files that already exist
      --json                  print details for scripts
  -v, --version   -h, --help

Reads JPEG and PNG. Your photos are never changed and nothing is uploaded.`;

const fail = (msg, code = 2) => { console.error(`uncrinkle: ${msg}`); process.exit(code); };
const kb = n => n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(1)} MB`;
const PHOTO = /\.(jpe?g|png)$/i;

let args;
try {
  args = parseArgs({ allowPositionals: true, options: {
    out: { type: 'string', short: 'o' }, look: { type: 'string', short: 'l', default: 'clean' }, png: { type: 'boolean' }, separate: { type: 'boolean' },
    turn: { type: 'string' }, corners: { type: 'string' }, crop: { type: 'string' }, 'no-straighten': { type: 'boolean' }, max: { type: 'string' }, title: { type: 'string' },
    force: { type: 'boolean' }, json: { type: 'boolean' }, version: { type: 'boolean', short: 'v' }, help: { type: 'boolean', short: 'h' } } });
} catch (e) { fail(`${e.message.split('. ')[0]}. Try uncrinkle --help`); }
const { values: o, positionals } = args;
if (o.version) { console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version); process.exit(0); }
if (o.help || !positionals.length) { console.log(HELP); process.exit(o.help ? 0 : 2); }
if (o.look === 'grey') o.look = 'gray';
if (!LOOKS.includes(o.look)) fail(`unknown look "${o.look}". Choose from ${LOOKS.join(', ')}`);

const options = { look: o.look, png: !!o.png, straighten: !o['no-straighten'], turn: 'auto' };
if (o.turn !== undefined) { if (!['0', '90', '180', '270'].includes(o.turn)) fail('--turn takes 0, 90, 180 or 270'); options.turn = o.turn / 90; }
if (o.max !== undefined) { const n = Number(o.max); if (!(n >= 200 && n <= 12000)) fail('--max takes a number from 200 to 12000'); options.maxSide = Math.round(n); }
if (o.corners) {
  const n = o.corners.trim().split(/[\s,]+/).map(Number);
  if (n.length !== 8 || n.some(v => !Number.isFinite(v))) fail('--corners needs four x,y pairs, for example "120,80 900,95 940,1300 90,1280"');
  options.corners = [0, 2, 4, 6].map(i => [n[i], n[i + 1]]);
}
if (o.crop !== undefined) {
  let n = o.crop.trim().split(/[\s,]+/).map(v => v === '' ? NaN : Number(v.replace(/%$/, '')) / 100);
  if (n.length === 1) n = [n[0], n[0], n[0], n[0]];
  if (n.length !== 4 || n.some(v => !(v >= 0)) || n[0] + n[2] > 0.96 || n[1] + n[3] > 0.96) fail('--crop takes the percent to cut off the top, right, bottom and left, for example "5,0,10,0"');
  options.crop = n;
}

// Collect photos. Page 2 comes before page 10.
const natural = new Intl.Collator('en', { numeric: true }).compare, files = [];
for (const p of positionals) {
  if (!existsSync(p)) fail(`cannot find ${p}`);
  if (statSync(p).isDirectory()) { const f = readdirSync(p).filter(n => PHOTO.test(n)).sort(natural); if (!f.length) fail(`no JPEG or PNG photos in ${p}`); files.push(...f.map(n => join(p, n))); }
  else files.push(p);
}
const each = o.png || o.separate, stem = f => basename(f, extname(f));
const outIsFolder = o.out && ((each && files.length > 1) || /[\\/]$/.test(o.out) || (existsSync(o.out) && statSync(o.out).isDirectory()) || !extname(o.out));
const free = path => { if (!existsSync(path) || o.force) return path; for (let i = 2; ; i++) { const q = path.replace(/(\.\w+)$/, `-${i}$1`); if (!existsSync(q)) return q; } };
if (o.out && !outIsFolder && existsSync(o.out) && !o.force) fail(`${o.out} already exists. Use --force to replace it`);
const target = (file, ext) => free(o.out && !outIsFolder ? o.out : join(outIsFolder ? o.out : dirname(file), stem(file) + ext));
const save = (path, bytes) => { if (files.some(f => resolve(f) === resolve(path))) fail(`${path} is one of the photos. Choose another name`); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, bytes); return path; };

const results = new Array(files.length), report = [], tty = process.stderr.isTTY && !o.json;
let done = 0, next = 0, bad = 0;
const show = () => tty && process.stderr.write(`\r${done} of ${files.length} `);
const settle = (i, m) => {
  done++;
  const file = files[i];
  if (m.error) { bad++; if (tty) process.stderr.write('\r'); console.error(`skipped ${file}: ${m.error}`); report[i] = { file, error: m.error }; }
  else {
    results[i] = m.result;
    const { info, from, to } = m.result, turned = info.turned * 90;
    report[i] = { file, pageFound: info.found, confidence: +info.confidence.toFixed(2), curl: +info.curl.toFixed(3), linesStraightened: info.lines, turned, from, to };
    if (each) { const bytes = o.png ? m.result.png : writePdf([m.result.page], { title: o.title ?? stem(file) }), path = save(target(file, o.png ? '.png' : '.pdf'), bytes); Object.assign(report[i], { saved: path, bytes: bytes.length }); results[i] = null; }
  }
  show();
};
show();
await new Promise(finish => {
  const n = Math.min(files.length, Math.max(1, Math.min(4, availableParallelism())));
  let alive = n;
  for (let k = 0; k < n; k++) {
    const w = new Worker(new URL('../src/node-worker.js', import.meta.url));
    let at = -1;
    const give = () => { if (next < files.length) { at = next++; w.postMessage({ id: at, file: files[at], options }); } else { at = -1; w.terminate(); if (!--alive) finish(); } };
    w.on('message', m => { settle(m.id, m); give(); });
    w.on('error', e => { if (at >= 0) settle(at, { error: e.message }); if (!--alive) finish(); });
    give();
  }
});
if (tty) process.stderr.write('\r            \r');
const pages = results.filter(Boolean).map(r => r.page);
let saved = null;
if (!each && pages.length) {
  const first = files[results.findIndex(Boolean)], name = files.length > 1 && !o.out ? join(dirname(first), 'scan.pdf') : null;
  const bytes = writePdf(pages, { title: o.title ?? (name ? 'scan' : stem(o.out && !outIsFolder ? o.out : first)) });
  saved = { path: save(name ? free(name) : target(first, '.pdf'), bytes), bytes: bytes.length, pages: pages.length };
}
if (o.json) console.log(JSON.stringify({ files: report, ...(saved && { saved: saved.path, bytes: saved.bytes, pages: saved.pages }) }, null, 2));
else {
  for (const r of report) if (r.saved) console.log(`${r.saved}  ${kb(r.bytes)}`);
  if (saved) console.log(`${saved.path}  ${saved.pages} page${saved.pages > 1 ? 's' : ''}, ${kb(saved.bytes)}`);
  const lost = report.filter(r => r.pageFound === false && !options.corners);
  if (lost.length) console.log(`No page edges found in ${lost.length === 1 ? basename(lost[0].file) : `${lost.length} photos`}, so the whole photo was used.`);
}
process.exit(bad ? 1 : 0);
