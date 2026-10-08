import { test, expect } from '@playwright/test';
import { open, mockGamepads, advance, state } from './helpers.js';

// Lobbyen på startskjermen: klikk tar spillere ut og med, og legger til eller fjerner boter.
const players = (page) => page.locator('#lobby [data-act="seat"]:not(.off)');
const out = (page) => page.locator('#lobby .slot.off');
const bots = (page) => page.locator('#lobby [data-act="unbot"]');

test('klikk tar spillere ut og med, og legger til og fjerner boter', async ({ page }) => {
  await open(page, { query: 'ai=1' });
  await expect(players(page)).toHaveCount(2);
  await expect(bots(page)).toHaveCount(1);

  // Ta ut spiller 2: den havner i raden «Ute», og plassen blir ledig (ikke fylt av en ny bot).
  await page.locator('#lobby [data-act="seat"][data-key="l1"]').click();
  await expect(out(page)).toHaveCount(1);
  await expect(players(page)).toHaveCount(1);
  await expect(bots(page)).toHaveCount(1);

  // Ta spilleren med igjen.
  await out(page).click();
  await expect(out(page)).toHaveCount(0);
  await expect(players(page)).toHaveCount(2);

  // Klikk på en bot fjerner den, og klikk på en ledig plass legger til en.
  await bots(page).first().click();
  await expect(bots(page)).toHaveCount(0);
  await expect(page.locator('#ai-count')).toHaveText('AI-motstandere: 0');
  await page.locator('#lobby [data-act="bot"]').first().click();
  await page.locator('#lobby [data-act="bot"]').first().click();
  await expect(bots(page)).toHaveCount(2);
  await expect(page.locator('#ai-count')).toHaveText('AI-motstandere: 2');

  await page.keyboard.press('Enter');
  await advance(page, 0.05);
  expect((await state(page)).trucks.length).toBe(4);
});

test('med fire kontrollere kan tastaturspilleren tas ut, og løpet får fire trucks', async ({ page }, testInfo) => {
  await mockGamepads(page);
  await open(page, { query: 'ai=1' });
  for (let i = 0; i < 4; i++) await page.evaluate((i) => window.__pads.connect(i), i);
  await advance(page, 0.1);
  // Fem spillere og ingen plass til boten: AI-valget følger det som faktisk er med.
  await expect(players(page)).toHaveCount(5);
  await expect(page.locator('#ai-count')).toHaveText('AI-motstandere: 0');

  // P tar ut tastaturet (spiller 5). Plassen står ledig og fylles ikke av en bot igjen.
  await page.keyboard.press('KeyP');
  await advance(page, 0.1);
  await expect(players(page)).toHaveCount(4);
  await expect(out(page)).toHaveCount(1);
  await expect(bots(page)).toHaveCount(0);
  await expect(page.locator('#ctl-kb')).toHaveClass(/off/);
  await page.screenshot({ path: testInfo.outputPath('lobby.png') });

  await page.keyboard.press('Enter');
  await advance(page, 0.05);
  expect((await state(page)).trucks.length).toBe(4);

  // Tilbake i menyen er valget det samme: fortsatt fire.
  await page.keyboard.press('Escape');
  await advance(page, 0.1);
  await expect(players(page)).toHaveCount(4);
  await page.keyboard.press('Enter');
  await advance(page, 0.05);
  expect((await state(page)).trucks.length).toBe(4);
});

test('en spiller midt i rekka kan tas ut med klikk', async ({ page }) => {
  await mockGamepads(page);
  await open(page);
  for (let i = 0; i < 4; i++) await page.evaluate((i) => window.__pads.connect(i), i);
  await advance(page, 0.1);
  await page.locator('#lobby [data-act="seat"][data-key="l0"]').click();
  await expect(players(page)).toHaveCount(4);
  // Tastaturet er fortsatt spiller 5 selv om kontroller 1 er tatt ut.
  await expect(page.locator('#lobby [data-key="l4"]:not(.off)')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await advance(page, 0.05);
  expect((await state(page)).trucks.length).toBe(4);
});
