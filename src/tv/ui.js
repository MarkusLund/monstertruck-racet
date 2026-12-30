// Skjermen på Apple TV, beskrevet som data. Hver del ({ menu, hud, campaign … }) har en tilstand som sendes til SwiftUI når den er
// endret, og null når delen ikke vises. SwiftUI tegner bare: valgene, markøren og tastene bor i JS.
const n = globalThis.__n;
const last = new Map();

export function show(part, state) {
  const json = JSON.stringify(state ?? null);
  if (last.get(part) === json) return;
  last.set(part, json);
  n.show(part, json);
}

// Et lerret (portrett eller banekart) som bilde i SwiftUI. key er navnet tilstanden viser til det med. Sendes én gang per navn.
// De som ikke er brukt på lengst slippes når bildene tar over 100 MB.
const MAX = 25e6;
const sent = new Map(); // navn -> piksler, det siste som er brukt sist
let pixels = 0;
export function hasImage(key) {
  if (!sent.has(key)) return false;
  const size = sent.get(key);
  sent.delete(key);
  sent.set(key, size);
  return true;
}
export function image(key, draw) {
  if (hasImage(key)) return key;
  const canvas = draw(), size = canvas.width * canvas.height;
  n.image(key, canvas);
  sent.set(key, size);
  pixels += size;
  for (const [old, px] of sent) {
    if (pixels <= MAX || old === key) break;
    sent.delete(old);
    pixels -= px;
    n.image(old, null);
  }
  return key;
}
