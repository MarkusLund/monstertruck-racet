import { mulberry, DT, START_WINDOW, PERFECT_WINDOW } from './game.js';
import { posAt, wrapS, nearest, halfWidthAt, SPACING } from './track.js';
import { fenceAt, fenceLat } from './fences.js';
import { SURFACE, DIRT } from './surfaces.js';
import { MAX_SPEED, TRICK_TIME, DRIFT_TIERS, turnRate } from './truck.js';

// AI-motstander: ren funksjon av spilltilstanden (ingen DOM, ingen Math.random). Tilfeldighet kommer fra mulberry.
export const LEVELS = ['lett', 'middels', 'vanskelig'];
export const LEVEL_LABELS = ['Lett', 'Middels', 'Vanskelig'];

// tempo/burst: andel av topptempoet uten og med turbo; look: lookahead (m) ved stå og per m/s;
// gain: P-forsterkning på vinkelfeil; delay: reaksjonsforsinkelse i steg; wobble: feil i sideplassering (m) og styring;
// rubber/chase: gummibånd (maks nedbremsing for lederen, og ekstra innsats for den som henger etter); line: hvor tett den følger innersvingene (0..1).
// Sjanser (0..1): alert: ser miner, olje og raketter i tide, hop: hopp-drift i en sving, trick: triks i et stort svev, start: rakettstart.
const PARAMS = [
  { tempo: 0.7, burst: 0.92, look: 10, lookSpeed: 0.5, gain: 1.5, delay: 10, wobble: 4, steerErr: 0.22, rubber: 0.14, chase: 0.16, line: 0.15, alert: 0.35, hop: 0, trick: 0.25, start: 0.1 },
  { tempo: 0.88, burst: 1.2, look: 11, lookSpeed: 0.5, gain: 2, delay: 8, wobble: 2, steerErr: 0.1, rubber: 0.09, chase: 0.13, line: 0.45, alert: 0.65, hop: 0.35, trick: 0.55, start: 0.35 },
  { tempo: 1, burst: 1.5, look: 13, lookSpeed: 0.55, gain: 2.4, delay: 3, wobble: 0.6, steerErr: 0.02, rubber: 0.03, chase: 0, line: 0.75, alert: 0.92, hop: 0.8, trick: 0.9, start: 0.65 },
];
// Nivå -1: ekstra rolig, bare brukt i kampanjen.
const CALM = { ...PARAMS[0], tempo: 0.52, burst: 0.7, delay: 12, wobble: 4.5, chase: 0.05, alert: 0.2, trick: 0, start: 0 };
const ROWS = [CALM, ...PARAMS];
// Det bare en egen kjørestil endrer. drifter: sladder gjennom alle svingene den kan. leap: sekunder mellom hoppene på rett vei
// (0 = aldri). rally: så mange nivåer bedre kjører den fra start og når den er langt bak. wait: så mye saktere når den er langt foran.
const HABITS = { drifter: false, leap: 0, rally: 0, wait: 0 };
const OPENING = 8; // sekunder fra start med rally
// Hopp-drift: laveste fart (m/s), minste sving (radianer) og hvor mye av den (sekunder) som må være igjen.
const HOP = { from: 24, angle: 0.6, room: 1.3 }, DRIFTER_HOP = { from: 17, angle: 0.35, room: 0.8 };
const DRIFT_TEMPO = 0.55; // så fort kjører en drifter minst inn i svingene
const DRIFT_ENOUGH = DRIFT_TIERS[0] + 0.1; // og så lenge (ladning) holder den sladden, så den alltid gir turbo

const blend = (a, b, f) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v + (b[k] - v) * f]));

// Tallene for et nivå fra -1 til 2. Desimaler blander de to nærmeste radene, og hele nivåer gir raden slik den står.
function paramsFor(level) {
  const x = clamp(level, -1, PARAMS.length - 1) + 1;
  const a = ROWS[Math.floor(x)], b = ROWS[Math.ceil(x)], f = x % 1;
  const p = blend(a, b, f);
  p.delay = Math.round(p.delay); // hele steg
  return p;
}

