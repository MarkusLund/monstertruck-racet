import { test, expect } from '@playwright/test';
import { mockApp, openApp } from './app-helpers.js';
import { advance } from './helpers.js';

// Styringen på Apple TV (src/tv/remote.js, pads.js, keys.js og platform.js), uten nettleser: det Swift melder, og hva spillet får av det.
// Den siste delen er vertens regler for telefoner og fjernkontroll sammen, i en vanlig nettleser.
let posts, shown, listeners, platform, input, remote, clock, Input, create, keys, menuMod;
const native = (type, ...args) => window.__native(type, ...args);
const last = (c) => posts.filter((m) => m.c === c).at(-1);

test.beforeAll(async () => {
  posts = []; shown = {}; listeners = {};
  globalThis.__n = { show: (part, json) => { shown[part] = JSON.parse(json); }, image() {} };
  globalThis.window ??= { // broen tar vare på den ved første import
    webkit: { messageHandlers: { monstertruck: { postMessage: (m) => posts.push(m) } } },
    addEventListener: (type, fn) => (listeners[type] ||= []).push(fn),
    dispatchEvent: (e) => (listeners[e.type] || []).forEach((fn) => fn(e)),
  };
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  ({ createPlatform: create } = await import('../src/tv/platform.js'));
  ({ Input } = await import('../src/input.js'));
  keys = await import('../src/tv/keys.js');
  menuMod = await import('../src/tv/menu.js');
});

const said = [];
let greeting;
test.beforeEach(() => {
  clock = 10_000;
  performance.now = () => clock;
  listeners = {}; posts.length = 0; said.length = 0; shown = {};
  platform = create();
  remote = platform.touch;
  platform.say = (text) => said.push(text);
  input = new Input(window);
  input.bridge = platform.bridge;
  input.touch = remote;
  platform.connect('host', {}, 'pid');
  platform.mount({ input });
  frame({ top: true });
  greeting = said.splice(0);
});
test.afterEach(() => remote.swipe(null));

// Ett bilde: skjermen forteller hva som skjer, og spillet leser knappene.
let quits = 0, now;
function frame(over = {}) {
  now = { live: false, going: false, top: false, who: (k) => (input.pads[k] ? `Truck ${k + 1}` : null), color: (k) => (input.pads[k] ? ['#e2331f', '#2f7de1', '#3bb54a', '#f2c21b'][k] : null), quit: () => { quits++; }, ...over };
  platform.update(now);
  input.poll();
}
const menu = () => frame({ top: true }), count = () => frame({ live: true }), race = () => frame({ live: true, going: true });
const NONE = { x: 0, y: 0, ringX: 0, ringY: 0, ok: false, play: false, menu: false };
const rc = (over = {}) => native('remote', ...Object.values({ ...NONE, ...over }));
const taps = (fn) => { input.poll(); fn(); input.poll(); return [...input.pressed]; };

// Knappene og tegnene som GameController melder dem (navnene på SF-symbolene er lest av GameController og SDL).
const KINDS = {
  DualSense: { id: 'DualSense Wireless Controller', kind: 'DualSense', signs: ['xmark.circle', 'circle.circle', 'square.circle', 'triangle.circle', 'l1.rectangle.roundedbottom', 'r1.rectangle.roundedbottom', 'l2.rectangle.roundedtop', 'r2.rectangle.roundedtop', 'square.and.arrow.up', 'line.horizontal.3.circle'] },
  Xbox: { id: 'Xbox Wireless Controller', kind: 'Xbox One', signs: ['a.circle', 'b.circle', 'x.circle', 'y.circle', 'lb.rectangle.roundedbottom', 'rb.rectangle.roundedbottom', 'lt.rectangle.roundedtop', 'rt.rectangle.roundedtop', 'rectangle.fill.on.rectangle.fill.circle', 'line.horizontal.3.circle'] },
  'Pro Controller': { id: 'Pro Controller', kind: 'Switch Pro Controller', signs: ['a.circle', 'b.circle', 'x.circle', 'y.circle', 'l.rectangle.roundedbottom', 'r.rectangle.roundedbottom', 'zl.rectangle.roundedtop', 'zr.rectangle.roundedtop', 'minus.circle', 'plus.circle'] },
  'Joy-Con': { id: 'Joy-Con (R)', kind: 'Nintendo Switch Joy-Con (R)', signs: ['a.circle', 'b.circle', 'x.circle', 'y.circle', 'sl.button', 'sr.button', '', '', '', 'plus.circle'] },
  Kontroller: { id: 'MFi', kind: 'MFi', signs: Array(10).fill('') },
};
const names = (...list) => native('padnames', list.map(([slot, type]) => ({ slot, kind: KINDS[type].kind, signs: KINDS[type].signs })));
const pad = (slot, type, down = [], axes = [0, 0, 0, 0]) => ({ slot, id: KINDS[type].id, a: axes, b: Array.from({ length: 17 }, (_, i) => (down.includes(i) ? 1 : 0)) });
const send = (...list) => { native('pads', list); input.poll(); };

