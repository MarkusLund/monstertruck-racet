import { test, expect } from '@playwright/test';
import { Game, DT, mulberry } from '../src/sim/game.js';
import { buildTrack, posAt } from '../src/sim/track.js';
import { biomeForSeed } from '../src/sim/biomes.js';
import { trackName } from '../src/sim/tracknames.js';
import { TRUCKS } from '../src/sim/trucks.js';
import { createAI } from '../src/sim/ai.js';
import { createBoss } from '../src/sim/boss.js';
import { CHAPTERS, BOSSES, TYPE_NAMES, eventById, goalsFor, starsFor, isOpen, isCleared, strengthFor, planRace, settle } from '../src/sim/campaign.js';
import { createProgress } from '../src/progress.js';
import { RaceStats } from '../src/stats.js';
import { rumbleFor } from '../src/rumble.js';
import { Sound } from '../src/sound.js';
import { Fx } from '../src/render/fx.js';

// Reglene i kampanjen, uten nettleser.
const KEY = 'monstertruck.kampanje.v1', BACKUP = `${KEY}.forrige`;
const [RACE, COINS, GUEST, BOSS] = ['fjord-1', 'fjord-2', 'fjord-3', 'fjord-4'].map(eventById);
const done = (over = {}) => ({ finished: true, place: 1, score: 0, time: null, ...over });
const START = { earned: 0, events: {} };

test.describe('Løpene i Fjorden', () => {
  test('de fire frøene gir banene fra planen', () => {
    const tracks = CHAPTERS[0].events.map(({ id, type, seed, laps }) => {
      const track = buildTrack(mulberry(seed)), biome = biomeForSeed(seed);
      return [id, type, biome, trackName(seed, biome, track.style), track.style, Math.round(track.length), laps];
    });
    expect(tracks).toEqual([
      ['fjord-1', 'race', 'fjord', 'Geitostrundkjøringa', 'rundbane', 1278, 2],
      ['fjord-2', 'coins', 'fjord', 'Fjordsløyfa', 'atter', 1476, 2],
      ['fjord-3', 'race', 'fjord', 'Fjordraketten', 'fart', 1500, 2],
      ['fjord-4', 'boss', 'fjord', 'Laksbrua', 'atter', 1748, 2],
    ]);
  });

  test('hvert løp finnes, har mål med tekst, og ukjente løp gir null', () => {
    for (const { id } of CHAPTERS[0].events) {
      const event = eventById(id);
      expect(event.chapter.name).toBe('Fjorden');
      expect(TYPE_NAMES[event.type]).toBeTruthy();
      expect(goalsFor(event, 0).map((g) => g.stars)).toEqual(event.type === 'boss' ? [1, 3] : [1, 2, 3]);
    }
    expect(goalsFor(COINS, 0).map((g) => g.text)).toEqual(['Kom i mål', 'Ta 15 mynter', 'Ta 30 mynter']);
    expect(goalsFor(COINS, 2)[2].text).toBe('Ta 60 mynter');
    expect(goalsFor(BOSS, 1)[1].text).toBe('Slå Kaptein Makrell');
    expect(eventById('tull')).toBeNull();
    expect(TRUCKS[BOSSES.makrell.truck].name).toBe('Berserk');
  });
});

