import { SPACING, buildTrack, placeCoins, placeItemBoxes, posAt, wrapS, halfWidthAt, clearOfZones } from './track.js';
import { clearance, deckOver, groundHeight, setTerrain, useTerrain, terrainBiome } from './terrain.js';
import { placePads, onPad, PAD_TURBO } from './pads.js';
import { fenceAt, fenceLat, placeFences } from './fences.js';
import { placeSurfaces } from './surfaces.js';
import { placeWrecks, WRECK_HALF_LENGTH, WRECK_HALF_WIDTH, WRECK_HEIGHT } from './wrecks.js';
import { Truck, TURBO_TIME, SHIELD_TIME, PLANE_TIME, SPIN_TIME, IMMUNE_TIME } from './truck.js';
import { pickItem, wheelLossTime, dropOil, dropMine, updateOils, updateMines } from './powerups.js';
import * as M from './math.js';

export const DT = 1 / 60;
export const LAPS = 3;
const COUNTDOWN = 3;
const COIN_RADIUS = 2.4;
const BOX_RADIUS = 3.4;
const BOX_COOLDOWN = 6;
const TRUCK_RADIUS = 2.5; // sirkel brukt til kollisjon mellom trucker
const ROCKET_SPEED = 60;
const ROCKET_NEAR = 40; // er raketten nærmere enn dette, starter ikke hopptrykk triks (man vil bare unna)
export const ROCKET_HIT_HEIGHT = 0.9; // er trucken høyere oppe enn dette, flyr raketten under
const BARRICADE_AHEAD = 60;
const BARRICADE_ROOM = 4; // så bred må omveien i gresset være på begge sider
const BARRICADE_LIFE = 14;
const BARRICADE_CRACK = 2.8; // sekunder til en sperre som er kjørt på gir etter, så ingen blir stående fast lenge
// Første sted fra s og framover der en sperre kan stå: utenom ramper og soner, og med plass til å kjøre rundt den på begge
// sider. I tunneler og på broer går gjerdet helt inntil asfalten, og der ville den stengt hele veien.
function barricadeSpot(track, s) {
  const open = (at) => {
    if (clearOfZones(track, at, 6) !== at || track.jumps.some((j) => at > j.s0 - 6 && at < j.s1 + 12)) return false;
    const mid = Math.round(at / SPACING), needed = barricadeHalfWidth(track, at) + 1.4 + BARRICADE_ROOM;
    for (let d = -5; d <= 5; d++) {
      const i = (mid + d + track.count) % track.count;
      for (const side of [-1, 1]) {
        const kind = fenceAt(track, i, side);
        if (kind && fenceLat(track, i, kind) < needed) return false;
      }
    }
    return true;
  };
  for (let d = 0; d < track.length; d += SPACING) if (open(wrapS(track, s + d))) return wrapS(track, s + d);
  return wrapS(track, s);
}

export const barricadeHalfWidth = (track, s) => halfWidthAt(track, s) + 0.4; // dekker hele asfalten: den som ligger foran må kjøre omveien i gresset
export const MAX_PLAYERS = 5;
// Rakettstart: gassen må trykkes inn i løpet av de siste så mange sekundene før GO (og holdes).
export const START_WINDOW = 0.6;
export const PERFECT_WINDOW = 0.12; // så tett på GO er starten perfekt
const START_TURBO = 1, START_KICK = 10;
const PERFECT_TURBO = 1.6, PERFECT_KICK = 15;
const SPIN_IMPACT = 8; // så hardt (m/s) må man rammes bakfra for å spinne
// Vrak knuses når en truck kjører over dem: litt hump opp, litt turbo og en mynt.
const CRUSH_SPEED = 3, CRUSH_REACH = 1.4, CRUSH_HOP = 5.2, CRUSH_TURBO = 0.5, CRUSH_KICK = 2.5;
const GRID_BACK = 7, GRID_SPACING = 5; // startoppstilling: alle i én rad like bak streken, jevnt fordelt sideveis (veien er 30 m bred her)

const above = (t) => t.y - t.floor + t.lift; // høyden over veien (eller bakken) under trucken
const wrapDiff = (d, length) => d - Math.round(d / length) * length;

