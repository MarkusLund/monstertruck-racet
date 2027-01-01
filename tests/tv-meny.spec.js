import { test, expect } from '@playwright/test';

// Menyene på Apple TV (src/tv/home.js, menu.js, together.js og help.js), uten nettleser: hvor markøren går, hva som trykkes på, og hva
// SwiftUI får å tegne.
let shown, Menu, createHome, Together, Help, newSetup;

test.beforeAll(async () => {
  shown = {};
  Object.assign(globalThis.__n ??= {}, { show: (part, json) => { shown[part] = JSON.parse(json); }, image() {} }); // modulene holder på det første objektet
  globalThis.window ??= { webkit: null, addEventListener() {}, dispatchEvent() {} };
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  ({ TvMenu: Menu } = await import('../src/tv/menu.js'));
  ({ createTvHome: createHome } = await import('../src/tv/home.js'));
  ({ TvTogether: Together } = await import('../src/tv/together.js'));
  ({ TvHelp: Help } = await import('../src/tv/help.js'));
  ({ newSetup } = await import('../src/sim/setup.js'));
});

const KEYS = { ok: 'Klikk', back: 'Tilbake', truck: 'playpause' };
const [UP, DOWN, LEFT, RIGHT, NONE] = [[0, -1], [0, 1], [-1, 0], [1, 0], [0, 0]].map(([dx, dy]) => ({ dx, dy }));
const local = (k, truck = k) => ({ kind: 'local', key: `l${k}`, name: `Spiller ${k + 1}`, device: 'Kontroller', truck, keys: ['', '□'] });
const bot = (k, truck) => ({ kind: 'bot', name: `Bot ${k + 1}`, device: 'Datastyrt', truck });

// Oppsettet med en falsk vert: valgene havner i `calls`, og endringer i oppsettet slår til med en gang. far: plassen til fjernkontrollen.
// Spillerne er klare fra start (page: 'hub'), eller velger truck først (page: 'trucks').
function setup(over = {}, { page = 'hub', far = 'l0', canJoin = false } = {}) {
  const calls = [], view = { title: 'Raskt løp', setup: newSetup(), ai: 1, maxAi: 4, lvl: 1, slots: [local(0), bot(0, 3)], out: [], join: null, waiting: false, keys: KEYS, ...over };
  const people = () => view.slots.filter((s) => s.kind !== 'bot'), bots = () => view.slots.filter((s) => s.kind === 'bot');
  const act = {
    set: (c) => { Object.assign(view.setup, c); }, ai: (n) => { view.ai = n; }, lvl: (n) => { view.lvl = n; },
    truck: (key, d) => calls.push(`truck ${key} ${d}`), start: () => calls.push('start'), home: () => calls.push('home'), keep: (key) => calls.push(`keep ${key}`),
    gather: (key) => calls.push(`gather ${key}`),
    seat(key) { // som hos verten: ut, eller bakerst i køen
      calls.push(`seat ${key}`);
      const out = view.out.find((o) => o.key === key);
      view.out = out ? view.out.filter((o) => o !== out) : [...view.out, { key, name: 'DualSense', hint: 'L2' }];
      view.slots = out ? [...people(), local(Number(key[1])), ...bots()] : [...people().filter((s) => s.key !== key), ...bots()];
    },
  };
  const platform = { remoteKey: far, canJoin, typing: false, joinRemote: (on) => calls.push(`fjern ${on}`), isExtra: () => false, okFor: (key) => (key === far ? 'Klikk' : '✕') };
  const menu = new Menu(act, platform);
  menu.made = () => true; // bildene lages av nettleserens lerret, som ikke finnes her
  Object.assign(menu, { pause: 0, wait: 60_000, deaf: 0 });
  if (page === 'hub') { people().forEach((s) => menu.ready.add(s.key)); menu.show('hub'); }
  menu.render(view);
  const go = (...dirs) => { for (const d of dirs) menu.nav(d); return menu.at; };
  // Det spiller k trykker på sin egen kontroller, og skjermen etterpå.
  const pad = (k, what) => { menu.nav({ ...(what.dx ? what : NONE), key: `l${k}` }, what === 'ok', what === 'back'); menu.render(view); return shown.menu; };
  return { menu, view, calls, go, pad, ok: () => menu.nav(NONE, true), back: () => menu.nav(NONE, false, true), draw: () => { menu.render(view); return shown.menu; } };
}
const out = (...ks) => ks.map((k) => ({ key: `l${k}`, name: 'DualSense', hint: 'L2' }));

