// Løpet på Apple TV, i to steg. Først «trucks»: hver blir med, velger truck og sier seg klar med OK på sin egen kontroller. Når alle er
// klare, kommer «hub» med banen, reglene og START, og undersidene «track» og «rules» som i src/menu.js. Valgene, reglene og visningen fra
// verten er de samme. Her går markøren dit man peker, som ellers på Apple TV.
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
const FIRST = { trucks: null, hub: 'start', track: 'biome', rules: 'laps' };
const TITLES = { trucks: 'Velg truck', track: 'Velg bane', rules: 'Regler' };
const RIG = [528, 300], MAP = 320; // portrettene og banekartene, i piksler
// Her står 3D-trucken når bare én spiller er med (feltet over navnet i Menu.swift).
const HERO = { trucks: { x: 0.2, y: 0.13, w: 0.6, h: 0.52 }, hub: { x: 0.045, y: 0.13, w: 0.56, h: 0.6 } };
const SLICE = 5; // ms per bilde til å lage kart og portretter, så 3D-trucken går jevnt imens
const PAUSE = 700, WAIT = 4000; // ms fra den siste er klar til banen kommer, og når det er kontrollere her som ikke er med ennå
const DEAF = 500; // ms etter at siden byttes av seg selv: den som trykket for å bli klar, skal ikke treffe START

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
    this.cue = () => {}; // lydene (settes i main.js). Et truckbytte har sin egen, fra verten
    this.each = true; // nav får det hver enkelt trykker (se moveMenu i lobby.js)
    this.ready = new Set(); // plassene som har godtatt trucken sin
    this.rigs = new Map(); // plass -> portrettet som sist ble vist
    this.doneAt = null; // når den siste ble klar
    this.deafTo = 0;
    Object.assign(this, { pause: PAUSE, wait: WAIT, deaf: DEAF });
    this.show('trucks');
  }

  // at: der markøren skal stå. I løpet er det START, eller feltet man kom fra når man angrer.
  show(page, at = FIRST[page]) {
    this.page = page;
    this.at = at;
    this.doneAt = null;
    this.paint();
  }

  // Et nytt løp fra hovedmenyen. pad: kontrolleren som åpnet det (-1: fjernkontrollen eller tastaturet).
  begin(pad) {
    this.ready.clear();
    this.act.gather(pad < 0 ? null : `l${pad}`);
    this.show('trucks');
  }

  get players() { return this.view.slots.filter((s) => s.kind !== 'bot'); }
  // De som velger truck her. Den som har spillet på sin egen skjerm, velger der og er alltid klar.
  get choosers() { return this.players.filter((s) => !s.screen); }
  // Kontrollerne og telefonene som ikke er med ennå. Fjernkontrollen er for seg: den er her alltid, og ofte bare for å styre menyen.
  get waiting() { return this.view.out.filter((o) => !this.isRemote(o.key)); }
  isRemote(key) { return key === this.platform.remoteKey && !this.platform.typing; }
  // Ruta til 3D-trucken, eller null når flere er med eller kan bli med: da har hver av dem et kort.
  get hero() { return this.view && this.alone ? HERO[this.page] ?? HERO.hub : null; }
  get alone() { return this.players.length === 1 && (this.page !== 'trucks' || !this.waiting.length); }

  // Har spilleren låst trucken sin? Den kan bare byttes på siden for det, til man sier seg klar.
  holds(key) { return !!this.view && !this.covered && (this.page !== 'trucks' || this.ready.has(key)); }

  // Piltaster, d-pad, stikke, sveip og piler på en telefon. key: plassen til den som trykket (null: fjernkontrollen eller tastaturet).
  nav({ dx, dy, key }, confirm, back) {
    if (!this.view || this.covered || performance.now() < this.deafTo) return;
    if (this.page === 'trucks') this.pick(dx, key ?? this.platform.remoteKey, confirm, back, !key);
    else if (confirm && key && this.view.out.some((o) => o.key === key)) this.join(key); // en som kommer til etterpå: render går til trucken
    else if (confirm) this.confirm();
    else if (back) { if (!key || !this.view.out.some((o) => o.key === key)) this.back(key); } // en som ikke er med, kan ikke sende de andre tilbake
    else if (!dx && !dy) return;
    else {
      const { at } = this;
      if (this.page !== 'hub') { if (dy) this.at = this.step(ROWS[this.page], at, dy); else this.sideways(dx); } else if (dy) this.at = this.step(['track', 'rules', 'start'], at, dy);
      if (this.at !== at || (dx && this.page !== 'hub')) this.cue('move');
    }
    this.paint();
  }

  step(list, at, d) { return list[Math.max(0, Math.min(list.length - 1, list.indexOf(at) + d))]; }

  // ms til siden går videre av seg selv.
  left(now) { return this.doneAt + (this.waiting.length ? this.wait : this.pause) - now; }

  // ---------- Velg truck: hver spiller har sitt eget kort, og ingen markør de må dele ----------
  // OK går ett steg fram (bli med, klar) og tilbake ett steg tilbake (ikke klar, ut, hovedmenyen). far: trykket kom fra fjernkontrollen.
  pick(dx, key, confirm, back, far) {
    const mine = this.choosers.some((s) => s.key === key), ready = this.ready.has(key);
    if (confirm) {
      if (mine) this.accept(key);
      else if (this.view.out.some((o) => o.key === key)) this.join(key);
      else if (far && this.platform.canJoin) { this.cue('tap'); this.platform.joinRemote(true); }
    } else if (back) {
      if (ready) { this.ready.delete(key); this.cue('back'); }
      else if (mine && this.players.length > 1) this.leave(key);
      else if (mine || far || !this.players.length) this.home();
    } else if (dx && mine && !ready) this.act.truck(key, dx);
  }

  join(key) {
    this.ready.delete(key);
    this.cue('tap');
    this.act.seat(key);
  }

  accept(key) {
    if (this.ready.has(key)) return;
    this.cue('tap');
    this.act.keep(key);
    this.ready.add(key);
    if (this.alone) this.show('hub'); // ingen andre å vente på
  }

  leave(key) {
    this.cue('back');
    this.ready.delete(key);
    if (this.platform.isExtra(key)) this.platform.joinRemote(false); else this.act.seat(key);
    if (this.players.every((s) => s.screen || s.key === key)) this.show('hub'); // bare de med egen skjerm er igjen
  }

  home() {
    this.cue('back');
    this.act.home?.();
  }

  // Spill/pause på fjernkontrollen: neste truck. Gir false når knappen skal gjøre det den ellers gjør.
  play() {
    if (!this.view || this.covered) return false;
    const key = this.platform.remoteKey;
    if (this.page === 'trucks' && this.choosers.some((s) => s.key === key) && !this.ready.has(key)) this.act.truck(key, 1);
    return true;
  }

  // Ett steg opp. Fra løpet er det trucken til den som trykket som skal velges på nytt, og alle sin når det var fjernkontrollen.
  back(key) {
    if (this.page !== 'hub') { this.cue('back'); this.show('hub', this.page); return; }
    if (!this.choosers.length) { this.home(); return; }
    const own = key ?? this.platform.remoteKey;
    if (this.ready.has(own)) this.ready.delete(own); else this.ready.clear();
    this.cue('back');
    this.show('trucks');
  }

  // Videre når alle er klare, og tilbake hit når det kommer en som ikke har valgt truck.
  follow() {
    const now = performance.now(), list = this.choosers, all = list.length > 0 && list.every((s) => this.ready.has(s.key));
    if (this.page !== 'trucks') {
      if (!list.length || all) return;
      this.show('trucks');
      this.deafTo = now + this.deaf;
      return;
    }
    for (const key of this.ready) if (!list.some((s) => s.key === key)) this.ready.delete(key);
    if (!all) this.doneAt = null;
    else if (this.doneAt === null) this.doneAt = now;
    if (!all || this.left(now) > 0) return;
    this.show('hub');
    this.deafTo = now + this.deaf;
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
    if (this.page !== 'hub' || this.at !== 'start' || !this.view.waiting) this.cue('tap');
    if (this.page !== 'hub') this.show('hub');
    else if (this.at !== 'start') this.show(this.at);
    else if (!this.view.waiting) this.act.start();
  }

  // view: som i src/menu.js, og keys: tegnene på knappene til det som er i bruk (se keys.js). covered: hovedmenyen ligger over.
  render(view, covered = false) {
    this.view = view;
    this.covered = covered;
    if (!covered) this.follow();
    this.paint();
  }

  // Nye baneforslag, bare der man ser dem.
  deal() { if (this.page === 'track') Menu.prototype.deal.call(this); }

  hints() {
    const { keys } = this.view, { page, at, platform } = this;
    if (page === 'trucks') {
      const key = platform.remoteKey, menuOnly = keys.remote && !this.choosers.some((s) => s.key === key); // fjernkontrollen er ikke med
      if (menuOnly) return [[platform.canJoin || key ? keys.ok : '', 'Bli med'], [keys.back, 'Hovedmeny']];
      return [[keys.ok, 'Klar'], [keys.back, this.players.length > 1 ? 'Angre' : 'Hovedmeny']];
    }
    if (page !== 'hub') return [[keys.ok, 'Ferdig'], [keys.back, 'Tilbake'], ...(page === 'track' && keys.deal ? [[keys.deal, 'Nye forslag']] : [])];
    return [[keys.ok, { track: 'Bytt bane', rules: 'Endre', start: 'Start' }[at]], [keys.back, this.choosers.length ? 'Velg truck' : 'Hovedmeny']];
  }

  paint() {
    if (!this.view || this.covered) { show('menu', null); return; }
    const { view, page, at } = this, base = { page, at, title: TITLES[page] ?? view.title, hints: this.hints() };
    const draw = { trucks: this.trucks, hub: this.hub, track: this.tracks, rules: this.rules }[page];
    show('menu', { ...base, [page]: draw.call(this, view) });
  }

  // Kortene: de som er med, og så de som kan bli med. Fjernkontrollen har bare en linje under.
  trucks({ slots }) {
    const { platform, alone, choosers } = this, far = this.view.out.some((o) => this.isRemote(o.key)) || platform.canJoin;
    const cards = this.players.map((s) => {
      const ready = !!s.screen || this.ready.has(s.key);
      return { ...this.slot(s, slots.indexOf(s), !alone), ok: platform.okFor(s.key), ready };
    });
    return {
      alone, blurb: alone ? TRUCKS[slots[0].truck].blurb : '', cards,
      open: this.waiting.map((o) => ({ id: o.key, device: device(o.name), ok: platform.okFor(o.key) })),
      remote: far ? 'Klikk' : null,
      status: !choosers.length || alone ? '' : this.doneAt !== null && this.waiting.length ? `Videre om ${Math.max(1, Math.ceil(this.left(performance.now()) / 1000))}` : `${choosers.filter((s) => this.ready.has(s.key)).length} av ${choosers.length} er klare`,
    };
  }

  hub({ slots, setup, ai, lvl, join, waiting }) {
    const n = this.players.length, all = slots.map((s, i) => this.slot(s, i, n > 1 || i >= n)), // alene står den ekte trucken der
      { biome, seed } = setup, t = seed === null ? null : this.track(seed);
    return {
      players: all.slice(0, n), bots: all.slice(n), blurb: n === 1 ? TRUCKS[slots[0].truck].blurb : '',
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
    const id = s.key ?? `bot ${i}`;
    // Kortet viser den forrige trucken til den nye er tegnet, ellers blinker det tomt ved hvert bytte.
    if (drawn && this.made(rig, function* portrait() { image(rig, () => truckPortrait(s.truck, i, ...RIG, s.look)); })) this.rigs.set(id, rig);
    return { id, rig: this.rigs.get(id) ?? rig, color: colorOf(s.look, i).ui, name: s.name, device: device(s.device), truck: TRUCKS[s.truck].name, owner: s.owner ?? null };
  }

  ground(seed) { const [inner, outer] = GROUND[biomeForSeed(seed)]; return { inner, outer }; }

  // Banen (navn og lengde) og kartet over den, eller null til de er laget.
  track(seed) {
    const made = this.map(seed);
    return this.made(made, function* build() {
      const track = yield* trackSteps(mulberry(seed));
      yield;
      trackInfo(seed, track);
      image(made, () => trackMap(seed, MAP));
    }) ? trackInfo(seed) : null;
  }
  map(seed) { return `bane ${seed}`; }

  // Er bildet laget? Hvis ikke, lages det av generatoren i små steg mellom bildene på skjermen. Uten JIT tar en bane opptil et sekund, og
  // kortet står uten bilde så lenge.
  made(key, make) {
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

  // Løpet er i gang. Neste gang begynner den i løpet, med markøren på START, for truckene er valgt.
  hide() {
    if (this.view === null) return;
    this.view = null;
    this.jobs.clear(); // et løp trenger all tiden
    this.show('hub');
  }
}
// Reglene for hva hver rad gir og setter er de samme som på nettet.
for (const name of ['current', 'choose', 'seeds']) TvMenu.prototype[name] = Menu.prototype[name];
