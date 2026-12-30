// Bosstruckene, som vinnes i kampanjen. Samme akser og mål som bilene i truckgeo.js, og samme regler som figurene i truckfigures.js:
// spillerfargen er hovedlakken, og høye deler er smale, så de ikke sperrer utsikten bakfra.
import * as THREE from 'three';
import {
  LIVERY, black, steel, chrome, lamp, tail, tinted, smooth, skin, section, plan, sweep, plate, bottomAt,
  along, spike, ball, shell, cabin, headlights,
} from './truckparts.js';

const white = tinted(0xf6f4ec, 0.35, 0.05), brass = tinted(0xe0a83a, 0.2, 0.9), pupil = tinted(0x08080a, 0.12, 0.3), rope = tinted(0xd9c79a, 0.9, 0);
const orange = tinted(0xff6a1a, 0.35, 0), red = tinted(0xe5281e, 0.45, 0), navy = tinted(0x17324a, 0.6, 0);

// Den svære makrellen i krana: hodet mot styrhuset og halen rett opp over akterspeilet. Kroppen er rullet litt over på siden, så den
// stripete flanken synes ovenfra og fra siden, og halen er vridd på tvers, så kløften synes bakfra.
function mackerel(b) {
  const top = tinted(0x22c4b0, 0.26, 0.15), stripe = tinted(0x0a2733, 0.3, 0.2), side = tinted(0xc4f0ea, 0.2, 0.3), belly = tinted(0xfbfaf4, 0.3, 0.1);
  const fin = tinted(0x1aa3a0, 0.35, 0.1), mouth = tinted(0x8a1f2c, 0.6, 0);
  const RINGS = 27, SEG = 14;
  // Midtlinja: [x, y] fra snuten og bakover, med halen løftet
  const spine = new THREE.CatmullRomCurve3([[-0.02, 3.66], [-0.8, 3.62], [-1.7, 3.58], [-2.45, 3.6], [-2.95, 3.84], [-3.1, 4.12]].map(([x, y]) => new THREE.Vector3(x, y, 0)));
  const deep = along([[0, 0.16], [0.06, 0.28], [0.2, 0.5], [0.4, 0.62], [0.58, 0.55], [0.78, 0.3], [0.92, 0.12], [1, 0.1]]);
  // t: bakover langs fisken, flank: ut fra siden som vender opp, up: mot ryggen
  const frame = (u) => {
    const p = spine.getPoint(u), t = spine.getTangent(u), roll = 0.4 + smooth(0.6, 1, u), flank = new THREE.Vector3(0, Math.sin(roll), Math.cos(roll));
    flank.addScaledVector(t, -flank.dot(t)).normalize();
    return { p, t, flank, up: t.clone().cross(flank) };
  };
  // Punkt på skinnet. a: vinkel fra ryggen (0) om flanken (90°) til buken (180°).
  const at = (u, a, grow = 1, slide = 0) => {
    const { p, t, flank, up } = frame(u), r = deep(u) * grow;
    return p.clone().addScaledVector(up, Math.cos(a) * r).addScaledVector(flank, Math.sin(a) * r * 0.72).addScaledVector(t, slide);
  };
  const row = Array.from({ length: RINGS + 1 }, (_, i) => {
    const u = i / RINGS;
    // Ringene bølger seg langs ryggen, så stripene blir takkete som på en ekte makrell.
    return Array.from({ length: SEG }, (_, k) => at(u, (k / SEG) * Math.PI * 2, 1, i > 5 && i < RINGS - 1 ? (k % 2 ? 0.05 : -0.05) : 0));
  });
  const whole = skin(row.map((r) => r.map((v) => v.toArray())), [true, true]);
  // Jevne normaler over hele fisken, og så sorteres flatene etter farge
  const pos = whole.attributes.position, parts = new Map();
  for (let q = 0; q < pos.count; q += 3) {
    const n = Math.floor(q / 6), i = Math.floor(n / SEG), k = n % SEG, low = Math.min(k, SEG - 1 - k) / (SEG / 2); // 0 = rygg, 1 = buk
    const mat = i >= RINGS ? (q - RINGS * SEG * 6 < SEG * 3 ? mouth : fin) : i === 5 && low > 0.2 && low < 0.8 ? stripe
      : low < 0.5 ? (i > 6 && i < RINGS - 2 && i % 2 === 0 ? stripe : top) : low < 0.7 ? side : belly;
    if (!parts.has(mat)) parts.set(mat, []);
    for (let v = q; v < q + 3; v++) parts.get(mat).push(pos.getX(v), pos.getY(v), pos.getZ(v));
  }
  for (const [mat, list] of parts) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
    g.computeVertexNormals();
    b.add(g, mat, 0.9);
  }
  // Finnene tegnes flatt (x bakover langs fisken, y mot ryggen) og settes på plass
  const put = (u, draw, mat, th = 0.05) => {
    const { p, t, flank, up } = frame(u);
    b.add(plate(draw, th, 0.025, 3).applyMatrix4(new THREE.Matrix4().makeBasis(t, up, flank.negate()).setPosition(p)), mat, 0.5);
  };
  put(1, (p) => {
    p.moveTo(-0.16, 0.1); p.quadraticCurveTo(0.2, 0.32, 0.6, 0.94); p.quadraticCurveTo(0.48, 0.32, 0.27, 0);
    p.quadraticCurveTo(0.48, -0.32, 0.6, -0.94); p.quadraticCurveTo(0.2, -0.32, -0.16, -0.1);
  }, fin);
  put(0.34, (p) => { p.moveTo(-0.24, 0.48); p.quadraticCurveTo(-0.05, 0.84, 0.16, 0.92); p.quadraticCurveTo(0.14, 0.7, 0.36, 0.48); }, fin);
  put(0.66, (p) => { p.moveTo(-0.16, 0.38); p.quadraticCurveTo(0, 0.6, 0.18, 0.68); p.quadraticCurveTo(0.14, 0.48, 0.28, 0.2); }, fin);
  put(0.66, (p) => { p.moveTo(-0.16, -0.38); p.lineTo(0.28, -0.2); p.quadraticCurveTo(0.14, -0.48, 0.18, -0.68); p.quadraticCurveTo(0, -0.6, -0.16, -0.38); }, fin);
  for (const u of [0.78, 0.84, 0.9]) for (const a of [0, Math.PI]) spike(b, at(u, a, 0.8).toArray(), at(u + 0.045, a, 1.9).toArray(), 0.05, fin, 4);
  // Glugger på begge sider, og brystfinnen
  for (const a of [Math.PI * 0.42, Math.PI * 1.58]) {
    const eye = at(0.105, a, 0.92), out = at(0.1, a, 1.4);
    ball(b, 0.16, white, ...eye.toArray(), 1, 1, 1, 9);
    ball(b, 0.115, pupil, ...eye.lerp(out, 0.6).toArray(), 1, 1, 1, 7);
    spike(b, at(0.26, a * 1.04, 0.95).toArray(), at(0.4, a * 1.12, 1.3).toArray(), 0.1, fin, 4);
  }
  // Stroppene den henger i. Gir toppunktet til hver av dem.
  return [0.24, 0.52].map((u) => {
    const loop = Array.from({ length: 9 }, (_, k) => at(u, (k / 8) * Math.PI * 2, 1.07));
    b.tube(loop.map((v) => v.toArray()), 0.035, rope, 4);
    return loop.reduce((m, v) => (v.y > m.y ? v : m)).toArray();
  });
}

