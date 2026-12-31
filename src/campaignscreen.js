// Kampanjeskjermene: figurvalget, verdenskartet, kapitlet med de fire løpene, løpskortet, resultatet, premien,
// finalen og garasjen. Skjermen eier bare visningen og markøren, som Menu: campaign.js gir den alt i render(), og får valgene
// tilbake gjennom `act`. Tastene og kontrollerne kommer gjennom nav().
import { LEVEL_LABELS } from './sim/ai.js';
import { biomeForSeed } from './sim/biomes.js';
import { mulberry } from './sim/game.js';
import { FLAMES, colorOf } from './sim/looks.js';
import { buildTrack } from './sim/track.js';
import { TRUCKS } from './sim/trucks.js';
import { COIN, TYPE_ICONS, icon, star } from './campaignicons.js';
import { PLACES, bossLook, roadSvg, sceneSvg } from './campaignmap.js';
import { figureOrder, figureSvg } from './figures.js';
import { GROUND, drawTrack } from './minimap.js';
import { truckPortrait } from './render/truckportrait.js';
import { esc } from './util.js';

const MAP_SIZE = 480;
const COUNT_MS = 700; // så lenge telles poengene opp
const CONFETTI = 28, SPARKS = 11; // papirbiter etter en seier, og mynter ved et kjøp
const SETTLE_MS = 350; // så lenge etter et skjermbytte teller ingen trykk, så et dobbelttrykk ikke treffer den nye skjermen
const DRAW_MS = 8; // så lenge tegnes det portretter før neste bilde, så skjermen ikke hakker når garasjen åpnes
// Uten egen farge følger den plassen i løpet: spilleren kjører på den første og bossen på den andre.
const PLAYER = 0, BOSS = 1;
const SMALL = 320, MEDIUM = 640, LARGE = 960; // bredden portrettene tegnes i
const HELP_LABELS = ['Av', 'Litt', 'Mye'];
const TABS = [['truck', 'Truck'], ['color', 'Farge'], ['skin', 'Mønster'], ['flame', 'Flamme']];

const kbd = (...keys) => keys.map((k) => ` <kbd>${k}</kbd>`).join('');
const stars = (n, max) => `<span class="stars" role="img" aria-label="${n} av ${max} stjerner">${Array.from({ length: max }, (_, i) => star(i < n ? 'on' : '')).join('')}</span>`;
const LOCK = '<svg class="lock" viewBox="0 0 24 24" role="img" aria-label="Låst"><path d="M7 10V7.5a5 5 0 0 1 10 0V10"/><rect x="4.5" y="10" width="15" height="11" rx="2.5"/></svg>';
const tick = (label) => `<svg class="tick" viewBox="0 0 24 24" role="img" aria-label="${label}"><path d="M5 13l5 5 9-11"/></svg>`;
const TICK = tick('Klart');
const ICONS = {
  cup: icon('M7 4h10v6a5 5 0 0 1-10 0zM7 6H3c0 4 2 6 4 6M17 6h4c0 4-2 6-4 6M12 15v5M8 20h8'),
  home: icon('M3 12l9-8 9 8M6 10v10h12V10M10 20v-6h4v6'),
  back: icon('M20 12H5M11 5l-7 7 7 7'),
  next: icon('M4 12h15M13 5l7 7-7 7'),
  retry: icon('M19 13a7 7 0 1 1-2-6l2 2M19 4v5h-5'),
  prize: icon('M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-4 0-6-4-3-4 2 0 3 4 3 4zM12 7c4 0 6-4 3-4-2 0-3 4-3 4z'),
  done: icon('M4 13l5 5L20 6'),
  garage: icon('M3 21V10l9-6 9 6v11M7 21v-8h10v8M7 17h10'),
  truck: icon('M3 13V9h4l3-4h5l2 4h4v4zM10 5v4M6 13v1M18 13v1M10 17a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0zM21 17a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z'),
  color: icon('M12 3c4 5 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 2-6 6-11zM9.5 14.5a2.8 2.8 0 0 0 2.5 2.5'),
  skin: icon('M4 4h16v16H4zM4 12L12 4M4 20L20 4M12 20l8-8'),
  flame: icon('M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2 1-4 2.5-5 .3 2 1 2.5 2 3C10 9 10.5 6 12 3z'),
  all: icon('M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'),
  plus: icon('M12 5v14M5 12h14'),
  left: icon('M15 4.5L7.5 12l7.5 7.5'),
  right: icon('M9 4.5l7.5 7.5L9 19.5'),
  map: icon('M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14'),
};
const CROWN = '<svg class="crown" viewBox="0 0 24 24" role="img" aria-label="Slått på Vanskelig"><path d="M3 19L2 7l6 5 4-8 4 8 6-5-1 12z"/></svg>';
// En farge fra visningen: tekst til CSS, eller et tall som i COLORS og FLAMES.
const css = (c) => (typeof c === 'number' ? `#${c.toString(16).padStart(6, '0')}` : esc(c));
const PLAIN_FLAME = [0xfff3c4, 0xffc21a, 0xff6a1a]; // når ingen flamme er valgt
// Flammen med den ytterste fargen bakerst.
const flame = ([inner, middle, outer] = PLAIN_FLAME) => `<svg class="fire" viewBox="0 0 40 48" aria-hidden="true"><path fill="${css(outer)}" d="M20 1c3 9 16 15 16 29a16 16 0 0 1-32 0c0-7 4-12 7-15 0 4 1 6 3 7 0-8 2-14 6-21z"/><path fill="${css(middle)}" d="M20 16c2 6 10 9 10 17a10 10 0 0 1-20 0c0-4 2-7 4-9 1 2 2 3 3 3 0-4 1-8 3-11z"/><path fill="${css(inner)}" d="M20 29c1 3 5 5 5 9a5 5 0 0 1-10 0c0-4 4-6 5-9z"/></svg>`;
// Et malingsspann i fargene til trucken: lakken, den mørke og stripa. mark: tallet på spannet med plassens egen farge.
const paintCan = ({ body, dark, accent }, mark) => `<svg class="can" viewBox="0 0 80 72" aria-hidden="true"><path class="grip" d="M13 22C13-3 67-3 67 22"/>
  <path fill="${css(body)}" d="M11 21v37c0 5 13 9 29 9s29-4 29-9V21z"/><path fill="${css(dark)}" d="M55 28v37c9-1 14-4 14-7V21z"/><path fill="${css(accent)}" d="M11 49c0 5 13 8 29 8s29-3 29-8v7c0 5-13 8-29 8s-29-3-29-8z"/>
  <path class="line" d="M11 21v37c0 5 13 9 29 9s29-4 29-9V21"/><ellipse class="rim" cx="40" cy="21" rx="31" ry="10"/><ellipse fill="${css(body)}" cx="40" cy="22" rx="24" ry="6.5"/>${mark ? `<text x="34" y="51">${mark}</text>` : ''}</svg>`;
