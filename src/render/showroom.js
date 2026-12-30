// Utstillingskameraet i menyene: trucken står alene på startstreken, skrått forfra, midt i den ruta menyen har satt av til den.
// Kameraet ser rett på trucken, og bildeutsnittet forskyves (setViewOffset), så den ikke blir skjev når ruta er langt ute på siden.
// Bare visning: trucken i spillet står der den står, og det vanlige kameraet følger den hele tiden (se render.js).
import { posAt } from '../sim/track.js';
import { groundHeight } from '../sim/terrain.js';
import { PIVOT } from './truckmesh.js';
import { WHEEL_X, WHEEL_Y, WHEEL_Z } from './truckparts.js';

const STAND = 4; // meter fra streken, på den siden der skyggen fra portalen ikke faller
const NOSE = 0.68; // vinkelen mellom fronten og kameraet
const SUN = 0.2; // sola står så mye nærmere fronten enn kameraet, så siden blir litt mørkere og formen synes
const STEER = -0.6; // forhjulene er svingt mot kameraet
const HEIGHT = 2.3, LOOK = 1.9; // kameraets høyde og punktet det ser på (over bakken)
const CLEAR = 1.3; // minste høyde over bakken
const DIST = [12.5, 19], TAN = 0.4; // avstanden velges så hele bildet får omtrent dette synsfeltet (tangens til halve høyden)
const FILL = 0.95; // så mye av ruta trucken fyller
const SWAY = 0.075, SWAY_TIME = 15; // sveipet: utslag og sekunder fram og tilbake
const GLIDE = 15; // hvor fort det glir til en ny rute eller truck (framme på under et halvt sekund)
const DROP = 1.5, FALL = 0.27; // en ny truck faller så langt (meter) på så mange sekunder, og fjærer når den lander
const SPIN = 1.9, SPIN_TIME = 0.5; // og snurrer inn: først ser man siden, så fronten
const LONGEST = 0.05; // tar det tid å bygge trucken, fortsetter fallet der det var
const SLICES = 12; // karosseriet måles i så mange skiver på langs

const D = 0, T = 1, OX = 2, OY = 3; // det som glir: avstand, synsfelt og forskyvning (andeler av bildet)

// Hjørnene i bokser rundt skiver av karosseriet og rundt hjulene, i truckens rom med bakken på 0.
function outline({ body, wheelMesh }) {
  const out = [], box = (x0, x1, y0, y1, z0, z1) => { for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) out.push(x, y, z); };
  const p = body.geometry.attributes.position;
  body.geometry.computeBoundingBox();
  const { min, max } = body.geometry.boundingBox, step = (max.x - min.x) / SLICES;
  const slices = Array.from({ length: SLICES }, () => [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity]);
  for (let i = 0; i < p.count; i++) {
    const s = slices[Math.min(SLICES - 1, Math.floor((p.getX(i) - min.x) / step))];
    [p.getX(i), p.getY(i) + PIVOT, p.getZ(i)].forEach((v, k) => { s[k * 2] = Math.min(s[k * 2], v); s[k * 2 + 1] = Math.max(s[k * 2 + 1], v); });
  }
  slices.filter((s) => s[0] <= s[1]).forEach((s) => box(...s));
  wheelMesh.geometry.computeBoundingBox();
  const w = wheelMesh.geometry.boundingBox;
  for (const x of [WHEEL_X, -WHEEL_X]) {
    box(x + w.min.x, x + w.max.x, WHEEL_Y + w.min.y, WHEEL_Y + w.max.y, WHEEL_Z + w.min.z, WHEEL_Z + w.max.z);
    box(x + w.min.x, x + w.max.x, WHEEL_Y + w.min.y, WHEEL_Y + w.max.y, -WHEEL_Z - w.max.z, -WHEEL_Z - w.min.z);
  }
  return Float32Array.from(out);
}

export class Showroom {
  constructor() {
    this.rect = null; // { x, y, w, h } som andeler av bildet, y ned
    this.on = false; // tegnes nå
    this.still = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.stand = { x: 0, y: 0, z: 0, theta: 0, s: 0, lat: 0, steerIn: STEER };
    this.pose = null; // trucken fra spillet, men stilt opp for utstillingen
    this.since = Infinity; // sekunder siden trucken ble byttet
    this.landed = false; // hjulene tok bakken i dette bildet
    this.angle = 0; // fra trucken mot kameraet
    this.time = 0;
    this.goal = new Float64Array(4);
    this.now = new Float64Array(4);
    this.vel = new Float64Array(4);
    this.eye = { x: 0, y: 0, z: 0 };
    this.box = new Float64Array(4);
  }

  set(rect) {
    if (!rect) { this.rect = null; return; }
    const r = this.rect ??= { x: 0, y: 0, w: 0, h: 0 };
    if (Math.max(Math.abs(r.x - rect.x), Math.abs(r.y - rect.y), Math.abs(r.w - rect.w), Math.abs(r.h - rect.h)) < 5e-4) return;
    Object.assign(r, rect);
    this.stale = true;
  }

  // Er utstillingen på i dette bildet? Første bilde hopper rett på plass.
  turn(game) {
    const was = this.on;
    this.on = !!this.rect && game.state === 'menu';
    this.jump = this.on && !was;
    return this.on;
  }

