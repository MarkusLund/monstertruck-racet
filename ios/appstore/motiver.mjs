// Motivene, i den rekkefølgen de ligger i butikken: tittelen, og hvordan det rå bildet blir til i spillet.
// Løpene er ekte og kjøres av spillets egne datasjåfører. Så settes truckene i fart et sted på banen, og bildet tas noen steg senere.
// kamera er forklart i spill.mjs, og er alltid innenfor vinklene spillet selv viser truckene fra.
import { åpne, filmverktøy } from './spill.mjs';
import { lagretKampanje } from './kampanje.mjs';

const TOPP = { iphone: 118, ipad: 330 }; // plassen tittelen tar, i punkter på enheten
const kontroll = (slot) => ({ slot, id: 'Kontroller', a: [0, 0, 0, 0], b: Array(17).fill(0) });

// Starter et vanlig løp (seed) eller et i kampanjen (kampanje), og kjører `kjør` sekunder av det, så mynter, tid og plassering er ekte.
async function løp({ context, e, enhet }, { seed, kampanje = null, nr = 4, boter = 4, spillere = 1, modeller = null, farger = null, kjør = 40, topp = TOPP[enhet] }) {
  const page = await åpne(context, e, { query: `ai=${boter}&lvl=2`, topp, skarp: 1.25, profil: kampanje && lagretKampanje(kampanje) });
  await filmverktøy(page);
  await page.evaluate(({ pads }) => { window.__native('pads', pads); window.__game.advance(1 / 60); }, { pads: Array.from({ length: spillere }, (_, i) => kontroll(i)) });
  if (kampanje) await velgLøp(page, kampanje.til, nr);
  else {
    await page.evaluate((seed) => { const { setup } = window.__game.host; setup.seed = seed; setup.laps = 3; }, seed);
    await page.keyboard.down('Enter');
    await page.evaluate(() => window.__game.simulate(1 / 60));
    await page.keyboard.up('Enter');
  }
  await page.evaluate(({ modeller, farger, spillere, kjør }) => {
    const { game } = window.__game, f = window.__film;
    if (game.state !== 'countdown') throw new Error(`Løpet startet ikke: ${game.state}`);
    if (modeller) game.setModels(modeller);
    if (farger) game.setLooks(farger.map((color) => color && { color, skin: null, flame: null }));
    for (let k = 0; k < spillere; k++) f.driver(k, k, 2);
    f.sim(60 * (3 + kjør));
  }, { modeller, farger, spillere, kjør });
  return page;
}

async function velgLøp(page, verden, nr) {
  const trykk = async (velger) => page.evaluate((v) => { document.querySelector(`#campaign ${v}`).click(); window.__game.advance(1 / 60); }, velger);
  await page.evaluate(() => { window.__game.campaign.show(); window.__game.advance(1 / 60); });
  await trykk(`[data-do="chapter"][data-id="${verden}"]`);
  await trykk(`[data-do="open"][data-id="${verden}-${nr}"]`);
  await trykk('[data-do="start"]');
}

// Setter truckene på banen og filmer `steg` bilder. ved: { steg: kode } som kjøres underveis, med g (spillet) og T (truckene).
async function scene(page, { s, trucks, steg, ved = {} }) {
  await page.evaluate(async ({ s, trucks, steg, ved }) => {
    const g = window.__game, f = window.__film, spillere = Object.keys(f.drivers).length;
    for (let k = 0; k < spillere; k++) f.driver(k, k, 2);
    g.renderer.camReady = false;
    trucks.forEach((t, i) => f.sett(i, { ...t, s: s + (t.s || 0) }));
    for (let n = 0; n < steg; n++) {
      if (ved[n]) new Function('g', 'T', ved[n])(g, g.game.trucks);
      f.film(1);
      if (n % 20 === 0) await new Promise((r) => setTimeout(r, 40)); // meldingene i HUD-en er animasjoner og trenger tid
    }
  }, { s, trucks, steg, ved });
}

async function knips(page, sti, kamera = null, { meldinger = false } = {}) {
  await page.evaluate(({ kamera, meldinger }) => {
    const g = window.__game, f = window.__film;
    f.kamera = kamera;
    g.renderer.draw(g.game, 0, f.step / 60, g.host.slots.map((x, i) => i).filter((i) => g.host.slots[i].kind !== 'ai'));
    f.still(meldinger);
  }, { kamera, meldinger });
  await page.screenshot({ path: sti });
}

