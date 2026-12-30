import { test, expect } from '@playwright/test';
import { mockApp, openApp } from './app-helpers.js';
import { advance, state } from './helpers.js';
import { TRUCKS } from '../src/sim/trucks.js';

const SHOTS = process.env.SHOTS;
const shot = (page, name) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null);
const posts = (page, c) => page.evaluate((c) => window.__posts.filter((m) => m.c === c), c);
const sent = async (page, t) => (await posts(page, 'send')).map((m) => ({ ...JSON.parse(m.text), not: m.not, fast: m.fast })).filter((m) => m.t === t);
const hostWait = (host, fn, arg) => host.waitForFunction(fn, arg, { timeout: 60_000 });
const PHONE = { width: 844, height: 390 }, SMALL = { width: 640, height: 360 }, IPAD = { width: 1180, height: 820 };
const PAD_URL = '/?manual=1&app&role=pad&join=vert&code=';

test.use({ hasTouch: true });
test.describe.configure({ mode: 'serial' });

async function newPage(context, size) {
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.setViewportSize(size);
  return page;
}

async function share(host) {
  await host.locator('[data-tap="near"]').click();
  await host.locator('[data-near="share"]').click();
  await host.locator('[data-near="close"]').click(); // ellers går tastene til panelet
  await advance(host, 0.05);
}

// iPaden: verten, åpnet for andre. Alle sidene ligger i samme nettleserkontekst og når hverandre gjennom FakeNet.
async function openHost(context, { query = '', size = SMALL } = {}) {
  const host = await newPage(context, size);
  await mockApp(host);
  await openApp(host, query);
  await share(host);
  return host;
}

async function openPhone(context, device, code = 'ABC234') {
  const phone = await newPage(context, PHONE);
  await mockApp(phone, { device });
  await phone.goto(`${PAD_URL}${code}`);
  await phone.locator('#pad').waitFor();
  return phone;
}

const padCount = (host, n) => hostWait(host, (n) => [...window.__game.host.peers.values()].filter((p) => p.pad).length === n, n);

// Kobler til én telefon per bokstav i `names`, i rekkefølge.
async function phones(context, host, names) {
  const list = [];
  for (const name of names) {
    const before = await host.evaluate(() => window.__game.host.peers.size);
    list.push(await openPhone(context, name));
    await padCount(host, before + 1);
  }
  await advance(host, 0.3);
  return list;
}

// Start løpet fra en telefon og hopp over nedtellingen.
async function startFrom(phone, host) {
  await phone.locator('.menu [data-nav="ok"]').tap();
  await hostWait(host, () => window.__game.game.state === 'countdown');
  await host.evaluate(() => window.__game.quiet());
  await advance(host, 3.4);
  await expect(phone.locator('#pad')).toHaveAttribute('data-view', 'race');
}

// Holder en knapp på telefonen (én finger, med musa).
async function hold(phone, button) {
  const b = await phone.locator(`#touch .${button}`).boundingBox();
  await phone.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await phone.mouse.down();
}

const inputOf = (host, n) => host.evaluate((n) => window.__game.host.peers.get(n).input, n);

const finish = async (host) => expect(await host.evaluate(() => {
  const g = window.__game;
  for (let i = 0; i < g.game.trucks.length; i++) g.teleport(i, g.game.track.length - 4 - i * 6, 0, g.game.laps - 1);
  for (let n = 0; n < 40 && g.game.state !== 'finished'; n++) {
    for (const t of g.game.trucks) { t.vx = Math.cos(t.theta) * 20; t.vz = Math.sin(t.theta) * 20; } // `speed` kan bare leses
    g.simulate(0.1);
  }
  g.advance(1.5);
  return g.game.state;
})).toBe('finished');

test('telefonen laster bare kontrolleren, ikke three.js eller simuleringen', async ({ context }) => {
  const urls = [];
  context.on('request', (r) => urls.push(new URL(r.url()).pathname));
  const phone = await openPhone(context, 'a');
  await expect(phone.locator('.message h2')).toHaveText('Kobler til …'); // ingen vert
  expect(urls.some((u) => u.endsWith('/app/pad.js'))).toBe(true);
  expect(urls.filter((u) => /three|\/render\/|sim\/(game|track|truck\.)|src\/main\.js|platform\.js|net\.js/.test(u))).toEqual([]);
  expect(await posts(phone, 'awake')).toEqual([{ c: 'awake', on: true }]);
  expect(await posts(phone, 'join')).toEqual([expect.objectContaining({ id: 'vert', code: 'ABC234' })]);
  expect(phone.errors).toEqual([]);
});

