// Oppsettskjermen: et løp på tre sider. «hub» viser trucken eller spillerne, banen, reglene og START, og «track» og «rules» er
// der banen og reglene velges (se docs/hovedmeny.md). Den samme skjermen brukes av verten og av spillerne i en nettlobby. Menyen
// eier bare visningen, siden og markøren: host.js eller client.js gir den alt den skal vise i render(), og får valgene tilbake
// gjennom `act`.
import { BIOMES, biomeForSeed } from './sim/biomes.js';
import { buildTrack } from './sim/track.js';
import { mulberry } from './sim/game.js';
import { colorOf } from './sim/looks.js';
import { trackName } from './sim/tracknames.js';
import { icon } from './campaignicons.js';
import { sceneSvg } from './campaignmap.js';
import { GROUND, drawTrack } from './minimap.js';
import { LAP_CHOICES, suggestSeeds } from './sim/setup.js';
import { LEVEL_LABELS } from './sim/ai.js';
import { TRUCKS } from './sim/trucks.js';
import { truckPortrait } from './render/truckportrait.js';
import { trackRecord } from './records.js';
import { fmtTime } from './stats.js';
import { clamp, esc } from './util.js';

export const BIOME_NAMES = { fjord: 'Fjorden', orken: 'Ørkenen', sno: 'Vinterfjellet', strand: 'Stranda', vulkan: 'Vulkanen', host: 'Høstskogen', mane: 'Månen', by: 'Byen' };
const STYLE_NAMES = { fart: 'Fartsbane', teknisk: 'Teknisk', atter: 'Åttetall', motocross: 'Motocross', fjellpass: 'Fjellpass', rundbane: 'Rundbane', knute: 'Knute', sloyfe: 'Sløyfer' };
// Det markøren kan stå på, side for side, i rekkefølgen opp og ned blar. FIRST er der den står når siden åpnes.
const PAGES = { hub: ['truck', 'track', 'rules', 'start'], track: ['biome', 'track'], rules: ['laps', 'ai', 'lvl'] };
const FIRST = { hub: 'start', track: 'biome', rules: 'laps' };
const TITLES = { track: 'Velg bane', rules: 'Regler' };
const CARD_MAP = 320, BIG_MAP = 480; // lerretene til banekartene, i piksler
const PREV = icon('M15 4.5L7.5 12l7.5 7.5'), NEXT = icon('M9 4.5l7.5 7.5L9 19.5');
const LOOK_KEYS = ['color', 'skin', 'flame'];

const kbd = (k) => (k ? ` <kbd>${esc(k)}</kbd>` : '');
const lookText = (look) => esc(LOOK_KEYS.map((k) => look?.[k] ?? '').join(' '));