function lifebuoy(b, x, y, z, turn = 0) {
  for (let k = 0; k < 8; k++) {
    b.add(new THREE.TorusGeometry(0.27, 0.095, 5, 2, Math.PI / 4).rotateZ((k * Math.PI) / 4).rotateY(turn).translate(x, y, z), k % 2 ? white : red);
  }
}

function gull(b, x, y, z) {
  const grey = tinted(0x9aa7b4, 0.7, 0), yellow = tinted(0xffb01f, 0.5, 0);
  b.add(sweep([[x - 0.3, y + 0.2, 0.02, 0.05, z], [x - 0.12, y + 0.2, 0.09, 0.1, z], [x + 0.06, y + 0.24, 0.12, 0.12, z], [x + 0.16, y + 0.36, 0.07, 0.07, z]], 8), white, 0.9);
  ball(b, 0.095, white, x + 0.18, y + 0.42, z, 1.1, 1, 1, 8);
  spike(b, [x + 0.25, y + 0.41, z], [x + 0.42, y + 0.37, z], 0.035, yellow, 5);
  for (const s of [1, -1]) {
    ball(b, 0.1, grey, x - 0.09, y + 0.24, z + s * 0.08, 2.1, 0.8, 0.5, 6);
    ball(b, 0.02, pupil, x + 0.22, y + 0.44, z + s * 0.08, 1, 1, 1, 5);
    b.tube([[x, y, z + s * 0.05], [x, y + 0.16, z + s * 0.05]], 0.014, yellow, 4);
  }
}

