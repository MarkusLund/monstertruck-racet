// Truckmodellen og alt som følger den: karosseri, hjul, fjæring, flammer, skjoldboble og fly. render.js lager én aktør per
// plass (createTruckActor: farge fra plassen eller utseendet, form fra modellen) og lar animateTruck stille den etter spilltilstanden hver
// frame. Geometrien bygges i truckgeo.js og lakken i truckpaint.js. Alt er visning: fjæring, krenging og triks regnes ut fra
// tilstanden og påvirker aldri simuleringen.
import * as THREE from 'three';
import { SPACING } from '../sim/track.js';
import { groundHeight, liftAt, terrainBiome } from '../sim/terrain.js';
import { RESCUE_TIME, RESCUE_SWAP } from '../sim/truck.js';
import {
  bodyGeometry, wheelGeometry, axleGeometry, shockGeometry, linkGeometry, planeGeometry, propGeometry, liveryTexture,
  WHEEL_X, WHEEL_Y, WHEEL_Z,
} from './truckgeo.js';
import { FLAMES, cleanLook, colorOf, rgb } from '../sim/looks.js';

export const PIVOT = 2; // høyden trucken roterer om i triks (og karosseriet om i fjæringen)
const WHEELS = [[1, 1], [1, -1], [-1, 1], [-1, -1]]; // foran/bak, høyre/venstre
const STEP = 1 / 120; // lengste steg i fjærmodellen
const HEAVE_W = 12, HEAVE_D = 0.4; // fjæringens egenfrekvens (rad/s) og demping
const LEAN_W = 9.5, LEAN_D = 0.42;
const COMPRESS = 0.5, EXTEND = 0.34; // hvor langt karosseriet kan gå ned og opp (m)
const DROOP = 0.3; // hvor langt hjulene henger ned i lufta (m)
const ENV_LIGHT = { mane: 0.45, by: 0.55, vulkan: 0.7 }; // styrken på speilingene i mørke biomer (1 ellers)
const ROUGH = [0.006, 0.05, 0.004, 0.035, 0.05]; // hvor humpete hvert underlag er (m)

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Omgivelsen som speiles i lakk og krom: himmel, lys horisont, mørk åskam og bakke.
function studioTexture() {
  const t = canvasTexture(256, 128, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    for (const [at, c] of [[0, '#4f86cf'], [0.3, '#9cc4ee'], [0.47, '#ffffff'], [0.5, '#5b6470'], [0.56, '#3f4238'], [1, '#1c1c1a']]) grad.addColorStop(at, c);
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    for (const [x, r] of [[70, 26], [190, 18]]) { // sola og et lysere felt på motsatt side
      const s = g.createRadialGradient(x, h * 0.24, 1, x, h * 0.24, r);
      s.addColorStop(0, '#fff'); s.addColorStop(0.35, 'rgba(255,250,235,.9)'); s.addColorStop(1, 'rgba(255,250,235,0)');
      g.fillStyle = s;
      g.fillRect(0, 0, w, h);
    }
  });
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

