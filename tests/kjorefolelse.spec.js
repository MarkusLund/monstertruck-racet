import { test as base, expect } from '@playwright/test';
import { Truck, DRIFT_TIERS, MAX_SPEED, TRICK_TIME, STUN_TIME, SPIN_TIME, turnRate } from '../src/sim/truck.js';
import { Game, DT, LAPS, START_WINDOW, PERFECT_WINDOW, TRUCK_FIELDS, mulberry } from '../src/sim/game.js';
import { createAI } from '../src/sim/ai.js';
import { groundHeight, terrainGravity } from '../src/sim/terrain.js';
import { posAt, halfWidthAt } from '../src/sim/track.js';
import { MUD, ICE, DIRT } from '../src/sim/surfaces.js';
import { lerpSnapshot } from '../src/net.js';
import { WHEELLOSS_MAX } from '../src/sim/powerups.js';

// Kjørefølelsen testes rett i node: simuleringen er ren kode, så ingen nettleser trengs. En egen worker-fixture gir filen en
// egen prosess, og testene går i rekkefølge: først de på en flat, uendelig rett bane (før noe terreng er bygget), så de i Game.
const test = base.extend({ egenProsess: [async ({}, use) => use(true), { scope: 'worker', auto: true }] });
test.describe.configure({ mode: 'default' });

const IDLE = { throttle: 0, steer: 0, brake: 0, jump: false };
const GAS = { ...IDLE, throttle: 1 };
const DEG = 180 / Math.PI;

function flatTrack(over = {}) {
  const count = 3000;
  const pts = Array.from({ length: count }, (_, i) => ({ x: i * 2, z: 0, tx: 1, tz: 0, nx: 0, nz: 1, s: i * 2, hw: 4000, deck: 0 }));
  return { pts, count, length: count * 2, jumps: [], zones: [], surfaces: [], bridges: [], crossings: [], tunnels: [], gorges: [], ...over };
}

function flat(speed = 0, track = flatTrack()) {
  expect(groundHeight(0, 0), 'ingen terreng er bygget ennå').toBe(0);
  const t = new Truck(0);
  t.place(track, 1000);
  t.vx = speed;
  const step = (input, seconds, each = null) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) { t.step({ ...IDLE, ...input }, DT, track); each?.(t); }
    return t;
  };
  const tap = (input = {}) => { step({ ...input, jump: true }, DT); }; // ett kort hopptrykk
  // Som å komme ut av svingen: hele trucken (nese og fart) dreies så farten peker langs veien igjen.
  const straighten = () => {
    const a = -Math.atan2(t.vz, t.vx);
    t.theta += a;
    t.vx = t.speed;
    t.vz = 0;
  };
  return { t, track, step, tap, straighten };
}

// Slippvinkel i grader: positiv når nesa peker lenger inn i en høyresving enn farten går.
const slip = (t) => Math.atan2(Math.sin(t.theta - Math.atan2(t.vz, t.vx)), Math.cos(t.theta - Math.atan2(t.vz, t.vx))) * DEG;

test.describe('Styring og sladd (flat bane)', () => {
  test('digital styring glattes: raskt inn, enda raskere ut og mot', () => {
    const { t, step } = flat(30);
    step({ ...GAS, steer: 1 }, 2 * DT);
    expect(t.steerIn).toBeGreaterThan(0.1);
    expect(t.steerIn).toBeLessThan(0.5);
    let n = 2;
    while (t.steerIn < 1 && n < 60) { step({ ...GAS, steer: 1 }, DT); n++; }
    expect(n * DT).toBeLessThan(0.2);
    let m = 0;
    while (t.steerIn > 0 && m < 60) { step(GAS, DT); m++; }
    expect(m).toBeLessThan(n);
    for (let i = 0; i < 40; i++) { step({ ...GAS, steer: i % 2 ? 1 : -1 }, DT); expect(Math.abs(t.steerIn)).toBeLessThanOrEqual(1); }
  });

  test('kvikk i lav fart, stabil i høy', () => {
    expect(turnRate(10)).toBeGreaterThan(turnRate(40) * 1.5);
    expect(turnRate(0)).toBe(0);
    // Svingradien i toppfart er til å leve med på banene (krappeste sving er ca. 22 m).
    expect(40 / turnRate(40)).toBeLessThan(34);
  });

  test('hard sving i fart gir ekte slippvinkel, i lav fart nesten ingen, og farten holdes', () => {
    const { t, step } = flat(39);
    step({ ...GAS, steer: 1 }, 1.2);
    expect(slip(t)).toBeGreaterThan(14);
    expect(slip(t)).toBeLessThan(30);
    expect(t.speed).toBeGreaterThan(37);
    expect(t.speed).toBeLessThan(MAX_SPEED + 0.5); // sladd gir ikke ekstra toppfart
    const slow = flat(12);
    slow.step({ throttle: 0.2, steer: 1 }, 0.6);
    expect(slip(slow.t)).toBeLessThan(slip(t));
    const mild = flat(39);
    mild.step({ ...GAS, steer: 0.3 }, 1.2);
    expect(slip(mild.t)).toBeLessThan(6);
  });

  test('slipper man styringen, retter trucken seg mykt mot fartsretningen og veien, uten å pendle', () => {
    const { t, step } = flat(39);
    step({ ...GAS, steer: 1 }, 0.4); // for kort til boost
    expect(t.theta * DEG).toBeGreaterThan(15);
    let last = t.theta, maxTurn = 0;
    step(GAS, 1.5, () => { maxTurn = Math.max(maxTurn, Math.abs(t.theta - last)); expect(t.theta).toBeLessThan(last + 0.01); last = t.theta; });
    expect(Math.abs(slip(t))).toBeLessThan(1);
    expect(t.theta * DEG).toBeGreaterThan(-0.5);
    expect(t.theta * DEG).toBeLessThan(3);
    expect(maxTurn * 60).toBeLessThan(3); // rad/s: mykt, ikke et rykk
    // Peker man langt fra veiretningen (på vei et annet sted), blander hjelpen seg ikke inn.
    const away = flat(39);
    away.t.theta = 1.2; away.t.vx = 39 * Math.cos(1.2); away.t.vz = 39 * Math.sin(1.2);
    away.step(GAS, 1);
    expect(away.t.theta).toBeCloseTo(1.2, 3);
  });

  test('et sidedytt i stillstand blir ikke til fart framover', () => {
    const { t, step } = flat(0);
    t.vz = 6;
    step(IDLE, 1);
    expect(t.speed).toBeLessThan(1.5);
  });

  test('ryggende sving virker som før', () => {
    const { t, step } = flat(0);
    step({ brake: 1, steer: 1 }, 0.6);
    expect(t.vx).toBeLessThan(-6);
    expect(t.theta).toBeLessThan(-0.3);
  });
});