// Bilder rett fra et løp, uten at noe flyttes: kjør til steg `til` og film det siste sekundet.
const spol = (page, til) => page.evaluate((til) => { const f = window.__film; f.sim(til - 90 - f.step); f.film(90); }, til);
const etter = (enhet, iphone, ipad) => (enhet === 'iphone' ? iphone : ipad);

// Kampanjeskjermene ligger på siden slik de er i appen, under tittelen.
async function kampanje({ context, e, enhet, sti }, profil, gjør = () => {}) {
  const page = await åpne(context, e, { topp: etter(enhet, 108, 372), profil: lagretKampanje(profil) });
  await page.evaluate(() => { const g = window.__game; g.advance(1 / 60); g.campaign.show(); g.advance(1 / 60); });
  await gjør(page);
  await page.evaluate(() => window.__game.advance(1 / 60));
  await page.waitForTimeout(600);
  await page.screenshot({ path: sti() });
}

// Kobler telefoner til verten som kontrollere, gjennom «Spill sammen».
async function telefoner({ context }, vert, antall, vindu) {
  await vert.evaluate(() => {
    window.__game.home.toggle(true);
    for (const v of ['[data-home="together"]', '[data-near="host"]', '[data-near="race"]']) document.querySelector(v).click();
  });
  const list = [];
  for (let n = 1; n <= antall; n++) {
    const page = await åpne(context, { ...vindu, safe: { b: 0 } }, { query: 'role=pad&join=vert&code=ABC234', navn: `telefon-${n}` });
    await vert.waitForFunction((n) => [...window.__game.host.peers.values()].filter((p) => p.pad).length === n, n);
    list.push(page);
  }
  return list;
}

export const rundt = (inni) => `<div class="stråler"></div><svg class="åser" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M0 72L14 60 27 73 45 63 63 75 80 58 100 70V100H0z" fill="#5a1d63"/><path d="M0 86C20 78 34 90 55 84S85 78 100 86V100H0z" fill="#2c0f38"/></svg>${inni}`;
export const skjerm = (src, { b, x, y, v = 0, ramme = 0.7, runding = 1.6 }, [w, h]) => `<div class="skjerm" style="width:calc(${b} * var(--u));aspect-ratio:${w}/${h};left:calc(${x} * var(--u));top:calc(${y} * var(--u));rotate:${v}deg;border-width:calc(${ramme} * var(--u));border-radius:calc(${runding} * var(--u));box-sizing:content-box"><img src="${src}"></div>`;

// Der lappen skal ligge når hjørnet nede til venstre er opptatt. u er en hundredel av bredden.
const sted = (css) => ({ form: { lapp: css.replace(/([\d.]+)u/g, 'calc($1 * var(--u))') } });
const lapp = (iphone, ipad) => ({ iphone: sted(iphone), ipad: sted(ipad) });

