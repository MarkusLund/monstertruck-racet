// Alt på skjermen under og etter løpet på Apple TV: HUD-en i rutene, panelet i midten, introen, resultatene og meldingene, som
// src/screen.js. Det som endrer seg hele tiden (fart, måler, klokke og truckene på kartet) går i «live», resten i «hud» og «center».
// Tegnes i ios/TV/UI/Hud.swift og Panels.swift.
import { Mission, PlayerHud } from '../hud.js';
import { GROUND, drawTrack } from '../minimap.js';
import { RaceCenter } from '../racecenter.js';
import { submitTime } from '../records.js';
import { layoutViews } from '../render/render.js';
import { biomeForSeed } from '../sim/biomes.js';
import { BOSSES } from '../sim/campaign.js';
import { colorOf } from '../sim/looks.js';
import { SAMPLES } from '../music-instruments.js';
import { openPanel } from '../lobby.js';
import { fmtTime } from '../stats.js';
import { image, show } from './ui.js';

const LIVE_EVERY = 33, HUD_EVERY = 66, CENTER_EVERY = 200, MENU_EVERY = 100; // ms
const NOTE_MS = { last: 2600, banner: 1900, pop: 1300 }, TOAST_MS = 1400; // som på nettet
const MAP = 400;
const round = (v, n) => Math.round(v * n) / n;

// PlayerHud og Mission regner ut alt og skriver til felter med set(). Her er feltene data i stedet for elementer på en side.
const field = (to, key, read = (v) => v) => ({ set: (v) => { to[key] = read(v); } });
const shown = (cls) => cls.includes(' ');
const second = (cls) => cls.split(' ').at(-1);

class TvMission {
  constructor(type, ti) {
    this.ti = ti;
    this.time = type === 'time';
    const out = this.out = { type, value: '', goal: '', fills: [0, 0, 0], got: [false, false, false] };
    this.value = field(out, 'value');
    this.goal = field(out, 'goal');
    this.fill = out.fills.map((_, i) => field(out.fills, i, (v) => 1 - parseFloat(v.slice(6)) / 100)); // «inset(35% 0px 0px)»
    this.got = out.got.map((_, i) => field(out.got, i, Boolean));
    this.stars = out.got.map(() => ({ animate() {} })); // SwiftUI lar stjernen sprette når got endres
    this.last = 0;
  }
}
TvMission.prototype.update = Mission.prototype.update;

class TvHud {
  constructor(ti, name, rect, color, mission) {
    this.ti = ti;
    const out = this.out = { ti, name, color, ...rect }, live = this.live = { speed: '0', fill: 0, lap: '' };
    for (const key of ['of', 'score', 'lap']) this[key] = field(out, key);
    this.lapTime = field(live, 'lap');
    this.lapBest = field(out, 'best');
    this.wrong = field(out, 'wrong', shown);
    this.warn = field(out, 'warn');
    this.fx = field(out, 'fx');
    this.fxCls = field(out, 'tone', (c) => c.slice(3));
    this.meter = field(out, 'meter', (c) => (shown(c) ? second(c) : ''));
    this.fill = field(live, 'fill', (v) => Number(v.slice(7, -1))); // «scaleX(0.5)»
    this.lines = field(out, 'rush', shown);
    this.speed = field(live, 'speed');
    this.warnCls = this.needle = { set() {} };
    this.mission = mission && new TvMission(mission, ti);
    if (mission) out.mission = this.mission.out;
    this.speedAt = 0;
  }
  setPlace(place) { this.out.place = `${place}.`; }
}
for (const name of ['update', 'rocketWarning']) TvHud.prototype[name] = PlayerHud.prototype[name];

