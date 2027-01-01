import { test, expect } from '@playwright/test';
import { Game, mulberry, DT } from '../src/sim/game.js';
import { createAI } from '../src/sim/ai.js';
import * as T from '../src/sim/track.js';
import { groundHeight, groundSlope, roadHeight, roadDistance, deckOver, roomAt, tunnelRoof, terrainLevels, BRIDGE_MIN, TUNNEL_ROOF } from '../src/sim/terrain.js';
import { fenceAt, fenceLat, TUNNEL, BRIDGE_RAIL } from '../src/sim/fences.js';
import { PerspectiveCamera } from 'three';
import { ChaseCam, tunnelCeiling } from '../src/render/chasecam.js';
import { surfaceAt, ASPHALT, DIRT } from '../src/sim/surfaces.js';

// Banene er ren logikk, så disse testene kjører rett i node over mange frø uten nettleser. Hver regel samler bruddene i en
// liste (med frø og sted), så en feil viser hvor den er, og så testene går fort (expect er dyrt i lange løkker).
const SEEDS = 150;
const game = new Game(() => 0.5, 1);
function violations(check, seeds = SEEDS) {
  const out = [];
  for (let seed = 1; seed <= seeds; seed++) {
    game.newRace(seed);
    check(game.track, (ok, what) => { if (!ok) out.push(`frø ${seed}: ${what}`); });
  }
  return out;
}
const at = (track, s, lat) => { const p = T.posAt(track, s, lat), h = groundHeight(p.x, p.z); return h + deckOver(track, s, p.x, p.z, h); }; // veien: bakken eller brodekket
const overlap = (a, b) => a.s0 < b.s1 && a.s1 > b.s0;

test('alle banekarakterene finnes, og karakteren gir baner med ulikt preg', () => {
  const by = {};
  let fallbacks = 0;
  const bad = [];
  for (let seed = 1; seed <= 500; seed++) {
    const t = T.buildTrack(mulberry(seed));
    if (t.fallback) fallbacks++;
    const { length: [min, max], minR } = T.STYLES[t.style];
    const r = 1 / T.maxCurve(t, 0, t.length);
    if (t.length < min || t.length > max || r < minR * 0.99 || !t.jumps.length) bad.push(`frø ${seed}: ${t.style} ${t.length} m, radius ${r}, ${t.jumps.length} hopp`);
    (by[t.style] ||= []).push({ length: t.length, jumps: t.jumps.length, minR: r, crossings: t.crossings.length });
  }
  expect(bad).toEqual([]);
  expect(fallbacks).toBe(0); // reservebanen brukes aldri
  expect(Object.keys(by).sort()).toEqual(Object.keys(T.STYLES).sort());
  expect(Math.min(...Object.values(by).map((list) => list.length))).toBeGreaterThan(25);
  const mean = (style, f) => by[style].reduce((sum, t) => sum + f(t), 0) / by[style].length;
  expect(mean('fart', (t) => t.length)).toBeGreaterThan(mean('teknisk', (t) => t.length) + 250);
  expect(mean('fart', (t) => t.minR)).toBeGreaterThan(mean('teknisk', (t) => t.minR) + 15); // lange, feiende svinger
  expect(mean('motocross', (t) => t.jumps)).toBeGreaterThan(5);
  expect(by.atter.every((t) => t.crossings === 1)).toBe(true);
  expect(Math.min(...[...by.sloyfe, ...by.knute].map((t) => t.crossings))).toBe(1);
  for (const style of ['sloyfe', 'knute']) expect(Math.max(...by[style].map((t) => t.crossings)), style).toBe(3);
});

