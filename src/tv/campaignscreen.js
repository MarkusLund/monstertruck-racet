// Kampanjeskjermene på Apple TV, med samme visninger inn og samme valg ut som src/campaignscreen.js. Her lages teksten, bildene og
// knappene som data, og markøren flyttes. ios/TV/UI/Campaign*.swift tegner det. Bilder som ikke er trucker, er tegnet på forhånd av
// scripts/tv-bilder.js og ligger i ios/TV/Art.xcassets: figur-<id>, verden-<biom>, bane-<frø>, boss-<biom>, type-<type> og vei-<antall åpne>.
import { figureOrder } from '../figures.js';
import { GROUND } from '../minimap.js';
import { truckPortrait } from '../render/truckportrait.js';
import { LEVEL_LABELS } from '../sim/ai.js';
import { biomeForSeed } from '../sim/biomes.js';
import { FLAMES, colorOf } from '../sim/looks.js';
import { TRUCKS } from '../sim/trucks.js';
import { hasImage, image, show } from './ui.js';

const SETTLE_MS = 350; // så lenge etter et skjermbytte teller ingen trykk, så et dobbelttrykk ikke treffer den nye skjermen
const PLAYER = 0, BOSS = 1; // uten egen farge følger den plassen i løpet
const SMALL = 320, LARGE = 960; // bredden portrettene tegnes i
const HELP_LABELS = ['Av', 'Litt', 'Mye'];
const TABS = [['truck', 'Truck'], ['color', 'Farge'], ['skin', 'Mønster'], ['flame', 'Flamme']];
const COLUMNS = 3, SHEET = 9; // fliser i garasjen: i bredden, og på ett ark
const STRAIGHT = 0.22, ASIDE = 0.1; // andel av skjermbredden: så langt til siden er det fortsatt rett opp, og så langt må det være for å være ved siden av
const SKY = {
  fjord: ['#8cc4ee', '#3f8a4c'], orken: ['#f6cf94', '#c8762f'], sno: ['#7ea6cf', '#f3f8fc'], strand: ['#45bfd8', '#f0d79a'],
  vulkan: ['#43181a', '#ea5a1e'], host: ['#ecc08a', '#ad4d18'], mane: ['#080a18', '#a3a5b2'], by: ['#2b1b66', '#ff4fa3'],
}; // himmelen og bakken til hvert biom, som b-klassene i style.css

const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;
const laps = (n) => `${n} ${n === 1 ? 'runde' : 'runder'}`;
const face = (figure) => `figur-${figureOrder(figure) < 99 ? figure : 'gjest'}`; // uten egen figur: hjelmen
const track = (seed) => { const [inner, outer] = GROUND[biomeForSeed(seed)]; return { image: `bane-${seed}`, inner, outer }; };
const biomeOf = ({ biome, seed, cards }) => biome ?? ((seed ?? cards?.[0]?.seed) === undefined ? null : biomeForSeed(seed ?? cards[0].seed));
const total = (worlds) => ({ stars: worlds.reduce((n, w) => n + w.stars, 0), maxStars: worlds.reduce((n, w) => n + w.maxStars, 0) });
const goals = (view) => view.goals.map(({ stars, text, done }) => ({ stars, text, done: !!done }));
const softer = (view) => (view.softer ? `${view.boss ? view.boss.name : 'Motstanderne'} tar det litt roligere nå` : null);
const scene = ({ id, name, biome }) => ({ key: `chapter ${id}`, name, scene: `verden-${biome}` });
// Knappene i en rad: [nøkkel, midten i andel av skjermbredden]. Nøkkelen er det knappen gjør, og det den gjelder.
const row = (...buttons) => buttons.filter(Boolean).map(([key, x]) => ({ key, x }));
const spread = (keys, from, to) => keys.map((key, i) => ({ key, x: from + ((to - from) * (i + 0.5)) / keys.length }));

