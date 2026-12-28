// Visuell interpolering hos verten: simuleringen går i faste steg (60 i sekundet), men skjermen kan vise 120 eller 144 bilder.
// Før tegning flyttes truckene og rakettene til et punkt mellom forrige og nåværende steg, og etterpå settes den ekte
// tilstanden tilbake, så simuleringen aldri merker noe. Bildet ligger dermed inntil ett steg (17 ms) bak.
const FIELDS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'theta', 'roll', 'wheelSpin', 'steerIn', 'lat', 's', 'trick'];
const JUMP = 4; // flytter noe seg lenger enn dette (m) på ett steg, er det en redning eller teleportering: ikke glid dit

const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const far = (ax, az, bx, bz) => Math.abs(ax - bx) > JUMP || Math.abs(az - bz) > JUMP;

const X = FIELDS.indexOf('x'), Z = FIELDS.indexOf('z'), THETA = FIELDS.indexOf('theta'), S = FIELDS.indexOf('s'), TRICK = FIELDS.indexOf('trick');

export class Interpolator {
  constructor() {
    this.seed = null;
    this.trucks = []; // { t, prev, now, on } per truck, gjenbrukes fra steg til steg
    this.rockets = []; // { p, x, z, nx, nz, on }
    this.rocketCount = 0;
  }

  // Kalles rett før hvert simuleringssteg.
  capture(game) {
    this.seed = game.seed;
    while (this.trucks.length < game.trucks.length) this.trucks.push({ t: null, prev: new Float64Array(FIELDS.length), now: new Float64Array(FIELDS.length), on: false });
    for (let i = 0; i < this.trucks.length; i++) {
      const m = this.trucks[i], t = game.trucks[i] || null;
      m.t = t;
      if (t) for (let k = 0; k < FIELDS.length; k++) m.prev[k] = t[FIELDS[k]];
    }
    this.rocketCount = game.projectiles.length;
    for (let i = 0; i < this.rocketCount; i++) {
      const p = game.projectiles[i], r = this.rockets[i] || (this.rockets[i] = { p: null, x: 0, z: 0, nx: 0, nz: 0, on: false });
      r.p = p;
      r.x = p.x;
      r.z = p.z;
    }
  }

  // Flytter alt til `alpha` (0 = forrige steg, 1 = nåværende). Må alltid følges av restore().
  apply(game, alpha) {
    const ok = game.seed === this.seed && alpha < 1;
    for (let i = 0; i < this.trucks.length; i++) {
      const m = this.trucks[i], { t, prev, now } = m;
      m.on = ok && !!t && game.trucks[i] === t && !far(prev[X], prev[Z], t.x, t.z);
      if (!m.on) continue;
      for (let k = 0; k < FIELDS.length; k++) {
        const b = now[k] = t[FIELDS[k]], a = prev[k];
        let d = b - a;
        if (k === THETA) d = angleDiff(b, a);
        else if (k === S && Math.abs(d) > game.track.length / 2) continue; // passerer startstreken
        else if (k === TRICK && d < 0) continue; // trikset er ferdig eller et nytt har begynt
        t[FIELDS[k]] = a + d * alpha;
      }
    }
    for (let i = 0; i < this.rocketCount; i++) {
      const r = this.rockets[i], { p } = r;
      r.on = ok && !far(r.x, r.z, p.x, p.z);
      if (!r.on) continue;
      r.nx = p.x;
      r.nz = p.z;
      p.x = r.x + (p.x - r.x) * alpha;
      p.z = r.z + (p.z - r.z) * alpha;
    }
  }

  // Setter den ekte tilstanden tilbake.
  restore() {
    for (const m of this.trucks) {
      if (!m.on) continue;
      m.on = false;
      for (let k = 0; k < FIELDS.length; k++) m.t[FIELDS[k]] = m.now[k];
    }
    for (let i = 0; i < this.rocketCount; i++) {
      const r = this.rockets[i];
      if (!r.on) continue;
      r.on = false;
      r.p.x = r.nx;
      r.p.z = r.nz;
    }
  }
}
