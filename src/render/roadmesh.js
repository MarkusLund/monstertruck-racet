// Veien: asfalt, oppmerking og kantstein i én sammenhengende mesh (alt mønster regnes i shaderen fra sideforskyvning og avstand,
// så det er skarpt på nært hold og rolig på avstand), pluss veiskulder, felt med annet underlag (track.surfaces), ramper og boost-pads.
// Alle flatene følger groundHeight + brodekket både på langs og på tvers, akkurat som fysikken.
import * as THREE from 'three';
import { SPACING, posAt, halfWidthAt, wrapS, rampHeight } from '../sim/track.js';
import { groundHeight, roadY } from '../sim/terrain.js';
import { DIRT } from '../sim/surfaces.js';
import { PAD_LENGTH, PAD_HALF_WIDTH } from '../sim/pads.js';
import { tunnelLight } from './tunnelmesh.js';
import { tileNoise, mulberry, clamp01, mix, mergeGeometries } from './scenery-util.js';

const COLS = 12; // delinger på tvers av asfalten
const CURB = 1.4; // kantsteinens bredde
const ROAD_LIFT = 0.04;
// Kantsteinens tverrsnitt: [avstand fra asfaltkanten, høyde over bakken]. Ytterkanten går ned i bakken, så den ser støpt ut.
const CURB_PROFILE = [[0, ROAD_LIFT], [0.22, 0.13], [0.95, 0.17], [1.25, 0.12], [CURB, -0.2]];
const SHOULDER = [[1.15, 0.02], [2, 0.05], [3.2, 0.07], [4.8, 0.05]]; // veiskulderen: [avstand fra asfaltkanten, løft]

const hex = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };

// Fargene på veien: det biomet oppgir i visual.road, og ellers avledet av bakkefargen rett ved veien.
function roadLook(visual) {
  const r = visual.road ?? {};
  const tint = Array.from({ length: 4 }, () => ({ a: 0, b: 0 }));
  const near = visual.groundColor({ h: 0, rel: 0, grade: 0.05, cav: 0, wob: 0, patch: 0.5, road: 0, water: -40, x: 0, z: 0, tint });
  const ground = near.map((v) => v * 0.85);
  const gravel = mix(ground, [0.3, 0.28, 0.25], 0.55);
  return {
    ground,
    asphalt: hex(r.asphalt ?? 0x74767c),
    dust: r.dust === undefined ? gravel : hex(r.dust),
    dustAmount: r.dustAmount ?? 0.35,
    shoulder: r.shoulder === undefined ? gravel : hex(r.shoulder),
    line: hex(r.line ?? 0xf4f2ea),
    curbA: hex(r.curbA ?? 0xe2331f), curbB: hex(r.curbB ?? 0xf3f1ec),
    wet: r.wet ?? 0, glow: r.glow ?? 0,
  };
}

