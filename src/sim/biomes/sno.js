// Terrengparametrene for snø: runde, snødekte åser og brede fjell med slakere sider enn fjorden, og frosne innsjøer i dalene.
export default {
  // Fjellfeltet: brede massiver og daler, pluss kortere rygger og skar: [bølgelengde, amplitude]. Mindre småskala enn fjorden.
  peaks: [[640, 1], [340, 0.6], [180, 0.3], [90, 0.11], [45, 0.03]],
  mountainAmp: 38,
  upSlope: 0.8, downSlope: 1.8, // slakere enn fjorden: snødekte lier og bakker
  crag: 16, // lite brattkant: snøen jevner ut kantene
  // Vannflatens høyde (frossen innsjø): lo = laveste veipunkt, base = middelhøyde på veien.
  waterBelow: (lo, base) => Math.min(lo - 7, base - 16),
  // Snødrev: lave, myke dyner oppå åsene (bare der det er land, ikke i innsjøbunnen).
  shape: (m, x, z, { noise, land }) => m + noise.fbm(x * 0.0065 + 11.3, z * 0.0065 - 4.1, 2) * 7 * land,
};
