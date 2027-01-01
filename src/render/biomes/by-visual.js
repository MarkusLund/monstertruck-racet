// Utseendet til neonbyen: natt med skyskrapere i rutemønster, neonskilt, gatelykter, lysbånd langs veien, havn med speiling og
// pariserhjul, lyskastere og et lysende tårn i horisonten. Alt lys er emissive flater og additive glorier (ingen ekte lyskilder).
// Samme form på default-eksporten som fjord-visual.js.
import * as THREE from 'three';
import { inTunnel } from '../../sim/track.js';
import { groundHeight, roadDistance } from '../../sim/terrain.js';
import { mix, clamp01, mulberry, tileNoise, canvasTex, dataTexture, instancedCells } from '../scenery-util.js';
import {
  part, box, cyl, ball, rod, assemble, glowMaterial, placer, halos, skyDome, skyPanorama, stars, roadRibbon, alongRoad, sightLines, prominentSites,
} from './glow.js';

const MOON = new THREE.Vector3(-95, 88, 55).normalize();
const BLOCK = 46, STREET = 13; // kvartalsrute og gatebredde (meter)

// Neonfarger (0..1) og byggematerialer (lineære RGB).
const PINK = [1, 0.12, 0.55], CYAN = [0.08, 0.85, 1], VIOLET = [0.5, 0.18, 1], AMBER = [1, 0.55, 0.12], GREEN = [0.15, 1, 0.45], RED = [1, 0.1, 0.08];
const NEON = [PINK, CYAN, VIOLET, AMBER, CYAN, PINK, GREEN];
const STEEL = [0.1, 0.11, 0.15], DARK = [0.03, 0.032, 0.05], CONCRETE = [0.17, 0.17, 0.21];

// Bakken: asfaltgater og fortau i rutemønster, med fargede lysflekker fra skiltene nær veien.
const C_STREET = [0.07, 0.075, 0.115], C_WALK = [0.2, 0.19, 0.25], C_YARD = [0.12, 0.12, 0.165], C_PARK = [0.05, 0.16, 0.1], C_BED = [0.02, 0.03, 0.05];
const cell = (v) => Math.abs(((v / BLOCK) % 1 + 1.5) % 1 - 0.5) * BLOCK; // avstand fra midten av kvartalet
function groundColor({ h, grade, wob, patch, water, x, z, tint }) {
  if (h < water - 0.3) return C_BED;
  const e = Math.max(cell(x), cell(z)); // nær BLOCK/2 = gate
  const curb = (BLOCK - STREET) / 2;
  let c = mix(C_YARD, C_WALK, clamp01((e - curb + 5) / 3));
  c = mix(c, C_STREET, clamp01((e - curb) / 2.5));
  const d = roadDistance(x, z);
  if (d < 75) c = mix(mix(C_YARD, C_PARK, patch * 0.8), c, clamp01((d - 45) / 30)); // grønt belte langs veien
  c = mix(c, C_WALK, clamp01((grade - 0.35) / 0.3)); // kaikanter
  const spill = clamp01(1 - (d - 18) / 45);
  const hue = Math.sin(x * 0.019 + tint[0].a) + Math.sin(z * 0.023 + tint[1].b);
  const neon = hue > 0 ? PINK : CYAN;
  return c.map((v, k) => v * (1 + wob * 0.012) + neon[k] * spill * Math.abs(hue) * 0.035);
}

// ---- Himmelen ----

const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
let skyTex = null, skyline = null, ripples = null; // lages én gang og gjenbrukes mellom banene

// Dyp blå natt med lysforurensning i fiolett og rosa langs horisonten, og tynne skyer som fanger byens lys nedenfra.
function nightTexture(share) {
  if (skyTex) return skyTex;
  const rand = mulberry(2049), S = 256, n = tileNoise(S, rand);
  skyTex = skyPanorama(1024 * share, 512 * share, rand, (d, out) => {
    const y = Math.max(0, d.y), w = 1 / (y + 0.22);
    const u = d.x * w * 0.22 + 4, v = d.z * w * 0.22 + 4;
    const cloud = smooth(0.5, 0.74, n[(Math.floor(v * S) & 255) * S + (Math.floor(u * S) & 255)]) * smooth(0.02, 0.16, y);
    const low = Math.exp(-y * 9), mid = Math.exp(-y * 3.4), warm = 0.5 + 0.5 * Math.sin(Math.atan2(d.z, d.x) * 2 + 0.6);
    out[0] = 7 + mid * 34 + low * (70 + 60 * warm) + cloud * (12 + mid * 62);
    out[1] = 9 + mid * 16 + low * (26 + 22 * warm) + cloud * (10 + mid * 26);
    out[2] = 27 + mid * 62 + low * (58 - 18 * warm) + cloud * (20 + mid * 58);
  });
  return skyTex;
}

// Silhuetten av byen i det fjerne: fire lag bygninger med vinduer, lysest og disigst bakerst. Sømløs rundt horisonten.
function skylineTexture() {
  if (skyline) return skyline;
  const rand = mulberry(1814), W = 2048, H = 256;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const layers = [['#4a2a74', 0.5, 0.2, 26, 0.3], ['#2d2058', 0.62, 0.3, 34, 0.55], ['#171338', 0.46, 0.22, 44, 0.8], ['#0b0a20', 0.3, 0.12, 52, 1]];
  for (const [fill, top, low, width, lights] of layers) {
    for (let x = 0; x < W;) {
      const w = width * (0.45 + rand() * 0.9), h = H * (low + (top - low) * rand() ** 2.2 + (rand() < 0.06 ? 0.22 : 0));
      const bw = Math.min(w, W - x);
      g.fillStyle = fill;
      g.fillRect(x, H - h, bw, h);
      if (rand() < 0.3) g.fillRect(x + bw / 2 - 1, H - h - 14 * rand() - 5, 2, 20); // antenne
      const hue = ['#ffd38a', '#fff0cf', '#8fe6ff', '#ff8fd0'][Math.floor(rand() * 4)];
      for (let wy = H - h + 4; wy < H - 4; wy += 5) {
        for (let wx = x + 3; wx < x + bw - 3; wx += 4) {
          if (rand() > 0.36) continue;
          g.globalAlpha = lights * (0.35 + 0.65 * rand());
          g.fillStyle = hue;
          g.fillRect(wx, wy, 2, 2.4);
        }
      }
      g.globalAlpha = 1;
      if (rand() < 0.24) { // neonkant på taket
        g.globalAlpha = lights;
        g.fillStyle = ['#ff3d9a', '#22e4ff', '#a05cff', '#ffa63d'][Math.floor(rand() * 4)];
        g.fillRect(x, H - h, bw, 2);
        g.globalAlpha = 1;
      }
      x += w + rand() * 3;
    }
    // Dis mellom lagene, så dybden synes.
    const haze = g.createLinearGradient(0, H * 0.55, 0, H);
    haze.addColorStop(0, 'rgba(255,90,170,0)'); haze.addColorStop(1, 'rgba(255,90,170,.2)');
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = haze;
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over';
  }
  skyline = new THREE.CanvasTexture(c);
  skyline.colorSpace = THREE.SRGBColorSpace;
  skyline.wrapS = THREE.RepeatWrapping;
  skyline.anisotropy = 4;
  return skyline;
}

