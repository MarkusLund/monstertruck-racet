// Musikken: en liten sequencer (16-deler) som spiller låtene fra music-songs.js med klangene fra music-instruments.js.
// Hver bane får sin egen låt med vers, refreng og roligere partier. Lagene kommer og går, melodien bytter instrument for hver
// runde, og på siste runde tar refrengene over (litt høyere tempo og en hel tone opp). Nedtellingen bygger opp mot grunntonen,
// målgangen avslutter banens egen krok, og menyen har en rolig låt.
import { rng } from './engine-sound.js';
import { hz, Instruments, LEADS } from './music-instruments.js';
import { chordDegrees, decorate, FILLS, GROOVES, inChord, makeSong, semis } from './music-songs.js';

export { makeSong };

const LOOKAHEAD = 0.15; // så langt fram (sekunder) noter planlegges
const FINAL_TEMPO = 1.06; // siste runde går litt fortere
const ENGINE_DIP = -4; // dB: rom rundt 350 Hz, der motorene ligger

// Deler. chords: A = verset, B = refrenget. drums, bass, comp, arp, pad: lagene (og hvor sterke de er).
// open: hvor åpent musikkfilteret er (0..1), sweep: åpnes gradvis hit. build: bare det viktigste i første halvdel.
// hook: bare kroken spilles, med pause der svaret skulle vært. fill: overgang i siste takt.
const PARTS = {
  intro: { bars: 4, chords: 'A', drums: 'vers', bass: 0.9, comp: 0.9, arp: 0.8, build: true, fill: true },
  vers: { bars: 8, chords: 'A', drums: 'vers', bass: 0.85, comp: 0.7, lead: 'melA', fill: true },
  vers2: { bars: 8, chords: 'A', drums: 'vers', bass: 0.9, comp: 0.7, arp: 0.7, lead: 'melA', fill: true },
  refreng: { bars: 8, chords: 'B', drums: 'refreng', bass: 1, comp: 1, pad: 0.9, lead: 'melB', crash: true },
  refreng2: { bars: 8, chords: 'B', drums: 'refreng', bass: 1, comp: 0.9, pad: 0.9, arp: 0.5, lead: 'melB2', harmony: true, crash: true },
  bro: { bars: 8, chords: 'B', drums: 'vers', bass: 0.8, arp: 1, pad: 1.1, lead: 'melB', hook: true, build: true, open: 0.72, sweep: 0.95, fill: true },
  pust: { bars: 4, chords: 'A', drums: 'vers', bass: 0.8, comp: 0.8, pad: 0.8, build: true, open: 0.8 },
  menyvers: { bars: 8, chords: 'A', drums: 'vers', bass: 0.7, comp: 0.9, pad: 0.8, lead: 'melA', open: 0.8 },
  menyrefreng: { bars: 8, chords: 'B', drums: 'refreng', bass: 0.8, comp: 0.8, pad: 1, lead: 'melB', open: 0.85 },
  menyrefreng2: { bars: 8, chords: 'B', drums: 'refreng', bass: 0.8, pad: 1, arp: 0.8, lead: 'melB2', open: 0.85 },
  menyluft: { bars: 8, chords: 'A', bass: 0.7, pad: 1, arp: 0.9, open: 0.7 },
  nedtelling: { bars: 4, drums: 'vers', pad: 1.3, open: 0.45, sweep: 0.8 },
};
const FORMS = {
  race: ['intro', 'refreng', 'vers', 'refreng2', 'pust', 'vers2', 'refreng', 'bro'],
  final: ['refreng2', 'vers2', 'refreng', 'bro'],
  menu: ['menyluft', 'menyvers', 'menyrefreng', 'menyluft', 'menyrefreng2', 'menyvers'],
  countdown: ['nedtelling'],
};
const LOOP_FROM = { race: 1, final: 0, menu: 0, countdown: 0 }; // hit hopper formen når den er spilt ferdig
// Hver stemme har sin plass i miksen: nivå, panorering, ekko og romklang.
const CHANNELS = {
  drums: { pan: 0, verb: 0.08 },
  bass: { pan: 0 },
  comp: { level: 0.6, pan: -0.3, verb: 0.15 },
  arp: { level: 0.55, pan: 0.35, verb: 0.15, delay: 0.3 },
  pad: { pan: 0, verb: 0.4 },
  lead: { pan: 0.05, verb: 0.25, delay: 0.2 },
};
const cutoff = (f) => 200 * 90 ** f; // 0 → 200 Hz, 1 → 18 kHz
// Flytter en tone oktavvis inn i oktaven fra `low` og opp, så akkordene ligger tett og bare flytter seg litt mellom taktene.
const fold = (m, low) => low + ((((m - low) % 12) + 12) % 12);

