// Løpet på Apple TV, på tre sider som i src/menu.js: «hub» (trucken eller spillerne, banen, reglene og START), «track» og «rules».
// Valgene, reglene og visningen fra verten er de samme. Her går markøren dit man peker, som ellers på Apple TV.
// Tegnes i ios/TV/UI/Menu.swift. Tanken bak skjermene står i docs/tv.md.
import { BIOME_NAMES, Menu, trackInfo, trackMap } from '../menu.js';
import { GROUND } from '../minimap.js';
import { trackRecord } from '../records.js';
import { mulberry } from '../sim/game.js';
import { trackSteps } from '../sim/track.js';
import { truckPortrait } from '../render/truckportrait.js';
import { LEVEL_LABELS } from '../sim/ai.js';
import { BIOMES, biomeForSeed } from '../sim/biomes.js';
import { colorOf } from '../sim/looks.js';
import { LAP_CHOICES, suggestSeeds } from '../sim/setup.js';
import { TRUCKS } from '../sim/trucks.js';
import { fmtTime } from '../stats.js';
import { hasImage, image, show } from './ui.js';

const ROWS = { track: ['biome', 'track'], rules: ['laps', 'ai', 'lvl'] }; // radene på undersidene
const FIRST = { hub: 'start', track: 'biome', rules: 'laps' };
const TITLES = { track: 'Velg bane', rules: 'Regler' };
const RIG = [352, 200], MAP = 320; // portrettene og banekartene, i piksler
const HERO = { x: 0.045, y: 0.13, w: 0.56, h: 0.6 }; // her står 3D-trucken når bare én spiller er med (feltet over navnet i Menu.swift)
const SLICE = 5; // ms per bilde til å lage kart og portretter, så 3D-trucken går jevnt imens
const LEAVE = 'L2'; // slik verten skriver knappen som tar en spiller ut og inn

// Uten kontroller styrer spiller 1 med Siri Remote. På iPhone, som teksten kommer fra, er det selve skjermen.
const device = (name) => (['Denne skjermen', 'Styrer på skjermen'].includes(name) ? 'Fjernkontroll' : name);

export class TvMenu {
  // act som i src/menu.js. platform: tegnene på knappene, og fjernkontrollen som en ekstra spiller.
  constructor(act, platform) {
    this.act = act;
    this.platform = platform;
    this.view = null;
    this.covered = false; // hovedmenyen ligger over
    this.jobs = new Map(); // bilder som lages, i små steg: navn → generator
    this.show('hub');
  }

  // at: der markøren skal stå. I løpet er det START, eller feltet man kom fra når man angrer.
  show(page, at = FIRST[page]) {
    this.page = page;
    this.at = at;
    this.tool = null; // knappen under spillerne som markøren står på
    this.paint();
  }

  get players() { return this.view.slots.filter((s) => s.kind !== 'bot'); }
  // Ruta til 3D-trucken, eller null når flere er med: da har hver av dem et kort.
  get hero() { return this.view && this.players.length === 1 ? HERO : null; }

  // Knappene under spillerne: de som er tatt ut kan bli med igjen, og fjernkontrollen kan kjøre ved siden av kontrollerne.
  tools() {
    const { out, keys, slots } = this.view, remote = this.platform.remoteSeat({ slots, act: this.act });
    return [
      ...out.map((o) => ({ id: `seat ${o.key}`, text: `${device(o.name)} er ute. Bli med`, key: o.hint === LEAVE ? keys.leave : o.hint, run: () => this.act.seat(o.key) })),
      ...(remote ? [{ id: 'remote', ...remote }] : []),
    ];
  }

  // Piltaster, d-pad, stikke, sveip og piler på en telefon. key: plassen til den som trykket, når den er kjent.
  nav({ dx, dy, key }, confirm, back) {
    if (!this.view) return;
    if (confirm) this.confirm();
    else if (back) { if (this.page === 'hub') this.act.home?.(); else this.show('hub', this.page); } else if (!dx && !dy) return;
    else if (this.page === 'hub') this.move(dx, dy, key);
    else if (dy) this.at = this.step(ROWS[this.page], this.at, dy);
    else this.sideways(dx);
    this.paint();
  }