test.describe('fjernkontrollen i menyen', () => {
  test('klikk, tilbake og spill/pause er Enter, Esc og neste truck, én gang per trykk', () => {
    expect(taps(() => rc({ ok: true }))).toEqual(['Enter']);
    expect(taps(() => rc({ ok: true, x: 0.1 }))).toEqual([]);
    expect(taps(() => { rc(); rc({ menu: true }); })).toEqual(['Escape']);
    expect(taps(() => { rc(); rc({ play: true }); })).toEqual(['KeyE']);
  });

  test('piler på en vanlig TV-fjernkontroll og ringen på Siri Remote flytter markøren', () => {
    for (const [ring, code] of [[{ ringX: 1 }, 'ArrowRight'], [{ ringX: -1 }, 'ArrowLeft'], [{ ringY: 1 }, 'ArrowUp'], [{ ringY: -1 }, 'ArrowDown']]) {
      expect(taps(() => { rc(ring); rc(); })).toEqual([code]);
    }
  });

  test('et sveip teller én gang, og et klikk på ringen med fingeren ute gir ikke et ekstra', () => {
    expect(taps(() => { rc({ x: 0.4 }); rc({ x: 0.7 }); rc({ x: 0.9 }); rc({ x: 0.4 }); rc({ x: 0.8 }); })).toEqual(['ArrowRight']);
    expect(taps(() => { rc(); rc({ x: 0.9, ringX: 1 }); })).toEqual(['ArrowRight']);
    expect(taps(() => { rc({ x: 0.9 }); rc({ x: 0.7 }); })).toEqual([]); // fingeren må tilbake til midten først
    expect(taps(() => { rc({ x: 0.1 }); rc({ x: 0.7 }); })).toEqual(['ArrowRight']);
  });

  test('et sveip nær diagonalen hopper ikke fram og tilbake mellom to retninger', () => {
    const seen = [];
    window.addEventListener('keydown', (e) => seen.push(e.code));
    for (const [x, y] of [[0.6, -0.55], [0.6, -0.63], [0.64, -0.6], [0.6, -0.7], [0.7, -0.66], [0.62, -0.8]]) rc({ x, y });
    expect(seen).toEqual(['ArrowRight']);
    rc({ x: 0.3, y: -0.8 }); // tydelig nedover
    expect(seen).toEqual(['ArrowRight', 'ArrowDown']);
    rc({ x: 0.3, y: 0.8 }); // rett tilbake på samme akse
    expect(seen).toEqual(['ArrowRight', 'ArrowDown', 'ArrowUp']);
  });

  test('tilbake går ut av appen bare øverst i oppsettet', () => {
    expect(last('home')).toEqual({ c: 'home', on: true });
    frame({ top: false });
    expect(last('home').on).toBe(false);
    count();
    expect(last('home').on).toBe(false);
    menu();
    expect(last('home').on).toBe(true);
    platform.gfx.building(); // og ikke mens banen bygges
    expect(last('home').on).toBe(false);
    menu();
    expect(last('home').on).toBe(true);
  });
});

