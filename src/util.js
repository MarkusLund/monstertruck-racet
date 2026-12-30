// Små hjelpere som deles av vert, klient, skjerm og plattform.
export const $ = (id) => document.getElementById(id);
export const esc = (x) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
export const setClass = (el, cls) => { if (el.className !== cls) el.className = cls; };
export const IDLE = { throttle: 0, steer: 0, brake: 0, jump: false }; // input fra en spiller som ikke gjør noe
