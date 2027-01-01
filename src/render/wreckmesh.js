// Bilvrakene på banen: to instansierte mesher (hele og flatklemte biler) med farge etter vrakets `color`. Når game.wrecks[k].crushed
// blir sann, flates vraket raskt ut og byttes til den klemte utgaven; blir den usann, dukker bilen opp igjen.
import * as THREE from 'three';
import { groundHeight, groundSlope } from '../sim/terrain.js';
import { deckAt } from '../sim/track.js';
import { mergeGeometries } from './scenery-util.js';

const SHADOW_NEAR = 100, BEHIND = 10; // m: så nær et kamera kan skyggen synes, og så langt bak det kan noe av vraket synes
export const WRECK_COLORS = [0xb8442f, 0x3d6d8f, 0x6f7f45, 0xc99a2e, 0x8b8f94, 0x6b3f5c];
const SQUASH_TIME = 0.16, POP_TIME = 0.35; // sekunder å bli flat og å dukke opp igjen

// Lakkerte deler er hvite (instansfargen ganges inn); resten har egen farge som er delt på en middels lakkfarge der det trengs.
function part(geo, [r, g, b], keep = 0) {
  const o = geo.index ? geo.toNonIndexed() : geo, n = o.attributes.position.count, c = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) c.set([r, g, b, keep], i * 4);
  o.setAttribute('paint', new THREE.BufferAttribute(c, 4)); // a = 1: ta fargen fra lakken
  o.deleteAttribute('uv');
  return o;
}

const dent = (x, y, z) => Math.sin(x * 3.1 + z * 1.7) * Math.cos(z * 2.9 - y * 2.3 + x);