test.describe('fjernkontrollen i løpet', () => {
  test('gassen går av seg selv, og finger, ring og piler svinger', () => {
    rc({ ok: true }); rc();
    race();
    expect(input.player(0)).toEqual({ throttle: 1, steer: 0, brake: 0, jump: false });
    rc({ x: 0.05 });
    expect(input.player(0).steer).toBe(0);
    rc({ x: 0.4 });
    expect(input.player(0).steer).toBeGreaterThan(0.4);
    expect(input.player(0).steer).toBeLessThan(0.55);
    rc({ x: -0.8 });
    expect(input.player(0).steer).toBe(-1);
    rc({ x: 0.2, ringX: 1 });
    expect(input.player(0).steer).toBe(1);
  });

  test('spill/pause og ned bremser og rygger uten gass', () => {
    rc({ ok: true }); rc();
    race();
    for (const brake of [{ play: true }, { ringY: -1 }]) {
      rc(brake);
      expect(input.player(0)).toMatchObject({ throttle: 0, brake: 1 });
      rc();
      expect(input.player(0)).toMatchObject({ throttle: 1, brake: 0 });
    }
  });

  test('klikket som gir rakettstart er ikke et hopp på GO', () => {
    rc({ ok: true }); rc();
    count();
    expect(input.player(0).throttle).toBe(0); // en rakettstart må treffes
    rc({ ok: true });
    expect(input.player(0)).toMatchObject({ throttle: 1, jump: false });
    race();
    expect(input.player(0)).toMatchObject({ throttle: 1, jump: false });
    rc({ ok: true, x: 0.3 }); // fortsatt nede
    expect(input.player(0).jump).toBe(false);
    rc({ x: 0.3 });
    rc({ ok: true, x: 0.3 });
    expect(input.player(0).jump).toBe(true);
    rc();
    expect(input.player(0).jump).toBe(false);
    count(); // neste løp
    rc({ ok: true });
    race();
    expect(input.player(0).jump).toBe(false);
  });

  test('klikk på ringen med fingeren skjøvet ut er et hopp i svingen', () => {
    rc({ ok: true }); rc();
    race();
    rc({ x: 0.7 }); rc({ x: 0.7, ringX: 1 });
    expect(input.player(0)).toMatchObject({ steer: 1, jump: true });
    rc({ x: 0.7 });
    expect(input.player(0).jump).toBe(false);
    rc({ ringX: 1 }); // en vanlig pil hopper ikke
    expect(input.player(0)).toMatchObject({ steer: 1, jump: false });
  });

  test('nullene Swift sender ved frakobling og pause slipper alt', () => {
    rc({ ok: true }); rc();
    race();
    rc({ x: -0.9, play: true });
    expect(input.player(0)).toMatchObject({ steer: -1, brake: 1 });
    rc();
    expect(input.player(0)).toEqual({ throttle: 1, steer: 0, brake: 0, jump: false });
  });

  test('tilbake må trykkes to ganger for å avslutte, og fristen går ut', () => {
    race();
    expect(taps(() => rc({ menu: true }))).toEqual([]);
    expect(said.at(-1)).toBe('Trykk tilbake en gang til for å avslutte løpet');
    clock += 3000;
    expect(taps(() => { rc(); rc({ menu: true }); })).toEqual([]);
    clock += 500;
    expect(taps(() => { rc(); rc({ menu: true }); })).toEqual(['Escape']);
  });

  test('et Bluetooth-tastatur tar over for spiller 1 og gir ingen gass av seg selv', () => {
    rc({ ok: true }); rc();
    race();
    expect(input.player(0).throttle).toBe(1);
    native('key', 'ArrowLeft', true);
    expect(platform.keyboard).toBe(false);
    expect(platform.typing).toBe(true);
    expect(remote.on).toBe(false);
    expect(platform.keys.ok).toBe('Enter');
    native('key', 'ArrowLeft', false);
    rc({ x: 0.5 });
    expect(platform.typing).toBe(false);
    expect(remote.on).toBe(true);
  });
});

