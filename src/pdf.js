// Smallest honest encoding for a clean page, and a plain PDF around it.
const enc = new TextEncoder();
export async function deflate(bytes) {
  const cs = new CompressionStream('deflate'), w = cs.writable.getWriter();
  w.write(bytes); w.close();
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}
export function concat(parts) {
  let n = 0; for (const p of parts) n += p.length;
  const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** Reduce to at most 16 colours. Returns null when the page has pictures that would suffer. */
export function palette(img, max = 16) {
  const s = img.data, n = img.width * img.height, seen = new Map(), step = Math.max(1, Math.floor(n / 400000));
  for (let i = 0; i < n; i += step) { const o = i * 4, k = (s[o] >> 3) << 10 | (s[o + 1] >> 3) << 5 | s[o + 2] >> 3; seen.set(k, (seen.get(k) || 0) + 1); }
  let pts = [...seen].map(([k, c]) => [((k >> 10) << 3) + 4, ((k >> 5 & 31) << 3) + 4, ((k & 31) << 3) + 4, Math.sqrt(c)]);
  if (pts.length > 4000) pts = pts.sort((a, b) => b[3] - a[3]).slice(0, 4000);
  // Fixed greys keep letter edges smooth, the rest go wherever the ink colours are
  const cols = [[255, 255, 255], [0, 0, 0], [60, 60, 60], [120, 120, 120], [180, 180, 180], [225, 225, 225]];
  const dist = (p, c) => { const r = p[0] - c[0], g = p[1] - c[1], b = p[2] - c[2]; return 2 * r * r + 3 * g * g + 1.5 * b * b; };
  const fixed = cols.length;
  while (cols.length < max) {
    let far = null, fd = 1200;
    for (const p of pts) { let d = Infinity; for (const c of cols) d = Math.min(d, dist(p, c)); d *= p[3]; if (d > fd) { fd = d; far = p; } }
    if (!far) break;
    cols.push(far.slice(0, 3));
  }
  for (let it = 0; it < 6; it++) {
    const sum = cols.map(() => [0, 0, 0, 0]);
    for (const p of pts) { let b = 0, bd = Infinity; for (let c = 0; c < cols.length; c++) { const d = dist(p, cols[c]); if (d < bd) { bd = d; b = c; } } const q = sum[b]; q[0] += p[0] * p[3]; q[1] += p[1] * p[3]; q[2] += p[2] * p[3]; q[3] += p[3]; }
    for (let c = fixed; c < cols.length; c++) if (sum[c][3]) cols[c] = sum[c].slice(0, 3).map(v => Math.round(v / sum[c][3]));
  }
  const cache = new Int8Array(32768).fill(-1), idx = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
    const o = i * 4, k = (s[o] >> 3) << 10 | (s[o + 1] >> 3) << 5 | s[o + 2] >> 3;
    let b = cache[k];
    if (b < 0) { const p = [s[o], s[o + 1], s[o + 2]]; let bd = Infinity; for (let c = 0; c < cols.length; c++) { const d = dist(p, cols[c]); if (d < bd) { bd = d; b = c; } } cache[k] = b; }
    idx[i] = b;
  }
  return { idx, cols, pictures: pictureShare(img, idx, cols) };
}

/** Share of the page covered by areas that are fully inked and change colour smoothly: photos, not writing. */
function pictureShare(img, idx, cols) {
  const { width: w, height: h, data: s } = img, t = Math.max(8, Math.round(Math.max(w, h) / 120)), step = Math.max(1, t >> 3);
  let hit = 0, all = 0;
  for (let y = 0; y + t <= h; y += t) for (let x = 0; x + t <= w; x += t) {
    let white = 0, e = 0, n = 0;
    for (let j = 0; j < t; j += step) for (let i = 0; i < t; i += step) {
      const k = (y + j) * w + x + i, c = cols[idx[k]], o = k * 4;
      n++; if (!idx[k]) white++;
      e += Math.abs(s[o] - c[0]) + Math.abs(s[o + 1] - c[1]) + Math.abs(s[o + 2] - c[2]);
    }
    all++; if (white < n * 0.05 && e / n > 16) hit++;
  }
  return all ? hit / all : 0;
}

