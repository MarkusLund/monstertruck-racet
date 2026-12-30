// Terrengparametrene for månen: bølgende støvslette full av kratre, med runde fjell i horisonten (se mountain() og groundHeight() i terrain.js).

import * as M from '../math.js';

// Heltallshash (0..1) for krater nr. n i rute (i, j) på nivå k. salt: tall fra banens støy, så hver bane får sine egne kratre.
function hash(i, j, k, salt) {
  let h = (Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1440662683)) + salt | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 1911520717);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Kraternivåer: rutestørrelse, minste/største radius, andel ruter med krater, dybde og kanthøyde i forhold til radius.
const LEVELS = [
  { cell: 460, r0: 80, r1: 165, share: 0.6, depth: 0.2, rim: 0.085 },
  { cell: 150, r0: 24, r1: 58, share: 0.72, depth: 0.27, rim: 0.09 },
  { cell: 52, r0: 8, r1: 21, share: 0.74, depth: 0.3, rim: 0.12 },
];

function craters(x, z, salt) {
  let h = 0;
  LEVELS.forEach(({ cell, r0, r1, share, depth, rim }, k) => {
    const ci = Math.floor(x / cell), cj = Math.floor(z / cell);
    for (let i = ci - 1; i <= ci + 1; i++) {
      for (let j = cj - 1; j <= cj + 1; j++) {
        if (hash(i, j, k * 5, salt) > share) continue;
        const u = hash(i, j, k * 5 + 1, salt);
        const r = r0 + (r1 - r0) * u * u;
        const dx = x - (i + 0.2 + 0.6 * hash(i, j, k * 5 + 2, salt)) * cell, dz = z - (j + 0.2 + 0.6 * hash(i, j, k * 5 + 3, salt)) * cell;
        const t = Math.sqrt(dx * dx + dz * dz) / r;
        if (t > 1.9) continue;
        // Skål med flat bunn, skarp kant og et teppe av utkastet masse utenfor. De største har en topp i midten.
        const bowl = t < 1 ? -depth * Math.min(1, (1 - t * t) * 1.5) : 0;
        const edge = rim * (t < 1 ? M.exp(-(((t - 1) / 0.16) ** 2)) : M.pow((1.9 - t) / 0.9, 2.6));
        const peak = k < 1 ? 0.09 * M.exp(-((t / 0.17) ** 2)) : 0;
        h += (bowl + edge + peak) * r;
      }
    }
  });
  return h;
}

export default {
  peaks: [[900, 1], [420, 0.5], [190, 0.22]],
  mountainAmp: 12,
  upSlope: 0.5, downSlope: 0.7,
  crag: 0, // ingen stup, bare kraterkanter
  waterBelow: null, // ingen vann
  gravity: 0.55, // lange svev
  shape(m, x, z, { noise: N, far, mem }) {
    const salt = (mem.salt ??= Math.floor((N.noise(0.37, 0.61) + N.noise(7.23, 3.41)) * 1e8));
    const plain = N.fbm(x * 0.0035, z * 0.0035, 2) * 9 + N.fbm(x * 0.021 + 5, z * 0.021, 2) * 1.6;
    // Fjellene i horisonten er gamle og runde: brede massiver med bare litt av de skarpe eggene fra fjellstøyen.
    const massif = Math.max(0, N.fbm(x * 0.0019 + 11, z * 0.0019 - 4, 4) + 0.32);
    return m * (0.16 + 0.24 * far) + far * (15 + 175 * massif) + plain + craters(x, z, salt);
  },
};
