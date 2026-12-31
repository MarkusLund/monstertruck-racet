import { test, expect } from '@playwright/test';
import { open, advance } from './helpers.js';

// Lydene i menyene (hendelsen `ui` i src/sound.js): ett trykk skal gi riktig lyd nøyaktig én gang, både med mus og med taster.
const KEY = 'monstertruck.kampanje.v1';
const FJORD = Object.fromEntries([1, 2, 3, 4].map((n) => [`fjord-${n}`, { stars: 3, tries: 1 }]));
// earned er alt figuren har tjent: 560 er nok til én farge, og da er det 260 igjen.
const save = (over = {}) => ({ v: 1, active: 'a', profiles: [{ id: 'a', figure: 'rev', lvl: 0, earned: 560, events: {}, ...over }] });
const profile = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)).profiles[0], KEY);
const press = async (page, key) => { await page.keyboard.press(key); await advance(page, 0.05); };
const tile = (page, id) => page.locator(`#campaign .item[data-id="${id}"]`);
const at = (page) => page.locator('#campaign .at');

async function start(page, { query, saved } = {}) {
  if (saved) await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [KEY, JSON.stringify(saved)]);
  await open(page, query ? { query } : {});
  await advance(page, 0.05);
  await page.evaluate(() => {
    const { sound } = window.__game, event = sound.event.bind(sound);
    window.__cues = [];
    sound.event = (e) => { if (e.type === 'ui') window.__cues.push(e.cue); event(e); };
  });
}
// Lydene siden sist.
const cues = (page) => page.evaluate(() => window.__cues.splice(0));

async function garage(page, tab) {
  await press(page, 'c');
  await page.locator('#campaign [data-do="garage"]').click();
  await page.locator(`#campaign [data-do="tab"][data-id="${tab}"]`).click();
  await cues(page);
}

// Flytter markøren til en ting med piltastene, og sjekker at hvert steg gir én lyd.
async function walk(page, id) {
  for (let i = 0; i < 40 && await at(page).getAttribute('data-id') !== id; i++) {
    const [now, to] = await page.evaluate((id) => {
      const box = (el) => { const r = el?.getBoundingClientRect(); return r && [r.x + r.width / 2, r.y + r.height / 2]; };
      return [box(document.querySelector('#campaign .at')), box(document.querySelector(`#campaign .item[data-id="${id}"]`))];
    }, id);
    const before = await at(page).getAttribute('data-id'), [dx, dy] = [to[0] - now[0], to[1] - now[1]];
    await press(page, Math.abs(dy) > 10 ? (dy > 0 ? 'ArrowDown' : 'ArrowUp') : dx > 0 ? 'ArrowRight' : 'ArrowLeft');
    expect(await cues(page)).toEqual(await at(page).getAttribute('data-id') === before ? [] : ['move']);
  }
  await expect(at(page)).toHaveAttribute('data-id', id);
}

const WAYS = {
  mus: (page, id) => tile(page, id).click(),
  taster: async (page, id) => { await walk(page, id); await press(page, 'Enter'); },
};
for (const [way, choose] of Object.entries(WAYS)) {
  test(`garasjen med ${way}: spørsmål, kjøp, på, i bruk, for dyrt og låst har hver sin lyd, én gang per trykk`, async ({ page }) => {
    await start(page, { saved: save() });
    await garage(page, 'color');
    const heard = async (id) => { await choose(page, id); return cues(page); };
    expect(await heard('rosa')).toEqual(['ask']);
    expect((await profile(page)).owned ?? []).toEqual([]);
    expect(await heard('rosa')).toEqual(['buy']);
    expect((await profile(page)).owned).toEqual(['farge:rosa']);
    expect(await heard('rosa')).toEqual(['tap']); // den er i bruk
    expect(await heard('bla')).toEqual(['wear']); // en han har fra før
    expect(await heard('turkis')).toEqual(['deny']); // 260 poeng er for lite
    await page.locator('#campaign [data-do="tab"][data-id="skin"]').click();
    expect(await cues(page)).toEqual(['tap']);
    expect(await heard('bolger')).toEqual(['deny']); // ikke vunnet
    await press(page, 'Escape');
    expect(await cues(page)).toEqual(['back']);
  });
}

test('knappen «Kjøp» ved trucken kjøper det samme som flisa, én gang, og kjøpet feires til markøren flyttes', async ({ page }) => {
  await start(page, { saved: save() });
  await garage(page, 'color');
  await expect(page.locator('#campaign .deal')).toHaveCount(0);
  await tile(page, 'rosa').click();
  await page.locator('#campaign .deal').click();
  expect(await cues(page)).toEqual(['ask', 'buy']);
  expect((await profile(page)).owned).toEqual(['farge:rosa']);
  await expect(page.locator('#campaign .cheer strong')).toHaveText('Kjøpt!');
  await expect(tile(page, 'rosa')).toHaveClass(/\bfresh\b/);
  await expect(page.locator('#campaign .sum')).toHaveText('260 poeng');
  await tile(page, 'bla').click(); // å ta på noe man har, er ikke et kjøp
  await expect(page.locator('#campaign .cheer, #campaign .fresh, #campaign .deal')).toHaveCount(0);
});

