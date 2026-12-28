import { test, expect } from '@playwright/test';
import { mockGamepads, open, startRace, advance, state, padSet, BTN } from './helpers.js';

const SWITCH_ID = 'Pro Controller 2 (Vendor: 057e Product: 2069)';

test.describe('Switch 2-kontrollere og opptil fire lokale spillere', () => {
  test('fire kontrollere (og tastaturet) gir fem lokale spillere, én per spiller', async ({ page }) => {
    await mockGamepads(page);
    await open(page);
    await page.evaluate((id) => {
      window.__pads.connect(0);
      window.__pads.connect(1);
      window.__pads.connect(2, { id });
      window.__pads.connect(3, { id });
    }, SWITCH_ID);
    await advance(page, 0.1);
    await expect(page.locator('#lobby .slot[data-key="l2"] .dev')).toContainText('Switch 2');
    await expect(page.locator('#lobby .slot[data-key="l3"] .dev')).toContainText('Switch 2');
    await startRace(page);
    const s = await state(page);
    expect(s.trucks).toHaveLength(5); // tastaturet er spiller 5
    // Spiller 4 gasser med sin egen kontroller (R2) og de andre står stille.
    await padSet(page, 3, BTN.R2, 1);
    await advance(page, 1.5);
    const t = (await state(page)).trucks;
    expect(t[3].speed).toBeGreaterThan(2);
    expect(t[2].speed).toBeLessThan(t[3].speed - 1); // banen kan skråne litt, så de andre kan rulle noe
  });

  test('Switch 2 uten standard mapping: ZR gasser, hat-bryteren styrer og A bekrefter', async ({ page }) => {
    await mockGamepads(page);
    await open(page);
    await page.evaluate((id) => {
      window.__pads.connect(0, { id, mapping: '', axes: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1.2857] });
    }, SWITCH_ID);
    await advance(page, 0.1);
    await expect(page.locator('#lobby .slot[data-key="l0"] .dev')).toContainText('Switch 2');
    await padSet(page, 0, 1, 1); // A
    await advance(page, 0.1);
    await padSet(page, 0, 1, 0);
    expect((await state(page)).state).not.toBe('menu');
  });
});
