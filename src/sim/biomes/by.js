// Terrengparametrene for neonbyen: flat byslette med kai, havnebasseng og kanal (se mountain() og groundHeight() i terrain.js).

import * as M from '../math.js';

export default {
  peaks: [[900, 1], [420, 0.5], [190, 0.22]],
  mountainAmp: 4,
  upSlope: 0.35, downSlope: 0.75,
  crag: 0,
  bumpScale: 0.3, // småkulene dempes: byen er nesten flat
  // mem: banens eget minne. Her: midtpunkt og halv utstrekning, og hvor havna og kanalen ligger (fra banens støy).
  waterBelow(lo, base, track, mem) {
    const xs = track.pts.map((p) => p.x), zs = track.pts.map((p) => p.z);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    Object.assign(mem, { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2 });
    return lo - 2.6;
  },
  // Byen ligger på veiens middelhøyde. Havna er et langt basseng på den ene langsiden av banen, med bydel på den andre siden av vannet.
  // Kanalen skjærer gjennom byen og fylles igjen der veien krysser den (terrain.js holder veien oppe).
  shape(m, x, z, { noise: N, base, far, smooth, water: sea, mem }) {
    if (mem.side === undefined) {
      mem.side = N.noise(0.37, 0.61) > 0 ? 1 : -1;
      mem.canal = (N.noise(3.71, 1.37) > 0 ? 1 : -1) * (0.4 + 0.2 * Math.abs(N.noise(9.13, 4.77)));
      mem.sway = N.noise(5.21, 8.43) * 6;
    }
    const { cx, cz, hx, hz, side, canal, sway } = mem;
    const v = (z - cz) * side - hz + 14 * M.sin(x * 0.011 + sway);
    const harbour = smooth(44, 53, v) * (1 - smooth(290, 300, v));
    const cut = (1 - smooth(10, 15, Math.abs(x - cx - canal * hx - 18 * M.sin(z * 0.012 + sway)))) * smooth(-2 * hz - 300, -2 * hz - 280, v);
    const street = Math.max(1.2, sea - base + 5) + N.fbm(x * 0.004, z * 0.004, 2) * 2 + far * 3;
    return street + (sea - base - 9 - street) * Math.max(harbour, cut);
  },
};
