// «Spill sammen» i appen: bli vert så andre enheter ser deg, bli med i et spill i nærheten eller i et rom over internett.
// Bare visningen og markøren; screen.js gjør jobben. Rammen lages én gang, så kodefeltene beholder tastaturet mens resten oppdateres.
import { esc } from '../util.js';

const CODE_LENGTH = 6;
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const DENIED = 'Appen får ikke bruke det lokale nettverket. Slå på «Lokalt nettverk» for Monstertruck i Innstillinger. <button data-near="settings">Åpne Innstillinger</button>';
const PROBLEMS = {
  denied: DENIED,
  network: 'Fikk ikke kontakt med nettverket. Sjekk at Wi-Fi er på, og prøv igjen.',
  code: 'Feil kode. Se på vertens skjerm og skriv den på nytt.',
  full: 'Spillet er fullt. Vent til en plass blir ledig, og prøv igjen.',
  version: 'Verten har en annen versjon av spillet. Oppdater appen på begge enhetene.',
  quit: 'Verten avsluttet spillet. Velg det på nytt når verten har åpnet igjen.',
  kick: 'Verten tok deg ut av spillet.',
  timeout: 'Fikk ikke svar fra verten. Sjekk at dere er i samme rom og har Wi-Fi på, og prøv igjen.',
};

const cells = (text) => Array.from({ length: CODE_LENGTH }, (_, i) => `<i>${esc(text[i] ?? '')}</i>`).join('');
const codeField = (name, label) => `<label class="code" data-near="code" data-code="${name}">
  <input autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done" aria-label="${label}">
  <span class="cells" aria-hidden="true">${cells('')}</span></label>`;
const keyOf = (el) => `${el.dataset.near}|${el.dataset.id || el.dataset.code || el.dataset.role || ''}`;