export class Music {
  constructor(ctx, out, reverb) {
    this.ctx = ctx;
    this.rand = rng(0x6d75);
    this.kit = new Instruments(ctx);
    this.reverb = reverb;
    this.enabled = true;
    this.mode = 'off';
    this.key = '';
    this.perf = null;
    this.pendingMenu = 0;
    this.menuSeed = 4;
    // Musikkbuss: et filter som kan lukkes (bro, meny), en liten dal i mellomtonen og et ekko for arpeggio og melodi.
    this.dip = this.biquad('peaking', 350, 0.7, out);
    this.filter = this.biquad('lowpass', 18000, 0.6, this.dip);
    this.delay = ctx.createDelay(1);
    const dl = this.biquad('lowpass', 2200, 0.5, this.gain(this.filter, 0.35));
    this.delay.connect(dl);
    dl.connect(this.gain(this.delay, 0.3));
    this.lfo = ctx.createOscillator(); // felles vibrato
    this.lfo.frequency.value = 5.2;
    this.lfo.start();
    this.timer = setInterval(() => this.tick(), 25);
  }

  // mode: 'menu', 'countdown', 'race', 'finish' (avslutning, så menylåten) eller 'off'. Kalles hver frame; gjør bare noe ved endring.
  play(mode, seed = 0, { win = true, biome = '' } = {}) {
    const key = `${mode}|${mode === 'race' ? seed : ''}`;
    if (key === this.key) return;
    this.key = key;
    this.mode = mode;
    this.pendingMenu = 0;
    if (mode === 'menu' && this.perf?.form === 'menu') return; // menylåten er alt i gang etter målgangen
    const up = this.perf?.transpose || 0;
    this.fadeOut();
    const t = this.ctx.currentTime;
    if (mode === 'race') this.start(makeSong(seed, false, biome), 'race', t + 0.02);
    else if (mode === 'countdown') this.start({ ...makeSong(seed, false, biome), bpm: 120, swing: 0, groove: 'nedtelling' }, 'countdown', t + 0.02);
    else if (mode === 'menu') this.start(makeSong(this.menuSeed, true), 'menu', t + 0.4);
    else if (mode === 'finish') {
      this.pendingMenu = this.ending(makeSong(seed, false, biome), t + 0.05, win, up);
      this.menuSeed = seed; // en ny variant av menylåten etter hvert løp
    }
  }

  // Siste runde: refrengene tar over, tempoet øker og alt løftes en hel tone fra neste totaktsdel.
  setFinal(on) { if (this.perf?.form === 'race') this.perf.wantFinal = on; }

  // Hvor mange runder som er kjørt. Fra neste totaktsdel bytter melodien instrument, og det kommer til mer slagverk.
  setLap(lap) { if (this.perf?.form === 'race') this.perf.wantLap = lap; }

  setEnabled(on) {
    this.enabled = on;
    if (!on) { this.fadeOut(); this.key = ''; }
  }

