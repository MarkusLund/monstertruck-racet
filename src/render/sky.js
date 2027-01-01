// Himmelen: en kuppel som følger kameraet (gradient, solskive, skyer og stjerner i én tegning), og miljøkartet som gir lakk,
// krom, mynter og vann ekte refleksjoner. Fargene kommer fra biomets visual (se biomes/fjord-visual.js og biome-visuals.js).
import * as THREE from 'three';
import { SUN_DIR, tileNoise, mulberry } from './scenery-util.js';
import { SkyLight } from './skylight.js';

const ENV_INTENSITY = 0.6; // hvor mye miljøkartet lyser opp og speiles i alle materialer
const AMBIENT = 1.15; // samlet himmellys i forhold til det visual.hemi alene ville gitt
const NOISE = 256;

const sunDirection = (visual) => (visual.sunDir ? new THREE.Vector3(...visual.sunDir).normalize() : SUN_DIR);

// ACES-tonekurven til three.js (så dis i himmelranden får nøyaktig samme farge som fjell som forsvinner i tåka).
function toneMapped(hex, exposure) {
  const c = new THREE.Color(hex);
  const [r, g, b] = [c.r, c.g, c.b].map((v) => (v * exposure) / 0.6);
  const i = [0.59719 * r + 0.35458 * g + 0.04823 * b, 0.076 * r + 0.90834 * g + 0.01566 * b, 0.0284 * r + 0.13383 * g + 0.83777 * b];
  const [x, y, z] = i.map((v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081));
  const cl = (v) => Math.max(0, Math.min(1, v));
  return new THREE.Color(cl(1.60475 * x - 0.53108 * y - 0.07367 * z), cl(-0.10208 * x + 1.10813 * y - 0.00605 * z), cl(-0.00327 * x - 0.07276 * y + 1.07602 * z));
}

