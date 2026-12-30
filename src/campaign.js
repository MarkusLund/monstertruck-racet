// Kampanjen: hvilken skjerm som er åpen, hva den viser, og hva som skjer før og etter et løp. Reglene står i sim/campaign.js,
// lagringen i progress.js og visningen i campaignscreen.js, og verten kjører løpet (startPlan i host.js).
import { biomeForSeed } from './sim/biomes.js';
import {
  BOSSES, CHAPTERS, FIGURES, TYPE_NAMES, balance, buy, cleanRecord, eventById, goalsFor, isCleared, isOpen, ownsTruck, planRace, seePrize, settle, settleMate, shop,
  teamResult, unlockedTrucks, unseenPrizes, wear,
} from './sim/campaign.js';
import { mulberry } from './sim/game.js';
import { FLAMES, SKINS, assignLooks, cleanLook } from './sim/looks.js';
import { assignTrucks, nextTruck } from './sim/setup.js';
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
const starsOf = (profile, events) => events.reduce((sum, e) => sum + cleanRecord(profile.events[e.id]).stars, 0);
const hasLook = ({ color, skin, flame }) => !!(color || skin || flame);

// Det spilleren får se under nedtellingen: mottrekket mot bossen, ellers hva som gir stjerner («Ta 15 mynter for to stjerner, 30 mynter for tre»).
function introFor(event, lvl) {
  if (event.boss) return BOSSES[event.boss].tip;
  const [, two, three] = goalsFor(event, lvl);
  return `${two.text} for to stjerner, ${three.text.replace(/^\S+ /, '')} for tre`;
}

function titleFor(event, { stars, before, bestTime }, team) {
  if (event.boss) return stars === 3 ? `${team ? 'Dere' : 'Du'} slo ${BOSSES[event.boss].name}!` : 'Bra kjørt!';
  if (bestTime && stars <= before) return 'Ny beste tid!';
  return ['', 'I mål!', 'To stjerner!', 'Tre stjerner!'][stars];
}

// Figuren slik skjermene viser den, eller null før barnet har valgt en.
function figureOf(profile) {
  const f = FIGURES.find(({ id }) => id === profile.figure);
  return f ? { figure: f.id, name: f.name } : null;
}

// Trucken figuren har valgt i garasjen (indeks), eller null når ingen er valgt.
function truckOf(profile) {
  const i = TRUCKS.findIndex((t) => t.id === profile.look.truck);
  return ownsTruck(profile, i) ? i : null;
}

