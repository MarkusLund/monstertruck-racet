import { nearest, posAt, wrapS, rampAt, deckAt, halfWidthAt, WALL_MARGIN } from './track.js';
import { groundHeight, groundSlope, roadHeight, terrainLevels, terrainGravity, deckOver, liftAt, roomAt } from './terrain.js';
import { fenceAt, fenceLat, FENCE_BAND, TUNNEL } from './fences.js';
import { surfaceAt, SURFACE, DIRT } from './surfaces.js';
import * as M from './math.js';

// Arkade-fysikk: bare gass og sving. Trucken har en fartsvektor og en nese som ikke alltid peker samme vei: svinger man
// hardt i fart slipper sidegrepet opp, nesa peker inn i svingen og farten henger etter (slippvinkel). Slipper man
// styringen, retter nesa og farten seg mykt inn mot hverandre igjen.
export const MAX_SPEED = 40;
const ACCEL = 24;
const OFFROAD_MAX = 17;
const TURN_SLOW = 2.5, TURN_FAST = 1.32; // rad/s ved full sving: kvikk i lav fart, stabil i toppfart
const STEER_IN = 18, STEER_IN_FAST = 14, STEER_OUT = 36; // styreutslag per sekund: inn (sakte/fort) og tilbake mot midten
// Sidegrepet er godt ved korte rattutslag, så trucken er presis når man retter opp, og slipper gradvis i lange, harde svinger.
const GRIP = 22; // hvor raskt farten dreier etter nesa (1/s)
const GRIP_SLIDE = 3.4; // det samme når trucken har fått ordentlig sladd (auto-drift)
const SLIDE_IN = 1.3, SLIDE_OUT = 5; // hvor raskt grepet slipper og kommer tilbake (1/s)
const GRIP_HOP = 2.6; // under hopp-drift: tydelig sladd
const GRIP_SLICK = 2.6; // i olje
const GRIP_WHEELLESS = 0.8;
const HOP_TURN = 1.25; // hopp-drift svinger strammere
const SLIP_KEEP = 0.9; // andel av farten som beholdes når sidegrepet dreier fartsretningen
const ALIGN = 12, ALIGN_SLIDE = 7; // hvor raskt nesa rettes mot fartsretningen når man slipper styringen, uten og med full sladd (1/s)
const ROAD_ALIGN = 3.2, ROAD_ALIGN_MAX = 0.7; // ... og mot veiens retning, hvis man ikke peker mer enn så mange radianer feil (hjelp mot slingring)
const GRAVITY = 28;
const REVERSE_MAX = 16;
const BRAKE = 45;
const JUMP_SPEED = 14; // topphøyde ≈ 3,5
const HOP_SPEED = 9; // hopp mens man svinger i fart: lavere og kortere, så man lander i driften
const HOP_MIN_SPEED = 16;
const RAMP_JUMP = 0.5; // så mye av stigefarten på rampen som legges til et hopp
const RAMP_LAUNCH = 1.15; // rampene kaster trucken litt høyere enn farten alene tilsier
const AIR_DRAG = 0.7; // farten over MAX_SPEED (turbo) ebber ut i lufta (1/s)
const AIR_FOLLOW = 0.55; // i lufta følger fartsretningen såpass mye av veiens sving av seg selv (hjelp, så man lander på banen)
const WHEELLESS_FOLLOW = 0.95; // uten hjul sklir trucken langs veien
const MAX_LAUNCH = 14; // høyeste oppfart (m/s) fra en bakketopp eller rampe
// Over bakketopper letter trucken når bakken krummer brattere enn fallet (med litt margin) flere steg på rad, i minst denne farten.
const CREST_SPEED = 18, CREST_MARGIN = 1.25, CREST_STEPS = 3;
const MAX_CLIMB = 0.45; // stigefarten ved avhopp er aldri mer enn denne andelen av farten
const STEP_UP = 0.6; // hopper underlaget mer enn dette på ett steg, er det en kant (siden på en rampe), ikke en bakke
const STEP_RATE = 0.4; // ... og da løftes trucken mykt så mange meter per steg uten å skytes opp
const BANK_GRIP = 3; // doserte svinger gir ekstra grep og litt strammere sving
const COYOTE = 0.1; // sekunder etter kanten der man fortsatt kan hoppe
const JUMP_BUFFER = 0.12; // et trykk så like før landing huskes
const AIR_YAW = 0.45, AIR_STEER = 0.4; // luftstyring: hvor mye nesa og fartsretningen svinger i lufta
const HOP_YAW = 0.95, HOP_STEER = 0.55; // det samme i et hopp mens man svinger (nesa dreier foran farten, så man lander på skrå)
// Triks: nytt hopptrykk i lufta. Et rampehopp varer drøyt ett sekund, så ett triks rekkes fint; et flatt hopp krever kjapt trykk.
export const TRICK_TIME = 0.65;
const TRICK_DONE = 0.86; // lander man så langt ut i trikset, regnes det som fullført
const TRICK_MIN_AIR = 0.3; // er det mindre igjen av svevet enn dette, startes ikke noe triks
const TRICK_DELAY = 0.12; // et dobbelttrykk rett etter avhoppet starter ikke triks
const TRICK_QUEUE = 0.5; // trykker man så langt ut i et triks, følger et nytt rett etter
const TRICK_NAMES = ['', 'TRIKS!', 'DOBBELT TRIKS!', 'TRIPPELT TRIKS!'];
const WOBBLE_TIME = 0.7; // vingling etter mislykket triks
const SLOPE_ACCEL = 14; // tyngdekraft langs bakken: litt tregere opp, litt raskere ned
const STATIC_GRIP = 1.5; // en truck som står stille uten gass blir stående i slakere bakker enn dette (m/s²)
const FALL_OFF = 0.3; // faller bakken mer enn dette på ett steg, letter trucken (kjører utfor en kant)