test('med redusert bevegelse står stempelet stille, og myntene og nedtellingen er borte', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page, { saved: save() });
  await garage(page, 'color');
  await tile(page, 'rosa').click();
  await tile(page, 'rosa').click();
  expect(await page.locator('#campaign .sum').textContent()).toContain('260');
  await expect(page.locator('#campaign .cheer strong')).toHaveCSS('opacity', '1');
  await expect(page.locator('#campaign .cheer i').first()).toHaveCSS('opacity', '0');
  expect(await page.evaluate(() => document.querySelector('#campaign').getAnimations({ subtree: true }).length)).toBe(0);
});

test('flisa som venter på det andre trykket er grønn, også mens musa står på den', async ({ page }) => {
  await start(page, { saved: save() });
  await garage(page, 'color');
  await tile(page, 'rosa').click();
  await tile(page, 'rosa').hover();
  await page.waitForTimeout(200); // til overgangen er ferdig
  await expect(tile(page, 'rosa')).toHaveCSS('background-color', 'rgb(31, 143, 69)');
});

test('på kartet sier en låst verden fra, og en åpen åpnes', async ({ page }) => {
  await start(page, { saved: save({ events: FJORD, seen: ['truck:makrellen', 'skin:bolger'] }) });
  await press(page, 'c');
  await cues(page);
  await page.locator('#campaign [data-do="locked"]').first().click();
  expect(await cues(page)).toEqual(['deny']);
  await page.locator('#campaign .world[data-id="fjord"]').click();
  expect(await cues(page)).toEqual(['tap']);
});

test('i oppsettet har truckbyttet sin egen lyd, og de andre valgene ett lite klikk', async ({ page }) => {
  await start(page);
  const truck = page.locator('#menu .slot').first(), name = () => truck.locator('strong').textContent(), first = await name();
  await truck.locator('[data-do="truck"][data-d="1"]').click();
  expect(await cues(page)).toEqual(['truck']);
  expect(await name()).not.toBe(first);
  await press(page, 'q');
  expect(await cues(page)).toEqual(['truck']);
  expect(await name()).toBe(first);
  await press(page, 'ArrowUp');
  expect(await cues(page)).toEqual(['move']);
  await page.locator('[data-to="rules"]').click();
  await page.locator('[data-do="lvl"][data-i="2"]').click();
  expect(await cues(page)).toEqual(['tap', 'tap']);
  await press(page, 'Escape');
  expect(await cues(page)).toEqual(['back']);
});

test('på hovedmenyen høres flytting og valg', async ({ page }) => {
  await start(page, { query: 'hjem' });
  await press(page, 'ArrowDown');
  expect(await cues(page)).toEqual(['move']);
  await press(page, 'ArrowUp');
  await press(page, 'Enter');
  expect(await cues(page)).toEqual(['move', 'tap']);
});

// Spiller én lyd i en frakoblet lydgraf uten musikk. Det er det nærmeste en test kommer å høre den.
const play = (page, cue, fx = 1) => page.evaluate(async ([cue, fx]) => {
  const { Sound } = await import('/src/sound.js');
  const sr = 44100, ctx = new OfflineAudioContext(2, sr * 2, sr), s = new Sound();
  s.ctx = ctx;
  s.levels = { music: 1, fx };
  s.musicOn = false;
  s.build();
  clearInterval(s.music.timer);
  s.music.setEnabled(false);
  ctx.suspend(0.5).then(() => { s.event({ type: 'ui', cue }); ctx.resume(); }); // kompressoren demper det aller første
  const d = (await ctx.startRendering()).getChannelData(0);
  let peak = 0, sum = 0;
  for (const x of d) { peak = Math.max(peak, Math.abs(x)); sum += x * x; }
  return { peak, energy: sum, failed: s.failed };
}, [cue, fx]);

test('hver menylyd høres, klipper ikke og følger effektnivået, og flyttingen er den svakeste', async ({ page }) => {
  await open(page);
  const full = {};
  for (const cue of ['move', 'tap', 'back', 'truck', 'ask', 'deny', 'wear', 'buy']) {
    full[cue] = await play(page, cue);
    const half = await play(page, cue, 0.5), off = await play(page, cue, 0);
    expect(full[cue].failed + half.failed + off.failed, cue).toBe(0);
    expect(full[cue].peak, cue).toBeGreaterThan(0.02);
    expect(full[cue].peak, cue).toBeLessThan(0.7);
    expect(half.peak, cue).toBeLessThan(full[cue].peak * 0.6);
    expect(off.peak, cue).toBe(0);
  }
  const energy = Object.entries(full).sort((a, b) => a[1].energy - b[1].energy).map(([cue]) => cue);
  expect(energy[0]).toBe('move');
  expect(energy.at(-1)).toBe('buy');
});