export function createCampaign(ctx, host) {
  const { platform, game } = ctx;
  const progress = createProgress(undefined, { backup: platform.savedGame?.() ?? null, onSave: platform.saveGame ?? null });
  // Hvor vi er, eller null når kampanjen er lukket. back: dit «Tilbake» går.
  // { screen: 'figures', back } | { screen: 'chapter', cleared } | { screen: 'event', id } | { screen: 'garage', tab, confirm, back } | { screen: 'prize', prize, then }
  // { screen: 'race' | 'finish' | 'result', id, mate, settled, own }: 'race' er selve løpet og 'finish' målgangen, og da er skjermen skjult.
  // mate er figuren til medspilleren, og own det den fikk.
  let at = null;
  let mateId; // figuren til medspilleren: null er en gjest, og undefined er ikke valgt (da er det den første av de andre)

  const recordOf = (id) => cleanRecord(progress.profile.events[id]);
  // Trucken i kampanjen, eller den spilleren har i oppsettet til en er valgt.
  function truck() {
    const own = truckOf(progress.profile), model = own ?? host.soloTruck();
    return ownsTruck(progress.profile, model) ? model : 0;
  }

  // Løpet vi anbefaler nå: det første som ikke er kjørt, så det siste som ikke er klart (bossen), så det første som mangler stjerner.
  function recommended() {
    const list = chapter.events.map((e) => ({ e, record: recordOf(e.id) }));
    return (list.find(({ record }) => !record.tries && !record.stars) ?? list.findLast(({ e, record }) => !isCleared(e, record))
      ?? list.find(({ record }) => record.stars < 3))?.e ?? null;
  }
  const nextUp = () => recommended() ?? chapter.events[0];

  // ---------- Medspilleren ----------
  const others = () => progress.profiles.filter((p) => p.figure && p.id !== progress.profile.id);
  // Figuren til medspilleren, eller null når hen er gjest.
  const mateProfile = () => (mateId === null ? null : others().find((p) => p.id === mateId) ?? others()[0] ?? null);

  // De som skal kjøre, slik startPlan vil ha dem, og utseendet til bossen: ingen har samme truck eller farger som ligner.
  function lineup() {
    const seat = host.mate(), mate = seat?.on ? mateProfile() : null, wants = [{ truck: truck(), look: progress.profile.look, help: progress.profile.help }];
    if (seat?.on) wants.push(mate ? { truck: truckOf(mate), look: mate.look, help: mate.help } : { truck: seat.truck, look: seat.look, help: 0 });
    const models = assignTrucks(wants.map((w) => w.truck)), looks = assignLooks([...wants.map((w) => w.look), null]);
    return { seat, mate, riders: wants.map(({ help }, i) => ({ truck: models[i], look: looks[i], help })), bossLook: looks.at(-1) };
  }
  const plan = (event, mate = false) => planRace(event, { lvl: progress.profile.lvl, record: recordOf(event.id), mate });

  // ---------- Det skjermene viser ----------
  const note = () => (progress.saved ? null : 'Fremgangen blir ikke lagret her');
  // Har spilleren tapt uten kjørehjelp, tilbys den.
  function needsHelp(event) {
    const record = recordOf(event.id);
    return !progress.profile.help && record.tries > 0 && !isCleared(event, record);
  }
  const goals = (event, stars) => goalsFor(event, progress.profile.lvl).map((g) => ({ ...g, done: g.stars <= stars }));
  // Garasjen slik den er med trucken som er valgt nå, også når den kommer fra oppsettet.
  const goods = () => shop({ ...progress.profile, look: { ...progress.profile.look, truck: TRUCKS[truck()].id } });

  const views = {
    figures() {
      const { profile } = progress, all = CHAPTERS.flatMap((c) => c.events);
      const list = progress.profiles.filter((p) => p.figure).map((p) => ({ id: p.id, ...figureOf(p), stars: starsOf(p, all), maxStars: all.length * 3, active: p.id === profile.id }));
      return {
        screen: 'figures', first: !profile.figure, list, free: FIGURES.filter((f) => !list.some((p) => p.figure === f.id)).map((f) => ({ figure: f.id, name: f.name })),
        note: note() ?? (!profile.figure && starsOf(profile, all) ? 'Stjernene dine blir med til den du velger' : null),
      };
    },
    chapter() {
      const { profile } = progress, next = recommended(), { bossLook } = lineup(), stars = starsOf(profile, chapter.events);
      return {
        screen: 'chapter', name: chapter.name, points: balance(profile), stars, maxStars: chapter.events.length * 3, note: note(),
        figure: figureOf(profile), garage: { news: !!onSale() }, cleared: at.cleared || !next,
        cards: chapter.events.map((e) => ({
          id: e.id, type: e.type, typeName: TYPE_NAMES[e.type], name: nameOf(e), seed: e.seed, laps: e.laps, stars: recordOf(e.id).stars, maxStars: 3,
          open: isOpen(e.id, profile.events), next: e === next, ...(e.boss && { truck: BOSSES[e.boss].truck, look: bossLook }),
        })),
      };
    },
    event() {
      const event = eventById(at.id), { lvl, help } = progress.profile, { stars, best } = recordOf(at.id), boss = BOSSES[event.boss], { seat, mate, riders, bossLook } = lineup();
      const [own, other] = riders.map(({ truck: model, look }, slot) => ({ model, name: TRUCKS[model].name, look, slot }));
      return {
        screen: 'event', id: event.id, type: event.type, typeName: TYPE_NAMES[event.type], name: nameOf(event), seed: event.seed, laps: event.laps,
        goals: goals(event, stars), stars, best: best ? fmtTime(best) : null, lvl, softer: plan(event).softer, help, offerHelp: needsHelp(event), truck: own,
        mate: seat && { on: seat.on, device: seat.device, ...(seat.on && { figure: mate && figureOf(mate), truck: other }) },
        boss: boss ? { name: boss.name, truck: boss.truck, look: bossLook, intro: boss.says.intro, trait: boss.trait, tip: boss.tip } : null,
      };
    },
    result() {
      const event = eventById(at.id), { settled, own, team } = at, { stars, before, points, parts } = settled, boss = BOSSES[event.boss], beaten = stars === 3;
      const prize = unseenPrizes(progress.profile).length > 0;
      return {
        screen: 'result', id: event.id, type: event.type, title: titleFor(event, settled, team), stars, before, points, parts, total: balance(progress.profile),
        goals: goals(event, stars), softer: plan(event).softer, mate: own,
        main: boss && !beaten && !prize ? 'retry' : 'next', next: prize || !!nextEvent(), ...(prize && { mainText: 'Se premien!' }),
        boss: boss ? { name: boss.name, truck: boss.truck, look: lineup().bossLook, says: beaten ? boss.says.lost : boss.says.won, beaten } : null,
      };
    },
    prize() {
      const { kind, id } = at.prize, { look } = progress.profile, base = { screen: 'prize', kind, slot: 0 };
      if (kind === 'truck') {
        const model = TRUCKS.findIndex((t) => t.id === id), { name, boss } = TRUCKS[model];
        return { ...base, title: 'Du vant en ny truck!', name, text: `Trucken til ${BOSSES[boss].name} er din nå.`, model, look: cleanLook(look) };
      }
      const { name } = SKINS.find((s) => s.id === id), from = CHAPTERS.find((c) => c.skin === id);
      return { ...base, title: 'Du vant et nytt mønster!', name, text: `Du har samlet mange stjerner i ${from.name}.`, model: truck(), look: { ...cleanLook(look), skin: id } };
    },
    garage() {
      const { tab, confirm, back } = at, model = truck(), swatch = (id) => FLAMES.find((f) => f.id === id)?.colors;
      return {
        screen: 'garage', from: back.screen, tab, confirm, points: balance(progress.profile), model, look: cleanLook(progress.profile.look), slot: 0, name: TRUCKS[model].name,
        items: goods()[tab].map((x) => ({ ...x, ...(tab === 'truck' && { model: TRUCKS.findIndex((t) => t.id === x.id) }), ...(tab === 'flame' && { swatch: swatch(x.id) }) })),
      };
    },
  };
  const nextEvent = () => chapter.events[chapter.events.findIndex((e) => e.id === at.id) + 1];
  // Fanen der det er noe figuren har råd til, ellers undefined. Fargene står sist, for på en telefon er de første av dem gratis.
  const onSale = () => { const all = goods(); return ['flame', 'skin', 'color'].find((kind) => all[kind].some((x) => x.state === 'buy')); };

  function render() {
    const view = at && views[at.screen];
    if (!view) { screen.render(null); return; }
    if (game.state === 'menu') { // trucken på startstreken bak skjermene
      game.setModels([truck()]);
      game.setLooks([progress.profile.look]);
    }
    screen.render(progress.newer ? { screen: 'blocked', text: 'Kampanjen er spilt i en nyere utgave av spillet. Oppdater spillet for å fortsette.' } : view());
  }

  // Bytter skjerm. Ligger et ferdig løp bak, går spillet tilbake til startstreken.
  function go(next) {
    at = next;
    if (host.state.plan) host.toMenu(); // tegner gjennom quit
    else render();
  }

  // Viser premiene figuren har vunnet og ikke sett, én om gangen, og så skjermen `then`. En premie er sett når den er vist.
  function showPrizes(then) {
    const [prize] = unseenPrizes(progress.profile);
    if (!prize) { go(then); return; }
    progress.save(seePrize(progress.profile, prize));
    go({ screen: 'prize', prize, then });
  }
  // Kapitlet, med banneret når bossen nettopp er slått eller trucken hans nettopp er vist fram.
  function toChapter(cleared = false) {
    showPrizes({ screen: 'chapter', cleared: cleared || unseenPrizes(progress.profile).some((p) => p.kind === 'truck') });
  }
  const leaveResult = () => toChapter(!!eventById(at.id).boss && at.settled.stars === 3);

  function close() {
    if (platform.leaveCampaign) { platform.leaveCampaign(); return; }
    host.holdSolo(false);
    go(null);
    host.sendLobby();
  }

  function start() {
    const event = eventById(at.id), { mate, riders } = lineup(), team = riders.length > 1;
    at = { screen: 'race', id: event.id, team, mate: mate?.id ?? null };
    host.startPlan({ ...plan(event, team), riders, intro: introFor(event, progress.profile.lvl) });
    render();
  }

  function choose(changes) {
    progress.save({ ...progress.profile, ...changes });
    render();
  }

  // Tar på noe figuren har. Trucken lagres sammen med det, så «Min truck» i oppsettet er den som ble pyntet her.
  function put(profile, kind, id) {
    const { look } = wear(profile, kind, id);
    progress.save({ ...profile, look: { ...look, truck: kind === 'truck' ? id : TRUCKS[truck()].id } });
  }

  // Blar i truckene figuren har: de frie og dem den har vunnet.
  const turned = (profile, from, dir) => ({ ...profile.look, truck: TRUCKS[nextTruck(from, dir, [], unlockedTrucks([profile]))].id });
  const turnTruck = (dir) => choose({ look: turned(progress.profile, truck(), dir) });

  const ready = () => game.state !== 'finished' || game.stateTime > RESULT_AFTER + HANDS_OFF;
  const act = {
    open: (id) => go({ screen: 'event', id }),
    start, close,
    lvl: (lvl) => choose({ lvl }),
    help: (help) => choose({ help }),
    truck: turnTruck,
    trucks: () => go({ screen: 'garage', tab: 'truck', back: at }),
    mate() { host.toggleMate(); render(); },
    mateFigure() {
      const ring = [...others().map((p) => p.id), null];
      mateId = ring[(ring.indexOf(mateProfile()?.id ?? null) + 1) % ring.length];
      render();
    },
    figures: () => go({ screen: 'figures', back: at }),
    pick(id) { progress.select(id); toChapter(); },
    create(figure) { progress.create(figure); toChapter(); },
    garage: () => go({ screen: 'garage', tab: onSale() ?? 'truck', back: at }),
    tab: (tab) => go({ ...at, tab, confirm: undefined }),
    // Det første trykket på noe til salgs spør, og det neste kjøper og tar det på.
    item(id) {
      progress.refresh();
      const { tab, confirm } = at, { profile } = progress, { state } = goods()[tab].find((x) => x.id === id);
      const sale = state === 'buy';
      if (state === 'owned') put(profile, tab, id);
      else if (sale && confirm === id) put(buy(profile, tab, id), tab, id);
      at.confirm = sale && confirm !== id ? id : undefined;
      render();
    },
    back() {
      if (at.screen === 'chapter' || progress.newer) close();
      else if (at.screen === 'prize') act.next();
      else if (at.screen === 'result') leaveResult();
      else if (at.back) go(at.back);
      else if (at.screen === 'figures') close();
      else toChapter();
    },
    next() {
      if (at.screen === 'prize') showPrizes(at.then);
      else if (nextEvent() && !unseenPrizes(progress.profile).length) go({ screen: 'event', id: nextEvent().id });
      else leaveResult();
    },
    // Etter det første tapet går «Prøv igjen» innom løpskortet, for der tilbys kjørehjelpen.
    retry() { if (needsHelp(eventById(at.id)) && recordOf(at.id).tries === 1) go({ screen: 'event', id: at.id }); else start(); },
    chapter: leaveResult,
    // Tar på premien og går til løpet som er neste.
    drive() {
      const { kind, id } = at.prize;
      put(progress.profile, kind, id);
      showPrizes({ screen: 'event', id: nextUp().id });
    },
  };
  const screen = new CampaignScreen($('campaign'), Object.fromEntries(Object.entries(act).map(([id, fn]) => [id, (...args) => { if (ready()) fn(...args); }])), ctx.manual ? 0 : undefined);

  return {
    get open() { return screen.open; },
    get truck() { return truck(); },
    get mateTruck() { return lineup().riders[1]?.truck; },
    get looks() { return lineup().riders.map((r) => r.look); }, // til telefonene
    get seed() { const { id } = at?.back ?? at ?? {}; return (id ? eventById(id) : nextUp()).seed; }, // banen bak skjermene
    nav(dir, confirm, back) { if (ready()) screen.nav(dir, confirm, back); },
    render, turnTruck,
    // Telefonen til medspilleren blar: i truckene figuren har, eller i dem gjesten kan velge i oppsettet.
    turnMate(dir) {
      const mate = mateProfile();
      if (mate) progress.update(mate.id, (p) => ({ ...p, look: turned(p, lineup().riders[1].truck, dir) }));
      else host.turnTruck(host.mate().key, dir);
      render();
    },
    // Det man kan bla i i oppsettet på denne maskinen (choicesFor i host.js): truckene noen her har, og så hver figurs «Min truck».
    choices: () => [
      ...unlockedTrucks(progress.profiles).map((i) => ({ wish: i, model: i })),
      ...progress.profiles.filter((p) => p.figure && hasLook(p.look)).map((p) => ({ wish: `min:${p.id}`, model: truckOf(p) ?? 0, look: p.look, owner: figureOf(p).name })),
    ],
    // Første gang velger barnet figur, og er det flere på enheten, sier de hvem som kjører.
    show() {
      progress.refresh();
      host.holdSolo(true);
      if (!progress.profile.figure || others().length) go({ screen: 'figures' });
      else toChapter();
      host.sendLobby();
    },
    // Kalles etter hvert steg når løpet er i mål. Fremgangen lagres med en gang, og resultatet vises litt senere.
    finished() {
      if (at.screen === 'race') {
        const event = eventById(at.id), { lvl } = progress.profile;
        const results = game.trucks.slice(0, game.trucks.length - host.bots()).map((t) => { // spillerne står alltid først
          const place = game.place(t);
          return { finished: true, place, score: t.score, time: place === 1 ? game.finishTime : null };
        });
        const team = teamResult(results);
        progress.refresh(); // poengene legges til det som er lagret nå, også fra en annen fane
        const settled = settle(progress.profile, event, lvl, team, results[0]);
        progress.save(settled.profile);
        let own = null;
        if (at.mate) {
          progress.update(at.mate, (p) => {
            const mate = settleMate(p, event, lvl, team, results[1]);
            own = { ...figureOf(p), points: mate.points };
            return mate.profile;
          });
        }
        at = { ...at, screen: 'finish', settled, own };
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
