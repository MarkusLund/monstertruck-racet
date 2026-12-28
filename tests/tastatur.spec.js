import { test, expect } from '@playwright/test';
import { keyboardLayout } from '../src/input.js';
import { open, mockGamepads, startRace, advance, state } from './helpers.js';

const DRIVE = ['accel', 'back', 'left', 'right', 'jump', 'truck'];
const codes = (keys) => DRIVE.flatMap((a) => keys[a]);
const dev = (page, k) => page.locator(`#lobby .slot[data-key="${k}"] .dev`);
const press = async (page, key) => { await page.keyboard.press(key); await advance(page, 0.05); };
// Holder en tast inne og gir tilbake truckene etterpå.
const hold = async (page, key, s) => { await page.keyboard.down(key); await advance(page, s); const t = (await state(page)).trucks; await page.keyboard.up(key); return t; };

test('to på samme tastatur deler aldri en tast, og ingen bruker ⌘ eller ⌥', () => {
  for (const pads of [[], [0], [0, 1], [1]]) {
    const l = keyboardLayout([0, 1], (k) => pads.includes(k)), all = [...codes(l[0]), ...codes(l[1])];
    expect(new Set(all).size, `kontroller på ${pads}`).toBe(all.length);
    expect(all.filter((c) => /Meta|Alt|Control/.test(c))).toEqual([]);
  }
  expect(Object.keys(keyboardLayout([1, 2], () => false))).toEqual(['1']);
  expect(keyboardLayout([2, 3], () => true)).toEqual({});
});

test('alene på tastaturet kjører man med piltastene og hopper med mellomrom, og WASD virker også', async ({ page }) => {
  await open(page);
  await expect(dev(page, 'l0')).toHaveText('WASD + mellomrom');
  await expect(dev(page, 'l1')).toHaveText('Piltaster + høyre ⇧');
  await press(page, 'KeyP');
  await expect(dev(page, 'l0')).toHaveText('Piltaster + mellomrom');
  await expect(page.locator('#out .outseat')).toHaveText('Den andre på tastaturet er ute. Bli med P');
  await startRace(page);
  const [a] = (await state(page)).trucks;
  await page.keyboard.down('ArrowUp');
  const [b] = await hold(page, 'ArrowRight', 0.8);
  expect(b.speed).toBeGreaterThan(5);
  expect(b.theta).toBeGreaterThan(a.theta + 0.4);
  const [c] = await hold(page, 'KeyA', 1.2);
  expect(c.theta).toBeLessThan(b.theta - 0.4);
  await page.keyboard.up('ArrowUp');
  expect((await hold(page, 'Space', 0.1))[0].air).toBe(true);
});

test('to på tastaturet hopper hver for seg', async ({ page }) => {
  await open(page);
  await startRace(page);
  expect((await hold(page, 'ShiftRight', 0.1)).map((t) => t.air)).toEqual([false, true]);
  await advance(page, 2);
  expect((await hold(page, 'Space', 0.1)).map((t) => t.air)).toEqual([true, false]);
});

test('kjører spiller 1 med kontroller, har spiller 2 piltastene og mellomrom', async ({ page }) => {
  await mockGamepads(page);
  await open(page);
  await page.evaluate(() => window.__pads.connect(0));
  await advance(page, 0.05);
  await expect(dev(page, 'l0')).toHaveText('DualSense eller WASD');
  await expect(dev(page, 'l1')).toHaveText('Piltaster + mellomrom');
  await startRace(page);
  expect((await hold(page, 'Space', 0.1)).map((t) => t.air)).toEqual([false, true]);
});

test('mellomrom starter ikke et nytt løp etter målgang, men Enter gjør det', async ({ page }) => {
  await open(page);
  await startRace(page);
  await page.evaluate(() => { const { game } = window.__game; window.__game.teleport(0, game.track.length - 3, 0, game.laps - 1); });
  await page.keyboard.down('w');
  for (let i = 0; i < 12 && (await state(page)).state === 'racing'; i++) await advance(page, 0.5);
  await page.keyboard.up('w');
  await advance(page, 1.5);
  expect((await state(page)).state).toBe('finished');
  await press(page, 'Space');
  expect((await state(page)).state).toBe('finished');
  await press(page, 'Enter');
  expect((await state(page)).state).toBe('countdown');
});
