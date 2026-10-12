import { test, expect } from '@playwright/test';
import { open, mockGamepads, startRace, advance, state } from './helpers.js';

test('fire kontrollere gir fem spillere der tastaturet er spiller 5', async ({ page }, testInfo) => {
  await mockGamepads(page);
  await open(page);
  for (let i = 0; i < 4; i++) await page.evaluate((i) => window.__pads.connect(i, { id: 'Joy-Con (L)' }), i);
  await advance(page, 0.1);
  await expect(page.locator('#ctl-kb')).toBeVisible();
  await startRace(page);
  const s0 = await state(page);
  expect(s0.trucks.length).toBe(5);
  await expect(page.locator('.vp')).toHaveCount(5);
  await advance(page, 0.5);
  await expect(page.locator('#hud')).toBeHidden(); // tid og «Bli med» ligger i den sjette ruta
  await expect(page.locator('#racecenter')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('fem.png') });

  // Alene på en rett strekning (uten sving, bro eller rampe de neste 250 m), så de andre ikke dyttes og trucken ikke kjører av veien uten å styre.
  await page.evaluate(() => {
    const { track } = window.__game.game;
    const n = track.count, step = Math.round(250 / 2);
    let best = 0, bestTurn = Infinity;
    for (let i = 20; i < n - step - 20; i++) {
      if (track.bridge && i * 2 > track.bridge.s0 - 40 && i * 2 < track.bridge.s1 + 40) continue;
      const a = track.pts[i], b = track.pts[i + step];
      const turn = Math.abs(Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz));
      let maxTurn = turn;
      for (let k = i; k < i + step; k += 5) {
        const p = track.pts[k], q = track.pts[k + 5];
        maxTurn = Math.max(maxTurn, Math.abs(Math.atan2(p.tx * q.tz - p.tz * q.tx, p.tx * q.tx + p.tz * q.tz)) * 20);
      }
      if (maxTurn < bestTurn) { bestTurn = maxTurn; best = i; }
    }
    window.__game.teleport(4, best * 2);
  });
  // Piltaster og mellomrom styrer bare spiller 5; spiller 1 og 2 ignorerer tastaturet.
  await page.keyboard.down('ArrowUp');
  await advance(page, 1.5);
  const s1 = await state(page);
  expect(s1.trucks[4].speed).toBeGreaterThan(3);
  for (let i = 0; i < 4; i++) expect(s1.trucks[i].speed).toBeLessThan(1.5);
  await page.keyboard.up('ArrowUp');

  // S og A (hopp) virker også for spiller 5.
  await page.keyboard.down('KeyS');
  await advance(page, 1);
  await page.keyboard.up('KeyS');
  expect((await state(page)).trucks[4].speed).toBeGreaterThan(s1.trucks[4].speed - 1);
});

test('uten fire kontrollere er tastaturet fortsatt spiller 1 og 2', async ({ page }) => {
  await mockGamepads(page);
  await open(page);
  await page.evaluate(() => window.__pads.connect(0));
  await startRace(page);
  expect((await state(page)).trucks.length).toBe(2);
  await expect(page.locator('#hud')).toBeVisible(); // to ruter: toppfeltet blir stående
  await expect(page.locator('#ctl-kb')).toBeHidden();
});
