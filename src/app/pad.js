// iPhone som kontroller for en iPad eller Apple TV med delt skjerm (?role=pad&join=ID&code=KODE). Telefonen får ikke øyeblikksbilder:
// den sender bare input, truckvalg og piler til menyen, og viser det verten forteller (se docs/ios/flerspiller.md del 6).
// Ingen three.js og ingen simulering her.
import './pad.css';
import { SIM_VERSION } from '../sim/version.js';
import { TRUCKS } from '../sim/trucks.js';
import { colorOf } from '../sim/looks.js';
import { saved, save, playerId } from '../prefs.js';
import { $, clamp, setText } from '../util.js';
import { app } from './bridge.js';
import { TouchControls } from './touch.js';

const IN_GAP = 1000 / 30 - 2; // ms mellom `in` når noe endres (slingringsmonn for to bilder på 60 Hz)
const IN_IDLE = 100; // ellers så ofte
const TILT_KEY = 'monstertruck.tilt';
const TILT_DEAD = 3, TILT_FULL = 35; // grader

// Skjermene utenom menyen og løpet: overskrift og forklaring. `again`: det er verdt å prøve å koble til på nytt.
const MESSAGES = {
  joining: { title: 'Kobler til …' },
  waiting: { title: 'Venter på den store skjermen …' },
  gone: { title: 'Mistet kontakten', text: 'Prøver å koble til igjen …' },
  quit: { title: 'Verten avsluttet spillet', text: 'Gå tilbake og velg spillet på nytt når verten har åpnet igjen.' },
  full: { title: 'Spillet er fullt', text: 'Du blir med når en plass blir ledig.', again: true },
  wait: { title: 'Løpet er i gang', text: 'Du blir med i neste løp.' },
  out: { title: 'Du er tatt ut', text: 'Trykk på plassen din på den store skjermen for å bli med igjen.' },
  code: { title: 'Feil kode', text: 'Gå tilbake og skriv koden som står på den store skjermen.' },
  version: { title: 'Forskjellig versjon', text: 'Oppdater appen på begge enhetene.' },
  denied: { title: 'Får ikke bruke nettverket', text: 'Slå på «Lokalt nettverk» for Monstertruck i Innstillinger.', again: true },
  timeout: { title: 'Fikk ikke svar', text: 'Sjekk at dere er i samme rom og har Wi-Fi på.', again: true },
  kick: { title: 'Du ble koblet ut', text: 'Verten tok deg ut av spillet.' },
};

const MARKUP = `<div id="pad">
  <header>
    <button data-pad="leave">‹ Forlat</button>
    <p class="who"><b></b><span></span></p>
    <button data-pad="zero">Nullstill</button>
    <button data-pad="tilt" aria-pressed="false">Vri for å styre</button>
  </header>
  <section class="message"><h2></h2><p></p><button data-pad="retry" class="main">Prøv igjen</button></section>
  <section class="menu">
    <div class="truck"><button data-truck="-1" aria-label="Forrige truck">‹</button><p><b></b><span></span></p><button data-truck="1" aria-label="Neste truck">›</button></div>
    <div class="arrows">
      <button data-nav="up" aria-label="Opp">▲</button><button data-nav="left" aria-label="Venstre">◀</button>
      <button data-nav="down" aria-label="Ned">▼</button><button data-nav="right" aria-label="Høyre">▶</button>
    </div>
    <button data-nav="back">Tilbake</button>
    <button data-nav="ok" class="main">OK</button>
  </section>
  <section class="race"><p class="place"><b></b><span></span></p><p class="lap"></p><p class="power"></p></section>
  <section class="done"><p class="place"><b></b><span></span></p><button data-nav="ok" class="main">Kjør igjen</button><button data-nav="back">Bytt bane eller truck</button></section>
  <div id="touch" class="hidden">
    <div class="stick" data-touch="stick">
      <div class="tb jump" data-touch="jump">Hopp</div>
      <div class="steer" data-touch="steer"><span>‹</span><i></i><span>›</span></div>
    </div>
    <div class="tb brake" data-touch="brake">Brems</div>
    <div class="tb gas" data-touch="gas">Gass</div>
  </div>
</div>`;

