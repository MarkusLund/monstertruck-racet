// Kjøres i TV-appen i simulatoren (startargumentet -js, se docs/tv.md). Stiller opp ett motiv og lar det stå stille, så tv.mjs kan ta
// bildet. Løpene er ekte og kjøres av spillets egen datasjåfør, som i motiver.mjs. tv.mjs pakker filen sammen med SCENE.
import { createAI } from '../../src/sim/ai.js';

const g = window.__game, { game, renderer, input, host } = g, DT = 1 / 60, S = SCENE;
const drivers = {};
let step = 0, kamera = null, filming = false;

const trykk = (code) => { for (const type of ['keydown', 'keyup']) { window.dispatchEvent({ type, code, repeat: false, preventDefault() {} }); if (type === 'keydown') g.simulate(DT); } };
const tegn = (dt) => { filming = true; try { renderer.draw(game, dt, step * DT, host.slots.map((x, i) => i).filter((i) => host.slots[i].kind !== 'ai')); } finally { filming = false; } };
const klar = () => __n.log('MOTIV KLART');

// Spill-løkka tegner videre, men da skal ingenting bevege seg.
const draw = renderer.draw.bind(renderer);
renderer.draw = (gm, dt, ...rest) => draw(gm, filming ? dt : 0, ...rest);
Object.assign(renderer.gfx, { maxMp: 99, maxDpr: 9 });
renderer.quality = 1.25; // tegnes litt større enn skjermen, så kantene blir jevne
renderer.applySize();

// Som i spill.mjs: kameraet følger truck nr. `truck` nærmere og litt fra siden.
const { fx, chase } = renderer, apply = fx.applyCamera.bind(fx);
fx.applyCamera = (cam, i, time) => {
  apply(cam, i, time);
  if (!kamera) return;
  const { truck = i, rundt = 0, avstand = 11, høyde = 4, mot = [6, 0, 2], fov = 58 } = kamera, t = game.trucks[truck];
  const a = chase[truck].angle + rundt, base = t.floor + (t.y - t.floor) * 0.6, fram = a - rundt * 0.6, [m, s, o] = mot;
  cam.position.set(t.x - Math.cos(a) * avstand, base + høyde, t.z - Math.sin(a) * avstand);
  cam.lookAt(t.x + Math.cos(fram) * m - Math.sin(fram) * s, base + o, t.z + Math.sin(fram) * m + Math.cos(fram) * s);
  cam.fov = fov;
  cam.updateMatrixWorld();
};

input.player = (k) => (drivers[k] ? drivers[k].input(game, k) : { throttle: 0, steer: 0, brake: 0, jump: false });
const sjåfører = () => { for (let k = 0; k < S.spillere; k++) drivers[k] = createAI(game.seed, k, 2, null); };

function løp() {
  if (game.state !== 'countdown') throw new Error(`Løpet startet ikke: ${game.state}`);
  sjåfører();
  for (let i = 0; i < 60 * (3 + S.kjør); i++) { g.simulate(DT); step++; }
  if (S.trucks) {
    sjåfører();
    renderer.camReady = false;
    S.trucks.forEach(({ s = 0, lat = 0, fart = 38, ...felt }, i) => sett(i, { s: S.s + s, lat, fart, ...felt }));
  }
  for (let n = 0; n < S.steg; n++) {
    if (S.ved?.[n]) new Function('g', 'T', 'sett', S.ved[n])(g, game.trucks, sett);
    g.simulate(DT);
    step++;
    if (n > S.steg - 90) tegn(DT);
  }
  kamera = S.kamera ?? null;
  g.advance(0);
  setTimeout(klar, 3500); // meldingene fra det siste sekundet skal være borte
}
function sett(i, { s, lat = 0, lap = 1, fart = 38, ...felt }) {
  g.teleport(i, s, lat, lap);
  const t = game.trucks[i];
  Object.assign(t, { vx: Math.cos(t.theta) * fart, vz: Math.sin(t.theta) * fart, lapsDone: lap, ...felt });
}

if (S.lagre) { localStorage.setItem('monstertruck.kampanje.v1', JSON.stringify(S.lagre)); klar(); } else setTimeout(() => {
  if (S.kontrollere) {
    window.__native('padnames', Array.from({ length: S.kontrollere }, (_, slot) => ({ slot, kind: 'DualSense', signs: Array(10).fill('') })));
    window.__native('pads', Array.from({ length: S.kontrollere }, (_, slot) => ({ slot, id: 'Kontroller', a: [0, 0, 0, 0], b: Array(17).fill(0) })));
  }
  g.advance(DT);
  if (S.kampanje) {
    g.campaign.show();
    g.advance(DT);
    // Bekreft-trykkene fører til det neste løpet, som er bossen. taster: andre trykk, for garasjen.
    let n = 0;
    const neste = () => {
      if (n < S.taster.length) { trykk(S.taster[n++]); g.advance(DT); setTimeout(neste, 900); } else if (S.kjør !== undefined) løp(); else setTimeout(klar, 3000);
    };
    setTimeout(neste, 1500);
    return;
  }
  Object.assign(host.setup, { seed: S.seed, laps: 3 });
  g.setAi(S.boter, 2);
  g.advance(DT);
  // Først velger hver spiller truck: to trykk på egen kontroller er «bli med» og «klar». Siden går videre av seg selv litt etter at alle
  // er klare, og så starter Enter løpet. Uten kontrollere gjør Enter alt sammen.
  const pads = (ned) => window.__native('pads', Array.from({ length: S.kontrollere }, (_, slot) => ({ slot, id: 'Kontroller', a: [0, 0, 0, 0], b: Array.from({ length: 17 }, (_, i) => (ned && i === 0 ? 1 : 0)) })));
  let runde = 0;
  const videre = () => {
    if (game.state === 'countdown') { løp(); return; }
    runde++;
    if (S.kontrollere && runde <= 2) for (const ned of [true, false]) { pads(ned); g.advance(DT); }
    else if (S.kontrollere && runde <= 6) g.advance(DT);
    else {
      trykk('Enter');
      if (game.state === 'menu') g.advance(DT);
    }
    setTimeout(videre, 900);
  };
  videre();
}, 1500);