export class NearbyPanel {
  // act: { share(på, { p2p }), join(id, kode, rolle), settings(), browse(på), newCode(), cloud(kode), leave() }
  constructor(el, act) {
    this.el = el;
    this.act = act;
    this.rooms = [];
    this.share = { on: false, name: '', code: '', peers: 0, problem: null };
    this.sel = null; // spillet i lista som er valgt
    this.made = ''; // koden til rommet vi har laget
    this.failed = null; // hvorfor vi ikke kom inn hos verten
    this.at = 'share|'; // markøren, som nøkkel fra keyOf
    this.pos = 0; // tegnet markøren står på i kodefeltet
    this.mark = false; // markøren vises bare når noen bruker kontroller
    this.html = new Map();
    el.innerHTML = `<header class="top"><h1>Spill sammen</h1><button data-near="close">Tilbake</button></header>
      <p class="problem hidden" role="alert"></p>
      <div class="cols">
        <section class="hosting"><h2>Vær vert</h2><div class="hostinfo"></div>
          <label class="p2p" data-near="p2p"><input type="checkbox"><span><b>Uten ruter (direkte mellom enhetene)</b>Bruk det når dere ikke har felles nett. Det kan hakke.</span></label>
          <button class="big" data-near="share"></button></section>
        <section class="joining"><h2>Bli med</h2><div class="rooms"></div>${codeField('near', 'Koden verten viser')}
          <button class="big pad" data-near="join" data-role="pad">Bruk som kontroller</button>
          <button class="big screen" data-near="join" data-role="client">Egen skjerm</button></section>
        <section class="online"><h2>Over internett</h2><div class="made"></div>
          <button class="big" data-near="new">Lag et rom</button>${codeField('cloud', 'Romkode')}
          <button class="big" data-near="cloud">Bli med med kode</button></section>
      </div>`;
    this.codes = Object.fromEntries([...el.querySelectorAll('.code')].map((f) => [f.dataset.code, { input: f.querySelector('input'), cells: [...f.querySelectorAll('i')] }]));
    this.p2p = el.querySelector('.p2p input');
    for (const { input } of Object.values(this.codes)) {
      input.addEventListener('input', () => this.type(input, input.value));
      input.addEventListener('keydown', (e) => e.stopPropagation()); // bokstavene skal ikke også styre menyen (M, H, R …)
      input.addEventListener('focus', () => { this.at = keyOf(input.parentElement); this.render(); });
    }
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-near]'); if (b && !b.disabled) this.click(b.dataset); });
    this.render();
  }

  click({ near, id, role }) {
    if (near === 'close') {
      if (this.failed) this.act.leave(); else this.toggle(false);
    } else if (near === 'share') this.act.share(!this.share.on, { p2p: this.p2p.checked });
    else if (near === 'room') { this.sel = id; this.at = 'code|near'; this.pos = this.codes.near.input.value.length % CODE_LENGTH; this.render(); }
    else if (near === 'join') this.act.join(this.sel, this.codes.near.input.value, role);
    else if (near === 'settings') this.act.settings();
    else if (near === 'new') { this.made = this.act.newCode(); this.render(); }
    else if (near === 'enter') this.act.cloud(this.made);
    else if (near === 'cloud') this.act.cloud(this.codes.cloud.input.value);
  }

  type(input, text) {
    input.value = text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
    this.render();
  }

  get open() { return !this.el.classList.contains('hidden'); }

  // mark: panelet ble åpnet med kontroller
  toggle(on = !this.open, mark = false) {
    if (on === this.open) return;
    this.el.classList.toggle('hidden', !on);
    this.mark = mark;
    this.at = 'share|';
    this.act.browse(on);
    this.render();
  }

  // Vi kom ikke inn hos verten: vis hvorfor, med spillet og koden klare til å rettes.
  fail(reason, id, code, mark) {
    this.toggle(true, mark);
    this.failed = reason;
    this.sel = id;
    this.at = 'code|near';
    this.pos = 0;
    this.type(this.codes.near.input, code);
  }

  update(changes) {
    if (changes.share) Object.assign(this.share, changes.share);
    if (changes.rooms) {
      this.rooms = changes.rooms;
      const ok = this.rooms.filter((r) => r.ok);
      if (!ok.some((r) => r.id === this.sel)) this.sel = ok.length === 1 ? ok[0].id : null;
    }
    this.render();
  }

  // Det markøren kan stå på, i den rekkefølgen det står.
  items() { return [...this.el.querySelectorAll('[data-near]')].filter((b) => !b.disabled && b.offsetParent); }

  // Med kontroller: opp/ned (eller sidelengs) flytter markøren, bekreft trykker og tilbake lukker.
  // I et kodefelt bytter opp/ned tegnet, og sidelengs flytter mellom tegnene (og ut av feltet i endene).
  nav({ dx, dy }, confirm, back) {
    if (back) { this.click({ near: 'close' }); return; }
    if (!dx && !dy && !confirm) return;
    this.mark = true;
    const list = this.items(), i = Math.max(0, list.findIndex((b) => keyOf(b) === this.at)), now = list[i];
    const code = now.dataset.near === 'code' ? this.codes[now.dataset.code].input : null;
    let step = confirm ? 0 : dy || dx;
    if (code && dy) {
      step = 0;
      const chars = [...code.value], at = CHARS.indexOf(chars[this.pos]);
      chars[this.pos] = CHARS[at < 0 ? (dy < 0 ? 0 : CHARS.length - 1) : (at - dy + CHARS.length) % CHARS.length];
      this.type(code, chars.join(''));
    } else if (code) {
      const next = confirm ? -1 : this.pos + dx;
      if (next >= 0 && next <= Math.min(code.value.length, CODE_LENGTH - 1)) { this.pos = next; step = 0; }
      else if (confirm) step = 1;
    }
    if (step) {
      const next = list[(i + step + list.length) % list.length];
      this.at = keyOf(next);
      this.pos = 0;
      next.scrollIntoView({ block: 'nearest' });
    } else if (confirm && !code) now.click();
    this.render();
  }

  part(selector, html) {
    if (this.html.get(selector) === html) return;
    this.html.set(selector, html);
    this.el.querySelector(selector).innerHTML = html;
  }

  render() {
    const { on, name, code, peers, problem } = this.share, why = this.failed || problem;
    this.part('.problem', PROBLEMS[why] ?? '');
    this.el.querySelector('.problem').classList.toggle('hidden', !why);
    const others = peers === 1 ? '1 enhet er koblet til' : `${peers} enheter er koblet til`;
    this.part('.hostinfo', on
      ? `<p>De andre velger <b>${esc(name)}</b> og skriver koden</p><div class="cells show">${cells(code)}</div><p class="count">${peers ? others : 'Venter på de andre …'}</p>`
      : '<p>La andre bli med i løpet ditt. Du velger bane og starter.</p>');
    this.part('[data-near="share"]', on ? 'Slutt å være vert' : 'Åpne for andre');
    this.p2p.disabled = on;
    this.part('.rooms', this.rooms.length
      ? this.rooms.map((r) => (r.ok ? `<button class="room${r.id === this.sel ? ' on' : ''}" data-near="room" data-id="${esc(r.id)}" aria-pressed="${r.id === this.sel}">${esc(r.name)}</button>` : `<p>${esc(r.name)} har en annen versjon av spillet. Oppdater appen på begge enhetene.</p>`)).join('')
      : '<p class="blink">Leter etter spill i nærheten …</p>');
    this.part('.made', this.made ? `<p>Gi de andre romkoden</p><div class="cells show">${cells(this.made)}</div><button class="big" data-near="enter">Gå inn i rommet</button>` : '');
    for (const b of this.el.querySelectorAll('[data-near="join"]')) b.disabled = !this.sel || this.codes.near.input.value.length < CODE_LENGTH;
    this.el.querySelector('[data-near="cloud"]').disabled = this.codes.cloud.input.value.length < CODE_LENGTH;
    for (const b of this.el.querySelectorAll('[data-near]')) b.classList.toggle('at', this.mark && keyOf(b) === this.at);
    for (const [field, { input, cells: list }] of Object.entries(this.codes)) {
      list.forEach((c, i) => {
        c.textContent = input.value[i] ?? '';
        c.classList.toggle('cur', this.at === `code|${field}` && i === (this.mark ? this.pos : input.value.length));
      });
    }
  }
}