// Et portrett. Finnes det ikke ennå, tegnes det når det er tid (se draw), og SwiftUI viser det når det kommer.
const wanted = [];
function rig({ model, slot = PLAYER, look = null }, width = SMALL) {
  const key = `rigg ${model} ${slot} ${width} ${look?.color ?? ''} ${look?.skin ?? ''} ${look?.flame ?? ''}`;
  if (!hasImage(key)) wanted.push({ key, width, draw: () => trim(truckPortrait(model, slot, width, width / 1.6, look)) });
  return key;
}
// Et stort portrett, med det lille i stedet til det er tegnet.
const bigRig = (truck) => ({ small: rig(truck), rig: rig(truck, LARGE), color: colorOf(truck.look, truck.slot ?? PLAYER).ui });
const bossTruck = ({ truck, look }) => ({ model: truck, slot: BOSS, look });

function header(view, rest) {
  return { points: view.points, figure: view.figure ? face(view.figure.figure) : null, garage: !!view.garage && rest.shop !== false, news: !!view.garage?.news, ...rest };
}
const headRow = (out, head) => row([out, 0.07], head.figure && ['figures', 0.8], head.garage && ['garage', 0.91]);

// En ting i garasjen, slik trucken blir med den. En truck som ikke er vunnet, er bare en skygge.
const wearing = (view, item) => (view.tab === 'truck' ? { ...view, model: item.model } : { ...view, look: { color: null, skin: null, flame: null, ...view.look, [view.tab]: item.id } });
const isSecret = (view, item) => view.tab === 'truck' && item.state === 'locked';
const itemKey = (item) => `item ${item.id ?? ''}`;
function itemInfo(view, { id, state, price, hint }) {
  if (state === 'on') return { text: 'Du bruker den nå', good: true };
  if (state === 'owned') return { text: 'Den er din! Trykk for å bruke den', good: true };
  if (state === 'locked') return { text: hint, lock: true };
  if (state === 'poor') return { text: `Du mangler ${price - view.points} poeng`, share: view.points / price };
  return { text: view.confirm === id ? 'Trykk en gang til, så kjøper du den' : `Du har råd! Den koster ${price} poeng`, good: true };
}

