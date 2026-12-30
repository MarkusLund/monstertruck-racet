import * as THREE from 'three';
import { MAX_SPEED, driftTier } from '../sim/truck.js';
import { deckAt } from '../sim/track.js';
import { groundHeight, groundSlope, clearance, terrainBiome } from '../sim/terrain.js';
import { MUD, ICE, GRAVEL, DIRT } from '../sim/surfaces.js';
import { FLAMES, colorOf, rgb } from '../sim/looks.js';
import { WRECK_COLORS } from './wreckmesh.js';
import { brightness } from './truckskins.js';
import { Skidmarks } from './skidmarks.js';
import { WHEEL_X, WHEEL_Z } from './truckgeo.js';

// Visuelle effekter ("game feel"): partikler, eksplosjoner, hjulspor, kamerarist og sakte-film.
// Alt her er ren visning og leser bare spilltilstanden, så den autoritative fysikken (verten) berøres ikke.
// Alle partikler ligger i én forhåndsallokert pool (én Points-tegning), og meshene til glimt og ringer gjenbrukes.

const MAX_PARTICLES = 1400;
const FLASHES = 4;
const DEBRIS = 48; // vrakdeler i poolen (én InstancedMesh, ingen allokering ved eksplosjon)
const TIRES = 12; // løse hjul i lufta samtidig
const PIECES = 12; // vrakdeler per sprengt truck
const RINGS = 5; // trykkbølger på bakken
const SLOW_SCALE = 0.3; // visuell tidsskala under sakte-film
const SLOW_TIME = 0.5; // sekunder (virkelig tid) med sakte-film etter rakettreff
const PARTY_TIME = 3; // sekunder med konfetti etter målgang
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);

// Partikkeltyper. PUFF: myk sky, GLOW: rund glød, STREAK: strek langs fartsretningen, CHIP: liten bit, FIRE: sky som
// kjølner fra gult til røyk, CONFETTI: flat bit som vender på seg.
const PUFF = 0, GLOW = 1, STREAK = 2, CHIP = 3, FIRE = 4, CONFETTI = 5;

const VERT = `
attribute vec4 dat; // størrelse (m), dekning, additivt lys 0..1, type + gjenstående levetid
attribute vec3 pcolor;
attribute vec3 pvel;
attribute float seed;
uniform float uHeight, uMax;
varying vec4 vDat;
varying vec3 vColor;
varying vec2 vDir;
varying vec2 vMisc; // strekk, frø
#include <fog_pars_vertex>
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  float kind = floor(dat.w + 0.001), life = fract(dat.w);
  float z = max(0.5, -mvPosition.z), size = dat.x;
  vMisc = vec2(1.0, seed);
  if (kind == ${STREAK.toFixed(1)}) {
    vec4 ahead = modelViewMatrix * vec4(position + pvel * 0.045, 1.0);
    vec2 d = ahead.xy * (z / max(0.5, -ahead.z)) - mvPosition.xy;
    float len = min(length(d), 6.0);
    vDir = len > 0.001 ? normalize(d) : vec2(1.0, 0.0);
    vMisc.x = (len + size) / max(size, 0.001);
    size += len;
  } else {
    float r = seed * 6.283 + (1.0 - life) * (seed - 0.5) * (kind > 2.5 && kind != ${FIRE.toFixed(1)} ? 26.0 : 1.6);
    vDir = vec2(cos(r), sin(r));
  }
  vDat = dat;
  vColor = pcolor;
  gl_PointSize = dat.y > 0.004 ? clamp(size * uHeight * projectionMatrix[1][1] * 0.5 / z, 1.5, uMax) : 0.0;
  gl_Position = projectionMatrix * mvPosition;
  if (kind < 1.5 || kind == ${FIRE.toFixed(1)}) {
    vDat.y *= smoothstep(1.5, 5.0, z); // ingen vegg av røyk rett i kameraet
    // Skyen dybdetestes som om den lå nærmere, så bakken og hjulene ikke skjærer den tvert av.
    vec4 near = projectionMatrix * vec4(mvPosition.xyz * (1.0 - min(size * 0.55 / z, 0.4)), 1.0);
    gl_Position.z = near.z * gl_Position.w / near.w;
  }
  #include <fog_vertex>
}`;
// Premultiplisert blanding (ONE, ONE_MINUS_SRC_ALPHA): add = 0 gir vanlig gjennomsiktighet (røyk, støv),
// add = 1 gir additivt lys (ild, gnister). Alt i samme tegning.
const FRAG = `
uniform sampler2D uMap; // fire skyer i et 2×2-rutenett
uniform float uLight;
varying vec4 vDat;
varying vec3 vColor;
varying vec2 vDir;
varying vec2 vMisc;
#include <fog_pars_fragment>
void main() {
  if (vDat.y <= 0.004) discard;
  vec2 pc = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y);
  vec2 q = vec2(dot(pc, vDir), dot(pc, vec2(-vDir.y, vDir.x)));
  float kind = floor(vDat.w + 0.001), life = fract(vDat.w), a, add = vDat.z;
  vec3 col = vColor;
  if (kind == ${PUFF.toFixed(1)} || kind == ${FIRE.toFixed(1)}) {
    if (max(abs(q.x), abs(q.y)) > 0.5) discard;
    float s = floor(vMisc.y * 3.99);
    a = texture2D(uMap, (q + 0.5 + vec2(mod(s, 2.0), floor(s * 0.5))) * 0.5).r;
    float light = 0.94 + 0.45 * pc.y; // lys ovenfra gir skyen volum
    if (kind == ${FIRE.toFixed(1)}) {
      float heat = clamp(life * 1.5 - 0.35 + (a - 0.5) * 0.5, 0.0, 1.0);
      col = mix(vec3(0.13, 0.11, 0.1), mix(vec3(1.0, 0.3, 0.05), vec3(1.0, 0.86, 0.45), smoothstep(0.45, 1.0, heat)), smoothstep(0.0, 0.45, heat));
      add *= heat;
    } else col *= light * uLight;
  } else if (kind == ${GLOW.toFixed(1)}) {
    float d = length(pc) * 2.0;
    a = max(0.0, 1.0 - d);
    a = a * a + 0.6 * smoothstep(0.4, 0.0, d);
  } else if (kind == ${STREAK.toFixed(1)}) {
    float along = max(abs(q.x) - (0.5 - 0.5 / vMisc.x), 0.0);
    float d = length(vec2(along, q.y)) * vMisc.x * 2.0;
    a = (1.0 - smoothstep(0.2, 1.0, d)) * smoothstep(-0.55, 0.4, q.x);
    col = mix(col, vec3(1.0), 0.5 * (1.0 - smoothstep(0.0, 0.5, d)) * add); // hvitglødende kjerne
  } else {
    float turn = kind == ${CONFETTI.toFixed(1)} ? abs(cos(life * 30.0 + vMisc.y * 6.0)) : 1.0;
    if (abs(q.x) > 0.34 || abs(q.y) > 0.26 * turn + 0.03) discard;
    a = 1.0;
    col *= kind == ${CONFETTI.toFixed(1)} ? 0.7 + 0.3 * turn : uLight * (0.8 + 0.4 * pc.y);
  }
  a = min(1.0, a) * vDat.y;
  #ifdef USE_FOG
    float haze = smoothstep(fogNear, fogFar, vFogDepth);
    col = mix(col, pow(fogColor, vec3(0.4545)), haze * (1.0 - add));
    a *= 1.0 - haze * add;
  #endif
  gl_FragColor = vec4(col * a, a * (1.0 - add));
}`;

