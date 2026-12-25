import test from 'node:test';
import assert from 'node:assert/strict';
import { uncrinkle, findPage, LOOKS, crop, encodePage, writePdf, writePng } from '../src/index.js';
import { orient, readExif, focalPixels } from '../src/exif.js';
import { snapAspect, homography } from '../src/flatten.js';
import { paperSize } from '../src/pdf.js';
import { cropBox, cropMesh, turnCrop } from '../src/crop.js';
import { decodePng } from '../src/node-image.js';
import { photo, make } from '../support/photos.js';

const shadow = photo('test/fixtures/shadow.jpg').img, book = photo('web/samples/cookbook.jpg').img;
// Known corners of the rendered photo, scaled to the fixture's size
const TRUE = [[409.3, 30.9], [2459.2, 377.4], [1778.3, 2890.5], [193.1, 2578.0]].map(p => p.map(v => v * shadow.height / 3200));

test('finds the corners of a curled, shadowed page', () => {
  const page = findPage(shadow);
  assert.ok(page.confidence > 0.5);
  page.corners.forEach((c, i) => { const d = Math.hypot(c[0] - TRUE[i][0], c[1] - TRUE[i][1]); assert.ok(d < shadow.height * 0.012, `corner ${i} is ${d.toFixed(1)} px off`); });
});

test('gives an A4 sheet its true shape back', () => {
  const { image, info } = uncrinkle(shadow);
  assert.ok(info.curl > 0.004);
  assert.ok(Math.abs(image.height / image.width - Math.SQRT2) < 0.01);
});

test('the shadow is gone and paper is white', () => {
  const { image: m } = uncrinkle(shadow), at = (u, v) => m.data[(Math.round(v * m.height) * m.width + Math.round(u * m.width)) * 4 + 2];
  for (const v of [0.6, 0.7, 0.8, 0.9]) for (const u of [0.1, 0.3, 0.5, 0.7, 0.9]) assert.ok(at(u, v) > 240, `paper at ${u},${v} is ${at(u, v)}`);
});

test('bent lines in a book come out level', () => {
  const { info } = uncrinkle(book);
  assert.ok(info.lines > 20);
  assert.ok(info.wavinessAfter < info.waviness / 3);
});

test('turns sideways and upside down photos upright', () => {
  for (const [exif, turned] of [[6, 3], [3, 2], [8, 1]]) assert.equal(uncrinkle(orient(shadow, exif), { look: 'photo' }).info.turned, turned);
});

test('never flips upright writing in scripts with many tails', () => {
  for (const f of ['ru', 'ta', 'ko', 'ml', 'en']) assert.equal(uncrinkle(photo(`test/fixtures/${f}.png`).img, { look: 'photo' }).info.turned, 0, f);
  assert.equal(uncrinkle(orient(photo('test/fixtures/en.png').img, 3), { look: 'photo' }).info.turned, 2);
});

test('uses the whole photo when there is no page outline', () => {
  const flat = make(600, 800, () => 235), { info, image } = uncrinkle(flat);
  assert.equal(info.found, false);
  assert.deepEqual([image.width, image.height], [600, 800]);
});

test('corners set by hand are respected', () => {
  const c = [[100, 100], [700, 100], [700, 900], [100, 900]], { info } = uncrinkle(shadow, { corners: c, turn: 0 });
  assert.deepEqual(info.corners, c);
});

test('strange images never crash any look', async () => {
  const odd = [make(1, 1, () => 9), make(2, 3, () => 200), make(1, 300, () => 90), make(400, 500, () => 0), make(400, 500, () => 255), make(400, 500, (x, y) => (x * 7919 + y * 104729) % 256), make(400, 500, (x, y) => (x >> 5) + (y >> 5) & 1 ? 255 : 0), make(1500, 90, x => x & 255)];
  for (const img of odd) for (const look of LOOKS) { const { image } = uncrinkle(img, { look }); writePdf([await encodePage(image)]); await writePng(image); }
});

test('the photo passed in is not modified', () => {
  const before = shadow.data.slice(); uncrinkle(shadow, { look: 'bw' });
  assert.ok(Buffer.compare(Buffer.from(before.buffer), Buffer.from(shadow.data.buffer, shadow.data.byteOffset, shadow.data.length)) === 0);
});

test('PNG output reads back exactly in black and white', async () => {
  const { image } = uncrinkle(shadow, { look: 'bw' }), back = decodePng(await writePng(image));
  assert.deepEqual([back.width, back.height], [image.width, image.height]);
  let wrong = 0; for (let i = 0; i < back.data.length; i++) if (back.data[i] !== image.data[i]) wrong++;
  assert.equal(wrong, 0);
});

