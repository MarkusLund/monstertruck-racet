// Alt på skjermen utenom 3D-bildet og selve menyen: HUD-en i rutene, toppfeltet, tilskuerpanelet, resultatene og klientens ventetekst.
import { layoutViews } from './render/render.js';
import { loadRecords, submitTime } from './records.js';
import { RaceCenter } from './racecenter.js';
import { PlayerHud } from './hud.js';
import { fmtTime } from './stats.js';
import { $, esc, setText, setClass } from './util.js';

const COLORS = ['#ff6a50', '#5aa2ff', '#4fd36a', '#ffc83a', '#b678ff'];
const COLOR_NAMES = ['rød', 'blå', 'grønn', 'gul', 'lilla'];

// side: verten eller klienten, den som gjelder på denne maskinen. client trengs alltid, for tilskuere og ventetekstene.
export function createScreen(ctx, side, client) {
  const { platform, role, watch, game, stats } = ctx;

  // AI-trucks ligger sist, så de siste truckene er Bot 1, Bot 2 ...
  function truckName(i) {
    const first = game.trucks.length - side.bots();
    return i >= first ? `Bot ${i - first + 1}` : `Spiller ${i + 1}`;
  }

  const viewsEl = $('views'), stageEl = $('stage'), introEl = $('intro'), centerEl = $('racecenter');
  const raceCenter = new RaceCenter(centerEl);
  let joinText = '';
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

  const trackName = () => game.track.name || 'Ny bane';
  const MENU_EVERY = 100, PANEL_EVERY = 33; // ms mellom hver gang menyen og minikartet oppdateres
  let lastKey = '', menuAt = -Infinity, centerAt = -Infinity;
  function updateBest() {
    const { best } = loadRecords();
    setText($('best'), best === null ? '' : `Rekord: ${fmtTime(best)}`);
  }
  updateBest();

  // Kalles for hvert bilde. Bare det som følger trucken oppdateres hver gang, resten sjeldnere (force: alt nå).
  function update(views = side.views(), now = performance.now(), force = true) {
    const spec = client.spectating();
    const playing = role === 'host' || spec || (client.state.status === 'playing' && !!client.state.cur);
    const showState = playing ? game.state : 'menu';
    const live = showState === 'countdown' || showState === 'racing';
    // Minikart og stilling midt på skjermen: alltid for tilskuere, og på vertens delte skjerm.
    const center = spec || (role === 'host' && views.length > 1);
    const showCenter = center && live;
    const key = `${views.join()}|${game.trucks.length}|${center}|${truckName(game.trucks.length - 1)}`;
    if (key !== viewsKey) { viewsKey = key; buildViews(views, center); }
    if (stageEl.className !== showState) {
      setClass(stageEl, showState);
      platform.stage?.(live);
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
    const view = side.menuView();
    document.body.classList.toggle('in-menu', !!view);
    $('menu').classList.toggle('hidden', !view);
    if (view) {
      $('joininfo').innerHTML = view.bar ?? '';
      joinText = $('joininfo').textContent;
      ctx.menu.render(view);
      game.setModels(view.slots.map((v) => v.truck)); // truckene på startstreken bak menyen er de som er valgt
    }
    else ctx.menu.toggleHelp(false);
    $('results').classList.toggle('hidden', showState !== 'finished');
    $('client-panel').classList.toggle('hidden', role !== 'client' || showState !== 'menu' || !!view);
    setClass(introEl, showState === 'countdown' ? '' : 'hidden');
    if (showState === 'countdown') {
      setText($('intro-name'), trackName());
      setText($('intro-hint'), `${game.laps} ${game.laps === 1 ? 'runde' : 'runder'} · Rakettstart: trykk gassen rett før GO, og hold`);
    }

    if (role === 'client') renderClientPanel();
    if (showState === 'finished') renderResults(spec);
    platform.update?.({ live: showState === 'countdown' || showState === 'racing', truck: side.firstTruck(), peers: side.state.peers?.size ?? 0, menu: !!view });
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
    const guest = role === 'client' && !client.state.cloud; // på samme nett er det verten som styrer
    $('again').innerHTML = spec ? 'Venter på neste løp …' : guest ? 'Verten starter neste løp' : 'Trykk <kbd>Enter</kbd> eller <kbd>✕</kbd> for å kjøre igjen';
    $('back').classList.toggle('hidden', spec || guest);
  }

  function renderClientPanel() {
    const msgs = {
      connecting: 'Kobler til …',
      nohost: 'Venter på at verten åpner spillet …',
      lobby: watch ? 'Tilskuerskjerm. Løpet vises her når det starter.' : 'Koblet til!',
      spectate: watch ? 'Tilskuerskjerm. Et løp pågår, venter på bilder fra verten …' : 'Et løp pågår. Du blir med i neste løp.',
      full: 'Løpet er fullt (maks 5 spillere). Du blir med i neste løp hvis det er plass.',
      playing: 'Venter på data fra verten …',
      version: platform.keyboard ? 'Spillet er oppdatert. Last siden på nytt for å bli med.' : 'Oppdater appen for å bli med.',
    };
    setText($('client-status'), msgs[client.state.status] || '');
    const you = $('client-you');
    if (client.state.slot !== null) {
      setText(you, `Du er spiller ${client.state.slot + 1} (${COLOR_NAMES[client.state.slot]})`);
      you.className = `client-you c${client.state.slot}`;
    } else setText(you, '');
  }

  let toastTimer = 0;
  function toast(text) {
    const el = $('toast');
    setText(el, text);
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1400);
  }

  return { update, truckName, toast, note: (note) => huds.find((h) => h.ti === note.truck)?.show(note) };
}
