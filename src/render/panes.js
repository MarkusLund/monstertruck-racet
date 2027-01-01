// Alle rutene i delt skjerm i én omgang. Rutene viser de samme tingene fra hvert sitt kamera, og det meste three.js gjør for en rute
// (gå gjennom scenen, sortere, bytte materiale) blir likt i dem alle. Uten JIT på Apple TV er det to tredeler av tiden for et bilde
// med fire ruter. Derfor går three.js gjennom scenen én gang, med et kamera som ser alt, og motoren gjentar hver tegning i rutene den
// skal vises i med kameraet til ruta (`flush` i ios/TV/Motor/WebGL.mm). Nettleseren har ikke disse kallene: da tegnes én rute om gangen.
import * as THREE from 'three';
import { DETAIL_RANGE } from './scenery-util.js';

const ALL = ~0, HEAD = 6, PER = 39, BALL = 5; // tall per rute og per kule i det motoren får
const TRUCK = 12; // radius (m) rundt en truck med alt som hører til, også løse hjul

const drawn = (o) => o.isMesh || o.isPoints || o.isSprite || o.isLine;
// Ruta i piksler på lerretet, regnet som i three.js. Motoren får den rett fra oss, og når oppløsningen er senket er forholdet ikke 1.
export const inPixels = ({ x, y, w, h }, ratio) => [x, y, w, h].map((v) => Math.round(v * ratio));
const ball = new THREE.Sphere();
// Kula rundt det en ting viser, i verden. Det som aldri siles bort, får en uendelig kule.
function bounds(o) {
  if (!o.frustumCulled) return ball.set(ball.center.set(0, 0, 0), Infinity);
  if (o.isSprite) ball.set(ball.center.set(0, 0, 0), 0.71 + o.center.length());
  else {
    if (o.boundingSphere === null) o.computeBoundingSphere();
    if (!o.boundingSphere && !o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    ball.copy(o.boundingSphere ?? o.geometry.boundingSphere);
  }
  return ball.applyMatrix4(o.matrixWorld);
}

export class Panes {
  static for(renderer, scene) { return renderer.getContext().panes ? new Panes(renderer, scene) : null; }

  constructor(renderer, scene) {
    Object.assign(this, { renderer, scene, gl: renderer.getContext(), world: null, matrix: new Float32Array(16), lists: new Map(), order: [], culled: [] });
    // Ser alt og står i origo uten å være dreid, så modelViewMatrix er plassen i verden, og motoren regner den om for hver rute. Ingen
    // av de ekte kameraene står slik: three.js husker uniformene den sendte sist, og sender dem på nytt når en rute tegnes alene.
    const cam = this.camera = new THREE.PerspectiveCamera();
    cam.matrixWorldAutoUpdate = false;
    cam.projectionMatrix.makeScale(1e-9, 1e-9, 1e-9);
    const direct = renderer.renderBufferDirect;
    this.pass = (camera, s, geometry, material, o, group) => {
      const mask = o.panes ?? ALL;
      if (mask !== this.mask) this.gl.sees(this.mask = mask);
      direct(camera, s, geometry, material, o, group);
    };
    this.direct = direct;
  }

  // Det som hører til banen står stille, så matrisene og kulene regnes én gang. Det som er merket med userData.moves (med alt under)
  // følges i hvert bilde.
  setWorld(world) {
    const all = [], moving = [], roots = [];
    const visit = (o, moves) => {
      if (o.userData.moves) { roots.push(o); moves = true; }
      if (drawn(o)) { all.push(o); if (moves) moving.push(o); }
      for (const c of o.children) visit(c, moves);
    };
    delete world.updateMatrixWorld;
    world.updateMatrixWorld(true);
    visit(world, false);
    world.updateMatrixWorld = () => { for (const o of roots) o.updateMatrixWorld(); }; // ikke gjennom hele banen i hvert bilde
    this.casters = all.filter((o) => o.castShadow);
    this.things = all.sort((a, b) => a.material.id - b.material.id || !!a.isInstancedMesh - !!b.isInstancedMesh || a.id - b.id); // færrest mulig bytter av materiale
    this.world = world;
    this.balls = new Float32Array((all.length + 5) * BALL).fill(Infinity);
    this.masks = new Int32Array(all.length + 5);
    this.range = null; // rekkevidden ligger i kulene
    all.forEach((_, i) => this.place(i));
    this.moving = moving.map((o) => all.indexOf(o));
  }

  place(i) {
    const { center: c, radius } = bounds(this.things[i]), { balls } = this, at = i * BALL;
    balls[at] = c.x; balls[at + 1] = c.y; balls[at + 2] = c.z; balls[at + 3] = radius;
  }

  // Trær og steiner vises bare til en viss avstand, som i scenery.view.
  setRange(cells, range) {
    if (this.range === range && this.cells === cells) return;
    this.range = range;
    this.cells = cells;
    const near = new Set(cells);
    this.things.forEach((o, i) => { if (near.has(o)) this.balls[i * BALL + 4] = DETAIL_RANGE * range; });
  }

  // Bare det som kaster skygge, så three.js ikke går gjennom hele verdenen for hvert skyggekart. fn: tegner skyggekartene.
  withCasters(fn) {
    const { scene } = this, { children } = scene;
    scene.children = [...children.filter((o) => o !== this.world), ...this.casters];
    try { fn(); } finally { scene.children = children; }
  }

  put(o, mask) {
    o.panes = mask;
    if (o.frustumCulled) { o.frustumCulled = false; this.culled.push(o); } // silt av motoren
    let list = this.lists.get(o.renderOrder);
    if (!list) {
      this.lists.set(o.renderOrder, list = []);
      this.order = [...this.lists.keys()].sort((a, b) => a - b);
    }
    list.push(o);
  }

  // views: truckene som har en rute. hidden(rute, i): er truck i for nær kameraet i ruta til å vises?
  // maps og matrices: skyggekartet til hver rute, når skyggene er på.
  draw({ views, rects, cameras, trucks, sunDir, hidden, maps, matrices }) {
    const { renderer, scene, gl, things, balls, masks, lists } = this, { children } = scene, { sortObjects, autoClear } = renderer;
    const data = this.data?.length === HEAD + views.length * PER ? this.data : (this.data = new Float64Array(HEAD + views.length * PER));
    data.set([sunDir.x, sunDir.y, sunDir.z, 0, 1, 0]);
    views.forEach((ti, k) => {
      const at = HEAD + k * PER, cam = cameras[ti];
      cam.updateMatrixWorld();
      data.set(inPixels(rects[k], renderer.getPixelRatio()), at);
      data.set(cam.projectionMatrix.elements, at + 4);
      data.set(cam.matrixWorldInverse.elements, at + 20);
      data[at + 36] = cam.matrixWorld.elements[12]; data[at + 37] = cam.matrixWorld.elements[13]; data[at + 38] = cam.matrixWorld.elements[14];
    });
    for (const i of this.moving) this.place(i);
    trucks.forEach(({ root, shadow }, i) => {
      const at = (things.length + i) * BALL;
      balls[at] = root.position.x; balls[at + 1] = root.position.y; balls[at + 2] = root.position.z;
      balls[at + 3] = TRUCK + Math.abs(shadow.position.y); // skyggeflekken er på bakken når trucken er i lufta
      balls[at + 4] = Infinity;
    });
    const { x, y, w, h } = rects[0]; // størrelsen på partikler følger høyden på rutene, og den er lik i alle
    renderer.setViewport(x, y, w, h);
    renderer.setScissor(x, y, w, h);
    gl.panes(data);
    maps?.forEach((map, k) => gl.shade(k, renderer.properties.get(map.depthTexture).__webglTexture, this.matrix.set(matrices[k].elements) ?? this.matrix));
    gl.inside(balls, masks);

    // Rekkefølgen blant det gjennomsiktige er den samme i alle rutene: banen, truckene og så effektene.
    for (const list of lists.values()) list.length = 0;
    for (let i = 0; i < things.length; i++) if (masks[i] && things[i].visible) this.put(things[i], masks[i]);
    trucks.forEach(({ root }, i) => {
      let mask = root.visible ? masks[things.length + i] : 0;
      for (let k = 0; k < views.length; k++) if (mask >> k & 1 && hidden(k, i)) mask &= ~(1 << k);
      if (mask) root.traverseVisible((o) => { if (drawn(o)) this.put(o, mask); });
    });
    const roots = new Set(trucks.map((m) => m.root)), flat = [];
    for (const o of children) {
      if (o.isLight) flat.push(o);
      else if (o.visible && o !== this.world && !roots.has(o)) o.traverseVisible((c) => { if (drawn(c)) this.put(c, ALL); });
    }
    for (const at of this.order) for (const o of lists.get(at)) flat.push(o);

    this.mask = ALL;
    scene.children = flat;
    renderer.sortObjects = renderer.autoClear = false;
    renderer.renderBufferDirect = this.pass;
    try { renderer.render(scene, this.camera); } finally {
      scene.children = children;
      Object.assign(renderer, { sortObjects, autoClear });
      renderer.renderBufferDirect = this.direct;
      gl.panes(null);
      for (const o of this.culled) o.frustumCulled = true;
      this.culled.length = 0;
    }
  }
}
