import { test, expect } from '@playwright/test';
import { registerHooks } from 'node:module';
import { mockApp, openApp } from './app-helpers.js';
import { advance, state } from './helpers.js';
import { Net } from '../src/net.js';
import { SIM_VERSION } from '../src/sim/version.js';
import { readInput, takeInput, IDLE } from '../src/sim/remote.js';

const wait = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 60_000 });
const posts = (page, c) => page.evaluate((c) => window.__posts.filter((m) => m.c === c), c);

// Vert og klienter i samme nettleserkontekst, koblet sammen av FakeNet. options gjelder tapene i nettet.
async function newPage(context, query, options) {
  const page = await context.newPage();
  await page.setViewportSize({ width: 640, height: 360 });
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await mockApp(page, options);
  await openApp(page, query);
  return page;
}

async function openHost(context, options) {
  const host = await newPage(context, '', options);
  await host.locator('[data-tap="near"]').click();
  await host.locator('[data-near="share"]').click();
  await host.locator('[data-near="close"]').click(); // ellers går tastene til panelet
  return host;
}

const openClient = (context, options, code = 'ABC234') => newPage(context, `role=client&join=vert&code=${code}`, options);

async function startWith(context, options) {
  const host = await openHost(context, options), client = await openClient(context, options);
  await wait(host, () => window.__game.host.peers.size === 1);
  await wait(client, () => window.__game.client.status === 'lobby');
  await host.keyboard.press('Enter');
  await advance(host, 0.05);
  await host.evaluate(() => window.__game.quiet());
  await advance(host, 3.15);
  return { host, client, slot: 1 };
}

// Kjører verten i sanntid til klienten ser at trucken dens har kjørt et stykke.
async function driveClient(host, client, slot) {
  await client.keyboard.down('ArrowUp');
  await host.evaluate(() => { window.__iv = setInterval(() => window.__game.simulate(1 / 20), 50); });
  await wait(host, (i) => window.__game.state().trucks[i].dist > 15, slot);
  await wait(client, (i) => window.__game.state().state === 'racing' && window.__game.state().trucks[i].dist > 10, slot);
  await host.evaluate(() => clearInterval(window.__iv));
  await client.keyboard.up('ArrowUp');
}

test.describe('Appen mot en annen enhet', () => {
  test.describe.configure({ mode: 'serial' });

  for (const [name, options] of [['uten tap', {}], ['med 10 % tap og feil rekkefølge', { loss: 0.1, delay: 20, jitter: 100 }]]) {
    test(`vert og klient kjører et løp ${name}`, async ({ context }) => {
      const { host, client, slot } = await startWith(context, options);
      await driveClient(host, client, slot);
      expect((await state(client)).net.seed).toBe((await state(host)).net.seed);

      const [ready] = await client.evaluate(() => window.__posts);
      expect(ready).toEqual({ c: 'ready' });
      expect(await posts(client, 'join')).toEqual([expect.objectContaining({ id: 'vert', code: 'ABC234', v: SIM_VERSION })]);
      expect(await posts(host, 'host')).toEqual([expect.objectContaining({ v: SIM_VERSION, p2p: false })]);

      const sent = (await posts(client, 'send')).map((m) => JSON.parse(m.text)).filter((m) => m.t === 'in');
      expect(sent.every((m, i) => i === 0 || m.k === sent[i - 1].k + 1)).toBe(true);
      expect(sent.every((m) => Number.isInteger(m.jn))).toBe(true);
      expect([...host.errors, ...client.errors]).toEqual([]);
    });
  }

  test('et hopp som går tapt tas igjen av hopptellingen', async ({ context }) => {
    const { host, client, slot } = await startWith(context);
    await wait(host, () => window.__game.host.peers.get(1)?.jn === 0);
    await client.evaluate(() => { window.__bro.lose = (text) => text.includes('"jp":true'); });
    await client.keyboard.down('Space');
    await wait(client, () => window.__game.client.jn === 1);
    await client.keyboard.up('Space');
    await wait(host, () => window.__game.host.peers.get(1).hop);
    await advance(host, 0.1);
    expect((await state(host)).trucks[slot].air).toBe(true);
  });

  test('en låst telefon slipper gassen', async ({ context }) => {
    const { host, client, slot } = await startWith(context);
    await client.keyboard.down('ArrowUp');
    await wait(host, () => window.__game.host.peers.get(1).input.throttle === 1);
    await client.evaluate(() => { window.__bro.lose = () => true; });
    await host.waitForTimeout(700);
    await advance(host, 3);
    expect((await state(host)).trucks[slot].speed).toBeLessThan(1);
  });

  test('en klient kan ikke koble ut andre', async ({ context }) => {
    const host = await openHost(context);
    const a = await openClient(context), b = await openClient(context);
    await wait(host, () => window.__game.host.peers.size === 2);
    for (const c of [a, b]) await wait(c, () => window.__game.client.status === 'lobby');
    await a.evaluate(() => {
      for (const id of [1, 2]) window.webkit.messageHandlers.monstertruck.postMessage({ c: 'send', text: JSON.stringify({ t: 'peer', id, open: false }) });
    });
    await b.keyboard.press('v'); // en vanlig melding etterpå, så vi vet at de over har kommet fram
    await wait(host, () => window.__game.host.lvl === 2);
    expect(await host.evaluate(() => window.__game.host.peers.size)).toBe(2);
  });

  test('feil kode slipper ingen inn, og klienten får vite det når verten forsvinner', async ({ context }) => {
    const host = await openHost(context);
    const wrong = await openClient(context, {}, 'XXXXXX');
    const client = await openClient(context);
    await wait(client, () => window.__game.client.status === 'lobby');
    expect(await host.evaluate(() => window.__game.host.peers.size)).toBe(1);
    expect(await wrong.evaluate(() => window.__game.client.status)).toBe('connecting');

    await host.goto('about:blank');
    await wait(client, () => window.__game.client.status === 'nohost');
    await expect(client.locator('#near .problem')).toContainText('Verten avsluttet spillet');
    expect([...wrong.errors, ...client.errors]).toEqual([]);
  });
});