test('PDF has valid offsets, page sizes and one page per photo', async () => {
  const p = await encodePage(uncrinkle(shadow, { look: 'bw' }).image), pdf = Buffer.from(writePdf([p, p], { title: 'Über مرحبا' })), s = pdf.toString('latin1');
  assert.match(s, /\/Count 2/); assert.match(s, /\/MediaBox \[0 0 595\.28 841\.89\]/);
  const at = +s.match(/startxref\n(\d+)/)[1]; assert.equal(s.slice(at, at + 4), 'xref');
  [...s.slice(at).matchAll(/^(\d{10}) 00000 n/gm)].forEach((m, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, +m[1])));
  assert.ok(pdf.length < 80000, `two pages take ${pdf.length} bytes`);
});

test('paper sizes', () => {
  assert.equal(snapAspect(1.40), Math.SQRT2); assert.equal(snapAspect(1.29), 11 / 8.5); assert.equal(snapAspect(1.85), 1.85); assert.equal(snapAspect(1 / 1.41), 1 / Math.SQRT2);
  assert.deepEqual(paperSize(850, 1100), [612, 792]); assert.deepEqual(paperSize(1100, 850), [792, 612]);
});

test('homography maps the unit square onto four points', () => {
  const c = [[10, 20], [300, 40], [280, 500], [30, 460]], H = homography(c);
  [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], i) => { const w = H[6] * u + H[7] * v + H[8]; assert.ok(Math.abs((H[0] * u + H[1] * v + H[2]) / w - c[i][0]) < 1e-6 && Math.abs((H[3] * u + H[4] * v + H[5]) / w - c[i][1]) < 1e-6); });
});

test('photo orientation: all eight cases', () => {
  // 2 x 3 image holding 0..5; expected reading order after each correction
  const img = make(2, 3, (x, y) => y * 2 + x), want = { 1: '012345', 2: '103254', 3: '543210', 4: '452301', 5: '024135', 6: '420531', 7: '531420', 8: '135024' };
  for (const o in want) { const r = orient(img, +o); assert.equal([...r.data].filter((_, i) => i % 4 === 0).join(''), want[o], `case ${o}`); assert.equal(r.width, o > 4 ? 3 : 2); }
});

test('broken photo data is ignored', () => {
  assert.deepEqual(readExif(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 40, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 9, 9, 9, 9])), { orientation: 1, focal35: 0 });
  assert.equal(focalPixels(0, 100, 100), 0);
});

test('a crop cuts each side by its own amount, in every look', () => {
  for (const look of ['clean', 'bw']) {
    const { image } = uncrinkle(shadow, { look }), out = crop(image, [0.1, 0.2, 0.3, 0.05]), b = cropBox(image.width, image.height, [0.1, 0.2, 0.3, 0.05]);
    assert.ok(Math.abs(out.width / image.width - 0.75) < 0.002 && Math.abs(out.height / image.height - 0.6) < 0.002);
    for (const [x, y] of [[0, 0], [out.width - 1, 0], [out.width >> 1, out.height >> 1], [0, out.height - 1], [out.width - 1, out.height - 1]]) {
      const i = (y * out.width + x) * 4, j = ((y + b.y) * image.width + x + b.x) * 4;
      assert.deepEqual([...out.data.slice(i, i + 4)], [...image.data.slice(j, j + 4)]);
      if (look === 'bw') assert.equal(out.ink.data[i / 4], image.ink.data[j / 4]);
    }
  }
  const { image } = uncrinkle(shadow); assert.equal(crop(image, null), image); assert.equal(crop(image, [0, 0, 0, 0]), image);
});
test('a cropped page keeps its size on paper', async () => {
  const { image } = uncrinkle(shadow, { look: 'bw' }), half = crop(image, [0, 0, 0.5, 0]);
  const pdf = Buffer.from(writePdf([await encodePage(half)])).toString('latin1'), [, w, h] = pdf.match(/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);
  assert.ok(Math.abs(w - 595.28) < 0.1 && Math.abs(h - 420.9) < 1, `${w} x ${h}`);
});
test('a crop turns with the page, and its preview follows', () => {
  assert.deepEqual(turnCrop([1, 2, 3, 4]), [4, 1, 2, 3]);
  const n = 41, xs = new Float32Array(n * n), ys = new Float32Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { xs[j * n + i] = i * 10; ys[j * n + i] = j * 20; }
  const m = cropMesh({ xs, ys, n }, [0.1, 0.2, 0.3, 0.05]);
  for (const [k, x, y] of [[0, 20, 80], [n - 1, 320, 80], [n * n - 1, 320, 560]]) assert.ok(Math.abs(m.xs[k] - x) < 0.01 && Math.abs(m.ys[k] - y) < 0.01);
});