export const MOTIVER = [
  {
    nr: 1, navn: 'krasje', tittel: ['Her er det lov', 'å krasje'],
    async ta(o) {
      const page = await løp(o, { seed: 31 });
      await scene(page, { s: 812, steg: 60, ved: { 36: 'g.game.hitByRocket(T[2])' }, trucks: [{ s: 0, lat: 0, turbo: 2 }, { s: 3, lat: 6 }, { s: 20, lat: -8, turbo: 1 }, { s: 26, lat: 7 }, { s: 32, lat: -3 }] });
      await knips(page, o.sti(), { rundt: 0.75, avstand: etter(o.enhet, 13, 14), høyde: 1.8, mot: [5, etter(o.enhet, -1, -2), etter(o.enhet, 4.2, 5.4)] });
    },
  },
  {
    nr: 2, navn: 'boss', tittel: ['Slå dragen.', 'Ta bilen hans.'], lapp: 'Åtte bosser.<br>Åtte trucker å vinne.',
    async ta(o) {
      const page = await løp(o, { kampanje: { til: 'vulkan' } });
      await scene(page, { s: 1278, steg: 60, trucks: [{ s: -4, lat: -3.5, turbo: 2 }, { s: 4, lat: 3.5, turbo: 3 }] });
      await knips(page, o.sti(), { truck: 1, rundt: -1, avstand: 14, høyde: 2, mot: [-3, -1, etter(o.enhet, 4.6, 6)] });
    },
  },
  {
    nr: 3, navn: 'delt-skjerm', tittel: ['Samme sofa.', 'Null nåde.'], lapp: 'Opptil<br>fem på<br>én skjerm', ...lapp('left: 1.6u; bottom: 5u', 'left: 2u; bottom: 8u'),
    async ta(o) {
      const page = await løp(o, { seed: 10, boter: 0, spillere: 4, topp: 0 });
      await scene(page, { s: 178, steg: 44, ved: { 34: 'g.game.hitByRocket(T[3])' }, trucks: [{ s: 0, lat: -1 }, { s: 6, lat: 4 }, { s: 11, lat: -5, turbo: 0.6 }, { s: 20, lat: 1 }] });
      await knips(page, o.sti());
    },
    bygg: ({ enhet, e, img }) => rundt(skjerm(img(), etter(enhet, { b: 70, x: 14.3, y: 11.6 }, { b: 60.5, x: 20, y: 27.6 }), e.px)),
  },
  {
    nr: 4, navn: 'null-reklame', tittel: ['Null reklame.', 'Null kjøp.'], lapp: 'Bare full gass.',
    async ta(o) {
      const page = await løp(o, { seed: 14 });
      await scene(page, { s: 770, steg: 62, trucks: [{ s: 0, lat: 0, turbo: 1 }, { s: 11, lat: 5, turbo: 2 }, { s: 16, lat: -6 }, { s: -8, lat: 7 }, { s: 22, lat: -1 }] });
      await knips(page, o.sti(), { rundt: -0.85, avstand: 14, høyde: 2, mot: [-1, -1, etter(o.enhet, 5, 6.4)] });
    },
  },
  {
    nr: 5, navn: 'kart', tittel: ['Fra fjorden', 'til månen'], 
    ta: (o) => kampanje(o, { til: 'vulkan', poeng: 1250 }),
  },
  {
    nr: 6, navn: 'garasje', tittel: ['18 trucker.', 'Én er en hai.'],
    ta: (o) => kampanje(o, { til: 'mane', poeng: 1250, look: { truck: 'glefs' } }, async (page) => {
      await page.evaluate(() => { for (const v of ['[data-do="garage"]', '[data-do="tab"][data-id="truck"]']) document.querySelector(`#campaign ${v}`).click(); });
    }),
  },
  {
    nr: 7, navn: 'hjulstyv', tittel: ['Hvem tok', 'hjulene mine?'], lapp: 'Hjulstyv, raketter,<br>olje og miner',
    async ta(o) {
      const page = await løp(o, { seed: 65 });
      await scene(page, { s: 640, steg: 42, ved: { 30: "g.game.giveItem(T[4], 'wheelloss')" }, trucks: [{ s: 0, lat: 0 }, { s: 5, lat: 5 }, { s: 9, lat: -5 }, { s: -12, lat: 7 }, { s: -14, lat: -2 }] });
      await knips(page, o.sti(), { rundt: -0.9, avstand: 10.5, høyde: 2.2, mot: [2, 0, etter(o.enhet, 3, 4.4)] });
    },
  },
  {
    nr: 8, navn: 'mobil', tittel: ['Mobilen', 'er rattet'], lapp: 'Vri for<br>å styre!', ...lapp('left: 2.6u; top: 15u', 'left: 2.4u; top: 33u'),
    async ta(o) {
      const vert = await åpne(o.context, o.e, { query: 'ai=2&lvl=2', topp: 0, skarp: 1.25 });
      await filmverktøy(vert);
      await vert.evaluate(() => window.__game.advance(1 / 60));
      const list = await telefoner(o, vert, 2, { w: 844, h: 390, device: { phone: true } });
      await vert.evaluate(() => {
        const g = window.__game;
        Object.assign(g.host.setup, { seed: 58, laps: 3 });
        g.advance(0.1);
      });
      await list[0].locator('.menu [data-nav="ok"]').click();
      await vert.waitForTimeout(300);
      await vert.evaluate(() => {
        const g = window.__game, f = window.__film, ids = [...g.host.peers.keys()];
        g.advance(1 / 60);
        if (g.game.state !== 'countdown') throw new Error(`Løpet startet ikke: ${g.game.state}`);
        // Telefonene er koblet til på ordentlig, men det er datasjåføren som sender gass og sving fra dem.
        ids.forEach((id, k) => f.driver(id, k, 2));
        f.hook = () => ids.forEach((id) => { const p = g.host.peers.get(id); p.input = f.input(id); p.k = undefined; });
        f.sim(60 * 43);
      });
      await scene(vert, { s: 578, steg: 44, ved: { 34: 'g.game.hitByRocket(T[3])' }, trucks: [{ s: 0, lat: -1 }, { s: 6, lat: 4 }, { s: 11, lat: -5, turbo: 0.6 }, { s: 20, lat: 1 }] });
      await knips(vert, o.sti());
      // Telefonene får plasseringen noen ganger i sekundet, så ett steg til gjør dem enige med skjermen.
      await vert.waitForTimeout(400);
      await vert.evaluate(() => window.__game.simulate(1 / 60));
      await vert.waitForTimeout(100);
      for (const [i, page] of list.entries()) {
        await page.locator('[data-pad="tilt"]').click();
        await page.waitForTimeout(200);
        await page.screenshot({ path: o.sti(`mobil-${i + 1}`) });
      }
    },
    bygg: ({ enhet, e, img }) => rundt(etter(enhet,
      skjerm(img(), { b: 60, x: 19.3, y: 11.6 }, e.px) + skjerm(img('mobil-1'), { b: 30, x: 2, y: 26, v: -14 }, [844, 390]) + skjerm(img('mobil-2'), { b: 30, x: 66.5, y: 27, v: 12 }, [844, 390]),
      skjerm(img(), { b: 60, x: 20, y: 28 }, e.px) + skjerm(img('mobil-1'), { b: 32, x: -1, y: 54, v: -14 }, [844, 390]) + skjerm(img('mobil-2'), { b: 32, x: 68, y: 54, v: 12 }, [844, 390]))),
  },
  {
    nr: 9, navn: 'mane', tittel: ['Salto på månen?', 'Selvsagt.'],
    async ta(o) {
      const page = await løp(o, { seed: 109 });
      await scene(page, { s: 1174, steg: 90, ved: { 86: 'window.__film.sett(2, { s: 1130, lat: 4 })' }, trucks: [{ s: 0, lat: -5, turbo: 1.5 }, { s: 11, lat: 1 }, { s: 12, lat: -10 }, { s: -14, lat: 3 }, { s: 32, lat: -3 }] });
      await knips(page, o.sti(), { rundt: -0.85, avstand: 13, høyde: 1.6, mot: [1, 0, etter(o.enhet, 5, 6.6)] });
    },
  },
  {
    nr: 10, navn: 'sladd', tittel: ['Sladd nå.', 'Angre aldri.'], lapp: 'Sladd i svingen<br>gir turbo',
    async ta(o) {
      const page = await løp(o, { seed: 12, kjør: 0 });
      await spol(page, 700);
      await knips(page, o.sti(), { rundt: 0.55, avstand: 11, høyde: 2.6, mot: [5, 1, etter(o.enhet, 3, 4.4)] });
    },
  },
  {
    // «Gratis» er prisinformasjon, og skal ikke stå på skjermbildene (App Review Guidelines 2.3.7). Derfor er dette ikke med i settet.
    nr: 11, navn: 'gratis', alternativ: true, ipad: { form: { str: 8.4 } }, tittel: ['Helt gratis.', 'Ikke noe lureri.'], lapp: 'Ingen reklame.<br>Ingen kjøp.',
    async ta(o) {
      const page = await løp(o, { seed: 8 });
      await scene(page, { s: 634, steg: 66, ved: { 64: 'g.game.projectiles.length = 0' }, trucks: [{ s: 0, lat: 0, turbo: 1 }, { s: 7, lat: 5, turbo: 2 }, { s: 9, lat: -6 }, { s: -8, lat: 7 }, { s: 18, lat: -5 }] });
      await knips(page, o.sti(), { rundt: -0.85, avstand: 14, høyde: 2, mot: [-2, -1, etter(o.enhet, 5, 6.6)] });
    },
  },
];
