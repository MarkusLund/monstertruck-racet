import { Game, DT, LAPS, MAX_PLAYERS, barricadeHalfWidth } from './game.js';
import { Input, PAD_SLOTS, KEYBOARD_SEAT } from './input.js';
import { JoyconBridge } from './joycon.js';
import { rumbleFor } from './rumble.js';
import { Renderer, layoutViews } from './render.js';
import { Sound } from './sound.js';
import { driftTier } from './truck.js';
import { groundHeight } from './terrain.js';
import { deckAt } from './track.js';
import { Net, lerpSnapshot } from './net.js';
import { loadRecords, submitTime } from './records.js';
import { RaceCenter } from './racecenter.js';
import { createAI, LEVELS, LEVEL_LABELS } from './ai.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const input = new Input(window);
const game = new Game();
const renderer = new Renderer(canvas);
const sound = new Sound();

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

function fmtTime(t) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

// ---------- Vert: kjører hele spillet, fjernspillere sender bare input ----------
// ?ai=N og ?lvl=N setter AI-valget fra adressen (standard: 1 motstander på nivå Middels).
const aiParam = (key, max, fallback) => { const v = Number(params.get(key)); return params.has(key) && Number.isInteger(v) ? clamp(v, 0, max) : fallback; };
const host = {
  off: new Set(), peers: new Map(), slots: [], info: null, evBuf: [], step: 0,
  ai: aiParam('ai', MAX_PLAYERS - 1, 1), lvl: aiParam('lvl', LEVELS.length - 1, 1), ais: [],
};

// Er alle fire kontrollerne (f.eks. Joy-Con) koblet til, blir tastaturet en egen spiller 5 og kontrollerne tar plass 1–4.
const keyboardSeatFree = () => input.pads.every(Boolean);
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

const countAi = (slots) => slots.filter((s) => s.kind === 'ai').length;

// AI-valget er antallet boter som faktisk er med. Tar en spiller en plass, forsvinner en bot for godt, så en plass
// som blir ledig igjen (spilleren tas ut eller kobler fra) står ledig i stedet for at en bot fyller den.
function fitAi() { host.ai = Math.min(host.ai, MAX_PLAYERS - players().length); }

// Endrer AI-valget (antall og nivå) i menyen og forteller klientene om det. Antallet går rundt innenfor de ledige plassene.
function setAi(n, lvl) {
  const choices = MAX_PLAYERS - players().length + 1;
  host.ai = ((Math.round(n) % choices) + choices) % choices;
  host.lvl = ((Math.round(lvl) % LEVELS.length) + LEVELS.length) % LEVELS.length;
  sendLobby();
}

// Tar en spiller ut av eller med i neste løp (klikk i lobbyen eller P).
function toggleSeat(key) {
  if (!host.off.delete(key)) host.off.add(key);
  fitAi();
  sendLobby();
}

function sendLobby() {
  if (!net) return;
  const slots = host.slots.length ? host.slots : lobbySlots();
  for (const p of host.peers.values()) {
    const you = slots.findIndex((s) => s.kind === 'peer' && s.id === p.id);
    net.send({ t: 'lobby', to: p.id, you, n: slots.length, state: game.state, ai: countAi(slots), lvl: host.lvl });
  }
}

function startRace() {
  const planned = lobbySlots();
  if (!planned.length) return;
  host.slots = planned;
  // Tastaturplassen ligger fast gjennom løpet, selv om en kontroller faller ut.
  input.keyboardSeat = keyboardSeatFree();
  game.start(host.slots.length);
  host.evBuf = [];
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
  } else if (m.t === 'in') {
    const p = host.peers.get(m.from);
    if (p && Number.isFinite(m.th) && Number.isFinite(m.st)) p.input = { throttle: clamp(m.th, 0, 1), steer: clamp(m.st, -1, 1), brake: clamp(+m.br || 0, 0, 1), jump: !!m.jp };
  }
}

// ---------- Klient: viser verten sitt spill fra egen truck ----------
const client = { status: 'connecting', id: null, slot: null, prev: null, cur: null, curTime: 0, sentAt: 0, sent: '', buf: [], rq: 0, gaps: [], dry: 0, ai: 0, lvl: 1, rdy: null };