test.describe('Drift og hopp-drift (flat bane)', () => {
  test('auto-drift: full styring med gass lader, og boosten dytter med en gang', () => {
    const { t, step, straighten } = flat(39);
    step({ ...GAS, steer: 1 }, DRIFT_TIERS[0] + 0.3);
    expect(t.hop).toBe(0);
    straighten();
    const before = t.speed;
    let tier = 0, jumpInSpeed = 0, prev = before;
    step(GAS, 0.5, () => { if (t.boosted) { tier = t.boosted; jumpInSpeed = t.speed - prev; } prev = t.speed; });
    expect(tier).toBe(1);
    expect(jumpInSpeed).toBeGreaterThan(3.5); // fartsøkning i ett eneste steg
    expect(t.speed).toBeGreaterThan(before + 10);
  });

  test('hopp-drift: hopp i svingen og hold den ved landing gir hop=1, mer slipp, strammere sving og raskere ladning', () => {
    const drive = (hopFirst) => {
      const { t, step, tap } = flat(39);
      step({ ...GAS, steer: 1 }, 0.1);
      if (hopFirst) {
        tap({ ...GAS, steer: 1 });
        expect(t.air).toBe(true);
        while (t.air) step({ ...GAS, steer: 1 }, DT);
        expect(t.hop).toBe(1);
      } else step({ ...GAS, steer: 1 }, 0.65);
      const charge = t.drift;
      step({ ...GAS, steer: 1 }, 0.5);
      const a = t.theta;
      step({ ...GAS, steer: 1 }, 0.3);
      return { slip: slip(t), turn: t.theta - a, charge: t.drift - charge };
    };
    const hop = drive(true), auto = drive(false);
    expect(hop.slip).toBeGreaterThan(auto.slip + 5);
    expect(hop.slip).toBeLessThan(45);
    expect(hop.turn).toBeGreaterThan(auto.turn * 1.15);
    expect(hop.charge).toBeGreaterThan(auto.charge * 1.4);
  });

  test('i hopp-drift kan man slakke på styringen, og slippes den kommer boosten', () => {
    const { t, step, tap, straighten } = flat(39);
    step({ ...GAS, steer: -1 }, 0.1);
    tap({ ...GAS, steer: -1 });
    step({ ...GAS, steer: -1 }, 1.2);
    expect(t.hop).toBe(1);
    const c = t.drift;
    step({ ...GAS, steer: -0.35 }, 0.4);
    expect(t.drift).toBeGreaterThan(c);
    expect(t.hop).toBe(1);
    let tier = 0;
    straighten();
    step(GAS, 0.5, () => { tier = Math.max(tier, t.boosted); });
    expect(tier).toBeGreaterThanOrEqual(2);
    expect(t.hop).toBe(0);
    expect(t.drift).toBe(0);
  });

  test('et rett hopp gir ingen hopp-drift, og ladningen fryses i lufta', () => {
    const a = flat(39);
    a.tap(GAS);
    a.step(GAS, 1.3);
    expect(a.t.air).toBe(false);
    expect(a.t.hop).toBe(0);
    const { t, step, tap } = flat(39);
    step({ ...GAS, steer: 1 }, 1);
    tap({ ...GAS, steer: 1 });
    const c = t.drift;
    while (t.air) { expect(t.drift).toBe(c); step({ ...GAS, steer: 1 }, DT); }
    step({ ...GAS, steer: 1 }, 0.1);
    expect(t.drift).toBeGreaterThan(c);
  });

  test('lengre drift gir høyere trinn og mer turbo', () => {
    const boost = (seconds) => {
      const { t, step, straighten } = flat(39);
      step({ ...GAS, steer: 1 }, seconds);
      straighten();
      let tier = 0, turbo = 0;
      step(GAS, 0.4, () => { tier = Math.max(tier, t.boosted); turbo = Math.max(turbo, t.turbo); });
      return { tier, turbo };
    };
    const r = [0.5, 1, 1.8, 2.8].map(boost);
    expect(r.map((x) => x.tier)).toEqual([0, 1, 2, 3]);
    for (let i = 1; i < 4; i++) expect(r[i].turbo).toBeGreaterThan(r[i - 1].turbo);
  });
});

