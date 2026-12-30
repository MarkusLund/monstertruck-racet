import { test, expect } from '@playwright/test';
import { open } from './helpers.js';
import { mockApp, openApp } from './app-helpers.js';

// Kampanjeskjermene (src/campaignscreen.js) med faste visninger, uten reglene og lagringen. Med SHOTS=mappe tas det bilder.
const SHOTS = process.env.SHOTS;
const SIZES = [[667, 375], [844, 390], [1024, 768], [768, 1024], [1440, 900]];

const card = (n, type, typeName, name, seed, over = {}) => ({ id: `fjord-${n}`, type, typeName, name, seed, laps: 2, stars: 0, maxStars: 3, open: false, next: false, ...over });
const CHAPTER = {
  screen: 'chapter', name: 'Fjorden', points: 240, stars: 5, maxStars: 12, note: null,
  cards: [
    card(1, 'race', 'Løp', 'Geitostrundkjøringa', 407, { stars: 3, open: true }),
    card(2, 'coins', 'Myntjakt', 'Fjordsløyfa', 55, { stars: 2, open: true }),
    card(3, 'race', 'Løp', 'Fjordraketten', 183, { open: true, next: true }),
    card(4, 'boss', 'Boss', 'Kaptein Makrell', 263, { truck: 6 }),
  ],
};
const EVENT = {
  screen: 'event', id: 'fjord-2', type: 'coins', typeName: 'Myntjakt', name: 'Fjordsløyfa', seed: 55, laps: 2, stars: 2, best: '1:23,4', lvl: 0, softer: true,
  goals: [{ stars: 1, text: 'Kom i mål', done: true }, { stars: 2, text: 'Ta 15 mynter', done: true }, { stars: 3, text: 'Ta 30 mynter', done: false }],
  truck: { model: 0, name: 'Glød' }, boss: null,
};
const BOSS_GOALS = [{ stars: 1, text: 'Kom i mål', done: true }, { stars: 3, text: 'Slå Kaptein Makrell', done: false }];
const BOSS_EVENT = {
  ...EVENT, id: 'fjord-4', type: 'boss', typeName: 'Boss', name: 'Kaptein Makrell', seed: 263, stars: 1, best: null, goals: BOSS_GOALS, truck: { model: 4, name: 'Rabalder' },
  boss: { name: 'Kaptein Makrell', truck: 6, intro: 'Jeg fikk en gang en fisk så stor som en buss! Nesten, i hvert fall.', trait: 'Søler tran på veien når han leder.', tip: 'Kjør ved siden av ham, ikke rett bak.' },
};
const RESULT = {
  screen: 'result', type: 'coins', title: 'Tre stjerner!', stars: 3, before: 1, softer: false, main: 'next', next: true, boss: null,
  goals: EVENT.goals.map((g) => ({ ...g, done: true })), points: 114, total: 354, parts: [{ label: 'Mynter', n: 34 }, { label: 'Nye stjerner', n: 80 }],
};
const LOST = {
  ...RESULT, type: 'boss', title: 'Så nære!', stars: 1, before: 1, softer: true, main: 'retry', next: false, goals: BOSS_GOALS, points: 12, total: 366, parts: [{ label: 'Mynter', n: 12 }],
  boss: { name: 'Kaptein Makrell', truck: 6, says: 'For et løp! Du er velkommen tilbake når du vil. Jeg tar med vafler.', beaten: false },
};
const WON = {
  ...LOST, title: 'Du slo Kaptein Makrell!', stars: 3, softer: false, main: 'next', next: false, goals: BOSS_GOALS.map((g) => ({ ...g, done: true })), points: 210, total: 576,
  parts: [{ label: 'Mynter', n: 30 }, { label: 'Nye stjerner', n: 80 }, { label: 'Første seier', n: 100 }],
  boss: { ...LOST.boss, says: 'Du slo meg! Så fort har ingen kjørt siden makrellen min stakk av. Bravo!', beaten: true },
};
const BLOCKED = { screen: 'blocked', text: 'Kampanjen er spilt i en nyere utgave av spillet. Oppdater spillet for å fortsette.' };
const VIEWS = {
  kapittel: CHAPTER,
  'kapittel-boss': { ...CHAPTER, points: 1240, stars: 9, note: 'Fremgangen blir ikke lagret her', cards: CHAPTER.cards.map((c) => ({ ...c, open: true, stars: c.type === 'boss' ? 0 : 3, next: c.type === 'boss' })) },
  lopskort: EVENT,
  lopskort_vanlig: { ...EVENT, id: 'fjord-1', type: 'race', typeName: 'Løp', name: 'Geitostrundkjøringa', seed: 407, stars: 0, best: null, softer: false, goals: ['Kom i mål', 'Bli nummer 2', 'Bli nummer 1'].map((text, i) => ({ stars: i + 1, text, done: false })) },
  'lopskort-boss': BOSS_EVENT,
  resultat: RESULT,
  'resultat-tap': LOST,
  'resultat-seier': WON,
  sperret: BLOCKED,
};