function sky({ cx, cz, inner, rand, levels, gfx }, out) {
  const y = levels.base;
  out.add(skyDome(cx, y, cz, nightTexture(gfx.skyShare)), stars(cx, y, cz, rand, 900, 1.5, 0.12, 0.7), stars(cx, y, cz, rand, 90, 2.6, 0.16, 0.9));
  // Fullmåne: skive med hav og myk glød, i samme retning som måneskinnet, men lavere så den synes fra veien.
  const moonTex = canvasTex(256, (g, s) => {
    const halo = g.createRadialGradient(s / 2, s / 2, s * 0.2, s / 2, s / 2, s / 2);
    halo.addColorStop(0, 'rgba(190,200,255,.5)'); halo.addColorStop(0.35, 'rgba(150,150,255,.14)'); halo.addColorStop(1, 'rgba(120,120,255,0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, s, s);
    g.beginPath();
    g.arc(s / 2, s / 2, s * 0.22, 0, 7);
    g.fillStyle = '#f3efe2';
    g.fill();
    g.clip();
    for (const [x, yy, r, a] of [[0.43, 0.42, 0.075, 0.3], [0.54, 0.4, 0.05, 0.26], [0.46, 0.56, 0.06, 0.2], [0.57, 0.52, 0.045, 0.28], [0.52, 0.62, 0.035, 0.18], [0.4, 0.52, 0.04, 0.24]]) {
      const grad = g.createRadialGradient(s * x, s * yy, 0, s * x, s * yy, s * r);
      grad.addColorStop(0, `rgba(120,125,150,${a * 1.6})`); grad.addColorStop(0.7, `rgba(120,125,150,${a})`); grad.addColorStop(1, 'rgba(120,125,150,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
    }
  });
  const moon = new THREE.Mesh(new THREE.PlaneGeometry(1700, 1700), new THREE.MeshBasicMaterial({ map: moonTex, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
  const a = Math.atan2(MOON.z, MOON.x);
  moon.position.set(cx + Math.cos(a) * 6200, y + 1750, cz + Math.sin(a) * 6200);
  moon.lookAt(cx, y, cz);
  moon.renderOrder = 1;
  out.add(moon);
  // Byen i det fjerne på en sylinder rundt det hele.
  const R = inner + 900, tex = skylineTexture();
  const ring = new THREE.CylinderGeometry(R, R, 330, 64, 1, true);
  const uv = ring.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 3);
  const mesh = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
  mesh.position.set(cx, Math.max(levels.water, y - 12) + 160, cz);
  mesh.renderOrder = 1;
  out.add(mesh);
}

// ---- Vannet ----

// Mørkt havnevann som speiler himmelen og bylysene: speilretningen slår opp i silhuetten, og krusningene drar lysene ut i lange striper.
function harbourWater({ cx, cz, inner, levels }, out) {
  ripples ??= (() => {
    const S = 128, rand = mulberry(77), a = tileNoise(S, rand, [[6, 0.5], [12, 0.3], [24, 0.2]]), b = tileNoise(S, rand, [[6, 0.5], [12, 0.3], [24, 0.2]]);
    return dataTexture(S, (d) => { for (let i = 0; i < S * S; i++) { d[i * 4] = a[i] * 255; d[i * 4 + 1] = b[i] * 255; d[i * 4 + 3] = 255; } }, false);
  })();
  const time = { value: 0 };
  const size = (inner + 900) * 2;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.ShaderMaterial({
    uniforms: { time, city: { value: skylineTexture() }, ripples: { value: ripples } },
    vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec3 vW; uniform float time; uniform sampler2D city, ripples;
      void main() {
        vec3 v = normalize(vW - cameraPosition);
        vec2 n = texture2D(ripples, vW.xz * 0.021 + vec2(time * 0.012, time * 0.007)).rg + texture2D(ripples, vW.zx * 0.053 - vec2(time * 0.017, 0.0)).gr - 1.0;
        float el = max(0.0, -v.y * (1.0 + n.x * 1.3) + n.y * 0.05);
        float az = atan(v.z, v.x) / 6.2831853 + n.x * 0.004;
        // Fire prøver i høyden: lysene smøres loddrett til striper.
        vec3 lights = vec3(0.0);
        for (int i = 0; i < 4; i++) {
          vec4 s = textureLod(city, vec2(-az * 3.0, el * 2.2 + 0.05 + float(i) * 0.09), 1.5);
          lights += s.rgb * s.a;
        }
        float fres = 0.22 + 0.78 * pow(1.0 - min(1.0, -v.y), 4.0);
        vec3 sky = mix(vec3(0.24, 0.07, 0.22), vec3(0.015, 0.022, 0.09), smoothstep(0.0, 0.5, el));
        float spark = smoothstep(0.42, 0.7, n.x + n.y) * 0.25;
        vec3 col = vec3(0.004, 0.012, 0.03) + (sky + lights * 0.62 * exp(-el * 2.2) + vec3(0.4, 0.5, 0.9) * spark) * fres;
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(cx, levels.water, cz);
  out.add(mesh);
  return time;
}

// ---- Bygningene ----

// Materialet til bygningene: vinduene legges i meter ut fra skalaen til hver instans, med en egen forskyvning, så ingen er like.
function facadeMaterial(rand) {
  const windows = canvasTex(256, (g, s) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, s, s);
    const n = 16, w = s / n, tones = ['#ffcf86', '#ffe3b3', '#ffb75e', '#ffffff', '#9fdcff', '#7fb8ff', '#ff9ad6'];
    for (let j = 0; j < n; j++) {
      const busy = 0.18 + rand() * 0.5, tone = tones[Math.floor(rand() * tones.length)];
      for (let i = 0; i < n; i++) {
        const on = rand() < busy;
        g.globalAlpha = on ? 0.45 + rand() * 0.55 : 0.07;
        g.fillStyle = on ? (rand() < 0.6 ? tone : tones[Math.floor(rand() * 5)]) : '#6f8fd8';
        g.fillRect(i * w + 3, j * w + 4, w - 6, w - 8);
      }
    }
    g.globalAlpha = 1;
  });
  windows.wrapS = windows.wrapT = THREE.RepeatWrapping;
  windows.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, map: windows });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow, vUp;\nvarying vec3 vWin;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vGlow = glow;
        vec3 dims = position;
        vec2 shift = vec2(0.0);
        #ifdef USE_INSTANCING
          dims *= vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          shift = floor(fract(vec2(instanceMatrix[3].x * 0.137, instanceMatrix[3].z * 0.173)) * 16.0) / 16.0;
        #endif
        vUp = dims.y;
        vWin = vec3((abs(normal.x) > abs(normal.z) ? dims.z : dims.x) / 42.0 + shift.x, dims.y / 50.0 + shift.y, abs(normal.y) > 0.5 ? 0.0 : 1.0);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow, vUp;\nvarying vec3 vWin;')
      .replace('#include <map_fragment>', 'vec3 lit = texture2D(map, vWin.xy).rgb * vWin.z * (1.0 - step(0.01, vGlow));')
      .replace('#include <emissivemap_fragment>', `
        vec3 mood = vColor.rgb / max(max(vColor.r, vColor.g), max(vColor.b, 0.001)); // bygningens egen fargetone
        totalEmissiveRadiance += lit * mix(vec3(1.0), mood, 0.35) * 1.15 + pow(mood, vec3(1.9)) * vGlow * 0.85 + mood * 0.16 * exp(-max(vUp, 0.0) / 11.0) * vWin.z;
        diffuseColor.rgb *= 0.16;`);
  };
  return mat;
}

// Fire bygningsformer i enhetsmål (1×1×1, foten i y = 0): klosser med neonkant, trappetårn, rundt tårn og tårn med spir og krone.
function towerShapes() {
  const W = [1, 1, 1];
  const edge = (w, y, t, g = 1.5) => [box(w, t, 0.02, 0, y, w / 2, W, g), box(w, t, 0.02, 0, y, -w / 2, W, g), box(0.02, t, w, w / 2, y, 0, W, g), box(0.02, t, w, -w / 2, y, 0, W, g)];
  return [
    assemble([box(1, 1.1, 1, 0, 0.45, 0, W), ...edge(1.01, 0.985, 0.012), box(0.3, 0.04, 0.35, 0.15, 1.02, -0.1, W), box(0.18, 0.07, 0.18, -0.24, 1.03, 0.2, W)]),
    assemble([box(1, 0.65, 1, 0, 0.225, 0, W), box(0.76, 0.4, 0.76, 0, 0.6, 0, W), box(0.5, 0.35, 0.5, 0, 0.82, 0, W), ...edge(1.01, 0.545, 0.007), ...edge(0.77, 0.795, 0.007), ...edge(0.51, 0.99, 0.01)]),
    assemble([cyl(0.5, 0.5, 1.1, 0, 0.45, 0, W, 0, 14), cyl(0.51, 0.51, 0.012, 0, 0.97, 0, W, 1.6, 14), cyl(0.51, 0.51, 0.008, 0, 0.9, 0, W, 1.6, 14), cyl(0.3, 0.4, 0.05, 0, 1.02, 0, W, 0, 14)]),
    assemble([box(0.9, 0.95, 0.9, 0, 0.375, 0, W), box(0.03, 0.85, 0.03, 0.455, 0.42, 0.455, W, 1.4), box(0.03, 0.85, 0.03, -0.455, 0.42, 0.455, W, 1.4), box(0.03, 0.85, 0.03, 0.455, 0.42, -0.455, W, 1.4), box(0.03, 0.85, 0.03, -0.455, 0.42, -0.455, W, 1.4),
      part(new THREE.ConeGeometry(0.5, 0.16, 4).rotateY(Math.PI / 4).translate(0, 0.93, 0), W), cyl(0.012, 0.02, 0.2, 0, 1.08, 0, W, 1.2, 5)]),
  ];
}

// Kvartalene: lave hus nærmest veien, stadig høyere tårn utover. Ingenting i vannet, i siktlinjene eller på plassene til motivene.
function buildings(ctx, blocks, reserved, out, glows) {
  const { track, cx, cz, inner, rand, levels } = ctx;
  const lots = [];
  const n = Math.ceil((inner * 0.97) / BLOCK);
  for (let i = Math.round(cx / BLOCK) - n; i <= Math.round(cx / BLOCK) + n; i++) {
    for (let j = Math.round(cz / BLOCK) - n; j <= Math.round(cz / BLOCK) + n; j++) {
      const mx = i * BLOCK, mz = j * BLOCK, md = roadDistance(mx, mz);
      const single = md > 130 || rand() < 0.3; // ett stort bygg, eller fire mindre i kvartalet
      const size = single ? 31 : 14.5;
      for (const [ox, oz] of single ? [[0, 0]] : [[-8.3, -8.3], [8.3, -8.3], [-8.3, 8.3], [8.3, 8.3]]) {
        const x = mx + ox, z = mz + oz, d = roadDistance(x, z), r = size * 0.7;
        if (d < track.wallLat + r + 7) continue;
        let lo = Infinity, hi = -Infinity;
        for (const [a, b] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) { const h = groundHeight(x + a * size * 0.55, z + b * size * 0.55); lo = Math.min(lo, h); hi = Math.max(hi, h); }
        if (lo < levels.water + 1.5 || hi - lo > 9) continue;
        if (reserved.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + r) || blocks(x, z, r)) continue;
        if (rand() < 0.1) continue; // plasser og hull
        const far = clamp01((d - 45) / 190);
        const height = 9 + rand() * 13 + far * (22 + rand() ** 1.7 * 105) + (d > 150 && rand() < 0.12 ? 45 : 0);
        const w = size * (0.78 + rand() * 0.22), dep = size * (0.78 + rand() * 0.22);
        const kind = height < 24 ? 0 : single ? Math.floor(rand() * 4) : [0, 0, 1, 3][Math.floor(rand() * 4)];
        lots.push({ x, y: lo, z, rot: 0, sx: w, sy: height, sz: kind === 2 ? w : dep, kind, d, rgb: NEON[Math.floor(rand() * NEON.length)] });
      }
    }
  }
  const mat = facadeMaterial(rand), place = placer();
  towerShapes().forEach((geo, k) => instancedCells(lots.filter((t) => t.kind === k), geo, mat, place, (t, c) => c.setRGB(...t.rgb.map((v) => 0.3 + 0.7 * v)), out, { shadow: false, thin: false }));
  for (const t of lots) if (t.sy > 75) glows.push({ x: t.x, y: t.y + t.sy * (t.kind === 3 ? 1.18 : 1.04), z: t.z, size: 5, rgb: [1, 0.1, 0.06], blink: 1.6 + (t.x & 3) * 0.3 });
  return lots;
}

// ---- Skiltene ----

const SIGNS = [
  ['NORDLYS BAR', '#22e4ff', '#0a1030'], ['VAFFELKROA', '#ffb03a', '#2a0d1e'], ['KINO MIDNATT', '#ff3d9a', '#160a2a'], ['HOTELL MÅNESKINN', '#b78bff', '#0d0a26'],
  ['BRUNOST & BASS', '#ffa63d', '#25100a'], ['TROLLDEKK', '#4dff9a', '#04190f'], ['ELGKJELLEREN', '#ff5a4a', '#22080c'], ['FISKEBOLLE-EKSPRESSEN', '#5ad8ff', '#06182a'],
  ['KARAOKE KRÅKA', '#ff6ad5', '#1c0726'], ['SUPERLOMPE', '#ffe14a', '#2a1604'], ['GRØTBAREN', '#8dffcf', '#062018'], ['RÅKJØR RADIO', '#ff3d5e', '#1c0610'],
];
const POSTERS = [['SULTEN?', 'KJØP LOMPE!', '#ffcf3a', '#c2185b'], ['GASS I BÅNN', 'BREMS I BLANT', '#ffffff', '#5b2be0'], ['VAFLER', 'HELE NATTA', '#fff2c8', '#e0561b'], ['STORE HJUL', 'STØRRE DRØMMER', '#e8fbff', '#0a7fa8']];

// Alle skilt og plakater ligger i ett atlas: 2×6 navneskilt øverst (512×128) og fire plakater nederst (256×256).
function signAtlas() {
  return canvasTex(1024, (g) => {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const fit = (text, w, px) => { g.font = `900 ${px}px system-ui, sans-serif`; const m = g.measureText(text).width; if (m > w) g.font = `900 ${Math.floor((px * w) / m)}px system-ui, sans-serif`; };
    SIGNS.forEach(([text, color, back], i) => {
      const x = (i % 2) * 512, y = Math.floor(i / 2) * 128;
      g.fillStyle = back;
      g.fillRect(x, y, 512, 128);
      g.strokeStyle = g.shadowColor = color;
      g.lineWidth = 6;
      g.shadowBlur = 18;
      g.strokeRect(x + 12, y + 12, 488, 104);
      fit(text, 430, 70);
      g.fillStyle = color;
      g.fillText(text, x + 256, y + 68);
      g.shadowBlur = 5;
      g.globalAlpha = 0.65;
      g.fillStyle = '#fff';
      g.fillText(text, x + 256, y + 68);
      g.globalAlpha = 1;
      g.shadowBlur = 0;
    });
    POSTERS.forEach(([a, b, ink, back], i) => {
      const x = i * 256, y = 768, grad = g.createLinearGradient(x, y, x + 256, y + 256);
      grad.addColorStop(0, back); grad.addColorStop(1, '#14082e');
      g.fillStyle = grad;
      g.fillRect(x, y, 256, 256);
      g.save();
      g.beginPath(); g.rect(x, y, 256, 256); g.clip();
      g.globalAlpha = 0.22;
      g.fillStyle = ink;
      for (let k = 0; k < 7; k++) { g.beginPath(); g.moveTo(x + 128, y + 150); g.arc(x + 128, y + 150, 260, k * 0.9, k * 0.9 + 0.42); g.fill(); } // solstråler
      g.restore();
      g.fillStyle = ink;
      fit(a, 220, 62);
      g.fillText(a, x + 128, y + 92);
      fit(b, 220, 44);
      g.fillText(b, x + 128, y + 168);
      g.strokeStyle = ink;
      g.lineWidth = 6;
      g.strokeRect(x + 9, y + 9, 238, 238);
    });
  });
}
const signUv = (i) => { const x = (i % 2) * 0.5, y = 1 - (Math.floor(i / 2) + 1) / 8; return [x, y, x + 0.5, y + 0.125]; };
const posterUv = (i) => [i * 0.25, 0, (i + 1) * 0.25, 0.25];

// Samler skiltflater (rektangler med utsnitt av atlaset) til én geometri. face = retningen (rot) flaten vender mot.
function signBuilder() {
  const pos = [], uv = [], index = [];
  return {
    add(x, y, z, face, w, h, [u0, v0, u1, v1], upright = false) {
      const rx = -Math.sin(face), rz = -Math.cos(face); // mot høyre for den som ser på skiltet
      const b = pos.length / 3;
      for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pos.push(x + (rx * a * w) / 2, y + (c * h) / 2, z + (rz * a * w) / 2);
      uv.push(...(upright ? [u0, v1, u0, v0, u1, v0, u1, v1] : [u0, v0, u1, v0, u1, v1, u0, v1]));
      index.push(b, b + 1, b + 2, b, b + 2, b + 3);
    },
    mesh() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(index);
      return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: signAtlas(), toneMapped: false }));
    },
  };
}