// Utenfor veien: gresskanten (opp til WALL_MARGIN utenfor asfalten) er fri, lenger ute går klokka, og etter en stund blir man hentet tilbake.
export const OFF_GRACE = 2.5; // sekunder ute i terrenget før man hentes
const FAR_MARGIN = WALL_MARGIN + 55; // så langt utenfor asfalten hentes man med en gang
const MAX_STEP_DS = 25; // hopper nærmeste banepunkt mer enn dette på ett steg, har man skåret over til en annen del av banen
export const RESCUE_TIME = 1.4; // hele redningen: trucken forsvinner, flyttes og dukker opp igjen (styringen er låst)
export const RESCUE_SWAP = 0.6; // når redningsklokka passerer dette flyttes trucken tilbake på veien
export const BLAST_TIME = 1.7; // redning etter rakettreff: trucken er sprengt i filler en stund før den dukker opp igjen

export const COIN_ACCEL = 0.03; // ekstra akselerasjon per mynt
export const COIN_ACCEL_MAX = 0.6;
export const TURBO_TIME = 2.2;
export const SHIELD_TIME = 10;
export const STUN_TIME = 1.05; // mine: to raske runder
export const SPIN_TIME = 0.7; // truffet bakfra: én runde
export const IMMUNE_TIME = 1.5; // så lenge etter et treff kan man ikke rammes på nytt
export const PLANE_TIME = 5; // flyet suser over alt i så mange sekunder
export const PLANE_SPEED = MAX_SPEED * 1.5;
export const PLANE_ALTITUDE = 12;
const PLANE_RAMP = 0.8; // sekunder å stige ved start og synke ved slutt
const PLANE_LAND_SPEED = MAX_SPEED * 1.1;
const NOWHEELS_DRAG = 0.45; // hjulløs: friksjon mot underlaget (1/s)
// Drift-boost: sladd (full styring i fart + gass) bygger ladning (sekunder); ved utgang får trucken turbo.
const DRIFT_MIN_SPEED = 20;
const DRIFT_MIN_STEER = 0.55;
const HOP_DRIFT_MIN_STEER = 0.2; // i en hopp-drift kan man slakke på styringen uten å miste driften
const HOP_CHARGE = 1.7; // hopp-drift lader raskere
const DRIFT_GRACE = 0.2; // hvor lenge driften tåler et glipp før den regnes som avsluttet
export const DRIFT_TIERS = [0.7, 1.5, 2.5]; // ladning for gul, oransje og blå
const DRIFT_MAX = 3;
const DRIFT_BOOST_MAX = 1.2;
const BOOST_ALIGN = 0.95; // cosinus: boosten utløses først når nesa peker noenlunde langs veien, så den aldri skyter en ut i terrenget
const BOOST_WAIT = 0.6; // så lenge venter den på det
const DRIFT_KICK = [4, 6.5, 9]; // fartsdytt (m/s) når boosten utløses, per trinn
const TURBO_TOP = 0.45; // turbo hever makstallet så mye
export const driftTier = (charge) => DRIFT_TIERS.filter((x) => charge >= x).length;

// Svinghastighet (rad/s) ved full styring i farten v.
export const turnRate = (v) => (TURN_SLOW - (TURN_SLOW - TURN_FAST) * Math.min(1, v / MAX_SPEED)) * Math.min(1, v / 6);

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angleDiff = (a, b) => M.atan2(M.sin(a - b), M.cos(a - b));

export class Truck {
  constructor(id) {
    this.id = id;
    this.model = id; // hvilken truck fra src/sim/trucks.js som tegnes (bare utseende)
    this.look = null; // valgt farge, mønster og flamme (src/sim/looks.js), eller null = plassens farge og truckens eget mønster
    this.score = 0;
    this.finished = false;
  }

