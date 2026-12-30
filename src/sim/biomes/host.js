// Terrengparametrene for høstskog: myke skogsåser, jorder, tjern i søkkene og avrundede fjell i det fjerne (se mountain() og groundHeight() i terrain.js).

import * as M from '../math.js';

// Jorder og enger (0..1). Terrenget flater ut her, bakken blir gyllen (host-visual.js), og skogen gir plass til gårder og høyballer.
export function meadow(x, z) {
  const v = M.sin(x * 0.0083 + 1.3 * M.sin(z * 0.0061 + 0.8)) * M.cos(z * 0.0092 - 1.1 * M.sin(x * 0.0055 - 2.1));
  const t = Math.max(0, Math.min(1, (v - 0.3) / 0.22));
  return t * t * (3 - 2 * t);
}

export default {
  peaks: [[720, 1], [360, 0.55], [180, 0.26], [90, 0.1]],
  mountainAmp: 20,
  upSlope: 0.42, downSlope: 0.5, // slake lier inntil veien, så skogen og jordene synes
  crag: 3,
  waterBelow: (lo) => lo - 3.6,
  shape(m, x, z, { noise: N, base, broad, far, smooth, water }) {
    const field = meadow(x, z) * (1 - far);
    // Åser med koller; jordene ligger flatere og litt lavere.
    let h = -4 + broad * 17 + N.fbm(x * 0.0075, z * 0.0075, 3) * 12 * (1 - 0.8 * field) - 3 * field;
    // Fjellrekke bak åsene: brede, avrundede fjell med én og annen markert topp.
    h += far * (30 + 210 * M.pow(N.ridged(x * 0.00085 + 3.7, z * 0.00085 - 1.9, 4), 1.7) + 40 * N.fbm(x * 0.0031, z * 0.0031, 3));
    // Tjern: runde søkk ned under vannstanden.
    const basin = N.fbm(x * 0.0036 - 14.2, z * 0.0036 + 8.8, 2);
    return h + (water - base - 4 - h) * smooth(0.2, 0.34, basin) * (1 - far);
  },
};