const hexRgb = (hex) => { const c = new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace); return [c.r, c.g, c.b]; };

// Neonskilt på fasadene som vender mot veien: brede over inngangen eller på taket, eller høye og smale nedover hjørnet.
function facadeSigns({ track, rand }, lots, signs, glows) {
  const near = lots.filter((t) => t.d < 125 && t.kind !== 2).sort((a, b) => a.d - b.d).slice(0, 110);
  for (const t of near) {
    let best = null, bd = Infinity;
    for (let i = 0; i < track.count; i += 3) { const p = track.pts[i], e = (p.x - t.x) ** 2 + (p.z - t.z) ** 2; if (e < bd) { bd = e; best = p; } }
    const dx = best.x - t.x, dz = best.z - t.z;
    const k = Math.floor(rand() * SIGNS.length), rgb = hexRgb(SIGNS[k][1]).map((v) => v * 0.3);
    for (const alongX of [Math.abs(dx) > Math.abs(dz), Math.abs(dx) <= Math.abs(dz)]) {
      if (alongX !== Math.abs(dx) > Math.abs(dz) && rand() < 0.5) continue; // noen har skilt på to sider
      const sg = Math.sign(alongX ? dx : dz) || 1, half = (alongX ? t.sx : t.sz) / 2 * (t.kind === 3 ? 0.9 : 1) + 0.35, width = alongX ? t.sz : t.sx;
      const face = alongX ? (sg > 0 ? 0 : Math.PI) : (sg > 0 ? -Math.PI / 2 : Math.PI / 2);
      const x = t.x + (alongX ? sg * half : 0), z = t.z + (alongX ? 0 : sg * half);
      const tall = t.sy > 26 && rand() < 0.45;
      if (tall) {
        const h = Math.min(t.sy * 0.5, 24), side = (rand() < 0.5 ? -1 : 1) * width * 0.3, y = t.y + t.sy * 0.45;
        const px = x + (alongX ? 0 : side), pz = z + (alongX ? side : 0);
        signs.add(px, y, pz, face, h / 4, h, signUv(k), true);
        glows.push({ x: px, y, z: pz, size: h * 0.42, sizeY: h * 0.8, rgb });
      } else {
        const w = Math.min(width * 0.86, 17), y = t.y + Math.min(t.sy * 0.6, 9 + rand() * 7);
        signs.add(x, y, z, face, w, w / 4, signUv(k));
        glows.push({ x, y, z, size: w * 0.8, sizeY: w * 0.42, rgb });
      }
    }
  }
}

