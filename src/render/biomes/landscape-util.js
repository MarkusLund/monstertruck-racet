// Felles byggeklosser for vulkan- og høstbiomet: plassering langs veien (med fri sikt gjennom svingene), himmelkuppel,
// partikler som følger kameraet, og røyk/dis/gnister. Hver av dem er én tegning, og all bevegelse regnes ut i shaderne.
import * as THREE from 'three';
import { groundHeight, roadDistance } from '../../sim/terrain.js';
import { tileNoise, canvasTex, instancedCells, clamp01 } from '../scenery-util.js';

export const slopeAt = (x, z) => Math.hypot(groundHeight(x + 2, z) - groundHeight(x - 2, z), groundHeight(x, z + 2) - groundHeight(x, z - 2)) / 4;

// Maler en geometri med én farge (lineær RGB) og gjør den klar til sammenslåing (uten indeks).
export function paint(geo, [r, g, b]) {
  const out = geo.index ? geo.toNonIndexed() : geo;
  const c = new Float32Array(out.attributes.position.count * 3);
  for (let i = 0; i < c.length; i += 3) { c[i] = r; c[i + 1] = g; c[i + 2] = b; }
  out.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return out;
}

// Siktlinjer gjennom svingene: fra midt på veien til 34 og 58 m lenger fram. Høye ting nærmere linja enn r skjuler veien.
function sightlines(track) {
  const lines = [];
  for (let i = 0; i < track.count; i += 4) {
    for (const ahead of [17, 29]) {
      const a = track.pts[i], b = track.pts[(i + ahead) % track.count];
      lines.push({ x: a.x, z: a.z, dx: b.x - a.x, dz: b.z - a.z, l2: (b.x - a.x) ** 2 + (b.z - a.z) ** 2 });
    }
  }
  return (x, z, r) => lines.some((l) => {
    const t = clamp01(((x - l.x) * l.dx + (z - l.z) * l.dz) / l.l2);
    return (l.x + l.dx * t - x) ** 2 + (l.z + l.dz * t - z) ** 2 < r * r;
  });
}

// Lager en plasseringsfunksjon for banen. scatter({ count, tries, near, minD, maxD, maxSlope, clear, gap, keep }):
//   near = andelen som legges langs veien (resten jevnt utover), minD/maxD = avstand utenfor barrieren (edge: utenfor asfalten), clear = fri avstand til
//   siktlinjene (0 = lave ting som ikke skjuler noe), gap = minste avstand mellom to, keep(x, z, h, d) = eget filter.
export function makeScatter({ track, cx, cz, inner, rand, levels }) {
  const blocks = sightlines(track);
  return ({ count, tries = count * 8, near = 0.5, minD = 4, maxD = 90, maxSlope = 0.8, clear = 0, gap = 0, edge = false, keep = null }) => {
    const items = [];
    const cells = new Map();
    const key = (i, j) => i * 100003 + j;
    const crowded = (x, z) => {
      const ci = Math.floor(x / gap), cj = Math.floor(z / gap);
      for (let i = ci - 1; i <= ci + 1; i++) {
        for (let j = cj - 1; j <= cj + 1; j++) if (cells.get(key(i, j))?.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < gap * gap)) return true;
      }
      return false;
    };
    for (let k = 0; k < tries && items.length < count; k++) {
      let x, z, from = track.wallLat;
      if (rand() < near) {
        const p = track.pts[Math.floor(rand() * track.count)];
        if (edge) from = p.hw;
        const lat = (rand() < 0.5 ? -1 : 1) * (from + minD + rand() ** 1.5 * (maxD - minD));
        x = p.x + p.nx * lat + p.tx * (rand() - 0.5) * 2; z = p.z + p.nz * lat + p.tz * (rand() - 0.5) * 2;
      } else {
        x = cx + (rand() * 2 - 1) * inner * 0.95; z = cz + (rand() * 2 - 1) * inner * 0.95;
      }
      const d = roadDistance(x, z);
      if (d < from + minD) continue;
      const h = groundHeight(x, z);
      if (h < levels.water + 0.8) continue;
      if (keep && !keep(x, z, h, d)) continue;
      if (maxSlope < 9 && slopeAt(x, z) > maxSlope) continue;
      if (gap && crowded(x, z)) continue;
      if (clear && d < track.wallLat + 60 && blocks(x, z, clear)) continue;
      const t = { x, y: h, z, d, rot: rand() * 6.3, c: rand() };
      items.push(t);
      if (gap) {
        const id = key(Math.floor(x / gap), Math.floor(z / gap));
        if (!cells.has(id)) cells.set(id, []);
        cells.get(id).push(t);
      }
    }
    return items;
  };
}

