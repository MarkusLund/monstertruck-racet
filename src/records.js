// Beste løptid, lagret i localStorage: totalt og per bane (frø). Tider med ulikt antall runder kan ikke sammenlignes, så
// hvert rundetall har sin egen liste. All tilgang er pakket inn i try/catch, så spillet fungerer også når lagring er
// blokkert (privat vindu, ingen tilgang).
import { LAPS } from './sim/game.js';

const KEY = 'monstertruck.records.v2'; // tidene i v1 er fra før banene fikk tunneler og kløfter, og de banene finnes ikke lenger
const MAX_SEEDS = 50;

const isObject = (v) => !!v && typeof v === 'object';
const clean = (r) => ({ best: Number.isFinite(r?.best) ? r.best : null, seeds: isObject(r?.seeds) ? r.seeds : {} });

function read() {
  try {
    const r = JSON.parse(localStorage.getItem(KEY));
    if (isObject(r)) return r;
  } catch { /* ingen lagring */ }
  return {};
}

// Vanlige løp (LAPS runder) ligger øverst i objektet, slik de alltid har gjort, og de andre rundetallene under `laps`.
export function loadRecords(laps = LAPS) {
  const all = read();
  return clean(laps === LAPS ? all : all.laps?.[laps]);
}

// Rekorden på én bane (null = ikke kjørt).
export function trackRecord(seed, laps) {
  const t = loadRecords(laps).seeds[`s${seed}`];
  return Number.isFinite(t) ? t : null;
}

// Registrerer en løptid. Returnerer rekordene slik de var før denne tiden (null = ingen), og om tiden slo dem.
export function submitTime(seed, time, laps = LAPS) {
  const rec = loadRecords(laps);
  const prevBest = rec.best;
  const key = `s${seed}`; // bokstavprefiks så nøklene beholder rekkefølgen de ble lagt inn i
  const prevTrack = Number.isFinite(rec.seeds[key]) ? rec.seeds[key] : null;
  const result = {
    newRecord: prevBest === null || time < prevBest,
    newTrackRecord: prevTrack !== null && time < prevTrack,
    best: prevBest,
    trackBest: prevTrack,
  };
  if (result.newRecord) rec.best = time;
  if (prevTrack === null || time < prevTrack) {
    delete rec.seeds[key];
    rec.seeds[key] = time;
    const keys = Object.keys(rec.seeds);
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_SEEDS))) delete rec.seeds[k];
  }
  const all = read(), others = isObject(all.laps) ? all.laps : {};
  const next = laps === LAPS ? { ...all, ...rec } : { ...clean(all), laps: { ...others, [laps]: rec } };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ingen lagring */ }
  return result;
}
