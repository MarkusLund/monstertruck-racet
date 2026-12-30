// Musikkens klanger. Trommer, bass og plukkede instrumenter regnes ut én gang til korte buffere (med den seedede
// generatoren), så hvert anslag bare koster en bufferkilde og en forsterker. Tonehøyden endres med avspillingsfarten.
// Bufferne har lav samplingsrate: det er halve arbeidet, og diskanten blir mykere.
import { rng } from './engine-sound.js';

export const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const RATE = 22050;

// Fyller en buffer på `dur` sekunder med fn(t, i) og toner ut de siste millisekundene, så den aldri slutter med et klikk.
function render(dur, fn) {
  const d = new Float32Array(Math.round(RATE * dur)), tail = RATE * 0.012;
  for (let i = 0; i < d.length; i++) d[i] = fn(i / RATE, i) * Math.min(1, (d.length - i) / tail);
  return d;
}
// Svingende deltoner: [forhold til grunntonen, styrke, utklingningstid]. Hver er en resonator (to multiplikasjoner per
// punktprøve), så det går fort også på en gammel telefon.
function partials(midi, dur, list, attack = 0.002) {
  const sum = new Float64Array(Math.round(RATE * dur));
  for (const [ratio, amp, decay] of list) {
    const w = (2 * Math.PI * hz(midi) * ratio) / RATE, r = Math.exp(-1 / (decay * RATE)), c = 2 * r * Math.cos(w);
    let y1 = 0, y2 = -amp * Math.sin(w) / r;
    for (let i = 1; i < sum.length; i++) {
      const y = c * y1 - r * r * y2;
      sum[i] += y;
      y2 = y1;
      y1 = y;
    }
  }
  return render(dur, (t, i) => sum[i] * Math.min(1, t / attack));
}

// Myk sagtann der de høye deltonene dør først, som et filter som lukker seg.
const saw = (midi, dur, count, close, decay) => partials(midi, dur, Array.from({ length: count }, (_, k) => [k + 1, 1 / (k + 1), 1 / (1 / decay + (k + 1) * close)]), 0.004);

// Plukket streng (Karplus–Strong): et støt som går rundt i en kort løkke og mister litt diskant for hver runde.
// tone: 0..1, hvor lyst anslaget er. sustain: hvor mye som er igjen etter hver runde.
function pluck(rand, period, dur, tone, sustain) {
  const line = new Float32Array(period);
  let lp = 0;
  for (let i = 0; i < period; i++) line[i] = lp += (rand() * 2 - 1 - lp) * tone;
  return render(dur, (t, i) => {
    const k = i % period, y = line[k];
    line[k] = sustain * 0.5 * (y + line[(k + 1) % period]);
    return y;
  });
}
const pluckMidi = (period) => 69 + 12 * Math.log2(RATE / (period + 0.5) / 440);

// Støy mellom to grensefrekvenser (ettpols filtre), formet av env(t).
function noise(rand, dur, low, high, env) {
  const a = 1 - Math.exp((-2 * Math.PI * high) / RATE), b = 1 - Math.exp((-2 * Math.PI * low) / RATE);
  let x = 0, y = 0;
  return render(dur, (t) => {
    x += a * (rand() * 2 - 1 - x);
    y += b * (x - y);
    return (x - y) * env(t);
  });
}
// Trommeskinn: en sinus som faller fra f0 til f1.
const skin = (dur, f0, f1, fall, decay) => render(dur, (t) => Math.min(1, t / 0.0015) * Math.exp(-t / decay) * Math.sin(2 * Math.PI * (f1 * t + (f0 - f1) * fall * (1 - Math.exp(-t / fall)))));
const mix = (a, b, level) => { for (let i = 0; i < Math.min(a.length, b.length); i++) a[i] += b[i] * level; return a; };
const decay = (tau) => (t) => Math.exp(-t / tau);