/** Rows packed at 1 or 4 bits per pixel. */
function pack(idx, w, h, bits) {
  const row = Math.ceil(w * bits / 8), out = new Uint8Array(row * h);
  if (bits === 4) { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * row + (x >> 1)] |= idx[y * w + x] << (x & 1 ? 0 : 4); }
  else for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (idx[y * w + x]) out[y * row + (x >> 3)] |= 128 >> (x & 7);
  return out;
}

// CCITT Group 4, the fax code every PDF reader understands. Nothing beats it for black and white pages.
const WT = '00110101 000111 0111 1000 1011 1100 1110 1111 10011 10100 00111 01000 001000 000011 110100 110101 101010 101011 0100111 0001100 0001000 0010111 0000011 0000100 0101000 0101011 0010011 0100100 0011000 00000010 00000011 00011010 00011011 00010010 00010011 00010100 00010101 00010110 00010111 00101000 00101001 00101010 00101011 00101100 00101101 00000100 00000101 00001010 00001011 01010010 01010011 01010100 01010101 00100100 00100101 01011000 01011001 01011010 01011011 01001010 01001011 00110010 00110011 00110100'.split(' ');
const WM = '11011 10010 010111 0110111 00110110 00110111 01100100 01100101 01101000 01100111 011001100 011001101 011010010 011010011 011010100 011010101 011010110 011010111 011011000 011011001 011011010 011011011 010011000 010011001 010011010 011000 010011011'.split(' ');
const BT = '0000110111 010 11 10 011 0011 0010 00011 000101 000100 0000100 0000101 0000111 00000100 00000111 000011000 0000010111 0000011000 0000001000 00001100111 00001101000 00001101100 00000110111 00000101000 00000010111 00000011000 000011001010 000011001011 000011001100 000011001101 000001101000 000001101001 000001101010 000001101011 000011010010 000011010011 000011010100 000011010101 000011010110 000011010111 000001101100 000001101101 000011011010 000011011011 000001010100 000001010101 000001010110 000001010111 000001100100 000001100101 000001010010 000001010011 000000100100 000000110111 000000111000 000000100111 000000101000 000001011000 000001011001 000000101011 000000101100 000001011010 000001100110 000001100111'.split(' ');
const BM = '0000001111 000011001000 000011001001 000001011011 000000110011 000000110100 000000110101 0000001101100 0000001101101 0000001001010 0000001001011 0000001001100 0000001001101 0000001110010 0000001110011 0000001110100 0000001110101 0000001110110 0000001110111 0000001010010 0000001010011 0000001010100 0000001010101 0000001011010 0000001011011 0000001100100 0000001100101'.split(' ');
const XM = '00000001000 00000001100 00000001101 000000010010 000000010011 000000010100 000000010101 000000010110 000000010111 000000011100 000000011101 000000011110 000000011111'.split(' ');
const V = { 0: '1', 1: '011', 2: '000011', 3: '0000011', '-1': '010', '-2': '000010', '-3': '0000010' };
const code = s => [parseInt(s, 2), s.length];
const T = { w: WT.map(code), wm: WM.map(code), b: BT.map(code), bm: BM.map(code), x: XM.map(code), v: Object.fromEntries(Object.entries(V).map(([k, s]) => [k, code(s)])) };

