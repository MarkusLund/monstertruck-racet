import { Game, mulberry, DT, MAX_PLAYERS, barricadeHalfWidth } from './game.js';
import { Input, PAD_SLOTS, KEYBOARD_SEAT, SOLO_KEYS, keyboardLayout } from './input.js';
import { JoyconBridge } from './joycon.js';
import { rumbleFor } from './rumble.js';
import { Renderer, layoutViews } from './render.js';
import { Sound } from './sound.js';
import { groundHeight } from './terrain.js';
import { deckAt } from './track.js';
import { EventLog, EventReader } from './evlog.js';
import { Net, lerpSnapshot } from './net.js';
import { loadRecords, submitTime } from './records.js';
import { RaceCenter } from './racecenter.js';
import { PlayerHud } from './hud.js';
import { RaceStats, fmtTime } from './stats.js';
import { Interpolator } from './interp.js';
import { renderMoves } from './moves.js';
import { createAI, LEVELS } from './ai.js';
import { Menu } from './menu.js';
import { newSetup, mergeSetup, raceSeed, suggestSeeds, assignTrucks, nextTruck, isTruck } from './setup.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const input = new Input(window);
// Spillet har sin egen tilfeldighetsstrøm, så banen ikke avhenger av hvor mange tilfeldige tall tegningen har brukt.
const base = Math.floor(Math.random() * 2 ** 31);
const game = new Game(mulberry(base));
const renderer = new Renderer(canvas);
const sound = new Sound();
const stats = new RaceStats(); // triks, vrak og rundetider, telt fra hendelsene
const interp = new Interpolator(); // jevn bevegelse på skjermer over 60 Hz (bare hos verten i sanntid)

const params = new URLSearchParams(location.search);
// ?manual=1 slår av sanntidssteg så automatiske tester kan styre tiden selv.
const manual = params.has('manual');
const room = params.get('room') || 'main';
// Maskinen som kjører spillet (localhost) er verten. Alle andre (LAN-adresse eller tunnel) er fjernspillere.
const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const role = params.get('role') || (isLocal ? 'host' : 'client');
const online = !manual || params.has('room');
// Joy-Con 2 via UDP-broen i dev-serveren (bare på verts-maskinen, der kontrollerne sitter).
if (!manual && isLocal) input.bridge = new JoyconBridge();
// ?watch gjør en fjernskjerm til ren tilskuer (f.eks. en TV): den tar aldri en plass i løpet.
const watch = role === 'client' && params.has('watch');
// ?restart nullstiller spillet som kjører på Cloudflare (sendes én gang, og fjernes fra adressen så en ny innlasting ikke gjør det igjen).
let restart = role === 'client' && params.has('restart');
if (restart) {
  params.delete('restart');
  history.replaceState(null, '', location.pathname + (params.size ? `?${params}` : '') + location.hash);
}
document.body.classList.toggle('client', role === 'client');

// Fast id for denne nettleseren, så spillserveren gir oss tilbake samme truck etter en ny innlasting eller ny tilkobling.
function playerId() {
  const fresh = () => crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  try {
    let id = localStorage.getItem('monstertruck-pid');
    if (!id) localStorage.setItem('monstertruck-pid', (id = fresh()));
    return id;
  } catch { return fresh(); }
}

const COLORS = ['#ff6a50', '#5aa2ff', '#4fd36a', '#ffc83a', '#b678ff'];
const COLOR_NAMES = ['rød', 'blå', 'grønn', 'gul', 'lilla'];
const IDLE = { throttle: 0, steer: 0, brake: 0, jump: false };
const esc = (x) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function resize() {
  const r = canvas.getBoundingClientRect();
  renderer.resize(Math.max(2, Math.round(r.width)), Math.max(2, Math.round(r.height)));
}
window.addEventListener('resize', resize);
// Safari kan ha ferdig layout først etter at scriptet har kjørt, og dpr endres når vinduet flyttes mellom skjermer.
if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
window.matchMedia?.(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener?.('change', resize);
resize();

// ---------- Vert: kjører hele spillet, fjernspillere sender bare input ----------
// Valgene fra forrige gang (bane, runder, boter, nivå, trucker og om spiller 2 er med) ligger i nettleseren.
const SAVE_KEY = 'monstertruck.setup.v1';
const saved = (() => { try { const v = JSON.parse(localStorage.getItem(SAVE_KEY)); return v && typeof v === 'object' ? v : {}; } catch { return {}; } })();
function save(changes) {
  Object.assign(saved, changes);
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(saved)); } catch { /* ingen lagring */ }
}
const savedInt = (v, max, fallback) => (Number.isInteger(v) ? clamp(v, 0, max) : fallback);

// ?ai=N og ?lvl=N setter AI-valget fra adressen (standard: det som ble brukt sist, ellers 1 motstander på nivå Middels).
const aiParam = (key, max, fallback) => { const v = Number(params.get(key)); return params.has(key) && Number.isInteger(v) ? clamp(v, 0, max) : fallback; };
const host = {
  off: new Set(saved.alone === true ? ['l1'] : []), peers: new Map(), slots: [], info: null, log: new EventLog(), step: 0,
  ai: aiParam('ai', MAX_PLAYERS - 1, savedInt(saved.ai, MAX_PLAYERS - 1, 1)), lvl: aiParam('lvl', LEVELS.length - 1, savedInt(saved.lvl, LEVELS.length - 1, 1)), ais: [],
  setup: mergeSetup(newSetup(base), saved.setup), // bane og runder
  trucks: new Map(Object.entries(saved.trucks || {})), // ønsket truck per lokal plass (nøkkel fra seatKey)
};

// Er alle fire kontrollerne (f.eks. Joy-Con) koblet til, blir tastaturet en egen spiller 5 og kontrollerne tar plass 1–4.
const keyboardSeatFree = () => input.pads.every(Boolean);
// Tastene følger hvem som er med. Har tastaturet egen plass, har spiller 1–2 ingen taster selv om spiller 5 er tatt ut.
const layoutFor = (slots) => keyboardLayout(keyboardSeatFree() ? [KEYBOARD_SEAT] : slots.filter((s) => s.kind === 'local').map((s) => s.k), (k) => !!input.pads[k]);
const seatKey = (s) => (s.kind === 'local' ? `l${s.k}` : `p${s.id}`);