// Sømløs støy til skyene: R er store skydotter, G er finere kanter.
function cloudNoise() {
  const rand = mulberry(90210);
  const stretch = (n) => {
    let lo = Infinity, hi = -Infinity;
    for (const v of n) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    return n.map((v) => (v - lo) / (hi - lo));
  };
  const big = stretch(tileNoise(NOISE, rand, [[4, 0.45], [8, 0.28], [16, 0.16], [32, 0.08], [64, 0.03]]));
  const fine = stretch(tileNoise(NOISE, rand, [[16, 0.45], [32, 0.3], [64, 0.17], [128, 0.08]]));
  const d = new Uint8Array(NOISE * NOISE * 4);
  for (let i = 0; i < NOISE * NOISE; i++) { d[i * 4] = big[i] * 255; d[i * 4 + 1] = fine[i] * 255; d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, NOISE, NOISE);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// Skydekket i retningen d: tetthet og hvor solbelyst det er. Brukes både i kuppelen og i miljøkartet.
const CLOUDS = `
  uniform sampler2D noise;
  uniform vec4 cloud; // dekke, skala, dekkevne, tid
  uniform vec3 cloudColor, cloudShade, sun;
  const mat2 TURN = mat2(0.8, 0.6, -0.6, 0.8); // lagene ligger på skrå mot hverandre, så rutenettet i støyen ikke synes
  float cloudAt(vec2 p) {
    float t = cloud.w;
    float n = texture2D(noise, p + t * vec2(0.004, 0.0015)).r * 0.62;
    n += texture2D(noise, TURN * p * 2.3 - t * vec2(0.002, 0.005)).r * 0.24;
    n += texture2D(noise, TURN * TURN * p * 4.1 + t * 0.006).g * 0.14;
    return smoothstep(0.8 - cloud.x * 0.62, 0.94 - cloud.x * 0.5, n);
  }
  vec4 clouds(vec3 d) {
    if (d.y < 0.015 || cloud.x <= 0.0) return vec4(0.0);
    vec2 p = d.xz / (d.y + 0.16) * 0.12 * cloud.y;
    float c = cloudAt(p);
  #ifdef FLAT_CLOUDS
    float toSun = c;
  #else
    float toSun = cloudAt(p + normalize(sun.xz + 1e-4) * 0.018 * cloud.y);
  #endif
    float lit = clamp(0.62 + (c - toSun) * 1.1 - c * 0.28, 0.0, 1.0);
    return vec4(mix(cloudShade, cloudColor, lit), c * cloud.z * smoothstep(0.015, 0.13, d.y));
  }`;

const DOME_VERT = `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position = vec4(p.xy, p.w * 0.999999, p.w); // helt bakerst
  }`;

const DOME_FRAG = `
  varying vec3 vDir;
  uniform sampler2D ramp;
  uniform vec3 haze, glow;
  uniform float disc, stars;
  ${CLOUDS}
  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  void main() {
    vec3 d = normalize(vDir);
    float y = max(d.y, 0.0);
    vec3 col = texture2D(ramp, vec2(0.5, pow(y, 0.62))).rgb;
    if (stars > 0.0) {
      vec3 q = d * 190.0, id = floor(q);
      float h = hash(id), r = length(fract(q) - 0.5);
      col += vec3(0.9, 0.95, 1.0) * stars * step(0.988, h) * smoothstep(0.32, 0.0, r) * (0.4 + 0.6 * fract(h * 917.0)) * smoothstep(0.0, 0.2, d.y);
    }
    vec4 cl = clouds(d);
    float s = max(dot(d, sun), 0.0);
    vec3 halo = glow * (pow(s, 5.0) * 0.1 + pow(s, 48.0) * 0.22 + pow(s, 420.0) * 0.55) * disc;
    col += halo + glow * smoothstep(0.99962, 0.99976, s) * disc * 1.4 * (1.0 - cl.a);
    col = mix(col, cl.rgb + halo * 0.8, cl.a);
    col = mix(col, haze, smoothstep(0.1, -0.015, d.y) * 0.85);
    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    #include <colorspace_fragment>
    // Litt støy skjuler trinnene mellom 8-bits fargene (ellers synes bånd i gradienten).
    float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    gl_FragColor.rgb += (n - 0.5) / 160.0;
  }`;

const ENV_FRAG = `
  varying vec3 vDir;
  uniform vec3 horizon, zenith, below, glow;
  uniform float disc;
  ${CLOUDS}
  void main() {
    vec3 d = normalize(vDir);
    vec3 col = mix(horizon, zenith, pow(max(d.y, 0.0), 0.55));
    vec4 cl = clouds(d);
    col = mix(col, cl.rgb * max(horizon.g, 0.35) * 1.15, cl.a * 0.8);
    if (d.y < 0.0) col = mix(horizon * 0.55, below, smoothstep(0.0, -0.12, d.y));
    float s = max(dot(d, sun), 0.0);
    col += glow * (pow(s, 600.0) * 22.0 + pow(s, 8.0) * 0.25) * disc;
    gl_FragColor = vec4(col, 1.0);
  }`;

const luma = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;

export class Sky {
  constructor(renderer, scene, cloudLight = true) { // cloudLight: skyene belyses av sola (tre oppslag ekstra)
    this.scene = scene;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    const shared = {
      noise: { value: cloudNoise() }, cloud: { value: new THREE.Vector4() }, cloudColor: { value: new THREE.Color() }, cloudShade: { value: new THREE.Color() },
      sun: { value: new THREE.Vector3() }, glow: { value: new THREE.Color() }, disc: { value: 1 },
    };
    this.uniforms = { ...shared, ramp: { value: null }, haze: { value: new THREE.Color() }, stars: { value: 0 } };
    const geo = new THREE.SphereGeometry(1, 32, 20);
    this.dome = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: this.uniforms, defines: cloudLight ? {} : { FLAT_CLOUDS: '' }, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    }));
    this.dome.frustumCulled = false;
    this.dome.renderOrder = 1; // etter alt ugjennomsiktig: bare pikslene som er himmel koster noe
    scene.add(this.dome);
    this.envUniforms = { ...shared, horizon: { value: new THREE.Vector3() }, zenith: { value: new THREE.Vector3() }, below: { value: new THREE.Vector3() } };
    this.envScene = new THREE.Scene();
    this.envScene.add(new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: this.envUniforms, vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position * 100.0, 1.0); }',
      fragmentShader: ENV_FRAG, side: THREE.BackSide, depthWrite: false, toneMapped: false,
      depthTest: false, // three.js tømmer ikke dybden i kartet først, og på Apple TV starter den ikke tom som i WebGL (kartet ble svart)
    })));
    this.envScene.children[0].frustumCulled = false;
    this.light = new SkyLight();
    this.target = null; // miljøkartet til gjeldende visual (det forrige frigjøres)
  }

  get env() { return this.target.texture; }

  // Bytter himmel. Gir hvor mye hemisfærelyset skal skaleres (miljøkartet tar resten av himmellyset).
  set(v) {
    const u = this.uniforms, cl = v.clouds;
    this.dome.visible = !v.ownSky;
    u.sun.value.copy(sunDirection(v));
    u.glow.value.set(v.sunGlow);
    u.disc.value = v.sunDisc ?? 1;
    u.stars.value = v.stars ?? 0;
    u.haze.value.copy(toneMapped(v.fog.color, v.exposure));
    u.cloud.value.set(cl?.cover ?? 0, cl?.scale ?? 1, cl?.opacity ?? 1, 0);
    u.cloudColor.value.set(cl?.color ?? 0xffffff);
    u.cloudShade.value.set(cl?.shade ?? 0xa8b8c8);
    this.cloudSpeed = cl?.speed ?? 1;
    u.ramp.value?.dispose();
    u.ramp.value = this.ramp(v.sky);
    const { horizon, zenith, below } = v.env, e = this.envUniforms;
    e.horizon.value.set(...horizon);
    e.zenith.value.set(...zenith);
    e.below.value.set(...below);
    const old = this.target;
    this.target = this.pmrem.fromScene(this.envScene, 0, 0.1, 1000);
    old?.dispose();
    this.scene.environment = this.target.texture;
    this.scene.environmentIntensity = v.envIntensity ?? ENV_INTENSITY;
    this.light.set({
      env: v.env, intensity: this.scene.environmentIntensity, sun: u.sun.value, glow: new THREE.Color(v.sunGlow).multiplyScalar(u.disc.value),
      cloud: u.cloud.value, cloudColor: u.cloudColor.value, cloudShade: u.cloudShade.value, noise: u.noise.value.image.data,
    });
    const sky = new THREE.Color(v.hemi.sky);
    const fromHemi = (luma(sky.r, sky.g, sky.b) * v.hemi.intensity) / Math.PI;
    const fromEnv = this.scene.environmentIntensity * (luma(...horizon) * 0.55 + luma(...zenith) * 0.45);
    return Math.max(0.25, Math.min(1, AMBIENT - fromEnv / Math.max(fromHemi, 1e-3)));
  }

  // Gradienten fra stoppene (0 = senit, 1 = horisont) som en smal tekstur.
  ramp(stops) {
    const c = document.createElement('canvas');
    c.width = 4; c.height = 256;
    const g = c.getContext('2d'), grad = g.createLinearGradient(0, 0, 0, 256);
    for (const [at, color] of stops) grad.addColorStop(at, color);
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 256);
    const t = new THREE.CanvasTexture(c); // rad 0 (senit) havner på v = 1
    t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    return t;
  }

  update(dt) { this.uniforms.cloud.value.w += dt * this.cloudSpeed; }
}
