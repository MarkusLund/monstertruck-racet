// Lydgrafene som spilles likt i Chrome og i TV-motoren. Hver er [sekunder, (ctx, ut, hvertBilde) => …]; hvertBilde(fn) kaller
// fn(t) før hver FRAME prøver, som spill-løkka gjør.
import { Music } from '../../../../src/music.js';
import { Sound } from '../../../../src/sound.js';
import { EngineVoice, makeEngineAssets, rng } from '../../../../src/engine-sound.js';

export const FRAME = 768;
const G = {};

const noise = (ctx, secs = 1, channels = 1, seed = 3) => {
  const b = ctx.createBuffer(channels, Math.round(secs * ctx.sampleRate), ctx.sampleRate), r = rng(seed);
  for (let c = 0; c < channels; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = (r() * 2 - 1) * 0.5; }
  return b;
};
const source = (ctx, buffer, at = 0) => { const s = ctx.createBufferSource(); s.buffer = buffer; s.start(at); return s; };
const osc = (ctx, type, f, at = 0) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(at); return o; };
const gain = (ctx, v) => { const g = ctx.createGain(); g.gain.value = v; return g; };

for (const type of ['lowpass', 'highpass', 'bandpass', 'notch', 'peaking', 'lowshelf', 'highshelf']) {
  G[`filter ${type}`] = [1, (ctx, out) => {
    const f = ctx.createBiquadFilter();
    Object.assign(f, { type }); f.frequency.value = 900; f.Q.value = 2.5; f.gain.value = 7;
    source(ctx, noise(ctx, 1, 2)).connect(f).connect(out);
  }];
  G[`filter ${type}, glir`] = [1.5, (ctx, out) => {
    const f = ctx.createBiquadFilter();
    Object.assign(f, { type }); f.Q.value = 2.5; f.gain.value = -9;
    f.frequency.setValueAtTime(200, 0); f.frequency.exponentialRampToValueAtTime(6000, 0.6); f.frequency.setTargetAtTime(400, 0.7, 0.05);
    source(ctx, noise(ctx, 1.5)).connect(f).connect(out);
  }];
}
for (const type of ['sine', 'triangle', 'square', 'sawtooth']) for (const f of [74, 466, 2638]) G[`${type} ${f} Hz`] = [0.5, (ctx, out) => osc(ctx, type, f, 0.01).connect(out)];
// Starter på en hel blokk: Chrome bruker ellers verdiene fra starten av blokka i den første, og LFO-en står til oscillatoren begynner.
G['oscillator glir'] = [1, (ctx, out) => { const o = osc(ctx, 'triangle', 300, 0.096); o.frequency.setValueAtTime(110, 0.096); o.frequency.exponentialRampToValueAtTime(20, 0.9); o.stop(0.95); o.connect(gain(ctx, 0.5)).connect(out); }];
G['egen bølge, vibrato fra node'] = [1, (ctx, out) => {
  const o = ctx.createOscillator(), depth = gain(ctx, 0);
  o.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(9), new Float32Array([0, 1, 0.8, 0.65, 0.45, 0.3, 0.2, 0.12, 0.08])));
  o.frequency.value = 523; o.detune.value = 7;
  depth.gain.setValueAtTime(0, 0.1); depth.gain.linearRampToValueAtTime(30, 0.4);
  osc(ctx, 'sine', 5.2).connect(depth); depth.connect(o.detune);
  o.connect(out); o.start(0);
}];
G['node styrer forsterkning'] = [0.5, (ctx, out) => { const g = gain(ctx, 0.5); osc(ctx, 'sine', 30).connect(gain(ctx, 0.4)).connect(g.gain); osc(ctx, 'sine', 440).connect(g).connect(out); }];
G['buffer, 22 kHz og fart 1,3'] = [0.8, (ctx, out) => {
  const b = ctx.createBuffer(1, 22050, 22050), d = b.getChannelData(0), r = rng(5);
  for (let i = 0; i < d.length; i++) d[i] = 0.4 * Math.sin(i * 0.09) + 0.2 * (r() - 0.5);
  const s = ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = 1.3; s.connect(out); s.start(0.0123);
}];
G['buffer i løkke, farten glir, stereo'] = [1.5, (ctx, out) => {
  const s = ctx.createBufferSource(), n = 9000, b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = 0.5 * Math.sin((2 * Math.PI * (30 + c * 20) * i) / n); }
  s.buffer = b; s.loop = true; s.playbackRate.setValueAtTime(0.4, 0); s.playbackRate.setTargetAtTime(3.2, 0.2, 0.2); s.connect(out); s.start(0, 0.05);
}];
G['buffer, utsnitt og stopp'] = [0.6, (ctx, out) => {
  const a = ctx.createBufferSource(), b = ctx.createBufferSource();
  a.buffer = b.buffer = noise(ctx, 1); b.playbackRate.value = 0.7;
  a.connect(out); b.connect(out); a.start(0.05, 0.31, 0.12); b.start(0.3); b.stop(0.45);
}];
G['nivå: ramper, mål og avbrudd'] = [2, (ctx, out) => {
  const g = ctx.createGain(), p = g.gain;
  p.setValueAtTime(0.0001, 0.05); p.exponentialRampToValueAtTime(0.8, 0.2); p.linearRampToValueAtTime(0.3, 0.4);
  p.setTargetAtTime(0.9, 0.5, 0.05); p.setTargetAtTime(0.1, 0.7, 0.1); p.setValueAtTime(0.6, 1.1); p.linearRampToValueAtTime(0, 1.6); p.cancelScheduledValues(1.55); p.setTargetAtTime(0, 1.3, 0.1);
  osc(ctx, 'sine', 330).connect(g).connect(out);
}];
G['nivå: ramper uten startpunkt'] = [0.6, (ctx, out) => { const g = ctx.createGain(); g.gain.linearRampToValueAtTime(0.1, 0.5); osc(ctx, 'sine', 330).connect(g).connect(out); }];
G['nivå: avbrutt midt i en rampe'] = [1, (ctx, out, each) => {
  const p = gain(ctx, 0.0001); p.gain.setValueAtTime(0.0001, 0.02); p.gain.exponentialRampToValueAtTime(1, 0.8);
  let cut = false;
  each((t) => { if (t > 0.6 && !cut) { cut = true; p.gain.cancelScheduledValues(t); p.gain.setTargetAtTime(0, t, 0.1); } });
  osc(ctx, 'sine', 330).connect(p).connect(out);
}];
G['nivå: nye mål i hvert bilde'] = [1, (ctx, out, each) => { const p = gain(ctx, 0); each((t) => { p.gain.setTargetAtTime(0.5 + 0.4 * Math.sin(t * 9), t, 0.04); }); osc(ctx, 'sine', 330).connect(p).connect(out); }];
G['start mellom to prøver'] = [0.3, (ctx, out) => { osc(ctx, 'sine', 466, 0.01231).connect(out); }];
for (const p of [-1, -0.3, 0, 0.35, 1]) G[`panorering ${p}`] = [0.3, (ctx, out) => {
  const a = ctx.createStereoPanner(), b = ctx.createStereoPanner(); a.pan.value = b.pan.value = p;
  osc(ctx, 'sine', 330).connect(a).connect(out); source(ctx, noise(ctx, 0.3, 2)).connect(gain(ctx, 0.3)).connect(b).connect(out);
}];
G['panorering glir'] = [1, (ctx, out) => { const a = ctx.createStereoPanner(); a.pan.setValueAtTime(-1, 0); a.pan.linearRampToValueAtTime(1, 0.9); osc(ctx, 'sine', 330).connect(a).connect(out); }];
G['forsinkelse'] = [1, (ctx, out) => { const d = ctx.createDelay(1); d.delayTime.setValueAtTime(0.1003, 0); d.delayTime.setTargetAtTime(0.15, 0.4, 0.1); source(ctx, noise(ctx, 0.8)).connect(d).connect(out); }];
G['forsinkelse, kort'] = [0.3, (ctx, out) => { const d = ctx.createDelay(1); d.delayTime.value = 0.0011; source(ctx, noise(ctx, 0.2)).connect(d).connect(out); }];
G['ekko i ring'] = [2, (ctx, out) => {
  const d = ctx.createDelay(1), f = ctx.createBiquadFilter(), g = gain(ctx, 0.6); d.delayTime.value = 0.21; f.frequency.value = 2200;
  source(ctx, noise(ctx, 0.05)).connect(d); d.connect(f); f.connect(g); g.connect(d); f.connect(out);
}];
G['bølgeformer'] = [0.5, (ctx, out) => { const s = ctx.createWaveShaper(), c = new Float32Array(1024); for (let i = 0; i < 1024; i++) c[i] = Math.tanh(2.2 * ((i / 1023) * 2 - 1)); s.curve = c; osc(ctx, 'sine', 330).connect(gain(ctx, 1.3)).connect(s).connect(out); }];
G['deling, mono'] = [0.4, (ctx, out) => {
  const src = source(ctx, noise(ctx, 0.4, 2)), split = ctx.createChannelSplitter(2), m = gain(ctx, 0.5), right = ctx.createStereoPanner();
  m.channelCount = 1; m.channelCountMode = 'explicit'; right.pan.value = 1;
  src.connect(split); split.connect(gain(ctx, 1), 0); const a = gain(ctx, 0.8); split.connect(a, 1); a.connect(right).connect(out);
  src.connect(m).connect(out);
}];
G['romklang, mono inn'] = [2, (ctx, out) => { const v = ctx.createConvolver(), r = noise(ctx, 1.1, 2, 9); for (const c of [0, 1]) { const d = r.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= (1 - i / d.length) ** 2; } v.buffer = r; source(ctx, noise(ctx, 0.3), 0.1).connect(v).connect(out); }];
G['romklang, stereo inn'] = [2, (ctx, out) => { const v = ctx.createConvolver(), r = noise(ctx, 0.7, 2, 9); v.buffer = r; source(ctx, noise(ctx, 0.3, 2), 0.1).connect(v).connect(out); }];
const squeeze = (o) => [3, (ctx, out) => {
  const c = ctx.createDynamicsCompressor(), g = gain(ctx, 0.02); for (const k in o) c[k].value = o[k];
  g.gain.setValueAtTime(0.02, 0); for (const [v, t] of [[0.5, 0.3], [0.05, 0.9], [1.6, 1.2], [0.1, 1.5], [0.8, 2.2]]) g.gain.setValueAtTime(v, t);
  source(ctx, noise(ctx, 3, 2)).connect(g).connect(c).connect(out);
}];
G.kompressor = squeeze({});
G['kompressor, spillets'] = squeeze({ threshold: -16, knee: 12, ratio: 3.5, attack: 0.004, release: 0.25 });
G['kompressor, spillets begrenser'] = squeeze({ threshold: -5, knee: 2, ratio: 20, attack: 0.001, release: 0.12 });