test.describe('kontrollere', () => {
  test('knappene vises som på kontrolleren, og OK er den GameController kaller A', () => {
    const want = {
      DualSense: { ok: '✕', back: '○', truck: '□', deal: '△', again: '☰', campaign: 'R2' },
      Xbox: { ok: 'A', back: 'B', truck: 'X', deal: 'Y', again: '☰', campaign: 'RT' },
      'Pro Controller': { ok: 'A', back: 'B', truck: 'X', deal: 'Y', again: '+', campaign: 'ZR' },
      Kontroller: { ok: 'A', back: 'B', truck: 'X', deal: 'Y', again: '☰', campaign: 'RT' },
    };
    for (const [type, signs] of Object.entries(want)) {
      names([0, type]);
      send(pad(0, type));
      send(pad(0, type, [0]));
      expect(input.confirmPressed()).toBe(true);
      expect(platform.keys).toEqual(signs);
      expect(input.padInfo(0).name).toBe(type);
      send(pad(0, type));
    }
  });

  test('fire får hver sin faste plass, og en som kommer tilbake får den samme', () => {
    names([0, 'DualSense'], [1, 'Xbox'], [2, 'Pro Controller'], [3, 'Kontroller']);
    const all = [pad(0, 'DualSense'), pad(1, 'Xbox'), pad(2, 'Pro Controller'), pad(3, 'Kontroller')];
    send(...all);
    race();
    expect(input.pads.map((p) => p.index)).toEqual([100, 101, 102, 103]);
    send(all[0], all[2], all[3]);
    expect(input.pads.map((p) => p?.index)).toEqual([100, undefined, 102, 103]);
    expect(said.at(-1)).toBe('Truck 2 mistet kontrolleren. Slå den på igjen');
    send(all[0], pad(1, 'Xbox', [7]), all[2], all[3]);
    expect(input.player(1).throttle).toBe(1);
  });

  test('den siste som blir borte i et løp: fjernkontrollen kan ta over', () => {
    names([0, 'Xbox']);
    send(pad(0, 'Xbox'));
    race();
    rc({ x: 0.5 });
    expect(input.player(0)).toMatchObject({ throttle: 0, steer: 0 }); // kontrolleren har plassen
    send();
    expect(said.at(-1)).toBe('Truck 1 mistet kontrolleren. Slå den på igjen, eller bruk fjernkontrollen');
    race();
    expect(input.player(0).throttle).toBe(1);
  });

  test('frakoblet i menyen gir også beskjed', () => {
    names([0, 'DualSense']);
    send(pad(0, 'DualSense'));
    menu();
    send();
    expect(said.at(-1)).toBe('DualSense er koblet fra');
  });

  test('lyset følger fargen på trucken, og sendes bare når den endres', () => {
    names([0, 'DualSense']);
    send(pad(0, 'DualSense'));
    menu(); menu();
    expect(posts.filter((m) => m.c === 'light')).toEqual([{ c: 'light', slot: 0, color: '#e2331f' }]);
  });

  test('☰ to ganger avslutter løpet, og holdt inne er det ny start i kampanjen', () => {
    names([0, 'Xbox']);
    send(pad(0, 'Xbox'));
    race();
    quits = 0;
    const press = (ms) => { send(pad(0, 'Xbox', [9])); clock += ms; send(pad(0, 'Xbox')); };
    press(900);
    expect(said).toEqual([]);
    press(100);
    expect(said.at(-1)).toBe('Trykk ☰ en gang til for å avslutte løpet');
    expect(quits).toBe(0);
    press(100);
    expect(quits).toBe(1);
  });

  test('☰ som starter løpet fra menyen teller ikke som et trykk i løpet', () => {
    names([0, 'Xbox']);
    send(pad(0, 'Xbox'));
    menu();
    send(pad(0, 'Xbox', [9]));
    count();
    send(pad(0, 'Xbox'));
    expect(said).toEqual([]);
  });

  test('en enkelt Joy-Con på tvers har gass, brems og hopp i løpet, og vanlige knapper i menyen', () => {
    names([0, 'Joy-Con']);
    send(pad(0, 'Joy-Con', [0]));
    expect(input.confirmPressed()).toBe(true);
    expect(platform.keys).toMatchObject({ ok: 'A', single: true });
    expect(platform.keys.campaign).toBeUndefined(); // den har ingen R2
    send(pad(0, 'Joy-Con'));
    race();
    for (const [button, want] of [[2, { throttle: 1, brake: 0, jump: false }], [0, { throttle: 0, brake: 1, jump: false }], [1, { throttle: 0, brake: 0, jump: true }], [3, { throttle: 0, brake: 0, jump: true }]]) {
      send(pad(0, 'Joy-Con', [button]));
      expect(input.player(0)).toMatchObject(want);
    }
  });

  test('fjernkontrollen kan tas med som en egen spiller ved siden av en kontroller', () => {
    names([0, 'DualSense']);
    send(pad(0, 'DualSense'));
    const seat = () => platform.remoteSeat({ slots: [{ key: 'l0', kind: 'local' }], act: {} });
    expect(input.pads.filter(Boolean)).toHaveLength(1); // aldri av seg selv
    expect(seat().text).toBe('Kjør med fjernkontrollen også');
    seat().run();
    menu();
    expect(input.pads.map((p) => p?.name)).toEqual(['DualSense', 'Fjernkontroll', undefined, undefined]);
    rc({ ok: true }); rc();
    race();
    rc({ x: 0.9 });
    input.poll();
    expect(input.player(1)).toMatchObject({ throttle: 1, steer: 1 });
    expect(input.player(0)).toMatchObject({ throttle: 0, steer: 0 });
    rc({ x: 0.3 });
    input.poll();
    expect(input.player(1).steer).toBeCloseTo((0.3 - 0.08) / (0.75 - 0.08), 5);
    expect(posts.some((m) => m.c === 'light' && m.slot > 3)).toBe(false);
    menu();
    expect(seat().text).toBe('Kjør uten fjernkontrollen');
    seat().run();
    menu();
    expect(input.pads.filter(Boolean)).toHaveLength(1);
  });

  test('beskjeden om at ingen kontroller er tilkoblet kommer én gang', () => {
    menu(); menu();
    expect(said).toEqual([]);
    expect(greeting).toEqual(['Ingen kontroller er koblet til. Du kan kjøre med fjernkontrollen!']);
  });
});