  step(list, at, d) { return list[Math.max(0, Math.min(list.length - 1, list.indexOf(at) + d))]; }

  // I løpet: spillerne til venstre med knappene under, og bane, regler og START til høyre.
  move(dx, dy, key) {
    const tools = this.tools(), ids = tools.map((t) => t.id), left = this.players.length ? 'truck' : null;
    const toTools = () => { this.at = 'tools'; this.tool = ids.includes(this.tool) ? this.tool : ids[0]; };
    if (this.at === 'truck') {
      if (dx) this.turn(dx, key);
      else if (dy > 0 && ids.length) toTools();
      else this.at = dy > 0 ? 'start' : 'track';
    } else if (this.at === 'tools') {
      if (dx > 0 && this.tool === ids.at(-1)) this.at = 'start';
      else if (dx) this.tool = this.step(ids, this.tool, dx);
      else if (dy < 0 && left) this.at = left;
    } else if (dy) this.at = this.step(['track', 'rules', 'start'], this.at, dy);
    else if (dx < 0) {
      if (ids.length && (this.at === 'start' || !left)) toTools();
      else if (left) this.at = left;
    }
  }

  // På en underside endres valget i raden med en gang. Forbi det siste banekortet kommer fire nye forslag.
  sideways(dx) {
    const { at, n } = this.current(this.at), next = at + dx;
    if (next >= 0 && next < n) this.choose(this.at, next);
    else if (this.at === 'track' && next === n) {
      const { biome, deal } = this.view.setup, more = (deal + 1) % 2 ** 31;
      this.act.set({ deal: more, seed: suggestSeeds({ biome, deal: more })[0] });
    }
  }

  confirm() {
    if (this.page !== 'hub') this.show('hub');
    else if (this.at === 'truck') this.at = 'start'; // trucken er valgt
    else if (this.at === 'tools') this.tools().find((t) => t.id === this.tool)?.run();
    else if (this.at !== 'start') this.show(this.at);
    else if (!this.view.waiting) this.act.start();
  }

  // view: som i src/menu.js, og keys: tegnene på knappene til det som er i bruk (se keys.js). covered: hovedmenyen ligger over.
  render(view, covered = false) {
    this.view = view;
    this.covered = covered;
    const ids = this.tools().map((t) => t.id);
    if (this.at === 'tools' && !ids.includes(this.tool)) { if (ids.length) this.tool = ids[0]; else this.at = 'start'; }
    if (this.at === 'truck' && !this.players.length) this.at = 'start';
    this.paint();
  }

  hints() {
    const { keys } = this.view, { page, at } = this;
    if (page !== 'hub') return [[keys.ok, 'Ferdig'], [keys.back, 'Tilbake'], ...(page === 'track' && keys.deal ? [[keys.deal, 'Nye forslag']] : [])];
    const ok = { truck: 'Ferdig', track: 'Bytt bane', rules: 'Endre', start: 'Start', tools: 'Velg' }[at];
    return [[keys.ok, ok], [keys.back, 'Hovedmeny'], [keys.truck, 'Bytt truck']];
  }

  paint() {
    if (!this.view || this.covered) { show('menu', null); return; }
    const { view, page, at } = this, base = { page, at, title: TITLES[page] ?? view.title, hints: this.hints() };
    show('menu', { ...base, [page]: page === 'hub' ? this.hub(view) : page === 'track' ? this.tracks(view) : this.rules(view) });
  }

  hub({ slots, setup, ai, lvl, join, waiting }) {
    const n = this.players.length, all = slots.map((s, i) => this.slot(s, i, n > 1 || i >= n)), // alene står den ekte trucken der
      { biome, seed } = setup, t = seed === null ? null : this.track(seed);
    return {
      players: all.slice(0, n), bots: all.slice(n), blurb: n === 1 ? TRUCKS[slots[0].truck].blurb : '',
      tool: this.tool, tools: this.tools().map(({ id, text, key }) => ({ id, text, key: key || null })),
      track: {
        ...(seed === null ? { biome, name: 'Overraskelse' } : { ...this.ground(seed), map: t && this.map(seed), name: t?.name ?? '' }),
        info: seed === null ? BIOME_NAMES[biome] ?? 'Ny bane hver gang' : t ? `${BIOME_NAMES[t.biome]}, ${t.km} km` : '',
      },
      rules: {
        name: `${setup.laps} ${setup.laps === 1 ? 'runde' : 'runder'}${ai ? `, ${LEVEL_LABELS[lvl].toLowerCase()}` : ''}`,
        info: ai ? `${ai} ${ai === 1 ? 'motstander' : 'motstandere'}` : 'Ingen motstandere',
      },
      join: join || null, ready: !waiting,
    };
  }

