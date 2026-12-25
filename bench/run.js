// node bench/run.js bench/out/photos bench/out/clean [look]
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { decodeImage, encodeJpeg } from '../src/node-image.js';
import { uncrinkle } from '../src/index.js';
const [src, dst, look = 'clean'] = process.argv.slice(2);
mkdirSync(dst, { recursive: true });
for (const f of readdirSync(src).filter(f => f.endsWith('.jpg'))) writeFileSync(`${dst}/${f}`, encodeJpeg(uncrinkle(decodeImage(readFileSync(`${src}/${f}`)).img, { look }).image, 90));