// Lager skjermen i siden. Kallene til act havner i window.__calls.
// settle: ms uten trykk etter et skjermbytte (0, så testene kan trykke med en gang; undefined gir spillets egen verdi).
const mount = (page, settle = 0) => page.evaluate(async (settle) => {
  const { CampaignScreen } = await import('/src/campaignscreen.js');
  window.__calls = [];
  const act = Object.fromEntries(['open', 'start', 'lvl', 'truck', 'back', 'next', 'retry', 'chapter', 'close'].map((k) => [k, (...args) => window.__calls.push([k, ...args])]));
  // Spillets egen kampanje lytter på det første elementet, så skjermen her får et nytt.
  const el = document.querySelector('#campaign').cloneNode();
  document.querySelector('#campaign').replaceWith(el);
  window.__screen = new CampaignScreen(el, act, settle ?? undefined);
}, settle);
const render = (page, view) => page.evaluate((view) => window.__screen.render(view), view);
const nav = (page, dx, dy, confirm = false, back = false) => page.evaluate(([dx, dy, confirm, back]) => window.__screen.nav({ dx, dy }, confirm, back), [dx, dy, confirm, back]);
const calls = (page) => page.evaluate(() => window.__calls.splice(0));
const at = (page) => page.locator('#campaign .at');

test.beforeEach(async ({ page }) => {
  page.__errors = [];
  page.on('pageerror', (e) => page.__errors.push(e.message));
});
test.afterEach(async ({ page }) => { expect(page.__errors, 'ingen JavaScript-feil').toEqual([]); });

