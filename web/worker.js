import { plan, flatten, finish, crop, encodePage, writePng } from '../src/index.js';

// Keep the flattened pages of the last few photos so that changing the look is quick
const kept = new Map();
const keep = (id, v) => { kept.delete(id); kept.set(id, v); while (kept.size > 2) kept.delete(kept.keys().next().value); };
const copy = i => ({ data: new Uint8ClampedArray(i.data), width: i.width, height: i.height });

async function jpeg(img, quality) {
  const c = new OffscreenCanvas(img.width, img.height);
  c.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  return new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: quality / 100 })).arrayBuffer());
}

self.onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'png') {
      const k = kept.get(m.page);
      if (!k) return self.postMessage({ job: m.job, stale: true });
      const bytes = await writePng(crop(finish(copy(k.flat), m.look), m.crop));
      return self.postMessage({ job: m.job, bytes }, [bytes.buffer]);
    }
    let k = m.image ? null : kept.get(m.page);
    if (!k) {
      if (!m.image) return self.postMessage({ job: m.job, stale: true });
      const { map, info } = plan(m.image, { corners: m.corners || undefined, focal: m.focal || undefined, turn: m.turn ?? 'auto' });
      k = { flat: flatten(m.image, map), info, mesh: thin(map.mesh), aspect: map.aspect };
    }
    keep(m.page, k);
    const image = finish(copy(k.flat), m.look);
    const page = await encodePage(crop(image, m.crop), { jpeg: typeof OffscreenCanvas === 'undefined' ? null : jpeg });
    self.postMessage({ job: m.job, page, image: { data: image.data, width: image.width, height: image.height }, info: k.info, mesh: k.mesh, aspect: k.aspect }, [image.data.buffer]);
  } catch (e) { self.postMessage({ job: m.job, error: String(e && e.message || e) }); }
};

function thin({ xs, ys, cols, rows }, n = 41) {
  const X = new Float32Array(n * n), Y = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = Math.round(j / (n - 1) * (rows - 1)) * cols + Math.round(i / (n - 1) * (cols - 1)); X[j * n + i] = xs[k]; Y[j * n + i] = ys[k]; }
  return { xs: X, ys: Y, n };
}