const badge = (type, name) => `<span class="badge t-${esc(type)}">${TYPE_ICONS[type] ?? ''}${esc(name)}</span>`;
const laps = (n) => `${n} ${n === 1 ? 'runde' : 'runder'}`;

// Kart og portretter tegnes inn i disse når delen er satt inn (se paint og draw).
const mapSlot = (seed) => { const [inner, outer] = GROUND[biomeForSeed(seed)]; return `<i class="map" data-map="${seed}" style="--in:${inner};--out:${outer}"></i>`; };
// Biomet skjermen hører til, som gir den fargene sine (b-klassene i style.css): fra visningen, ellers fra banen.
const biomeOf = ({ biome, seed, cards }) => biome ?? ((seed ?? cards?.[0]?.seed) === undefined ? null : biomeForSeed(seed ?? cards[0].seed));
const tint = ({ slot = PLAYER, look = null }) => `style="--c:${colorOf(look, slot).ui}"`;
const rigSlot = ({ model, slot = PLAYER, look = null }, width = MEDIUM) => `<div class="rig" data-rig="${esc(JSON.stringify([model, slot, width, look]))}"></div>`;
const bossTruck = ({ truck, look }) => ({ model: truck, slot: BOSS, look });

const goalList = (goals) => `<ul>${goals.map((g) => `<li class="${g.done ? 'done' : ''}">${stars(g.stars, g.stars)}<b>${esc(g.text)}</b>${g.done ? TICK : ''}</li>`).join('')}</ul>`;
const calmer = (view) => (view.softer ? `<p class="softer">${esc(view.boss ? view.boss.name : 'Motstanderne')} tar det litt roligere nå.</p>` : '');
// Streken fram til den neste stjernen: hvor langt man kom, og et merke der det beste forsøket før stoppet. Så lenge det ikke var helt fram,
// er det et synlig hull igjen.
const pct = (share) => `${(Math.min(0.985, Math.max(0, share)) * 100).toFixed(1)}%`;
const nearBar = ({ share, best, text, further }) => `<p><b>${esc(text)}</b>${further ? '<small>Ditt beste forsøk så langt!</small>' : ''}</p>
  <div class="bar" style="--to:${pct(share)}" role="img" aria-label="${Math.floor(share * 100)} prosent av veien"><i></i>${best === null ? '' : `<u style="left:${pct(best)}">${best < 0.25 ? '' : 'Beste'}</u>`}${star('on')}</div>`;
const achieved = (view) => (view.achieved ? `<p class="achieved t-${esc(view.type)}">${TYPE_ICONS[view.type] ?? ''}${esc(view.achieved)}</p>` : '');
const confetti = () => Array.from({ length: CONFETTI }, (_, i) => `<i class="c${i % 5}" style="--x:${(i * 37) % 100};--n:${i % 7};--r:${(i * 83) % 360}"></i>`).join('');
const sum = (points) => `<span>${COIN}<b>${points}</b> <small>poeng</small></span>`;
const choices = (what, labels, now) => labels.map((l, i) => `<button class="${i === now ? 'on' : ''}" data-do="${what}" data-i="${i}" aria-pressed="${i === now}">${l}</button>`).join('');
// Øverst til venstre er det alltid en vei ut: hjem til oppsettet, eller ett steg tilbake.
const home = (keys = '') => `<button class="back" data-do="close">${ICONS.home}Hjem${keys}</button>`;
const BACK = `<button class="back" data-do="back">${ICONS.back}Tilbake${kbd('Esc')}</button>`;
const garageButton = ({ garage }, extra = '') => (garage ? `<button class="shop" data-do="garage"${extra}>${ICONS.garage}Garasjen${garage.news ? '<i class="news" role="img" aria-label="Du har råd til noe nytt">!</i>' : ''}</button>` : '');
// Øverst på kartet og i kapitlet: veien ut, navnet, stjernene, poengene, figuren og garasjen.
const header = (view, { out, name, stars: n, maxStars, shop }) => `${out}<h1>${name}</h1>
  <p class="sum"><span>${star('on')}<b>${n}</b>/${maxStars}</span>${sum(view.points)}</p>
  ${view.figure ? `<button class="me" data-do="figures" aria-label="${esc(view.figure.name)}. Bytt figur">${figureSvg(view.figure.figure)}</button>` : ''}${shop ? garageButton(view) : ''}`;