test('to telefoner og en iPad: meny fra telefonen, løp til mål og en gang til', async ({ context }) => {
  const host = await openHost(context, { size: SHOTS ? IPAD : SMALL });
  const [a, b] = await phones(context, host, 'ab');

  // iPaden er bare skjerm: vertens egen plass er tatt ut, og telefonene har plass 1 og 2.
  expect(await host.evaluate(() => [...window.__game.host.off])).toEqual(['l0']);
  await expect(a.locator('.who b')).toHaveText('Spiller 1 (rød)');
  await expect(b.locator('.who b')).toHaveText('Spiller 2 (blå)');
  await expect(host.locator('.slot .dev').first()).toHaveText('Telefon');
  expect(await sent(a, 'pad')).toEqual([expect.objectContaining({ v: 1 })]);

  // Trucken velges på telefonen, og pilene styrer vertens meny (to ned til «Runder», én mot venstre).
  const before = await a.locator('.truck b').textContent();
  await a.locator('[data-truck="1"]').tap();
  await expect(a.locator('.truck b')).not.toHaveText(before);
  const laps = await host.evaluate(() => window.__game.host.setup.laps);
  for (const d of ['down', 'down', 'left']) await b.locator(`[data-nav="${d}"]`).tap();
  await hostWait(host, (n) => window.__game.host.setup.laps < n, laps);
  await advance(host, 0.3);
  await shot(a, 'telefon-meny');
  await shot(host, 'ipad-2-meny');

  await startFrom(a, host);
  await expect(b.locator('#pad')).toHaveAttribute('data-view', 'race');
  expect((await state(host)).net.slots).toBe(2);
  await expect(host.locator('.vp')).toHaveCount(2);
  await expect(host.locator('#touch')).toBeHidden();
  await expect(a.locator('.lap')).toHaveText(/^Runde 1\//);
  expect((await posts(b, 'haptic')).length).toBeGreaterThan(0); // «GO» vibrerer i telefonen

  // Hver telefon styrer sin egen truck.
  await hold(a, 'gas');
  await hostWait(host, () => window.__game.host.peers.get(1).input.throttle === 1);
  expect((await inputOf(host, 2)).throttle).toBe(0);
  await advance(host, 1);
  let { trucks } = await state(host);
  expect(trucks[0].speed).toBeGreaterThan(5);
  expect(trucks[1].speed).toBeLessThan(1);
  await shot(a, 'telefon-lop');
  await shot(host, 'ipad-2-lop');
  await a.mouse.up();
  await hold(b, 'gas');
  await hostWait(host, () => window.__game.host.peers.get(2).input.throttle === 1);
  await advance(host, 1.5);
  ({ trucks } = await state(host));
  expect(trucks[1].speed).toBeGreaterThan(5);
  await b.mouse.up();

  expect(await sent(host, 'snap')).toEqual([]); // ingen bilder når bare telefonene er med
  const ins = await sent(a, 'in');
  expect(ins.every((m, i) => m.fast && (i === 0 || m.k === ins[i - 1].k + 1))).toBe(true);

  await finish(host);
  await expect(a.locator('#pad')).toHaveAttribute('data-view', 'done');
  await expect(b.locator('.done .place b')).toHaveText(/^[12]\.$/);
  await shot(a, 'telefon-mal');
  await a.locator('.done [data-nav="ok"]').tap();
  await hostWait(host, () => window.__game.game.state === 'countdown');
  expect([...host.errors, ...a.errors, ...b.errors]).toEqual([]);
});

test('en telefon og en egen skjerm: bildet sendes én gang og utenom telefonen', async ({ context }) => {
  const host = await openHost(context);
  const [a] = await phones(context, host, 'a');
  const client = await newPage(context, SMALL);
  await mockApp(client, { device: 'skjerm' });
  await openApp(client, 'role=client&join=vert&code=ABC234');
  await hostWait(host, () => window.__game.host.peers.size === 2);
  await a.evaluate(() => {
    window.__snaps = 0;
    const native = window.__native;
    window.__native = (type, from, text) => { if (type === 'data' && text.includes('"t":"snap"')) window.__snaps++; native(type, from, text); };
  });
  await startFrom(a, host);
  await client.waitForFunction(() => window.__game.client.status === 'playing' && !!window.__game.client.cur);
  const snaps = await sent(host, 'snap');
  expect(snaps.length).toBeGreaterThan(10);
  expect(snaps.every((m, i) => m.not?.join() === '1' && (i === 0 || m.q === snaps[i - 1].q + 1))).toBe(true);
  expect(await a.evaluate(() => window.__snaps)).toBe(0);
  await expect(host.locator('.vp')).toHaveCount(1); // bare telefonen har rute på iPaden
});

test('utkoblet og innkoblet midt i løpet gir samme truck, og et hopp som går tapt tas igjen', async ({ context }) => {
  const host = await openHost(context);
  const [a, b] = await phones(context, host, 'ab');
  await b.locator('[data-truck="1"]').tap();
  await hostWait(host, () => window.__game.host.peers.get(2).truck != null);
  await advance(host, 0.3);
  const truck = await b.locator('.truck b').textContent();
  await startFrom(a, host);
  const model = await host.evaluate(() => window.__game.game.trucks[1].model);
  expect(TRUCKS[model].name).toBe(truck);

  await b.goto('about:blank');
  await hostWait(host, () => window.__game.host.peers.size === 1);
  await advance(host, 0.3);
  await expect(host.locator('.vp')).toHaveCount(2); // ruta blir stående
  await b.goto(`${PAD_URL}ABC234`);
  await hostWait(host, () => window.__game.host.peers.get(2)?.pad && window.__game.host.peers.get(2).truck != null);
  expect(await host.evaluate(() => window.__game.host.peers.get(2).truck)).toBe(model);
  await advance(host, 0.3);
  await expect(b.locator('#pad')).toHaveAttribute('data-view', 'race');
  await expect(b.locator('#pad')).toHaveClass('c1');
  await expect(b.locator('.who span')).toHaveText(truck);

  await hostWait(host, () => window.__game.host.peers.get(2).jn === 0);
  await b.evaluate(() => { window.__bro.lose = (text) => text.includes('"jp":true'); });
  await hold(b, 'jump');
  await b.waitForTimeout(100);
  await b.mouse.up();
  await hostWait(host, () => window.__game.host.peers.get(2).hop);
  await advance(host, 0.1);
  expect((await state(host)).trucks[1].air).toBe(true);

  // Låses telefonen, slipper den gassen.
  await b.evaluate(() => { window.__bro.lose = null; });
  await hold(b, 'gas');
  await hostWait(host, () => window.__game.host.peers.get(2).input.throttle === 1);
  await b.evaluate(() => { window.__bro.lose = () => true; });
  await host.waitForTimeout(700);
  await advance(host, 3);
  expect((await state(host)).trucks[1].speed).toBeLessThan(1);
});

test('fem telefoner gir fem ruter, og den sjette får beskjed om at det er fullt', async ({ context }) => {
  const host = await openHost(context, { query: 'ai=4', size: SHOTS ? IPAD : SMALL });
  const list = await phones(context, host, 'abcd');
  await startFrom(list[0], host);
  await hold(list[1], 'gas');
  await advance(host, 1);
  await shot(host, 'ipad-4-lop');
  await list[1].mouse.up();
  await host.keyboard.press('Escape');
  await advance(host, 0.3);

  const [e] = await phones(context, host, 'e');
  await expect(e.locator('#pad')).toHaveClass('c4');
  const f = await openPhone(context, 'f');
  await expect(f.locator('.message h2')).toHaveText('Spillet er fullt');
  expect((await sent(host, 'full')).map((m) => m.to)).toContain(6);
  await shot(f, 'telefon-fullt');
  await startFrom(e, host);
  await expect(host.locator('.vp')).toHaveCount(5);
  await expect(f.locator('.message h2')).toHaveText('Løpet er i gang');
  await shot(host, 'ipad-5-lop');
});

test('feil kode, versjonsfeil, vert borte og tilbake igjen', async ({ context }) => {
  const host = await openHost(context);
  const wrong = await openPhone(context, 'x', 'XXXXXX');
  await expect(wrong.locator('.message h2')).toHaveText('Feil kode');
  await expect(wrong.locator('[data-pad="retry"]')).toBeHidden();
  await shot(wrong, 'telefon-feil-kode');
  for (const [reason, title] of [['version', 'Forskjellig versjon'], ['denied', 'Får ikke bruke nettverket'], ['timeout', 'Fikk ikke svar']]) {
    await wrong.evaluate((reason) => window.__native('joinfail', reason), reason);
    await expect(wrong.locator('.message h2')).toHaveText(title);
  }
  await wrong.locator('[data-pad="leave"]').tap();
  await wrong.waitForURL((u) => !u.search.includes('role=pad') && u.search.includes('app'));

  const [a] = await phones(context, host, 'a');
  await host.evaluate(() => window.__bro.away(true));
  await expect(a.locator('.message h2')).toHaveText('Mistet kontakten');
  await shot(a, 'telefon-borte');
  // Vertens skjerm har plassen sin igjen når ingen telefoner er med.
  expect(await host.evaluate(() => window.__game.host.off.has('l0'))).toBe(false);
  await host.evaluate(() => window.__bro.away(false));
  await padCount(host, 1); // kobles til igjen uten at noen gjør noe
  await advance(host, 0.3);
  await expect(a.locator('#pad')).toHaveClass('c0');
  expect(await host.evaluate(() => window.__game.host.off.has('l0'))).toBe(true);
  await host.goto('about:blank');
  await expect(a.locator('.message h2')).toHaveText('Verten avsluttet spillet');
});

test('vertens egen plass kan legges tilbake, og blir stående med kontroller på iPaden', async ({ context }) => {
  const host = await openHost(context);
  await phones(context, host, 'a');
  await host.locator('#out [data-do="seat"]').click(); // legger seg selv til igjen
  await advance(host, 0.1);
  await phones(context, host, 'b');
  expect(await host.evaluate(() => [...window.__game.host.off])).toEqual([]);

  await host.reload();
  await host.waitForFunction(() => !!window.__game);
  await host.evaluate(() => window.__native('pads', [{ slot: 0, id: 'DualSense', a: [0, 0, 0, 0], b: Array(17).fill(0) }]));
  await share(host);
  await phones(context, host, 'cd');
  expect(await host.evaluate(() => window.__game.host.off.has('l0'))).toBe(false);
});

test('vri for å styre: av til det slås på, dødsone, full sving og nullstill', async ({ context }) => {
  const host = await openHost(context);
  const [a] = await phones(context, host, 'a');
  await startFrom(a, host);
  const tilt = (deg) => a.evaluate((deg) => window.__native('tilt', deg), deg);
  const steer = (want) => expect.poll(async () => (await inputOf(host, 1)).steer).toBeCloseTo(want, 2);
  expect(await posts(a, 'tilt')).toEqual([]);
  await tilt(20);
  await steer(0);
  await tilt(0);

  await a.locator('[data-pad="tilt"]').tap();
  expect(await posts(a, 'tilt')).toEqual([{ c: 'tilt', on: true }]);
  await expect(a.locator('#touch .steer')).toBeHidden();
  await tilt(2);
  await steer(0);
  await tilt(19);
  await steer(0.5);
  await tilt(-50);
  await steer(-1);
  await tilt(10);
  await a.locator('[data-pad="zero"]').tap();
  await steer(0);
  await tilt(45);
  await steer(1);
  await shot(a, 'telefon-tilt');

  // Valget huskes.
  await a.reload();
  await padCount(host, 1);
  await advance(host, 0.3);
  await expect(a.locator('#pad')).toHaveAttribute('data-view', 'race');
  await expect(a.locator('[data-pad="tilt"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await posts(a, 'tilt')).toEqual([{ c: 'tilt', on: true }]);

  // Uten vriing styrer puta igjen.
  await a.locator('[data-pad="tilt"]').tap();
  await expect(a.locator('#touch .steer')).toBeVisible();
  await a.mouse.move(200, 250);
  await a.mouse.down();
  await a.mouse.move(400, 250);
  await steer(1);
});