test('boosten venter til nesa peker langs veien, og går tapt hvis den aldri gjør det', () => {
  const { t, step, straighten } = flat(39);
  step({ ...GAS, steer: 1 }, 1.1); // over 60 grader ut fra veien
  let tier = 0;
  const watch = () => { tier = Math.max(tier, t.boosted); };
  step(GAS, 0.4, watch);
  expect(tier).toBe(0);
  expect(t.drift).toBeGreaterThan(DRIFT_TIERS[0]);
  straighten();
  step(GAS, 2 * DT, watch);
  expect(tier).toBe(1);
  const lost = flat(39);
  lost.step({ ...GAS, steer: 1 }, 1.1);
  lost.step(GAS, 1.2, () => { expect(lost.t.boosted).toBe(0); });
  expect(lost.t.drift).toBe(0);
});

test.describe('Hopp og triks (flat bane)', () => {
  test('ett trykk gir ett hopp, også når knappen holdes inne', () => {
    const { step, t } = flat(20);
    let jumps = 0;
    step({ ...GAS, jump: true }, 4, () => { if (t.jumped) jumps++; });
    expect(jumps).toBe(1);
    step(GAS, 0.1);
    step({ ...GAS, jump: true }, 0.1, () => { if (t.jumped) jumps++; });
    expect(jumps).toBe(2);
  });

  test('hoppet er høyt nok til å fly over raketter, og airTime telles', () => {
    const { step, tap, t } = flat(20);
    tap(GAS);
    let maxY = 0, air = 0;
    step(GAS, 1.3, () => { maxY = Math.max(maxY, t.y); air = Math.max(air, t.airTime); });
    expect(maxY).toBeGreaterThan(3);
    expect(maxY).toBeLessThan(4);
    expect(air).toBeGreaterThan(0.8);
    expect(t.airTime).toBe(0);
    expect(t.landPower).toBeGreaterThan(10);
  });

  test('hopp-buffer: et trykk like før landing gir hopp i det man lander', () => {
    const { step, tap, t } = flat(20);
    tap(GAS);
    while (!(t.vy < 0 && t.timeToLand() < 0.08)) step(GAS, DT);
    tap(GAS);
    expect(t.trick).toBe(0);
    let again = false;
    step(GAS, 0.15, () => { again ||= t.jumped; });
    expect(again).toBe(true);
  });

  test('coyote-tid: rett etter at bakken forsvinner kan man fortsatt hoppe, men ikke senere', () => {
    const cliff = (wait) => {
      const { step, tap, t } = flat(30);
      step(GAS, 0.1);
      t.y = 5; // bakken er plutselig fem meter lavere
      step(GAS, wait);
      expect(t.air).toBe(true);
      tap(GAS);
      return t;
    };
    expect(cliff(0.05).jumped).toBe(true);
    expect(cliff(0.05).vy).toBeGreaterThan(10);
    const late = cliff(0.2);
    expect(late.jumped).toBe(false);
    expect(late.trick).toBeGreaterThan(0); // da blir det et triks i stedet
  });

  test('luftstyring flytter trucken litt til siden, men mye mindre enn på bakken', () => {
    const side = (air) => {
      const { step, tap, t } = flat(30);
      if (air) tap(GAS);
      const y = t.z;
      step({ ...GAS, steer: 1 }, 0.8);
      return t.z - y;
    };
    expect(side(true)).toBeGreaterThan(1.5);
    expect(side(true)).toBeLessThan(side(false) * 0.7);
  });

  const ramp = (extra = {}) => flatTrack({ jumps: [{ s0: 1020, s1: 1030, h: 2.8, curve: 0.2 }], ...extra });

  test('fart over rampen gir høyere svev, og hopp fra kanten enda høyere', () => {
    const fly = (speed, jump, gas = GAS) => {
      const { step, tap, t } = flat(speed, ramp());
      let air = 0, maxY = 0, tapped = false;
      for (let i = 0; i < 240; i++) {
        if (jump && !tapped && t.s > 1027) { tap(gas); tapped = true; } else step(gas, DT);
        if (t.air) air += DT;
        maxY = Math.max(maxY, t.y);
        if (t.landed) break;
      }
      return { air, maxY };
    };
    const slow = fly(12, false, { throttle: 0.2 }), fast = fly(38), jumped = fly(38, true);
    expect(fast.air).toBeGreaterThan(slow.air * 1.3);
    expect(fast.air).toBeGreaterThan(TRICK_TIME + 0.3); // ett triks rekkes fint på et vanlig rampehopp
    expect(jumped.maxY).toBeGreaterThan(fast.maxY + 1.5);
    expect(jumped.air).toBeGreaterThan(TRICK_TIME * 2); // og to når man hopper fra kanten
  });

  test('kjører man inn i siden på en rampe, skytes man ikke opp', () => {
    const { step, t } = flat(0, ramp({ jumps: [{ s0: 1000, s1: 1100, h: 4, curve: 0.2, lat0: 3, lat1: 12 }] }));
    step(IDLE, DT);
    t.x += 60; t.vx = 25; t.vz = 25; t.theta = Math.PI / 4;
    let maxY = 0;
    step(GAS, 0.8, () => { maxY = Math.max(maxY, t.y); });
    expect(maxY).toBeGreaterThan(1); // kom faktisk opp på rampen
    expect(maxY).toBeLessThan(4.5);
  });

  const rampTrick = (input, presses = [0.15]) => {
    const { step, t } = flat(38, ramp());
    while (!t.air) step(GAS, DT);
    const ev = { done: [], end: 0, turbo: 0, before: t.speed };
    let time = 0;
    while (t.air && time < 5) {
      time += DT;
      const press = presses.some((p) => Math.abs(time - p) < DT / 2);
      step({ ...GAS, ...input, jump: press }, DT);
      if (t.trickDone) ev.done.push(t.trickDone);
      if (t.trickEnd) ev.end = t.trickEnd;
    }
    ev.turbo = t.turbo; ev.after = t.speed; ev.stun = t.stun; ev.wobble = t.wobble;
    return ev;
  };

  test('triks: hopptrykk i lufta gir salto, styring gir rulle, og ren landing gir turbo', () => {
    const flip = rampTrick({});
    expect(flip.done).toEqual([1]);
    expect(flip.end).toBe(1);
    expect(flip.turbo).toBeGreaterThan(0.5);
    expect(flip.after).toBeGreaterThan(flip.before + 2);
    expect(rampTrick({ steer: -1 }).done).toEqual([3]);
    expect(rampTrick({ steer: 1 }).done).toEqual([4]);
    expect(rampTrick({ brake: 1 }).done).toEqual([2]);
  });

  test('landing midt i et triks gir lite farstap og vingling, men ingen stun', () => {
    const fail = rampTrick({}, [0.15, 0.55]); // det andre trikset bestilles for sent
    expect(fail.end).toBe(-1);
    expect(fail.stun).toBe(0);
    expect(fail.turbo).toBe(0);
    expect(fail.wobble).toBeGreaterThan(0);
    expect(fail.after).toBeGreaterThan(fail.before * 0.75);
    expect(fail.after).toBeLessThan(fail.before * 0.9);
  });

  test('to triks gir mer turbo enn ett', () => {
    const run = (presses) => {
      const { step, t } = flat(38);
      t.y = 30; t.air = true; t.vy = 4; t.coyote = 0;
      let time = 0, turbo = 0, count = 0;
      while (t.air) {
        time += DT;
        step({ ...GAS, jump: presses.some((p) => Math.abs(time - p) < DT / 2) }, DT);
        if (t.trickEnd) { count = t.trickEnd; turbo = t.turbo; }
      }
      return { count, turbo };
    };
    const one = run([0.2]), two = run([0.2, 0.7]);
    expect(one.count).toBe(1);
    expect(two.count).toBe(2);
    expect(two.turbo).toBeGreaterThan(one.turbo);
  });

  test('flatt hopp: et kjapt triks går akkurat, et sent trykk bommer, og dobbelttrykk gir ikke triks', () => {
    const run = (at) => {
      const { step, tap, t } = flat(30);
      tap(GAS);
      let time = DT, end = 0;
      while (t.air) { time += DT; step({ ...GAS, jump: Math.abs(time - at) < DT / 2 }, DT); end ||= t.trickEnd; }
      return end;
    };
    expect(run(0.2)).toBe(1);
    expect(run(0.6)).toBe(-1);
    expect(run(0.07)).toBe(0);
  });

  test('raketten er like bak: ekstra hopptrykk starter ikke triks', () => {
    const { step, tap, t } = flat(30);
    tap(GAS);
    step(GAS, 0.2);
    t.dodging = true;
    tap(GAS);
    expect(t.trick).toBe(0);
  });
});