// Hver skjerm gir hovedknappen (main), der markøren starter, radene med knapper ovenfra og ned, og det SwiftUI skal vise.
export const SCREENS = {
  figures(view) {
    const all = [...view.list, ...view.free].sort((a, b) => figureOrder(a.figure) - figureOrder(b.figure));
    const first = view.list.find((f) => f.active) ?? view.list[0] ?? all[0], key = (f) => (f.id ? `pick ${f.id}` : `create ${f.figure}`);
    const faces = all.map((f) => ({ key: key(f), face: face(f.figure), name: f.name, on: !!f.active, stars: f.id ? `${f.stars}/${f.maxStars}` : null }));
    return {
      main: key(first),
      rows: [row(['close', 0.07]), spread(faces.slice(0, 3).map((f) => f.key), 0, 1), spread(faces.slice(3).map((f) => f.key), 0, 1)],
      state: { title: view.first ? 'Hvem er du?' : 'Hvem skal kjøre?', faces },
    };
  },

  // Åtte verdener langs en vei: de fire første nederst mot høyre, og de fire siste øverst mot venstre. Er alle klare, står figuren på den siste som er åpen.
  map(view) {
    const { worlds } = view, here = worlds.find((w) => w.next && w.open) ?? worlds.findLast((w) => w.open);
    const key = (w) => `${w.open ? 'chapter' : 'locked'} ${w.id}`, keys = worlds.map(key), head = header(view, { title: 'Kartet', ...total(worlds) });
    return {
      main: key(here),
      rows: [headRow('close', head), spread(keys.slice(4).reverse(), 0.05, 0.9), spread(keys.slice(0, 4), 0.05, 0.9)],
      state: {
        head, road: `vei-${worlds.filter((w) => w.open).length}`, face: face(view.figure?.figure),
        worlds: worlds.map((w, i) => ({
          key: key(w), name: w.name, scene: `verden-${w.biome}`, soil: SKY[w.biome]?.[1], boss: `boss-${w.biome}`, open: w.open, beaten: w.boss.beaten, crown: w.crown,
          here: w === here, go: w === here && w.next, stars: `${w.stars}/${w.maxStars}`, why: w.open || !i ? null : `Slå ${worlds[i - 1].boss.name} først`,
        })),
      },
    };
  },

  chapter(view) {
    const { nextWorld, cleared, cards } = view, next = cards.find((c) => c.next && c.open) ?? cards.find((c) => c.open), out = view.map ? 'map' : 'close';
    const head = header(view, { title: view.name, stars: view.stars, maxStars: view.maxStars, scene: `verden-${biomeOf(view)}`, shop: !cleared || !!nextWorld });
    const what = nextWorld ? `${nextWorld.name} er åpen nå` : view.map ? 'Alle verdenene er åpne' : 'Flere steder kommer snart';
    const x = [0.13, 0.33, 0.53, 0.79];
    return {
      main: cleared ? (nextWorld ? `chapter ${nextWorld.id}` : 'close cleared') : next ? `open ${next.id}` : out,
      rows: [
        headRow(out, head),
        cleared ? (nextWorld ? row([`chapter ${nextWorld.id}`, 0.72], ['close cleared', 0.89]) : row(['close cleared', 0.7], view.garage && ['garage cleared', 0.89])) : [],
        row(...cards.map((c, i) => c.open && [`open ${c.id}`, x[i]])),
      ],
      state: {
        head, out: view.map ? 'Kart' : 'Hjem', cleared: cleared ? { title: `Du har klart ${view.name}!`, text: what, next: nextWorld && scene(nextWorld), garage: !nextWorld && !!view.garage } : null,
        cards: cards.map((c) => ({
          key: `open ${c.id}`, type: c.type, typeName: c.typeName, name: c.name, laps: laps(c.laps), stars: c.stars, open: c.open, go: c.next && c.stars < c.maxStars,
          ...(c.type === 'boss' ? { rig: rig(bossTruck(c), LARGE) } : { track: track(c.seed) }),
        })),
      },
    };
  },

  // Til venstre står trucken din, og mot bossen står de to side om side. Til høyre er alt man velger.
  event(view) {
    const { boss, truck, mate } = view, turn = boss ? [0.08, 0.16, 0.24] : [0.08, 0.28, 0.49];
    return {
      main: 'start',
      rows: [
        row(['back', 0.07]), row(['lvl 0', 0.61], ['lvl 1', 0.75], ['lvl 2', 0.89]),
        view.help == null ? [] : row(['help 0', 0.7], ['help 1', 0.8], ['help 2', 0.9]),
        !mate ? [] : mate.on ? row(['mateFigure', 0.61], ['mate', 0.93]) : row(['mate', 0.75]),
        row(['truck -1', turn[0]], ['trucks', turn[1]], ['truck 1', turn[2]], ['start', 0.75]),
      ],
      state: {
        title: view.name, type: view.type, typeName: view.typeName, best: view.best, softer: softer(view), truck: { name: truck.name, ...bigRig(truck) },
        boss: boss && { intro: boss.intro, trait: boss.trait, tip: boss.tip, ...bigRig(bossTruck(boss)) },
        track: track(view.seed), laps: laps(view.laps), goals: goals(view), levels: LEVEL_LABELS, level: view.lvl, help: view.help == null ? null : HELP_LABELS, helpNow: view.help, offer: !!view.offerHelp,
        mate: mate && (mate.on ? { on: true, face: face(mate.figure?.figure), name: mate.figure?.name ?? 'Gjest', rig: rig(mate.truck), color: colorOf(mate.truck.look, mate.truck.slot).ui } : { on: false, device: mate.device }),
      },
    };
  },

  // Venter det en premie, er den det eneste å velge. Ellers står hovedknappen til høyre for de andre. Etter en seier over bossen er det den
  // neste verdenen, og er den åpen etter et tap, kan man gå dit uten å vinne (main: 'world' når den ikke er påbegynt).
  result(view) {
    const { boss, mate, nextWorld, near } = view, labels = { chapter: 'Alle løpene', retry: view.stars < 3 ? 'Prøv igjen' : 'Kjør igjen', next: 'Neste løp' };
    const prize = !!view.mainText && !Object.values(labels).includes(view.mainText), onward = !prize && !!nextWorld, ahead = onward && (boss?.beaten || view.main === 'world');
    const main = ahead ? 'world' : view.main === 'retry' ? 'retry' : view.next ? 'next' : 'chapter';
    const shown = prize ? [main] : ['chapter', 'retry', 'world', 'next'].filter((id) => id !== main && (id !== 'next' || view.next) && (id !== 'world' || onward)).concat(main);
    if (view.mainText) labels[main] = view.mainText;
    const actions = shown.map((id) => (id === 'world' ? { ...scene(nextWorld), main: ahead } : { key: id, label: labels[id], icon: prize ? 'prize' : id, main: id === main }));
    return {
      main: ahead ? `chapter ${nextWorld.id}` : main,
      rows: [row(['close', 0.07]), spread(actions.map((a) => a.key), 0.2, 0.8)],
      state: {
        title: view.title, confetti: view.stars === 3 || !!boss?.beaten, type: view.type, achieved: view.achieved ?? null, goals: goals(view), softer: softer(view), actions,
        // En stjerne er tatt nå (ny eller ikke), tatt en annen gang, eller ikke tatt ennå.
        stars: [0, 1, 2].map((i) => (i < view.stars ? (i < view.before ? 'got' : 'new') : i < view.before ? 'had' : '')),
        boss: boss && { says: boss.says, ...bigRig(bossTruck(boss)) }, points: view.points, parts: view.parts.map(({ label, n }) => ({ label, n })), total: view.total,
        mate: mate && { face: face(mate.figure), name: mate.name, points: mate.points },
        // Så lenge forsøket ikke var helt framme, er det et synlig hull igjen.
        near: near && { text: near.text, further: !!near.further, share: Math.min(0.985, Math.max(0, near.share)), best: near.best ?? null },
      },
    };
  },

  finale({ worlds, figure }) {
    const { stars, maxStars } = total(worlds);
    return {
      main: 'map',
      rows: [row(['close', 0.07]), row(['map', 0.5])],
      state: {
        title: 'Du slo alle bossene!', confetti: true, face: figure ? face(figure.figure) : null, text: figure ? `${figure.name} er mesteren!` : 'Du er mesteren!', stars: `${stars} av ${maxStars} stjerner`,
        trucks: worlds.map(({ boss, biome }) => ({ image: `boss-${biome}`, name: TRUCKS[boss.model]?.name ?? boss.name })),
      },
    };
  },

  prize: (view) => ({
    main: 'next',
    rows: [row(['close', 0.07]), row(['drive', 0.38], ['next', 0.62])],
    state: { title: view.title, confetti: true, name: view.name, text: view.text, drive: view.kind === 'truck' ? 'Kjør den nå' : 'Bruk det nå', ...bigRig(view) },
  }),

  // from: 'event' når spilleren kom fra løpskortet for å velge truck. Da er «Ferdig» veien tilbake. Bildet viser trucken med tingen markøren
  // står på, så man ser den før man kjøper. now: arket som er framme, eller null for det med tingen som er i bruk.
  garage(view, { at, now }) {
    const { items, tab } = view, choosing = view.from === 'event', worn = Math.max(0, items.findIndex((i) => i.state === 'on')), item = items.find((i) => itemKey(i) === at) ?? items[worn];
    const count = Math.ceil(items.length / SHEET), sheet = Math.min(now ?? Math.floor(worn / SHEET), count - 1), tiles = items.slice(sheet * SHEET, (sheet + 1) * SHEET);
    const rows = Array.from({ length: Math.ceil(tiles.length / COLUMNS) }, (_, r) => row(...tiles.slice(r * COLUMNS, (r + 1) * COLUMNS).map((t, i) => [itemKey(t), [0.5, 0.68, 0.87][i]])));
    const secret = isSecret(view, item), hero = bigRig(wearing(view, item));
    return {
      main: itemKey(items[worn]), sheet, count,
      rows: [
        row(['back', 0.07]), row(...TABS.map(([id], i) => [`tab ${id}`, [0.48, 0.62, 0.75, 0.89][i]])), ...rows,
        row(count > 1 && ['sheet -1', 0.47], count > 1 && ['sheet 1', 0.62], choosing && ['back done', 0.88]),
      ],
      state: {
        title: choosing ? 'Velg truck' : 'Garasjen', points: view.points, tab, tabs: TABS.map(([id, name]) => ({ key: `tab ${id}`, id, name })), sheet, sheets: count, done: choosing,
        hero: { ...hero, secret, name: item.name, ...itemInfo(view, item) },
        items: tiles.map((t) => ({
          key: itemKey(t), name: t.name, state: t.state, price: ['buy', 'poor'].includes(t.state) ? t.price : null, armed: t.state === 'buy' && view.confirm === t.id, secret: isSecret(view, t),
          ...(tab === 'flame' ? { flame: (t.swatch ?? FLAMES.find((f) => f.id === t.id)?.colors ?? [0xfff3c4, 0xffc21a, 0xff6a1a]).map(hex), plain: !t.id } : { rig: rig(wearing(view, t)) }),
        })),
      },
    };
  },

  blocked: (view) => ({ main: 'close', rows: [row(['close', 0.5])], state: { title: 'Kampanje', text: view.text } }),
};