export function start(params) {
  document.body.classList.add('app');
  $('app').innerHTML = MARKUP;
  const root = $('pad'), q = (s) => root.querySelector(s);
  const touch = new TouchControls($('touch'));
  const pid = playerId();

  let link = 'joining'; // 'joining' | 'on' | 'gone', eller hvorfor vi ikke kom inn
  let status = null; // siste `padst` fra verten
  let picked = false; // har spilleren bladd i truckene siden sist?

  const send = (msg, fast = false) => app.post('send', { to: null, fast, text: JSON.stringify(msg) });
  const join = () => app.post('join', { id: params.get('join') || '', pid, code: params.get('code'), v: SIM_VERSION });
  const connected = () => link === 'on';
  const driving = () => connected() && (status?.st === 'countdown' || status?.st === 'racing');

  // ---------- Vri telefonen for å styre (Swift sender vinkelen) ----------
  let tilt = localStorage.getItem(TILT_KEY) === '1', degrees = 0, zero = 0;
  app.on('tilt', (value) => { if (Number.isFinite(value)) { degrees = value; sample(); } });
  function tiltSteer() {
    const v = degrees - zero, out = Math.abs(v) - TILT_DEAD;
    return out > 0 ? clamp((Math.sign(v) * out) / (TILT_FULL - TILT_DEAD), -1, 1) : 0;
  }
  function setTilt(on) {
    tilt = on;
    localStorage.setItem(TILT_KEY, on ? '1' : '0');
    app.post('tilt', { on });
    zero = degrees;
  }

  // ---------- Input til verten ----------
  let k = 0, jn = 0, jp = false, sent = '', sentAt = 0;
  function sample() {
    const p = touch.player();
    if (p.jump && !jp) jn++; // telles selv om trykket er kortere enn en pakke
    jp = p.jump;
    if (!connected()) return;
    const data = { th: p.throttle, st: tilt && driving() ? tiltSteer() : p.steer, br: p.brake, jp };
    const key = `${data.th}|${data.st.toFixed(2)}|${data.br}|${jp}|${jn}`, now = performance.now();
    if (now - sentAt < (key === sent ? IN_IDLE : IN_GAP)) return;
    sent = key;
    sentAt = now;
    send({ t: 'in', k: ++k, ...data, jn }, true);
  }
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) $('touch').addEventListener(type, sample);
  (function loop() { sample(); requestAnimationFrame(loop); })();

  // ---------- Skjermen ----------
  function render() {
    const st = connected() ? status?.st ?? 'waiting' : link;
    const view = st === 'menu' ? 'menu' : st === 'finished' ? 'done' : driving() ? 'race' : 'message';
    const slot = status?.slot ?? -1, truck = TRUCKS[status?.m], color = slot >= 0 && colorOf({ color: status.c }, slot); // en eldre vert sender ikke fargen
    // Skjermen står i data-view: en klasse med samme navn som en del ville truffet delens egne velgere.
    root.dataset.view = view;
    root.className = `${slot >= 0 ? `c${slot}` : ''}${tilt ? ' tilt' : ''}`;
    if (color) root.style.setProperty('--c', color.ui); else root.style.removeProperty('--c');
    setText(q('.who b'), slot >= 0 ? `Spiller ${slot + 1} (${color.name.toLowerCase()})` : 'Monstertruck');
    setText(q('.who span'), truck && view !== 'menu' ? truck.name : '');
    setText(q('[data-pad="leave"]'), link === 'on' || link === 'gone' ? '‹ Forlat' : '‹ Tilbake');
    q('[data-pad="tilt"]').setAttribute('aria-pressed', tilt);
    touch.show(view === 'race');
    if (view === 'message') {
      const m = MESSAGES[st] ?? MESSAGES.timeout;
      setText(q('.message h2'), m.title);
      setText(q('.message p'), m.text ?? '');
      q('[data-pad="retry"]').classList.toggle('hidden', !m.again);
    } else if (view === 'menu') {
      setText(q('.truck b'), truck?.name ?? '');
      setText(q('.truck span'), truck?.blurb ?? '');
    } else {
      for (const el of root.querySelectorAll('.place')) {
        setText(el.firstChild, `${status.pl}.`);
        setText(el.lastChild, `av ${status.n}`);
      }
      setText(q('.lap'), status.st === 'countdown' ? 'Gjør deg klar!' : `Runde ${status.lap}/${status.laps}`);
      setText(q('.power'), status.pu);
    }
  }

  // Uten kontakt er forrige status utdatert.
  function setLink(next) {
    link = next;
    if (next !== 'on') status = null;
    render();
  }

  // ---------- Fra verten ----------
  app.on('hello', () => {
    setLink('on');
    send({ t: 'pad', v: 1 });
    if (TRUCKS[saved.me]) send({ t: 'truck', m: saved.me }); // trucken vi kjørte sist
  });
  // Er verten bare borte en stund, kobler Swift til igjen av seg selv, og da kommer en ny `hello`.
  app.on('hostgone', (why) => setLink(why === 'quit' || why === 'kick' ? why : 'gone'));
  app.on('joinfail', setLink);
  app.on('data', (_, text) => {
    let m;
    try { m = JSON.parse(text); } catch { return; }
    if (m?.t === 'padst') {
      status = m;
      if (picked && m.st === 'menu') { picked = false; save({ me: m.m }); }
    } else if (m?.t === 'buzz') app.post('haptic', { strong: m.s, weak: m.w });
    else if (m?.t === 'bye') setLink(m.why === 'kick' ? 'kick' : 'gone');
    render();
  });

  // ---------- Knappene ----------
  const taps = {
    leave() {
      send({ t: 'bye', why: 'quit' });
      app.post('leave');
      // Valgene for utvikling og test blir med tilbake til appen.
      const next = new URLSearchParams([...params].filter(([key]) => key === 'app' || key === 'manual'));
      location.href = location.pathname + (next.size ? `?${next}` : '');
    },
    retry() { setLink('joining'); join(); },
    tilt() { setTilt(!tilt); render(); },
    zero() { zero = degrees; },
  };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.pad) taps[b.dataset.pad]();
    else if (b.dataset.nav) send({ t: 'nav', d: b.dataset.nav });
    else if (b.dataset.truck) { picked = true; send({ t: 'truck', d: Number(b.dataset.truck) }); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) send({ t: 'bye', why: 'bg' }); });

  app.post('awake', { on: true }); // ingen rører skjermen mens de venter, så den må holdes våken
  if (tilt) app.post('tilt', { on: true });
  join();
  render();
}