// Alle som kan være med i løpet, i plassrekkefølge: spiller 1–2 (tastatur og/eller kontroller 1–2), kontroller 3–4,
// tastaturet som spiller 5 og fjernspillere. Spillere som er tatt ut i menyen ligger i host.off (nøkkel fra seatKey).
function seats() {
  const list = [{ kind: 'local', k: 0 }, { kind: 'local', k: 1 }];
  for (let k = 2; k < PAD_SLOTS; k++) if (input.pads[k]) list.push({ kind: 'local', k });
  if (keyboardSeatFree()) list.push({ kind: 'local', k: KEYBOARD_SEAT });
  for (const p of host.peers.values()) if (!p.watch) list.push({ kind: 'peer', id: p.id });
  return list;
}
const players = () => seats().filter((s) => !host.off.has(seatKey(s))).slice(0, MAX_PLAYERS);

function lobbySlots() {
  const slots = players();
  // AI-motstandere fyller opp ledige plasser etter lokale og online spillere.
  const bots = Math.min(host.ai, MAX_PLAYERS - slots.length);
  for (let k = 0; k < bots; k++) slots.push({ kind: 'ai', k });
  return slots;
}

// Truckene i lobbyen, i plassrekkefølge. Ingen kjører samme truck, og botene tar de som er igjen.
const wanted = (s) => (s.kind === 'local' ? host.trucks.get(seatKey(s)) : s.kind === 'peer' ? host.peers.get(s.id)?.truck : null) ?? null;
const lobbyTrucks = (slots) => assignTrucks(slots.map(wanted));

// Blar en spiller til neste (1) eller forrige (-1) ledige truck.
function turnTruck(key, dir) {
  const slots = lobbySlots(), i = slots.findIndex((s) => s.kind !== 'ai' && seatKey(s) === key);
  if (i < 0) return;
  const now = lobbyTrucks(slots), truck = nextTruck(now[i], dir, now.filter((_, k) => k !== i && slots[k].kind !== 'ai'));
  if (slots[i].kind === 'peer') host.peers.get(slots[i].id).truck = truck;
  else { host.trucks.set(key, truck); save({ trucks: Object.fromEntries(host.trucks) }); }
  sendLobby();
}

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
  if (!net) return;
  const slots = host.slots.length ? host.slots : lobbySlots(), trucks = lobbyTrucks(slots);
  for (const p of host.peers.values()) {
    const you = slots.findIndex((s) => s.kind === 'peer' && s.id === p.id);
    net.send({ t: 'lobby', to: p.id, you, n: slots.length, state: game.state, ai: countAi(slots), lvl: host.lvl, set: host.setup, trucks });
  }
}

function startRace() {
  const planned = lobbySlots();
  if (!planned.length) return;
  host.slots = planned;
  // Tastene ligger fast gjennom løpet, selv om en kontroller faller ut.
  input.keys = layoutFor(planned);
  game.start(host.slots.length, raceSeed(host.setup, game.rand), { laps: host.setup.laps, models: lobbyTrucks(planned) });
  host.log.clear();
  host.ais = host.slots.map((s, i) => (s.kind === 'ai' ? createAI(game.seed, i, host.lvl) : null));
  const ai = countAi(host.slots);
  host.slots.forEach((s, i) => { if (s.kind === 'peer') net?.send({ t: 'assign', to: s.id, slot: i, ai }); });
  for (const p of host.peers.values()) {
    if (!p.watch && !host.slots.some((s) => s.kind === 'peer' && s.id === p.id)) net?.send({ t: 'full', to: p.id });
  }
}

function goMenu() {
  game.toMenu();
  host.slots = [];
  sendLobby();
}

function hostMessage(m) {
  if (m.t === 'peer') {
    if (m.open) host.peers.set(m.id, { id: m.id, input: IDLE });
    else { host.peers.delete(m.id); host.off.delete(`p${m.id}`); }
    if (game.state === 'menu') sendLobby();
    else if (m.open) net.send({ t: 'lobby', to: m.id, you: -1, n: game.trucks.length, state: game.state, ai: countAi(host.slots), lvl: host.lvl });
  } else if (m.t === 'watch') {
    const p = host.peers.get(m.from);
    if (p) { p.watch = true; if (game.state === 'menu') sendLobby(); }
  } else if (m.t === 'ai') {
    if (game.state === 'menu' && Number.isFinite(m.n) && Number.isFinite(m.lvl)) setAi(m.n, m.lvl);
  } else if (m.t === 'set') {
    if (game.state === 'menu') setSetup(m.set);
  } else if (m.t === 'truck') {
    const p = host.peers.get(m.from);
    if (!p || game.state !== 'menu') return;
    if (isTruck(m.m)) { p.truck = m.m; sendLobby(); } else if (m.d === 1 || m.d === -1) turnTruck(`p${m.from}`, m.d);
  } else if (m.t === 'in') {
    const p = host.peers.get(m.from);
    if (p && Number.isFinite(m.th) && Number.isFinite(m.st)) p.input = { throttle: clamp(m.th, 0, 1), steer: clamp(m.st, -1, 1), brake: clamp(+m.br || 0, 0, 1), jump: !!m.jp };
  }
}

// ---------- Klient: viser verten sitt spill fra egen truck ----------
const client = { status: 'connecting', id: null, slot: null, prev: null, cur: null, curTime: 0, sentAt: 0, sent: '', buf: [], rq: 0, gaps: [], dry: 0, ai: 0, lvl: 1, rdy: null, setup: null, trucks: [], n: 0, cloud: false, picked: false, events: new EventReader() };

