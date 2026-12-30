// Terrengparametrene for ørken: lave, myke sanddyner med noen få flatetoppede mesas (se mountain() og groundHeight() i terrain.js).
import * as M from '../math.js';

export default {
  // Fjellfeltet er dempet: brede, slake bølger (selve formen kommer fra shape).
  peaks: [[900, 1], [420, 0.5], [190, 0.22]],
  mountainAmp: 9,
  upSlope: 0.6, downSlope: 0.9, // slake sider mot veien (dynene), mesaene får bratte kanter lenger ute
  crag: 3,
  waterBelow: null, // ingen vann
  // Dyner (lange, asymmetriske rygger på tvers av vindretningen) + mesas der en rolig støymaske er høy.
  shape(m, x, z, { noise: N, far, smooth }) {
    // Dempet utgangsform: den vanlige fjellstøyen blir bare myke åser.
    let h = m * 0.28;
    // Dyner: to lag, vridd av lav støy så de ikke blir rette. Skarpere kam enn dal.
    const wx = x + 60 * N.fbm(x * 0.004, z * 0.004, 2), wz = z + 60 * N.fbm(x * 0.004 + 9.1, z * 0.004 - 4.7, 2);
    const u = wx * 0.0058 + wz * 0.0021;
    const dune = 1 - Math.abs(M.sin(u * Math.PI + 0.6 * M.sin(wz * 0.006)));
    const dunes = (dune * dune - 0.35) * 15 + N.fbm(x * 0.012, z * 0.012, 2) * 3.5;
    const bigDunes = N.fbm(x * 0.0016 + 40, z * 0.0016, 2) * 11;
    h += (dunes + bigDunes) * (0.6 + 0.4 * smooth(0, 1, Math.abs(N.fbm(x * 0.002 + 3, z * 0.002, 2)) * 3));
    // Mesas: flat topp, bratt kant, lagdelte terrasser. Flere og høyere langt unna banen.
    const mask = N.fbm(x * 0.00125 + 7.3, z * 0.00125 - 2.1, 3);
    const t = smooth(0.14 - 0.06 * far, 0.2 - 0.06 * far, mask);
    if (t > 0) {
      const top = 42 + 22 * smooth(0.2, 0.45, mask) + 30 * far;
      const terrace = Math.round(top / 11) * 11; // trinnvise hyller
      const plateau = terrace + N.fbm(x * 0.02, z * 0.02, 2) * 1.2;
      h = h + (plateau - h) * t;
    }
    return h;
  },
};
