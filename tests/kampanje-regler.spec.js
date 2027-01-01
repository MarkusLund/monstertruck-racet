import { test, expect } from '@playwright/test';
import { Game, DT, mulberry } from '../src/sim/game.js';
import { SPACING, buildTrack, posAt } from '../src/sim/track.js';
import { fenceAt, fenceLat } from '../src/sim/fences.js';
import { groundHeight, terrainLevels } from '../src/sim/terrain.js';
import { biomeForSeed } from '../src/sim/biomes.js';
import { trackName } from '../src/sim/tracknames.js';
import { createAI } from '../src/sim/ai.js';
import { createAssist } from '../src/sim/assist.js';
import { createBoss } from '../src/sim/boss.js';
import {
  CHAPTERS, BOSSES, FIGURES, PRICES, TYPE_NAMES, eventById, goalsFor, starsFor, isOpen, isCleared, chapterOpen, worldMap, strengthFor, planRace, nearMiss, settle, settleMate, teamResult,
  shop, buy, wear, balance, ownsTruck, unlockedTrucks, unseenPrizes, seePrize, missionGoals, finaleDue, seeFinale, TRACKS,
} from '../src/sim/campaign.js';
import { SKINS } from '../src/sim/looks.js';
import { FREE_TRUCKS, TRUCKS } from '../src/sim/trucks.js';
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

