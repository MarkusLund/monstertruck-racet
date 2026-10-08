// Terrengparametrene for fjord/fjell (se mountain() og groundHeight() i terrain.js).
export default {
  // Fjellfeltet: brede massiver og daler, pluss kortere rygger og skar: [bølgelengde, amplitude].
  peaks: [[620, 1], [330, 0.62], [170, 0.34], [85, 0.16], [40, 0.06]],
  mountainAmp: 42, // grunnhøyde på fjellfeltet (forsterkes rundt veinivå så det blir bratt)
  upSlope: 0.95, downSlope: 2.6, // hvor bratt terrenget kan reise seg / falle fra veikanten i snitt (høyde per meter)
  crag: 26, // ekstra brattkant der fjellfeltet krysser veinivå
  // Vannflatens høyde: lo = laveste veipunkt, base = middelhøyde på veien. null = ingen vann.
  waterBelow: (lo, base) => Math.min(lo - 9, base - 22),
  // Valgfri krok som omformer fjellhøyden m (relativt til veinivå) i mountain(): (m, x, z, { noise, base, broad, far, land, smooth }) => m.
  shape: null,
};