// Store reklametavler på stolper langs veien, skrått mot trafikken.
function billboards({ track }, blocks, reserved, signs, glows, out) {
  const spots = [];
  alongRoad(track, 96, 31, 50).forEach((t, k) => {
    if (blocks(t.x, t.z, 5) || roadDistance(t.x, t.z) < track.wallLat + 8 || reserved.some((s) => Math.hypot(s.x - t.x, s.z - t.z) < s.r + 7)) return;
    const p = track.pts[t.i];
    const fx = -p.nx * t.side * 0.55 - p.tx * 0.84, fz = -p.nz * t.side * 0.55 - p.tz * 0.84; // mot den som kommer kjørende
    const face = Math.atan2(-fz, fx);
    spots.push({ x: t.x, y: t.y, z: t.z, rot: face });
    signs.add(t.x + Math.cos(face) * 0.5, t.y + 8.6, t.z - Math.sin(face) * 0.5, face, 9, 9, posterUv(k % 4));
    glows.push({ x: t.x, y: t.y + 8.6, z: t.z, size: 10, rgb: hexRgb(POSTERS[k % 4][3]).map((v) => v * 0.3) });
  });
  const geo = assemble([rod([-0.2, -1, 2.6], [-0.2, 4.5, 2.6], 0.24, STEEL), rod([-0.2, -1, -2.6], [-0.2, 4.5, -2.6], 0.24, STEEL), box(0.6, 9.7, 9.7, 0, 8.6, 0, DARK), box(0.75, 0.22, 9.9, 0.05, 3.75, 0, [1, 1, 1], 1.5), box(0.75, 0.22, 9.9, 0.05, 13.45, 0, [1, 1, 1], 1.5)]);
  instancedCells(spots, geo, glowMaterial(), placer(), null, out);
}

