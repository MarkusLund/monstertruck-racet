// Teller tegnene i tekst.md mot grensene til App Store: node ios/appstore/tell.mjs
import { readFileSync } from 'node:fs';

const tekst = readFileSync(new URL('tekst.md', import.meta.url), 'utf8');
for (const [, navn, maks, felt] of tekst.matchAll(/^## (.+?) \(maks (\d+)\)\n[^]*?```\n([^]*?)\n```/gm)) {
  const n = [...felt].length, ok = n <= Number(maks);
  if (!ok) process.exitCode = 1;
  console.log(`${ok ? 'ok  ' : 'FEIL'} ${navn}: ${n} av ${maks}`);
}