  // s: avstand langs banen, lat: sideforskyvning, dist: akkumulert distanse (negativ før startstreken).
  place(track, s, lat = 0, dist = s) {
    const p = posAt(track, s, lat);
    this.x = p.x;
    this.z = p.z;
    this.y = groundHeight(p.x, p.z) + deckOver(track, s, p.x, p.z); // y er absolutt høyde: terreng + brodekke + hoppehøyde
    this.vy = 0;
    this.air = false;
    this.rampVy = 0;
    this.landed = false;
    this.landPower = 0; // fallfarten (m/s) ved siste landing
    this.hitWall = false; // skrapte langs et gjerde i forrige steg
    this.crest = 0; // steg på rad der bakken faller raskere enn trucken ville gjort
    this.stepUp = false; // på vei opp en kant (siden på en rampe)
    this.climb = 0; // hvor fort (m/s) underlaget stiger (negativt: synker) der trucken kjører
    this.lift = 0; // høyden rampen under trucken har over veien
    this.floor = this.y; // høyden til underlaget rett under trucken
    this.coyote = 0;
    this.jumpBuf = 0;
    this.jumpHeld = false;
    this.hopJump = false; // hoppet startet i en sving (mer luftstyring, lander i hopp-drift)
    this.ownJump = false; // i lufta fordi spilleren hoppet (ikke fra en rampe eller kant)
    this.theta = p.theta;
    this.vx = 0;
    this.vz = 0;
    this.roll = 0;
    this.wheelSpin = 0;
    this.hint = p.index;
    this.wrongWay = 0;
    this.offTime = 0;
    this.rescue = 0;
    this.rescued = null;
    this.rescueWhy = '';
    this.skipped = false;
    this.safeS = s; // siste trygge punkt på veien (dit man hentes tilbake)
    this.safeLat = lat;
    this.safeDist = dist;
    // Effekter
    this.turbo = 0;
    this.shield = 0;
    this.noWheels = 0; // hjulstyv: ingen styring, gass eller brems
    this.plane = 0; // sekunder igjen som fly
    this.stun = 0;
    this.slick = 0; // olje: lite grep og rykkete styring en kort stund
    this.spin = 0; // kort spinn (én runde) etter å ha blitt truffet bakfra av en annen truck
    this.drift = 0; // drift-ladning i sekunder
    this.driftGap = 0;
    this.driftDir = 0;
    this.slide = 0; // 0..1 hvor mye sidegrepet har sluppet
    this.boosted = 0; // trinnet (1–3) hvis drift-boosten ble utløst i dette steget
    this.immune = 0; // sekunder man ikke kan rammes på nytt
    this.wobble = 0; // vingling etter et mislykket triks
    this.draft = 0; // 0..1 slipstream
    this.catchup = 0; // 0..1 strikk-effekt for den som ligger bak
    this.steerIn = 0; // glattet styring -1..1 (forhjulene dreies etter denne)
    this.hop = 0; // 1 mens trucken er i en hopp-drift (mer slipp og raskere ladning)
    this.airTime = 0; // sekunder i lufta i dette hoppet
    this.trick = 0; // framdrift 0..1 i trikset som pågår (0 = ikke noe triks)
    this.trickKind = 0; // 0 ingen, 1 baklengs salto, 2 forlengs salto, 3 rulle venstre, 4 rulle høyre
    this.tricks = 0; // fullførte triks i dette hoppet
    this.trickNext = false; // nytt triks er bestilt mens det forrige pågår
    this.trickDone = 0; // slaget triks som ble fullført i dette steget
    this.trickEnd = 0; // ved landing: antall triks (> 0) eller -1 for et mislykket
    this.dodging = false; // en rakett er like bak: hopptrykk starter ikke triks (settes av Game)
    this.surface = 0; // underlaget under trucken (se surfaces.js)
    this.msg = '';
    this.msgTimer = 0;
    this.dist = dist;
    this.s = wrapS(track, s);
    this.locate(track, false);
  }

  get speed() { return M.hypot(this.vx, this.vz); }

  locate(track, accumulate = true) {
    const n = nearest(track, this.x, this.z, this.hint);
    this.hint = n.index;
    this.lat = n.lat;
    this.nearest = n;
    const sNew = n.s + n.along;
    this.surface = surfaceAt(track, sNew, n.lat);
    this.onRoad = Math.abs(n.lat) <= track.pts[n.index].hw || this.surface === DIRT; // asfalt eller snarvei
    if (accumulate) {
      let ds = sNew - this.s;
      ds -= Math.round(ds / track.length) * track.length;
      if (Math.abs(ds) > MAX_STEP_DS && this.surface !== DIRT) this.skipped = true; // skar over til en annen del av banen: teller ikke
      else this.dist += ds;
    }
    this.s = wrapS(track, sNew);
    return n;
  }

  // Helningen under trucken. På broene er det veiens egen: dalen under teller ikke, og dekket er flatt på tvers.
  slope(track) {
    if (deckAt(track, this.s) < 1 || Math.abs(this.lat) > halfWidthAt(track, this.s) + 1) return groundSlope(this.x, this.z, this.theta);
    const { tx, tz } = this.nearest, along = (roadHeight(this.s + 2) - roadHeight(this.s - 2)) / 4;
    return { forward: along * (M.cos(this.theta) * tx + M.sin(this.theta) * tz), side: along * (M.cos(this.theta) * tz - M.sin(this.theta) * tx) };
  }

  say(text, time = 1.6) {
    this.msg = text;
    this.msgTimer = time;
  }

  // Dytt framover (m/s), aldri over turbofarten.
  push(dv) {
    const k = Math.min(dv, Math.max(0, MAX_SPEED * (1 + TURBO_TOP) - this.speed));
    this.vx += M.cos(this.theta) * k;
    this.vz += M.sin(this.theta) * k;
  }

  // Dreier fartsvektoren a radianer (farten beholdes).
  rotate(a) {
    const c = M.cos(a), s = M.sin(a), { vx, vz } = this;
    this.vx = vx * c - vz * s;
    this.vz = vx * s + vz * c;
  }

