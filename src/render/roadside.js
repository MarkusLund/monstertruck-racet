// Utstyret ved veien som ikke er gjerder: startportalen med banenavnet, retningsskilt i krappe svinger og varselskilt foran felt
// med annet underlag. Skiltene ligger i én mesh med et felles teksturatlas, og portalen er én mesh pluss banneret.
import * as THREE from 'three';
import { SPACING, posAt, wrapS, inTunnel } from '../sim/track.js';
import { groundHeight } from '../sim/terrain.js';
import { MUD, ICE, GRAVEL, DIRT } from '../sim/surfaces.js';
import { canvasTex, mergeGeometries } from './scenery-util.js';

const SHARP = 1 / 50; // krumning (1/radius) som gir retningsskilt
const SIGN_LAT = 4.6; // skiltene står så langt utenfor asfaltkanten (innenfor gjerdelinja)
const GANTRY_H = 9.4; // fri høyde under portalen (kameraet går under i fart)

// Atlas 4×2: rute 0–1 er pil høyre/venstre, 2–6 varsler, 7 er hvit (stolper).
const CELLS = 4, ROWS = 2, WHITE = 7;
const LABELS = { [MUD]: [2, 'GJØRME'], [ICE]: [3, 'GLATT'], [GRAVEL]: [4, 'GRUS'], [DIRT]: [5, 'SNARVEI'] };

function atlas() {
  return canvasTex(1024, (g, s) => {
    const w = s / CELLS, h = s / ROWS;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, s, s);
    const cell = (i, draw) => {
      g.save();
      g.translate((i % CELLS) * w, Math.floor(i / CELLS) * h);
      g.beginPath();
      g.rect(0, 0, w, h);
      g.clip();
      draw();
      g.restore();
    };
    for (const dir of [0, 1]) {
      cell(dir, () => {
        g.fillStyle = '#c8191e';
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#fff';
        g.translate(w / 2, h / 2);
        if (dir) g.scale(-1, 1);
        g.beginPath();
        const a = w * 0.2;
        g.moveTo(-w * 0.32, -h * 0.4); g.lineTo(-w * 0.32 + a * 1.4, -h * 0.4); g.lineTo(w * 0.36, 0); g.lineTo(-w * 0.32 + a * 1.4, h * 0.4); g.lineTo(-w * 0.32, h * 0.4); g.lineTo(w * 0.1, 0);
        g.fill();
      });
    }
    for (const [i, text] of Object.values(LABELS)) {
      const blue = text === 'SNARVEI';
      cell(i, () => {
        g.fillStyle = blue ? '#1259b8' : '#ffc21a';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = g.fillStyle = blue ? '#fff' : '#15151a';
        g.lineWidth = 12;
        g.strokeRect(13, 26, w - 26, h - 52);
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.save();
        g.translate(w / 2, h * 0.7);
        g.scale(1, 2); // ruta strekkes i bredden på skiltet
        g.font = '900 45px system-ui, sans-serif';
        g.fillText(text, 0, 0, w - 50);
        g.restore();
        g.translate(w / 2, h * 0.32);
        g.scale(1, 2);
        g.font = '900 78px system-ui, sans-serif';
        g.fillText(blue ? '↗' : '!', 0, 0);
      });
    }
  });
}

// Setter uv-ene til en geometri i én rute av atlaset (flate = hele ruta, ellers et punkt midt i den hvite).
function toCell(g, i, whole) {
  const uv = g.attributes.uv, x = i % CELLS, y = ROWS - 1 - Math.floor(i / CELLS);
  for (let k = 0; k < uv.count; k++) uv.setXY(k, (x + (whole ? uv.getX(k) : 0.5)) / CELLS, (y + (whole ? uv.getY(k) : 0.5)) / ROWS);
  return g;
}