// Makrellen: fiskeskøyte med hvitt styrhus, lastekran, livbøyer og fangsten Kaptein Makrell skryter av.
export function trawler(b, c) {
  const accent = tinted(c.accent, 0.35, 0.2), shade = tinted(c.dark, 0.35, 0.3);
  const rail = along([[-3, 3.24], [-1.5, 3.12], [0.2, 3.12], [1.6, 3.36], [3.1, 3.86]]);
  const half = along([[-3, 1.3], [-1.6, 1.42], [0.8, 1.44], [1.8, 1.2], [2.6, 0.66], [3.1, 0.12]]);
  const keel = along([[-3, 2.1], [-2.2, 1.9], [1.9, 1.9], [2.6, 2.1], [3.1, 2.4]]);
  const deck = (x) => Math.max(2.82, rail(x) - (x > 1.5 ? 0.24 : 0.34));
  shell(b, -2.92, 3.0, (x) => { const w = half(x); return { t: deck(x), b: keel(x), w: w * 0.97, wb: w * 0.84, wt: w, r: Math.min(0.06, w * 0.3) }; });
  // Kjølen mellom hjulene, med skarp stevn
  const hold = ([x, y, w]) => ({ x, b: y, t: 2.72, w, wb: w * 0.5, wt: w, r: Math.min(0.08, w * 0.3) });
  b.add(skin([[-2.7, 2.0, 0.6], [-1.8, 1.72, 0.7], [1.4, 1.72, 0.68], [2.7, 1.9, 0.28], [3.02, 2.1, 0.06]].map(hold).map(section)), LIVERY, 0.6);
  // Skansekledning rundt hele dekket med hvit ripe og fenderlist
  const xs = [-2.96, -1.9, -1, -0.1, 0.7, 1.35, 1.9, 2.4, 2.8, 3.04];
  for (const s of [1, -1]) {
    const rings = xs.map((x) => { const w = half(x), y = rail(x); return [[x, deck(x) - 0.06, s * (w - 0.08)], [x, deck(x) - 0.06, s * w], [x, y, s * (w + 0.04)], [x, y, s * (w - 0.06)]]; });
    b.add(skin(s > 0 ? rings : rings.map((r) => r.reverse())), LIVERY, 0.6);
    for (const [mat, y, out, w, h] of [[white, (x) => rail(x) + 0.02, 0, 0.08, 0.05], [black, (x) => Math.max(rail(x) - 0.38, bottomAt(x) + 0.05), 0.03, 0.05, 0.05]]) {
      const list = xs.map((x) => { const z = half(x) + out; return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([dz, dy]) => [x, y(x) + dy, s * (z + dz)]); });
      b.add(skin(s > 0 ? list : list.map((q) => q.reverse())), mat, 0.6);
    }
  }
  ball(b, 0.09, white, 3.05, rail(3.05) + 0.02, 0, 1, 1, 1.5, 8);
  // Akterspeilet med navnet og baklys
  b.box(0.12, 1.0, 2.62, LIVERY, -3.0, 2.74, 0).box(0.2, 0.1, 2.76, white, -3.0, 3.27, 0);
  for (const s of [1, -1]) b.box(0.1, 0.28, 0.42, black, -3.07, 2.46, s * 1.04).box(0.05, 0.2, 0.34, tail, -3.12, 2.46, s * 1.04);
  b.box(4.3, 0.04, 2.56, tinted(0x5b686e, 0.85, 0.05), -0.75, 2.84, 0); // arbeidsdekket
  // Styrhuset: hvitt, med frontruta lent framover og tak i spillerfargen
  const wall = { xf: 1.52, xr: 0.22, w: 1.0, r: 0.12, bow: 0.1 };
  b.add(skin([plan({ ...wall, y: 2.8 }), plan({ ...wall, y: 3.26 })], [false, true]), white, 0.6);
  cabin(b, { ...wall, y: 3.26 }, { ...wall, y: 3.88, xf: 1.7, w: 1.02 }, { ...wall, y: 3.98, xf: 1.72, w: 1.02 }, { pillars: [0.5], mat: white });
  const roof = { xf: 1.84, xr: 0.08, w: 1.12, r: 0.16, bow: 0.12 };
  b.add(skin([plan({ ...roof, y: 3.96 }), plan({ ...roof, y: 4.05 }), plan({ ...roof, y: 4.12, xf: 1.74, xr: 0.18, w: 1.02 })]), LIVERY, 0.5);
  b.box(0.06, 0.86, 0.5, shade, 0.2, 3.27, -0.28); // døra akterut
  lifebuoy(b, 0.12, 3.52, 0.6, Math.PI / 2);
  for (const s of [1, -1]) lifebuoy(b, -0.6, 3.22, s * 1.54);
  // På taket: radar, lanterner, tåkelur og en måke
  b.cyl(0.07, 0.3, white, 0.45, 4.24, 0.68, 'y', 8).box(0.16, 0.1, 0.84, white, 0.45, 4.42, 0.62);
  for (const s of [1, -1]) {
    b.box(0.3, 0.18, 0.08, black, 1.4, 4.2, s * 0.98).box(0.16, 0.12, 0.06, tinted(s > 0 ? 0x2be06a : 0xff2a20, 0.3, 0, 1.4), 1.42, 4.2, s * 1.03);
    b.cyl(0.13, 0.14, chrome, 1.76, 4.18, s * 0.5, 'x', 8).cyl(0.11, 0.03, lamp, 1.84, 4.18, s * 0.5, 'x', 8);
  }
  b.cyl(0.1, 0.05, brass, 1.76, 4.2, 0, 'x', 10).add(new THREE.CylinderGeometry(0.03, 0.09, 0.36, 8).rotateZ(Math.PI / 2).translate(1.58, 4.2, 0), brass);
  gull(b, 0.5, 4.11, -0.6);
  // Krana: søyle ved styrhuset, knekt bom ut over dekket og vaier ned til fangsten
  const tip = [-1.2, 4.62, -0.12];
  b.cyl(0.2, 0.14, black, -0.12, 2.92, -1.06, 'y', 12).cyl(0.13, 1.2, accent, -0.12, 3.5, -1.06, 'y', 10);
  b.tube([[-0.12, 4.08, -1.06], [-0.34, 4.6, -0.94], tip], 0.1, accent, 6).tube([[-0.16, 3.5, -0.98], [-0.42, 4.5, -0.86]], 0.045, chrome, 6);
  ball(b, 0.12, black, ...tip, 1, 1, 1, 8);
  for (const top of mackerel(b)) b.tube([[tip[0], tip[1] - 0.1, tip[2]], top], 0.022, rope, 4);
  // Nottrommel med korker, og en kasse is
  b.cyl(0.33, 0.66, tinted(0x14865c, 0.95, 0), -2.3, 3.12, 0.78, 'z', 12);
  for (const z of [0.42, 1.14]) b.cyl(0.42, 0.06, steel, -2.3, 3.12, z, 'z', 14);
  for (let k = 0; k < 4; k++) ball(b, 0.095, orange, -2.3 + Math.cos(k * 0.9 + 0.4) * 0.34, 3.12 + Math.sin(k * 0.9 + 0.4) * 0.34, 0.56 + (k * 0.19) % 0.46, 1, 1, 1.4, 6);
  b.box(0.8, 0.36, 0.6, tinted(0x2a6fc0, 0.6, 0), -2.3, 3.02, -0.92).box(0.68, 0.06, 0.48, white, -2.3, 3.2, -0.92);
  // Blåser og bildekk som fendere langs skutesida
  for (const s of [1, -1]) {
    for (const [x, y, z, r] of [[-3.02, 2.98, 1.36, 0.27], [0.42, 2.42, 1.52, 0.23]]) {
      ball(b, r, orange, x, y, s * z, 1, 1.12, 1, 9).cyl(0.07, 0.16, navy, x, y + r * 1.15, s * z, 'y', 6);
    }
    b.add(new THREE.TorusGeometry(0.24, 0.1, 5, 10).translate(-0.2, 2.38, s * 1.48), black);
    b.tube([[-0.2, 2.6, s * 1.5], [-0.2, 3.1, s * 1.46]], 0.025, rope, 4).tube([[0.42, 2.7, s * 1.52], [0.42, 3.1, s * 1.46]], 0.025, rope, 4);
  }
  // Baugen: pulpit, vinsj, anker og lyskastere
  b.tube([[1.95, 3.5, 1.05], [2.1, 3.86, 1.0], [2.98, 4.16, 0.2], [2.98, 4.16, -0.2], [2.1, 3.86, -1.0], [1.95, 3.5, -1.05]], 0.04, chrome, 5);
  b.cyl(0.17, 0.5, steel, 2.2, 3.52, 0, 'z', 8).cyl(0.24, 0.06, black, 2.2, 3.52, 0.26, 'z', 8).cyl(0.24, 0.06, black, 2.2, 3.52, -0.26, 'z', 8);
  for (const s of [1, -1]) {
    // Ankeret ligger inntil baugen. u: framover langs skroget, v: oppover
    const on = (u, v) => [2.42 + u * 0.8 + 0.06, 3.02 + v, s * (0.86 - u * 0.6 + v * 0.06)];
    b.tube([on(0, 0.34), on(0, -0.28)], 0.045, steel, 5).tube([on(-0.17, 0.2), on(0.17, 0.2)], 0.035, steel, 4);
    b.tube([[-0.27, 0], [-0.19, -0.18], [0, -0.28], [0.19, -0.18], [0.27, 0]].map(([u, v]) => on(u, v)), 0.045, steel, 5);
    for (const k of [1, -1]) spike(b, on(k * 0.25, -0.06), on(k * 0.25, 0.14), 0.09, steel, 4);
  }
  headlights(b, 2.84, 2.3, 0.62, 0.32, 0.24);
}