test.describe('Stjerner og poeng', () => {
  test('stjernene følger plasseringen, myntene og om bossen er slått', () => {
    expect([1, 2, 3, 4].map((place) => starsFor(RACE, 0, done({ place })))).toEqual([3, 2, 1, 1]);
    expect([1, 2].map((place) => starsFor(BOSS, 0, done({ place })))).toEqual([3, 1]);
    expect([0, 14, 15, 29, 30, 200].map((score) => starsFor(COINS, 0, done({ score })))).toEqual([1, 1, 2, 2, 3, 3]);
    expect([0, 1, 2].map((lvl) => starsFor(COINS, lvl, done({ score: 30 })))).toEqual([3, 2, 1]);
    for (const event of [RACE, COINS, BOSS]) expect(starsFor(event, 0, done({ finished: false, score: 99 }))).toBe(0);
  });

  test('mynter gir høyst 80 poeng per løp', () => {
    const r = settle(START, COINS, 0, done({ score: 200 }));
    expect(r.parts).toEqual([{ label: 'Mynter', n: 80 }, { label: 'Nye stjerner', n: 120 }]);
    expect(r.points).toBe(200);
    expect(r.profile.earned).toBe(200);
  });

  test('den samme stjernen gir aldri poeng to ganger', () => {
    let r = settle(START, RACE, 0, done({ place: 2, score: 5 }));
    expect([r.stars, r.before, r.points]).toEqual([2, 0, 85]);
    r = settle(r.profile, RACE, 0, done({ place: 4, score: 5 }));
    expect([r.stars, r.before, r.points]).toEqual([1, 2, 5]);
    expect(r.profile.events['fjord-1'].stars).toBe(2); // en dårligere plass tar ikke bort noe
    r = settle(r.profile, RACE, 0, done({ place: 1 }));
    expect([r.stars, r.before, r.points]).toEqual([3, 2, 40]);
    r = settle(r.profile, RACE, 0, done({ place: 1 }));
    expect([r.points, r.profile.earned, r.profile.events['fjord-1'].tries]).toEqual([0, 130, 4]);
  });

  test('bossen gir 100 poeng bare første gang, og krone på Vanskelig', () => {
    const lost = settle(START, BOSS, 0, done({ place: 2 }));
    expect([lost.stars, lost.points, lost.firstWin, lost.cleared]).toEqual([1, 40, false, false]);
    const won = settle(lost.profile, BOSS, 0, done());
    expect([won.stars, won.points, won.firstWin, won.cleared]).toEqual([3, 180, true, true]);
    expect(won.profile.events['fjord-4'].crown).toBeUndefined();
    const again = settle(won.profile, BOSS, 2, done());
    expect([again.points, again.firstWin, again.profile.events['fjord-4'].crown]).toEqual([0, false, true]);
  });

  test('et avbrutt løp teller ikke, og fremgangen som kom inn røres aldri', () => {
    const profile = Object.freeze({ lvl: 1, earned: 10, events: Object.freeze({ 'fjord-1': Object.freeze({ stars: 1, tries: 1 }) }) });
    const quit = settle(profile, RACE, 1, done({ finished: false, score: 50 }));
    expect(quit).toMatchObject({ stars: 0, before: 1, points: 0, parts: [], cleared: false });
    expect(quit.profile).toEqual(profile);
    expect(settle(profile, RACE, 1, done()).profile).toMatchObject({ lvl: 1, events: { 'fjord-1': { stars: 3, tries: 2 } } });
  });

  test('beste tid lagres bare når spilleren selv kom i mål', () => {
    let r = settle(START, RACE, 0, done({ place: 2 }));
    expect(r.profile.events['fjord-1']).toEqual({ stars: 2, tries: 1 });
    r = settle(r.profile, RACE, 0, done({ time: 80 }));
    expect([r.bestTime, r.profile.events['fjord-1'].best]).toEqual([false, 80]); // den første tiden slo ingen
    r = settle(r.profile, RACE, 0, done({ time: 90 }));
    expect([r.bestTime, r.profile.events['fjord-1'].best]).toEqual([false, 80]);
    r = settle(r.profile, RACE, 0, done({ time: 70 }));
    expect([r.bestTime, r.profile.events['fjord-1'].best]).toEqual([true, 70]);
  });

  test('ødelagte verdier fra lagringen tåles', () => {
    for (const events of [undefined, null, 'tull', 7, { 'fjord-1': null }, { 'fjord-1': { stars: 'mange', tries: -2, best: 'rask' } }]) {
      expect(isOpen('fjord-1', events)).toBe(true);
      expect(isOpen('fjord-2', events)).toBe(false);
      expect(planRace(RACE, { lvl: 'x', record: events?.['fjord-1'] }).ais[0].level).toBe(-0.8);
      const r = settle({ earned: 'NaN', events }, RACE, null, done({ place: 3, score: undefined, time: NaN }));
      expect(r.profile).toEqual({ earned: 40, events: { 'fjord-1': { stars: 1, tries: 1 } } });
    }
    expect(settle({ earned: 0, events: { 'fjord-1': { stars: 99 } } }, RACE, 0, done()).points).toBe(0);
  });
});