  clearDrift() { this.drift = this.driftGap = this.driftDir = this.hop = 0; }

  clearTrick() {
    this.trick = this.trickKind = this.tricks = this.airTime = 0;
    this.trickNext = this.ownJump = false;
  }

  // Bygger drift-ladning mens man svinger hardt i fart med gass (raskere i en hopp-drift). Når man slipper (eller skifter
  // retning) gir ladningen turbo og et dytt framover. I lufta fryses ladningen.
  updateDrift(dt, throttle, helpless) {
    this.boosted = 0;
    if (this.air) return;
    if (helpless) { this.clearDrift(); return; }
    const hop = this.hop > 0;
    const drifting = this.speed > (hop ? HOP_MIN_SPEED : DRIFT_MIN_SPEED) && Math.abs(this.steerIn) > (hop ? HOP_DRIFT_MIN_STEER : DRIFT_MIN_STEER) && throttle > 0;
    const dir = Math.sign(this.steerIn);
    if (drifting && (!this.driftDir || dir === this.driftDir)) {
      this.driftDir = dir;
      this.drift = Math.min(DRIFT_MAX, this.drift + dt * (hop ? HOP_CHARGE : 1));
      this.driftGap = DRIFT_GRACE;
    } else if (drifting || (this.driftGap -= dt) <= 0) {
      const tier = driftTier(this.drift);
      const { tx, tz } = this.nearest;
      const aligned = M.cos(this.theta) * tx + M.sin(this.theta) * tz > BOOST_ALIGN;
      if (tier && !aligned && this.driftGap > -BOOST_WAIT) {
        if (drifting) this.driftGap -= dt;
        return;
      }
      if (tier && aligned) {
        this.turbo = Math.max(this.turbo, Math.min(DRIFT_BOOST_MAX, 0.4 + 0.8 * (this.drift / DRIFT_TIERS[2])));
        this.push(DRIFT_KICK[tier - 1]);
        this.boosted = tier;
        this.say('DRIFT-BOOST!');
      }
      this.clearDrift();
    }
  }

  // Avhopp. Farten bakken (eller rampen) allerede har oppover legges til, så hoppet blir like høyt i motbakke.
  // Svinger man i fart, blir hoppet lavere og starten på en hopp-drift.
  jump() {
    const ramp = this.air || this.lift > 0.05;
    const turning = !ramp && Math.abs(this.steerIn) > 0.35 && this.speed > HOP_MIN_SPEED;
    const up = ramp ? RAMP_JUMP * Math.max(0, this.air ? this.vy : this.rampVy) : this.climb * (this.climb > 0 ? 1 : 0.5);
    // Lav tyngdekraft gir lengre svev, men spranget dempes litt så man ikke mister banen.
    this.vy = (turning ? HOP_SPEED : JUMP_SPEED) * M.pow(terrainGravity(), 0.4) + up;
    this.air = true;
    this.jumped = true;
    this.ownJump = true;
    this.hopJump = turning;
    this.coyote = this.jumpBuf = 0;
  }

  startTrick(steer, brake) {
    this.trickKind = steer > 0.4 ? 4 : steer < -0.4 ? 3 : brake > 0 ? 2 : 1;
    this.trick = 0.001;
    this.trickNext = false;
  }

  // Sekunder igjen av svevet over underlaget rett under trucken.
  timeToLand() {
    const g = GRAVITY * terrainGravity();
    return (this.vy + Math.sqrt(Math.max(0, this.vy * this.vy + 2 * g * (this.y - this.floor)))) / g;
  }

  // Hopptrykk og triks i lufta. press: hoppknappen ble trykket i dette steget.
  updateAir(dt, press, steer, brake) {
    this.airTime += dt;
    if (this.trick > 0) {
      if (press && this.trick > TRICK_QUEUE) this.trickNext = true;
      this.trick += dt / TRICK_TIME;
      if (this.trick >= 1) this.finishTrick();
      if (this.trick > 0) return;
      press = this.trickNext;
    }
    if (!press || this.dodging || this.airTime < TRICK_DELAY) return;
    if (this.timeToLand() > TRICK_MIN_AIR) {
      this.startTrick(steer, brake);
      this.jumpBuf = 0;
    }
  }

  finishTrick() {
    this.tricks++;
    this.trickDone = this.trickKind;
    this.trick = this.trickKind = 0;
  }

  // Landing: avslutter triks (turbo eller vingling) og starter hopp-drift hvis man holder svingen.
  land(throttle) {
    this.vy = this.rampVy = 0;
    this.air = false;
    this.landed = true;
    if (this.trick >= TRICK_DONE) this.finishTrick();
    if (this.trick > 0) {
      this.trickEnd = -1;
      this.wobble = WOBBLE_TIME;
      this.vx *= 0.82;
      this.vz *= 0.82;
      this.say('Bommet på landingen!', 1);
    } else if (this.tricks > 0) {
      this.trickEnd = this.tricks;
      this.turbo = Math.max(this.turbo, Math.min(1.8, 0.3 + 0.35 * this.tricks));
      this.push(2 + 2 * Math.min(3, this.tricks));
      this.say(TRICK_NAMES[Math.min(3, this.tricks)]);
    }
    if (this.ownJump && !this.trickEnd && throttle > 0 && this.speed > HOP_MIN_SPEED && Math.abs(this.steerIn) > 0.45) {
      const dir = Math.sign(this.steerIn);
      if (!this.driftDir || this.driftDir === dir) {
        this.hop = 1;
        this.driftDir = dir;
        this.driftGap = DRIFT_GRACE;
      }
    }
    this.clearTrick();
  }

