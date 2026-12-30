import { test, expect } from '@playwright/test';
import { open, mockGamepads, advance, state, padSet, BTN } from './helpers.js';
import { mockApp, openApp } from './app-helpers.js';
import { BOSSES, CHAPTERS } from '../src/sim/campaign.js';
import { TRUCKS } from '../src/sim/trucks.js';

// Kampanjen koblet sammen med verten: fra oppsettet, gjennom løpene og tilbake. Reglene testes i kampanje-regler.spec.js og
// skjermene i kampanje-skjerm.spec.js. Med SHOTS=mappe tas det bilder.
const SHOTS = process.env.SHOTS;
const KEY = 'monstertruck.kampanje.v1', SETUP = 'monstertruck.setup.v1', RECORDS = 'monstertruck.records.v1';
const CIRCLE = 1, SQUARE = 2;
const MAKRELL = TRUCKS.findIndex((t) => t.id === 'makrellen');

async function shot(page, name) {
  if (!SHOTS) return;
  await page.waitForTimeout(1500); // til introen, stjernene og poengene står stille
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}
const title = (page) => page.locator('#campaign h1');
const at = (page) => page.locator('#campaign .at');
const stored = (page, key) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), key);
const events = async (page) => (await stored(page, KEY))?.profiles[0].events ?? {};
const starsOn = (page) => page.locator('#campaign .big .got').count();
const press = async (page, key) => { await page.keyboard.press(key); await advance(page, 0.05); };
const tapPad = async (page, btn) => { await padSet(page, 0, btn, 1); await advance(page, 0.05); await padSet(page, 0, btn, 0); await advance(page, 0.05); };
// En lagring med én eller flere figurer. Reven er den første, og `raced` er løpene som er kjørt og stjernene i dem.
const raced = (...stars) => Object.fromEntries(stars.map((n, i) => [`fjord-${i + 1}`, { stars: n, tries: 1 }]));
const figure = (over = {}) => ({ id: 'a', figure: 'rev', lvl: 0, earned: 100, events: {}, ...over });
const saveOf = (...profiles) => ({ v: 1, active: profiles[0].id, profiles });
const REV = saveOf(figure());
const unlocked = () => saveOf(figure({ events: raced(1, 1, 1) })); // alle løpene er åpne
const store = (page, key, value) => page.addInitScript(([key, value]) => { if (!sessionStorage.getItem(`satt.${key}`)) { sessionStorage.setItem(`satt.${key}`, '1'); localStorage.setItem(key, value); } }, [key, typeof value === 'string' ? value : JSON.stringify(value)]);

// Nedtellingen og litt av løpet.
async function toRacing(page) {
  await advance(page, 3.3);
  expect((await state(page)).state).toBe('racing');
}

// Kjører resten av løpet på ekte med kontroller 1: R2 er inne, og stikka følger midten av veien.
const drive = (page) => page.evaluate(() => {
  const g = window.__game, { game } = g, { track, trucks: [t] } = game, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  window.__pads.set(0, 7, 1);
  for (let n = 0; n < 60 * 240 && game.state === 'racing'; n++) {
    const p = track.pts[(t.nearest.index + 9) % track.count];
    window.__pads.axis(0, 0, Math.max(-1, Math.min(1, wrap(Math.atan2(p.z - t.z, p.x - t.x) - t.theta) * 2.2)));
    g.simulate(1 / 60);
  }
  window.__pads.axis(0, 0, 0);
  const s = g.state();
  if (s.state !== 'finished') throw new Error('kom ikke i mål');
  return s;
});

// Kjører truck `winner` over streken med de andre litt bak, og til resultatet kan trykkes på (wait).
async function finish(page, { winner = 0, coins = 0, wait = 1.7 } = {}) {
  await page.evaluate(([winner, coins]) => {
    const g = window.__game, { game } = g;
    game.trucks[0].score = coins;
    game.trucks.forEach((t, i) => g.teleport(i, game.track.length - (i === winner ? 4 : 30 + i * 8), 0, game.laps - 1));
    for (let n = 0; n < 80 && game.state === 'racing'; n++) {
      const t = game.trucks[winner];
      t.vx = Math.cos(t.theta) * 20; t.vz = Math.sin(t.theta) * 20;
      g.simulate(1 / 20);
    }
  }, [winner, coins]);
  const s = await state(page);
  expect(s).toMatchObject({ state: 'finished', winner });
  await advance(page, wait);
}

// Åpner et løp fra oppsettet og starter det. Er flere verdener åpne, begynner kampanjen på kartet.
async function openEvent(page, id) {
  await press(page, 'c');
  const [world] = id.split('-');
  if (await title(page).textContent() === 'Kartet') await page.locator(`#campaign .world[data-id="${world}"]`).click();
  await page.locator(`#campaign .card[data-id="${id}"]`).click();
}
async function startEvent(page, id) {
  await openEvent(page, id);
  await press(page, 'Enter');
  await expect(page.locator('#campaign')).toBeHidden();
}

const watch = (page) => { page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message)); return page; };
test.beforeEach(({ page }) => { watch(page); });
test.afterEach(({ page }) => { expect(page.errors, 'ingen JavaScript-feil').toEqual([]); });

test('hele kapitlet med tastatur, fra oppsettet til bossen er slått og tilbake', async ({ page }) => {
  await store(page, SETUP, { setup: { biome: 'by', seed: 14, deal: 3, laps: 3 }, ai: 2, lvl: 2, trucks: { l0: 7 }, alone: false });
  await open(page, { query: 'ai=2' });
  const setupBefore = await page.evaluate((k) => localStorage.getItem(k), SETUP);
  await press(page, 'c');
  await expect(title(page)).toHaveText('Hvem er du?');
  await page.locator('#campaign [data-id="ugle"]').click();
  await expect(title(page)).toHaveText('Fjorden');
  await expect(page.locator('#menu')).toBeHidden();
  await expect(page.locator('#campaign .card.locked')).toHaveCount(3);

  // Banen bak følger det anbefalte løpet.
  await page.waitForFunction(() => window.__game.game.seed === 407);
  await press(page, 'Enter');
  await expect(title(page)).toHaveText('Geitostrundkjøringa');
  await expect(page.locator('#campaign .truck strong')).toHaveText('Sirene'); // den fra oppsettet

  // Mellomrom starter også. Under løpet er det én rute, og introen viser målet.
  await press(page, 'Space');
  await expect(page.locator('#campaign')).toBeHidden();
  await expect(page.locator('#intro-name')).toHaveText('Geitostrundkjøringa');
  await expect(page.locator('#intro-hint')).toHaveText('2 runder · Bli nummer 2 for to stjerner, nummer 1 for tre');
  await expect(page.locator('.vp')).toHaveCount(1);
  let s = await state(page);
  expect(s.trucks).toHaveLength(4);
  expect(s.net).toMatchObject({ seed: 407, aiSlots: 3 });
  const models = await page.evaluate(() => window.__game.game.trucks.map((t) => t.model));
  expect(models[0]).toBe(7);
  expect(new Set(models).size).toBe(4);

  // Alle tastene for én spiller gjelder.
  await toRacing(page);
  for (const [gas, right] of [['w', 'd'], ['ArrowUp', 'ArrowRight']]) {
    await page.keyboard.down(gas); await page.keyboard.down(right);
    await advance(page, 0.3);
    s = await state(page);
    expect(s.trucks[0].steerIn, gas).toBeGreaterThan(0);
    await page.keyboard.up(gas); await page.keyboard.up(right);
  }

  // I mål som nummer to: lagret med en gang, uten den vanlige resultatskjermen, og så kampanjens.
  await finish(page, { winner: 1, coins: 12, wait: 0 });
  expect(await events(page)).toMatchObject({ 'fjord-1': { stars: 2, tries: 1 } });
  await advance(page, 1);
  await expect(page.locator('#results')).toBeHidden();
  await expect(page.locator('#campaign')).toBeHidden();
  await advance(page, 0.7);
  await expect(title(page)).toHaveText('To stjerner!');
  await expect(page.locator('#results')).toBeHidden();
  expect(await starsOn(page)).toBe(2);
  await expect(page.locator('#campaign .total')).toHaveText('Du har 92 poeng');
  expect((await events(page))['fjord-1'].tries).toBe(1); // én gang
  await shot(page, 'resultat-1440x900');

  // «Prøv igjen» starter med en gang.
  await page.locator('#campaign [data-do="retry"]').click();
  expect((await state(page)).state).toBe('countdown');
  await toRacing(page);
  await finish(page);
  await expect(title(page)).toHaveText('Tre stjerner!');
  expect((await events(page))['fjord-1']).toMatchObject({ stars: 3, tries: 2, best: expect.any(Number) });

  // «Neste løp» er myntjakt: alene på banen.
  await press(page, 'Enter');
  await expect(title(page)).toHaveText('Fjordsløyfa');
  await expect.poll(async () => (await state(page)).net.seed).toBe(55);
  await press(page, 'Enter');
  await expect(page.locator('#intro-hint')).toHaveText('2 runder · Ta 15 mynter for to stjerner, 30 mynter for tre');
  await advance(page, 1);
  await shot(page, 'intro-mynter-1440x900');
  expect((await state(page)).trucks).toHaveLength(1);
  await toRacing(page);
  await finish(page, { coins: 31 });
  await expect(title(page)).toHaveText('Tre stjerner!');
  await expect(page.locator('#campaign .softer')).toHaveCount(0);

  // Løp 3: bossens truck er med som bot, uten evnen.
  await press(page, 'Enter');
  await press(page, 'Enter');
  expect(await page.evaluate(() => window.__game.game.trucks[1].model)).toBe(MAKRELL);
  expect(await page.evaluate(() => window.__game.host.boss)).toBe(null);
  await toRacing(page);
  await finish(page, { winner: 3 });

  // «Alle løpene» og bossen derfra.
  await page.locator('#campaign [data-do="chapter"]').click();
  await expect(page.locator('#campaign .card.locked')).toHaveCount(0);
  await expect(page.locator('#campaign .card.next')).toContainText('Kaptein Makrell');
  await press(page, 'Enter');
  await expect(title(page)).toHaveText('Kaptein Makrell');
  await press(page, 'Enter');
  await expect(page.locator('#intro-name')).toHaveText('Kaptein Makrell');
  await expect(page.locator('#intro-hint')).toHaveText('2 runder · Kjør ved siden av ham, ikke rett bak.');
  expect((await state(page)).trucks).toHaveLength(2);
  await toRacing(page);
  await finish(page);
  await expect(title(page)).toHaveText('Du slo Kaptein Makrell!');
  await shot(page, 'resultat-boss-1440x900');

  // Premiene: trucken og kapittelmønsteret, og så banneret.
  await expect(at(page)).toHaveText(/^Se premien!/);
  await press(page, 'Enter');
  await expect(title(page)).toHaveText('Du vant en ny truck!');
  await press(page, 'Enter');
  await expect(title(page)).toHaveText('Du vant et nytt mønster!');
  await press(page, 'Enter');
  await expect(page.locator('#campaign .cleared')).toContainText('Du har klart Fjorden!');
  await expect(page.locator('#campaign .sum')).toContainText('11/12');

  await expect(at(page)).toHaveText(/^Neste verdenHøstskogen/);

  // Ut igjen, over kartet: oppsettet, valgene og rekordene er som før.
  await press(page, 'Escape');
  await expect(title(page)).toHaveText('Kartet');
  await press(page, 'Escape');
  await expect(page.locator('#campaign')).toBeHidden();
  await expect(page.locator('#menu')).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), SETUP)).toBe(setupBefore);
  expect(await stored(page, RECORDS)).toBe(null);
  expect(await page.evaluate(() => { const { ai, lvl, setup, off } = window.__game.host; return { ai, lvl, setup, off: [...off] }; }))
    .toEqual({ ai: 2, lvl: 2, setup: { biome: 'by', seed: 14, deal: 3, laps: 3 }, off: [] });

  // Et vanlig løp etterpå er som før: to spillere og to boter, en rute til hver og en rekord.
  await press(page, 'Enter');
  s = await state(page);
  expect(s.net).toMatchObject({ seed: 14, aiSlots: 2, slots: 4 });
  await expect(page.locator('.vp')).toHaveCount(4);
  await expect(page.locator('#intro-hint')).toHaveText('3 runder · Rakettstart: trykk gassen rett før GO, og hold');
  await toRacing(page);
  await finish(page);
  await expect(page.locator('#results')).toBeVisible();
  await expect(page.locator('#winner-text')).toHaveText('Spiller 1 vant!');
  await expect(page.locator('#result-scores .who').nth(1)).toHaveText(/^(Spiller 2|Bot [12])$/);
  expect(await stored(page, RECORDS)).toMatchObject({ seeds: { s14: expect.any(Number) } });
  await press(page, 'Enter');
  expect((await state(page)).state).toBe('countdown');
  expect((await state(page)).net).toMatchObject({ seed: 14, slots: 4 });

  // Stjernene er der etter en ny innlasting.
  await page.reload();
  await page.waitForFunction(() => !!window.__game);
  await press(page, 'c');
  await expect(page.locator('#campaign .sum')).toContainText('11/96');
  await page.locator('#campaign .world[data-id="fjord"]').click();
  await expect(page.locator('#campaign .sum')).toContainText('11/12');
  await expect(page.locator('[data-id="fjord-1"] .star.on')).toHaveCount(3);
});