// Personlighet per truck: hva den er mest glad i. item/coin/wreck/ramp: hvor sterkt den trekkes mot dem, hop/trick: ganges med sjansene.
const CHARACTERS = [
  { item: 1, coin: 0.8, wreck: 1, ramp: 0.8, hop: 1, trick: 1 }, // allsidig
  { item: 1, coin: 1.8, wreck: 0.8, ramp: 0.5, hop: 0.8, trick: 0.7 }, // samleren: mynter
  { item: 0.9, coin: 0.6, wreck: 2, ramp: 2, hop: 0.7, trick: 1.05 }, // stuntkjøreren: ramper, vrak og triks
  { item: 0.9, coin: 0.7, wreck: 1, ramp: 0.7, hop: 1.4, trick: 0.8 }, // drifteren
  { item: 1.8, coin: 0.7, wreck: 1.4, ramp: 1, hop: 0.9, trick: 1 }, // bråkmakeren: power-ups
];

const QUIET = { throttle: 0, steer: 0, brake: 0, jump: false };
const STUCK_SPEED = 1.5; // under dette regnes trucken som stillestående
const STUCK_TIME = 2; // sekunder stillestående før rygging
const REVERSE_TIME = 1.3;
const CORNER_GRIP = 0.82; // andel av svinghastigheten vi regner med å få brukt i en sving
const BRAKE_DECEL = 16; // m/s² når fartsprofilen regnes ut
const BRAKE_ZONE = 8; // m/s over målfart før full brems
const PLAN_EVERY = 5; // sideplasseringen planlegges på nytt så ofte (steg)
const PLAN_AHEAD = 75; // meter framover som planleggingen ser
const LANES = 9; // så mange sideplasseringer vurderes
const CORNER_K = 0.009; // krappere enn dette (rad/m) regnes som en sving
const LEAP_CLEAR = 1.6; // sekunder rett vei uten rampe som trengs for et hopp på flat vei, så man lander på hjulene

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// Alt AI-en trenger å vite om banen, regnet ut én gang per bane: glattet krumning med fortegn (positiv = høyre),
// fartsprofil (m/s, tar høyde for bremselengden), ideell sideplassering (-1..1 av halve bredden) og svingene.
const infoCache = new WeakMap();
function trackInfo(track) {
  let info = infoCache.get(track);
  if (info) return info;
  const { pts, count } = track;
  const at = (i) => (i + count) % count;
  const smooth = (arr, r) => arr.map((_, i) => {
    let sum = 0;
    for (let o = -r; o <= r; o++) sum += arr[at(i + o)];
    return sum / (2 * r + 1);
  });
  const raw = pts.map((p, i) => {
    const q = pts[at(i + 1)];
    return Math.atan2(p.tx * q.tz - p.tz * q.tx, p.tx * q.tx + p.tz * q.tz) / SPACING;
  });
  const k = smooth(raw, 2);
  const speed = k.map((c) => {
    let v = MAX_SPEED * 1.5;
    while (v > 12 && turnRate(v) * CORNER_GRIP < v * Math.abs(c)) v -= 0.5;
    return v;
  });
  for (let n = 2 * count - 1; n >= 0; n--) {
    const i = n % count;
    // I svevet etter en rampe kan man ikke bremse.
    const fly = track.jumps.some((j) => i * SPACING > j.s1 - 2 && i * SPACING < j.s1 + 45);
    speed[i] = Math.min(speed[i], Math.sqrt(speed[at(i + 1)] ** 2 + 2 * (fly ? 0 : BRAKE_DECEL) * SPACING));
  }
  const line = smooth(k.map((c) => clamp(c / 0.018, -1, 1)), 10);
  // Svinger: sammenhengende punkter som dreier samme vei. corner[i] = svingen punkt i ligger i (eller null).
  const corner = new Array(count).fill(null);
  for (let i = 0; i < count; i++) {
    const dir = Math.abs(k[i]) > CORNER_K ? Math.sign(k[i]) : 0;
    if (!dir) continue;
    const prev = i ? corner[i - 1] : null;
    const c = prev && prev.dir === dir ? prev : { dir, i0: i, i1: i, angle: 0 };
    c.i1 = i;
    c.angle += Math.abs(k[i]) * SPACING;
    corner[i] = c;
  }
  info = { k, speed, line, corner };
  infoCache.set(track, info);
  return info;
}

