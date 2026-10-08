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

  await page.evaluate(() => window.__game.teleport(4, 100)); // alene på banen, så de andre ikke dyttes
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
