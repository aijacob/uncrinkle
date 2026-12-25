// Builds docs/index.html: one file with the engine, fonts and sample photo inside.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const read = f => readFileSync(new URL(`../${f}`, import.meta.url)), b64 = f => read(f).toString('base64');
const bundle = async (entry, define = {}) => (await build({ entryPoints: [new URL(`../${entry}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')], bundle: true, minify: true, write: false, format: 'iife', target: ['es2022', 'safari16'], define, legalComments: 'none' })).outputFiles[0].text;
const worker = await bundle('web/worker.js');
const app = await bundle('web/app.js', { WORKER_SOURCE: JSON.stringify(worker), SAMPLE: JSON.stringify(b64('web/samples/cookbook.jpg')) });
const css = read('web/style.css').toString().replace('FONT', `data:font/woff2;base64,${b64('web/fonts/atkinson-next.woff2')}`);
const put = { '/*CSS*/': css, '<!--LOGO-->': read('web/logo.svg').toString().trim(), '/*JS*/': app.replace(/<\/script/gi, '<\\/script') };
let html = read('web/index.html').toString();
for (const [k, v] of Object.entries(put)) html = html.replace(k, () => v);
mkdirSync(new URL('../docs', import.meta.url), { recursive: true });
writeFileSync(new URL('../docs/index.html', import.meta.url), html);
console.log(`docs/index.html ${(html.length / 1024).toFixed(0)} KB`);
