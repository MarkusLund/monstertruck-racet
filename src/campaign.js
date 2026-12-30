// Kampanjen for én spiller: hvilken skjerm som er åpen, hva den viser, og hva som skjer før og etter et løp. Reglene står i
// sim/campaign.js, lagringen i progress.js og visningen i campaignscreen.js, og verten kjører løpet (startPlan i host.js).
import { biomeForSeed } from './sim/biomes.js';
import { BOSSES, CHAPTERS, TYPE_NAMES, cleanRecord, eventById, goalsFor, isCleared, isOpen, planRace, settle } from './sim/campaign.js';
import { mulberry } from './sim/game.js';
import { nextTruck } from './sim/setup.js';
import { pickStyle } from './sim/track.js';
import { trackName } from './sim/tracknames.js';
import { TRUCKS } from './sim/trucks.js';
import { CampaignScreen } from './campaignscreen.js';
import { createProgress } from './progress.js';
import { fmtTime } from './stats.js';
import { $ } from './util.js';

const RESULT_AFTER = 1.2; // sekunder med vanlig målgang før resultatet
const HANDS_OFF = 0.4; // og så lenge etterpå teller ingen trykk, for spilleren kan fortsatt styre, hoppe eller gi gass
const [chapter] = CHAPTERS;

const nameOf = ({ boss, seed }) => (boss ? BOSSES[boss].name : trackName(seed, biomeForSeed(seed), pickStyle(mulberry(seed))));

// Det spilleren får se under nedtellingen: mottrekket mot bossen, ellers hva som gir stjerner («Ta 15 mynter for to stjerner, 30 mynter for tre»).
function introFor(event, lvl) {
  if (event.boss) return BOSSES[event.boss].tip;
  const [, two, three] = goalsFor(event, lvl);
  return `${two.text} for to stjerner, ${three.text.replace(/^\S+ /, '')} for tre`;
}

function titleFor(event, { stars, before, bestTime }) {
  if (event.boss) return stars === 3 ? `Du slo ${BOSSES[event.boss].name}!` : 'Bra kjørt!';
  if (bestTime && stars <= before) return 'Ny beste tid!';
  return ['', 'I mål!', 'To stjerner!', 'Tre stjerner!'][stars];
}