const total = (worlds) => ({ stars: worlds.reduce((n, w) => n + w.stars, 0), maxStars: worlds.reduce((n, w) => n + w.maxStars, 0) });
const nextWorldButton = ({ id, name, biome }, main) => `<button class="onward${main ? ' main' : ''}" data-do="chapter" data-id="${esc(id)}">${sceneSvg(biome)}<span>Neste verden<small>${esc(name)}</small></span>${main ? kbd('Enter', '✕') : ''}</button>`;
const says = (text) => `<blockquote>${esc(text)}</blockquote>`;

function card(c, i) {
  const go = c.next && c.stars < c.maxStars, picture = c.type === 'boss' ? rigSlot(bossTruck(c)) : mapSlot(c.seed);
  const kind = ['race', 'boss'].includes(c.type) ? '' : `<i class="kind t-${esc(c.type)}">${TYPE_ICONS[c.type] ?? ''}</i>`;
  return `<button class="card t-${esc(c.type)}${c.open ? '' : ' locked'}${go ? ' next' : ''}" data-do="open" data-id="${esc(c.id)}" style="--n:${i}"${c.open ? '' : ' disabled'}>
    <span class="pic">${picture}<em class="no">${i + 1}</em>${kind}${c.open ? `<span class="laps">${laps(c.laps)}</span>` : LOCK}${go ? '<strong class="go">Kjør!</strong>' : ''}</span>
    <span class="text">${badge(c.type, c.typeName)}<b>${esc(c.name)}</b></span>
    ${stars(c.stars, c.maxStars)}</button>`;
}

// En verden på kartet: bildet, bossen som sperrer veien videre, og navnet med stjernene. Er den låst, står det hva som må til når
// markøren er på den. here: figuren står her.
function world(w, i, before, here, figure) {
  const why = before && `Slå ${before.boss.name} først`, { boss } = w;
  return `<button class="world b-${esc(w.biome)}${w.open ? '' : ' locked'}${here ? ' next' : ''}" data-do="${w.open ? 'chapter' : 'locked'}" data-id="${esc(w.id)}" style="--wide:${PLACES.wide[i]};--tall:${PLACES.tall[i]}"${w.open ? '' : ` aria-label="${esc(`${w.name}. Låst. ${why}`)}"`}>
    <span class="view">${sceneSvg(w.biome)}${here && w.next ? '<strong class="go">Kjør!</strong>' : ''}</span>
    <span class="guard${boss.beaten ? ' beaten' : ''}">${rigSlot({ model: boss.model, slot: BOSS, look: bossLook(w.biome) }, SMALL)}${w.crown ? CROWN : boss.beaten ? TICK : ''}</span>
    ${here ? `<span class="here">${figureSvg(figure?.figure)}</span>` : ''}
    <span class="plate"><b>${esc(w.name)}</b>${w.open ? `<i>${star('on')}${w.stars}/${w.maxStars}</i>` : LOCK}</span>
    ${w.open ? '' : `<span class="why">${esc(why)}</span>`}</button>`;
}

// Medspilleren: en stor «Bli med»-knapp, eller figuren (trykk for å bytte), trucken og et kryss når en er med.
function mateCell(mate) {
  if (!mate) return '';
  if (!mate.on) return `<button class="join" data-do="mate">${ICONS.plus}<span><b>Bli med</b><small>${esc(mate.device)}</small></span></button>`;
  const name = mate.figure?.name ?? 'Gjest';
  return `<button class="guest" data-do="mateFigure" aria-label="Medspiller: ${esc(name)}. Bytt figur">${figureSvg(mate.figure?.figure)}</button><div class="side" ${tint(mate.truck)}>${rigSlot(mate.truck)}</div><b>${esc(name)}</b><button data-do="mate" aria-label="Ta ut medspilleren">×</button>`;
}

const itemKey = (item) => `item ${item.id ?? ''}`;
// En ting i garasjen, slik trucken blir med den.
const wearing = (view, item) => (view.tab === 'truck' ? { ...view, model: item.model } : { ...view, look: { color: null, skin: null, flame: null, ...view.look, [view.tab]: item.id } });

const isSecret = (view, item) => view.tab === 'truck' && item.state === 'locked'; // en truck som ikke er vunnet, er bare en skygge

// Tingen som gikk fra å være til salgs til å være i bruk mellom to visninger av samme fane, eller null.
function justBought(before, after) {
  if (before?.screen !== 'garage' || after?.screen !== 'garage' || before.tab !== after.tab) return null;
  const item = after.items.find((i) => i.state === 'on');
  return item && before.items.some((i) => i.id === item.id && i.state === 'buy') ? itemKey(item) : null;
}

