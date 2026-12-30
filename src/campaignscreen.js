// Kampanjeskjermene: kapitlet med de fire løpene, løpskortet og resultatet. Skjermen eier bare visningen og markøren, som
// Menu: campaign.js gir den alt i render(), og får valgene tilbake gjennom `act`. Tastene og kontrollerne kommer gjennom nav().
import { LEVEL_LABELS } from './sim/ai.js';
import { biomeForSeed } from './sim/biomes.js';
import { mulberry } from './sim/game.js';
import { buildTrack } from './sim/track.js';
import { GROUND, drawTrack } from './minimap.js';
import { truckPortrait } from './render/truckportrait.js';
import { esc } from './util.js';

const MAP_SIZE = 480;
const COUNT_MS = 700; // så lenge telles poengene opp
const CONFETTI = 28;
const SETTLE_MS = 350; // så lenge etter et skjermbytte teller ingen trykk, så et dobbelttrykk ikke treffer den nye skjermen
// Fargene følger plassen i løpet: spilleren kjører på den første og bossen på den andre.
const PLAYER = 0, BOSS = 1;

const kbd = (...keys) => keys.map((k) => ` <kbd>${k}</kbd>`).join('');
const star = (cls = '') => `<svg class="star ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.5 1.2 6.4-5.7-3.2-5.7 3.2 1.2-6.4-4.7-4.5 6.4-.8z"/></svg>`;
const stars = (n, max) => `<span class="stars" role="img" aria-label="${n} av ${max} stjerner">${Array.from({ length: max }, (_, i) => star(i < n ? 'on' : '')).join('')}</span>`;
const LOCK = '<svg class="lock" viewBox="0 0 24 24" role="img" aria-label="Låst"><path d="M7 10V7.5a5 5 0 0 1 10 0V10"/><rect x="4.5" y="10" width="15" height="11" rx="2.5"/></svg>';
const COIN = '<i class="coin-icon"></i>';
const badge = (type, name) => `<span class="badge t-${esc(type)}">${type === 'coins' ? COIN : ''}${esc(name)}</span>`;
const laps = (n) => `${n} ${n === 1 ? 'runde' : 'runder'}`;

// Kart og portretter tegnes inn i disse når delen er satt inn (se fill).
const mapSlot = (seed) => { const [inner, outer] = GROUND[biomeForSeed(seed)]; return `<i class="map" data-map="${seed}" style="--in:${inner};--out:${outer}"></i>`; };
const rigSlot = (model, color) => `<div class="rig c${color}" data-rig="${model}" data-color="${color}"></div>`;

const goalList = (goals) => `<ul>${goals.map((g) => `<li class="${g.done ? 'done' : ''}">${stars(g.stars, g.stars)}<b>${esc(g.text)}</b>${g.done ? '<svg class="tick" viewBox="0 0 24 24" role="img" aria-label="Klart"><path d="M5 13l5 5 9-11"/></svg>' : ''}</li>`).join('')}</ul>`;
const calmer = (view) => (view.softer ? `<p class="softer">${view.boss ? `${esc(view.boss.name)} tar det` : 'Motstanderne tar det'} litt roligere nå.</p>` : '');
const says = (text) => `<blockquote>${esc(text)}</blockquote>`;

function card(c, i) {
  const picture = c.type === 'boss' ? rigSlot(c.truck, BOSS) : mapSlot(c.seed);
  return `<button class="card t-${esc(c.type)}${c.open ? '' : ' locked'}${c.next ? ' next' : ''}" data-do="open" data-id="${esc(c.id)}" style="--n:${i}"${c.open ? '' : ' disabled'}>
    <span class="pic">${picture}<em class="no">${i + 1}</em>${c.open ? `<span class="laps">${laps(c.laps)}</span>` : LOCK}${c.next ? '<strong class="go">Kjør!</strong>' : ''}</span>
    <span class="text">${badge(c.type, c.typeName)}<b>${esc(c.name)}</b></span>
    ${stars(c.stars, c.maxStars)}</button>`;
}