test('fra tom lagring, gjennom Fjorden og inn i det første løpet i Høstskogen med bare ✕ i menyene', async ({ page }) => {
  await mockGamepads(page);
  await open(page);
  const hint = page.locator('#menu [data-do="campaign"] .pad');
  await advance(page, 0.05);
  await expect(hint).toBeHidden();
  await page.evaluate(() => window.__pads.connect(0));
  await advance(page, 0.05);
  await expect(hint).toBeVisible();
  await tapPad(page, BTN.R2);
  await expect(title(page)).toHaveText('Hvem er du?');
  await tapPad(page, BTN.CROSS);
  await expect(title(page)).toHaveText('Fjorden');
  for (let n = 1; n <= 4; n++) {
    if (n === 1) await tapPad(page, BTN.CROSS);
    await tapPad(page, BTN.CROSS); // START
    await expect(page.locator('#campaign')).toBeHidden();
    await padSet(page, 0, BTN.R2, 1);
    await toRacing(page);
    expect((await state(page)).trucks[0].speed, 'R2 gir gass').toBeGreaterThan(0);

    // Det første løpet kjøres på ekte.
    if (n === 1) {
      const { trucks: [me] } = await drive(page);
      await padSet(page, 0, BTN.R2, 0);
      await advance(page, 1.7);
      await expect(title(page)).toHaveText(['Tre stjerner!', 'To stjerner!', 'I mål!'][Math.min(me.place, 3) - 1]);
      expect((await events(page))['fjord-1']).toMatchObject({ tries: 1, stars: Math.max(1, 4 - me.place) });
      await tapPad(page, BTN.CROSS);
      continue;
    }

    // Knapper som holdes eller trykkes i målgangen trykker ikke på resultatet.
    await padSet(page, 0, BTN.CROSS, 1);
    await finish(page, { coins: 30, wait: 1.15 });
    await padSet(page, 0, BTN.CROSS, 0);
    for (let k = 0; k < 5; k++) { await tapPad(page, k % 2 ? SQUARE : BTN.CROSS); }
    await padSet(page, 0, BTN.R2, 0);
    await expect(title(page), `løp ${n}`).toHaveText(n < 4 ? 'Tre stjerner!' : 'Du slo Kaptein Makrell!');
    await advance(page, 0.5);
    await tapPad(page, BTN.CROSS);
  }
  await expect(title(page)).toHaveText('Du vant en ny truck!');
  await tapPad(page, BTN.CROSS);
  await expect(title(page)).toHaveText('Du vant et nytt mønster!');
  await tapPad(page, BTN.CROSS);
  await expect(page.locator('#campaign .cleared')).toContainText('Du har klart Fjorden!Høstskogen er åpen nå');
  await expect(at(page)).toHaveText(/^Neste verdenHøstskogen/);
  await tapPad(page, BTN.CROSS);
  await expect(title(page)).toHaveText('Høstskogen');
  await expect(page.locator('#campaign .card.locked')).toHaveCount(3);
  await expect.poll(async () => (await state(page)).net.seed, 'banen bak følger verdenen').toBe(4);
  await tapPad(page, BTN.CROSS);
  await expect(title(page)).toHaveText('Gresskarrundkjøringa');
  await tapPad(page, BTN.CROSS);
  await expect(page.locator('#campaign')).toBeHidden();
  expect((await state(page))).toMatchObject({ state: 'countdown', net: { seed: 4, aiSlots: 3 } });
  await toRacing(page);

  // ○ går ett steg om gangen helt hjem: løpskortet, kapitlet, kartet og oppsettet.
  await press(page, 'Escape');
  for (const name of ['Gresskarrundkjøringa', 'Høstskogen', 'Kartet']) {
    await expect(title(page)).toHaveText(name);
    await tapPad(page, CIRCLE);
  }
  await expect(page.locator('#menu')).toBeVisible();
  await expect(page.locator('#menu .slot').first()).toContainText('Spiller 1'); // ○ tok ikke spilleren ut
  expect(await page.evaluate(() => window.__game.host.off.size)).toBe(0);
});

test('med to kontrollere styrer begge, og den som kjører får vibrasjon uansett hvilken hen holder', async ({ page }) => {
  await mockGamepads(page);
  await store(page, KEY, REV);
  await open(page);
  await page.evaluate(() => { window.__pads.connect(0); window.__pads.connect(1); });
  await advance(page, 0.05);
  for (const pad of [0, 1]) {
    await startEvent(page, 'fjord-1');
    await toRacing(page);
    await padSet(page, pad, BTN.R2, 1);
    await advance(page, 1);
    expect((await state(page)).trucks[0].speed, `kontroller ${pad + 1}`).toBeGreaterThan(5);
    await padSet(page, pad, BTN.R2, 0);
    for (let n = 0; n < 4; n++) await press(page, 'Escape');
  }
});

test('R2 på en Joy-Con og C med Cmd åpner ikke kampanjen, og hjelpen går foran', async ({ page }) => {
  await mockGamepads(page);
  await open(page);
  await page.evaluate(() => window.__pads.connect(0, { id: 'Joy-Con (L)' }));
  await tapPad(page, BTN.R2);
  await expect(page.locator('#menu [data-do="campaign"] .pad')).toBeHidden();
  await expect(page.locator('#campaign')).toBeHidden();
  for (const mod of ['Meta', 'Control']) {
    await page.keyboard.press(`${mod}+c`);
    await advance(page, 0.05);
    await expect(page.locator('#campaign'), mod).toBeHidden();
  }
  await press(page, 'h');
  await press(page, 'c');
  await expect(page.locator('#campaign')).toBeHidden();
  await press(page, 'h');
  await press(page, 'c');
  await expect(page.locator('#campaign')).toBeVisible();
});

test('tap mot bossen gir «Prøv igjen» først og roligere motstand', async ({ page }) => {
  await store(page, KEY, saveOf(figure({ help: 1, events: raced(1, 1, 1) })));
  await open(page);
  await startEvent(page, 'fjord-4');
  const level = () => page.evaluate(() => window.__game.host.plan.ais[0].level);
  const first = await level();
  await toRacing(page);
  await finish(page, { winner: 1 });
  await expect(page.locator('#campaign blockquote')).toContainText('vafler');
  await expect(at(page)).toHaveText(/^Prøv igjen/);
  await expect(title(page)).toHaveText('Så nær!');
  await expect(page.locator('#campaign .near')).toHaveText(/Bare \d+ meter bak Kaptein Makrell/);
  expect((await events(page))['fjord-4'].top).toBeGreaterThan(0.98);
  await expect(page.locator('#campaign .softer')).toHaveText('Kaptein Makrell tar det litt roligere nå.');
  await shot(page, 'resultat-tap-1440x900');
  await press(page, 'Enter');
  expect(await level()).toBeLessThan(first);
  const again = await state(page);
  expect(again.state).toBe('countdown');
  expect(again.countdown).toBeLessThanOrEqual(2); // kortere enn første gang
});

test('hold R eller ☰ for å starte løpet på nytt: samme bane, nullstilt, og forsøket teller ikke', async ({ page }) => {
  await mockGamepads(page);
  await store(page, KEY, saveOf(figure({ events: raced(1, 1, 1), help: 1 })));
  await open(page);
  await page.evaluate(() => window.__pads.connect(0));
  await startEvent(page, 'fjord-4');
  await advance(page, 0.1);
  await expect(page.locator('#intro-again')).toHaveText('Hold R eller ☰ for å starte på nytt');
  expect((await state(page)).countdown).toBeGreaterThan(2.5);
  await toRacing(page);
  const style = () => page.evaluate(() => window.__game.stats.trucks[0].style);
  await page.evaluate(() => { window.__game.stats.trucks[0].style = 500; window.__game.teleport(0, 300); });

  // Et kort trykk gjør ingenting, men sier hva som må til.
  await page.keyboard.down('r');
  await advance(page, 0.2);
  await page.keyboard.up('r');
  await advance(page, 0.6);
  await expect(page.locator('#toast')).toHaveText('Hold inne for å starte på nytt');
  expect((await state(page)).state).toBe('racing');

  await page.keyboard.down('r');
  await advance(page, 0.6);
  let s = await state(page);
  expect(s).toMatchObject({ state: 'countdown', time: 0, net: { seed: 263 } });
  expect(s.trucks[0].dist).toBeLessThan(0);
  expect(await style()).toBe(0);
  await advance(page, 1); // holdes den fortsatt, starter det ikke om igjen
  s = await state(page);
  expect(s.countdown).toBeLessThan(1.1);
  await page.keyboard.up('r');
  await advance(page, 1.2);
  expect((await state(page)).state).toBe('racing');

  await padSet(page, 0, BTN.OPTIONS, 1);
  await advance(page, 0.6);
  await padSet(page, 0, BTN.OPTIONS, 0);
  expect((await state(page)).state).toBe('countdown');
  await expect(page.locator('#campaign')).toBeHidden();
  expect((await events(page))['fjord-4']).toBeUndefined();

  // Esc virker som før, og i et vanlig løp gjør R ingenting.
  await press(page, 'Escape');
  await expect(title(page)).toHaveText('Kaptein Makrell');
});

test('R gjør ingenting i et vanlig løp', async ({ page }) => {
  await open(page);
  await press(page, 'Enter');
  await advance(page, 0.1);
  await expect(page.locator('#intro-again')).toBeHidden();
  await toRacing(page);
  await page.keyboard.down('r');
  await advance(page, 1);
  expect((await state(page)).state).toBe('racing');
});

test('et avbrutt løp teller ikke, og Esc går ett steg om gangen', async ({ page }) => {
  await store(page, KEY, REV);
  await open(page);
  await press(page, 'c');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await toRacing(page);
  await press(page, 'Escape');
  await expect(title(page)).toHaveText('Geitostrundkjøringa');
  expect((await state(page))).toMatchObject({ state: 'menu', net: { seed: 407, slots: 0 } });
  expect((await events(page))['fjord-1']).toBeUndefined();

  // Esc i målgangen gjør ingenting: løpet er lagret, og resultatet kommer.
  await press(page, 'Enter');
  await toRacing(page);
  await finish(page, { wait: 0.3 });
  await press(page, 'Escape');
  expect((await state(page)).state).toBe('finished');
  await advance(page, 1.5);
  await expect(title(page)).toHaveText('Tre stjerner!');
  expect((await events(page))['fjord-1'].tries).toBe(1);

  await press(page, 'Escape');
  await expect(title(page)).toHaveText('Fjorden');
  await page.locator('[data-id="fjord-2"]').click();
  await press(page, 'Escape');
  await expect(title(page)).toHaveText('Fjorden');
  await press(page, 'Escape');
  await expect(title(page)).toHaveText('Kartet');
  await press(page, 'Escape');
  await expect(page.locator('#menu')).toBeVisible();
  await press(page, 'Escape'); // gjør ingenting i oppsettet
  await expect(page.locator('#menu')).toBeVisible();
});

test('truck og nivå velges på løpskortet, og bossen beholder trucken sin', async ({ page }) => {
  await store(page, KEY, saveOf(figure({ events: raced(1, 1, 1, 3), seen: ['truck:makrellen'] })));
  await open(page, { query: 'ai=1' });
  await openEvent(page, 'fjord-4');
  while ((await page.locator('#campaign .truck strong').textContent()) !== 'Makrellen') await page.locator('#campaign [data-do="truck"][data-d="1"]').click();
  await page.locator('#campaign [data-do="lvl"][data-i="2"]').click();
  const { profiles: [p] } = await stored(page, KEY);
  expect(p).toMatchObject({ lvl: 2, look: { truck: 'makrellen' } });
  await page.locator('#campaign [data-do="start"]').click(); // markøren står på nivået
  expect(await page.evaluate(() => window.__game.game.trucks.map((t) => t.model))).toEqual([MAKRELL, MAKRELL]);

  // Vertens eget oppsett har fortsatt sin truck og sitt nivå.
  await toRacing(page);
  for (let i = 0; i < 4; i++) await press(page, 'Escape');
  await expect(page.locator('#menu')).toBeVisible();
  await expect(page.locator('#menu .slot').first().locator('strong')).toHaveText('Glød');
  expect(await page.evaluate(() => window.__game.host.lvl)).toBe(1);
});

test('lydpanelet ligger over kampanjen og tar tastene', async ({ page }) => {
  await store(page, KEY, REV);
  await open(page);
  await press(page, 'c');
  await press(page, 'l');
  await expect(page.locator('#sound')).toBeVisible();
  await press(page, 'Escape');
  await expect(page.locator('#sound')).toBeHidden();
  await expect(title(page)).toHaveText('Fjorden');
});

test('ødelagt lagring gir en ny start, og en nyere utgave sperrer', async ({ page, context }) => {
  await store(page, KEY, '{"v":1,"profiles":[{"id":3},');
  await open(page);
  await press(page, 'c');
  await press(page, 'Enter'); // figuren
  await page.locator('#campaign [data-id="fjord-1"]').click();
  await press(page, 'Enter');
  await toRacing(page);
  await finish(page);
  await expect(title(page)).toHaveText('Tre stjerner!');
  expect((await events(page))['fjord-1'].stars).toBe(3);

  const other = watch(await context.newPage()), newer = '{"v":9,"profiles":[]}';
  await store(other, KEY, newer);
  await open(other);
  await press(other, 'c');
  await expect(other.locator('#campaign .message')).toContainText('nyere utgave');
  await press(other, 'Enter');
  await expect(other.locator('#menu')).toBeVisible();
  expect(await other.evaluate((k) => localStorage.getItem(k), KEY)).toBe(newer);
  expect(other.errors).toEqual([]);
});

test('uten lagring kan kampanjen spilles, og skjermen sier fra', async ({ page }) => {
  await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error('full'); }; });
  await open(page);
  await press(page, 'c');
  await expect(page.locator('#campaign .note')).toHaveText('Fremgangen blir ikke lagret her');
  await press(page, 'Enter'); // figuren
  await expect(title(page)).toHaveText('Fjorden');
  await expect(page.locator('#campaign .note')).toHaveText('Fremgangen blir ikke lagret her');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await toRacing(page);
  await finish(page);
  await press(page, 'Escape');
  await expect(page.locator('#campaign .card.locked')).toHaveCount(2);
});

test('to på tastaturet i oppsettet: den første kjører alene i kampanjen, og er hen ute, tar den andre over', async ({ page }) => {
  await store(page, KEY, REV);
  await open(page);
  await startEvent(page, 'fjord-1');
  expect(await page.evaluate(() => window.__game.host.slots[0])).toMatchObject({ kind: 'local', k: 0 });
  for (let i = 0; i < 4; i++) await press(page, 'Escape');
  await page.locator('#lobby [data-do="seat"][data-key="l0"]').click();
  await startEvent(page, 'fjord-1');
  expect(await page.evaluate(() => window.__game.host.slots[0])).toMatchObject({ kind: 'local', k: 1 });
  await toRacing(page);
  await page.keyboard.down('w');
  await advance(page, 0.5);
  expect((await state(page)).trucks[0].speed).toBeGreaterThan(2);
});