test.describe('Åpning og styrke', () => {
  test('neste løp åpnes når det forrige er fullført, uansett plassering', () => {
    let p = START;
    const open = () => CHAPTERS[0].events.map((e) => isOpen(e.id, p.events));
    expect(open()).toEqual([true, false, false, false]);
    p = settle(p, RACE, 0, done({ finished: false })).profile;
    expect(open()).toEqual([true, false, false, false]);
    p = settle(p, RACE, 0, done({ place: 4 })).profile;
    expect(open()).toEqual([true, true, false, false]);
    p = settle(settle(p, COINS, 0, done()).profile, GUEST, 0, done({ place: 4 })).profile;
    expect(open()).toEqual([true, true, true, true]);
    expect(isOpen('tull', p.events)).toBe(false);
  });

  test('motstanderne er 0,3 svakere for hvert forsøk som ikke gikk, ned til -1', () => {
    expect([0, 1, 2].map((lvl) => strengthFor(RACE, lvl, 0, false))).toEqual([-0.8, 0, 1.2]);
    expect(strengthFor(RACE, 2, 2, false)).toBeCloseTo(0.6);
    expect([1, 2, 9].map((tries) => strengthFor(RACE, 0, tries, false))).toEqual([-1, -1, -1]);
    expect(strengthFor(RACE, 1, 9, false)).toBe(-1);
    expect(strengthFor(RACE, 1, 3, true)).toBe(0);
  });

  test('hjelpen kommer etter et tap og er borte når løpet er klart', () => {
    let r = settle(START, RACE, 1, done({ place: 3 }));
    const plan = () => planRace(RACE, { lvl: 1, record: r.profile.events['fjord-1'] });
    expect(planRace(RACE, { lvl: 1 }).softer).toBe(false);
    expect(plan().softer).toBe(true);
    [-0.3, -0.4, -0.5].forEach((v, i) => expect(plan().ais[i].level).toBeCloseTo(v));
    r = settle(r.profile, RACE, 1, done({ place: 2 }));
    expect(r.cleared).toBe(true);
    expect(plan()).toMatchObject({ softer: false, ais: [{ level: 0 }, { level: -0.1 }, { level: -0.2 }] });
  });

  test('mot bossen varer hjelpen til den er slått, ikke bare til ★★', () => {
    expect(isCleared(BOSS, { stars: 2 })).toBe(false);
    expect(isCleared(RACE, { stars: 2 })).toBe(true);
    expect(planRace(BOSS, { lvl: 1, record: { stars: 1, tries: 2 } }).ais[0].level).toBeCloseTo(-0.6);
    expect(planRace(BOSS, { lvl: 1, record: { stars: 3, tries: 3 } })).toMatchObject({ softer: false, ais: [{ level: 0 }] });
  });

  test('planen har riktige motstandere for hver løpstype', () => {
    const { truck } = BOSSES.makrell;
    expect(planRace(RACE, { lvl: 0 })).toMatchObject({ seed: 407, laps: 2, boss: null });
    expect(planRace(RACE, { lvl: 0 }).ais.map((a) => a.model)).toEqual([undefined, undefined, undefined]);
    expect(planRace(COINS, { lvl: 2, record: { stars: 1, tries: 3 } })).toEqual({ seed: 55, laps: 2, ais: [], boss: null, softer: false });
    const guest = planRace(GUEST, { lvl: 0 });
    expect([guest.boss, guest.ais.length, guest.ais[0].model, guest.ais[0].boss, guest.ais[0].style]).toEqual([null, 3, truck, undefined, null]);
    const boss = planRace(BOSS, { lvl: 0 });
    expect(boss.boss).toBe('makrell');
    expect(boss.ais).toMatchObject([{ level: -0.8, model: truck, boss: true }]);
    for (const { level } of planRace(RACE, { lvl: 0, record: { tries: 5 } }).ais) expect(level).toBe(-1);
  });
});

