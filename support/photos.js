import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeImage } from '../src/node-image.js';
export const file = p => fileURLToPath(new URL(`../${p}`, import.meta.url));
export const photo = p => decodeImage(readFileSync(file(p)));
export const temp = () => mkdtempSync(join(tmpdir(), 'uncrinkle-'));
export const make = (width, height, fn) => { const data = new Uint8ClampedArray(width * height * 4); for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const v = fn(x, y); data.set([v, v, v, 255], (y * width + x) * 4); } return { data, width, height }; };
