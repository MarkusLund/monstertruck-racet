// Løpsstatistikk som telles lokalt fra hendelsene (hos verten og hos hver klient): triks, knuste vrak, stilpoeng og rundetider.
// Ren logikk uten DOM. event() returnerer også meldingen HUD-en skal vise, så teksten er lik overalt.
import { LAPS } from './sim/game.js';

const TRICK_POINTS = 100; // det n-te trikset i samme hopp gir n ganger så mye
const CRUSH_POINTS = 50; // og det n-te vraket på rad likeså
const CRUSH_CHAIN = 3; // sekunder mellom to vrak som regnes som «på rad»
const START_POINTS = 100, PERFECT_POINTS = 150;

export function fmtTime(t) {
  const tenths = Math.floor(Math.max(0, t) * 10 + 1e-6);
  const m = Math.floor(tenths / 600), s = (tenths - m * 600) / 10;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

// Navnet på alle triksene i ett hopp. kinds: 1–2 er saltoer, 3–4 er ruller.
export function trickName(kinds) {
  const n = kinds.length;
  const flips = kinds.filter((k) => k <= 2).length;
  const mixed = flips > 0 && flips < n;
  const word = mixed ? 'TRIKS' : flips ? 'SALTO' : 'RULLE';
  if (n <= 1) return `${word}!`;
  if (n === 2) return mixed ? 'DOBBELT TRIKS!' : `DOBBEL ${word}!`;
  if (n === 3) return mixed ? 'TRIPPELT TRIKS!' : `TRIPPEL ${word}!`;
  return `${n}× ${word}!`;
}

const fresh = (time) => ({
  tricks: 0, wrecks: 0, style: 0,
  laps: [], best: null,
  lapStart: time < 1 ? 0 : null, // koblet til midt i et løp: første hele runde begynner når streken passeres
  kinds: [], chain: 0, crushAt: -99,
});

export class RaceStats {
  constructor() {
    this.seed = null;
    this.time = 0;
    this.done = false;
    this.trucks = [];
  }

  // Nullstiller når et nytt løp har begynt (nytt frø, nytt antall trucker eller klokka har gått tilbake). Hos en klient kan klokka
  // gå litt fram og tilbake, men den er aldri 0 etter start: da er løpet avbrutt, også om det bare var i gang et øyeblikk.
  sync(seed, n, time) {
    if (seed !== this.seed || n !== this.trucks.length || time < this.time - 0.5 || (time === 0 && this.time > 0)) {
      this.seed = seed;
      this.done = false;
      this.trucks = Array.from({ length: n }, () => fresh(time));
    }
    this.time = time;
  }

  // Løpende tid på runden trucken er inne i (null når starten er ukjent).
  lapTime(i, time) {
    const s = this.trucks[i];
    return !s || s.lapStart === null ? null : Math.max(0, time - s.lapStart);
  }

  // Beste runde av alle i løpet.
  fastest() {
    const best = this.trucks.map((s) => s.best).filter((b) => b !== null);
    return best.length ? Math.min(...best) : null;
  }

  finishLap(s, time) {
    const lap = s.lapStart === null ? null : time - s.lapStart;
    s.lapStart = time;
    if (lap === null) return { lap, record: false };
    const record = s.best !== null && lap < s.best;
    s.laps.push(lap);
    s.best = s.best === null ? lap : Math.min(s.best, lap);
    return { lap, record };
  }

  // Returnerer { truck, kind: 'pop' | 'banner', text, sub, tone } eller null.
  event(e, time) {
    const s = this.trucks[e.truck];
    if (!s || this.done || s.done) return null;
    const pop = (text, points, tone, extra = '') => ({ truck: e.truck, kind: 'pop', text, sub: [points ? `+${points}` : '', extra].filter(Boolean).join(' · '), tone });
    switch (e.type) {
      case 'trick':
        s.kinds.push(e.kind || 1);
        return pop(trickName(s.kinds), TRICK_POINTS * s.kinds.length, 'trick');
      case 'trickland': {
        const n = Number.isInteger(e.count) && e.count > 0 ? e.count : s.kinds.length || 1; // hendelsen kan komme fra nettet
        const points = (TRICK_POINTS * n * (n + 1)) / 2;
        s.kinds = [];
        s.tricks += n;
        s.style += points;
        return pop('REN LANDING!', points, 'good', 'turbo');
      }
      case 'trickfail':
        s.kinds = [];
        return pop('KRASJLANDING!', 0, 'bad');
      case 'land':
      case 'rescue':
        s.kinds = [];
        return null;
      case 'crush': {
        s.chain = time - s.crushAt < CRUSH_CHAIN ? s.chain + 1 : 1;
        s.crushAt = time;
        s.wrecks++;
        const points = CRUSH_POINTS * s.chain;
        s.style += points;
        return pop(s.chain > 1 ? `KNUST ×${s.chain}` : 'KNUST!', points, 'crush');
      }
      case 'startboost': {
        const points = e.perfect ? PERFECT_POINTS : START_POINTS;
        s.style += points;
        return pop(e.perfect ? 'PERFEKT START!' : 'RAKETTSTART!', points, e.perfect ? 'perfect' : 'good');
      }
      case 'boss': return typeof e.text === 'string' && e.text ? pop(e.text, 0, 'boss') : null; // varselet før bossen bruker evnen sin
      case 'lap': {
        const { lap, record } = this.finishLap(s, time);
        const sub = lap === null ? '' : `${fmtTime(lap)}${record ? ' · din beste runde' : ''}`;
        const last = e.last ?? e.lap === LAPS - 1;
        return { truck: e.truck, kind: 'banner', text: last ? 'SISTE RUNDE!' : `RUNDE ${e.lap + 1}`, sub, tone: last ? 'last' : 'lap' };
      }
      case 'finish':
        this.finishLap(s, time);
        s.done = true; // truckene ruller videre etter mål, men det teller ikke
        this.done = !e.wait;
        return e.place ? { truck: e.truck, kind: 'banner', text: 'I MÅL!', sub: `${e.place}. plass`, tone: 'last' } : null;
      default: return null;
    }
  }
}