  // En «fremføring»: alt en låt spiller (også ekko og romklang) går gjennom egne forsterkere, så den kan tones ut samlet.
  output(level) {
    const io = { out: this.gain(this.filter, level), toDelay: this.gain(this.delay, 1), toVerb: this.gain(this.reverb, 1), channels: {} };
    for (const [name, { level: v = 1, pan, verb, delay }] of Object.entries(CHANNELS)) {
      const g = this.ctx.createGain();
      g.gain.value = v;
      let node = g;
      if (pan) {
        node = this.ctx.createStereoPanner();
        node.pan.value = pan;
        g.connect(node);
      }
      node.connect(io.out);
      if (verb) node.connect(this.gain(io.toVerb, verb));
      if (delay) node.connect(this.gain(io.toDelay, delay));
      io.channels[name] = g;
    }
    return io;
  }

  start(song, form, at) {
    const io = this.output(0.0001);
    io.out.gain.setValueAtTime(0.0001, at);
    io.out.gain.exponentialRampToValueAtTime(1, at + (form === 'menu' ? 1.5 : 0.05));
    for (const g of [io.toDelay, io.toVerb]) {
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(1, at + 0.05);
    }
    this.dip.gain.setTargetAtTime(form === 'menu' ? 0 : ENGINE_DIP, at, 0.1);
    this.delay.delayTime.setValueAtTime((60 / song.bpm / 4) * 3, at);
    this.perf = {
      ...io, song, form, step: 0, next: at, stepDur: 60 / song.bpm / 4,
      pos: 0, bar: -1, turn: 0, lap: 0, wantLap: 0, final: false, wantFinal: false, transpose: 0,
    };
    this.setPart(this.perf);
  }

  release(io, t = this.ctx.currentTime) {
    for (const g of [io.out, io.toDelay, io.toVerb]) {
      g.gain.cancelScheduledValues(t);
      g.gain.setTargetAtTime(0, t, 0.25);
    }
    const wait = Math.max(0, t - this.ctx.currentTime) + 2.5;
    setTimeout(() => { for (const g of [io.out, io.toDelay, io.toVerb]) g.disconnect(); }, wait * 1000);
  }

  fadeOut() {
    const p = this.perf;
    if (!p) return;
    const t = this.ctx.currentTime;
    this.release(p, t);
    this.perf = null;
    this.filter.frequency.setTargetAtTime(18000, t, 0.3);
  }

  tick() {
    const t = this.ctx.currentTime;
    if (this.pendingMenu && t >= this.pendingMenu) { this.pendingMenu = 0; this.mode = 'menu'; this.start(makeSong(this.menuSeed, true), 'menu', t + 0.05); }
    this.scheduleUntil(t + LOOKAHEAD);
  }

  // Planlegger alle steg fram til tidspunktet `until` (brukes også direkte av offline-gjengivelse).
  scheduleUntil(until) {
    const p = this.perf;
    if (!p || !this.enabled) return;
    // Har lyden stått stille (fanen var skjult), hopper vi over det vi gikk glipp av i stedet for å spille alt på en gang.
    if (p.next < this.ctx.currentTime - 0.2) p.next = this.ctx.currentTime + 0.05;
    while (p.next < until) {
      const step = p.step, t = p.next;
      // Telles fram før steget spilles: en feil i ett steg skal aldri føre til at det samme steget spilles om igjen.
      p.next += p.stepDur;
      p.step++;
      try { this.playStep(p, step % 16, t); } catch (err) { console.error('musikk:', err); }
    }
  }

  setTempo(p, t) {
    const old = p.stepDur;
    p.stepDur = 60 / (p.song.bpm * (p.final ? FINAL_TEMPO : 1)) / 4;
    p.next += p.stepDur - old; // steget som spilles nå har alt fått den gamle lengden
    this.delay.delayTime.setTargetAtTime(p.stepDur * 3, t, 0.1);
  }

  // ---------- Formen ----------

  setPart(p) { p.part = PARTS[FORMS[p.final ? 'final' : p.form][p.pos]]; }

