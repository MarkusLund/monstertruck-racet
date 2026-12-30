// Terrengparametrene for vulkan: svart lavaslette med elver og innsjøer av lava, og skarpe, mørke rygger (se mountain() og groundHeight() i terrain.js).

import * as M from '../math.js';

export default {
  peaks: [[640, 1], [310, 0.6], [150, 0.3], [70, 0.12]],
  mountainAmp: 20,
  upSlope: 0.7, downSlope: 0.55, // slake skråninger ned mot lavaen, brattere opp mot ryggene
  crag: 0, // formen under gir de bratte kantene selv
  waterBelow: (lo) => lo - 4.4,
  // Sletta ligger rett over lavaen (ikke rundt veinivå, så lavaen er synlig også der veien går høyt). Elver skjærer gjennom den.
  shape(m, x, z, { noise: N, base, broad, far, smooth, water: lava }) {
    const wx = x + 45 * N.fbm(x * 0.005 + 3.1, z * 0.005 - 8.2, 2), wz = z + 45 * N.fbm(x * 0.005 - 6.4, z * 0.005 + 1.9, 2);
    // Størknet lava: brede flak med små trinn.
    const slabs = N.fbm(x * 0.022, z * 0.022, 3);
    let h = 4.5 + broad * 5 + slabs * 2.2 + 1.6 * M.tanh(slabs * 7);
    // Skarpe rygger, spredt i sletta og høye ute i horisonten.
    const mask = smooth(0.02 - 0.12 * far, 0.34, N.fbm(x * 0.0021 + 11.3, z * 0.0021 + 4.4, 2));
    const ridge = N.ridged(wx * 0.0052, wz * 0.0052, 5);
    h += mask * ridge * ridge * (62 + 120 * far) + far * (18 + 60 * N.ridged(x * 0.0017, z * 0.0017, 4) ** 2);
    // Lavaelver: smale, buktende renner. Bredden varierer, og noen steder åpner de seg til innsjøer.
    const course = Math.abs(N.fbm(wx * 0.0027 + 21.7, wz * 0.0027 - 13.9, 2));
    const width = 0.035 + 0.05 * smooth(-0.1, 0.45, N.fbm(x * 0.003 - 17, z * 0.003 + 29, 2));
    const channel = (1 - smooth(width, width + 0.05, course)) * (1 - 0.8 * mask);
    h += (-5 - h) * channel;
    return lava - base + h;
  },
};