test('nettadressen: knappen laster siden som vert uten nett, og «Hjem» går tilbake til rommet', async ({ page }) => {
  await store(page, KEY, REV);
  const sockets = [];
  page.on('websocket', (w) => { if (w.url().includes('/ws')) sockets.push(w.url()); });
  const room = `k-${Date.now()}`;
  await page.goto(`/?role=client&manual=1&room=${room}`);
  await page.waitForFunction(() => !!window.__game);
  // Lobbyen på Cloudflare, der serveren er vert.
  const lobby = () => page.evaluate(() => {
    const m = { biome: null, seed: null, deal: 1, laps: 3 };
    window.__game.client.id ??= 1;
    Object.assign(window.__game.client, { status: 'lobby', slot: 0, n: 1, rdy: [0], cloud: true, trucks: [0], setup: m });
  });
  await lobby();
  await expect(page.locator('#menu [data-do="campaign"]')).toBeVisible();
  const before = sockets.length;
  await page.locator('#menu [data-do="campaign"]').click();
  await page.waitForURL(/kampanje/);
  await page.waitForFunction(() => window.__game?.role === 'host');
  await expect(title(page)).toHaveText('Fjorden');
  expect(new URL(page.url()).searchParams.get('room')).toBe(room);
  await press(page, 'Enter');
  await press(page, 'Enter');
  await toRacing(page);
  await finish(page);
  await expect(title(page)).toHaveText('Tre stjerner!');
  expect(sockets.length, 'ingen nettforbindelse').toBe(before);
  await page.locator('#campaign [data-do="chapter"]').click();
  await page.locator('#campaign [data-do="map"]').click();
  await page.locator('#campaign [data-do="close"]').click();
  await page.waitForURL((u) => !u.searchParams.has('kampanje'));
  await page.waitForFunction(() => window.__game?.role === 'client');
  expect(new URL(page.url()).searchParams.get('room')).toBe(room);
});

test('?kampanje på localhost åpner kampanjen direkte', async ({ page }) => {
  await store(page, KEY, REV);
  await open(page, { query: 'kampanje' });
  await expect(title(page)).toHaveText('Fjorden');
  await advance(page, 0.05);
  await press(page, 'Escape');
  await expect(title(page)).toHaveText('Kartet');
  await press(page, 'Escape');
  await page.waitForURL((u) => !u.searchParams.has('kampanje'));
  await page.waitForFunction(() => !!window.__game);
  await advance(page, 0.05);
  await expect(page.locator('#menu')).toBeVisible();
});

// Slik lagringen er på en enhet der bygg 2 (kampanjens første utgave) er brukt, og Kaptein Makrell er slått: én figur uten tegning.
const BUILD2 = '{"v":1,"active":"1q9x2k7","profiles":[{"id":"1q9x2k7","figure":null,"lvl":1,"help":0,"earned":643,"spent":0,"events":{"fjord-1":{"stars":3,"tries":2,"best":66.3},"fjord-2":{"stars":2,"tries":1},"fjord-3":{"stars":2,"tries":3},"fjord-4":{"stars":3,"tries":2,"best":89.4}},"owned":[],"look":{"truck":"glefs","color":null,"skin":null,"flame":null}}]}';
const LOOK = { truck: 'glefs', color: 'rosa', skin: 'tiger', flame: 'bla' };
const DRESSED = { earned: 2000, owned: ['farge:rosa', 'monster:tiger', 'flamme:bla'], look: LOOK };
const WON = { events: raced(3, 3, 3, 3), seen: ['truck:makrellen', 'skin:bolger'] };
const profiles = async (page) => (await stored(page, KEY)).profiles;
const colorOf = (page, selector) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).getPropertyValue('--c').trim());
const rider = (page, i) => page.evaluate((i) => { const { model, look } = window.__game.game.trucks[i]; return { model, look }; }, i);
const button = (page, what) => page.locator(`#campaign [data-do="${what}"]`).first();
const ROSA = '#ff7fc4', RED = '#ff6a50', BLUE = '#5aa2ff';

test.describe('Figurene og premiene', () => {
  test('den som slo bossen i bygg 2 velger et dyr, beholder alt og får se premiene én gang', async ({ page, context }) => {
    await store(page, KEY, BUILD2);
    await open(page);
    await press(page, 'c');
    await expect(title(page)).toHaveText('Hvem er du?');
    await expect(page.locator('#campaign .note')).toHaveText('Stjernene dine blir med til den du velger');
    // Å gå hjem uten å velge gjør ingenting.
    await press(page, 'Escape');
    await expect(page.locator('#menu')).toBeVisible();
    await press(page, 'c');
    await page.locator('#campaign [data-id="gaupe"]').click();
    await expect(title(page)).toHaveText('Du vant en ny truck!');
    await expect(page.locator('#campaign .message')).toContainText('Makrellen');
    await press(page, 'Enter');
    await expect(title(page)).toHaveText('Du vant et nytt mønster!');
    await expect(page.locator('#campaign .message')).toContainText('Bølger');
    await press(page, 'Escape'); // tilbake er også videre
    await expect(page.locator('#campaign .cleared')).toContainText('Du har klart Fjorden!');
    await expect(page.locator('#campaign .sum')).toHaveText('10/12643 poeng');
    const old = JSON.parse(BUILD2).profiles[0];
    expect(await profiles(page)).toEqual([{ ...old, figure: 'gaupe', seen: ['truck:makrellen', 'skin:bolger'] }]);
    // Høstskogen er åpen, og hovedknappen går dit.
    await expect(at(page)).toHaveText(/^Neste verdenHøstskogen/);
    await press(page, 'Enter');
    await expect(title(page)).toHaveText('Høstskogen');
    for (let i = 0; i < 2; i++) await press(page, 'Escape');
    await expect(page.locator('#menu')).toBeVisible();

    // Aldri igjen: verken nå, etter en ny innlasting eller i en annen fane. Kartet viser veien videre.
    const onMap = async (p) => {
      await press(p, 'c');
      await expect(title(p)).toHaveText('Kartet');
      await expect(at(p)).toContainText('Høstskogen');
    };
    await onMap(page);
    await page.locator('#campaign .world[data-id="fjord"]').click();
    await expect(title(page)).toHaveText('Fjorden');
    await expect(page.locator('#campaign .cleared')).toBeHidden();
    await page.reload();
    await page.waitForFunction(() => !!window.__game);
    await onMap(page);
    const other = watch(await context.newPage());
    await open(other);
    await onMap(other);
    expect(other.errors).toEqual([]);
  });

  test('«Kjør den nå» tar trucken på og går til det neste løpet, også når det er flere premier', async ({ page }) => {
    await store(page, KEY, BUILD2);
    await open(page);
    await press(page, 'c');
    await page.locator('#campaign [data-id="rev"]').click();
    await button(page, 'drive').click();
    await expect(title(page)).toHaveText('Du vant et nytt mønster!');
    await button(page, 'drive').click();
    await expect(title(page)).toHaveText('Gresskarrundkjøringa'); // det første i verdenen som nettopp ble åpnet
    await expect(page.locator('#campaign .truck strong')).toHaveText('Makrellen');
    expect((await profiles(page))[0].look).toMatchObject({ truck: 'makrellen', skin: 'bolger' });
    await press(page, 'Enter');
    expect(await rider(page, 0)).toEqual({ model: MAKRELL, look: { color: 'rod', skin: 'bolger', flame: null } });
  });

  test('flere figurer: de blander ikke fremgangen, og man velger hvem som kjører når kampanjen åpnes', async ({ page }) => {
    await store(page, KEY, REV);
    await open(page);
    await press(page, 'c');
    await button(page, 'figures').click();
    await expect(title(page)).toHaveText('Hvem skal kjøre?');
    await press(page, 'Escape'); // tilbake til kapitlet
    await expect(title(page)).toHaveText('Fjorden');
    await button(page, 'figures').click();
    await page.locator('#campaign [data-id="ugle"]').click();
    await expect(page.locator('#campaign .sum')).toHaveText('0/120 poeng');
    await page.locator('#campaign [data-id="fjord-1"]').click();
    await page.locator('#campaign [data-do="lvl"][data-i="2"]').click();
    await page.locator('#campaign [data-do="help"][data-i="2"]').click();
    await press(page, 'Enter');
    await toRacing(page);
    await finish(page, { coins: 7 });
    await button(page, 'close').click();
    await expect(page.locator('#menu')).toBeVisible();
    expect(await profiles(page)).toMatchObject([{ figure: 'rev', lvl: 0, help: 0, earned: 100, events: {} }, { figure: 'ugle', lvl: 2, help: 2, earned: 127, events: { 'fjord-1': { stars: 3 } } }]);

    await press(page, 'c');
    await expect(title(page)).toHaveText('Hvem skal kjøre?');
    await expect(at(page)).toContainText('Ugle'); // den som var med sist
    await page.locator('#campaign [data-id="a"]').click();
    await expect(page.locator('#campaign .sum')).toHaveText('0/12100 poeng');
    expect(await stored(page, KEY)).toMatchObject({ active: 'a' });
  });

  test('«Hjem» fra resultatet mister ingenting: premien venter til neste gang', async ({ page }) => {
    await store(page, KEY, unlocked());
    await open(page);
    await startEvent(page, 'fjord-4');
    await toRacing(page);
    await finish(page);
    await expect(title(page)).toHaveText('Du slo Kaptein Makrell!');
    await button(page, 'close').click();
    await expect(page.locator('#menu')).toBeVisible();
    expect((await events(page))['fjord-4']).toMatchObject({ stars: 3, tries: 1 });
    await press(page, 'c');
    await expect(title(page)).toHaveText('Du vant en ny truck!');
    await press(page, 'Enter');
    await expect(page.locator('#campaign .cleared')).toBeVisible();
    await expect(at(page)).toHaveText(/^Neste verdenHøstskogen/);
  });

  test('slås bossen for andre gang, er det ingen ny premie, men veien videre og banneret er der', async ({ page }) => {
    await store(page, KEY, saveOf(figure({ ...WON, events: raced(2, 2, 2, 3) })));
    await open(page);
    await startEvent(page, 'fjord-4');
    await toRacing(page);
    await finish(page);
    await expect(at(page)).toHaveText(/^Neste verdenHøstskogen/);
    await button(page, 'chapter').click(); // «Alle løpene»
    await expect(title(page)).toHaveText('Fjorden');
    await expect(page.locator('#campaign .cleared')).toBeVisible();
  });
});

// En figur som har slått bossene i de første verdenene og sett premiene. over: egne felt, og `events` legges til.
const through = (worlds, { events = {}, ...over } = {}) => {
  const won = CHAPTERS.slice(0, worlds);
  return figure({
    events: { ...Object.fromEntries(won.flatMap((c) => c.events.map((e) => [e.id, { stars: 3, tries: 1 }]))), ...events },
    seen: won.flatMap((c) => [`truck:${TRUCKS.find((t) => t.boss === c.events.at(-1).boss).id}`, `skin:${c.skin}`]), ...over,
  });
};
const world = (page, id) => page.locator(`#campaign .world[data-id="${id}"]`);
const PHONES = [[844, 390], [667, 375]];
// Bilder i begge telefonstørrelsene.
async function phones(page, name) {
  if (!SHOTS) return;
  const before = page.viewportSize();
  for (const [width, height] of PHONES) {
    await page.setViewportSize({ width, height });
    await advance(page, 0);
    await shot(page, `${name}-${width}x${height}`);
  }
  await page.setViewportSize(before);
}