function clientMessage(m) {
  if (m.t === 'hello' || m.t === 'host') client.events.reset();
  if (m.t === 'hello') {
    client.id = m.id;
    client.status = m.host ? 'lobby' : 'nohost';
    if (watch) net.send({ t: 'watch' });
    if (m.host) wishTruck();
    if (restart && m.host) { restart = false; net.send({ t: 'restart' }); }
  }
  else if (m.t === 'host') { client.status = 'lobby'; if (watch) net.send({ t: 'watch' }); wishTruck(); }
  else if (m.t === 'hostgone') { client.status = 'nohost'; client.cur = client.prev = null; client.buf = []; }
  else if (m.t === 'lobby') {
    client.slot = m.you >= 0 ? m.you : null;
    client.ai = savedInt(m.ai, MAX_PLAYERS - 1, 0);
    client.lvl = savedInt(m.lvl, LEVELS.length - 1, 1);
    client.n = savedInt(m.n, MAX_PLAYERS, 0);
    client.rdy = Array.isArray(m.rdy) ? m.rdy : null; // bare Cloudflare-serveren sender klar-status; relayen gjør ikke det
    if (client.rdy) client.cloud = true;
    if (m.state === 'menu') lobbySetup(m);
    client.status = m.state === 'menu' ? 'lobby' : 'spectate';
    if (m.state === 'menu') {
      client.cur = client.prev = null;
      client.buf = [];
      if (game.state !== 'menu') game.toMenu();
    }
  } else if (m.t === 'assign') { client.slot = m.slot; client.ai = m.ai || 0; client.status = 'playing'; }
  else if (m.t === 'full') client.status = 'full';
  else if (m.t === 'snap') {
    client.prev = client.cur || m.s;
    client.cur = m.s;
    const arrived = performance.now();
    if (client.curTime) { client.gaps.push(arrived - client.curTime); if (client.gaps.length > 300) client.gaps.shift(); }
    client.curTime = arrived;
    // Jitterbuffer: tegn et par øyeblikksbilder bak, så uregelmessig nettverk ikke gir hakking.
    const last = client.buf[client.buf.length - 1];
    if (last && (last.s.seed !== m.s.seed || m.q <= last.q)) client.buf = [];
    client.buf.push({ q: m.q, s: m.s });
    if (client.buf.length > 12) client.buf.shift();
    if (client.buf.length === 1) client.rq = m.q;
    if (client.slot !== null && client.status !== 'full') client.status = 'playing';
    else if (client.slot === null && client.status === 'lobby') client.status = 'spectate';
    raceEvents(client.events.read(m.s.ev), m.s.seed, m.s.n, m.s.tm);
  }
}

// Ønsker seg trucken vi kjørte sist. Er den opptatt, gir verten eller serveren oss en annen.
function wishTruck() { if (!watch && isTruck(saved.me)) net.send({ t: 'truck', m: saved.me }); }

// Banen og truckene i lobbyen. Er rommet nytt og vi er først inn, legger vi inn valgene fra sist.
function lobbySetup(m) {
  client.setup = m.set ? mergeSetup(newSetup(), m.set) : null;
  client.trucks = Array.from({ length: client.n }, (_, i) => (isTruck(m.trucks?.[i]) ? m.trucks[i] : i));
  if (client.picked && client.slot !== null) { client.picked = false; save({ me: client.trucks[client.slot] }); }
  if (!m.fresh || client.slot !== 0 || watch || !saved.setup) return;
  net.send({ t: 'set', set: saved.setup });
  net.send({ t: 'ai', n: savedInt(saved.ai, MAX_PLAYERS - 1, 1), lvl: savedInt(saved.lvl, LEVELS.length - 1, 1) });
}

// Alt som skal reagere på hendelsene fra simuleringen, likt hos verten (etter hvert steg) og hos en klient (per øyeblikksbilde).
// Frø, antall trucker og klokke er de som gjaldt da hendelsene skjedde (en klient viser spillet litt på etterskudd).
function raceEvents(events, seed, n, time) {
  stats.sync(seed, n, time);
  for (const e of events) {
    sound.event(e); // lyden plasseres etter avstand og retning fra lytterne
    renderer.fx.onEvent(e, game);
    feel(e);
    const note = stats.event(e, time);
    if (note) huds.find((h) => h.ti === note.truck)?.show(note);
  }
}

// Vibrasjon på kontrollerne til de lokale spillerne som er involvert i hendelsen.
function feel(e) {
  for (const r of rumbleFor(e)) {
    let ks;
    if (role === 'host') {
      const own = (i) => (host.slots[i]?.kind === 'local' ? [host.slots[i].k] : []);
      ks = r.truck == null ? host.slots.flatMap((_, i) => own(i)) : own(r.truck);
    } else {
      ks = r.truck == null || r.truck === client.slot ? [0, 1] : [];
    }
    for (const k of ks) input.rumble(k, r.strong, r.weak, r.ms);
  }
}

let net = null;
if (online && role === 'host') {
  net = new Net('host', room, { message: hostMessage });
  // Adressene hentes med jevne mellomrom, så en ngrok-tunnel som startes senere dukker opp av seg selv.
  const loadInfo = () => fetch('/api/info').then((r) => r.json()).then((i) => { host.info = i; }).catch(() => {});
  loadInfo();
  setInterval(loadInfo, 5000);
} else if (online) {
  net = new Net('client', room, {
    open() { client.status = 'lobby'; },
    close() { client.status = 'connecting'; },
    message: clientMessage,
  }, watch ? null : playerId());
}