test('banen har et norsk navn, og alt er likt for verten og klientene (samme frø)', () => {
  const names = new Set();
  const dump = (g) => JSON.stringify([g.track.name, g.track.style, g.track.jumps, g.track.shortcuts, g.track.surfaces, g.track.wrecks, g.track.pads, g.coins, g.boxes, g.track.pts.slice(0, 50)]);
  const a = new Game(() => 0.3, 2), b = new Game(() => 0.9, 5);
  for (let seed = 1; seed <= 40; seed++) {
    a.newRace(seed);
    const heights = [0, 5, 14, 30, 70].map((lat) => at(a.track, 333, lat));
    b.newRace(seed + 1000);
    b.newRace(seed);
    expect(dump(b) === dump(a), `frø ${seed}`).toBe(true);
    // Bakken regnes ut etter behov, så rekkefølgen den spørres i må ikke spille noen rolle.
    expect([70, 30, 14, 5, 0].map((lat) => at(b.track, 333, lat)).reverse()).toEqual(heights);
    expect(a.track.name).toMatch(/^[A-ZÆØÅ][a-zæøå]{4,}$/);
    names.add(a.track.name);
  }
  expect(names.size).toBeGreaterThan(30);
});

test('veibredden varierer mellom smale og brede partier uten knekk', () => {
  let narrow = 0, wide = 0;
  expect(violations((t, must) => {
    t.pts.forEach((p, i) => {
      must(p.hw >= T.MIN_HALF_WIDTH && p.hw <= T.START_HALF_WIDTH, `bredde ${p.hw} ved ${p.s}`);
      must(Math.abs(t.pts[(i + 1) % t.count].hw - p.hw) / T.SPACING < 0.15, `knekk i bredden ved ${p.s}`);
      must(p.s < 150 || p.s > t.length - 170 || p.hw <= T.MAX_HALF_WIDTH, `for bredt ved ${p.s}`);
    });
    const mid = t.pts.filter((p) => p.s > 200 && p.s < t.length - 200);
    if (mid.some((p) => p.hw < 9.6)) narrow++;
    if (mid.some((p) => p.hw > 12.2)) wide++;
  })).toEqual([]);
  expect(narrow).toBeGreaterThan(SEEDS * 0.15);
  expect(wide).toBeGreaterThan(SEEDS * 0.3);
});

test('veien er sammenhengende: ingen kanter, ikke for bratt på langs eller tvers', () => {
  expect(violations((t, must) => {
    for (let s = 0; s < t.length; s += 5) {
      const hw = T.halfWidthAt(t, s);
      for (const f of [-1, -0.5, 0, 0.5, 1]) {
        const h = at(t, s, f * hw);
        const along = Math.abs(at(t, s + 0.5, f * hw) - h) / 0.5, across = Math.abs(at(t, s, f * hw + 0.5) - h) / 0.5;
        must(along < 0.48, `stigning ${along.toFixed(2)} ved ${s}`);
        must(across < 0.36, `sidehelning ${across.toFixed(2)} ved ${s}`);
      }
    }
  })).toEqual([]);
});

test('krappe svinger er dosert innover, mens start, bro og ramper ligger flatt på tvers', () => {
  let banked = 0, corners = 0;
  expect(violations((t, must) => {
    const side = (s) => { const p = T.posAt(t, s, 0); return groundSlope(p.x, p.z, p.theta).side; };
    for (let s = 200; s < t.length - 200; s += 10) {
      const k = T.curveAt(t, s);
      if (Math.abs(k) < 1 / 45 || [...t.shortcuts, ...t.jumps].some((c) => s > c.s0 - 40 && s < c.s1 + 40)) continue;
      corners++;
      if (side(s) * Math.sign(k) < -0.03) banked++; // lavere på innsiden
    }
    const flat = [-40, 0, 40, ...t.jumps.map((j) => j.s0 + 2), ...t.bridges.map((b) => b.index * 2).filter((s) => T.deckAt(t, s) === 0), ...t.bridges.filter((b) => b.under >= 0).map((b) => b.under * 2)];
    for (const s of flat) must(Math.abs(side(s)) < 0.05, `sidehelning ${side(s).toFixed(2)} ved ${s}`);
  })).toEqual([]);
  expect(corners).toBeGreaterThan(200);
  expect(banked / corners).toBeGreaterThan(0.9);
});

