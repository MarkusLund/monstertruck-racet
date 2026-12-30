import { test } from '@playwright/test';
import { mockGamepads, open, startRace, advance, state } from './helpers.js';
test('fem', async ({ page }) => {
  await mockGamepads(page);
  await open(page);
  for (let i = 0; i < 4; i++) await page.evaluate((i) => window.__pads.connect(i, { id: 'Joy-Con (L)' }), i);
  await advance(page, 0.1);
  await startRace(page);
  await page.evaluate(() => window.__game.teleport(4, 100));
  await page.keyboard.down('ArrowUp');
  const out = [];
  for (let k = 0; k < 6; k++) {
    await advance(page, 0.5);
    const t = (await state(page)).trucks[4];
    out.push([t.s.toFixed(0), t.lat.toFixed(1), t.speed.toFixed(1), t.onRoad, t.offTime.toFixed(1), t.rescue].join(','));
  }
  console.log('SEQ', out.join(' | '));
});
