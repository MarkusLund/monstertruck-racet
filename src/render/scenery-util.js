// Delte hjelpere for omgivelsene (scenery.js og biomene i src/biomes/<navn>-visual.js). Ingen import fra scenery.js (unngår sirkelimport).
import * as THREE from 'three';
import { kernels } from '../sim/kernels.js';
export { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const HORIZON = 3600; // hvor langt bakkenettet strekker seg utenfor den tette delen (meter)
export const SUN_DIR = new THREE.Vector3(-95, 88, 55).normalize();

export const lerp = (a, b, t) => a + (b - a) * t;
// Blander to farger. Kalles mange ganger for hver node i bakken: uten noe av b er svaret a selv (ikke en kopi).
export const mix = (a, b, t) => (t === 0 ? a : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
export const clamp01 = (x) => (x > 0 ? (x < 1 ? x : 1) : 0);

export function mulberry(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Sømløs støy (0..1): summen av oktaver [ruter per side, styrke] med tilfeldige tall i hjørnene og myk overgang mellom dem.
export function tileNoise(size, rand, octaves = [[4, 0.4], [8, 0.25], [16, 0.17], [32, 0.11], [64, 0.07]]) {
  const out = new Float32Array(size * size), lats = octaves.map(([cells]) => {
    const lat = new Float32Array(cells * cells);
    for (let i = 0; i < lat.length; i++) lat[i] = rand();
    return lat;
  });
  if (kernels.tileNoise) {
    const all = new Float32Array(lats.reduce((n, l) => n + l.length, 0));
    lats.reduce((at, l) => { all.set(l, at); return at + l.length; }, 0);
    kernels.tileNoise(out, size, all, Int32Array.from(octaves, (o) => o[0]), Float64Array.from(octaves, (o) => o[1]));
    return out;
  }
  const left = new Int32Array(size), right = new Int32Array(size), soft = new Float64Array(size);
  octaves.forEach(([cells, amp], o) => {
    const lat = lats[o];
    for (let x = 0; x < size; x++) {
      const f = (x / size) * cells, i = Math.floor(f), u = f - i;
      left[x] = i % cells; right[x] = (i + 1) % cells; soft[x] = u * u * (3 - 2 * u);
    }
    for (let y = 0, k = 0; y < size; y++) {
      const r0 = left[y] * cells, r1 = right[y] * cells, sv = soft[y];
      for (let x = 0; x < size; x++, k++) {
        const i = left[x], j = right[x], su = soft[x], a = lat[r0 + i], b = lat[r1 + i];
        const top = a + (lat[r0 + j] - a) * su, bot = b + (lat[r1 + j] - b) * su;
        out[k] += (top + (bot - top) * sv) * amp;
      }
    }
  });
  return out;
}

export function dataTexture(size, fill, srgb = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  fill(img.data);
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export function canvasTex(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const CELL_SIZE = 260; // rutestørrelse for trær og steiner
export const DETAIL_RANGE = 820; // trær og steiner lenger unna kameraet enn dette tegnes ikke (de er bare noen få piksler)

let detailCells = []; // rutene som skjules når de er langt unna kameraet
let blocked = () => false; // (x, z) → står det i veien for noen? (snarveiene går utenfor asfalten)
let level = { decor: 1, decorShadow: true }; // grafikknivået: andel dekor som beholdes, og om den kaster skygge
export const resetDetailCells = (isBlocked, gfx) => { detailCells = []; blocked = isBlocked; level = gfx; };
export const getDetailCells = () => detailCells;

const MANY = 100; // lister med færre er landemerker og lignende, og tynnes aldri ut
const LIGHT = 16000; // trekanter: lister som er lettere enn dette tegnes i én omgang (en tegning koster mer enn trekantene)

// Legger instansierte meshes i ruter, så rutene langt fra kameraet kan skjules (se buildScenery.view). Rutene er store når det
// er lite geometri i lista, så antall tegninger holdes nede. Det som ville stått i en snarvei, tas bort. Lave grafikknivåer
// tynner ut lange lister (ingen dekor har kollisjon): valget følger plassen, så lister med samme plasser (stamme og krone)
// beholder de samme. thin: false for det som har lys eller annet festet til seg.
export function instancedCells(list, geo, mat, place, color, out, { shadow = true, thin = true } = {}) {
  const keep = thin && list.length >= MANY ? level.decor : 1;
  const kept = ({ x, z }) => keep >= 1 || mulberry(Math.imul(Math.round(x * 100), 73856093) ^ Math.imul(Math.round(z * 100), 19349663))() < keep;
  const items = list.filter((t) => !blocked(t.x, t.z) && kept(t));
  const cells = new Map();
  const load = (items.length * (geo.index ? geo.index.count : geo.attributes.position.count)) / 3;
  const size = load < LIGHT ? Infinity : load < LIGHT * 8 ? CELL_SIZE * 2 : CELL_SIZE;
  for (const t of items) {
    const key = size === Infinity ? '' : `${Math.floor(t.x / size)},${Math.floor(t.z / size)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(t);
  }
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  for (const cell of cells.values()) {
    const im = new THREE.InstancedMesh(geo, mat, cell.length);
    cell.forEach((t, i) => {
      place(t, m4);
      im.setMatrixAt(i, m4);
      if (color) im.setColorAt(i, color(t, col));
    });
    im.computeBoundingSphere();
    im.matrixAutoUpdate = false; // står stille: instansmatrisene har plasseringen
    detailCells.push(im);
    im.castShadow = shadow && level.decorShadow;
    im.receiveShadow = true;
    out.add(im);
  }
}

// three.js finner shader-programmet på nytt hver gang samme materiale går fra en vanlig mesh til en instansiert (eller fra en uten
// instansfarge til en med), og skyggekartet bruker ett felles materiale til alt. Med ett skyggemateriale per slag skjer det aldri.
const instancedDepth = []; // uten og med instansfarge
export function splitDepth(root) {
  root.traverse((o) => { if (o.isInstancedMesh && !o.material.alphaTest) o.customDepthMaterial ??= (instancedDepth[o.instanceColor ? 1 : 0] ??= new THREE.MeshDepthMaterial()); });
}

let blob = null;
export function softBlob() {
  if (blob) return blob;
  blob = canvasTex(128, (g, s) => {
    const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.5, 'rgba(255,255,255,.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  });
  return blob;
}
