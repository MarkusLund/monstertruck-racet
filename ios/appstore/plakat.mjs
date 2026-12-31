// Setter tittelen over det rå bildet, og lager kontaktarkene. Chrome skriver PNG uten alfakanal når siden er dekket (sjekkes i lag.mjs).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MAPPE } from './spill.mjs';

const MAL = readFileSync(resolve(MAPPE, 'plakat.html'), 'utf8');
const data = (fil) => `data:image/png;base64,${readFileSync(fil).toString('base64')}`;

const tittel = ([gul, mork], to) => `<div class="tittel ${to ? 'to' : ''}">
  <div class="plate gul"><i class="ruter"></i><b>${gul}</b></div>${mork ? `<div class="plate mork"><b>${mork}</b></div>` : ''}</div>`;

export async function plakat(chrome, e, m, enhet, rå, fil) {
  const [w, h] = e.px, form = { ...FORM[enhet], ...m[enhet]?.form };
  const context = await chrome.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.setContent(MAL);
  const innhold = m.bygg ? m.bygg({ enhet, e, img: (navn) => data(rå(navn)) }) : `<img class="bilde" src="${data(rå())}"><div class="skygge"></div>`;
  await page.evaluate(({ html, form }) => {
    const p = document.getElementById('plakat');
    p.innerHTML = html;
    for (const [k, v] of Object.entries(form)) p.style.setProperty(`--${k}`, v);
  }, { html: `${innhold}${tittel(m.tittel, form.to)}${m.lapp ? `<div class="lapp" style="${form.lapp}"><span>${m.lapp}</span></div>` : ''}`, form });
  // En lang tittel blir mindre, så den alltid har luft på sidene.
  await page.evaluate((maks) => {
    const p = document.getElementById('plakat'), t = p.querySelector('.tittel');
    const bredde = () => { const r = [...t.children].map((x) => x.getBoundingClientRect()); return Math.max(...r.map((x) => x.right)) - Math.min(...r.map((x) => x.left)); };
    for (let s = parseFloat(p.style.getPropertyValue('--str')); bredde() > innerWidth * maks; s -= 0.05) p.style.setProperty('--str', s);
  }, 0.95);
  await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]));
  await page.screenshot({ path: fil });
  await context.close();
}

// Mål i hundredeler av bredden. str: skriften i tittelen, topp: avstanden til toppen, to: platene under hverandre.
const FORM = {
  iphone: { str: 6.9, topp: 1.3, lstr: 2.1, lapp: 'left: calc(3 * var(--u)); bottom: calc(2.6 * var(--u))' },
  tv: { str: 6.4, topp: 1.2, lstr: 2.1, lapp: 'left: calc(2 * var(--u)); bottom: calc(3 * var(--u))' },
  ipad: { str: 9.6, topp: 1.4, to: true, lstr: 2.8, lapp: 'left: calc(3 * var(--u)); bottom: calc(3 * var(--u))' },
};

export async function kontaktark(chrome, e, motiver, fil) {
  if (!motiver.length) return;
  const kol = 3, b = 900, [w, h] = e.px, rad = Math.round((b * h) / w) + 60;
  const context = await chrome.newContext({ viewport: { width: kol * (b + 24) + 24, height: Math.ceil(motiver.length / kol) * rad + 110 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.setContent(`<style>body{margin:0;padding:24px;background:#d9dde6;color:#10131a;font:italic 800 26px "Avenir Next",sans-serif}h1{margin:0 0 20px;font-size:40px}main{display:grid;grid-template-columns:repeat(${kol},${b}px);gap:0 24px}figure{margin:0;height:${rad}px}img{display:block;width:${b}px}figcaption{padding-top:6px}</style>
    <h1>${e.navn} · ${w} × ${h}</h1><main>${motiver.map((m) => `<figure><img src="${data(m.fil)}"><figcaption>${m.nr}. ${m.tittel.join(' ')}</figcaption></figure>`).join('')}</main>`);
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  await page.screenshot({ path: fil });
  await context.close();
}

// Hodet i en PNG. type 2 er RGB, og 4 og 6 har alfakanal, som App Store ikke tar imot.
export function lesPng(fil) {
  const b = readFileSync(fil);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), type: b[25], bytes: b.length, alfa: b[25] === 4 || b[25] === 6 || b.includes('tRNS') };
}
