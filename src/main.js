import { Game, mulberry, DT } from './sim/game.js';
import { previewSeed } from './sim/setup.js';
import { Input } from './input.js';
import { rumbleFor } from './rumble.js';
import { Renderer, layoutViews } from './render/render.js';
import { Sound } from './sound.js';
import { SoundPanel } from './soundpanel.js';
import { RaceStats } from './stats.js';
import { Interpolator } from './interp.js';
import { renderMoves } from './moves.js';
import { Menu } from './menu.js';
import { createCampaign } from './campaign.js';
import { CampaignScreen } from './campaignscreen.js';
import { Help } from './help.js';
import { createHome } from './home.js';
import { createHost } from './host.js';
import { racing } from './lobby.js';
import { createClient } from './client.js';
import { createScreen } from './screen.js';
import { installHooks } from './testhooks.js';
import { playerId } from './prefs.js';
import { $ } from './util.js';

// Skjermdelene i HTML. En plattform uten nettleser (tv/) har sine egne med de samme metodene i platform.ui.
const HTML = {
  menu: (act) => new Menu($('menu'), act),
  campaign: (act, settle) => new CampaignScreen($('campaign'), act, settle),
  screen: createScreen,
  help: () => new Help($('help')),
  home: createHome,
  soundPanel: (sound, blocked) => new SoundPanel($('stage'), sound, blocked),
};

