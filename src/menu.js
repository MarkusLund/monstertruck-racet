// Oppsettskjermen: hvem som kjører (med hver sin truck), banevalget og innstillingene for løpet. Den samme skjermen brukes av
// verten og av spillerne i en nettlobby. Menyen eier bare visningen og markøren: host.js eller client.js gir den alt
// den skal vise i render(), og får valgene tilbake gjennom `act`.
import { BIOMES, biomeForSeed } from './sim/biomes.js';
import { buildTrack } from './sim/track.js';
import { mulberry } from './sim/game.js';
import { colorOf } from './sim/looks.js';
import { trackName } from './sim/tracknames.js';
import { GROUND, drawTrack } from './minimap.js';
import { LAP_CHOICES, suggestSeeds } from './sim/setup.js';
import { LEVEL_LABELS } from './sim/ai.js';
import { TRUCKS } from './sim/trucks.js';
import { truckPortrait } from './render/truckportrait.js';
import { trackRecord } from './records.js';
import { fmtTime } from './stats.js';

export const BIOME_NAMES = { fjord: 'Fjorden', orken: 'Ørkenen', sno: 'Vinterfjellet', strand: 'Stranda', vulkan: 'Vulkanen', host: 'Høstskogen', mane: 'Månen', by: 'Byen' };
const STYLE_NAMES = { fart: 'Fartsbane', teknisk: 'Teknisk', atter: 'Åttetall', motocross: 'Motocross', fjellpass: 'Fjellpass', rundbane: 'Rundbane' };
const ROWS = ['biome', 'track', 'laps', 'ai', 'lvl'];
const MAP_SIZE = 240;
const LOOK_KEYS = ['color', 'skin', 'flame'];

const esc = (x) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const kbd = (k) => (k ? ` <kbd>${esc(k)}</kbd>` : '');