test.describe('velg truck', () => {
  const trucks = (over, more) => setup(over, { page: 'trucks', ...more });

  test('alene: trucken står i 3D, blar sidelengs, og OK går rett til banen', () => {
    const { menu, calls, go, ok, draw } = trucks();
    expect(shown.menu).toMatchObject({ page: 'trucks', title: 'Velg truck', trucks: { alone: true, blurb: expect.stringContaining('Pickup'), remote: null, status: '' }, hints: [['Klikk', 'Klar'], ['Tilbake', 'Hovedmeny']] });
    expect(menu.hero).toMatchObject({ x: expect.any(Number), w: expect.any(Number) });
    go(RIGHT, LEFT, UP, DOWN);
    expect(calls).toEqual(['truck l0 1', 'truck l0 -1']);
    ok();
    expect(draw()).toMatchObject({ page: 'hub', at: 'start' });
    expect(calls.at(-1)).toBe('keep l0');
  });

  test('hver kontroller blir med, velger og sier seg klar på sitt eget kort', () => {
    const { menu, calls, pad, draw } = trucks({ slots: [local(0), bot(0, 3)], out: out(1, 2) }, { far: null });
    expect(menu.hero).toBe(null);
    expect(shown.menu.trucks).toMatchObject({ cards: [{ id: 'l0', ready: false, ok: '✕' }], open: [{ id: 'l1', device: 'DualSense', ok: '✕' }, { id: 'l2' }] });
    pad(2, RIGHT); // den som ikke er med, kan ikke bla
    expect(calls).toEqual([]);
    expect(pad(2, 'ok').trucks.cards.map((c) => c.id)).toEqual(['l0', 'l2']); // bakerst, så spiller 1 er den samme
    pad(2, RIGHT);
    pad(0, LEFT);
    expect(calls).toEqual(['seat l2', 'truck l2 1', 'truck l0 -1']);
    expect(pad(2, 'ok').trucks).toMatchObject({ cards: [{ ready: false }, { ready: true }], status: '1 av 2 er klare' });
    pad(2, LEFT); // trucken er låst
    expect(calls.at(-1)).toBe('keep l2');
    expect(pad(2, 'back').trucks.cards[1].ready).toBe(false); // ett steg tilbake: kan velge igjen
    expect(pad(2, 'back').trucks.open.map((o) => o.id)).toEqual(['l1', 'l2']); // og ett til: ute
    pad(1, 'ok'); pad(2, 'ok'); pad(0, 'ok'); pad(1, 'ok');
    expect(draw().page).toBe('trucks');
    pad(2, 'ok');
    expect(draw().page).toBe('hub');
  });

  test('er det kontrollere som ikke er med, venter den litt på dem', () => {
    const { menu, pad, draw } = trucks({ out: out(1) });
    expect(pad(0, 'ok')).toMatchObject({ page: 'trucks', trucks: { status: 'Videre om 60' } });
    menu.wait = 0;
    expect(draw().page).toBe('hub');
  });

  test('to som trykker samtidig treffer ikke START på neste side', () => {
    const { menu, pad, calls } = trucks({ slots: [local(0), local(1)] });
    menu.deaf = 60_000;
    pad(0, 'ok');
    expect(pad(1, 'ok').page).toBe('hub');
    pad(1, 'ok');
    expect(calls).not.toContain('start');
  });

  test('tilbake går ut til hovedmenyen bare når ingen andre er med', () => {
    const { calls, pad } = trucks({ slots: [local(0), local(1)] }, { far: null });
    pad(0, 'back');
    expect(calls).toEqual(['seat l0']);
    pad(0, 'back'); // er alt ute
    expect(calls).toHaveLength(1);
    pad(1, 'back');
    expect(calls.at(-1)).toBe('home');
  });

  test('fjernkontrollen styrer bare menyen når kontrollerne spiller, og blir med med et klikk', () => {
    const { calls, go, ok, back } = trucks({ slots: [local(0), local(1)] }, { far: null, canJoin: true });
    expect(shown.menu.trucks.remote).toBe('Klikk');
    go(LEFT, RIGHT);
    expect(calls).toEqual([]);
    ok();
    back();
    expect(calls).toEqual(['fjern true', 'home']);
  });

  test('spill/pause blar bare for den som har fjernkontrollen', () => {
    const { menu, calls } = trucks();
    expect(menu.play()).toBe(true);
    expect(calls).toEqual(['truck l0 1']);
    menu.platform.remoteKey = null;
    expect(menu.play()).toBe(true);
    menu.show('hub');
    menu.play();
    expect(calls).toHaveLength(1);
  });

  test('kortet beholder den forrige trucken til den nye er tegnet, så det ikke blinker', () => {
    const { menu, view, draw } = trucks({ slots: [local(0), local(1)] });
    const before = shown.menu.trucks.cards[0].rig;
    menu.made = () => false;
    view.slots = [local(0, 4), local(1)];
    expect(draw().trucks.cards[0]).toMatchObject({ rig: before });
    menu.made = () => true;
    expect(draw().trucks.cards[0].rig).not.toBe(before);
  });

  test('en som har spillet på sin egen skjerm velger der og er alltid klar', () => {
    const { pad } = trucks({ slots: [local(0), { ...local(1), key: 'p4', kind: 'peer', screen: true }] });
    expect(shown.menu.trucks.cards.map((c) => c.ready)).toEqual([false, true]);
    expect(pad(0, 'ok').page).toBe('hub');
  });
});