// ---- Langs veien ----

// Lysbånd: en lav neonlist på hver side av veien og et mykt lysskjær på bakken innenfor og utenfor den.
function lightRibbons({ track }, out) {
  const tone = (i, side) => { const f = 0.5 + 0.5 * Math.sin((i / track.count) * Math.PI * 2 * 5 + (side > 0 ? 0 : Math.PI)); return mix(PINK, CYAN, smooth(0.25, 0.75, f)); };
  const hw = (p) => p.hw - track.halfWidth;
  const wall = track.wallLat + 2.2;
  const rail = roadRibbon(track, (p) => Math.max(wall, 23.2 + hw(p)), (p) => Math.max(wall, 23.2 + hw(p)) + 0.45, 0.5, 1, tone);
  out.add(new THREE.Mesh(rail, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false })));
  const spill = roadRibbon(track, (p) => p.hw + 2, (p) => p.hw + 22, 0.16, 8, (i, side, f) => {
    const g = Math.max(0, 1 - Math.abs(f - 0.51) / 0.5) ** 1.8;
    return tone(i, side).map((v) => v * g * 0.22);
  });
  const mesh = new THREE.Mesh(spill, new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  out.add(mesh);
}

// Gatelykter med arm mot veien, parklys og runde neontrær i det grønne beltet.
function streetFurniture(ctx, blocks, reserved, out, glows) {
  const { track, rand } = ctx;
  const place = placer(), mat = glowMaterial();
  const free = (t, r) => !reserved.some((s) => Math.hypot(s.x - t.x, s.z - t.z) < s.r + r);
  const lamp = assemble([cyl(0.13, 0.2, 9.4, 0, 4.2, 0, STEEL, 0, 6), rod([0, 8.8, 0], [2.6, 9.4, 0], 0.1, STEEL), box(1.7, 0.2, 0.55, 2.9, 9.35, 0, STEEL), box(1.5, 0.12, 0.45, 2.9, 9.2, 0, [1, 0.82, 0.55], 2.4), box(0.5, 1, 0.5, 0, 0.3, 0, CONCRETE), box(0.09, 3.2, 0.09, 0.2, 3.4, 0, CYAN, 1.4)]);
  const lamps = alongRoad(track, 36, 27.4, 8).filter((t) => roadDistance(t.x + Math.cos(t.rot) * 3.7, t.z - Math.sin(t.rot) * 3.7) > track.wallLat + 2 && free(t, 1));
  instancedCells(lamps, lamp, mat, place, null, out, { shadow: false, thin: false });
  for (const t of lamps) {
    const x = t.x + Math.cos(t.rot) * 2.9, z = t.z - Math.sin(t.rot) * 2.9;
    glows.push({ x, y: t.y + 9.1, z, size: 5, rgb: [0.72, 0.46, 0.2] });
  }

  // Pullerter med lysring helt inne ved lysbåndet: tett rytme gir fartsfølelse.
  const post = assemble([cyl(0.2, 0.26, 1.2, 0, 0.45, 0, [0.4, 0.4, 0.5], 0, 8), cyl(0.27, 0.27, 0.34, 0, 0.88, 0, [1, 1, 1], 1.9, 8)]);
  const posts = alongRoad(track, 12, 24.4, 4);
  instancedCells(posts, post, mat, place, (t, c) => c.setRGB(...((t.i / 40) % 2 < 1 ? CYAN : PINK)), out, { shadow: false });

  // Trær med lyslenker i krona.
  const crown = assemble([cyl(0.16, 0.24, 2.6, 0, 1.1, 0, [0.12, 0.07, 0.05], 0, 6),
    ...[[0, 3.6, 0, 1.7], [0.9, 3, 0.5, 1.1], [-0.8, 3.1, -0.6, 1.2]].map(([x, y, z, r]) => part(new THREE.IcosahedronGeometry(r, 1).translate(x, y, z), [0.1, 0.36, 0.17], 0.1)),
    ...Array.from({ length: 11 }, (_, k) => { const a = k * 2.4, e = -0.5 + (k / 11) * 1.9, r = 1.85; return part(new THREE.TetrahedronGeometry(0.17, 0).translate(Math.cos(a) * Math.cos(e) * r, 3.5 + Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r), [1, 0.8, 0.45], 2.4); })]);
  const trees = [];
  for (let k = 0; k < 2200 && trees.length < 300; k++) {
    const p = track.pts[Math.floor(rand() * track.count)], lat = (rand() < 0.5 ? -1 : 1) * (track.wallLat + 6.5 + rand() ** 1.6 * 34);
    const x = p.x + p.nx * lat, z = p.z + p.nz * lat, y = groundHeight(x, z);
    if (roadDistance(x, z) < track.wallLat + 6 || y < ctx.levels.water + 1 || !free({ x, z }, 2) || blocks(x, z, -4) || trees.some((t) => Math.hypot(t.x - x, t.z - z) < 5)) continue;
    trees.push({ x, y: y - 0.1, z, rot: rand() * 6.3, s: 1 + rand() * 0.8, shade: rand() });
  }
  instancedCells(trees, crown, glowMaterial({ flatShading: true, roughness: 0.9 }), place, (t, c) => (t.shade < 0.22 ? c.setRGB(2.6, 0.5, 1.5) : c.setRGB(0.7 + t.shade * 0.6, 1, 0.8)), out, { shadow: false });

  // Kiosker med markise og disk, vendt mot veien.
  const kiosk = assemble([box(3.6, 3, 5, 0, 1.3, 0, [0.16, 0.12, 0.24]), box(0.1, 1.3, 4, 1.82, 1.9, 0, [1, 0.72, 0.36], 1.5), box(0.7, 0.12, 4.4, 2.1, 1.15, 0, CONCRETE), box(3.9, 0.3, 5.3, 0, 2.95, 0, DARK),
    ...Array.from({ length: 6 }, (_, k) => part(new THREE.BoxGeometry(1.5, 0.1, 0.84).rotateZ(-0.35).translate(2.4, 2.75, -2.1 + k * 0.84), k % 2 ? [0.85, 0.85, 0.85] : [0.85, 0.06, 0.3], 0.35))]);
  const kiosks = alongRoad(track, 128, 28.5, 70).filter((t, k) => k % 3 !== 1 && roadDistance(t.x, t.z) > track.wallLat + 5 && !blocks(t.x, t.z, 0) && free(t, 4));
  instancedCells(kiosks, kiosk, mat, place, null, out);
  for (const t of kiosks) glows.push({ x: t.x + Math.cos(t.rot) * 2.6, y: t.y + 1.8, z: t.z - Math.sin(t.rot) * 2.6, size: 6, rgb: [0.6, 0.36, 0.14] });
  return kiosks;
}