test.describe('Bossen', () => {
  // En liten falsk Game: spilleren er plass 0 og bossen plass 1. Takten er testens egen, så Makrell kan justeres fritt.
  const moves = { every: 14, first: 10, lead: ['oil'], behind: [] };
  function duel() {
    const log = [], boss = createBoss({ ...BOSSES.makrell, moves }, 1);
    const game = {
      state: 'racing', time: 0, trucks: [{ id: 0 }, { id: 1, air: false, stun: 0, rescue: 0 }], leader: 1,
      place: (t) => (t.id === game.leader ? 1 : 2),
      emit: (e) => log.push({ at: game.time, ...e }),
      giveItem: (t, item) => log.push({ at: game.time, by: t.id, item }),
    };
    const run = (to) => { while (game.time < to - 1e-6) { boss.step(game); game.time += DT; } return log.splice(0); };
    return { game, run, boss: game.trucks[1] };
  }

  test('varsler ett sekund før, og bruker evnen i fast takt', () => {
    const { game, run } = duel();
    const log = run(40);
    const warned = log.filter((e) => e.type === 'boss'), used = log.filter((e) => e.item);
    expect(warned.map((e) => Math.round(e.at))).toEqual([9, 23, 37]);
    expect(used.map((e) => Math.round(e.at))).toEqual([10, 24, 38]);
    expect(warned[0]).toMatchObject({ truck: 0, text: 'Nå søler han tran!' });
    expect(used[0]).toMatchObject({ by: 1, item: 'oil' });
    game.state = 'finished';
    expect(run(80)).toEqual([]);
  });

  test('teller ikke i nedtellingen, og alle utenom bossen får varselet', () => {
    const { game, run } = duel();
    game.trucks.push({ id: 2 });
    game.state = 'countdown';
    game.time = 20;
    expect(run(30)).toEqual([]);
    game.time = 0;
    game.state = 'racing';
    expect(run(9.5).map((e) => e.truck)).toEqual([0, 2]);
  });

  test('venter når bossen ligger bak, er lammet, i lufta eller blir reddet', () => {
    const { game, run, boss } = duel();
    game.leader = 0;
    expect(run(20)).toEqual([]);
    game.leader = 1;
    for (const [field, on, off] of [['stun', 1, 0], ['air', true, false], ['rescue', 1, 0]]) {
      boss[field] = on;
      expect(run(game.time + 5), field).toEqual([]);
      boss[field] = off;
    }
    const log = run(game.time + 2);
    expect(log.map((e) => e.type ?? e.item)).toEqual(['boss', 'oil']);
  });

  test('et lite hopp utsetter evnen, men mister bossen ledelsen, kommer et nytt varsel først', () => {
    const { game, run, boss } = duel();
    expect(run(9.5)).toHaveLength(1);
    boss.air = true;
    expect(run(10.5)).toEqual([]);
    boss.air = false;
    expect(run(10.6)).toMatchObject([{ item: 'oil' }]);
    expect(run(24)).toHaveLength(1);
    game.leader = 0;
    expect(run(30)).toEqual([]);
    game.leader = 1;
    expect(run(32).map((e) => e.type ?? e.item)).toEqual(['boss', 'oil']);
  });

  test('i et ekte løp legger bossen olje bak seg etter varselet', () => {
    const game = new Game(mulberry(1), 2);
    game.start(2, BOSS.seed, { laps: BOSS.laps });
    game.boxes = []; // bare evnen skal gi olje
    const ai = createAI(1, 1, 1), boss = createBoss(BOSSES.makrell, 1), seen = [];
    while (game.time < 30) {
      boss.step(game);
      const inputs = [{ throttle: 0, steer: 0 }, ai.input(game, 1)];
      game.step(inputs);
      for (const e of game.events) if (e.type === 'boss' || e.item === 'oil') seen.push([e.type, e.truck, game.time]);
      game.events.length = 0;
    }
    expect(seen.slice(0, 4).map(([type, truck]) => [type, truck])).toEqual([['boss', 0], ['item', 1], ['boss', 0], ['item', 1]]);
    expect(seen[1][2] - seen[0][2]).toBeGreaterThan(0.99);
    expect(seen[3][2] - seen[1][2]).toBeGreaterThan(BOSSES.makrell.moves.every - 0.1);
  });

  test('varselet blir en tydelig melding og en lyd, og resten av spillet tåler det', () => {
    const stats = new RaceStats();
    stats.sync(1, 2, 0);
    const e = { type: 'boss', truck: 0, text: 'Nå søler han tran!' };
    expect(stats.event(e, 1)).toMatchObject({ truck: 0, kind: 'pop', text: 'Nå søler han tran!', sub: '' });
    expect(stats.event({ type: 'boss', truck: 0, text: 5 }, 1)).toBeNull(); // hendelser kan komme fra nettet
    expect(rumbleFor(e)).toEqual([]);
    Fx.prototype.react.call({}, e, {}, { theta: 0 }, 0);
    const heard = (own) => {
      let tones = 0;
      const sound = Object.assign(Object.create(Sound.prototype), { where: () => ({ gain: 1, own }), vary() {}, dest() {}, duck() {}, tone() { tones++; } });
      sound.play(e);
      return tones;
    };
    expect(heard(true)).toBeGreaterThan(0);
    expect(heard(false)).toBe(0);
  });

  // En enkel sjåfør som holder gassen inne, styrer helt til siden eller ikke i det hele tatt, og reagerer 0,37 s for sent.
  function clumsyDriver(seed) {
    const rand = mulberry(seed), late = new Array(22).fill(0);
    let wander = 0, goal = 0, change = 0, slack = false, still = 0, reverse = 0;
    return (game) => {
      const t = game.trucks[0];
      if (game.state !== 'racing') return { throttle: 1, steer: 0 };
      if ((change -= DT) <= 0) { goal = (rand() * 2 - 1) * 6; change = 1 + rand() * 1.5; slack = rand() < 0.2; }
      wander += (goal - wander) * 0.05;
      const p = posAt(game.track, t.s + 12 + t.speed * 0.5, wander), want = Math.atan2(p.z - t.z, p.x - t.x) - t.theta;
      const err = Math.atan2(Math.sin(want), Math.cos(want));
      still = t.speed < 1.5 && t.rescue <= 0 ? still + DT : 0;
      if (still > 2.5) { reverse = 1.2; still = 0; }
      if ((reverse -= DT) > 0) return { throttle: 0, brake: 1, steer: err > 0 ? -1 : 1 };
      late.push(Math.abs(err) < 0.08 ? 0 : Math.sign(err));
      return { throttle: slack ? 0 : 1, steer: late.shift() };
    };
  }

  function fight(lvl, record, salt) {
    const plan = planRace(BOSS, { lvl, record });
    const game = new Game(mulberry(salt), 2);
    game.start(2, plan.seed, { laps: plan.laps });
    const drive = clumsyDriver(salt), ai = createAI(salt, 1, plan.ais[0].level, plan.ais[0].style), boss = createBoss(BOSSES[plan.boss], 1);
    while (game.state !== 'finished' && game.time < 300) {
      boss.step(game);
      game.step([drive(game), ai.input(game, 1)]);
      game.events.length = 0;
    }
    return { finished: game.state === 'finished', place: game.place(game.trucks[0]), score: game.trucks[0].score, time: game.winner === 0 ? game.time : null };
  }

  test('en klønete sjåfør slår Kaptein Makrell på Lett innen fire forsøk', () => {
    for (const salt of [100, 200, 300]) {
      let profile = START, tries = 0;
      do profile = settle(profile, BOSS, 0, fight(0, profile.events['fjord-4'], salt + tries)).profile;
      while (++tries < 4 && !isCleared(BOSS, profile.events['fjord-4']));
      expect(isCleared(BOSS, profile.events['fjord-4']), `salt ${salt}`).toBe(true);
    }
  });
});