test.describe('løpet', () => {
  test('begynner på START, og et klikk starter', () => {
    const { calls, ok } = setup();
    expect(shown.menu).toMatchObject({ page: 'hub', at: 'start', title: 'Raskt løp', hub: { ready: true, blurb: expect.stringContaining('Pickup') } });
    ok();
    expect(calls).toEqual(['start']);
  });

  test('markøren går mellom banen, reglene og START, og stopper i kanten', () => {
    const { go, calls } = setup();
    expect(go(UP)).toBe('rules');
    expect(go(UP, UP, UP)).toBe('track');
    expect(go(LEFT, RIGHT)).toBe('track');
    expect(go(DOWN, DOWN, DOWN)).toBe('start');
    expect(calls).toEqual([]);
  });

  test('tilbake lar den som trykket velge på nytt, og fjernkontrollen uten plass alle', () => {
    const { menu, pad } = setup({ slots: [local(0), local(1)] }, { far: null });
    expect(pad(1, 'back').trucks.cards.map((c) => c.ready)).toEqual([true, false]);
    expect(pad(1, 'ok').page).toBe('hub');
    menu.nav(NONE, false, true);
    expect(shown.menu.trucks.cards.map((c) => c.ready)).toEqual([false, false]);
  });

  test('tilbake fra en som ikke er med, sender ikke de andre til truckvalget', () => {
    const { pad } = setup({ slots: [local(0)], out: out(1) });
    expect(pad(1, 'back')).toMatchObject({ page: 'hub' });
    expect(pad(0, 'back')).toMatchObject({ page: 'trucks' });
  });

  test('en som kommer til etterpå blir med med OK, og da er det bare hen som velger', () => {
    const { pad, calls } = setup({ out: out(1) });
    expect(pad(1, 'ok')).toMatchObject({ page: 'trucks', trucks: { cards: [{ id: 'l0', ready: true }, { id: 'l1', ready: false }] } });
    expect(calls).toEqual(['seat l1']);
    expect(pad(1, 'ok').page).toBe('hub');
  });

  test('banen: miljøet og forslagene endres sidelengs, forbi det siste kommer nye, og klikk går til START', () => {
    const { menu, view, go, ok } = setup();
    go(UP, UP);
    ok();
    expect(shown.menu).toMatchObject({ page: 'track', at: 'biome', title: 'Velg bane' });
    go(RIGHT);
    expect(view.setup.biome).toBe('fjord');
    expect(shown.menu.track.biome.at).toBe(1);
    expect(go(DOWN)).toBe('track');
    go(RIGHT, RIGHT, RIGHT, RIGHT);
    const { seed, deal } = view.setup;
    expect(seed).toBe(menu.seeds()[3]);
    go(RIGHT);
    expect(view.setup.deal).not.toBe(deal);
    expect(view.setup.seed).toBe(menu.seeds()[0]);
    ok();
    expect(shown.menu).toMatchObject({ page: 'hub', at: 'start', hub: { track: { name: expect.stringMatching(/./), map: `bane ${view.setup.seed}` } } });
  });

  test('tilbake går til feltet man kom fra, og så til hovedmenyen', () => {
    const { menu, view, calls, go, ok, back } = setup();
    go(UP);
    ok();
    expect(shown.menu.page).toBe('rules');
    go(DOWN, RIGHT, DOWN, RIGHT);
    expect([view.ai, view.lvl]).toEqual([2, 2]);
    back();
    expect([menu.page, menu.at]).toEqual(['hub', 'rules']);
    back();
    expect(menu.page).toBe('trucks');
    back();
    expect(calls).toEqual(['home']);
  });

  test('skjult under hovedmenyen og i et løp, og begynner på nytt etterpå', () => {
    const { menu, view, go, ok } = setup();
    menu.render(view, true);
    expect(shown.menu).toBe(null);
    menu.render(view);
    go(UP);
    ok();
    menu.hide();
    expect(shown.menu).toBe(null);
    menu.render(view);
    expect(shown.menu).toMatchObject({ page: 'hub', at: 'start' });
  });
});