// Plasserer en instans på bakken: rot rundt loddlinja, s = størrelse, sy = ekstra høyde, tx/tz = helning.
export function placer() {
  const e = new THREE.Euler(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  return (t, m4) => {
    e.set(t.tx ?? 0, t.rot, t.tz ?? 0, 'YXZ');
    const s = t.s ?? 1;
    m4.compose(v.set(t.x, t.y, t.z), q.setFromEuler(e), sc.set(s, s * (t.sy ?? 1), s));
  };
}

// Flate flekker på bakken (løv, aske, småstein) som ligger etter helningen. items: { x, y, z, rot, s (meter) }, map: tekstur med hull (alphaTest).
export function groundPatches(items, map, color, out) {
  const normal = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), spin = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const mat = new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  instancedCells(items, new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, (t, m4) => {
    normal.set(groundHeight(t.x - 2.5, t.z) - groundHeight(t.x + 2.5, t.z), 5, groundHeight(t.x, t.z - 2.5) - groundHeight(t.x, t.z + 2.5)).normalize();
    q.setFromUnitVectors(up, normal).multiply(spin.setFromAxisAngle(up, t.rot));
    m4.compose(v.set(t.x, t.y + 0.14, t.z), q, sc.set(t.s, 1, t.s));
  }, color, out, { shadow: false });
}

// Himmelkuppel: sun = retningen mot sola, og color(d, noise, out) gir skjermfargen (0..1, sRGB) i retningen d. noise(x, z) er sømløs støy (0..1).
// Tegnes etter alt det ugjennomsiktige, så bare pikslene som faktisk er himmel koster noe.
export function skyDome({ cx, cz, rand, levels, group, gfx }, sun, color) {
  const W = 1024 * gfx.skyShare, H = 384 * gfx.skyShare, THETA = Math.PI * 0.6, N = 256;
  const n = tileNoise(N, rand, [[4, 0.42], [8, 0.27], [16, 0.17], [32, 0.09], [64, 0.05]]);
  const noise = (x, z) => {
    const fx = (((x % N) + N) % N), fz = (((z % N) + N) % N);
    const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz;
    const x1 = (ix + 1) % N, z1 = (iz + 1) % N;
    return (n[iz * N + ix] * (1 - u) + n[iz * N + x1] * u) * (1 - v) + (n[z1 * N + ix] * (1 - u) + n[z1 * N + x1] * u) * v;
  };
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d'), img = g.createImageData(W, H);
  const sl = Math.hypot(...sun);
  const d = { x: 0, y: 0, z: 0, sun: 0 }, out = [0, 0, 0];
  for (let j = 0; j < H; j++) {
    const th = ((j + 0.5) / H) * THETA, sin = Math.sin(th);
    d.y = Math.cos(th);
    for (let i = 0; i < W; i++) {
      const ph = ((i + 0.5) / W) * Math.PI * 2;
      d.x = -Math.cos(ph) * sin; d.z = Math.sin(ph) * sin;
      d.sun = (d.x * sun[0] + d.y * sun[1] + d.z * sun[2]) / sl;
      color(d, noise, out);
      const k = (j * W + i) * 4, dither = rand() - 0.5;
      for (let q = 0; q < 3; q++) img.data[k + q] = out[q] * 255 + dither;
      img.data[k + 3] = 255;
    }
  }
  for (let k = W * H; k < 1024 * 384; k++) rand(); // like mange tall uansett størrelse, så pynten havner på samme sted på alle skjermene
  g.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(6000, 48, 20, 0, Math.PI * 2, 0, THETA),
    new THREE.MeshBasicMaterial({ map, side: THREE.BackSide, fog: false, toneMapped: false, depthWrite: false }));
  dome.position.set(cx, levels.base, cz);
  dome.renderOrder = 1;
  group.add(dome);
}