export function createTvScreen(ctx, side) {
  const { game, stats, renderer } = ctx;

  // AI-trucks ligger sist, så de siste truckene er Bot 1, Bot 2 ... En boss er alene mot spilleren og har sitt eget navn.
  function truckName(i) {
    const first = game.trucks.length - side.bots(), boss = side.campaign?.boss;
    if (i >= first && boss) return BOSSES[boss].name;
    return i >= first ? `Bot ${i - first + 1}` : `Spiller ${i + 1}`;
  }
  const colorAt = (i) => colorOf(game.trucks[i]?.look, i).ui;
  // Trucken til kontroller k (-1: ingen), navnet på spilleren og fargen. I menyen er kontroller k plassen «l<k>».
  const truckOf = (k) => game.trucks.findIndex((_, i) => side.padsFor(i).includes(k));
  const who = (k) => (truckOf(k) < 0 ? null : truckName(truckOf(k)));
  const color = (k) => (truckOf(k) < 0 ? null : colorAt(truckOf(k)));

  // Lyden trenger ikke et trykk først her, og å lage den tar et halvt sekund uten JIT. Klangene lages én og én mens menyen står, så
  // ingen av dem gir et hakk midt i løpet.
  ctx.sound.unlock();
  const cold = Object.keys(SAMPLES);

  // ---------- Rutene og kartet ----------
  let huds = [], hudKey = '', liveAt = -Infinity, hudAt = -Infinity, centerAt = -Infinity, menuAt = -Infinity;
  let phase = '', map = null, maps = 0, laps = {}, join = '';

  // Banen tegnes én gang per løp. Truckene oppå er tall, så SwiftUI flytter dem uten et nytt bilde.
  function trackMap() {
    if (map?.track !== game.track) {
      const drawn = drawTrack(game.track, MAP), [inner, outer] = GROUND[biomeForSeed(game.seed)];
      map = { track: game.track, inner, outer, key: image(`kart ${++maps}`, () => drawn.canvas), at: (o) => drawn.map(o.x, o.z).map((v) => round(v / MAP, 1000)) };
    }
    return map;
  }

  // RaceCenter skriver tekstene om rundene. Kartet og lista er data her.
  const texts = { text: (id, value) => { laps[id] = value; }, texts: { badge: { classList: { toggle() {} } } }, final: false };

  function gap(t, leader) {
    if (t.finished) return 'I mål';
    if (t === leader) return 'Leder';
    const behind = Math.max(0, Math.min(leader.dist, game.track.length * game.laps) - t.dist), n = Math.floor(behind / game.track.length);
    return n ? `−${n} ${n === 1 ? 'runde' : 'runder'}` : `−${Math.round(behind)} m`;
  }

  function showCenter(count) {
    const order = game.order(), { key, inner, outer } = trackMap();
    RaceCenter.prototype.updateTexts.call(texts, game, order[0], '', '');
    show('center', {
      count, map: key, inner, outer, lap: laps.lap, left: laps.left, final: texts.final, join,
      // Midt på skjermen ville panelet dekket tallene i nedtellingen, så der kommer det først når «GO» er borte.
      hidden: ![3, 5].includes(count) && (game.state === 'countdown' || game.time < 0.8),
      colors: game.trucks.map((_, i) => colorAt(i)),
      rows: count === 1 ? [] : order.map((t, i) => ({ id: t.id, place: i + 1, name: truckName(t.id), gap: gap(t, order[0]), share: round(game.progress(t), 100) })),
    });
  }

  function showLive() {
    const { at } = trackMap(), order = game.order();
    show('live', {
      panes: huds.map((h) => h.live), time: fmtTime(game.time),
      // Den bakerste først, så lederen ligger øverst.
      trucks: order.toReversed().map((t) => [t.id, ...at(t), Math.round((t.theta * 180) / Math.PI)]),
      marks: [...game.barricades.map((b) => [0, ...at(b)]), ...game.projectiles.map((p) => [1, ...at(p)])],
    });
  }

  function update(views = side.views(), now = performance.now(), force = true) {
    if (!force) show('loading', null); // det første bildet er tegnet
    const { state } = game, live = state === 'countdown' || state === 'racing', mission = ctx.campaign?.mission;
    if (phase !== state) {
      phase = state;
      ctx.platform.stage?.(live);
      liveAt = hudAt = centerAt = menuAt = -Infinity;
    }
    ctx.platform.update({ live, going: state === 'racing', top: state === 'menu' && !!ctx.home && openPanel(ctx) === ctx.home, who, color, quit: side.toMenu, conclude: side.conclude });
    if (!live && cold.length && !force) ctx.sound.music?.kit.sample(cold.pop());
    if (live) {
      const key = `${game.seed}|${views.map((i) => `${i} ${colorAt(i)}`).join()}|${game.trucks.length}|${truckName(game.trucks.length - 1)}|${mission?.type}`;
      if (key !== hudKey) {
        hudKey = key;
        const rects = layoutViews(views.length);
        huds = views.map((ti, k) => new TvHud(ti, truckName(ti), rects[k], colorAt(ti), mission?.type));
      }
      if (force || now - liveAt >= LIVE_EVERY - 4) { // bildene kommer hvert 33. ms med flere ruter, men aldri helt presist
        liveAt = now;
        for (const h of huds) if (game.trucks[h.ti]) h.update(game.trucks[h.ti], game, stats, now, force, mission);
        showLive();
        if (force || now - hudAt >= HUD_EVERY - 4) { hudAt = now; show('hud', { racing: state === 'racing', panes: huds.map((h) => h.out) }); }
      }
      if (force || now - centerAt >= CENTER_EVERY) { centerAt = now; showCenter(views.length); }
    }
    if (force || now - menuAt >= MENU_EVERY) { menuAt = now; updatePanels(state, live); }
  }

  // ---------- Menyen, introen og resultatene ----------
  function updatePanels(state, live) {
    const view = side.menuView(), { keys } = ctx.platform;
    if (live) ctx.platform.overlay.toggle(false);
    ctx.home?.render();
    if (view) {
      join = view.bar ?? '';
      ctx.menu.render({ ...view, keys }, !!ctx.home?.open);
      if (ctx.platform.overlay.open) ctx.platform.overlay.render(ctx.menu.players.map((s, i) => ctx.menu.slot(s, i)));
    } else { ctx.menu.hide(); if (ctx.help.open) ctx.help.toggle(false); }
    ctx.campaign?.render();
    const hero = ctx.home?.open ? ctx.home.hero : view ? ctx.menu.hero : null; // 3D-trucken bak menyene
    renderer.setShowroom(hero);
    // Å bygge en truck tar et kvart sekund, så bare den som vises byttes her. De andre bygges når løpet starter.
    if (hero && view?.slots.length) {
      const [first] = view.slots;
      game.setModels(game.trucks.map((t, i) => (i ? t.model : first.truck)));
      game.setLooks(game.trucks.map((t, i) => (i ? t.look : first.look)));
    }
    if (!live) for (const part of ['hud', 'live', 'center']) show(part, null);
    const boss = side.campaign?.boss;
    show('intro', state !== 'countdown' ? null : {
      name: boss ? BOSSES[boss].name : game.track.name || 'Ny bane',
      hint: `${game.laps} ${game.laps === 1 ? 'runde' : 'runder'} · ${side.campaign?.intro ?? `Rakettstart: ${keys.remote ? 'klikk' : 'trykk gassen'} rett før GO, og hold`}`,
      again: side.campaign && keys.again ? `Hold ${keys.again} for å starte på nytt` : '',
    });
    show('results', state === 'finished' && !side.campaign ? { ...results(), keys } : null); // kampanjen har sin egen resultatskjerm
  }

  let resultKey = '', result = null;
  function results() {
    const key = `${game.winner}|${game.seed}|${game.finishTime}`;
    if (key === resultKey) return result;
    resultKey = key;
    const rec = submitTime(game.seed, game.finishTime, game.laps), fastest = stats.fastest();
    result = {
      title: `${truckName(game.winner)} vant!`, color: colorAt(game.winner), time: `Tid: ${fmtTime(game.finishTime)}`,
      record: rec.newRecord ? 'NY REKORD!' : rec.newTrackRecord ? 'NY BANEREKORD!' : '',
      best: `Rekord: ${fmtTime(Math.min(rec.best ?? Infinity, game.finishTime))}`,
      rows: game.order().map((t) => {
        const s = stats.trucks[t.id] || { tricks: 0, wrecks: 0, style: 0, best: null };
        return {
          id: t.id, name: truckName(t.id), color: colorAt(t.id), coins: t.score, tricks: s.tricks, wrecks: s.wrecks, style: s.style,
          best: s.best === null ? '–' : fmtTime(s.best), fast: s.best !== null && s.best === fastest && game.trucks.length > 1,
        };
      }),
    };
    return result;
  }

  // ---------- Meldingene ----------
  // Høyst én av hver sort per rute: en ny tar plassen til den forrige.
  const notes = new Map();
  let noteId = 0, toastTimer = 0;
  function note({ truck, kind, text, sub, tone }) {
    const key = `${truck} ${kind}`, id = ++noteId;
    notes.set(key, { id, truck, kind, text, sub, tone });
    show('notes', [...notes.values()]);
    setTimeout(() => {
      if (notes.get(key)?.id !== id) return;
      notes.delete(key);
      show('notes', notes.size ? [...notes.values()] : null);
    }, NOTE_MS[tone] ?? NOTE_MS[kind]);
  }
  function toast(text, ms = TOAST_MS) {
    show('toast', text);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => show('toast', null), ms);
  }
  ctx.platform.say = toast;

  return { update, truckName, toast, note, refresh: () => { menuAt = -Infinity; } };
}
