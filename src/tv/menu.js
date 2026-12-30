// Oppsettskjermen og hjelpen på Apple TV: spillerne i en rad øverst, så miljø, bane og innstillinger. Valgene og reglene er de samme
// som i src/menu.js, og verten gir den samme visningen. Tegnes i ios/TV/UI/Menu.swift og Help.swift.
import { BIOME_NAMES, Menu, trackInfo } from '../menu.js';
import { GROUND } from '../minimap.js';
import { MOVES } from '../moves.js';
import { trackRecord } from '../records.js';
import { truckPortrait } from '../render/truckportrait.js';
import { LEVEL_LABELS } from '../sim/ai.js';
import { BIOMES, biomeForSeed } from '../sim/biomes.js';
import { colorOf } from '../sim/looks.js';
import { LAP_CHOICES, suggestSeeds } from '../sim/setup.js';
import { TRUCKS } from '../sim/trucks.js';
import { fmtTime } from '../stats.js';
import { TvSoundPanel } from './soundpanel.js';
import { hasImage, image, show } from './ui.js';

const ROWS = ['tools', 'truck', 'biome', 'track', 'laps', 'ai', 'lvl'];
const SLOTS = 5, RIG = [352, 200]; // plassene, og størrelsen på portrettene
const TONES = { y: '#ffe23a', o: '#ff8a1f', b: '#5cb6ff' }; // som .move i style.css

// «Hold til måleren lyser <i class="y">gul</i>» → [['Hold til måleren lyser '], ['gul', '#ffe23a']]
const colored = (html) => html.split(/(<i class="\w">.*?<\/i>|<b>.*?<\/b>)/).filter(Boolean).map((part) => {
  const m = /^<(i|b)(?: class="(\w)")?>(.*)<\//.exec(part);
  return m ? [m[3], TONES[m[2]] ?? '#ffffff'] : [part];
});

// Uten kontroller styrer spiller 1 med Siri Remote. På iPhone, som teksten kommer fra, er det selve skjermen.
const device = (name) => (['Denne skjermen', 'Styrer på skjermen'].includes(name) ? 'Fjernkontroll' : name);

export class TvMenu {
  // act som i src/menu.js. platform: tegnene på knappene, og fjernkontrollen som en ekstra spiller.
  constructor(act, platform) {
    this.act = act;
    this.platform = platform;
    this.view = null;
    this.helpOpen = false;
    this.row = 'biome';
    this.tool = 'campaign'; // knappen øverst som markøren står på
  }

  toggleHelp(on = !this.helpOpen) {
    this.helpOpen = on;
    const { keys, help } = this.platform;
    show('help', on ? { keys, ...help, join: this.view?.join ?? null, moves: MOVES.map(([name, , text]) => ({ name, text: colored(text) })) } : null);
  }

  // Knappene øverst. De som er tatt ut av løpet ligger først, så de kan bli med igjen uten kontroller.
  tools() {
    const { out, campaign, keys, slots } = this.view, remote = this.platform.remoteSeat({ slots, act: this.act });
    return [
      ...out.map((o) => ({ id: `seat ${o.key}`, text: `${device(o.name)} er ute. Bli med`, key: o.hint && keys.back, run: () => this.act.seat(o.key) })),
      ...(campaign ? [{ id: 'campaign', text: 'Kampanje', key: keys.campaign, run: () => this.act.campaign() }] : []),
      ...(remote ? [{ id: 'remote', ...remote }] : []),
      { id: 'help', text: 'Slik spiller du', key: keys.help, run: () => this.toggleHelp(true) },
      { id: 'sound', text: 'Lyd', run: () => TvSoundPanel.current.toggle(true) },
    ];
  }

  // Trucken markøren endrer: den første spilleren på denne skjermen. De andre bytter med sin egen kontroller.
  get driver() { return this.view.slots.find((s) => s.kind !== 'bot' && s.keys); }

  // Piltaster, d-pad, stikke og sveip: opp og ned velger rad, venstre og høyre endrer valget med en gang.
  nav({ dx, dy }) {
    if (!this.view) return;
    if (dy) {
      const rows = ROWS.filter((r) => r !== 'truck' || this.driver), n = rows.length;
      this.row = rows[(Math.max(0, rows.indexOf(this.row)) + dy + n) % n];
      if (this.row === 'tools') this.tool = 'campaign';
    } else if (dx && this.row === 'tools') {
      const list = this.tools(), at = list.findIndex((t) => t.id === this.tool);
      this.tool = list[Math.max(0, Math.min(list.length - 1, at + dx))].id;
    } else if (dx && this.row === 'truck') this.driver && this.act.truck(this.driver.key, dx);
    else if (dx) {
      const { at, n } = this.current(this.row), next = at + dx;
      if (next >= 0 && next < n) this.choose(this.row, next);
      else if (this.row === 'track' && next === n) this.more();
    }
    this.paint();
  }