// Portaler av neon over veien. Beina står godt utenfor kjørebanen, og buen ligger høyt over både biler og kamera.
function gates({ track }, reserved, out, glows) {
  const { pts, count } = track;
  const feet = 26.5, H = 24, shape = [];
  const spots = [];
  for (let i = 60; i < count - 45; i += 5) {
    const p = pts[i];
    if (p.deck > 0.05 || inTunnel(track, p.s, 60) || track.zones.some((z) => p.s > z.s0 - 50 && p.s < z.s1 + 50) || spots.some((s) => Math.abs(s.i - i) < 95)) continue;
    let bend = 0;
    for (let o = -14; o <= 14; o++) bend = Math.max(bend, Math.abs(pts[(i + o + count) % count].tx * p.tz - pts[(i + o + count) % count].tz * p.tx));
    const ok = [-1, 1].every((sd) => {
      const x = p.x + p.nx * sd * feet, z = p.z + p.nz * sd * feet;
      return roadDistance(x, z) > track.wallLat + 2.5 && !reserved.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + 3);
    });
    if (bend < 0.16 && ok) spots.push({ i, x: p.x, y: groundHeight(p.x, p.z), z: p.z, rot: -Math.atan2(p.tz, p.tx), rgb: [CYAN, PINK, AMBER, VIOLET][spots.length % 4] });
  }
  for (const [off, r] of [[0, 0.5], [1.6, 0.28], [-1.6, 0.28]]) {
    const pt = (k) => { const a = (k / 20) * Math.PI; return [off, Math.sin(a) ** 0.72 * (H - Math.abs(off)), Math.cos(a) * feet]; };
    for (let k = 0; k < 20; k++) shape.push(rod(pt(k), pt(k + 1), r, off ? [1, 1, 1] : STEEL, off ? 1.15 : 0, 6));
  }
  for (const sd of [-1, 1]) shape.push(box(5, 8, 2.4, 0, -2.4, sd * feet, CONCRETE), box(5.1, 0.3, 2.5, 0, 1.4, sd * feet, [1, 1, 1], 1.4));
  instancedCells(spots, assemble(shape), glowMaterial(), placer(), (t, c) => c.setRGB(...t.rgb), out, { shadow: false });
  for (const t of spots) for (let k = 1; k < 10; k++) {
    const a = (k / 10) * Math.PI, w = Math.cos(a) * feet;
    glows.push({ x: t.x + Math.sin(t.rot) * w, y: t.y + Math.sin(a) ** 0.72 * H, z: t.z + Math.cos(t.rot) * w, size: 7, rgb: t.rgb.map((v) => v * 0.28) });
  }
}