// Løsmassene i hvert biom: støvfargen utenfor veien, mengden, bitene som slenges opp, og hvor lyst det er (mørke biomer
// får mørkere støv). vacuum: ingen luft, så støvet faller i buer i stedet for å sveve. glow: noen av bitene gløder.
const EARTH = {
  fjord: { dust: [0.5, 0.41, 0.28], amount: 1, chip: [0.24, 0.36, 0.13], light: 1 },
  orken: { dust: [0.93, 0.76, 0.52], amount: 1.5, chip: [0.66, 0.46, 0.27], light: 1 },
  sno: { dust: [0.94, 0.97, 1], amount: 1.7, chip: [0.93, 0.97, 1], light: 1 },
  strand: { dust: [0.92, 0.82, 0.6], amount: 1.4, chip: [0.8, 0.68, 0.45], light: 1 },
  vulkan: { dust: [0.33, 0.29, 0.28], amount: 1.3, chip: [1, 0.42, 0.1], light: 0.85, glow: true },
  host: { dust: [0.52, 0.38, 0.24], amount: 1, chip: [0.88, 0.42, 0.1], light: 1 },
  mane: { dust: [0.66, 0.66, 0.7], amount: 1.5, chip: [0.5, 0.5, 0.54], light: 0.95, vacuum: true },
  by: { dust: [0.5, 0.5, 0.56], amount: 0.7, chip: [0.32, 0.32, 0.38], light: 0.62 },
};
const SURFACE_DUST = {
  [MUD]: { dust: [0.3, 0.2, 0.12], amount: 0.7, chip: [0.24, 0.15, 0.08], wet: true },
  [ICE]: { dust: [0.88, 0.95, 1], amount: 0.7, chip: [0.8, 0.94, 1] },
  [GRAVEL]: { dust: [0.68, 0.58, 0.44], amount: 1.3, chip: [0.45, 0.4, 0.34] },
  [DIRT]: { dust: [0.52, 0.38, 0.24], amount: 1.2, chip: [0.34, 0.22, 0.12] },
};
// Sporene (lineære farger, styrke): gummi på asfalt, og avtrykk i det myke.
const RUBBER = [0.012, 0.012, 0.014];
const SURFACE_TRACK = { [MUD]: [[0.05, 0.028, 0.014], 0.75], [ICE]: [[0.55, 0.68, 0.8], 0.45], [GRAVEL]: [[0.13, 0.1, 0.065], 0.45], [DIRT]: [[0.07, 0.04, 0.02], 0.55] };
const EARTH_TRACK = {
  fjord: [[0.06, 0.045, 0.025], 0.4], orken: [[0.28, 0.17, 0.08], 0.5], sno: [[0.4, 0.5, 0.64], 0.6], strand: [[0.34, 0.25, 0.14], 0.5],
  vulkan: [[0.01, 0.009, 0.01], 0.5], host: [[0.07, 0.04, 0.02], 0.45], mane: [[0.05, 0.05, 0.055], 0.6], by: [[0.01, 0.01, 0.014], 0.4],
};

const SPARK = [1, 0.75, 0.3];
const SHIELD_SPARK = [0.45, 0.82, 1];
const SMOKE = [0.86, 0.86, 0.89];
const TIER = [[1, 0.86, 0.2], [1, 0.5, 0.1], [0.25, 0.65, 1]]; // drift-ladning: gul, oransje, blå
const GOLD = [1, 0.8, 0.25];
const scratch = [0, 0, 0]; // farge til én partikkel (spawn kopierer den)
const shade = (c, k) => { scratch[0] = c[0] * k; scratch[1] = c[1] * k; scratch[2] = c[2] * k; return scratch; };
const blend = (a, b, k) => { for (let i = 0; i < 3; i++) scratch[i] = a[i] + (b[i] - a[i]) * k; return scratch; };
const PARTY = [[1, 0.25, 0.3], [1, 0.8, 0.15], [0.25, 0.85, 0.4], [0.25, 0.6, 1], [0.85, 0.4, 1], [1, 1, 1]];
const ITEM_GLOW = { turbo: [1, 0.6, 0.15], shield: SHIELD_SPARK, rocket: [1, 0.35, 0.2], plane: [0.8, 0.95, 1], oil: [0.6, 0.45, 0.9], mine: [1, 0.3, 0.2], wheelloss: [1, 0.85, 0.3] };

// Fire ulike røykskyer (støy med myk kant) i én tekstur.
function smokeTexture() {
  const S = 128, data = new Uint8Array(S * 2 * S * 2);
  const grid = new Float32Array(64 * 64).map(() => Math.random());
  const noise = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
    const a = xi & 63, b = (xi + 1) & 63, r0 = (yi & 63) * 64, r1 = ((yi + 1) & 63) * 64;
    return (grid[r0 + a] * (1 - su) + grid[r0 + b] * su) * (1 - sv) + (grid[r1 + a] * (1 - su) + grid[r1 + b] * su) * sv;
  };
  for (let c = 0; c < 4; c++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S, o = c * 17.3;
    const n = noise(u * 4 + o, v * 4) * 0.5 + noise(u * 8 + o, v * 8 + 9) * 0.28 + noise(u * 17 + o, v * 17 + 5) * 0.22;
    const d = Math.hypot(u - 0.5, v - 0.5) * 2 + (n - 0.5) * 0.75; // ujevn kant
    const edge = clamp((1 - Math.hypot(u - 0.5, v - 0.5) * 2) * 5, 0, 1);
    const f = clamp((0.92 - d) / 0.8, 0, 1);
    data[(y + (c >> 1) * S) * S * 2 + x + (c & 1) * S] = 255 * f * f * (3 - 2 * f) * (0.55 + 0.45 * n) * edge;
  }
  const t = new THREE.DataTexture(data, S * 2, S * 2, THREE.RedFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// Flat ring eller myk lysball: additiv shader med farge og styrke.
const glowMaterial = (body) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  uniforms: { uColor: { value: new THREE.Color(1, 1, 1) }, uPower: { value: 0 } },
  vertexShader: `
    varying vec2 vUv;
    varying float vFace;
    void main() {
      vUv = uv * 2.0 - 1.0;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vFace = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform vec3 uColor;
    uniform float uPower;
    varying vec2 vUv;
    varying float vFace;
    void main() {
      ${body}
      gl_FragColor = vec4(uColor * a * uPower, a * uPower);
    }`,
});