  // Stiller opp trucken og gir den slik den skal tegnes. Sola kommer skrått inn over kameraet på alle banene.
  // actor: trucken som vises (se truckmesh.js). Er den ny, faller den inn i bildet; blar man videre, begynner fallet på nytt.
  place(track, truck, actor, sunDir, dt) {
    if (this.track !== track) {
      this.track = track;
      const { tx, tz } = track.pts[0], ahead = tx * sunDir.x + tz * sunDir.z > 0; // står sola foran portalen?
      const s = ahead ? STAND : track.length - STAND, p = posAt(track, s);
      this.angle = Math.atan2(sunDir.z, sunDir.x) - SUN;
      Object.assign(this.stand, { x: p.x, y: groundHeight(p.x, p.z), z: p.z, theta: this.angle + NOSE, s });
      this.pose = null;
      this.jump = true;
    }
    if (!this.pose || this.truck !== truck) { this.truck = truck; this.pose = Object.assign(Object.create(truck), this.stand); }
    const { pose, stand } = this, was = this.since, swapped = this.actor !== actor;
    if (swapped) { this.actor = actor; this.hull = outline(actor); this.stale = true; }
    if (this.jump || this.still.matches) this.since = Infinity;
    else this.since = swapped ? 0 : was + Math.min(dt, LONGEST);
    const fall = Math.min(1, this.since / FALL), left = 1 - Math.min(1, this.since / SPIN_TIME);
    this.landed = was < FALL && fall === 1 && this.since < Infinity;
    pose.air = fall < 1;
    pose.y = stand.y + DROP * (1 - fall * fall);
    pose.vy = pose.air ? (-2 * DROP * fall) / FALL : 0;
    pose.theta = stand.theta + SPIN * left ** 3;
    return pose;
  }

  // Kameraet i avstand d og retning a fra trucken, aldri under bakken.
  aim(d, a) {
    const { stand: s, eye } = this;
    eye.x = s.x + Math.cos(a) * d;
    eye.z = s.z + Math.sin(a) * d;
    eye.y = Math.max(s.y + HEIGHT, groundHeight(eye.x, eye.z) + CLEAR);
  }

  // Utstrekningen av trucken sett fra avstand d, gjennom hele sveipet (tangens til vinklene fra midten av bildet).
  measure(d) {
    const { stand: s, eye, box, hull } = this, c = Math.cos(s.theta), n = Math.sin(s.theta);
    box[0] = box[2] = Infinity;
    box[1] = box[3] = -Infinity;
    for (let k = -1; k <= 1; k++) {
      this.aim(d, this.angle + k * SWAY);
      let fx = s.x - eye.x, fy = s.y + LOOK - eye.y, fz = s.z - eye.z;
      const flat = Math.hypot(fx, fz), l = Math.hypot(flat, fy), rx = -fz / flat, rz = fx / flat;
      fx /= l; fy /= l; fz /= l;
      const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;
      for (let i = 0; i < hull.length; i += 3) {
        const x = s.x + c * hull[i] - n * hull[i + 2] - eye.x, y = s.y + hull[i + 1] - eye.y, z = s.z + n * hull[i] + c * hull[i + 2] - eye.z;
        const depth = x * fx + y * fy + z * fz, u = (x * rx + z * rz) / depth, v = (x * ux + y * uy + z * uz) / depth;
        box[0] = Math.min(box[0], u); box[1] = Math.max(box[1], u);
        box[2] = Math.min(box[2], v); box[3] = Math.max(box[3], v);
      }
    }
  }

  // Synsfeltet som lar trucken fylle ruta uten å bli kuttet.
  tan(aspect) {
    const { rect: r, box } = this;
    return Math.max((box[1] - box[0]) / (r.w * aspect), (box[3] - box[2]) / r.h) / (2 * FILL);
  }

  fit(aspect) {
    const { rect: r, box, goal } = this;
    this.measure(DIST[0]);
    goal[D] = Math.min(DIST[1], Math.max(DIST[0], (DIST[0] * this.tan(aspect)) / TAN));
    this.measure(goal[D]);
    goal[T] = this.tan(aspect);
    goal[OX] = (box[0] + box[1]) / (4 * goal[T] * aspect) + 0.5 - r.x - r.w / 2;
    goal[OY] = -(box[2] + box[3]) / (4 * goal[T]) + 0.5 - r.y - r.h / 2;
  }

  // Stiller kameraet. aspect: sideforholdet til hele bildet.
  update(cam, aspect, dt) {
    const { goal, now, vel, stand: s, eye } = this, still = this.still.matches;
    if (this.aspect !== aspect) { this.aspect = aspect; this.jump = true; }
    if (this.stale || this.jump) this.fit(aspect);
    this.stale = false;
    const jump = this.jump || still, e = Math.exp(-GLIDE * dt);
    for (let k = 0; k < 4; k++) { // kritisk dempet fjær: mykt i gang og mykt framme, også når målet flytter seg underveis
      const d = now[k] - goal[k], h = (vel[k] + GLIDE * d) * dt;
      now[k] = jump ? goal[k] : goal[k] + (d + h) * e;
      vel[k] = jump ? 0 : (vel[k] - GLIDE * h) * e;
    }
    this.time = still ? 0 : (this.time + dt) % SWAY_TIME;
    this.aim(now[D], this.angle + SWAY * Math.sin((this.time / SWAY_TIME) * Math.PI * 2));
    cam.position.set(eye.x, eye.y, eye.z);
    cam.lookAt(s.x, s.y + LOOK, s.z);
    cam.fov = (Math.atan(now[T]) * 360) / Math.PI;
    cam.setViewOffset(1, 1, now[OX], now[OY], 1, 1);
  }
}