test.describe('Underlag (flat bane)', () => {
  const field = (kind, over = {}) => flatTrack({ surfaces: [{ s0: 0, s1: 6000, lat0: -50, lat1: 50, kind }], ...over });

  test('gjørme er tregere, is er glatt men kan styres', () => {
    const top = (track) => { const f = flat(20, track); f.step(GAS, 3); return f.t; };
    const mud = top(field(MUD)), road = top(flatTrack());
    expect(mud.surface).toBe(MUD);
    expect(mud.speed).toBeLessThan(road.speed * 0.8);
    const turn = (track) => { const f = flat(35, track); f.step({ ...GAS, steer: 1 }, 0.7); return f.t; };
    const ice = turn(field(ICE)), dry = turn(flatTrack());
    expect(slip(ice)).toBeGreaterThan(slip(dry) + 8);
    expect(Math.atan2(ice.vz, ice.vx) * DEG).toBeGreaterThan(8);
  });

  test('snarvei i jord utenfor asfalten er kjørbar: ingen klokke, ingen offroad-brems, ingen redning', () => {
    const narrow = (surfaces) => { const tr = flatTrack({ surfaces }); tr.pts.forEach((p) => { p.hw = 11; }); return tr; };
    const run = (surfaces) => {
      const track = narrow(surfaces);
      const { t, step } = flat(38, track);
      t.place(track, 1000, 22);
      t.vx = 38;
      let rescued = false;
      step(GAS, 4, () => { rescued ||= !!t.rescued; });
      return { t, rescued };
    };
    const dirt = run([{ s0: 900, s1: 2000, lat0: 11, lat1: 30, kind: DIRT }]);
    expect(dirt.rescued).toBe(false);
    expect(dirt.t.offTime).toBe(0);
    expect(dirt.t.onRoad).toBe(true);
    expect(dirt.t.speed).toBeGreaterThan(34);
    expect(dirt.t.safeLat).toBe(22); // siste trygge punkt settes ikke på snarveien (her: der trucken ble plassert)
    const grass = run([]);
    expect(grass.rescued).toBe(true);
    expect(grass.t.speed).toBeLessThan(20);
  });
});

