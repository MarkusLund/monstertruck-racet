import { test, expect } from '@playwright/test';
import { open, advance, state } from './helpers.js';
import { mockApp, openApp } from './app-helpers.js';

// Hovedmenyen (src/home.js). Med ?manual er den av, og ?hjem slår den på.
const SHOTS = process.env.SHOTS;
const shot = (page, name) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null);
const home = (page) => page.locator('#home');
const choose = async (page, id) => { await page.locator(`[data-home="${id}"]`).click(); await advance(page, 0.05); };
const press = async (page, key) => { await page.keyboard.press(key); await advance(page, 0.05); };

async function start(page) {
  await open(page, { query: 'hjem' });
  await advance(page, 0.05);
}

test('Enter to ganger fra hovedmenyen starter et løp, og Esc etterpå går til oppsettet', async ({ page }) => {
  await start(page);
  await expect(home(page)).toBeVisible();
  await expect(page.locator('#menu')).toBeHidden();
  await press(page, 'Enter');
  await expect(home(page)).toBeHidden();
  await expect(page.locator('#menu')).toBeVisible();
  await press(page, 'Enter');
  expect((await state(page)).state).toBe('countdown');
  await expect(home(page)).toBeHidden();
  await press(page, 'Escape');
  await expect(page.locator('#menu')).toBeVisible();
});

test('kampanjen åpnes fra hovedmenyen, og «Hjem» går tilbake dit', async ({ page }) => {
  await start(page);
  await choose(page, 'campaign');
  await expect(page.locator('#campaign')).toBeVisible();
  await expect(home(page)).toBeHidden();
  await page.locator('[data-do="close"]').click();
  await advance(page, 0.05);
  await expect(home(page)).toBeVisible();
});

test('piltastene flytter markøren, og hjelpen og innstillingene lukkes tilbake til hovedmenyen', async ({ page }) => {
  await start(page);
  await press(page, 'ArrowDown');
  await expect(page.locator('[data-home="campaign"]')).toHaveClass(/at/);
  await press(page, 'ArrowUp');
  await press(page, 'ArrowUp'); // går rundt
  await expect(page.locator('[data-home="help"]')).toHaveClass(/at/);
  await press(page, 'Enter');
  await expect(page.locator('#help')).toBeVisible();
  await press(page, 'Escape');
  await expect(page.locator('#help')).toBeHidden();
  await expect(home(page)).toBeVisible();
  await choose(page, 'settings');
  await expect(page.locator('#sound')).toBeVisible();
  await press(page, 'Escape');
  await expect(page.locator('#sound')).toBeHidden();
  await expect(home(page)).toBeVisible();
});

for (const [name, width, height] of [['se', 667, 375], ['iphone', 844, 390], ['iphone-stor', 956, 440], ['ipad', 1180, 820], ['ipad-staaende', 820, 1180], ['mac', 1440, 900]]) {
  test(`alt får plass på ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockApp(page);
    await openApp(page, 'hjem&ai=2');
    await advance(page, 0.05);
    await shot(page, `hjem-${name}`);
    const wrong = await page.evaluate(() => [...document.querySelectorAll('#home button, #home h1')].filter((e) => {
      const r = e.getBoundingClientRect(), small = e.matches('button') && Math.min(r.width, r.height) < 43.5;
      return small || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight || e.scrollWidth > e.clientWidth + 1;
    }).map((e) => e.textContent.trim()));
    expect(wrong).toEqual([]);
    expect(await home(page).evaluate((e) => e.scrollHeight - e.clientHeight)).toBe(0);
  });
}