export function faxG4(ink, w, h) {
  let out = new Uint8Array(65536), n = 0, acc = 0, bits = 0;
  const put = ([v, l]) => {
    acc = acc << l | v; bits += l;
    while (bits >= 8) { bits -= 8; if (n === out.length) { const o = new Uint8Array(n * 2); o.set(out); out = o; } out[n++] = acc >> bits & 255; }
    acc &= (1 << bits) - 1;
  };
  const run = (len, black) => {
    while (len >= 2560) { put(T.x[12]); len -= 2560; }
    if (len >= 1792) { const k = (len - 1792) >> 6; put(T.x[k]); len -= 1792 + k * 64; }
    else if (len >= 64) { const k = len >> 6; put((black ? T.bm : T.wm)[k - 1]); len -= k * 64; }
    put((black ? T.b : T.w)[len]);
  };
  // Work on the places where colour changes instead of single pixels
  let ref = new Int32Array(w + 4).fill(w), cur = new Int32Array(w + 4);
  for (let y = 0; y < h; y++) {
    let c = 0, prev = 0;
    for (let x = 0, o = y * w; x < w; x++) { const v = ink[o + x] ? 1 : 0; if (v !== prev) { cur[c++] = x; prev = v; } }
    cur[c] = cur[c + 1] = cur[c + 2] = cur[c + 3] = w;
    let a0 = -1, black = 0, i = 0, r = 0;
    while (a0 < w) {
      const from = a0 < 0 ? 0 : a0;
      while (i < c && cur[i] < from || (i < c && a0 >= 0 && cur[i] <= a0)) i++;
      while ((i & 1) !== black) i++;
      const a1 = i < c ? cur[i] : w;
      r = Math.max(0, r - 2);
      while (ref[r] < w && (ref[r] <= a0 || (r & 1) !== black)) r++;
      const b1 = ref[r] < w ? ref[r] : w, b2 = b1 < w ? ref[r + 1] : w;
      if (b2 < a1) { put([1, 4]); a0 = b2; continue; }
      const d = a1 - b1;
      if (d >= -3 && d <= 3) { put(T.v[d]); a0 = a1; black ^= 1; }
      else {
        const a2 = i + 1 < c + 1 && a1 < w ? cur[i + 1] : w;
        put([1, 3]); run(a1 - from, black); run(a2 - a1, black ^ 1); a0 = a2;
      }
      if (a0 >= w) break;
    }
    [ref, cur] = [cur, ref];
  }
  put([1, 12]); put([1, 12]);
  if (bits) put([0, 8 - bits]);
  return out.slice(0, n);
}

/**
 * Encode one finished page. `jpeg(image, quality)` returns JPEG bytes and is only used for pages with pictures.
 */
export async function encodePage(img, { jpeg, quality = 78 } = {}) {
  const { width: w, height: h } = img, base = { width: w, height: h, ...(img.paper && { paper: img.paper }) };
  if (img.ink) {
    const data = faxG4(img.ink.data, w, h);
    return { ...base, kind: 'fax', data, dict: `/ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns ${w} /Rows ${h} >>` };
  }
  const pal = palette(img);
  const flat = async () => {
    const data = await deflate(pack(pal.idx, w, h, 4)), hex = pal.cols.map(c => c.map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')).join('');
    return { ...base, kind: 'palette', data, dict: `/ColorSpace [/Indexed /DeviceRGB ${pal.cols.length - 1} <${hex}>] /BitsPerComponent 4 /Filter /FlateDecode` };
  };
  if (!jpeg) return flat();
  // Pictures lose too much in 16 colours
  if (pal.pictures > 0.05) {
    const data = await jpeg(img, quality);
    return { ...base, kind: 'jpeg', data, dict: '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode' };
  }
  return flat();
}

/** Page size in points for a page shape: true A4 or Letter when it matches, a sensible size otherwise. */
export function paperSize(w, h) {
  const tall = Math.max(w, h) / Math.min(w, h), turn = w > h;
  let s;
  if (Math.abs(tall - Math.SQRT2) < 0.004) s = [595.28, 841.89];
  else if (Math.abs(tall - 11 / 8.5) < 0.004) s = [612, 792];
  else if (Math.abs(tall - 14 / 8.5) < 0.004) s = [612, 1008];
  else if (Math.abs(tall - 85.6 / 53.98) < 0.004) s = [153, 242.65];
  else s = tall > 2 ? [226.77, 226.77 * tall] : [841.89 / Math.max(tall, 1.2), 841.89 / Math.max(tall, 1.2) * tall];
  return turn ? [s[1], s[0]] : s;
}

const escapeText = t => '<FEFF' + [...String(t)].flatMap(c => { const u = []; for (let i = 0; i < c.length; i++) u.push(c.charCodeAt(i).toString(16).padStart(4, '0')); return u; }).join('') + '>';

/** Put encoded pages in one PDF. */
export function writePdf(pages, { title = '' } = {}) {
  const parts = [], at = []; let pos = 0;
  const add = p => { const b = typeof p === 'string' ? enc.encode(p) : p; parts.push(b); pos += b.length; };
  const obj = (id, body, stream) => { at[id] = pos; add(`${id} 0 obj\n${body}`); if (stream) { add('\nstream\n'); add(stream); add('\nendstream'); } add('\nendobj\n'); };
  add('%PDF-1.5\n'); add(new Uint8Array([37, 226, 227, 207, 211, 10]));
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`);
  obj(3, `<< /Producer (uncrinkle)${title ? ` /Title ${escapeText(title)}` : ''} >>`);
  pages.forEach((p, i) => {
    const id = 4 + i * 3, [w, h] = (p.paper || paperSize(p.width, p.height)).map(v => Math.round(v * 100) / 100), draw = `q ${w} 0 0 ${h} 0 0 cm /P Do Q`;
    obj(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${id + 1} 0 R /Resources << /XObject << /P ${id + 2} 0 R >> >> >>`);
    obj(id + 1, `<< /Length ${draw.length} >>`, enc.encode(draw));
    obj(id + 2, `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} ${p.dict} /Length ${p.data.length} >>`, p.data);
  });
  const start = pos, count = at.length;
  add(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i++) add(String(at[i]).padStart(10, '0') + ' 00000 n \n');
  add(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return concat(parts);
}

