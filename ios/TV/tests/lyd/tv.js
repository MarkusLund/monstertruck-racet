// Kjøres i JavaScriptCore av lyd.mm. render(n) der regner ut n blokker à 128 prøver.
import '../../../../src/tv/browser.js';
import { clock, FRAME, graphs, race } from './grafer.js';
import { Sound } from '../../../../src/sound.js';

globalThis.play = (name) => {
  const [secs, build] = graphs[name], ctx = new AudioContext(), fns = [], tick = clock();
  build(ctx, ctx.destination, (fn) => fns.push(fn));
  for (let i = 0; i < (secs * ctx.sampleRate) / FRAME; i++) {
    const t = (i * FRAME) / ctx.sampleRate;
    __n.frame(); tick(t);
    for (const fn of fns) fn(t);
    render(FRAME / 128);
  }
};
// Spillet i bilder på 1/60 sekund, mens lydtråden går for seg selv. Løpet begynner på nytt hvert 40. sekund.
globalThis.live = () => {
  const s = new Sound(), tick = clock(); s.unlock();
  let step = race(s), from = 0, last = 0;
  return () => {
    const t = s.ctx.currentTime;
    if (t - from > 40) { from = t; step = race(s); }
    __n.frame(); tick(t); step(t - from, t - last); last = t; s.music.tick();
    return t;
  };
};