// Hver fane viser det den handler om: trucker, malingsspann, mønsteret på nært hold og flammer.
function picture(view, item) {
  if (view.tab === 'flame') return flame(item.swatch);
  if (view.tab === 'color') return paintCan(colorOf({ color: item.id }, view.slot), item.id ? '' : view.slot + 1);
  return rigSlot(wearing(view, item), view.tab === 'skin' ? MEDIUM : SMALL);
}

// Under bildet står navnet, og om tingen er i bruk (gul), min (hake), til salgs (pris), for dyr (grå pris) eller låst (hengelås).
// fresh: den er nettopp kjøpt.
function garageItem(view, item, fresh) {
  const { state } = item, armed = state === 'buy' && view.confirm === item.id, cost = `${COIN}${item.price}`;
  const status = { on: tick('I bruk'), owned: tick('Din'), locked: LOCK }[state] ?? `<span class="price">${cost}</span>`;
  return `<button class="item ${esc(state)}${armed ? ' armed' : ''}${isSecret(view, item) ? ' secret' : ''}${fresh ? ' fresh' : ''}" data-do="item" data-id="${esc(item.id ?? '')}"${armed ? ' id="armed"' : ''}>
    <span class="pic">${picture(view, item)}</span><span class="strip">${armed ? `<b>Kjøp for ${cost}</b>` : `<b>${esc(item.name)}</b>${status}`}</span></button>`;
}

// Fanene for farge og flamme har fargen man har på nå i ikonet.
function wornTint({ look, slot }, tab) {
  const color = tab === 'color' ? colorOf(look, slot).ui : tab === 'flame' ? FLAMES.find((f) => f.id === look?.flame)?.colors[1] : null;
  return color ? ` style="--worn:${css(color)}"` : '';
}

// Rett etter et kjøp: stempelet, og myntene som spretter ut fra podiet.
const cheer = () => `<div class="cheer"><strong>Kjøpt!</strong>${Array.from({ length: SPARKS }, (_, i) => `<i class="coin-icon" style="--a:${Math.round(-170 + (i * 160) / (SPARKS - 1))}deg;--n:${i % 3}"></i>`).join('')}</div>`;

// Det som står under trucken om tingen markøren er på.
function garageInfo(view, item) {
  const { state, price } = item;
  if (state === 'on') return '<p class="mine">Du bruker den nå</p>';
  if (state === 'owned') return '<p class="mine">Den er din! Trykk for å bruke den</p>';
  if (state === 'locked') return `<p>${LOCK}${esc(item.hint)}</p>`;
  if (state === 'poor') return `<p>Du mangler <b>${price - view.points}</b> poeng</p><i class="bar" style="--k:${view.points / price}"></i>`;
  // «Kjøp» er en etikett for flisa, så et trykk på den er det samme som et trykk til på tingen.
  if (view.confirm === item.id) return '<p class="mine">Trykk en gang til, så kjøper du den</p><label class="deal" for="armed">Kjøp</label>';
  return `<p class="mine">Du har råd! Den koster <b>${price}</b> poeng</p>`;
}

