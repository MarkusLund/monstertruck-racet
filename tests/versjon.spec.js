import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { Game, TRUCK_FIELDS } from '../src/sim/game.js';
import { groundHeight } from '../src/sim/terrain.js';
import { SIM_VERSION, SIM_PRINT } from '../src/sim/version.js';

// Endres banene eller øyeblikksbildet, ser eldre apper noe annet enn serveren. Da må SIM_VERSION økes.
test('avtrykket av banene og øyeblikksbildet hører til SIM_VERSION', () => {
  const game = new Game();
  const hash = createHash('sha256');
  const add = (x) => hash.update(JSON.stringify(x, (_, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v)));
  for (let seed = 7; seed <= 14; seed++) {
    game.start(2, seed);
    add([game.track, game.coins, game.boxes, game.track.pts.map((p) => groundHeight(p.x, p.z))]);
  }
  add([TRUCK_FIELDS, Object.keys(game.snapshot())]);
  const print = `${SIM_VERSION}:${hash.digest('hex').slice(0, 16)}`;
  expect(print, 'banene eller øyeblikksbildet er endret: øk SIM_VERSION og oppdater SIM_PRINT i src/sim/version.js').toBe(SIM_PRINT);
});
