// Bilvrak på banen som monstertruckene kan knuse. Ren logikk (ingen three/DOM). Plasseringen avhenger bare av banen og frøet,
// så bare hvilke vrak som er knust sendes over nettet (game.wrecks[i].crushed).
import { STYLES, halfWidthAt, maxCurve, openSpot, jumpSpans, posAt } from './track.js';

export const WRECK_HALF_LENGTH = 2.2, WRECK_HALF_WIDTH = 1.1, WRECK_HEIGHT = 1.4;

const START_CLEAR = 160; // ingen vrak så nær startstreken (meter)
const FREE_LAT = 3.4; // vrakene holder seg minst så langt fra midtlinjen, så den ene siden og midten alltid er fri
const EDGE = 1.8; // og så langt innenfor kanten av asfalten

function mulberry(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Vrak: { s, lat, x, z, theta, color } der theta er retningen bilen peker og color er 0..5 (utseendet velges i rendereren).
// Grupper på 2–5 på den ene siden av veien: parkert på tvers ved siden av hverandre, i kø etter hverandre, eller i en haug.
// Aldri på ramper, landinger, bro, start, item-bokser, pads, annet underlag eller i krappe svinger.
export function placeWrecks(track, seed) {
  const rand = mulberry((seed ^ 0x6a09e667) >>> 0);
  const wrecks = [];
  const avoid = [
    ...track.shortcuts.map((c) => ({ s0: c.s0 - 10, s1: c.s1 + 10 })),
    ...track.boxRows.map((s) => ({ s0: s - 12, s1: s + 12 })),
    ...(track.pads || []).map((p) => ({ s0: p.s - 14, s1: p.s + 22 })),
    ...(track.surfaces || []).map((f) => ({ s0: f.s0 - 4, s1: f.s1 + 4 })),
    { s0: 0, s1: START_CLEAR }, { s0: track.length - START_CLEAR, s1: track.length },
  ];
  const wide = jumpSpans(track, 30, 60), tight = jumpSpans(track, 16, 32); // trange baner får vrak litt nærmere hoppene
  const add = (s, lat, turn) => {
    const p = posAt(track, s, lat);
    wrecks.push({ s, lat, x: p.x, z: p.z, theta: p.theta + turn, color: Math.floor(rand() * 6) });
  };
  const want = Math.max(2, Math.min(5, STYLES[track.style].wrecks + Math.floor(rand() * 2)));
  for (let g = 0, tries = 0; g < want && tries < want * 16 || (g < 2 && tries < 200); tries++) {
    const form = Math.floor(rand() * 3);
    const len = [6, 28, 14][form]; // hvor mye av banen gruppen trenger
    const s = openSpot(track, START_CLEAR + rand() * (track.length - 2 * START_CLEAR - len), 5, len + 5, avoid.concat(tries < want * 8 ? wide : tight), 90);
    if (s === null || maxCurve(track, s - 25, s + len) > 1 / (tries < want * 8 ? 60 : 34)) continue; // finnes det ikke rette nok steder, får svingene duge
    const side = rand() < 0.5 ? -1 : 1;
    const out = Math.min(halfWidthAt(track, s), halfWidthAt(track, s + len)) - EDGE;
    if (form === 0) {
      // På rad ved siden av hverandre, med fronten i kjøreretningen.
      const n = Math.min(4, 1 + Math.floor((out - FREE_LAT) / 2.6));
      for (let k = 0; k < n; k++) add(s + 3 + rand() * 0.8, side * (FREE_LAT + k * 2.6), (rand() - 0.5) * 0.25);
    } else if (form === 1) {
      // I kø etter hverandre: kan kjøres over som en rekke.
      const n = 3 + Math.floor(rand() * 3), lat = FREE_LAT + 0.8 + rand() * (out - FREE_LAT - 0.8);
      for (let k = 0; k < n; k++) add(s + 2 + k * 5.6, side * lat, (rand() - 0.5) * 0.3);
    } else {
      // Haug: litt hulter til bulter.
      const n = 2 + Math.floor(rand() * 2);
      for (let k = 0; k < n; k++) add(s + 3 + k * 5, side * (FREE_LAT + 0.6 + ((k % 2) * 0.8 + rand() * 0.2) * (out - FREE_LAT - 0.6)), (rand() - 0.5) * 2.4);
    }
    const apart = tries < want * 4 ? 110 : 45;
    avoid.push({ s0: s - apart, s1: s + len + apart });
    g++;
  }
  return wrecks;
}