// ---------- Oppsettskjermen ----------
const cloudLobby = () => client.status === 'lobby' && !!client.rdy;
// Klienten viser endringen med en gang, og lobby-meldingen som kommer tilbake er fasiten.
const act = role === 'host' ? {
  set: setSetup,
  ai: (n) => setAi(clamp(n, 0, MAX_PLAYERS - players().length), host.lvl),
  lvl: (l) => setAi(host.ai, l),
  truck: turnTruck,
  seat: toggleSeat,
  start: () => { if (game.state === 'menu') startRace(); },
  go() {},
} : {
  set(patch) { client.setup = mergeSetup(client.setup, patch); net?.send({ t: 'set', set: patch }); save({ setup: client.setup }); },
  ai(n) { client.ai = clamp(n, 0, MAX_PLAYERS - 1); sendAi(); },
  lvl(l) { client.lvl = l; sendAi(); },
  truck(_, d) { client.picked = true; net?.send({ t: 'truck', d }); },
  seat() {},
  start: () => net?.send({ t: 'ready' }),
  go: () => net?.send({ t: 'go' }),
};
act.music = () => toast(sound.toggleMusic() ? 'Musikk på' : 'Musikk av');
function sendAi() { net?.send({ t: 'ai', n: client.ai, lvl: client.lvl }); save({ ai: client.ai, lvl: client.lvl }); }
const menu = new Menu($('menu'), act);

const key = (c) => input.pressed.has(c);
const padMenus = () => input.pads.map((_, k) => input.menuPad(k));

// Tastene og knappene som er like for verten og spillerne i en nettlobby. Gir false når hjelpesiden er åpen og eier tastene.
function menuKeys(pads) {
  const help = key('KeyH') || pads.some((p) => p.help);
  if (menu.helpOpen) {
    if (help || input.menuBack() || input.confirmPressed()) menu.toggleHelp(false);
    return false;
  }
  if (help) { menu.toggleHelp(true); return false; }
  menu.nav(input.menuNav());
  if (menu.view && (key('KeyR') || pads.some((p) => p.deal))) menu.deal();
  return true;
}

// Tastene som blar i truckene for et tasteoppsett: 1 = neste, -1 = forrige.
const turnKeys = ({ truck: [prev, next] }) => (key(next) ? 1 : 0) - (key(prev) ? 1 : 0);
let hadPads = input.pads.map(Boolean);
function hostMenu() {
  const pads = padMenus(), kb = keyboardSeatFree();
  // En kontroller som kobles til er med med en gang, også om plassen var tatt ut.
  input.pads.forEach((p, k) => { if (p && !hadPads[k] && host.off.has(`l${k}`)) toggleSeat(`l${k}`); });
  hadPads = input.pads.map(Boolean);
  // P tar tastaturets andre spiller ut eller med: spiller 2, eller spiller 5 når tastaturet har egen plass.
  if (key('KeyP') && !menu.helpOpen) toggleSeat(kb ? `l${KEYBOARD_SEAT}` : 'l1');
  fitAi(); // en kontroller eller fjernspiller kan ha tatt en plass
  if (!menuKeys(pads)) return;
  if (key('KeyK')) input.bridge?.forget();
  if (key('KeyN') || key('KeyV')) setAi(host.ai + (key('KeyN') ? 1 : 0), host.lvl + (key('KeyV') ? 1 : 0));
  pads.forEach((p, k) => {
    if (p.leave) toggleSeat(`l${k}`);
    if (p.truck) turnTruck(`l${k}`, p.truck);
  });
  for (const [k, keys] of Object.entries(layoutFor(players()))) {
    const d = turnKeys(keys);
    if (d) turnTruck(`l${k}`, d);
  }
  if (input.confirmPressed()) startRace();
}

function clientMenu() {
  const pads = padMenus();
  if (!menuKeys(pads)) return;
  if (key('KeyN')) { client.ai = (client.ai + 1) % (MAX_PLAYERS - (client.n - client.ai) + 1); sendAi(); }
  if (key('KeyV')) act.lvl((client.lvl + 1) % LEVELS.length);
  const d = turnKeys(SOLO_KEYS) || pads.map((p) => p.truck).find(Boolean);
  if (d) act.truck(null, d);
  if (cloudLobby()) {
    if (input.confirmPressed()) act.start();
    if (key('KeyS')) act.go();
  }
}

const inLobby = () => role === 'client' && client.status === 'lobby' && !watch && !!client.setup;

// Banen bak menyen følger valget. Å bygge en bane tar litt tid, så vi venter til markøren har stått stille et øyeblikk.
const PREVIEW_WAIT = 350;
let previewWant = null, previewAt = 0;
function previewTrack(setup, now) {
  const want = setup.seed ?? (setup.biome && suggestSeeds(setup)[0]);
  if (want === previewWant && now - previewAt > PREVIEW_WAIT) { if (want !== null && want !== game.seed) game.newRace(want); return; }
  if (want !== previewWant) { previewWant = want; previewAt = now; }
}

// ---------- Simulering (vert) ----------
let lastInputs = [IDLE, IDLE];
function simStep() {
  input.poll();
  if (input.pressed.size || input.padEdges.size) sound.unlock();

  if (game.state === 'menu') hostMenu();
  else if (game.state === 'finished' && game.stateTime > 1.2) {
    if (input.confirmPressed(false)) startRace();
    else if (input.menuBack()) goMenu();
  }
  if (input.backPressed() && game.state !== 'menu') goMenu();

  lastInputs = game.trucks.map((_, i) => {
    const s = host.slots[i];
    if (!s) return IDLE;
    if (s.kind === 'local') return input.player(s.k);
    if (s.kind === 'ai') return host.ais[i].input(game, i); // også under nedtellingen (rakettstart)
    return host.peers.get(s.id)?.input || IDLE;
  });
  game.step(lastInputs);
  raceEvents(game.events, game.seed, game.trucks.length, game.time);
  if (host.peers.size) host.log.add(game.events);
  game.events.length = 0;

  // 30 øyeblikksbilder i sekundet til fjernspillerne.
  if (net && host.peers.size && game.state !== 'menu' && ++host.step % 2 === 0) {
    const s = game.snapshot();
    s.ev = host.log.take();
    net.send({ t: 'snap', s });
  }
}

function clientInput() {
  // Fjernspilleren har egen maskin og hele tastaturet, og kan bruke hvilken som helst av de to første kontrollerne.
  const a = input.player(0), b = input.player(1);
  return { th: Math.max(a.throttle, b.throttle), st: clamp(a.steer + b.steer, -1, 1), br: Math.max(a.brake, b.brake), jp: a.jump || b.jump };
}

