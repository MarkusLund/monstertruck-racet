// Himmellyset i verdenen uten oppslag i miljøkartet. three.js slår opp to ganger for hver piksel, også i matt gress og stein, og på
// Apple TV er det en tredel av tiden til skjermkortet. Kartet er en overgang fra horisont til senit med sola og noen skyer i, så lyset
// fra det kan regnes ut: et andregradspolynom i hvor mye flaten vender opp, og et til i hvor mye den vender mot sola. Glansen er den
// samme som i MeshStandardMaterial, med enklere formler. Det som skal speile noe (lakk, mynter, vann) har eget miljøkart og er som før.
import * as THREE from 'three';

const STEPS = 400, LUCK = 600;
const LIFT = 1.07; // det de enklere formlene mister, målt mot miljøkartet i alle verdenene
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Lyset fra en himmel f(y) som er lik hele veien rundt en akse, på en flate der y er cosinus til aksen: [1, y, y²]. f gir tre farger.
function ambient(f) {
  const a = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < STEPS; i++) {
    const y = ((i + 0.5) / STEPS) * 2 - 1, c = f(y), p = [0.5, 1.5 * y, 1.25 * (3 * y * y - 1)];
    for (let l = 0; l < 3; l++) for (let k = 0; k < 3; k++) a[l][k] += (c[k] * p[l] * 2) / STEPS;
  }
  return [0, 1, 2].map((k) => [a[0][k] - a[2][k] / 8, (a[1][k] * 2) / 3, (a[2][k] * 3) / 8]);
}
const GLOW = ambient((s) => { const v = s > 0 ? 22 * s ** 600 + 0.25 * s ** 8 : 0; return [v, v, v]; })[0]; // glansen rundt sola i ENV_FRAG (sky.js)

export class SkyLight {
  constructor() {
    const v = () => ({ value: new THREE.Vector3() });
    this.uniforms = { skyA: v(), skyB: v(), skyC: v(), skyGlow: v(), skySun: v(), skyHorizon: v(), skyZenith: v(), skyBelow: v() };
  }

  // env: fargene i miljøkartet, cloud: dekke og styrke, noise: støyen skyene lages av (RGBA), glow: fargen på sola.
  set({ env: { horizon, zenith, below }, intensity, sun, glow, cloud, cloudColor, cloudShade, noise }) {
    // Skyene er ikke like rundt hele himmelen, men flatene her ser så mye av den at snittet holder.
    const pick = (i, ch) => noise[((i * 7919) % (noise.length / 4)) * 4 + ch] / 255, mean = [0, 0, 0], light = Math.max(horizon[1], 0.35) * 1.15;
    let cover = 0;
    for (let i = 0; cloud.x > 0 && i < LUCK; i++) {
      const c = smooth(0.8 - cloud.x * 0.62, 0.94 - cloud.x * 0.5, pick(i, 0) * 0.62 + pick(i * 3 + 11, 0) * 0.24 + pick(i * 5 + 29, 1) * 0.14);
      const lit = 0.62 - c * 0.28;
      cover += c / LUCK;
      ['r', 'g', 'b'].forEach((k, j) => { mean[j] += (c * light * (cloudShade[k] + (cloudColor[k] - cloudShade[k]) * lit)) / LUCK; });
    }
    const dome = (y) => {
      const up = Math.max(y, 0) ** 0.55, low = 1 - smooth(-0.12, 0, y), a = cloud.z * 0.8 * smooth(0.015, 0.13, y);
      return horizon.map((h, k) => (y < 0 ? h * 0.55 + (below[k] - h * 0.55) * low : (h + (zenith[k] - h) * up) * (1 - cover * a) + mean[k] * a) * intensity * LIFT);
    };
    const fit = ambient(dome), u = this.uniforms;
    ['skyA', 'skyB', 'skyC'].forEach((name, l) => u[name].value.set(fit[0][l], fit[1][l], fit[2][l]));
    u.skyGlow.value.set(glow.r, glow.g, glow.b).multiplyScalar(intensity);
    u.skySun.value.copy(sun);
    for (const [name, c] of [['skyHorizon', horizon], ['skyZenith', zenith], ['skyBelow', below]]) u[name].value.set(...c).multiplyScalar(intensity);
  }

  // Bytter lysberegningen i alt under root som ikke har eget miljøkart. Egne GLSL-biter i materialene virker som før.
  apply(root) {
    root.traverse((o) => { for (const m of [].concat(o.material || [])) if (m.isMeshStandardMaterial && !m.envMap && !m.userData.skyLight) this.change(m); });
  }

