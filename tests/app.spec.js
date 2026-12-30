import { test, expect } from '@playwright/test';
import { startRace, state } from './helpers.js';
import { mockApp, openApp } from './app-helpers.js';

test('appen starter alene mot en bot uten delt skjerm og uten JS-feil', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await mockApp(page);
  await openApp(page, 'ai=1');
  await expect(page.locator('#lobby .slot:not(.empty)')).toHaveCount(2);
  await expect(page.locator('#lobby .slot.local .dev')).toHaveText('Styrer på skjermen');
  await expect(page.locator('#join [data-tap="near"]')).toHaveText('Spill sammen');

  await startRace(page);
  expect((await state(page)).trucks).toHaveLength(2);
  await expect(page.locator('#views > *')).toHaveCount(1);
  await expect(page.locator('#touch')).not.toHaveClass(/hidden/);
  expect(await page.evaluate(() => window.__posts.filter((m) => m.c === 'awake').at(-1))).toEqual({ c: 'awake', on: true, race: true });
  expect(errors).toEqual([]);
});