let snapDelay = 3, delayAt = 0;
// Bufferdybden følger jitteren: p95 av gapene mellom snapshots bestemmer hvor langt bak vi spiller (2–5 snapshots).
function updateSnapDelay(now) {
  if (now - delayAt < 1000 || client.gaps.length < 40) return;
  delayAt = now;
  const g = client.gaps.slice().sort((x, y) => x - y);
  const want = clamp(1 + g[Math.floor(g.length * 0.95)] / 33.3, 2, 5);
  snapDelay += clamp(want - snapDelay, -0.25, 0.5);
}
function clientStep(now, dt) {
  input.poll();
  if (input.pressed.size || input.padEdges.size) sound.unlock();
  if (net && inLobby()) clientMenu();
  else if (net && !watch && client.status === 'playing' && game.state === 'finished') {
    if (input.confirmPressed(false)) net.send({ t: 'start' });
    else if (input.menuBack()) net.send({ t: 'menu' }); // tilbake til oppsettet, for alle i rommet
  }
  const inp = clientInput();
  lastInputs = [{ throttle: inp.th, steer: inp.st }];
  const key = `${inp.th.toFixed(2)}|${inp.st.toFixed(2)}|${inp.br.toFixed(2)}|${inp.jp ? 1 : 0}`;
  if (net && (key !== client.sent || now - client.sentAt > 100)) {
    client.sent = key;
    client.sentAt = now;
    net.send({ t: 'in', th: inp.th, st: inp.st, br: inp.br, jp: inp.jp });
  }
  const buf = client.buf;
  if (buf.length) {
    updateSnapDelay(now);
    const newest = buf[buf.length - 1].q, oldest = buf[0].q;
    const err = newest - snapDelay - client.rq;
    if (Math.abs(err) > 6) client.rq = newest - snapDelay;
    else client.rq += dt * 30 * (1 + clamp(err * 0.15, -0.3, 0.3));
    if (client.rq >= newest) { client.rq = newest; client.dry++; }
    client.rq = Math.max(client.rq, oldest);
    const i = Math.min(buf.length - 1, Math.max(0, Math.floor(client.rq - oldest)));
    const a = buf[i], b = buf[Math.min(i + 1, buf.length - 1)];
    game.applySnapshot(lerpSnapshot(a.s, b.s, b === a ? 1 : clamp(client.rq - a.q, 0, 1)));
  }
}

// ---------- HUD ----------
// AI-trucks ligger sist, så de siste truckene er Bot 1, Bot 2 ...
function truckName(i) {
  const first = game.trucks.length - (role === 'host' ? countAi(host.slots) : client.ai);
  return i >= first ? `Bot ${i - first + 1}` : `Spiller ${i + 1}`;
}

const viewsEl = $('views'), stageEl = $('stage'), introEl = $('intro'), centerEl = $('racecenter');
const raceCenter = new RaceCenter(centerEl);
let huds = [];
let viewsKey = '';
function buildViews(views, center) {
  const rects = layoutViews(views.length);
  viewsEl.innerHTML = '';
  huds = views.map((ti, k) => {
    const r = rects[k];
    // Med fire ruter ligger tilskuerpanelet midt i krysset, så nederste rad får plassering og kort nederst i stedet.
    const cross = center && views.length === 4;
    const cls = [views.length > 2 && 'small', (views.length === 2 || views.length === 5) && 'narrow', cross && r.y > 0 && 'low', cross && r.x > 0 && r.y === 0 && 'right'];
    return new PlayerHud(viewsEl, ti, truckName(ti), r, cls.filter(Boolean).join(' '));
  });
}

// Tilskuer: en fjernskjerm som ikke er med i løpet (kom inn midt i et løp, løpet var fullt, eller ?watch). Den viser alle truckene.
function spectating() {
  return role === 'client' && (client.status === 'spectate' || client.status === 'full') && !!client.cur && game.state !== 'menu';
}

function currentViews() {
  if (role === 'client' && !spectating()) return [clamp(client.slot ?? 0, 0, game.trucks.length - 1)];
  // Bak menyen holder det med ett bilde av startstreken.
  return game.trucks.slice(0, game.state === 'menu' ? 1 : undefined).map((_, i) => i);
}

const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
const setClass = (el, cls) => { if (el.className !== cls) el.className = cls; };
const trackName = () => game.track.name || 'Ny bane';
const MENU_EVERY = 100, PANEL_EVERY = 33; // ms mellom hver gang menyen og minikartet oppdateres
let lastKey = '', menuAt = -Infinity, centerAt = -Infinity;
function updateBest() {
  const { best } = loadRecords();
  setText($('best'), best === null ? '' : `Rekord: ${fmtTime(best)}`);
}
updateBest();

// Kalles for hvert bilde. Bare det som følger trucken oppdateres hver gang, resten sjeldnere (force: alt nå).
function updateHud(views = currentViews(), now = performance.now(), force = true) {
  const spec = spectating();
  const playing = role === 'host' || spec || (client.status === 'playing' && !!client.cur);
  const showState = playing ? game.state : 'menu';
  const live = showState === 'countdown' || showState === 'racing';
  // Minikart og stilling midt på skjermen: alltid for tilskuere, og på vertens delte skjerm.
  const center = spec || (role === 'host' && views.length > 1);
  const showCenter = center && live;
  const key = `${views.join()}|${game.trucks.length}|${center}|${truckName(game.trucks.length - 1)}`;
  if (key !== viewsKey) { viewsKey = key; buildViews(views, center); }
  if (stageEl.className !== showState) {
    setClass(stageEl, showState);
    menuAt = centerAt = -Infinity;
  }
  setClass(centerEl, `n${views.length}${raceCenter.final ? ' final' : ''}${showCenter ? '' : ' hidden'}`);
  if (showCenter && (force || now - centerAt >= PANEL_EVERY)) {
    centerAt = now;
    raceCenter.update(game, { badge: spec ? (watch ? 'Tilskuer' : 'Tilskuer · du er med i neste løp') : '', join: joinText, name: truckName, now: force ? Infinity : now });
  }

  if (live || force) for (const h of huds) if (game.trucks[h.ti]) h.update(game.trucks[h.ti], game, stats, now, force);
  setText($timer, `Tid: ${fmtTime(game.state === 'finished' ? game.finishTime : game.time)}`);
  if (force || now - menuAt >= MENU_EVERY) { menuAt = now; updatePanels(views, spec, playing, showState, showCenter); }
}

