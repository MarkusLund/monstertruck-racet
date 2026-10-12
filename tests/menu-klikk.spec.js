import { test, expect } from '@playwright/test';
import { open, advance, state } from './helpers.js';

// Menyvalg kan også klikkes med musepila.
test.describe('Meny med mus', () => {
  test('klikk endrer AI-antall og nivå', async ({ page }) => {
    await open(page, { query: 'ai=0' });
    await page.click('#ai-count');
    await advance(page, 0.05);
    await expect(page.locator('#ai-count')).toHaveText('AI-motstandere: 1');
    await page.click('#ai-level');
    await advance(page, 0.05);
    expect((await state(page)).net.lvl).toBe(2);
  });
});