  // Flytter trucken tilbake til siste trygge punkt på veien, stående i kjøreretningen (aldri midt på en rampe).
  respawn(track) {
    let s = this.safeS, dist = this.safeDist;
    for (const j of track.jumps) {
      const w = wrapS(track, s);
      if (w > j.s0 - 8 && w < j.s1 + 6) { dist -= w - (j.s0 - 8); s = j.s0 - 8; }
    }
    const edge = halfWidthAt(track, s) - 3;
    const lat = Math.max(-edge, Math.min(edge, this.safeLat));
    const p = posAt(track, s, lat);
    this.x = p.x;
    this.z = p.z;
    this.lift = 0;
    this.y = groundHeight(p.x, p.z) + deckOver(track, s, p.x, p.z);
    this.theta = p.theta;
    this.vx = this.vz = this.vy = this.rampVy = 0;
    this.floor = this.y;
    this.air = false;
    this.clearDrift();
    this.clearTrick();
    this.stun = this.spin = this.slick = this.wobble = this.steerIn = 0;
    this.hint = p.index;
    this.dist = dist;
    this.s = wrapS(track, s);
    this.locate(track, false);
    this.offTime = 0;
    this.skipped = false;
  }

  // Starter en redning (hvis ingen pågår). why: 'off' (utenfor veien), 'water' (i fjorden) eller 'rocket' (sprengt).
  startRescue(why) {
    if (this.rescue > 0) return;
    this.rescue = why === 'rocket' ? BLAST_TIME : RESCUE_TIME;
    this.immune = this.rescue + IMMUNE_TIME;
    this.rescued = why;
    this.rescueWhy = why;
    this.say(why === 'water' ? 'Plask! Tilbake til veien' : why === 'rocket' ? 'BOOM! Truffet av rakett' : 'Tilbake til veien', this.rescue);
  }

  // Fly: suser over alt (ingen kollisjoner, ingen redning) langs banen med fast, høy fart. Spilleren styrer sideplasseringen
  // litt. Høyden stiger glatt ved start og synker ved slutt, og til slutt landes trucken på veien.
  stepPlane(input, dt, track) {
    this.plane = Math.max(0, this.plane - dt);
    const halfWidth = halfWidthAt(track, this.s);
    const steer = Math.max(-1, Math.min(1, input.steer || 0));
    const vf = this.vx * M.cos(this.theta) + this.vz * M.sin(this.theta);
    const speed = vf + (PLANE_SPEED - vf) * Math.min(1, 3 * dt);
    const aim = posAt(track, this.s + 14 + speed * 0.3, steer * halfWidth * 0.6);
    this.theta += angleDiff(M.atan2(aim.z - this.z, aim.x - this.x), this.theta) * Math.min(1, 4 * dt);
    this.vx = M.cos(this.theta) * speed;
    this.vz = M.sin(this.theta) * speed;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.locate(track);
    this.skipped = false;
    this.hitWall = false;
    this.clearDrift();
    this.clearTrick();

    const ground = groundHeight(this.x, this.z) + liftAt(track, this.s, this.lat, this.x, this.z);
    if (this.plane > 0) {
      const lift = Math.min(1, (PLANE_TIME - this.plane) / PLANE_RAMP, this.plane / PLANE_RAMP);
      const f = lift * lift * (3 - 2 * lift);
      this.y = ground + Math.min(PLANE_ALTITUDE * f, roomAt(track, this.s)); // lavt gjennom tunneler og under broer
      this.air = true;
    } else {
      // Landing på veien: sideplasseringen klemmes innenfor asfalten.
      const edge = halfWidth - 3;
      if (Math.abs(this.lat) > edge) {
        const p = posAt(track, this.s, Math.sign(this.lat) * edge);
        this.x = p.x;
        this.z = p.z;
        this.locate(track, false);
      }
      this.y = groundHeight(this.x, this.z) + liftAt(track, this.s, this.lat, this.x, this.z);
      this.vy = this.rampVy = 0;
      this.air = false;
      this.landed = true;
      this.landPower = 6;
      this.lift = rampAt(track, this.s, this.lat);
      this.floor = this.y;
      this.vx = M.cos(this.theta) * PLANE_LAND_SPEED;
      this.vz = M.sin(this.theta) * PLANE_LAND_SPEED;
      this.safeS = this.s;
      this.safeLat = this.lat;
      this.safeDist = this.dist;
      this.offTime = 0;
    }
    this.onRoad = Math.abs(this.lat) <= halfWidth;
    this.wrongWay = 0;
    this.steerIn += (steer - this.steerIn) * Math.min(1, 8 * dt);
    this.roll += (-steer * 0.25 - this.roll) * Math.min(1, 6 * dt);
    this.wheelSpin += speed * dt / 1.1;
  }

