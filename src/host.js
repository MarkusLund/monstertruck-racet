// Verten: kjører hele spillet. Fjernspillere sender bare input, og får øyeblikksbilder tilbake.
import { DT, MAX_PLAYERS } from './sim/game.js';
import { PAD_SLOTS, KEYBOARD_SEAT, SOLO_KEYS, keyboardLayout } from './input.js';
import { EventLog } from './sim/evlog.js';
import { createAI, LEVELS } from './sim/ai.js';
import { createAssist } from './sim/assist.js';
import { createBoss } from './sim/boss.js';
import { BOSSES } from './sim/campaign.js';
import { assignLooks, colorOf } from './sim/looks.js';
import { newSetup, mergeSetup, raceSeed, previewSeed, assignTrucks, nextTruck, isTruck } from './sim/setup.js';
import { FREE_TRUCKS } from './sim/trucks.js';
import { readInput, takeInput } from './sim/remote.js';
import { rumbleFor } from './rumble.js';
import { saved, save, savedInt } from './prefs.js';
import { CROSS_AFTER, menuKeys, moveMenu, turnKeys, keysText, startText, padMenus, openPanel, racing } from './lobby.js';
import { clamp, IDLE } from './util.js';

const NAV = { up: { dx: 0, dy: -1 }, down: { dx: 0, dy: 1 }, left: { dx: -1, dy: 0 }, right: { dx: 1, dy: 0 } };
const FREE_CHOICES = Array.from({ length: FREE_TRUCKS }, (_, i) => ({ wish: i, model: i }));
const RESTART_HOLD = 0.5; // sekunder knappen holdes inne før løpet starter på nytt, så ingen gjør det ved et uhell
const AWAY = 10; // sekunder uten gass eller brems før løpet ikke lenger venter på en spiller
const PADST_EVERY = 12; // simuleringssteg mellom hver gang kontrollerne får status (høyst 5 i sekundet)
// Det telefonen viser som aktiv power-up.
const powerUp = (t) => (t.stun > 0 ? 'Truffet!' : t.noWheels > 0 ? 'Uten hjul' : t.slick > 0 ? 'Sladd!' : t.plane > 0 ? 'Fly' : t.turbo > 0 ? 'Turbo!' : t.shield > 0 ? 'Skjold' : '');