test.describe('Verdenene', () => {
  // Slik lagringen er i dagens utgave på TestFlight: figuren er valgt, Makrellen er vunnet, og premiene er sett.
  const TODAY = '{"v":1,"active":"k3f9","profiles":[{"id":"k3f9","figure":"rev","lvl":0,"help":1,"earned":812,"events":{"fjord-1":{"stars":3,"tries":2,"best":66.3},"fjord-2":{"stars":2,"tries":1,"best":71.2},"fjord-3":{"stars":2,"tries":3},"fjord-4":{"stars":3,"tries":2,"best":89.4}},"owned":["farge:rosa"],"seen":["truck:makrellen","skin:bolger"],"look":{"truck":"makrellen","color":"rosa","skin":null,"flame":null}}]}';

  test('dagens utgave: den som har slått Makrellen, åpner på kartet, og Høstskogen er neste', async ({ page }) => {
    await store(page, KEY, TODAY);
    await open(page);
    await press(page, 'c');
    await expect(title(page)).toHaveText('Kartet');
    await expect(page.locator('#campaign .world:not(.locked)')).toHaveCount(2);
    await expect(at(page)).toHaveText(/^\s*Kjør!\s+Høstskogen0\/12\s*$/);
    await expect(page.locator('#campaign .sum')).toHaveText('10/96512 poeng');
    await phones(page, 'kart-dagens-utgave');
    for (const name of ['Høstskogen', 'Gresskarrundkjøringa']) { await press(page, 'Enter'); await expect(title(page)).toHaveText(name); }
    expect(await profiles(page)).toEqual(JSON.parse(TODAY).profiles);
    await press(page, 'Enter');
    expect(await rider(page, 0)).toEqual({ model: MAKRELL, look: { color: 'rosa', skin: null, flame: null } });
    expect(await page.evaluate(() => window.__game.host.assists.map(Boolean))).toEqual([true, false, false, false]);
  });

  test('en ny figur går rett til Fjorden, og kan se kartet derfra', async ({ page }) => {
    await open(page);
    await press(page, 'c');
    await press(page, 'Enter');
    await expect(title(page)).toHaveText('Fjorden');
    await button(page, 'map').click();
    await expect(title(page)).toHaveText('Kartet');
    await expect(page.locator('#campaign .world.locked')).toHaveCount(7);
    await expect(at(page)).toContainText('Fjorden');
    await world(page, 'host').click(); // låst
    await expect(title(page)).toHaveText('Kartet');
    await expect(world(page, 'host').locator('.why')).toBeVisible();
    await button(page, 'garage').click();
    await expect(title(page)).toHaveText('Garasjen');
    await press(page, 'Escape');
    await expect(title(page)).toHaveText('Kartet');
    await button(page, 'figures').click();
    await press(page, 'Escape');
    await expect(title(page)).toHaveText('Kartet');
    await press(page, 'Enter');
    await expect(title(page)).toHaveText('Fjorden');
  });

  test('etter tre tap mot bossen går hovedknappen til neste verden, og bossen kan prøves igjen', async ({ page }) => {
    await store(page, KEY, unlocked());
    await open(page);
    await startEvent(page, 'fjord-4');
    for (let n = 1; n <= 3; n++) {
      await toRacing(page);
      await finish(page, { winner: 1 });
      if (n < 3) await expect(at(page), `tap ${n}`).toHaveText(/^Prøv igjen/);
      if (n < 3) await expect(page.locator('#campaign .onward')).toHaveCount(0);
      if (n < 3) await press(page, 'Enter');
      if (n === 1) await press(page, 'Enter'); // kortet med tilbudet om hjelp
    }
    await expect(at(page)).toHaveText(/^Neste verdenHøstskogen/);
    await expect(button(page, 'retry')).toHaveText('Prøv igjen');
    await phones(page, 'resultat-tre-tap');
    await press(page, 'Enter');
    await expect(title(page)).toHaveText('Høstskogen');
    for (let i = 0; i < 2; i++) await press(page, 'Enter');
    expect(await state(page)).toMatchObject({ state: 'countdown', net: { seed: 4 } });
    expect((await events(page))['fjord-4']).toEqual({ stars: 1, tries: 3, top: expect.any(Number) });

    // Neste gang åpner kampanjen på kartet, og hovedknappen går videre, ikke tilbake til bossen.
    for (let i = 0; i < 4; i++) await press(page, 'Escape');
    await press(page, 'c');
    await expect(at(page)).toContainText('Høstskogen');
    await expect(world(page, 'fjord').locator('.beaten')).toHaveCount(0);

    // Er den neste verdenen påbegynt, er det en ny sjanse mot bossen som er først, og seieren gir trucken.
    await press(page, 'Enter');
    for (let i = 0; i < 2; i++) await press(page, 'Enter');
    await toRacing(page);
    await finish(page);
    for (let i = 0; i < 3; i++) await press(page, 'Escape');
    await startEvent(page, 'fjord-4');
    await toRacing(page);
    await finish(page, { winner: 1 });
    await expect(at(page)).toHaveText(/^Prøv igjen/);
    await expect(page.locator('#campaign .onward')).toHaveText(/^Neste verdenHøstskogen/);
    await press(page, 'Enter');
    await toRacing(page);
    await finish(page);
    await press(page, 'Enter');
    await expect(title(page)).toHaveText('Du vant en ny truck!');
    await press(page, 'Enter');
    await expect(at(page)).toHaveText(/^Neste verdenHøstskogen/);
  });

  test('fra den ene bossen til den neste verdenen med bare hovedknappen, gjennom alle åtte, og finalen vises én gang', async ({ page }) => {
    test.setTimeout(300_000);
    const almost = CHAPTERS.flatMap((c, i) => c.events.slice(0, i ? 4 : 3)).filter((e) => !e.boss);
    await store(page, KEY, saveOf(figure({ events: Object.fromEntries(almost.map((e) => [e.id, { stars: 3, tries: 1 }])) })));
    await open(page);
    await press(page, 'c');
    for (const [i, c] of CHAPTERS.entries()) {
      const boss = BOSSES[c.events.at(-1).boss], next = CHAPTERS[i + 1];
      await expect(title(page)).toHaveText(c.name);
      await expect(page.locator('#campaign .page')).toHaveClass(/\bchapter\b/);
      await expect(page.locator('#campaign .note')).toBeHidden();
      if ([1, 4, 7].includes(i)) await phones(page, `kapittel-${c.id}`);
      await press(page, 'Enter');
      await expect(title(page)).toHaveText(boss.name);
      await press(page, 'Enter');
      await expect(page.locator('#intro-hint')).toContainText(boss.tip);
      expect((await rider(page, 1)).model).toBe(boss.truck);
      await toRacing(page);
      await finish(page);
      await expect(title(page)).toHaveText(`Du slo ${boss.name}!`);
      if (i === 7) await phones(page, 'resultat-siste-boss');
      await press(page, 'Enter');
      await expect(title(page)).toHaveText('Du vant en ny truck!');
      await expect(page.locator('#campaign .message')).toContainText(TRUCKS[boss.truck].name);
      await press(page, 'Enter');
      await expect(title(page)).toHaveText('Du vant et nytt mønster!');
      await press(page, 'Enter');
      if (!next) break;
      await expect(page.locator('#campaign .cleared')).toContainText(`Du har klart ${c.name}!${next.name} er åpen nå`);
      await press(page, 'Enter');
    }
    await expect(title(page)).toHaveText('Du slo alle bossene!');
    await expect(page.locator('#campaign .parade b')).toHaveCount(8);
    await expect(page.locator('#campaign .message')).toContainText('Rev er mesteren!96 av 96 stjerner');
    await phones(page, 'finale');
    expect((await profiles(page))[0].seen).toHaveLength(17); // åtte trucker, åtte mønstre og finalen
    await press(page, 'Enter');
    await expect(title(page)).toHaveText('Kartet');
    await phones(page, 'kart-alt-klart');
    await press(page, 'Escape');

    // Den kommer ikke igjen, heller ikke når den siste bossen slås på nytt.
    await startEvent(page, 'mane-4');
    await toRacing(page);
    await finish(page);
    await expect(at(page)).toHaveText(/^Alle løpene/);
    await press(page, 'Enter');
    await expect(page.locator('#campaign .cleared')).toContainText('Du har klart Månen!Alle verdenene er åpne');
    await press(page, 'Enter');
    await expect(page.locator('#menu')).toBeVisible();
    await page.reload();
    await page.waitForFunction(() => !!window.__game);
    await press(page, 'c');
    await expect(title(page)).toHaveText('Kartet');
  });

  test('mangler det en boss, venter finalen til den er slått, og den er bare for figuren som har klart det', async ({ page }) => {
    const nearly = through(8, { events: { 'by-4': { stars: 1, tries: 3 } } });
    nearly.seen = nearly.seen.filter((x) => x !== 'truck:trommelen');
    await store(page, KEY, saveOf(nearly, through(8, { id: 'b', figure: 'ugle', seen: [...through(8).seen, 'finale'] })));
    await open(page);
    await press(page, 'c');
    await page.locator('#campaign [data-id="a"]').click();
    await expect(title(page)).toHaveText('Kartet');
    await expect(at(page)).toContainText('Byen'); // den som mangler
    await world(page, 'by').click();
    await page.locator('#campaign .card[data-id="by-4"]').click();
    await press(page, 'Enter');
    await toRacing(page);
    await finish(page);
    await press(page, 'Enter');
    await expect(title(page)).toHaveText('Du vant en ny truck!');
    await button(page, 'drive').click(); // «Kjør den nå» hopper ikke over den
    await expect(title(page)).toHaveText('Du slo alle bossene!');
    expect((await profiles(page))[0].look.truck).toBe('trommelen');
    await press(page, 'Escape');
    await expect(title(page)).toHaveText('Kartet');
    await button(page, 'figures').click();
    await page.locator('#campaign [data-id="b"]').click();
    await expect(title(page)).toHaveText('Kartet');
  });

  test('banen bak følger verdenen, og kartet bygger ingen nye', async ({ page }) => {
    await store(page, KEY, saveOf(through(3)));
    await open(page);
    await page.evaluate(() => {
      const { game } = window.__game, build = game.newRace;
      window.__built = [];
      game.newRace = (seed) => { window.__built.push(seed); build.call(game, seed); };
    });
    const seed = async () => (await state(page)).net.seed;
    const settle = () => page.waitForTimeout(600); // lenger enn ventetiden i previewTrack
    await press(page, 'c');
    await expect.poll(seed).toBe(232); // Ørkenen er neste
    for (const key of ['ArrowLeft', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft']) await press(page, key);
    await settle();
    await world(page, 'orken').click();
    await settle();
    await press(page, 'Escape');
    await settle();
    expect(await page.evaluate(() => window.__built)).toEqual([232]);
    await world(page, 'strand').click();
    await expect.poll(seed).toBe(354);
    await press(page, 'Escape');
    await settle();
    await world(page, 'strand').click();
    await page.locator('#campaign .card[data-id="strand-3"]').click();
    await expect.poll(seed).toBe(58);
    await press(page, 'Escape');
    await settle();
    expect(await page.evaluate(() => window.__built)).toEqual([232, 354, 58]);
  });

  test('bosser uten evne kjører uten varsel, og Komet varsler det han skal til å bruke', async ({ page }) => {
    await store(page, KEY, saveOf(through(7, { events: { 'mane-1': { stars: 1, tries: 1 }, 'mane-2': { stars: 1, tries: 1 }, 'mane-3': { stars: 1, tries: 1 } } })));
    await open(page);
    // Kjører litt med bossen foran eller bak, og gir varslene og det han fikk.
    const watchBoss = (ahead) => page.evaluate((ahead) => {
      const g = window.__game, { game, sound } = g, found = { warned: [], used: [] };
      const event = sound.event;
      sound.event = (e) => { if (e.type === 'boss') found.warned.push(e.text); if (e.type === 'item' && e.truck === 1) found.used.push(e.item); event.call(sound, e); };
      g.quiet();
      for (let i = 0; i < 45 * 4; i++) { g.teleport(0, 200); g.teleport(1, ahead ? 240 : 160); g.simulate(0.25); }
      delete sound.event;
      return found;
    }, ahead);
    for (const id of ['host-4', 'strand-4']) {
      await startEvent(page, id);
      await toRacing(page);
      expect(await watchBoss(true), id).toEqual({ warned: [], used: [] });
      for (let i = 0; i < 4; i++) await press(page, 'Escape');
    }
    await startEvent(page, 'mane-4');
    await toRacing(page);
    const { warn, moves } = BOSSES.komet;
    for (const [ahead, items] of [[true, moves.lead], [false, moves.behind]]) {
      const { warned, used } = await watchBoss(ahead);
      expect(new Set(used), ahead ? 'foran' : 'bak').toEqual(new Set(items));
      expect(warned.slice(0, used.length)).toEqual(used.map((item) => warn[item]));
    }
  });
});

test.describe('Oppdragene', () => {
  const hud = async (page, i = 0) => {
    const m = page.locator(`.vp${i} .mission`);
    return [await m.locator('p').textContent(), await m.locator('.got').count()];
  };
  const goals = (id) => { const e = CHAPTERS.flatMap((c) => c.events).find((x) => x.id === id); return e[e.type][0]; };
  const listen = (page) => page.evaluate(() => { const { sound } = window.__game, { event } = sound; window.__stars = 0; sound.event = (e) => { if (e.type === 'star') window.__stars++; event.call(sound, e); }; });
  const plings = (page) => page.evaluate(() => window.__stars);
  // Trucken knuser n vrak som står rett foran den.
  const crush = (page, n) => page.evaluate((n) => {
    const g = window.__game, [t] = g.game.trucks;
    for (let k = 0; k < n; k++) {
      const count = g.stats.trucks[0].wrecks;
      g.addWreck(200);
      g.teleport(0, 188);
      for (let i = 0; i < 90 && g.stats.trucks[0].wrecks === count; i++) { t.vx = Math.cos(t.theta) * 22; t.vz = Math.sin(t.theta) * 22; g.simulate(1 / 60); }
    }
    g.advance(0);
  }, n);
  const start = async (page, id) => {
    await startEvent(page, id);
    await toRacing(page);
    await page.evaluate(() => window.__game.quiet());
    await listen(page);
  };
  const all = () => saveOf(through(8, { seen: [...through(8).seen, 'finale'] }));

  test('myntjakt: tallet går mot det neste målet, og hver stjerne som sikres, høres én gang', async ({ page }) => {
    await store(page, KEY, all());
    await open(page);
    await start(page, 'fjord-2');
    const coin = async (score) => {
      await page.evaluate((score) => {
        const g = window.__game, [t] = g.game.trucks;
        t.score = score - 1;
        g.addCoin(0, 206);
        g.teleport(0, 200);
        for (let i = 0; i < 90 && t.score < score; i++) { t.vx = Math.cos(t.theta) * 15; t.vz = Math.sin(t.theta) * 15; g.simulate(1 / 60); }
        g.advance(0);
      }, score);
      return [...await hud(page), await plings(page)];
    };
    await advance(page, 0);
    expect(await hud(page)).toEqual(['0/15', 1]);
    expect(await coin(14)).toEqual(['14/15', 1, 0]);
    expect(await coin(15)).toEqual(['15/30', 2, 1]);
    expect(await coin(16)).toEqual(['16/30', 2, 1]);
    expect(await coin(30)).toEqual(['30', 3, 2]);
    await expect(page.locator('.vp0 .score')).toBeHidden(); // myntene står i oppdraget
    await finish(page, { coins: 31 });
    await expect(page.locator('#campaign .achieved')).toHaveText('31 mynter');
    expect(await starsOn(page)).toBe(3);
  });

  test('vrakfest: vraket som knuses i samme steg som målgangen, teller også', async ({ page }) => {
    await store(page, KEY, saveOf(through(1, { events: { 'host-1': { stars: 1, tries: 1 } } })));
    await open(page);
    await start(page, 'host-2');
    expect(goals('host-2')).toEqual([3, 6]);
    await crush(page, 2);
    expect([...await hud(page), await plings(page)]).toEqual(['2/3', 1, 0]);
    await page.evaluate(() => {
      const g = window.__game, { game } = g, [t] = game.trucks;
      g.teleport(0, game.track.length - 0.2, 0, game.laps - 1);
      t.vx = Math.cos(t.theta) * 30; t.vz = Math.sin(t.theta) * 30;
      game.events.push({ type: 'crush', truck: 0, x: t.x, z: t.z, k: 0 });
      g.simulate(1 / 60);
    });
    expect((await state(page)).state).toBe('finished');
    expect((await events(page))['host-2']).toMatchObject({ stars: 2, tries: 1 });
    await advance(page, 1.7);
    await expect(page.locator('#campaign .achieved')).toHaveText('3 vrak');
    await expect(title(page)).toHaveText('To stjerner!');
  });

  test('stilshow: vrak på rad gir stilpoeng, og stjernene følger dem', async ({ page }) => {
    await store(page, KEY, all());
    await open(page);
    await start(page, 'orken-2');
    expect(goals('orken-2')).toEqual([300, 700]);
    await crush(page, 2);
    expect(await hud(page)).toEqual(['150/300', 1]);
    await crush(page, 1);
    expect([...await hud(page), await plings(page)]).toEqual(['300/700', 2, 1]);
    await finish(page);
    await expect(page.locator('#campaign .achieved')).toHaveText('300 stilpoeng');
    expect(await starsOn(page)).toBe(2);
  });

  test('stilpoeng fra et forsøk som ble avbrutt med en gang, blir ikke med i det neste', async ({ page }) => {
    await store(page, KEY, saveOf(through(3, { events: { 'orken-1': { stars: 1, tries: 1 } } })));
    await open(page);
    await start(page, 'orken-2');
    await page.evaluate(() => { const g = window.__game; g.stats.time = g.game.time = 0.3; g.stats.trucks[0].style = 100; });
    await press(page, 'Escape');
    await page.locator('#campaign [data-do="start"]').click();
    await advance(page, 0.2);
    expect(await hud(page)).toEqual(['0/300', 1]);
  });

  test('mot klokka: stjernene er der fra start og går tapt én om gangen, uten lyd', async ({ page }) => {
    await store(page, KEY, saveOf(through(2, { events: { 'strand-1': { stars: 1, tries: 1 } } })));
    await open(page);
    await start(page, 'strand-2');
    expect(goals('strand-2')).toEqual([108, 91]);
    await press(page, 'Escape'); // tilbake til løpskortet, og så inn igjen: nå lyttes det også i nedtellingen
    await expect(page.locator('#campaign [data-do="start"]')).toBeVisible();
    await page.locator('#campaign [data-do="start"]').click();
    await advance(page, 0.5);
    expect(await hud(page)).toEqual(['0:00/1:31', 3]); // også i nedtellingen
    await toRacing(page);
    expect(await plings(page)).toBe(0);
    const at = async (time) => { await page.evaluate((time) => { window.__game.game.time = time; window.__game.advance(1 / 60); }, time); return hud(page); };
    expect(await at(20)).toEqual(['0:20/1:31', 3]);
    expect(await at(90.9)).toEqual(['1:30/1:31', 3]);
    expect(await at(91.2)).toEqual(['1:31/1:48', 2]);
    expect(await at(110)).toEqual(['1:50', 1]);
    expect(await at(99)).toEqual(['1:39/1:48', 2]);
    expect(await page.evaluate(() => window.__stars)).toBe(1); // bare fordi testen spolte tilbake
    await finish(page);
    await expect(page.locator('#campaign .achieved')).toHaveText(/^1:(39|40),\d$/);
    expect(await starsOn(page)).toBe(2);
  });

  test('vanlige løp og bossen har ikke noe nytt i HUD-en', async ({ page }) => {
    await store(page, KEY, unlocked());
    await open(page);
    for (const id of ['fjord-1', 'fjord-4']) {
      await startEvent(page, id);
      await toRacing(page);
      await expect(page.locator('.mission')).toHaveCount(0);
      await expect(page.locator('.vp0 .score')).toBeVisible();
      for (let i = 0; i < 3; i++) await press(page, 'Escape');
      if (id === 'fjord-1') await press(page, 'Escape');
    }
    await press(page, 'Escape');
    await press(page, 'Enter');
    await toRacing(page);
    await expect(page.locator('.mission')).toHaveCount(0);
  });

  for (const [id, unit] of [['fjord-2', 'mynt'], ['host-2', 'vrak'], ['strand-2', null], ['orken-2', 'stilpoeng']]) {
    test(`et helt oppdrag på ekte i appen: ${id}`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: 844, height: 390 });
      await mockApp(page);
      const before = all(); // løpet er kjørt før, men uten stjerner
      before.profiles[0].events[id] = { stars: 0, tries: 1 };
      await store(page, KEY, before);
      await openApp(page);
      const e = CHAPTERS.flatMap((c) => c.events).find((x) => x.id === id);
      const pads = (axis, gas) => page.evaluate(([axis, gas]) => window.__native('pads', [{ slot: 0, id: 'DualSense', a: [axis, 0, 0, 0], b: Array.from({ length: 17 }, (_, i) => (i === 7 ? gas : 0)) }]), [axis, gas]);
      await pads(0, 0);
      await startEvent(page, id);
      await toRacing(page);
      const drive = (seconds) => page.evaluate((seconds) => {
        const g = window.__game, { game } = g, { track, trucks: [t] } = game;
        for (let n = 0; n < 60 * seconds && game.state === 'racing'; n++) {
          const p = track.pts[(t.nearest.index + 9) % track.count], a = Math.atan2(p.z - t.z, p.x - t.x) - t.theta;
          window.__native('pads', [{ slot: 0, id: 'DualSense', a: [Math.max(-1, Math.min(1, Math.atan2(Math.sin(a), Math.cos(a)) * 2.2)), 0, 0, 0], b: Array.from({ length: 17 }, (_, i) => (i === 7 ? 1 : 0)) }]);
          g.simulate(1 / 60);
        }
        g.advance(0);
      }, seconds);
      await drive(30);
      await phones(page, `oppdrag-${e.type}`);
      const [, live] = await hud(page);
      expect(live).toBeGreaterThan(0);
      await drive(240);
      const s = await state(page), [me] = s.stats, time = await page.evaluate(() => window.__game.game.finishTime);
      expect(s.state).toBe('finished');
      const n = { coins: s.trucks[0].score, wrecks: me.wrecks, style: me.style }[e.type];
      const stars = 1 + e[e.type][0].filter((limit) => (e.type === 'time' ? time < limit + 0.1 : n >= limit)).length;
      expect((await events(page))[id]).toMatchObject({ stars, tries: 2 });
      await advance(page, 1.7);
      expect(await starsOn(page)).toBe(stars);
      if (unit) await expect(page.locator('#campaign .achieved')).toHaveText(new RegExp(`^${n} ${unit}`));
      await phones(page, `resultat-${e.type}`);
    });
  }

  for (const app of [false, true]) {
    test(`to spillere ${app ? 'i appen' : 'på nett'}: hver sitt tall, stjernene til den beste, og HUD-en får plass`, async ({ page }) => {
      await page.setViewportSize({ width: 844, height: 390 });
      await store(page, KEY, all());
      if (app) {
        await mockApp(page);
        await openApp(page);
        await page.evaluate(() => window.__native('pads', [0, 1].map((slot) => ({ slot, id: 'DualSense', a: [0, 0, 0, 0], b: Array(17).fill(0) }))));
      } else await open(page);
      await advance(page, 0.05);
      for (const [id, values, text] of [['fjord-2', [4, 17], ['4/30', '17/30']], ['orken-2', [1250, 350], ['1250', '350']], ['strand-2', null, ['0:09/1:31', '0:09/1:31']]]) {
        await openEvent(page, id);
        if (!await page.locator('#campaign .guest').count()) await button(page, 'mate').click();
        await press(page, 'Enter');
        await toRacing(page);
        await page.evaluate((values) => {
          const g = window.__game;
          values?.forEach((n, i) => { g.game.trucks[i].score = g.stats.trucks[i].style = n; });
          g.game.time = 9;
          g.advance(1 / 60);
        }, values);
        await expect(page.locator('.vp')).toHaveCount(2);
        for (const i of [0, 1]) expect((await hud(page, i))[0], `${id}, spiller ${i + 1}`).toBe(text[i]);
        const got = (await hud(page))[1];
        expect(got).toBe(id === 'fjord-2' ? 2 : 3);
        expect((await hud(page, 1))[1]).toBe(got);
        for (const [width, height] of PHONES) {
          await page.setViewportSize({ width, height });
          await page.evaluate(() => {
            const g = window.__game;
            for (const truck of [0, 1]) g.game.events.push({ type: 'lap', truck, lap: 1, last: true }, { type: 'trick', truck, kind: 1 });
            g.advance(1 / 60);
          });
          await page.waitForTimeout(900); // bannerne er på plass, og panelet i midten har tonet inn etter nedtellingen
          const bad = await page.evaluate(() => [...document.querySelectorAll('.vp')].flatMap((vp) => {
            const box = (el) => el?.checkVisibility() && el.getBoundingClientRect(), v = vp.getBoundingClientRect(), card = box(vp.querySelector('.card')), out = [];
            if (card.left < v.left || card.right > v.right || card.top < v.top || card.bottom > v.bottom) out.push('kortet er utenfor');
            for (const el of [...vp.querySelectorAll('.place, .kmh, .banner b, .pop b, .fx, .meter'), ...document.querySelectorAll('#appbar, #racecenter:not(.hidden)')]) {
              const b = box(el);
              if (b?.width && Math.min(b.right, card.right) - Math.max(b.left, card.left) > 4 && Math.min(b.bottom, card.bottom) - Math.max(b.top, card.top) > 4) out.push(`kortet dekker ${el.className || el.id || el.parentElement.className}`);
            }
            return out;
          }));
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/to-spillere-${app ? 'app' : 'nett'}-${id}-${width}x${height}.png` });
          expect(bad, `${id} i ${width}x${height}`).toEqual([]);
        }
        await page.setViewportSize({ width: 844, height: 390 });
        for (let i = 0; i < 4; i++) await press(page, 'Escape');
        await expect(page.locator('#menu')).toBeVisible();
      }
    });
  }
});

test.describe('Garasjen', () => {
  test('kjøp med to trykk, og fargen er med på skjermene, i løpet og etter en ny innlasting', async ({ page }) => {
    await store(page, KEY, saveOf(figure({ earned: 560 })));
    await open(page);
    await press(page, 'c');
    await expect(button(page, 'garage').locator('.news')).toBeVisible();
    await button(page, 'garage').click();
    await expect(title(page)).toHaveText('Garasjen');
    await expect(page.locator('#campaign .tabs .on')).toHaveText('Flamme'); // der det er noe å kjøpe
    await page.locator('#campaign [data-do="tab"][data-id="color"]').click();
    const rosa = page.locator('#campaign [data-id="rosa"]');
    await rosa.click();
    await expect(rosa).toContainText('Kjøp for');
    expect((await profiles(page))[0].owned ?? []).toEqual([]);
    // Et trykk på noe annet avbryter.
    await page.locator('#campaign [data-id="bla"]').click();
    await expect(rosa).not.toContainText('Kjøp for');
    await rosa.click();
    await rosa.click();
    await expect(page.locator('#campaign .sum')).toHaveText('260 poeng');
    expect((await profiles(page))[0]).toMatchObject({ earned: 560, owned: ['farge:rosa'], look: { truck: 'glod', color: 'rosa' } });
    // «Vanlig», det som er i bruk, det man har fra før og det man ikke har råd til.
    const color = async (id) => { await page.locator(`#campaign .item[data-id="${id}"]`).click(); return (await profiles(page))[0].look.color; };
    expect([await color(''), await color(''), await color('rosa'), await color('rosa'), await color('turkis')]).toEqual([null, null, 'rosa', 'rosa', 'rosa']);
    await page.locator('#campaign [data-do="tab"][data-id="skin"]').click();
    await page.locator('#campaign [data-id="bolger"]').click(); // låst
    expect((await profiles(page))[0].look.skin).toBe(null);
    await expect(page.locator('#campaign .sum')).toHaveText('260 poeng');

    // Tilbake dit man kom fra. Poengene er de som er igjen, og på løpskortet er trucken rosa.
    await press(page, 'Escape');
    await expect(page.locator('#campaign .sum')).toHaveText('0/12260 poeng');
    await page.locator('#campaign [data-id="fjord-1"]').click();
    expect(await colorOf(page, '#campaign .truck .side')).toBe(ROSA);
    await button(page, 'trucks').click();
    await expect(title(page)).toHaveText('Velg truck');
    // De åtte bosstruckene er låst, også dem på de neste arkene.
    const locked = new Set();
    for (let i = 0; i < 4; i++) {
      for (const id of await page.locator('#campaign .item.locked').evaluateAll((all) => all.map((el) => el.dataset.id))) locked.add(id);
      if (await page.locator('#campaign [data-do="sheet"]').count()) await page.locator('#campaign [data-do="sheet"][data-d="1"]').click();
    }
    expect([...locked].sort()).toEqual(TRUCKS.filter((t) => t.boss).map((t) => t.id).sort());
    while (!await page.locator('#campaign [data-id="troll"]').count()) await page.locator('#campaign [data-do="sheet"][data-d="1"]').click();
    await page.locator('#campaign [data-id="troll"]').click();
    await page.locator('#campaign [data-do="back"][data-id="done"]').click();
    await expect(title(page)).toHaveText('Geitostrundkjøringa');
    await expect(page.locator('#campaign .truck strong')).toHaveText('Troll');

    await press(page, 'Enter');
    expect(await rider(page, 0)).toEqual({ model: 2, look: { color: 'rosa', skin: null, flame: null } });
    expect(await colorOf(page, '.vp0')).toBe(ROSA);
    await toRacing(page);
    await finish(page, { coins: 3 });
    await expect(page.locator('#campaign .total')).toHaveText('Du har 383 poeng');
    await page.reload();
    await page.waitForFunction(() => !!window.__game);
    await startEvent(page, 'fjord-1');
    expect((await rider(page, 0)).look.color).toBe('rosa');
  });

  test('en blå spiller møter ikke en blå boss, og kortet viser den fargen bossen får', async ({ page }) => {
    await store(page, KEY, saveOf(figure({ events: raced(1, 1, 1), look: { color: 'bla' } })));
    await open(page);
    await press(page, 'c');
    await page.locator('#campaign [data-id="fjord-4"]').click();
    expect(await colorOf(page, '#campaign .boss .side')).toBe(RED);
    await press(page, 'Enter');
    expect([(await rider(page, 0)).look.color, (await rider(page, 1)).look.color]).toEqual(['bla', 'rod']);
  });
});

test.describe('Kjørehjelpen', () => {
  test('med hjelp kjører trucken av seg selv, og spilleren styrer, bremser og hopper', async ({ page }) => {
    await store(page, KEY, REV);
    await open(page);
    await press(page, 'c');
    await page.locator('#campaign [data-id="fjord-1"]').click();
    await page.locator('#campaign [data-do="help"][data-i="2"]').click();
    expect((await profiles(page))[0].help).toBe(2);
    await press(page, 'Enter');
    await toRacing(page);
    await page.evaluate(() => window.__game.simulate(12));
    const s = (await state(page)).trucks[0];
    expect(s.dist).toBeGreaterThan(120);
    expect(s.offTime).toBeLessThan(1);
    await page.keyboard.down('s');
    await advance(page, 1.5);
    expect((await state(page)).trucks[0].speed).toBeLessThan(s.speed - 3);
    await page.keyboard.up('s');

    // Uten hjelp står den, og et vanlig løp har aldri hjelp.
    for (let i = 0; i < 4; i++) await press(page, 'Escape');
    await expect(page.locator('#menu')).toBeVisible();
    await press(page, 'Enter');
    await toRacing(page);
    await page.evaluate(() => { window.__game.quiet(); window.__game.simulate(4); });
    expect((await state(page)).trucks[0].speed).toBeLessThan(1);
  });

  test('et helt løp på ekte: med «Mye» kommer den som ikke gjør noe i mål, og «Hjem» går til oppsettet', async ({ page }) => {
    test.setTimeout(120_000);
    await store(page, KEY, saveOf(figure({ help: 2 })));
    await open(page);
    await startEvent(page, 'fjord-1');
    for (let i = 0; i < 40 && (await state(page)).state !== 'finished'; i++) await page.evaluate(() => { for (let n = 0; n < 50 && window.__game.game.state !== 'finished'; n++) window.__game.simulate(0.1); });
    const { state: at, trucks } = await state(page);
    expect(at).toBe('finished');
    expect(trucks[0].lap, 'er på siste runde').toBe(2);
    await advance(page, 1.7);
    expect((await events(page))['fjord-1']).toMatchObject({ tries: 1, stars: trucks[0].place === 1 ? 3 : trucks[0].place === 2 ? 2 : 1 });
    await button(page, 'close').click();
    await expect(page.locator('#menu')).toBeVisible();
    expect(await page.evaluate(() => window.__game.host.assists.length && window.__game.host.plan)).toBe(null);
  });

  test('etter det første tapet går «Prøv igjen» innom kortet, der hjelpen tilbys', async ({ page }) => {
    await store(page, KEY, unlocked());
    await open(page);
    await startEvent(page, 'fjord-4');
    await toRacing(page);
    await finish(page, { winner: 1 });
    await press(page, 'Enter');
    await expect(title(page)).toHaveText('Kaptein Makrell');
    await expect(page.locator('#campaign .help .offer')).toContainText('Prøv hjelp');
    await expect(at(page)).toHaveText(/^START/);
    await press(page, 'Enter');
    await toRacing(page);
    await finish(page, { winner: 1 });
    await press(page, 'Enter'); // ett tilbud er nok
    expect((await state(page)).state).toBe('countdown');
  });
});

test.describe('Medspilleren', () => {
  const two = () => saveOf(figure({ events: raced(1, 1, 1) }), figure({ id: 'b', figure: 'ugle', lvl: 2, help: 0, earned: 50, look: { truck: 'glefs', color: 'rosa' }, owned: ['farge:rosa'], events: raced(1, 1, 1) }));

  test('to kontrollere, to ruter og hver sin truck, og begge får stjernene og premien', async ({ page }) => {
    await mockGamepads(page);
    await store(page, KEY, two());
    await open(page);
    await page.evaluate(() => {
      window.__buzz = [];
      for (const i of [0, 1]) window.__pads.connect(i, { vibrationActuator: { playEffect: async () => window.__buzz.push(i) } });
    });
    await press(page, 'c');
    await press(page, 'Enter'); // reven
    await page.locator('#campaign [data-id="fjord-4"]').click();
    await expect(page.locator('#campaign .join')).toHaveText('Bli medKontroller 2');
    await button(page, 'mate').click();
    await expect(page.locator('#campaign .mate')).toContainText('Ugle');
    expect(await colorOf(page, '#campaign .mate .side')).toBe(ROSA);
    // Figuren byttes til en gjest og tilbake.
    await button(page, 'mateFigure').click();
    await expect(page.locator('#campaign .mate')).toContainText('Gjest');
    await button(page, 'mateFigure').click();
    await expect(page.locator('#campaign .mate')).toContainText('Ugle');

    await button(page, 'start').click();
    let s = await state(page);
    expect(s.trucks).toHaveLength(3);
    expect(s.net.aiSlots).toBe(1);
    await expect(page.locator('.vp')).toHaveCount(2);
    expect([await colorOf(page, '.vp0'), await colorOf(page, '.vp1')]).toEqual([RED, ROSA]);
    expect(await rider(page, 1)).toEqual({ model: 5, look: { color: 'rosa', skin: null, flame: null } });
    await expect(page.locator('.rc-list')).toContainText('Kaptein Makrell');
    expect(await page.evaluate(() => window.__game.host.plan.ais[0].level)).toBeCloseTo(-0.8 + 0.2, 5); // litt sterkere mot to

    // Hver kontroller styrer sin egen, og bare den vibrerer.
    await toRacing(page);
    await padSet(page, 1, BTN.R2, 1);
    await advance(page, 1);
    s = await state(page);
    expect([s.trucks[0].speed < 1, s.trucks[1].speed > 5]).toEqual([true, true]);
    await padSet(page, 1, BTN.R2, 0);
    await padSet(page, 0, BTN.R2, 1);
    await advance(page, 1);
    expect((await state(page)).trucks[0].speed).toBeGreaterThan(5);
    await padSet(page, 0, BTN.R2, 0);
    for (const i of [0, 1]) {
      await page.evaluate((truck) => { window.__game.simulate(1); window.__buzz.length = 0; window.__game.game.events.push({ type: 'finish', truck }); window.__game.simulate(1 / 60); }, i);
      expect(new Set(await page.evaluate(() => window.__buzz)), `vibrasjon til truck ${i}`).toEqual(new Set([i]));
    }

    // Medspilleren vinner foran bossen, og spilleren er sist.
    await page.evaluate(() => { window.__game.game.trucks[1].score = 9; });
    await finish(page, { winner: 1, coins: 20 });
    await expect(title(page)).toHaveText('Dere slo Kaptein Makrell!');
    await expect(page.locator('#campaign .points .mate')).toContainText('Ugle +229');
    const [rev, ugle] = await profiles(page);
    expect(rev).toMatchObject({ earned: 100 + 20 + 120 + 100, events: { 'fjord-4': { stars: 3, tries: 1 } } });
    expect(ugle).toMatchObject({ lvl: 2, earned: 50 + 9 + 120 + 100, events: { 'fjord-4': { stars: 3, tries: 1 } } });

    // Reven ser premien nå, og ugla når hun selv åpner kampanjen.
    await press(page, 'Enter');
    await expect(title(page)).toHaveText('Du vant en ny truck!');
    await press(page, 'Enter');
    await expect(at(page)).toHaveText(/^Neste verdenHøstskogen/);
    await button(page, 'figures').click();
    await page.locator('#campaign [data-id="b"]').click();
    await expect(title(page)).toHaveText('Du vant en ny truck!');
    // Når kampanjen er lukket, er alt som før.
    await button(page, 'close').click();
    await expect(page.locator('#menu .slot:not(.empty)')).toHaveCount(2);
    await startEvent2(page, 'fjord-1');
    await expect(page.locator('.vp')).toHaveCount(1);
  });

  // Åpner et løp når det er flere figurer å velge mellom og flere verdener er åpne.
  async function startEvent2(page, id) {
    await press(page, 'c');
    await press(page, 'Enter');
    await page.locator('#campaign .world[data-id="fjord"]').click();
    await page.locator(`#campaign [data-id="${id}"]`).click();
    await press(page, 'Enter');
  }

  test('en gjest på tastaturet: egne taster til begge, og bare spilleren får stjerner', async ({ page }) => {
    await store(page, KEY, REV);
    await open(page);
    await press(page, 'c');
    await page.locator('#campaign [data-id="fjord-1"]').click();
    await expect(page.locator('#campaign .join')).toContainText('Piltaster + høyre ⇧');
    await button(page, 'mate').click();
    await expect(page.locator('#campaign .mate')).toContainText('Gjest');
    await press(page, 'Enter');
    expect((await state(page)).trucks).toHaveLength(5);
    await toRacing(page);
    await page.keyboard.down('ArrowUp');
    await advance(page, 1);
    let s = await state(page);
    expect([s.trucks[0].speed < 1, s.trucks[1].speed > 5]).toEqual([true, true]);
    await page.keyboard.up('ArrowUp');
    await page.keyboard.down('w');
    await advance(page, 1);
    s = await state(page);
    expect(s.trucks[0].speed).toBeGreaterThan(5);
    await page.keyboard.up('w');
    await finish(page, { winner: 1, coins: 5 });
    await expect(title(page)).toHaveText('Tre stjerner!');
    await expect(page.locator('#campaign .points .mate')).toHaveCount(0);
    expect(await profiles(page)).toMatchObject([{ earned: 100 + 5 + 120, events: { 'fjord-1': { stars: 3 } } }]);
    expect((await profiles(page))[0].events['fjord-1'].best).toEqual(expect.any(Number)); // laget vant

    // Medspilleren blir med videre til hen tas ut.
    await press(page, 'Enter');
    await expect(page.locator('#campaign .mate')).toContainText('Gjest');
    await button(page, 'mate').click();
    await press(page, 'Enter');
    expect((await state(page)).trucks).toHaveLength(1);
  });

  test('slås kontrolleren til medspilleren av, er hen ute til den er tilbake', async ({ page }) => {
    await mockApp(page);
    await store(page, KEY, REV);
    await openApp(page);
    const pads = async (...slots) => { await page.evaluate((slots) => window.__native('pads', slots.map((slot) => ({ slot, id: 'DualSense', a: [0, 0, 0, 0], b: Array(17).fill(0) }))), slots); await advance(page, 0.05); };
    await advance(page, 0.05);
    await page.locator('#menu [data-do="campaign"]').click();
    await page.locator('#campaign [data-id="fjord-1"]').click();
    await expect(page.locator('#campaign .join')).toHaveCount(0); // bare én å styre med
    await pads(0, 1);
    await button(page, 'mate').click();
    await expect(page.locator('#campaign .mate')).toContainText('Gjest');
    await pads(0);
    await expect(page.locator('#campaign .mate')).not.toContainText('Gjest');
    await pads(0, 1);
    await expect(page.locator('#campaign .mate')).toContainText('Gjest');
    await pads(0);
    await button(page, 'start').click();
    await expect(page.locator('.vp')).toHaveCount(1);
  });
});

test.describe('Vanlig spill', () => {
  const name = (page, i = 0) => page.locator('#menu .slot').nth(i).locator('strong');
  const next = (page, i = 0, d = 1) => page.locator('#menu .slot').nth(i).locator(`[data-do="truck"][data-d="${d}"]`).click();

  test('man blar i de frie, så Makrellen og så «Min truck» til hver figur, og fargen følger spilleren', async ({ page }) => {
    await store(page, KEY, saveOf(figure({ ...WON, ...DRESSED }), figure({ id: 'b', figure: 'sel', earned: 0 })));
    await open(page, { query: 'ai=1' });
    await advance(page, 0.05);
    expect(await colorOf(page, '#menu .slot')).toBe(RED);
    const seen = [];
    for (let i = 0; i < 12; i++) { seen.push(await name(page).textContent()); await next(page); await advance(page, 0.05); }
    // Storm er spiller 2 sin.
    expect(seen).toEqual(['Glød', 'Troll', 'Torden', 'Rabalder', 'Glefs', 'Berserk', 'Sirene', 'Tøffe', 'Trehorn', 'Makrellen', 'GlefsRev', 'Glød']);
    await next(page, 0, -1);
    await next(page, 0, -1);
    await advance(page, 0.05);
    await expect(name(page)).toHaveText('GlefsRev');
    expect(await colorOf(page, '#menu .slot')).toBe(ROSA);
    expect(await rider(page, 0)).toMatchObject({ model: 5, look: { color: 'rosa', skin: 'tiger', flame: 'bla' } });
    // Spiller 2 får verken samme truck eller lignende farge.
    for (let i = 0; i < 4; i++) { await next(page, 1); await advance(page, 0.05); }
    await expect(name(page, 1)).toHaveText('Berserk');
    await shot(page, 'oppsett-min-truck-1440x900');

    await page.reload();
    await page.waitForFunction(() => !!window.__game);
    await advance(page, 0.05);
    await expect(name(page)).toHaveText('GlefsRev');
    await press(page, 'Enter');
    expect(await rider(page, 0)).toMatchObject({ model: 5, look: { color: 'rosa', skin: 'tiger', flame: 'bla' } });
    expect([await colorOf(page, '.vp0'), await colorOf(page, '.vp1'), await colorOf(page, '.vp2')]).toEqual([ROSA, BLUE, '#4fd36a']);
    await toRacing(page);
    const list = page.locator('.rc-list li', { hasText: 'Spiller 1' });
    expect(await list.evaluate((el) => getComputedStyle(el).getPropertyValue('--c').trim())).toBe(ROSA);
    // På kartet er trucken også rosa.
    const pink = await page.evaluate(() => {
      const c = document.querySelector('.rc-map'), { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] === 0xff && data[i + 1] === 0x7f && data[i + 2] === 0xc4) n++;
      return n;
    });
    expect(pink).toBeGreaterThan(20);
    await finish(page);
    await expect(page.locator('#winner-text')).toHaveCSS('color', 'rgb(255, 127, 196)');
    expect(await colorOf(page, '#result-scores tr.first')).toBe(ROSA);
  });

  test('alle de åtte bosstruckene er med når de er vunnet, og kan kjøres i et vanlig løp', async ({ page }) => {
    await store(page, KEY, saveOf(through(8)));
    await open(page, { query: 'ai=4' });
    await page.keyboard.press('KeyP'); // alene, så alle er ledige
    await advance(page, 0.05);
    const seen = [];
    for (let i = 0; i < 18; i++) { seen.push(await name(page).textContent()); await next(page); await advance(page, 0.05); }
    expect([...seen].sort()).toEqual(TRUCKS.map((t) => t.name).sort());
    while (await name(page).textContent() !== 'Tallerkenen') { await next(page); await advance(page, 0.05); }
    await press(page, 'Enter');
    const models = await page.evaluate(() => window.__game.game.trucks.map((t) => t.model));
    expect(models[0]).toBe(17);
    expect(models.slice(1).every((m) => m < 10), 'botene kjører bare de frie').toBe(true);
  });

  test('uten fremgang er det bare de ti frie og plassens farger, og et gammelt valg av en låst truck gjelder ikke', async ({ page }) => {
    await store(page, SETUP, { trucks: { l0: MAKRELL, l1: 'min:borte' }, alone: true });
    await open(page, { query: 'ai=4' });
    await advance(page, 0.05);
    await expect(name(page)).toHaveText('Glød');
    const seen = new Set();
    for (let i = 0; i < 12; i++) { seen.add(await name(page).textContent()); await next(page); await advance(page, 0.05); }
    expect(seen.size).toBe(10);
    expect(await page.locator('#menu .slot').evaluateAll((all) => all.map((el) => getComputedStyle(el).getPropertyValue('--c').trim()))).toEqual([RED, BLUE, '#4fd36a', '#ffc83a', '#b678ff']);
  });
});

test.describe('Andre enheter', () => {
  test.describe.configure({ timeout: 300_000 });
  const wait = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 90_000 });
  async function openPage(browser, url, viewport) {
    const page = watch(await (await browser.newContext({ viewport })).newPage());
    await page.goto(url);
    await wait(page, () => !!window.__game);
    return page;
  }

  test('en fjernspiller ser på, forstyrrer ikke, og kan koble til midt i', async ({ browser }) => {
    const room = `k-${Date.now()}-f`, small = { width: 480, height: 300 };
    const host = await openPage(browser, `/?room=${room}&role=host&manual=1&ai=0`, { width: 640, height: 400 });
    const client = await openPage(browser, `/?room=${room}&role=client&manual=1`, small);
    await wait(host, () => window.__game.host.peers.size === 1);
    await wait(client, () => window.__game.client.status === 'lobby' && window.__game.client.slot !== null);
    await expect(client.locator('#menu')).toBeVisible();
    const setup = await host.evaluate(() => JSON.stringify(window.__game.host.setup));

    // Verten i kampanjeskjermene: fjernspilleren får beskjed, og kan ikke endre noe.
    await host.evaluate((v) => localStorage.setItem('monstertruck.kampanje.v1', v), JSON.stringify(unlocked()));
    await press(host, 'c');
    await wait(client, () => window.__game.client.status === 'campaign');
    await expect(client.locator('#menu')).toBeHidden();
    await expect(client.locator('#client-status')).toContainText('Verten spiller kampanjen');
    await expect(client.locator('#client-you')).toHaveText('');
    await host.locator('[data-id="fjord-4"]').click();
    await press(host, 'Enter');
    await host.evaluate(() => {
      const iv = setInterval(() => window.__game.simulate(1 / 20), 50);
      window.__stop = () => clearInterval(iv);
    });
    await expect(host.locator('.vp')).toHaveCount(1);
    await wait(client, () => window.__game.client.status === 'spectate' && window.__game.game.state !== 'menu');
    await expect(client.locator('.vp')).toHaveCount(2);
    await expect(client.locator('.rc-list')).toContainText('Kaptein Makrell');
    await expect(client.locator('.rc-badge')).toHaveText('Tilskuer');

    // En til kobler til midt i løpet.
    await wait(host, () => window.__game.game.state === 'racing');
    const late = await openPage(browser, `/?room=${room}&role=client&manual=1`, small);
    await wait(late, () => window.__game.client.status === 'spectate' && !!window.__game.client.cur);
    await expect(late.locator('.vp')).toHaveCount(2);
    await expect(late.locator('.rc-list')).toContainText('Kaptein Makrell');
    await expect(host.locator('.vp')).toHaveCount(1);
    expect(await host.evaluate(() => window.__game.host.slots.length)).toBe(2);

    await host.evaluate(() => window.__stop());
    await finish(host, { winner: 1 });
    await wait(client, () => window.__game.game.state === 'finished');
    await expect(client.locator('#winner-text')).toHaveText('Kaptein Makrell vant!');
    expect(await stored(client, RECORDS)).toBe(null);
    await expect(title(host)).toHaveText('Så nær!');

    // Tilbake til kortet og oppsettet: fjernspilleren er med i lobbyen igjen.
    await press(host, 'Escape');
    await wait(client, () => window.__game.client.status === 'campaign');
    await expect(client.locator('#results')).toBeHidden();
    await press(host, 'Escape');
    await expect(title(host)).toHaveText('Kartet');
    await press(host, 'Escape');
    await wait(client, () => window.__game.client.status === 'lobby' && window.__game.client.slot !== null);
    await expect(client.locator('#menu')).toBeVisible();
    expect(await host.evaluate(() => JSON.stringify(window.__game.host.setup))).toBe(setup);
    for (const p of [host, client, late]) expect(p.errors).toEqual([]);
  });

  test('en telefon som kobler til midt i, tar verken løpet, plassen eller kampanjemerket, og eldre apper slipper bildet', async ({ context }) => {
    const host = watch(await context.newPage());
    await mockApp(host);
    await store(host, KEY, unlocked());
    await openApp(host);
    await host.evaluate(() => { window.__native('hosting', true, null, 'ABC234'); window.__native('peer', 1, true); });
    await advance(host, 0.05);
    await startEvent(host, 'fjord-4');
    await toRacing(host);
    const lobbies = () => host.evaluate(() => window.__posts.splice(0).filter((m) => m.c === 'send' && m.to === 1).map((m) => JSON.parse(m.text)).filter((m) => m.t === 'lobby'));
    await lobbies();
    await host.evaluate(() => { window.__native('peer', 2, true); window.__native('data', 2, JSON.stringify({ t: 'pad' })); });
    await advance(host, 0.05);
    const during = await lobbies();
    expect(during.length).toBeGreaterThan(0);
    for (const m of during) expect(m).toMatchObject({ you: -1, state: 'racing', camp: { boss: 'makrell' } });

    // Avbrutt: først den vanlige menytilstanden, som en eldre app kjenner, så kampanjen.
    await press(host, 'Escape');
    expect((await lobbies()).map((m) => m.state)).toEqual(['menu', 'campaign']);
    await press(host, 'Enter');
    expect(await host.evaluate(() => window.__game.host.slots[0])).toMatchObject({ kind: 'local', k: 0 });
    expect(host.errors).toEqual([]);
  });

  test('meldinger fra en fjernspiller endrer verken kampanjen eller oppsettet', async ({ context }) => {
    const host = watch(await context.newPage());
    await mockApp(host);
    await store(host, KEY, REV);
    await openApp(host);
    await host.evaluate(() => { window.__native('hosting', true, null, 'ABC234'); window.__native('peer', 1, true); });
    await advance(host, 0.05);
    await press(host, 'c');
    const look = () => host.evaluate(() => JSON.stringify([window.__game.host.setup, window.__game.host.ai, window.__game.host.lvl, window.__game.campaign.truck, window.__game.game.state]));
    const before = await look();
    await host.evaluate(() => {
      for (const m of [{ t: 'set', set: { laps: 5 } }, { t: 'ai', n: 3, lvl: 2 }, { t: 'truck', d: 1 }, { t: 'start' }, { t: 'nav', d: 'ok' }, { t: 'menu' }]) window.__native('data', 1, JSON.stringify(m));
    });
    await advance(host, 0.05);
    expect(await look()).toBe(before);
    await expect(title(host)).toHaveText('Fjorden');
    expect(host.errors).toEqual([]);
  });
});

