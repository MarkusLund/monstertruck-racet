// Skjermen i appen: berøringskontrollene, «Spill sammen» og knappene som erstatter Enter og Esc. All markup som bare appen
// har lages her, så index.html er den samme som på nettet. Knapper med data-tap havner i `taps`.
import { $, esc, setText } from '../util.js';
import { goTo, joinCloud, newCode } from './connect.js';
import { app } from './native.js';
import { NearbyPanel } from './nearby.js';
import { TouchControls } from './touch.js';

const MARKUP = [
  ['#toast', 'afterend', `<div id="touch" class="hidden">
      <div class="steer" data-touch="steer"><span>‹</span><i></i><span>›</span></div>
      <div class="tb jump" data-touch="jump">Hopp</div>
      <div class="tb brake" data-touch="brake">Brems</div>
      <div class="tb gas" data-touch="gas">Gass</div>
    </div>
    <div id="appbar" class="hidden">
      <button id="quit" data-tap="quit">Avslutt</button>
      <button id="restart" data-tap="restart" class="hidden">Start på nytt</button>
      <button id="soundbtn" data-sound="toggle" aria-label="Lyd"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path class="wave" d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg></button>
    </div>`],
  ['#help .lead', 'afterend', '<p class="lead touchhelp">Styr med venstre tommel. Høyre tommel har <b>gass</b>, <b>hopp</b> og <b>brems</b>, og kan holde gassen og hoppe samtidig. Kobler du til kontrollere, får hver av dem sin egen spiller på delt skjerm.</p>'],
  ['#stage', 'beforeend', '<div id="near" class="hidden"></div>'], // utenfor menyen, så den også kan vises hos en som ikke kom inn
  ['#menu .tools', 'afterbegin', `<select id="gfx" aria-label="Grafikk">
      <option value="auto">Grafikk: auto</option><option value="batteri">Grafikk: batteri</option><option value="pent">Grafikk: pent</option></select>`],
  ['#client-you', 'afterend', '<p class="taps"><button data-tap="leave">Forlat spillet</button></p>'],
  ['#again', 'afterend', '<p class="taps" id="after"><button data-tap="again" class="main">Kjør igjen</button><button data-tap="menu">Bytt bane eller truck</button></p>'],
];
const GFX_KEY = 'monstertruck.gfx'; // leses ved oppstart, så et bytte laster siden på nytt
const L2 = 6; // åpner «Spill sammen» fra menyen med kontroller