test('hopp: alle slagene finnes, landingen er rett og bred, og rampen stiger jevnt til kanten', () => {
  const kinds = new Set();
  expect(violations((t, must) => {
    for (const j of t.jumps) {
      kinds.add(j.kind);
      const lat = j.lat0 === undefined ? 0 : (j.lat0 + j.lat1) / 2, h = (s, l = lat) => T.rampAt(t, s, l);
      must(j.s0 > 150 && j.s1 < t.length - 150, `${j.kind} for nær start`);
      must(T.maxCurve(t, j.s0 - 10, j.s1 + 22) < 0.0225, `${j.kind} lander i en sving`);
      must(T.halfWidthAt(t, j.s1 + 20) > 8.5, `${j.kind} lander smalt`);
      for (let u = 0.05; u <= 1; u += 0.05) must(T.rampHeight(j, u) > T.rampHeight(j, u - 0.05), 'rampen synker');
      must(h(j.s0 + 0.01) < 0.05 && Math.abs(h(j.s1 - 0.01) - j.h) < 0.05 && h(j.s1 + 0.01) === 0, `${j.kind} har feil profil`);
      if (j.kind !== 'halv') continue;
      must(h(j.s1 - 1, -Math.sign(lat) * 5) === 0 && j.lat0 * j.lat1 > 0, 'halv rampe stenger hele veien');
      must(game.coins.some((c) => c.s > j.s0 - 8 && c.s < j.s1 + 25 && Math.abs(T.nearest(t, c.x, c.z).lat - lat) < 1.5), 'ingen mynter lokker over den halve rampen');
    }
  })).toEqual([]);
  expect([...kinds].sort()).toEqual(['bolge', 'halv', 'standard', 'stor']);
});

test('ingenting ligger oppå hverandre: hopp, bokser, pads, underlag, vrak, bro og start', () => {
  expect(violations((t, must) => {
    const groups = {
      hopp: t.jumps.map((j) => ({ s0: j.s0, s1: j.s1 + 25 })),
      bokser: game.boxes.map((b) => ({ s0: b.s - 3, s1: b.s + 3 })),
      pads: t.pads.map((p) => ({ s0: p.s - 4, s1: p.s + 4 })),
      felt: t.surfaces.filter((f) => f.kind !== DIRT),
      vrak: t.wrecks.map((w) => ({ s0: w.s - 2.5, s1: w.s + 2.5 })),
      kryssing: t.zones.map((z) => ({ s0: z.s0 + 4, s1: z.s1 - 4 })),
    };
    const names = Object.keys(groups);
    names.forEach((a, i) => names.slice(i + 1).forEach((b) => must(!groups[a].some((x) => groups[b].some((y) => overlap(x, y))), `${a} oppå ${b}`)));
    for (const x of [...groups.felt, ...groups.vrak, ...t.shortcuts]) must(x.s0 > 140 && x.s1 < t.length - 140, `noe i startområdet (${x.s0})`);
    must(t.pads.length >= 4 && game.boxes.length >= 12, 'for få pads eller bokser');
  })).toEqual([]);
});

test('underlag kan unngås, og vrak lar midten og den ene siden stå fri', () => {
  let fields = 0;
  expect(violations((t, must) => {
    for (const f of t.surfaces) {
      must(surfaceAt(t, (f.s0 + f.s1) / 2, (f.lat0 + f.lat1) / 2) === f.kind, 'feil underlag midt i feltet');
      if (f.kind === DIRT) continue;
      fields++;
      for (let s = f.s0; s < f.s1; s += 4) {
        const hw = T.halfWidthAt(t, s);
        must(Math.max(f.lat0 + hw, hw - f.lat1) > 5, `ingen vei utenom feltet ved ${s}`);
      }
    }
    must(surfaceAt(t, 0, 0) === ASPHALT, 'ikke asfalt ved start');
    must(t.wrecks.length >= 2, 'for få vrak');
    for (const w of t.wrecks) {
      must(Math.abs(w.lat) > 3 && Math.abs(w.lat) < T.halfWidthAt(t, w.s) - 1, `vrak på feil sted (${w.lat})`);
      must(t.wrecks.every((o) => Math.abs(o.s - w.s) > 12 || o.lat * w.lat > 0), `vrak på begge sider ved ${w.s}`);
    }
  })).toEqual([]);
  expect(fields / SEEDS).toBeGreaterThan(2.5);
});