// Alt kortet viser om en bane. Å bygge den tar et par millisekunder, så det gjøres én gang per frø.
const infos = new Map();
export function trackInfo(seed) {
  if (!infos.has(seed)) {
    if (infos.size > 60) infos.clear();
    const track = buildTrack(mulberry(seed)), biome = biomeForSeed(seed);
    infos.set(seed, {
      name: trackName(seed, biome, track.style), biome, style: STYLE_NAMES[track.style],
      km: (track.length / 1000).toLocaleString('nb', { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
      map: drawTrack(track, MAP_SIZE).canvas,
    });
  }
  return infos.get(seed);
}

export class Menu {
  // act: { set(endring), ai(antall), lvl(nivå), truck(nøkkel, retning), seat(nøkkel), start(), go(), campaign() }
  constructor(el, act) {
    this.el = el;
    this.act = act;
    this.row = 0;
    this.view = null;
    this.keys = new Map(); // hva som sist ble tegnet i hver del, så DOM-en bare røres når noe er endret
    this.slots = [...el.querySelectorAll('.slot')];
    this.rows = Object.fromEntries(ROWS.map((id) => [id, el.querySelector(`[data-row="${id}"]`)]));
    this.help = el.querySelector('#help');
    // Knappene tar ikke fokus fra musa: da ville neste Enter trykket på knappen i stedet for å starte løpet.
    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-do]'); if (b && !b.disabled) this.click(b.dataset); });
    // Er en knapp valgt med Tab, gjelder Enter og mellomrom den og ikke hele menyen.
    el.addEventListener('keydown', (e) => { if (['Enter', 'Space'].includes(e.code) && e.target.closest('button')) e.stopPropagation(); });
    this.focus(0);
  }

  click(d) {
    const { act, view } = this;
    if (d.do === 'help') return this.toggleHelp();
    if (!view) return undefined;
    if (d.do === 'campaign') return act.campaign?.();
    if (d.do === 'deal') return this.deal();
    if (d.do === 'start') return act.start();
    if (d.do === 'go') return act.go();
    if (d.do === 'seat') return act.seat(d.key);
    if (d.do === 'truck') return act.truck(d.key, Number(d.d));
    if (d.do === 'bot') {
      view.ai = clamp(view.ai + Number(d.d), 0, view.maxAi); // to klikk før neste tegning skal telle som to
      return act.ai(view.ai);
    }
    this.focus(ROWS.indexOf(d.do));
    return this.choose(d.do, Number(d.i));
  }

  focus(i) {
    this.row = i;
    ROWS.forEach((id, k) => this.rows[id].classList.toggle('focus', k === i));
  }

  get helpOpen() { return !this.help.classList.contains('hidden'); }

  toggleHelp(on = !this.helpOpen) { this.help.classList.toggle('hidden', !on); }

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

  // Piltaster, d-pad og stikke: opp og ned velger rad, venstre og høyre endrer valget med en gang.
  nav({ dx, dy }) {
    if (!this.view) return;
    if (dy) this.focus((this.row + dy + ROWS.length) % ROWS.length);
    if (!dx) return;
    const row = ROWS[this.row], { at, n } = this.current(row), next = clamp(at + dx, 0, n - 1);
    if (next !== at) this.choose(row, next);
  }

  // Nye baneforslag. Bunken er et tall som følger med oppsettet, så alle i lobbyen får de samme.
  deal() { this.act.set({ deal: (this.view.setup.deal + 1) % 2 ** 31, seed: null }); }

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

  // view: { setup, ai, maxAi, lvl, slots, out, join, start, go, campaign }. campaign: { pad: vis kontrollerknappen }, eller null når den ikke kan spilles her
  render(view) {
    this.view = view;
    this.slots.forEach((el, i) => this.renderSlot(el, view.slots[i], i));
    this.part('out', this.el.querySelector('#out'), view.out.map((o) => `<button class="outseat" data-do="seat" data-key="${esc(o.key)}">${esc(o.name)} er ute. <b>Bli med</b>${kbd(o.hint)}</button>`).join(''));
    this.renderBiomes(view.setup);
    this.renderTracks(view.setup);
    this.segments('laps', LAP_CHOICES);
    this.segments('ai', [0, 1, 2, 3, 4], view.maxAi);
    this.segments('lvl', LEVEL_LABELS);
    this.rows.lvl.classList.toggle('dim', !view.ai);
    this.part('join', this.el.querySelector('#join'), view.join);
    this.part('start', this.el.querySelector('#start'), view.start);
    this.el.querySelector('#start').disabled = !!view.waiting;
    this.el.querySelector('#go').classList.toggle('hidden', !view.go);
    const campaign = this.el.querySelector('[data-do="campaign"]');
    campaign.classList.toggle('hidden', !view.campaign);
    campaign.querySelector('.pad').classList.toggle('hidden', !view.campaign?.pad);
  }

  renderSlot(el, s, i) {
    el.style.setProperty('--c', colorOf(s?.look, i).ui);
    if (!s) {
      el.className = 'slot empty';
      delete el.dataset.key;
      this.part(`slot${i}`, el, '<button class="addbot" data-do="bot" data-d="1"><b>Ledig plass</b><span>Legg til en bot</span></button>');
      return;
    }
    el.className = `slot ${s.kind}${s.me ? ' me' : ''}`;
    el.dataset.key = s.key ?? '';
    const [prev, next] = s.keys || [];
    const pick = (d, sign, k, label) => `<button class="pick" data-do="truck" data-key="${esc(s.key)}" data-d="${d}" aria-label="${label}" title="${label}">${sign}${kbd(k)}</button>`;
    const remove = s.kind === 'bot' ? '<button class="x" data-do="bot" data-d="-1" aria-label="Fjern boten" title="Fjern boten">×</button>'
      : s.removable ? `<button class="x" data-do="seat" data-key="${esc(s.key)}" aria-label="Ta ut spilleren" title="Ta ut spilleren">×</button>` : '';
    const ready = s.ready === undefined ? '' : `<em class="${s.ready ? 'ready' : 'waiting'}">${s.ready ? 'Klar' : 'Venter'}</em>`;
    const truck = TRUCKS[s.truck];
    this.part(`slot${i}`, el, `<div class="rig" data-truck="${s.truck}" data-look="${esc(LOOK_KEYS.map((k) => s.look?.[k] ?? '').join(' '))}"></div>
      <div class="info"><b>${esc(s.name)}</b><span class="dev">${esc(s.device)}</span>${ready}</div>
      <div class="car">${s.keys ? pick(-1, '‹', prev, 'Forrige truck') : ''}<strong title="${esc(truck.blurb)}">${esc(truck.name)}${s.owner ? `<small>${esc(s.owner)}</small>` : ''}</strong>${s.keys ? pick(1, '›', next, 'Neste truck') : ''}</div>${remove}`,
    () => {
      // Portrettet hurtiglagres og er ett lerret per truck og farge, så det flyttes hit i stedet for å kopieres.
      el.querySelector('.rig').append(truckPortrait(s.truck, i, 480, 300, s.look));
    });
  }

  renderBiomes({ biome }) {
    const tile = (id, i) => `<button class="biome b-${id || 'alle'}${biome === id ? ' on' : ''}" data-do="biome" data-i="${i}"><i>${id ? '' : '?'}</i>${id ? BIOME_NAMES[id] : 'Tilfeldig'}</button>`;
    this.part('biome', this.rows.biome.querySelector('.opts'), [null, ...BIOMES].map(tile).join(''));
  }

  renderTracks({ biome, seed, laps }) {
    const seeds = this.seeds();
    const cards = seeds.map((s, k) => {
      const t = trackInfo(s), rec = trackRecord(s, laps), [inner, outer] = GROUND[t.biome];
      return `<button class="track${s === seed ? ' on' : ''}" data-do="track" data-i="${k + 1}" data-seed="${s}"><i style="--in:${inner};--out:${outer}"></i>
        <b>${esc(t.name)}</b><span>${biome ? t.style : BIOME_NAMES[t.biome]}, ${t.km} km</span><span class="rec">${rec === null ? 'Ikke kjørt ennå' : `Rekord ${fmtTime(rec)}`}</span></button>`;
    }).join('');
    const surprise = `<button class="track surprise${seed === null ? ' on' : ''}" data-do="track" data-i="0"><i>?</i><b>Overraskelse</b><span>Ny bane hver gang</span><span class="rec">&nbsp;</span></button>`;
    this.part('track', this.rows.track.querySelector('.opts'), surprise + cards, (el) => {
      seeds.forEach((s, k) => el.querySelector(`[data-i="${k + 1}"] i`).append(trackInfo(s).map));
    });
  }

  segments(row, labels, max = Infinity) {
    const { at } = this.current(row);
    this.part(row, this.rows[row].querySelector('.opts'), labels.map((l, i) => `<button class="${i === at ? 'on' : ''}" data-do="${row}" data-i="${i}"${i > max ? ' disabled' : ''}>${l}</button>`).join(''));
  }
}
