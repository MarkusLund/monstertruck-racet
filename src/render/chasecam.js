// Kameraet bak hver truck. I fart senker det seg, trekker seg litt bak og får videre synsfelt; i sving henger det litt etter og ser
// innover mot der veien går. Det følger en glattet bakkehøyde (humper gir ingen risting), holder seg rolig i hopp og triks,
// og går aldri ned i terrenget eller opp i broen.
import { posAt, deckAt, halfWidthAt, SPACING } from '../sim/track.js';
import { MAX_SPEED } from '../sim/truck.js';
import { groundHeight } from '../sim/terrain.js';

const BACK = [11.5, 14], HEIGHT = [8.6, 6.3], LOOK = [9, 21], FOV = [56, 68]; // [står stille, full fart]
const BOOST_FOV = 9, BOOST_BACK = 1.6;
const MIN_HFOV = 60; // smale ruter (to spillere side om side) får større vertikalt synsfelt, så man ser ut til sidene
const CLEAR = 2.3; // minste høyde over bakken
const DECK_UNDER = 1.1 + 0.9; // brodekkets tykkelse + luft til kameraet

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Høyden på undersiden av broen over (x, z), eller Infinity. Bare for den som kjører under.
export function bridgeCeiling(track, x, z) {
  if (!track.bridge) return Infinity;
  const { pts, count } = track, a = track.bridge.index;
  for (let o = -26; o <= 26; o++) {
    const p = pts[(a + o + count) % count];
    const dx = x - p.x, dz = z - p.z;
    if (Math.abs(dx * p.tx + dz * p.tz) > SPACING * 0.75 || Math.abs(dx * p.nx + dz * p.nz) > p.hw + 2.2) continue;
    return groundHeight(x, z) + p.deck - DECK_UNDER;
  }
  return Infinity;
}

export class ChaseCam {
  constructor(camera) {
    this.camera = camera;
    this.angle = 0;
    this.turn = 0; // hvor mye det ser innover i svingen
    this.speed = 0;
    this.boost = 0;
    this.up = 0; // høyde over veien (hopp)
    this.ground = 0;
    this.y = 0;
    this.look = 0;
    this.roll = 0;
    this.dip = 0; this.dipV = 0; // fjæring ved landing
    this.fall = 0;
  }

  // Veihøyden (bakke + brodekke) `ahead` meter foran trucken langs kameraets retning, jevnet over en billengde.
  road(track, t, fx, fz, ahead) {
    const deck = deckAt(track, t.s + ahead);
    let h = 0;
    for (const o of [-4, 0, 4]) h += groundHeight(t.x + fx * (ahead + o), t.z + fz * (ahead + o));
    return h / 3 + deck;
  }