// Dit markøren går fra knappen key. Rett opp og ned går foran raden ved siden av, og er raden slutt, går det til den nærmeste raden under med
// noe i den retningen (fra nivåene til trucken). null: det er ikke noe der.
export function step(rows, key, dx, dy) {
  const y = rows.findIndex((r) => r.some((b) => b.key === key)), i = rows[y]?.findIndex((b) => b.key === key) ?? -1;
  if (i < 0) return null;
  const { x } = rows[y][i], nearest = (list) => list?.toSorted((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0]?.key ?? null;
  const below = rows.slice(y + 1);
  if (dy) {
    const ahead = (dy > 0 ? below : rows.slice(0, y).reverse()).filter((r) => r.length);
    return nearest(ahead.find((r) => r.some((b) => Math.abs(b.x - x) < STRAIGHT)) ?? ahead[0]);
  }
  const beside = rows[y][i + Math.sign(dx)];
  if (beside) return beside.key;
  return nearest(below.map((r) => r.filter((b) => (b.x - x) * Math.sign(dx) >= ASIDE)).find((r) => r.length));
}

// Det knappen sender med til act. De andre sender ingenting.
const TEXT = ['open', 'chapter', 'pick', 'create', 'tab'], NUMBER = ['lvl', 'help', 'truck'];
function argsOf(what, arg) {
  if (what === 'item') return [arg || null]; // den vanlige har ingen id
  return NUMBER.includes(what) ? [Number(arg)] : TEXT.includes(what) && arg ? [arg] : [];
}

// Klipper bort lufta rundt trucken, så den fyller plassen sin. Skyggen under er halvt gjennomsiktig og teller ikke med.
// Ruta finnes på en liten kopi, for å lese alle punktene i et stort bilde tar tid.
const PROBE = [96, 60];
let probe = null;
function trim(canvas) {
  const [w, h] = PROBE;
  if (!probe) {
    probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    [probe.canvas.width, probe.canvas.height] = PROBE;
  }
  probe.clearRect(0, 0, w, h);
  probe.drawImage(canvas, 0, 0, w, h);
  const { data } = probe.getImageData(0, 0, w, h);
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  for (let i = 0; i < w * h; i++) {
    if (data[i * 4 + 3] < 150) continue;
    const x = i % w, y = (i - x) / w;
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  }
  if (x1 < 0) return canvas;
  [x0, y0, x1, y1] = [Math.max(0, x0 - 1), Math.max(0, y0 - 1), Math.min(w, x1 + 2), Math.min(h, y1 + 3)];
  const k = canvas.width / w, out = document.createElement('canvas');
  out.width = (x1 - x0) * k;
  out.height = (y1 - y0) * k;
  out.getContext('2d').drawImage(canvas, -x0 * k, -y0 * k);
  return out;
}

export class TvCampaignScreen {
  constructor(act, settle = SETTLE_MS) {
    this.act = act;
    this.settle = settle;
    this.last = 'null'; // visningen som er tegnet
    this.view = this.page = this.now = null; // now: arket i garasjen
    this.at = this.main = '';
    this.rows = [];
    this.queue = []; // portretter som ikke er tegnet ennå
    this.shownAt = this.armedAt = -Infinity;
    this.armed = null; // knappen som kjøper ved neste trykk
  }

  get open() { return !!this.view; }
  get settling() { return performance.now() - this.shownAt < this.settle; }

  render(view) {
    const json = JSON.stringify(view ?? null);
    if (json === this.last) return;
    this.last = json;
    const tab = this.view?.tab, armed = view?.confirm ? `item ${view.confirm}` : null;
    this.view = view ?? null;
    if (armed !== this.armed) { this.armed = armed; this.armedAt = performance.now(); }
    if (!view) { this.page = null; this.queue = []; show('campaign', null); return; }
    // To premier eller to verdener etter hverandre er to skjermer. Navnet i garasjen er trucken, og den kan byttes der.
    const page = `${view.screen} ${['prize', 'chapter'].includes(view.screen) ? view.name : view.id ?? ''}`, fresh = page !== this.page;
    if (fresh) { this.page = page; this.shownAt = performance.now(); }
    if (fresh || view.tab !== tab) { this.now = null; this.at = ''; }
    this.paint();
  }

  // Regner ut skjermen på nytt og sender den. Finnes ikke knappen markøren sto på, går den til hovedknappen, og er den på et annet ark, til den første flisa.
  paint() {
    const { view } = this;
    const build = () => { wanted.length = 0; return SCREENS[view.screen](view, this); };
    const has = (rows, key) => rows.some((r) => r.some((b) => b.key === key));
    let made = build();
    const at = [this.at, made.main].find((key) => has(made.rows, key)) ?? (made.rows.flat().find((b) => b.key.startsWith('item ')) ?? made.rows.flat()[0]).key;
    if (at !== this.at) { this.at = at; if (view.screen === 'garage') made = build(); } // bildet i garasjen følger markøren
    this.main = made.main;
    this.rows = made.rows;
    this.count = made.count ?? 1;
    this.now = made.sheet ?? null;
    const [sky, soil] = SKY[view.screen === 'map' ? null : biomeOf(view)] ?? [];
    show('campaign', { screen: view.screen, page: this.page, at: this.at, sky: sky ?? null, soil: soil ?? null, note: view.note ?? null, ...made.state });
    const idle = !this.queue.length;
    this.queue = wanted.toSorted((a, b) => a.width - b.width); // de små først, så det står noe der med en gang
    if (idle && this.queue.length) requestAnimationFrame(() => this.draw());
  }

  // Ett portrett per bilde, for hvert tar tid.
  draw() {
    const next = this.queue.shift();
    if (this.queue.length) requestAnimationFrame(() => this.draw());
    if (next) image(next.key, next.draw);
  }

  mark(key) { this.at = key; this.paint(); }

  nav({ dx, dy }, confirm, back) {
    if (!this.open || (!dx && !dy && !confirm && !back) || ((confirm || back) && this.settling)) return;
    if (back) { this.act.back(); return; }
    if (confirm) { this.press(); return; }
    const to = step(this.rows, this.at, dy ? 0 : dx, dy), tile = this.at.startsWith('item ');
    if (tile && dx && !dy && this.count > 1 && !to?.startsWith('item ')) this.turn(Math.sign(dx), true); // ut av siden på arket: videre til neste
    else if (to) this.mark(to);
  }

  press() {
    const { at } = this, [what] = at.split(' ', 1), arg = at.slice(what.length + 1);
    if (at === this.armed && performance.now() - this.armedAt < this.settle) return; // et dobbelttrykk kjøper ikke
    if (what === 'sheet') this.turn(Number(arg));
    else if (what === 'locked') this.cue?.('deny'); // en låst verden sier bare hva som må til
    else this.act[what](...argsOf(what, arg));
  }

  // Blar til neste eller forrige ark i garasjen, rundt og rundt. follow: markøren kom fra en flis og går inn på samme rad fra den andre siden.
  turn(dir, follow = false) {
    const tiles = () => this.rows.filter((r) => r[0]?.key.startsWith('item ')), y = tiles().findIndex((r) => r.some((b) => b.key === this.at));
    this.now = (this.now + dir + this.count) % this.count;
    this.paint();
    if (follow) this.mark((tiles()[y] ?? tiles().at(-1)).at(dir > 0 ? 0 : -1).key);
  }
}