test.describe('Innhold og valg', () => {
  test.beforeEach(async ({ page }) => { await open(page); await mount(page); });

  test('kapitlet viser fire kort, og låste kort kan ikke åpnes', async ({ page }) => {
    await expect(page.locator('#campaign')).toBeHidden();
    await render(page, CHAPTER);
    expect(await page.evaluate(() => window.__screen.open)).toBe(true);
    await expect(page.locator('#campaign h1')).toHaveText('Fjorden');
    await expect(page.locator('#campaign .sum')).toHaveText('5/12240 poeng');
    await expect(page.locator('#campaign .card')).toHaveCount(4);
    await expect(page.locator('#campaign .card.next')).toContainText('Fjordraketten');
    await expect(page.locator('[data-id="fjord-1"] .star.on')).toHaveCount(3);
    await expect(page.locator('[data-id="fjord-2"] .star.on')).toHaveCount(2);
    await page.locator('[data-id="fjord-2"]').click();
    expect(await calls(page)).toEqual([['open', 'fjord-2']]);

    const boss = page.locator('[data-id="fjord-4"]');
    await expect(boss).toBeDisabled();
    await boss.click({ force: true });
    await boss.locator('canvas').dispatchEvent('click');
    for (let i = 0; i < 5; i++) await nav(page, 1, 0);
    await expect(at(page)).toHaveAttribute('data-id', 'fjord-3');
    expect(await calls(page)).toEqual([]);

    await page.locator('[data-do="close"]').click();
    expect(await calls(page)).toEqual([['close']]);
    await render(page, null);
    await expect(page.locator('#campaign')).toBeHidden();
    await nav(page, 0, 0, true);
    expect(await calls(page)).toEqual([]);
  });

  test('bossen er det største kortet', async ({ page }) => {
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await render(page, CHAPTER);
      const area = await page.locator('#campaign .card').evaluateAll((els) => els.map((e) => e.offsetWidth * e.offsetHeight));
      expect(area[3], `${width}x${height}`).toBeGreaterThan(Math.max(...area.slice(0, 3)) * 1.2);
    }
  });

  test('løpskortet viser målene og sender valgene videre', async ({ page }) => {
    await render(page, EVENT);
    await expect(page.locator('#campaign .goals li')).toHaveText(['Kom i mål', 'Ta 15 mynter', 'Ta 30 mynter']);
    await expect(page.locator('#campaign .goals li.done')).toHaveCount(2);
    await expect(page.locator('#campaign .softer')).toHaveText('Motstanderne tar det litt roligere nå.');
    await expect(page.locator('#campaign .best')).toHaveText('Beste tid 1:23,4');
    await expect(page.locator('#campaign .level .on')).toHaveText('Lett');
    await expect(page.locator('#campaign .truck b')).toHaveText('Glød');
    await page.locator('#campaign [data-do="lvl"][data-i="2"]').click();
    await page.locator('#campaign').getByRole('button', { name: 'Forrige truck' }).click();
    await page.locator('#campaign').getByRole('button', { name: 'Neste truck' }).click();
    await page.locator('#campaign [data-do="start"]').click();
    await page.locator('#campaign [data-do="back"]').click();
    expect(await calls(page)).toEqual([['lvl', 2], ['truck', -1], ['truck', 1], ['start'], ['back']]);
  });

  test('bosskortet viser trucken, replikken, særtrekket og mottrekket', async ({ page }) => {
    await render(page, BOSS_EVENT);
    const hero = page.locator('#campaign .hero');
    for (const text of [BOSS_EVENT.boss.intro, BOSS_EVENT.boss.trait, BOSS_EVENT.boss.tip]) await expect(hero).toContainText(text);
    await expect(hero.locator('[data-rig="6"] canvas')).toBeVisible();
    await expect(page.locator('#campaign .softer')).toHaveText('Kaptein Makrell tar det litt roligere nå.');
    await expect(page.locator('#campaign .goals li')).toHaveText(['Kom i mål', 'Slå Kaptein Makrell']);
  });

  test('resultatet viser gamle og nye stjerner og teller opp poengene', async ({ page }) => {
    await render(page, RESULT);
    await expect(page.locator('#campaign .big .got')).toHaveCount(3);
    await expect(page.locator('#campaign .big .new')).toHaveCount(2);
    await expect(page.locator('#campaign .points strong')).toHaveText('+114', { timeout: 1500 });
    await expect(page.locator('#campaign .points li')).toHaveText(['Mynter +34', 'Nye stjerner +80']);
    await expect(page.locator('#campaign .total')).toHaveText('Du har 354 poeng');
    await expect(page.locator('#campaign .main')).toHaveText(/^Neste løp/);
    for (const id of ['next', 'retry', 'chapter']) await page.locator(`#campaign [data-do="${id}"]`).click();
    expect(await calls(page)).toEqual([['next'], ['retry'], ['chapter']]);
    // Færre stjerner enn sist: de gamle er der fortsatt, men svakt.
    await render(page, null);
    await render(page, { ...RESULT, stars: 1, before: 2 });
    await expect(page.locator('#campaign .big .had')).toHaveCount(1);
    await expect(page.locator('#campaign .big .new')).toHaveCount(0);
    await expect(page.locator('#campaign .confetti')).toBeHidden();
  });

  test('etter et tap mot bossen er «Prøv igjen» hovedknappen, og etter siste løp er det kartet', async ({ page }) => {
    await render(page, LOST);
    await expect(page.locator('#campaign blockquote')).toHaveText(LOST.boss.says);
    await expect(page.locator('#campaign [data-do="next"]')).toHaveCount(0);
    await nav(page, 0, 0, true);
    await render(page, null);
    await render(page, WON);
    await expect(page.locator('#campaign .confetti i').first()).toBeAttached();
    await nav(page, 0, 0, true);
    expect(await calls(page)).toEqual([['retry'], ['chapter']]);
  });

  test('en lagring fra en nyere utgave gir bare «Vanlig spill»', async ({ page }) => {
    await render(page, BLOCKED);
    await expect(page.locator('#campaign')).toContainText(BLOCKED.text);
    await expect(page.locator('#campaign button')).toHaveCount(1);
    await nav(page, 0, 0, true);
    expect(await calls(page)).toEqual([['close']]);
  });

  test('tekst fra visningen blir aldri til HTML', async ({ page }) => {
    await render(page, { ...EVENT, name: '<img src=x>', truck: { model: 0, name: '<b>x</b>' } });
    await expect(page.locator('#campaign h1')).toHaveText('<img src=x>');
    await expect(page.locator('#campaign img')).toHaveCount(0);
  });

  test('uten bevegelse står stjernene og poengene der med en gang', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const now = await page.evaluate((view) => {
      window.__screen.render(view);
      return [document.querySelector('#campaign .points strong').textContent, document.querySelector('#campaign').getAnimations({ subtree: true }).length];
    }, RESULT);
    expect(now).toEqual(['+114', 0]);
    await expect(page.locator('#campaign .confetti')).toBeHidden();
  });

  test('knappen «Kampanje» i oppsettet kaller act.campaign', async ({ page }) => {
    const n = await page.evaluate(async () => {
      const { Menu } = await import('/src/menu.js');
      const el = document.querySelector('#menu').cloneNode(true);
      let n = 0;
      const menu = new Menu(el, { campaign: () => { n++; } });
      menu.view = {};
      el.querySelector('[data-do="campaign"] kbd').click();
      return n;
    });
    expect(n).toBe(1);
  });
});