  tracks({ setup }) {
    const { biome, laps } = setup;
    return {
      biome: { at: this.current('biome').at, tiles: [{ id: null, name: 'Tilfeldig' }, ...BIOMES.map((id) => ({ id, name: BIOME_NAMES[id] }))] },
      at: this.current('track').at,
      cards: this.seeds().map((seed) => {
        const t = this.track(seed), rec = trackRecord(seed, laps);
        return {
          ...this.ground(seed), map: t && this.map(seed), name: t?.name ?? '', info: t ? `${biome ? t.style : BIOME_NAMES[t.biome]}, ${t.km} km` : '',
          record: rec === null ? 'Ikke kjørt ennå' : `Rekord ${fmtTime(rec)}`,
        };
      }),
    };
  }

  rules({ setup, ai, maxAi, lvl, slots }) {
    const first = this.players.length;
    return {
      laps: { at: LAP_CHOICES.indexOf(setup.laps), options: LAP_CHOICES.map(String) },
      ai: { at: ai, options: [0, 1, 2, 3, 4].map(String), max: maxAi },
      lvl: { at: lvl, options: LEVEL_LABELS, dim: !ai },
      bots: slots.map((s, i) => (i < first ? null : this.slot(s, i))).filter(Boolean),
    };
  }

  // En spiller eller bot på plass i.
  slot(s, i, drawn = true) {
    const look = ['color', 'skin', 'flame'].map((k) => s.look?.[k] ?? '').join(' '), rig = `plass ${s.truck} ${i} ${look}`;
    if (drawn) this.ready(rig, function* portrait() { image(rig, () => truckPortrait(s.truck, i, ...RIG, s.look)); });
    return { id: s.key ?? `bot ${i}`, rig, color: colorOf(s.look, i).ui, name: s.name, device: device(s.device), truck: TRUCKS[s.truck].name, owner: s.owner ?? null };
  }

  ground(seed) { const [inner, outer] = GROUND[biomeForSeed(seed)]; return { inner, outer }; }

  // Banen (navn og lengde) og kartet over den, eller null til de er laget.
  track(seed) {
    const made = this.map(seed);
    return this.ready(made, function* build() {
      const track = yield* trackSteps(mulberry(seed));
      yield;
      trackInfo(seed, track);
      image(made, () => trackMap(seed, MAP));
    }) ? trackInfo(seed) : null;
  }
  map(seed) { return `bane ${seed}`; }

  // Er bildet laget? Hvis ikke, lages det av generatoren i små steg mellom bildene på skjermen. Uten JIT tar en bane opptil et sekund, og
  // kortet står uten bilde så lenge.
  ready(key, make) {
    if (hasImage(key)) return true;
    if (!this.jobs.has(key)) this.jobs.set(key, make());
    if (!this.busy) { this.busy = true; setTimeout(() => this.work()); }
    return false;
  }

  work() {
    const until = performance.now() + SLICE;
    let drawn = false;
    while (this.view && this.jobs.size && !drawn && performance.now() < until) {
      const [key, job] = this.jobs.entries().next().value;
      try { drawn = job.next().done; } catch (e) { drawn = true; console.error(e); }
      if (drawn) this.jobs.delete(key);
    }
    this.busy = !!this.view && this.jobs.size > 0;
    if (this.busy) setTimeout(() => this.work());
    if (drawn && this.view) this.paint();
  }

  // Løpet er i gang. Neste gang begynner den i løpet, med markøren på START.
  hide() {
    if (this.view === null) return;
    this.view = null;
    this.jobs.clear(); // et løp trenger all tiden
    this.show('hub');
  }
}
// Reglene for hva hver rad gir og setter er de samme som på nettet.
for (const name of ['current', 'choose', 'seeds', 'deal', 'turn']) TvMenu.prototype[name] = Menu.prototype[name];
