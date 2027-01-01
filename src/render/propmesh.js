// Løse ting på banen: mynter, item-bokser, raketter, veisperrer, miner og oljeflekker. Alt av samme slag tegnes som én
// InstancedMesh (én tegning per spillerskjerm uansett antall), og ingenting allokeres per bilde.
import * as THREE from 'three';
import { groundHeight } from '../sim/terrain.js';
import { deckAt } from '../sim/track.js';
import { canvasTex, mergeGeometries, splitDepth } from './scenery-util.js';

const UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);

// Instanser som fylles på nytt hver gang: begin(), add(...), end().
class Pool {
  constructor(scene, geometry, material, capacity, { shadow = true } = {}) {
    this.scene = scene;
    this.make = (n) => {
      const im = new THREE.InstancedMesh(geometry, material, n);
      im.frustumCulled = false; // ligger spredt rundt hele banen
      im.castShadow = shadow;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.count = 0;
      im.visible = false;
      splitDepth(im);
      scene.add(im);
      return im;
    };
    this.mesh = this.make(capacity);
    this.n = 0;
  }

  begin() { this.n = 0; }

  add(m4) {
    if (this.n === this.mesh.instanceMatrix.count) { // fullt: dobbelt så stort buffer
      const old = this.mesh;
      this.mesh = this.make(this.n * 2);
      this.mesh.instanceMatrix.array.set(old.instanceMatrix.array);
      this.scene.remove(old);
      old.dispose();
    }
    this.mesh.setMatrixAt(this.n++, m4);
  }

