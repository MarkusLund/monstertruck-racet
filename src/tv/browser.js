// Det lille av en nettleser spillet trenger på Apple TV, der det ikke finnes noen. Spillet kjører i JavaScriptCore, og `__n` er
// C++-delen (ios/TV/Motor). Denne fila må være den første som importeres: resten av koden leser window og document når den lastes.
// Menyene og HUD-en er ikke HTML her, så document har bare lerreter. Skjermen beskrives som data (ui.js) og tegnes i SwiftUI.
const n = globalThis.__n, g = globalThis;

g.window = g.self = g;
Object.assign(g, n.globals); // __device
g.devicePixelRatio = 1;
g.innerWidth = n.width;
g.innerHeight = n.height;
g.performance = { now: n.now };
const say = (...a) => n.log(a.map((x) => (x?.stack ? `${x}\n${x.stack}` : typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' '));
g.console = { log: say, info: say, warn: say, error: say, debug() {} };
g.matchMedia = () => ({ matches: !!g.__device?.calm }); // «Reduser bevegelse» i innstillingene på Apple TV
g.location = { search: n.query, pathname: '/', hash: '', protocol: 'app:', host: 'tv', href: '' };
g.history = { replaceState() {} };
g.navigator = { userAgent: 'AppleTV' };
g.localStorage = { getItem: (k) => n.load(String(k)), setItem: (k, v) => n.save(String(k), String(v)), removeItem: (k) => n.save(String(k), null) };
g.crypto = {
  getRandomValues: (a) => { n.random(a); return a; },
  randomUUID() {
    const b = g.crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    return [...b].map((x, i) => `${[4, 6, 8, 10].includes(i) ? '-' : ''}${x.toString(16).padStart(2, '0')}`).join('');
  },
};
g.webkit = { messageHandlers: { monstertruck: { postMessage: (m) => n.post(JSON.stringify(m)) } } };

// JavaScriptCore har ikke URLSearchParams.
g.URLSearchParams ??= class {
  constructor(init = '') {
    this.map = new Map(typeof init === 'string'
      ? init.replace(/^\?/, '').split('&').filter(Boolean).map((p) => { const [k, v = ''] = p.split('='); return [decodeURIComponent(k), decodeURIComponent(v)]; })
      : Object.entries(init));
  }
  get size() { return this.map.size; }
  has(k) { return this.map.has(k); }
  get(k) { return this.map.get(k) ?? null; }
  set(k, v) { this.map.set(k, String(v)); }
  toString() { return [...this.map].map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&'); }
};

// ---------- Hendelser og tid ----------

class Target {
  addEventListener(type, fn) { ((this.on ??= {})[type] ??= new Set()).add(fn); }
  removeEventListener(type, fn) { this.on?.[type]?.delete(fn); }
  dispatchEvent(e) { for (const fn of [...(this.on?.[e.type] ?? [])]) fn(e); return true; }
}
const win = new Target();
for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent']) g[k] = win[k].bind(win);

let frames = [], nextId = 1;
const timers = new Map();
g.requestAnimationFrame = (fn) => { frames.push([nextId, fn]); return nextId++; };
g.cancelAnimationFrame = (id) => { frames = frames.filter(([i]) => i !== id); };
g.setTimeout = (fn, ms = 0, ...args) => { timers.set(nextId, { at: n.now() + ms, fn, args }); return nextId++; };
g.setInterval = (fn, ms = 0, ...args) => { timers.set(nextId, { at: n.now() + ms, every: Math.max(4, ms), fn, args }); return nextId++; };
g.clearTimeout = g.clearInterval = (id) => { timers.delete(id); };

// En feil i én av dem skal ikke stoppe de andre.
const attempt = (fn, ...args) => { try { fn(...args); } catch (e) { console.error(e); } };
n.frame = (at) => { // at: da skjermen sist viste et bilde
  const now = n.now();
  for (const [id, t] of [...timers]) {
    if (t.at > now || !timers.has(id)) continue;
    if (t.every) t.at = Math.max(t.at + t.every, now); else timers.delete(id);
    attempt(t.fn, ...t.args);
  }
  for (const id of n.audio.tick() ?? []) { const s = ending.get(id); ending.delete(id); if (s?.onended) attempt(() => s.onended()); }
  const run = frames;
  frames = [];
  let failed;
  for (const frame of run) try { frame[1](at ?? now); } catch (e) { failed = e; frames.push(frame); } // spill-løkka ber om neste bilde til slutt, så den må få et nytt forsøk
  if (failed) throw failed; // Game.mm skriver den til loggen, og viser den når det har skjedd mange ganger
};
n.emit = (type, values) => {
  if (type === 'visible') {
    document.hidden = !values[0];
    document.dispatchEvent({ type: 'visibilitychange' });
    if (document.hidden) win.dispatchEvent({ type: 'blur' }); // taster som holdes nede når appen forlates, blir aldri sluppet
  }
  g.__native?.(type, ...values);
};

// ---------- Lerret ----------

const NAMES = { black: [0, 0, 0, 1], white: [1, 1, 1, 1], transparent: [0, 0, 0, 0] };
const colors = new Map();
function color(css) {
  let c = colors.get(css);
  if (c) return c;
  let m;
  if (NAMES[css]) c = NAMES[css];
  else if ((m = /^#([0-9a-f]+)$/i.exec(css))) {
    const h = m[1].length < 6 ? [...m[1]].map((x) => x + x).join('') : m[1];
    c = [0, 2, 4, 6].map((i) => (i < h.length ? parseInt(h.slice(i, i + 2), 16) / 255 : 1));
  } else if ((m = /^rgba?\(([^)]*)\)$/i.exec(css))) {
    const v = m[1].split(/[\s,/]+/).filter(Boolean).map((x, i) => (x.endsWith('%') ? parseFloat(x) / 100 : parseFloat(x) / (i < 3 ? 255 : 1)));
    c = [v[0], v[1], v[2], v[3] ?? 1].map((x) => Math.max(0, Math.min(1, x)));
  }
  if (!c || c.some((x) => !Number.isFinite(x))) return null; // nettleseren beholder den forrige fargen
  if (colors.size > 500) colors.clear();
  colors.set(css, c);
  return c;
}

class Gradient {
  constructor(...head) { this.head = head; this.stops = []; }
  addColorStop(at, css) { this.stops.push([at, ...color(css)]); }
  get paint() { return [...this.head, ...this.stops.sort((a, b) => a[0] - b[0]).flat()]; }
}

const BLEND = { 'source-over': 0, multiply: 1, screen: 2, overlay: 3, darken: 4, lighten: 5, copy: 17, 'source-in': 18, 'source-out': 19, 'source-atop': 20, 'destination-over': 21, 'destination-in': 22, 'destination-out': 23, 'destination-atop': 24, xor: 25, lighter: 27 };
const START = {
  fill: [0, 0, 0, 1], line: [0, 0, 0, 1], alpha: 1, blend: 0, shadow: [0, 0, 0, 0], sx: 0, sy: 0, blur: 0, width: 1, cap: 0, join: 0, miter: 10, dash: [], dashAt: 0,
  px: 10, weight: 400, italic: false, family: '', align: 0, base: 0,
};
const pick = (name, map) => ({ set(v) { if (v in map) this.s[name] = map[v]; }, get() { return Object.keys(map).find((k) => map[k] === this.s[name]); } });
const plain = (name) => ({ set(v) { if (v !== undefined) this.s[name] = v; }, get() { return this.s[name]; } });
const paint = (name) => ({ set(v) { this.s[`${name}Css`] = v; const c = v instanceof Gradient ? v : color(v); if (c) this.s[name] = c; }, get() { return this.s[`${name}Css`] ?? '#000000'; } });

class Context2D {
  constructor(canvas) { this.canvas = canvas; this.reset(); }
  reset() { this.s = { ...START }; this.stack = []; }
  get h() { return this.canvas.h; }
  save() { this.stack.push({ ...this.s }); n.c2d.save(this.h); }
  restore() { if (!this.stack.length) return; this.s = this.stack.pop(); n.c2d.restore(this.h); }
  translate(x, y) { n.c2d.translate(this.h, x, y); }
  scale(x, y) { n.c2d.scale(this.h, x, y); }
  rotate(a) { n.c2d.rotate(this.h, a); }
  transform(...m) { n.c2d.transform(this.h, ...m); }
  resetTransform() { n.c2d.reset(this.h); }
  setTransform(...m) { n.c2d.reset(this.h); n.c2d.transform(this.h, ...m); }

  beginPath() { n.c2d.begin(this.h); }
  closePath() { n.c2d.close(this.h); }
  moveTo(x, y) { n.c2d.move(this.h, x, y); }
  lineTo(x, y) { n.c2d.line(this.h, x, y); }
  quadraticCurveTo(a, b, x, y) { n.c2d.quad(this.h, a, b, x, y); }
  bezierCurveTo(a, b, c, d, x, y) { n.c2d.cubic(this.h, a, b, c, d, x, y); }
  rect(x, y, w, h) { n.c2d.rect(this.h, x, y, w, h); }
  roundRect(x, y, w, h, r = 0) { n.c2d.round(this.h, x, y, w, h, Array.isArray(r) ? r[0] ?? 0 : r); }
  arc(x, y, r, from, to, counter = false) { n.c2d.ellipse(this.h, x, y, r, r, 0, from, to, counter); }
  ellipse(x, y, rx, ry, turn, from, to, counter = false) { n.c2d.ellipse(this.h, x, y, rx, ry, turn, from, to, counter); }

  get fx() { const { s } = this; return s.shadow[3] && (s.blur || s.sx || s.sy) ? [s.alpha, s.blend, s.sx, s.sy, s.blur, ...s.shadow] : [s.alpha, s.blend]; }
  get stroke_() { const { s } = this; return [s.width, s.cap, s.join, s.miter, s.dashAt, ...(s.dash.length % 2 ? [...s.dash, ...s.dash] : s.dash)]; }
  fill(rule) { n.c2d.fill(this.h, this.s.fill.paint ?? this.s.fill, this.fx, rule === 'evenodd'); }
  stroke() { n.c2d.stroke(this.h, this.s.line.paint ?? this.s.line, this.fx, this.stroke_); }
  clip(rule) { n.c2d.clip(this.h, rule === 'evenodd'); }
  fillRect(x, y, w, h) { n.c2d.fillRect(this.h, x, y, w, h, this.s.fill.paint ?? this.s.fill, this.fx); }
  strokeRect(x, y, w, h) { n.c2d.strokeRect(this.h, x, y, w, h, this.s.line.paint ?? this.s.line, this.fx, this.stroke_); }
  clearRect(x, y, w, h) { n.c2d.clearRect(this.h, x, y, w, h); }
  setLineDash(d) { this.s.dash = [...d]; }

  set font(css) {
    const m = /^(.*?)([\d.]+)px\s*(?:\/\S+)?\s*(.*)$/.exec(css);
    if (!m) return;
    const { s } = this, first = m[3].split(',')[0].trim();
    s.px = Number(m[2]);
    s.weight = Number(/\b[1-9]00\b/.exec(m[1])?.[0] ?? (m[1].includes('bold') ? 700 : 400));
    s.italic = /italic|oblique/.test(m[1]);
    s.family = /^(system-ui|sans-serif|-apple-system)$/.test(first) ? '' : first.replace(/["']/g, '');
    s.font = css;
  }
  get font() { return this.s.font ?? '10px sans-serif'; }
  write(text, x, y, max, colors_, line) {
    const { s } = this, args = [s.px, s.weight, s.italic, s.family];
    const k = max === undefined ? 1 : Math.min(1, max / Math.max(1, n.c2d.measure(String(text), ...args)));
    if (k < 1) { n.c2d.save(this.h); n.c2d.translate(this.h, x, 0); n.c2d.scale(this.h, k, 1); n.c2d.translate(this.h, -x, 0); }
    n.c2d.text(this.h, String(text), x, y, ...args, s.align, s.base, colors_, this.fx, line);
    if (k < 1) n.c2d.restore(this.h);
  }
  fillText(text, x, y, max) { this.write(text, x, y, max, this.s.fill.paint ?? this.s.fill, []); }
  strokeText(text, x, y, max) { this.write(text, x, y, max, this.s.line.paint ?? this.s.line, this.stroke_); }
  measureText(text) { const { s } = this; return { width: n.c2d.measure(String(text), s.px, s.weight, s.italic, s.family) }; }

  createLinearGradient(x0, y0, x1, y1) { return new Gradient(0, x0, y0, 0, x1, y1, 0); }
  createRadialGradient(x0, y0, r0, x1, y1, r1) { return new Gradient(1, x0, y0, r0, x1, y1, r1); }

  // drawImage(bilde, x, y), (bilde, x, y, b, h) eller (bilde, utsnitt …, plass …)
  drawImage(img, ...a) {
    const src = img.snapshot?.() ?? img.h, { width: w, height: h } = img;
    const v = a.length === 2 ? [0, 0, w, h, ...a, w, h] : a.length === 4 ? [0, 0, w, h, ...a] : a;
    n.c2d.image(this.h, src, ...v, this.fx);
  }
  createImageData(w, h) { return new g.ImageData(w, h); }
  getImageData(x, y, w, h) { const d = new g.ImageData(w, h); n.c2d.get(this.h, x, y, w, h, d.data); return d; }
  putImageData(d, x, y) { n.c2d.put(this.h, x, y, d.width, d.height, d.data); }
}
Object.defineProperties(Context2D.prototype, {
  fillStyle: paint('fill'), strokeStyle: paint('line'), globalAlpha: plain('alpha'), lineWidth: plain('width'), miterLimit: plain('miter'), lineDashOffset: plain('dashAt'),
  shadowBlur: plain('blur'), shadowOffsetX: plain('sx'), shadowOffsetY: plain('sy'), shadowColor: { set(v) { this.s.shadow = color(v) ?? this.s.shadow; } },
  globalCompositeOperation: pick('blend', BLEND), lineCap: pick('cap', { butt: 0, round: 1, square: 2 }), lineJoin: pick('join', { miter: 0, round: 1, bevel: 2 }),
  textAlign: pick('align', { left: 0, start: 0, center: 0.5, right: 1, end: 1 }), textBaseline: pick('base', { alphabetic: 0, middle: 1, top: 2, hanging: 2, bottom: 3, ideographic: 3 }),
});

g.ImageData = class ImageData {
  constructor(a, b, c) { if (typeof a === 'number') { this.width = a; this.height = b; this.data = new Uint8ClampedArray(a * b * 4); } else { this.data = a; this.width = b; this.height = c ?? a.length / 4 / b; } }
};

let screenTaken = false;
export class Canvas extends Target {
  constructor(w = 300, h = 150) { super(); this.w = w; this.hh = h; this.style = { setProperty() {} }; this.nodeName = 'CANVAS'; }
  get width() { return this.w; }
  set width(v) { this.w = Math.max(0, Math.round(v)); this.resized(); }
  get height() { return this.hh; }
  set height(v) { this.hh = Math.max(0, Math.round(v)); this.resized(); }
  resized() {
    if (this.gl) n.glResize(this.gl, this.w, this.hh);
    else if (this.native) { n.c2d.size(this.native, this.w, this.hh); this.g2?.reset(); }
  }
  get h() { return (this.native ??= n.c2d.make(this.w, this.hh)); }
  getContext(type, opt = {}) {
    if (type === '2d') return (this.g2 ??= new Context2D(this));
    return type === 'webgl2' ? (this.gl ??= webgl(this, opt)) : null;
  }
  // Det som er tegnet med WebGL, som et vanlig bilde.
  snapshot() {
    if (!this.gl) return null;
    this.shot = this.shot?.width === this.w && this.shot.height === this.hh ? this.shot : new Canvas(this.w, this.hh);
    n.glRead(this.gl, this.shot.h);
    return this.shot.h;
  }
  setAttribute() {}
  getBoundingClientRect() { return { left: 0, top: 0, width: n.width, height: n.height }; }
}
g.HTMLCanvasElement = Canvas;
const toScreen = n.image;
n.image = (key, canvas) => toScreen(key, canvas?.h ?? null);

function webgl(canvas, { antialias = true, alpha = true }) {
  const onScreen = canvas.id === 'game' && !screenTaken;
  const gl = n.gl(canvas.width, canvas.height, antialias, onScreen);
  if (!gl) return null;
  screenTaken ||= onScreen;
  gl.canvas = canvas;
  gl.getContextAttributes = () => ({ alpha, antialias, depth: true, stencil: true, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  gl.getSupportedExtensions = () => ['EXT_texture_filter_anisotropic', 'OES_texture_float_linear', 'EXT_color_buffer_half_float', 'EXT_color_buffer_float'].filter((x) => gl.getExtension(x));
  Object.defineProperties(gl, { drawingBufferWidth: { get: () => canvas.width }, drawingBufferHeight: { get: () => canvas.height } });
  // Et lerret sendes videre som pikslene sine.
  for (const f of ['texImage2D', 'texSubImage2D']) {
    const native = gl[f];
    gl[f] = (...a) => {
      const last = a.at(-1);
      if (last instanceof Canvas) a[a.length - 1] = last.snapshot() ?? last.h;
      else if (last?.data && last.width) { a.splice(-3, 3, last.width, last.height, ...(f === 'texImage2D' ? [0] : []), a.at(-3), a.at(-2), last.data); }
      native.apply(gl, a);
    };
  }
  return gl;
}

// ---------- Dokumentet ----------

const doc = new Target();
g.document = doc;
const screen = new Canvas(n.width, n.height);
screen.id = 'game';
Object.assign(doc, {
  hidden: false,
  body: {
    classList: { add() {}, remove() {}, toggle() {} },
    // Bare ?debug legger noe her: tallene vises av SwiftUI og går til loggen.
    appendChild(el) { return Object.defineProperty(el, 'textContent', { set(t) { n.show('debug', JSON.stringify(t)); n.log(t.replaceAll('\n', ' · ')); } }); },
  },
  getElementById: (id) => (id === 'game' ? screen : null),
  createElement: () => new Canvas(),
  createElementNS: () => new Canvas(),
  querySelectorAll: () => [],
  querySelector: () => null,
});

// ---------- Lyd ----------

const A = n.audio, ending = new Map();
let sourceId = 1;

class Param {
  constructor(node, i, v) { Object.assign(this, { node, i, v }); }
  get value() { return this.v; }
  set value(v) { this.v = v; A.value(this.node.h, this.i, v); }
  event(kind, v, t, tau) { this.v = v; A.event(this.node.h, this.i, kind, v, t, tau); return this; }
  setValueAtTime(v, t) { return this.event(0, v, t, 0); }
  linearRampToValueAtTime(v, t) { return this.event(1, v, t, 0); }
  exponentialRampToValueAtTime(v, t) { return this.event(2, v, t, 0); }
  setTargetAtTime(v, t, tau) { return this.event(3, v, t, tau); }
  cancelScheduledValues(t) { A.cancel(this.node.h, this.i, t); return this; }
}

class Node {
  constructor(ctx, kind, params = {}, x = 0) {
    this.context = ctx;
    this.h = kind === 'out' ? A.output() : A.node(kind, x);
    Object.entries(params).forEach(([name, v], i) => { this[name] = new Param(this, i, v); });
  }
  connect(to, output = 0) {
    if (this.parts) this.parts[output].connect(to);
    else if (to instanceof Param) A.drive(this.h, to.node.h, to.i);
    else A.connect(this.h, to.h);
    return to;
  }
  disconnect(to) { for (const x of this.parts ?? [this]) A.disconnect(x.h, to?.h ?? null); }
  set channelCount(c) { this.mono_ = c === 1; }
  set channelCountMode(m) { A.mono(this.h, !!this.mono_ && m === 'explicit'); }
  set type(t) { this.type_ = t; A.type(this.h, t); }
  get type() { return this.type_; }
  set curve(c) { this.curve_ = c; A.curve(this.h, c); }
  get curve() { return this.curve_; }
  set loop(on) { A.loop(this.h, on); }
  set buffer(b) { this.buffer_ = b; if (b) A.use(this.h, (b.h ??= A.buffer(b.data[0], b.data[1] ?? [], b.sampleRate))); }
  get buffer() { return this.buffer_; }
  setPeriodicWave(w) { A.useWave(this.h, w); }
  start(t = 0, offset = 0, length = 0) {
    const id = sourceId++;
    ending.set(id, this); // JS holder på noden så lenge den spiller, som i nettleseren
    A.notify(this.h, id);
    A.begin(this.h, t, offset, length);
  }
  stop(t = 0) { A.stop(this.h, t); }
}

class AudioBuffer {
  constructor(channels, length, sampleRate) { Object.assign(this, { numberOfChannels: channels, length, sampleRate, duration: length / sampleRate, data: Array.from({ length: channels }, () => new Float32Array(length)) }); }
  getChannelData(c) { return this.data[c]; }
}

g.AudioContext = class AudioContext extends Target {
  constructor() { super(); this.sampleRate = A.start(); this.state = 'running'; this.destination = new Node(this, 'out'); }
  get currentTime() { return A.time(); }
  createGain() { return new Node(this, 'gain', { gain: 1 }); }
  createOscillator() { return new Node(this, 'osc', { frequency: 440, detune: 0 }); }
  createBufferSource() { return new Node(this, 'source', { playbackRate: 1, detune: 0 }); }
  createBiquadFilter() { return new Node(this, 'biquad', { frequency: 350, Q: 1, gain: 0, detune: 0 }); }
  createStereoPanner() { return new Node(this, 'pan', { pan: 0 }); }
  createDelay(most = 1) { return new Node(this, 'delay', { delayTime: 0 }, most); }
  createWaveShaper() { return new Node(this, 'shaper'); }
  createDynamicsCompressor() { return new Node(this, 'comp', { threshold: -24, knee: 30, ratio: 12, attack: 0.003, release: 0.25 }); }
  createConvolver() { return new Node(this, 'verb'); }
  createChannelSplitter(count) {
    const s = new Node(this, 'gain', { gain: 1 });
    const parts = Array.from({ length: count }, (_, i) => { const c = new Node(this, 'channel', {}, i); A.connect(s.h, c.h); return c; });
    s.parts = parts;
    return s;
  }
  createBuffer(channels, length, rate) { return new AudioBuffer(channels, length, rate); }
  createPeriodicWave(re, im) { return A.wave(re, im); }
  async suspend() { A.run(false); this.state = 'suspended'; }
  async resume() { A.run(true); this.state = 'running'; }
};