export function mulberry(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Høyde over bakken (y er absolutt: terreng + hoppehøyde). Bor i terrain.js så pads/power-ups kan bruke den uten importsirkel.
export { clearance };

// Felt som sendes til tilskuere/fjernspillere hver gang verten sender et øyeblikksbilde.
export const TRUCK_FIELDS =['x', 'y', 'z', 'theta', 'vx', 'vz', 'vy', 'roll', 'wheelSpin', 'air', 'rampVy', 'onRoad', 'lat', 's', 'dist',
  'wrongWay', 'offTime', 'rescue', 'rescueWhy', 'drift', 'turbo', 'shield', 'noWheels', 'plane', 'stun', 'slick', 'draft', 'catchup',
  'steerIn', 'hop', 'airTime', 'trick', 'trickKind', 'tricks', 'surface', 'msg', 'msgTimer', 'score', 'lapsDone', 'finished'];

// Rekkefølgen i løpet: de som er i mål (finished er plassen de fikk), og så etter hvor langt de er kommet. Ved uavgjort teller lavest id.
const ahead = (a, b) => (Number(a.finished) || Infinity) - (Number(b.finished) || Infinity) || b.dist - a.dist || a.id - b.id;

// Spilltilstander: 'menu' -> 'countdown' -> 'racing' -> 'finished'
export class Game {
  constructor(rand = Math.random, players = 2) {
    this.rand = rand;
    this.trucks = [];
    this.laps = LAPS;
    this.waitFor = []; // truckene løpet skal vare til er i mål (plassnumre). Tom: det er slutt når den første er framme
    this.setPlayers(players);
    this.state = 'menu';
    this.events = [];
    this.newRace();
  }

  // Antall trucker (1–5). Kalles før et løp starter.
  setPlayers(n) {
    n = Math.max(1, Math.min(MAX_PLAYERS, n));
    if (this.trucks.length === n) return;
    this.trucks = Array.from({ length: n }, (_, i) => new Truck(i));
  }

  // Ny bane hver gang et løp starter (og for forhåndsvisningen på startskjermen).
  // Banen og myntene lages fra et frø, så fjernspillere kan bygge nøyaktig samme bane.
  newRace(seed = null) {
    this.seed = seed ?? Math.floor(this.rand() * 2 ** 31);
    const r = mulberry(this.seed);
    this.track = buildTrack(r);
    const { track } = this;
    this.terrain = setTerrain(track, this.seed);
    track.pads = placePads(track);
    track.fences = placeFences(track, this.seed);
    track.surfaces = placeSurfaces(track, this.seed, terrainBiome());
    track.wrecks = placeWrecks(track, this.seed);
    this.wrecks = track.wrecks.map((w) => ({ ...w, crushed: false }));
    this.trucks.forEach((t, i) => {
      t.score = 0;
      t.finished = false;
      t.lapsDone = 0;
      t.place(track, track.length - GRID_BACK, (i - (this.trucks.length - 1) / 2) * GRID_SPACING, -GRID_BACK);
    });
    this.coins = placeCoins(track, r);
    this.boxes = placeItemBoxes(track);
    this.projectiles = [];
    this.barricades = [];
    this.oils = [];
    this.mines = [];
    this.time = 0;
    this.countdown = COUNTDOWN;
    this.winner = null;
    this.finishTime = 0;
    this.coinLap = 0;
    this.gas = this.trucks.map(() => null); // nedtellingen da gassen ble trykket inn (null = ikke inne)
  }

  // laps: antall runder. models: hvilken truck hver plass kjører (indeks i trucks.js, standard: plassnummeret).
  // looks: farge, mønster og flammer per plass (looks.js, standard: plassens farge og truckens eget mønster).
  // countdown: sekunder til GO.
  start(players = this.trucks.length, seed = null, { laps = LAPS, models = [], looks = [], countdown = COUNTDOWN } = {}) {
    this.setPlayers(players);
    this.laps = laps;
    this.setModels(models);
    this.setLooks(looks);
    this.newRace(seed);
    this.countdown = countdown;
    this.state = 'countdown';
    this.stateTime = 0;
  }

  setModels(models) { this.trucks.forEach((t, i) => { t.model = models[i] ?? i; }); }

  setLooks(looks) { this.trucks.forEach((t, i) => { t.look = looks[i] ?? null; }); }

  toMenu(seed = null) {
    this.newRace(seed);
    this.state = 'menu';
  }

  emit(e) { this.events.push(e); }

  // Rundenummer (1..laps) for en truck.
  lap(t) { return Math.min(this.laps, Math.floor(Math.max(0, t.dist) / this.track.length) + 1); }

  progress(t) {
    return Math.max(0, Math.min(1, t.dist / (this.track.length * this.laps)));
  }

  // 1 for lederen, ... N for den bakerste. Ved uavgjort teller lavest id først.
  order() {
    return [...this.trucks].sort(ahead);
  }

  place(t) {
    let p = 1;
    for (const o of this.trucks) if (o !== t && ahead(o, t) < 0) p++;
    return p;
  }

  step(inputs) {
    this.stateTime = (this.stateTime || 0) + DT;
    if (this.state === 'menu') return;
    useTerrain(this.terrain); // et annet spill i samme prosess kan ha byttet terreng
    if (this.state === 'countdown') {
      inputs.forEach((inp, i) => { this.gas[i] = inp.throttle >= 0.5 ? this.gas[i] ?? this.countdown : null; });
      const before = Math.ceil(this.countdown);
      this.countdown -= DT;
      if (Math.ceil(this.countdown) !== before && this.countdown > 0) this.emit({ type: 'tick' });
      if (this.countdown <= 0) {
        this.state = 'racing';
        this.stateTime = 0;
        this.emit({ type: 'go' });
        this.trucks.forEach((t, i) => { if (this.gas[i] !== null && this.gas[i] <= START_WINDOW) this.startBoost(t, this.gas[i] <= PERFECT_WINDOW); });
      }
    } else if (this.state === 'racing') {
      this.time += DT;
    }
    const locked = this.state === 'countdown';
    if (!locked) this.updateAssists();
    this.trucks.forEach((t, i) => {
      t.dodging = this.projectiles.some((p) => p.target === t.id && !p.missed && M.hypot(p.x - t.x, p.z - t.z) < ROCKET_NEAR);
      t.step(inputs[i], DT, this.track, locked);
      if (t.jumped) this.emit({ type: 'jump', truck: t.id });
      if (t.boosted) this.emit({ type: 'boost', truck: t.id, tier: t.boosted });
      if (t.trickDone) this.emit({ type: 'trick', truck: t.id, kind: t.trickDone });
      if (t.landed) this.emit({ type: 'land', truck: t.id, power: t.landPower });
      if (t.trickEnd > 0) this.emit({ type: 'trickland', truck: t.id, count: t.trickEnd });
      else if (t.trickEnd < 0) this.emit({ type: 'trickfail', truck: t.id });
      if (t.rescued) this.emit({ type: 'rescue', truck: t.id, why: t.rescued });
    });
    this.collideTrucks();
    this.updateBarricades();
    this.updateProjectiles();
    updateOils(this, DT);
    updateMines(this, DT);
    this.trucks.forEach((t) => this.afterStep(t));
    this.checkFinish();
    for (const b of this.boxes) b.cooldown = Math.max(0, b.cooldown - DT);
  }

  // Først over streken vinner. Går flere i mål i samme steg, kommer den som er lengst fram først. Løpet er slutt når alle i waitFor er i mål.
  checkFinish() {
    if (this.state !== 'racing') return;
    const fresh = this.trucks.filter((t) => t.finished === true).sort((a, b) => b.dist - a.dist || a.id - b.id);
    let place = this.trucks.filter((t) => t.finished).length - fresh.length;
    for (const t of fresh) t.finished = ++place;
    if (!place) return;
    const wait = this.waitFor.some((i) => this.trucks[i] && !this.trucks[i].finished);
    for (const t of fresh) {
      if (this.winner === null) { this.winner = t.id; this.finishTime = this.time; } else if (!this.waitFor.includes(t.id)) continue;
      this.emit({ type: 'finish', truck: t.id, ...((wait || t.finished > 1) && { place: t.finished }), ...(wait && { wait }) });
    }
    if (!wait) this.conclude();
  }

  // Er vinneren i mål mens andre kjører videre?
  get waiting() { return this.state === 'racing' && this.winner !== null; }

  // Løpet er slutt. De som ikke er i mål, får plassen de har nå.
  conclude() {
    this.state = 'finished';
    this.stateTime = 0;
  }

  startBoost(t, perfect) {
    t.turbo = Math.max(t.turbo, perfect ? PERFECT_TURBO : START_TURBO);
    t.push(perfect ? PERFECT_KICK : START_KICK);
    t.say('RAKETTSTART!');
    this.emit({ type: 'startboost', truck: t.id, ...(perfect && { perfect }) });
  }

  // Slipstream (kjører tett bak en annen) og strikk-effekt (den som ligger langt bak får litt hjelp).
  updateAssists() {
    const { length } = this.track;
    const leadDist = Math.max(...this.trucks.map((q) => q.dist));
    for (const t of this.trucks) {
      const inTow = !t.air && !t.finished && t.speed > 8 && this.trucks.some((o) => {
        if (o === t) return false;
        const ahead = wrapDiff(o.s - t.s, length);
        return ahead > 3 && ahead < 26 && Math.abs(o.lat - t.lat) < 4.5 && o.speed > 12;
      });
      t.draft = inTow ? Math.min(1, t.draft + DT / 0.7) : Math.max(0, t.draft - DT / 0.4);
      const gap = leadDist - t.dist;
      t.catchup = this.state === 'racing' ? Math.max(0, Math.min(1, (gap - 25) / 120)) : 0;
    }
  }

  // Trucker som kjører inn i hverandre dytter og spretter. Hopper man over den andre (høydeforskjell) går man klar.
  collideTrucks() {
    const min = TRUCK_RADIUS * 2;
    for (let i = 0; i < this.trucks.length; i++) {
      for (let k = i + 1; k < this.trucks.length; k++) {
        const a = this.trucks[i], b = this.trucks[k];
        const dx = b.x - a.x, dz = b.z - a.z;
        const d = M.hypot(dx, dz) || 0.001;
        if (d >= min || Math.abs(above(a) - above(b)) > 1.8 || Math.abs(a.floor - b.floor) > 5 || a.rescue > 0 || b.rescue > 0 || a.plane > 0 || b.plane > 0) continue;
        if (this.state === 'racing' && (a.finished || b.finished)) continue; // den som er i mål, står ikke i veien
        const nx = dx / d, nz = dz / d;
        const push = (min - d) / 2;
        a.x -= nx * push; a.z -= nz * push;
        b.x += nx * push; b.z += nz * push;
        const rel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
        if (rel < 0) {
          const j = (-(1 + 0.5) * rel) / 2;
          a.vx -= nx * j; a.vz -= nz * j;
          b.vx += nx * j; b.vz += nz * j;
          if (-rel > 5) this.emit({ type: 'bump', truck: a.id, other: b.id, power: -rel });
          // Rammer man rumpa på en truck foran seg, spinner den foran rundt én gang.
          if (-rel > SPIN_IMPACT) { this.rearHit(a, b, nx, nz); this.rearHit(b, a, -nx, -nz); }
        }
      }
    }
  }

  // `t` er truffet bakfra av `o` hvis `o` ligger bak t (n peker fra t mot o) og kjører mot t.
  rearHit(t, o, nx, nz) {
    if (t.stun > 0 || t.spin > 0 || t.immune > 0 || t.air || o.air) return;
    const behind = M.cos(t.theta) * nx + M.sin(t.theta) * nz < -0.6;
    const ramming = M.cos(o.theta) * nx + M.sin(o.theta) * nz < -0.6;
    if (!behind || !ramming) return;
    t.spin = SPIN_TIME;
    t.immune = SPIN_TIME + IMMUNE_TIME;
    this.emit({ type: 'hit', truck: t.id, cause: 'spin' });
  }

  // Veisperrer: tette kloss over hele asfalten som forsvinner etter en stund.
  updateBarricades() {
    const { length } = this.track;
    this.barricades = this.barricades.filter((bar) => (bar.life -= DT) > 0);
    for (const bar of this.barricades) {
      for (const t of this.trucks) {
        const ds = wrapDiff(t.s - bar.s, length);
        if (Math.abs(ds) > 4.2 || Math.abs(t.lat - bar.lat) > bar.halfWidth + 1.4 || above(t) > 1.4 || t.plane > 0) continue;
        if (t.shield > 0) {
          t.shield = 0;
          bar.life = 0;
          t.say('Skjoldet knuste veisperren!');
          this.emit({ type: 'hit', truck: t.id, cause: 'shield' });
          continue;
        }
        // Skyv trucken tilbake på den siden den kom fra, og ta av mesteparten av farten.
        const side = ds >= 0 ? 1 : -1;
        const impact = t.speed;
        const n = t.nearest;
        const move = side * 4.2 - ds;
        t.x += n.tx * move;
        t.z += n.tz * move;
        const along = t.vx * n.tx + t.vz * n.tz;
        if (along * side < 0) {
          t.vx -= n.tx * along * 1.3;
          t.vz -= n.tz * along * 1.3;
        }
        t.vx *= 0.6; t.vz *= 0.6;
        if (!bar.hit) { bar.hit = true; bar.life = Math.min(bar.life, BARRICADE_CRACK); this.emit({ type: 'bump', truck: t.id, power: impact }); }
        t.say('Veisperre! Ta omveien i gresset');
      }
    }
  }

  updateProjectiles() {
    this.projectiles = this.projectiles.filter((p) => {
      p.age += DT;
      const target = this.trucks[p.target];
      if (p.missed) {
        // Forbi målet (hoppet over): flyr rett fram til den dør.
        p.x += M.cos(p.dir) * ROCKET_SPEED * DT;
        p.z += M.sin(p.dir) * ROCKET_SPEED * DT;
        return p.age < 4;
      }
      const dx = target.x - p.x, dz = target.z - p.z;
      const d = M.hypot(dx, dz) || 0.001;
      if (target.plane > 0 || (d < 3 && (target.y - target.floor > ROCKET_HIT_HEIGHT || target.immune > 0))) { p.missed = true; return true; }
      if (d < 3 || p.age > 4) {
        if (d < 3) this.hitByRocket(target);
        return false;
      }
      // Høyden nærmer seg veien målet er på, også når det går en dal eller en annen vei imellom.
      const ground = groundHeight(target.x, target.z), goal = ground + deckOver(this.track, target.s, target.x, target.z, ground), from = groundHeight(p.x, p.z) + p.deck;
      p.x += (dx / d) * ROCKET_SPEED * DT;
      p.z += (dz / d) * ROCKET_SPEED * DT;
      p.deck = Math.max(0, from + (goal - from) * Math.min(1, (ROCKET_SPEED * DT) / d) - groundHeight(p.x, p.z));
      p.dir = M.atan2(dz, dx);
      return true;
    });
  }

  hitByRocket(t) {
    const shielded = t.shield > 0;
    if (shielded) {
      t.shield = 0;
      t.say('Skjoldet reddet deg!');
    } else {
      // Trucken sprenges i filler og settes tilbake på veien litt senere (som når man kjører utfor).
      t.vx = t.vz = 0;
      t.turbo = 0;
      t.clearDrift();
      t.startRescue('rocket');
    }
    this.emit({ type: 'hit', truck: t.id, cause: 'rocket', shielded });
  }

  // Delte ut et tilfeldig power-up. Den som ligger bak får bedre (og mer skadelige) ting enn lederen.
  // forced: gi et bestemt power-up i stedet for å trekke (brukes av tester).
  giveItem(t, forced = null) {
    useTerrain(this.terrain);
    const order = this.order().filter((q) => q === t || !q.finished), n = order.length; // de som er i mål, er ikke med lenger
    const place = order.indexOf(t) + 1;
    const leader = order[0];
    const ahead = order[Math.max(0, place - 2)]; // trucken rett foran (rakettmålet)
    const rank = n > 1 ? (place - 1) / (n - 1) : 0;
    const item = forced ?? pickItem(rank, this.rand(), n);
    if (item === 'turbo') {
      t.turbo = TURBO_TIME;
      t.push(6);
      t.say('TURBO!');
    } else if (item === 'shield') {
      t.shield = SHIELD_TIME;
      t.say('Skjold!');
    } else if (item === 'oil') {
      dropOil(this, t);
      t.say('Oljeflekk lagt ut!');
    } else if (item === 'mine') {
      dropMine(this, t);
      t.say('Mine lagt ut!');
    } else if (item === 'wheelloss') {
      this.wheelLoss(order);
      t.say('Hjulstyv! Alle foran mister hjulene');
    } else if (item === 'plane') {
      t.plane = PLANE_TIME;
      t.noWheels = t.stun = t.spin = t.slick = 0;
      t.clearDrift();
      t.say('FLY!', 2);
    } else if (item === 'rocket') {
      this.projectiles.push({ x: t.x, z: t.z, deck: deckOver(this.track, t.s, t.x, t.z), owner: t.id, target: ahead.id, age: 0, dir: t.theta });
      t.say('Rakett!');
    } else {
      const s = barricadeSpot(this.track, leader.s + BARRICADE_AHEAD);
      const p = posAt(this.track, s, 0);
      this.barricades.push({ s, x: p.x, z: p.z, theta: p.theta, lat: 0, halfWidth: barricadeHalfWidth(this.track, s), life: BARRICADE_LIFE, hit: false });
      t.say('Veisperre lagt ut!');
      leader.say('Veisperre foran!', 2.4);
    }
    this.emit({ type: 'item', truck: t.id, item });
  }

  // Hjulstyv: alle foran den bakerste mister hjulene en stund (lederen lengst). Skjold beskytter, fly påvirkes ikke.
  wheelLoss(order) {
    const n = order.length;
    order.forEach((v, i) => {
      if (i === n - 1 || v.finished || v.plane > 0) return;
      const shielded = v.shield > 0;
      if (shielded) {
        v.shield = 0;
        v.say('Skjoldet reddet hjulene!');
      } else {
        v.noWheels = wheelLossTime(i + 1, n);
        v.clearDrift();
        v.say('Hjulene røk av!', v.noWheels);
      }
      this.emit({ type: 'hit', truck: v.id, cause: 'wheelloss', shielded });
    });
  }

  // Knuser vrak under trucken. De stopper den aldri: den humper over og får en liten belønning.
  crushWrecks(t) {
    if (t.plane > 0 || t.rescue > 0 || t.speed < CRUSH_SPEED) return;
    for (let k = 0; k < this.wrecks.length; k++) {
      const w = this.wrecks[k];
      const dx = t.x - w.x, dz = t.z - w.z;
      if (w.crushed || Math.abs(dx) > 5 || Math.abs(dz) > 5) continue;
      const c = M.cos(w.theta), s = M.sin(w.theta);
      if (Math.abs(dx * c + dz * s) > WRECK_HALF_LENGTH + CRUSH_REACH || Math.abs(dz * c - dx * s) > WRECK_HALF_WIDTH + CRUSH_REACH) continue;
      if (t.y - t.floor > WRECK_HEIGHT) continue; // hopper over
      w.crushed = true;
      t.score++;
      t.turbo = Math.max(t.turbo, CRUSH_TURBO);
      t.push(CRUSH_KICK);
      if (!t.air) t.hopJump = false;
      t.air = true;
      t.vy = Math.max(t.vy, t.climb + CRUSH_HOP);
      t.say('KNUST!', 1);
      this.emit({ type: 'crush', truck: t.id, x: w.x, z: w.z, k });
    }
  }

  afterStep(t) {
    if (t.finished && this.state === 'racing') return; // den som er i mål, kan kjøre videre, men tar ikke noe fra de andre
    // Mynter
    for (const c of this.coins) {
      if (c.taken || Math.abs(c.x - t.x) > COIN_RADIUS || Math.abs(c.z - t.z) > COIN_RADIUS) continue;
      if (M.hypot(c.x - t.x, c.z - t.z) < COIN_RADIUS) {
        c.taken = true;
        c.takenBy = t.id;
        t.score++;
        this.emit({ type: 'coin', truck: t.id });
      }
    }
    this.crushWrecks(t);
    // Item-bokser
    if (this.state === 'racing' && above(t) < 2.5) {
      for (const b of this.boxes) {
        if (b.cooldown > 0 || Math.abs(b.x - t.x) > BOX_RADIUS || Math.abs(b.z - t.z) > BOX_RADIUS) continue;
        if (M.hypot(b.x - t.x, b.z - t.z) < BOX_RADIUS) {
          b.cooldown = BOX_COOLDOWN;
          this.giveItem(t);
        }
      }
    }

    // Boost-pads
    if (this.state === 'racing') {
      for (const pad of this.track.pads) {
        if (!onPad(pad, t, this.track.length)) continue;
        if (t.turbo < PAD_TURBO - 0.3) { t.say('BOOST!', 1); t.push(5); }
        t.turbo = Math.max(t.turbo, PAD_TURBO);
      }
    }

    if (this.state !== 'racing') return;

    // Ny runde
    const done = Math.max(0, Math.floor(t.dist / this.track.length));
    if (done > t.lapsDone && !t.finished) {
      t.lapsDone = done;
      if (done < this.laps) this.emit({ type: 'lap', truck: t.id, lap: done, last: done === this.laps - 1 });
    }
    // Mynter og vrak dukker opp igjen når en ny runde starter for den som leder.
    const lead = Math.max(...this.trucks.map((q) => Math.floor(Math.max(0, q.dist) / this.track.length)));
    if (lead > this.coinLap) {
      this.coinLap = lead;
      for (const c of this.coins) { c.taken = false; c.takenBy = null; }
      for (const w of this.wrecks) w.crushed = false;
    }

    // Mål
    if (!t.finished && t.dist >= this.track.length * this.laps) {
      t.finished = true;
    }
  }
}

// Host/klient-synk: verten sender et kompakt øyeblikksbilde, klienten legger det oppå sin lokale Game.
Game.prototype.snapshot = function snapshot() {
  return {
    seed: this.seed,
    st: this.state,
    n: this.trucks.length,
    lp: this.laps,
    mo: this.trucks.map((t) => t.model),
    cd: this.countdown,
    tm: this.time,
    w: this.winner,
    ft: this.finishTime,
    cl: this.coinLap,
    tr: this.trucks.map((t) => TRUCK_FIELDS.map((f) => {
      const v = t[f];
      return typeof v === 'number' ? Math.round(v * 1000) / 1000 : v;
    })),
    co: this.coins.map((c) => (c.taken ? 1 : 0)).join(''),
    wk: this.wrecks.map((w) => (w.crushed ? 1 : 0)).join(''),
    bx: this.boxes.map((b) => Math.round(b.cooldown * 10) / 10),
    pr: this.projectiles.map((p) => [p.x, p.z, p.dir, p.target, p.missed ? 1 : 0, Math.round(p.deck * 10) / 10]),
    ba: this.barricades.map((b) => [b.s, b.x, b.z, b.theta, b.life]),
    oi: this.oils.map((o) => [Math.round(o.x * 10) / 10, Math.round(o.z * 10) / 10, Math.round(o.life * 10) / 10, Math.round(o.deck * 10) / 10]),
    mi: this.mines.map((m) => [Math.round(m.x * 10) / 10, Math.round(m.z * 10) / 10, Math.round(m.deck * 10) / 10]),
  };
};

// Verdier fra nettet beholder typen feltet har lokalt: der spillet venter et tall, kommer det aldri inn tekst (som kunne havnet i HTML-en).
function sameType(now, v) {
  if (typeof now === 'number') return Number.isFinite(v) ? v : 0;
  return typeof now === 'boolean' ? !!v : String(v ?? '');
}

Game.prototype.applySnapshot = function applySnapshot(sn) {
  if (sn.seed !== this.seed || sn.n !== this.trucks.length) {
    this.setPlayers(sn.n);
    this.newRace(sn.seed);
  }
  this.laps = Number.isInteger(sn.lp) ? sn.lp : LAPS;
  this.trucks.forEach((t, i) => { t.model = Number.isInteger(sn.mo?.[i]) ? sn.mo[i] : i; });
  useTerrain(this.terrain);
  this.state = sn.st;
  this.countdown = sn.cd;
  this.time = sn.tm;
  this.winner = sn.w;
  this.finishTime = sn.ft;
  this.coinLap = sn.cl;
  sn.tr.forEach((vals, i) => {
    const t = this.trucks[i];
    // finished er plassen i mål, eller false. En eldre vert sender true.
    TRUCK_FIELDS.forEach((f, k) => { t[f] = f === 'finished' ? Number(vals[k]) || false : sameType(t[f], vals[k]); });
  });
  this.coins.forEach((c, i) => { c.taken = sn.co[i] === '1'; });
  this.wrecks.forEach((w, i) => { w.crushed = sn.wk?.[i] === '1'; });
  this.boxes.forEach((b, i) => { b.cooldown = sn.bx[i] ?? 0; });
  this.projectiles = sn.pr.map(([x, z, dir, target, missed, deck]) => ({ x, z, dir, target, missed: !!missed, deck }));
  this.barricades = sn.ba.map(([s, x, z, theta, life]) => ({ s, x, z, theta, lat: 0, halfWidth: barricadeHalfWidth(this.track, s), life }));
  this.oils = sn.oi.map(([x, z, life, deck]) => ({ x, z, life, deck }));
  this.mines = sn.mi.map(([x, z, deck]) => ({ x, z, deck }));
};