function tint(g, r, gg, b) {
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set([r, gg, b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

// Skilt i lokalt rom: flaten i XY-planet, forsiden mot +z.
function signGeometry(cell, w, h, y) {
  const parts = [
    tint(toCell(new THREE.PlaneGeometry(w, h).translate(0, y, 0.06), cell, true), 1, 1, 1),
    tint(toCell(new THREE.BoxGeometry(w + 0.12, h + 0.12, 0.08), WHITE, false).translate(0, y, 0), 0.32, 0.34, 0.37),
  ];
  for (const x of [-w * 0.32, w * 0.32]) parts.push(tint(toCell(new THREE.BoxGeometry(0.12, y + h / 2 + 0.6, 0.12), WHITE, false).translate(x, (y + h / 2 - 0.6) / 2, -0.09), 0.45, 0.47, 0.5));
  return mergeGeometries(parts);
}

// Krappe svinger: { i0, len, dir } der dir er +1 for høyresving.
function sharpTurns(track) {
  const { pts, count } = track, span = 4;
  const k = pts.map((_, i) => {
    const a = pts[(i - span + count) % count], b = pts[(i + span) % count];
    return Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz) / (2 * span * SPACING);
  });
  const turns = [];
  for (let i = 0; i < count; i++) {
    const dir = Math.sign(k[i]);
    if (Math.abs(k[i]) < SHARP) continue;
    const last = turns[turns.length - 1];
    if (last && last.dir === dir && i - (last.i0 + last.len) < 6) last.len = i - last.i0 + 1;
    else turns.push({ i0: i, len: 1, dir });
  }
  return turns.filter((t) => t.len >= 6);
}

function signs(track) {
  const { pts, count } = track;
  const parts = [], m = new THREE.Matrix4(), e = new THREE.Euler();
  // Fritt for andre deler av banen (og ikke på en bro eller i en tunnel)?
  const free = (x, z, i) => pts[i].deck < 0.05 && !inTunnel(track, pts[i].s, 26) && pts.every((p, j) => {
    const d = Math.min(Math.abs(i - j), count - Math.abs(i - j));
    return d < 14 || (p.x - x) ** 2 + (p.z - z) ** 2 > (p.hw + 3) ** 2;
  });
  const cut = (s, lat) => (track.surfaces ?? []).some((f) => f.kind === DIRT && s > f.s0 - 6 && s < f.s1 + 6 && lat > f.lat0 - 3 && lat < f.lat1 + 3);
  const add = (i, sg, geo, back) => {
    i = (i + count) % count;
    const p = pts[i], lat = sg * (p.hw + SIGN_LAT), x = p.x + p.nx * lat, z = p.z + p.nz * lat;
    if (!free(x, z, i) || cut(p.s, lat)) return false;
    const from = pts[(i - back + count) % count]; // skiltet vendes mot den som kommer
    m.makeRotationFromEuler(e.set(0, Math.atan2(from.x - x, from.z - z), 0)).setPosition(x, groundHeight(x, z), z);
    parts.push(geo.clone().applyMatrix4(m));
    return true;
  };
  const arrows = [signGeometry(0, 2.5, 2.1, 1.75), signGeometry(1, 2.5, 2.1, 1.75)];
  for (const t of sharpTurns(track)) {
    const n = Math.max(3, Math.min(7, Math.round(t.len / 4)));
    for (let k = 0; k < n; k++) add(Math.round(t.i0 + (t.len * (k + 0.15)) / n), -t.dir, arrows[t.dir > 0 ? 0 : 1], 14);
  }
  for (const f of track.surfaces ?? []) {
    const [cell] = LABELS[f.kind] ?? [];
    if (cell === undefined) continue;
    const i = Math.round(wrapS(track, f.s0 - 26) / SPACING), sg = f.lat0 + f.lat1 < 0 ? -1 : 1;
    add(i, sg, signGeometry(cell, 3, 2.1, 2.1), 16);
  }
  if (!parts.length) return null;
  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ map: atlas(), vertexColors: true, roughness: 0.5, metalness: 0 }));
  mesh.castShadow = true;
  mesh.name = 'skilt';
  return mesh;
}