test.describe('Appen', () => {
  test.use({ hasTouch: true });

  for (const [width, height] of [[667, 375], [844, 390]]) {
    test(`«Start på nytt» på ${width}×${height} krever to trykk, og vises ikke i et vanlig løp`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await mockApp(page);
      await store(page, KEY, unlocked());
      await openApp(page, 'ai=2');
      await advance(page, 0.05);
      await page.locator('#menu [data-do="start"]').first().tap();
      await toRacing(page);
      await expect(page.locator('#quit')).toBeVisible();
      await expect(page.locator('#restart')).toBeHidden();
      await press(page, 'Escape');

      await startEvent(page, 'fjord-4');
      await advance(page, 0.5);
      await expect(page.locator('#intro-again')).toBeHidden(); // knappen står øverst i stedet
      await toRacing(page);
      await shot(page, `lop-app-${width}x${height}`);
      const restart = page.locator('#restart');
      await restart.tap();
      await advance(page, 0.05);
      await expect(restart).toHaveText('Trykk igjen for ny start');
      expect((await state(page)).state).toBe('racing');
      // Ett trykk på hver av knappene er ikke to trykk på den ene, og ingen av dem ligger over noe annet.
      await page.locator('#quit').tap();
      await advance(page, 0.05);
      await expect(restart).toHaveText('Start på nytt');
      expect((await state(page)).state).toBe('racing');
      const covered = await page.evaluate(() => {
        const box = (e) => e.getBoundingClientRect(), bar = box(document.querySelector('#appbar'));
        return [...document.querySelectorAll('.vp .place, .vp .card, .vp .kmh, #touch .tb, #touch .steer')].filter((e) => {
          const r = box(e);
          return e.checkVisibility() && Math.min(r.right, bar.right) - Math.max(r.left, bar.left) > 1 && Math.min(r.bottom, bar.bottom) - Math.max(r.top, bar.top) > 1;
        }).map((e) => e.className);
      });
      expect(covered).toEqual([]);
      await restart.tap();
      await advance(page, 0.05);
      await restart.tap();
      await advance(page, 0.05);
      expect(await state(page)).toMatchObject({ state: 'countdown', net: { seed: 263 } });
      expect((await events(page))['fjord-4']).toBeUndefined();
    });
  }

  test('med berøring på 844×390, og «Avslutt» går til løpskortet', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await mockApp(page);
    await store(page, KEY, REV);
    await openApp(page, 'ai=2');
    await advance(page, 0.05);
    const tap = async (what) => { await page.locator(`#campaign [data-do="${what}"]`).first().tap(); await advance(page, 0.05); };
    await page.locator('#menu [data-do="campaign"]').tap();
    await expect(title(page)).toHaveText('Fjorden');
    await page.locator('#campaign [data-id="fjord-1"]').tap();
    await tap('start');
    await advance(page, 1);
    await expect(page.locator('#touch')).toBeVisible();
    await expect(page.locator('#intro-hint')).toBeVisible();
    await shot(page, 'intro-app-844x390');
    await toRacing(page);
    await page.locator('#quit').tap();
    await advance(page, 0.05);
    await page.locator('#quit').tap();
    await advance(page, 0.05);
    await expect(title(page)).toHaveText('Geitostrundkjøringa');
    await expect(page.locator('#touch')).toBeHidden();
    expect((await events(page))['fjord-1']).toBeUndefined();

    await tap('start');
    await toRacing(page);
    await finish(page, { coins: 22, wait: 1.3 });
    await expect(title(page)).toHaveText('Tre stjerner!');
    await tap('next'); // tommelen som traff rett etter mål
    await expect(title(page)).toHaveText('Tre stjerner!');
    await advance(page, 0.4);
    await shot(page, 'resultat-app-844x390');
    await tap('next');
    await expect(title(page)).toHaveText('Fjordsløyfa');
    await tap('back');
    await tap('map');
    await tap('close');
    await expect(page.locator('#menu')).toBeVisible();
  });

  test('fra tom lagring, gjennom Fjorden og inn i det første løpet i Høstskogen med bare berøring på 844×390', async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 844, height: 390 });
    await mockApp(page);
    await openApp(page);
    await advance(page, 0.05);
    const tap = async (selector) => { await page.locator(`#campaign ${selector}`).first().tap(); await advance(page, 0.05); };
    await page.locator('#menu [data-do="campaign"]').tap();
    await advance(page, 0.05);
    await tap('[data-id="sel"]');
    await expect(title(page)).toHaveText('Fjorden');
    await tap('.card.next');
    await tap('[data-do="help"][data-i="2"]'); // kjørehjelpen kjører, så det første løpet går på ekte uten kontroller
    await tap('.main');
    await expect(page.locator('#touch')).toBeVisible();
    await toRacing(page);
    for (let i = 0; i < 40 && (await state(page)).state !== 'finished'; i++) await page.evaluate(() => { for (let n = 0; n < 50 && window.__game.game.state !== 'finished'; n++) window.__game.simulate(0.1); });
    await advance(page, 1.7);
    expect((await events(page))['fjord-1']).toMatchObject({ tries: 1 });
    for (const name of ['Fjordsløyfa', 'Fjordraketten', 'Kaptein Makrell']) {
      await tap('.main');
      await expect(title(page)).toHaveText(name);
      await tap('.main');
      await toRacing(page);
      await finish(page, { coins: 30 });
    }
    await expect(title(page)).toHaveText('Du slo Kaptein Makrell!');
    while (await page.locator('#campaign .onward').count() === 0) await tap('.main'); // premiene
    await expect(page.locator('#campaign .cleared')).toContainText('Høstskogen er åpen nå');
    await tap('.main');
    await expect(title(page)).toHaveText('Høstskogen');
    await tap('[data-do="map"]');
    await expect(title(page)).toHaveText('Kartet');
    await tap('.world.next');
    await expect(title(page)).toHaveText('Høstskogen');
    await tap('.card.next');
    await expect(title(page)).toHaveText('Gresskarrundkjøringa');
    await tap('.main');
    await expect(page.locator('#campaign')).toBeHidden();
    expect(await state(page)).toMatchObject({ state: 'countdown', net: { seed: 4 } });
  });

  test('fra figurvalget, over bossen og hjem til oppsettet med bare berøring på 844×390', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 844, height: 390 });
    await mockApp(page);
    await store(page, KEY, BUILD2.replace('"fjord-4":{"stars":3,"tries":2,"best":89.4}', '"fjord-4":{"stars":1,"tries":1}'));
    await store(page, SETUP, { setup: { biome: 'by', seed: 14, deal: 3, laps: 3 }, ai: 2, lvl: 2, trucks: { l0: 7 } });
    await openApp(page, 'ai=2&lvl=2');
    await advance(page, 0.05);
    const setup = () => page.evaluate((k) => [localStorage.getItem(k), window.__game.host.ai, window.__game.host.lvl, JSON.stringify(window.__game.host.setup), [...window.__game.host.off].join()], SETUP);
    const before = await setup();
    const tap = async (selector) => { await page.locator(`#campaign ${selector}`).first().tap(); await advance(page, 0.05); };
    await page.locator('#menu [data-do="campaign"]').tap();
    await advance(page, 0.05);
    await expect(title(page)).toHaveText('Hvem er du?');
    await shot(page, '1-figurvalg');
    await tap('[data-id="rev"]');
    await expect(title(page)).toHaveText('Fjorden');
    await shot(page, '2-kapittel');
    await tap('[data-id="fjord-4"]');
    await shot(page, '3-lopskort-boss');

    // Truckene, og garasjen med et kjøp.
    await tap('[data-do="trucks"]');
    await shot(page, '4-velg-truck');
    await tap('[data-id="troll"]');
    await tap('[data-id="done"]');
    await expect(title(page)).toHaveText('Kaptein Makrell');
    await tap('[data-do="back"]');
    await tap('[data-do="garage"]');
    await tap('[data-id="bla"]'); // en flamme
    await expect(page.locator('#campaign .item.armed')).toContainText('Kjøp for');
    await tap('[data-id="bla"]');
    await expect(page.locator('#campaign .sum')).toHaveText('393 poeng');
    await tap('[data-id="color"]');
    await tap('[data-do="sheet"][data-d="1"]');
    await tap('[data-id="rosa"]');
    await tap('[data-id="rosa"]');
    await expect(page.locator('#campaign .sum')).toHaveText('93 poeng');
    await shot(page, '5-garasje');
    await tap('[data-do="back"]');
    await tap('[data-id="fjord-4"]');
    await tap('[data-do="start"]');
    await toRacing(page);
    await shot(page, '6-lop');
    await finish(page, { coins: 22 });
    await expect(title(page)).toHaveText('Du slo Kaptein Makrell!');
    await shot(page, '7-resultat');
    await tap('[data-do="next"]');
    await expect(title(page)).toHaveText('Du vant en ny truck!');
    await shot(page, '8-premie');
    await tap('[data-do="next"]');
    await expect(title(page)).toHaveText('Du vant et nytt mønster!');
    await shot(page, '9-premie-monster');
    await tap('[data-do="next"]');
    await expect(page.locator('#campaign .cleared')).toContainText('Du har klart Fjorden!');
    await shot(page, '10-kapittel-klart');
    await tap('.cleared [data-do="close"]');
    await expect(page.locator('#campaign')).toBeHidden();
    await expect(page.locator('#menu')).toBeVisible();
    expect(await setup()).toEqual(before);
    await shot(page, '11-oppsettet');

    // Makrellen og «Min truck» er med når barnet blar her.
    const next = page.locator('#menu .slot').first().locator('[data-do="truck"][data-d="1"]'), names = [];
    for (let i = 0; i < 12; i++) { names.push(await page.locator('#menu .slot strong').first().textContent()); await next.tap(); await advance(page, 0.05); }
    expect(names).toContain('Makrellen');
    expect(names).toContain('TrollRev');
    while ((await page.locator('#menu .slot strong').first().textContent()) !== 'TrollRev') { await next.tap(); await advance(page, 0.05); }
    await shot(page, '12-oppsettet-min-truck');
  });

  test('to spillere på 844×390: løpskortet, to ruter og resultatet', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await mockApp(page);
    await store(page, KEY, saveOf(figure({ ...DRESSED, events: raced(3, 1, 1) }), figure({ id: 'b', figure: 'ugle', help: 1, look: { truck: 'troll', color: 'turkis' }, owned: ['farge:turkis'], events: raced(1, 1, 1) })));
    await openApp(page);
    await page.evaluate(() => window.__native('pads', [0, 1].map((slot) => ({ slot, id: 'DualSense', a: [0, 0, 0, 0], b: Array(17).fill(0) }))));
    await advance(page, 0.05);
    const tap = async (selector) => { await page.locator(`#campaign ${selector}`).first().tap(); await advance(page, 0.05); };
    await page.locator('#menu [data-do="campaign"]').tap();
    await advance(page, 0.05);
    await shot(page, '13-hvem-skal-kjore');
    await tap('[data-id="a"]');
    await tap('[data-id="fjord-1"]');
    await shot(page, '14-lopskort-bli-med');
    await tap('[data-do="mate"]');
    await shot(page, '15-lopskort-medspiller');
    await tap('[data-do="back"]');
    await tap('[data-id="fjord-4"]');
    await shot(page, '16-lopskort-boss-medspiller');
    await tap('[data-do="start"]');
    await toRacing(page);
    await expect(page.locator('.vp')).toHaveCount(2);
    await shot(page, '17-lop-medspiller');
    expect(await page.evaluate(() => window.__game.host.assists.map(Boolean))).toEqual([false, true, false]); // hver sin kjørehjelp
    await finish(page, { winner: 1, coins: 12 });
    await expect(page.locator('#campaign .points .mate')).toContainText('Ugle');
    await shot(page, '18-resultat-medspiller');
  });

  test('er localStorage tømt, kommer fremgangen fra kopien i Swift, og alt som lagres sendes dit', async ({ page }) => {
    await mockApp(page);
    await page.addInitScript((text) => { if (!sessionStorage.getItem('monstertruck-bro-lagret')) window.__saved = text; }, JSON.stringify(saveOf(figure({ ...WON }))));
    await openApp(page);
    // Trucken er der i vanlig spill før kampanjen er åpnet.
    expect(await page.evaluate(() => window.__game.campaign.choices().map((c) => c.wish))).toContain(MAKRELL);
    expect(await profiles(page)).toMatchObject([{ id: 'a', figure: 'rev', seen: WON.seen }]);
    await advance(page, 0.05);
    await page.locator('#menu [data-do="campaign"]').click();
    await expect(title(page)).toHaveText('Kartet');
    await page.locator('#campaign .world[data-id="fjord"]').click();
    await page.locator('#campaign [data-id="fjord-1"]').click();
    await page.locator('#campaign [data-do="lvl"][data-i="1"]').click();
    const saves = () => page.evaluate(() => window.__posts.filter((m) => m.c === 'save').map((m) => m.text));
    expect((await saves()).at(-1)).toBe(await page.evaluate((k) => localStorage.getItem(k), KEY));
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForFunction(() => !!window.__game);
    expect(await profiles(page)).toMatchObject([{ id: 'a', lvl: 1, events: { 'fjord-4': { stars: 3 } } }]);
  });

  test('to telefoner som kontrollere: medspilleren har sin egen rute, truck og plass på telefonen', async ({ page }) => {
    await mockApp(page);
    await store(page, KEY, REV);
    await openApp(page);
    await page.evaluate(() => {
      window.__native('hosting', true, null, 'ABC234');
      for (const id of [1, 2]) { window.__native('peer', id, true); window.__native('data', id, JSON.stringify({ t: 'pad', v: 1 })); }
    });
    const from = async (id, msg) => { await page.evaluate(([id, text]) => window.__native('data', id, text), [id, JSON.stringify(msg)]); await advance(page, 0.3); };
    const status = (id) => page.evaluate((id) => window.__posts.filter((m) => m.c === 'send' && m.to === id).map((m) => JSON.parse(m.text)).filter((m) => m.t === 'padst').at(-1), id);
    await advance(page, 0.05);
    await page.locator('#menu [data-do="campaign"]').click();
    await page.locator('#campaign [data-id="fjord-1"]').click();
    await expect(page.locator('#campaign .join')).toHaveText('Bli medTelefon');
    await button(page, 'mate').click();
    await advance(page, 0.3);
    expect(await status(1)).toMatchObject({ st: 'menu', slot: 0 });
    const before = await status(2);
    expect(before).toMatchObject({ st: 'menu', slot: 1 });
    // Hver telefon blar i sin egen truck.
    const own = await page.locator('#campaign .truck strong').textContent();
    await from(2, { t: 'truck', d: 1 });
    expect((await status(2)).m).not.toBe(before.m);
    await expect(page.locator('#campaign .truck strong')).toHaveText(own);
    await from(1, { t: 'truck', d: 1 });
    await expect(page.locator('#campaign .truck strong')).not.toHaveText(own);

    await from(2, { t: 'nav', d: 'ok' });
    expect(await page.evaluate(() => window.__game.host.slots.slice(0, 2))).toMatchObject([{ kind: 'peer', id: 1, pad: true }, { kind: 'peer', id: 2, pad: true }]);
    await expect(page.locator('.vp')).toHaveCount(2);
    await toRacing(page);
    for (let n = 1; n <= 4; n++) { // en telefon som tier i et halvt sekund, slipper gassen
      await page.evaluate((n) => window.__native('data', 2, JSON.stringify({ t: 'in', k: n, th: 1, st: 0, br: 0, jp: false, jn: 0 })), n);
      await advance(page, 0.25);
    }
    const s = await state(page);
    expect([s.trucks[0].speed < 1, s.trucks[1].speed > 5]).toEqual([true, true]);
    expect(await status(2)).toMatchObject({ st: 'racing', slot: 1 });
  });

  test('telefonene viser fargen til sin egen truck, også når den ikke er plassens', async ({ page }) => {
    await mockApp(page);
    await store(page, KEY, { ...REV, profiles: [{ ...REV.profiles[0], look: { truck: 'glefs', color: 'bla' } }] });
    await openApp(page);
    await page.evaluate(() => {
      window.__native('hosting', true, null, 'ABC234');
      for (const id of [1, 2]) { window.__native('peer', id, true); window.__native('data', id, JSON.stringify({ t: 'pad', v: 1 })); }
    });
    const color = (id) => page.evaluate((id) => window.__posts.filter((m) => m.c === 'send' && m.to === id).map((m) => JSON.parse(m.text)).filter((m) => m.t === 'padst').at(-1).c, id);
    await advance(page, 0.05);
    await page.locator('#menu [data-do="campaign"]').click();
    await page.locator('#campaign [data-id="fjord-1"]').click();
    await button(page, 'mate').click();
    await advance(page, 0.3);
    expect([await color(1), await color(2)]).toEqual(['bla', 'rod']); // blå er tatt av den første
    await page.evaluate(() => window.__native('data', 2, JSON.stringify({ t: 'nav', d: 'ok' })));
    await toRacing(page);
    await advance(page, 0.1);
    expect([await color(1), await color(2)]).toEqual(['bla', 'rod']);
  });

  test('«Bli med» rett etter at kontroller 2 falt ut, stopper ikke spillet', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await mockApp(page);
    await store(page, KEY, REV);
    await openApp(page);
    await page.evaluate(() => window.__native('pads', [0, 1].map((slot) => ({ slot, id: 'DualSense', a: [0, 0, 0, 0], b: Array(17).fill(0) }))));
    await advance(page, 0.05);
    await page.locator('#menu [data-do="campaign"]').click();
    await page.locator('#campaign [data-id="fjord-1"]').click();
    await expect(page.locator('#campaign .join')).toHaveText('Bli medKontroller 2');
    await page.evaluate(() => {
      window.__game.input.pads[1] = null; // borte, men knappen står der til neste tegning
      window.__native('pads', [{ slot: 0, id: 'DualSense', a: [0, 0, 0, 0], b: Array(17).fill(0) }]);
      document.querySelector('#campaign [data-do="mate"]').click();
    });
    await advance(page, 0.3);
    await expect(page.locator('#campaign .join')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('en klient i appen har ikke knappen', async ({ page }) => {
    await mockApp(page);
    await openApp(page, 'role=client&join=x&code=ABC234');
    await page.evaluate(() => {
      window.__native('hello', 1);
      window.__native('data', 0, JSON.stringify({ t: 'lobby', you: 0, n: 1, state: 'menu', ai: 0, lvl: 1, set: { biome: null, seed: null, deal: 1, laps: 3 }, trucks: [0] }));
    });
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#menu [data-do="campaign"]')).toBeHidden();
  });

  test('en telefon som kontroller styrer skjermene og kjører', async ({ context }) => {
    const host = watch(await context.newPage()), phone = watch(await context.newPage());
    await host.setViewportSize({ width: 1024, height: 768 });
    await phone.setViewportSize({ width: 844, height: 390 });
    await mockApp(host);
    await store(host, KEY, REV);
    await openApp(host);
    await host.locator('[data-tap="near"]').click();
    await host.locator('[data-near="share"]').click();
    await host.locator('[data-near="close"]').click();
    await advance(host, 0.05);
    await mockApp(phone, { device: 'a' });
    await phone.goto('/?manual=1&app&role=pad&join=vert&code=ABC234');
    await host.waitForFunction(() => [...window.__game.host.peers.values()].some((p) => p.pad));
    await host.locator('#menu [data-do="campaign"]').click();
    await advance(host, 0.3);
    const nav = async (d) => { await phone.locator(`.menu [data-nav="${d}"]`).tap(); await advance(host, 0.3); };
    await expect(phone.locator('#pad')).toHaveAttribute('data-view', 'menu');

    // Opp til «Kart», ned igjen og inn på løpet.
    await nav('up');
    await expect(at(host)).toHaveText(/^Kart/);
    await nav('down');
    await nav('ok');
    await expect(title(host)).toHaveText('Geitostrundkjøringa');
    const truck = host.locator('#campaign .truck strong'), before = await truck.textContent();
    await phone.locator('[data-truck="1"]').tap();
    await expect(truck).not.toHaveText(before);
    await advance(host, 0.3);
    await expect(phone.locator('.truck b')).toHaveText(await truck.textContent());

    await nav('ok');
    await expect.poll(async () => (await state(host)).state).toBe('countdown');
    expect(await host.evaluate(() => window.__game.host.slots[0])).toMatchObject({ kind: 'peer', pad: true });
    await expect(host.locator('.vp')).toHaveCount(1);
    await expect(host.locator('#touch')).toBeHidden();
    await toRacing(host);
    await expect(phone.locator('#pad')).toHaveAttribute('data-view', 'race');
    const b = await phone.locator('#touch .gas').boundingBox();
    await phone.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await phone.mouse.down();
    await host.waitForFunction(() => window.__game.host.peers.get(1).input.throttle === 1);
    await advance(host, 1);
    expect((await state(host)).trucks[0].speed).toBeGreaterThan(5);
    await phone.mouse.up();

    // «Tilbake» avbryter til løpskortet. Så et helt løp og videre fra resultatet.
    await host.evaluate(() => window.__native('data', 1, JSON.stringify({ t: 'nav', d: 'back' })));
    await advance(host, 0.3);
    await expect(title(host)).toHaveText('Geitostrundkjøringa');
    await nav('ok');
    await toRacing(host);
    await finish(host, { wait: 2 });
    await expect(phone.locator('#pad')).toHaveAttribute('data-view', 'menu');
    await nav('ok');
    await expect(title(host)).toHaveText('Fjordsløyfa');

    // Går telefonen, er det vertens egen plass som kjører.
    await phone.close();
    await host.waitForFunction(() => window.__game.host.peers.size === 0);
    await host.locator('#campaign [data-do="start"]').click();
    expect(await host.evaluate(() => window.__game.host.slots[0])).toMatchObject({ kind: 'local', k: 0 });
    for (const p of [host, phone]) expect(p.errors).toEqual([]);
  });
});