// Felles oppstart for nettet (web/main.js) og appene (app/main.js og tv/main.js). Alt som skiller dem ligger i platform.
export function start(platform, params) {
  const canvas = $('game');
  const input = new Input(window);
  // Spillet har sin egen tilfeldighetsstrøm, så banen ikke avhenger av hvor mange tilfeldige tall tegningen har brukt.
  const base = Math.floor(Math.random() * 2 ** 31);
  const game = new Game(mulberry(base));
  const renderer = new Renderer(canvas, platform.gfx);
  const sound = new Sound();
  const stats = new RaceStats(); // triks, vrak og rundetider, telt fra hendelsene
  const interp = new Interpolator(); // jevn bevegelse på skjermer over 60 Hz (bare hos verten i sanntid)

  // ?manual=1 slår av sanntidssteg så automatiske tester kan styre tiden selv.
  const manual = params.has('manual');
  const room = params.get('room') || 'main';
  const { role } = platform;
  input.bridge = platform.bridge;
  input.touch = platform.touch ?? null;
  // ?watch gjør en fjernskjerm til ren tilskuer (f.eks. en TV): den tar aldri en plass i løpet.
  const watch = role === 'client' && params.has('watch');

  function resize() {
    const r = canvas.getBoundingClientRect();
    renderer.resize(Math.max(2, Math.round(r.width)), Math.max(2, Math.round(r.height)));
  }
  window.addEventListener('resize', resize);
  // Safari kan ha ferdig layout først etter at scriptet har kjørt, og dpr endres når vinduet flyttes mellom skjermer.
  if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
  window.matchMedia?.(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener?.('change', resize);
  resize();

  // Delene deler dette objektet. Begge rollene lages alltid (testkrokene leser begge), og `side` er den som gjelder her.
  const ctx = { platform, params, manual, room, role, watch, base, game, input, renderer, sound, stats, net: null, menu: null, help: null, campaign: null, home: null, toast: null, refresh: null, ui: { ...HTML, ...platform.ui }, emit: raceEvents };
  const host = createHost(ctx), client = createClient(ctx), side = role === 'host' ? host : client;

  // Alt som skal reagere på hendelsene fra simuleringen, likt hos verten (etter hvert steg) og hos en klient (per øyeblikksbilde).
  // Frø, antall trucker og klokke er de som gjaldt da hendelsene skjedde (en klient viser spillet litt på etterskudd).
  function raceEvents(events, seed, n, time) {
    stats.sync(seed, n, time);
    for (const e of events) {
      sound.event(e); // lyden plasseres etter avstand og retning fra lytterne
      renderer.fx.onEvent(e, game);
      feel(e);
      const note = stats.event(e, time);
      if (note) screen.note(note);
    }
  }

  // Vibrasjon på kontrollerne til de lokale spillerne som er involvert i hendelsen.
  function feel(e) {
    for (const r of rumbleFor(e)) {
      if (r.truck == null || r.truck === side.firstTruck()) platform.haptic?.(r.strong, r.weak);
      for (const k of side.padsFor(r.truck)) input.rumble(k, r.strong, r.weak, r.ms);
    }
  }

  ctx.net = platform.connect(role, side.handlers, watch ? null : playerId());
  platform.watchGfx?.((gfx) => renderer.setGfx(gfx)); // appen: varme og strømsparing underveis
  ctx.menu = ctx.ui.menu(side.act);
  ctx.menu.cue = (what) => sound.event({ type: 'ui', cue: what });
  ctx.help = ctx.ui.help(ctx);
  if (role === 'host') {
    ctx.campaign = createCampaign(ctx, host); // kjøres alltid på maskinen selv
    ctx.home = ctx.ui.home(ctx, host);
    if (!platform.solo && (!manual || params.has('hjem'))) ctx.home.toggle(true); // testene begynner rett i oppsettet
  }
  const screen = ctx.ui.screen(ctx, side, client);
  ctx.toast = screen.toast;
  ctx.refresh = screen.refresh;
  ctx.soundPanel = ctx.ui.soundPanel(sound, () => platform.overlay?.open || ctx.help.open);
  platform.mount?.({ role, net: ctx.net, input, again: side.again, toMenu: side.toMenu, conclude: side.conclude, restart: () => ctx.campaign?.restart(), setup: () => ctx.home?.toggle(false) });

  // Banen bak menyen følger valget. Å bygge en bane tar litt tid, så vi venter til markøren har stått stille et øyeblikk.
  const PREVIEW_WAIT = platform.previewWait ?? 350; // ms (Infinity: banen bak menyen byttes aldri)
  let previewWant = null, previewAt = 0;
  // Den første banen er tilfeldig. Er en annen husket fra sist, byttes den før det første bildet, så bare én verden bygges.
  const first = role === 'host' && !manual && PREVIEW_WAIT < Infinity ? previewSeed(host.state.setup) : null;
  if (first !== null) game.newRace(first);
  function previewTrack(setup, now) {
    const want = previewSeed(setup);
    if (want === previewWant && now - previewAt > PREVIEW_WAIT) { if (want !== null && want !== game.seed) game.newRace(want); return; }
    if (want !== previewWant) { previewWant = want; previewAt = now; }
  }

  // Lyd: lytterne er truckene til spillerne foran denne skjermen. På delt skjerm panoreres hver spillers lyd mot sin
  // del av skjermen. En tilskuer har ingen egen truck og hører alle litt.
  function updateAudio(dt, views) {
    if (!sound.ctx) return;
    const pans = [], rects = layoutViews(views.length);
    views.forEach((ti, k) => { pans[ti] = views.length > 1 ? (rects[k].x + rects[k].w / 2 - 0.5) * 1.2 : 0; });
    const menu = role !== 'host' && ['lobby', 'nohost', 'campaign'].includes(client.state.status);
    sound.update(dt, game, { listeners: side.listeners(), pans, throttle: side.throttles(), menu });
  }

  // M slår musikken av og på (huskes i nettleseren). Lyden låses opp av første tastetrykk eller klikk.
  window.addEventListener('keydown', (e) => {
    sound.unlock();
    if (e.code !== 'KeyM' || e.repeat) return;
    screen.toast(sound.toggleMusic() ? 'Musikk på' : 'Musikk av');
    ctx.soundPanel.render();
  });
  window.addEventListener('pointerdown', () => sound.unlock());
  const dbg = params.has('debug') ? document.body.appendChild(Object.assign(document.createElement('pre'), { style: 'position:fixed;left:6px;bottom:6px;z-index:99;margin:0;padding:4px 6px;background:#000a;color:#8f8;font:11px monospace;pointer-events:none' })) : null;
  let fpsN = 0, fpsT = performance.now(), fps = 0;
  function updateDebug(now) {
    fpsN++;
    if (now - fpsT < 500) return;
    fps = Math.round(fpsN * 1000 / (now - fpsT)); fpsN = 0; fpsT = now;
    dbg.textContent = `${platform.debugText ? `${platform.debugText()}\n` : ''}fps ${fps}  dpr ${window.devicePixelRatio}  kvalitet ${(renderer.quality ?? 1).toFixed(2)}  sparing ${renderer.savings.level}  canvas ${canvas.width}x${canvas.height}\n${client.debugText()}\nlyd ${sound.ctx ? sound.ctx.state : 'låst'}  ${sound.info(role === 'client' ? client.state.slot ?? 0 : 0)}`;
  }

  let acc = 0, last = performance.now(), clock = 0, cap = 0, busy = 0; // busy: tiden det forrige bildet tok for prosessoren (ms)
  function frame(now) {
    const cpu = platform.cpuTime ?? (() => performance.now()), began = cpu(); // cpuTime: uten tiden tråden bare venter på skjermkortet
    // Bildetak (appen): et bilde som hoppes over flytter ikke `last`, så simuleringen får tiden i neste.
    if (cap && now - last < 1000 / cap - 4) { requestAnimationFrame(frame); return; }
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    clock += dt;
    if (role === 'client') {
      client.frame(now, dt);
    } else if (!manual) {
      acc += dt;
      let n = 0;
      while (acc >= DT && n < 6) { interp.capture(game); host.step(); acc -= DT; n++; }
      if (n === 6) acc = 0;
    }
    const views = side.views();
    const { menuFps, raceFps, raceFpsMany } = renderer.gfx;
    const many = views.length > 2, wanted = game.state === 'menu' ? menuFps : many ? raceFpsMany : raceFps, spare = racing(game) ? renderer.savings.now.fps : 0;
    cap = spare && wanted ? Math.min(spare, wanted) : spare || wanted;
    // steadyMenu: på Apple TV kan et truckbytte i menyen se ut som et spill som henger, og da skal ikke oppløsningen ned.
    if (!manual && !(renderer.gfx.steadyMenu && game.state === 'menu')) {
      const time = (fps) => platform.frameTime?.(fps) ?? (fps ? 1000 / fps : 0);
      renderer.adaptQuality(now, time(cap), platform.gpuLate?.(), { busy, full: time(wanted), racing: game.state === 'racing', many });
    }
    const smooth = !manual && role === 'host' && game.state !== 'menu';
    if (smooth) interp.apply(game, acc / DT);
    try { renderer.draw(game, dt, clock, views); } finally { if (smooth) interp.restore(); }
    screen.update(views, now, false);
    if (game.state === 'menu' && side.setup) previewTrack(side.setup, now);
    updateAudio(dt, views);
    if (dbg) updateDebug(now);
    busy = cpu() - began;
    requestAnimationFrame(frame);
  }
  document.querySelectorAll('.moves').forEach(renderMoves);
  requestAnimationFrame(frame);
  if (platform.solo) ctx.campaign.show();
  screen.update();
  installHooks({ ctx, host, client, interp, screen, draw: () => renderer.draw(game, DT, clock, side.views()) });
}
