import { test, expect } from '@playwright/test';

const PLACES = ['fjord', 'orken', 'sno', 'strand', 'vulkan', 'host', 'mane', 'by', 'meny'];

// En tom side fra testserveren: musikken trenger verken spillet eller tegningen. Math.random skal aldri brukes.
test.beforeEach(async ({ page }) => {
  await page.route('**/tom.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto('/tom.html');
  await page.evaluate(async () => {
    Math.random = () => { throw new Error('Math.random i musikken'); };
    const { Music } = await import('/src/music.js');
    // Spiller en låt uten å gjengi den, og skriver ned alt som blir spilt: { step, t, ch, name, midi }.
    // when(sekund, musikk) kalles før hvert sekund planlegges.
    window.listen = (biome, seed, secs, when = () => {}) => {
      const ctx = new OfflineAudioContext(2, 4410, 44100);
      const m = new Music(ctx, ctx.destination, ctx.destination);
      clearInterval(m.timer);
      const log = [], add = (ch, name, t, midi) => log.push({ step: m.perf ? m.perf.step - 1 : 0, t, ch, name, midi });
      const { note, lead, pad } = m;
      m.note = (p, ch, name, t, midi, ...rest) => { if (ch !== 'lead') add(ch, name, t, midi); note.call(m, p, ch, name, t, midi, ...rest); };
      m.lead = (p, name, t, midi, dur, v, main = true) => { add(main ? 'lead' : 'harmony', name, t, midi); lead.call(m, p, name, t, midi, dur, v, main); };
      m.pad = (p, t, notes, ...rest) => { for (const n of notes) add('pad', 'pad', t, n); pad.call(m, p, t, notes, ...rest); };
      m.play(biome === 'meny' ? 'menu' : 'race', seed, { biome });
      for (let k = 0; k < secs; k++) { when(k, m); m.scheduleUntil(k + 1); }
      return { log, m };
    };
  });
});

test.describe('Musikk', () => {
  test('samme frø gir samme låt og samme fremføring', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const { makeSong } = await import('/src/music.js');
      const song = (seed, menu, biome) => JSON.stringify(makeSong(seed, menu, biome));
      const play = (seed) => JSON.stringify(window.listen('by', seed, 30).log);
      return {
        same: song(5, false, 'sno') === song(5, false, 'sno') && song(5, true) === song(5, true) && play(5) === play(5),
        songs: new Set(Array.from({ length: 40 }, (_, seed) => song(seed, false, 'sno'))).size,
      };
    });
    expect(r.same).toBe(true);
    expect(r.songs).toBeGreaterThan(20);
  });

  test('melodiene er gyldige, i skalaen, hviler på akkorden og gjentar kroken', async ({ page }) => {
    const bad = await page.evaluate(async (places) => {
      const { makeSong } = await import('/src/music.js');
      const { inChord, semis } = await import('/src/music-songs.js');
      const bad = new Set();
      for (const biome of places) for (let seed = 0; seed < 200; seed++) {
        const s = makeSong(seed, biome === 'meny', biome);
        const fail = (what) => bad.add(`${biome} ${seed}: ${what}`);
        for (const [name, mel, chords] of [['melA', s.melA, s.chords.A], ['melB', s.melB, s.chords.B], ['melB2', s.melB2, s.chords.B]]) {
          if (chords.length !== 8 || chords.some((c) => !(c >= 0 && c <= 6))) fail(`${name} akkorder`);
          mel.forEach((n, i) => {
            if (!Number.isInteger(n.deg) || n.deg < 0 || n.deg > 13) fail(`${name} trinn ${n.deg}`);
            if (!s.scale.includes(semis(n.deg, s.scale) % 12)) fail(`${name} utenfor skalaen`);
            if (!(n.dur > 0) || n.step + n.dur > (mel[i + 1]?.step ?? 128)) fail(`${name} overlapper i steg ${n.step}`);
            if (name !== 'melB2' && n.step % 8 === 0 && !inChord(n.deg, chords[n.step >> 4], s.seventh)) fail(`${name} dissonans i steg ${n.step}`);
          });
          const hook = (from) => mel.filter((n) => n.step >= from && n.step < from + 32).map((n) => [n.step - from, n.dur, n.deg]).join('|');
          if (hook(0) !== hook(64)) fail(`${name} gjentar ikke kroken`);
          if (new Set(mel.map((n) => n.deg)).size < 3) fail(`${name} står stille`);
        }
        for (const { rhythms } of [s.bass, s.comp, s.arp]) if (rhythms.some((x) => x.length !== 16)) fail('rytme med feil lengde');
      }
      return [...bad].slice(0, 10);
    }, PLACES);
    expect(bad).toEqual([]);
  });

  test('biomene skiller seg fra hverandre, og ikke alle går i moll', async ({ page }) => {
    const r = await page.evaluate(async (places) => {
      const { makeSong } = await import('/src/music.js');
      const songs = places.map((b) => makeSong(3, b === 'meny', b));
      return { grooves: new Set(songs.map((s) => s.groove)).size, leads: new Set(songs.map((s) => s.leads.join())).size, major: songs.filter((s) => s.scale[2] === 4).length };
    }, PLACES);
    expect(r.grooves).toBe(PLACES.length);
    expect(r.leads).toBe(PLACES.length);
    expect(r.major).toBeGreaterThanOrEqual(4);
  });

  test('løpet varierer: ingen lik firetaktsdel på tre runder, pauser i de raske lagene og færre anslag i rolige deler', async ({ page }) => {
    const r = await page.evaluate((places) => places.filter((b) => b !== 'meny').map((biome) => {
      const { log } = window.listen(biome, 11, 130, (k, m) => { m.setLap(Math.floor(k / 45)); m.setFinal(k >= 90); });
      const blocks = [];
      for (const n of log) if (n.name !== 'bekken') (blocks[n.step >> 6] ||= []).push(`${n.step % 64} ${n.name} ${n.midi}`);
      const fast = new Set(log.filter((n) => ['hatt', 'rasle'].includes(n.name) || n.ch === 'arp').map((n) => n.step));
      let run = 0, longest = 0;
      for (let s = 0; s < blocks.length * 64; s++) longest = Math.max(longest, run = fast.has(s) ? run + 1 : 0);
      const sizes = blocks.slice(0, -1).map((b) => b.length);
      return { biome, repeats: blocks.length - new Set(blocks.map((b) => b.join())).size, longest, spread: Math.max(...sizes) / Math.min(...sizes) };
    }), PLACES);
    for (const x of r) {
      expect(x.repeats, x.biome).toBe(0);
      expect(x.longest, x.biome).toBeLessThanOrEqual(4);
      expect(x.spread, x.biome).toBeGreaterThan(1.5);
    }
  });

  test('nedtelling, runder, siste runde, målgang og meny henger sammen uten feil', async ({ page }) => {
    const r = await page.evaluate((places) => {
      let errors = 0;
      console.error = () => { errors++; };
      const out = places.filter((b) => b !== 'meny').map((biome) => {
        const leads = [];
        const { m, log } = window.listen(biome, 8, 80, (k, music) => { music.setLap(k >= 30 ? 1 : 0); music.setFinal(k >= 50); if (k === 49 || k === 79) leads.push(music.perf.transpose, music.perf.stepDur); });
        const sung = (a, b) => new Set(log.filter((n) => n.ch === 'lead' && n.t > a && n.t < b).map((n) => n.name)).size;
        const before = log.length;
        m.play('finish', 8, { biome, win: true });
        const ending = log.length - before, wait = m.pendingMenu;
        m.play('finish', 9, { biome, win: false });
        m.play('countdown', 8, { biome });
        m.scheduleUntil(4);
        // Pipene i nedtellingen er en A, så den må finnes i skalaen.
        const { root, scale } = m.perf.song;
        const a = scale.includes((69 - root) % 12);
        m.play('menu');
        const menu = m.perf;
        m.key = '';
        m.play('menu');
        return { biome, leads, voices: sung(0, 80), ending, wait, a, menuStays: m.perf === menu };
      });
      return { errors, out };
    }, PLACES);
    expect(r.errors).toBe(0);
    for (const x of r.out) {
      expect(x.leads[2] - x.leads[0], x.biome).toBe(2); // en hel tone opp
      expect(x.leads[3], x.biome).toBeLessThan(x.leads[1] * 0.95); // og litt fortere
      expect(x.voices, x.biome).toBeGreaterThanOrEqual(2);
      expect(x.ending, x.biome).toBeGreaterThan(8);
      expect(x.wait, x.biome).toBeGreaterThan(3);
      expect(x.wait, x.biome).toBeLessThan(9);
      expect(x.a, x.biome).toBe(true);
      expect(x.menuStays, x.biome).toBe(true);
    }
  });

  test('gjengivelsen er verken stille, skarp, klippet eller tung å spille', async ({ page }) => {
    const r = await page.evaluate(async (places) => {
      const { Sound } = await import('/src/sound.js');
      const sr = 44100, secs = 16;
      const energy = (b) => b.getChannelData(0).reduce((s, x) => s + x * x, 0) / b.length;
      const one = async (biome) => {
        const ctx = new OfflineAudioContext(2, sr * secs, sr);
        const s = new Sound();
        s.ctx = ctx;
        s.musicOn = true;
        s.state = biome === 'meny' ? 'menu' : 'racing';
        s.build();
        clearInterval(s.music.timer);
        // Teller lydkildene: når de starter og når de er ferdige.
        const spans = [];
        for (const make of ['createOscillator', 'createBufferSource']) {
          const create = ctx[make].bind(ctx);
          ctx[make] = () => {
            const n = create(), start = n.start.bind(n), stop = n.stop.bind(n), span = [0, Infinity];
            n.start = (t) => { span[0] = t; if (n.buffer) span[1] = t + n.buffer.duration / n.playbackRate.value; spans.push(span); start(t); };
            n.stop = (t) => { span[1] = Math.min(span[1], t); stop(t); };
            return n;
          };
        }
        s.music.play(biome === 'meny' ? 'menu' : 'race', 7, { biome });
        s.music.scheduleUntil(1.2);
        for (let k = 1; k < secs; k++) ctx.suspend(k).then(() => { s.music.scheduleUntil(k + 1.2); ctx.resume(); });
        const b = await ctx.startRendering();
        const hi = new OfflineAudioContext(1, b.length, sr), src = hi.createBufferSource();
        src.buffer = b;
        let node = src;
        for (let k = 0; k < 2; k++) node = node.connect(new BiquadFilterNode(hi, { type: 'highpass', frequency: 5000 }));
        node.connect(hi.destination);
        src.start();
        const treble = energy(await hi.startRendering()) / energy(b);
        const together = Math.max(...spans.map(([a]) => spans.filter(([x, y]) => x <= a && y > a).length));
        return { biome, rms: 10 * Math.log10(energy(b)), peak: b.getChannelData(0).reduce((m, x) => Math.max(m, Math.abs(x)), 0), treble, perSecond: spans.length / secs, together };
      };
      const out = [];
      for (const biome of places) out.push(await one(biome));
      return out;
    }, PLACES);
    for (const x of r) {
      expect(x.rms, x.biome).toBeGreaterThan(-30);
      expect(x.rms, x.biome).toBeLessThan(-14);
      expect(x.peak, x.biome).toBeLessThan(0.95);
      expect(x.treble, x.biome).toBeLessThan(0.02);
      expect(x.perSecond, x.biome).toBeLessThan(26); // den gamle musikken startet 37–50 i sekundet
      expect(x.together, x.biome).toBeLessThan(40);
    }
  });

  test('musikken viker når det smeller, og kommer tilbake', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const { Sound } = await import('/src/sound.js');
      const ctx = new OfflineAudioContext(2, 4410, 44100), s = new Sound();
      s.ctx = ctx;
      s.musicOn = true;
      s.build();
      clearInterval(s.music.timer);
      const game = { trucks: [{ x: 0, z: 0, theta: 0, vx: 20, vz: 0 }], state: 'racing', seed: 7, laps: 3, lap: () => 1, winner: 0 };
      const run = (secs) => { for (let k = 0; k < secs * 60; k++) s.update(1 / 60, game, { listeners: [0], pans: [0], throttle: [1] }); return s.musicSet; };
      const before = run(1);
      s.event({ type: 'hit', truck: 0, cause: 'rocket' });
      s.event({ type: 'bump', truck: 0, power: 20 });
      return { before, busy: run(0.1), after: run(8), failed: s.failed };
    });
    expect(r.failed).toBe(0);
    expect(r.busy).toBeLessThan(r.before * 0.8);
    expect(r.busy).toBeGreaterThan(r.before * 0.5);
    expect(r.after).toBeGreaterThan(r.before * 0.95);
  });
});