// Hver skjerm er delt i deler som tegnes hver for seg, så et bytte av truck ikke rører resten. `main` er hovedknappen,
// der markøren starter, skrevet som i keyOf. Garasjen ser også på skjermen selv: hvor markøren står, og hvilket ark som er framme.
const SCREENS = {
  figures(view) {
    const all = [...view.list, ...view.free].sort((a, b) => figureOrder(a.figure) - figureOrder(b.figure));
    const first = view.list.find((f) => f.active) ?? view.list[0], key = (f) => (f.id ? `pick ${f.id}` : `create ${f.figure}`);
    return {
      main: key(first ?? all[0]),
      parts: {
        head: `${home()}<h1>${view.first ? 'Hvem er du?' : 'Hvem skal kjøre?'}</h1>`,
        note: view.note ? esc(view.note) : '',
        faces: all.map((f) => `<button class="figure${f.active ? ' on' : ''}${f.id ? '' : ' free'}" data-do="${f.id ? 'pick' : 'create'}" data-id="${esc(f.id ?? f.figure)}">${figureSvg(f.figure)}
          <b>${esc(f.name)}</b><span>${f.id ? `${star('on')}${f.stars}/${f.maxStars}` : `${ICONS.plus}Ny`}</span></button>`).join(''),
      },
    };
  },

  // Åtte verdener langs veien, i rekkefølge. next: den vi anbefaler nå. Er alle klare, står figuren på den siste som er åpen.
  map(view) {
    const { worlds } = view, here = worlds.find((w) => w.next && w.open) ?? worlds.findLast((w) => w.open);
    return {
      main: `chapter ${here.id}`,
      parts: {
        head: header(view, { out: home(kbd('Esc')), name: 'Kartet', ...total(worlds), shop: true }),
        note: view.note ? esc(view.note) : '',
        atlas: `${roadSvg(worlds.filter((w) => w.open).length)}${worlds.map((w, i) => world(w, i, worlds[i - 1], w === here, view.figure)).join('')}`,
      },
    };
  },

  // cleared: bossen er slått. Da er det banneret som forteller hva man gjør, og kortene er der for den som vil ha flere stjerner.
  // map: veien ut går til kartet. nextWorld: { id, name, biome } når den neste verdenen er åpen.
  chapter(view) {
    const next = view.cards.find((c) => c.next && c.open) ?? view.cards.find((c) => c.open), { nextWorld } = view;
    const out = view.map ? `<button class="back" data-do="map">${ICONS.map}Kart${kbd('Esc')}</button>` : home(kbd('Esc'));
    const what = nextWorld ? `${esc(nextWorld.name)} er åpen nå` : view.map ? 'Alle verdenene er åpne' : 'Flere steder kommer snart';
    const go = `<button${nextWorld ? '' : ' class="main"'} data-do="close" data-id="cleared">${ICONS.home}Hjem${nextWorld ? '' : kbd('Enter', '✕')}</button>`;
    return {
      main: view.cleared ? (nextWorld ? `chapter ${nextWorld.id}` : 'close cleared') : next ? `open ${next.id}` : view.map ? 'map ' : 'close ',
      parts: {
        head: header(view, { out, name: `${sceneSvg(biomeOf(view))}${esc(view.name)}`, stars: view.stars, maxStars: view.maxStars, shop: !view.cleared || nextWorld }),
        note: view.note ? esc(view.note) : '',
        cleared: view.cleared ? `${ICONS.cup}<p><strong>Du har klart ${esc(view.name)}!</strong>${what}</p>
          ${nextWorld ? `${nextWorldButton(nextWorld, true)}${go}` : `${go}${garageButton(view, ' data-id="cleared"')}`}` : '',
        cards: view.cards.map(card).join(''),
      },
    };
  },

  // Trucken din er størst. Mot bossen står de to side om side, og ellers fyller den hele venstre side.
  event(view) {
    const { boss, truck } = view;
    return {
      main: 'start ',
      parts: {
        head: `${BACK}<h1>${esc(view.name)}</h1>${badge(view.type, view.typeName)}`,
        intro: boss ? says(boss.intro) : '',
        truck: `<div class="side" ${tint(truck)}><div class="notes"><strong>${esc(truck.name)}</strong>${boss ? '' : `${view.best ? `<span class="best">Beste tid <b>${esc(view.best)}</b></span>` : ''}${calmer(view)}`}</div>
          <label for="all-trucks">${rigSlot(truck, LARGE)}</label>
          <div class="turn"><button data-do="truck" data-d="-1" aria-label="Forrige truck">‹</button><button id="all-trucks" data-do="trucks" aria-label="Velg truck">${ICONS.all}Velg truck</button><button data-do="truck" data-d="1" aria-label="Neste truck">›</button></div></div>`,
        boss: boss ? `<div class="side" ${tint(bossTruck(boss))}>${rigSlot(bossTruck(boss), LARGE)}<em>MOT</em>${view.softer ? '<p class="softer">Tar det litt roligere nå</p>' : ''}</div>` : '',
        facts: boss ? `<dl><div><dt>Pass på</dt><dd>${esc(boss.trait)}</dd></div><div><dt>Smart triks</dt><dd>${esc(boss.tip)}</dd></div></dl>` : '',
        goals: `<div class="mini">${mapSlot(view.seed)}<span class="laps">${laps(view.laps)}</span></div><div>${goalList(view.goals)}</div>`,
        level: choices('lvl', LEVEL_LABELS, view.lvl),
        help: view.help == null ? '' : `<div class="${view.offerHelp ? 'offer' : ''}"><b>${view.offerHelp ? 'Prøv hjelp' : 'Kjørehjelp'}</b>${choices('help', HELP_LABELS, view.help)}</div>`,
        mate: mateCell(view.mate),
        actions: `<button class="main" data-do="start">START${kbd('Enter', '✕')}</button>`,
      },
    };
  },

  result(view) {
    const { boss, mate, nextWorld } = view;
    const labels = { chapter: 'Alle løpene', retry: view.stars < 3 ? 'Prøv igjen' : 'Kjør igjen', next: 'Neste løp' }, icons = { chapter: ICONS.all, retry: ICONS.retry, next: ICONS.next };
    // Venter det en premie, er den det eneste å velge. Ellers står hovedknappen til høyre for de andre. Etter en seier over bossen
    // er det den neste verdenen, og er den åpen etter et tap, kan man gå dit uten å vinne (main: 'world' når den ikke er påbegynt).
    const prize = !!view.mainText && !Object.values(labels).includes(view.mainText), onward = !prize && !!nextWorld, ahead = onward && (boss?.beaten || view.main === 'world');
    const main = ahead ? 'world' : view.main === 'retry' ? 'retry' : view.next ? 'next' : 'chapter';
    const shown = prize ? [main] : ['chapter', 'retry', 'world', 'next'].filter((id) => id !== main && (id !== 'next' || view.next) && (id !== 'world' || onward)).concat(main);
    if (prize) icons[main] = ICONS.prize;
    if (view.mainText) labels[main] = view.mainText;
    // En stjerne er tatt nå (ny eller ikke), tatt en annen gang, eller ikke tatt ennå.
    const big = [0, 1, 2].map((i) => `<span class="${i < view.stars ? (i < view.before ? 'got' : 'got new') : i < view.before ? 'had' : ''}" style="--n:${Math.max(0, i - view.before)}">${star()}${star('on')}</span>`).join('');
    const party = view.stars === 3 || boss?.beaten;
    return {
      main: ahead ? `chapter ${nextWorld.id}` : `${main} `,
      parts: {
        confetti: party ? confetti() : '',
        head: `${home()}<h1>${esc(view.title)}</h1>`,
        hero: `<div class="big" role="img" aria-label="${view.stars} av 3 stjerner">${big}</div>${boss ? `<div class="speaker">${rigSlot(bossTruck(boss))}${says(boss.says)}</div>` : ''}`,
        goals: `<div>${view.near ? '' : achieved(view)}${goalList(view.goals)}${calmer(view)}</div>`,
        points: `<ul>${view.parts.map((p) => `<li>${esc(p.label)} <b data-count="${p.n}">+${p.n}</b></li>`).join('')}</ul>
          <p>${COIN}<strong data-count="${view.points}">+${view.points}</strong> poeng</p><p class="total">Du har ${view.total} poeng</p>${mate ? `<p class="mate">${figureSvg(mate.figure)}<span>${esc(mate.name)} <b>+${mate.points}</b></span></p>` : ''}`,
        near: view.near ? `${achieved(view)}${nearBar(view.near)}` : '', // det man klarte, står ved streken når den er der
        actions: shown.map((id) => (id === 'world' ? nextWorldButton(nextWorld, ahead) : `<button class="${id === main ? 'main' : ''}" data-do="${id}">${icons[id]}${esc(labels[id])}${id === main ? kbd('Enter', '✕') : ''}</button>`)).join(''),
      },
    };
  },

  // Etter den siste bossen: alle bosstruckene på målstreken, og figuren foran dem.
  finale({ worlds, figure }) {
    const { stars: n, maxStars } = total(worlds);
    return {
      main: 'map ',
      parts: {
        confetti: confetti(),
        head: `${home()}<h1>Du slo alle bossene!</h1>`,
        parade: worlds.map(({ boss, biome }, i) => `<div style="--n:${i}">${rigSlot({ model: boss.model, slot: BOSS, look: bossLook(biome) })}<b>${esc(TRUCKS[boss.model]?.name ?? boss.name)}</b></div>`).join(''),
        message: `${figure ? figureSvg(figure.figure) : ICONS.cup}<p><strong>${figure ? `${esc(figure.name)} er mesteren!` : 'Du er mesteren!'}</strong><span>${star('on')}${n} av ${maxStars} stjerner</span></p>`,
        actions: `<button class="main" data-do="map">${ICONS.map}Se kartet${kbd('Enter', '✕')}</button>`,
      },
    };
  },

  prize: (view) => ({
    main: 'next ',
    parts: {
      confetti: confetti(),
      head: `${home()}<h1>${esc(view.title)}</h1>`,
      hero: `<div class="rays"></div>${rigSlot(view, LARGE)}`,
      message: `<strong>${esc(view.name)}</strong><p>${esc(view.text)}</p>`,
      actions: `<button data-do="drive">${ICONS.truck}${view.kind === 'truck' ? 'Kjør den nå' : 'Bruk det nå'}</button><button class="main" data-do="next">${ICONS.next}Videre${kbd('Enter', '✕')}</button>`,
    },
  }),

  // from: 'event' når spilleren kom fra løpskortet for å velge truck. Da er «Ferdig» veien tilbake.
  garage(view, { at, sheet, big, bought }) {
    const { items, tab } = view, choosing = view.from === 'event';
    const worn = Math.max(0, items.findIndex((i) => i.state === 'on')), item = items.find((i) => itemKey(i) === at) ?? items[worn];
    // Store fliser går foran å vise alt: en telefon får seks om gangen, og en stor skjerm får opptil 16 på ett ark (og ni hvis
    // det trengs to).
    const size = big ? (items.length > 16 ? 9 : 16) : 6, columns = size === 16 && items.length > 9 ? 4 : 3, count = Math.ceil(items.length / size);
    const now = Math.min(sheet?.now ?? Math.floor(worn / size), count - 1);
    return {
      main: itemKey(items[worn]),
      sheet: { now, count, columns },
      parts: {
        head: `${BACK}<h1>${choosing ? 'Velg truck' : 'Garasjen'}</h1><p class="sum">${sum(view.points)}</p>`,
        // Bildet viser trucken med tingen markøren står på, så man ser den før man kjøper.
        hero: `<div class="show${isSecret(view, item) ? ' secret' : ''}" ${tint(wearing(view, item))}>${rigSlot(wearing(view, item), LARGE)}${bought === itemKey(item) ? cheer() : ''}</div>
          <div class="info"><b>${esc(item.name)}</b>${garageInfo(view, item)}</div>`,
        tabs: TABS.map(([id, name]) => `<button class="${id === tab ? 'on' : ''}" data-do="tab" data-id="${id}" aria-pressed="${id === tab}"${wornTint(view, id)}>${ICONS[id]}${name}</button>`).join(''),
        items: `<div class="of-${esc(tab)}" style="--columns:${columns};--rows:${Math.ceil(Math.min(size, items.length) / columns)}">${items.slice(now * size, (now + 1) * size).map((i) => garageItem(view, i, bought === itemKey(i))).join('')}</div>`,
        sheets: count > 1 ? `<button data-do="sheet" data-d="-1" aria-label="Forrige side">${ICONS.left}</button><span role="img" aria-label="Side ${now + 1} av ${count}">${Array.from({ length: count }, (_, i) => `<i class="${i === now ? 'on' : ''}"></i>`).join('')}</span><button data-do="sheet" data-d="1" aria-label="Neste side">${ICONS.right}</button>` : '',
        actions: choosing ? `<button class="main" data-do="back" data-id="done">${ICONS.done}Ferdig</button>` : '',
      },
    };
  },

  blocked: (view) => ({
    main: 'close ',
    parts: { head: '<h1>Kampanje</h1>', message: esc(view.text), actions: `<button class="main" data-do="close">${ICONS.home}Hjem</button>` },
  }),
};