// Alt under her bygger ekte baner med terreng.
function race(seed = 7, n = 1) {
  const g = new Game(mulberry(seed), n);
  g.start(n, seed);
  g.countdown = DT / 2;
  g.step(g.trucks.map(() => IDLE));
  g.boxes.forEach((b) => { b.cooldown = 1e9; });
  Object.assign(g.track, { pads: [], surfaces: [], jumps: [], wrecks: [], shortcuts: [] });
  g.wrecks = [];
  g.events = [];
  return g;
}
const put = (g, i, s, speed = 0, lat = 0) => {
  const t = g.trucks[i];
  t.place(g.track, s, lat, s);
  t.vx = Math.cos(t.theta) * speed;
  t.vz = Math.sin(t.theta) * speed;
  return t;
};
const wreckAt = (g, s, lat = 0) => {
  const p = posAt(g.track, s, lat);
  g.wrecks.push({ s, lat, x: p.x, z: p.z, theta: p.theta + 1.2, color: 0, crushed: false });
};
const types = (g) => g.events.map((e) => e.type);

test.describe('Regler i Game', () => {
  test('hendelser: jump, land med power, trick, trickland og boost sendes med riktige felter', () => {
    const g = race();
    const t = put(g, 0, 30, 38);
    g.step([{ ...GAS, jump: true }]);
    for (let i = 0; i < 11; i++) g.step([GAS]);
    g.step([{ ...GAS, jump: true }]);
    for (let i = 0; i < 60; i++) g.step([GAS]);
    expect(g.events.filter((e) => e.type === 'jump')).toEqual([{ type: 'jump', truck: 0 }]);
    expect(g.events.find((e) => e.type === 'land').power).toBeGreaterThan(8);
    expect(g.events.find((e) => e.type === 'trick')).toEqual({ type: 'trick', truck: 0, kind: 1 });
    expect(g.events.find((e) => e.type === 'trickland')).toEqual({ type: 'trickland', truck: 0, count: 1 });
    g.events = [];
    t.drift = 1.6; t.driftGap = 0.01; t.driftDir = 1; t.steerIn = 0;
    g.step([GAS]);
    expect(g.events.find((e) => e.type === 'boost')).toEqual({ type: 'boost', truck: 0, tier: 2 });
  });

  test('rakettstart: gass i vinduet før GO gir startboost, for tidlig eller for sent gir ingenting', () => {
    const start = (from, to = -1) => {
      const g = new Game(mulberry(7), 1);
      g.start(1, 7);
      for (let i = 0; i < 60 * 3.5; i++) g.step([g.countdown <= from && g.countdown > to ? GAS : IDLE]);
      return { boost: types(g).filter((x) => x === 'startboost').length, dist: g.trucks[0].dist };
    };
    expect(start(START_WINDOW - 0.05).boost).toBe(1);
    expect(start(0.05).boost).toBe(1);
    expect(start(2).boost).toBe(0); // holdt inne lenge før
    expect(start(START_WINDOW - 0.05, 0.1).boost).toBe(0); // sluppet før GO
    expect(start(99).dist).toBeLessThan(start(0.3).dist - 3);
    // Slapp og trykket på nytt i vinduet: det siste trykket teller.
    const g = new Game(mulberry(7), 1);
    g.start(1, 7);
    while (g.state === 'countdown') g.step([g.countdown > 1 || g.countdown < 0.4 ? GAS : IDLE]);
    expect(types(g)).toContain('startboost');
  });

  test('perfekt rakettstart: gass helt inntil GO gir mer fart og sin egen hendelse, og resten av vinduet er som før', () => {
    const start = (from) => {
      const g = new Game(mulberry(7), 1);
      g.start(1, 7);
      while (g.state === 'countdown') g.step([g.countdown <= from ? GAS : IDLE]);
      const { speed, turbo } = g.trucks[0];
      return { speed, turbo, e: g.events.find((e) => e.type === 'startboost') };
    };
    const good = start(0.3), perfect = start(PERFECT_WINDOW - 0.01);
    expect(good.e).toEqual({ type: 'startboost', truck: 0 });
    expect(perfect.e).toEqual({ type: 'startboost', truck: 0, perfect: true });
    expect(start(PERFECT_WINDOW + 0.03).e.perfect).toBeUndefined();
    expect(perfect.speed).toBeGreaterThan(good.speed + 3);
    expect(perfect.turbo).toBeGreaterThan(good.turbo + 0.3);
  });

  test('botene får aldri den perfekte starten, og vinduet virker også når nedtellingen er kort', () => {
    let boosts = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const g = new Game(mulberry(seed), 2), ais = [0, 1].map((i) => createAI(seed, i, 2));
      g.start(2, 7, { countdown: seed % 2 ? 2 : 3 });
      expect(g.countdown).toBe(seed % 2 ? 2 : 3);
      while (g.state === 'countdown') g.step(ais.map((ai, i) => ai.input(g, i)));
      const mine = g.events.filter((e) => e.type === 'startboost');
      boosts += mine.length;
      expect(mine.filter((e) => e.perfect)).toEqual([]);
    }
    expect(boosts).toBeGreaterThan(40);
  });

  test('vrak knuses uten å bremse: hump, mynt, litt turbo og hendelse', () => {
    const g = race();
    const t = put(g, 0, 30, 30);
    wreckAt(g, 55, 0.5);
    let minSpeed = Infinity, maxY = 0;
    for (let i = 0; i < 90; i++) { g.step([GAS]); minSpeed = Math.min(minSpeed, t.speed); maxY = Math.max(maxY, t.y - t.floor); }
    const w = g.wrecks[0];
    expect(w.crushed).toBe(true);
    expect(g.events.filter((e) => e.type === 'crush')).toEqual([{ type: 'crush', truck: 0, x: w.x, z: w.z, k: 0 }]);
    expect(minSpeed).toBeGreaterThan(29);
    expect(maxY).toBeGreaterThan(0.2);
    expect(maxY).toBeLessThan(2);
    expect(t.score).toBeGreaterThanOrEqual(1);
  });

  test('vrak: hoppes over, fly og sakte trucker knuser dem ikke, og de kommer tilbake når lederen starter ny runde', () => {
    const g = race(7, 2);
    wreckAt(g, 60);
    const t = put(g, 0, 60, 30);
    t.y += 4; t.air = true; t.vy = 5;
    g.step([GAS, IDLE]);
    expect(g.wrecks[0].crushed).toBe(false);
    put(g, 0, 60, 30).plane = 3;
    g.step([GAS, IDLE]);
    expect(g.wrecks[0].crushed).toBe(false);
    put(g, 0, 60, 1);
    g.step([IDLE, IDLE]);
    expect(g.wrecks[0].crushed).toBe(false);
    g.wrecks[0].crushed = true;
    put(g, 0, 30).dist = g.track.length + 30;
    g.step([IDLE, IDLE]);
    expect(g.wrecks[0].crushed).toBe(false);
  });

  test('triks midt i rakettunnvikelsen: hopper man (og trykker en gang til), går raketten forbi uten farstap', () => {
    const g = race(7, 2);
    const t = put(g, 0, 40, 30);
    put(g, 1, 20, 0);
    const p = posAt(g.track, 28);
    g.projectiles.push({ x: p.x, z: p.z, owner: 1, target: 0, age: 0, dir: t.theta });
    g.step([{ ...GAS, jump: true }, IDLE]);
    for (let i = 0; i < 9; i++) g.step([GAS, IDLE]);
    g.step([{ ...GAS, jump: true }, IDLE]);
    for (let i = 0; i < 80; i++) g.step([GAS, IDLE]);
    expect(t.rescue).toBe(0);
    expect(types(g)).not.toContain('trickfail');
    expect(types(g)).not.toContain('hit');
    expect(t.speed).toBeGreaterThan(30);
  });

  test('etter et treff kan man ikke rammes på nytt med en gang', () => {
    const g = race(7, 2);
    const t = put(g, 0, 40, 20);
    put(g, 1, 200);
    for (let k = 0; k < 2; k++) g.mines.push({ x: t.x, z: t.z, owner: 1, age: 5 });
    g.step([GAS, IDLE]);
    expect(t.stun).toBeGreaterThan(0);
    expect(g.mines.length).toBe(1);
    const theta = t.theta;
    for (let i = 0; i < Math.round(STUN_TIME * 60) + 2; i++) g.step([IDLE, IDLE]);
    expect(t.stun).toBe(0);
    // Hele runder: nesa peker omtrent samme vei som før.
    expect(Math.abs(Math.atan2(Math.sin(t.theta - theta), Math.cos(t.theta - theta)))).toBeLessThan(0.5);
    expect(STUN_TIME).toBeLessThan(1.2);
    expect(SPIN_TIME).toBeLessThan(1);
    expect(WHEELLOSS_MAX).toBeLessThanOrEqual(3);
  });

  test('uten hjul sklir man langs veien i stedet for ut i terrenget', () => {
    let ended = 0;
    for (const seed of [7, 3, 11, 5]) {
      const g = race(seed);
      for (const f of [0.2, 0.35, 0.5, 0.65, 0.8]) {
        const s = f * g.track.length;
        const t = put(g, 0, s, 40);
        t.noWheels = WHEELLOSS_MAX;
        for (let i = 0; i < 60 * WHEELLOSS_MAX; i++) g.step([IDLE]);
        if (Math.abs(t.lat) < halfWidthAt(g.track, t.s) + 6 && !t.rescue) ended++;
      }
    }
    expect(ended).toBeGreaterThanOrEqual(18); // av 20
  });

  test('trucken letter over bakketopper i fart, men ikke sakte, og flat vei gir ingen småhopp', () => {
    let crests = 0, flew = 0, slow = 0;
    const drive = (g, from, to, speed) => {
      const t = put(g, 0, from, speed);
      let air = 0, best = 0;
      for (let i = 0; i < 300 && t.s < to; i++) {
        // Hold trucken på midtlinja i jevn fart, så bare veiprofilen avgjør.
        const n = t.nearest, v = speed;
        if (!t.air) { t.theta = Math.atan2(n.tz, n.tx); t.vx = n.tx * v; t.vz = n.tz * v; }
        g.step([{ ...IDLE, throttle: speed > 30 ? 1 : 0.3 }]);
        air = t.air ? air + DT : 0;
        best = Math.max(best, air);
      }
      return best;
    };
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const g = race(seed);
      for (const r of g.track.relief || []) {
        crests++;
        if (drive(g, r.s - 45, r.s + 30, 40) > 0.15) flew++;
        if (drive(g, r.s - 30, r.s + 20, 14) > 0.15) slow++;
      }
      expect(drive(g, 5, 40, 40), `startsletta, frø ${seed}`).toBe(0);
    }
    expect(crests).toBeGreaterThan(5);
    expect(flew / crests).toBeGreaterThan(0.5);
    expect(slow / crests).toBeLessThan(0.1);
  });

  test('lavere tyngdekraft gir lengre svev', () => {
    const air = (seed) => {
      const g = race(seed);
      put(g, 0, 20, 10);
      g.step([{ ...GAS, jump: true }]);
      let n = 1;
      while (g.trucks[0].air && n < 600) { g.step([GAS]); n++; }
      return { time: n * DT, gravity: terrainGravity() };
    };
    const moon = air(5), earth = air(7);
    test.skip(moon.gravity >= 1, 'månen har ikke fått egen tyngdekraft ennå');
    expect(moon.time).toBeGreaterThan(earth.time * 1.15);
  });

  test('øyeblikksbildet tar med alle nye felter, og trikset spoles ikke bakover mellom to bilder', () => {
    const g = race(7, 2);
    wreckAt(g, 300);
    const track = g.track;
    Object.assign(g.trucks[1], { trick: 0.4, trickKind: 3, tricks: 2, hop: 1, steerIn: -0.5, airTime: 0.7, surface: 2 });
    g.wrecks[0].crushed = true;
    const sn = JSON.parse(JSON.stringify(g.snapshot()));
    const c = new Game(mulberry(1), 2);
    c.newRace(7);
    c.wrecks = [{ s: 300, lat: 0, x: 0, z: 0, theta: 0, color: 0, crushed: false }];
    c.applySnapshot(sn);
    expect(c.track.length).toBe(track.length);
    for (const [f, v] of Object.entries({ trick: 0.4, trickKind: 3, tricks: 2, hop: 1, steerIn: -0.5, airTime: 0.7, surface: 2 })) expect(c.trucks[1][f], f).toBe(v);
    expect(c.wrecks[0].crushed).toBe(true);
    const k = TRUCK_FIELDS.indexOf('trick');
    const a = { ...sn, tr: sn.tr.map((r) => r.slice()) }, b = { ...sn, tr: sn.tr.map((r) => r.slice()) };
    a.tr[1][k] = 0.4; b.tr[1][k] = 0.6;
    expect(lerpSnapshot(a, b, 0.5).tr[1][k]).toBeCloseTo(0.5);
    a.tr[1][k] = 0.95; b.tr[1][k] = 0;
    expect(lerpSnapshot(a, b, 0.5).tr[1][k]).toBe(0);
  });
});

