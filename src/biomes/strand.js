// Terrengparametrene for strand og palmer: lavt, mykt kystlandskap (se mountain() og groundHeight() i terrain.js).
let sea = 0; // havnivået (satt av waterBelow, som terrain.js kaller før terrenget brukes)

export default {
  // Lave, brede bølger: slake bakker og noen få knauser/øyer. [bølgelengde, amplitude].
  peaks: [[520, 1], [260, 0.55], [130, 0.3], [60, 0.12], [30, 0.05]],
  mountainAmp: 15, // lavt terreng
  upSlope: 0.3, downSlope: 0.32, // slake strender og bakker
  crag: 2, // nesten ingen brattkant
  // Havet ligger bare noen få meter under det laveste veipunktet (veien blir aldri oversvømt).
  // Havnivået huskes i `sea`, så shape() kan legge landskapet relativt til havet og ikke veien (veien kan stige 40 m).
  waterBelow: (lo) => (sea = lo - 3.4),
  // Legger landskapet lavt rundt havnivået: bukter og strender i lavlandet, grønne knauser og små øyer. m er relativt til base.
  shape: (m, x, z, { noise, base, broad, far, land }) => {
    const knoll = Math.max(0, noise.fbm(x * 0.0035 + 7.1, z * 0.0035 - 3.3, 2)) * 22 * land;
    const island = Math.max(0, noise.fbm(x * 0.0065 - 11.9, z * 0.0065 + 5.2, 2) - 0.12) * 60;
    return sea - base + 1.5 + broad * 11 + knoll + island - far * 6;
  },
};
