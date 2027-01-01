// Alt på skjermen utenom 3D-bildet og selve menyen: HUD-en i rutene, tilskuerpanelet, resultatene og klientens ventetekst.
import { layoutViews } from './render/render.js';
import { BOSSES } from './sim/campaign.js';
import { colorOf } from './sim/looks.js';
import { submitTime } from './records.js';
import { RaceCenter } from './racecenter.js';
import { PlayerHud } from './hud.js';
import { fmtTime } from './stats.js';
import { $, esc, setText, setClass } from './util.js';

const COLOR_NAMES = ['rød', 'blå', 'grønn', 'gul', 'lilla'];

// side: verten eller klienten, den som gjelder på denne maskinen. client trengs alltid, for tilskuere og ventetekstene.
export function createScreen(ctx, side, client) {
  const { platform, role, watch, game, stats, renderer } = ctx;

  // AI-trucks ligger sist, så de siste truckene er Bot 1, Bot 2 ... En boss er alene mot spilleren og har sitt eget navn.
  function truckName(i) {
    const first = game.trucks.length - side.bots(), boss = side.campaign?.boss;
    if (i >= first && boss) return BOSSES[boss].name;
    return i >= first ? `Bot ${i - first + 1}` : `Spiller ${i + 1}`;
  }

  // Fargen til en truck i alt som vises: den spilleren har valgt, ellers plassens.
  const colorAt = (i) => colorOf(game.trucks[i]?.look, i).ui;

  const viewsEl = $('views'), stageEl = $('stage'), introEl = $('intro'), centerEl = $('racecenter');
  const raceCenter = new RaceCenter(centerEl);
  let joinText = '';
  let huds = [];
  let viewsKey = '';
  function buildViews(views, center, mission) {
    const rects = layoutViews(views.length);
    viewsEl.innerHTML = '';
    huds = views.map((ti, k) => {
      const r = rects[k];
      // Med fire ruter ligger tilskuerpanelet midt i krysset, så nederste rad får plassering og kort nederst i stedet.
      const cross = center && views.length === 4;
      const cls = [views.length > 2 && 'small', (views.length === 2 || views.length === 5) && 'narrow', cross && r.y > 0 && 'low', cross && r.x > 0 && r.y === 0 && 'right'];
      // Kortet eller plasseringen i en øverste rute kan havne midt på skjermen, der appen har knappene sine.
      if (r.y === 0 && r.w < 1) cls.push(r.x < 0.5 && r.x + r.w >= 0.5 && 'midcard', r.x <= 0.5 && r.x + r.w > 0.5 && 'midplace');
      return new PlayerHud(viewsEl, ti, truckName(ti), r, cls.filter(Boolean).join(' '), colorAt(ti), mission?.type);
    });
  }

  const trackName = () => game.track.name || 'Ny bane';
  const MENU_EVERY = 100, PANEL_EVERY = 33; // ms mellom hver gang menyen og minikartet oppdateres (refresh: menyen i neste bilde)
  let lastKey = '', menuAt = -Infinity, centerAt = -Infinity;
  // Kalles for hvert bilde. Bare det som følger trucken oppdateres hver gang, resten sjeldnere (force: alt nå).
  function update(views = side.views(), now = performance.now(), force = true) {
    const spec = client.spectating();
    const playing = role === 'host' || spec || (client.state.status === 'playing' && !!client.state.cur);
    const showState = playing ? game.state : 'menu';
    const live = showState === 'countdown' || showState === 'racing';
    // Minikart og stilling midt på skjermen: alltid for tilskuere, og på vertens delte skjerm.
    const center = spec || (role === 'host' && views.length > 1);
    const showCenter = center && live;
    const mission = ctx.campaign?.mission; // bare hos verten, i et kampanjeoppdrag
    const key = `${views.map((i) => `${i} ${colorAt(i)}`).join()}|${game.trucks.length}|${center}|${truckName(game.trucks.length - 1)}|${mission?.type}`;
    if (key !== viewsKey) { viewsKey = key; buildViews(views, center, mission); }
    if (stageEl.className !== showState) {
      setClass(stageEl, showState);
      platform.stage?.(live);
      menuAt = centerAt = -Infinity;
    }
    setClass(centerEl, `n${views.length}${raceCenter.final ? ' final' : ''}${showCenter ? '' : ' hidden'}`);
    if (showCenter && (force || now - centerAt >= PANEL_EVERY)) {
      centerAt = now;
      raceCenter.update(game, { badge: spec ? (watch || side.campaign ? 'Tilskuer' : 'Tilskuer · du er med i neste løp') : '', join: joinText, name: truckName, now: force ? Infinity : now });
    }

    if (live || force) for (const h of huds) if (game.trucks[h.ti]) h.update(game.trucks[h.ti], game, stats, now, force, mission);
    if (force || now - menuAt >= MENU_EVERY) { menuAt = now; updatePanels(views, spec, playing, showState); }
  }

  // Ruta trucken skal stå i på menyskjermene, som andeler av bildet, eller null når skjermen ikke har en (data-hero).
  function showroom() {
    const el = [$('home'), $('menu')].find((x) => !x.classList.contains('hidden'))?.querySelector('[data-hero]');
    const r = el?.getBoundingClientRect(), all = stageEl.getBoundingClientRect();
    return r?.width && r.height ? { x: (r.left - all.left) / all.width, y: (r.top - all.top) / all.height, w: r.width / all.width, h: r.height / all.height } : null;
  }

  // Alt som bare endrer seg når noen gjør et valg eller løpet skifter fase: menyer og resultater.
  function updatePanels(views, spec, playing, showState) {
    const view = side.menuView();
    $('menu').classList.toggle('hidden', !view || !!ctx.home?.open);
    ctx.home?.render();
    if (view) {
      joinText = view.bar ?? '';
      ctx.menu.render(view);
      game.setModels(view.slots.map((v) => v.truck)); // truckene på startstreken bak menyen er de som er valgt
      game.setLooks(view.slots.map((v) => v.look));
    }
    else { ctx.help.toggle(false); ctx.menu.show('hub'); } // neste gang begynner den i løpet, med markøren på START
    ctx.campaign?.render();
    renderer.setShowroom?.(showroom());
    const results = showState === 'finished' && !(ctx.campaign && side.campaign); // kampanjen har sin egen resultatskjerm
    $('results').classList.toggle('hidden', !results);
    $('client-panel').classList.toggle('hidden', role !== 'client' || showState !== 'menu' || !!view);
    setClass(introEl, showState === 'countdown' ? '' : 'hidden');
    if (showState === 'countdown') {
      setText($('intro-name'), side.campaign?.boss ? BOSSES[side.campaign.boss].name : trackName());
      setText($('intro-hint'), `${game.laps} ${game.laps === 1 ? 'runde' : 'runder'} · ${side.campaign?.intro ?? 'Rakettstart: trykk gassen rett før GO, og hold'}`);
      const pad = ctx.input.pads.some(Boolean); // appen har en egen knapp til det på skjermen
      setText($('intro-again'), role === 'host' && side.campaign && (platform.keyboard || pad) ? `Hold ${platform.keyboard ? pad ? 'R eller ☰' : 'R' : '☰'} for å starte på nytt` : '');
    }

    if (role === 'client') renderClientPanel();
    if (results) renderResults(spec);
    platform.update?.({ live: showState === 'countdown' || showState === 'racing', truck: side.firstTruck(), peers: side.state.peers?.size ?? 0, menu: !!view, campaign: role === 'host' && !!side.campaign });
  }

  function renderResults(spec) {
    const rk = `${game.winner}|${game.seed}|${game.finishTime}`;
    if (lastKey === rk) return;
    lastKey = rk;
    $('winner-text').textContent = `${truckName(game.winner)} vant!`;
    $('winner-text').style.color = colorAt(game.winner);
    $('winner-time').textContent = `Tid: ${fmtTime(game.finishTime)}`;
    const rec = side.campaign ? {} : submitTime(game.seed, game.finishTime, game.laps); // kampanjeløp er ikke med i rekordene
    let recText = '';
    if (rec.newRecord) recText = 'NY REKORD!';
    else if (rec.newTrackRecord) recText = 'NY BANEREKORD!';
    setText($('record-text'), recText);
    $('record-text').classList.toggle('hidden', !recText);
    $('best-time').textContent = side.campaign ? '' : `Rekord: ${fmtTime(Math.min(rec.best ?? Infinity, game.finishTime))}`;
    const fastest = stats.fastest();
    $('result-scores').innerHTML = game.order().map((t, i) => {
      const s = stats.trucks[t.id] || { tricks: 0, wrecks: 0, style: 0, best: null };
      const fast = s.best !== null && s.best === fastest && game.trucks.length > 1;
      return `<tr class="${i ? '' : 'first'}" style="--n:${i};--c:${colorAt(t.id)}"><td>${i + 1}.</td><td class="who">${truckName(t.id)}</td><td id="res-score-${t.id}">${esc(t.score)}</td>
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
      spectate: watch ? 'Tilskuerskjerm. Et løp pågår, venter på bilder fra verten …' : client.state.camp ? 'Verten spiller kampanjen. Venter på bilder …' : 'Et løp pågår. Du blir med i neste løp.',
      campaign: 'Verten spiller kampanjen. Løpet vises her når det starter.',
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
  function toast(text, ms = 1400) {
    const el = $('toast');
    setText(el, text);
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  return { update, truckName, toast, refresh: () => { menuAt = -Infinity; }, note: (note) => huds.find((h) => h.ti === note.truck)?.show(note) };
}
