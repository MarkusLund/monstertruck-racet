// Kjøres i Chrome av kjor.mjs: gir de ferdige prøvene, venstre og høyre kanal etter hverandre.
import { clock, FRAME, graphs } from './grafer.js';

const RATE = 48000;
window.names = Object.keys(graphs);
window.play = async (name) => {
  const [secs, build] = graphs[name], frames = Math.ceil((secs * RATE) / FRAME), ctx = new OfflineAudioContext(2, frames * FRAME, RATE), fns = [], tick = clock();
  build(ctx, ctx.destination, (fn) => fns.push(fn));
  const run = (i) => { const t = (i * FRAME) / RATE; tick(t); for (const fn of fns) fn(t); };
  if (fns.length) for (let i = 1; i < frames; i++) ctx.suspend((i * FRAME) / RATE).then(() => { run(i); ctx.resume(); });
  run(0);
  const b = await ctx.startRendering(), all = new Float32Array(b.length * 2);
  all.set(b.getChannelData(0)); all.set(b.getChannelData(1), b.length);
  const url = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(new Blob([all])); });
  return url.slice(url.indexOf(',') + 1);
};