  // Forbi det siste kortet kommer fire nye forslag, og markøren går til det første av dem.
  more() {
    const { biome, deal } = this.view.setup, next = (deal + 1) % 2 ** 31;
    this.act.set({ deal: next, seed: suggestSeeds({ biome, deal: next })[0] });
  }

  // Bekreft. true: markøren sto på en knapp øverst, og den er trykket. Ellers starter løpet, uansett hvor markøren står.
  confirm() {
    const tool = this.view && this.row === 'tools' && this.tools().find((t) => t.id === this.tool);
    if (!tool) return false;
    tool.run();
    return true;
  }

  // view: som i src/menu.js, og keys: tegnene på knappene til kontrollerne her (se keysFor i screen.js).
  render(view) {
    this.view = view;
    if (this.row === 'truck' && !this.driver) this.row = 'biome';
    if (!this.tools().some((t) => t.id === this.tool)) this.tool = this.tools()[0].id;
    this.paint();
  }

  paint() {
    const { view } = this, { setup, keys } = view, seeds = this.seeds(), { driver } = this;
    const seedAt = this.current('track').at, info = (seed) => (this.ready(`bane ${seed}`, () => trackInfo(seed).map) ? trackInfo(seed) : null);
    const chosen = seedAt ? info(setup.seed) : null, rec = seedAt ? trackRecord(setup.seed, setup.laps) : null;
    show('menu', {
      row: this.row, tool: this.tool, keys,
      tools: this.tools().map(({ id, text, key }) => ({ id, text, key: key || null })),
      slots: Array.from({ length: SLOTS }, (_, i) => this.slot(view.slots[i], i, view.slots[i] === driver)),
      biome: { at: this.current('biome').at, tiles: [null, ...BIOMES], name: setup.biome ? BIOME_NAMES[setup.biome] : 'Tilfeldig' },
      track: {
        at: seedAt,
        name: seedAt ? chosen?.name ?? '' : 'Overraskelse',
        info: !seedAt ? 'Ny bane hver gang' : chosen ? `${chosen.style}, ${chosen.km} km` : '',
        record: !seedAt ? '' : rec === null ? 'Ikke kjørt ennå' : `Rekord ${fmtTime(rec)}`,
        cards: seeds.map((seed) => {
          const t = info(seed), biome = biomeForSeed(seed), [inner, outer] = GROUND[biome];
          return { map: t && `bane ${seed}`, name: t?.name ?? '', sub: setup.biome ? t?.style ?? '' : BIOME_NAMES[biome], inner, outer };
        }),
      },
      laps: { at: this.current('laps').at, options: LAP_CHOICES.map(String) },
      ai: { at: view.ai, options: [0, 1, 2, 3, 4].map(String), max: view.maxAi },
      lvl: { at: view.lvl, options: LEVEL_LABELS, dim: !view.ai },
      join: view.join ?? null, ready: !view.waiting,
    });
  }

  slot(s, i, driver) {
    if (!s) return null;
    const look = ['color', 'skin', 'flame'].map((k) => s.look?.[k] ?? '').join(' '), rig = `plass ${s.truck} ${i} ${look}`;
    this.ready(rig, () => truckPortrait(s.truck, i, ...RIG, s.look));
    return { rig, color: colorOf(s.look, i).ui, name: s.name, device: device(s.device), bot: s.kind === 'bot', truck: TRUCKS[s.truck].name, owner: s.owner ?? null, driver, turns: !!s.keys };
  }

  // Kart og portretter tar tid uten JIT, så de lages ett om gangen mellom bildene. Kortet står uten bilde så lenge.
  ready(key, draw) {
    if (hasImage(key)) return true;
    if (!this.busy) {
      this.busy = true;
      setTimeout(() => {
        try { image(key, draw); } finally { this.busy = false; }
        if (this.view) this.paint();
      });
    }
    return false;
  }

  hide() {
    this.view = null;
    show('menu', null);
  }
}
// Reglene for hva hver rad gir og setter er de samme som på nettet.
for (const name of ['current', 'choose', 'seeds', 'deal']) TvMenu.prototype[name] = Menu.prototype[name];