// Ett materiale per truck for alt som er av metall, gummi, glass og lakk. Ruhet, metall og glød ligger per hjørne («fin»).
export function truckMaterial(map, envMap) {
  const mat = new THREE.MeshStandardMaterial({ map, envMap, vertexColors: true });
  const brake = { value: 1 };
  mat.userData.brake = brake;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uBrake = brake;
    sh.vertexShader = `attribute vec3 fin;\nvarying vec3 vFin;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFin = fin;');
    sh.fragmentShader = `uniform float uBrake;\nvarying vec3 vFin;\n${sh.fragmentShader}`
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFin.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFin.y;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * (vFin.z < 0.0 ? -vFin.z * uBrake : vFin.z);');
  };
  mat.customProgramCacheKey = () => 'truck';
  return mat;
}

// Fargene i flammene fra eksosen og utover. De er skrevet rett til skjermen (ingen fargeomregning i shaderen).
const FIRE = [[0.75, 0.85, 1], [1, 0.62, 0.12], [1, 0.2, 0.04]];

// Turbo-flammer: to kjegler med flakkende ild, hvit innerst og oransje ytterst. Flammer fra utseendet (id i FLAMES) er større, og
// dekker litt av det bak, så fargen synes også mot lys vei og snø.
export function flameMesh(id = null) {
  const own = FLAMES.find((f) => f.id === id), fire = own?.colors.map(rgb) ?? FIRE, R = own ? 1.35 : 1, L = own ? 1.25 : 1;
  const cone = (z, r, len) => new THREE.CylinderGeometry(0.02, r, len, 12, 6, true).rotateZ(Math.PI / 2).translate(-3.3 - len / 2, 1.98 - PIVOT, z);
  const parts = [cone(0.68, 0.36 * R, 3.2 * L), cone(-0.68, 0.36 * R, 3.2 * L), cone(0.68, 0.19 * R, 1.8 * L), cone(-0.68, 0.19 * R, 1.8 * L)].map((g) => g.toNonIndexed());
  const geo = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const size = parts[0].attributes[name].itemSize;
    geo.setAttribute(name, new THREE.Float32BufferAttribute(parts.flatMap((g) => [...g.attributes[name].array]), size));
  }
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    ...(own ? { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } : { blending: THREE.AdditiveBlending }),
    uniforms: {
      uTime: { value: 0 }, uPower: { value: 0 }, uFire: { value: fire.map((c) => new THREE.Vector3(...c)) },
      uKind: { value: id === 'regnbue' ? 2 : own ? 1 : 0 }, // 0 = vanlig ild, 1 = egen farge, 2 = regnbue
    },
    vertexShader: `
      uniform float uTime, uPower;
      varying float vAlong, vEdge, vN;
      void main() {
        vAlong = uv.y;
        vec3 p = position;
        float w = sin(uTime * 41.0 + p.x * 5.0 + p.z * 9.0) + sin(uTime * 67.0 - p.x * 8.0);
        p.x += vAlong * ((1.0 - uPower) * 1.6 - 0.25 * w);
        p.y += vAlong * 0.09 * w;
        vN = w;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vEdge = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uTime, uPower, uKind;
      uniform vec3 uFire[3];
      varying float vAlong, vEdge, vN;
      void main() {
        float a = smoothstep(-0.05, 0.12, vAlong) * pow(1.0 - vAlong, 0.9) * (0.3 + 0.7 * vEdge) * uPower * (0.85 + 0.15 * vN);
        vec3 c = mix(uFire[0], uFire[1], smoothstep(0.0, 0.3, vAlong));
        c = mix(c, uFire[2], smoothstep(0.35, 0.95, vAlong));
        if (uKind > 1.5) c = clamp(abs(fract(vAlong * 1.1 - uTime * 1.6 + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
        gl_FragColor = uKind > 0.5 ? vec4(c * min(1.0, a * 1.8), a * 0.65) : vec4(c * a * 1.9, a);
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  return m;
}

// Skjoldboble: gjennomsiktig midt på, lysende kant og bølger som glir over den.
function bubbleMesh() {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPower: { value: 0 } },
    vertexShader: `
      varying vec3 vP;
      varying float vF;
      void main() {
        vP = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vF = 1.0 - abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uTime, uPower;
      varying vec3 vP;
      varying float vF;
      void main() {
        float line = max(max(abs(sin(vP.x * 2.6)), abs(sin(vP.x * 1.3 + vP.y * 2.25))), abs(sin(vP.x * 1.3 - vP.y * 2.25 + vP.z)));
        float cell = smoothstep(0.965, 1.0, line) * (0.35 + 0.65 * smoothstep(0.6, 1.0, sin(vP.y * 1.6 - uTime * 5.0)));
        float a = (0.07 + pow(vF, 2.6) * 0.95 + cell * 0.3) * uPower;
        gl_FragColor = vec4(mix(vec3(0.2, 0.62, 1.0), vec3(0.8, 0.97, 1.0), pow(vF, 4.0)) * a, a);
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(3.7, 28, 18), mat);
  m.position.y = 2;
  return m;
}

const shared = {}; // speilbilde og skyggeflekk er like for alle truckene

export function sharedAssets() {
  shared.env ??= studioTexture();
  shared.shadow ??= canvasTexture(64, 64, (g, w) => {
    const r = g.createRadialGradient(w / 2, w / 2, 2, w / 2, w / 2, w / 2);
    r.addColorStop(0, 'rgba(0,0,0,1)'); r.addColorStop(0.55, 'rgba(0,0,0,.75)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, w, w);
  });
  shared.link ??= linkGeometry();
  return shared;
}

function instanced(parent, geo, mat, count, radius, shadow) {
  const m = new THREE.InstancedMesh(geo, mat, count);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radius); // delene flytter seg, så kula settes romslig én gang
  m.castShadow = shadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

// Én del, tegnet som en instansiert mesh: hjulene og akslene har det samme materialet, og three.js leter opp shader-programmet på nytt
// hver gang et materiale bytter mellom de to slagene (flere ganger per truck i hvert bilde).
const single = (geo, mat) => new THREE.InstancedMesh(geo, mat, 1);

// Karosseri, hjul, aksler, dempere og stag i spin. Brukes av aktørene i spillet og av portrettene i menyen.
export function buildRig(spin, c, model, mat) {
  const chassis = new THREE.Group();
  chassis.rotation.order = 'ZYX';
  spin.add(chassis);
  const body = single(bodyGeometry(model, c).translate(0, -PIVOT, 0), mat);
  body.castShadow = true;
  body.receiveShadow = true;
  chassis.add(body);
  const wheelMesh = instanced(spin, wheelGeometry(model, c), mat, 4, 10, true);
  const axles = instanced(spin, axleGeometry(c), mat, 2, 4, false);
  const shocks = instanced(spin, shockGeometry(c), mat, 4, 4, false);
  const links = instanced(spin, sharedAssets().link, mat, 6, 4, false);
  // Hjulene er plassholdere (posisjon, rotasjon, synlighet) som skrives til wheelMesh.
  const wheels = WHEELS.map(([f, side]) => {
    const w = new THREE.Object3D();
    w.rotation.order = 'YXZ';
    w.userData.base = new THREE.Vector3(f * WHEEL_X, WHEEL_Y - PIVOT, side * WHEEL_Z);
    return w;
  });
  return { spin, chassis, body, wheels, wheelMesh, axles, shocks, links, off: new Float32Array(4) };
}

// Frigjør geometri og instansbuffere under root. Speilbilde, skyggeflekk og stag deles av alle truckene og skal bli værende.
export function disposeRig(root) {
  root.traverse((o) => {
    if (o.geometry && o.geometry !== shared.link) o.geometry.dispose();
    if (o.isInstancedMesh) o.dispose();
  });
}

export function disposeTruckActor(m) {
  m.root.removeFromParent();
  disposeRig(m.root);
  m.mat.map.dispose();
  for (const mat of [m.mat, m.shade, m.flames.material, m.bubble.material, m.shadow.material]) mat.dispose();
}

// Alt som bestemmer hvordan trucken på plass i ser ut. Er nøkkelen den samme, er bildet det samme.
export function rigKey(i, model, look) {
  const { skin, flame } = cleanLook(look);
  return [i, model, colorOf(look, i).id, skin, flame].join(' ');
}

// i = plassen (startnummeret, og fargen når utseendet ikke har noen), model = hvilken truck (se trucks.js), look = se looks.js.
export function createTruckActor(scene, i, model, look) {
  const { env, shadow: blob } = sharedAssets();
  const c = colorOf(look, i), { skin, flame } = cleanLook(look);
  const mat = truckMaterial(liveryTexture(model, c, i + 1, skin), env);
  // root: posisjon og retning → tilt: følger bakken → spin: triks → karosseri (fjærende), hjul og aksler.
  const root = new THREE.Group(), tilt = new THREE.Group(), spin = new THREE.Group();
  tilt.rotation.order = spin.rotation.order = 'ZYX';
  root.add(tilt);
  tilt.add(spin);
  const rig = buildRig(spin, c, model, mat);
  // Eget skyggemateriale: det felles i three.js husker lakkbildet til forrige truck og ville lastet det opp igjen etter et modellbytte.
  const shade = new THREE.MeshDepthMaterial();
  for (const mesh of [rig.body, rig.wheelMesh]) mesh.customDepthMaterial = shade;
  const flames = flameMesh(flame);
  rig.chassis.add(flames);
  const bubble = bubbleMesh();
  root.add(bubble);
  const plane = new THREE.Group();
  const hull = single(planeGeometry(c), mat), prop = single(propGeometry(c), mat);
  hull.castShadow = true;
  hull.customDepthMaterial = shade;
  prop.position.x = 4.15;
  plane.add(hull, prop);
  plane.visible = false;
  root.add(plane);
  // Myk skyggeflekk på bakken: forankrer trucken i skyggen, og viser hvor den lander i hopp og som fly.
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: blob, color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  );
  shadow.rotation.order = 'ZYX';
  root.add(shadow);
  scene.add(root);
  return {
    model, key: rigKey(i, model, look), root, tilt, ...rig, flames, bubble, plane, prop, shadow, mat, shade,
    lostFor: 0, warm: 2, // de første bildene tegnes flammer og boble usynlig, så shaderne er kompilert før de trengs
    contact: new Float32Array(4), pitch: 0, roll: 0,
    s: { heave: 0, vHeave: 0, lean: 0, vLean: 0, sway: 0, vSway: 0, squash: 0, vSquash: 0 }, // fjærtilstanden
    lastY: 0, vY: 0, lastVf: 0, acc: 0, lat: 0, lastTheta: 0, wasAir: false, flipX: 0, flipZ: 0, drop: 0, rise: 0, fresh: true,
  };
}

// Høyden på underlaget ved hvert hjul i forhold til trucken, og flaten hjulene står på (stigning, sidehelning, middelhøyde).
const ground = { pitch: 0, roll: 0, heave: 0, front: 0, right: 0, center: 0 };
function sampleGround(m, t, track) {
  const c = Math.cos(t.theta), s = Math.sin(t.theta);
  const { pts, count } = track, p = pts[((Math.round(t.s / SPACING) % count) + count) % count];
  const center = groundHeight(t.x, t.z) + liftAt(track, t.s, t.lat, t.x, t.z);
  const base = t.air ? center : t.y;
  const h = m.contact;
  for (let k = 0; k < 4; k++) {
    const lx = WHEELS[k][0] * WHEEL_X, lz = WHEELS[k][1] * WHEEL_Z;
    const ox = c * lx - s * lz, oz = s * lx + c * lz;
    const x = t.x + ox, z = t.z + oz;
    h[k] = clamp(groundHeight(x, z) + liftAt(track, t.s + ox * p.tx + oz * p.tz, t.lat + ox * p.nx + oz * p.nz, x, z) - base, -1.4, 1.4);
  }
  // Et hjul som er forbi kanten (rampe, stup) henger i fjæringen: det drar ikke nesa ned.
  for (let k = 0; k < 2; k++) {
    const o = 3 - k, a = h[k], b = h[o];
    h[k] = Math.max(a, -b - DROOP);
    h[o] = Math.max(b, -a - DROOP);
  }
  ground.front = (h[0] + h[1] - h[2] - h[3]) / 4;
  ground.right = (h[0] + h[2] - h[1] - h[3]) / 4;
  ground.heave = (h[0] + h[1] + h[2] + h[3]) / 4;
  ground.pitch = Math.atan(ground.front / WHEEL_X);
  ground.roll = -Math.atan(ground.right / WHEEL_Z);
  ground.center = center;
}

// Demper fjæra mot målet i små steg, så den er stabil også når bildet kommer sent.
function spring(s, x, v, goal, w, d, dt) {
  const n = Math.ceil(dt / STEP), h = dt / n;
  for (let k = 0; k < n; k++) {
    s[v] -= (w * w * (s[x] - goal) + 2 * d * w * s[v]) * h;
    s[x] += s[v] * h;
  }
}

function resetMotion(m, t) {
  const { s } = m;
  s.heave = s.vHeave = s.lean = s.vLean = s.sway = s.vSway = s.squash = s.vSquash = 0;
  m.pitch = ground.pitch;
  m.roll = ground.roll;
  m.off.fill(0);
  m.flipX = m.flipZ = m.acc = m.lat = m.vY = 0;
  m.lastY = t.y;
  m.lastVf = t.vx * Math.cos(t.theta) + t.vz * Math.sin(t.theta);
  m.lastTheta = t.theta;
  m.wasAir = t.air;
  m.fresh = false;
}

// Fjæring, krenging og triks. Karosseriet er en masse på fjærer: når hjulene stopper brått i en landing, fortsetter det ned.
function updateMotion(m, t, dt) {
  const { s } = m, clearance = t.y - ground.center;
  const vf = t.vx * Math.cos(t.theta) + t.vz * Math.sin(t.theta);
  const takeoff = t.air && !m.wasAir;
  m.rise = takeoff ? 0.12 : t.air ? Math.max(0, m.rise - dt) : 0; // like etter avsettet løftes karosseriet i stedet for å trykkes ned
  // Nesa følger bakken; i lufta følger den vertikalfarten og retter seg inn mot bakken før landing.
  let pitch = ground.pitch, roll = ground.roll;
  if (t.air) {
    const near = t.vy < 0 ? clamp(1 - clearance / (1 - t.vy * 0.25), 0, 1) : 0;
    const nose = clamp(t.vy * 0.03, -0.32, 0.36);
    pitch = nose + (ground.pitch - nose) * near;
    roll *= near;
  }
  const kGround = ease(t.air ? 6 : 24, dt), dPitch = (pitch - m.pitch) * kGround, dRoll = (roll - m.roll) * kGround;
  m.pitch += dPitch;
  m.roll += dRoll;

  // Vertikalfarten glattes litt, siden bildene og simuleringsstegene ikke alltid går i takt.
  const vY = m.vY + (clamp((t.y - m.lastY) / dt, -40, 40) - m.vY) * ease(45, dt);
  s.vHeave = clamp(s.vHeave - (vY - m.vY) * (m.rise > 0 ? -0.12 : 1), -9, 6);
  if (takeoff && t.vy > 5) s.vSquash += 1.6; // strekker seg i et hopp
  if (!t.air && m.wasAir) s.vSquash -= clamp(-m.vY * 0.16, 0, 2.6); // og klemmes sammen når den lander
  m.vY = vY;
  m.lastY = t.y;
  spring(s, 'heave', 'vHeave', 0, HEAVE_W, HEAVE_D, dt);
  if (s.heave < -COMPRESS) { s.heave = -COMPRESS; s.vHeave = Math.max(s.vHeave, 1); } // gjennomslag
  if (s.heave > EXTEND) { s.heave = EXTEND; s.vHeave = Math.min(s.vHeave, 0); }
  spring(s, 'squash', 'vSquash', 0, 16, 0.38, dt);
  s.squash = clamp(s.squash, -0.1, 0.1);

  // Squat og dykk etter akselerasjonen, og krenging ut av svingen etter sideakselerasjonen.
  const k = ease(14, dt), yaw = clamp(wrap(t.theta - m.lastTheta) / dt, -2.6, 2.6);
  m.acc += (clamp((vf - m.lastVf) / dt, -60, 45) - m.acc) * k;
  m.lat += (vf * yaw - m.lat) * k;
  m.lastVf = vf;
  m.lastTheta = t.theta;
  const grip = t.air ? 0.25 : 1;
  s.lean = clamp(s.lean - dPitch * 0.4, -0.3, 0.3);
  s.sway = clamp(s.sway - dRoll * 0.4, -0.3, 0.3);
  spring(s, 'lean', 'vLean', (clamp(m.acc * 0.0034, -0.13, 0.1) + (t.turbo > 0 ? 0.035 : 0)) * grip, LEAN_W, LEAN_D, dt);
  spring(s, 'sway', 'vSway', clamp(-m.lat * 0.0036, -0.17, 0.17) * grip, LEAN_W, LEAN_D, dt);

  // Hjulene følger bakken hver for seg, med litt humping etter underlaget, og henger ned i lufta.
  const rough = (t.onRoad ? ROUGH[t.surface] ?? 0 : 0.055) * Math.min(1, Math.abs(vf) / 12), way = t.wheelSpin * 1.1;
  const kWheel = ease(t.air ? 10 : 34, dt);
  for (let w = 0; w < 4; w++) {
    const [f, side] = WHEELS[w];
    const goal = t.air ? -DROOP : m.contact[w] - ground.heave - ground.front * f - ground.right * side
      + rough * (Math.sin(way * 2.3 + w * 1.9) + Math.sin(way * 1.31 + w * 4.1));
    m.off[w] += (clamp(goal, -0.45, 0.45) - m.off[w]) * kWheel;
  }

  // Triks: én hel omgang mens t.trick går fra 0 til 1. Vinkelen følger målet korteste vei, så den fullføres (eller
  // faller tilbake) pent også når trikset avbrytes av landingen.
  const u = clamp(t.trick || 0, 0, 1), turn = Math.PI * 2 * (u + (u * u * (3 - 2 * u) - u) * 0.6);
  const flip = ease(26, dt), kind = u > 0 ? t.trickKind : 0;
  m.flipZ += wrap((kind === 1 ? turn : kind === 2 ? -turn : 0) - m.flipZ) * flip;
  m.flipX += wrap((kind === 4 ? turn : kind === 3 ? -turn : 0) - m.flipX) * flip;
  m.wasAir = t.air;
}

const UP = new THREE.Vector3(0, 1, 0), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const vA = new THREE.Vector3(), vB = new THREE.Vector3(), vD = new THREE.Vector3(), vS = new THREE.Vector3();
const quat = new THREE.Quaternion(), mat4 = new THREE.Matrix4();

// Strekker del k i en InstancedMesh (én meter langs +y) fra vA til vB.
function between(mesh, k, thick) {
  vD.subVectors(vB, vA);
  const len = Math.max(0.05, vD.length());
  quat.setFromUnitVectors(UP, vD.divideScalar(len));
  mesh.setMatrixAt(k, mat4.compose(vA, quat, vS.set(thick, len, thick)));
}

// Hjul, aksler, støtdempere og stag. lost: sekunder siden hjulene løsnet (hjulstyv), eller -1.
function updateRunningGear(m, t, lost, plane) {
  const steer = clamp(t.steerIn || 0, -1, 1);
  for (let k = 0; k < 4; k++) {
    const w = m.wheels[k], [f, side] = WHEELS[k];
    const other = m.off[k ^ 1];
    w.position.copy(w.userData.base);
    w.position.y += m.off[k];
    w.scale.setScalar(1);
    const camber = -Math.atan(((m.off[k] - other) * side) / (2 * WHEEL_Z));
    const turn = -steer * (f > 0 ? 0.5 : -0.14);
    // Venstrehjulene er snudd så felgens ytterside vender ut.
    w.rotation.set(side > 0 ? camber : -camber, side > 0 ? turn : Math.PI + turn, side > 0 ? -t.wheelSpin : t.wheelSpin);
    if (lost >= 0 && lost < 0.8) { // hjulene flyr ut til hver sin side
      w.position.x += f * lost * 5;
      w.position.z += side * lost * 9;
      w.position.y += lost * 7 - 22 * lost * lost;
      w.rotation.x += lost * 6;
      w.scale.setScalar(1 - lost / 0.8);
    }
    w.visible = !plane && (lost < 0 || lost < 0.8);
    if (w.visible) { w.updateMatrix(); m.wheelMesh.setMatrixAt(k, w.matrix); } else m.wheelMesh.setMatrixAt(k, ZERO);
  }
  m.wheelMesh.instanceMatrix.needsUpdate = true;
  m.chassis.updateMatrix();
  for (let a = 0; a < 2; a++) {
    const f = a ? -1 : 1, r = m.off[a * 2], l = m.off[a * 2 + 1], y = WHEEL_Y - PIVOT + (r + l) / 2;
    const slope = (r - l) / (2 * WHEEL_Z);
    quat.setFromAxisAngle(vD.set(1, 0, 0), -Math.atan(slope));
    m.axles.setMatrixAt(a, mat4.compose(vA.set(f * WHEEL_X, y, 0), quat, vS.set(f, 1, f)));
    for (let q = 0; q < 2; q++) {
      const side = q ? -1 : 1;
      vA.set(f * (WHEEL_X + 0.26), y + 0.12 + slope * side * 0.84, side * 0.84);
      vB.set(f * (WHEEL_X + 0.04), 2.5 - PIVOT, side * 0.64).applyMatrix4(m.chassis.matrix);
      between(m.shocks, a * 2 + q, 1);
      vA.set(f * (WHEEL_X - 0.08), y - 0.12 + slope * side * 0.78, side * 0.78);
      vB.set(f * 0.3, 1.58 - PIVOT, side * 0.42).applyMatrix4(m.chassis.matrix);
      between(m.links, a * 2 + q, 1);
    }
    vA.set(f * (WHEEL_X - 0.4), y, 0);
    vB.set(f * 0.55, 1.62 - PIVOT, 0).applyMatrix4(m.chassis.matrix);
    between(m.links, 4 + a, 1.5);
  }
  m.axles.instanceMatrix.needsUpdate = m.shocks.instanceMatrix.needsUpdate = m.links.instanceMatrix.needsUpdate = true;
}

// Truck i ro med hjulene på bakken (portrettene).
export function standStill(rig, steerIn) {
  updateRunningGear(rig, { steerIn, wheelSpin: 0.2 }, -1, false);
}

function updateShadow(m, t, plane, rootY) {
  const up = Math.max(0, t.y - ground.center);
  m.shadow.visible = plane || (m.root.visible && !(t.rescue > RESCUE_SWAP));
  m.shadow.position.y = ground.center + ground.heave * (t.air ? 0 : 1) + 0.13 - rootY;
  m.shadow.rotation.set(ground.roll, 0, ground.pitch);
  if (plane) m.shadow.scale.set(5.2, 1, 7);
  else m.shadow.scale.set(3.5 + up * 0.12, 1, 2.75 + up * 0.12);
  m.shadow.material.opacity = plane ? 0.5 : 0.62 / (1 + up * 0.25);
}

// Stiller trucken etter spilltilstanden. Gir true når trucken er flyttet langt på et blunk (kameraet skal hoppe med).
export function animateTruck(m, t, i, game, { time, dt, snap }) {
  const step = Math.min(dt, 0.1);
  m.root.position.set(t.x, t.y, t.z);
  m.root.rotation.y = -t.theta;
  // Redning: trucken løftes og krymper bort, og dukker opp igjen blinkende på veien.
  const r = t.rescue || 0;
  const blasted = t.rescueWhy === 'rocket';
  if (r > RESCUE_SWAP && !blasted) {
    const f = clamp((r - RESCUE_SWAP) / (RESCUE_TIME - RESCUE_SWAP), 0, 1);
    m.root.scale.setScalar(Math.max(0.01, f * f));
    m.root.position.y += (1 - f) * 4;
  } else m.root.scale.setScalar(r > 0 && r <= RESCUE_SWAP ? Math.min(1, 1.15 - r / RESCUE_SWAP * 0.6) : 1);
  m.root.visible = r <= 0 || (r > RESCUE_SWAP ? !blasted : Math.floor(time * 14) % 2 === 0);
  // Flyttes trucken langt på et blunk (redning, teleport), hopper kameraet med i stedet for å fly etter.
  const moved = m.lastX !== undefined && Math.hypot(t.x - m.lastX, t.z - m.lastZ) > 25;
  m.lastX = t.x;
  m.lastZ = t.z;

  const plane = t.plane > 0, lost = t.noWheels > 0;
  sampleGround(m, t, game.track);
  if (snap || moved || m.fresh || plane) resetMotion(m, t);
  else if (step > 0) updateMotion(m, t, step);
  m.lostFor = lost ? m.lostFor + step : 0; // sekunder siden hjulene løsnet
  m.drop += ((lost ? 0.78 : 0) - m.drop) * ease(lost ? 9 : 14, step); // uten hjul sklir trucken på understellet

  const { s } = m;
  m.tilt.position.y = t.air ? 0 : ground.heave;
  m.tilt.rotation.set(m.roll, 0, m.pitch);
  const turned = Math.min(1, Math.abs(Math.sin(m.flipX / 2)) + Math.abs(Math.sin(m.flipZ / 2)));
  m.spin.position.y = PIVOT - m.drop + turned * 0.7;
  m.spin.rotation.set(m.flipX, 0, m.flipZ);
  const idle = Math.sin(time * 44 + i) * 0.01 * Math.max(0, 1 - t.speed / 12); // motoren rister på tomgang
  m.chassis.position.set(0, s.heave + idle, 0);
  m.chassis.rotation.set(s.sway + Math.sin(time * 31 + i) * 0.004, 0, s.lean);
  m.chassis.scale.set(1 - s.squash * 0.5, 1 + s.squash, 1 - s.squash * 0.5);
  m.chassis.visible = m.wheelMesh.visible = m.axles.visible = m.shocks.visible = m.links.visible = !plane;
  updateRunningGear(m, t, lost ? m.lostFor : -1, plane);
  updateShadow(m, t, plane, m.root.position.y);

  // Bremselys: lyser opp ved bremsing og rygging.
  const braking = m.acc < -14 || m.lastVf < -0.5 ? 4.5 : 0.9;
  m.mat.userData.brake.value += (braking - m.mat.userData.brake.value) * ease(22, step);
  const env = ENV_LIGHT[terrainBiome()] ?? 1;
  m.mat.envMapIntensity = env * 0.75;

  const warm = m.warm > 0;
  if (warm) m.warm--;
  const flames = m.flames.material.uniforms, turbo = t.turbo > 0 && !plane;
  m.flames.visible = turbo || warm;
  flames.uTime.value = time % 100;
  flames.uPower.value = turbo ? Math.min(1, 0.45 + t.turbo) : 0;
  const shield = t.shield > 0 && (t.shield > 2 || Math.floor(time * 8) % 2 === 0);
  m.bubble.visible = shield || warm;
  m.bubble.material.uniforms.uTime.value = time % 100;
  m.bubble.material.uniforms.uPower.value = shield ? 0.85 + Math.sin(time * 6) * 0.15 : 0;
  m.bubble.scale.setScalar(1 + Math.sin(time * 6) * 0.02);

  m.plane.visible = plane;
  if (plane) {
    m.prop.rotation.x = time * 60;
    m.plane.rotation.x = Math.sin(time * 2.2) * 0.1 - t.roll * 2;
    m.plane.position.y = Math.sin(time * 3) * 0.3 + 0.6;
  }
  return moved;
}