  // small: liten rute (3–5 spillere). intro: 1 → 0 mens nedtellingen går (kameraet svinger inn bak trucken).
  update(t, track, dt, { snap = false, aspect = 1.6, small = false, intro = 0 } = {}) {
    const ease = (rate) => (snap ? 1 : 1 - Math.exp(-rate * dt));
    const speed = t.speed, forward = t.vx * Math.cos(t.theta) + t.vz * Math.sin(t.theta);
    const heading = speed > 4 && !(forward < 0 && speed < 17) ? Math.atan2(t.vz, t.vx) : t.theta; // rygging: se forover likevel
    const slide = angleDiff(heading, t.theta);
    // Sladd: litt mot fartsretningen. Spinn og lufttur: helt i fartsretningen, så kameraet ikke snurrer med.
    const follow = t.air ? 1 : lerp(0.4, 1, smooth(0.9, 1.7, Math.abs(slide)));
    let goal = t.theta + slide * follow;

    // Hvor går veien? Retningen til et punkt et stykke foran, bare når trucken kjører riktig vei på eller ved veien.
    this.speed += (Math.min(1.25, speed / MAX_SPEED) - this.speed) * ease(speed / MAX_SPEED > this.speed ? 1.5 : 2.2);
    const f = Math.min(1, this.speed);
    const p = posAt(track, t.s + 15 + f * 27);
    const along = angleDiff(posAt(track, t.s).theta, goal);
    const bend = clamp(angleDiff(Math.atan2(p.z - t.z, p.x - t.x), goal), -0.7, 0.7)
      * (1 - smooth(0.7, 1.3, Math.abs(along))) * (1 - smooth(4, 14, Math.abs(t.lat) - halfWidthAt(track, t.s))) * (t.plane > 0 ? 0.4 : 1);
    this.turn += (bend - this.turn) * ease(2.6);
    goal += this.turn * 0.3 + intro * 1.1;
    this.angle += angleDiff(goal, this.angle) * ease(t.air ? 2.2 : 4.6);
    const fx = Math.cos(this.angle), fz = Math.sin(this.angle);

    this.boost += ((t.turbo > 0 || t.plane > 0 ? 1 : 0) - this.boost) * ease(t.turbo > 0 ? 5 : 2);
    const here = groundHeight(t.x, t.z) + deckAt(track, t.s);
    this.ground += (this.road(track, t, fx, fz, 0) - this.ground) * ease(5);
    this.up += (Math.max(0, t.y - here) - this.up) * ease(t.y - here > this.up ? 3.2 : 5);
    // Landingsdupp: en kritisk dempet fjær som får et dytt nedover etter hvor hardt trucken lander.
    if (snap) this.dip = this.dipV = this.fall = 0;
    if (t.air) this.fall = Math.min(this.fall, t.vy);
    else if (this.fall < 0) { this.dipV -= Math.min(7, Math.max(0, -this.fall - 5) * 0.45); this.fall = 0; }
    this.dipV += (-90 * this.dip - 19 * this.dipV) * Math.min(dt, 1 / 30);
    this.dip += this.dipV * Math.min(dt, 1 / 30);

    const near = small ? 0.92 : 1;
    const back = (lerp(...BACK, f) + this.boost * BOOST_BACK + intro * 7) * near + this.up * 0.45;
    const height = lerp(...HEIGHT, f) * near + this.up * 0.6 + intro * 3;
    const far = lerp(...LOOK, f);
    // Bakken foran: i utforkjøringer løfter kameraet seg og ser ned over kanten, i motbakker ser det opp.
    const ahead = clamp(this.road(track, t, fx, fz, 18 + f * 14) - this.ground, -10, 10) * (1 - smooth(6, 20, Math.abs(t.lat) - 11));
    const cx = t.x - fx * back, cz = t.z - fz * back;
    let want = this.ground + height + Math.max(0, -ahead) * 0.35;
    const behind = Math.abs(t.lat) < halfWidthAt(track, t.s) + 1 ? deckAt(track, t.s - back) : 0; // veien bak trucken kan ligge på broen
    const floor = Math.max(groundHeight(cx, cz) + behind + CLEAR, groundHeight((cx + t.x) / 2, (cz + t.z) / 2) + behind + CLEAR * 0.8);
    want = Math.max(want, floor);
    // Under broen: dukk i god tid, og kom opp igjen etterpå.
    let ceiling = Infinity;
    if (track.bridge && deckAt(track, t.s) < 1 && this.up < 3) {
      for (const o of [-6, -3, 0, 3, 7, 11, 15]) {
        const c = bridgeCeiling(track, cx + fx * o, cz + fz * o);
        want = Math.min(want, c + Math.max(0, Math.abs(o) - 3) * 0.35);
        if (Math.abs(o) <= 3) ceiling = Math.min(ceiling, c);
      }
    }
    this.y += (want - this.y) * ease(6.5);
    this.y = Math.min(Math.max(this.y, floor - 0.4), ceiling);

    const a = this.angle + this.turn * 0.42;
    const lx = t.x + Math.cos(a) * far, lz = t.z + Math.sin(a) * far;
    const lookGoal = this.ground + 0.6 + this.up * 0.55 + ahead * 0.55;
    this.look += (lookGoal - this.look) * ease(5);
    const cam = this.camera;
    cam.position.set(cx, this.y + this.dip * 0.6, cz);
    cam.lookAt(lx, this.look + this.dip, lz);
    // Heller så vidt inn i svingen og sladden.
    const lean = t.air ? 0 : clamp(-slide * 0.14 - this.turn * 0.07 * f, -0.07, 0.07);
    this.roll += (lean - this.roll) * ease(3.5);
    cam.rotateZ(this.roll);
    const fov = lerp(...FOV, Math.min(1.1, this.speed)) + this.boost * BOOST_FOV;
    const wide = (2 * Math.atan(Math.tan((MIN_HFOV * Math.PI) / 360) / aspect) * 180) / Math.PI;
    cam.fov = Math.min(82, Math.max(fov, wide + (fov - FOV[0]) * 0.6));
  }
}