test('snarveier er jevne, åpne, kortere enn veien og har mynter', () => {
  let count = 0;
  expect(violations((t, must) => {
    for (const c of t.shortcuts) {
      count++;
      const lat = (c.lat0 + c.lat1) / 2;
      let short = 0;
      for (let s = c.s0; s < c.s1; s += 2) {
        const a = T.posAt(t, s, lat), b = T.posAt(t, s + 2, lat);
        const d = Math.hypot(b.x - a.x, b.z - a.z), slope = Math.abs(groundHeight(b.x, b.z) - groundHeight(a.x, a.z)) / d;
        short += d;
        must(slope < 0.45, `snarveien er bratt (${slope.toFixed(2)}) ved ${s}`);
        must(Math.abs(groundHeight(a.x, a.z) - roadHeight(s)) < 4, `snarveien ligger langt over eller under veien ved ${s}`);
        must(!t.fences.kinds[c.side < 0 ? 0 : 1][Math.floor(s / T.SPACING)], `gjerde foran snarveien ved ${s}`);
        must(roadDistance(a.x, a.z) < 18, `dekorasjon kan havne i snarveien ved ${s}`);
      }
      must(short < (c.s1 - c.s0) * 0.85, 'snarveien er ikke kortere');
      must(game.coins.filter((q) => q.s >= c.s0 && q.s <= c.s1 && surfaceAt(t, q.s, T.nearest(t, q.x, q.z).lat) === DIRT).length >= 3, 'ingen mynter i snarveien');
    }
  })).toEqual([]);
  expect(count).toBeGreaterThan(SEEDS * 0.8);
});

test('nærmeste banepunkt med hint gir samme svar som fullt søk, og s er kontinuerlig langt ute i svinger', () => {
  expect(violations((t, must) => {
    for (let s = 3; s < t.length; s += 37) {
      if (t.zones.some((z) => s > z.s0 && s < z.s1)) continue; // ved kryssingen er det med vilje to svar: over og under broen
      const p = T.posAt(t, s, 9);
      const full = T.nearest(t, p.x, p.z);
      const hinted = T.nearest(t, p.x, p.z, (Math.floor(s / 2) + 20) % t.count);
      must(Math.abs(T.wrapS(t, hinted.s + hinted.along) - T.wrapS(t, full.s + full.along)) < 0.01, `hint gir annet svar ved ${s}`);
      const d = Math.abs(full.s + full.along - s);
      must(Math.min(d, t.length - d) < 0.15 && Math.abs(full.lat - 9) < 0.3, `s eller lat bommer ved ${s}`);
    }
  })).toEqual([]);
});

test('AI-en kommer rundt alle slags baner uten å sette seg fast', () => {
  test.slow();
  const g = new Game(() => 0.5, 1);
  const seen = {}, bad = [];
  for (let seed = 1; seed < 80; seed++) {
    const { style } = T.buildTrack(mulberry(seed));
    if ((seen[style] || 0) >= 2) continue;
    seen[style] = (seen[style] || 0) + 1;
    g.start(1, seed);
    const ai = createAI(seed, 0, 1);
    let rescues = 0, still = 0;
    while (g.state !== 'finished' && g.time < 400) {
      g.step([ai.input(g, 0)]);
      rescues += g.events.filter((e) => e.type === 'rescue').length;
      g.events.length = 0;
      if (g.state === 'racing' && g.time > 4 && g.trucks[0].speed < 3) still += DT;
    }
    if (g.state !== 'finished' || rescues > 2 || still > 6) bad.push(`frø ${seed} (${style}): ${g.state}, ${rescues} redninger, ${still.toFixed(0)} s stille`);
  }
  expect(bad).toEqual([]);
  expect(Object.keys(seen).length).toBe(Object.keys(T.STYLES).length);
});

