// Klienten: viser verten sitt spill fra egen truck, og sender bare input.
import { MAX_PLAYERS } from './sim/game.js';
import { SOLO_KEYS } from './input.js';
import { EventReader } from './sim/evlog.js';
import { LEVELS } from './sim/ai.js';
import { BOSSES } from './sim/campaign.js';
import { newSetup, mergeSetup, previewSeed, isTruck } from './sim/setup.js';
import { SIM_VERSION } from './sim/version.js';
import { lerpSnapshot } from './net.js';
import { saved, save, savedInt } from './prefs.js';
import { CROSS_AFTER, menuKeys, moveMenu, turnKeys, keysText, startText, padMenus, openPanel, racing } from './lobby.js';
import { clamp, IDLE } from './util.js';

const IN_GAP = 1000 / 30 - 2; // ms mellom `in` fra appen (slingringsmonn for to bilder på 60 Hz)

// ctx er felles for hele spillet (se main.js). ctx.net, ctx.menu og ctx.emit er først på plass når løkka går.
export function createClient(ctx) {
  const { platform, params, role, room, watch, game, input, sound } = ctx;

  // ?restart nullstiller spillet som kjører på Cloudflare (sendes én gang, og fjernes fra adressen så en ny innlasting ikke gjør det igjen).
  let restart = role === 'client' && params.has('restart');
  if (restart) {
    params.delete('restart');
    history.replaceState(null, '', location.pathname + (params.size ? `?${params}` : '') + location.hash);
  }

  const client = { status: 'connecting', id: null, slot: null, prev: null, cur: null, curTime: 0, sentAt: 0, sent: '', k: 0, jn: 0, jp: false, buf: [], rq: 0, gaps: [], dry: 0, ai: 0, lvl: 1, rdy: null, setup: null, trucks: [], n: 0, cloud: false, picked: false, camp: null, events: new EventReader() };

  function clientMessage(m) {
    if (client.status === 'version') return;
    // Verten eller serveren har en annen versjon av banene (se sim/version.js): da blir vi ikke med. Uten `v` godtas alt.
    if (m.t === 'hello' && m.v != null && m.v !== SIM_VERSION) {
      client.status = 'version';
      ctx.net.stop();
      ctx.net.handlers.joinfail?.('version');
      return;
    }
    if (m.t === 'hello' || m.t === 'host') client.events.reset();
    if (m.t === 'hello') {
      client.id = m.id;
      client.status = m.host ? 'lobby' : 'nohost';
      if (watch) ctx.net.send({ t: 'watch' });
      if (m.host) wishTruck();
      if (restart && m.host) { restart = false; ctx.net.send({ t: 'restart' }); }
    }
    else if (m.t === 'host') { client.status = 'lobby'; if (watch) ctx.net.send({ t: 'watch' }); wishTruck(); }
    else if (m.t === 'hostgone') { client.status = 'nohost'; client.cur = client.prev = null; client.buf = []; }
    else if (m.t === 'lobby') {
      client.slot = m.you >= 0 ? m.you : null;
      client.ai = savedInt(m.ai, MAX_PLAYERS - 1, 0);
      client.lvl = savedInt(m.lvl, LEVELS.length - 1, 1);
      client.n = savedInt(m.n, MAX_PLAYERS, 0);
      client.rdy = Array.isArray(m.rdy) ? m.rdy : null; // bare Cloudflare-serveren sender klar-status; relayen gjør ikke det
      if (client.rdy) client.cloud = true;
      if (m.state === 'menu') lobbySetup(m);
      // camp: vi ser på et kampanjeløp. I tilstanden 'campaign' står verten i kampanjeskjermene.
      client.camp = m.camp ? { boss: Object.hasOwn(BOSSES, m.camp.boss) ? m.camp.boss : null } : null;
      client.status = m.state === 'menu' ? 'lobby' : m.state === 'campaign' ? 'campaign' : 'spectate';
      if (m.state === 'menu' || m.state === 'campaign') {
        client.cur = client.prev = null;
        client.buf = [];
        if (game.state !== 'menu') game.toMenu(m.state === 'menu' && client.setup ? previewSeed(client.setup) : null);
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
      ctx.emit(client.events.read(m.s.ev), m.s.seed, m.s.n, m.s.tm);
    }
  }

  // Ønsker seg trucken vi kjørte sist. Er den opptatt, gir verten eller serveren oss en annen.
  function wishTruck() { if (!watch && isTruck(saved.me)) ctx.net.send({ t: 'truck', m: saved.me }); }

  // Banen og truckene i lobbyen. Er rommet nytt og vi er først inn, legger vi inn valgene fra sist.
  function lobbySetup(m) {
    ctx.refresh?.();
    client.setup = m.set ? mergeSetup(newSetup(), m.set) : null;
    client.trucks = Array.from({ length: client.n }, (_, i) => (isTruck(m.trucks?.[i]) ? m.trucks[i] : i));
    if (client.picked && client.slot !== null) { client.picked = false; save({ me: client.trucks[client.slot] }); }
    if (!m.fresh || client.slot !== 0 || watch || !saved.setup) return;
    ctx.net.send({ t: 'set', set: saved.setup });
    ctx.net.send({ t: 'ai', n: savedInt(saved.ai, MAX_PLAYERS - 1, 1), lvl: savedInt(saved.lvl, LEVELS.length - 1, 1) });
  }

  // ---------- Oppsettskjermen ----------
  const inLobby = () => role === 'client' && client.status === 'lobby' && !watch && !!client.setup;
  const cloudLobby = () => client.status === 'lobby' && !!client.rdy;
  // Klienten viser endringen med en gang, og lobby-meldingen som kommer tilbake er fasiten.
  const act = {
    set(patch) { client.setup = mergeSetup(client.setup, patch); ctx.net?.send({ t: 'set', set: patch }); save({ setup: client.setup }); },
    ai(n) { client.ai = clamp(n, 0, MAX_PLAYERS - 1); sendAi(); },
    lvl(l) { client.lvl = l; sendAi(); },
    truck(_, d) { ctx.sound.event({ type: 'ui', cue: 'truck' }); client.picked = true; ctx.net?.send({ t: 'truck', d }); },
    seat() {},
    start: () => ctx.net?.send({ t: 'ready' }),
    go: () => ctx.net?.send({ t: 'go' }),
    campaign: platform.loadCampaign,
    leave: platform.leave,
  };
  function sendAi() { ctx.net?.send({ t: 'ai', n: client.ai, lvl: client.lvl }); save({ ai: client.ai, lvl: client.lvl }); }

  const key = (c) => input.pressed.has(c);
  function clientMenu() {
    const pads = padMenus(input);
    if (!menuKeys(ctx, pads)) return;
    if (key('KeyN')) { client.ai = (client.ai + 1) % (MAX_PLAYERS - (client.n - client.ai) + 1); sendAi(); }
    if (key('KeyV')) act.lvl((client.lvl + 1) % LEVELS.length);
    const d = turnKeys(input, SOLO_KEYS) || pads.map((p) => p.truck).find(Boolean);
    if (d) act.truck(null, d);
    if (cloudLobby() && key('KeyS')) act.go();
    moveMenu(ctx);
  }

  // Det samme hos en fjernspiller: i en nettlobby (Cloudflare) kan alle endre oppsettet, og på samme nett starter verten.
  function clientView() {
    const { rdy, slot, n } = client, humans = n - client.ai;
    const mine = slot !== null && !!rdy?.[slot], pad = input.padInfo(0) || input.padInfo(1);
    return {
      title: rdy && room !== 'main' ? `Rom ${room}` : 'Spill sammen', setup: client.setup, ai: client.ai, maxAi: MAX_PLAYERS - humans, lvl: client.lvl, out: [],
      slots: client.trucks.map((truck, i) => (i >= humans ? { kind: 'bot', name: `Bot ${i - humans + 1}`, device: 'Datastyrt', truck }
        : { kind: 'peer', me: i === slot, key: `p${i}`, name: i === slot ? `Spiller ${i + 1} (deg)` : `Spiller ${i + 1}`, device: i !== slot ? '' : keysText(SOLO_KEYS, pad?.name, platform.keyboard), truck, keys: i !== slot ? null : pad ? ['', '□'] : SOLO_KEYS.turn, ready: rdy ? !!rdy[i] : undefined })),
      join: platform.clientJoin({ cloud: !!rdy, room }),
      start: !rdy ? 'Verten starter løpet' : startText(ctx, humans <= 1 ? 'START' : mine ? 'Vent litt' : 'Jeg er klar'),
      waiting: !rdy, calm: mine && humans > 1, go: !!rdy && humans > 1,
    };
  }

  // ---------- Input og øyeblikksbilder ----------
  function clientInput() {
    // Fjernspilleren har egen maskin og hele tastaturet, og kan bruke hvilken som helst av de to første kontrollerne.
    const a = input.player(0), b = input.player(1);
    return { th: Math.max(a.throttle, b.throttle), st: clamp(a.steer + b.steer, -1, 1), br: Math.max(a.brake, b.brake), jp: a.jump || b.jump };
  }

  let lastInputs = [IDLE, IDLE];
  let snapDelay = 3, delayAt = 0;
  // Bufferdybden følger jitteren: p95 av gapene mellom snapshots bestemmer hvor langt bak vi spiller (2–5 snapshots).
  function updateSnapDelay(now) {
    if (now - delayAt < 1000 || client.gaps.length < 40) return;
    delayAt = now;
    const g = client.gaps.slice().sort((x, y) => x - y);
    const want = clamp(1 + g[Math.floor(g.length * 0.95)] / 33.3, 2, 5);
    snapDelay += clamp(want - snapDelay, -0.25, 0.5);
  }
  let endedAt = null; // da løpet var over her (ms): øyeblikksbildene har ikke med hvor lenge det er siden
  function clientStep(now, dt) {
    input.poll();
    if (input.anyPress) sound.unlock();
    endedAt = game.state === 'finished' ? endedAt ?? now : null;
    const panel = openPanel(ctx);
    if (panel) { if (client.status !== 'playing' || !racing(game)) panel.nav(input.menuNav(), input.confirmPressed(), input.menuBack()); }
    else if (ctx.net && inLobby()) clientMenu();
    else if (ctx.net && !watch && client.status === 'playing' && game.state === 'finished') {
      if (input.confirmPressed(false, now - endedAt > CROSS_AFTER * 1000)) ctx.net.send({ t: 'start' });
      else if (input.menuBack(false)) ctx.net.send({ t: 'menu' }); // tilbake til oppsettet, for alle i rommet
    }
    else if (ctx.net && !watch && client.status === 'playing' && game.waiting && game.trucks[client.slot]?.finished && input.pressed.has('Enter')) ctx.net.send({ t: 'start' }); // verten avslutter løpet for dem som er igjen
    const inp = clientInput();
    lastInputs = [{ throttle: inp.th, steer: inp.st }];
    if (inp.jp && !client.jp) client.jn++;
    client.jp = inp.jp;
    const numbered = ctx.net?.numbered; // bare i appen: løpenummer, hopptelling og tak på takten
    const key = `${inp.th.toFixed(2)}|${inp.st.toFixed(2)}|${inp.br.toFixed(2)}|${inp.jp ? 1 : 0}|${numbered ? client.jn : 0}`;
    if (ctx.net && (key !== client.sent || now - client.sentAt > 100) && !(numbered && now - client.sentAt < IN_GAP)) {
      client.sent = key;
      client.sentAt = now;
      ctx.net.send({ t: 'in', th: inp.th, st: inp.st, br: inp.br, jp: inp.jp, ...(numbered && { k: ++client.k, jn: client.jn }) });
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

  // Tilskuer: en fjernskjerm som ikke er med i løpet (kom inn midt i et løp, løpet var fullt, eller ?watch). Den viser alle truckene.
  function spectating() {
    return role === 'client' && (client.status === 'spectate' || client.status === 'full') && !!client.cur && game.state !== 'menu';
  }

  return {
    state: client, act, inLobby, spectating, frame: clientStep,
    handlers: {
      open() { client.status = 'lobby'; },
      close() { if (client.status !== 'version') client.status = 'connecting'; },
      message: clientMessage,
    },
    menuView: () => (inLobby() ? clientView() : null),
    get setup() { return inLobby() ? client.setup : null; },
    get campaign() { return client.camp; },
    bots: () => client.ai,
    views: () => (spectating() ? game.trucks.map((_, i) => i) : [clamp(client.slot ?? 0, 0, game.trucks.length - 1)]),
    listeners: () => (client.slot !== null && client.status === 'playing' && !spectating() ? [client.slot] : []),
    // Bare vår egen gass er kjent (resten anslås fra farten).
    throttles() {
      const list = [];
      if (client.slot !== null) list[client.slot] = lastInputs[0]?.throttle;
      return list;
    },
    firstTruck: () => (client.status === 'playing' ? client.slot ?? -1 : -1),
    padsFor: (truck) => (truck == null || truck === client.slot ? [0, 1] : []),
    again: () => ctx.net?.send({ t: 'start' }),
    toMenu: () => ctx.net?.send({ t: 'menu' }),
    debugText() {
      const g = client.gaps.slice().sort((x, y) => x - y);
      const pc = (p) => (g.length ? g[Math.min(g.length - 1, Math.floor(g.length * p))] : 0).toFixed(0);
      return `snap-gap p50 ${pc(0.5)} p90 ${pc(0.9)} p99 ${pc(0.99)} ms  buffer ${client.buf.length}  forsinkelse ${snapDelay.toFixed(1)}  tomt ${client.dry}`;
    },
  };
}