test.describe('Markøren', () => {
  test.beforeEach(async ({ page }) => { await open(page); await mount(page); });

  test('hovedknappen er valgt først på hver skjerm, og ett trykk gir ett kall', async ({ page }) => {
    for (const [view, call] of [[CHAPTER, ['open', 'fjord-3']], [EVENT, ['start']], [BOSS_EVENT, ['start']], [RESULT, ['next']], [BLOCKED, ['close']]]) {
      await render(page, view);
      await expect(at(page)).toHaveCount(1);
      await nav(page, 0, 0, true);
      expect(await calls(page)).toEqual([call]);
    }
    await nav(page, 0, 0, false, true);
    expect(await calls(page)).toEqual([['back']]);
  });

  test('piler flytter til nærmeste knapp i retningen', async ({ page }) => {
    await render(page, CHAPTER);
    await nav(page, -1, 0);
    await expect(at(page)).toHaveAttribute('data-id', 'fjord-2');
    await nav(page, -1, 0);
    await nav(page, 0, -1);
    await expect(at(page)).toHaveAttribute('data-do', 'close');
    await nav(page, 0, 1);
    await expect(at(page)).toHaveAttribute('data-id', 'fjord-1');

    await render(page, EVENT);
    await nav(page, 0, -1);
    await expect(at(page)).toHaveAttribute('data-do', 'truck');
    await nav(page, 0, -1);
    await expect(at(page)).toHaveAttribute('data-do', 'lvl');
    await nav(page, 0, 1);
    await nav(page, 0, 1);
    await expect(at(page)).toHaveAttribute('data-do', 'start');
    await nav(page, 0, 1); // ingenting under
    await expect(at(page)).toHaveAttribute('data-do', 'start');
    expect(await calls(page)).toEqual([]);
  });

  test('markøren når alle knappene i alle størrelser', async ({ page }) => {
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      for (const [name, view] of Object.entries(VIEWS)) {
        await render(page, null);
        await render(page, view);
        await page.evaluate(() => document.querySelector('#campaign').getAnimations({ subtree: true }).forEach((a) => a.cancel()));
        const missing = await page.evaluate(() => {
          const s = window.__screen, seen = new Set([s.at]), queue = [s.at];
          while (queue.length) {
            const from = queue.shift();
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              s.mark(from);
              s.nav({ dx, dy });
              if (!seen.has(s.at)) { seen.add(s.at); queue.push(s.at); }
            }
          }
          return s.items.length - seen.size;
        });
        expect(missing, `${name} ${width}x${height}`).toBe(0);
      }
    }
  });

  test('markøren blir stående når valget endres', async ({ page }) => {
    await render(page, EVENT);
    await nav(page, 0, -1); // fra START til truckene
    await expect(at(page)).toHaveAccessibleName('Forrige truck');
    await nav(page, 1, 0); // langs raden, ikke på skrå opp til nivåene
    await expect(at(page)).toHaveAccessibleName('Neste truck');
    await nav(page, 0, 0, true);
    await render(page, { ...EVENT, truck: { model: 1, name: 'Storm' } });
    await expect(at(page)).toHaveAccessibleName('Neste truck');
    await nav(page, 0, 0, true);
    expect(await calls(page)).toEqual([['truck', 1], ['truck', 1]]);
  });

  test('et klikk på nivå eller truck setter markøren på START, så Enter starter løpet', async ({ page }) => {
    await render(page, EVENT);
    for (const pick of ['[data-do="lvl"][data-i="2"]', '[data-do="truck"][data-d="1"]']) {
      await page.locator(`#campaign ${pick}`).click();
      await expect(at(page)).toHaveAttribute('data-do', 'start');
    }
  });

  test('et dobbelttrykk treffer ikke skjermen som kommer etterpå', async ({ page }) => {
    await mount(page, null);
    const quick = (view, press) => page.evaluate(([view, press]) => {
      const s = window.__screen;
      s.render(null);
      s.render(view);
      if (press === 'klikk') s.el.querySelector('.main').click();
      else s.nav({ dx: 0, dy: 0 }, press === 'ok', press === 'tilbake');
      return window.__calls.splice(0);
    }, [view, press]);
    for (const press of ['klikk', 'ok', 'tilbake']) expect(await quick(EVENT, press), press).toEqual([]);
    await page.waitForTimeout(400);
    await nav(page, 0, 0, true);
    expect(await calls(page)).toEqual([['start']]);
  });

  test('en knapp valgt med Tab gir ett trykk, og pilene tar over etterpå', async ({ page }) => {
    // Som i spillet: tastene som når vinduet, blir til nav().
    await page.evaluate(() => addEventListener('keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'Space') window.__screen.nav({ dx: 0, dy: 0 }, true, false);
      if (e.code === 'ArrowLeft') window.__screen.nav({ dx: -1, dy: 0 }, false, false);
    }));
    await render(page, RESULT);
    await page.keyboard.press('Enter');
    expect(await calls(page)).toEqual([['next']]);
    await page.locator('#campaign [data-do="retry"]').focus();
    await expect(at(page)).toHaveAttribute('data-do', 'retry');
    for (const key of ['Enter', 'Space']) {
      await page.keyboard.press(key);
      expect(await calls(page)).toEqual([['retry']]);
    }
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    expect(await calls(page)).toEqual([['chapter']]);
    await page.locator('#campaign [data-do="next"]').click(); // musa tar ikke fokus
    await page.keyboard.press('Enter');
    expect(await calls(page)).toEqual([['next'], ['next']]);
  });

  test('samme visning rører ikke DOM-en, og et bytte rører bare sin del', async ({ page }) => {
    const changes = async (views) => page.evaluate(async (views) => {
      const seen = [];
      const watch = new MutationObserver((list) => seen.push(...list.map((m) => m.target.closest?.('.page > div')?.className)));
      watch.observe(document.querySelector('#campaign'), { subtree: true, childList: true, attributes: true, characterData: true });
      for (const v of views) window.__screen.render(v);
      await new Promise((r) => setTimeout(r));
      watch.disconnect();
      return [...new Set(seen)];
    }, views);
    for (const view of Object.values(VIEWS)) {
      await render(page, view);
      await page.waitForTimeout(view.screen === 'result' ? 900 : 0); // opptellingen er ferdig
      expect(await changes(Array(10).fill(view))).toEqual([]);
    }
    await render(page, EVENT);
    expect(await changes([{ ...EVENT, truck: { model: 1, name: 'Storm' } }])).toEqual(['truck']);
    await render(page, null);
    expect(await changes([null, null])).toEqual([]);
  });

  test('kart og portretter tas ikke fra oppsettskjermen', async ({ page }) => {
    const before = await page.evaluate(() => document.querySelectorAll('#menu canvas').length);
    const seed = Number(await page.locator('#menu .track[data-seed]').first().getAttribute('data-seed'));
    await render(page, { ...EVENT, seed });
    await expect(page.locator('#campaign canvas')).toHaveCount(2);
    expect(await page.locator('#menu canvas').count()).toBe(before);
  });
});