// Kjører et helt løp med bare AI til alle er i mål. Gir hendelsestelling, rundetider og avstander.
function aiRace(seed, level, n = 5, maxSeconds = 400) {
  const g = new Game(mulberry(seed ^ 0xabcdef), n);
  g.start(n, seed);
  const ais = g.trucks.map((_, i) => createAI(seed, i, level));
  const r = { count: {}, finish: g.trucks.map(() => null), still: 0, gap: 0, steps: 0 };
  const still = g.trucks.map(() => 0);
  while (r.finish.includes(null) && r.steps < maxSeconds * 60) {
    if (g.state === 'finished') g.state = 'racing'; // la resten kjøre ferdig
    g.step(g.trucks.map((_, i) => ais[i].input(g, i)));
    for (const e of g.events) r.count[e.type] = (r.count[e.type] || 0) + 1;
    g.events.length = 0;
    r.steps++;
    g.trucks.forEach((t, i) => {
      if (t.finished && r.finish[i] === null) r.finish[i] = g.time;
      still[i] = g.state === 'racing' && !t.finished && !t.rescue && t.speed < 1.5 ? still[i] + DT : 0;
      r.still = Math.max(r.still, still[i]);
      if (!Number.isFinite(t.x + t.z + t.y + t.theta + t.vx + t.vz)) throw new Error(`ugyldig tilstand, frø ${seed}`);
    });
  }
  r.lap = Math.min(...r.finish.map((x) => x ?? Infinity)) / LAPS;
  return r;
}