const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n; });
function chunk(type, data) {
  const out = new Uint8Array(data.length + 12), v = new DataView(out.buffer);
  v.setUint32(0, data.length); out.set(enc.encode(type), 4); out.set(data, 8);
  let c = 0xffffffff; for (let i = 4; i < data.length + 8; i++) c = CRC[(c ^ out[i]) & 255] ^ c >>> 8;
  v.setUint32(data.length + 8, (c ^ 0xffffffff) >>> 0);
  return out;
}

/** PNG of a finished page, with a palette when the page allows it. */
export async function writePng(img) {
  const { width: w, height: h } = img, head = new Uint8Array(13), v = new DataView(head.buffer);
  v.setUint32(0, w); v.setUint32(4, h);
  const sign = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), pal = img.ink ? null : palette(img);
  const rows = (packed, row) => { const out = new Uint8Array((row + 1) * h); for (let y = 0; y < h; y++) out.set(packed.subarray(y * row, y * row + row), y * (row + 1) + 1); return out; };
  if (img.ink) {
    head.set([1, 0], 8);
    const p = pack(img.ink.data, w, h, 1).map(b => ~b), row = Math.ceil(w / 8);
    return concat([sign, chunk('IHDR', head), chunk('IDAT', await deflate(rows(p, row))), chunk('IEND', new Uint8Array(0))]);
  }
  if (pal.pictures <= 0.05) {
    head.set([4, 3], 8);
    return concat([sign, chunk('IHDR', head), chunk('PLTE', Uint8Array.from(pal.cols.flat())), chunk('IDAT', await deflate(rows(pack(pal.idx, w, h, 4), Math.ceil(w / 2)))), chunk('IEND', new Uint8Array(0))]);
  }
  head.set([8, 2], 8);
  const raw = new Uint8Array((w * 3 + 1) * h), s = img.data;
  for (let y = 0; y < h; y++) {
    const o = y * (w * 3 + 1); raw[o] = 1;
    for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) raw[o + 1 + x * 3 + c] = s[(y * w + x) * 4 + c] - (x ? s[(y * w + x - 1) * 4 + c] : 0);
  }
  return concat([sign, chunk('IHDR', head), chunk('IDAT', await deflate(raw)), chunk('IEND', new Uint8Array(0))]);
}