export class Fx {
  constructor(scene) {
    this.colors = []; // fargen til hver truck (se setLook)
    this.playerRgb = []; // den samme som lys (0..1) til gnister og stjerner
    this.fire = []; // fargene på ilden fra eksosen, eller null for vanlig ild
    const n = MAX_PARTICLES;
    // Partikkeltilstand i typede arrayer (ingen allokering per partikkel).
    this.p = {
      pos: new Float32Array(n * 3), vel: new Float32Array(n * 3),
      life: new Float32Array(n), maxLife: new Float32Array(n),
      size: new Float32Array(n), grow: new Float32Array(n),
      grav: new Float32Array(n), drag: new Float32Array(n), a0: new Float32Array(n),
      col: new Float32Array(n * 3), add: new Float32Array(n), kind: new Uint8Array(n),
      floor: new Float32Array(n), fixed: new Uint8Array(n), // bakkehøyden under partikkelen (fast på bruer)
      dat: new Float32Array(n * 4),
    };
    this.next = 0;
    this.max = n; // hvor mange av plassene som brukes, og største partikkel (grafikknivået, se render.js)
    this.pointShare = 0;
    this.live = 0;
    this.frame = 0;
    this.deck = -Infinity; // høyden partikler som lages nå skal lande på (bruer), ellers bakken
    const geo = new THREE.BufferGeometry();
    const attr = (name, arr, size) => { const a = new THREE.BufferAttribute(arr, size).setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a; };
    this.attrs = [attr('position', this.p.pos, 3), attr('pcolor', this.p.col, 3), attr('pvel', this.p.vel, 3), attr('dat', this.p.dat, 4)];
    geo.setAttribute('seed', new THREE.BufferAttribute(new Float32Array(n).map(() => Math.random()), 1));
    geo.setDrawRange(0, 0);
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uHeight: { value: 900 }, uMax: { value: 900 }, uLight: { value: 1 } }]);
    uniforms.uMap = { value: smokeTexture() };
    this.points = new THREE.Points(geo, new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, fog: true, uniforms,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.points.frustumCulled = false;
    // Størrelsen er i meter, så den må regnes ut fra høyden på ruta som tegnes (delt skjerm).
    const view = new THREE.Vector4();
    this.points.onBeforeRender = (renderer, _s, _c, _g, mat) => {
      const { w: h } = renderer.getCurrentViewport(view);
      uniforms.uHeight.value = h;
      uniforms.uMax.value = this.pointShare ? this.pointShare * h : 900;
      mat.uniformsNeedUpdate = true;
    };
    scene.add(this.points);

    // Glimt og ringer. De står synlige (uten styrke) det første bildet, så shaderne kompileres med en gang.
    const flashGeo = new THREE.SphereGeometry(1, 18, 12);
    this.flashes = Array.from({ length: FLASHES }, () => {
      const mesh = new THREE.Mesh(flashGeo, glowMaterial('float a = vFace * vFace * vFace;'));
      scene.add(mesh);
      return { mesh, age: 1, scale: 1 };
    });
    this.nextFlash = 0;
    const ringGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.rings = Array.from({ length: RINGS }, () => {
      const mesh = new THREE.Mesh(ringGeo, glowMaterial('float d = length(vUv); float a = smoothstep(0.45, 0.93, d) * smoothstep(1.0, 0.95, d);'));
      mesh.rotation.order = 'ZYX';
      scene.add(mesh);
      return { mesh, age: 1, size: 18, time: 0.55, power: 0.6 };
    });
    this.nextRing = 0;

    // Vrakdeler: karosseribiter og hjul som spinner gjennom lufta, spretter på bakken og trekker røyk etter seg.
    // count holdes på antall aktive, men meshene er alltid synlige så shaderen kompileres ved oppstart (ikke midt i løpet).
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.3 });
    const make = (geo, count) => {
      const mesh = new THREE.InstancedMesh(geo, mat, count);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.setColorAt(0, new THREE.Color(1, 1, 1));
      scene.add(mesh);
      const bits = Array.from({ length: count }, () => ({
        life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0, sx: 1, sy: 1, sz: 1, smoke: 0, acc: 0,
      }));
      return { mesh, bits, next: 0 };
    };
    this.debris = make(new THREE.BoxGeometry(1, 1, 1), DEBRIS);
    this.tires = make(new THREE.CylinderGeometry(1, 1, 0.9, 14).rotateX(Math.PI / 2), TIRES);
    this._m4 = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._v = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._c = new THREE.Color();

    this.skids = new Skidmarks(scene);
    this.track = null;
    this.trauma = [0, 0, 0, 0, 0]; // 0..1 per spillerskjerm
    this.kick = [0, 0, 0, 0, 0]; // zoom-støt per spillerskjerm (synkende FOV; negativ = videre)
    this.slow = 0; // gjenstående sakte-film (virkelig tid)
    // Bevegelsen til hver truck, regnet ut fra tilstanden: fart framover, akselerasjon, skliing og forrige drift-trinn.
    this.motion = Array.from({ length: 5 }, () => ({ vf: 0, acc: 0, slip: 0, tier: 0, dust: 0, trail: 0, spark: 0, wind: 0 }));
    this.party = 0; // gjenstående tid med konfetti
    this.partyAt = 0;
    this.winner = 0;
    this.stats = { hits: 0, bumps: 0 }; // brukes av tester
  }

  // Farge og turboflamme til truck i (kalles når aktøren bygges).
  setLook(i, look) {
    const c = this.colors[i] = colorOf(look, i), glow = brightness(c.body) < 0.25 ? Number(`0x${c.ui.slice(1)}`) : c.body; // svart lys synes ikke
    this.playerRgb[i] = rgb(glow);
    this.fire[i] = look?.flame === 'regnbue' ? PARTY.slice(0, 5) : FLAMES.find((f) => f.id === look?.flame)?.colors.slice(1).map(rgb) ?? null;
  }

  // Visuell tidsskala (1 normalt, lavere under sakte-film).
  get timeScale() { return this.slow > 0 ? SLOW_SCALE : 1; }

  addTrauma(i, amount) {
    if (i === undefined || i < 0 || i >= this.trauma.length) return;
    this.trauma[i] = Math.min(1, this.trauma[i] + amount);
  }

  // size og grow: diameter i meter, og hvor mye den vokser gjennom levetiden.
  spawn(x, y, z, vx, vy, vz, life, size, grow, rgb, alpha, grav, drag, add = 0, kind = PUFF) {
    const p = this.p, i = this.next;
    this.next = (i + 1) % this.max;
    p.pos[i * 3] = x; p.pos[i * 3 + 1] = y; p.pos[i * 3 + 2] = z;
    p.vel[i * 3] = vx; p.vel[i * 3 + 1] = vy; p.vel[i * 3 + 2] = vz;
    p.life[i] = p.maxLife[i] = life;
    p.size[i] = size; p.grow[i] = grow; p.a0[i] = alpha; p.grav[i] = grav; p.drag[i] = drag;
    p.col[i * 3] = rgb[0]; p.col[i * 3 + 1] = rgb[1]; p.col[i * 3 + 2] = rgb[2];
    p.add[i] = add;
    p.kind[i] = kind;
    p.fixed[i] = this.deck > -Infinity ? 1 : 0;
    p.floor[i] = p.fixed[i] ? this.deck : groundHeight(x, z);
  }

  // Partikler som lages fra nå av hører til trucken t: står den på en bru, skal de lande på brodekket.
  standOn(t, track) {
    const deck = deckAt(track, t.s);
    this.deck = deck > 0.5 && t.y - groundHeight(t.x, t.z) > deck - 1 ? groundHeight(t.x, t.z) + deck : -Infinity;
  }

  // Gnister: streker som skyter utover og faller ned (gule, blå for skjold, eller i drift-fargen).
  sparks(x, y, z, count, speed, rgb = SPARK) {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2, up = rnd(0.2, 1);
      const s = rnd(0.4, 1) * speed;
      this.spawn(x, y, z, Math.cos(a) * s, up * s * 0.8, Math.sin(a) * s, rnd(0.25, 0.6), rnd(0.1, 0.18), 0, rgb, 1, -26, 0.4, 1, STREAK);
    }
  }

  dustPuff(x, y, z, count, rgb = [0.78, 0.7, 0.58], speed = 4) {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2, s = rnd(0.3, 1) * speed;
      this.spawn(x, y, z, Math.cos(a) * s, rnd(0.6, 2.4), Math.sin(a) * s, rnd(0.6, 1.1), rnd(0.7, 1.2), 2.4, rgb, 0.42, 0.4, 2.5);
    }
  }

  // Flat bit som spinner: jordklumper, gress, blader, glass.
  chips(x, y, z, count, rgb, speed, up, size = 0.22, add = 0) {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2, s = rnd(0.3, 1) * speed, d = rnd(0.8, 1.15);
      this.spawn(x, y, z, Math.cos(a) * s, rnd(0.5, 1) * up, Math.sin(a) * s, rnd(0.6, 1.1), size * rnd(0.6, 1.3), 0, shade(rgb, d), 1, -22, 0.3, add, add ? GLOW : CHIP);
    }
  }

  flash(x, y, z, scale, r = 1, g = 0.78, b = 0.4) {
    const f = this.flashes[this.nextFlash];
    this.nextFlash = (this.nextFlash + 1) % FLASHES;
    f.age = 0;
    f.scale = scale;
    f.mesh.position.set(x, y, z);
    f.mesh.material.uniforms.uColor.value.setRGB(r, g, b);
    f.mesh.visible = true;
  }

  // Lysende ring som vokser langs bakken.
  ring(x, y, z, size, time, rgb, power = 0.6) {
    const r = this.rings[this.nextRing];
    this.nextRing = (this.nextRing + 1) % RINGS;
    r.age = 0;
    r.size = size;
    r.time = time;
    r.power = power;
    const slope = groundSlope(x, z, 0);
    r.mesh.position.set(x, y + 0.3, z);
    r.mesh.rotation.set(-Math.atan(slope.side), 0, Math.atan(slope.forward));
    r.mesh.material.uniforms.uColor.value.setRGB(rgb[0], rgb[1], rgb[2]);
  }

  explosion(x, y, z, scale = 1) {
    this.flash(x, y, z, 5.5 * scale);
    for (let k = 0; k < Math.round(26 * scale); k++) {
      const a = Math.random() * Math.PI * 2, s = rnd(3, 13) * scale, up = rnd(0.1, 1);
      this.spawn(x, y, z, Math.cos(a) * s, up * s * 0.8, Math.sin(a) * s, rnd(0.5, 1.1), rnd(1.1, 2) * scale, 3.6 * scale, SPARK, 0.9, 1.5, 3, 0.75, FIRE);
    }
    for (let k = 0; k < Math.round(12 * scale); k++) {
      const a = Math.random() * Math.PI * 2, s = rnd(1, 5) * scale, g = rnd(0.2, 0.36);
      this.spawn(x, y + 0.5, z, Math.cos(a) * s, rnd(2.5, 6), Math.sin(a) * s, rnd(1.2, 2), rnd(1.4, 2.2) * scale, 3.5, [g, g, g * 1.04], 0.55, 1.2, 1.8);
    }
    this.sparks(x, y, z, Math.round(26 * scale), 22 * scale);
  }

  // Slenger ut vrakdeler. shape gir størrelsen (og hvor mye det ryker) for bit nummer k.
  scatter(pool, x, y, z, count, speed, up, colorAt, shape) {
    for (let k = 0; k < count; k++) {
      const i = pool.next, b = pool.bits[i], a = (k / count) * Math.PI * 2 + rnd(-0.3, 0.3), sp = rnd(0.5, 1) * speed;
      pool.next = (i + 1) % pool.bits.length;
      b.life = rnd(1.8, 2.6); b.x = x; b.y = y; b.z = z;
      b.vx = Math.cos(a) * sp; b.vy = rnd(0.55, 1) * up; b.vz = Math.sin(a) * sp;
      b.rx = rnd(0, 6); b.ry = rnd(0, 6); b.rz = rnd(0, 6);
      b.wx = rnd(-12, 12); b.wy = rnd(-8, 8); b.wz = rnd(-12, 12);
      b.smoke = 0; b.acc = 0;
      shape(b, k);
      pool.mesh.setColorAt(i, this._c.setHex(colorAt(k)));
    }
    pool.mesh.instanceColor.needsUpdate = true;
  }

  // En truck som sprenges: hvitglødende kjerne, ildkule og ildsøyle, trykkbølge, glør, svart røyksøyle og vrakdeler.
  truckExplosion(x, y, z, id) {
    this.explosion(x, y + 1.2, z, 1.4);
    this.flash(x, y + 1.5, z, 3, 1, 0.95, 0.8);
    for (let k = 0; k < 20; k++) { // ildsøyle som velter opp
      const a = Math.random() * Math.PI * 2, r = rnd(0, 1.4);
      this.spawn(x + Math.cos(a) * r, y + 1, z + Math.sin(a) * r, Math.cos(a) * 2, rnd(5, 12), Math.sin(a) * 2, rnd(0.7, 1.3), rnd(1.4, 2.2), 3.4, SPARK, 0.95, -2, 2, 0.7, FIRE);
    }
    for (let k = 0; k < 30; k++) { // glør som regner ned
      const a = Math.random() * Math.PI * 2, sp = rnd(5, 17);
      this.spawn(x, y + 1.5, z, Math.cos(a) * sp, rnd(8, 18), Math.sin(a) * sp, rnd(0.9, 1.7), rnd(0.12, 0.22), 0, [1, rnd(0.4, 0.75), 0.15], 1, -20, 0.6, 1, STREAK);
    }
    for (let k = 0; k < 14; k++) { // tykk, mørk røyksøyle som henger igjen
      const g = rnd(0.07, 0.16);
      this.spawn(x + rnd(-1, 1), y + 1.5 + k * 0.25, z + rnd(-1, 1), rnd(-1.2, 1.2), rnd(2.5, 5), rnd(-1.2, 1.2), rnd(1.7, 2.4), rnd(1.6, 2.4), 5, [g, g, g * 1.05], 0.62, 0.6, 0.9);
    }
    this.ring(x, y, z, 18, 0.55, [1, 0.8, 0.5], 0.8);
    const { body, dark } = this.colors[id] ?? colorOf(null, id);
    this.scatter(this.tires, x, y + 1.2, z, 4, 12, 15, () => 0x1b1b1f, (b) => { b.sx = b.sy = b.sz = 1.05; });
    this.scatter(this.debris, x, y + 1.2, z, PIECES - 2, 15, 19, (k) => (k % 3 ? body : dark), (b, k) => {
      b.sx = rnd(0.5, 1.6); b.sy = rnd(0.12, 0.4); b.sz = rnd(0.5, 1.3);
      b.smoke = k % 2 ? 1.1 : 0;
    });
  }

  // Et vrak som knuses: metallbiter i vrakets farge, glasskår, gnister og støv.
  crush(x, z, y, color, vx, vz) {
    this.scatter(this.debris, x, y + 1, z, 9, 11, 12, (k) => (k % 3 ? color : 0x3a3d44), (b, k) => {
      b.sx = rnd(0.3, 1.2); b.sy = rnd(0.06, 0.2); b.sz = rnd(0.25, 0.8);
      b.vx += vx * 0.85; b.vz += vz * 0.85;
      b.smoke = k === 0 ? 0.6 : 0;
    });
    this.chips(x + vx * 0.1, y + 1.2, z + vz * 0.1, 18, [0.75, 0.92, 1], 12, 9, 0.2);
    this.sparks(x + vx * 0.1, y + 0.9, z + vz * 0.1, 26, 18);
    this.dustPuff(x, y + 0.5, z, 10, [0.55, 0.53, 0.5], 6);
    this.ring(x, y, z, 7, 0.35, [1, 0.85, 0.55], 0.35);
  }

  updatePool(pool, dt) {
    const m4 = this._m4, q = this._q, e = this._e, v = this._v, s = this._s, { mesh, bits } = pool;
    let top = 0;
    for (let i = 0; i < bits.length; i++) {
      const b = bits[i];
      if (b.life <= 0) { if (i < mesh.count) mesh.setMatrixAt(i, m4.makeScale(0, 0, 0)); continue; }
      b.life -= dt;
      top = i + 1;
      b.vy -= 28 * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      b.rx += b.wx * dt; b.ry += b.wy * dt; b.rz += b.wz * dt;
      const floor = groundHeight(b.x, b.z) + b.sy * 0.5;
      if (b.y < floor) {
        b.y = floor;
        b.vy = Math.abs(b.vy) > 3 ? -b.vy * 0.4 : 0;
        b.vx *= 0.6; b.vz *= 0.6; b.wx *= 0.5; b.wy *= 0.5; b.wz *= 0.5;
      }
      // Røykspor bak noen av bitene det første sekundet.
      if (b.smoke > 0) {
        b.smoke -= dt;
        b.acc += dt;
        while (b.acc > 0.045) {
          b.acc -= 0.045;
          const g = rnd(0.15, 0.3);
          this.spawn(b.x, b.y, b.z, rnd(-0.5, 0.5), rnd(0.5, 1.5), rnd(-0.5, 0.5), rnd(0.6, 1), rnd(0.4, 0.7), 1.8, [g, g, g], 0.55, 0.4, 1.5);
        }
      }
      const shrink = clamp(b.life / 0.4, 0, 1);
      m4.compose(v.set(b.x, b.y, b.z), q.setFromEuler(e.set(b.rx, b.ry, b.rz)), s.set(b.sx * shrink, b.sy * shrink, b.sz * shrink));
      mesh.setMatrixAt(i, m4);
    }
    mesh.count = top;
    if (top) mesh.instanceMatrix.needsUpdate = true;
  }

  updateGlows(dt) {
    for (const r of this.rings) {
      if (r.age >= 1) { r.mesh.visible = this.frame < 2; continue; }
      r.age = Math.min(1, r.age + dt / r.time);
      const k = 1 - (1 - r.age) ** 3; // rask start, så bremser den
      r.mesh.scale.setScalar(1 + k * (r.size - 1));
      r.mesh.material.uniforms.uPower.value = (1 - r.age) * r.power;
      r.mesh.visible = r.age < 1;
    }
    for (const f of this.flashes) {
      if (f.age >= 1) { f.mesh.visible = this.frame < 2; continue; }
      f.age = Math.min(1, f.age + dt / 0.35);
      f.mesh.scale.setScalar(f.scale * (0.35 + f.age * 0.9));
      f.mesh.material.uniforms.uPower.value = (1 - f.age) ** 1.5 * 0.9;
      f.mesh.visible = f.age < 1;
    }
  }

  // Hjulløs truck som sklir på understellet (gnister og støv), og fly (røyk fra motoren og vindstriper bak vingene).
  updateTrail(t, m, dt) {
    const fx = Math.cos(t.theta), fz = Math.sin(t.theta);
    const sliding = t.noWheels > 0 && !t.air && t.speed > 3;
    if (!sliding && !(t.plane > 0)) { m.trail = 0; return; }
    m.trail += dt * (sliding ? 55 : 60);
    while (m.trail >= 1) {
      m.trail -= 1;
      if (sliding) {
        const bx = t.x - fx * rnd(0.5, 2.5) - fz * rnd(-0.9, 0.9), bz = t.z - fz * rnd(0.5, 2.5) + fx * rnd(-0.9, 0.9);
        this.spawn(bx, t.y + 0.25, bz, -fx * t.speed * 0.3 + rnd(-3, 3), rnd(2, 6), -fz * t.speed * 0.3 + rnd(-3, 3), rnd(0.25, 0.5), 0.14, 0, SPARK, 1, -26, 0.4, 1, STREAK);
        if (Math.random() < 0.3) this.spawn(bx, t.y + 0.3, bz, rnd(-1, 1), rnd(0.5, 1.5), rnd(-1, 1), rnd(0.5, 0.9), rnd(0.6, 1), 2.2, [0.6, 0.58, 0.55], 0.35, 0.4, 2.5);
      } else {
        // Røyk fra nesa og to striper fra vingespissene.
        const side = Math.random() < 0.5 ? -1 : 1;
        if (Math.random() < 0.4) this.spawn(t.x + fx * 3, t.y + 1, t.z + fz * 3, -fx * 3 + rnd(-1, 1), rnd(-0.3, 0.8), -fz * 3 + rnd(-1, 1), rnd(0.6, 1), rnd(0.5, 0.9), 2, [0.6, 0.6, 0.63], 0.35, 0, 1.5);
        this.spawn(t.x - fz * side * 6.2, t.y + 0.7, t.z + fx * side * 6.2, fx * 14, 0, fz * 14, rnd(0.4, 0.7), 0.16, 0.2, [0.95, 0.97, 1], 0.6, 0, 3, 0.3, STREAK);
      }
    }
  }

  // Underlaget under trucken: støv og biter fra feltet den kjører i, eller biomets bakke utenfor veien. null på asfalt.
  groundKind(t) { return SURFACE_DUST[t.surface] ?? (t.onRoad ? null : EARTH[terrainBiome()] ?? EARTH.fjord); }

  // Støv, røyk, gnister, spor og vindstriper fra én truck.
  updateTruck(t, i, dt, track) {
    const m = this.motion[i];
    const fx = Math.cos(t.theta), fz = Math.sin(t.theta);
    const vf = t.vx * fx + t.vz * fz, vs = -t.vx * fz + t.vz * fx, speed = Math.abs(vf);
    m.acc += (clamp((vf - m.vf) / dt, -70, 50) - m.acc) * Math.min(1, dt * 12);
    m.vf = vf;
    this.standOn(t, track);
    this.updateTrail(t, m, dt);
    const rolling = !(t.air || t.plane > 0 || t.noWheels > 0 || t.rescue > 0) && clearance(t) < 9;
    const spinning = t.stun > 0 || t.spin > 0;
    // Hvor mye dekkene sklir (0..1): sidelengs, ved hard brems, hjulspinn i starten, eller mens driften lades.
    const slide = clamp((Math.abs(vs) - 2.5) / 8, 0, 1), braking = m.acc < -26 && vf > 4 ? 0.7 : 0;
    const launch = m.acc > 13 && vf > 0.5 && vf < 13 ? 0.6 : 0;
    m.slip = rolling ? Math.max(slide, braking, launch, spinning && speed > 3 ? 0.9 : 0, t.drift > 0.1 ? 0.5 : 0) : 0;
    const kind = this.groundKind(t), biome = EARTH[terrainBiome()] ?? EARTH.fjord;
    this.updateSkids(t, i, m, rolling, fx, fz, vf, vs, slide, braking, launch, spinning);

    // Gnister i drift-fargen, og et blaff hver gang ladningen når neste trinn.
    const tier = rolling ? driftTier(t.drift) : 0;
    if (tier > m.tier) {
      for (const side of [1, -1]) this.sparks(t.x - fx * 1.9 - fz * side * WHEEL_Z, t.y + 0.4, t.z - fz * 1.9 + fx * side * WHEEL_Z, 10, 11, TIER[tier - 1]);
      this.ring(t.x - fx, t.y, t.z - fz, 5, 0.3, TIER[tier - 1], 0.5);
    }
    m.tier = tier;
    m.spark = tier ? m.spark + dt * (50 + tier * 18) : 0;
    while (m.spark >= 1) {
      m.spark -= 1;
      const side = Math.random() < 0.5 ? -1 : 1, rgb = TIER[tier - 1];
      const x = t.x - fx * 2.1 - fz * side * rnd(1.3, 2.1), z = t.z - fz * 2.1 + fx * side * rnd(1.3, 2.1);
      if (Math.random() < 0.2) this.spawn(x, t.y + 0.35, z, t.vx * 0.6, 0.5, t.vz * 0.6, 0.16, 1.3, 0.8, rgb, 0.5, 0, 0, 1, GLOW);
      else this.spawn(x, t.y + 0.2, z, t.vx * 0.35 - fx * 6 - fz * side * rnd(0, 6), rnd(2, 8), t.vz * 0.35 - fz * 6 + fx * side * rnd(0, 6), rnd(0.2, 0.45), rnd(0.12, 0.2), 0, rgb, 1, -24, 0.3, 1, STREAK);
    }

    // Vindstriper forbi trucken i turbo og svært høy fart, og ild fra eksosen.
    const rush = t.plane > 0 ? 0 : t.turbo > 0 ? 34 : speed > MAX_SPEED * 0.97 || t.draft > 0.5 ? 9 : 0;
    m.wind = rush ? m.wind + dt * rush : 0;
    while (m.wind >= 1) {
      m.wind -= 1;
      const ahead = rnd(4, 16), out = rnd(2.6, 7) * (Math.random() < 0.5 ? -1 : 1);
      this.spawn(t.x + fx * ahead - fz * out, t.y + rnd(0.6, 5), t.z + fz * ahead + fx * out, -fx * 46, 0, -fz * 46, rnd(0.22, 0.34), 0.07, 0, [0.8, 0.92, 1], t.turbo > 0 ? 0.42 : 0.22, 0, 0, 0.8, STREAK);
      if (t.turbo > 0 && rolling) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const own = this.fire[i], x = t.x - fx * 3.6 - fz * side * 0.68, z = t.z - fz * 3.6 + fx * side * 0.68;
        if (!own) this.spawn(x, t.y + 1.95, z, t.vx * 0.8, rnd(0, 1.5), t.vz * 0.8, rnd(0.16, 0.3), 0.45, 0.8, SPARK, 0.6, 1, 0, 1, FIRE);
        else for (let k = 0; k < 3; k++) { // fargede glør som blir hengende som en hale bak trucken, i regnbuen farge for farge
          this.spawn(x, t.y + 1.95, z, t.vx * rnd(0.3, 0.7) + rnd(-2, 2), rnd(0, 4), t.vz * rnd(0.3, 0.7) + rnd(-2, 2), rnd(0.35, 0.7), rnd(0.5, 0.9), -0.2, own[Math.floor(this.frame / 3 + k / 3) % own.length], 1, -3, 1, 0.5, GLOW);
        }
      }
    }

    // Støv og røyk ved hjulene.
    const frac = clamp((speed - 6) / (MAX_SPEED - 6), 0, 1);
    const rate = !rolling ? 0 : kind ? ((frac ? 12 : 0) + frac * 42 + m.slip * 34 * Math.min(1, speed / 6)) * kind.amount : frac * 8 + m.slip * 70;
    m.dust = rate > 0 ? m.dust + dt * rate : 0;
    while (m.dust >= 1) {
      m.dust -= 1;
      const side = Math.random() < 0.5 ? -1 : 1, end = kind && Math.random() < 0.3 ? 1 : -1;
      const bx = t.x + fx * (end * WHEEL_X - 0.8) - fz * side * (WHEEL_Z + rnd(-0.3, 0.3));
      const bz = t.z + fz * (end * WHEEL_X - 0.8) + fx * side * (WHEEL_Z + rnd(-0.3, 0.3));
      const by = this.deck > -Infinity ? this.deck : groundHeight(bx, bz), drag = t.vx * 0.4, dragZ = t.vz * 0.4;
      if (!kind) {
        const heavy = Math.random() < m.slip * 1.6;
        const c = tier && heavy ? TIER[tier - 1] : SMOKE, k = tier && heavy ? 0.28 : 0;
        this.spawn(bx, by + 0.35, bz, drag + rnd(-1, 1), rnd(0.4, 1.4), dragZ + rnd(-1, 1), heavy ? rnd(0.7, 1.3) : rnd(0.35, 0.6), heavy ? rnd(0.9, 1.4) : rnd(0.4, 0.7), heavy ? 3.6 : 1.4,
          blend(SMOKE, c, k), heavy ? 0.5 : 0.13, 0.4, 1.8);
        continue;
      }
      const d = rnd(0.88, 1.08), air = biome.vacuum;
      if (!kind.wet || Math.random() < 0.35) {
        this.spawn(bx, by + 0.3, bz, drag + rnd(-1.6, 1.6), air ? rnd(2, 5.5) : rnd(0.8, 2.6), dragZ + rnd(-1.6, 1.6), rnd(0.7, 1.3), rnd(1, 1.7), air ? 2 : 3.4,
          shade(kind.dust, d), air ? 0.36 : 0.52, air ? -7 : 0.3, air ? 0.1 : 1.6);
      }
      if (Math.random() < (kind.wet ? 1 : 0.45)) {
        const glow = kind.glow && Math.random() < 0.4, c = kind.glow && !glow ? kind.dust : kind.chip, up = rnd(3.5, 8.5);
        this.spawn(bx, by + 0.35, bz, -fx * speed * 0.12 + rnd(-2.6, 2.6), up, -fz * speed * 0.12 + rnd(-2.6, 2.6), rnd(0.5, 0.95), rnd(0.14, 0.34) * (kind.wet ? 1.3 : 1), 0,
          shade(c, d), 1, air ? -11 : -22, 0.1, glow ? 1 : 0, glow ? GLOW : CHIP);
      }
    }
    this.deck = -Infinity;
  }

  // Hjulspor: gummi på asfalten når dekkene sklir, og avtrykk hele tiden i gjørme, snø, sand og jord.
  updateSkids(t, i, m, rolling, fx, fz, vf, vs, slide, braking, launch, spinning) {
    const speed = Math.hypot(vf, vs), soft = SURFACE_TRACK[t.surface] ?? (t.onRoad ? null : EARTH_TRACK[terrainBiome()] ?? EARTH_TRACK.fjord);
    const dx = speed > 0.5 ? t.vx / speed : fx, dz = speed > 0.5 ? t.vz / speed : fz;
    for (let k = 0; k < 4; k++) {
      const f = k < 2 ? 1 : -1, side = k % 2 ? -1 : 1, w = i * 4 + k;
      // Bakhjulene sklir mest; forhjulene setter bare spor ved brems, spinn og kraftig sladd.
      const rub = Math.max(spinning ? 0.8 : 0, braking, f < 0 ? Math.max(slide, launch, t.drift > 0.1 ? 0.55 : 0) : slide * 0.8 - 0.25);
      const strength = soft ? soft[1] * (0.6 + 0.4 * slide) : rub * 0.75;
      if (!rolling || speed < 1 || strength < 0.08) { this.skids.lift(w); continue; }
      const x = t.x + fx * f * WHEEL_X - fz * side * WHEEL_Z, z = t.z + fz * f * WHEEL_X + fx * side * WHEEL_Z;
      const ground = this.deck > -Infinity ? this.deck : t.onRoad ? groundHeight(x, z) : groundHeight(x, z) + 0.06;
      if (Math.abs(ground - t.y) > 1.2) { this.skids.lift(w); continue; } // på en rampe eller over en kant
      this.skids.mark(w, x, ground + 0.105, z, dx, dz, 0.86, strength, soft ? soft[0] : RUBBER);
    }
  }

  // Konfetti og stjerner over vinneren.
  updateParty(game, dt) {
    if (this.party <= 0) return;
    this.party -= dt;
    this.partyAt -= dt;
    const t = game.trucks[this.winner];
    if (this.partyAt > 0 || !t) return;
    this.partyAt = 0.3;
    const a = Math.random() * Math.PI * 2, r = rnd(3, 9);
    this.confetti(t.x + t.vx * 0.5 + Math.cos(a) * r, t.y + rnd(5, 8), t.z + t.vz * 0.5 + Math.sin(a) * r, 34, 8);
  }

  // vx, vz: medfart, så konfettien følger trucken et stykke.
  confetti(x, y, z, count, speed, vx = 0, vz = 0) {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2, s = Math.sqrt(Math.random()) * speed;
      this.spawn(x, y, z, vx + Math.cos(a) * s, rnd(-1, 1) * speed * 0.8 + 3, vz + Math.sin(a) * s, rnd(1.6, 2.8), rnd(0.28, 0.46), 0, PARTY[k % PARTY.length], 1, -5, 1.6, 0, CONFETTI);
    }
    this.flash(x, y, z, 2.2, 1, 0.95, 0.8);
  }

  // Reagerer på et spill-event. `game` gir truckposisjoner. Kjøres likt hos vert og fjernspillere.
  // Høyder regnes fra truckens faktiske y (terreng + hopp).
  onEvent(e, game) {
    const t = game.trucks[e.truck];
    if (!t) return;
    this.standOn(t, game.track);
    this.react(e, game, t, t.y);
    this.deck = -Infinity;
  }

  react(e, game, t, y) {
    const { type } = e, fx = Math.cos(t.theta), fz = Math.sin(t.theta);
    if (type === 'hit') {
      this.stats.hits++;
      if (e.cause === 'rocket' && !e.shielded) {
        this.truckExplosion(t.x, y, t.z, e.truck);
        this.addTrauma(e.truck, 1);
        this.kick[e.truck] = 1;
        this.slow = SLOW_TIME;
      } else if (e.cause === 'mine' && !e.shielded) {
        this.explosion(t.x, y + 0.8, t.z, 0.7);
        this.ring(t.x, y, t.z, 9, 0.4, [1, 0.8, 0.5]);
        this.addTrauma(e.truck, 0.8);
      } else if (e.cause === 'rocket' || e.cause === 'mine') {
        this.explosion(t.x, y + 1.6, t.z, 0.5);
        this.sparks(t.x, y + 2, t.z, 22, 14, SHIELD_SPARK);
        this.addTrauma(e.truck, 0.5);
      } else if (e.cause === 'shield') {
        this.sparks(t.x, y + 1.8, t.z, 26, 14, SHIELD_SPARK);
        this.flash(t.x, y + 2, t.z, 5, 0.35, 0.75, 1);
        this.addTrauma(e.truck, 0.45);
      } else if (e.cause === 'wheelloss') {
        this.sparks(t.x, y + 1.2, t.z, 28, 14);
        this.dustPuff(t.x, y + 0.4, t.z, 12, [0.6, 0.6, 0.62]);
        this.addTrauma(e.truck, 0.5);
      } else {
        this.sparks(t.x, y + 1, t.z, 20, 12);
        this.dustPuff(t.x, y + 0.4, t.z, 10, SMOKE);
        this.addTrauma(e.truck, 0.55);
      }
    } else if (type === 'item') {
      const rgb = ITEM_GLOW[e.item] ?? GOLD;
      this.flash(t.x, y + 2, t.z, 3.2, rgb[0], rgb[1], rgb[2]);
      this.sparks(t.x, y + 2.2, t.z, 14, 10, rgb);
      if (e.item === 'plane') this.dustPuff(t.x, y + 0.8, t.z, 16, [0.9, 0.92, 0.96]);
    } else if (type === 'coin') {
      for (let k = 0; k < 7; k++) this.spawn(t.x + rnd(-1.4, 1.4), y + rnd(1.5, 3.5), t.z + rnd(-1.4, 1.4), t.vx * 0.7, rnd(2, 5), t.vz * 0.7, rnd(0.25, 0.5), rnd(0.35, 0.6), 0, GOLD, 0.9, -3, 0.5, 1, GLOW);
    } else if (type === 'bump') {
      this.stats.bumps++;
      const power = clamp(((e.power ?? 8) - 5) / 20, 0, 1);
      const o = game.trucks[e.other];
      const mx = o ? (t.x + o.x) / 2 : t.x + fx * 2.2;
      const mz = o ? (t.z + o.z) / 2 : t.z + fz * 2.2;
      const my = o ? (y + o.y) / 2 : y;
      this.sparks(mx, my + 1.2, mz, Math.round(8 + power * 28), 8 + power * 12);
      this.flash(mx, my + 1.4, mz, 1.2 + power * 2);
      this.addTrauma(e.truck, 0.12 + power * 0.45);
      if (o) this.addTrauma(e.other, 0.12 + power * 0.45);
    } else if (type === 'jump') {
      const kind = this.groundKind(t);
      this.dustPuff(t.x - fx, y + 0.2, t.z - fz, 8, kind ? kind.dust : SMOKE, 5);
      if (!this.ringBusy()) this.ring(t.x, y, t.z, 4.5, 0.28, [0.8, 0.88, 1], 0.16);
    } else if (type === 'land') {
      this.landing(t, y, clamp(((e.power ?? 9) - 4) / 18, 0, 1), e.truck);
    } else if (type === 'trick') {
      // Stjernedryss i spillerens farge rundt trucken i lufta.
      const rgb = this.playerRgb[e.truck] ?? GOLD;
      for (let k = 0; k < 18; k++) {
        const a = (k / 18) * Math.PI * 2;
        this.spawn(t.x - fz * Math.cos(a) * 2.8, y + 2 + Math.sin(a) * 2.8, t.z + fx * Math.cos(a) * 2.8, t.vx * 0.9 - fz * Math.cos(a) * 5, t.vy * 0.8 + Math.sin(a) * 5, t.vz * 0.9 + fx * Math.cos(a) * 5, rnd(0.35, 0.6), 0.65, -0.4, k % 2 ? rgb : GOLD, 1, 0, 1.5, 1, GLOW);
      }
    } else if (type === 'trickland') {
      const n = clamp(e.count ?? 1, 1, 4);
      this.ring(t.x, y, t.z, 8 + n * 2, 0.45, GOLD, 0.7);
      this.sparks(t.x, y + 0.6, t.z, 16 + n * 8, 15, GOLD);
      this.confetti(t.x + t.vx * 0.12, y + 3.4, t.z + t.vz * 0.12, 12 + n * 8, 7, t.vx * 1.2, t.vz * 1.2);
      this.kick[e.truck] = Math.min(this.kick[e.truck], -0.5);
    } else if (type === 'trickfail') {
      this.dustPuff(t.x, y + 0.5, t.z, 18, [0.42, 0.4, 0.38], 7);
      this.sparks(t.x, y + 0.8, t.z, 24, 13);
      this.addTrauma(e.truck, 0.5);
    } else if (type === 'crush') {
      const x = e.x ?? t.x, z = e.z ?? t.z, w = game.track.wrecks?.[e.k];
      this.crush(x, z, groundHeight(x, z), WRECK_COLORS[(w?.color ?? 0) % WRECK_COLORS.length], t.vx, t.vz);
      this.addTrauma(e.truck, 0.28);
    } else if (type === 'startboost' || type === 'boost') {
      const tier = type === 'boost' ? clamp(e.tier ?? 1, 1, 3) : e.perfect ? 5 : 3, rgb = type === 'boost' ? TIER[tier - 1] : e.perfect ? [1, 0.9, 0.45] : [1, 0.7, 0.2];
      this.ring(t.x - fx * 2, y, t.z - fz * 2, 5 + tier * 1.5, 0.35, rgb, 0.7);
      this.flash(t.x - fx * 3, y + 1.9, t.z - fz * 3, 1.6 + tier * 0.4, rgb[0], rgb[1], rgb[2]);
      for (let k = 0; k < 10 + tier * 6; k++) {
        const side = k % 2 ? 1 : -1;
        this.spawn(t.x - fx * 3.2 - fz * side * 0.7, y + 1.9, t.z - fz * 3.2 + fx * side * 0.7, t.vx * 0.8 - fx * rnd(4, 14) + rnd(-4, 4), rnd(-1, 6), t.vz * 0.8 - fz * rnd(4, 14) + rnd(-4, 4), rnd(0.25, 0.55), rnd(0.13, 0.22), 0, rgb, 1, -12, 0.8, 1, STREAK);
      }
      if (type === 'startboost') for (const side of [1, -1]) this.dustPuff(t.x - fx * 1.8 - fz * side * WHEEL_Z, y + 0.3, t.z - fz * 1.8 + fx * side * WHEEL_Z, 9, SMOKE, 5);
      this.kick[e.truck] = Math.min(this.kick[e.truck], -0.25 - tier * 0.12);
    } else if (type === 'lap') {
      this.confetti(t.x + fx * 4, y + 6, t.z + fz * 4, 26, 8, t.vx, t.vz);
    } else if (type === 'finish') {
      this.party = PARTY_TIME;
      this.partyAt = 0.3;
      this.winner = e.truck;
      for (const side of [1, -1]) this.confetti(t.x + fx * 8 - fz * side * 7, y + 6, t.z + fz * 8 + fx * side * 7, 60, 11);
    } else if (type === 'rescue') {
      if (e.why === 'water') this.splash(t.x, y, t.z);
      else this.dustPuff(t.x, y + 0.5, t.z, 14, this.groundKind(t)?.dust);
    }
  }

  ringBusy() { return this.rings[this.nextRing].age < 1; }

  // Støv ut fra alle fire hjulene, mer jo hardere landingen er (hard: 0..1).
  landing(t, y, hard, id) {
    const kind = this.groundKind(t), rgb = kind ? kind.dust : SMOKE, c = Math.cos(t.theta), s = Math.sin(t.theta);
    const n = Math.round(2 + hard * 5);
    for (let k = 0; k < 4; k++) {
      const f = (k < 2 ? 1 : -1) * WHEEL_X, side = (k % 2 ? -1 : 1) * WHEEL_Z;
      const x = t.x + c * f - s * side, z = t.z + s * f + c * side;
      for (let q = 0; q < n; q++) {
        const out = rnd(2, 5 + hard * 6), a = Math.atan2(z - t.z, x - t.x) + rnd(-0.8, 0.8);
        this.spawn(x, y + 0.25, z, t.vx * 0.3 + Math.cos(a) * out, rnd(0.4, 1.8 + hard), t.vz * 0.3 + Math.sin(a) * out, rnd(0.5, 0.9 + hard * 0.4), rnd(0.6, 1), 1.8 + hard * 2, rgb, 0.3 + hard * 0.15, 0.3, 2.4);
      }
      if (kind) this.chips(x, y + 0.3, z, Math.round(2 + hard * 5), kind.chip, 5, 4 + hard * 6);
    }
    if (hard > 0.45) this.ring(t.x, y, t.z, 5 + hard * 5, 0.32, [0.95, 0.9, 0.8], 0.3 * hard);
    this.addTrauma(id, 0.06 + hard * 0.3);
  }

  splash(x, y, z) {
    for (let k = 0; k < 40; k++) {
      const a = Math.random() * Math.PI * 2, s = rnd(1, 7);
      this.spawn(x, y + 0.3, z, Math.cos(a) * s, rnd(6, 15), Math.sin(a) * s, rnd(0.7, 1.2), rnd(0.4, 0.9), k % 3 ? 0.2 : 1.6, [0.82, 0.93, 1], k % 3 ? 0.7 : 0.4, -20, 0.4);
    }
    this.ring(x, y, z, 9, 0.7, [0.7, 0.88, 1], 0.5);
  }

  // Ny bane: spor, vrakdeler og partikler fra forrige bane hører ikke hjemme her.
  reset(track) {
    this.track = track;
    this.skids.clear();
    this.p.life.fill(0);
    for (const pool of [this.debris, this.tires]) for (const b of pool.bits) b.life = 0;
    for (const m of this.motion) m.vf = m.acc = m.slip = m.tier = m.dust = m.trail = m.spark = m.wind = 0;
    this.party = 0;
    this.points.material.uniforms.uLight.value = (EARTH[terrainBiome()] ?? EARTH.fjord).light;
  }

  update(game, dt) {
    if (this.track !== game.track) this.reset(game.track);
    const step = Math.min(dt, 0.1), sdt = step * this.timeScale;
    if (this.slow > 0) this.slow = Math.max(0, this.slow - dt);
    if (step > 0 && game.state !== 'menu') {
      const { trucks } = game;
      for (let i = 0; i < trucks.length; i++) this.updateTruck(trucks[i], i, step, game.track);
      this.updateParty(game, step);
    }
    this.skids.update(step);
    this.skids.flush();
    this.updateParticles(sdt);
    this.updatePool(this.debris, sdt);
    this.updatePool(this.tires, sdt);
    this.updateGlows(sdt);
    this.frame++;
    for (let i = 0; i < this.trauma.length; i++) {
      this.trauma[i] = Math.max(0, this.trauma[i] - sdt * 1.5);
      this.kick[i] *= Math.exp(-sdt * 5);
    }
  }

  updateParticles(dt) {
    const p = this.p, phase = this.frame & 7;
    let live = 0, top = 0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const o = i * 4;
      if (p.life[i] <= 0) { p.dat[o + 1] = 0; continue; }
      p.life[i] -= dt;
      if (p.life[i] <= 0) { p.dat[o + 1] = 0; continue; }
      live++;
      top = i + 1;
      const k = i * 3, drag = Math.exp(-p.drag[i] * dt);
      p.vel[k] *= drag; p.vel[k + 2] *= drag;
      p.vel[k + 1] = p.vel[k + 1] * drag + p.grav[i] * dt;
      p.pos[k] += p.vel[k] * dt; p.pos[k + 1] += p.vel[k + 1] * dt; p.pos[k + 2] += p.vel[k + 2] * dt;
      if (p.vel[k + 1] < 0) {
        // Partikler legger seg på terrenget. Bakkehøyden slås opp for hver åttende partikkel per bilde.
        if ((i & 7) === phase && !p.fixed[i]) p.floor[i] = groundHeight(p.pos[k], p.pos[k + 2]);
        if (p.pos[k + 1] < p.floor[i] + 0.05) { p.pos[k + 1] = p.floor[i] + 0.05; p.vel[k + 1] = 0; }
      }
      const f = p.life[i] / p.maxLife[i], soft = p.kind[i] === PUFF || p.kind[i] === FIRE;
      p.dat[o] = Math.max(0.01, p.size[i] + p.grow[i] * (1 - f * f));
      // Skyer toner inn og ut; gnister og biter forsvinner først på slutten.
      p.dat[o + 1] = p.a0[i] * (soft ? Math.min(1, (1 - f) * 9 + 0.15) * f * (2 - f) : Math.min(1, f * 3));
      p.dat[o + 2] = p.add[i];
      p.dat[o + 3] = p.kind[i] + f * 0.98;
    }
    this.live = live;
    this.points.geometry.setDrawRange(0, top);
    if (top) for (const a of this.attrs) a.needsUpdate = true;
  }

  // Rister og zoomer kameraet til én spillerskjerm (kalles etter at kameraet er plassert). Utslaget følger kvadratet av
  // støtet, så små dunk nesten ikke merkes og bare eksplosjoner rister ordentlig.
  applyCamera(cam, i, time) {
    const tr = this.trauma[i];
    if (tr > 0.001) {
      const a = tr * tr * 0.85; // meter
      cam.translateX((Math.sin(time * 47 + i) + Math.sin(time * 33 + 2 * i)) * 0.5 * a);
      cam.translateY((Math.sin(time * 53 + 3 * i) + Math.sin(time * 29)) * 0.5 * a);
      cam.rotateZ(Math.sin(time * 37 + i) * tr * tr * 0.035);
    }
    cam.fov -= this.kick[i] * 9;
  }
}