// Sideforskyvningen til mynter og bokser (de har bare s og x/z). Bufres per liste.
const latCache = new WeakMap();
function latsOf(track, list) {
  let c = latCache.get(list);
  if (!c || c.length !== list.length) {
    c = list.map((o) => {
      const p = track.pts[Math.round(wrapS(track, o.s) / SPACING) % track.count];
      return (o.x - p.x) * p.nx + (o.z - p.z) * p.nz;
    });
    latCache.set(list, c);
  }
  return c;
}

// Hvor langs banen en mine eller oljeflekk ligger. Bufres per felle.
const trapCache = new WeakMap();
function trapSpot(track, o) {
  let n = trapCache.get(o);
  if (!n) trapCache.set(o, n = nearest(track, o.x, o.z));
  return n;
}

// level: -1 (ekstra rolig) til 2 (vanskelig), også desimaler. style: egne tall for en bestemt kjørestil, med de samme feltene
// som PARAMS og HABITS, og `me` med feltene i CHARACTERS (begge deler har hop og trick).
export function createAI(seed, truckId, level, style = null) {
  const own = paramsFor(level), habits = { ...HABITS, ...style }, best = habits.rally ? paramsFor(level + habits.rally) : null;
  let p = { ...own, ...habits };
  const hopper = p.drifter ? DRIFTER_HOP : HOP;
  const me = { ...CHARACTERS[truckId % CHARACTERS.length], ...style?.me };
  const rand = mulberry((seed * 7919 + truckId * 104729 + 17) | 0);
  const steerHist = new Array(p.delay + 1).fill(0);
  let wobbleLat = 0, wobbleTarget = 0, wobbleTimer = 0;
  let steerErr = 0;
  let stillTime = 0, reverseTime = 0;
  let gasAt = null; // nedtellingen da gassen trykkes inn
  let plan = 0, goal = 0, lane = null; // steg til neste planlegging, valgt og glattet sideplassering
  let corner = null, hopHere = false; // svingen vi er i (eller på vei inn i), og om den tas med hopp-drift
  let flying = false, stunts = false; // i lufta, og om vi gjør triks i dette svevet
  let ramp = null, rampJump = false; // rampen vi er på vei opp, og om vi hopper fra kanten
  let leapIn = 2; // sekunder til neste hopp på rett vei
  let held = false; // hopp var inne i forrige steg (ett trykk = ett hopp)
  const noticed = new WeakMap(); // farer (olje, miner, raketter, sperrer, snarveier) -> om vi reagerer på dem

  const notices = (o, chance) => {
    if (!noticed.has(o)) noticed.set(o, rand() < chance);
    return noticed.get(o);
  };

  // Velger sideplassering: innersving, item-bokser, pads, mynter, vrak og ramper trekker, mens farer og dårlig underlag støter.
  function chooseLane(game, t, info) {
    const { track } = game;
    const { length } = track;
    const hw = halfWidthAt(track, t.s + 20) - 2.2;
    const ahead = (s) => { const d = s - t.s; return d - Math.round(d / length) * length; };
    const spots = []; // { lat, half, value }
    const add = (s, lat, half, value) => {
      const d = ahead(s);
      if (d < 6 || d > PLAN_AHEAD || Math.abs(lat - t.lat) > 3 + 0.3 * d) return; // bak oss, for langt fram eller for langt til siden
      spots.push({ lat, half, value: value * (1 - 0.5 * d / PLAN_AHEAD) });
    };

    for (const bar of game.barricades) {
      const d = ahead(bar.s);
      if (d < -5 || d > PLAN_AHEAD || t.shield > 0 || jumpsOver(bar)) continue;
      // Rundt sperren via gresset, på den siden som er åpen og nærmest.
      const at = Math.round(wrapS(track, bar.s) / SPACING) % track.count;
      const out = bar.halfWidth + 3;
      const open = (side) => { const kind = fenceAt(track, at, side); return !kind || fenceLat(track, at, kind) > out; };
      const near = Math.sign(t.lat) || 1;
      return out * (open(near) || !open(-near) ? near : -near);
    }
    for (const c of track.shortcuts || []) {
      if (notices(c, p.line) && ahead(c.s0) < 12 && ahead(c.s1) > 25) return (c.lat0 + c.lat1) / 2;
    }

    const boxLat = latsOf(track, game.boxes), coinLat = latsOf(track, game.coins);
    game.boxes.forEach((b, n) => { if (b.cooldown <= 0.5) add(b.s, boxLat[n], 3, 2.2 * me.item); });
    game.coins.forEach((c, n) => { if (!c.taken) add(c.s, coinLat[n], 2, 0.35 * me.coin); });
    for (const pad of track.pads) add(pad.s, pad.lat, 3.5, 2);
    for (const w of game.wrecks) if (!w.crushed) add(w.s, w.lat, 2.2, 1.2 * me.wreck);
    for (const j of track.jumps) if (j.lat0 !== undefined) add(j.s0, (j.lat0 + j.lat1) / 2, (j.lat1 - j.lat0) / 2, me.ramp * p.trick * 1.5);
    for (const m of game.mines) if (notices(m, p.alert)) add(trapSpot(track, m).s, trapSpot(track, m).lat, 4.5, -6);
    for (const o of game.oils) if (notices(o, p.alert)) add(trapSpot(track, o).s, trapSpot(track, o).lat, 5.5, -4);
    for (const f of track.surfaces) {
      const bad = 1 - Math.min(SURFACE[f.kind].top, 0.4 + SURFACE[f.kind].grip * 0.6);
      if (f.kind !== DIRT) add(Math.max(f.s0, Math.min(f.s1, t.s + 15)), (f.lat0 + f.lat1) / 2, (f.lat1 - f.lat0) / 2 + 1.5, -5 * bad * p.line);
    }
    for (const o of game.trucks) {
      if (o === t || o.plane > 0 || o.rescue > 0) continue;
      const d = ahead(o.s);
      if (d > 5 && d < 26) add(o.s, o.lat, 4, d < 11 && o.speed < t.speed - 2 ? -1.2 : 0.3 * p.line); // forbi den trege, i dragsuget bak de raske
    }

    const i = Math.round(wrapS(track, t.s + 18) / SPACING) % track.count;
    const ideal = info.line[i] * hw * p.line;
    let best = 0, bestV = -Infinity;
    for (let n = 0; n < LANES; n++) {
      const lat = hw * (2 * n / (LANES - 1) - 1);
      let v = -0.018 * (lat - ideal) ** 2 - 0.02 * Math.abs(lat - goal) - 0.04 * Math.abs(lat - t.lat);
      for (const q of spots) v += q.value * Math.max(0, 1 - Math.abs(q.lat - lat) / (q.half + 1));
      if (v > bestV) { bestV = v; best = lat; }
    }
    return best;
  }

  const jumpsOver = (bar) => p.hop > 0 && notices(bar, p.alert);

  // Skal hoppknappen inn nå for å unngå noe rett foran (eller en rakett bakfra)?
  function dodge(game, t) {
    const { track } = game;
    for (const r of game.projectiles) {
      if (r.target !== t.id || r.missed) continue;
      const closing = 60 - t.speed * Math.cos(r.dir - Math.atan2(t.vz, t.vx));
      if (Math.hypot(r.x - t.x, r.z - t.z) < 3 + closing * 0.28 && notices(r, p.alert)) return true;
    }
    if (t.speed < 12) return false;
    const fx = t.vx / t.speed, fz = t.vz / t.speed;
    const inPath = (o, half, time) => {
      const dx = o.x - t.x, dz = o.z - t.z, d = dx * fx + dz * fz;
      return d > 0 && d < half + t.speed * time && Math.abs(dz * fx - dx * fz) < half;
    };
    for (const m of game.mines) if (inPath(m, 2.8, 0.22) && notices(m, p.alert)) return true;
    for (const o of game.oils) if (inPath(o, 4, 0.16) && notices(o, p.alert)) return true;
    for (const bar of game.barricades) {
      let d = bar.s - t.s;
      d -= Math.round(d / track.length) * track.length;
      if (d > 4 && d < 4.5 + t.speed * 0.22 && Math.abs(t.lat) < bar.halfWidth + 1.4 && t.shield <= 0 && jumpsOver(bar)) return true;
    }
    return false;
  }

  return {
    input(game, i) {
      const t = game.trucks[i];
      if (game.state === 'countdown') {
        // Rakettstart: noen treffer vinduet rett før GO, de andre er for tidlig ute. Den perfekte starten er bare for spillerne.
        if (gasAt === null) gasAt = rand() < p.start ? PERFECT_WINDOW + (START_WINDOW - PERFECT_WINDOW) * (0.1 + 0.8 * rand()) : START_WINDOW + 0.4 + rand();
        return { ...QUIET, throttle: game.countdown <= gasAt ? 1 : 0 };
      }
      if (game.state !== 'racing' || t.finished || t.rescue > 0 || t.noWheels > 0 || t.plane > 0) {
        stillTime = reverseTime = 0;
        held = false;
        lane = null;
        return { ...QUIET };
      }
      const { track } = game;
      const info = trackInfo(track);
      const speed = t.speed;
      const vf = t.vx * Math.cos(t.theta) + t.vz * Math.sin(t.theta);
      const lead = leadOf(game, t);
      if (best) p = { ...blend(own, best, game.time < OPENING ? 1 : clamp((-lead - 20) / 60, 0, 1)), ...habits };

      // Feil: sideplasseringen drifter mot nye mål med jevne mellomrom, og styringen har et lavpassfiltrert avvik.
      wobbleTimer -= DT;
      if (wobbleTimer <= 0) {
        wobbleTarget = (rand() * 2 - 1) * p.wobble;
        wobbleTimer = 0.8 + rand() * 1.6;
      }
      wobbleLat += (wobbleTarget - wobbleLat) * 0.04;
      steerErr += ((rand() * 2 - 1) * p.steerErr - steerErr) * 0.1;

      // Stuck: nesten stille i flere sekunder uten redning -> rygg mens vi styrer mot sentrallinja.
      stillTime = speed < STUCK_SPEED ? stillTime + DT : 0;
      if (stillTime > STUCK_TIME) {
        reverseTime = REVERSE_TIME;
        stillTime = 0;
      }

      if (--plan <= 0 || lane === null) {
        plan = PLAN_EVERY;
        goal = chooseLane(game, t, info);
        lane ??= t.lat;
      }
      lane += clamp(goal - lane, -0.25, 0.25);

      const look = p.look + speed * p.lookSpeed;
      const target = posAt(track, t.s + look, lane + wobbleLat);
      const want = Math.atan2(target.z - t.z, target.x - t.x);
      // Styr etter der trucken faktisk er på vei, blandet med der nesa peker (i en sladd peker den inn i svingen).
      const slip = vf > 6 ? angleDiff(t.theta, Math.atan2(t.vz, t.vx)) : 0;
      const err = angleDiff(want, t.theta - slip * (t.hop || t.hopJump ? 0.75 : 0.45));

      if (reverseTime > 0) {
        reverseTime -= DT;
        // Bakover snur styringen retningen trucken dreier.
        steerHist.fill(0);
        held = false;
        return { throttle: 0, steer: clamp(-err * 2, -1, 1), brake: 1, jump: false };
      }

      // Fart: fra banens fartsprofil litt framme, skalert etter nivået.
      const here = Math.round(t.s / SPACING) % track.count;
      const cornerSpeed = info.speed[(here + Math.round(speed * 0.25 / SPACING)) % track.count] * (0.8 + 0.2 * p.tempo);
      let tempo = t.turbo > 0 ? p.burst : p.tempo;
      // Gummibånd: lederen slakker litt av, mer jo større ledelse, og den som henger etter tar i mer.
      if (game.trucks.length > 1) {
        tempo *= lead > 0 ? 1 - p.rubber * Math.min(1, lead / 80) : 1 + p.chase * clamp((-lead - 20) / 100, 0, 1);
        tempo *= 1 - p.wait * clamp((lead - 60) / 100, 0, 1);
      }
      if (p.drifter && hopHere) tempo = Math.max(tempo, DRIFT_TEMPO); // går det for sakte, slipper ikke hjulene
      const over = vf - Math.min(MAX_SPEED * tempo, cornerSpeed);
      let throttle = over < 0 ? 1 : 0;
      let brake = over > 3 ? Math.min(1, (over - 3) / BRAKE_ZONE) : 0;

      // Styring: P-regulering mot vinkelfeil, forsinket med reaksjonstiden.
      steerHist.push(clamp(err * p.gain, -1, 1));
      let steer = clamp(steerHist.shift() + steerErr, -1, 1);
      let jump = false;

      // Hopp-drift: hopp inn i svingen, hold styringen inn til svingen er nesten over, og slipp så boosten.
      const next = info.corner[(here + Math.round(speed * 0.3 / SPACING)) % track.count];
      const loading = p.drifter && !!corner && t.hop > 0 && t.drift < DRIFT_ENOUGH; // sladden holdes også når svingen er over
      if (next !== corner && !loading) {
        corner = next;
        hopHere = !!corner && corner.angle > hopper.angle && rand() < p.hop * me.hop;
      }
      if (corner && hopHere) {
        const left = ((corner.i1 - here + track.count) % track.count) * SPACING;
        if (!t.air && !t.hop && speed > hopper.from && corner === info.corner[(here + Math.round(speed * 0.12 / SPACING)) % track.count] && left > speed * hopper.room && Math.abs(t.lat) < halfWidthAt(track, t.s)) {
          jump = !p.drifter || t.steerIn * corner.dir > 0.4; // hoppet blir bare en hopp-drift når hjulene alt er dreid
          steer = corner.dir;
        } else if (p.drifter && t.hopJump && t.timeToLand() > 0.12) {
          // Holder nesa langs veien i svevet, og svinger først inn når hjulene tar bakken.
        } else if ((t.hop || t.hopJump) && (loading ? err * corner.dir > -1 : left > speed * 0.25 && err * corner.dir > -0.5)) {
          steer = corner.dir * Math.max(t.hop ? 0.25 : 0.55, steer * corner.dir);
        }
        if (p.drifter && (t.hop || t.hopJump)) { throttle = 1; brake = 0; } // uten gass blir det ingen drift
        if (t.landed && !t.hop) hopHere = false; // bommet: ikke prøv igjen i samme sving
      }

      // Ramper: stuntkjørerne hopper fra kanten for å få et ekstra langt svev (bare når det er rett framover).
      const j = track.jumps.find((q) => t.s >= q.s0 && t.s < q.s1);
      if (j && j !== ramp) rampJump = p.hop > 0 && rand() < 0.3 * p.trick * me.trick && maxCurve(info, track, here, 45) < 0.012;
      ramp = j;
      if (rampJump && j && !t.air && j.s1 - t.s < speed * 0.05) jump = true;

      // Hoppeglade sjåfører hopper også på rett vei.
      if (p.leap > 0 && !t.air && (leapIn -= DT) <= 0 && speed > 12 && !j && Math.abs(steer) < 0.35 && clearAhead(info, track, t.s, speed * LEAP_CLEAR)) {
        jump = true;
        leapIn = p.leap;
      }

      // Triks i store svev: bare hvis det er tid nok igjen (mindre margin jo bedre nivå).
      if (t.air !== flying) {
        flying = t.air;
        stunts = flying && rand() < p.trick * me.trick;
      }
      if (t.air && stunts && !t.trick && !t.hopJump && t.timeToLand() > TRICK_TIME * (1.3 - 0.2 * p.alert)) jump = true;
      if (!t.air && !jump) jump = dodge(game, t);

      held = jump && !held; // knappen må slippes mellom hvert trykk
      return { throttle, steer, brake, jump: held };
    },
  };
}

// Meter foran den beste av de andre (negativt: bak), eller uendelig når trucken er alene.
function leadOf(game, t) {
  let best = -Infinity;
  for (const o of game.trucks) if (o !== t) best = Math.max(best, o.dist);
  return t.dist - best;
}

// Er det rett fram og uten ramper de neste d meterne?
function clearAhead(info, track, s, d) {
  return !track.jumps.some((j) => wrapS(track, j.s0 - s) < d) && maxCurve(info, track, Math.round(s / SPACING), Math.round(d / SPACING)) < 0.012;
}

// Største krumning de neste n banepunktene.
function maxCurve(info, track, from, n) {
  let m = 0;
  for (let o = 0; o < n; o++) m = Math.max(m, Math.abs(info.k[(from + o) % track.count]));
  return m;
}