test.describe('hovedmenyen', () => {
  function home({ stars = 0, peers = 0 } = {}) {
    const calls = [], pressed = new Set(), toggle = (name) => ({ open: false, toggle(on) { this.open = on; calls.push(name); } });
    const platform = { keys: KEYS }, game = { state: 'menu' };
    platform.overlay = new Together(platform, () => ({ name: 'Team Elg', code: 'ABC234', problem: '', pads: ['DualSense'] }));
    const ctx = { platform, game, input: { pressed, menuEach: () => [{ pad: 2, confirm: true }] }, campaign: { open: false, summary: { stars, maxStars: 96, figure: stars ? 'rev' : null }, show: () => calls.push('campaign') }, soundPanel: toggle('settings'), help: toggle('help'), menu: { begin: (pad) => calls.push(`begin ${pad}`) } };
    const it = createHome(ctx, { state: { peers: { size: peers } } });
    it.toggle(true);
    calls.length = 0;
    const go = (...dirs) => { for (const d of dirs) it.nav(d); return shown.home.at; };
    return { it, ctx, calls, pressed, platform, go, ok: () => it.nav(NONE, true) };
  }

  test('kortene ligger på rad, og knappene under dem', () => {
    const { go } = home();
    expect(shown.home).toMatchObject({ at: 'race', stars: null, figure: null, joined: '' });
    expect(go(LEFT)).toBe('race');
    expect(go(RIGHT, RIGHT, RIGHT)).toBe('together');
    expect(go(DOWN)).toBe('help');
    expect(go(DOWN)).toBe('help');
    expect(go(LEFT)).toBe('settings');
    expect(go(UP)).toBe('race');
  });

  test('hvert kort åpner sitt', () => {
    const { it, calls, go, ok, pressed } = home();
    go(RIGHT); ok();
    go(DOWN); ok();
    go(LEFT); ok();
    expect(calls).toEqual(['campaign', 'help', 'settings']);
    pressed.add('KeyC');
    it.nav(NONE);
    expect(calls.at(-1)).toBe('campaign');
    pressed.clear();
    go(UP); ok();
    expect([it.on, it.together, shown.home]).toEqual([false, false, null]);
    expect(calls.at(-1)).toBe('begin 2'); // den som åpnet løpet, er med
  });

  test('kampanjen viser stjernene og figuren, og «Spill sammen» hvor mange som er koblet til', () => {
    home({ stars: 12, peers: 1 });
    expect(shown.home).toMatchObject({ stars: { got: 12, of: 96 }, figure: 'figur-rev', joined: '1 telefon koblet til' });
  });

  test('«Spill sammen» viser koden og plassene, og går videre til løpet', () => {
    const { it, platform, go, ok } = home();
    go(RIGHT, RIGHT); ok();
    expect(shown.home).toBe(null);
    platform.overlay.render([{ name: 'Spiller 1' }]);
    expect(shown.together).toMatchObject({ code: 'ABC234', name: 'Team Elg', pads: ['DualSense'], players: [{ name: 'Spiller 1' }, null, null, null, null] });
    platform.overlay.nav(NONE, false, true);
    expect([shown.together, shown.home.at, it.on]).toEqual([null, 'together', true]);
    ok();
    platform.overlay.nav(NONE, true);
    expect([shown.together, shown.home, it.together]).toEqual([null, null, true]);
  });
});

test('hjelpen har radene, triksene med farger, og lukkes med OK og tilbake', () => {
  const help = new Help({ keys: KEYS, help: { title: 'Kontroller', rows: [{ name: 'Gass' }] } });
  help.toggle(true);
  expect(shown.help).toMatchObject({ title: 'Kontroller', hints: [['Tilbake', 'Lukk']] });
  expect(shown.help.moves[0].text).toContainEqual(['gul', '#ffe23a']);
  help.nav(NONE, true);
  expect([help.open, shown.help]).toEqual([false, null]);
});