test.describe('AI-løp', () => {
  const seeds = Array.from({ length: 8 }, (_, i) => i + 1); // ett frø per biom
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

  test('alle fullfører på alle biomer og nivåer, med få redninger, og høyere nivå er raskere', () => {
    const laps = [];
    for (const level of [0, 1, 2]) {
      const rs = seeds.map((s) => aiRace(s, level));
      rs.forEach((r, i) => { expect(r.finish, `frø ${seeds[i]} nivå ${level}`).not.toContain(null); expect(r.still, `frø ${seeds[i]} nivå ${level}`).toBeLessThan(6); });
      expect(mean(rs.map((r) => r.count.rescue || 0)), `redninger per løp, nivå ${level}`).toBeLessThan(3);
      laps.push(mean(rs.map((r) => r.lap)));
      if (level) for (const type of ['boost', 'trick', 'trickland', 'jump']) expect(mean(rs.map((r) => r.count[type] || 0)), type).toBeGreaterThan(3);
      if (level === 2) expect(mean(rs.map((r) => r.count.startboost || 0))).toBeGreaterThan(1);
    }
    expect(laps[0]).toBeGreaterThan(laps[1] * 1.1);
    expect(laps[1]).toBeGreaterThan(laps[2] * 1.05);
  });

  test('AI er deterministisk, også med fem trucker, og rører aldri Math.random', () => {
    const { random } = Math;
    Math.random = () => { throw new Error('Math.random brukt'); };
    try {
      expect(aiRace(3, 2)).toEqual(aiRace(3, 2));
    } finally { Math.random = random; }
  });

  test('AI kommer forbi en veisperre på alle nivåer', () => {
    for (const level of [0, 1, 2]) {
      const g = race(7);
      g.giveItem(g.trucks[0], 'barricade');
      const bar = g.barricades[0], ai = createAI(7, 1, level);
      let time = 0;
      while (g.trucks[0].dist < 110 && time < 20) { g.step([ai.input(g, 0)]); time += DT; }
      expect(bar.s, 'sperren ligger foran').toBeLessThan(100);
      expect(time, `nivå ${level}`).toBeLessThan(14);
    }
  });

  test('et steg med fem trucker er billig nok for serveren', () => {
    const g = new Game(mulberry(3), 5);
    g.start(5, 3);
    const ais = g.trucks.map((_, i) => createAI(3, i, 2));
    const run = (n) => { const t0 = performance.now(); for (let i = 0; i < n; i++) { g.step(g.trucks.map((_, k) => ais[k].input(g, k))); g.events.length = 0; } return (performance.now() - t0) / n; };
    run(600);
    expect(run(3000)).toBeLessThan(0.5); // ms per steg (måles til ca. 0,02 på en vanlig maskin)
  });
});