// Gatelys og bakluktene i byens rutenett utenfor banen: bare glorier.
function cityLights({ track, cx, cz, inner, rand, levels }, glows) {
  const n = Math.ceil(inner / BLOCK);
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const x = (Math.round(cx / BLOCK) + i + 0.5) * BLOCK, z = (Math.round(cz / BLOCK) + j + 0.5) * BLOCK, y = groundHeight(x, z);
    if (roadDistance(x, z) < track.wallLat + 14 || y < levels.water + 1) continue;
    glows.push({ x, y: y + 6, z, size: 7, rgb: rand() < 0.75 ? [0.85, 0.5, 0.2] : [0.4, 0.65, 0.95] });
    for (let k = 0; k < 3; k++) { // biler i gatene
      const o = (rand() - 0.5) * BLOCK, w = rand() < 0.5, px = x + (w ? o : 2.5), pz = z + (w ? 2.5 : o);
      if (roadDistance(px, pz) > track.wallLat + 10) glows.push({ x: px, y: groundHeight(px, pz) + 1, z: pz, size: 2.6, rgb: rand() < 0.5 ? [0.9, 0.1, 0.06] : [0.8, 0.8, 0.7] });
    }
  }
}

// ---- Motivene ----

// Pariserhjulet ved havna: fast stativ og et hjul som går sakte rundt.
function ferrisWheel(site, out, glows) {
  const R = 30, hub = R + 7;
  const legs = [-4, 4].flatMap((z) => [-13, 13].map((x) => rod([x, -5, z * 1.6], [0, hub, z], 0.6, [0.6, 0.62, 0.75], 0.12, 8)));
  const base = new THREE.Mesh(assemble([...legs, box(34, 5, 17, 0, -2.2, 0, CONCRETE), box(34.4, 0.35, 17.4, 0, 0.35, 0, PINK, 1.5), box(7, 3.4, 4, 12, 2, 6.4, [0.16, 0.12, 0.24]), box(5, 1.4, 0.1, 12, 2.4, 8.46, AMBER, 1.5)]), glowMaterial());
  const parts = [part(new THREE.CylinderGeometry(1.6, 1.6, 9, 16).rotateX(Math.PI / 2), PINK, 1)];
  const spokes = 16, at = (k, r, z) => [Math.cos((k / spokes) * Math.PI * 2) * r, Math.sin((k / spokes) * Math.PI * 2) * r, z];
  for (let k = 0; k < spokes; k++) {
    for (const z of [-2.6, 2.6]) parts.push(rod(at(k, 1, z), at(k, R, z), 0.16, k % 2 ? CYAN : PINK, 1.3, 4), rod(at(k, R, z), at(k + 1, R, z), 0.3, VIOLET, 1.6, 5), rod(at(k, R * 0.55, z), at(k + 1, R * 0.55, z), 0.14, CYAN, 1.2, 4));
    const [x, y] = at(k, R, 0);
    parts.push(part(new THREE.SphereGeometry(1.8, 8, 6).translate(x, y, 0), NEON[k % NEON.length], 0.55), ball(0.45, x, y, 3, [1, 0.9, 0.7], 2.4, 6), ball(0.45, x, y, -3, [1, 0.9, 0.7], 2.4, 6));
  }
  const wheel = new THREE.Mesh(assemble(parts), glowMaterial());
  wheel.position.y = hub;
  wheel.userData.moves = true; // resten av banen står stille (se panes.js)
  const group = new THREE.Group();
  group.add(base, wheel);
  group.position.set(site.x, site.y, site.z);
  group.rotation.y = site.face + Math.PI / 2 + 0.35; // hjulskiva vender mot veien
  out.add(group);
  glows.push({ x: site.x, y: site.y + hub, z: site.z, size: 44, rgb: [0.3, 0.08, 0.36] }, { x: site.x, y: site.y + 2, z: site.z, size: 26, sizeY: 9, rgb: [0.4, 0.08, 0.24] });
  return wheel;
}

// Nordlystårnet: byens høyeste, med lysende ringer og en krone som synes fra hele banen.
function skyTower(site, out, glows) {
  const parts = [cyl(15, 17, 9, 0, 1, 0, CONCRETE, 0, 24), cyl(15.4, 15.4, 0.5, 0, 5.2, 0, CYAN, 1.6, 24), cyl(4, 8.5, 118, 0, 62, 0, [0.2, 0.22, 0.34], 0.1, 12)];
  for (let k = 0; k < 9; k++) { const y = 16 + k * 11, r = 8.5 - (y - 3) * 0.038 + 0.5; parts.push(cyl(r, r, 0.7, 0, y, 0, mix(CYAN, PINK, k / 8), 1.7, 20)); }
  for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; parts.push(rod([Math.cos(a) * 8.6, 4, Math.sin(a) * 8.6], [Math.cos(a) * 4.2, 118, Math.sin(a) * 4.2], 0.22, VIOLET, 1.5, 4)); }
  parts.push(cyl(14, 5, 7, 0, 122, 0, [0.16, 0.17, 0.28], 0, 28), cyl(14.2, 14.2, 2.2, 0, 126.6, 0, [1, 0.8, 0.5], 1.5, 28), cyl(14.6, 14.6, 0.6, 0, 128.3, 0, PINK, 1.8, 28), cyl(6, 13, 4, 0, 130.5, 0, [0.16, 0.17, 0.28], 0, 28), cyl(6.2, 6.2, 0.6, 0, 132.6, 0, CYAN, 1.8, 20), cyl(0.3, 1.6, 42, 0, 153, 0, [0.7, 0.75, 1], 0.5, 8), ball(1, 0, 174.5, 0, RED, 2.5, 8));
  const m = new THREE.Mesh(assemble(parts), glowMaterial());
  m.position.set(site.x, site.y - 1, site.z);
  out.add(m);
  glows.push({ x: site.x, y: site.y + 126, z: site.z, size: 46, sizeY: 28, rgb: [0.42, 0.16, 0.34] }, { x: site.x, y: site.y + 174, z: site.z, size: 11, rgb: [1, 0.12, 0.08], blink: 2 }, { x: site.x, y: site.y + 60, z: site.z, size: 24, sizeY: 80, rgb: [0.06, 0.12, 0.26] });
}

