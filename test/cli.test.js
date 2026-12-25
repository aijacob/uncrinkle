import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { file, temp } from '../support/photos.js';

const run = (...a) => spawnSync(process.execPath, [file('bin/uncrinkle.js'), ...a], { encoding: 'utf8' });
const setup = (...names) => { const d = temp(); for (const n of names) copyFileSync(file('test/fixtures/shadow.jpg'), join(d, n)); return d; };

test('one photo makes a PDF next to it and leaves the photo alone', () => {
  const d = setup('my page é.jpg'), before = readFileSync(join(d, 'my page é.jpg')), r = run(join(d, 'my page é.jpg'));
  assert.equal(r.status, 0, r.stderr); assert.equal(readFileSync(join(d, 'my page é.pdf')).subarray(0, 5).toString(), '%PDF-');
  assert.ok(before.equals(readFileSync(join(d, 'my page é.jpg'))));
});
test('a folder becomes one PDF, page 2 before page 10', () => {
  const d = setup('10.jpg', '2.jpg', '1.jpg'), r = run(d, '-l', 'bw', '--json'), j = JSON.parse(r.stdout);
  assert.deepEqual(j.files.map(f => f.file.replace(/^.*[\\/]/, '')), ['1.jpg', '2.jpg', '10.jpg']); assert.equal(j.pages, 3); assert.ok(existsSync(join(d, 'scan.pdf')));
});
test('never overwrites without --force', () => {
  const d = setup('a.jpg'), out = join(d, 'a.pdf'); writeFileSync(out, 'mine');
  assert.equal(run(join(d, 'a.jpg')).status, 0); assert.equal(readFileSync(out, 'utf8'), 'mine'); assert.ok(existsSync(join(d, 'a-2.pdf')));
  assert.equal(run(join(d, 'a.jpg'), '-o', out).status, 2); assert.equal(run(join(d, 'a.jpg'), '-o', out, '--force').status, 0); assert.notEqual(readFileSync(out, 'utf8'), 'mine');
});
test('a bad file is skipped and named, the rest still work', () => {
  const d = setup('a.jpg'); writeFileSync(join(d, 'b.jpg'), 'not a photo'); writeFileSync(join(d, 'c.jpg'), readFileSync(join(d, 'a.jpg')).subarray(0, 9000));
  const r = run(d, '-o', join(d, 'out.pdf')); assert.equal(r.status, 1); assert.match(r.stderr, /skipped .*b\.jpg: not a JPEG or PNG/); assert.ok(existsSync(join(d, 'out.pdf')));
});
test('separate PNGs into a new folder', () => {
  const d = setup('a.jpg', 'b.jpg'), r = run(d, '--png', '-o', join(d, 'out')); assert.equal(r.status, 0, r.stderr); assert.ok(existsSync(join(d, 'out', 'a.png')) && existsSync(join(d, 'out', 'b.png')));
});
test('clear messages for wrong use', () => {
  const d = setup('a.jpg'), a = join(d, 'a.jpg'); mkdirSync(join(d, 'empty'));
  for (const [args, msg] of [[[join(d, 'nope.jpg')], /cannot find/], [[a, '--look', 'shiny'], /unknown look/], [[a, '--turn', '45'], /--turn takes/], [[a, '--corners', '1,2'], /four x,y pairs/], [[a, '--crop', '1,2'], /top, right, bottom and left/], [[a, '--crop', '60,0,60,0'], /top, right, bottom and left/], [[a, '--wat'], /--help/], [[join(d, 'empty')], /no JPEG or PNG/]]) { const r = run(...args); assert.equal(r.status, 2); assert.match(r.stderr, msg); assert.doesNotMatch(r.stderr, /at .*\.js:\d+/); }
});
test('--crop trims the page', () => {
  const d = setup('a.jpg'), a = join(d, 'a.jpg'), size = (...x) => { const r = run(a, '--json', '--force', ...x); assert.equal(r.status, 0, r.stderr); return JSON.stringify(JSON.parse(r.stdout)).match(/"(?:to|size|result|pixels)":\[(\d+),(\d+)\]/)?.slice(1).map(Number); };
  const [w, h] = size(), [cw, ch] = size('--crop', '10,20,30,0'), [sw, sh] = size('--crop', '5%');
  assert.ok(Math.abs(cw / w - 0.8) < 0.003 && Math.abs(ch / h - 0.6) < 0.003 && Math.abs(sw / w - 0.9) < 0.003 && Math.abs(sh / h - 0.9) < 0.003);
});