  step(input, dt, track, locked = false) {
    const press = !!input.jump && !this.jumpHeld; // ett trykk gir ett hopp, uansett hvor lenge knappen holdes
    this.jumpHeld = !!input.jump;
    this.rescued = null;
    if (this.rescue > 0) {
      const before = this.rescue;
      this.rescue = Math.max(0, this.rescue - dt);
      if (before > RESCUE_SWAP && this.rescue <= RESCUE_SWAP) this.respawn(track);
      locked = true;
    }
    this.turbo = Math.max(0, this.turbo - dt);
    this.shield = Math.max(0, this.shield - dt);
    this.noWheels = Math.max(0, this.noWheels - dt);
    this.stun = Math.max(0, this.stun - dt);
    this.slick = Math.max(0, this.slick - dt);
    this.spin = Math.max(0, this.spin - dt);
    this.immune = Math.max(0, this.immune - dt);
    this.wobble = Math.max(0, this.wobble - dt);
    this.msgTimer = Math.max(0, this.msgTimer - dt);
    this.landed = this.jumped = false;
    this.trickDone = this.trickEnd = 0;

    if (this.plane > 0 && !this.rescue) {
      this.stepPlane(input, dt, track);
      return;
    }

    const wheelless = this.noWheels > 0;
    const stunned = this.stun > 0 || this.spin > 0;
    const helpless = locked || stunned || wheelless;
    const throttle = helpless || input.brake > 0 ? 0 : Math.max(this.turbo > 0 ? 1 : 0, clamp(input.throttle, 0, 1));
    const brake = helpless ? 0 : clamp(input.brake || 0, 0, 1);
    const wish = helpless ? 0 : clamp(input.steer + (this.slick > 0 ? M.sin(this.slick * 14) * 0.5 : 0), -1, 1);

    // Glattet styring: digitale taster føles analoge. Raskt inn, enda raskere tilbake og mot.
    const away = wish * this.steerIn >= 0 && Math.abs(wish) > Math.abs(this.steerIn);
    const slew = (away ? STEER_IN - (STEER_IN - STEER_IN_FAST) * Math.min(1, this.speed / MAX_SPEED) : STEER_OUT) * dt;
    this.steerIn += clamp(wish - this.steerIn, -slew, slew);
    const steer = this.steerIn;

    const gravity = GRAVITY * terrainGravity();
    this.updateDrift(dt, throttle, helpless);
    this.jumpBuf = press && !helpless ? JUMP_BUFFER : Math.max(0, this.jumpBuf - dt);
    this.coyote = this.air ? Math.max(0, this.coyote - dt) : COYOTE;
    if (this.jumpBuf > 0 && this.coyote > 0 && !helpless) this.jump();
    else if (this.air) this.updateAir(dt, press && !helpless, steer, brake);

    const fx = M.cos(this.theta), fz = M.sin(this.theta);
    const sx = -fz, sz = fx;
    let vf = this.vx * fx + this.vz * fz;
    let vs = this.vx * sx + this.vz * sz;

    const air = this.air;
    const under = SURFACE[this.surface];
    const paved = this.onRoad;
    const slope = air ? null : this.slope(track);
    // Slipstream og strikk gir litt ekstra topp- og akselerasjon; turbo gir mye.
    const maxMul = 1 + (this.turbo > 0 ? TURBO_TOP : 0) + 0.16 * this.draft + 0.15 * this.catchup;
    // Hver mynt gir litt bedre akselerasjon (opptil +60 %).
    const coinMul = Math.min(COIN_ACCEL_MAX, this.score * COIN_ACCEL);
    const accMul = 1 + (this.turbo > 0 ? 1.4 : 0) + 0.6 * this.draft + 0.5 * this.catchup + coinMul;
    const max = (paved ? MAX_SPEED * under.top : OFFROAD_MAX) * (0.35 + 0.65 * throttle) * maxMul;
    if (!air && wheelless) {
      // Uten hjul: ingen gass, brems eller styring, bare friksjon og tyngdekraft langs bakken.
      vf -= vf * NOWHEELS_DRAG * dt;
      vf -= slope.forward * SLOPE_ACCEL * dt;
    } else if (!air) {
      const v = vf > 0 ? M.hypot(vf, vs) : vf; // farten langs fartsretningen, så sladd ikke gir ekstra toppfart
      if (v < max) vf += Math.min(max - v, ACCEL * accMul * under.acc * throttle * dt);
      else vf -= (v - max) * (paved ? 1.2 : 3) * dt;
      vf -= vf * (throttle > 0 ? 0.12 : 0.7) * dt; // rullemotstand, mer uten gass
      const slopeAcc = slope.forward * SLOPE_ACCEL;
      if (throttle > 0 || Math.abs(vf) > 0.5 || Math.abs(slopeAcc) > STATIC_GRIP) vf -= slopeAcc * dt;
      if (brake > 0) {
        // Brems mens trucken ruller framover, deretter rygging.
        if (vf > 0.5) vf = Math.max(0, vf - BRAKE * brake * dt);
        else vf = Math.max(-REVERSE_MAX * (paved ? 1 : 0.6), vf - ACCEL * 0.9 * brake * dt);
      }
      if (stunned) vf *= M.exp(-1.9 * dt);
    }

    // Nesa dreier; fartsvektoren (i verdenskoordinater) følger etter så raskt sidegrepet rekker.
    const speedFrac = Math.min(1, Math.abs(vf) / MAX_SPEED);
    const turn = steer * turnRate(Math.abs(vf)) * Math.sign(vf || 1);
    this.vx = fx * vf + sx * vs;
    this.vz = fz * vf + sz * vs;
    if (stunned) this.theta += (Math.PI * 2 / (this.stun > 0 ? STUN_TIME / 2 : SPIN_TIME)) * dt; // trucken spinner rundt, farten går rett fram
    else if (air) {
      const calm = this.trick > 0 ? 0.6 : 1; // midt i et triks styrer man mindre
      this.theta += turn * (this.hopJump ? HOP_YAW : AIR_YAW) * calm * dt;
      const a = turn * (this.hopJump ? HOP_STEER : AIR_STEER) * calm * dt;
      this.rotate(a);
      const drag = 1 - AIR_DRAG * dt * Math.max(0, 1 - MAX_SPEED / (this.speed || 1));
      this.vx *= drag;
      this.vz *= drag;
    } else {
      const bank = clamp(-steer * slope.side * BANK_GRIP, -0.2, 0.4); // positiv når veien heller innover i svingen
      this.theta += turn * (this.hop ? HOP_TURN : 1) * (1 + 0.4 * bank) * dt;
      if (!wheelless && !this.hitWall && vf > 3) { // langs et gjerde er det gjerdet som dreier nesa (se under)
        // Myk oppretting når man slipper styringen: først mot fartsretningen, så mot veien.
        const off = angleDiff(M.atan2(this.nearest.tz, this.nearest.tx), this.theta);
        const pull = M.atan2(vs, vf) * (ALIGN + (ALIGN_SLIDE - ALIGN) * this.slide) + (vf > 8 && Math.abs(off) < ROAD_ALIGN_MAX ? off * ROAD_ALIGN : 0);
        this.theta += pull * Math.max(0, 1 - Math.abs(steer) * (this.hop ? 3 : 1)) * dt; // i en hopp-drift står trucken på skrå til man slipper helt
      }
      const nfx = M.cos(this.theta), nfz = M.sin(this.theta);
      vf = this.vx * nfx + this.vz * nfz;
      vs = this.vz * nfx - this.vx * nfz;
      const hard = this.hop ? 1 : speedFrac * clamp(Math.abs(steer) * 2 - 1, 0, 1);
      this.slide += clamp(hard - this.slide, -SLIDE_OUT * dt, (this.hop ? SLIDE_OUT : SLIDE_IN) * dt);
      let grip = GRIP + ((this.hop ? GRIP_HOP : GRIP_SLIDE) - GRIP) * this.slide;
      if (this.slick > 0) grip = Math.min(grip, GRIP_SLICK);
      if (paved) grip *= 0.15 + 0.85 * under.grip; // litt mildere enn tallene i surfaces.js, så is og gjørme fortsatt kan styres
      grip *= 1 + bank;
      if (wheelless) grip = GRIP_WHEELLESS;
      // Sidegrepet dreier fartsretningen mot nesa, og det meste av farten beholdes (mindre jo mer man kjører på tvers).
      const left = vs * M.exp(-grip * dt);
      const v2 = vf * vf;
      if (v2 > 1) vf = Math.sign(vf) * Math.sqrt(v2 + SLIP_KEEP * (v2 / (v2 + vs * vs)) * (vs * vs - left * left));
      this.vx = nfx * vf - nfz * left;
      this.vz = nfz * vf + nfx * left;
    }
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    const prevLat = this.lat, { tx, tz } = this.nearest;
    const n = this.locate(track);
    // Uten bakkekontakt (eller hjul) følger trucken veiens sving litt av seg selv.
    if ((air || wheelless) && this.vx * n.tx + this.vz * n.tz > 5 && Math.abs(n.lat) < track.pts[n.index].hw + WALL_MARGIN) {
      const bend = clamp(tx * n.tz - tz * n.tx, -0.05, 0.05) * (air ? AIR_FOLLOW : WHEELLESS_FOLLOW);
      this.theta += bend;
      this.rotate(bend);
    }

    // Gjerder: stopper trucken fra begge sider (rundt endene og over i et hopp kommer man forbi). Innenfra skyves den
    // tilbake, mister farten utover og dreies mot banens retning så den aldri setter seg fast.
    const a = Math.abs(n.lat);
    const { hw } = track.pts[n.index];
    const kind = fenceAt(track, n.index, n.lat);
    const fence = kind ? fenceLat(track, n.index, kind) : 0;
    this.hitWall = false;
    const wall = kind === TUNNEL; // er man først kommet utenfor den (ute på åsen), skyves man mykt inn igjen
    if (kind && a > fence && (wall ? a < hw + 2 * WALL_MARGIN : a < fence + FENCE_BAND && this.y - groundHeight(this.x, this.z) - deckOver(track, this.s, this.x, this.z) < 1.2)) {
      const side = Math.sign(n.lat);
      const inside = wall || Math.abs(prevLat) < fence + FENCE_BAND / 2;
      const target = !inside ? fence + FENCE_BAND : wall ? Math.max(fence, a - Math.max(1, Math.abs(prevLat) < fence + 1 ? 9 : 0)) : fence;
      const move = (a - target) * side;
      this.x -= n.nx * move;
      this.z -= n.nz * move;
      const out = (this.vx * n.nx + this.vz * n.nz) * side * (inside ? 1 : -1);
      if (out > 0) { this.vx -= n.nx * out * side * (inside ? 1 : -1); this.vz -= n.nz * out * side * (inside ? 1 : -1); }
      // I tunnelen kommer man ikke forbi veggen, så der bremser den mindre og dreier nesa raskere.
      const drag = 1 - (wall ? (this.air ? 0 : 0.5) : 1.5) * dt;
      this.vx *= drag;
      this.vz *= drag;
      if (inside && !stunned && vf > -1) this.theta += angleDiff(M.atan2(n.tz, n.tx), this.theta) * (wall ? 5 : 2.2) * dt;
      this.lat = side * target;
      this.hitWall = true;
    }

    // Høyde: terreng og ramper, og fritt fall etter et hopp (eller når bakken faller bort under en kolle).
    const lift = rampAt(track, this.s, this.lat);
    const h = groundHeight(this.x, this.z) + liftAt(track, this.s, this.lat, this.x, this.z);
    const climbMax = MAX_CLIMB * this.speed;
    const carried = this.climb; // loddrett fart fra forrige steg (negativ i utforbakke)
    this.climb = clamp((h - this.floor) / dt, -climbMax, climbMax);
    if (!this.air) {
      const falling = this.speed > CREST_SPEED && this.lift === lift && h < this.y + carried * dt - CREST_MARGIN * gravity * dt * dt;
      this.crest = falling ? this.crest + 1 : 0;
      const ballistic = this.y + this.rampVy * dt - 0.5 * gravity * dt * dt;
      if (h < ballistic - 0.02 && this.rampVy > 2) {
        this.air = true;
        this.hopJump = false;
        this.vy = Math.min(MAX_LAUNCH, this.rampVy * (this.lift - lift > 0.5 ? RAMP_LAUNCH : 1));
      } else if (this.crest >= CREST_STEPS) {
        this.air = true; // letter over en bakketopp
        this.hopJump = false;
        this.vy = Math.min(MAX_LAUNCH, carried);
      } else if (h < this.y - FALL_OFF) {
        this.air = true; // bakken forsvinner under hjulene: utfor stupet
        this.hopJump = false;
        this.vy = 0;
      } else {
        const rise = h - this.y, edge = this.stepUp;
        this.stepUp = rise > STEP_UP;
        if (this.stepUp) this.y += STEP_RATE;
        else {
          this.rampVy = edge ? 0 : rise > 0 ? Math.min(rise / dt, climbMax) : this.rampVy * 0.9;
          this.y = h;
        }
      }
    }
    if (this.air) {
      this.vy -= gravity * dt;
      this.y += this.vy * dt;
      if (this.y <= h) {
        this.landPower = Math.max(0, this.climb - this.vy); // mykere i nedoverbakke
        this.y = h - this.y > STEP_UP ? this.y + STEP_RATE : h;
        this.land(throttle);
      }
    }
    const room = roomAt(track, this.s);
    if (this.air && this.y > h + room && Math.abs(this.lat) < hw + 2) { this.y = h + room; this.vy = Math.min(0, this.vy); } // taket i tunnelen, eller broen over
    this.lift = lift;
    this.floor = h;

    // Utenfor veien: husk siste trygge punkt, og hent trucken tilbake hvis den er for lenge eller for langt ute,
    // havner i fjorden eller skjærer over til en annen del av banen.
    const lat = Math.abs(this.lat);
    const deck = deckAt(track, this.s);
    if (!this.air && lat <= hw && !this.rescue && !lift) { // på asfalten eller brodekket, ikke på en rampe
      this.safeS = this.s;
      this.safeLat = this.lat;
      this.safeDist = this.dist;
    }
    const dirt = this.surface === DIRT; // snarveier i jord er en del av banen, også utenfor asfalten
    const beside = lat > hw + 1 && deck > 0.6; // utfor broen: rekkverket stenger veien tilbake
    this.offTime = (lat > hw + WALL_MARGIN || beside) && !dirt && !this.rescue ? this.offTime + dt : 0;
    if (!locked) {
      if (this.y < terrainLevels().water + 0.3) this.startRescue('water');
      else if (!dirt && (lat > hw + FAR_MARGIN || (this.skipped && lat > hw) || this.offTime > OFF_GRACE)) this.startRescue('off');
      else if (this.offTime > 0.3 && (this.msgTimer <= 0 || this.msg.startsWith('Utenfor'))) this.say(`Utenfor veien! ${Math.ceil(OFF_GRACE - this.offTime)}`, 0.3);
    }
    this.skipped = false;

    // Feil vei: kjører mot banens retning.
    const along = this.vx * n.tx + this.vz * n.tz;
    if (along < -3) this.wrongWay += dt; else this.wrongWay = 0;

    this.roll += (-steer * speedFrac * (this.hop ? 0.2 : 0.12) + M.sin(this.wobble * 24) * this.wobble * 0.25 - this.roll) * Math.min(1, 8 * dt);
    this.wheelSpin += vf * dt / 1.1;
  }
}
