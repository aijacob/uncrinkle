import { parentPort } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { decodeImage, encodeJpeg } from './node-image.js';
import { uncrinkle, encodePage, writePng } from './index.js';

export async function processFile(file, o) {
  const { img, focal } = decodeImage(readFileSync(file));
  const { image, info } = uncrinkle(img, { look: o.look, focal, corners: o.corners, crop: o.crop, straighten: o.straighten, turn: o.turn, maxSide: o.maxSide });
  const page = o.png ? null : await encodePage(image, { jpeg: encodeJpeg });
  return { page, png: o.png ? await writePng(image) : null, info, from: [img.width, img.height], to: [image.width, image.height] };
}

parentPort?.on('message', async ({ id, file, options }) => {
  try { parentPort.postMessage({ id, result: await processFile(file, options) }); }
  catch (e) { parentPort.postMessage({ id, error: e.message }); }
});