// Alt innenfor skjermen, ingen rulling, ingen avkortet tekst, store nok knapper, og ingenting som dekker noe annet.
const problems = (page) => page.evaluate(() => {
  const el = document.querySelector('#campaign'), pad = getComputedStyle(el), bad = [];
  const box = { left: parseFloat(pad.paddingLeft), top: parseFloat(pad.paddingTop), right: innerWidth - parseFloat(pad.paddingRight), bottom: innerHeight - parseFloat(pad.paddingBottom) };
  if (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth) bad.push(`ruller ${el.scrollWidth - el.clientWidth}x${el.scrollHeight - el.clientHeight}`);
  const name = (e) => `${e.tagName.toLowerCase()}.${e.className.baseVal ?? e.className} «${e.textContent.trim().slice(0, 24)}»`;
  const inside = (r, b) => r.left >= b.left - 1 && r.top >= b.top - 1 && r.right <= b.right + 1 && r.bottom <= b.bottom + 1;
  for (const e of el.querySelectorAll('.page > div:not(.confetti), button, li, dl div, blockquote, .map, .big')) {
    if (e.checkVisibility() && !inside(e.getBoundingClientRect(), box)) bad.push(`${name(e)} utenfor`);
  }
  for (const b of el.querySelectorAll('button')) {
    const r = b.getBoundingClientRect();
    if (r.width < 43.5 || r.height < 43.5) bad.push(`${name(b)} for liten ${r.width | 0}x${r.height | 0}`);
  }
  // Hver tekstbit skal ligge inne i alle boksene rundt seg: sidelengs i alle, og i høyden i plater og knapper (linjene er tette).
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const node = texts.currentNode;
    if (!node.textContent.trim() || !node.parentElement.checkVisibility()) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const r = range.getBoundingClientRect();
    if (parseFloat(getComputedStyle(node.parentElement).fontSize) < 10.9) bad.push(`${name(node.parentElement)} for liten skrift`);
    for (let p = node.parentElement; p !== el; p = p.parentElement) {
      if (p.matches('.go')) break; // lappen på neste kort stikker ut med vilje
      const b = p.getBoundingClientRect(), tall = p.matches('button, blockquote, dl div, .goals, .points, .hero');
      if (getComputedStyle(p).display !== 'inline' && !inside(tall ? r : { left: r.left, right: r.right, top: b.top, bottom: b.bottom }, b)) { bad.push(`${name(node.parentElement)} stikker ut av ${name(p)}`); break; }
    }
  }
  // Det som ligger ved siden av hverandre, skal ikke overlappe.
  for (const [parent, kids] of [['.page', ':scope > div:not(.confetti)'], ['.card', ':scope > *'], ['.hero', ':scope > *:not(.map, .rig)'], ['.speaker', ':scope > *'], ['.goals', ':scope > *'], ['.truck', ':scope > *'], ['.points', ':scope > *']]) {
    for (const p of el.querySelectorAll(parent)) {
      const list = [...p.querySelectorAll(kids)].filter((e) => e.checkVisibility());
      list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
        const x = a.getBoundingClientRect(), y = b.getBoundingClientRect();
        if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1) bad.push(`${name(a)} dekker ${name(b)}`);
      }));
    }
  }
  return bad;
});

