import { test, expect } from '@playwright/test';
import { registerHooks } from 'node:module';

// Enhetstest av GameRoom (server/worker.js) uten Cloudflare: `cloudflare:workers` byttes ut med en minimal
// DurableObject-basisklasse, og WebSocket-ene er falske objekter som samler meldingene de får.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === 'cloudflare:workers') return { url: 'data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }', shortCircuit: true };
    return next(spec, ctx);
  },
});
const { TRUCKS, FREE_TRUCKS } = await import('../src/sim/trucks.js');
const { GameRoom } = await import('../server/worker.js');

function fakeSocket() {
  const ws = { got: [], handlers: {}, send(text) { ws.got.push(JSON.parse(text)); }, addEventListener(type, fn) { ws.handlers[type] = fn; } };
  ws.say = (m) => ws.handlers.message({ data: JSON.stringify(m) });
  ws.last = (t) => ws.got.findLast((m) => m.t === t);
  return ws;
}
const pid = (n) => `spiller-nr-${n}`;
const connect = (room, n) => { const ws = fakeSocket(); room.join(ws, pid(n)); return ws; };
const newRoom = () => new GameRoom({}, {});
const stop = (room) => { room.stopLoop(); clearTimeout(room.emptyTimer); };

test.describe('Cloudflare-lobby (GameRoom)', () => {
  test('lobbyen sender klar-status per spiller', () => {
    const room = newRoom();
    const a = connect(room, 1), b = connect(room, 2);
    expect(b.last('lobby')).toMatchObject({ you: 1, rdy: [0, 0], ai: 1 });
    a.say({ t: 'ready' });
    expect(b.last('lobby').rdy).toEqual([1, 0]);
    expect(room.game.state).toBe('menu');
    a.say({ t: 'ready' }); // veksler tilbake
    expect(a.last('lobby').rdy).toEqual([0, 0]);
    stop(room);
  });

  test('alene: Enter (ready) starter løpet umiddelbart med 1 AI', () => {
    const room = newRoom();
    const a = connect(room, 1);
    a.say({ t: 'ready' });
    expect(room.game.state).toBe('countdown');
    expect(room.game.trucks.length).toBe(2);
    expect(room.slotAi()).toBe(1);
    expect(a.last('assign')).toMatchObject({ slot: 0, ai: 1 });
    stop(room);
  });

  test('to spillere: starter først når begge er klare', () => {
    const room = newRoom();
    const a = connect(room, 1), b = connect(room, 2);
    a.say({ t: 'ready' });
    expect(room.game.state).toBe('menu');
    b.say({ t: 'ready' });
    expect(room.game.state).toBe('countdown');
    expect(room.game.trucks.length).toBe(3); // 2 spillere + 1 AI
    expect(b.last('assign').slot).toBe(1);
    stop(room);
  });

  test('«start nå» tvinger start selv om ikke alle er klare', () => {
    const room = newRoom();
    const a = connect(room, 1), b = connect(room, 2);
    b.say({ t: 'go' });
    expect(room.game.state).toBe('countdown');
    expect(a.last('assign').slot).toBe(0);
    stop(room);
  });

  test('når den som ikke var klar forlater rommet, starter løpet for de klare', () => {
    const room = newRoom();
    const a = connect(room, 1), b = connect(room, 2);
    a.say({ t: 'ready' });
    b.handlers.close();
    expect(room.game.state).toBe('countdown');
    stop(room);
  });

  test('sen innkomling overtar første AI-truck, så botene fortsatt ligger sist', () => {
    const room = newRoom();
    const a = connect(room, 1);
    room.ai = 2;
    a.say({ t: 'ready' });
    expect(room.slots).toEqual([pid(1), '@ai', '@ai']);
    const c = connect(room, 3);
    expect(room.slots).toEqual([pid(1), pid(3), '@ai']);
    expect(room.ais[1]).toBeNull();
    expect(c.last('assign')).toMatchObject({ slot: 1, ai: 1 });
    expect(c.last('lobby').you).toBe(1);
    expect(a.last('assign')).toMatchObject({ slot: 0, ai: 1 });
    stop(room);
  });

  test('uten AI-truck, eller uten pid, blir innkomlingen tilskuer', () => {
    const room = newRoom();
    const a = connect(room, 1);
    room.ai = 0;
    a.say({ t: 'ready' });
    const c = connect(room, 3);
    expect(c.last('lobby').you).toBe(-1);
    expect(c.last('assign')).toBeUndefined();
    const room2 = newRoom();
    connect(room2, 1).say({ t: 'ready' });
    const w = fakeSocket();
    room2.join(w, null);
    expect(w.last('lobby').you).toBe(-1);
    expect(room2.slotAi()).toBe(1);
    stop(room); stop(room2);
  });

  test('oppsettet er felles for rommet, og løpet kjøres på valgt bane med valgt rundetall', () => {
    const room = newRoom();
    const a = connect(room, 1), b = connect(room, 2);
    expect(a.last('lobby').fresh).toBe(true);
    b.say({ t: 'set', set: { biome: 'fjord', seed: 7, laps: 5 } });
    expect(a.last('lobby')).toMatchObject({ set: { biome: 'fjord', seed: 7, laps: 5 }, fresh: false });
    b.say({ t: 'set', set: { biome: '<script>', laps: 1000 } });
    expect(a.last('lobby').set).toMatchObject({ biome: 'fjord', seed: 7, laps: 5 });
    a.say({ t: 'go' });
    expect(room.game.seed).toBe(7);
    expect(room.game.laps).toBe(5);
    expect(room.game.snapshot()).toMatchObject({ lp: 5, mo: [0, 1, 2] });
    stop(room);
  });

  test('to spillere kan ikke få samme truck, og botene tar de som er igjen', () => {
    const room = newRoom();
    const a = connect(room, 1), b = connect(room, 2);
    a.say({ t: 'truck', m: 2 });
    b.say({ t: 'truck', m: 2 }); // opptatt: får en annen
    const { trucks } = b.last('lobby');
    expect(trucks[0]).toBe(2);
    expect(new Set(trucks).size).toBe(3);
    b.say({ t: 'truck', d: 1 }); // hopper over 2
    expect(b.last('lobby').trucks[1]).toBe(3);
    b.say({ t: 'truck', d: 7 });
    b.say({ t: 'truck', m: 'x' });
    expect(b.last('lobby').trucks[1]).toBe(3);
    a.say({ t: 'go' });
    expect(room.game.trucks.map((t) => t.model).slice(0, 2)).toEqual([2, 3]);
    stop(room);
  });

  test('blaing i lobbyen holder seg til de ti frie, begge veier', () => {
    const room = newRoom();
    const a = connect(room, 1), mine = () => a.last('lobby').trucks[0];
    for (const d of [1, -1]) {
      const seen = new Set();
      for (let k = 0; k < FREE_TRUCKS + 3; k++) {
        a.say({ t: 'truck', d });
        seen.add(mine());
        for (const m of a.last('lobby').trucks) expect(m).toBeLessThan(FREE_TRUCKS);
      }
      expect(seen.size).toBe(FREE_TRUCKS);
    }
    stop(room);
  });

  test('den som ønsker seg Makrellen, får den, og den følger med inn i løpet', () => {
    const makrellen = TRUCKS.findIndex((t) => t.id === 'makrellen');
    const room = newRoom();
    const a = connect(room, 1), b = connect(room, 2);
    room.ai = 3;
    b.say({ t: 'truck', m: makrellen });
    a.say({ t: 'truck', m: makrellen }); // spilleren som står først, får den
    let { trucks } = b.last('lobby');
    expect(trucks[0]).toBe(makrellen);
    expect(trucks).toHaveLength(5);
    expect(new Set(trucks).size).toBe(5);
    for (const m of trucks.slice(1)) expect(m).toBeLessThan(FREE_TRUCKS);
    a.say({ t: 'truck', d: 1 }); // blar videre til den første frie, så er den ledig for nummer to
    ({ trucks } = b.last('lobby'));
    expect(trucks[0]).toBe(0);
    expect(trucks[1]).toBe(makrellen);
    a.say({ t: 'go' });
    expect(room.game.trucks.map((t) => t.model)).toEqual(trucks);
    expect(room.game.snapshot().mo).toEqual(trucks);
    stop(room);
  });

  test('etter målgang kan spillerne gå tilbake til oppsettet, men ingen kan avbryte et løp', () => {
    const room = newRoom();
    const a = connect(room, 1);
    a.say({ t: 'ready' });
    a.say({ t: 'menu' });
    expect(room.game.state).toBe('countdown');
    room.game.state = 'finished';
    a.say({ t: 'menu' });
    expect(room.game.state).toBe('menu');
    expect(a.last('lobby')).toMatchObject({ you: 0, state: 'menu' });
    stop(room);
  });
});
