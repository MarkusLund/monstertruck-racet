import * as THREE from 'three';
import { terrainBiome } from '../sim/terrain.js';
import { buildFences } from './fencemesh.js';
import { buildScenery } from './scenery.js';
import { buildRoad } from './roadmesh.js';
import { buildRoadside } from './roadside.js';
import { visualForBiome } from './biome-visuals.js';
import { Sky } from './sky.js';
import { Props } from './propmesh.js';
import { Wrecks } from './wreckmesh.js';
import { ChaseCam } from './chasecam.js';
import { Showroom } from './showroom.js';
import { AdaptiveQuality, Savings } from './quality.js';
import { splitDepth } from './scenery-util.js';
import { Countdown3D } from './countdown.js';
import { Fx } from './fx.js';
import { Panes } from './panes.js';
import { rigKey, createTruckActor, disposeTruckActor, animateTruck } from './truckmesh.js';
import { modelOr } from '../sim/trucks.js';

const VIEWS = 5;
const INTRO = 1.4; // sekunder på slutten av nedtellingen der kameraet svinger inn bak trucken

// Grafikknivået. Standardverdiene er nettutgaven; appen overstyrer dem etter enheten (app/gfx.js). Bare tegningen ser dem.
const STANDARD = {
  maxDpr: 2, maxMp: Infinity, // tak på piksler per CSS-piksel og på hele lerretet (millioner)
  minStep: 0, // laveste trinn for dynamisk oppløsning (se quality.js)
  strict: false, // senk oppløsningen alt når noen få bilder blir borte, og husk den til neste gang (krever platform.gpuLate)
  antialias: true, preserve: true, // preserveDrawingBuffer
  shadowFew: 2048, shadowMany: 1024, // skyggekart ved 1–2 og 3–5 ruter (0 = av, bare skyggeflekken under trucken)
  halfFew: 58, halfMany: 48, // halve bredden på skyggefeltet
  shadowDrop: true, // lite skyggekart når oppløsningen er skrudd langt ned
  shadowsFirst: false, // alle skyggekart før rutene, så lerretet tegnes i én omgang
  range: 1, rangeMany: 0.72, // rekkevidde for dekor ved 1–2 og 3–5 ruter
  decor: 1, decorShadow: true, // andel dekor som beholdes, og om den kaster skygge
  // Det som er så langt unna alle kameraene at det bare er noen få piksler (m, ved 1–2 ruter; halvparten ved 3–5, der rutene er halvt så høye):
  terrainLod: Infinity, // biter av bakken lenger unna enn dette tegnes med halvt så tett nett
  smallRange: Infinity, // mynter, bokser og vrak lenger unna enn dette tegnes ikke
  terrainCells: 440, groundTaps: 7, anisotropy: Infinity, cloudLight: true,
  skyShare: 1, // bredde og høyde på de malte himlene (vulkan, høst, måne, by) i forhold til full størrelse
  particles: 1400, pointShare: 0, // største partikkel som andel av rutehøyden (0 = 900 px)
  raceFps: 0, raceFpsMany: 0, menuFps: 0, // bildetak (0 = ingen); brukes av main.js
  skyLight: false, // himmellyset regnes ut i stedet for å slås opp i miljøkartet for hver piksel (skylight.js)
  steadyMenu: false, // oppløsningen endres ikke i menyene; brukes av main.js
};
// Det som kan endres midt i et løp (varme og strømsparing). Resten gjelder til siden lastes på nytt.
const LIVE = ['maxDpr', 'maxMp', 'range', 'rangeMany', 'particles', 'pointShare', 'raceFps', 'raceFpsMany'];

// Skyggekartet dekker et kvadrat rundt og foran hver truck. Skyggene tones ut mot kanten, så grensen ikke synes.
const SAVED = 'monstertruck.sparing.v2'; // trinnene spillet sparer på: [1–2 ruter, flere], og det samme for oppløsningen når gfx.strict (se quality.js)
const savedLevels = () => { try { return JSON.parse(localStorage.getItem(SAVED)); } catch { return null; } };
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

// Alle teksturene et materiale bruker (også i egne shadere).
function eachTexture(material, fn) {
  for (const t of [...Object.values(material), ...Object.values(material.uniforms ?? {}).map((u) => u.value)]) if (t?.isTexture) fn(t);
}