// ---------- Spillets egen lyd ----------

const song = (biome, seed, mode, secs) => [secs, (ctx, out, each) => {
  const m = new Music(ctx, out, gain(ctx, 0));
  m.lfo.connect(gain(ctx, 0)).connect(out); // Chrome lar ellers vibratoen stå stille når ingen tone bruker den
  each((t) => { m.play(mode, seed, { biome }); if (mode === 'race') { m.setLap(t > secs / 2 ? 1 : 0); m.setFinal(t > secs * 0.75); } m.tick(); });
}];
for (const [i, biome] of ['fjord', 'orken', 'sno', 'strand', 'vulkan', 'host', 'mane', 'by'].entries()) G[`musikk ${biome}`] = song(biome, 7 + i, 'race', 24);
G['musikk meny'] = song('', 4, 'menu', 24);
G['musikk nedtelling'] = song('fjord', 7, 'countdown', 4);

// Hele Sound med et liksomløp: fem trucker, alle hendelsene, nedtelling → løp → mål → meny.
export function race(sound, { events = true, loud = 1 } = {}) {
  const trucks = Array.from({ length: 5 }, (_, i) => ({ x: i * 4, z: i * 7, vx: 0, vz: 0, vy: 0, theta: 0.2 * i, turbo: 0, drift: 0, air: false, surface: 0, onRoad: true, plane: 0, rescue: 0 }));
  const game = { trucks, state: 'countdown', seed: 7, laps: 3, winner: 0, lap: () => 1 };
  const r = rng(11), all = [
    { type: 'coin' }, { type: 'item', item: 'rocket' }, { type: 'hit', cause: 'rocket' }, { type: 'jump' }, { type: 'trick', kind: 1 }, { type: 'trickland', count: 2 }, { type: 'crush' }, { type: 'bump', power: 20 },
    { type: 'item', item: 'shield' }, { type: 'item', item: 'oil' }, { type: 'item', item: 'mine' }, { type: 'item', item: 'barricade' }, { type: 'item', item: 'wheelloss' }, { type: 'item', item: 'plane' }, { type: 'hit', cause: 'oil' },
    { type: 'land', power: 18 }, { type: 'boost', tier: 3 }, { type: 'rescue', why: 'water' }, { type: 'boss' }, { type: 'lap', lap: 1 }, { type: 'hit', cause: 'mine' }, { type: 'trickfail' }, { type: 'startboost', perfect: true },
  ];
  let next = 3.4, k = 0, beeps = 0;
  return (t, dt) => {
    game.state = t < 3 ? 'countdown' : t < 34 ? 'racing' : 'finished';
    game.lap = () => (t > 26 ? 3 : t > 15 ? 2 : 1);
    if (game.state === 'countdown' && Math.floor(t) > beeps) { beeps++; sound.event({ type: 'tick' }); }
    if (t >= 3 && beeps < 9) { beeps = 9; sound.event({ type: 'go' }); }
    trucks.forEach((c, i) => {
      const v = game.state === 'racing' ? Math.min(38 - i, (t - 3) * (9 - i)) * (0.8 + 0.2 * Math.sin(t * 0.7 + i)) : 0, a = t * 0.3 + i * 0.1;
      Object.assign(c, { vx: v * Math.cos(a), vz: v * Math.sin(a), theta: a + 0.15 * Math.sin(t + i), x: 60 * Math.cos(a) + i * 5, z: 60 * Math.sin(a), drift: Math.max(0, Math.sin(t * 0.8 + i)) * 2.5, air: Math.sin(t * 1.1 + i) > 0.93, turbo: Math.sin(t * 0.5 + i) > 0.8 ? 1 : 0, surface: Math.floor(t / 4 + i) % 5, plane: i === 1 && t > 12 && t < 16 ? 1 : 0 });
    });
    if (events && game.state === 'racing' && t > next) { sound.event({ ...all[k++ % all.length], truck: k % 3 ? 0 : 1 + (k % 4) }); next = t + 0.25 + 0.5 * r() * loud; }
    sound.update(dt, game, { listeners: [0, 1], pans: [-0.4, 0.4, 0, 0, 0] });
  };
}
const whole = (secs, o) => [secs, (ctx, out, each) => {
  const Old = globalThis.AudioContext; globalThis.AudioContext = function () { return ctx; };
  const s = new Sound(); s.musicOn = o.music; s.unlock(); globalThis.AudioContext = Old;
  const step = race(s, o); let last = -FRAME / ctx.sampleRate;
  each((t) => { step(t, t - last); last = t; s.music.tick(); });
}];
G['motorer og effekter'] = whole(20, { music: false });
// Støtene spilles med fast fart: Chrome lar farten av og til stå en blokk (3 ms) for lenge når målet endres i hvert bilde. Det høres
// ikke, men støtene glir fra hverandre, og da sier ikke avviket noe om resten av grafen. «hele spillet» har den ekte farten.
// «uten 2x»: Chrome regner bølgeformeren på dobbel rate. TV-en gjør ikke det.
for (const twice of [true, false]) G[`én motor${twice ? '' : ', uten 2x'}`] = [8, (ctx, out, each) => {
  const make = ctx.createWaveShaper.bind(ctx);
  ctx.createWaveShaper = () => { const s = make(); if (!twice) Object.defineProperty(s, 'oversample', { set() {} }); return s; };
  const v = new EngineVoice(ctx, out, makeEngineAssets(ctx, rng(1)), 0);
  for (const p of [v.src.playbackRate, v.gritSrc.playbackRate]) { p.value = 1.7; p.setTargetAtTime = () => {}; }
  each((t) => v.update(FRAME / ctx.sampleRate, { on: true, speed: Math.min(40, t * 8), throttle: t % 3 > 2 ? 0 : 1, accel: 5, onRoad: true, own: true, gain: 1, pan: 0, slip: t % 4 }));
}];
G['bare motorer'] = whole(12, { music: false, events: false });
G['hele spillet'] = whole(42, { music: true });

export { G as graphs };

// Felles klokke for setTimeout, så begge sider rydder på samme tid.
export function clock() {
  let now = 0, list = [];
  globalThis.setTimeout = (fn, ms = 0) => { list.push([now + ms / 1000, fn]); return 1; };
  globalThis.setInterval = () => 1; // musikken tikkes fra each
  return (t) => { now = t; const due = list.filter((x) => x[0] <= t); list = list.filter((x) => x[0] > t); for (const [, fn] of due) fn(); };
}
