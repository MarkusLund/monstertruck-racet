// Input fra en spiller over nettet (`in`), likt hos verten (host.js) og i workeren. Appen sender også løpenummer `k` og
// antall hopptrykk `jn`: en gammel pakke forkastes, et hopp som gikk tapt tas igjen av telleren, og tier appen (låst
// telefon) slipper trucken gassen. Uten `k` og `jn` gjelder bare den siste meldingen.
export const IDLE = { throttle: 0, steer: 0, brake: 0, jump: false };
const SILENCE = 500; // ms
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// p: spilleren hos verten ({ input }). now: ms.
export function readInput(p, m, now) {
  if (!Number.isFinite(m.th) || !Number.isFinite(m.st)) return;
  if (Number.isFinite(m.k)) {
    if (m.k <= p.k && now - p.at < SILENCE) return; // etter en stillhet kan klienten ha startet tellingen på nytt
    p.k = m.k;
    p.at = now;
    if (Number.isFinite(m.jn)) {
      if (m.jn > p.jn) p.hop = true;
      p.jn = m.jn;
    }
  }
  p.input = { throttle: clamp(m.th, 0, 1), steer: clamp(m.st, -1, 1), brake: clamp(+m.br || 0, 0, 1), jump: !!m.jp };
}

// Input til neste simuleringssteg. Et nytt hopptrykk gjelder i ett steg, også om knappen alt er sluppet.
export function takeInput(p, now) {
  if (p.k !== undefined && now - p.at >= SILENCE) return IDLE;
  if (!p.hop) return p.input;
  p.hop = false;
  return { ...p.input, jump: true };
}