// Frigjør alt en gruppe eier på skjermkortet: geometri, materialer, teksturer (også i egne shadere) og instansbuffere.
// keep: miljøkartet når det fortsatt er i bruk (Sky eier det).
function disposeTree(root, keep) {
  root.traverse((o) => {
    o.geometry?.dispose();
    if (o.isInstancedMesh || o.isBatchedMesh) o.dispose();
    for (const m of [].concat(o.material || [])) {
      eachTexture(m, (t) => { if (t !== keep) t.dispose(); });
      m.dispose();
    }
  });
}

const freeze = (root) => root.traverse((o) => { o.updateMatrix(); o.matrixAutoUpdate = false; });

export class Renderer {
  constructor(canvas, gfx = {}) {
    this.canvas = canvas;
    this.gfx = { ...STANDARD, ...gfx };
    const { antialias, preserve: preserveDrawingBuffer } = this.gfx;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias, preserveDrawingBuffer, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x10131a);
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.info.autoReset = false;
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false; // regnes én gang per bilde i draw(), ikke én gang per spillerskjerm
    this.sky = new Sky(this.renderer, this.scene, this.gfx.cloudLight);
    this.countdown = new Countdown3D();
    this.fx = new Fx(this.scene);
    this.props = new Props(this.scene);
    this.cameras = Array.from({ length: VIEWS }, () => new THREE.PerspectiveCamera(60, 1, 0.8, 9000));
    this.chase = this.cameras.map((c) => new ChaseCam(c));
    this.showroom = new Showroom();
    this.panes = Panes.for(this.renderer, this.scene); // bare på Apple TV
    this.camReady = false;
    this.trucks = [];
    this.world = null;
    this.size = { w: 1, h: 1 };
    const saved = savedLevels(), { minStep, strict } = this.gfx;
    this.adaptive = new AdaptiveQuality(minStep, strict, strict ? saved?.slice?.(2) : null);
    this.quality = this.adaptive.value;
    this.savings = new Savings(saved, () => this.saveLevels());
    this.bare = !this.savings.now.shadows; // skyggene er tatt bort for å spare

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
    this.empty = new THREE.Scene(); // tom hovedtegning, så three.js kan lage et skyggekart alene (se drawShadows)
    this.shadowMaps = []; // ett skyggekart og en matrise per rute når skyggene tegnes først
    this.shadowMatrices = Array.from({ length: VIEWS }, () => new THREE.Matrix4());
    // Farger, himmel, tåke og lys er biomets (banen er ikke kjent ennå, så start med fjord; buildWorld bytter ved ny bane).
    this.applyVisual(visualForBiome('fjord'));
    this.applyLive();
    // GPU-prosessen kan forsvinne (mest på iOS). three.js lager konteksten på nytt, men det som bare fantes på
    // skjermkortet (miljøkartet og skyggekartene) må lages igjen: hele verdenen bygges ved neste bilde.
    canvas.addEventListener('webglcontextrestored', () => { this.visual = this.trackRef = this.worldKey = this.detailKey = null; });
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
    // Samme frø gir samme bane: «prøv igjen», og løpet på banen som alt vises bak menyen, bruker verdenen som står der.
    const key = [seed, track.pads, track.jumps, track.surfaces, track.wrecks].map((x) => x?.length ?? x).join();
    if (this.worldKey === key) { this.scenery.restart(); this.wrecks.reset(track); return; }
    this.worldKey = key;
    this.gfx.building?.(); // Apple TV viser en lasteskjerm imens
    const old = this.world;
    const world = new THREE.Group();
    this.applyVisual(visualForBiome(terrainBiome(), seed));
    this.scenery = buildScenery(track, this.visual, this.sky.env, this.gfx);
    this.road = buildRoad(track, this.visual);
    this.wrecks = new Wrecks(track);
    // Autovern, skigard og kantstolper (ingen sammenhengende barriere: man kan kjøre ut i terrenget).
    const fixed = [this.road.group, buildFences(track), buildRoadside(track), this.wrecks.group];
    fixed.forEach(freeze);
    world.add(this.scenery.group, ...fixed);
    splitDepth(world);
    if (this.gfx.skyLight) this.sky.light.apply(world);
    world.traverse((o) => { for (const m of [].concat(o.material || [])) eachTexture(m, (t) => { t.anisotropy = Math.min(t.anisotropy, this.gfx.anisotropy); }); });
    this.scene.add(world);
    if (old) this.scene.remove(old);
    this.world = world;
    this.panes?.setWorld(world);
    // Alt kompileres nå (også det som er skjult), så ingenting hakker når det dukker opp midt i løpet.
    this.renderer.compile(this.scene, this.cameras[0]);
    if (old) disposeTree(old, this.sky.env);
  }

  // Banen har fått en annen liste med vrak (testene legger til og fjerner).
  swapWrecks(track) {
    this.world.remove(this.wrecks.group);
    disposeTree(this.wrecks.group, this.sky.env);
    this.worldKey = null; // vrakene er ikke lenger de som hører til frøet
    this.wrecks = new Wrecks(track);
    freeze(this.wrecks.group);
    splitDepth(this.wrecks.group);
    if (this.gfx.skyLight) this.sky.light.apply(this.wrecks.group);
    this.world.add(this.wrecks.group);
    this.panes?.setWorld(this.world);
  }

  // Truckene lages en gang og gjenbrukes mellom løp. Bare den som har byttet modell eller utseende bygges på nytt.
  // only: bare denne vises (utstillingen), så de andre som finnes får vente til de trengs.
  buildActors(game, only = null) {
    for (let i = 0; i < VIEWS; i++) {
      const old = this.trucks[i], t = game.trucks[i];
      if (old && (!t || (only !== null && i !== only))) continue;
      const model = modelOr(t?.model, i), look = t?.look;
      if (old?.key === rigKey(i, model, look)) continue;
      this.trucks[i] = createTruckActor(this.scene, i, model, look);
      this.fx.setLook(i, look);
      if (old) disposeTruckActor(old); // etter at den nye er laget, så de deler kompilerte shadere
    }
  }

  resize(cssW, cssH) {
    this.size = { w: cssW, h: cssH };
    this.applySize();
  }

  applySize() {
    const { maxDpr, maxMp } = this.gfx, { w, h } = this.size;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr, Math.sqrt((maxMp * 1e6) / (w * h))) * this.quality);
    this.renderer.setSize(w, h, false);
  }

  // Nytt nivå underveis (varme og strømsparing): bare det som kan endres i farta.
  setGfx(gfx) {
    for (const k of LIVE) this.gfx[k] = gfx[k] ?? STANDARD[k];
    this.applyLive();
    this.applySize();
  }

  applyLive() {
    this.fx.max = Math.round(this.gfx.particles * this.savings.now.smoke);
    this.fx.pointShare = this.gfx.pointShare;
  }

  // Kalles en gang per bilde i sanntid (se quality.js). target: ønsket bildetid i ms når det er satt et bildetak.
  // gpuLate: om skjermkortet henger etter, når plattformen vet det. busy, full, racing og many: se Savings i quality.js.
  adaptQuality(now, target, gpuLate, { busy = 0, full = target, racing = false, many = false } = {}) {
    this.adaptive.aim(target);
    const ft = now - (this.lastFrame ?? now), { adaptive } = this;
    this.lastFrame = now;
    const other = this.gfx.strict && adaptive.use(many);
    if (this.savings.frame({ ft, busy, target: target || 1000 / 60, full: full || 1000 / 60, racing, many, stuck: gpuLate !== false && adaptive.step === adaptive.steps.length - 1, wait: gpuLate !== undefined && adaptive.blamed })) this.applyLive();
    if (!racing) this.bare = !this.savings.now.shadows;
    const resting = this.gfx.strict && !racing;
    if (resting) adaptive.rest();
    if (!(!resting && adaptive.frame(ft, gpuLate)) && !other) return;
    this.quality = this.adaptive.value;
    if (this.gfx.strict) this.saveLevels();
    this.applySize();
  }

  saveLevels() {
    const levels = [...this.savings.levels, ...(this.gfx.strict ? this.adaptive.levels : [])];
    try { localStorage.setItem(SAVED, JSON.stringify(levels)); } catch { /* ingen lagring */ }
  }

  // Skyggekart etter hvor mange ruter som tegnes (skyggekartet tegnes én gang per rute) og hvor tungt det går.
  setDetail(views) {
    const many = views > 2, low = this.quality < 0.7, { gfx, sun } = this;
    this.range = (many ? gfx.rangeMany : gfx.range) * (low ? 0.7 : 1) * this.savings.now.far;
    const full = this.bare ? 0 : many ? gfx.shadowMany : gfx.shadowFew, size = low && gfx.shadowDrop ? Math.min(full, 1024) : full;
    const key = `${many} ${size}`;
    if (this.detailKey === key) return;
    this.detailKey = key;
    const { shadow } = sun, half = many ? gfx.halfMany : gfx.halfFew, c = shadow.camera, toggled = sun.castShadow !== size > 0;
    sun.castShadow = size > 0;
    this.shadowHalf = half;
    this.texel = (half * 2) / (size || 1024);
    if (size) shadow.mapSize.set(size, size);
    new Set([shadow.map, ...this.shadowMaps]).forEach((m) => m?.dispose());
    shadow.map = null;
    this.shadowMaps = [];
    shadow.normalBias = this.texel * 1.3;
    c.left = c.bottom = -half; c.right = c.top = half; c.near = 5; c.far = SHADOW_DIST * 2 + 40;
    c.updateProjectionMatrix();
    // Skygger av og på gir andre shadere; de lages nå og ikke midt i neste bilde.
    if (toggled && this.world) this.renderer.compile(this.scene, this.cameras[0]);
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

  // Alle rutenes skyggekart før noe tegnes på lerretet, så hovedpasset ikke brytes opp (dyrt på Apples flisbaserte
  // GPU-er). three.js tegner bare skygger som en del av render(): det kalles med en tom scene, og skyggetegningen får
  // den ekte scenen i stedet. Hovedtegningen etterpå bruker de ferdige kartene (verken tømming eller nye skygger).
  drawShadows(views, prepare) {
    const { renderer, sun } = this, map = renderer.shadowMap, render = map.render;
    renderer.autoClear = false;
    map.render = (_, __, camera) => render.call(map, [sun], this.scene, camera);
    const all = () => views.forEach((ti, k) => {
      const restore = prepare(ti, k);
      sun.shadow.map = this.shadowMaps[k] ?? null;
      renderer.render(this.empty, this.cameras[ti]);
      this.shadowMaps[k] = sun.shadow.map;
      this.shadowMatrices[k].copy(sun.shadow.matrix);
      restore();
    });
    if (this.panes) this.panes.withCasters(all); else all();
    map.render = render;
    map.autoUpdate = false;
  }

  // En rute i piksler (y fra bunnen, slik WebGL vil ha det), med en smal mørk strek mellom rutene.
  rect(r) {
    const { w, h } = this.size, right = r.x + r.w < 0.999 ? 2 : 0, bottom = r.y + r.h < 0.999 ? 2 : 0;
    const x = Math.round(r.x * w) + (r.x > 0 ? 2 : 0);
    const vw = Math.round((r.x + r.w) * w) - x - right;
    const vh = Math.round(r.h * h) - (r.y > 0 ? 2 : 0) - bottom;
    return { x, y: h - Math.round((r.y + r.h) * h) + bottom, w: Math.max(1, vw), h: Math.max(1, vh) };
  }

  // Ruta trucken skal stå i på menyskjermene: { x, y, w, h } som andeler av hele bildet (y ned), eller null for det vanlige kameraet.
  setShowroom(rect) { this.showroom.set(rect); }

  // views: hvilke trucker som får en egen skjerm (standard: alle). En fjernspiller viser bare sin egen.
  draw(game, dt, time, views = game.trucks.map((_, i) => i)) {
    const { renderer, scene, showroom } = this, wasShown = showroom.on;
    if (showroom.turn(game) && views.length > 1) views = views.slice(0, 1); // utstillingen er ett bilde
    const shown = views[0];
    this.buildActors(game, showroom.on ? shown : null);
    this.setDetail(views.length);
    this.buildWorld(game.track, game.seed);
    const pose = showroom.on ? showroom.place(game.track, game.trucks[shown], this.trucks[shown], this.sunDir, dt) : null;
    if (wasShown !== showroom.on) this.trucks[shown].fresh = true; // trucken er snudd på flekken, så fjæringen begynner på nytt
    const snap = !this.camReady;
    this.camReady = true;
    const rects = layoutViews(views.length).map((r) => this.rect(r));
    const aspect = rects[0].w / rects[0].h;
    const left = game.state === 'countdown' ? Math.min(1, Math.max(0, game.countdown - 0.3) / INTRO) : 0;
    const intro = left * left * (3 - 2 * left);

    this.trucks.forEach((m, i) => { m.root.visible = i < game.trucks.length; });
    game.trucks.forEach((t, i) => {
      const moved = animateTruck(this.trucks[i], pose && i === shown ? pose : t, i, game, { time, dt, snap });
      if (!this.savings.now.rig && !pose) this.trucks[i].axles.visible = this.trucks[i].shocks.visible = this.trucks[i].links.visible = false;
      this.chase[i].update(t, game.track, dt, { snap: snap || moved, aspect, small: views.length > 2, intro });
      this.fx.applyCamera(this.cameras[i], i, time);
    });
    if (pose) {
      showroom.update(this.cameras[shown], aspect, dt);
      if (showroom.landed) this.fx.landing(pose, pose.y, 0.4, shown); // støv fra hjulene (ristingen når ikke dette kameraet)
    }
    else if (wasShown) this.cameras.forEach((c) => c.clearViewOffset());
    this.fx.update(game, dt);
    this.scenery.update(dt);
    this.sky.update(dt);
    this.road.update(time);
    if (this.wrecks.list !== game.track.wrecks) this.swapWrecks(game.track);
    this.wrecks.update(game.wrecks, dt);
    const eyes = views.map((ti) => this.cameras[ti].position), reach = (views.length > 2 ? 0.5 : 1) * this.savings.now.far;
    this.props.update(game, time, eyes, this.gfx.smallRange * reach);
    if (this.gfx.smallRange < Infinity) this.wrecks.only(views.map((ti) => this.cameras[ti]), this.gfx.smallRange * reach);
    this.scenery.coarsen(eyes, this.gfx.terrainLod * reach);
    scene.updateMatrixWorld();

    const fit = (ti, k) => {
      const cam = this.cameras[ti];
      cam.aspect = rects[k].w / rects[k].h;
      cam.updateProjectionMatrix();
      return cam;
    };
    // En truck helt inntil kameraet ville dekket bildet for den som kjører foran den.
    const tooNear = (ti, i) => {
      if (i === ti) return false;
      if (pose) return true; // i utstillingen står trucken alene
      const { angle } = this.chase[ti], { position: p } = this.cameras[ti], fx = Math.cos(angle), fz = Math.sin(angle);
      const dx = game.trucks[i].x - p.x, dz = game.trucks[i].z - p.z, ahead = dx * fx + dz * fz;
      return ahead > -4 && ahead < NEAR_HIDE && Math.abs(dz * fx - dx * fz) < 4.5;
    };
    // Alt som er eget for rute k (kamera, skyggefelt og hva som vises). Gir en funksjon som viser det skjulte igjen.
    const prepare = (ti, k) => {
      const cam = fit(ti, k);
      if (pose) this.aimShadow(pose, showroom.angle + Math.PI);
      else this.aimShadow(game.trucks[ti], this.chase[ti].angle);
      this.scenery.view(cam.position, this.range);
      const hidden = this.trucks.filter((m, i) => m.root.visible && tooNear(ti, i));
      hidden.forEach((m) => { m.root.visible = false; });
      return () => hidden.forEach((m) => { m.root.visible = true; });
    };

    renderer.info.reset(); // statistikken dekker bare spillerskjermene, ikke nedtellingen
    const first = this.gfx.shadowsFirst && this.sun.castShadow;
    if (first) this.drawShadows(views, prepare);
    renderer.setScissorTest(false);
    renderer.setClearColor(0x10131a); // ledige ruter (3 spillere i 2×2, 5 i 3×2) skal være mørke
    renderer.clear();
    renderer.setScissorTest(true);
    const together = this.panes && !pose && (first || !this.sun.castShadow);
    if (together) this.scenery.cells.forEach((c) => { c.visible = true; }); // scenery.view kan ha skjult noen av dem
    if (together) {
      views.forEach(fit);
      if (first) this.sun.shadow.map = this.shadowMaps[0];
      this.panes.setRange(this.scenery.cells, this.range);
      this.panes.draw({ views, rects, cameras: this.cameras, trucks: this.trucks, sunDir: this.sunDir, hidden: (k, i) => tooNear(views[k], i), ...(first && { maps: this.shadowMaps, matrices: this.shadowMatrices }) });
    } else views.forEach((ti, k) => {
      const { x, y, w, h } = rects[k];
      renderer.setViewport(x, y, w, h);
      renderer.setScissor(x, y, w, h);
      const restore = prepare(ti, k);
      if (first) {
        this.sun.shadow.map = this.shadowMaps[k];
        this.sun.shadow.matrix.copy(this.shadowMatrices[k]);
      }
      renderer.render(scene, this.cameras[ti]);
      restore();
    });
    renderer.autoClear = renderer.shadowMap.autoUpdate = true;
    if (this.countdown.update(game)) this.countdown.render(renderer, this.size.w, this.size.h);
  }
}
