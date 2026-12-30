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

test('appen gir Swift en kopi av fremgangen og får den tilbake etter at localStorage er tømt', async ({ page }) => {
  await mockApp(page);
  await openApp(page);
  const platform = (call, text) => page.evaluate(async ([call, text]) => {
    const { createPlatform } = await import('/src/app/platform.js');
    return createPlatform(new URLSearchParams())[call](text);
  }, [call, text]);
  expect(await platform('savedGame')).toBeNull();

  const text = '{"v":1,"profiles":[{"id":"a \\"b\\" </script>\u2028"}]}';
  await platform('saveGame', text);
  expect(await page.evaluate(() => window.__posts.at(-1))).toEqual({ c: 'save', text });

  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.__game);
  expect(await platform('savedGame')).toBe(text);
});

test('to tomler på skjermen zoomer aldri bildet i appen', async ({ page }) => {
  await mockApp(page);
  await openApp(page, 'ai=1');
  const actions = () => page.evaluate(() => ['body', '#menu', '#touch', '#stage'].map((s) => {
    // Knipet eies av hele siden, så det er lov bare hvis ingen av foreldrene sier nei.
    for (let el = document.querySelector(s); el; el = el.parentElement) {
      if (!['auto', 'manipulation'].includes(getComputedStyle(el).touchAction)) return 'låst';
    }
    return s;
  }));
  expect(await actions()).toEqual(['låst', 'låst', 'låst', 'låst']);
  await startRace(page);
  expect(await actions()).toEqual(['låst', 'låst', 'låst', 'låst']);
});