// Hva en knapp gjør, som tekst. Markøren huskes slik, for knappen selv byttes ut når delen tegnes på nytt.
const keyOf = ({ dataset: d }) => `${d.do} ${d.id ?? d.i ?? d.d ?? ''}`;
// Det knappen sender med til act. De andre sender ingenting.
const ARGS = {
  open: (d) => d.id, chapter: (d) => d.id, pick: (d) => d.id, create: (d) => d.id, tab: (d) => d.id, item: (d) => d.id || null,
  lvl: (d) => Number(d.i), help: (d) => Number(d.i), truck: (d) => Number(d.d),
};

// Lerretene fra portrettene er hurtiglagret og kan stå i menyen samtidig, så de kopieres.
function copy(canvas) {
  const c = document.createElement('canvas');
  c.width = canvas.width;
  c.height = canvas.height;
  c.getContext('2d').drawImage(canvas, 0, 0);
  return c;
}

// Portrettene har luft rundt trucken. Her klippes den bort, så trucken fyller plassen sin. Skyggen under er halvt gjennomsiktig
// og teller ikke med. Ruta finnes på en liten kopi, for å lese alle punktene i et stort bilde tar tid.
const PROBE = [160, 100];
const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
[probe.canvas.width, probe.canvas.height] = PROBE;
function trim(canvas) {
  const [w, h] = PROBE;
  probe.clearRect(0, 0, w, h);
  probe.drawImage(canvas, 0, 0, w, h);
  const { data } = probe.getImageData(0, 0, w, h);
  let [x0, y0, x1, y1] = [w, h, 0, 0];
  for (let i = 0; i < w * h; i++) {
    const k = i * 4, lit = Math.max(data[k], data[k + 1], data[k + 2]) > 90; // flammen er også gjennomsiktig, men lyser
    if (data[k + 3] < (lit ? 40 : 150)) continue;
    const x = i % w, y = (i - x) / w;
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  }
  if (x1 <= x0) return copy(canvas); // ingenting er tegnet
  [x0, y0, x1, y1] = [Math.max(0, x0 - 1), Math.max(0, y0 - 1), Math.min(w, x1 + 2), Math.min(h, y1 + 3)];
  const k = canvas.width / w, c = document.createElement('canvas');
  c.width = (x1 - x0) * k;
  c.height = (y1 - y0) * k;
  c.getContext('2d').drawImage(canvas, -x0 * k, -y0 * k);
  return c;
}