const hex = (h) => [(h >> 16) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

// Partikler i en boks som følger kameraet (glør, løv). flutter: true = løv som snurrer, ellers runde, lysende prikker.
// Boksen flyttes i vertex-shaderen med cameraPosition, så hver spillerskjerm får sine egne uten ekstra arbeid.
export function drift({ rand, group }, { count, box, vel, sway, size, colors, flutter = false }) {
  const base = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setIndex(base.index);
  geo.setAttribute('position', base.attributes.position);
  geo.instanceCount = count;
  const seed = new Float32Array(count * 4), tint = new Float32Array(count * 3);
  const palette = colors.map(hex);
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 4; k++) seed[i * 4 + k] = rand();
    tint.set(palette[Math.floor(rand() * palette.length)], i * 3);
  }
  geo.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4));
  geo.setAttribute('tint', new THREE.InstancedBufferAttribute(tint, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: !flutter, depthWrite: flutter, side: THREE.DoubleSide,
    blending: flutter ? THREE.NormalBlending : THREE.AdditiveBlending,
    defines: flutter ? { FLUTTER: 1 } : {},
    uniforms: { time: { value: 0 }, box: { value: new THREE.Vector3(...box) }, vel: { value: new THREE.Vector3(...vel) }, sway: { value: sway }, size: { value: size } },
    vertexShader: `
      uniform float time, sway, size; uniform vec3 box, vel;
      attribute vec4 seed; attribute vec3 tint;
      varying vec2 vP; varying vec3 vC; varying float vA;
      void main() {
        vec3 p = seed.xyz * box + vel * time * (0.6 + 0.8 * seed.w);
        p.x += sin(time * 0.9 + seed.w * 40.0) * sway;
        p.z += cos(time * 0.7 + seed.x * 40.0) * sway;
        p.y += sin(time * 1.3 + seed.z * 40.0) * sway * 0.3;
        vec3 w = mod(p - cameraPosition + box * 0.5, box) - box * 0.5;
        float edge = 1.0 - smoothstep(0.7, 1.0, max(max(abs(w.x) / box.x, abs(w.y) / box.y), abs(w.z) / box.z) * 2.0);
        vec2 q = position.xy * size * (0.6 + 0.8 * seed.w);
        vP = position.xy * 2.0;
        #ifdef FLUTTER
          q *= edge * smoothstep(5.0, 16.0, length(w)); // ikke store blader rett foran kameraet
          float a = time * (0.8 + 2.4 * seed.y) + seed.x * 30.0, b = time * (1.2 + 2.0 * seed.z) + seed.w * 20.0;
          vec3 r = vec3(q.x * cos(a) - q.y * sin(a), 0.0, q.x * sin(a) + q.y * cos(a));
          float tilt = sin(b) * 1.1;
          w += vec3(r.x, r.x * tilt + r.z * 0.35, r.z);
          vC = tint * (0.78 + 0.32 * abs(cos(tilt)));
          vA = 1.0;
          vec4 mv = viewMatrix * vec4(cameraPosition + w, 1.0);
        #else
          vA = edge * smoothstep(2.0, 8.0, length(w)) * (0.55 + 0.45 * sin(time * (3.0 + 5.0 * seed.y) + seed.x * 50.0));
          vC = tint;
          vec4 mv = viewMatrix * vec4(cameraPosition + w, 1.0);
          mv.xy += q;
        #endif
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec2 vP; varying vec3 vC; varying float vA;
      void main() {
        #ifdef FLUTTER
          if (abs(vP.y) > (1.0 - vP.x * vP.x) * 0.72) discard; // bladform
          gl_FragColor = vec4(vC * (abs(vP.y) < 0.07 ? 0.75 : 1.0), 1.0);
        #else
          float r = dot(vP, vP);
          if (r > 1.0) discard;
          float glow = 1.0 - r;
          gl_FragColor = vec4(mix(vC, vec3(1.0, 0.95, 0.75), glow * glow * glow), glow * glow * vA);
        #endif
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  group.add(mesh);
  return mat.uniforms.time;
}

// Røykdott: ujevne klumper, lyse på oversiden og mørke under.
function puffTexture(rand) {
  return canvasTex(128, (g, s) => {
    for (let i = 0; i < 46; i++) {
      const a = rand() * 6.3, far = Math.sqrt(rand()) * s * 0.27, x = s / 2 + Math.cos(a) * far, y = s / 2 + Math.sin(a) * far, r = s * (0.09 + rand() * 0.13);
      const v = Math.round(255 * clamp01(0.95 - (y / s) * 0.75 + rand() * 0.2)), grad = g.createRadialGradient(x, y - r * 0.2, 0, x, y, r);
      grad.addColorStop(0, `rgba(${v},${v},${v},.6)`);
      grad.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
    }
  });
}

// Røyk, dis og gnister: myke flater mot kameraet. Hver har { x, y, z, vel: [x, y, z], life (s), size: [fra, til], wide (bredde/høyde),
// color: [r, g, b] (lineær), alpha, glow (0 = dekkende røyk, 1 = lys som legges oppå), grav (m/s²), still (fast på plass) }.
export function puffs({ rand, group }, list) {
  const n = list.length;
  const base = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setIndex(base.index);
  geo.setAttribute('position', base.attributes.position);
  geo.instanceCount = n;
  const at = (name, size, get) => {
    const arr = new Float32Array(n * size);
    list.forEach((p, i) => arr.set(get(p), i * size));
    geo.setAttribute(name, new THREE.InstancedBufferAttribute(arr, size));
  };
  at('origin', 4, (p) => [p.x, p.y, p.z, rand()]);
  at('vel', 4, (p) => [...(p.vel ?? [0, 0, 0]), p.grav ?? 0]);
  at('shape', 4, (p) => [p.size[0], p.size[1], p.wide ?? 1, p.life]);
  at('tint', 4, (p) => [...p.color, p.alpha]);
  at('kind', 2, (p) => [p.glow ?? 0, p.still ? 1 : 0]);
  const tex = puffTexture(rand);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), time: { value: 0 }, tex: { value: tex } },
    vertexShader: `
      #include <fog_pars_vertex>
      uniform float time;
      attribute vec4 origin, vel, shape, tint; attribute vec2 kind;
      varying vec2 vUv; varying vec4 vC; varying float vGlow, vSoft;
      void main() {
        float age = mix(fract(origin.w + time / shape.w), 0.5, kind.y), s = age * shape.w;
        vec3 p = origin.xyz + mix(vel.xyz * s - vec3(0.0, 0.5 * vel.w * s * s, 0.0), vel.xyz * sin(time * 0.1 + origin.w * 6.3), kind.y);
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        float turn = mix((origin.w - 0.5) * 3.0 + age * 0.8, 0.0, kind.y);
        vec2 q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy * mix(shape.x, shape.y, age);
        q.x *= shape.z;
        mvPosition.xy += q;
        vUv = position.xy + 0.5;
        vC = tint;
        vC.a *= mix(smoothstep(0.0, 0.08, age) * (1.0 - smoothstep(0.6, 1.0, age)), 1.0, kind.y) * smoothstep(6.0, 45.0, -mvPosition.z);
        vGlow = kind.x;
        vSoft = max(kind.x, kind.y);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D tex;
      varying vec2 vUv; varying vec4 vC; varying float vGlow, vSoft;
      void main() {
        vec4 puff = texture2D(tex, vUv);
        float round = clamp(1.0 - 2.0 * length(vUv - 0.5), 0.0, 1.0); // lys og dis er jevnt runde, røyken er klumpete
        float a = mix(puff.a, round * (0.45 + 0.55 * round), vSoft) * vC.a;
        gl_FragColor = vec4(vC.rgb * mix(0.35 + 1.1 * puff.r, 1.0, vSoft), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        vec3 raw = gl_FragColor.rgb;
        #include <fog_fragment>
        gl_FragColor = vec4(mix(gl_FragColor.rgb, raw, max(vGlow, 0.45 * (1.0 - vSoft))) * a, a * (1.0 - vGlow));
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mat.addEventListener('dispose', () => tex.dispose()); // render.js rydder bare material.map selv
  group.add(mesh);
  return mat.uniforms.time;
}
