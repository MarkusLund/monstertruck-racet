import * as THREE from 'three';
import { terrainBiome } from './terrain.js';
import { buildFences } from './fencemesh.js';
import { buildScenery } from './scenery.js';
import { buildRoad } from './roadmesh.js';
import { buildRoadside } from './roadside.js';
import { visualForBiome } from './biome-visuals.js';
import { Sky } from './sky.js';
import { Props } from './propmesh.js';
import { Wrecks } from './wreckmesh.js';
import { ChaseCam } from './chasecam.js';
import { AdaptiveQuality } from './quality.js';
import { Countdown3D } from './countdown.js';
import { Fx } from './fx.js';
import { PLAYER_COLORS, createTruckActor, disposeTruckActor, animateTruck } from './truckmesh.js';
import { modelOr } from './trucks.js';

export { PLAYER_COLORS };

const VIEWS = 5;
const INTRO = 1.4; // sekunder på slutten av nedtellingen der kameraet svinger inn bak trucken

// Skyggekartet dekker et kvadrat rundt og foran hver truck. Skyggene tones ut mot kanten, så grensen ikke synes.
const SHADOW_DIST = 190;
const NEAR_HIDE = 7; // meter foran kameraet der andre trucker ikke tegnes (på den ruta)
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace(
  'return mix( 1.0, shadow, shadowIntensity );',
  'vec2 rim = abs( shadowCoord.xy * 2.0 - 1.0 ); shadow = mix( shadow, 1.0, smoothstep( 0.8, 1.0, max( rim.x, rim.y ) ) );\n\t\t\treturn mix( 1.0, shadow, shadowIntensity );',
);

// Plassering av spillerskjermene (brøkdeler av lerretet). 1 = full skjerm, 2 = side ved side, 3–4 = rutenett 2×2, 5 = 3×2 med den sjette ruta tom.
export function layoutViews(n) {
  if (n <= 1) return [{ x: 0, y: 0, w: 1, h: 1 }];
  if (n === 2) return [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 1 }];
  if (n >= 5) {
    const t = 1 / 3;
    return [0, 1, 2].map((c) => ({ x: c * t, y: 0, w: t, h: 0.5 })).concat([0, 1].map((c) => ({ x: c * t, y: 0.5, w: t, h: 0.5 })));
  }
  return [{ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0, w: 0.5, h: 0.5 }, { x: 0, y: 0.5, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }];
}

// Frigjør alt en gruppe eier på skjermkortet: geometri, materialer, teksturer (også i egne shadere) og instansbuffere.
// keep: miljøkartet når det fortsatt er i bruk (Sky eier det).
function disposeTree(root, keep) {
  const texture = (t) => { if (t?.isTexture && t !== keep) t.dispose(); };
  root.traverse((o) => {
    o.geometry?.dispose();
    if (o.isInstancedMesh || o.isBatchedMesh) o.dispose();
    for (const m of [].concat(o.material || [])) {
      Object.values(m).forEach(texture);
      for (const u of Object.values(m.uniforms ?? {})) texture(u.value);
      m.dispose();
    }
  });
}