  change(m) {
    const own = m.onBeforeCompile, key = `himmellys ${m.customProgramCacheKey()}`;
    m.userData.skyLight = true;
    m.onBeforeCompile = (sh, renderer) => {
      own.call(m, sh, renderer);
      Object.assign(sh.uniforms, this.uniforms);
      let f = sh.fragmentShader;
      for (const [name, code] of Object.entries(CHUNKS)) f = f.replace(`#include <${name}>`, () => code);
      sh.fragmentShader = f;
    };
    m.customProgramCacheKey = () => key;
  }
}

const num = (v) => v.toFixed(6);
const CHUNKS = {
  cube_uv_reflection_fragment: '',
  envmap_physical_pars_fragment: '',
  lights_physical_fragment: '',
  lights_fragment_maps: '',
  lights_fragment_end: '',
  // Skyggen med fire faste oppslag. three.js har fem som dreies med støy for hver piksel, og det tar 2 ms mer i 1080p på Apple TV.
  lights_physical_pars_fragment: `uniform vec3 skyA, skyB, skyC, skyGlow, skySun, skyHorizon, skyZenith, skyBelow;
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    float skyShadow(sampler2DShadow map, vec2 size, float strength, float bias, vec4 coord) {
      vec3 p = coord.xyz / coord.w + vec3(0.0, 0.0, bias);
      vec2 rim = abs(p.xy * 2.0 - 1.0), t = 1.0 / size;
      float edge = max(rim.x, rim.y);
      if (edge >= 1.0 || p.z > 1.0) return 1.0;
      float open = 0.25 * (texture(map, vec3(p.xy + vec2(0.4, 1.0) * t, p.z)) + texture(map, vec3(p.xy + vec2(1.0, -0.4) * t, p.z))
        + texture(map, vec3(p.xy + vec2(-0.4, -1.0) * t, p.z)) + texture(map, vec3(p.xy + vec2(-1.0, 0.4) * t, p.z)));
      return mix(1.0, mix(open, 1.0, smoothstep(0.8, 1.0, edge)), strength); // tones ut mot kanten, som i render.js
    }
  #endif`,
  // Ett retningslys (sola) og ett halvkulelys, som er det scenen har. Egen blokk, så navnene ikke kolliderer med materialenes egne.
  lights_fragment_begin: `{
    vec3 eyeDir = normalize(vViewPosition), sunView = directionalLights[0].direction;
    float rough = clamp(roughnessFactor, 0.0525, 1.0), facing = saturate(dot(normal, eyeDir)), lit = saturate(dot(normal, sunView));
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      if (receiveShadow) lit *= skyShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, directionalLightShadows[0].shadowIntensity, directionalLightShadows[0].shadowBias, vDirectionalShadowCoord[0]);
    #endif
    vec3 f0 = mix(vec3(0.04), diffuseColor.rgb, metalnessFactor), body = diffuseColor.rgb * (1.0 - metalnessFactor);
    vec3 sunlight = directionalLights[0].color * (lit * RECIPROCAL_PI);
    // Himmelen sett fra flaten.
    vec3 up = (vec4(normal, 0.0) * viewMatrix).xyz;
    float s = dot(up, skySun);
    vec3 around = skyA + up.y * (skyB + up.y * skyC) + skyGlow * max(0.0, ${num(GLOW[0])} + s * (${num(GLOW[1])} + s * ${num(GLOW[2])}));
    // Og speilet i den: skarpt når den er blank, og det samme som over når den er matt.
    vec3 seen = (vec4(reflect(-eyeDir, normal), 0.0) * viewMatrix).xyz;
    vec3 mirror = mix(mix(skyHorizon, skyZenith, sqrt(max(seen.y, 0.0))), skyBelow, smoothstep(0.1, -0.25, seen.y));
    mirror = mix(mirror, around, smoothstep(0.25, 0.85, rough));
    // Hvor mye som speiles (Karis, «Physically Based Shading on Mobile»).
    vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
    float a004 = min(r.x * r.x, exp2(-9.28 * facing)) * r.x + r.y;
    vec3 shine = f0 * (-1.04 * a004 + r.z) + (1.04 * a004 + r.w);
    // Gjenskinnet fra sola.
    vec3 halfway = normalize(sunView + eyeDir);
    float a2 = rough * rough * rough * rough, nh = saturate(dot(normal, halfway)), lh = saturate(dot(sunView, halfway)), d = nh * nh * (a2 - 1.0) + 1.0;
    reflectedLight.directDiffuse = sunlight * body * 0.96;
    reflectedLight.directSpecular = sunlight * f0 * (a2 / (d * d * max(0.1, lh * lh) * (rough * rough * 4.0 + 2.0)));
    reflectedLight.indirectDiffuse = (around + getHemisphereLightIrradiance(hemisphereLights[0], normal) * RECIPROCAL_PI) * body * 0.955;
    reflectedLight.indirectSpecular = mirror * shine;
  }`,
};