  end() {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

function painted(geo, color) {
  const c = new THREE.Color(color), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}

// Mynt med opphøyd kant og en stjerne på hver side. Aksen er x, så den spinner pent rundt loddlinja.
function coinGeometry() {
  const profile = [[0.001, -0.07], [0.74, -0.07], [0.79, -0.15], [0.96, -0.15], [1.05, -0.09], [1.05, 0.09], [0.96, 0.15], [0.79, 0.15], [0.74, 0.07], [0.001, 0.07]];
  const body = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 20).toNonIndexed();
  body.computeVertexNormals();
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.24 : 0.56;
    if (i) star.lineTo(Math.cos(a) * r, Math.sin(a) * r); else star.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const relief = new THREE.ExtrudeGeometry(star, { depth: 0.26, bevelEnabled: false }).translate(0, 0, -0.13).rotateX(Math.PI / 2);
  const g = mergeGeometries([painted(body, 0xffffff), painted(relief, 0xffa53d)]);
  g.rotateZ(Math.PI / 2);
  return g;
}

// Item-boks: avrundet kube med «?» på alle sider.
function boxTexture() {
  return canvasTex(256, (g, s) => {
    const grad = g.createLinearGradient(0, 0, s, s);
    grad.addColorStop(0, '#ffe45e'); grad.addColorStop(0.5, '#ffb02e'); grad.addColorStop(1, '#ff6a1c');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(255,255,255,.95)';
    g.lineWidth = 16;
    g.strokeRect(14, 14, s - 28, s - 28);
    g.font = `900 ${s * 0.72}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(120,40,0,.55)';
    g.fillText('?', s / 2 + 6, s / 2 + 18);
    g.fillStyle = '#fff';
    g.fillText('?', s / 2, s / 2 + 11);
  });
}

function chamferBox(size, c) {
  const h = size / 2, g = new THREE.BoxGeometry(size, size, size, 3, 3, 3), p = g.attributes.position, uv = g.attributes.uv, v = new THREE.Vector3(), q = new THREE.Vector3();
  // De ytterste punktene i 3×3-rutene trekkes inn til en avrundet kant.
  const snap = (x) => (Math.abs(x) < h * 0.99 ? Math.sign(x) * (h - c) : x);
  for (let i = 0; i < p.count; i++) {
    v.set(snap(p.getX(i)), snap(p.getY(i)), snap(p.getZ(i)));
    q.copy(v).clampScalar(-(h - c), h - c);
    v.sub(q);
    if (v.lengthSq() > 0) v.setLength(c);
    v.add(q);
    p.setXYZ(i, v.x, v.y, v.z);
    for (const k of [0, 1]) { const u = uv.getComponent(i, k); if (u > 0.01 && u < 0.99) uv.setComponent(i, k, u < 0.5 ? c / size : 1 - c / size); }
  }
  g.computeVertexNormals();
  return g;
}

function rocketGeometry() {
  return mergeGeometries([
    painted(new THREE.CylinderGeometry(0.4, 0.4, 2.4, 12).rotateZ(Math.PI / 2), 0xf0f0f4),
    painted(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 12).rotateZ(Math.PI / 2).translate(0.7, 0, 0), 0xe8412c),
    painted(new THREE.ConeGeometry(0.4, 1.0, 12).rotateZ(-Math.PI / 2).translate(1.7, 0, 0), 0xe8412c),
    ...[0, 1, 2, 3].map((k) => painted(new THREE.BoxGeometry(0.8, 0.55, 0.07).translate(-1, 0.6, 0).rotateX((k * Math.PI) / 2 + Math.PI / 4), 0xa82513)),
  ]);
}

// Veisperre i enhetsbredde 2 (skaleres til veibredden): bom med røde og hvite felt på to bukker, og lys på toppen.
function barricadeGeometry() {
  const parts = [];
  for (const y of [1.6, 3]) for (let i = 0; i < 12; i++) parts.push(painted(new THREE.BoxGeometry(1.2, 1, 2 / 12).translate(0, y, -1 + (i + 0.5) / 6), i % 2 ? 0xf4f4f4 : 0xe8412c));
  for (const z of [-0.94, -0.32, 0.32, 0.94]) {
    parts.push(painted(new THREE.BoxGeometry(1.7, 3.7, 0.05).translate(0, 1.75, z), 0x3b414c));
    parts.push(painted(new THREE.BoxGeometry(0.5, 0.45, 0.035).translate(0, 3.8, z), 0xffb01a));
  }
  return mergeGeometries(parts);
}

// Legger en flat geometri (i XZ-planet) oppå terrenget rundt (x, z). Regnes bare om når posisjonen endres.
function drape(mesh, x, z, lift) {
  const { userData: u } = mesh;
  if (u.x === x && u.z === z) return;
  u.x = x; u.z = z;
  const pos = mesh.geometry.attributes.position;
  for (let k = 0; k < pos.count; k++) pos.setY(k, groundHeight(x + pos.getX(k), z + pos.getZ(k)) + lift);
  pos.needsUpdate = true;
  mesh.geometry.computeBoundingSphere();
  mesh.position.set(x, 0, z);
}

export class Props {
  constructor(scene) {
    this.scene = scene;
    const std = (o) => new THREE.MeshStandardMaterial(o);
    // Gull: metall som speiler himmelen, med litt egenlys så myntene lyser opp også i skyggen.
    this.coinMat = std({ color: 0xffbc24, vertexColors: true, emissive: 0xc06a00, emissiveIntensity: 0.34, roughness: 0.24, metalness: 0.92, envMapIntensity: 1.25 });
    this.coins = new Pool(scene, coinGeometry(), this.coinMat, 160);
    this.boxes = new Pool(scene, chamferBox(2.3, 0.22), std({ map: boxTexture(), emissive: 0xff8a20, emissiveIntensity: 0.28, roughness: 0.25, metalness: 0.1 }), 48);
    const vertex = std({ vertexColors: true, roughness: 0.45, metalness: 0.2 });
    this.rockets = new Pool(scene, rocketGeometry(), vertex, 8);
    const flame = new THREE.ConeGeometry(0.34, 2, 10).rotateZ(Math.PI / 2).translate(-2.1, 0, 0);
    this.flames = new Pool(scene, flame, new THREE.MeshBasicMaterial({ color: 0xffb13a }), 8, { shadow: false });
    this.barricades = new Pool(scene, barricadeGeometry(), vertex, 8);
    this.mines = new Pool(scene, mergeGeometries([
      painted(new THREE.CylinderGeometry(1.25, 1.7, 0.55, 18).translate(0, 0.3, 0), 0x343944),
      painted(new THREE.TorusGeometry(1.45, 0.12, 6, 20).rotateX(Math.PI / 2).translate(0, 0.35, 0), 0xf2b705),
    ]), vertex, 12);
    this.lamps = new Pool(scene, new THREE.SphereGeometry(0.5, 12, 8).translate(0, 0.75, 0), new THREE.MeshBasicMaterial({ color: 0xff2a1a }), 12, { shadow: false });
    this.oilMat = std({ color: 0x0b0b10, roughness: 0.04, metalness: 0.75, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, envMapIntensity: 1 });
    this.oils = [this.oil()]; // én ligger klar, så shaderen er kompilert før den trengs
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler();
    this.v = new THREE.Vector3();
    this.s = new THREE.Vector3();
  }

  // Miljøkartet brukes direkte på det blanke (sterkere enn i resten av scenen).
  setEnv(env) { this.coinMat.envMap = this.oilMat.envMap = env; }

  oil() {
    // Ring med indre radius 0 og flere ringer, så skiva kan bøyes etter bakken. Kanten er ujevn.
    const g = new THREE.RingGeometry(0, 4.2, 32, 4).rotateX(-Math.PI / 2), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const a = Math.atan2(p.getZ(k), p.getX(k)), w = 0.9 + 0.08 * Math.sin(a * 3 + 1) + 0.06 * Math.sin(a * 5) + 0.03 * Math.sin(a * 9 + 2);
      p.setX(k, p.getX(k) * w); p.setZ(k, p.getZ(k) * w);
    }
    const m = new THREE.Mesh(g, this.oilMat);
    m.visible = false;
    m.receiveShadow = true;
    m.renderOrder = 2;
    this.scene.add(m);
    return m;
  }

  put(pool, x, y, z, rotY, scale = ONE) {
    pool.add(this.m.compose(this.v.set(x, y, z), this.q.setFromAxisAngle(UP, rotY), scale));
  }

  // eyes: kameraene som tegner. Mynter og bokser lenger unna alle sammen enn `range` (m) hoppes over.
  update(game, time, eyes = [], range = Infinity) {
    const near = range === Infinity ? () => true : (o) => eyes.some((e) => (o.x - e.x) ** 2 + (o.z - e.z) ** 2 < range * range);
    const { coins, boxes, rockets, flames, barricades, mines, lamps } = this;
    if (this.coinsOf !== game.coins || this.coinY.length !== game.coins.length) { // ny bane eller nye mynter: høyden regnes én gang
      this.coinsOf = game.coins;
      this.coinY = Float32Array.from(game.coins, (c) => groundHeight(c.x, c.z) + deckAt(game.track, c.s) + 1.7);
    }
    coins.begin();
    for (let k = 0; k < game.coins.length; k++) {
      const c = game.coins[k];
      if (!c.taken && near(c)) this.put(coins, c.x, this.coinY[k] + Math.sin(time * 2.4 + k * 0.9) * 0.16, c.z, time * 2.8 + k * 0.55);
    }
    coins.end();

    boxes.begin();
    for (let k = 0; k < game.boxes.length; k++) {
      const b = game.boxes[k];
      if (b.cooldown > 0 || !near(b)) continue;
      this.m.compose(this.v.set(b.x, groundHeight(b.x, b.z) + 2.5 + Math.sin(time * 3 + k) * 0.3, b.z), this.q.setFromEuler(this.e.set(0.4, time * 1.8 + k, 0.3)), ONE);
      boxes.add(this.m);
    }
    boxes.end();

    rockets.begin(); flames.begin();
    for (const p of game.projectiles) {
      const y = groundHeight(p.x, p.z) + (p.deck || 0) + 2;
      this.put(rockets, p.x, y, p.z, -p.dir);
      this.put(flames, p.x, y, p.z, -p.dir, this.s.set(1 + 0.25 * Math.sin(time * 71), 1, 1));
    }
    rockets.end(); flames.end();

    barricades.begin();
    for (const b of game.barricades) {
      if (b.life < 3 && Math.floor(time * 8) % 2) continue; // blinker når den snart forsvinner
      this.put(barricades, b.x, groundHeight(b.x, b.z) - 0.2, b.z, -b.theta, this.s.set(1, 1, b.halfWidth));
    }
    barricades.end();

    mines.begin(); lamps.begin();
    game.mines.forEach((b, k) => {
      const y = groundHeight(b.x, b.z) + (b.deck || 0);
      this.put(mines, b.x, y, b.z, k);
      if (Math.floor(time * 4 + k) % 2 === 0) this.put(lamps, b.x, y, b.z, 0);
    });
    mines.end(); lamps.end();

    while (this.oils.length < game.oils.length) this.oils.push(this.oil());
    this.oils.forEach((m, k) => {
      const o = game.oils[k];
      m.visible = !!o;
      if (o) drape(m, o.x, o.z, 0.11 + (o.deck || 0));
    });
  }
}