  newBar(p, t) {
    p.bar++;
    let crash = false;
    if (p.bar % 2 === 0 && p.wantLap !== p.lap) { p.lap = p.wantLap; crash = true; }
    if (p.bar % 2 === 0 && p.wantFinal !== p.final) {
      Object.assign(p, { final: p.wantFinal, pos: 0, bar: 0, transpose: p.wantFinal ? 2 : 0 });
      this.setTempo(p, t);
      this.setPart(p);
    } else if (p.bar >= p.part.bars) {
      const name = p.final ? 'final' : p.form;
      p.bar = 0;
      if (++p.pos >= FORMS[name].length) {
        // Neste gang gjennom formen spiller et annet instrument melodien, og svarene i refrenget pyntes på en ny måte.
        p.pos = LOOP_FROM[name];
        p.turn++;
        p.song.melB2 = decorate(p.song.melB, this.rand);
      }
      this.setPart(p);
    }
    const { part, song, bar } = p;
    if (crash || (bar === 0 && part.crash)) this.hit(p, 'bekken', t, 0.8);
    const chordAt = (b) => (part.chords ? song.chords[part.chords][b % 8] : song.calm);
    p.degree = chordAt(bar);
    p.nextDegree = chordAt(bar + 1);
    p.fill = bar % 2 === 1 && ((part.fill && bar === part.bars - 1) || p.wantFinal !== p.final) ? FILLS[Math.floor(this.rand() * FILLS.length)] : null;
    p.thin = !!part.build && bar < part.bars / 2; // første halvdel av en oppbygging
    const open = part.open ?? 1;
    const target = part.sweep ? open + (part.sweep - open) * ((bar + 1) / part.bars) : open;
    this.filter.frequency.setTargetAtTime(cutoff(target), t, part.sweep ? 0.6 : 0.15);
  }

  playStep(p, s, t) {
    if (s === 0) this.newBar(p, t);
    const { part, song } = p;
    if (s % 2) t += song.swing * p.stepDur;
    const root = song.root + p.transpose;
    const chord = chordDegrees(p.degree, song.seventh).map((d) => root + semis(d, song.scale));

    if (part.drums) this.drums(p, s, t);
    if (part.bass && !p.thin) this.bassLine(p, s, t, root, chord);
    if (part.pad && s === 0) this.pad(p, t, chord.slice(0, 3).map((m) => fold(m, 55)), 16 * p.stepDur, part.pad * song.pad);
    if (part.comp) {
      // Bassen har grunntonen, så akkordinstrumentet klarer seg med de andre tonene (færre toner og mindre grøt).
      const { sound, hold } = song.comp;
      const v = (Number(this.rhythm(p, song.comp)[s]) / 5) * part.comp * (song.seventh ? 0.75 : 1);
      if (v) chord.slice(1).forEach((m, i) => this.note(p, 'comp', sound, t + i * 0.012, fold(m, 60), v, Math.min(hold, 16 - s) * p.stepDur));
    }
    const step = song.arp.rhythms[(p.bar >> 2) % 2][s]; // arpeggioet bytter mønster hver fjerde takt
    if (part.arp && step !== '.') {
      const k = Number(step), n = chord.length;
      const tones = chord.map((m) => fold(m, 64)).sort((a, b) => a - b);
      this.note(p, 'arp', song.arp.sound, t, tones[k % n] + 12 * Math.floor(k / n), part.arp);
    }
    if (part.lead) this.melody(p, s, t, root);
  }

  drums(p, s, t) {
    const groove = GROOVES[p.song.groove];
    const layers = [groove[p.part.drums]];
    if ((p.lap > 0 || p.final) && !p.thin && groove.ekstra) layers.push(groove.ekstra);
    if (p.fill) layers.push(p.fill);
    for (const lanes of layers) {
      for (const [name, pattern] of Object.entries(lanes)) {
        const v = Number(pattern[s]) / 9;
        if (v) this.hit(p, name, t, v);
        if (p.thin) break; // bare den første stemmen (sparken)
      }
    }
  }