export function createAppScreen() {
  document.body.classList.add('app');
  for (const [at, where, html] of MARKUP) document.querySelector(at).insertAdjacentHTML(where, html);
  let game = null; // { role, net, input, again, toMenu, restart } fra mount
  let asked = null, askedAt = 0; // knappen som venter på det andre trykket, og når den ble trykket på
  const touch = new TouchControls($('touch'));
  const near = new NearbyPanel($('near'), {
    share: (on, opts) => game.net.share(on, opts),
    join: (id, code, role) => goTo({ role, join: id, code }),
    newCode,
    cloud: joinCloud,
    leave: () => goTo(),
    settings: () => app.post('settings'),
    browse: (on) => app.post('browse', { on, p2p: true }), // Swift kobler bare til uten ruter når verten har valgt det
  });
  app.on('rooms', (rooms, problem) => near.update({ rooms, ...(problem ? { share: { problem } } : {}) }));
  const gfx = $('gfx');
  gfx.value = localStorage.getItem(GFX_KEY) || 'auto';
  gfx.addEventListener('mousedown', (e) => e.stopPropagation()); // menyen stopper ellers musa fra å åpne lista
  gfx.addEventListener('change', () => { localStorage.setItem(GFX_KEY, gfx.value); location.reload(); });

  // Kontrollerne: hint om taster vises bare når en er koblet til, og L2 åpner «Spill sammen» hos verten.
  let l2 = false;
  function watchPads() {
    const { input, role } = game, pads = input.pads.filter(Boolean);
    document.body.classList.toggle('pads', pads.length > 0);
    const held = pads.some((p) => p.buttons[L2]?.pressed);
    if (held && !l2 && role === 'host' && !$('menu').classList.contains('hidden') && $('campaign').classList.contains('hidden')) near.toggle(true, true);
    l2 = held;
    requestAnimationFrame(watchPads);
  }

  // Skjermen må ikke slukke mens andre er koblet til: da går appen i bakgrunnen, og alle mister kontakten.
  let awake = '';
  function keepAwake(live) {
    const now = { on: live || near.share.on || game.role === 'client', race: live }, key = JSON.stringify(now);
    if (key !== awake) { awake = key; app.post('awake', now); }
  }

  // Å avslutte eller starte på nytt midt i et løp krever to trykk, så ingen gjør det ved et uhell.
  const waiting = (what) => asked === what && performance.now() - askedAt < 2500;
  function twice(what, act) {
    const sure = waiting(what);
    asked = sure ? null : what;
    askedAt = performance.now();
    if (sure) act();
  }

  const taps = {
    near: () => near.toggle(true, !!game.input.pads.some(Boolean)),
    again: () => game.again(),
    menu: () => game.toMenu(),
    leave: () => goTo(),
    quit: () => twice('quit', () => { if (game.role === 'host') game.toMenu(); else goTo(); }),
    restart: () => twice('restart', () => game.restart()),
  };

  return {
    touch,
    overlay: near,
    mount(parts) {
      game = parts;
      if (game.role === 'host') {
        near.update({ share: { name: game.net.room } });
        game.net.handlers.hosting = (on, problem, code = '') => near.update({ share: { on, code, problem: problem || null } });
      } else {
        const params = new URLSearchParams(location.search);
        const failed = (reason) => near.fail(reason, params.get('join'), params.get('code') || '', !!game.input.pads.some(Boolean));
        app.on('joinfail', failed);
        if (game.net) game.net.handlers.ended = failed;
      }
      // Lyden kan bare låses opp i en brukerhandling, og med berøring er det først når fingeren løftes.
      // Spillet lytter etter pointerdown, så den sendes på nytt herfra.
      window.addEventListener('pointerup', () => window.dispatchEvent(new Event('pointerdown')));
      requestAnimationFrame(watchPads);
      document.addEventListener('click', (e) => { const b = e.target.closest('[data-tap]'); if (b) taps[b.dataset.tap](); });
    },
    // truck: trucken til spiller 1 på denne enheten. Den styres med fingrene så lenge ingen kontroller har tatt plassen.
    update({ live, truck, peers, menu, campaign }) {
      const on = live && truck >= 0 && !game.input.pads[0];
      touch.show(on);
      document.body.classList.toggle('driving', on);
      $('appbar').classList.toggle('hidden', !live);
      setText($('quit'), waiting('quit') ? 'Trykk igjen for å avslutte' : 'Avslutt');
      setText($('restart'), waiting('restart') ? 'Trykk igjen for ny start' : 'Start på nytt');
      $('restart').classList.toggle('hidden', !campaign);
      $('after').classList.toggle('hidden', $('back').classList.contains('hidden')); // knappene gjør det samme som Enter og Esc
      near.update({ share: { peers } });
      gfx.disabled = near.share.on; // et bytte laster siden på nytt, og da ville alle blitt koblet ut
      keepAwake(live);
      if (live) near.toggle(false);
    },
    stage: keepAwake,
    haptic(strong, weak) { if (touch.on) app.post('haptic', { strong, weak }); },
    hostJoin({ peers }) {
      const { on, name } = near.share;
      return { menu: `<button class="nearby" data-tap="near">Spill sammen</button> ${peers ? `${peers} ${peers === 1 ? 'enhet' : 'enheter'} koblet til` : on ? `Åpent som <b>${esc(name)}</b>` : ''}`, bar: '' };
    },
    clientJoin: () => '<button class="nearby" data-tap="leave">Forlat spillet</button>',
  };
}