// Alt som vises om en bane. Å bygge den tar et par millisekunder, så det gjøres én gang per frø.
const infos = new Map();
export function trackInfo(seed, built = null) {
  if (!infos.has(seed)) {
    if (infos.size > 60) infos.clear();
    const track = built ?? buildTrack(mulberry(seed)), biome = biomeForSeed(seed), [inner, outer] = GROUND[biome];
    infos.set(seed, {
      name: trackName(seed, biome, track.style), biome, style: STYLE_NAMES[track.style], ground: `--in:${inner};--out:${outer}`, track, maps: {},
      km: (track.length / 1000).toLocaleString('nb', { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    });
  }
  return infos.get(seed);
}
// Kartet over banen. Kortet og det store kartet vises samtidig, så de har hvert sitt lerret.
export function trackMap(seed, size) {
  const { maps, track } = trackInfo(seed);
  return maps[size] ??= drawTrack(track, size).canvas;
}

export class Menu {
  // act: { set(endring), ai(antall), lvl(nivå), truck(nøkkel, retning), seat(nøkkel), start(), go() }, og når de finnes her:
  // home() til hovedmenyen, leave() ut av spillet og campaign()
  constructor(el, act) {
    this.el = el;
    this.act = act;
    this.cue = () => {}; // lyden for flytting og trykk (settes i main.js). Et truckbytte har sin egen, fra verten eller klienten
    this.view = null;
    this.keys = new Map(); // hva som sist ble tegnet i hver del, så DOM-en bare røres når noe er endret
    this.slots = [...el.querySelectorAll('.slot')];
    this.pages = [...el.querySelectorAll('section[data-page]')];
    this.rows = Object.fromEntries([...el.querySelectorAll('[data-row]')].map((row) => [row.dataset.row, row]));
    // Knappene tar ikke fokus fra musa: da ville neste Enter trykket på knappen i stedet for det markøren står på.
    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-do]'); if (b && !b.disabled) this.click(b.dataset); });
    // Er en knapp valgt med Tab, gjelder Enter og mellomrom den og ikke hele menyen.
    el.addEventListener('keydown', (e) => { if (['Enter', 'Space'].includes(e.code) && e.target.closest('button')) e.stopPropagation(); });
    el.classList.add('pointer'); // markøren vises først når noen bruker taster eller kontroller
    this.show('hub');
  }

  // Bytter side. I løpet står markøren alltid på START når man kommer dit.
  show(page) {
    this.page = page;
    this.el.dataset.page = page;
    for (const s of this.pages) s.classList.toggle('hidden', s.dataset.page !== page);
    this.mark(FIRST[page]);
    this.renderTop();
  }

  mark(at) {
    this.at = at;
    for (const s of this.pages) for (const e of s.querySelectorAll('[data-item], [data-row]')) e.classList.toggle('at', s.dataset.page === this.page && (e.dataset.item ?? e.dataset.row) === at);
  }

  click(d) {
    const { act } = this;
    if (!this.view) return undefined;
    if (!['truck', 'deal'].includes(d.do)) this.cue(d.do === 'back' ? 'back' : 'tap');
    if (d.do === 'back') return this.page === 'hub' ? (act.home ?? act.leave)?.() : this.show('hub');
    if (d.do === 'open') return this.show(d.to);
    if (d.do === 'campaign') return act.campaign?.();
    if (d.do === 'deal') return this.deal();
    if (d.do === 'start') return act.start();
    if (d.do === 'go') return act.go();
    if (d.do === 'seat') return act.seat(d.key);
    if (d.do === 'truck') return act.truck(d.key, Number(d.d));
    this.mark(d.do);
    this.choose(d.do, Number(d.i));
    return d.do === 'track' ? this.show('hub') : undefined; // banen er valgt, så da er det bare START igjen
  }

  // Valgene i en rad, som plassnummer: hvilket som er valgt nå, og hvor mange det er.
  current(row) {
    const { setup, ai, lvl, maxAi } = this.view;
    if (row === 'biome') return { at: BIOMES.indexOf(setup.biome) + 1, n: BIOMES.length + 1 };
    if (row === 'track') return { at: this.seeds().indexOf(setup.seed) + 1, n: this.seeds().length + 1 };
    if (row === 'laps') return { at: LAP_CHOICES.indexOf(setup.laps), n: LAP_CHOICES.length };
    if (row === 'ai') return { at: ai, n: maxAi + 1 };
    return { at: lvl, n: LEVEL_LABELS.length };
  }

  choose(row, i) {
    const { act } = this;
    if (row === 'biome') act.set({ biome: i ? BIOMES[i - 1] : null, seed: null });
    else if (row === 'track') act.set({ seed: i ? this.seeds()[i - 1] : null });
    else if (row === 'laps') act.set({ laps: LAP_CHOICES[i] });
    else if (row === 'ai') act.ai(i);
    else act.lvl(i);
  }

  // Piltaster, d-pad, stikke og piler på en telefon, som i de andre panelene. key: plassen til den som trykket, når den er kjent.
  nav({ dx, dy, key }, confirm, back) {
    if (!this.view) return;
    if (dx || dy) {
      this.el.classList.remove('pointer');
      if (dy) { const items = PAGES[this.page]; this.cue('move'); this.mark(items[(items.indexOf(this.at) + dy + items.length) % items.length]); }
      if (dx) this.sideways(dx, key);
    }
    if (confirm) this.confirm();
    else if (back) this.back();
  }

  // På en underside endres valget i raden med en gang. I løpet blar den i truckene, og mot venstre går den til dem.
  sideways(dx, key) {
    if (this.page !== 'hub') {
      const { at, n } = this.current(this.at), next = clamp(at + dx, 0, n - 1);
      if (next !== at) { this.cue('tap'); this.choose(this.at, next); }
    } else if (this.at === 'truck') this.turn(dx, key);
    else if (dx < 0) { this.cue('move'); this.mark('truck'); }
  }

  // Den som trykker, bytter sin egen truck. Tastaturet har ingen egen plass her, så det bytter for den som har taster til det.
  turn(dx, key) {
    const players = this.view.slots.filter((s) => s.kind !== 'bot');
    const who = players.find((s) => s.key === key) ?? players.find((s) => s.keys?.[0]) ?? players.find((s) => s.keys);
    if (who) this.act.truck(who.key, dx);
  }

  confirm() {
    if (this.page !== 'hub' || this.at !== 'start' || !this.view.waiting) this.cue('tap');
    if (this.page !== 'hub') this.show('hub');
    else if (this.at === 'truck') this.mark('start'); // trucken er valgt
    else if (this.at !== 'start') this.show(this.at);
    else if (!this.view.waiting) this.act.start();
  }

  // ○ og Esc går ett steg opp. En klient har ingen hovedmeny, og går ikke ut av lobbyen ved et uhell.
  back() {
    if (this.page !== 'hub' || this.act.home) this.cue('back');
    if (this.page === 'hub') this.act.home?.();
    else this.show('hub');
  }

  // Nye baneforslag. Bunken er et tall som følger med oppsettet, så alle i lobbyen får de samme.
  deal() {
    this.cue('tap');
    this.act.set({ deal: (this.view.setup.deal + 1) % 2 ** 31, seed: null });
  }

  seeds() {
    const { biome, deal } = this.view.setup, key = `${biome}|${deal}`;
    if (this.seedKey !== key) { this.seedKey = key; this.seedList = suggestSeeds(this.view.setup); }
    return this.seedList;
  }

  part(id, el, html, after) {
    if (this.keys.get(id) === html) return;
    this.keys.set(id, html);
    el.innerHTML = html;
    after?.(el);
  }

  // view: { title, setup, ai, maxAi, lvl, slots, out, join, start, waiting, calm, go }. waiting: START kan ikke trykkes på,
  // calm: den er ikke hovedhandlingen nå (spilleren er klar og venter på de andre)
  render(view) {
    this.view = view;
    const { el } = this, players = view.slots.filter((s) => s.kind !== 'bot'), $ = (q) => el.querySelector(q);
    this.renderTop();
    // Alene ser man den ekte trucken på startstreken gjennom feltet. Er det flere, har hver av dem en rad.
    this.slots.forEach((slot, i) => this.renderSlot(slot, players[i], i, players.length === 1));
    $('.hub').classList.toggle('many', players.length > 1);
    $('.hub').classList.toggle('bare', !view.join && !view.out.length && !view.go);
    this.part('out', $('#out'), view.out.map((o) => `<button class="outseat" data-do="seat" data-key="${esc(o.key)}">${esc(o.name)}<span> er ute.</span> <b>Bli med</b>${kbd(o.hint)}</button>`).join(''));
    this.renderTrack(view.setup);
    this.renderRules(view, players.length);
    this.renderBiomes(view.setup);
    this.renderTracks(view.setup);
    this.segments('laps', LAP_CHOICES);
    this.segments('ai', [0, 1, 2, 3, 4], view.maxAi);
    this.segments('lvl', LEVEL_LABELS);
    this.rows.lvl.classList.toggle('dim', !view.ai);
    this.part('join', $('#join'), view.join);
    this.part('start', $('#start'), view.start);
    $('#start').disabled = !!view.waiting;
    $('#start').classList.toggle('calm', !!view.calm);
    $('#go').classList.toggle('hidden', !view.go);
  }

  // Den som ikke har hovedmenyen (en klient), har kampanjen, hjelpen og lyden her.
  renderTop() {
    const { el, act, page } = this, hub = page === 'hub', back = !hub || act.home ? 'Tilbake' : act.leave ? 'Forlat spillet' : '';
    this.part('title', el.querySelector('#title'), esc(hub ? this.view?.title ?? '' : TITLES[page]));
    this.part('back', el.querySelector('#backlabel'), back);
    el.querySelector('.back').classList.toggle('hidden', !back);
    el.querySelector('.tools').classList.toggle('hidden', !hub || !!act.home);
    el.querySelector('[data-do="campaign"]').classList.toggle('hidden', !act.campaign);
    el.querySelector('.deal').classList.toggle('hidden', page !== 'track');
  }

  renderSlot(el, s, i, alone) {
    el.style.setProperty('--c', colorOf(s?.look, i).ui);
    el.className = `slot ${s ? `${s.kind}${s.me ? ' me' : ''}${alone ? ' alone' : ''}` : 'empty'}`;
    if (!s) {
      delete el.dataset.key;
      this.part(`slot${i}`, el, '');
      return;
    }
    el.dataset.key = s.key;
    const [prev, next] = s.keys || [];
    const pick = (d, sign, k, label) => (s.keys ? `<button class="pick" data-do="truck" data-key="${esc(s.key)}" data-d="${d}" aria-label="${label}" title="${label}">${sign}${kbd(k)}</button>` : '');
    const remove = s.removable && !alone ? `<button class="x" data-do="seat" data-key="${esc(s.key)}" aria-label="Ta ut spilleren" title="Ta ut spilleren">×</button>` : '';
    const ready = s.ready === undefined ? '' : `<em class="${s.ready ? 'ready' : 'waiting'}">${s.ready ? 'Klar' : 'Venter'}</em>`;
    const truck = TRUCKS[s.truck];
    this.part(`slot${i}`, el, `<div class="rig"${alone ? ' data-hero' : ` data-truck="${s.truck}" data-look="${lookText(s.look)}"`}></div>
      <div class="info"><b>${esc(s.name)}</b>${alone ? `<span class="blurb">${esc(truck.blurb)}</span>` : ''}<span class="dev">${esc(s.device)}</span></div>
      <div class="car">${pick(-1, PREV, prev, 'Forrige truck')}<strong title="${esc(truck.blurb)}">${esc(truck.name)}${s.owner ? `<small>${esc(s.owner)}</small>` : ''}</strong>${pick(1, NEXT, next, 'Neste truck')}</div>${ready}${remove}`,
    // Portrettet hurtiglagres og er ett lerret per truck og farge, så det flyttes hit i stedet for å kopieres.
    alone ? null : () => el.querySelector('.rig').append(truckPortrait(s.truck, i, 480, 300, s.look)));
  }

  // Feltet «Bane» i løpet: kartet over banen som er valgt, eller bildet av miljøet overraskelsen kommer fra.
  renderTrack({ biome, seed }) {
    const t = seed === null ? null : trackInfo(seed), name = t ? t.name : 'Overraskelse', place = BIOME_NAMES[t ? t.biome : biome];
    this.part('field-track', this.el.querySelector('.field.map'), `<i class="view b-${(t ? null : biome) ?? 'alle'}" style="${t?.ground ?? ''}">${t ? '' : biome ? sceneSvg(biome) : '?'}</i>
      <span class="what"><b style="font-size:${Math.min(1.2, 20.5 / name.length).toFixed(2)}em">${esc(name)}</b><span>${t ? `${place}, ${t.km} km` : place ?? 'Ny bane hver gang'}</span></span><em>Bytt</em>`, (el) => { if (t) el.querySelector('i').append(trackMap(seed, BIG_MAP)); });
  }

  // Feltet «Regler»: valgene som tekst, og motstanderne som en stripe med portretter.
  renderRules({ setup, ai, lvl, slots }, first) {
    const bots = slots.slice(first), rounds = `${setup.laps} ${setup.laps === 1 ? 'runde' : 'runder'}`;
    this.part('field-rules', this.el.querySelector('.field.sum'), `<span class="what"><b>${rounds}${ai ? `, ${LEVEL_LABELS[lvl].toLowerCase()}` : ''}</b><span>${ai ? `${ai} ${ai === 1 ? 'motstander' : 'motstandere'}` : 'Ingen motstandere'}</span></span><em>Bytt</em>
      <span id="bots">${bots.map((s, k) => `<i class="bot" data-truck="${s.truck}" data-look="${lookText(s.look)}" style="--c:${colorOf(s.look, first + k).ui}"></i>`).join('')}</span>`,
    (el) => el.querySelectorAll('.bot').forEach((i, k) => i.append(truckPortrait(bots[k].truck, first + k, 480, 300, bots[k].look))));
  }

  renderBiomes({ biome }) {
    const tile = (id, i) => `<button class="biome b-${id || 'alle'}${biome === id ? ' on' : ''}" data-do="biome" data-i="${i}"><i>${id ? sceneSvg(id) : '?'}</i>${id ? BIOME_NAMES[id] : 'Tilfeldig'}</button>`;
    this.part('biome', this.rows.biome, [null, ...BIOMES].map(tile).join(''));
  }

  renderTracks({ biome, seed, laps }) {
    const seeds = this.seeds();
    const cards = seeds.map((s, k) => {
      const t = trackInfo(s), rec = trackRecord(s, laps);
      return `<button class="track${s === seed ? ' on' : ''}" data-do="track" data-i="${k + 1}" data-seed="${s}"><i style="${t.ground}"></i>
        <b>${esc(t.name)}</b><span>${biome ? t.style : BIOME_NAMES[t.biome]}, ${t.km} km</span><span class="rec">${rec === null ? 'Ikke kjørt ennå' : `Rekord ${fmtTime(rec)}`}</span></button>`;
    }).join('');
    const surprise = `<button class="track surprise${seed === null ? ' on' : ''}" data-do="track" data-i="0"><i>?</i><b>Overraskelse</b><span>Ny hver gang</span><span class="rec">&nbsp;</span></button>`;
    this.part('track', this.rows.track, surprise + cards, (el) => {
      seeds.forEach((s, k) => el.querySelector(`[data-i="${k + 1}"] i`).append(trackMap(s, CARD_MAP)));
    });
  }

  segments(row, labels, max = Infinity) {
    const { at } = this.current(row);
    this.part(row, this.rows[row].querySelector('.seg'), labels.map((l, i) => `<button class="${i === at ? 'on' : ''}" data-do="${row}" data-i="${i}"${i > max ? ' disabled' : ''}>${l}</button>`).join(''));
  }
}