export function createCampaign(ctx, host) {
  const { platform, game } = ctx;
  let progress = null; // leses første gang kampanjen åpnes
  // Hvor vi er: { screen: 'chapter' }, eller { screen: 'event' | 'race' | 'finish' | 'result', id, settled } (null = lukket).
  // 'race' er selve løpet og 'finish' er målgangen, og da er skjermen skjult.
  let at = null;

  const recordOf = (id) => cleanRecord(progress.profile.events[id]);
  const plan = (event) => planRace(event, { lvl: progress.profile.lvl, record: recordOf(event.id) });
  // Trucken i kampanjen, eller den spilleren har i oppsettet til en er valgt.
  function truck() {
    const own = TRUCKS.findIndex((t) => t.id === progress.profile.look.truck);
    return own < 0 ? host.soloTruck() : own;
  }

  // Løpet vi anbefaler nå: det første som ikke er kjørt, så det siste som ikke er klart (bossen), så det første som mangler stjerner.
  function recommended() {
    const list = chapter.events.map((e) => ({ e, record: recordOf(e.id) }));
    return (list.find(({ record }) => !record.tries && !record.stars) ?? list.findLast(({ e, record }) => !isCleared(e, record))
      ?? list.find(({ record }) => record.stars < 3))?.e ?? null;
  }

  const views = {
    chapter() {
      const { profile } = progress, next = recommended();
      const cards = chapter.events.map((e) => ({
        id: e.id, type: e.type, typeName: TYPE_NAMES[e.type], name: nameOf(e), seed: e.seed, laps: e.laps, stars: recordOf(e.id).stars, maxStars: 3,
        open: isOpen(e.id, profile.events), next: e === next, ...(e.boss && { truck: BOSSES[e.boss].truck }),
      }));
      return {
        screen: 'chapter', name: chapter.name, points: profile.earned, stars: cards.reduce((sum, c) => sum + c.stars, 0), maxStars: cards.length * 3,
        note: progress.saved ? null : 'Fremgangen blir ikke lagret her', cards,
      };
    },
    event() {
      const event = eventById(at.id), { lvl } = progress.profile, { stars, best } = recordOf(at.id), model = truck(), boss = BOSSES[event.boss];
      return {
        screen: 'event', id: event.id, type: event.type, typeName: TYPE_NAMES[event.type], name: nameOf(event), seed: event.seed, laps: event.laps,
        goals: goalsFor(event, lvl).map((g) => ({ ...g, done: g.stars <= stars })), stars, best: best ? fmtTime(best) : null, lvl, softer: plan(event).softer,
        truck: { model, name: TRUCKS[model].name }, boss: boss ? { name: boss.name, truck: boss.truck, intro: boss.says.intro, trait: boss.trait, tip: boss.tip } : null,
      };
    },
    result() {
      const event = eventById(at.id), { settled } = at, { stars, before, points, parts } = settled, boss = BOSSES[event.boss], beaten = stars === 3;
      return {
        screen: 'result', id: event.id, type: event.type, title: titleFor(event, settled), stars, before, points, parts, total: progress.profile.earned,
        goals: goalsFor(event, progress.profile.lvl).map((g) => ({ ...g, done: g.stars <= stars })), softer: plan(event).softer,
        main: boss && !beaten ? 'retry' : 'next', next: !!nextEvent(), boss: boss ? { name: boss.name, truck: boss.truck, says: beaten ? boss.says.lost : boss.says.won, beaten } : null,
      };
    },
  };
  const nextEvent = () => chapter.events[chapter.events.findIndex((e) => e.id === at.id) + 1];

  function render() {
    const view = at && views[at.screen];
    if (!view) { screen.render(null); return; }
    if (game.state === 'menu') game.setModels([truck()]); // trucken på startstreken bak skjermene
    screen.render(progress.newer ? { screen: 'blocked', text: 'Kampanjen er spilt i en nyere utgave av spillet. Oppdater spillet for å fortsette.' } : view());
  }

  // Bytter skjerm. Ligger et ferdig løp bak, går spillet tilbake til startstreken.
  function go(next) {
    at = next;
    if (host.state.plan) host.toMenu(); // tegner gjennom quit
    else render();
  }

  function close() {
    if (platform.leaveCampaign) { platform.leaveCampaign(); return; }
    host.holdSolo(false);
    go(null);
    host.sendLobby();
  }

  function start() {
    const event = eventById(at.id), { lvl } = progress.profile;
    at = { screen: 'race', id: event.id };
    host.startPlan({ ...plan(event), truck: truck(), intro: introFor(event, lvl) });
    render();
  }

  function choose(changes) {
    progress.save({ ...progress.profile, ...changes });
    render();
  }

  const turnTruck = (dir) => choose({ look: { ...progress.profile.look, truck: TRUCKS[nextTruck(truck(), dir, [])].id } });

  const ready = () => game.state !== 'finished' || game.stateTime > RESULT_AFTER + HANDS_OFF;
  const act = {
    open: (id) => go({ screen: 'event', id }),
    start, close,
    lvl: (lvl) => choose({ lvl }),
    truck: turnTruck,
    back: () => (at.screen === 'chapter' || progress.newer ? close() : go({ screen: 'chapter' })),
    next: () => go({ screen: 'event', id: nextEvent().id }),
    retry: start,
    chapter: () => go({ screen: 'chapter' }),
  };
  const screen = new CampaignScreen($('campaign'), Object.fromEntries(Object.entries(act).map(([id, fn]) => [id, (...args) => { if (ready()) fn(...args); }])), ctx.manual ? 0 : undefined);

  return {
    get open() { return screen.open; },
    get truck() { return truck(); },
    get seed() { return (at.id ? eventById(at.id) : recommended() ?? chapter.events[0]).seed; }, // banen bak skjermene
    nav(dir, confirm, back) { if (ready()) screen.nav(dir, confirm, back); },
    render, turnTruck,
    show() {
      if (progress) progress.refresh();
      else progress = createProgress();
      host.holdSolo(true);
      go({ screen: 'chapter' });
      host.sendLobby();
    },
    // Kalles etter hvert steg når løpet er i mål. Fremgangen lagres med en gang, og resultatet vises litt senere.
    finished() {
      if (at.screen === 'race') {
        const [t] = game.trucks, place = game.place(t); // spilleren står alltid først
        progress.refresh(); // poengene legges til det som er lagret nå, også fra en annen fane
        const settled = settle(progress.profile, eventById(at.id), progress.profile.lvl, { finished: true, place, score: t.score, time: place === 1 ? game.finishTime : null });
        progress.save(settled.profile);
        at = { screen: 'finish', id: at.id, settled };
      } else if (at.screen === 'finish' && game.stateTime > RESULT_AFTER) {
        at.screen = 'result';
        render();
      }
    },
    // Verten har avsluttet løpet. Ble det avbrutt, er vi tilbake på løpskortet, og ingenting telles.
    quit() {
      if (at?.screen === 'race' || at?.screen === 'finish') at = { screen: 'event', id: at.id };
      render();
    },
  };
}