// midi: tonen bufferen er laget i (mangler for trommer). level: nivået instrumentet skal ha i miksen (toppen i bufferen er 1).
export const SAMPLES = {
  klokke: { midi: 76, level: 0.26, make: () => partials(76, 1.3, [[1, 1, 0.55], [2, 0.16, 0.4], [4, 0.12, 0.12], [5.4, 0.04, 0.05]]) },
  marimba: { midi: 72, level: 0.4, make: () => partials(72, 0.9, [[1, 1, 0.22], [3.93, 0.22, 0.06], [9.2, 0.04, 0.02]]) },
  stalpanne: { midi: 72, level: 0.32, make: () => partials(72, 1.2, [[1, 1, 0.36], [2, 0.5, 0.25], [3, 0.16, 0.14], [4.1, 0.07, 0.07]], 0.006) },
  gitar: { midi: pluckMidi(75), level: 0.52, make: (r) => pluck(r, 75, 1.6, 0.28, 0.992) },
  oud: { midi: pluckMidi(75), level: 0.6, make: (r) => mix(pluck(r, 75, 1.4, 0.25, 0.99), skin(0.12, 260, 190, 0.02, 0.04), 0.25) },
  elpiano: {
    midi: 64, level: 0.17,
    make: () => render(2.4, (t) => { const w = 2 * Math.PI * hz(64) * t; return Math.min(1, t / 0.004) * Math.exp(-t / 0.9) * Math.sin(w + 0.9 * Math.exp(-t / 0.35) * Math.sin(w)); }),
  },
  stikk: { midi: 64, level: 0.38, make: () => saw(64, 0.7, 10, 2.2, 0.25) },
  bassgitar: { midi: 40, level: 0.19, make: () => saw(40, 1.8, 10, 1.6, 1.1) },
  synthbass: { midi: 40, level: 0.175, make: () => saw(40, 1.6, 16, 0.9, 1.4) },
  dypbass: { midi: 40, level: 0.12, make: () => partials(40, 3, [[1, 1, 1.8], [2, 0.4, 1.2], [3, 0.16, 0.6], [4, 0.06, 0.3]], 0.012) },

  spark: { level: 0.29, make: (r) => mix(skin(0.3, 130, 50, 0.03, 0.09), noise(r, 0.02, 800, 3500, decay(0.004)), 0.3) },
  tungspark: { level: 0.28, make: (r) => mix(skin(0.45, 140, 44, 0.035, 0.14), noise(r, 0.02, 800, 3500, decay(0.005)), 0.3) },
  skarp: { level: 0.24, make: (r) => mix(noise(r, 0.24, 500, 3800, decay(0.06)), skin(0.24, 230, 180, 0.02, 0.05), 0.5) },
  klapp: { level: 0.2, make: (r) => noise(r, 0.22, 700, 2600, (t) => (t < 0.022 ? Math.exp(-(t % 0.011) / 0.004) : Math.exp((0.022 - t) / 0.045))) },
  kant: { level: 0.14, make: (r) => mix(skin(0.09, 900, 780, 0.01, 0.018), noise(r, 0.09, 600, 3000, decay(0.008)), 0.4) },
  tek: { level: 0.15, make: (r) => mix(skin(0.12, 560, 520, 0.01, 0.03), noise(r, 0.12, 900, 4000, decay(0.014)), 0.7) },
  hatt: { level: 0.07, make: (r) => noise(r, 0.07, 4500, 9000, decay(0.018)) },
  rasle: { level: 0.075, make: (r) => noise(r, 0.12, 3000, 7000, (t) => Math.min(1, t / 0.018) * Math.exp(-t / 0.03)) },
  konga: { level: 0.17, make: () => skin(0.26, 270, 235, 0.02, 0.07) },
  tamme: { level: 0.2, make: () => skin(0.4, 150, 95, 0.05, 0.13) },
  dum: { level: 0.22, make: () => skin(0.4, 110, 72, 0.04, 0.14) },
  bekken: { level: 0.07, make: (r) => noise(r, 1.4, 2500, 6500, (t) => Math.min(1, t / 0.02) * Math.exp(-t / 0.4)) },
};

// Melodistemmer som holder tonen, laget av oscillatorer. harm: deltonene, voices: forstemming i cent (én oscillator hver),
// vib: vibrato i cent på lange toner, open: filteret åpner seg fra → til (Hz), glide: glir fra forrige tone.
export const LEADS = {
  floyte: { harm: [1, 0.22, 0.1, 0.03], voices: [0], attack: 0.03, vib: 10, level: 0.2 },
  teremin: { harm: [1, 0.14, 0.04], voices: [0], attack: 0.06, vib: 16, level: 0.19, glide: 0.09 },
  fele: { harm: [1, 0.6, 0.42, 0.25, 0.2, 0.1, 0.06], voices: [-5, 5], attack: 0.045, vib: 14, level: 0.15 },
  trekkspill: { harm: [1, 0.45, 0.5, 0.2, 0.22, 0.08, 0.08], voices: [-7, 7], attack: 0.025, vib: 0, level: 0.2 },
  messing: { harm: [1, 0.8, 0.65, 0.45, 0.3, 0.2, 0.12, 0.08], voices: [-4, 4], attack: 0.03, vib: 8, level: 0.17, open: [700, 2600] },
  synth: { harm: [1, 0.5, 0.33, 0.25, 0.2, 0.16, 0.14, 0.12, 0.1, 0.09], voices: [-9, 9], attack: 0.015, vib: 10, level: 0.13, open: [2800, 1700] },
};
const PAD = [1, 0.35, 0.14, 0.05];

// Bufferne og bølgeformene til én lydkontekst. De lages første gang de trengs, så en låt bare betaler for det den bruker.
export class Instruments {
  constructor(ctx) {
    this.ctx = ctx;
    this.buffers = {};
    this.waves = {};
  }

  // → { buffer, midi, level }
  sample(name) {
    const { midi, level, make } = SAMPLES[name];
    if (!this.buffers[name]) {
      const d = make(rng(0x6b6c));
      const peak = d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      const buffer = this.ctx.createBuffer(1, d.length, RATE);
      buffer.getChannelData(0).set(d.map((v) => v / peak));
      this.buffers[name] = buffer;
    }
    return { buffer: this.buffers[name], midi, level };
  }

  wave(name) {
    if (!this.waves[name]) {
      const harm = name === 'pute' ? PAD : LEADS[name].harm;
      const sine = new Float32Array([0, ...harm]);
      this.waves[name] = this.ctx.createPeriodicWave(new Float32Array(sine.length), sine);
    }
    return this.waves[name];
  }
}