// ctx er felles for hele spillet (se main.js). ctx.net, ctx.menu, ctx.campaign og ctx.emit er først på plass når løkka går.
export function createHost(ctx) {
  const { platform, params, base, game, input, sound } = ctx;

  // ?ai=N og ?lvl=N setter AI-valget fra adressen (standard: det som ble brukt sist, ellers 1 motstander på nivå Middels).
  const aiParam = (key, max, fallback) => { const v = Number(params.get(key)); return params.has(key) && Number.isInteger(v) ? clamp(v, 0, max) : fallback; };
  const host = {
    off: new Set(saved.alone === true ? ['l1'] : []), peers: new Map(), slots: [], log: new EventLog(), step: 0,
    ai: aiParam('ai', MAX_PLAYERS - 1, savedInt(saved.ai, MAX_PLAYERS - 1, 1)), lvl: aiParam('lvl', LEVELS.length - 1, savedInt(saved.lvl, LEVELS.length - 1, 1)), ais: [],
    setup: mergeSetup(newSetup(base), saved.setup), // bane og runder
    trucks: new Map(Object.entries(saved.trucks || {})), // ønsket truck per lokal plass (nøkkel fra seatKey, verdi fra choicesFor)
    plan: null, boss: null, assists: [], // kampanjeløpet som kjøres (se startPlan), evnen til bossen og kjørehjelpen per plass
  };

  // Er alle fire kontrollerne (f.eks. Joy-Con) koblet til, blir tastaturet en egen spiller 5 og kontrollerne tar plass 1–4.
  const keyboardSeatFree = () => platform.keyboard && input.pads.every(Boolean);
  // Tastene følger hvem som er med. Har tastaturet egen plass, har spiller 1–2 ingen taster selv om spiller 5 er tatt ut.
  const layoutFor = (slots) => keyboardLayout(keyboardSeatFree() ? [KEYBOARD_SEAT] : slots.filter((s) => s.kind === 'local').map((s) => s.k), (k) => !!input.pads[k]);
  const seatKey = (s) => (s.kind === 'local' ? `l${s.k}` : `p${s.id}`);

  // Telefoner som kontroller (`pad`) er fjernspillere uten egen skjerm: de får rute og lyd her, som en lokal spiller.
  const peersWhere = (pad) => [...host.peers.values()].filter((p) => !!p.pad === pad);
  let chose0 = false; // har verten selv tatt sin egen plass ut eller med, rører vi den ikke
  let auto0 = false; // vertens plass ble tatt ut fordi en telefon koblet til
  let tick = 0;

  // Alle som kan være med i løpet, i plassrekkefølge: spiller 1–2 (tastatur og/eller kontroller 1–2), kontroller 3–4,
  // tastaturet som spiller 5 og fjernspillere. Spillere som er tatt ut i menyen ligger i host.off (nøkkel fra seatKey).
  function seats() {
    const list = [{ kind: 'local', k: 0 }];
    if (platform.keyboard || input.pads[1]) list.push({ kind: 'local', k: 1 }); // på en skjerm uten tastatur er det bare kontrollerne som gir flere spillere
    for (let k = 2; k < PAD_SLOTS; k++) if (input.pads[k]) list.push({ kind: 'local', k });
    if (keyboardSeatFree()) list.push({ kind: 'local', k: KEYBOARD_SEAT });
    for (const p of host.peers.values()) if (!p.watch) list.push({ kind: 'peer', id: p.id, pad: !!p.pad });
    return list;
  }
  // På Apple TV blir man med ved å trykke på OK (ctx.menu.each). Da står spillerne i den rekkefølgen de ble med, så ingen får et nytt
  // nummer, en ny farge eller en ny truck når noen andre kommer til.
  let line = [];
  function players() {
    const on = seats().filter((s) => !host.off.has(seatKey(s)));
    if (ctx.menu?.each) {
      const keys = on.map(seatKey);
      line = [...line.filter((k) => keys.includes(k)), ...keys.filter((k) => !line.includes(k))];
      on.sort((a, b) => line.indexOf(seatKey(a)) - line.indexOf(seatKey(b)));
    }
    return on.slice(0, MAX_PLAYERS);
  }

  // Ny runde med «hvem er med» på Apple TV: bare den som åpnet løpet (key) er med fra start, og telefonene, som alt har meldt seg på.
  // null: det var fjernkontrollen, som er med når det ikke er noen andre her.
  function gather(key) {
    const phones = peersWhere(true).length, pads = input.pads.some(Boolean);
    for (let k = 0; k < PAD_SLOTS; k++) host.off.add(`l${k}`);
    if (key !== null || (!phones && !pads)) host.off.delete(key ?? 'l0');
    chose0 = false;
    auto0 = host.off.has('l0') && phones > 0 && !pads;
    hadPads = input.pads.map(Boolean);
    line = [];
    fitAi();
    sendLobby();
  }

  // Trucken spilleren ser nå, er den hen har valgt. Ellers kunne en som kommer til med det samme ønsket, ta den.
  function keepTruck(key) {
    const slots = lobbySlots(), i = slots.findIndex((s) => s.kind !== 'ai' && seatKey(s) === key);
    if (i < 0) return;
    const model = lobbyTrucks(slots)[i];
    if (wanted(slots[i])?.model === model) return; // ønsket kan være opptatt, og da ser hen en annen
    if (slots[i].kind === 'peer') host.peers.get(slots[i].id).truck = model;
    else host.trucks.set(key, model);
  }

  function lobbySlots() {
    const slots = players();
    // AI-motstandere fyller opp ledige plasser etter lokale og online spillere.
    const bots = Math.min(host.ai, MAX_PLAYERS - slots.length);
    for (let k = 0; k < bots; k++) slots.push({ kind: 'ai', k });
    return slots;
  }

  // Det en spiller kan bla i: de frie truckene, og på denne skjermen også dem som er vunnet i kampanjen og hver figurs «Min truck».
  // { wish, model, look?, owner? }: wish er det som huskes for plassen, indeksen i TRUCKS eller en tekst for en «Min truck».
  const onScreen = (s) => s.kind === 'local' || !!s.pad;
  const choicesFor = (s) => (onScreen(s) && ctx.campaign?.choices()) || FREE_CHOICES;
  const wishOf = (s) => (s.kind === 'local' ? host.trucks.get(seatKey(s)) : host.peers.get(s.id)?.truck);
  const wanted = (s) => (s.kind === 'ai' ? null : choicesFor(s).find((c) => c.wish === wishOf(s)));
  // Truckene i lobbyen, i plassrekkefølge. Ingen kjører samme truck eller har samme farge, og botene tar det som er igjen.
  const lobbyTrucks = (slots) => assignTrucks(slots.map((s) => wanted(s)?.model));
  const lobbyLooks = (slots) => assignLooks(slots.map((s) => wanted(s)?.look));

  // Den ene som spiller kampanjen: den første som er med på denne skjermen, ellers vertens egen plass. Valget står til
  // kampanjen lukkes (holdSolo), så en telefon som kobler til midt i, ikke tar over for den som spiller.
  let soloKey = null;
  const soloSeat = () => (soloKey && seats().find((s) => seatKey(s) === soloKey)) || players().find(onScreen) || { kind: 'local', k: 0 };
  function holdSolo(on) { soloKey = mateKey = null; if (on) soloKey = seatKey(soloSeat()); }
  // Alle kontrollerne her styrer kampanjespilleren, utenom den medspilleren har: det er tilfeldig hvilken av dem barnet holder.
  const soloPads = () => input.pads.map((_, k) => k).filter((k) => !host.slots.some((s, i) => i > 0 && s.kind === 'local' && s.k === k));
  function soloInput(k) {
    const all = [k, ...soloPads().filter((i) => input.pads[i] && i !== k)].map((i) => input.player(i)), most = (f) => Math.max(...all.map((x) => x[f]));
    return { throttle: most('throttle'), brake: most('brake'), steer: clamp(all.reduce((sum, x) => sum + x.steer, 0), -1, 1), jump: all.some((x) => x.jump) };
  }
  function soloTruck() {
    const solo = soloSeat(), slots = lobbySlots(), i = slots.findIndex((s) => s.kind !== 'ai' && seatKey(s) === seatKey(solo));
    return i < 0 ? wanted(solo)?.model ?? 0 : lobbyTrucks(slots)[i];
  }

  // Medspilleren i kampanjen: en av de andre plassene på denne skjermen, helst en med egen kontroller eller telefon. Er den borte
  // (kontrolleren er slått av), er medspilleren ute til den er tilbake.
  let mateKey = null;
  function mateSeats() {
    const solo = seatKey(soloSeat()), own = (s) => s.kind === 'peer' || !!input.pads[s.k];
    return seats().filter((s) => onScreen(s) && seatKey(s) !== solo).sort((a, b) => own(b) - own(a));
  }
  const mateSeat = () => mateSeats().find((s) => seatKey(s) === mateKey) ?? null;
  // null når ingen andre kan være med her. truck og look: det plassen har valgt i oppsettet.
  function mate() {
    const on = mateSeat(), seat = on ?? mateSeats()[0];
    if (!seat) return null;
    const want = wanted(seat);
    return {
      on: !!on, key: seatKey(seat), truck: want?.model ?? null, look: want?.look ?? null,
      device: seat.kind === 'peer' ? 'Telefon' : input.pads[seat.k] ? `Kontroller ${seat.k + 1}` : keysText(riderKeys([soloSeat(), seat])[seat.k] ?? {}, '', platform.keyboard),
    };
  }
  function toggleMate() {
    const seat = mateSeats()[0]; // kontrolleren kan ha falt ut etter at knappen ble tegnet
    mateKey = mateSeat() || !seat ? null : seatKey(seat);
  }
  // Tastene til den eller de to som kjører et kampanjeløp.
  function riderKeys(list) {
    const own = list.filter((s) => s.kind === 'local').map((s) => s.k);
    return own.length === 1 ? { [own[0]]: SOLO_KEYS } : keyboardLayout(own, (k) => !!input.pads[k]);
  }

  // Fjernspillere kan ikke endre noe mens verten står i kampanjen.
  const inSetup = () => game.state === 'menu' && !ctx.campaign?.open;

  // Blar en spiller til neste (1) eller forrige (-1) ledige truck.
  function turnTruck(key, dir) {
    const slots = lobbySlots(), i = slots.findIndex((s) => s.kind !== 'ai' && seatKey(s) === key);
    if (i < 0) return;
    ctx.sound.event({ type: 'ui', cue: 'truck' });
    const now = lobbyTrucks(slots), taken = now.filter((_, k) => k !== i && slots[k].kind !== 'ai');
    // Det blas i plassene i lista, for en «Min truck» kan ha samme modell som en av de andre.
    const choices = choicesFor(slots[i]), here = (c) => c.model === now[i], mine = choices.findIndex((c) => here(c) && c.wish === wishOf(slots[i]));
    const { wish } = choices[nextTruck(mine < 0 ? choices.findIndex(here) : mine, dir, [], choices.flatMap((c, k) => (taken.includes(c.model) ? [] : [k])))];
    if (slots[i].kind === 'peer') host.peers.get(slots[i].id).truck = wish;
    else { host.trucks.set(key, wish); save({ trucks: Object.fromEntries(host.trucks) }); }
    sendLobby();
  }

  // Med knappene for det, og fra telefonen. På Apple TV virker de bare mens man velger truck, og ikke når man har sagt seg klar.
  function turnOwn(key, dir) { if (!ctx.menu.holds?.(key)) turnTruck(key, dir); }

  function setSetup(patch) {
    host.setup = mergeSetup(host.setup, patch);
    save({ setup: host.setup });
    sendLobby();
  }

  const countAi = (slots) => slots.filter((s) => s.kind === 'ai').length;

  // AI-valget er antallet boter som faktisk er med. Tar en spiller en plass, forsvinner en bot for godt, så en plass
  // som blir ledig igjen (spilleren tas ut eller kobler fra) står ledig i stedet for at en bot fyller den.
  function fitAi() { host.ai = Math.min(host.ai, MAX_PLAYERS - players().length); }

  // Endrer AI-valget (antall og nivå) i menyen og forteller klientene om det. Antallet går rundt innenfor de ledige plassene.
  function setAi(n, lvl) {
    const choices = MAX_PLAYERS - players().length + 1;
    host.ai = ((Math.round(n) % choices) + choices) % choices;
    host.lvl = ((Math.round(lvl) % LEVELS.length) + LEVELS.length) % LEVELS.length;
    save({ ai: host.ai, lvl: host.lvl });
    sendLobby();
  }

  // Tar en spiller ut av eller med i neste løp (klikk i lobbyen eller P).
  function toggleSeat(key) {
    if (!host.off.delete(key)) host.off.add(key);
    save({ alone: host.off.has('l1') });
    fitAi();
    sendLobby();
  }

  function sendLobby() {
    ctx.refresh?.();
    if (!ctx.net) return;
    if (game.state === 'menu' && ctx.campaign?.open) {
      // De andre venter til et kampanjeløp starter. En eldre app viser at et løp pågår.
      for (const p of host.peers.values()) ctx.net.send({ t: 'lobby', to: p.id, you: -1, n: 0, state: 'campaign', ai: 0, lvl: host.lvl });
      tellPads();
      return;
    }
    const slots = host.slots.length ? host.slots : lobbySlots(), trucks = lobbyTrucks(slots);
    for (const p of host.peers.values()) {
      if (host.plan && !racer(p)) { tellViewer(p.id); continue; } // midt i et kampanjeløp
      const you = slots.findIndex((s) => s.kind === 'peer' && s.id === p.id);
      ctx.net.send({ t: 'lobby', to: p.id, you, n: slots.length, state: game.state, ai: countAi(slots), lvl: host.lvl, set: host.setup, trucks });
      if (p.pad && you < 0 && game.state === 'menu' && !host.off.has(`p${p.id}`)) ctx.net.send({ t: 'full', to: p.id });
    }
    tellPads();
  }

  // Det hver telefon viser: plass og truck, og under løpet plassering, runde og power-up. Sendes bare ved endring.
  function tellPads() {
    const pads = peersWhere(true);
    if (!pads.length) return;
    const campaign = !!ctx.campaign?.open, solo = campaign && seatKey(soloSeat()), mate = campaign && mateSeat(); // kampanjeskjermene styres også med piler og OK
    const color = (look, slot) => colorOf(look, slot).id; // fargen følger spilleren, så telefonen må få vite den
    const menu = game.state === 'menu' || campaign, slots = menu ? lobbySlots() : host.slots, trucks = menu && lobbyTrucks(slots), looks = menu && lobbyLooks(slots);
    for (const p of pads) {
      const slot = slots.findIndex((s) => s.kind === 'peer' && s.id === p.id), t = game.trucks[slot];
      let now;
      if (`p${p.id}` === solo) now = { st: 'menu', slot: 0, m: ctx.campaign.truck, c: color(ctx.campaign.looks[0], 0) };
      else if (mate && `p${p.id}` === seatKey(mate)) now = { st: 'menu', slot: 1, m: ctx.campaign.mateTruck, c: color(ctx.campaign.looks[1], 1) };
      else if (slot < 0) now = { st: !menu ? 'wait' : host.off.has(`p${p.id}`) ? 'out' : 'full', slot };
      else if (menu) now = { st: 'menu', slot, m: trucks[slot], c: color(looks[slot], slot) };
      else {
        // «Kjør igjen» virker først etter et øyeblikk, så telefonen får ikke vite om målgangen før da.
        // Den som alt har fått vite det, beholder det.
        const early = game.state === 'finished' && game.stateTime <= 1.2 && !p.home, st = game.waiting && t.finished ? 'finished' : early ? 'racing' : game.state;
        p.home = st === 'finished';
        now = { st, slot, m: t.model, c: color(t.look, slot), pl: game.place(t), n: game.trucks.length, lap: game.lap(t), laps: game.laps, pu: powerUp(t) };
      }
      const text = JSON.stringify(now);
      if (text === p.told) continue;
      p.told = text;
      ctx.net.send({ t: 'padst', to: p.id, ...now });
    }
  }

  // En telefon har meldt seg som kontroller. Den første gjør vertens skjerm til bare skjerm, om ingen kontroller er koblet til her (og
  // ingen kjørte med fjernkontrollen til Apple TV i det siste løpet).
  function addPad(p) {
    if (!chose0 && !peersWhere(true).length && !input.pads.some(Boolean) && !input.touch?.driven && !ctx.menu?.ready?.has('l0')) { host.off.add('l0'); auto0 = true; }
    p.pad = true;
    p.told = ''; // telefonen har ingen status ennå
    const slot = host.slots.find((s) => s.kind === 'peer' && s.id === p.id); // tilbake midt i et løp
    if (slot) slot.pad = true;
    fitAi();
    sendLobby();
  }

  // Er den siste telefonen borte når vi er i menyen, får vertens skjerm plassen sin tilbake.
  function returnSeat() {
    if (!auto0 || chose0 || game.state !== 'menu' || peersWhere(true).length) return;
    auto0 = false;
    host.off.delete('l0');
    fitAi();
  }

  // Piler, OK og tilbake fra en telefon styrer vertens skjerm, som en kontroller.
  function padNav(d, key) {
    const panel = openPanel(ctx), dir = NAV[d] ?? { dx: 0, dy: 0 };
    if (panel) panel.nav(dir, d === 'ok', d === 'back');
    else if (host.plan) { if (d === 'back' && racing(game)) goMenu(); }
    else if (game.waiting) { if (d === 'ok' || d === 'back') endFromPad(key); }
    else if (game.state === 'finished' && game.stateTime > 1.2) {
      if (d === 'ok') startRace();
      else if (d === 'back') goMenu();
    } else if (game.state === 'menu') ctx.menu.nav({ ...dir, key }, d === 'ok', d === 'back');
  }

  // «Kjør igjen» på telefonen ligger der gassen var, så det må to trykk til for å avslutte løpet for dem som fortsatt kjører.
  function endFromPad(key) {
    const own = (s) => s.kind === 'peer' && `p${s.id}` === key, p = host.peers.get(host.slots.find(own)?.id), now = performance.now();
    if (!p || !done(own)) return;
    if (now - (p.asked ?? -Infinity) < 3000) { p.asked = undefined; conclude(own); return; }
    p.asked = now;
    ctx.toast?.('Trykk en gang til på telefonen for å avslutte løpet for alle', 3000);
  }

  function startRace() {
    dropLost();
    const planned = lobbySlots();
    if (!planned.length) return;
    host.plan = host.boss = null;
    begin(planned, { keys: layoutFor(planned), seed: raceSeed(host.setup, game.rand), laps: host.setup.laps, models: lobbyTrucks(planned), looks: lobbyLooks(planned), bot: () => ({ level: host.lvl }) });
    for (const p of host.peers.values()) if (!p.watch && !racer(p)) ctx.net?.send({ t: 'full', to: p.id });
  }

  // Et kampanjeløp: spilleren, og medspilleren når hen er med, mot motstanderne i planen (planRace i sim/campaign.js, med intro,
  // countdown når nedtellingen er kortere, og riders: { truck, look, help } for hver av de to). Vertens eget oppsett røres ikke, og alle andre ser på.
  function startPlan(plan) {
    const { ais, riders } = plan, own = riders.length > 1 ? [soloSeat(), mateSeat()] : [soloSeat()], n = own.length;
    // Bossen beholder trucken sin også når spilleren har valgt den samme.
    const models = assignTrucks([...riders, ...ais].map((r) => r.truck ?? r.model)).map((m, i) => ais[i - n]?.model ?? m);
    host.plan = plan;
    held = null;
    host.boss = plan.boss && createBoss(BOSSES[plan.boss], n + ais.findIndex((a) => a.boss));
    begin([...own, ...ais.map((_, k) => ({ kind: 'ai', k }))], {
      keys: riderKeys(own), seed: plan.seed, laps: plan.laps, countdown: plan.countdown, models, looks: assignLooks([...riders, ...ais].map((r) => r.look)), helps: riders.map((r) => r.help), bot: (k) => ais[k],
    });
    for (const p of host.peers.values()) if (!racer(p)) tellViewer(p.id);
  }

  // Starter løpet med spillerne og botene i `slots`. bot(k): nivået og kjørestilen til bot k. helps: kjørehjelpen per plass.
  function begin(slots, { keys, seed, laps, countdown, models, looks, helps = [], bot }) {
    host.slots = slots;
    // Tastene ligger fast gjennom løpet, selv om en kontroller faller ut.
    input.keys = keys;
    game.start(slots.length, seed, { laps, models, looks, countdown });
    host.log.clear();
    usedAt = slots.map(() => -Infinity);
    host.ais = slots.map((s, i) => {
      if (s.kind !== 'ai') return null;
      const { level, style } = bot(s.k);
      return createAI(game.seed, i, level, style);
    });
    host.assists = slots.map((_, i) => (helps[i] ? createAssist(game.seed, i, helps[i]) : null));
    const ai = countAi(slots);
    slots.forEach((s, i) => { if (s.kind === 'peer') ctx.net?.send({ t: 'assign', to: s.id, slot: i, ai }); });
  }

  // Løpet varer til alle som kjører er i mål. Den som aldri har gitt gass, eller har gått fra kontrolleren, venter vi ikke på. I kampanjen
  // er det slutt når den første er framme, for målene er laget for det.
  let usedAt = [];
  function wait(inputs) {
    if (game.state !== 'racing') return;
    inputs.forEach((x, i) => { if (x.throttle > 0.1 || x.brake > 0.1) usedAt[i] = game.time; });
    game.waitFor = host.plan ? [] : host.slots.flatMap((s, i) => (s.kind !== 'ai' && game.time - usedAt[i] < AWAY ? [i] : []));
  }
  const done = (test) => host.slots.some((s, i) => s.kind !== 'ai' && game.trucks[i]?.finished && test(s));
  // En som er i mål, avslutter løpet for dem som er igjen. test: hvem som spør. Gir false når det ikke er noe å avslutte.
  function conclude(test = () => true) {
    if (!game.waiting || !done(test)) return false;
    game.conclude();
    return true;
  }

  // key: plassen til den som trykket på fjernkontrollen. Kjører hen fortsatt, avslutter det ikke løpet.
  const endBy = (key) => conclude(key && host.slots.some((s) => s.kind !== 'ai' && seatKey(s) === key) ? (s) => seatKey(s) === key : undefined);

  const racer = (p) => host.slots.some((s) => s.kind === 'peer' && s.id === p.id);

  // Til en som skal se på løpet som er i gang. `camp`: det er et kampanjeløp, og hvem bossen er.
  function tellViewer(id) {
    ctx.net?.send({ t: 'lobby', to: id, you: -1, n: game.trucks.length, state: game.state, ai: countAi(host.slots), lvl: host.lvl, ...(host.plan && { camp: { boss: host.plan.boss } }) });
  }

  // Etter et kampanjeløp viser kampanjen skjermen sin igjen, og banen bak er den som er valgt der.
  function goMenu() {
    const { plan } = host;
    host.plan = host.boss = null;
    if (plan) ctx.campaign.quit();
    // Rett til banen menyen skal vise, ellers bygges en tilfeldig verden som byttes ut igjen et øyeblikk senere.
    game.toMenu(plan && ctx.campaign.open ? ctx.campaign.seed : previewSeed(host.setup));
    host.slots = [];
    returnSeat();
    // En eldre app kjenner ikke tilstanden 'campaign' og slipper bare bildet av løpet når verten er i menyen.
    if (plan) for (const p of host.peers.values()) ctx.net?.send({ t: 'lobby', to: p.id, you: -1, n: 0, state: 'menu', ai: 0, lvl: host.lvl });
    sendLobby();
  }

  function hostMessage(m) {
    if (m.t === 'peer') {
      if (m.open) host.peers.set(m.id, { id: m.id, input: IDLE });
      else { host.peers.delete(m.id); host.off.delete(`p${m.id}`); returnSeat(); }
      const slot = host.slots.findIndex((s) => s.kind === 'peer' && s.id === m.id);
      if (game.state === 'menu') sendLobby();
      else if (m.open && slot >= 0) ctx.net.send({ t: 'assign', to: m.id, slot, ai: countAi(host.slots) }); // tilbake etter et avbrudd (bare i appen, der numrene er faste)
      else if (m.open) tellViewer(m.id);
    } else if (m.t === 'watch') {
      const p = host.peers.get(m.from);
      if (p) { p.watch = true; if (game.state === 'menu') sendLobby(); }
    } else if (m.t === 'ai') {
      if (inSetup() && Number.isFinite(m.n) && Number.isFinite(m.lvl)) setAi(m.n, m.lvl);
    } else if (m.t === 'set') {
      if (inSetup()) setSetup(m.set);
    } else if (m.t === 'truck') {
      const p = host.peers.get(m.from);
      if (!p) return;
      // Ønsket huskes også midt i et løp, så en som kobler til igjen har truckvalget sitt i neste lobby.
      if (isTruck(m.m)) { p.truck = m.m; if (game.state === 'menu') sendLobby(); }
      else if (m.d !== 1 && m.d !== -1) return;
      else if (inSetup()) turnOwn(`p${m.from}`, m.d);
      else if (ctx.campaign?.open) { // telefonen til den som spiller, eller til medspilleren
        if (seatKey(soloSeat()) === `p${m.from}`) ctx.campaign.turnTruck(m.d);
        else if (mateKey === `p${m.from}`) ctx.campaign.turnMate(m.d);
      }
    } else if (m.t === 'pad') {
      const p = host.peers.get(m.from);
      if (p && platform.ownViews) addPad(p); // bare appen har telefoner som kontrollere
    } else if (m.t === 'nav') {
      if (host.peers.get(m.from)?.pad) padNav(m.d, `p${m.from}`);
    } else if (m.t === 'start') {
      conclude((s) => s.kind === 'peer' && s.id === m.from);
    } else if (m.t === 'bye') {
      const p = host.peers.get(m.from);
      if (p) Object.assign(p, { input: IDLE, hop: false }); // går appen i bakgrunnen, slipper trucken gassen med en gang
    } else if (m.t === 'in') {
      const p = host.peers.get(m.from);
      if (p) readInput(p, m, performance.now());
    }
  }

  // ---------- Oppsettskjermen ----------
  const act = {
    set: setSetup,
    ai: (n) => setAi(clamp(n, 0, MAX_PLAYERS - players().length), host.lvl),
    lvl: (l) => setAi(host.ai, l),
    truck: turnTruck,
    seat: (k) => { if (k === 'l0') chose0 = true; toggleSeat(k); },
    gather, keep: keepTruck,
    start: () => { if (game.state === 'menu') startRace(); },
    go() {},
    campaign: () => ctx.campaign.show(),
    home: () => ctx.home.toggle(true),
  };

  const key = (c) => input.pressed.has(c);
  let hadPads = input.pads.map(Boolean);
  // Plassen til kontroller 1 finnes alltid, for fjernkontrollen kan ta den. Slås kontrolleren av mens andre er med på Apple TV, er plassen
  // ute til noen trykker på OK, ellers venter de andre på en som er borte.
  function dropLost() {
    if (ctx.menu.each && hadPads[0] && !input.pads[0] && (input.pads.some(Boolean) || peersWhere(true).length)) { host.off.add('l0'); hadPads[0] = false; }
  }
  function hostMenu() {
    dropLost();
    const pads = padMenus(input), kb = keyboardSeatFree();
    // En kontroller som kobles til er med med en gang, også om plassen var tatt ut. På Apple TV må den som holder den trykke på OK først,
    // utenom når den tar over plassen til fjernkontrollen (k = 0).
    const { each } = ctx.menu;
    input.pads.forEach((p, k) => {
      if (!p || hadPads[k]) return;
      const out = host.off.has(`l${k}`), joins = !each || !!p.joined || (k === 0 && !out);
      if (joins === out) toggleSeat(`l${k}`);
    });
    hadPads = input.pads.map(Boolean);
    // P tar tastaturets andre spiller ut eller med: spiller 2, eller spiller 5 når tastaturet har egen plass.
    if (key('KeyP')) toggleSeat(kb ? `l${KEYBOARD_SEAT}` : 'l1');
    fitAi(); // en kontroller eller fjernspiller kan ha tatt en plass
    if (!menuKeys(ctx, pads)) return;
    if (key('KeyK')) input.bridge?.forget();
    if (key('KeyN') || key('KeyV')) setAi(host.ai + (key('KeyN') ? 1 : 0), host.lvl + (key('KeyV') ? 1 : 0));
    pads.forEach((p, k) => {
      if (p.leave && !each) toggleSeat(`l${k}`);
      if (p.truck) turnOwn(`l${k}`, p.truck);
    });
    for (const [k, keys] of Object.entries(layoutFor(players()))) {
      const d = turnKeys(input, keys);
      if (d) turnOwn(`l${k}`, d);
    }
    moveMenu(ctx);
  }

  // Det oppsettskjermen viser hos verten.
  function hostView() {
    const slots = lobbySlots(), trucks = lobbyTrucks(slots), looks = lobbyLooks(slots), keys = layoutFor(slots);
    const device = (s) => {
      const pad = input.padInfo(s.k)?.name;
      if (s.kind === 'peer') return s.pad ? 'Telefon' : 'Egen skjerm';
      return keys[s.k] ? keysText(keys[s.k], pad, platform.keyboard) : pad || 'Kontroller';
    };
    const outName = (s) => {
      if (s.kind === 'peer' || input.pads[s.k]) return device(s);
      if (!platform.keyboard) return 'Denne skjermen';
      return keys[1 - s.k] && !input.pads[1 - s.k] ? 'Den andre på tastaturet' : 'Tastatur';
    };
    const turn = (s) => (s.kind === 'peer' ? null : input.pads[s.k] || !keys[s.k] ? ['', '□'] : platform.keyboard ? keys[s.k].turn : ['', '']);
    const h = host, together = !!ctx.home?.together || h.peers.size > 0;
    const join = platform.hostJoin({ peers: h.peers.size, together });
    return {
      title: together || join.menu ? 'Spill sammen' : 'Raskt løp', setup: h.setup, ai: countAi(slots), maxAi: MAX_PLAYERS - players().length, lvl: h.lvl,
      slots: slots.map((s, i) => (s.kind === 'ai' ? { kind: 'bot', name: `Bot ${s.k + 1}`, device: 'Datastyrt', truck: trucks[i], look: looks[i] }
        : { kind: s.kind, key: seatKey(s), name: `Spiller ${i + 1}`, device: device(s), truck: trucks[i], look: looks[i], owner: wanted(s)?.owner, keys: turn(s), removable: true, screen: s.kind === 'peer' && !s.pad })),
      out: seats().filter((s) => h.off.has(seatKey(s))).map((s) => ({
        key: seatKey(s), name: outName(s), hint: s.kind === 'peer' ? '' : input.pads[s.k] ? 'L2' : s.k ? 'P' : '',
      })),
      join: join.menu, bar: join.bar,
      start: slots.length ? startText(ctx, 'START') : 'Ingen er med ennå',
      waiting: !slots.length,
    };
  }

  // ---------- Simulering ----------
  function inputOf(i) {
    const s = host.slots[i];
    if (!s) return IDLE;
    if (s.kind === 'local') return host.plan && i === 0 ? soloInput(s.k) : input.player(s.k);
    if (s.kind === 'ai') return host.ais[i].input(game, i); // også under nedtellingen (rakettstart)
    const p = host.peers.get(s.id);
    return p ? takeInput(p, performance.now()) : IDLE;
  }

  // Er knappen for «start på nytt» holdt inne lenge nok? held er sekundene så langt, eller null til den er sluppet: den kan være nede
  // fra START, eller fra forrige gang.
  let held = null;
  function wantsRestart() {
    if (!input.restartHeld) { held = 0; return false; }
    if (held === null) return false;
    if (!held) ctx.toast?.('Hold inne for å starte på nytt');
    held += DT;
    return held >= RESTART_HOLD;
  }

  let lastInputs = [IDLE, IDLE];
  function simStep() {
    input.poll();
    if (input.anyPress) sound.unlock();

    const panel = openPanel(ctx);
    if (panel) { if (!racing(game)) panel.nav(input.menuNav(), input.confirmPressed(game.state !== 'finished', game.state !== 'finished' || game.stateTime > CROSS_AFTER), input.menuBack(game.state !== 'finished')); }
    else if (game.state === 'menu') hostMenu();
    else if (game.state === 'finished' && game.stateTime > 1.2) {
      if (input.confirmPressed(false, game.stateTime > CROSS_AFTER)) startRace();
      else if (input.menuBack(false)) goMenu();
    }
    if (!panel && game.waiting && (key('Enter') || key('NumpadEnter') || input.pads.some((p, k) => input.menuPad(k).options && done((s) => s.kind === 'local' && s.k === k)))) conclude();
    // Et kampanjeløp som er i mål er lagret, og da eier resultatskjermen Esc.
    if (input.backPressed() && (host.plan ? racing(game) : game.state !== 'menu')) goMenu();
    if (host.plan && !panel && racing(game) && wantsRestart()) ctx.campaign.restart();

    lastInputs = game.trucks.map((_, i) => {
      const x = inputOf(i);
      return host.assists[i]?.input(game, x) ?? x;
    });
    host.boss?.step(game);
    wait(lastInputs);
    game.step(lastInputs);
    const [end] = game.events.filter((e) => e.type === 'finish' && e.wait && onScreen(host.slots[e.truck]));
    if (end) ctx.toast?.(`Løpet varer til alle er i mål. ${platform.keys?.end ?? (platform.keyboard ? 'Enter' : input.pads.some(Boolean) ? '☰' : '«Avslutt»')} avslutter det`, 4000);
    ctx.emit(game.events, game.seed, game.trucks.length, game.time);
    if (host.plan) ctx.campaign[game.state === 'finished' ? 'finished' : 'racing'](); // etter emit, så vrak og stilpoeng fra dette steget er telt
    const screens = peersWhere(false).length;
    if (screens) host.log.add(game.events);
    buzzPads(game.events);
    game.events.length = 0;

    // 30 øyeblikksbilder i sekundet til fjernspillerne med egen skjerm, i én sending utenom kontrollerne.
    if (ctx.net && screens && game.state !== 'menu' && ++host.step % 2 === 0) {
      const s = game.snapshot();
      s.ev = host.log.take();
      const not = peersWhere(true).map((p) => p.id);
      ctx.net.send({ t: 'snap', s, ...(not.length && { not }) });
    }
    if (ctx.net && ++tick % PADST_EVERY === 0) tellPads();
  }

  // Vibrasjon til telefonene som er involvert i hendelsene.
  function buzzPads(events) {
    for (const e of events) {
      for (const r of rumbleFor(e)) {
        host.slots.forEach((s, i) => {
          if (s.pad && (r.truck == null || r.truck === i) && host.peers.has(s.id)) ctx.net.send({ t: 'buzz', to: s.id, s: r.strong, w: r.weak, ms: r.ms });
        });
      }
    }
  }

  const trucksWhere = (test) => host.slots.flatMap((s, i) => (test(s) ? [i] : []));
  const localTrucks = () => trucksWhere((s) => s.kind === 'local');
  const ownTrucks = () => trucksWhere(onScreen); // de som har rute og lyd på denne skjermen
  return {
    state: host, handlers: { message: hostMessage }, act, setAi, step: simStep, again: startRace, toMenu: goMenu, conclude: endBy, startPlan, soloTruck, holdSolo, mate, toggleMate, turnTruck, sendLobby,
    menuView: () => (inSetup() ? hostView() : null),
    get setup() { return ctx.campaign?.open ? { seed: ctx.campaign.seed } : host.setup; },
    get campaign() { return host.plan; },
    bots: () => countAi(host.slots),
    views() {
      // Bak menyen holder det med ett bilde av startstreken.
      const all = game.trucks.slice(0, game.state === 'menu' ? 1 : undefined).map((_, i) => i);
      const own = platform.ownViews || host.plan ? ownTrucks() : [];
      return own.length ? own : all;
    },
    listeners: () => ownTrucks().filter((i) => i < game.trucks.length),
    throttles: () => lastInputs.map((x) => x.throttle), // gassen er kjent for alle trucker
    firstTruck: () => host.slots.findIndex((s) => s.kind === 'local' && s.k === 0),
    // Kontrollerne som hører til en truck (null = alle truckene).
    padsFor(truck) {
      return localTrucks().filter((i) => truck == null || i === truck).flatMap((i) => (host.plan && i === 0 ? soloPads() : [host.slots[i].k]));
    },
  };
}