test('høydeforskjellene er store, og profilene er ulike', () => {
  const relief = [], climbs = [];
  for (let seed = 1; seed <= SEEDS; seed++) {
    game.newRace(seed);
    const y = game.track.pts.map((p) => roadHeight(p.s)), gap = Math.max(...y) - Math.min(...y);
    relief.push(gap);
    // Hvor mange ganger veien snur fra å stige til å synke, når småting ikke regnes med.
    let peaks = 0, up = true, turn = y[0];
    for (const h of y) { if (up ? h > turn : h < turn) turn = h; else if (Math.abs(h - turn) > 3) { if (up) peaks++; up = !up; turn = h; } }
    climbs.push(peaks);
  }
  relief.sort((a, b) => a - b);
  expect(relief[Math.floor(SEEDS / 2)]).toBeGreaterThan(30);
  expect(relief[Math.floor(SEEDS * 0.9)]).toBeGreaterThan(55);
  expect(climbs.filter((n) => n <= 1).length, 'én lang klatring').toBeGreaterThan(SEEDS * 0.1);
  expect(climbs.filter((n) => n >= 5).length, 'berg-og-dal-bane').toBeGreaterThan(SEEDS * 0.1);
});

test('broer: god høyde under, dekket går jevnt over i bakken, og rekkverk hele veien', () => {
  let crossings = 0, gorges = 0;
  expect(violations((t, must) => {
    for (const { index, under, s0, s1 } of t.bridges) {
      const p = t.pts[index], over = roadHeight(p.s);
      if (under >= 0) {
        crossings++;
        must(over - at(t, t.pts[under].s, 0) > BRIDGE_MIN - 0.3, `bare ${(over - at(t, t.pts[under].s, 0)).toFixed(1)} m under broen ved ${p.s}`);
      } else {
        gorges++;
        must(p.deck > 6, `grunn kløft ved ${p.s}`);
      }
      for (let s = s0; s < s1; s += 3) {
        const q = T.posAt(t, s, 0), deck = T.deckAt(t, s);
        if (deck > 3) for (const lat of [-9, 0, 9]) { const g = T.posAt(t, s, lat); must(groundHeight(g.x, g.z) < roadHeight(s) - 1.4, `bakken stikker opp i broen ved ${s}`); }
        if (deck > 0.5) for (const side of [-1, 1]) must(fenceAt(t, Math.round(s / 2), side) === BRIDGE_RAIL, `ikke rekkverk ved ${s}`);
        must(Math.abs(at(t, s, 0) - groundHeight(q.x, q.z)) > deck - 2, `dekket følger dalen ved ${s}`);
      }
    }
  })).toEqual([]);
  expect(crossings).toBeGreaterThan(SEEDS * 0.25);
  expect(gorges).toBeGreaterThan(SEEDS * 0.25);
});

test('tunneler: fjell over, flat vei og vegger hele veien, og murene leder inn', () => {
  let count = 0;
  expect(violations((t, must) => {
    for (const { s0, s1 } of t.tunnels) {
      count++;
      must(s0 > 150 && s1 < t.length - 150, 'for nær start');
      must(![...t.jumps, ...t.zones, ...t.shortcuts, ...t.bridges].some((x) => overlap(x, { s0: s0 - 10, s1: s1 + 10 })), `noe annet i tunnelen ved ${s0}`);
      for (let s = s0 + 2; s < s1 - 2; s += 4) {
        const p = T.posAt(t, s, 0), road = at(t, s, 0);
        must(tunnelRoof(p.x, p.z) > road + TUNNEL_ROOF + 0.5, `ikke fjell over ved ${s}`);
        for (const side of [-1, 1]) {
          must(Math.abs(at(t, s, side * 9.5) - road) < 0.8, `veien er ikke flat på tvers ved ${s}`);
          must(at(t, s, side * 24) > road + 7, `åsen er for lav på siden ved ${s}`);
          must(fenceAt(t, Math.round(s / 2), side) === TUNNEL, `ikke vegg ved ${s}`);
          must(fenceLat(t, Math.round(s / 2), TUNNEL) < T.halfWidthAt(t, s), `veggen står for langt ute ved ${s}`);
        }
        must(roomAt(t, s) < 6, `ikke tak ved ${s}`);
      }
      must(fenceLat(t, Math.round((s0 - 22) / 2), TUNNEL) > T.halfWidthAt(t, s0 - 22) + 4, 'murene begynner for brått');
    }
  })).toEqual([]);
  expect(count).toBeGreaterThan(SEEDS * 0.5);
});