const maps = new Map(); // banekart per frø
function trackMap(seed) {
  if (!maps.has(seed)) maps.set(seed, drawTrack(buildTrack(mulberry(seed)), MAP_SIZE).canvas);
  return copy(maps.get(seed));
}

export class CampaignScreen {
  // act: { open(id), start(), lvl(i), help(i), truck(dir), trucks(), mate(), mateFigure(), back(), next(), retry(), chapter(id?), map(), close(),
  //   figures(), pick(id), create(figur), garage(), tab(fane), item(id), drive() }. chapter uten id er kapitlet vi er i. item får også trykk
  //   på det som er i bruk, for dyrt eller låst.
  constructor(el, act, settle = SETTLE_MS) {
    this.el = el;
    this.settle = settle;
    this.cue = () => {}; // lyden for flytting og trykk (settes i campaign.js, som selv har lydene for truckene og tingene i garasjen)
    this.bought = null; // tingen som nettopp ble kjøpt, til markøren flyttes
    this.shownAt = -Infinity; // da skjermen sist ble byttet
    this.act = act;
    this.last = 'null'; // visningen som er tegnet
    this.view = null;
    this.armed = null; // knappen som kjøper ved neste trykk, og når den ble det
    this.armedAt = 0;
    this.queue = []; // portretter som ikke er tegnet ennå
    this.sheet = null; // arket i garasjen: { now, count, columns }, eller null før det er tegnet (da vises det med tingen som er i bruk)
    const big = matchMedia('(min-height: 700px)');
    this.big = big.matches;
    big.addEventListener('change', () => { this.big = big.matches; if (this.view?.screen === 'garage') { this.sheet = null; this.paint(this.view); this.mark(this.at); } });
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

  // Etter et klikk på nivå eller truck står markøren på hovedknappen, så Enter starter løpet. I garasjen blir den på tingen.
  click(b, pointer = false) {
    const key = keyOf(b), { do: what } = b.dataset;
    if (this.settling || (key === this.armed && performance.now() - this.armedAt < this.settle)) return; // et dobbelttrykk kjøper ikke
    this.mark(pointer && what !== 'locked' && this.view.screen !== 'garage' ? this.main : key);
    if (!['item', 'drive', 'truck'].includes(what)) this.cue(what === 'locked' ? 'deny' : ['back ', 'close ', 'map '].includes(key) ? 'back' : 'tap');
    if (what === 'locked') return; // en låst verden sier bare hva som må til
    if (what === 'sheet') { this.turn(Number(b.dataset.d)); return; }
    const arg = ARGS[what]?.(b.dataset);
    this.act[what](...(arg === undefined ? [] : [arg]));
  }

  // Blar til neste eller forrige ark i garasjen, rundt og rundt. row: raden markøren skal gå inn på, når den kom fra en flis.
  turn(dir, row = null) {
    const { now, count, columns } = this.sheet;
    this.sheet.now = (now + dir + count) % count;
    this.paint(this.view);
    if (row === null) { this.mark(this.at); return; }
    const tiles = this.items.filter((b) => b.matches('.item')), first = Math.min(row, Math.ceil(tiles.length / columns) - 1) * columns;
    this.mark(keyOf(tiles[dir > 0 ? first : Math.min(first + columns, tiles.length) - 1]));
  }

  // Setter markøren. Finnes ikke knappen lenger, går den til hovedknappen, og er den på et annet ark, til den første som finnes.
  mark(key) {
    const { items } = this, before = this.at;
    this.at = [key, this.main].find((k) => items.some((b) => keyOf(b) === k)) ?? keyOf(items[0]);
    if (this.at !== before && this.view.screen === 'garage') { this.bought = null; this.paint(this.view); } // kan gi nye knapper
    for (const b of this.items) b.classList.toggle('at', keyOf(b) === this.at);
  }

  nav({ dx, dy }, confirm, back) {
    if (!this.open || (!dx && !dy && !confirm && !back) || ((confirm || back) && this.settling)) return;
    this.el.classList.remove('pointer');
    if (back) { this.cue('back'); this.act.back(); return; }
    const items = this.items, now = items.find((b) => keyOf(b) === this.at);
    if (!now) return;
    if (confirm) { this.click(now); return; }
    if (this.el.contains(document.activeElement)) document.activeElement.blur(); // ellers ville Enter truffet knappen Tab sto på
    const to = nearest(now, items, dy ? 0 : dx, dy), from = this.at;
    if (dx && !dy && now.matches('.item') && !to?.matches('.item') && this.sheet.count > 1) { // ut av siden på arket: videre til neste
      const tiles = items.filter((b) => b.matches('.item'));
      this.turn(Math.sign(dx), Math.floor(tiles.indexOf(now) / this.sheet.columns));
    } else if (to) this.mark(keyOf(to));
    if (this.at !== from) this.cue('move');
  }

  render(view) {
    const json = JSON.stringify(view ?? null);
    if (json === this.last) return;
    this.last = json;
    this.el.classList.toggle('hidden', !view);
    const before = this.view, tab = before?.tab, armed = view?.confirm ? `item ${view.confirm}` : null;
    this.view = view;
    this.bought = justBought(before, view);
    if (armed !== this.armed) { this.armed = armed; this.armedAt = performance.now(); }
    if (!view) {
      this.page = null;
      this.el.replaceChildren();
      return;
    }
    // To premier eller to verdener etter hverandre er to skjermer. Navnet i garasjen er trucken, og den kan byttes der.
    const page = `${view.screen} ${['prize', 'chapter'].includes(view.screen) ? view.name : view.id ?? ''}`, fresh = page !== this.page, moved = fresh || view.tab !== tab;
    if (moved) this.sheet = null;
    this.paint(view, fresh);
    this.page = page;
    this.mark(moved ? this.main : this.at);
    if (fresh && view.screen === 'result') this.count();
    if (this.bought) this.pay(before.points, view.points);
  }

  // Tegner delene som er endret. fresh: skjermen er ny, så alt tegnes.
  paint(view, fresh = false) {
    const { main, parts, sheet = null } = SCREENS[view.screen](view, this);
    this.sheet = sheet;
    if (fresh) {
      this.shownAt = performance.now();
      this.keys.clear();
      const biome = biomeOf(view), name = view.screen === 'map' ? 'worlds' : view.screen; // .map er banekartene
      this.el.innerHTML = `<div class="page ${name}${view.boss ? ' versus' : ''}${biome ? ` b-${esc(biome)}` : ''}">${Object.keys(parts).map((id) => `<div class="${id}"></div>`).join('')}</div>`;
      this.el.scrollTop = 0;
    }
    this.main = main;
    for (const [id, html] of Object.entries(parts)) {
      if (this.keys.get(id) === html) continue;
      this.keys.set(id, html);
      const el = this.el.querySelector(`.page > .${id}`);
      el.innerHTML = html;
      for (const i of el.querySelectorAll('[data-map]')) i.append(trackMap(Number(i.dataset.map)));
      this.queue.push(...el.querySelectorAll('[data-rig]'));
    }
    this.draw();
  }

  // Portretter som er tegnet før, kommer med en gang. Nye tar tid, så resten venter til neste bilde.
  draw() {
    this.queue = this.queue.filter((i) => i.isConnected);
    const from = performance.now();
    while (this.queue.length && performance.now() - from < DRAW_MS) {
      const i = this.queue.shift(), [model, slot, width, look] = JSON.parse(i.dataset.rig);
      i.append(trim(truckPortrait(model, slot, width, width / 1.6, look)));
    }
    if (this.queue.length) requestAnimationFrame(() => this.draw());
  }

  // Teller poengene ned etter et kjøp. Det er bare pynt, som i count.
  pay(from, to) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const el = this.el.querySelector('.head .sum b'), start = performance.now();
    const step = (now) => {
      const k = Math.min(1, Math.max(0, now - start) / COUNT_MS);
      el.textContent = Math.round(from + (to - from) * k);
      if (k < 1 && el.isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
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
export function nearest(now, items, dx, dy) {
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
