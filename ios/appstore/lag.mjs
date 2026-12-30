// Lager alle bildene til App Store på nytt: rå bilder fra spillet, og så plakatene med tittel.
//   node ios/appstore/lag.mjs                    alt
//   node ios/appstore/lag.mjs --bare=2,5         bare noen av bildene (nummer eller filnavn)
//   node ios/appstore/lag.mjs --enhet=ipad       bare den ene enheten
//   node ios/appstore/lag.mjs --plakat           bare plakatene, fra de rå bildene som ligger i raa/
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { ENHETER, MAPPE, rydd, startChrome, startServer } from './spill.mjs';
import { MOTIVER } from './motiver.mjs';
import { kontaktark, lesPng, plakat } from './plakat.mjs';

const valg = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v = true] = a.replace(/^--/, '').split('='); return [k, v]; }));
const bare = valg.bare && String(valg.bare).split(',');
const med = (m) => !bare || bare.includes(String(m.nr)) || bare.includes(m.navn);
const enheter = Object.keys(ENHETER).filter((e) => !valg.enhet || valg.enhet === e);
const rå = (enhet, navn) => resolve(MAPPE, 'raa', `${enhet}-${navn}.png`);
const ferdig = (enhet, m) => resolve(MAPPE, m.alternativ ? `alternativer/${enhet}-${m.navn}.png` : `${enhet}/${String(m.nr).padStart(2, '0')}-${m.navn}.png`);

mkdirSync(resolve(MAPPE, 'raa'), { recursive: true });
const stopp = valg.plakat ? () => {} : await startServer();
const chrome = await startChrome();
try {
  for (const enhet of enheter) {
    for (const m of MOTIVER.filter(med)) {
      if (!valg.plakat && m.ta) {
        const context = await chrome.newContext({ deviceScaleFactor: ENHETER[enhet].dpr, hasTouch: true });
        await m.ta({ context, enhet, e: ENHETER[enhet], sti: (navn = m.navn) => rå(enhet, navn) });
        await context.close();
      }
      const fil = ferdig(enhet, m);
      mkdirSync(resolve(fil, '..'), { recursive: true });
      await plakat(chrome, ENHETER[enhet], m, enhet, (navn = m.navn) => rå(enhet, navn), fil);
      console.log(fil);
    }
    const alle = MOTIVER.filter((m) => !m.alternativ).map((m) => ({ ...m, fil: ferdig(enhet, m) })).filter((m) => existsSync(m.fil));
    await kontaktark(chrome, ENHETER[enhet], alle, resolve(MAPPE, `kontaktark-${enhet}.png`));
  }
} finally {
  await chrome.close();
  stopp();
  if (!valg.plakat) rydd();
}

// Den mellomstore iPhonen (6,3") har nesten samme format (forskjellen er under én promille), så bildene krympes fra de store.
const LITEN = [2622, 1206], liten = resolve(MAPPE, 'iphone-6.3');
if (enheter.includes('iphone')) {
  mkdirSync(liten, { recursive: true });
  for (const m of MOTIVER.filter((m) => med(m) && !m.alternativ)) {
    const fra = ferdig('iphone', m);
    execFileSync('sips', ['-z', LITEN[1], LITEN[0], fra, '--out', resolve(liten, fra.split('/').pop())].map(String), { stdio: 'ignore' });
  }
}

// App Store tar bare imot nøyaktige mål og bilder uten alfakanal, så alle ferdige bilder sjekkes til slutt.
let feil = 0;
for (const mappe of ['iphone', 'iphone-6.3', 'ipad', 'alternativer']) {
  for (const navn of existsSync(resolve(MAPPE, mappe)) ? readdirSync(resolve(MAPPE, mappe)).filter((f) => f.endsWith('.png')).sort() : []) {
    const p = lesPng(resolve(MAPPE, mappe, navn)), [w, h] = mappe === 'iphone-6.3' ? LITEN : ENHETER[mappe === 'alternativer' ? navn.split('-')[0] : mappe].px;
    const ok = p.w === w && p.h === h && !p.alfa;
    if (!ok) feil++;
    console.log(`${ok ? 'ok  ' : 'FEIL'} ${mappe}/${navn}  ${p.w} × ${p.h}  ${p.alfa ? 'alfakanal' : 'uten alfa'}  ${(p.bytes / 1e6).toFixed(1)} MB`);
  }
}
process.exitCode = feil ? 1 : 0;