const $timer = $('timer'), $status = $('status');
// Alt som bare endrer seg når noen gjør et valg eller løpet skifter fase: menyer, toppfelt og resultater.
function updatePanels(views, spec, playing, showState, showCenter) {
  // Med 3 eller 5 skjermer er én rute ledig: da flytter tid og «Bli med» dit, og toppfeltet fjernes så rutene blir større.
  document.body.classList.toggle('hud-cell', showCenter && (views.length === 3 || views.length === 5));
  setText($status, game.state === 'menu' ? 'Klar?' : game.state === 'finished' ? `${truckName(game.winner)} vant!` : trackName());
  const setup = role === 'host' ? game.state === 'menu' : showState === 'menu' && inLobby();
  document.body.classList.toggle('in-menu', setup);
  $('menu').classList.toggle('hidden', !setup);
  if (setup) {
    const view = role === 'host' ? hostView() : clientView();
    menu.render(view);
    game.setModels(view.slots.map((v) => v.truck)); // truckene på startstreken bak menyen er de som er valgt
  }
  else menu.toggleHelp(false);
  $('results').classList.toggle('hidden', showState !== 'finished');
  $('client-panel').classList.toggle('hidden', role !== 'client' || showState !== 'menu' || setup);
  setClass(introEl, showState === 'countdown' ? '' : 'hidden');
  if (showState === 'countdown') {
    setText($('intro-name'), trackName());
    setText($('intro-hint'), `${game.laps} ${game.laps === 1 ? 'runde' : 'runder'} · Rakettstart: trykk gassen rett før GO, og hold`);
  }

  if (role === 'client') renderClientPanel();
  if (showState === 'finished') renderResults(spec);
}

function renderResults(spec) {
  const rk = `${game.winner}|${game.seed}|${game.finishTime}`;
  if (lastKey === rk) return;
  lastKey = rk;
  $('winner-text').textContent = `${truckName(game.winner)} vant!`;
  $('winner-text').style.color = COLORS[game.winner];
  $('winner-time').textContent = `Tid: ${fmtTime(game.finishTime)}`;
  const rec = submitTime(game.seed, game.finishTime, game.laps);
  let recText = '';
  if (rec.newRecord) recText = 'NY REKORD!';
  else if (rec.newTrackRecord) recText = 'NY BANEREKORD!';
  setText($('record-text'), recText);
  $('record-text').classList.toggle('hidden', !recText);
  $('best-time').textContent = `Rekord: ${fmtTime(Math.min(rec.best ?? Infinity, game.finishTime))}`;
  updateBest();
  const fastest = stats.fastest();
  $('result-scores').innerHTML = game.order().map((t, i) => {
    const s = stats.trucks[t.id] || { tricks: 0, wrecks: 0, style: 0, best: null };
    const fast = s.best !== null && s.best === fastest && game.trucks.length > 1;
    return `<tr class="c${t.id}${i ? '' : ' first'}" style="--n:${i}"><td>${i + 1}.</td><td class="who">${truckName(t.id)}</td><td id="res-score-${t.id}">${esc(t.score)}</td>
      <td id="res-tricks-${t.id}">${esc(s.tricks)}</td><td id="res-wrecks-${t.id}">${esc(s.wrecks)}</td><td class="style">${esc(s.style)}</td>
      <td class="${fast ? 'fast' : ''}">${s.best === null ? '–' : fmtTime(s.best)}${fast ? '<small>raskest</small>' : ''}</td></tr>`;
  }).join('');
  const guest = role === 'client' && !client.cloud; // på samme nett er det verten som styrer
  $('again').innerHTML = spec ? 'Venter på neste løp …' : guest ? 'Verten starter neste løp' : 'Trykk <kbd>Enter</kbd> eller <kbd>✕</kbd> for å kjøre igjen';
  $('back').classList.toggle('hidden', spec || guest);
}

// Det oppsettskjermen viser hos verten.
// Hva en spiller styrer med: kontrolleren, tastene eller begge.
const keysText = ({ steer, leap }, pad) => (pad ? `${pad} eller ${steer.replace('Pil', 'pil')}` : `${steer} + ${leap}`);
let joinText = '';
function hostView() {
  const slots = lobbySlots(), trucks = lobbyTrucks(slots), keys = layoutFor(slots);
  const device = (s) => {
    const pad = input.padInfo(s.k)?.name;
    if (s.kind === 'peer') return 'Egen skjerm';
    return keys[s.k] ? keysText(keys[s.k], pad) : pad || 'Kontroller';
  };
  const outName = (s) => {
    if (s.kind === 'peer' || input.pads[s.k]) return device(s);
    return keys[1 - s.k] && !input.pads[1 - s.k] ? 'Den andre på tastaturet' : 'Tastatur';
  };
  const turn = (s) => (s.kind === 'peer' ? null : input.pads[s.k] || !keys[s.k] ? ['', '□'] : keys[s.k].turn);
  const h = host;
  const urls = h.info ? [...h.info.lan, h.info.public].filter(Boolean).map((u) => `<b>${esc(u)}</b>`).join(' &nbsp; ') : '';
  $('joininfo').innerHTML = urls ? `Bli med: ${urls}` : '';
  joinText = $('joininfo').textContent;
  return {
    setup: h.setup, ai: countAi(slots), maxAi: MAX_PLAYERS - players().length, lvl: h.lvl, music: sound.musicOn,
    slots: slots.map((s, i) => (s.kind === 'ai' ? { kind: 'bot', name: `Bot ${s.k + 1}`, device: 'Datastyrt', truck: trucks[i] }
      : { kind: s.kind, key: seatKey(s), name: `Spiller ${i + 1}`, device: device(s), truck: trucks[i], keys: turn(s), removable: true })),
    out: seats().filter((s) => h.off.has(seatKey(s))).map((s) => ({
      key: seatKey(s), name: outName(s), hint: s.kind === 'peer' ? '' : input.pads[s.k] ? '○' : s.k ? 'P' : '',
    })),
    join: !online ? '' : urls ? `Andre blir med ved å åpne ${urls}` : 'Henter adressen andre kan bli med på …',
    start: slots.length ? 'START <kbd>Enter</kbd> <kbd>✕</kbd>' : 'Ingen er med ennå',
    waiting: !slots.length,
  };
}

