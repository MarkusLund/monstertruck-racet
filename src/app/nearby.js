// «Spill sammen» i appen, delt i sider som spør om én ting: vær vert så andre enheter ser deg, bli med i et spill i nærheten, eller
// spill i et rom på nett. Bare visningen og markøren; screen.js gjør jobben. Rammen lages én gang, så kodefeltene beholder tastaturet
// mens resten oppdateres. Se docs/hovedmeny.md.
import { icon } from '../campaignicons.js';
import { nearest } from '../campaignscreen.js';
import { esc, setText } from '../util.js';

const CODE_LENGTH = 6;
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const PROBLEMS = {
  denied: 'Appen får ikke bruke det lokale nettverket. Slå på «Lokalt nettverk» for Monstertruck i Innstillinger. <button data-near="settings">Åpne Innstillinger</button>',
  network: 'Fikk ikke kontakt med nettverket. Sjekk at Wi-Fi er på, og prøv igjen.',
  code: 'Feil kode. Se på vertens skjerm og skriv den på nytt.',
  full: 'Spillet er fullt. Vent til en plass blir ledig, og prøv igjen.',
  version: 'Verten har en annen versjon av spillet. Oppdater appen på begge enhetene.',
  quit: 'Verten avsluttet spillet. Åpner det igjen, får det en ny kode.',
  kick: 'Verten tok deg ut av spillet.',
  timeout: 'Fikk ikke svar fra verten. Sjekk at dere er i samme rom og har Wi-Fi på, og prøv igjen.',
};
// Sidene, og hvilken side «Tilbake» går opp til.
const PAGES = {
  start: { title: 'Spill sammen' },
  host: { title: 'Vær vert', up: 'start' },
  join: { title: 'Bli med', up: 'start' },
  code: { title: 'Skriv koden', up: 'join' },
  make: { title: 'Lag et rom', up: 'start' },
  cloud: { title: 'Bli med med kode', up: 'start' },
};
const SEARCHES = ['join', 'code']; // sidene som leter etter spill. Den første gangen spør iPhonen om lov til å bruke lokalt nettverk

const BACK = icon('M14.5 5.5L8 12l6.5 6.5');
const HOST = icon('M12 10.2v.1M12 14v7M8.6 14.2a5 5 0 0 1 0-7.4M15.4 6.8a5 5 0 0 1 0 7.4M5.6 17a9 9 0 0 1 0-13M18.4 4a9 9 0 0 1 0 13');
const JOIN = icon('M13 4h6.5v16H13M3.5 12H14M10 7.5l4.5 4.5-4.5 4.5');
const ROOM = icon('M3 11.5L12 4l9 7.5M5.5 9.5V20h13V9.5M12 11.5v5.5M9.2 14.2h5.6');
const CODE = icon('M3 6.5h18v11H3zM7.5 12v.1M12 12v.1M16.5 12v.1');
const SEARCH = icon('M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.4 15.4L21 21');
const DEVICE = icon('M7 2.5h10v19H7zM11 18.5h2');
const ROLES = {
  client: ['Kjør på denne skjermen', 'Du ser løpet ditt her', icon('M3 5h18v11.5H3zM8.5 20.5h7M12 16.5v4')],
  pad: ['Bruk som kontroller', 'Se på den andre skjermen, og styr her', icon('M7.5 7h9a5 5 0 0 1 4.9 4l.9 4.3a2.4 2.4 0 0 1-4.2 2L16 15H8l-2.1 2.3a2.4 2.4 0 0 1-4.2-2l.9-4.3a5 5 0 0 1 4.9-4zM8.3 9.3v3.4M6.6 11h3.4M15 12v.1M17.3 10v.1')],
};
// På telefonen er kontroller det viktigste, på en stor skjerm er det egen skjerm.
const roles = () => (window.matchMedia('(max-height: 500px)').matches ? ['pad', 'client'] : ['client', 'pad']);

export const connected = (n) => (n === 1 ? '1 enhet er koblet til' : `${n} enheter er koblet til`);
const cells = (text) => Array.from({ length: CODE_LENGTH }, (_, i) => `<i>${esc(text[i] ?? '')}</i>`).join('');
const shown = (code) => `<div class="cells show">${cells(code)}</div>`;
const codeField = (name, label) => `<label class="code" data-near="code" data-code="${name}">
  <input autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done" aria-label="${label}">
  <span class="cells" aria-hidden="true">${cells('')}</span></label>`;