// Hver skjerm er delt i deler som tegnes hver for seg, så et bytte av truck ikke rører resten. `main` er hovedknappen,
// der markøren starter, skrevet som i keyOf.
const SCREENS = {
  chapter(view) {
    const next = view.cards.find((c) => c.next && c.open) ?? view.cards.find((c) => c.open);
    return {
      main: next ? `open ${next.id}` : 'close ',
      parts: {
        head: `<button class="back" data-do="close">Vanlig spill${kbd('Esc')}</button><h1>${esc(view.name)}</h1>
          <p class="sum"><span>${star('on')}<b>${view.stars}</b>/${view.maxStars}</span><span>${COIN}<b>${view.points}</b> poeng</span></p>`,
        note: view.note ? esc(view.note) : '',
        cards: view.cards.map(card).join(''),
      },
    };
  },

  event(view) {
    const { boss, truck } = view;
    return {
      main: 'start ',
      parts: {
        head: `<button class="back" data-do="back">Tilbake${kbd('Esc')}</button><h1>${esc(view.name)}</h1>${badge(view.type, view.typeName)}`,
        hero: boss ? `${says(boss.intro)}${rigSlot(boss.truck, BOSS)}<dl><div><dt>Pass på</dt><dd>${esc(boss.trait)}</dd></div><div><dt>Smart triks</dt><dd>${esc(boss.tip)}</dd></div></dl>`
          : `${mapSlot(view.seed)}<span class="laps">${laps(view.laps)}</span>${view.best ? `<span class="best">Beste tid <b>${esc(view.best)}</b></span>` : ''}`,
        goals: `${boss ? `<div class="mini">${mapSlot(view.seed)}<span class="laps">${laps(view.laps)}</span></div>` : ''}<div>${goalList(view.goals)}${calmer(view)}</div>`,
        level: LEVEL_LABELS.map((l, i) => `<button class="${i === view.lvl ? 'on' : ''}" data-do="lvl" data-i="${i}" aria-pressed="${i === view.lvl}">${l}</button>`).join(''),
        truck: `<button data-do="truck" data-d="-1" aria-label="Forrige truck">‹</button>${rigSlot(truck.model, PLAYER)}<b>${esc(truck.name)}</b><button data-do="truck" data-d="1" aria-label="Neste truck">›</button>`,
        actions: `<button class="main" data-do="start">START${kbd('Enter', '✕')}</button>`,
      },
    };
  },

  result(view) {
    const { boss } = view;
    const main = view.main === 'retry' ? 'retry' : view.next ? 'next' : 'chapter';
    const labels = { chapter: 'Alle løpene', retry: view.stars < 3 ? 'Prøv igjen' : 'Kjør igjen', next: 'Neste løp' };
    const shown = ['chapter', 'retry', 'next'].filter((id) => id !== main && (id !== 'next' || view.next)).concat(main); // hovedknappen til høyre
    // En stjerne er tatt nå (ny eller ikke), tatt en annen gang, eller ikke tatt ennå.
    const big = [0, 1, 2].map((i) => `<span class="${i < view.stars ? (i < view.before ? 'got' : 'got new') : i < view.before ? 'had' : ''}" style="--n:${Math.max(0, i - view.before)}">${star()}${star('on')}</span>`).join('');
    const party = view.stars === 3 || boss?.beaten;
    return {
      main: `${main} `,
      parts: {
        confetti: party ? Array.from({ length: CONFETTI }, (_, i) => `<i class="c${i % 5}" style="--x:${(i * 37) % 100};--n:${i % 7};--r:${(i * 83) % 360}"></i>`).join('') : '',
        head: `<h1>${esc(view.title)}</h1>`,
        hero: `<div class="big" role="img" aria-label="${view.stars} av 3 stjerner">${big}</div>${boss ? `<div class="speaker">${rigSlot(boss.truck, BOSS)}${says(boss.says)}</div>` : ''}`,
        goals: `<div>${goalList(view.goals)}${calmer(view)}</div>`,
        points: `<ul>${view.parts.map((p) => `<li>${esc(p.label)} <b data-count="${p.n}">+${p.n}</b></li>`).join('')}</ul>
          <p>${COIN}<strong data-count="${view.points}">+${view.points}</strong> poeng</p><p class="total">Du har ${view.total} poeng</p>`,
        actions: shown.map((id) => `<button class="${id === main ? 'main' : ''}" data-do="${id}">${labels[id]}${id === main ? kbd('Enter', '✕') : ''}</button>`).join(''),
      },
    };
  },

  blocked: (view) => ({
    main: 'close ',
    parts: { head: '<h1>Kampanje</h1>', message: esc(view.text), actions: '<button class="main" data-do="close">Vanlig spill</button>' },
  }),
};