// Startportalen: to fagverkstårn, en bjelke over veien og et banner med banenavnet på begge sider.
function gantry(track) {
  const group = new THREE.Group(), start = posAt(track, 0, 0), hw = track.pts[0].hw;
  const y0 = groundHeight(start.x, start.z), half = hw + 2.6;
  const parts = [], paint = [];
  const beam = (a, b, t, c) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
    const g = new THREE.BoxGeometry(t, d.length(), t);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(...A.add(B).multiplyScalar(0.5).toArray());
    parts.push(tint(g, ...c));
  };
  const steel = [0.5, 0.53, 0.58], red = [0.62, 0.035, 0.025], R = 0.55, H = GANTRY_H + 3;
  // Fagverk mellom to endepunkter: fire langsgående rør med diagonaler (akse: 'y' for tårn, 'z' for bjelken).
  const truss = (axis, from, to, u0, v0, step) => {
    const at = (t, u, v) => (axis === 'y' ? [u, t, v0 + v] : [u, u0 + v, t]);
    const corners = [[-R, -R], [R, -R], [R, R], [-R, R]];
    for (const [u, v] of corners) beam(at(from, u, v), at(to, u, v), 0.16, steel);
    const n = Math.round((to - from) / step);
    for (let i = 0; i < n; i++) {
      const a = from + ((to - from) * i) / n, b = from + ((to - from) * (i + 1)) / n;
      corners.forEach(([u, v], k) => { const [p, q] = corners[(k + 1) % 4]; if (i % 2) beam(at(a, u, v), at(b, p, q), 0.07, steel); else beam(at(a, p, q), at(b, u, v), 0.07, steel); });
    }
  };
  for (const sg of [-1, 1]) {
    const z = sg * half, foot = groundHeight(start.x - Math.sin(start.theta) * z, start.z + Math.cos(start.theta) * z) - y0;
    truss('y', foot - 0.2, H, 0, z, 1.5);
    paint.push([z, foot]);
  }
  truss('z', -half, half, GANTRY_H + 2.6, 0, 1.5);
  for (const [z, foot] of paint) parts.push(tint(new THREE.BoxGeometry(2, 1.1, 2).translate(0, foot + 0.3, z), ...red)); // polstret fot
  const frame = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.38 }));
  frame.castShadow = true;
  group.add(frame);

  const W = half * 2 - 2.2, BH = 3;
  const canvas = document.createElement('canvas');
  canvas.width = 2048; canvas.height = 256;
  const g = canvas.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#e0301f'); grad.addColorStop(1, '#8f1009');
  g.fillStyle = grad;
  g.fillRect(0, 0, 2048, 256);
  const q = 32;
  for (let x = 0; x < 7; x++) for (let y = 0; y < 8; y++) for (const ox of [0, 2048 - 7 * q]) { g.fillStyle = (x + y) % 2 ? '#101014' : '#f5f5f2'; g.fillRect(ox + x * q, y * q, q, q); }
  g.fillStyle = 'rgba(255,255,255,.9)';
  g.fillRect(7 * q, 0, 2048 - 14 * q, 8); g.fillRect(7 * q, 248, 2048 - 14 * q, 8);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'italic 900 150px "Avenir Next", system-ui, sans-serif';
  g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowOffsetX = 7; g.shadowOffsetY = 8; g.shadowBlur = 2;
  g.fillStyle = '#fff';
  g.fillText((track.name || 'Monstertruck-racet').toUpperCase(), 1024, 136, 1520);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const sides = [-1, 1].map((sg) => new THREE.PlaneGeometry(W, BH).rotateY((sg * Math.PI) / 2).translate(sg * (R + 0.14), GANTRY_H + 1.55, 0));
  const banner = new THREE.Mesh(mergeGeometries(sides), new THREE.MeshStandardMaterial({ map, roughness: 0.6, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.22 }));
  banner.castShadow = true;
  banner.name = 'banner';
  group.add(banner);
  group.position.set(start.x, y0, start.z);
  group.rotation.y = -start.theta;
  return group;
}

export function buildRoadside(track) {
  const group = new THREE.Group();
  group.add(gantry(track));
  const s = signs(track);
  if (s) group.add(s);
  return group;
}
