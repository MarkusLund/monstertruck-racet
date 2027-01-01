// Skjermen i appen: berøringskontrollene, «Spill sammen» og knappene som erstatter Enter og Esc. All markup som bare appen
// har lages her, så index.html er den samme som på nettet. Knapper med data-tap havner i `taps`.
import { $, esc, setText } from '../util.js';
import { goTo, joinCloud, newCode } from './connect.js';
import { app } from './native.js';
import { NearbyPanel, connected } from './nearby.js';
import { TouchControls } from './touch.js';

const MARKUP = [
  ['#toast', 'afterend', `<div id="touch" class="hidden">
      <div class="stick" data-touch="stick">
        <div class="tb jump" data-touch="jump">Hopp</div>
        <div class="steer" data-touch="steer"><span>‹</span><i></i><span>›</span></div>
      </div>
      <div class="tb brake" data-touch="brake">Brems</div>
      <div class="tb gas" data-touch="gas">Gass</div>
    </div>
    <div id="appbar" class="hidden">
      <button id="quit" data-tap="quit">Avslutt</button>
      <button id="restart" data-tap="restart" class="hidden">Start på nytt</button>
      <button id="soundbtn" data-sound="toggle" aria-label="Lyd"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path class="wave" d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg></button>
    </div>`],
  ['#help .lead', 'afterend', '<p class="lead touchhelp">Høyre tommel har <b>gass</b> og <b>brems</b>. Venstre tommel styrer sidelengs og <b>hopper</b> når du skyver den opp, også midt i en sving. Kobler du til kontrollere, får hver av dem sin egen spiller på delt skjerm.</p>'],
  ['#stage', 'beforeend', '<div id="near" class="hidden"></div>'], // utenfor menyen, så den også kan vises hos en som ikke kom inn
  ['#client-you', 'afterend', '<p class="taps"><button data-tap="leave">Forlat spillet</button></p>'],
  ['#again', 'afterend', '<p class="taps" id="after"><button data-tap="again" class="main">Kjør igjen</button><button data-tap="menu">Bytt bane eller truck</button></p>'],
];
const GFX_KEY = 'monstertruck.gfx'; // leses ved oppstart, så et bytte laster siden på nytt
const GFX = [['auto', 'Auto'], ['batteri', 'Spar batteri'], ['pent', 'Penest']];

// Grafikkvalget i innstillingene. Gir en funksjon som låser det: et bytte laster siden på nytt, og da mister verten alle.
function addGfx() {
  const now = localStorage.getItem(GFX_KEY) || 'auto';
  document.querySelector('#sound .buttons').insertAdjacentHTML('beforebegin', `<div id="gfx"><b>Grafikk</b><div class="opts">
    ${GFX.map(([id, name]) => `<button data-gfx="${id}" aria-pressed="${id === now}">${name}</button>`).join('')}</div><p></p></div>`);
  const el = $('gfx'), buttons = [...el.querySelectorAll('button')];
  el.addEventListener('click', (e) => {
    const id = e.target.closest('button')?.dataset.gfx;
    if (id && id !== now) { localStorage.setItem(GFX_KEY, id); location.reload(); }
  });
  return (locked) => {
    for (const b of buttons) b.disabled = locked;
    setText(el.querySelector('p'), locked ? 'Låst mens du er vert: et bytte ville koblet ut vennene dine.' : 'Spillet starter på nytt når du bytter.');
  };
}

export function createAppScreen() {
  document.body.classList.add('app');
  for (const [at, where, html] of MARKUP) document.querySelector(at).insertAdjacentHTML(where, html);
  let game = null; // { role, net, input, again, toMenu, conclude, restart, setup } fra mount
  let lockGfx = null;
  let asked = null, askedAt = 0; // knappen som venter på det andre trykket, og når den ble trykket på
  const touch = new TouchControls($('touch'));
  const near = new NearbyPanel($('near'), {
    share: (on, opts) => game.net.share(on, opts),
    race: () => { near.toggle(false); game.setup(); },
    join: (id, code, role) => goTo({ role, join: id, code }),
    newCode,
    cloud: joinCloud,
    leave: () => goTo(),
    settings: () => app.post('settings'),
    browse: (on) => app.post('browse', { on, p2p: true }), // Swift kobler bare til uten ruter når verten har valgt det
  });
  app.on('rooms', (rooms, problem) => near.update({ rooms, problem }));

  // Hint om taster vises bare når en kontroller er koblet til.
  const hasPad = () => game.input.pads.some(Boolean);
  function watchPads() {
    document.body.classList.toggle('pads', hasPad());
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
    near: () => near.toggle(true, hasPad(), 'host'), // «Vis koden» i oppsettet: tilbake går rett dit igjen
    again: () => game.again(),
    menu: () => game.toMenu(),
    leave: () => goTo(),
    quit: () => twice('quit', () => { if (game.role === 'host') { if (!game.conclude?.()) game.toMenu(); } else goTo(); }),
    restart: () => twice('restart', () => game.restart()),
  };

  return {
    touch,
    overlay: near,
    together: (keys) => near.toggle(true, keys), // fra hovedmenyen
    leave: () => goTo(), // en klient går ut av spillet, til hovedmenyen
    mount(parts) {
      game = parts;
      lockGfx = addGfx(); // innstillingene er på plass nå
      if (game.role === 'host') {
        near.update({ share: { name: game.net.room } });
        game.net.handlers.hosting = (on, problem, code) => near.update({ share: { on, code: code || '', problem: problem || null } });
      } else {
        const params = new URLSearchParams(location.search);
        const failed = (reason) => near.fail(reason, params.get('join'), params.get('code') || '', hasPad());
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
      lockGfx(near.share.on);
      keepAwake(live);
      if (live) near.toggle(false);
    },
    stage: keepAwake,
    haptic(strong, weak) { if (touch.on) app.post('haptic', { strong, weak }); },
    // Det oppsettet viser om de andre: koden hos verten, og romkoden i et rom på nett.
    hostJoin({ peers }) {
      const { on, code } = near.share;
      return { menu: on ? `<span>Kode <b>${esc(code)}</b></span> <span>${connected(peers)}</span> <button class="nearby" data-tap="near">Vis koden</button>` : '', bar: '' };
    },
    clientJoin: ({ cloud, room }) => (cloud ? `<span>Romkode <b>${esc(room)}</b></span>` : ''),
  };
}