test.describe('Løpene', () => {
  // Endrer noen banegenereringen, må frøene i CHAPTERS velges på nytt.
  test('de 32 frøene gir banene fra planen', () => {
    const tracks = CHAPTERS.flatMap((c) => c.events).map(({ id, type, seed, laps }) => {
      const track = buildTrack(mulberry(seed)), biome = biomeForSeed(seed);
      return [id, type, biome, trackName(seed, biome, track.style), track.style, Math.round(track.length), laps];
    });
    expect(tracks).toEqual([
      ['fjord-1', 'race', 'fjord', 'Ferjekaisvingen', 'rundbane', 1238, 2],
      ['fjord-2', 'coins', 'fjord', 'Fjordbrua', 'atter', 1424, 2],
      ['fjord-3', 'race', 'fjord', 'Fjordraketten', 'fart', 1500, 2],
      ['fjord-4', 'boss', 'fjord', 'Lakssløyfa', 'atter', 1698, 2],
      ['host-1', 'race', 'host', 'Løvhauglassoen', 'sloyfe', 1436, 2],
      ['host-2', 'wrecks', 'host', 'Gummistøveltrampolina', 'motocross', 1608, 2],
      ['host-3', 'race', 'host', 'Kantarellstripa', 'fart', 1722, 2],
      ['host-4', 'boss', 'host', 'Elgdumpa', 'motocross', 1704, 2],
      ['strand-1', 'race', 'strand', 'Måkeringen', 'rundbane', 1308, 3],
      ['strand-2', 'time', 'strand', 'Krabbelynet', 'fart', 1680, 2],
      ['strand-3', 'race', 'strand', 'Badeballsløyfa', 'atter', 1406, 3],
      ['strand-4', 'boss', 'strand', 'Krabbespiralen', 'sloyfe', 1712, 3],
      ['orken-1', 'race', 'orken', 'Sandkassesnurren', 'sloyfe', 1496, 3],
      ['orken-2', 'style', 'orken', 'Kamelhumpa', 'motocross', 1570, 2],
      ['orken-3', 'race', 'orken', 'Solstikktoppen', 'fjellpass', 1780, 3],
      ['orken-4', 'boss', 'orken', 'Skorpionkrøllen', 'teknisk', 1354, 3],
      ['vinter-1', 'race', 'sno', 'Brunostkringla', 'atter', 1362, 3],
      ['vinter-2', 'coins', 'sno', 'Skiførespagettien', 'teknisk', 1438, 2],
      ['vinter-3', 'race', 'sno', 'Israketten', 'fart', 1888, 3],
      ['vinter-4', 'boss', 'sno', 'Isbjørntoppen', 'fjellpass', 2016, 3],
      ['by-1', 'race', 'by', 'Rushtidspiralen', 'sloyfe', 1468, 3],
      ['by-2', 'wrecks', 'by', 'Pølsebodhoppeslottet', 'motocross', 1524, 2],
      ['by-3', 'race', 'by', 'Neonkløveret', 'knute', 1998, 2],
      ['by-4', 'boss', 'by', 'Asfaltknuten', 'teknisk', 1454, 3],
      ['vulkan-1', 'race', 'vulkan', 'Askekarusellen', 'rundbane', 1424, 3],
      ['vulkan-2', 'time', 'vulkan', 'Chililynet', 'fart', 1538, 2],
      ['vulkan-3', 'race', 'vulkan', 'Glohumpa', 'motocross', 1452, 3],
      ['vulkan-4', 'boss', 'vulkan', 'Dragesløyfa', 'atter', 1576, 3],
      ['mane-1', 'race', 'mane', 'Romskipspiralen', 'sloyfe', 1420, 3],
      ['mane-2', 'style', 'mane', 'Marsboerdumpa', 'motocross', 1574, 2],
      ['mane-3', 'race', 'mane', 'Kraterflyet', 'fart', 2072, 3],
      ['mane-4', 'boss', 'mane', 'Månevirvaret', 'knute', 2076, 3],
    ]);
  });

  test('hvert kapittel har to løp, ett oppdrag og en boss som var med i løpet før', () => {
    const used = new Set();
    for (const { id, name, skin, strength, events } of CHAPTERS) {
      expect(events.map((e) => e.id), name).toEqual([1, 2, 3, 4].map((n) => `${id}-${n}`));
      const [first, mission, guest, last] = events;
      expect([first.type, guest.type, last.type, guest.guest], name).toEqual(['race', 'race', 'boss', last.boss]);
      expect(['race', 'boss']).not.toContain(mission.type);
      expect([...strength].sort((a, b) => a - b), name).toEqual(strength);
      expect(SKINS.some((s) => s.id === skin), skin).toBe(true);
      for (const v of [id, skin, last.boss, ...events.map((e) => e.seed)]) { expect(used.has(v), `${v}`).toBe(false); used.add(v); }
    }
    CHAPTERS.slice(1).forEach((c, i) => c.strength.forEach((v, lvl) => expect(v, `${c.name} ${lvl}`).toBeGreaterThan(CHAPTERS[i].strength[lvl])));
  });

  test('hver boss har egen truck, replikker som får plass, og varsel til alt han bruker', () => {
    expect(CHAPTERS.map((c) => TRUCKS[BOSSES[c.events[3].boss].truck]?.name)).toEqual(['Makrellen', 'Geviret', 'Klypa', 'Brodden', 'Fresen', 'Trommelen', 'Ildtunga', 'Tallerkenen']);
    for (const [id, boss] of Object.entries(BOSSES)) {
      expect([boss.id, TRUCKS[boss.truck].boss], id).toEqual([id, id]);
      for (const text of [boss.trait, boss.tip, ...Object.values(boss.says)]) {
        expect(text, id).toMatch(/^[A-ZÆØÅ].*[.!?]$/);
        expect(text.length, text).toBeLessThanOrEqual(82);
      }
      for (const item of [...(boss.moves?.lead ?? []), ...(boss.moves?.behind ?? [])]) {
        expect(typeof boss.warn === 'string' ? boss.warn : boss.warn[item], `${id} ${item}`).toMatch(/^Nå .*!$/);
      }
    }
  });

  test('hvert løp finnes, har mål med tekst, og ukjente løp gir null', () => {
    for (const chapter of CHAPTERS) for (const { id } of chapter.events) {
      const event = eventById(id);
      expect(event.chapter).toBe(chapter);
      expect(TYPE_NAMES[event.type]).toBeTruthy();
      expect(goalsFor(event, 0).map((g) => g.stars)).toEqual(event.type === 'boss' ? [1, 3] : [1, 2, 3]);
    }
    expect(goalsFor(COINS, 0).map((g) => g.text)).toEqual(['Kom i mål', 'Ta 15 mynter', 'Ta 30 mynter']);
    expect(goalsFor(COINS, 2)[2].text).toBe('Ta 60 mynter');
    expect(goalsFor(BOSS, 1)[1].text).toBe('Slå Kaptein Makrell');
    expect(eventById('tull')).toBeNull();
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

  test('i oppdragene kommer stjernene på grensene for nivået, og et tomt eller ødelagt tall gir én', () => {
    const field = { coins: 'score', wrecks: 'wrecks', style: 'style', time: 'time' };
    const types = new Set();
    for (const event of CHAPTERS.flatMap((c) => c.events).filter((e) => field[e.type])) {
      types.add(event.type);
      const key = field[event.type], better = event.type === 'time' ? -1 : 1;
      for (const lvl of [0, 1, 2]) {
        const [two, three] = event[event.type][lvl], stars = (v) => starsFor(event, lvl, done({ [key]: v }));
        expect([two - better, two, three - better, three, three + 5 * better].map(stars), `${event.id} ${lvl}`).toEqual([1, 2, 2, 3, 3]);
        expect([undefined, null, NaN, 'mange', 0].map(stars), event.id).toEqual([1, 1, 1, 1, 1]);
        if (lvl) expect(Math.sign(two - event[event.type][lvl - 1][0]), `${event.id} ${lvl}`).toBe(better);
      }
      expect(starsFor(event, 0, done({ [key]: event[event.type][0][1], finished: false }))).toBe(0);
      expect(planRace(event, { lvl: 1, record: { tries: 2 } })).toMatchObject({ ais: [], boss: null, softer: false });
    }
    expect([...types].sort()).toEqual(['coins', 'style', 'time', 'wrecks']);
  });

  test('målene i oppdragene er tekst et barn forstår', () => {
    const texts = (event) => goalsFor({ ...event, wrecks: [[3, 6]], style: [[200, 500]], time: [[108, 61]] }, 0).map((g) => g.text);
    expect(texts({ type: 'wrecks' })).toEqual(['Kom i mål', 'Knus 3 vrak', 'Knus 6 vrak']);
    expect(texts({ type: 'style' })).toEqual(['Kom i mål', 'Få 200 stilpoeng', 'Få 500 stilpoeng']);
    expect(texts({ type: 'time' })).toEqual(['Kom i mål', 'Slå tiden 1:48', 'Slå tiden 1:01']);
    // Tiden vises med tideler, så den som ser 1:01.0 har klart 1:01.
    const time = { type: 'time', time: [[108, 61]] };
    expect([61.05, 61.1].map((t) => starsFor(time, 0, done({ time: t })))).toEqual([3, 2]);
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

test.describe('Så nær', () => {
  // Kom i mål på plass `place`, `gap` meter bak hver av dem foran (vinneren først), etter `dist` meter.
  const lost = (place, dist, ...behind) => done({ place, dist, behind: [...behind, 0] });
  const again = (event, lvl, ...results) => results.reduce(({ profile }, r) => settle(profile, event, lvl, r), { profile: START });

  test('mot bossen: meterne er de ekte, og «Bare» sies bare når det var nær', () => {
    expect(nearMiss(BOSS, 0, lost(2, 3486, 14.3))).toEqual({ share: 0.9959, close: true, text: 'Bare 14 meter bak Kaptein Makrell', best: null, further: false });
    expect(nearMiss(BOSS, 0, lost(2, 3380, 120))).toMatchObject({ close: false, text: '120 meter bak Kaptein Makrell' });
    expect(nearMiss(BOSS, 0, lost(2, 2600, 900))).toMatchObject({ close: false, text: 'Du kom 74 % av veien' });
    expect(nearMiss(BOSS, 0, lost(2, 3499.9, 0.1)).text).toBe('Bare 1 meter bak Kaptein Makrell');
    expect(nearMiss(BOSS, 0, lost(2, -7, 3500))).toMatchObject({ share: 0, text: 'Du kom 0 % av veien' });
  });

  test('i et løp måles det mot plassen som gir den neste stjernen', () => {
    expect(nearMiss(RACE, 0, lost(4, 2400, 120, 30, 10))).toMatchObject({ close: true, text: 'Bare 30 meter bak nummer 2' });
    expect(nearMiss(RACE, 0, lost(2, 2500, 20))).toMatchObject({ close: true, text: 'Bare 20 meter bak nummer 1' });
  });

  test('i oppdragene er det tallet som mangler, også mot klokka', () => {
    expect(nearMiss(COINS, 0, done({ score: 14 }))).toMatchObject({ close: true, text: 'Bare 1 mynt fra to stjerner' });
    expect(nearMiss(COINS, 0, done({ score: 28 }))).toMatchObject({ close: true, text: 'Bare 2 mynter fra tre stjerner' });
    expect(nearMiss(COINS, 0, done({ score: 3 }))).toMatchObject({ share: 0.2, close: false, text: '12 mynter fra to stjerner' });
    expect(nearMiss(eventById('host-2'), 0, done({ wrecks: 5 }))).toMatchObject({ close: true, text: 'Bare 1 vrak fra tre stjerner' });
    const clock = eventById('strand-2'); // 1:48 og 1:31 på Lett
    expect(nearMiss(clock, 0, done({ time: 92.25 }))).toMatchObject({ close: true, text: 'Bare 1,2 sekunder fra tre stjerner' });
    expect(nearMiss(clock, 0, done({ time: 120 }))).toMatchObject({ share: 0.9, close: false, text: '12,0 sekunder fra to stjerner' });
    expect(nearMiss(clock, 0, done({ time: 100 }), { best: 95 }).best).toBeCloseTo(91 / 95);
  });

  test('med tre stjerner, eller når løpet ble avbrutt, er det ingenting å vise', () => {
    for (const [event, r] of [[BOSS, done()], [RACE, done()], [COINS, done({ score: 30 })], [BOSS, { ...lost(2, 3000, 14), finished: false }]]) expect(nearMiss(event, 0, r)).toBeNull();
  });

  test('det beste forsøket huskes, og et nytt som er bedre får vite det', () => {
    const first = again(BOSS, 0, lost(2, 3000, 500));
    expect(first.near).toMatchObject({ best: null, further: false });
    expect(first.profile.events['fjord-4']).toEqual({ stars: 1, tries: 1, top: 0.8571 });
    const worse = again(BOSS, 0, lost(2, 3000, 500), lost(2, 2000, 1500));
    expect(worse.near).toMatchObject({ share: 0.5714, best: 0.8571, further: false });
    expect(worse.profile.events['fjord-4'].top).toBe(0.8571);
    expect(again(BOSS, 0, lost(2, 3000, 500), lost(2, 3400, 100)).near).toMatchObject({ best: null, further: true });
    // Har man slått bossen før, var det beste forsøket helt framme.
    expect(again(BOSS, 0, lost(2, 3000, 500), done(), lost(2, 2000, 1500)).near).toMatchObject({ best: null, further: false });
    expect(again(COINS, 0, done({ score: 12 }), done({ score: 6 })).near).toMatchObject({ share: 0.4, best: 0.8 });
  });

  test('av to spillere er det den beste som teller, og ødelagt lagring tåles', () => {
    expect(nearMiss(BOSS, 0, teamResult([lost(3, 3000, 500), lost(2, 3490, 10)])).text).toBe('Bare 10 meter bak Kaptein Makrell');
    for (const top of ['langt', NaN, -1, null]) {
      const { near, profile } = settle({ earned: 0, events: { 'fjord-4': { stars: 1, tries: 1, top } } }, BOSS, 0, lost(2, 3000, 500));
      expect([near.best, near.further, profile.events['fjord-4'].top]).toEqual([null, false, 0.8571]);
    }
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
    expect(planRace(RACE, { lvl: 0 })).toMatchObject({ seed: 71, laps: 2, boss: null });
    expect(planRace(RACE, { lvl: 0 }).ais.map((a) => a.model)).toEqual([undefined, undefined, undefined]);
    expect(planRace(COINS, { lvl: 2, record: { stars: 1, tries: 3 } })).toEqual({ seed: 2079, laps: 2, ais: [], boss: null, softer: false });
    const guest = planRace(GUEST, { lvl: 0 });
    expect([guest.boss, guest.ais.length, guest.ais[0].model, guest.ais[0].boss, guest.ais[0].style]).toEqual([null, 3, truck, undefined, null]);
    const boss = planRace(BOSS, { lvl: 0 });
    expect(boss.boss).toBe('makrell');
    expect(boss.ais).toMatchObject([{ level: -0.8, model: truck, boss: true }]);
    for (const { level } of planRace(RACE, { lvl: 0, record: { tries: 5 } }).ais) expect(level).toBe(-1);
  });
});

test.describe('Kartet', () => {
  const bossOf = (i) => CHAPTERS[i].events[3].id;
  const beaten = (n, more = {}) => ({ earned: 0, events: { ...Object.fromEntries(CHAPTERS.slice(0, n).map((_, i) => [bossOf(i), { stars: 3, tries: 1 }])), ...more } });
  const open = (p) => worldMap(p).filter((w) => w.open).map((w) => w.id);
  const next = (p) => worldMap(p).filter((w) => w.next).map((w) => w.id);

  test('uten fremgang er bare Fjorden åpen, og den er neste mål', () => {
    for (const p of [START, {}, { events: null }, { events: 'tull' }, { events: { 'fjord-4': 'x' } }]) {
      expect([open(p), next(p)]).toEqual([['fjord'], ['fjord']]);
      expect(isOpen('host-1', p.events)).toBe(false);
    }
    expect(worldMap(START)[1]).toEqual({
      id: 'host', name: 'Høstskogen', biome: 'host', stars: 0, maxStars: 12, open: false, cleared: false, crown: false, next: false,
      boss: { name: 'Elgar', model: TRUCKS.findIndex((t) => t.id === 'geviret'), beaten: false },
    });
    expect(worldMap(START).map((w) => w.biome)).toEqual(['fjord', 'host', 'strand', 'orken', 'sno', 'by', 'vulkan', 'mane']);
    expect(chapterOpen('tull', START)).toBe(false);
  });

  test('neste sted åpnes når bossen er slått, eller etter tre forsøk', () => {
    let p = START;
    for (const tries of [1, 2, 3]) {
      p = settle(p, BOSS, 0, done({ place: 2 })).profile;
      expect(chapterOpen('host', p), `${tries}`).toBe(tries === 3);
      expect(isOpen('host-1', p.events)).toBe(tries === 3);
    }
    expect([worldMap(p)[0].cleared, open(p), next(p)]).toEqual([false, ['fjord', 'host'], ['host']]);
    expect(ownsTruck(p, BOSSES.makrell.truck)).toBe(false); // trucken må fortsatt vinnes
    p = settle(START, BOSS, 0, done()).profile;
    expect([worldMap(p)[0].cleared, open(p), next(p), isOpen('host-2', p.events)]).toEqual([true, ['fjord', 'host'], ['host'], false]);
  });

  test('et avbrutt løp mot bossen åpner ingenting', () => {
    let p = START;
    for (let i = 0; i < 5; i++) p = settle(p, BOSS, 0, done({ finished: false })).profile;
    expect(open(p)).toEqual(['fjord']);
  });

  test('neste mål er det siste åpne stedet, så bosser som gjenstår, og til slutt stjernene', () => {
    expect([1, 4, 7].map((n) => next(beaten(n))[0])).toEqual(['host', 'vinter', 'mane']);
    expect(next(beaten(8, { 'strand-4': { stars: 1, tries: 3 } }))).toEqual(['strand']);
    expect(next(beaten(8))).toEqual(['fjord']);
    const all = { events: Object.fromEntries(CHAPTERS.flatMap((c) => c.events).map((e) => [e.id, { stars: 3, tries: 1, crown: true }])) };
    expect(next(all)).toEqual([]);
    expect(worldMap(all).every((w) => w.open && w.cleared && w.crown && w.boss.beaten && w.stars === w.maxStars)).toBe(true);
    expect(worldMap(beaten(8)).some((w) => w.crown)).toBe(false);
  });

  test('en lagring fra utgaven med bare Fjorden virker: er Makrell slått, er Høstskogen åpen, og ingenting er borte', () => {
    const old = { earned: 643, owned: [], look: {}, seen: ['truck:makrellen', 'skin:bolger'], events: { 'fjord-1': { stars: 3, tries: 2, best: 66.3 }, 'fjord-2': { stars: 2, tries: 1 }, 'fjord-3': { stars: 2, tries: 3 }, 'fjord-4': { stars: 3, tries: 2, best: 89.4 } } };
    expect(worldMap(old)[0]).toMatchObject({ stars: 10, open: true, cleared: true });
    expect([open(old), next(old), isOpen('host-1', old.events), isOpen('host-2', old.events)]).toEqual([['fjord', 'host'], ['host'], true, false]);
    expect([unseenPrizes(old), balance(old)]).toEqual([[], 643]);
    const r = settle(old, eventById('host-1'), 0, done({ place: 2, score: 10 }));
    expect(r.profile).toMatchObject({ earned: 643 + 90, events: { ...old.events, 'host-1': { stars: 2, tries: 1 } } });
    expect(isOpen('host-2', r.profile.events)).toBe(true);
  });

  test('finalen kommer når alle åtte bossene er slått, i hvilken rekkefølge som helst, og bare én gang', () => {
    const won = (list) => ({ ...START, events: Object.fromEntries(list.map((c) => [c.events.at(-1).id, { stars: 3, tries: 1 }])) });
    for (const missing of CHAPTERS) expect(finaleDue(won(CHAPTERS.filter((c) => c !== missing))), missing.id).toBe(false);
    const all = won(CHAPTERS);
    expect(finaleDue(all)).toBe(true);
    expect(finaleDue({ ...all, seen: undefined })).toBe(true);
    const seen = seeFinale({ ...all, seen: ['truck:makrellen'] });
    expect([seen.seen, finaleDue(seen)]).toEqual([['truck:makrellen', 'finale'], false]);
    expect(unseenPrizes(seeFinale(all))).toHaveLength(8); // den er ikke en premie
  });

  test('bare oppdragene har tall å vise underveis', () => {
    for (const e of CHAPTERS.flatMap((c) => c.events)) {
      for (const lvl of [0, 1, 2]) expect(missionGoals(e, lvl), e.id).toEqual(['race', 'boss'].includes(e.type) ? null : e[e.type][lvl]);
    }
  });

  test('medspilleren får bare myntene der eget kart ikke er åpent ennå', () => {
    const team = teamResult([done({ score: 4, wrecks: 2, style: 100 }), done({ place: 2, score: 9, wrecks: 7, style: 50 })]);
    expect(team).toEqual({ finished: true, place: 1, score: 9, time: null, wrecks: 7, style: 100 });
    expect(settleMate(START, eventById('host-1'), 0, team, done({ score: 9 }))).toMatchObject({ stars: 0, points: 9 });
    expect(settleMate(beaten(1), eventById('host-1'), 0, team, done({ score: 9 }))).toMatchObject({ stars: 3, points: 129 });
  });
});

test.describe('Premier', () => {
  const MAKRELLEN = TRUCKS.findIndex((t) => t.id === 'makrellen');
  const stars = (...list) => ({ earned: 0, events: Object.fromEntries(list.map((n, i) => [`fjord-${i + 1}`, { stars: n, tries: 1 }])) });

  test('bossen gir trucken sin bare første gang', () => {
    let r = settle(START, BOSS, 0, done({ place: 2 }));
    expect([r.rewards, ownsTruck(r.profile, MAKRELLEN)]).toEqual([[], false]);
    r = settle(r.profile, BOSS, 0, done());
    expect([r.rewards, ownsTruck(r.profile, MAKRELLEN)]).toEqual([[{ kind: 'truck', id: 'makrellen' }], true]);
    expect(settle(r.profile, BOSS, 2, done()).rewards).toEqual([]);
  });

  test('ti stjerner i Fjorden gir Bølger, bare én gang', () => {
    let r = settle(stars(3, 3, 1), GUEST, 0, done({ place: 2 }));
    expect(r.rewards).toEqual([]); // åtte
    r = settle(stars(3, 3, 3), BOSS, 0, done({ place: 2 }));
    expect(r.rewards).toEqual([{ kind: 'skin', id: 'bolger' }]); // ti
    expect(settle(r.profile, BOSS, 0, done()).rewards).toEqual([{ kind: 'truck', id: 'makrellen' }]);
    expect(settle(stars(3, 3, 3), BOSS, 0, done()).rewards).toEqual([{ kind: 'truck', id: 'makrellen' }, { kind: 'skin', id: 'bolger' }]);
    expect(settle(stars(3, 3, 3), BOSS, 0, done({ finished: false })).rewards).toEqual([]);
  });

  test('hver boss gir trucken sin, og ti stjerner gir mønsteret til hvert kapittel', () => {
    let p = START;
    for (const { id, skin, events } of CHAPTERS) {
      const { truck, name } = BOSSES[events[3].boss], prizes = [{ kind: 'truck', id: TRUCKS[truck].id }, { kind: 'skin', id: skin }];
      expect(shop(p).truck[truck]).toMatchObject({ state: 'locked', hint: `Slå ${name}` });
      expect(shop(p).skin.find((x) => x.id === skin)).toMatchObject({ state: 'locked', hint: `Ta 10 stjerner i ${eventById(`${id}-1`).chapter.name}` });
      p = { ...p, events: { ...p.events, ...Object.fromEntries(events.slice(0, 3).map((e) => [e.id, { stars: 3, tries: 1 }])) } };
      const r = settle(p, eventById(`${id}-4`), 0, done());
      expect(r.rewards, id).toEqual(prizes);
      p = r.profile;
      expect(unseenPrizes(p).slice(-1)).toEqual([prizes[1]]);
    }
    expect(unlockedTrucks([p])).toEqual(TRUCKS.map((_, i) => i));
    expect(unseenPrizes(p)).toHaveLength(16);
  });

  test('premiene kan tas på med det samme', () => {
    const r = settle(stars(3, 3, 3), BOSS, 0, done());
    expect(r.rewards.reduce((p, { kind, id }) => wear(p, kind, id), r.profile).look).toEqual({ truck: 'makrellen', skin: 'bolger' });
  });

  test('de ti frie truckene kan alltid velges, og de vunne når én på enheten har vunnet dem', () => {
    const free = Array.from({ length: FREE_TRUCKS }, (_, i) => i), winner = settle(START, BOSS, 0, done()).profile;
    for (const i of free) expect(ownsTruck(START, i)).toBe(true);
    expect([ownsTruck(START, 99), ownsTruck(START, null)]).toEqual([false, false]);
    expect(unlockedTrucks([])).toEqual(free);
    expect(unlockedTrucks([START, stars(3, 3, 3, 1)])).toEqual(free);
    expect(unlockedTrucks([START, winner])).toEqual([...free, MAKRELLEN]);
  });
});

test.describe('Medspiller', () => {
  const mine = done({ place: 3, score: 20, time: null }), friend = done({ place: 1, score: 50, time: 71 });

  test('laget får det beste av de to, og tiden bare når en av dem vant', () => {
    expect(teamResult([mine, friend])).toEqual({ finished: true, place: 1, score: 50, time: 71 });
    expect(teamResult([friend, mine])).toEqual({ finished: true, place: 1, score: 50, time: 71 });
    expect(teamResult([mine, done({ place: 2, score: 5, time: 80 })])).toEqual({ finished: true, place: 2, score: 20, time: null });
  });

  test('begge får stjernene, bossen og premiene, men hver sine mynter', () => {
    const team = teamResult([mine, friend]), ready = { earned: 5, events: { 'fjord-3': { stars: 1, tries: 1 } } };
    const a = settle(ready, BOSS, 0, team, mine), b = settleMate(ready, BOSS, 0, team, friend);
    for (const r of [a, b]) {
      expect(r).toMatchObject({ stars: 3, firstWin: true, cleared: true, rewards: [{ kind: 'truck', id: 'makrellen' }] });
      expect(r.profile.events['fjord-4']).toEqual({ stars: 3, tries: 1, best: 71 });
    }
    expect([a.points, b.points]).toEqual([20 + 120 + 100, 50 + 120 + 100]);
    expect(a.profile.earned).toBe(5 + 240);
  });

  test('er løpet ikke åpent for medspilleren, får figuren bare myntene', () => {
    const r = settleMate({ ...START, earned: 7 }, BOSS, 0, teamResult([mine, friend]), friend);
    expect(r).toEqual({
      profile: { earned: 57, events: {} }, stars: 0, before: 0, points: 50, parts: [{ label: 'Mynter', n: 50 }], cleared: false, firstWin: false, bestTime: false, rewards: [],
    });
    expect(settleMate(START, BOSS, 0, { ...mine, finished: false }, friend)).toMatchObject({ points: 0, profile: START }); // avbrutt
  });

  test('motstanderne er litt sterkere når to er med, også når de tar det roligere', () => {
    const levels = (event, args) => planRace(event, { lvl: 1, mate: true, ...args }).ais.map((a) => Math.round(a.level * 10) / 10);
    expect(levels(RACE)).toEqual([0.2, 0.1, 0]);
    expect(levels(BOSS, { record: { stars: 1, tries: 2 } })).toEqual([-0.4]);
    expect(planRace(BOSS, { lvl: 1, mate: true }).softer).toBe(false);
    expect(planRace(BOSS, { lvl: 1, record: { stars: 1, tries: 2 }, mate: true }).softer).toBe(true);
  });
});

test.describe('Garasjen', () => {
  const rich = { earned: 1000, events: {}, owned: [], look: {} };
  const find = (p, kind, id) => shop(p)[kind].find((x) => x.id === id);

  test('alt i garasjen har navn, tilstand, og pris eller krav', () => {
    const all = shop({ ...START, owned: [], look: {} });
    expect(Object.keys(all)).toEqual(['truck', 'color', 'skin', 'flame']);
    expect(all.truck).toHaveLength(TRUCKS.length);
    for (const kind of ['color', 'skin', 'flame']) {
      expect(all[kind][0]).toEqual({ id: null, name: 'Vanlig', state: 'on' });
      expect(all[kind].filter((x) => x.price).every((x) => x.price === PRICES[kind] && x.state === 'poor')).toBe(true);
    }
    expect(all.color.filter((x) => x.state === 'owned').map((x) => x.id)).toEqual(['rod', 'bla', 'gronn', 'gul', 'lilla']);
    expect(all.color.filter((x) => x.price)).toHaveLength(8);
    expect(all.flame.filter((x) => x.price)).toHaveLength(5);
    expect(all.skin.find((x) => x.id === 'bolger')).toEqual({ id: 'bolger', name: 'Bølger', state: 'locked', hint: 'Ta 10 stjerner i Fjorden' });
    expect(all.truck[FREE_TRUCKS]).toEqual({ id: 'makrellen', name: 'Makrellen', state: 'locked', hint: 'Slå Kaptein Makrell' });
    expect(all.truck.filter((x) => x.state === 'owned')).toHaveLength(FREE_TRUCKS);
  });

  test('et kjøp trekkes én gang, og kan så tas på og av', () => {
    expect(find(rich, 'color', 'rosa')).toMatchObject({ state: 'buy', price: 300 });
    const bought = buy(rich, 'color', 'rosa');
    expect([rich.owned, bought.owned, bought.earned, balance(bought)]).toEqual([[], ['farge:rosa'], 1000, 700]);
    expect(find(bought, 'color', 'rosa')).toEqual({ id: 'rosa', name: 'Rosa', state: 'owned' });
    expect(buy(bought, 'color', 'rosa')).toBeNull();
    const on = wear(bought, 'color', 'rosa');
    expect([find(on, 'color', 'rosa').state, find(on, 'color', null).state, balance(on)]).toEqual(['on', 'owned', 700]);
    expect(find(wear(on, 'color', null), 'color', null).state).toBe('on');
    // Den samme id-en finnes både som farge og flamme.
    expect(find(bought, 'flame', 'rosa').state).toBe('buy');
  });

  test('uten nok poeng, eller når den må vinnes, går det ikke å kjøpe', () => {
    expect(buy({ ...rich, earned: 299 }, 'color', 'rosa')).toBeNull();
    expect(buy({ ...rich, earned: 300 }, 'color', 'rosa')).toBeTruthy();
    for (const [kind, id] of [['skin', 'bolger'], ['truck', 'makrellen'], ['truck', 'glod'], ['color', 'rod'], ['color', null], ['color', 'tull'], ['tull', 'rosa']]) expect(buy(rich, kind, id), `${kind} ${id}`).toBeNull();
  });

  test('det man ikke har, kan ikke tas på', () => {
    for (const [kind, id] of [['color', 'rosa'], ['skin', 'bolger'], ['truck', 'makrellen'], ['truck', null], ['flame', 'tull'], ['tull', null]]) expect(wear(rich, kind, id), `${kind} ${id}`).toBeNull();
    expect(wear({ ...rich, look: { truck: 'troll', skin: null } }, 'color', 'gul').look).toEqual({ truck: 'troll', skin: null, color: 'gul' });
    expect(find(wear(rich, 'truck', 'troll'), 'truck', 'troll').state).toBe('on');
  });

  test('ødelagt lagring og ukjente kjøp tåles, og saldoen blir aldri negativ', () => {
    for (const p of [{}, { earned: 'x', owned: 'alt', look: 3, events: 'x' }, { owned: [null, 4, {}], look: null }]) {
      expect(balance(p)).toBe(0);
      expect(shop(p).color[0].state).toBe('on');
    }
    expect(shop({ ...rich, look: { color: 'rosa' } }).color[0].state).toBe('on'); // på, men ikke kjøpt
    expect(balance({ earned: 1000, owned: ['farge:rosa', 'farge:rosa', 'farge:fra-en-nyere-utgave', 'annet'] })).toBe(400);
    expect(balance({ earned: 100, owned: ['monster:lyn'] })).toBe(0);
  });
});

test.describe('Kjørehjelpen', () => {
  const IDLE = Object.freeze({ throttle: 0, steer: 0, brake: 0, jump: false });
  function alone(help, seed = 1903) {
    const game = new Game(mulberry(1), 1), assist = createAssist(1, 0, help);
    game.start(1, seed, { laps: 1 });
    game.boxes = [];
    const step = (input = IDLE) => { const out = assist.input(game, input); game.step([out]); game.events.length = 0; return out; };
    const go = () => { while (game.state !== 'racing') step(); return game.trucks[0]; };
    return { game, step, go };
  }

  test('av gir spillerens egen input, og nedtellingen er alltid spillerens', () => {
    const off = alone(0), player = { ...IDLE, throttle: 1, steer: 0.3 };
    off.go();
    expect(off.step(player)).toBe(player);
    for (const help of [1, 2]) expect(alone(help).step(IDLE)).toBe(IDLE); // ingen rakettstart av seg selv
  });

  test('en helt passiv spiller kommer til mål på alle løpene i Fjorden', () => {
    for (const { id, seed } of CHAPTERS[0].events) for (const help of [1, 2]) {
      const { game, step } = alone(help, seed);
      while (game.state !== 'finished' && game.time < 120) step();
      expect(game.state, `${id}, hjelp ${help}`).toBe('finished');
    }
  });

  test('gassen går av seg selv, og bremsen og hoppet er spillerens', () => {
    const { game, step, go } = alone(1), t = go();
    while (game.time < 3) expect(step().throttle).toBe(1);
    expect(t.speed).toBeGreaterThan(20);
    expect(step({ ...IDLE, jump: true }).jump).toBe(true);
    expect(t.jumped).toBe(true);
    while (t.air) step();
    const before = t.speed;
    for (let i = 0; i < 30; i++) expect(step({ ...IDLE, brake: 1 }).brake).toBe(1);
    expect(t.speed).toBeLessThan(before / 2);
  });

  test('midt på veien svinger bilen dit spilleren styrer, også med mye hjelp', () => {
    for (const help of [1, 2]) for (const dir of [1, -1]) {
      const { game, step, go } = alone(help), t = go();
      while (game.time < 4 || Math.abs(t.lat) > 2) step();
      const { theta } = t;
      let least = 1;
      for (let i = 0; i < 20; i++) least = Math.min(least, step({ ...IDLE, steer: dir }).steer * dir);
      expect(least, `hjelp ${help}, retning ${dir}`).toBeGreaterThan(help === 1 ? 0.6 : 0.3);
      expect((t.theta - theta) * dir, `hjelp ${help}, retning ${dir}`).toBeGreaterThan(0.1);
    }
  });

  test('med mye hjelp holder bilen seg på veien selv om spilleren styrer rett mot kanten', () => {
    const { game, step, go } = alone(2), t = go();
    let out = 0;
    while (game.time < 15) { step({ ...IDLE, steer: 1 }); out = Math.max(out, t.offTime); }
    expect(out).toBeLessThan(1);
    expect(t.dist).toBeGreaterThan(200); // rattet holdt helt over koster fart, særlig i bakkene
  });

  test('står bilen feil vei eller fast, kommer den i gang igjen av seg selv', () => {
    for (const help of [1, 2]) for (const [turn, lat] of [[Math.PI, 0], [Math.PI / 2, 12], [-Math.PI / 2, -12]]) {
      const { game, step, go } = alone(help), t = go();
      t.place(game.track, 300, lat, 300);
      t.theta += turn;
      while (t.dist < 400 && game.time < 30) step();
      expect(t.dist, `hjelp ${help}, ${turn}, ${lat}`).toBeGreaterThanOrEqual(400);
    }
    // En sperre midt i veien rett foran fronten.
    const { game, step, go } = alone(1), t = go();
    t.place(game.track, 300, 0, 300);
    game.barricades.push({ s: 305, lat: 0, halfWidth: 11, life: 14 });
    let reversed = false;
    while (t.dist < 400 && game.time < 40) reversed = step().brake > 0 || reversed;
    expect([reversed, t.dist >= 400]).toEqual([true, true]);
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

  test('har bossen flere evner, sier varselet hvilken, og er den ikke lenger aktuell, kommer et nytt', () => {
    const log = [], warn = { oil: 'Olje!', mine: 'Mine!', turbo: 'Turbo!', shield: 'Skjold!' };
    const boss = createBoss({ moves: { every: 10, first: 5, lead: ['oil', 'mine', 'turbo'], behind: ['shield', 'shield', 'turbo'] }, warn }, 1);
    const game = { state: 'racing', time: 0, trucks: [{ id: 0 }, { id: 1 }], leader: 1, place: (t) => (t.id === game.leader ? 1 : 2), emit: (e) => log.push(e.text), giveItem: (t, item) => log.push(item) };
    const run = (to) => { while (game.time < to) { boss.step(game); game.time += DT; } return log.splice(0); };
    expect(run(16)).toEqual(['Olje!', 'oil', 'Mine!', 'mine']);
    expect(run(24.5)).toEqual(['Turbo!']);
    game.leader = 0; // har turbo også der
    expect(run(26)).toEqual(['turbo']);
    expect(run(34.5)).toEqual(['Skjold!']);
    game.leader = 1;
    expect(run(37)).toEqual([]); // skjoldet brukes bare når han ligger bak
    expect(run(41)).toEqual(['Olje!', 'oil']);
  });

  test('en boss uten evne har bare kjørestilen', () => {
    const emitted = [], game = { state: 'racing', time: 50, trucks: [{ id: 0 }, { id: 1 }], place: () => 1, emit: (e) => emitted.push(e) };
    createBoss(BOSSES.elgar, 1).step(game);
    expect(emitted).toEqual([]);
  });

  // Sperren dekker asfalten, så det må alltid være åpent gress å kjøre rundt i, uten rekkverk, vann eller stup.
  test('sperrene til Betong-Berit og Kaptein Komet kan alltid passeres på begge sider', () => {
    for (const id of ['by-4', 'mane-4']) {
      const game = new Game(mulberry(1), 2);
      game.start(2, eventById(id).seed);
      const { track } = game, height = (s, lat) => { const p = posAt(track, s, lat); return groundHeight(p.x, p.z); };
      let gap = Infinity, dry = Infinity, step = 0; // smaleste åpning, minste høyde over vannet og største høydeforskjell
      for (let s = 0; s < track.length; s += 4) {
        game.barricades = [];
        Object.assign(game.trucks[0], { s, dist: 500 });
        game.giveItem(game.trucks[1], 'barricade');
        const [bar] = game.barricades, blocked = bar.halfWidth + 1.4; // så langt ut stopper den (updateBarricades)
        for (const side of [-1, 1]) for (let d = -10; d <= 10; d += SPACING) {
          const i = (Math.round((bar.s + d) / SPACING) + track.count) % track.count, kind = fenceAt(track, i, side);
          if (kind) gap = Math.min(gap, fenceLat(track, i, kind) - blocked);
          const h = height(bar.s + d, side * (blocked + 1.5));
          dry = Math.min(dry, h - terrainLevels().water);
          step = Math.max(step, Math.abs(h - height(bar.s, 0)));
        }
      }
      expect(gap, id).toBeGreaterThan(3);
      expect(dry, id).toBeGreaterThan(0.6);
      expect(step, id).toBeLessThan(6);
    }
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
  const profile = (over = {}) => ({ id: 'k3f9', figure: 'rev', lvl: 1, help: 1, earned: 100, tracks: TRACKS, events: { 'fjord-1': { stars: 2, tries: 2, best: 80 } }, owned: [], look: { truck: 'troll' }, ...over });
  const stored = (over, rest = {}) => JSON.stringify({ v: 1, active: 'k3f9', profiles: [profile(over)], ...rest });
  const won = (p, id, result) => settle(p, eventById(id), 0, done(result)).profile;

  test('tom lagring gir en ny figur på Lett, og ingenting skrives før det er noe å lagre', () => {
    const storage = memory(), p = createProgress(storage);
    expect(p.profile).toMatchObject({ figure: null, lvl: 0, help: 0, earned: 0, events: {}, owned: [] });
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
    const p = createProgress(memory({ [KEY]: stored({ figure: 'troll', lvl: 9, help: 'ja', earned: 'mye', owned: 'alt', look: 3, events: { 'fjord-1': 'x', 'fjord-2': { stars: 2, tries: 1.5, best: -4 } } }) }));
    expect(p.profile).toMatchObject({ figure: null, lvl: 2, help: 0, earned: 0, owned: [], look: { truck: null } });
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
    b.save({ ...won(b.profile, 'fjord-2', { score: 40, time: 60 }), lvl: 2, owned: ['farge:rosa'] });
    expect(b.profile).toMatchObject({ lvl: 2, earned: 260, owned: ['farge:rosa'], events: { 'fjord-1': { stars: 3, tries: 3, best: 70 }, 'fjord-2': { stars: 3, tries: 1, best: 60 } } });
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

  // Slik ser lagringen ut på en enhet der bygg 2 (kampanjens første utgave) er brukt: én figur uten tegning.
  const BUILD2 = '{"v":1,"active":"1q9x2k7","profiles":[{"id":"1q9x2k7","figure":null,"lvl":1,"help":0,"earned":643,"spent":0,"events":{"fjord-1":{"stars":3,"tries":2,"best":66.31666666666575},"fjord-2":{"stars":2,"tries":1},"fjord-3":{"stars":2,"tries":3},"fjord-4":{"stars":3,"tries":2,"best":89.4499999999961}},"owned":[],"look":{"truck":"glefs","color":null,"skin":null,"flame":null}}]}';
  // Det som er igjen av den: banene er nye, så de gamle tidene er borte.
  const EVENTS2 = { 'fjord-1': { stars: 3, tries: 2 }, 'fjord-2': { stars: 2, tries: 1 }, 'fjord-3': { stars: 2, tries: 3 }, 'fjord-4': { stars: 3, tries: 2 } };

  test('tider og avstander fra eldre baner tas bort, og stjernene blir', () => {
    const events = { 'fjord-1': { stars: 2, tries: 4, best: 61.2, top: 0.8 } }, old = memory({ [KEY]: stored({ events, tracks: TRACKS - 1 }) });
    expect(createProgress(memory({ [KEY]: stored({ events }) })).profile.events).toEqual(events);
    const p = createProgress(old);
    expect(p.profile).toMatchObject({ tracks: TRACKS, earned: 100 });
    expect(p.profile.events).toEqual({ 'fjord-1': { stars: 2, tries: 4 } });
    p.save(won(p.profile, 'fjord-1', { time: 75 })); // tregere enn den gamle tiden, men den beste på den nye banen
    expect(createProgress(old).profile.events['fjord-1']).toMatchObject({ stars: 3, best: 75 });
  });

  test('fremgangen fra bygg 2 får tegningen barnet velger, og ingenting går tapt', () => {
    const storage = memory({ [KEY]: BUILD2 }), copies = [], p = createProgress(storage, { onSave: (text) => copies.push(text) });
    expect(p.profiles).toHaveLength(1);
    expect(p.profile).toMatchObject({ id: '1q9x2k7', figure: null, lvl: 1, earned: 643, events: EVENTS2, look: { truck: 'glefs' } });
    expect(copies).toHaveLength(1); // kopien finnes ikke ennå, og lages med en gang
    expect(ownsTruck(p.profile, BOSSES.makrell.truck)).toBe(true); // han er slått, så trucken følger med
    expect(shop(p.profile).skin.find((x) => x.id === 'bolger').state).toBe('owned'); // ti stjerner
    p.create('gaupe');
    expect(p.profiles).toHaveLength(1);
    expect(storage.now).toMatchObject({ active: '1q9x2k7', profiles: [{ id: '1q9x2k7', figure: 'gaupe', lvl: 1, earned: 643, events: EVENTS2, look: { truck: 'glefs' } }] });
    p.create('rev'); // nestemann begynner på nytt
    expect(p.profile).toMatchObject({ figure: 'rev', lvl: 0, earned: 0, events: {} });
    expect(createProgress(storage).profiles.map((q) => [q.figure, q.earned])).toEqual([['gaupe', 643], ['rev', 0]]);
    expect(copies.at(-1)).toBe(storage.data.get(KEY));
  });

  test('premiene fra bygg 2 er vunnet, men ikke sett, og det som er sett i én fane eller kopi er sett overalt', () => {
    const storage = memory({ [KEY]: BUILD2 }), a = createProgress(storage), b = createProgress(storage);
    const [truck, skin] = [{ kind: 'truck', id: 'makrellen' }, { kind: 'skin', id: 'bolger' }];
    expect(unseenPrizes(a.profile)).toEqual([truck, skin]);
    a.save(seePrize(a.profile, truck));
    expect(unseenPrizes(a.profile)).toEqual([skin]);
    b.save(seePrize(b.profile, skin));
    expect(unseenPrizes(b.profile)).toEqual([]);
    a.refresh();
    expect(unseenPrizes(a.profile)).toEqual([]);
    // En eldre kopi av lagringen viser dem ikke på nytt, og en tom localStorage henter dem fra kopien.
    expect(unseenPrizes(createProgress(storage, { backup: BUILD2 }).profile)).toEqual([]);
    expect(unseenPrizes(createProgress(memory(), { backup: storage.data.get(KEY) }).profile)).toEqual([]);
    // Ødelagt felt: de vises igjen, men ingenting stopper.
    expect(unseenPrizes(createProgress(memory({ [KEY]: stored({ events: EVENTS2, seen: 'alt' }) })).profile)).toEqual([truck, skin]);
    expect(unseenPrizes(START)).toEqual([]);
  });

  test('når fremgangen hentes, gjelder valgene som sist ble gjort, også i en annen fane', () => {
    const storage = memory(), a = createProgress(storage), b = createProgress(storage);
    a.create('rev');
    a.save({ ...a.profile, lvl: 2, help: 1 });
    b.refresh();
    expect(b.profile).toMatchObject({ figure: 'rev', lvl: 2, help: 1 });
    b.save({ ...b.profile, lvl: 0 });
    a.refresh();
    expect(a.profile).toMatchObject({ figure: 'rev', lvl: 0, help: 1 });
    // Valg som ikke lot seg lagre, blir stående.
    storage.full = true;
    a.save({ ...a.profile, lvl: 1 });
    a.refresh();
    expect(a.profile.lvl).toBe(1);
  });

  test('en fane med gammel utgave av figuren tar ikke bort tegningen', () => {
    const storage = memory({ [KEY]: BUILD2 }), a = createProgress(storage), b = createProgress(storage);
    a.create('elg');
    b.save(won(b.profile, 'fjord-1'));
    expect([b.profile.figure, storage.now.profiles.length, storage.now.profiles[0].earned]).toEqual(['elg', 1, 643]);
    b.create('sel');
    expect(storage.now.profiles.map((q) => q.figure)).toEqual(['elg', 'sel']);
  });

  test('to figurer blander ikke fremgangen, og man kan bytte mellom dem', () => {
    const storage = memory(), p = createProgress(storage);
    p.create('rev');
    p.save(won(p.profile, 'fjord-1'));
    const rev = p.profile.id;
    p.create('ugle');
    p.save({ ...won(p.profile, 'fjord-1', { place: 4, score: 3 }), lvl: 2 });
    expect(p.profiles.map((q) => [q.figure, q.earned, q.events['fjord-1'].stars, q.lvl])).toEqual([['rev', 120, 3, 0], ['ugle', 43, 1, 2]]);
    p.select(rev);
    expect([p.profile.figure, storage.now.active, createProgress(storage).profile.figure]).toEqual(['rev', rev, 'rev']);
    p.select('tull');
    p.create('tull');
    expect([p.profile.figure, p.profiles.length]).toEqual(['rev', 2]);
    for (const { id } of FIGURES) p.create(id); // finnes figuren, byttes det bare til den
    expect(p.profiles.map((q) => q.figure).sort()).toEqual(FIGURES.map((f) => f.id).sort());
  });

  test('medspilleren oppdateres med det som er lagret nå, og den aktive røres ikke', () => {
    const storage = memory({ [KEY]: JSON.stringify({ v: 1, active: 'k3f9', profiles: [profile(), profile({ id: 'b', figure: 'elg', earned: 7, events: {} })] }) });
    const a = createProgress(storage), b = createProgress(storage);
    b.select('b');
    b.save(won({ ...b.profile, lvl: 2 }, 'fjord-1'));
    a.update('b', (p) => won(p, 'fjord-2', { score: 9 }));
    expect(storage.now).toMatchObject({ active: 'k3f9', profiles: [{ id: 'k3f9', earned: 100 }, { id: 'b', lvl: 2, earned: 7 + 120 + 49, events: { 'fjord-1': { stars: 3 }, 'fjord-2': { stars: 1 } } }] });
    expect(a.profile.id).toBe('k3f9');
    a.update('tull', () => { throw new Error('finnes ikke'); });
  });

  test('to kjøp i hver sin fane blir begge med, og saldoen er den samme i begge', () => {
    const storage = memory({ [KEY]: stored({ earned: 700 }) }), a = createProgress(storage), b = createProgress(storage);
    a.save(buy(a.profile, 'color', 'rosa'));
    b.save(buy(b.profile, 'flame', 'bla'));
    a.refresh();
    expect([a.profile.owned, balance(a.profile), balance(b.profile)]).toEqual([['farge:rosa', 'flamme:bla'], 150, 150]);
  });

  test('er localStorage tømt, kommer alt tilbake fra kopien', () => {
    const storage = memory(), copies = [], onSave = (text) => copies.push(text), p = createProgress(storage, { backup: BUILD2, onSave });
    expect(p.profile).toMatchObject({ id: '1q9x2k7', earned: 643, events: EVENTS2 });
    const old = JSON.parse(BUILD2);
    expect(storage.now).toEqual({ ...old, profiles: [{ ...old.profiles[0], events: EVENTS2, tracks: TRACKS, seen: [] }] });
    copies.length = 0;
    p.save(won(p.profile, 'fjord-2', { score: 30 }));
    expect(copies).toEqual([storage.data.get(KEY)]);
    // Neste gang er de like, og da skrives ingenting.
    createProgress(storage, { backup: copies[0], onSave });
    expect(copies).toHaveLength(1);
  });

  test('kopien og lagringen slås sammen figur for figur', () => {
    const rich = profile({ earned: 300, lvl: 0, owned: ['farge:rosa'], events: { 'fjord-1': { stars: 1, tries: 5 }, 'fjord-2': { stars: 3, tries: 1 } } });
    const backup = JSON.stringify({ v: 1, active: 'b', profiles: [rich, profile({ id: 'b', figure: 'sel', earned: 50 })] });
    const storage = memory({ [KEY]: stored({ lvl: 2 }) }), copies = [], p = createProgress(storage, { backup, onSave: (text) => copies.push(text) });
    expect(p.profile).toMatchObject({ id: 'k3f9', lvl: 2, earned: 300, owned: ['farge:rosa'], events: { 'fjord-1': { stars: 2, tries: 5, best: 80 }, 'fjord-2': { stars: 3 } } });
    expect(p.profiles.map((q) => q.figure)).toEqual(['rev', 'sel']);
    expect(copies).toEqual([storage.data.get(KEY)]);
  });

  test('en ødelagt kopi overses, en nyere kopi stopper, og en kopi som kaster stopper ikke spillet', () => {
    for (const backup of ['{"v":1,', '', '7', '{"v":1,"profiles":[]}']) {
      const copies = [], p = createProgress(memory({ [KEY]: stored() }), { backup, onSave: (text) => copies.push(text) });
      expect(p.profile.earned, backup).toBe(100);
      expect(JSON.parse(copies[0]).profiles[0].earned).toBe(100);
    }
    const storage = memory({ [KEY]: stored() }), copies = [], p = createProgress(storage, { backup: '{"v":2}', onSave: (text) => copies.push(text) });
    p.save(won(p.profile, 'fjord-1'));
    p.create('elg');
    p.refresh();
    expect([p.newer, copies, storage.data.get(KEY)]).toEqual([true, [], stored()]);
    const q = createProgress(memory(), { onSave() { throw new Error('ingen bro'); } });
    q.create('rev');
    expect([q.saved, q.profile.figure]).toEqual([true, 'rev']);
  });

  test('er localStorage blokkert, varer alle figurene til siden lukkes, og kopien får dem', () => {
    const copies = [], p = createProgress(null, { onSave: (text) => copies.push(text) });
    p.create('rev');
    p.save(won(p.profile, 'fjord-1'));
    p.create('ugle');
    p.select(p.profiles[0].id);
    expect([p.saved, p.profile.earned, p.profiles.map((q) => q.figure)]).toEqual([false, 120, ['rev', 'ugle']]);
    expect(createProgress(null, { backup: copies.at(-1) }).profile).toEqual(p.profile);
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