test.describe('hjelpen og menyen', () => {
  const rows = (device, kinds) => Object.fromEntries(keys.helpRows(device, kinds).rows.map((r) => [r.name, r]));

  test('radene følger kontrolleren og fjernkontrollen som er i bruk', () => {
    names([0, 'Pro Controller']);
    send(pad(0, 'Pro Controller', [0]));
    native('remotes', ['Siri Remote (2nd Generation)']);
    const { title } = platform.help, all = Object.fromEntries(platform.help.rows.map((r) => [r.name, r]));
    expect(title).toBe('Pro Controller');
    expect(all.Gass.caps).toEqual(['ZR']);
    expect(all['Brems og rygg'].caps).toEqual(['ZL']);
    expect(all.Hopp.caps).toEqual(['X']);
    expect(all.Sving.note).toContain('ringen');
    rc({ ok: true }); // fjernkontrollen er brukt sist, og kontrolleren står fortsatt i sin kolonne
    expect(platform.keys.ok).toBe('Klikk');
    expect(platform.help.title).toBe('Pro Controller');
  });

  test('TV-fjernkontroller har piler, og første generasjon har bare flaten', () => {
    expect(rows('remote', []).Sving.note).toBe('Venstre og høyre pil');
    expect(rows('remote', ['Siri Remote (1st Generation)']).Sving.note).toBe('Hold fingeren til siden');
    expect(keys.remoteType(['Universal Electronics Remote'])).toBe('arrows');
    expect(keys.remoteType(['Control Center Remote'])).toBe('touch');
  });

  test('tastaturet har sine egne rader', () => {
    expect(rows('keyboard', []).Hopp.caps).toEqual(['Mellomrom']);
    expect(keys.helpRows('keyboard', []).title).toBe('Tastatur');
  });

  test('alle rader har noe for både kontrolleren og fjernkontrollen', () => {
    for (const type of Object.keys(KINDS)) {
      const signs = KINDS[type].signs.map(keys.sign);
      for (const r of keys.helpRows({ pad: { signs, kind: KINDS[type].kind, name: type } }, []).rows) {
        expect(r.caps.join('') + r.text, `${type}: ${r.name}`).not.toBe('');
        expect(r.remote + r.note, `${type}: ${r.name}`).not.toBe('');
      }
    }
  });

  test('knappen for fjernkontrollen kan nås og trykkes i oppsettet, og OK på den starter ikke løpet', () => {
    names([0, 'DualSense']);
    send(pad(0, 'DualSense'));
    const calls = [], m = new menuMod.TvMenu(new Proxy({}, { get: (_, what) => (...a) => calls.push([what, ...a]) }), platform);
    m.view = { out: [], campaign: true, keys: platform.keys, slots: [{ key: 'l0', kind: 'local', keys: 'x' }] };
    m.paint = () => {};
    m.row = 'tools';
    expect(m.tools().map((t) => t.id)).toEqual(['campaign', 'remote', 'help', 'sound']);
    m.nav({ dx: 1, dy: 0 });
    expect(m.confirm()).toBe(true);
    expect(calls).toEqual([]);
    expect(m.tools().find((t) => t.id === 'remote').text).toBe('Kjør uten fjernkontrollen');
    m.row = 'biome';
    expect(m.confirm()).toBe(false);
  });
});