test('en truck som prøver å kjøre ut av tunnelen eller hoppe i taket, blir inne', () => {
  const g = new Game(() => 0.5, 1), bad = [];
  let runs = 0;
  for (let seed = 1; seed <= 60; seed++) {
    g.start(1, seed);
    const { track } = g, [t] = g.trucks;
    g.state = 'racing';
    for (const { s0, s1 } of track.tunnels) for (const steer of [-1, 1]) for (const lat of [0, steer * 14]) {
      t.place(track, s0 - 30, lat);
      Object.assign(t, { vx: Math.cos(t.theta) * 30, vz: Math.sin(t.theta) * 30 });
      runs++;
      for (let k = 0; k < 1100 && t.s < s1; k++) {
        g.step([{ throttle: 1, brake: 0, steer: k % 90 < 45 ? steer * 0.5 : 0, jump: k % 20 < 10 }]);
        g.events.length = 0;
        if (t.s < s0 + 4 || t.s > s1) continue;
        if (Math.abs(t.lat) > T.halfWidthAt(track, t.s) + 0.1) bad.push(`frø ${seed}: lat ${t.lat.toFixed(1)} ved ${t.s.toFixed(0)}`);
        if (t.y - t.floor > 5.1) bad.push(`frø ${seed}: ${(t.y - t.floor).toFixed(1)} m opp ved ${t.s.toFixed(0)}`);
        if (t.rescue > 0) bad.push(`frø ${seed}: hentet (${t.rescueWhy}) ved ${t.s.toFixed(0)}`);
      }
      if (t.s < s1 && t.s > s0 - 60) bad.push(`frø ${seed}: kom ikke gjennom, står ved ${t.s.toFixed(0)}`);
    }
  }
  expect(bad.slice(0, 20)).toEqual([]);
  expect(runs).toBeGreaterThan(80);
});

test('vannet ligger under veien også når den går gjennom daler og kløfter', () => {
  expect(violations((t, must) => {
    const { water, hasWater } = terrainLevels();
    if (hasWater) for (let s = 0; s < t.length; s += 6) for (const lat of [-8, 0, 8]) must(at(t, s, lat) > water + 0.8, `vann på veien ved ${s}`);
  })).toEqual([]);
});

test('kameraet holder seg under taket gjennom hele tunnelen, også i sving og etter hopp', () => {
  const bad = [];
  let frames = 0;
  for (const seed of [51, 2171, 1120, 2617, 216, 13]) {
    const g = new Game(mulberry(1), 1), ai = createAI(seed, 0, 1), cam = new ChaseCam(new PerspectiveCamera()), [t] = g.trucks;
    g.start(1, seed, { laps: 1 });
    cam.update(t, g.track, DT, { snap: true });
    while (g.state !== 'finished' && g.time < 100) {
      g.step([{ ...ai.input(g, 0), jump: Math.floor(g.time * 2) % 3 === 0 }]);
      g.events.length = 0;
      cam.update(t, g.track, DT);
      const tunnel = g.track.tunnels.find((o) => t.s > o.s0 - 20 && t.s < o.s1 + 20), { x, y, z } = cam.camera.position;
      const roof = tunnel ? tunnelCeiling(g.track, tunnel, x, z) : Infinity;
      if (roof === Infinity) continue;
      frames++;
      if (y > roof + 0.05) bad.push(`frø ${seed}: ${(y - roof).toFixed(2)} m for høyt ved ${t.s.toFixed(0)}`);
    }
  }
  expect(bad.slice(0, 10)).toEqual([]);
  expect(frames).toBeGreaterThan(500);
});
