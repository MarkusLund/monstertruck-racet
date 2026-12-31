// Kampanjen: hvilken skjerm som er åpen, hva den viser, og hva som skjer før og etter et løp. Reglene står i sim/campaign.js,
// lagringen i progress.js og visningen i campaignscreen.js, og verten kjører løpet (startPlan i host.js).
import { biomeForSeed } from './sim/biomes.js';
import {
  BOSSES, CHAPTERS, FIGURES, TYPE_NAMES, balance, buy, chapterOpen, cleanRecord, eventById, finaleDue, goalsFor, isCleared, isOpen, missionGoals, ownsTruck, planRace,
  seeFinale, seePrize, settle, settleMate, shop, starsFor, teamResult, unlockedTrucks, unseenPrizes, wear, worldMap,
} from './sim/campaign.js';
import { DT, mulberry } from './sim/game.js';
import { FLAMES, SKINS, assignLooks, cleanLook } from './sim/looks.js';
import { assignTrucks, nextTruck } from './sim/setup.js';
import { pickStyle } from './sim/track.js';
import { trackName } from './sim/tracknames.js';
import { TRUCKS } from './sim/trucks.js';
import { createProgress } from './progress.js';
import { fmtTime } from './stats.js';
import { $ } from './util.js';

const RESULT_AFTER = 1.2; // sekunder med vanlig målgang før resultatet
const AGAIN = 2; // sekunder nedtelling når det samme løpet startes på nytt. To pip er nok til å treffe rakettstarten
const HANDS_OFF = 0.4; // og så lenge etterpå teller ingen trykk, for spilleren kan fortsatt styre, hoppe eller gi gass

const chapterById = (id) => CHAPTERS.find((c) => c.id === id);
const chapterOfBoss = (boss) => CHAPTERS.find((c) => c.events.some((e) => e.boss === boss));
const biomeOf = (chapter) => biomeForSeed(chapter.events[0].seed);
const nameOf = ({ boss, seed }) => (boss ? BOSSES[boss].name : trackName(seed, biomeForSeed(seed), pickStyle(mulberry(seed))));
const starsOf = (profile, events) => events.reduce((sum, e) => sum + cleanRecord(profile.events[e.id]).stars, 0);
const clock = (time) => fmtTime(time).replace('.', ','); // «1:39,2»
const hasLook = ({ color, skin, flame }) => !!(color || skin || flame);

// Det spilleren får se under nedtellingen: mottrekket mot bossen, ellers hva som gir stjerner («Ta 15 mynter for to stjerner, 30 mynter for tre»).
function introFor(event, lvl) {
  if (event.boss) return BOSSES[event.boss].tip;
  const [, two, three] = goalsFor(event, lvl);
  return `${two.text} for to stjerner, ${three.text.replace(/^(Slå tiden|\S+) /, '')} for tre`;
}

// Det som ble klart i et oppdrag, til resultatet.
const ACHIEVED = {
  coins: ({ score }) => `${score} ${score === 1 ? 'mynt' : 'mynter'}`,
  wrecks: ({ wrecks }) => `${wrecks} vrak`,
  style: ({ style }) => `${style} stilpoeng`,
  time: ({ time }) => clock(time),
};