// Lyskastere som sveiper over himmelen fra noen av takene.
function searchlights(lots, out) {
  const cone = new THREE.CylinderGeometry(17, 0.8, 420, 14, 1, true).translate(0, 210, 0);
  const n = cone.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const v = Math.max(0, 1 - cone.attributes.position.getY(i) / 420) ** 1.5 * 0.16; col.set([v * 0.75, v * 0.85, v * 1.25], i * 3); }
  cone.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const tall = lots.filter((t) => t.d > 90 && t.sy > 50).sort((a, b) => b.sy - a.sy);
  return [0, 1, 2, 3].map((k) => tall[Math.floor((k * tall.length) / 5)]).filter(Boolean).map((t) => {
    const m = new THREE.Mesh(cone, mat);
    m.position.set(t.x, t.y + t.sy, t.z);
    m.userData.moves = true;
    out.add(m);
    return m;
  });
}

// Båter med lanterner i havna og kanalen.
function boats({ track, cx, cz, inner, rand, levels }, out, glows) {
  const hull = new THREE.Shape([[-5, -1.7], [3, -1.7], [6, 0], [3, 1.7], [-5, 1.7]].map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = assemble([part(new THREE.ExtrudeGeometry(hull, { depth: 1.6, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, -0.5, 0), [0.5, 0.52, 0.62]), box(4.4, 1.5, 2.4, -1.4, 1.8, 0, [0.7, 0.7, 0.8]), box(4.5, 0.6, 2.5, -1.4, 2, 0, [1, 0.75, 0.4], 1.4), box(9, 0.12, 3.55, -0.6, 0.75, 0, CYAN, 1.3), rod([0.6, 2, 0], [0.6, 5.5, 0], 0.07, STEEL), ball(0.2, 0.6, 5.6, 0, [1, 1, 1], 2.5, 6)]);
  const items = [];
  for (let k = 0; k < 900 && items.length < 26; k++) {
    const x = cx + (rand() * 2 - 1) * inner * 0.8, z = cz + (rand() * 2 - 1) * inner * 0.8;
    if (roadDistance(x, z) < track.wallLat + 12 || [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]].some(([a, b]) => groundHeight(x + a, z + b) > levels.water - 1.4)) continue;
    items.push({ x, y: levels.water, z, rot: (rand() < 0.5 ? 0 : Math.PI) + (rand() - 0.5) * 0.7, s: 1 + rand() * 0.9 });
  }
  instancedCells(items, geo, glowMaterial(), placer(), null, out, { shadow: false });
  for (const t of items) glows.push({ x: t.x, y: t.y + 1.6 * t.s, z: t.z, size: 9 * t.s, sizeY: 5 * t.s, rgb: [0.3, 0.3, 0.26] });
}

export default {
  sunDir: MOON.toArray(),
  ownSky: true, // egen kuppel med lysforurensning og skyer
  sky: [[0, '#090b1e'], [0.6, '#1d1540'], [1, '#5a2a5e']],
  env: { horizon: [0.62, 0.3, 0.62], zenith: [0.1, 0.13, 0.36], below: [0.1, 0.08, 0.16] },
  fog: { color: 0x2c1a48, near: 220, far: 2300 }, // fiolett dis fra bylysene
  hemi: { sky: 0xb4b0ee, ground: 0x7a4a86, intensity: 1.75 }, // natt er stemning, ikke mørke: veien og truckene skal synes godt
  sunColor: 0xc3ccff,
  sunIntensity: 1.8,
  sunGlow: 0x3a3f70,
  exposure: 1.15,
  road: { asphalt: 0x4a4c5e, dust: 0x35344a, dustAmount: 0.15, shoulder: 0x2c2c3c, line: 0xf2fbff, curbA: 0xff2f86, curbB: 0x2fdcff, wet: 0.4, glow: 0.8 },
  water: null, // havna har sitt eget vann (se harbourWater)
  groundColor,
  decorate(ctx) {
    const { track, group, levels, rand } = ctx;
    const blocks = sightLines(track), glows = [], signs = signBuilder();
    sky(ctx, group);
    const water = harbourWater(ctx, group);
    // Pariserhjulet helst ved vannet, tårnet der det ruver rett fram fra veien.
    const shore = (x, z) => [60, 100].some((r) => [0, 1, 2, 3, 4, 5].some((k) => groundHeight(x + Math.cos(k * 1.05) * r, z + Math.sin(k * 1.05) * r) < levels.water));
    const dry = (x, z) => groundHeight(x, z) > levels.water + 2;
    const [wheelSite] = prominentSites(ctx, blocks, [{ r: 19, minD: 52, maxD: 125 }], { ok: (x, z) => dry(x, z) && shore(x, z), maxRise: 14 });
    const [tower] = prominentSites(ctx, blocks, [{ r: 18, minD: 62, maxD: 170 }], { ok: (x, z) => dry(x, z) && (!wheelSite || Math.hypot(x - wheelSite.x, z - wheelSite.z) > 150), maxRise: 14 });
    const reserved = [wheelSite, tower].filter(Boolean);
    const wheel = wheelSite && ferrisWheel(wheelSite, group, glows);
    if (tower) skyTower(tower, group, glows);
    const lots = buildings(ctx, blocks, reserved, group, glows);
    facadeSigns(ctx, lots, signs, glows);
    billboards(ctx, blocks, reserved, signs, glows, group);
    lightRibbons(ctx, group);
    const kiosks = streetFurniture(ctx, blocks, reserved, group, glows);
    for (const t of kiosks) signs.add(t.x + Math.cos(t.rot) * 1.9, t.y + 3.9, t.z - Math.sin(t.rot) * 1.9, t.rot, 5, 1.25, signUv([1, 9, 10, 4][Math.floor(rand() * 4)]));
    gates(ctx, reserved, group, glows);
    cityLights(ctx, glows);
    boats(ctx, group, glows);
    group.add(signs.mesh());
    const beams = searchlights(lots, group), shine = halos(glows, 1500);
    group.add(shine);
    return {
      update: (dt, t) => {
        water.value = t;
        shine.userData.tick(t);
        if (wheel) wheel.rotation.z = t * 0.12;
        for (let k = 0; k < beams.length; k++) beams[k].rotation.set(0.45 * Math.sin(t * 0.21 + k * 1.7), 0, 0.5 * Math.cos(t * 0.17 + k * 2.3));
      },
    };
  },
};