test.describe('telefon og fjernkontroll sammen', () => {
  test.use({ hasTouch: true });
  // iPad-verten i nettleseren har samme regler som Apple TV. `driven` er det tv/remote.js melder.
  async function setup(context, driven) {
    const host = await context.newPage();
    await host.setViewportSize({ width: 640, height: 360 });
    await mockApp(host);
    await openApp(host);
    await host.locator('[data-tap="near"]').click();
    await host.locator('[data-near="share"]').click();
    await host.locator('[data-near="close"]').click();
    await advance(host, 0.05);
    await host.evaluate((driven) => { window.__game.input.touch.driven = driven; }, driven);
    const phone = await context.newPage();
    await phone.setViewportSize({ width: 844, height: 390 });
    await mockApp(phone, { device: 'A' });
    await phone.goto('/?manual=1&app&role=pad&join=vert&code=ABC234');
    await phone.locator('#pad').waitFor();
    await host.waitForFunction(() => [...window.__game.host.peers.values()].some((p) => p.pad));
    await advance(host, 0.3);
    return { host, phone };
  }
  const people = (host) => host.evaluate(() => window.__game.host.slots.filter((s) => s.kind !== 'ai').map((s) => s.kind));

  test('telefonen tar plassen til en fjernkontroll ingen har kjørt med', async ({ context }) => {
    const { host, phone } = await setup(context, false);
    expect(await host.evaluate(() => window.__game.host.off.has('l0'))).toBe(true);
    await phone.locator('.menu [data-nav="ok"]').tap();
    await host.waitForFunction(() => window.__game.game.state === 'countdown');
    expect(await people(host)).toEqual(['peer']);
  });

  test('den som kjører med fjernkontrollen beholder plassen når en telefon blir med', async ({ context }) => {
    const { host, phone } = await setup(context, true);
    expect(await host.evaluate(() => window.__game.host.off.has('l0'))).toBe(false);
    // Står markøren på en knapp øverst, trykker telefonen på den. Ellers starter løpet.
    await host.evaluate(() => { window.__game.menu.confirm = () => { window.__trykket = true; return true; }; });
    await phone.locator('.menu [data-nav="ok"]').tap();
    await host.waitForFunction(() => window.__trykket);
    expect(await host.evaluate(() => window.__game.game.state)).toBe('menu');
    await host.evaluate(() => { window.__game.menu.confirm = () => false; });
    await phone.locator('.menu [data-nav="ok"]').tap();
    await host.waitForFunction(() => window.__game.game.state === 'countdown');
    expect((await people(host)).sort()).toEqual(['local', 'peer']);
  });
});