// Tekstur med tre uavhengige lag i fargekanalene: R = korn i asfalten, G = sprekker og fuger, B = store, myke flekker.
let grain = null;
function grainTexture() {
  if (grain) return grain;
  const S = 512, rand = mulberry(4711);
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  g.lineCap = 'round';
  // Sprekkene tegnes ni ganger (forskjøvet én rute hver vei), så mønsteret går sømløst over kantene.
  for (let i = 0; i < 9; i++) {
    let x = rand() * S, y = rand() * S;
    const pts = [[x, y]], a = rand() * 6.3;
    for (let k = 0; k < 9; k++) { x += Math.cos(a) * 16 + (rand() - 0.5) * 22; y += Math.sin(a) * 16 + (rand() - 0.5) * 22; pts.push([x, y]); }
    g.strokeStyle = `rgba(255,255,255,${0.35 + rand() * 0.5})`;
    g.lineWidth = 0.8 + rand() * 1.2;
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        g.beginPath();
        pts.forEach(([px, py], k) => (k ? g.lineTo(px + ox, py + oy) : g.moveTo(px + ox, py + oy)));
        g.stroke();
      }
    }
  }
  const cracks = g.getImageData(0, 0, S, S).data;
  const soft = tileNoise(S, rand, [[3, 0.4], [6, 0.3], [12, 0.2], [24, 0.1]]);
  const d = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    const v = rand();
    d[i * 4] = 128 + (rand() - 0.5) * 90 + (v > 0.965 ? 85 : v < 0.06 ? -75 : 0); // lyse steinkorn og mørke porer
    d[i * 4 + 1] = cracks[i * 4];
    d[i * 4 + 2] = clamp01((soft[i] - 0.5) * 2.2 + 0.5) * 255;
    d[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(d, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  grain = t;
  return t;
}

// Nett med faste rader langs banen: vertex(i, k) gir { x, y, z } + verdiene til de egne attributtene (attrs: navn -> antall tall).
function grid(rows, cols, vertex, attrs) {
  const pos = new Float32Array(rows * cols * 3), index = [];
  const data = Object.fromEntries(Object.entries(attrs).map(([k, n]) => [k, new Float32Array(rows * cols * n)]));
  for (let i = 0; i < rows; i++) {
    for (let k = 0; k < cols; k++) {
      const v = i * cols + k, o = vertex(i, k);
      pos[v * 3] = o.x; pos[v * 3 + 1] = o.y; pos[v * 3 + 2] = o.z;
      for (const name in data) data[name].set(o[name], v * attrs[name]);
      if (i < rows - 1 && k < cols - 1) index.push(v, v + 1, v + cols, v + cols, v + 1, v + cols + 1); // lat mot høyre, s framover: normalen peker opp
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  for (const name in data) g.setAttribute(name, new THREE.BufferAttribute(data[name], attrs[name]));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// Hvor rampen eller underlaget går over veikanten, åpnes kantsteinen. open[side][i] = 0..1 (side 0 = venstre).
function curbOpenings(track) {
  const { count, pts } = track;
  const open = [new Float32Array(count), new Float32Array(count)];
  for (const f of track.surfaces ?? []) {
    for (let s = f.s0; s < f.s1; s += SPACING) {
      const i = Math.round(wrapS(track, s) / SPACING) % count, hw = pts[i].hw;
      if (f.kind === DIRT && f.lat1 > hw + 1.5) open[1][i] = 1;
      if (f.kind === DIRT && f.lat0 < -hw - 1.5) open[0][i] = 1;
    }
  }
  return open;
}

// Sporet bilene følger: ut mot yttersiden før svingen og inn mot innersiden i den, jevnet kraftig ut.
function racingLine(track) {
  const { pts, count } = track;
  let line = Float32Array.from(pts, (p, i) => {
    const q = pts[(i + 5) % count], o = pts[(i - 5 + count) % count];
    const k = Math.atan2(o.tx * q.tz - o.tz * q.tx, o.tx * q.tx + o.tz * q.tz) / (10 * SPACING); // positiv = høyresving
    return Math.max(-1, Math.min(1, k * 55)) * (p.hw - 3.4);
  });
  const R = 12;
  for (let pass = 0; pass < 3; pass++) {
    const src = line;
    let sum = 0;
    for (let o = -R; o <= R; o++) sum += src[(o + count) % count];
    line = Float32Array.from(src, (_, i) => {
      const v = sum / (2 * R + 1);
      sum += src[(i + R + 1) % count] - src[(i - R + count) % count];
      return v;
    });
  }
  return line;
}

function roadGeometry(track) {
  const { pts, count } = track;
  const open = curbOpenings(track), line = racingLine(track);
  const C = CURB_PROFILE.length, light = pts.map((p) => tunnelLight(track, p.s));
  const cols = COLS + 1 + 2 * (C - 1);
  const g = grid(count + 1, cols, (i, k) => {
    const j = i % count, p = pts[j];
    let lat, h = ROAD_LIFT, op = 0;
    if (k < C - 1 || k > cols - C) {
      const side = k < C - 1 ? 0 : 1, [e, y] = CURB_PROFILE[side ? k - (cols - C) : C - 1 - k];
      op = open[side][j];
      lat = (side ? 1 : -1) * (p.hw + e);
      h = op ? -0.12 : y; // åpning: kantsteinen forsvinner under jordveien
    } else lat = -p.hw + ((k - (C - 1)) / COLS) * 2 * p.hw;
    const x = p.x + p.nx * lat, z = p.z + p.nz * lat;
    return { x, y: roadY(track, p.s, x, z) + h, z, road: [lat, i * SPACING, p.hw, line[j]], open: [op, light[j].dark, light[j].warm] };
  }, { road: 4, open: 3 });
  // Første og siste rad er samme sted: felles normaler, så det ikke synes noen skjøt ved start/mål.
  const n = g.attributes.normal, last = count * cols;
  for (let k = 0; k < cols; k++) {
    const v = new THREE.Vector3(n.getX(k) + n.getX(last + k), n.getY(k) + n.getY(last + k), n.getZ(k) + n.getZ(last + k)).normalize();
    n.setXYZ(k, v.x, v.y, v.z);
    n.setXYZ(last + k, v.x, v.y, v.z);
  }
  return g;
}

// Setter egne GLSL-biter inn i MeshStandardMaterial, så lys, skygger, tåke og refleksjoner blir som ellers.
function patch(mat, { uniforms, vertPars, vert, pars, color, rough, emissive = '', key }) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${vertPars}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${vert}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${pars}\nfloat roughOut = 0.9;`)
      .replace('#include <map_fragment>', color)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughOut;\n${rough ?? ''}`)
      .replace('#include <emissivemap_fragment>', emissive)
      // Lav sol gir ellers et utbrent, hvitt felt midt i synsfeltet: gjenskinnet flater ut i stedet for å gå mot hvitt.
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float spMax = max(max(reflectedLight.directSpecular.r, reflectedLight.directSpecular.g), reflectedLight.directSpecular.b);
        reflectedLight.directSpecular *= 0.5 / (1.0 + 3.0 * spMax);`);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

const v3 = (a) => ({ value: new THREE.Vector3(...a) });

function roadMaterial(track, look) {
  const { length } = track;
  const period = (m) => (Math.PI * 2) / (length / Math.round(length / m)); // hele perioder rundt banen, så ingenting brytes ved streken
  const start = track.pts[0].hw;
  return patch(new THREE.MeshStandardMaterial({ map: grainTexture(), metalness: 0 }), {
    key: 'vei',
    uniforms: {
      asphalt: v3(look.asphalt), dust: v3(look.dust), lineCol: v3(look.line), curbA: v3(look.curbA), curbB: v3(look.curbB),
      look: { value: new THREE.Vector4(look.dustAmount, look.wet, look.glow, start) }, len: { value: length },
      dash: { value: period(12) }, block: { value: period(8) },
    },
    vertPars: 'attribute vec4 road; attribute vec3 open; varying vec4 vRoad; varying vec3 vOpen;',
    vert: 'vRoad = road; vOpen = open;',
    pars: `varying vec4 vRoad; varying vec3 vOpen; // vOpen: åpning i kantsteinen, mørke og lampelys i tunneler
      uniform vec3 asphalt, dust, lineCol, curbA, curbB; uniform vec4 look; uniform float len, dash, block;
      vec3 glowOut = vec3(0.0);
      float band(float x, float half_, float w) { return 1.0 - smoothstep(half_ - w, half_ + w, abs(x)); } // stripe med bløt kant (w = pikselbredden)
      float wave(float a) { float s = sin(a), w = max(fwidth(a), 1e-4); return clamp(s / w * 0.8 + 0.5, 0.0, 1.0); }`,
    color: `
      float lat = vRoad.x, s = vRoad.y, hw = vRoad.z, e = abs(lat) - hw;
      float pl = max(fwidth(lat), 0.012), ps = max(fwidth(s), 0.012);
      vec2 uv = vec2(lat, s) / 9.0;
      vec4 near = texture2D(map, uv);
      vec4 far = texture2D(map, uv * 0.137 + 0.31);
      float big = texture2D(map, vec2(lat * 0.011 + 0.2, s * 0.0043)).b;
      // Asfalt: korn, store fargeflekker, tettede sprekker, og en langsgående skjøt i midten.
      float grit = near.r * 0.6 + texture2D(map, uv * 3.1).r * 0.4;
      vec3 col = asphalt * (0.5 + grit * 0.78) * (0.78 + far.b * 0.26 + big * 0.2);
      float crack = max(near.g * smoothstep(0.45, 0.75, far.b), far.g * 0.35);
      col *= 1.0 - crack * 0.55;
      // Slitte, bløte hjulspor: to blankslitte spor midt i hver retning, og mørk gummi der bilene legger seg i svingene.
      float lane = abs(abs(lat) - hw * 0.47);
      float worn = exp(-pow((lane - 1.35) / 0.75, 2.0)) * (0.55 + 0.45 * big);
      col *= 1.0 + worn * 0.1;
      float turn = clamp(abs(vRoad.w) / 3.0, 0.0, 1.0);
      float rubber = (exp(-pow((abs(lat - vRoad.w) - 1.6) / 0.8, 2.0)) * (0.25 + 0.75 * turn)) * (0.35 + 0.65 * near.b) * smoothstep(1.4, 0.2, e + 1.4);
      col *= 1.0 - rubber * 0.42;
      roughOut = 0.9 - rubber * 0.2 - worn * 0.08;
      // Oppmerking: stiplet midtlinje og hele kantlinjer, slitt der det er mest trafikk.
      float paint = smoothstep(0.1, 0.42, near.r + big * 0.5 - crack * 0.6);
      float mark = band(lat, 0.13, pl) * wave(s * dash) + band(e + 0.42, 0.11, pl);
      // Startfelt: rutemønster over streken og ramme rundt hver startplass.
      float ds = s > len * 0.5 ? s - len : s;
      float grid = 0.0;
      if (abs(ds) < 14.0 && e < 0.0) {
        vec2 q = vec2(lat, ds) / 0.94;
        float chk = mod(floor(q.x + 40.0) + floor(q.y + 40.0), 2.0);
        chk = mix(chk, 0.5, clamp(pl * 1.2 + ps * 0.6 - 0.3, 0.0, 1.0));
        float zone = band(ds, 1.88, ps);
        col = mix(col, mix(vec3(0.025), lineCol, chk) * (0.8 + near.r * 0.35), zone * 0.94);
        roughOut = mix(roughOut, 0.6, zone);
        mark *= 1.0 - zone;
        float slot = abs(mod(lat + 2.5, 5.0) - 2.5);
        if (abs(lat) < 12.6) grid = max(band(slot - 2.15, 0.09, pl) * band(ds + 7.6, 2.6, ps), band(ds + 4.9, 0.11, ps) * step(slot, 2.24));
      }
      mark = clamp(max(mark, grid), 0.0, 1.0) * paint;
      col = mix(col, lineCol * (0.78 + near.r * 0.3), mark * 0.92);
      roughOut = mix(roughOut, 0.55, mark);
      glowOut = lineCol * mark * look.z;
      // Kantstein: malte blokker med mørk fuge imellom.
      float k = smoothstep(-pl, pl, e);
      if (k > 0.0) {
        float a = s * block, w = wave(a);
        float joint = 1.0 - smoothstep(0.0, 0.05 + ps * 0.6, abs(sin(a)) / block);
        vec3 cc = mix(curbA, curbB, w) * (0.74 + near.r * 0.4) * (0.86 + far.b * 0.22);
        cc *= 1.0 - joint * 0.35 * clamp(1.0 - ps, 0.0, 1.0);
        cc = mix(cc, asphalt * 0.5, near.g * 0.25);
        cc = mix(cc, dust * 0.8, smoothstep(1.05, 1.4, e) * 0.7);
        col = mix(col, cc, k);
        roughOut = mix(roughOut, 0.5, k);
        glowOut = mix(glowOut, cc * look.z * 0.7, k);
      }
      // Støv, sand eller snø som har lagt seg inn over kanten av asfalten.
      float drift = smoothstep(-2.6 - look.x * 5.0, 0.2, e - (1.0 - far.b) * 2.6 - (1.0 - near.b) * 1.2) * look.x * (1.0 - rubber * 0.6);
      col = mix(col, dust * (0.7 + near.r * 0.5), clamp(drift, 0.0, 0.9) * (1.0 - k * 0.55));
      // Vått føre: mørkere asfalt med blanke dammer i de lave flekkene.
      float pool = look.y * smoothstep(0.52 - look.y * 0.25, 0.8 - look.y * 0.25, far.b * 0.6 + big * 0.5);
      col *= 1.0 - look.y * 0.28 - pool * 0.3;
      roughOut = mix(roughOut * (1.0 - look.y * 0.35), 0.2, pool * (1.0 - k));
      if (vOpen.x > 0.02 && e > 0.0) discard;
      glowOut = glowOut + col * vec3(1.0, 0.78, 0.5) * vOpen.z * 0.5;
      col *= 1.0 - 0.72 * vOpen.y;
      diffuseColor.rgb = col;`,
    emissive: 'totalEmissiveRadiance += glowOut;',
  });
}

// Veiskulder: grus som starter ved kantsteinen og tones helt ut i bakken, så asfalten ikke ser ut som den ligger løst oppå.
function shoulder(track, look) {
  const { pts, count } = track;
  const n = SHOULDER.length, parts = [];
  for (const sg of [-1, 1]) {
    parts.push(grid(count + 1, n, (i, k) => {
      const p = pts[i % count], [e, h] = SHOULDER[sg > 0 ? k : n - 1 - k];
      const lat = sg * (p.hw + e), x = p.x + p.nx * lat, z = p.z + p.nz * lat;
      const a = p.deck > 0.05 ? 0 : 1 - (e - 1.15) / 3.65; // på broen er det ingen skulder
      return { x, y: groundHeight(x, z) + h, z, fade: [e, i * SPACING, a] };
    }, { fade: 3 }));
  }
  const mat = patch(new THREE.MeshStandardMaterial({ map: grainTexture(), metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), {
    key: 'skulder',
    uniforms: { gravel: v3(look.shoulder) },
    vertPars: 'attribute vec3 fade; varying vec3 vFade;', vert: 'vFade = fade;',
    pars: 'varying vec3 vFade; uniform vec3 gravel;',
    color: `
      vec4 t = texture2D(map, vFade.xy / 5.0), f = texture2D(map, vFade.xy * 0.021 + 0.4);
      float a = vFade.z + (t.b - 0.5) * 0.5 + (f.b - 0.5) * 0.7;
      diffuseColor.rgb = gravel * (0.55 + t.r * 0.8);
      diffuseColor.a = smoothstep(0.25, 0.75, a) * smoothstep(0.0, 0.12, vFade.z);`,
  });
  return decal(mergeGeometries(parts), mat);
}

function decal(geometry, material, order = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.receiveShadow = true;
  m.renderOrder = order;
  return m;
}

// Felt med gjørme, is, grus/sand og jord: ett nett per felt, slått sammen til én tegning. Kantene er ujevne og myke.
const PAD_EDGE = 1.1; // nettet stikker så langt utenfor selve feltet (kanten tones ut her)
function surfaceGeometry(track) {
  const parts = [];
  for (const f of track.surfaces ?? []) {
    const s0 = f.s0 - PAD_EDGE, s1 = f.s1 + PAD_EDGE;
    const rows = Math.max(3, Math.ceil((s1 - s0) / SPACING) + 1), w = f.lat1 - f.lat0 + 2 * PAD_EDGE, cols = Math.max(3, Math.ceil(w / 1.6) + 1);
    parts.push(grid(rows, cols, (i, k) => {
      const s = s0 + ((s1 - s0) * i) / (rows - 1), hw = halfWidthAt(track, s);
      const lat = f.lat0 - PAD_EDGE + (w * k) / (cols - 1);
      const p = posAt(track, s, lat);
      // Inne på asfalten ligger feltet tett på veien, over kantsteinen og utenfor litt høyere (bakkenettet er grovere).
      const lift = ROAD_LIFT + 0.03 + 0.15 * clamp01((Math.abs(lat) - hw + 0.8) / 0.8);
      return { x: p.x, y: (Math.abs(lat) < hw + 1.5 ? roadY(track, s, p.x, p.z) : groundHeight(p.x, p.z)) + lift, z: p.z, field: [s - f.s0, lat - f.lat0, f.s1 - f.s0, f.lat1 - f.lat0], kind: [f.kind, f.s0] };
    }, { field: 4, kind: 2 }));
  }
  return parts;
}

function surfaceMaterial(look, visual) {
  const c = visual.road?.surfaces ?? {}; // egne farger per slag: { 1: hex, 2: hex, 3: hex, 4: hex }
  const earth = mix(look.ground, [0.2, 0.115, 0.055], 0.75);
  return patch(new THREE.MeshStandardMaterial({ map: grainTexture(), metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), {
    key: 'underlag',
    uniforms: {
      mud: v3(c[1] === undefined ? [0.085, 0.05, 0.026] : hex(c[1])), ice: v3(c[2] === undefined ? [0.5, 0.72, 0.86] : hex(c[2])),
      sand: v3(c[3] === undefined ? mix(look.shoulder, [0.5, 0.38, 0.22], 0.6) : hex(c[3])), dirt: v3(c[4] === undefined ? earth : hex(c[4])),
    },
    vertPars: 'attribute vec4 field; attribute vec2 kind; varying vec4 vField; varying vec2 vKind;', vert: 'vField = field; vKind = kind;',
    pars: 'varying vec4 vField; varying vec2 vKind; uniform vec3 mud, ice, sand, dirt;',
    color: `
      vec2 q = vec2(vField.y, vField.x + vKind.y);
      vec4 t = texture2D(map, q / 6.0), f = texture2D(map, q * 0.031 + 0.17);
      float d = min(min(vField.x, vField.z - vField.x), min(vField.y, vField.w - vField.y)); // meter inn fra kanten
      float edge = d + (t.b - 0.5) * 1.5 + (f.b - 0.5) * 1.4;
      float a = smoothstep(-0.35, 0.55, edge) * smoothstep(-1.1, -0.7, d);
      // Hjulspor på langs gjennom feltet.
      float mid = abs(vField.y - vField.w * 0.5 + (f.b - 0.5) * 2.0);
      float rut = exp(-pow((mid - 1.6) / 0.55, 2.0));
      vec3 col;
      if (vKind.x < 1.5) {
        float pool = smoothstep(0.5, 0.72, f.b * 0.5 + t.b * 0.5 + rut * 0.2);
        col = mud * (0.6 + t.r * 0.7) * (1.0 - rut * 0.25) * (1.0 - pool * 0.45);
        roughOut = mix(0.62, 0.08, pool);
      } else if (vKind.x < 2.5) {
        float vein = max(t.g, texture2D(map, q / 13.0).g);
        col = ice * (0.72 + f.b * 0.4) + vein * 0.3 + smoothstep(0.6, 0.0, edge) * 0.35;
        roughOut = 0.07 + smoothstep(0.55, 0.8, t.b) * 0.3 + vein * 0.3;
        a *= 0.9;
      } else if (vKind.x < 3.5) {
        col = sand * (0.55 + t.r * 0.85) * (0.86 + f.b * 0.3) * (1.0 - rut * 0.2);
        roughOut = 0.96;
      } else {
        col = dirt * (0.6 + t.r * 0.7) * (0.8 + f.b * 0.4) * (1.0 - rut * 0.3);
        float strip = smoothstep(0.8, 0.2, mid) * smoothstep(0.45, 0.65, t.b);
        col = mix(col, dirt * vec3(0.75, 1.15, 0.6), strip * 0.4);
        roughOut = 0.95;
      }
      diffuseColor.rgb = col;
      diffuseColor.a = a;`,
  });
}

// Ramper: toppflaten følger nøyaktig samme høyde som fysikken (bakke + brodekke + rampeprofil), med tette sider og bakvegg.
function rampGeometry(track) {
  const pos = [], uv = [], index = [], side = [];
  const push = (x, y, z, u, v, w) => { pos.push(x, y, z); uv.push(u, v); side.push(w); return pos.length / 3 - 1; };
  const quad = (a, b, c, d) => index.push(a, b, c, c, b, d);
  for (const j of track.jumps) {
    const len = j.s1 - j.s0, rows = Math.max(4, Math.ceil(len / 1.2)), mid = halfWidthAt(track, (j.s0 + j.s1) / 2);
    const l0 = Math.max(-mid, j.lat0 ?? -mid), l1 = Math.min(mid, j.lat1 ?? mid), cols = Math.max(2, Math.ceil((l1 - l0) / 2));
    const at = (i, k) => {
      const s = j.s0 + (len * i) / rows, lat = l0 + ((l1 - l0) * k) / cols, p = posAt(track, s, lat);
      const g = roadY(track, s, p.x, p.z);
      return { x: p.x, z: p.z, g, y: g + 0.05 + rampHeight(j, i / rows), s: s - j.s0, lat: lat - l0 };
    };
    const top = [];
    for (let i = 0; i <= rows; i++) {
      top.push([]);
      for (let k = 0; k <= cols; k++) { const o = at(i, k); top[i].push(push(o.x, o.y, o.z, o.lat - (l1 - l0) / 2, len - o.s, l1 - l0)); }
    }
    for (let i = 0; i < rows; i++) for (let k = 0; k < cols; k++) quad(top[i][k], top[i][k + 1], top[i + 1][k], top[i + 1][k + 1]);
    // Vegg: øvre og nedre rekke med egne hjørner, så kanten blir skarp. side < 0 = vegg.
    const wall = (list) => {
      const v = list.map((o) => [push(o.x, o.g - 0.3, o.z, o.t, 0, -1), push(o.x, o.y, o.z, o.t, o.y - o.g, -1)]);
      for (let i = 0; i < v.length - 1; i++) quad(v[i][0], v[i + 1][0], v[i][1], v[i + 1][1]);
    };
    const alongside = (k) => Array.from({ length: rows + 1 }, (_, i) => { const o = at(i, k); return { ...o, t: o.s }; });
    wall(alongside(cols));
    wall(alongside(0).reverse());
    wall(Array.from({ length: cols + 1 }, (_, k) => { const o = at(rows, k); return { ...o, t: o.lat }; }).reverse());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('ruv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('wide', new THREE.Float32BufferAttribute(side, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function rampMaterial() {
  return patch(new THREE.MeshStandardMaterial({ map: grainTexture(), metalness: 0, side: THREE.DoubleSide }), {
    key: 'rampe', uniforms: {},
    vertPars: 'attribute vec2 ruv; attribute float wide; varying vec2 vR; varying float vW;', vert: 'vR = ruv; vW = wide;',
    pars: 'varying vec2 vR; varying float vW;',
    color: `
      vec4 t = texture2D(map, vR / 4.0);
      float pw = max(fwidth(vR.x) + fwidth(vR.y), 0.01);
      vec3 yellow = vec3(0.95, 0.52, 0.02), black = vec3(0.022);
      vec3 col;
      if (vW < 0.0) {
        float a = fract((vR.x + vR.y) / 1.8);
        col = mix(black, yellow, smoothstep(0.0, pw / 1.8, a) * (1.0 - smoothstep(0.5, 0.5 + pw / 1.8, a)));
      } else {
        // Stålplate med gule vinkler som peker framover, og gul-svart kant ytterst og på leppa.
        float e = vW * 0.5 - abs(vR.x);
        col = vec3(0.12, 0.13, 0.15) * (0.75 + t.r * 0.5);
        float lane = abs(mod(vR.x + 40.0, 5.0) - 2.5);
        float a = fract((vR.y + 40.0 - lane * 0.9) / 3.4);
        float w = pw / 3.4;
        float chev = smoothstep(0.0, w, a) * (1.0 - smoothstep(0.4, 0.4 + w, a)) * (1.0 - smoothstep(1.7, 1.7 + pw, lane)) * step(0.9, e);
        col = mix(col, yellow, chev * (0.75 + t.r * 0.25));
        float rim = 1.0 - smoothstep(0.55, 0.55 + pw, min(e, vR.y));
        float h = fract((vR.x + vR.y) / 1.4);
        col = mix(col, mix(black, yellow, step(0.5, h)), rim);
      }
      col *= 0.8 + t.b * 0.35;
      roughOut = 0.55;
      diffuseColor.rgb = col;`,
  });
}

// Boost-pads: ett rutenett per pad der hvert hjørne følger terrenget, slått sammen til én tegning. v peker i kjøreretningen.
function padGeometry(track, n = 4) {
  const pos = [], uv = [], index = [];
  for (const pad of track.pads) {
    const first = pos.length / 3;
    for (let i = 0; i <= n; i++) {
      for (let k = 0; k <= n; k++) {
        const u = k / n, v = i / n, s = pad.s + (v - 0.5) * PAD_LENGTH;
        const p = posAt(track, s, pad.lat + (u - 0.5) * PAD_HALF_WIDTH * 2);
        pos.push(p.x, roadY(track, s, p.x, p.z) + 0.1, p.z);
        uv.push(u, v);
        if (i < n && k < n) {
          const a = first + i * (n + 1) + k, b = a + n + 1;
          index.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

function padMaterial(time) {
  return new THREE.ShaderMaterial({
    uniforms: { time }, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      varying vec2 vUv; uniform float time;
      void main() {
        vec2 q = vec2(abs(vUv.x - 0.5) * 2.0, vUv.y);
        float w = fwidth(q.y) + fwidth(q.x) * 0.4 + 1e-3;
        float a = fract(q.y * 2.6 + q.x * 0.75 - time * 1.6);
        float chev = smoothstep(0.0, w * 2.6, a) * (1.0 - smoothstep(0.42, 0.42 + w * 2.6, a)) * (1.0 - smoothstep(0.8, 0.86, q.x));
        float edge = max(q.x, abs(q.y - 0.5) * 2.0);
        float frame = smoothstep(0.86, 0.9, edge);
        vec3 col = mix(vec3(0.0, 0.035, 0.07), vec3(0.04, 0.75, 1.0), clamp(chev * (0.55 + 0.6 * vUv.y) + frame, 0.0, 1.0));
        col += vec3(0.3, 0.6, 0.6) * chev * smoothstep(0.5, 1.0, vUv.y) * 0.7;
        gl_FragColor = vec4(col, 1.0 - smoothstep(0.97, 1.0, edge) * 0.6);
        #include <colorspace_fragment>
      }`,
  });
}

// Hele veien. Gir en gruppe og en update(time) for det som beveger seg (pilene på boost-padsene).
export function buildRoad(track, visual) {
  const group = new THREE.Group();
  const look = roadLook(visual);
  const road = decal(roadGeometry(track), roadMaterial(track, look));
  road.name = 'vei';
  group.add(road, shoulder(track, look));
  const fields = surfaceGeometry(track);
  if (fields.length) {
    const mat = surfaceMaterial(look, visual);
    // Jordveiene legges nederst, så felt på asfalten ligger oppå der de møtes.
    const m = decal(mergeGeometries(fields), mat, 1);
    m.name = 'underlag';
    group.add(m);
  }
  if (track.jumps.length) {
    const ramps = decal(rampGeometry(track), rampMaterial());
    ramps.castShadow = true;
    ramps.name = 'ramper';
    group.add(ramps);
  }
  const time = { value: 0 };
  if (track.pads.length) group.add(decal(padGeometry(track), padMaterial(time), 2));
  return { group, update: (t) => { time.value = t % 1000; } };
}