for (const app of [false, true]) {
  for (const [width, height] of [[667, 375], [1440, 900]]) {
    const where = `${app ? 'i appen' : 'på nett'} i ${width}x${height}`;
    test(`varselet fra bossen synes i ruta ${where}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await store(page, KEY, unlocked());
      if (app) { await mockApp(page); await openApp(page); } else await open(page);
      await startEvent(page, 'fjord-4');
      await advance(page, 1);
      await expect(page.locator('#intro-hint')).toContainText('Kjør ved siden av ham');
      await shot(page, `intro-boss-${app ? 'app' : 'nett'}-${width}x${height}`);
      await toRacing(page);
      // Bossen leder, og spilleren ligger rett bak.
      const found = await page.evaluate(() => {
        const g = window.__game, pop = document.querySelector('#pop-0');
        g.teleport(1, 160); g.teleport(0, 130);
        for (let i = 0; i < 60 * 8; i++) {
          g.simulate(1 / 60);
          if (!pop.textContent.includes('tran')) continue;
          for (const a of pop.getAnimations()) { a.pause(); a.currentTime = 400; }
          g.advance(0);
          return true;
        }
        return false;
      });
      expect(found).toBe(true);
      const got = await page.evaluate(() => {
        const r = document.querySelector('#pop-0 b').getBoundingClientRect(), hit = (a) => a && a.checkVisibility() && ((b) => b.width && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top)(a.getBoundingClientRect());
        return {
          text: document.querySelector('#pop-0 b').textContent, opacity: Number(getComputedStyle(document.querySelector('#pop-0')).opacity), size: r.height,
          inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
          covers: ['.vp0 .card', '.vp0 .place', '#appbar', '#touch .gas', '#touch .steer'].filter((s) => hit(document.querySelector(s))),
        };
      });
      await shot(page, `varsel-${app ? 'app' : 'nett'}-${width}x${height}`);
      expect(got).toMatchObject({ text: 'Nå søler han tran!', opacity: 1, inside: true, covers: [] });
      expect(got.size).toBeGreaterThan(18);
      await page.evaluate(() => window.__game.advance(1.3));
      expect((await state(page)).oils, 'tranen kommer rett etter').toBeGreaterThan(0);
    });
  }
}