function carGeometry(flat) {
  const white = [1, 1, 1], glass = [0.03, 0.05, 0.07], rubber = [0.02, 0.02, 0.022], rust = [0.16, 0.07, 0.03], chrome = [0.5, 0.52, 0.55];
  const box = (w, h, d, x, y, z, seg = 1) => new THREE.BoxGeometry(w, h, d, 4 * seg, 2 * seg, 3 * seg).translate(x, y, z);
  const parts = [
    part(box(4.3, 0.62, 1.85, 0, 0.72, 0, 2), white, 1), // karosseri
    part(box(1.25, 0.16, 1.7, 1.45, 1.06, 0), white, 1), // panser
    part(box(0.85, 0.14, 1.7, -1.7, 1.06, 0), white, 1), // bagasjelokk
    part(box(1.75, 0.1, 1.45, -0.3, 1.62, 0), white, 1), // tak
    part(box(0.18, 0.2, 1.9, 2.2, 0.55, 0), chrome), part(box(0.18, 0.2, 1.9, -2.2, 0.55, 0), chrome), // støtfangere
    part(box(3.9, 0.2, 1.7, 0, 0.36, 0), rust),
  ];
  // Kupé med skrå ruter (kjegle med fire sider som er kuttet av).
  const cabin = new THREE.CylinderGeometry(1.03, 1.42, 0.58, 4, 1, true).rotateY(Math.PI / 4).scale(1.22, 1, 0.92).translate(-0.3, 1.31, 0);
  parts.push(part(cabin, glass));
  for (const x of [1.35, -1.4]) for (const z of [0.86, -0.86]) parts.push(part(new THREE.CylinderGeometry(0.38, 0.38, 0.26, 10).rotateX(Math.PI / 2).translate(x, 0.38, z), rubber));
  for (const z of [0.62, -0.62]) {
    parts.push(part(box(0.06, 0.2, 0.36, 2.17, 0.82, z), [0.75, 0.72, 0.6]));
    parts.push(part(box(0.06, 0.18, 0.34, -2.17, 0.82, z), [0.4, 0.02, 0.02]));
  }
  const g = mergeGeometries(parts), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const b = dent(x, y, z);
    if (flat) {
      // Klemt flat: taket nede i setene, sidene bulet ut, og hjulsporene presset enda lenger ned.
      const track = Math.exp(-((Math.abs(z) - 0.55) ** 2) / 0.12);
      y = 0.05 + (y * 0.24 + Math.max(0, y - 1) * 0.1) * (1 - track * 0.45) + Math.abs(b) * 0.09;
      x *= 1.05; z *= 1.16 + b * 0.05;
    } else { x += b * 0.045; y += dent(z, x, y) * 0.05; z += dent(y, z, x) * 0.045; }
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

export class Wrecks {
  constructor(track) {
    this.group = new THREE.Group();
    this.list = track.wrecks;
    const n = this.list.length;
    this.state = this.list.map(() => ({ flat: false, t: 1 })); // t = 0..1 gjennom overgangen
    this.seen = null;
    if (!n) return;
    const mat = new THREE.MeshStandardMaterial({ metalness: 0.35, roughness: 0.42 });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 paint;\nvarying vec4 vPaint;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = paint;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vPaint;').replace('#include <color_fragment>', 'diffuseColor.rgb = mix(vPaint.rgb, vPaint.rgb * vColor.rgb, vPaint.a);');
    };
    this.meshes = [false, true].map((flat) => {
      const im = new THREE.InstancedMesh(carGeometry(flat), mat, n);
      im.castShadow = im.receiveShadow = true;
      im.name = flat ? 'vrak-flate' : 'vrak-hele';
      return im;
    });
    const q = new THREE.Quaternion(), e = new THREE.Euler();
    this.color = this.list.map((w, k) => new THREE.Color(WRECK_COLORS[w.color % WRECK_COLORS.length]).multiplyScalar(0.8 + ((k * 7) % 5) * 0.08));
    this.base = this.list.map((w, k) => {
      const sl = groundSlope(w.x, w.z, w.theta); // ligger i bakken, også når den heller
      q.setFromEuler(e.set(-Math.atan(sl.side), -w.theta, Math.atan(sl.forward), 'YXZ'));
      for (const im of this.meshes) im.setColorAt(k, this.color[k]);
      return { p: new THREE.Vector3(w.x, groundHeight(w.x, w.z) + deckAt(track, w.s) + 0.03, w.z), q: q.clone() };
    });
    this.spot = this.list.map(() => new THREE.Matrix4());
    this.s = new THREE.Vector3();
    this.m = new THREE.Matrix4();
    this.list.forEach((_, k) => this.place(k, true));
    // Nå er alle vrakene hele. De flate ligger på de samme stedene, men er skjult og kan ikke måles selv.
    const [whole, flat] = this.meshes;
    whole.computeBoundingSphere();
    flat.boundingSphere = whole.boundingSphere;
    this.group.add(...this.meshes);
  }

  // Et nytt løp på samme bane: vrakene ligger på de samme stedene, og alle er hele igjen.
  reset(track) {
    this.list = track.wrecks;
    this.state.forEach((s) => { s.flat = false; s.t = 1; });
    this.seen = null; // plasserer alle i neste update
  }

  place(k, shown) {
    const { flat, t } = this.state[k], b = this.base[k];
    const zero = this.m.makeScale(0, 0, 0);
    let sy = 1, sx = 1;
    if (flat && t < 1) sy = 1 - t * 0.72; // den hele bilen presses sammen før den byttes ut
    if (!flat && t < 1) { sy = sx = Math.max(0.01, t * (1 + 0.35 * Math.sin(t * Math.PI))); }
    const which = flat && t >= 1 ? 1 : 0;
    this.meshes[1 - which].setMatrixAt(k, zero);
    if (shown) this.meshes[which].setMatrixAt(k, this.spot[k].compose(b.p, b.q, this.s.set(sx, sy, sx)));
    else this.meshes[which].setMatrixAt(k, zero);
  }

  update(wrecks, dt) {
    if (!this.meshes) return;
    let dirty = this.seen !== wrecks.length; // fjernes vrakene (tester), skjules de
    this.seen = wrecks.length;
    if (dirty) this.list.forEach((_, k) => this.place(k, k < wrecks.length));
    for (let k = 0; k < wrecks.length && k < this.state.length; k++) {
      const st = this.state[k], flat = !!wrecks[k].crushed;
      if (flat !== st.flat) { st.flat = flat; st.t = 0; } else if (st.t >= 1) continue;
      st.t = Math.min(1, st.t + dt / (flat ? SQUASH_TIME : POP_TIME));
      this.place(k, true);
      dirty = true;
    }
    if (!dirty) return;
    this.order = null;
    for (const im of this.meshes) im.instanceMatrix.needsUpdate = true;
    // Utgaven ingen av vrakene viser nå er bare krympet til null, men ville likevel kostet alle trekantene sine.
    const flats = this.state.filter((s) => s.flat && s.t >= 1).length;
    this.meshes[0].visible = flats < this.state.length;
    this.meshes[1].visible = flats > 0;
  }

  // Tegner bare vrakene som kan ses fra et av kameraene, nærmest først, og bare de nærmeste i skyggekartene (brukes på Apple TV).
  // Kalles etter update. Da ligger vrak k ikke lenger på plass k i meshene.
  only(cameras, far) {
    if (!this.meshes || !this.seen) return;
    const at = new THREE.Vector3(), ahead = new THREE.Vector3(), eyes = cameras.map((c) => ({ p: c.position, d: c.getWorldDirection(new THREE.Vector3()) }));
    const close = [];
    for (let k = 0; k < Math.min(this.seen, this.list.length); k++) {
      let best = Infinity;
      for (const { p, d } of eyes) {
        const away = at.subVectors(this.base[k].p, p).length();
        if (away < SHADOW_NEAR || (away < far && ahead.copy(d).dot(at) > -BEHIND)) best = Math.min(best, away);
      }
      if (best < Infinity) close.push([best, k]);
    }
    close.sort((a, b) => a[0] - b[0]);
    const order = close.map(([, k]) => k).join(), fresh = order !== this.order, counts = [0, 0];
    this.near = [0, 0];
    this.order = order;
    for (const [away, k] of close) {
      const { flat, t } = this.state[k], which = flat && t >= 1 ? 1 : 0, im = this.meshes[which], i = counts[which]++;
      if (away < SHADOW_NEAR) this.near[which]++;
      if (!fresh) continue;
      im.setMatrixAt(i, this.spot[k]);
      im.setColorAt(i, this.color[k]);
    }
    this.meshes.forEach((im, which) => {
      im.count = counts[which];
      im.visible = im.count > 0;
      if (fresh) im.instanceMatrix.needsUpdate = im.instanceColor.needsUpdate = true;
      im.onBeforeShadow = () => { im.count = this.near[which]; };
      im.onAfterShadow = () => { im.count = counts[which]; };
    });
  }
}