for (const app of [false, true]) {
  for (const [width, height] of SIZES) {
    test(`alt får plass ${app ? 'i appen' : 'på nett'} i ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      if (app) { await mockApp(page); await openApp(page); } else await open(page);
      await mount(page);
      await page.addStyleTag({ content: '#menu { display: none; }' }); // som når kampanjen er åpen i spillet
      // I appen: uten og med marger rundt hakk og hjemstrek, og med hintene som vises når en kontroller er koblet til.
      const margins = app && height < 500 && width > 700 ? ['', 'body.app { --sl: 47px; --sr: 47px; --sb: 21px; }'] : app && height > 700 ? ['', 'body.app { --st: 24px; --sb: 20px; }'] : [''];
      for (const [k, margin] of margins.entries()) {
        if (margin) await page.addStyleTag({ content: margin });
        for (const [name, view] of Object.entries(VIEWS)) {
          await render(page, null);
          await render(page, view);
          await page.waitForTimeout(SHOTS ? 1100 : 0);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/${app ? 'app' : 'nett'}-${width}x${height}-${name}${k ? '-hakk' : ''}.png` });
          await page.evaluate(() => document.querySelector('#campaign').getAnimations({ subtree: true }).forEach((a) => a.cancel()));
          for (const pads of app ? [false, true] : [false]) {
            await page.evaluate((on) => document.body.classList.toggle('pads', on), pads);
            expect.soft(await problems(page), `${name}${k ? ' med hakk' : ''}${pads ? ' med kontroller' : ''}`).toEqual([]);
          }
          await page.evaluate(() => document.body.classList.remove('pads'));
        }
      }
    });
  }
}

