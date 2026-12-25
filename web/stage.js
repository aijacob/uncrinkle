// Draws the page anywhere between "as photographed" (t = 0) and "flat and clean" (t = 1).
const VS = `attribute vec2 a,b,p,q; uniform float t; varying vec2 vp,vq; void main(){ vec2 c=mix(a,b,t); vp=p; vq=q; gl_Position=vec4(c.x*2.-1.,1.-c.y*2.,0.,1.); }`;
const FS = `precision mediump float; varying vec2 vp,vq; uniform sampler2D photo,scan; uniform float mixin,dim; void main(){ vec3 c=mix(texture2D(photo,vp).rgb,texture2D(scan,vq).rgb,mixin); vec2 e=step(vec2(0.),vp)*step(vp,vec2(1.)); float k=mix(e.x*e.y,1.,dim); gl_FragColor=vec4(c*k,k); }`;
const FB = `precision mediump float; varying vec2 vp; uniform sampler2D photo; uniform float fade; void main(){ gl_FragColor=vec4(texture2D(photo,vp).rgb*fade,fade); }`;

export function createStage(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, preserveDrawingBuffer: true });
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = fs => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); ['a', 'b', 'p', 'q'].forEach((n, i) => gl.bindAttribLocation(p, i, n)); gl.linkProgram(p); return p; };
  const page = prog(FS), back = prog(FB), u = (p, n) => gl.getUniformLocation(p, n);
  const max = Math.min(2048, gl.getParameter(gl.MAX_TEXTURE_SIZE));
  const tex = source => {
    const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x);
    let s = source; const k = max / Math.max(s.width, s.height);
    if (k < 1) { const c = document.createElement('canvas'); c.width = Math.round(s.width * k); c.height = Math.round(s.height * k); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(s, 0, 0, c.width, c.height); s = c; }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, s);
    for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b);
    return x;
  };
  let cur = null, t = 0;
  const fit = (w, h, pad = 0.02) => { const cw = canvas.clientWidth || 1, ch = canvas.clientHeight || 1, k = Math.min(cw * (1 - pad * 2) / w, ch * (1 - pad * 2) / h); return { x: (1 - w * k / cw) / 2, y: (1 - h * k / ch) / 2, w: w * k / cw, h: h * k / ch }; };
  const grid = (n, fill) => { const v = new Float32Array(n * n * 8), idx = new Uint16Array((n - 1) * (n - 1) * 6); let o = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) v.set(fill(i / (n - 1), j / (n - 1), j * n + i), (j * n + i) * 8); for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const k = j * n + i; idx.set([k, k + 1, k + n, k + 1, k + n + 1, k + n], o); o += 6; } return { v, idx }; };
  const bufs = [0, 1, 2, 3].map(() => gl.createBuffer());
  const load = (k, g) => { gl.bindBuffer(gl.ARRAY_BUFFER, bufs[k]); gl.bufferData(gl.ARRAY_BUFFER, g.v, gl.DYNAMIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufs[k + 1]); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.idx, gl.DYNAMIC_DRAW); return g.idx.length; };
  let counts = [0, 0];
  const layout = () => {
    if (!cur) return;
    const r = Math.min(2, window.devicePixelRatio || 1); canvas.width = Math.round(canvas.clientWidth * r); canvas.height = Math.round(canvas.clientHeight * r);
    const P = fit(cur.pw, cur.ph); cur.box = P;
    counts[0] = load(0, grid(2, (x, y) => [P.x + x * P.w, P.y + y * P.h, P.x + x * P.w, P.y + y * P.h, x, y, x, y]));
    if (cur.mesh) { const S = cur.sheet = fit(1, cur.aspect, cur.pad), m = cur.mesh; counts[1] = load(2, grid(m.n, (x, y, k) => { const a = m.xs[k] / (cur.iw - 1), b = m.ys[k] / (cur.ih - 1); return [P.x + a * P.w, P.y + b * P.h, S.x + x * S.w, S.y + y * S.h, a, b, x, y]; })); }
  };
  const bind = k => { gl.bindBuffer(gl.ARRAY_BUFFER, bufs[k]); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufs[k + 1]); for (let i = 0; i < 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 2, gl.FLOAT, false, 32, i * 8); } };
  const ease = x => x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x);
  const draw = () => {
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (!cur) return;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, cur.photo);
    const fade = cur.mesh ? 1 - ease(t * 2.2) : 1;
    if (fade > 0) { gl.useProgram(back); gl.uniform1i(u(back, 'photo'), 0); gl.uniform1f(u(back, 'fade'), fade); gl.uniform1f(u(back, 't'), 0); bind(0); gl.drawElements(gl.TRIANGLES, counts[0], gl.UNSIGNED_SHORT, 0); }
    if (!cur.mesh) return;
    gl.useProgram(page); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, cur.scan);
    gl.uniform1i(u(page, 'photo'), 0); gl.uniform1i(u(page, 'scan'), 1); gl.uniform1f(u(page, 't'), ease(t / 0.8)); gl.uniform1f(u(page, 'mixin'), ease((t - 0.45) / 0.55)); gl.uniform1f(u(page, 'dim'), ease(t * 5));
    bind(2); gl.drawElements(gl.TRIANGLES, counts[1], gl.UNSIGNED_SHORT, 0);
  };
  return {
    /** photo: anything drawable, iw/ih: photo size the mesh refers to, scan: canvas or null while working */
    show({ photo, iw, ih, scan, mesh, aspect, pad }) {
      if (cur) { gl.deleteTexture(cur.photo); if (cur.scan) gl.deleteTexture(cur.scan); }
      cur = { photo: tex(photo), pw: photo.width, ph: photo.height, iw, ih, scan: scan && tex(scan), mesh: scan && mesh, aspect, pad };
      layout(); draw();
    },
    clear() { cur = null; draw(); },
    set(v) { t = v; draw(); }, get t() { return t; },
    resize() { layout(); draw(); },
    get photoBox() { return cur && cur.box; }, get sheetBox() { return cur && cur.sheet; },
  };
}
