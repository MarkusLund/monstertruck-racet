import { clamp } from './util.js';

// Valgene fra forrige gang (bane, runder, boter, nivå, trucker og om spiller 2 er med) ligger i nettleseren.
const SAVE_KEY = 'monstertruck.setup.v1';
export const saved = (() => { try { const v = JSON.parse(localStorage.getItem(SAVE_KEY)); return v && typeof v === 'object' ? v : {}; } catch { return {}; } })();
export function save(changes) {
  Object.assign(saved, changes);
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(saved)); } catch { /* ingen lagring */ }
}
export const savedInt = (v, max, fallback) => (Number.isInteger(v) ? clamp(v, 0, max) : fallback);

// Fast id for denne nettleseren, så spillserveren gir oss tilbake samme truck etter en ny innlasting eller ny tilkobling.
export function playerId() {
  const fresh = () => crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  try {
    let id = localStorage.getItem('monstertruck-pid');
    if (!id) localStorage.setItem('monstertruck-pid', (id = fresh()));
    return id;
  } catch { return fresh(); }
}