test('internett: koden går til rommet på Cloudflare, og en annen versjon stopper der', async ({ page }) => {
  const urls = [];
  await page.routeWebSocket(/workers\.dev/, (ws) => {
    urls.push(ws.url());
    ws.send(JSON.stringify({ t: 'hello', id: 1, host: true, v: SIM_VERSION + 1 }));
  });
  await mockApp(page);
  await openApp(page);
  const codes = await page.evaluate(async () => {
    const { newCode, joinCloud } = await import('/src/app/connect.js');
    const list = Array.from({ length: 200 }, newCode);
    joinCloud('abc234 ');
    return list;
  });
  for (const code of codes) expect(code).toMatch(/^[A-HJKMNP-Z2-9]{6,}$/);
  expect(new Set(codes).size).toBe(200);

  await expect(page.locator('#client-status')).toHaveText('Oppdater appen for å bli med.');
  expect(urls).toHaveLength(1);
  expect(urls[0]).toMatch(/^wss:\/\/monstertruck-racet\..*\/ws\?role=client&room=ABC234&pid=/);
});

// Uten nettleser: det en vert tar imot, både over WebSocket og den direkte datakanalen.
test('verten godtar bare klientmeldinger fra klienter', () => {
  const sockets = [];
  globalThis.location = { protocol: 'http:', host: 'localhost' };
  globalThis.WebSocket = class { constructor(url) { this.url = url; sockets.push(this); } };
  const got = [], ch = {};
  const net = new Net('host', 'rom', { message: (m) => got.push(m.t) });
  net.wire(ch, 1);
  for (const t of ['peer', 'hostgone', 'busy', 'snap', 'in', 'truck']) {
    ch.onmessage({ data: JSON.stringify({ t }) });
    sockets[0].onmessage({ data: JSON.stringify({ t, from: 1 }) });
  }
  expect(got).toEqual(['in', 'in', 'truck', 'truck']);
  expect(net.stopped).toBe(false);
  expect(sockets[0].url).toBe('ws://localhost/ws?role=host&room=rom');
  new Net('client', 'rom', {}, null, 'wss://server.test');
  expect(sockets[1].url).toBe('wss://server.test/ws?role=client&room=rom');
  delete globalThis.location;
});

test('uten k og jn gjelder siste melding, med dem forkastes gamle og stillhet slipper gassen', () => {
  const p = { input: IDLE };
  readInput(p, { th: 1, st: 0 }, 0);
  expect(takeInput(p, 10_000)).toMatchObject({ throttle: 1, jump: false });

  readInput(p, { th: 1, st: 0, k: 5, jn: 2 }, 0);
  readInput(p, { th: 0, st: 0, k: 4, jn: 2 }, 10);
  expect(takeInput(p, 20)).toMatchObject({ throttle: 1, jump: false });
  readInput(p, { th: 1, st: 0, jp: false, k: 7, jn: 3 }, 30);
  expect(takeInput(p, 40).jump).toBe(true);
  expect(takeInput(p, 50).jump).toBe(false);
  expect(takeInput(p, 600)).toBe(IDLE);
  readInput(p, { th: 1, st: 0, k: 1, jn: 0 }, 700); // lastet på nytt
  expect(takeInput(p, 710)).toMatchObject({ throttle: 1, jump: false });
});

test('workeren melder versjonen og kjører på input med og uten k', async () => {
  registerHooks({
    resolve(spec, ctx, next) {
      if (spec === 'cloudflare:workers') return { url: 'data:text/javascript,export class DurableObject {}', shortCircuit: true };
      return next(spec, ctx);
    },
  });
  const { GameRoom } = await import('../server/worker.js');
  const room = new GameRoom(), got = [], handlers = {};
  room.join({ send: (text) => got.push(JSON.parse(text)), addEventListener: (type, fn) => { handlers[type] = fn; } }, 'spiller-nr-1');
  expect(got[0]).toMatchObject({ t: 'hello', v: SIM_VERSION });
  const say = (m) => handlers.message({ data: JSON.stringify(m) });
  say({ t: 'go' });
  for (const extra of [{}, { k: 1, jn: 0 }]) {
    say({ t: 'in', th: 1, st: 0, ...extra });
    room.last = Date.now() - 50;
    room.tick();
    expect(room.game.gas[0]).not.toBeNull();
  }
  room.stopLoop();
});