const freeze = (root) => root.traverse((o) => { o.updateMatrix(); o.matrixAutoUpdate = false; });

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x10131a);
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.info.autoReset = false;
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false; // regnes én gang per bilde i draw(), ikke én gang per spillerskjerm
    this.sky = new Sky(this.renderer, this.scene);
    this.countdown = new Countdown3D();
    this.fx = new Fx(this.scene, PLAYER_COLORS);
    this.props = new Props(this.scene);
    this.cameras = Array.from({ length: VIEWS }, () => new THREE.PerspectiveCamera(60, 1, 0.8, 9000));
    this.chase = this.cameras.map((c) => new ChaseCam(c));
    this.camReady = false;
    this.trucks = [];
    this.world = null;
    this.size = { w: 1, h: 1 };
    this.adaptive = new AdaptiveQuality();
    this.quality = 1;

    // Himmellys + sol. Solas skyggekart flyttes til hver spiller før hver visning tegnes.
    this.hemi = new THREE.HemisphereLight();
    const sun = new THREE.DirectionalLight();
    sun.castShadow = true;
    sun.shadow.bias = -0.0005;
    this.scene.add(this.hemi, sun, sun.target);
    this.sun = sun;
    this.sunX = new THREE.Vector3(); // skyggekartets akser
    this.sunY = new THREE.Vector3();
    this.center = new THREE.Vector3();
    // Farger, himmel, tåke og lys er biomets (banen er ikke kjent ennå, så start med fjord; buildWorld bytter ved ny bane).
    this.applyVisual(visualForBiome('fjord'));
  }

  // Himmel, tåke, lys og eksponering fra biomets visual-fil.
  applyVisual(v) {
    if (this.visual === v) return;
    this.visual = v;
    const ambient = this.sky.set(v);
    this.props.setEnv(this.sky.env);
    this.renderer.toneMappingExposure = v.exposure;
    this.scene.fog = new THREE.Fog(v.fog.color, v.fog.near, v.fog.far);
    this.hemi.color.set(v.hemi.sky);
    this.hemi.groundColor.set(v.hemi.ground);
    this.hemi.intensity = v.hemi.intensity * ambient;
    this.sun.color.set(v.sunColor);
    this.sun.intensity = v.sunIntensity;
    this.sunDir = this.sky.uniforms.sun.value;
    this.sunX.set(0, 1, 0).cross(this.sunDir).normalize();
    this.sunY.crossVectors(this.sunDir, this.sunX);
  }

  // Bygger banen, bakken og dekorasjonen en gang. Den gamle verdenen frigjøres til slutt, så shaderne den deler med den nye blir værende.
  buildWorld(track, seed) {
    if (this.trackRef === track) return;
    this.trackRef = track;
    this.camReady = false;
    const old = this.world;
    const world = new THREE.Group();
    this.applyVisual(visualForBiome(terrainBiome(), seed));
    this.scenery = buildScenery(track, this.visual, this.sky.env);
    this.road = buildRoad(track, this.visual);
    this.wrecks = new Wrecks(track);
    // Autovern, skigard og kantstolper (ingen sammenhengende barriere: man kan kjøre ut i terrenget).
    const fixed = [this.road.group, buildFences(track), buildRoadside(track), this.wrecks.group];
    fixed.forEach(freeze);
    world.add(this.scenery.group, ...fixed);
    this.scene.add(world);
    if (old) this.scene.remove(old);
    this.world = world;
    // Alt kompileres nå (også det som er skjult), så ingenting hakker når det dukker opp midt i løpet.
    this.renderer.compile(this.scene, this.cameras[0]);
    if (old) disposeTree(old, this.sky.env);
  }

  // Banen har fått en annen liste med vrak (testene legger til og fjerner).
  swapWrecks(track) {
    this.world.remove(this.wrecks.group);
    disposeTree(this.wrecks.group, this.sky.env);
    this.wrecks = new Wrecks(track);
    freeze(this.wrecks.group);
    this.world.add(this.wrecks.group);
  }

  // Truckene lages en gang og gjenbrukes mellom løp. Bare den som har byttet modell bygges på nytt.
  buildActors(game) {
    PLAYER_COLORS.forEach((c, i) => {
      const old = this.trucks[i], t = game.trucks[i], model = t ? modelOr(t.model, i) : old?.model ?? i;
      if (old?.model === model) return;
      this.trucks[i] = createTruckActor(this.scene, c, i, model);
      if (old) disposeTruckActor(old); // etter at den nye er laget, så de deler kompilerte shadere
    });
  }

  resize(cssW, cssH) {
    this.size = { w: cssW, h: cssH };
    this.applySize();
  }

  applySize() {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * this.quality);
    this.renderer.setSize(this.size.w, this.size.h, false);
  }

  // Kalles en gang per bilde i sanntid (se quality.js).
  adaptQuality(now) {
    const ft = now - (this.lastFrame ?? now);
    this.lastFrame = now;
    if (!this.adaptive.frame(ft)) return;
    this.quality = this.adaptive.value;
    this.applySize();
  }

  // Skyggekart og rekkevidde etter hvor mange ruter som tegnes (skyggekartet tegnes én gang per rute) og hvor tungt det går.
  setDetail(views) {
    const many = views > 2, low = this.quality < 0.7, key = `${many}${low}`;
    if (this.detailKey === key) return;
    this.detailKey = key;
    this.range = (many ? 0.72 : 1) * (low ? 0.7 : 1);
    const { shadow } = this.sun, size = many || low ? 1024 : 2048, half = many ? 48 : 58, c = shadow.camera;
    this.shadowHalf = half;
    this.texel = (half * 2) / size;
    shadow.mapSize.set(size, size);
    shadow.map?.dispose();
    shadow.map = null;
    shadow.normalBias = this.texel * 1.3;
    c.left = c.bottom = -half; c.right = c.top = half; c.near = 5; c.far = SHADOW_DIST * 2 + 40;
    c.updateProjectionMatrix();
  }

  // Skyggekartet legges rundt et punkt litt foran trucken og låses til tekselrutenettet, så skyggekantene ikke kryper under kjøring.
  aimShadow(truck, angle) {
    const { center: c, sunX, sunY, sun, texel } = this, ahead = this.shadowHalf * 0.55;
    c.set(truck.x + Math.cos(angle) * ahead, truck.y, truck.z + Math.sin(angle) * ahead);
    c.addScaledVector(sunX, Math.round(c.dot(sunX) / texel) * texel - c.dot(sunX));
    c.addScaledVector(sunY, Math.round(c.dot(sunY) / texel) * texel - c.dot(sunY));
    sun.target.position.copy(c);
    sun.position.copy(c).addScaledVector(this.sunDir, SHADOW_DIST);
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
  }

  // En rute i piksler (y fra bunnen, slik WebGL vil ha det), med en smal mørk strek mellom rutene.
  rect(r) {
    const { w, h } = this.size, right = r.x + r.w < 0.999 ? 2 : 0, bottom = r.y + r.h < 0.999 ? 2 : 0;
    const x = Math.round(r.x * w) + (r.x > 0 ? 2 : 0);
    const vw = Math.round((r.x + r.w) * w) - x - right;
    const vh = Math.round(r.h * h) - (r.y > 0 ? 2 : 0) - bottom;
    return { x, y: h - Math.round((r.y + r.h) * h) + bottom, w: Math.max(1, vw), h: Math.max(1, vh) };
  }

  // views: hvilke trucker som får en egen skjerm (standard: alle). En fjernspiller viser bare sin egen.
  draw(game, dt, time, views = game.trucks.map((_, i) => i)) {
    this.buildActors(game);
    this.setDetail(views.length);
    this.buildWorld(game.track, game.seed);
    const { renderer, scene } = this;
    const snap = !this.camReady;
    this.camReady = true;
    const rects = layoutViews(views.length).map((r) => this.rect(r));
    const aspect = rects[0].w / rects[0].h;
    const left = game.state === 'countdown' ? Math.min(1, Math.max(0, game.countdown - 0.3) / INTRO) : 0;
    const intro = left * left * (3 - 2 * left);

    this.trucks.forEach((m, i) => { m.root.visible = i < game.trucks.length; });
    game.trucks.forEach((t, i) => {
      const moved = animateTruck(this.trucks[i], t, i, game, { time, dt, snap });
      this.chase[i].update(t, game.track, dt, { snap: snap || moved, aspect, small: views.length > 2, intro });
      this.fx.applyCamera(this.cameras[i], i, time);
    });
    this.fx.update(game, dt);
    this.scenery.update(dt);
    this.sky.update(dt);
    this.road.update(time);
    if (this.wrecks.list !== game.track.wrecks) this.swapWrecks(game.track);
    this.wrecks.update(game.wrecks, dt);
    this.props.update(game, time);
    scene.updateMatrixWorld();

    renderer.info.reset(); // statistikken dekker bare spillerskjermene, ikke nedtellingen
    renderer.setScissorTest(false);
    renderer.setClearColor(0x10131a); // ledige ruter (3 spillere i 2×2, 5 i 3×2) skal være mørke
    renderer.clear();
    renderer.setScissorTest(true);
    views.forEach((ti, k) => {
      const { x, y, w, h } = rects[k], cam = this.cameras[ti];
      renderer.setViewport(x, y, w, h);
      renderer.setScissor(x, y, w, h);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
      this.aimShadow(game.trucks[ti], this.chase[ti].angle);
      this.scenery.view(cam.position, this.range);
      // En truck helt inntil kameraet ville dekket bildet for den som kjører foran den.
      const { angle } = this.chase[ti], fx = Math.cos(angle), fz = Math.sin(angle);
      const hidden = this.trucks.filter((m, i) => {
        if (i === ti || !m.root.visible) return false;
        const dx = game.trucks[i].x - cam.position.x, dz = game.trucks[i].z - cam.position.z, ahead = dx * fx + dz * fz;
        return ahead > -4 && ahead < NEAR_HIDE && Math.abs(dz * fx - dx * fz) < 4.5;
      });
      hidden.forEach((m) => { m.root.visible = false; });
      renderer.render(scene, cam);
      hidden.forEach((m) => { m.root.visible = true; });
    });
    if (this.countdown.update(game)) this.countdown.render(renderer, this.size.w, this.size.h);
  }
}