// Det samme hos en fjernspiller: i en nettlobby (Cloudflare) kan alle endre oppsettet, og på samme nett starter verten.
function clientView() {
  const { rdy, slot, n } = client, humans = n - client.ai, link = `${location.origin}/?room=${encodeURIComponent(room)}`;
  const mine = slot !== null && !!rdy?.[slot], pad = input.padInfo(0) || input.padInfo(1);
  return {
    setup: client.setup, ai: client.ai, maxAi: MAX_PLAYERS - humans, lvl: client.lvl, music: sound.musicOn, out: [],
    slots: client.trucks.map((truck, i) => (i >= humans ? { kind: 'bot', name: `Bot ${i - humans + 1}`, device: 'Datastyrt', truck }
      : { kind: 'peer', me: i === slot, key: `p${i}`, name: i === slot ? `Spiller ${i + 1} (deg)` : `Spiller ${i + 1}`, device: i !== slot ? '' : keysText(SOLO_KEYS, pad?.name), truck, keys: i !== slot ? null : pad ? ['', '□'] : SOLO_KEYS.turn, ready: rdy ? !!rdy[i] : undefined })),
    join: rdy ? `Send lenken til de andre: <b>${esc(link)}</b>` : '',
    start: !rdy ? 'Verten starter løpet' : humans <= 1 ? 'START <kbd>Enter</kbd> <kbd>✕</kbd>' : mine ? 'Vent litt likevel <kbd>Enter</kbd>' : 'Jeg er klar <kbd>Enter</kbd> <kbd>✕</kbd>',
    waiting: !rdy, go: !!rdy && humans > 1,
  };
}

function renderClientPanel() {
  const msgs = {
    connecting: 'Kobler til …',
    nohost: 'Venter på at verten åpner spillet …',
    lobby: watch ? 'Tilskuerskjerm. Løpet vises her når det starter.' : 'Koblet til!',
    spectate: watch ? 'Tilskuerskjerm. Et løp pågår, venter på bilder fra verten …' : 'Et løp pågår. Du blir med i neste løp.',
    full: 'Løpet er fullt (maks 5 spillere). Du blir med i neste løp hvis det er plass.',
    playing: 'Venter på data fra verten …',
  };
  setText($('client-status'), msgs[client.status] || '');
  const you = $('client-you');
  if (client.slot !== null) {
    setText(you, `Du er spiller ${client.slot + 1} (${COLOR_NAMES[client.slot]})`);
    you.className = `client-you c${client.slot}`;
  } else setText(you, '');
}

// Lyd: lytterne er truckene til spillerne foran denne skjermen. På delt skjerm panoreres hver spillers lyd mot sin
// del av skjermen. En tilskuer har ingen egen truck og hører alle litt.
const audioView = { listeners: [], pans: [], throttle: [] }; // gjenbrukes hvert bilde
function updateAudio(dt, views) {
  if (!sound.ctx) return;
  const { listeners, pans, throttle } = audioView;
  listeners.length = pans.length = throttle.length = 0;
  if (role === 'host') host.slots.forEach((s, i) => { if (s.kind === 'local' && i < game.trucks.length) listeners.push(i); });
  else if (client.slot !== null && client.status === 'playing' && !spectating()) listeners.push(client.slot);
  const rects = layoutViews(views.length);
  views.forEach((ti, k) => { pans[ti] = views.length > 1 ? (rects[k].x + rects[k].w / 2 - 0.5) * 1.2 : 0; });
  audioView.menu = role !== 'host' && (client.status === 'lobby' || client.status === 'nohost');
  // Gassen er kjent for alle trucker hos verten, men bare for vår egen hos en klient (resten anslås fra farten).
  if (role === 'host') lastInputs.forEach((x, i) => { throttle[i] = x.throttle; });
  else if (client.slot !== null) throttle[client.slot] = lastInputs[0]?.throttle;
  sound.update(dt, game, audioView);
}

// M slår musikken av og på (huskes i nettleseren). Lyden låses opp av første tastetrykk eller klikk.
let toastTimer = 0;
function toast(text) {
  const el = $('toast');
  setText(el, text);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1400);
}
window.addEventListener('keydown', (e) => {
  sound.unlock();
  if (e.code === 'KeyM' && !e.repeat) act.music();
});
window.addEventListener('pointerdown', () => sound.unlock());
const dbg = new URLSearchParams(location.search).has('debug') ? document.body.appendChild(Object.assign(document.createElement('pre'), { style: 'position:fixed;left:6px;bottom:6px;z-index:99;margin:0;padding:4px 6px;background:#000a;color:#8f8;font:11px monospace;pointer-events:none' })) : null;
let fpsN = 0, fpsT = performance.now(), fps = 0;
function updateDebug(now) {
  fpsN++;
  if (now - fpsT < 500) return;
  fps = Math.round(fpsN * 1000 / (now - fpsT)); fpsN = 0; fpsT = now;
  const g = client.gaps.slice().sort((x, y) => x - y);
  const pc = (p) => (g.length ? g[Math.min(g.length - 1, Math.floor(g.length * p))] : 0).toFixed(0);
  dbg.textContent = `fps ${fps}  dpr ${window.devicePixelRatio}  kvalitet ${(renderer.quality ?? 1).toFixed(2)}  canvas ${canvas.width}x${canvas.height}\nsnap-gap p50 ${pc(0.5)} p90 ${pc(0.9)} p99 ${pc(0.99)} ms  buffer ${client.buf.length}  forsinkelse ${snapDelay.toFixed(1)}  tomt ${client.dry}\nlyd ${sound.ctx ? sound.ctx.state : 'låst'}  ${sound.info(role === 'client' ? client.slot ?? 0 : 0)}`;
}