function titleFor(event, { stars, before, bestTime, near }, team) {
  if (event.boss) return stars === 3 ? `${team ? 'Dere' : 'Du'} slo ${BOSSES[event.boss].name}!` : near?.close ? 'Så nær!' : 'Bra kjørt!';
  if (bestTime && stars <= before) return 'Ny beste tid!';
  if (stars === 1 && near?.close) return 'Så nær!';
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
  const { platform, game, stats, sound } = ctx;
  const progress = createProgress(undefined, { backup: platform.savedGame?.() ?? null, onSave: platform.saveGame ?? null });
  // Hvor vi er, eller null når kampanjen er lukket. back: dit «Tilbake» går.
  // { screen: 'figures', back } | { screen: 'map' } | { screen: 'chapter', world, cleared } | { screen: 'event', id } | { screen: 'garage', tab, confirm, back }
  // | { screen: 'prize', prize, then } | { screen: 'finale' }
  // { screen: 'race' | 'finish' | 'result', id, mate, mission, result, settled, own }: 'race' er selve løpet og 'finish' målgangen, og da er skjermen skjult.
  // mate er figuren til medspilleren, og own det den fikk. mission er hvordan det ligger an i et oppdrag (se racing).
  let at = null;
  let seed = null; // banen bak skjermene når den er valgt (se backdrop)
  let mateId; // figuren til medspilleren: null er en gjest, og undefined er ikke valgt (da er det den første av de andre)

  const cue = (what) => sound.event({ type: 'ui', cue: what });
  const recordOf = (id) => cleanRecord(progress.profile.events[id]);
  // Trucken i kampanjen, eller den spilleren har i oppsettet til en er valgt.
  function truck() {
    const own = truckOf(progress.profile), model = own ?? host.soloTruck();
    return ownsTruck(progress.profile, model) ? model : 0;
  }

  // Løpet vi anbefaler i et kapittel: det første som ikke er kjørt, så det siste som ikke er klart (bossen), så det første som mangler stjerner.
  function recommended(chapter) {
    const list = chapter.events.map((e) => ({ e, record: recordOf(e.id) }));
    return (list.find(({ record }) => !record.tries && !record.stars) ?? list.findLast(({ e, record }) => !isCleared(e, record))
      ?? list.find(({ record }) => record.stars < 3))?.e ?? null;
  }
  const nextIn = (chapter) => recommended(chapter) ?? chapter.events[0];
  // Løpet som er neste i hele kampanjen, i verdenen kartet anbefaler.
  const nextUp = () => nextIn(chapterById(worldMap(progress.profile).find((w) => w.next)?.id) ?? CHAPTERS[0]);
  // Verdenen etter en annen, slik skjermene viser den, eller null når den ikke er åpen ennå.
  function worldAfter(id) {
    const list = worldMap(progress.profile), next = list[list.findIndex((w) => w.id === id) + 1];
    return next?.open ? { id: next.id, name: next.name, biome: next.biome } : null;
  }

  // Banen bak en skjerm er en fra verdenen den hører til. Er den som er der allerede derfra, blir den stående, og kartet og
  // finalen beholder den også: en ny bane tar tid å bygge på en telefon.
  function backdrop({ id, world, back, then }) {
    if (id) return eventById(id).seed;
    if (back ?? then) return backdrop(back ?? then);
    return !world || chapterById(world).events.some((e) => e.seed === seed) ? seed : nextIn(chapterById(world)).seed;
  }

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
    map() {
      const { profile } = progress;
      return { screen: 'map', worlds: worldMap(profile), figure: figureOf(profile), points: balance(profile), garage: { news: !!onSale() }, note: note() };
    },
    chapter() {
      const chapter = chapterById(at.world), { profile } = progress, next = recommended(chapter), { bossLook } = lineup(), stars = starsOf(profile, chapter.events);
      return {
        screen: 'chapter', name: chapter.name, points: balance(profile), stars, maxStars: chapter.events.length * 3, note: note(), map: true,
        figure: figureOf(profile), garage: { news: !!onSale() }, cleared: at.cleared || !next, nextWorld: worldAfter(chapter.id),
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
        goals: goals(event, stars), stars, best: best ? clock(best) : null, lvl, softer: plan(event).softer, help, offerHelp: needsHelp(event), truck: own,
        mate: seat && { on: seat.on, device: seat.device, ...(seat.on && { figure: mate && figureOf(mate), truck: other }) },
        boss: boss ? { name: boss.name, truck: boss.truck, look: bossLook, intro: boss.says.intro, trait: boss.trait, tip: boss.tip } : null,
      };
    },
    result() {
      const event = eventById(at.id), { settled, own, team, result } = at, { stars, before, points, parts } = settled, boss = BOSSES[event.boss], beaten = stars === 3;
      const prize = unseenPrizes(progress.profile).length > 0, nextWorld = boss ? worldAfter(event.chapter.id) : null;
      // Etter et tap mot bossen er det å prøve igjen, men er neste verden åpen og ikke påbegynt, er den hovedknappen: ingen skal bli stående fast.
      const waiting = !!nextWorld && chapterById(nextWorld.id).events.every((e) => !recordOf(e.id).tries);
      return {
        screen: 'result', id: event.id, type: event.type, biome: biomeOf(event.chapter), title: titleFor(event, settled, team), stars, before, points, parts, total: balance(progress.profile),
        goals: goals(event, stars), achieved: ACHIEVED[event.type]?.(result) ?? null, near: settled.near ?? null, softer: plan(event).softer, mate: own, nextWorld,
        main: !boss || beaten || prize ? 'next' : waiting ? 'world' : 'retry', next: prize || !!nextEvent(), ...(prize && { mainText: 'Se premien!' }),
        boss: boss ? { name: boss.name, truck: boss.truck, look: lineup().bossLook, says: beaten ? boss.says.lost : boss.says.won, beaten } : null,
      };
    },
    prize() {
      const { kind, id } = at.prize, { look } = progress.profile, base = { screen: 'prize', kind, slot: 0 };
      if (kind === 'truck') {
        const model = TRUCKS.findIndex((t) => t.id === id), { name, boss } = TRUCKS[model];
        return { ...base, biome: biomeOf(chapterOfBoss(boss)), title: 'Du vant en ny truck!', name, text: `Trucken til ${BOSSES[boss].name} er din nå.`, model, look: cleanLook(look) };
      }
      const { name } = SKINS.find((s) => s.id === id), from = CHAPTERS.find((c) => c.skin === id);
      return { ...base, biome: biomeOf(from), title: 'Du vant et nytt mønster!', name, text: `Du har samlet mange stjerner i ${from.name}.`, model: truck(), look: { ...cleanLook(look), skin: id } };
    },
    finale: () => ({ screen: 'finale', worlds: worldMap(progress.profile), figure: figureOf(progress.profile) }),
    garage() {
      const { tab, confirm, back } = at, model = truck(), swatch = (id) => FLAMES.find((f) => f.id === id)?.colors;
      return {
        screen: 'garage', from: back.screen, tab, confirm, points: balance(progress.profile), model, look: cleanLook(progress.profile.look), slot: 0, name: TRUCKS[model].name,
        items: goods()[tab].map((x) => ({ ...x, ...(tab === 'truck' && { model: TRUCKS.findIndex((t) => t.id === x.id) }), ...(tab === 'flame' && { swatch: swatch(x.id) }) })),
      };
    },
  };
  function nextEvent() {
    const { events } = eventById(at.id).chapter;
    return events[events.findIndex((e) => e.id === at.id) + 1];
  }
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
    seed = next && backdrop(next);
    if (host.state.plan) host.toMenu(); // tegner gjennom quit
    else render();
  }

  // Viser premiene figuren har vunnet og ikke sett, én om gangen, og så skjermen `then`. En premie er sett når den er vist. Er den
  // siste bossen slått, kommer finalen etter premiene, og veien videre derfra er kartet.
  function showPrizes(then) {
    const { profile } = progress, [prize] = unseenPrizes(profile);
    if (prize) {
      progress.save(seePrize(profile, prize));
      go({ screen: 'prize', prize, then });
    } else if (finaleDue(profile)) {
      progress.save(seeFinale(profile));
      go({ screen: 'finale' });
    } else go(then);
  }
  // Et kapittel, med banneret når bossen nettopp er slått.
  const toChapter = (world, cleared = false) => showPrizes({ screen: 'chapter', world, cleared });
  const leaveResult = () => toChapter(eventById(at.id).chapter.id, !!eventById(at.id).boss && at.settled.stars === 3);
  // Der en figur begynner: på kartet når det er flere verdener å velge mellom, ellers rett i den første. Er det en boss den har slått
  // uten å ha sett premien, er det i kapitlet hans, med veien videre i banneret.
  function enter() {
    const { profile } = progress, won = unseenPrizes(profile).findLast((p) => p.kind === 'truck'), [first, second] = CHAPTERS;
    if (won) toChapter(chapterOfBoss(TRUCKS.find((t) => t.id === won.id).boss).id, true);
    else if (chapterOpen(second.id, profile)) showPrizes({ screen: 'map' });
    else toChapter(first.id);
  }

  function close() {
    if (platform.leaveCampaign) { platform.leaveCampaign(); return; }
    host.holdSolo(false);
    go(null);
    host.sendLobby();
  }

  // again: det samme løpet en gang til. Da er nedtellingen kortere, for spilleren vet hva som kommer.
  function start(again = false) {
    const event = eventById(at.id), { mate, riders } = lineup(), team = riders.length > 1;
    at = { screen: 'race', id: event.id, team, mate: mate?.id ?? null };
    host.startPlan({ ...plan(event, team), riders, intro: introFor(event, progress.profile.lvl), ...(again && { countdown: AGAIN }) });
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
  function turnTruck(dir) {
    cue('truck');
    choose({ look: turned(progress.profile, truck(), dir) });
  }

  // Resultatet til hver av spillerne nå, og de står alltid først. stats har telt det som skjedde i steget (se simStep i host.js).
  const standings = () => {
    const order = game.order();
    return game.trucks.slice(0, game.trucks.length - host.bots()).map((t, i) => {
      const place = game.place(t), { wrecks, style } = stats.trucks[i];
      return { finished: true, place, dist: t.dist, behind: order.map((o) => o.dist - t.dist), score: t.score, wrecks, style, time: place === 1 ? game.finishTime : null };
    });
  };

  const ready = () => game.state !== 'finished' || game.stateTime > RESULT_AFTER + HANDS_OFF;
  const act = {
    open: (id) => go({ screen: 'event', id }),
    start: () => start(), close,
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
    pick(id) { progress.select(id); enter(); },
    create(figure) { progress.create(figure); enter(); },
    garage: () => go({ screen: 'garage', tab: onSale() ?? 'truck', back: at }),
    tab: (tab) => go({ ...at, tab, confirm: undefined }),
    // Det første trykket på noe til salgs spør, og det neste kjøper og tar det på. Hvert trykk gir én lyd, også på Apple TV.
    item(id) {
      progress.refresh();
      const { tab, confirm } = at, { profile } = progress, { state } = goods()[tab].find((x) => x.id === id);
      const sale = state === 'buy', bought = sale && confirm === id;
      cue(bought ? 'buy' : { buy: 'ask', owned: 'wear', on: 'tap' }[state] ?? 'deny');
      if (state === 'owned') put(profile, tab, id);
      else if (bought) put(buy(profile, tab, id), tab, id);
      at.confirm = sale && !bought ? id : undefined;
      render();
    },
    back() {
      if (at.screen === 'map' || progress.newer) close();
      else if (at.screen === 'chapter' || at.screen === 'finale') act.map();
      else if (at.screen === 'prize') act.next();
      else if (at.screen === 'result') leaveResult();
      else if (at.back) go(at.back);
      else if (at.screen === 'figures') close();
      else toChapter(eventById(at.id).chapter.id);
    },
    // Fra det siste løpet i en verden går det videre til den neste.
    next() {
      if (at.screen === 'prize') { showPrizes(at.then); return; }
      const event = nextEvent(), world = worldAfter(eventById(at.id).chapter.id);
      if (unseenPrizes(progress.profile).length || !(event ?? world)) leaveResult();
      else if (event) go({ screen: 'event', id: event.id });
      else toChapter(world.id);
    },
    // Etter det første tapet går «Prøv igjen» innom løpskortet, for der tilbys kjørehjelpen.
    retry() { if (needsHelp(eventById(at.id)) && recordOf(at.id).tries === 1) go({ screen: 'event', id: at.id }); else start(true); },
    // En verden fra kartet, banneret eller resultatet, eller den løpet hører til.
    chapter(id) { if (id) toChapter(id); else leaveResult(); },
    map: () => go({ screen: 'map' }),
    // Tar på premien og går til løpet som er neste.
    drive() {
      const { kind, id } = at.prize;
      cue('wear');
      put(progress.profile, kind, id);
      showPrizes({ screen: 'event', id: nextUp().id });
    },
  };
  const screen = ctx.ui.campaign(Object.fromEntries(Object.entries(act).map(([id, fn]) => [id, (...args) => { if (ready()) fn(...args); }])), ctx.manual ? 0 : undefined);
  screen.cue = cue; // lyden når markøren flyttes og de andre knappene trykkes

  return {
    get open() { return screen.open; },
    get truck() { return truck(); },
    get mateTruck() { return lineup().riders[1]?.truck; },
    get looks() { return lineup().riders.map((r) => r.look); }, // til telefonene
    // Stjernene og figuren til den som spilte sist, til hovedmenyen.
    get summary() {
      const worlds = worldMap(progress.profile), sum = (k) => worlds.reduce((n, w) => n + w[k], 0);
      return { stars: sum('stars'), maxStars: sum('maxStars'), figure: figureOf(progress.profile)?.figure ?? null };
    },
    get seed() { return seed ?? nextUp().seed; }, // banen bak skjermene
    get mission() { return at?.mission ?? null; }, // til HUD-en
    nav(dir, confirm, back) { if (ready()) screen.nav(dir, confirm, back); },
    render, turnTruck,
    // Telefonen til medspilleren blar: i truckene figuren har, eller i dem gjesten kan velge i oppsettet.
    turnMate(dir) {
      const mate = mateProfile();
      if (mate) {
        cue('truck');
        progress.update(mate.id, (p) => ({ ...p, look: turned(p, lineup().riders[1].truck, dir) }));
      } else host.turnTruck(host.mate().key, dir);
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
      else enter();
      host.sendLobby();
    },
    // Kalles etter hvert steg fram til mål. I et oppdrag regnes det ut hvordan det ligger an, og det høres når en stjerne er sikret.
    // stars: stjernene det gir å komme i mål nå (av to spillere teller den beste), goals: tallene for ★★ og ★★★, og values: hver spillers eget tall.
    racing() {
      const event = eventById(at.id), { type } = event, { lvl } = progress.profile, limits = missionGoals(event, lvl);
      if (!limits) return;
      const { time } = game, results = standings(), stars = starsFor(event, lvl, { ...teamResult(results), place: 1, time: Math.max(time, DT) }); // klokka står på 0 i nedtellingen, og da er alle stjernene igjen
      if (stars > at.mission?.stars) sound.event({ type: 'star', truck: 0 });
      at.mission = { type, stars, goals: limits, values: results.map((r) => ({ coins: r.score, wrecks: r.wrecks, style: r.style, time })[type]) };
    },
    // Kalles etter hvert steg når løpet er i mål. Fremgangen lagres med en gang, og resultatet vises litt senere.
    finished() {
      if (at.screen === 'race') {
        const event = eventById(at.id), { lvl } = progress.profile, results = standings(), team = teamResult(results);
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
        at = { ...at, screen: 'finish', result: team, settled, own };
      } else if (at.screen === 'finish' && game.stateTime > RESULT_AFTER) {
        at.screen = 'result';
        render();
      }
    },
    // Starter løpet som er i gang på nytt. Det avbrutte forsøket teller ikke.
    restart() { if (at?.screen === 'race') start(true); },
    // Verten har avsluttet løpet. Ble det avbrutt, er vi tilbake på løpskortet, og ingenting telles.
    quit() {
      if (at?.screen === 'race' || at?.screen === 'finish') at = { screen: 'event', id: at.id };
      render();
    },
  };
}