// Knappen i oppsettet skal synes, og ikke skyve bort noe eller dekke de andre knappene øverst.
for (const [width, height] of SIZES) {
  test(`«Kampanje» har plass i oppsettet i ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const check = async (text) => {
      const got = await page.evaluate(() => {
        const row = [...document.querySelectorAll('#menu .tools > *, #menu .bottom > *, #menu .nearby')].filter((e) => e.checkVisibility() && e.offsetWidth && e.id !== 'join');
        const over = [];
        row.forEach((a, i) => row.slice(i + 1).forEach((b) => {
          const x = a.getBoundingClientRect(), y = b.getBoundingClientRect();
          if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1) over.push(`${a.textContent} dekker ${b.textContent}`);
        }));
        const r = document.querySelector('[data-do="campaign"]').getBoundingClientRect();
        return { over, inside: r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, who: document.querySelector('.who').getBoundingClientRect().top };
      });
      expect(got, text).toMatchObject({ over: [], inside: true });
      return got.who;
    };
    await open(page, { query: 'ai=4' });
    const who = await check('nett');
    if (height < 500) expect(who).toBeLessThanOrEqual(53); // som før knappen kom
    await mockApp(page);
    await openApp(page, 'ai=4');
    await page.evaluate(() => window.__game.advance(0.1));
    const app = await check('appen');
    if (height < 500 && width > 700) expect(app).toBeLessThanOrEqual(56);
    await page.addStyleTag({ content: 'body.app { --sl: 47px; --sr: 47px; --sb: 21px; }' });
    await page.evaluate(() => { window.__native('peer', 1, true); document.body.classList.add('pads'); window.__game.advance(0.1); });
    const pads = await check('appen med hakk, kontroller og en enhet til');
    if (height < 500 && width > 700) expect(pads).toBeLessThanOrEqual(56);
  });
}
