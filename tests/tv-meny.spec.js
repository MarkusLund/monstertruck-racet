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

// Oppsettet med en falsk vert: valgene havner i `calls`, og endringer i oppsettet slår til med en gang.
function setup(over = {}, remote = null) {
  const calls = [], view = { title: 'Raskt løp', setup: newSetup(), ai: 1, maxAi: 4, lvl: 1, slots: [local(0), bot(0, 3)], out: [], join: null, waiting: false, keys: KEYS, ...over };
  const act = {
    set: (c) => { Object.assign(view.setup, c); }, ai: (n) => { view.ai = n; }, lvl: (n) => { view.lvl = n; },
    truck: (key, d) => calls.push(`truck ${key} ${d}`), seat: (key) => calls.push(`seat ${key}`), start: () => calls.push('start'), home: () => calls.push('home'),
  };
  const menu = new Menu(act, { remoteSeat: () => remote });
  menu.ready = () => true; // bildene lages av nettleserens lerret, som ikke finnes her
  menu.render(view);
  const go = (...dirs) => { for (const d of dirs) menu.nav(d); return menu.at; };
  return { menu, view, calls, go, ok: () => menu.nav(NONE, true), back: () => menu.nav(NONE, false, true) };
}

test.describe('løpet', () => {
  test('begynner på START, og et klikk starter', () => {
    const { calls, ok } = setup();
    expect(shown.menu).toMatchObject({ page: 'hub', at: 'start', title: 'Raskt løp', hub: { ready: true, blurb: expect.stringContaining('Pickup') } });
    ok();
    expect(calls).toEqual(['start']);
  });

  test('markøren går dit man peker, og stopper i kanten', () => {
    const { go } = setup();
    expect(go(UP)).toBe('rules');
    expect(go(UP, UP, UP)).toBe('track');
    expect(go(RIGHT)).toBe('track');
    expect(go(LEFT)).toBe('truck');
    expect(go(DOWN)).toBe('start');
    expect(go(DOWN)).toBe('start');
    expect(go(LEFT, UP)).toBe('track');
  });

  test('på trucken blar man sidelengs, og et klikk går til START', () => {
    const { go, calls, ok, menu } = setup();
    go(LEFT, RIGHT, LEFT);
    expect(menu.at).toBe('truck');
    expect(calls).toEqual(['truck l0 1', 'truck l0 -1']);
    ok();
    expect(menu.at).toBe('start');
    expect(calls).toHaveLength(2);
  });

  test('med flere spillere blar hver kontroller i sin egen truck', () => {
    const { menu, calls, go } = setup({ slots: [local(0), local(1), bot(0, 3)] });
    expect(menu.hero).toBe(null);
    go(LEFT);
    menu.nav({ ...RIGHT, key: 'l1' });
    expect(calls).toEqual(['truck l1 1']);
    expect(shown.menu.hub.players.map((p) => p.name)).toEqual(['Spiller 1', 'Spiller 2']);
    expect(shown.menu.hub.blurb).toBe('');
  });

  test('alene står 3D-trucken i ruta si', () => {
    expect(setup().menu.hero).toMatchObject({ x: expect.any(Number), w: expect.any(Number) });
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
    expect(calls).toEqual(['home']);
  });

  test('de som er ute og fjernkontrollen har knapper som kan nås fra spillerne og START', () => {
    let drives = 0;
    const { menu, calls, go, ok } = setup({ out: [{ key: 'l1', name: 'DualSense', hint: 'L2' }], keys: { ...KEYS, leave: 'L2' } }, { text: 'Kjør med fjernkontrollen også', run: () => { drives++; } });
    expect(shown.menu.hub.tools).toEqual([{ id: 'seat l1', text: 'DualSense er ute. Bli med', key: 'L2' }, { id: 'remote', text: 'Kjør med fjernkontrollen også', key: null }]);
    expect(go(LEFT)).toBe('tools');
    ok();
    go(RIGHT);
    ok();
    expect([calls, drives]).toEqual([['seat l1'], 1]);
    expect(go(RIGHT)).toBe('start');
    expect(go(LEFT, UP)).toBe('truck');
    expect(go(DOWN)).toBe('tools');
    menu.platform.remoteSeat = () => null;
    menu.view.out = [];
    menu.render(menu.view);
    expect(menu.at).toBe('start'); // knappen markøren sto på er borte
  });

  test('uten noen med kan ikke løpet starte, og markøren kan ikke gå til en truck', () => {
    const { calls, go, ok } = setup({ slots: [], waiting: true });
    expect(go(LEFT)).toBe('start');
    ok();
    expect(calls).toEqual([]);
    expect(shown.menu.hub.ready).toBe(false);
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
    const ctx = { platform, game, input: { pressed }, campaign: { open: false, summary: { stars, maxStars: 96, figure: stars ? 'rev' : null }, show: () => calls.push('campaign') }, soundPanel: toggle('settings'), help: toggle('help'), menu: { show: (p) => calls.push(`menu ${p}`) } };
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