  // Verset og refrenget har hver sin rytme i bassen og akkordene.
  rhythm(p, layer) { return layer.rhythms[p.part.chords === 'B' ? 1 : 0]; }

  bassLine(p, s, t, root, chord) {
    const line = this.rhythm(p, p.song.bass);
    const c = line[s];
    if (c === '.' || c === '-') return;
    let len = 1;
    while (line[s + len] === '-') len++;
    const low = fold(chord[0], 35);
    const m = c === 'o' ? low + 12 : c === 'f' ? fold(chord[2], 35) : c === 'n' ? fold(root + semis(p.nextDegree, p.song.scale), 35) : low;
    this.note(p, 'bass', p.song.bass.sound, t, m, p.part.bass * (s === 0 ? 1 : 0.85), len * p.stepDur * 0.92);
  }

  melody(p, s, t, root) {
    const { part, song } = p, at = p.bar * 16 + s;
    const n = song[part.lead].find((x) => x.step === at);
    if (!n || (part.hook && n.step % 64 >= 32)) return;
    // Verset og broen får det neste instrumentet i rekken, så refrenget alltid kommer inn med en ny klang.
    const main = part.lead !== 'melA' && !part.hook;
    const sound = song.leads[(p.lap + p.turn + (main ? 0 : 1)) % song.leads.length];
    const v = (main ? 1 : 0.8) * (s % 8 === 0 ? 1 : 0.88), dur = n.dur * p.stepDur;
    this.lead(p, sound, t, root + 24 + semis(n.deg, song.scale), dur, v);
    // Andrestemme under de lengre tonene (og i alle refreng på siste runde): nærmeste akkordtone minst en ters ned.
    if ((part.harmony || (p.final && main)) && n.dur >= 3) this.lead(p, sound, t, root + 24 + semis(this.below(p, n.deg), song.scale), dur, v * 0.45, false);
  }

  below(p, deg) {
    let d = deg - 2;
    while (!inChord(d, p.degree, false)) d--;
    return d;
  }

  // ---------- Instrumenter ----------

  gain(dest, value = 0) {
    const g = this.ctx.createGain();
    g.gain.value = value;
    g.connect(dest);
    return g;
  }

