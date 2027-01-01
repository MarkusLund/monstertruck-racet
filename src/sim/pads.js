import { posAt, curveAt, maxCurve, SPACING } from './track.js';
import { groundHeight, deckOver, roadHeight } from './terrain.js';

// Boost-pads på bakken. Plasseringen avhenger bare av banen (som lages fra frøet),
// så verten og alle klienter får de samme padsene uten å sende noe over nettet.
export const PAD_TURBO = 1.4; // sekunder med turbo
export const PAD_LENGTH = 7; // langs banen
export const PAD_HALF_WIDTH = 3.4;

// Terrenget må være bygget (setTerrain) før padsene plasseres, så y blir bakkehøyden og vi vet hvor bakkene er.
// Pads ligger der farten betyr noe: på vei ut av en sving mot en rett strekning, i starten av en motbakke og på tilløpet til et
// stort hopp. Annenhver gruppe er et par side om side og én i midten. Aldri på ramper, landinger, bro eller item-bokser.
export function placePads(track) {
  const groups = Math.max(4, Math.round(track.length / 300));
  const avoid = [
    ...track.jumps.map((j) => ({ s0: j.s0 - 14, s1: j.s1 + 30 })),
    ...track.tunnels.map((t) => ({ s0: t.s0 - 20, s1: t.s1 + 10 })),
    ...track.boxRows.map((s) => ({ s0: s - 16, s1: s + 16 })),
  ];
  const spots = [];
  for (let s = 70; s < track.length - 70; s += 6) {
    if (avoid.some((a) => s > a.s0 && s < a.s1) || track.zones.some((z) => s > z.s0 - 12 && s < z.s1 + 12)) continue;
    let straight = 0;
    while (straight < 130 && Math.abs(curveAt(track, s + straight)) < 1 / 90) straight += SPACING * 2;
    const exit = maxCurve(track, s - 34, s - 4) > 1 / 80 ? 45 : 0;
    const uphill = Math.max(0, roadHeight(s + 60) - roadHeight(s)) * 5;
    const runUp = track.jumps.some((j) => j.kind === 'stor' && j.s0 - s > 18 && j.s0 - s < 45) ? 60 : 0;
    spots.push({ s, score: straight < 40 ? straight - 100 : straight + exit + uphill + runUp });
  }
  spots.sort((a, b) => b.score - a.score || a.s - b.s);
  const chosen = [];
  for (let gap = track.length / (groups + 1); chosen.length < groups && gap > 40; gap *= 0.8) {
    for (const { s, score } of spots) {
      if (score < 0 && gap > 80) break; // i svingene bare når det ikke finnes nok andre steder
      if (chosen.length < groups && chosen.every((c) => Math.min(Math.abs(c - s), track.length - Math.abs(c - s)) >= gap)) chosen.push(s);
    }
  }
  chosen.sort((a, b) => a - b);
  return chosen.flatMap((s, g) => (g % 2 ? [0] : [-4.2, 4.2]).map((lat) => {
    const p = posAt(track, s, lat);
    return { s, lat, x: p.x, y: groundHeight(p.x, p.z) + deckOver(track, s, p.x, p.z), z: p.z, theta: p.theta };
  }));
}

// Ligger trucken på en pad (og ikke høyt over bakken)?
export function onPad(pad, t, length) {
  let ds = t.s - pad.s;
  ds -= Math.round(ds / length) * length;
  return Math.abs(ds) < PAD_LENGTH / 2 + 1 && Math.abs(t.lat - pad.lat) < PAD_HALF_WIDTH + 0.6 && t.y - t.floor < 1.5;
}
