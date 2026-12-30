// Kampanjeløp i ren simulering: sjåførmodeller som ligner barn og voksne, og ett løp slik verten kjører det.
import { Game, DT, mulberry } from '../src/sim/game.js';
import { posAt } from '../src/sim/track.js';
import { createAI } from '../src/sim/ai.js';
import { createAssist } from '../src/sim/assist.js';
import { createBoss } from '../src/sim/boss.js';
import { BOSSES, planRace } from '../src/sim/campaign.js';
import { RaceStats } from '../src/stats.js';

const VIEW = 120; // så langt foran (meter) ser spilleren bossen godt
const CLOSE = 60; // og så nær hverandre er løpet jevnt
const PASSED = 5; // og så mye foran må man være før ledelsen har skiftet

// Antakelser, ikke målt på barn. delay: reaksjonstid i steg, dead: vinkelfeilen de ikke ser, err og wander: hvor mye styringen og
// linja bommer, gas: hvor ofte gassen er inne, og digital: helt til siden eller ikke i det hele tatt. De holder gassen inne, reagerer
// for sent, hopper ikke og unngår ikke feller. help: kjørehjelpen (assist.js).
export const DRIVERS = {
  nybegynner: { delay: 30, digital: true, dead: 0.2, err: 0.5, wander: 8, gas: 0.6 },
  hjulpet: { delay: 30, digital: true, dead: 0.2, err: 0.5, wander: 8, gas: 0.6, help: 1 },
  liten: { delay: 22, digital: true, dead: 0.18, err: 0.35, wander: 6, gas: 0.8 },
  barn: { delay: 15, digital: true, dead: 0.12, err: 0.2, wander: 4, gas: 1 },
  ovet: { delay: 10, digital: false, dead: 0.03, err: 0.08, wander: 2, gas: 1 },
};

const turnTo = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function createDriver(name, seed) {
  const d = DRIVERS[name], rand = mulberry(seed * 31 + 5), late = new Array(d.delay).fill(0);
  let wander = 0, goal = 0, change = 0, slack = false, error = 0, still = 0, reverse = 0;
  return (game) => {
    const t = game.trucks[0];
    if (game.state === 'countdown') return { throttle: 1, steer: 0, brake: 0, jump: false };
    if ((change -= DT) <= 0) { goal = (rand() * 2 - 1) * d.wander; change = 1 + rand() * 1.5; slack = rand() < 1 - d.gas; }
    wander += (goal - wander) * 0.05;
    error += ((rand() * 2 - 1) * d.err - error) * 0.1;
    const p = posAt(game.track, t.s + 12 + t.speed * 0.5, wander), off = turnTo(Math.atan2(p.z - t.z, p.x - t.x) - t.theta);
    still = t.speed < 1.5 && t.rescue <= 0 ? still + DT : 0;
    if (still > 2.5) { reverse = 1.2; still = 0; }
    if ((reverse -= DT) > 0) return { throttle: 0, steer: off > 0 ? -1 : 1, brake: 1, jump: false };
    const steer = off * 2.2 + error;
    late.push(d.digital ? (Math.abs(steer) < d.dead ? 0 : Math.sign(steer)) : Math.max(-1, Math.min(1, steer)));
    return { throttle: slack ? 0 : 1, steer: late.shift(), brake: 0, jump: false };
  };
}

// Ett løp i kampanjen med sjåføren på plass 0. Gir result til settle, og mot en boss hvor jevnt det var og hva han fikk vist:
// warned: varslene han fikk, used: så mange ganger særtrekket ble brukt, seen: så mange av dem spilleren så, close: andelen av tiden de var nær hverandre,
// swaps: hvor ofte ledelsen skiftet, gap: hvor langt foran bossen spilleren var til slutt, og hits: hvor ofte spilleren gikk på.
export function runEvent(event, lvl, driver, { record, salt = 1 } = {}) {
  const plan = planRace(event, { lvl, record }), n = 1 + plan.ais.length, seed = salt * 1009 + plan.seed;
  const game = new Game(mulberry(seed), n), stats = new RaceStats();
  game.start(n, plan.seed, { laps: plan.laps });
  const drive = createDriver(driver, seed), assist = createAssist(seed, 0, DRIVERS[driver].help ?? 0);
  const ais = plan.ais.map((a, i) => createAI(seed, i + 1, a.level, a.style));
  const boss = plan.boss && createBoss(BOSSES[plan.boss], 1), habit = { elgar: 'trickland', klara: 'boost' }[plan.boss];
  const [me, rival] = game.trucks, duel = { warned: 0, used: 0, seen: 0, close: 0, swaps: 0, hits: 0, items: {} };
  let steps = 0, leader = null, stuck = false;
  const show = (what) => {
    const ahead = rival.dist - me.dist;
    duel.used++;
    duel.items[what] = (duel.items[what] ?? 0) + 1;
    if ((ahead > 0 && ahead < VIEW) || (what === 'barricade' && ahead < 0)) duel.seen++;
  };
  while (game.state !== 'finished' && game.time < 600) {
    boss?.step(game);
    for (const e of game.events) if (e.type === 'item') show(e.item); else duel.warned++;
    game.step([assist.input(game, drive(game)), ...ais.map((ai, i) => ai.input(game, i + 1))]);
    stats.sync(game.seed, n, game.time);
    for (const e of game.events) {
      stats.event(e, game.time);
      if (e.type === habit && e.truck === 1) show(e.type);
    }
    game.events.length = 0;
    if (!boss || game.state !== 'racing') continue;
    steps++;
    if (Math.abs(me.dist - rival.dist) < CLOSE) duel.close++;
    if (Math.abs(me.dist - rival.dist) > PASSED) {
      const first = me.dist > rival.dist ? me : rival;
      if (leader && first !== leader) duel.swaps++;
      leader = first;
    }
    const trouble = me.slick > 0 || me.stun > 0 || game.barricades.some((b) => b.hit);
    if (trouble && !stuck) duel.hits++;
    stuck = trouble;
  }
  const finished = game.state === 'finished', place = game.place(me), { wrecks, style } = stats.trucks[0];
  const result = { finished, place, score: me.score, wrecks, style, time: finished && place === 1 ? game.finishTime : null };
  return { result, duration: game.time, level: plan.ais[0]?.level, ...(boss && { duel: { ...duel, close: duel.close / steps, gap: me.dist - rival.dist } }) };
}