test.describe('Lagringen', () => {
  // Som localStorage: tekst inn og ut.
  function memory(start = {}) {
    const data = new Map(Object.entries(start));
    return {
      data, full: false,
      getItem: (k) => data.get(k) ?? null,
      setItem(k, v) { if (this.full) throw new Error('full'); data.set(k, String(v)); },
      removeItem: (k) => data.delete(k),
      get now() { return JSON.parse(data.get(KEY)); },
    };
  }
  const profile = (over = {}) => ({ id: 'k3f9', figure: 'rev', lvl: 1, help: 1, earned: 100, spent: 0, events: { 'fjord-1': { stars: 2, tries: 2, best: 80 } }, owned: [], look: { truck: 'troll' }, ...over });
  const stored = (over, rest = {}) => JSON.stringify({ v: 1, active: 'k3f9', profiles: [profile(over)], ...rest });
  const won = (p, id, result) => settle(p, eventById(id), 0, done(result)).profile;

  test('tom lagring gir en ny figur på Lett, og ingenting skrives før det er noe å lagre', () => {
    const storage = memory(), p = createProgress(storage);
    expect(p.profile).toMatchObject({ lvl: 0, earned: 0, spent: 0, events: {}, owned: [] });
    expect([p.saved, p.newer, storage.data.size]).toEqual([true, false, 0]);
    p.save(won(p.profile, 'fjord-1'));
    const again = createProgress(storage);
    expect(again.profile).toEqual(p.profile);
    expect(again.profile).toMatchObject({ earned: 120, events: { 'fjord-1': { stars: 3, tries: 1 } } });
    expect(storage.now).toMatchObject({ v: 1, active: p.profile.id });
  });

  test('en lagring fra planen leses, og ukjente felt blir med videre', () => {
    const storage = memory({ [KEY]: stored({ events: { 'fjord-1': { stars: 3, tries: 1, best: 74.2 }, 'fjord-4': { stars: 3, tries: 2, crown: false, ny: 1 } }, nytt: 'x' }, { mer: 5 }) });
    const p = createProgress(storage);
    expect(p.profile).toMatchObject({ id: 'k3f9', figure: 'rev', lvl: 1, look: { truck: 'troll' }, events: { 'fjord-1': { best: 74.2 } } });
    p.save({ ...p.profile, lvl: 2 });
    expect(storage.now).toMatchObject({ mer: 5, profiles: [{ lvl: 2, nytt: 'x', events: { 'fjord-4': { stars: 3, crown: false, ny: 1 } } }] });
  });

  test('ødelagt lagring gir reservekopien, og kopien overskrives ikke av den ødelagte', () => {
    for (const broken of ['{"v":1,"prof', '', 'null', '[]', '7', '{"v":"1","profiles":[]}', '{"v":1,"profiles":[null,3]}', '{"v":1,"profiles":"x"}']) {
      const storage = memory({ [KEY]: broken, [BACKUP]: stored() });
      const p = createProgress(storage);
      expect(p.profile, broken).toMatchObject({ id: 'k3f9', earned: 100 });
      p.save(won(p.profile, 'fjord-2'));
      expect(JSON.parse(storage.data.get(BACKUP)).profiles[0].earned).toBe(100);
      expect(storage.now.profiles[0].earned).toBe(140);
    }
    const p = createProgress(memory({ [KEY]: '{', [BACKUP]: '{' }));
    expect(p.profile).toMatchObject({ earned: 0, events: {} });
  });

  test('ødelagte felt i figuren rettes opp hver for seg', () => {
    const p = createProgress(memory({ [KEY]: stored({ lvl: 9, earned: 'mye', spent: null, owned: 'alt', look: 3, events: { 'fjord-1': 'x', 'fjord-2': { stars: 2, tries: 1.5, best: -4 } } }) }));
    expect(p.profile).toMatchObject({ lvl: 2, earned: 0, spent: 0, owned: [], look: { truck: null } });
    expect(p.profile.events).toEqual({ 'fjord-1': { stars: 0, tries: 0 }, 'fjord-2': { stars: 2, tries: 0 } });
  });

  test('forrige utgave beholdes som reservekopi', () => {
    const storage = memory({ [KEY]: stored() }), p = createProgress(storage);
    p.save(won(p.profile, 'fjord-2'));
    const first = storage.data.get(KEY);
    p.save(won(p.profile, 'fjord-3'));
    expect(storage.data.get(BACKUP)).toBe(first);
  });

  test('en lagring fra en nyere utgave røres ikke', () => {
    const newer = JSON.stringify({ v: 2, noe: 'helt annet' });
    const storage = memory({ [KEY]: newer, [BACKUP]: stored() }), p = createProgress(storage);
    expect(p.newer).toBe(true);
    p.save(won(p.profile, 'fjord-1'));
    expect([storage.data.get(KEY), storage.data.get(BACKUP), storage.data.size]).toEqual([newer, stored(), 2]);
    // En annen fane oppdateres mens vi spiller.
    const old = memory({ [KEY]: stored() }), q = createProgress(old);
    old.data.set(KEY, newer);
    expect(q.newer).toBe(false);
    q.save(won(q.profile, 'fjord-2'));
    expect([q.newer, old.data.get(KEY)]).toEqual([true, newer]);
  });

  test('to faner slås sammen uten at noen mister noe', () => {
    const storage = memory({ [KEY]: stored() }), a = createProgress(storage), b = createProgress(storage);
    a.save(won(a.profile, 'fjord-1', { time: 70 }));
    b.save({ ...won(b.profile, 'fjord-2', { score: 40, time: 60 }), lvl: 2, spent: 10, owned: ['farge:rosa'] });
    expect(b.profile).toMatchObject({ lvl: 2, earned: 260, spent: 10, owned: ['farge:rosa'], events: { 'fjord-1': { stars: 3, tries: 3, best: 70 }, 'fjord-2': { stars: 3, tries: 1, best: 60 } } });
    a.save(won(a.profile, 'fjord-1', { place: 4 }));
    expect(storage.now.profiles).toHaveLength(1);
    expect(a.profile).toMatchObject({ earned: 260, owned: ['farge:rosa'], events: { 'fjord-1': { stars: 3, tries: 4, best: 70 }, 'fjord-2': { stars: 3 } } });
  });

  test('poeng fra to faner legges sammen når fremgangen hentes før oppgjøret', () => {
    const storage = memory({ [KEY]: stored({ earned: 0, events: {} }) }), a = createProgress(storage), b = createProgress(storage);
    a.save(won(a.profile, 'fjord-1', { score: 10 }));
    b.refresh();
    expect(b.profile).toMatchObject({ earned: 130, events: { 'fjord-1': { stars: 3 } } });
    b.save(won(b.profile, 'fjord-1', { score: 50 }));
    expect(storage.now.profiles[0].earned).toBe(180);
    storage.data.set(KEY, JSON.stringify({ v: 99 }));
    b.refresh();
    expect(b.newer).toBe(true);
  });

  test('åpnes to faner før noe er lagret, blir det likevel én figur', () => {
    const storage = memory(), a = createProgress(storage), b = createProgress(storage);
    a.save(won(a.profile, 'fjord-1'));
    b.save(won(b.profile, 'fjord-1', { place: 4 }));
    expect(b.profile.id).toBe(a.profile.id);
    expect(storage.now.profiles).toHaveLength(1);
    expect(b.profile.events['fjord-1'].stars).toBe(3);
  });

  test('andre figurer i lagringen blir stående', () => {
    const storage = memory({ [KEY]: JSON.stringify({ v: 1, active: 'b', profiles: [profile(), profile({ id: 'b', earned: 7 })] }) });
    const p = createProgress(storage);
    expect(p.profile.earned).toBe(7);
    p.save(won(p.profile, 'fjord-2'));
    expect(storage.now.profiles.map((q) => [q.id, q.earned])).toEqual([['k3f9', 100], ['b', 47]]);
  });

  test('lagring som kaster stopper ikke spillet, og siden kan si fra', () => {
    const fail = () => { throw new Error('blokkert'); };
    for (const storage of [null, { getItem: fail, setItem: fail, removeItem: fail }]) {
      const p = createProgress(storage);
      expect([p.saved, p.newer]).toEqual([false, false]);
      p.save(won(p.profile, 'fjord-1'));
      expect(p.profile.earned).toBe(120); // varer til siden lukkes
      expect(p.saved).toBe(false);
    }
    const storage = memory({ [KEY]: stored() }), p = createProgress(storage);
    storage.full = true;
    p.save(won(p.profile, 'fjord-2'));
    expect([p.saved, p.profile.earned, storage.now.profiles[0].earned]).toEqual([false, 140, 100]);
    storage.full = false;
    p.save(p.profile);
    expect([p.saved, storage.now.profiles[0].earned]).toEqual([true, 140]);
  });
});