const choice = (near, img, name, text, extra = '') => `<button class="choice" data-near="${near}"${extra}><i>${img}</i><b>${name}</b><span>${text}</span></button>`;
const SPELL = '<p class="hint spell">Med kontroller: opp og ned bytter bokstav, og høyre går til den neste.</p>';
const keyOf = (el) => `${el.dataset.near}|${el.dataset.id || el.dataset.code || el.dataset.role || ''}`;

export class NearbyPanel {
  // act: { share(på, { p2p }), race(), join(id, kode, rolle), settings(), browse(på), newCode(), cloud(kode), leave() }
  constructor(el, act) {
    this.el = el;
    this.act = act;
    this.page = this.root = 'start'; // root: siden «Tilbake» lukker panelet fra
    this.rooms = [];
    this.share = { on: false, name: '', code: '', peers: 0, problem: null };
    this.p2p = false; // «Uten ruter»
    this.looking = false; // leter etter spill
    this.trouble = null; // hvorfor vi ikke kan lete
    this.sel = { id: null, name: '' }; // spillet som er valgt. Uten id er det borte for øyeblikket
    this.made = ''; // koden til rommet vi har laget
    this.stuck = false; // siden er en klient som ikke er med i noe spill, så panelet kan ikke lukkes, bare forlates
    this.failed = null; // hvorfor vi ikke kom inn hos verten
    this.at = ''; // markøren, som nøkkel fra keyOf. Tom: hovedhandlingen på siden
    this.pos = 0; // tegnet markøren står på i kodefeltet
    this.mark = false; // markøren vises bare når noen bruker kontroller
    this.html = new Map();
    el.innerHTML = `<header class="top"><button data-near="back">${BACK}Tilbake</button><h1></h1><button class="small" data-near="stop">Slutt å være vert</button></header>
      <section data-page="start">
        <div class="groups">
          <div><h2>Her i rommet</h2>${choice('host', HOST, 'Vær vert', '')}${choice('find', JOIN, 'Bli med', 'Kjør i spillet til en venn')}</div>
          <div><h2>På nett</h2>${choice('make', ROOM, 'Lag et rom', 'Gi koden til vennene dine')}${choice('cloud', CODE, 'Bli med med kode', 'Skriv koden du har fått')}</div>
        </div>
        <p class="tip">Flere kan spille på denne skjermen: koble til kontrollere.</p>
      </section>
      <section data-page="host"><div class="plate"></div>
        <footer><button class="p2p" data-near="p2p"><i></i><span><b>Uten ruter</b><small></small></span></button><button class="main" data-near="race"></button></footer></section>
      <section data-page="join"><div class="rooms"></div></section>
      <section data-page="code">${codeField('near', 'Koden verten viser')}<div class="hint"></div>${SPELL}<div class="roles"></div></section>
      <section data-page="make"><div class="plate"></div><footer><button class="main" data-near="enter">Gå inn i rommet</button></footer></section>
      <section data-page="cloud">${codeField('cloud', 'Romkode')}<div class="hint"><p>Be om koden fra den som laget rommet.</p></div>${SPELL}<footer><button class="main" data-near="go">Bli med</button></footer></section>`;
    this.sections = [...el.querySelectorAll('section')];
    this.codes = Object.fromEntries([...el.querySelectorAll('.code')].map((f) => [f.dataset.code, { input: f.querySelector('input'), cells: [...f.querySelectorAll('i')] }]));
    for (const { input } of Object.values(this.codes)) {
      input.addEventListener('input', () => {
        this.failed = null; // koden rettes
        this.type(input, input.value);
        if (input.value.length < CODE_LENGTH) return;
        this.at = '';
        input.blur(); // koden er full: tastaturet går vekk, så valgene under synes
      });
      input.addEventListener('keydown', (e) => { if (e.code !== 'Escape') e.stopPropagation(); }); // bokstavene skal ikke også styre menyen (M, H, R …)
      input.addEventListener('focus', () => { this.at = keyOf(input.parentElement); this.render(); });
    }
    el.addEventListener('mousedown', (e) => { if (!e.target.closest('.code')) e.preventDefault(); }); // knappene tar ikke fokus, så Enter gjelder markøren
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-near]'); if (b && !b.disabled) this.click(b.dataset); });
  }

  click({ near, id, role }) {
    const { act, codes, share } = this;
    if (near === 'back') this.back();
    else if (near === 'host') { this.go('host'); if (!share.on) this.openUp(); }
    else if (near === 'find') this.go('join');
    else if (near === 'make') { this.made ||= act.newCode(); this.go('make'); }
    else if (near === 'cloud') this.go('cloud');
    else if (near === 'stop') { act.share(false); this.back(); }
    else if (near === 'p2p') { this.p2p = !this.p2p; this.openUp(); }
    else if (near === 'race') { if (share.problem) this.openUp(); else act.race(); }
    else if (near === 'room') {
      if (id !== this.sel.id) codes.near.input.value = ''; // hvert spill har sin kode
      this.sel = this.rooms.find((r) => r.id === id);
      this.failed = null;
      this.go('code');
    }
    else if (near === 'join') act.join(this.sel.id, codes.near.input.value, role);
    else if (near === 'settings') act.settings();
    else if (near === 'enter') act.cloud(this.made);
    else if (near === 'go') act.cloud(codes.cloud.input.value);
  }

  // Åpner for andre, også på nytt når «Uten ruter» endres: Swift stopper det forrige først, og spillet får en ny kode.
  openUp() {
    Object.assign(this.share, { code: '', problem: null });
    this.act.share(true, { p2p: this.p2p });
    this.render();
  }

  go(page) {
    this.page = page;
    this.el.querySelector(':focus')?.blur();
    this.at = '';
    this.pos = 0;
    this.search();
    this.render();
    const field = this.codes[{ code: 'near', cloud: 'cloud' }[page]];
    if (!field || field.input.value.length === CODE_LENGTH) return;
    this.at = keyOf(field.input.parentElement);
    if (this.mark) this.render(); else field.input.focus(); // tastaturet kommer med en gang
  }

  // Ett steg opp.
  back() {
    if (this.page !== this.root) this.go(PAGES[this.page].up);
    else if (this.stuck) this.act.leave();
    else this.toggle(false);
  }

  // Leter bare mens «Bli med» vises.
  search() {
    const on = this.open && SEARCHES.includes(this.page);
    if (on === this.looking) return;
    this.looking = on;
    this.rooms = [];
    this.trouble = null;
    this.act.browse(on);
  }

  type(input, text) {
    input.value = text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
    this.render();
  }

  get open() { return !this.el.classList.contains('hidden'); }

  // mark: panelet ble åpnet med kontroller. root: siden det åpnes på, og som «Tilbake» lukker det fra.
  toggle(on = !this.open, mark = false, root = 'start') {
    if (on === this.open) return;
    this.el.classList.toggle('hidden', !on);
    this.mark = mark;
    this.root = root;
    this.go(root === 'start' && this.share.on ? 'host' : root);
  }

  // Vi kom ikke inn hos verten: vis hvorfor, med spillet og koden klare til å rettes.
  fail(reason, id, code, mark) {
    this.toggle(true, mark, 'join');
    this.stuck = true;
    this.failed = reason;
    this.sel = { id, name: '' };
    this.codes.near.input.value = code;
    this.go('code');
    if (reason === 'code') this.at = 'code|near';
    this.render();
  }

  update({ share, rooms, problem }) {
    if (share) Object.assign(this.share, share);
    if (rooms) {
      this.rooms = rooms;
      this.trouble = problem || null;
      // Åpner verten på nytt, har spillet fått en ny id. Etter en feil kjenner vi ikke navnet, og da må det være det eneste.
      const ok = rooms.filter((r) => r.ok), { id, name } = this.sel;
      this.sel = ok.find((r) => r.id === id) ?? ok.find((r) => r.name === name) ?? (!name && ok.length === 1 ? ok[0] : { id: null, name });
    }
    this.render();
  }

  // Det markøren kan stå på, og det den står på: hovedhandlingen til noen flytter den.
  items() { return [...this.el.querySelectorAll('[data-near]')].filter((b) => !b.disabled && b.offsetParent); }
  here(list = this.items()) { return list.find((b) => keyOf(b) === this.at) ?? list.find((b) => b.matches('.main')) ?? list[1] ?? list[0]; } // den første er «Tilbake»

  // Med kontroller: piler flytter markøren, bekreft trykker og tilbake går ett steg opp.
  nav({ dx, dy }, confirm, back) {
    if (back) { this.back(); return; }
    if (!dx && !dy && !confirm) return;
    this.mark = true;
    const list = this.items(), now = this.here(list);
    if (now.dataset.near !== 'code' || !this.edit(this.codes[now.dataset.code].input, dx, dy, confirm)) {
      if (confirm) now.click();
      else {
        const to = nearest(now, list, dy ? 0 : dx, dy);
        if (to) this.at = keyOf(to);
        this.pos = 0;
      }
    }
    this.render();
  }

  // I et kodefelt bytter opp og ned tegnet, og sidelengs flytter mellom tegnene. Gir false når markøren skal ut av feltet til venstre.
  // Er koden full, går bekreft og pilen etter det siste tegnet videre til hovedhandlingen.
  edit(input, dx, dy, confirm) {
    const chars = [...input.value], full = chars.length === CODE_LENGTH;
    if (dy) {
      const at = CHARS.indexOf(chars[this.pos]);
      chars[this.pos] = CHARS[at < 0 ? (dy < 0 ? 0 : CHARS.length - 1) : (at - dy + CHARS.length) % CHARS.length];
      this.failed = null;
      this.type(input, chars.join(''));
    } else if (full && (confirm || this.pos + dx === CODE_LENGTH)) this.at = '';
    else if (this.pos + dx < 0) return false;
    else this.pos = Math.min(this.pos + dx, chars.length, CODE_LENGTH - 1);
    return true;
  }

  part(selector, html) {
    if (this.html.get(selector) === html) return;
    this.html.set(selector, html);
    this.el.querySelector(selector).innerHTML = html;
  }

  render() {
    if (!this.open) return;
    const { page, codes, sel } = this, { on, name, code, peers, problem } = this.share, $ = (selector) => this.el.querySelector(selector);
    const warn = (why) => `<p class="problem" role="alert">${PROBLEMS[why] ?? PROBLEMS.network}</p>`;
    setText($('h1'), PAGES[page].title);
    for (const s of this.sections) s.classList.toggle('hidden', s.dataset.page !== page);
    $('[data-near="stop"]').classList.toggle('hidden', page !== 'host' || !on);

    this.part('[data-near="host"] span', on ? connected(peers) : 'Vennene blir med hos deg');
    this.part('[data-page="host"] .plate', problem ? warn(problem)
      : !code ? '<p class="blink">Åpner spillet …</p>'
        : `<p>Vennene dine velger <b>${esc(name)}</b> og skriver koden</p>${shown(code)}<p class="count">${peers ? DEVICE.repeat(peers) + connected(peers) : '<span class="blink">Venter på vennene dine …</span>'}</p>`);
    this.part('[data-near="race"]', problem ? 'Prøv igjen' : 'Velg bane og start');
    this.part('.p2p small', peers ? 'Kan ikke byttes mens noen er koblet til' : 'Når dere mangler Wi-Fi. Kan hakke');
    $('.p2p').disabled = peers > 0; // et bytte ville kastet dem ut
    $('.p2p').setAttribute('aria-pressed', this.p2p);

    this.part('.rooms', this.trouble ? warn(this.trouble) : this.rooms.length
      ? this.rooms.map((r) => (r.ok ? choice('room', DEVICE, esc(r.name), 'Bli med her', ` data-id="${esc(r.id)}"`) : `<p class="old">${esc(r.name)} har en annen versjon av spillet. Oppdater appen på begge enhetene.</p>`)).join('')
      : `<div class="empty">${SEARCH}<p class="blink">Leter etter spill i nærheten …</p><p>Vennen din må trykke «Spill sammen» og «Vær vert».</p></div>`);
    const ready = sel.id && codes.near.input.value.length === CODE_LENGTH;
    this.part('[data-page="code"] .hint', this.failed || this.trouble ? warn(this.failed || this.trouble)
      : !sel.id ? '<p class="blink">Leter etter spillet …</p>'
        : ready ? '<p>Hva vil du bruke denne til?</p>' : `<p>Koden står på skjermen til ${sel.name ? `<b>${esc(sel.name)}</b>` : 'verten'}.</p>`);
    this.part('.roles', ready ? roles().map((role) => choice('join', ROLES[role][2], ROLES[role][0], ROLES[role][1], ` data-role="${role}"`)).join('') : '');
    $('.roles button')?.classList.add('main');

    this.part('[data-page="make"] .plate', `<p>Gi koden til vennene dine</p>${shown(this.made)}<p>De velger «Bli med med kode»</p>`);
    $('[data-near="go"]').disabled = codes.cloud.input.value.length < CODE_LENGTH;

    const now = this.here();
    this.el.classList.toggle('keys', this.mark);
    for (const b of this.el.querySelectorAll('[data-near]')) b.classList.toggle('at', this.mark && b === now);
    for (const { input, cells: list } of Object.values(codes)) {
      list.forEach((c, i) => {
        c.textContent = input.value[i] ?? '';
        c.classList.toggle('cur', now === input.parentElement && i === (this.mark ? this.pos : input.value.length));
      });
    }
  }
}