let acc = 0, last = performance.now(), clock = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  clock += dt;
  if (role === 'client') {
    clientStep(now, dt);
  } else if (!manual) {
    acc += dt;
    let n = 0;
    while (acc >= DT && n < 6) { interp.capture(game); simStep(); acc -= DT; n++; }
    if (n === 6) acc = 0;
  }
  const views = currentViews();
  if (!manual) renderer.adaptQuality(now);
  const smooth = !manual && role === 'host' && game.state !== 'menu';
  if (smooth) interp.apply(game, acc / DT);
  try { renderer.draw(game, dt, clock, views); } finally { if (smooth) interp.restore(); }
  updateHud(views, now, false);
  if (game.state === 'menu' && (role === 'host' || inLobby())) previewTrack(role === 'host' ? host.setup : client.setup, now);
  updateAudio(dt, views);
  if (dbg) updateDebug(now);
  requestAnimationFrame(frame);
}
document.querySelectorAll('.moves').forEach(renderMoves);
requestAnimationFrame(frame);
updateHud();

// Hooks for automated tests.
window.__game = {
  game, input, renderer, role, host, client, setAi, sound, stats, interp, menu,
  // Som advance, men uten å tegne mellom hvert steg (raskt nok for lange simuleringer).
  simulate(seconds) {
    const n = Math.round(seconds / DT);
    for (let i = 0; i < n; i++) simStep();
  },
  advance(seconds) {
    const n = Math.round(seconds / DT);
    for (let i = 0; i < n; i++) simStep();
    renderer.draw(game, DT, clock, currentViews());
    updateHud();
  },
  state() {
    return {
      state: game.state,
      winner: game.winner,
      time: game.time,
      countdown: game.countdown,
      coinsLeft: game.coins.filter((c) => !c.taken).length,
      trackLength: game.track.length,
      trucks: game.trucks.map((t) => ({
        x: t.x, z: t.z, theta: t.theta, speed: t.speed, score: t.score,
        lat: t.lat, s: t.s, dist: t.dist, lap: game.lap(t), place: game.place(t),
        onRoad: t.onRoad, wrongWay: t.wrongWay, offTime: t.offTime, rescue: t.rescue,
        y: t.y, ground: groundHeight(t.x, t.z), deck: deckAt(game.track, t.s), air: t.air, drift: t.drift, turbo: t.turbo, shield: t.shield, stun: t.stun, slick: t.slick, draft: t.draft, catchup: t.catchup, msg: t.msg,
        hop: t.hop, airTime: t.airTime, trick: t.trick, trickKind: t.trickKind, tricks: t.tricks, surface: t.surface, steerIn: t.steerIn,
      })),
      boxes: game.boxes.length,
      barricades: game.barricades.map((b) => ({ s: b.s, life: b.life })),
      projectiles: game.projectiles.length,
      oils: game.oils.length,
      mines: game.mines.length,
      wrecks: game.wrecks.map((w) => ({ s: w.s, lat: w.lat, crushed: w.crushed })),
      surfaces: game.track.surfaces,
      trackName: game.track.name,
      stats: stats.trucks.map(({ tricks, wrecks, style, laps, best }) => ({ tricks, wrecks, style, laps, best })),
      jumps: game.track.jumps,
      padList: game.track.pads,
      pads: [input.padInfo(0), input.padInfo(1)],
      triangles: renderer.renderer.info.render.triangles,
      net: { role, ai: host.ai, lvl: host.lvl, aiSlots: countAi(host.slots), clientAi: client.ai, peers: host.peers.size, slots: host.slots.length, direct: net ? net.direct : 0, clientStatus: client.status, clientSlot: client.slot, seed: game.seed },
    };
  },
  // Flytter en truck til avstand s langs banen (og sideforskyvning lat). `lap` = antall fullførte runder.
  teleport(i, s, lat = 0, lap = 0) {
    game.trucks[i].place(game.track, s, lat, lap * game.track.length + s);
  },
  // Fjerner item-bokser (boost-pads og eventuelt ramper) så fysikktester ikke forstyrres av tilfeldige power-ups.
  quiet(keepJumps = false) {
    game.boxes.forEach((b) => { b.cooldown = 1e9; });
    game.track.pads = [];
    game.track.surfaces = [];
    game.track.wrecks = [];
    game.wrecks = [];
    if (!keepJumps) game.track.jumps = [];
  },
  addBarricade(s) {
    const p = game.track.pts[Math.round(s / 2) % game.track.count];
    game.barricades.push({ s, x: p.x, z: p.z, theta: Math.atan2(p.tz, p.tx), lat: 0, halfWidth: barricadeHalfWidth(game.track, s), life: 14, hit: false });
  },
  // Bilvrak på veien, på tvers av kjøreretningen. Nye lister, så rendereren ser at noe er endret.
  addWreck(s, lat = 0, color = 0) {
    const p = game.track.pts[Math.round(s / 2) % game.track.count];
    const w = { s, lat, x: p.x + p.nx * lat, z: p.z + p.nz * lat, theta: Math.atan2(p.tz, p.tx) + Math.PI / 2, color };
    game.track.wrecks = [...game.track.wrecks, w];
    game.wrecks = [...game.wrecks, { ...w, crushed: false }];
  },
  // Felt med annet underlag (kind: se surfaces.js).
  addSurface(kind, s0, s1, lat0 = -50, lat1 = 50) {
    game.track.surfaces = [...game.track.surfaces, { s0, s1, lat0, lat1, kind }];
  },
  addCoin(i, s, lat = 0) {
    const p = game.track.pts[Math.round(s / 2) % game.track.count];
    game.coins.push({ x: p.x + p.nx * lat, z: p.z + p.nz * lat, s, taken: false, takenBy: null });
  },
};
