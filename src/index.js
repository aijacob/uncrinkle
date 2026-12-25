import { findPage } from './find.js';
import { wholeMap, quadMap, curlMap, turnMap, meshOf, mapSize, render } from './flatten.js';
import { letters, lines, levelLines, uprightVotes } from './text.js';
export { findPage };
import { cleanLight, toInk } from './light.js';
import { crop } from './crop.js';

const MAX_SIDE = 3508; // A4 at 300 dpi

/**
 * Work out the shape of the page in a photo.
 * options: corners (4 points, set by hand), focal (pixels), straighten, turn ('auto' or quarter turns clockwise)
 */
export function plan(img, options = {}) {
  const { corners, focal, straighten = true, turn = 'auto' } = options;
  const page = corners ? { corners, edges: null, confidence: 1 } : options.page || findPage(img);
  let map = page.confidence === 0 ? wholeMap(img) : page.edges ? curlMap(page, img, focal) : quadMap(page.corners, img, focal);
  const info = { found: page.confidence > 0, confidence: page.confidence, corners: page.corners, curl: map.curl, lines: 0, turned: 0 };
  map = meshOf(map);
  const look = () => { const long = 1500, w = map.aspect >= 1 ? Math.round(long / map.aspect) : long, h = map.aspect >= 1 ? long : Math.round(long * map.aspect); return render(img, map, w, h); };
  let view = look(), found = lines(letters(view));
  if (turn === 'auto') {
    const size = l => l.reduce((s, q) => s + q.length, 0);
    const side = lines(letters(view, true));
    if (size(side) > 60 && size(side) > size(found) * 2.2) { map = meshOf(turnMap(map, 1)); info.turned = 1; view = look(); found = lines(letters(view)); }
  }
  if (straighten) for (let pass = 0; pass < 3; pass++) {
    const fit = levelLines(found, view.width, view.height);
    if (!fit) break;
    info.lines = fit.lines;
    if (pass === 0) info.waviness = fit.before;
    if (fit.after > fit.before * 0.92) break;
    const base = map, s = fit.shift;
    map = meshOf({ ...base, at: (u, v) => base.at(u, v + s(u, v)) });
    info.wavinessAfter = fit.after;
    view = look(); found = lines(letters(view));
  }
  if (turn === 'auto') {
    const votes = uprightVotes(found);
    if (votes.flip) { map = meshOf(turnMap(map, 2)); info.turned = (info.turned + 2) % 4; }
  } else if (turn) { map = meshOf(turnMap(map, turn)); info.turned = turn; }
  return { map, info };
}

/** Flat page as an RGBA image, colours untouched. */
export function flatten(img, map, maxSide = MAX_SIDE) {
  const s = mapSize(map);
  let h = Math.max(s.height, s.width * map.aspect), w = h / map.aspect;
  const k = Math.min(1, maxSide / Math.max(w, h));
  return render(img, map, Math.max(8, Math.round(w * k)), Math.max(8, Math.round(h * k)));
}

export const LOOKS = ['clean', 'gray', 'bw', 'photo'];

/** The whole job: photo in, flat clean page out. Returns { image, info, map }.
 * options.crop: how much to cut off the [top, right, bottom, left] of the flat page, as shares from 0 to 1. */
export function uncrinkle(img, options = {}) {
  const { look = 'clean', maxSide } = options;
  const { map, info } = plan(img, options);
  return { image: crop(finish(flatten(img, map, maxSide), look), options.crop), info, map };
}

/** Apply a look to a flat page. 'photo' leaves the colours alone. */
export function finish(flat, look = 'clean') {
  if (look === 'photo') return flat;
  cleanLight(flat, { gray: look !== 'clean' });
  if (look !== 'bw') return flat;
  const ink = toInk(flat);
  for (let i = 0; i < ink.data.length; i++) { const v = ink.data[i] ? 0 : 255; flat.data[i * 4] = flat.data[i * 4 + 1] = flat.data[i * 4 + 2] = v; }
  flat.ink = ink;
  return flat;
}
export { encodePage, writePdf, writePng } from './pdf.js';
export { crop };
