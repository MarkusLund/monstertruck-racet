import { test, expect } from '@playwright/test';
import { open, advance, state } from './helpers.js';

// Menyvalg kan også klikkes med musepila.
test.describe('Meny med mus', () => {
  test('klikk endrer AI-antall og nivå', async ({ page }) => {
    await open(page, { query: 'ai=0' });
    await page.click('[data-to="rules"]');
    await page.click('[data-do="ai"][data-i="1"]');
    await page.click('[data-do="lvl"][data-i="2"]');
    await advance(page, 0.05);
    await expect(page.locator('[data-row="ai"] .on')).toHaveText('1');
    expect((await state(page)).net.lvl).toBe(2);
  });

  test('etter et klikk starter Enter løpet i stedet for å trykke på knappen igjen', async ({ page }) => {
    await open(page);
    await page.click('[data-to="track"]');
    await page.click('[data-do="track"][data-i="1"]'); // velger banen og går tilbake til løpet
    await page.keyboard.press('Enter');
    await advance(page, 0.05);
    const s = await state(page);
    expect(s.state).toBe('countdown');
    expect(s.net.seed).toBe(await page.evaluate(() => window.__game.host.setup.seed));
  });
});