  biquad(type, freq, Q, dest) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = Q;
    f.connect(dest);
    return f;
  }

  // Et anslag fra en buffer. midi: tonehøyde (utelates for trommer), dur: demp tonen etter så lenge (ellers klinger den ut).
  // Tid og styrke varierer ørlite fra gang til gang, så det ikke låter som en maskin.
  note(p, channel, name, t, midi, v, dur = 0) {
    const { buffer, midi: base, level } = this.kit.sample(name);
    const rate = base ? 2 ** ((midi - base) / 12) : 0.985 + 0.03 * this.rand();
    if (!Number.isFinite(rate)) throw new Error(`ugyldig tonehøyde ${midi}`);
    t += 0.005 * this.rand();
    const src = this.ctx.createBufferSource(), g = this.gain(p.channels[channel], level * v * (0.88 + 0.24 * this.rand()));
    src.buffer = buffer;
    src.playbackRate.value = rate;
    src.connect(g);
    src.start(t);
    if (dur) {
      g.gain.setTargetAtTime(0, t + dur, 0.02);
      src.stop(t + dur + 0.12);
    }
  }

  hit(p, name, t, v) { this.note(p, 'drums', name, t, null, v); }

  osc(wave, midi, t, end, detune, dest) {
    if (!Number.isFinite(midi)) throw new Error(`ugyldig tonehøyde ${midi}`);
    const o = this.ctx.createOscillator();
    o.setPeriodicWave(this.kit.wave(wave));
    o.frequency.value = hz(midi);
    o.detune.value = detune;
    o.connect(dest);
    o.start(t);
    o.stop(end);
    return o;
  }

  // Myk akkord som glir inn og ut over hele takten.
  pad(p, t, notes, dur, v) {
    if (!v) return;
    const g = this.gain(p.channels.pad), end = t + dur + 0.9;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.042 * v, t + 0.4);
    g.gain.setTargetAtTime(0, t + dur - 0.1, 0.2);
    notes.forEach((m, i) => this.osc('pute', m, t, end, 5 * (i - 1), g));
  }

  // Melodien: plukkede instrumenter spilles fra buffer, de som holder tonen lages av oscillatorer.
  // main: hovedstemmen (andrestemmen glir ikke).
  lead(p, sound, t, midi, dur, v, main = true) {
    const spec = LEADS[sound];
    if (!spec) return this.note(p, 'lead', sound, t, midi, v);
    const { voices, attack, vib, level, open, glide } = spec;
    const end = t + dur + 0.35;
    const g = this.gain(p.channels.lead);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level * v, t + attack);
    g.gain.setTargetAtTime(level * v * 0.75, t + attack, 0.15);
    g.gain.setTargetAtTime(0, t + Math.max(attack, dur - 0.04), 0.05);
    let dest = g;
    if (open) {
      dest = this.biquad('lowpass', open[0], 0.8, g);
      dest.frequency.setValueAtTime(open[0], t);
      dest.frequency.setTargetAtTime(open[1], t, 0.06);
    }
    const oscs = voices.map((cents) => this.osc(sound, midi, t, end, cents, dest));
    if (glide && main && p.glideFrom) {
      for (const o of oscs) {
        o.frequency.setValueAtTime(hz(p.glideFrom), t);
        o.frequency.exponentialRampToValueAtTime(hz(midi), t + glide);
      }
    }
    if (main) p.glideFrom = midi;
    if (vib && dur > 0.3) {
      const depth = this.gain(oscs[0].detune);
      for (const o of oscs.slice(1)) depth.connect(o.detune);
      depth.gain.setValueAtTime(0, t + 0.12);
      depth.gain.linearRampToValueAtTime(vib, t + 0.45);
      this.lfo.connect(depth);
      oscs[0].onended = () => this.lfo.disconnect(depth);
    }
  }

  // Målgang: de to siste taktene av banens egen krok, som lander på grunntonen. Vinneren får trommer, tostemt melodi og
  // klokker på toppen, ellers er den roligere. Returnerer når menylåten kan begynne.
  ending(song, t, win, transpose) {
    const p = { ...this.output(1), song, transpose };
    const root = song.root + transpose, step = (60 / song.bpm / 4) * (win ? 1 : 1.2), land = t + 16 * step;
    const sound = win ? song.leads[0] : 'elpiano';
    const tonic = chordDegrees(0, false).map((d) => root + semis(d, song.scale));
    for (const n of song.melB.filter((x) => x.step >= 96)) {
      const at = t + (n.step - 96) * step, dur = n.dur * step;
      p.degree = song.chords.B[n.step >> 4];
      this.lead(p, sound, at, root + 24 + semis(n.deg, song.scale), dur, win ? 1 : 0.8);
      if (win && n.dur >= 3) this.lead(p, sound, at, root + 24 + semis(this.below(p, n.deg), song.scale), dur, 0.5, false);
    }
    this.pad(p, land, tonic.map((m) => fold(m, 55)), 1.6, 1.6);
    this.note(p, 'bass', 'dypbass', land, fold(root, 35), 0.9, 1.6);
    if (win) {
      for (const s of [0, 4, 8, 12, 14, 16]) this.hit(p, s === 14 ? 'tamme' : 'spark', t + s * step, 0.9);
      this.hit(p, 'bekken', land, 1);
      [...tonic, tonic[0] + 12].forEach((m, i) => this.note(p, 'arp', 'klokke', land + (2 + 2 * i) * step, fold(m, 72) + (i === 3 ? 12 : 0), 0.7));
    }
    this.release(p, land + 2.4);
    return land + 2.8;
  }
}