function clientMessage(m) {
  if (m.t === 'hello') {
    client.id = m.id;
    client.status = m.host ? 'lobby' : 'nohost';
    if (watch) net.send({ t: 'watch' });
    if (restart && m.host) { restart = false; net.send({ t: 'restart' }); }
  }
  else if (m.t === 'host') { client.status = 'lobby'; if (watch) net.send({ t: 'watch' }); }
  else if (m.t === 'hostgone') { client.status = 'nohost'; client.cur = client.prev = null; client.buf = []; }
  else if (m.t === 'lobby') {
    client.slot = m.you >= 0 ? m.you : null;
    client.ai = m.ai || 0;
    client.lvl = m.lvl ?? 1;
    client.rdy = m.rdy || null; // bare Cloudflare-serveren sender klar-status; relayen gjør ikke det
    client.status = m.state === 'menu' ? 'lobby' : 'spectate';
    if (m.state === 'menu') { client.cur = client.prev = null; client.buf = []; }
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
    for (const e of m.s.ev || []) {
      sound.event(e); // lyden plasseres etter avstand og retning fra vår egen truck
      renderer.fx.onEvent(e, game);
      feel(e);
    }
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

// ---------- Simulering (vert) ----------
let lastInputs = [IDLE, IDLE];
function simStep() {
  input.poll();
  if (input.pressed.size || input.padEdges.size) sound.unlock();

  if (game.state === 'menu') {
    // P tar tastaturets andre spiller ut eller med: spiller 2, eller spiller 5 når tastaturet har egen plass.
    if (input.pressed.has('KeyP')) toggleSeat(keyboardSeatFree() ? `l${KEYBOARD_SEAT}` : 'l1');
    fitAi(); // en kontroller eller fjernspiller kan ha tatt en plass
    if (input.pressed.has('KeyK')) input.bridge?.forget();
    const nav = input.menuNav();
    const dn = (input.pressed.has('KeyN') ? 1 : 0) + nav.dy, dl = (input.pressed.has('KeyV') ? 1 : 0) + nav.dx;
    if (dn || dl) setAi(host.ai + dn, host.lvl + dl);
    if (input.confirmPressed()) startRace();
  } else if (game.state === 'finished') {
    if (game.stateTime > 1.2 && input.confirmPressed()) startRace();
  }
  if (input.backPressed() && game.state !== 'menu') goMenu();

  lastInputs = game.trucks.map((_, i) => {
    const s = host.slots[i];
    if (!s) return IDLE;
    if (s.kind === 'local') return input.player(s.k);
    if (s.kind === 'ai') return game.state === 'racing' ? host.ais[i].input(game, i) : IDLE;
    return host.peers.get(s.id)?.input || IDLE;
  });
  game.step(lastInputs);
  for (const e of game.events) {
    sound.event(e);
    renderer.fx.onEvent(e, game);
    feel(e);
  }
  if (host.peers.size) host.evBuf.push(...game.events);
  game.events.length = 0;

  // 30 øyeblikksbilder i sekundet til fjernspillerne.
  if (net && host.peers.size && game.state !== 'menu' && ++host.step % 2 === 0) {
    const s = game.snapshot();
    s.ev = host.evBuf;
    host.evBuf = [];
    net.send({ t: 'snap', s });
  }
}

function clientInput() {
  // Fjernspilleren har egen Mac: W A D, piltaster eller kontroller virker alle.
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
  // Spillserveren (server/worker.js) har ingen vert som kan trykke Enter, så en klient kan starte løpet selv.
  if (net && input.confirmPressed()) {
    if (client.status === 'lobby' && client.rdy) { if (!watch) net.send({ t: 'ready' }); } // Cloudflare: klar-markering (veksler)
    else if (client.status === 'lobby' || (client.status === 'playing' && game.state === 'finished')) net.send({ t: 'start' });
  }
  if (net && !watch && client.status === 'lobby' && client.rdy && input.pressed.has('KeyS')) net.send({ t: 'go' }); // start nå
  // AI-valget gjelder for hele rommet: også en klient kan endre det i lobbyen (Cloudflare-modus har ingen vert).
  if (net && !watch && client.status === 'lobby') {
    const nav = input.menuNav();
    const dn = (input.pressed.has('KeyN') ? 1 : 0) + nav.dy, dl = (input.pressed.has('KeyV') ? 1 : 0) + nav.dx;
    if (dn || dl) net.send({ t: 'ai', n: client.ai + dn, lvl: client.lvl + dl });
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

const viewsEl = $('views');
const raceCenter = new RaceCenter($('racecenter'));
let viewsKey = '';
function buildViews(views, center) {
  const rects = layoutViews(views.length);
  viewsEl.innerHTML = '';
  views.forEach((ti, k) => {
    const r = rects[k];
    const el = document.createElement('div');
    // Med fire ruter ligger tilskuerpanelet midt i krysset, så nederste rad får plassering og kort nederst i stedet.
    el.className = `vp vp${ti} c${ti}${center && views.length === 4 && r.y > 0 ? ' low' : ''}`;
    el.style.cssText = `left:${r.x * 100}%;top:${r.y * 100}%;width:${r.w * 100}%;height:${r.h * 100}%`;
    el.innerHTML = `<div class="pos" id="pos-${ti}"></div>
      <div class="card"><div class="pname">${truckName(ti)}</div>
        <div class="score"><span class="coin-icon"></span><span class="score-val" id="score-${ti}">0</span><span class="score-label">mynter</span></div>
        <div class="lap" id="lap-${ti}"></div></div>
      <div class="wrong" id="wrong-${ti}">Feil vei!</div><div class="rocket-warn" id="rw-${ti}"></div><div class="fx" id="fx-${ti}"></div>`;
    viewsEl.append(el);
  });
}

// Tilskuer: en fjernskjerm som ikke er med i løpet (kom inn midt i et løp, løpet var fullt, eller ?watch). Den viser alle truckene.
function spectating() {
  return role === 'client' && (client.status === 'spectate' || client.status === 'full') && !!client.cur && game.state !== 'menu';
}

function currentViews() {
  if (role === 'client' && !spectating()) return [clamp(client.slot ?? 0, 0, game.trucks.length - 1)];
  return game.trucks.map((_, i) => i);
}

const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
let lastKey = '';
function updateBest() {
  const { best } = loadRecords();
  setText($('best'), best === null ? '' : `Rekord: ${fmtTime(best)}`);
}
updateBest();
function updateHud(views = currentViews()) {
  const spec = spectating();
  const playing = role === 'host' || spec || (client.status === 'playing' && !!client.cur);
  // Minikart og stilling midt på skjermen: alltid for tilskuere, og på vertens delte skjerm.
  const center = spec || (role === 'host' && views.length > 1);
  const key = `${views.join()}|${game.trucks.length}|${role}|${center}|${truckName(game.trucks.length - 1)}`;
  if (key !== viewsKey) { viewsKey = key; buildViews(views, center); }
  const rc = $('racecenter');
  const showCenter = center && (game.state === 'countdown' || game.state === 'racing');
  const rcCls = `n${views.length}${showCenter ? '' : ' hidden'}`;
  if (rc.className !== rcCls) rc.className = rcCls;
  // Med 3 eller 5 skjermer er én rute ledig: da flytter tid og «Bli med» dit, og toppfeltet fjernes så rutene blir større.
  document.body.classList.toggle('hud-cell', showCenter && (views.length === 3 || views.length === 5));
  if (showCenter) raceCenter.update(game, { badge: spec ? (watch ? 'Tilskuer' : 'Tilskuer · du er med i neste løp') : '', join: $('joininfo').textContent, name: truckName });

  let status = '';
  if (game.state === 'menu') status = 'Klar?';
  else if (game.state === 'countdown') status = 'Gjør deg klar!';
  else if (game.state === 'racing') status = 'Løp!';
  else status = `${truckName(game.winner)} vant!`;
  setText($('status'), status);
  setText($('timer'), `Tid: ${fmtTime(game.state === 'finished' ? game.finishTime : game.time)}`);

  const showState = playing ? game.state : 'menu';
  const stageClass = showState;
  if ($('stage').className !== stageClass) $('stage').className = stageClass;
  $('menu').classList.toggle('hidden', role !== 'host' || game.state !== 'menu');
  $('results').classList.toggle('hidden', !(playing && game.state === 'finished'));
  const clientPanel = role === 'client' && !(playing && game.state !== 'menu');
  $('client-panel').classList.toggle('hidden', !clientPanel);

  if (role === 'host' && game.state === 'menu') {
    for (let i = 0; i < PAD_SLOTS; i++) {
      const pad = input.padInfo(i);
      const ps = $(`pad-status-${i}`);
      setText(ps, pad ? `✓ ${pad.name} tilkoblet` : i >= 2 ? '' : 'Tastatur (eller trykk en knapp på en kontroller)');
      ps.classList.toggle('on', !!pad);
      if (i >= 2) ps.classList.toggle('hidden', !pad);
    }
    const kb = keyboardSeatFree();
    $('ctl-p1').classList.toggle('off', host.off.has('l0'));
    $('ctl-p2').classList.toggle('off', host.off.has('l1'));
    $('ctl-kb').classList.toggle('off', host.off.has(`l${KEYBOARD_SEAT}`));
    $('ctl-p1').classList.toggle('hidden', kb);
    $('ctl-p2').classList.toggle('hidden', kb);
    $('ctl-kb').classList.toggle('hidden', !kb);
    setText($('ai-count'), `AI-motstandere: ${countAi(lobbySlots())}`);
    setText($('ai-level'), `Vanskelighet: ${LEVEL_LABELS[host.lvl]}`);
    renderLobby();
  }
  if (role === 'client') renderClientPanel();

  if (game.state === 'finished' && playing) {
    const rk = `${game.winner}|${game.seed}`;
    if (lastKey !== rk) {
      lastKey = rk;
      $('winner-text').textContent = `${truckName(game.winner)} vant!`;
      $('winner-text').style.color = COLORS[game.winner];
      $('winner-time').textContent = `Tid: ${fmtTime(game.finishTime)}`;
      const rec = submitTime(game.seed, game.finishTime);
      let recText = '';
      if (rec.newRecord) recText = 'NY REKORD!';
      else if (rec.newTrackRecord) recText = 'NY BANEREKORD!';
      setText($('record-text'), recText);
      $('record-text').classList.toggle('hidden', !recText);
      $('best-time').textContent = `Rekord: ${fmtTime(Math.min(rec.best ?? Infinity, game.finishTime))}`;
      updateBest();
      $('result-scores').innerHTML = game.order().map((t, i) =>
        `<div class="rs c${t.id}"><div class="pl">${i + 1}. ${truckName(t.id)}</div><div class="big" id="res-score-${t.id}">${t.score}</div><div>mynter</div></div>`).join('');
      $('again').innerHTML = spec ? 'Venter på neste løp …' : 'Trykk <kbd>Enter</kbd> eller <kbd>✕</kbd> for å kjøre igjen';
    }
  }

  for (const i of views) {
    const t = game.trucks[i];
    if (!t || !$(`pos-${i}`)) continue;
    setText($(`pos-${i}`), `${game.place(t)}.`);
    setText($(`score-${i}`), String(t.score));
    setText($(`lap-${i}`), `Runde ${game.lap(t)}/${LAPS}`);
    $(`wrong-${i}`).classList.toggle('show', game.state === 'racing' && t.wrongWay > 1);
    // Rakett på vei mot denne trucken: varsle, og si fra om den kommer bakfra.
    let warn = '';
    if (game.state === 'racing' && t.stun <= 0) {
      let best = 1e9, behind = false;
      for (const p of game.projectiles) {
        if (p.target !== i || p.missed) continue;
        const d = Math.hypot(p.x - t.x, p.z - t.z);
        if (d < best) { best = d; behind = (p.x - t.x) * Math.cos(t.theta) + (p.z - t.z) * Math.sin(t.theta) < 0; }
      }
      if (best < 110) warn = behind ? 'RAKETT BAKFRA! HOPP!' : 'RAKETT! HOPP!';
    }
    const rw = $(`rw-${i}`);
    setText(rw, warn);
    rw.classList.toggle('show', !!warn);
    let text = '', cls = '';
    if (game.state === 'racing') {
      if (t.msgTimer > 0) { text = t.msg; cls = t.stun > 0 ? 'stun' : t.slick > 0 ? 'slick' : t.turbo > 0 ? 'turbo' : t.shield > 0 ? 'shield' : ''; }
      else if (t.stun > 0) { text = 'Truffet!'; cls = 'stun'; }
      else if (t.slick > 0) { text = 'Sladd!'; cls = 'slick'; }
      else if (driftTier(t.drift) > 0) { text = 'DRIFT'; cls = `drift${driftTier(t.drift)}`; }
      else if (t.turbo > 0) { text = 'TURBO!'; cls = 'turbo'; }
      else if (t.draft > 0.3) { text = 'Slipstream'; cls = 'draft'; }
      else if (t.shield > 0) { text = `Skjold ${Math.ceil(t.shield)}s`; cls = 'shield'; }
    }
    const fx = $(`fx-${i}`);
    setText(fx, text);
    const fcls = `fx ${cls}`;
    if (fx.className !== fcls) fx.className = fcls;
  }
}

// Lobby på startskjermen: hvem som er med og hvordan andre kan bli med.
let lobbyKey = '';
function renderLobby() {
  const slots = lobbySlots();
  // Når tastaturet er spiller 5, styres spiller 1–2 bare med kontroller.
  const kb = keyboardSeatFree();
  const label = (s) => (s.kind === 'peer' ? `Fjernspiller #${s.id}`
    : s.k === KEYBOARD_SEAT ? 'Host · tastatur (piltaster, S, mellomrom)'
    : s.k === 0 && !kb ? 'Host · S 1 2 3 / kontroller 1'
    : s.k === 1 && !kb ? 'Host · piltaster / kontroller 2'
    : `Host · kontroller ${s.k + 1}`);
  const cells = Array.from({ length: MAX_PLAYERS }, (_, i) => {
    const s = slots[i];
    if (!s) return `<div class="slot empty c${i}" data-act="bot" title="Klikk for å legge til en bot"><b>Spiller ${i + 1}</b><span>Ledig · klikk for bot</span></div>`;
    if (s.kind === 'ai') return `<div class="slot c${i}" data-act="unbot" title="Klikk for å fjerne boten"><b>Bot ${s.k + 1} (${COLOR_NAMES[i]})</b><span>Datastyrt · ${LEVEL_LABELS[host.lvl]}</span></div>`;
    return `<div class="slot c${i}" data-act="seat" data-key="${seatKey(s)}" title="Klikk for å ta spilleren ut"><b>Spiller ${i + 1} (${COLOR_NAMES[i]})</b><span>${label(s)}</span></div>`;
  }).join('');
  // Spillere som er tatt ut, står i en egen rad så de kan tas med igjen.
  const offCells = seats().filter((s) => host.off.has(seatKey(s))).map((s) =>
    `<div class="slot off" data-act="seat" data-key="${seatKey(s)}" title="Klikk for å ta spilleren med"><b>Ute</b><span>${label(s)}</span></div>`).join('');
  const urls = host.info
    ? [...host.info.lan, host.info.public].filter(Boolean).map((u) => `<b>${esc(u)}</b>`).join(' &nbsp;·&nbsp; ')
    : '';
  const join = !online ? '' : urls
    ? `Andre blir med ved å åpne: ${urls}`
    : 'Henter adresser …';
  const key = cells + offCells + join;
  if (key === lobbyKey) return;
  lobbyKey = key;
  $('lobby').innerHTML = `<div class="slots">${cells}</div>${offCells ? `<div class="slots">${offCells}</div>` : ''}<div class="joinurls">${join}</div>`;
  $('joininfo').innerHTML = urls ? `Bli med: ${urls}` : '';
}

// Klikk på en plass i lobbyen: ta spilleren ut/med, eller legg til/fjern en bot.
$('lobby').addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || game.state !== 'menu') return;
  if (el.dataset.act === 'seat') toggleSeat(el.dataset.key);
  else setAi(countAi(lobbySlots()) + (el.dataset.act === 'bot' ? 1 : -1), host.lvl);
});

function renderClientPanel() {
  const msgs = {
    connecting: 'Kobler til …',
    nohost: 'Venter på at verten åpner spillet …',
    lobby: watch ? 'Tilskuerskjerm. Løpet vises her når det starter.' : client.rdy ? 'Koblet til! Løpet starter når alle spillerne er klare.' : 'Koblet til! Trykk Enter (eller ✕) for å starte løpet.',
    spectate: watch ? 'Tilskuerskjerm. Et løp pågår, venter på bilder fra verten …' : 'Et løp pågår. Du blir med i neste løp.',
    full: 'Løpet er fullt (maks 5 spillere). Du blir med i neste løp hvis det er plass.',
    playing: 'Venter på data fra verten …',
  };
  setText($('client-status'), msgs[client.status] || '');
  const aiOpts = $('client-ai');
  setText(aiOpts, client.status === 'lobby' && !watch ? `AI-motstandere: ${client.ai} · Vanskelighet: ${LEVEL_LABELS[client.lvl]} (N / V)` : '');
  const cloud = client.status === 'lobby' && !watch && !!client.rdy;
  const roomEl = $('client-room');
  roomEl.classList.toggle('hidden', !cloud);
  if (cloud) setText($('client-roomlink'), `${location.origin}/?room=${encodeURIComponent(room)}`);
  const list = $('client-players');
  list.classList.toggle('hidden', !cloud);
  if (cloud) {
    const html = client.rdy.map((r, i) => `<li class="c${i}${i === client.slot ? ' me' : ''}">Spiller ${i + 1}${i === client.slot ? ' (deg)' : ''}<span class="${r ? 'ready' : 'waiting'}">${r ? 'klar' : 'venter'}</span></li>`).join('');
    if (list.dataset.html !== html) { list.dataset.html = html; list.innerHTML = html; }
  }
  const help = $('client-help');
  help.classList.toggle('hidden', !cloud);
  const you = $('client-you');
  if (client.slot !== null) {
    setText(you, `Du er spiller ${client.slot + 1} (${COLOR_NAMES[client.slot]})`);
    you.className = `client-you c${client.slot}`;
  } else setText(you, '');
}

// Lyd: lytterne er truckene til spillerne foran denne skjermen. På delt skjerm panoreres hver spillers lyd mot sin
// del av skjermen. En tilskuer har ingen egen truck og hører alle litt.
function updateAudio(dt, views) {
  if (!sound.ctx) return;
  const listeners = role === 'client'
    ? (client.slot !== null && client.status === 'playing' && !spectating() ? [client.slot] : [])
    : host.slots.flatMap((s, i) => (s.kind === 'local' && i < game.trucks.length ? [i] : []));
  const rects = layoutViews(views.length);
  const pans = [];
  views.forEach((ti, k) => { pans[ti] = views.length > 1 ? (rects[k].x + rects[k].w / 2 - 0.5) * 1.2 : 0; });
  // Gassen er kjent for alle trucker hos verten, men bare for vår egen hos en klient (resten anslås fra farten).
  const throttle = role === 'client' ? { [client.slot]: lastInputs[0]?.throttle } : lastInputs.map((x) => x.throttle);
  sound.update(dt, game, { listeners, pans, throttle });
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
  if (e.code === 'KeyM' && !e.repeat) toast(sound.toggleMusic() ? 'Musikk på' : 'Musikk av');
});
window.addEventListener('pointerdown', () => sound.unlock());
// Menyvalg med musepila: antall AI og vanskelighet.
const menuClicks = {
  'ai-count': () => setAi(host.ai + 1, host.lvl),
  'ai-level': () => setAi(host.ai, host.lvl + 1),
};
for (const [id, act] of Object.entries(menuClicks)) {
  const el = $(id);
  el.classList.add('clickable');
  el.addEventListener('click', () => { if (role === 'host' && game.state === 'menu') act(); });
}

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
    while (acc >= DT && n < 6) { simStep(); acc -= DT; n++; }
    if (n === 6) acc = 0;
  }
  const views = currentViews();
  if (!manual) renderer.adaptQuality(now);
  renderer.draw(game, dt, clock, views);
  updateHud(views);
  updateAudio(dt, views);
  if (dbg) updateDebug(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
updateHud();

// Hooks for automated tests.
window.__game = {
  game, input, renderer, role, host, client, setAi, sound,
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
      })),
      boxes: game.boxes.length,
      barricades: game.barricades.map((b) => ({ s: b.s, life: b.life })),
      projectiles: game.projectiles.length,
      oils: game.oils.length,
      mines: game.mines.length,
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
    if (!keepJumps) game.track.jumps = [];
  },
  addBarricade(s) {
    const p = game.track.pts[Math.round(s / 2) % game.track.count];
    game.barricades.push({ s, x: p.x, z: p.z, theta: Math.atan2(p.tz, p.tx), lat: 0, halfWidth: barricadeHalfWidth(game.track, s), life: 14, hit: false });
  },
  addCoin(i, s, lat = 0) {
    const p = game.track.pts[Math.round(s / 2) % game.track.count];
    game.coins.push({ x: p.x + p.nx * lat, z: p.z + p.nz * lat, s, taken: false, takenBy: null });
  },
};