// Hva en knapp gjør, som tekst. Markøren huskes slik, for knappen selv byttes ut når delen tegnes på nytt.
const keyOf = ({ dataset: d }) => `${d.do} ${d.id ?? d.i ?? d.d ?? ''}`;

// Lerretene fra portrettene er hurtiglagret og kan stå i menyen samtidig, så de kopieres.
function copy(canvas) {
  const c = document.createElement('canvas');
  c.width = canvas.width;
  c.height = canvas.height;
  c.getContext('2d').drawImage(canvas, 0, 0);
  return c;
}

const maps = new Map(); // banekart per frø
function trackMap(seed) {
  if (!maps.has(seed)) maps.set(seed, drawTrack(buildTrack(mulberry(seed)), MAP_SIZE).canvas);
  return copy(maps.get(seed));
}

export class CampaignScreen {
  // act: { open(id), start(), lvl(i), truck(dir), back(), next(), retry(), chapter(), close() }
  constructor(el, act, settle = SETTLE_MS) {
    this.el = el;
    this.settle = settle;
    this.shownAt = -Infinity; // da skjermen sist ble byttet
    this.act = act;
    this.last = 'null'; // visningen som er tegnet
    this.page = null; // hvilken skjerm det er
    this.keys = new Map(); // hva som sist ble tegnet i hver del
    this.at = this.main = '';
    // Som i menyen tar ikke musa fokus, så Enter gjelder markøren.
    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-do]'); if (b && !b.disabled) this.click(b, e.detail > 0); });
    // Er en knapp valgt med Tab, trykker nettleseren på den selv. Spillet skal ikke se tasten, for da ble det to trykk.
    el.addEventListener('keydown', (e) => {
      if (!['Enter', 'NumpadEnter', 'Space'].includes(e.code) || !e.target.closest('button')) return;
      e.stopPropagation();
      if (e.repeat) e.preventDefault();
    });
    el.addEventListener('focusin', (e) => { const b = e.target.closest('[data-do]'); if (b) this.mark(keyOf(b)); });
    // Ringen rundt markøren er bare i veien for den som peker.
    document.addEventListener('pointerdown', () => this.el.classList.add('pointer'), true);
  }

  get open() { return !this.el.classList.contains('hidden'); }

  get items() { return [...this.el.querySelectorAll('[data-do]:not(:disabled)')]; }

  get settling() { return performance.now() - this.shownAt < this.settle; }

  // Etter et klikk på nivå eller truck står markøren på hovedknappen, så Enter starter løpet.
  click(b, pointer = false) {
    if (this.settling) return;
    const { act } = this, { do: what, id, i, d } = b.dataset;
    this.mark(pointer ? this.main : keyOf(b));
    if (what === 'open') act.open(id);
    else if (what === 'lvl') act.lvl(Number(i));
    else if (what === 'truck') act.truck(Number(d));
    else act[what]();
  }

  // Setter markøren. Finnes ikke knappen lenger, går den til hovedknappen.
  mark(key) {
    const items = this.items;
    this.at = items.some((b) => keyOf(b) === key) ? key : this.main;
    for (const b of items) b.classList.toggle('at', keyOf(b) === this.at);
  }

  nav({ dx, dy }, confirm, back) {
    if (!this.open || (!dx && !dy && !confirm && !back) || ((confirm || back) && this.settling)) return;
    this.el.classList.remove('pointer');
    if (back) { this.act.back(); return; }
    const items = this.items, now = items.find((b) => keyOf(b) === this.at);
    if (!now) return;
    if (confirm) { this.click(now); return; }
    if (this.el.contains(document.activeElement)) document.activeElement.blur(); // ellers ville Enter truffet knappen Tab sto på
    const to = nearest(now, items, dy ? 0 : dx, dy);
    if (to) this.mark(keyOf(to));
  }

  render(view) {
    const json = JSON.stringify(view ?? null);
    if (json === this.last) return;
    this.last = json;
    this.el.classList.toggle('hidden', !view);
    if (!view) {
      this.page = null;
      this.el.replaceChildren();
      return;
    }
    const { main, parts } = SCREENS[view.screen](view), page = `${view.screen} ${view.id ?? ''}`, fresh = page !== this.page;
    if (fresh) {
      this.page = page;
      this.shownAt = performance.now();
      this.keys.clear();
      this.el.innerHTML = `<div class="page ${view.screen}${view.boss ? ' versus' : ''}">${Object.keys(parts).map((id) => `<div class="${id}"></div>`).join('')}</div>`;
      this.el.scrollTop = 0;
    }
    this.main = main;
    for (const [id, html] of Object.entries(parts)) {
      if (this.keys.get(id) === html) continue;
      this.keys.set(id, html);
      const el = this.el.querySelector(`.page > .${id}`);
      el.innerHTML = html;
      this.fill(el);
    }
    this.mark(fresh ? main : this.at);
    if (fresh && view.screen === 'result') this.count();
  }

  fill(el) {
    for (const i of el.querySelectorAll('[data-map]')) i.append(trackMap(Number(i.dataset.map)));
    for (const i of el.querySelectorAll('[data-rig]')) i.append(copy(truckPortrait(Number(i.dataset.rig), Number(i.dataset.color), 640, 400)));
  }

  // Teller poengene opp. Det er bare pynt: tallene står der fra før, og knappene virker hele tiden.
  count() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const numbers = [...this.el.querySelectorAll('[data-count]')], from = performance.now();
    const tick = (now) => {
      const k = Math.min(1, Math.max(0, now - from) / COUNT_MS);
      for (const b of numbers) b.textContent = `+${Math.round(b.dataset.count * k)}`;
      if (k < 1 && numbers[0]?.isConnected) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}

// Knappen som ligger nærmest i retningen. Det som ligger rett fram går alltid foran det som ligger på skrå.
function nearest(now, items, dx, dy) {
  const a = now.getBoundingClientRect();
  let best = null, least = Infinity;
  for (const b of items) {
    if (b === now) continue;
    const r = b.getBoundingClientRect();
    const ahead = dx > 0 ? r.left - a.right : dx ? a.left - r.right : dy > 0 ? r.top - a.bottom : a.top - r.bottom;
    if (ahead < -6) continue; // -6: litt overlapp er lov, for knapper som spretter er større enn plassen sin
    const [a0, a1, r0, r1] = dx ? [a.top, a.bottom, r.top, r.bottom] : [a.left, a.right, r.left, r.right];
    const gap = Math.max(0, r0 - a1, a0 - r1), skew = Math.abs(r0 + r1 - a0 - a1) / 2;
    const cost = Math.max(0, ahead) + (gap ? 1e4 + gap * 3 : 0) + skew * 0.1;
    if (cost < least) { least = cost; best = b; }
  }
  return best;
}
