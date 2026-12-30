// Bremse- og driftspor på bakken: et bånd per hjul som skrives inn i én forhåndsallokert ringbuffer (én tegning for alle).
// Hvert felt er en firkant mellom de to siste punktene hjulet la igjen. Shaderen blekner sporene etter alderen, og når
// bufferen er full skrives de eldste over. Ingen allokering mens spillet går.
import * as THREE from 'three';

const QUADS = 2400;
const LIFE = 16; // sekunder før et spor er borte
const GAP = 0.55; // minste avstand mellom to punkter (m)
const BREAK = 4; // hopper hjulet lenger enn dette, starter et nytt spor
const WHEELS = 20; // fem trucker med fire hjul

const VERT = `
attribute vec3 mark; // fødselstid, styrke, plass på tvers (-1..1)
attribute vec3 tint;
uniform float uTime;
varying vec3 vMark;
varying vec3 vTint;
#include <fog_pars_vertex>
void main() {
  float age = clamp((uTime - mark.x) / ${LIFE.toFixed(1)}, 0.0, 1.0);
  vMark = vec3(mark.y * (1.0 - age * age), mark.z, 0.0);
  vTint = tint;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
// To mørke striper med lysere midte, som et grovt dekk, og myke kanter.
const FRAG = `
varying vec3 vMark;
varying vec3 vTint;
#include <fog_pars_fragment>
void main() {
  float x = abs(vMark.y);
  float a = vMark.x * smoothstep(1.0, 0.72, x) * (0.6 + 0.4 * smoothstep(0.1, 0.4, x));
  if (a < 0.01) discard;
  gl_FragColor = vec4(vTint, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export class Skidmarks {
  constructor(scene) {
    const n = QUADS * 4, geo = new THREE.BufferGeometry(), index = new Uint16Array(QUADS * 6);
    for (let q = 0; q < QUADS; q++) index.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4 + 2, q * 4 + 1, q * 4 + 3], q * 6);
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    const attr = (name) => {
      const a = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    };
    this.pos = attr('position');
    this.markAttr = attr('mark');
    this.tint = attr('tint');
    this.attrs = [this.pos, this.markAttr, this.tint];
    this.fresh = 0; // felt som er skrevet, men ikke sendt til skjermkortet
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1; // under røyk og andre gjennomsiktige ting
    geo.setDrawRange(0, 0);
    scene.add(this.mesh);
    this.time = 0;
    this.next = 0;
    this.used = 0; // antall felt som er skrevet (tegnes)
    // Siste punkt per hjul: venstre og høyre kant (x, y, z hver), styrken der, og om hjulet er i gang med et spor.
    this.edge = new Float32Array(WHEELS * 6);
    this.strength = new Float32Array(WHEELS);
    this.on = new Uint8Array(WHEELS);
  }

  clear() {
    this.markAttr.array.fill(0);
    this.on.fill(0);
    this.next = this.used = this.fresh = 0;
    this.mesh.geometry.setDrawRange(0, 0);
  }

  update(dt) {
    this.time += dt;
    this.mesh.material.uniforms.uTime.value = this.time;
  }

  // Sender feltene som er skrevet siden sist til skjermkortet (ett stykke, eller to når bufferen går rundt).
  flush() {
    const n = Math.min(this.fresh, QUADS);
    if (!n) return;
    const from = (this.next - n + QUADS) % QUADS, first = Math.min(n, QUADS - from);
    for (const a of this.attrs) {
      a.addUpdateRange(from * 12, first * 12);
      if (n > first) a.addUpdateRange(0, (n - first) * 12);
      a.needsUpdate = true;
    }
    this.fresh = 0;
  }

  // Hjulet er i lufta eller ruller uten å sette spor.
  lift(w) { this.on[w] = 0; }

  // Hjul w er i (x, y, z) og beveger seg langs (dx, dz) (enhetsvektor). strength 0..1, rgb i lineære farger.
  mark(w, x, y, z, dx, dz, width, strength, rgb) {
    const e = this.edge, o = w * 6, half = width / 2;
    const lx = x + dz * half, lz = z - dx * half, rx = x - dz * half, rz = z + dx * half;
    if (this.on[w]) {
      const d = Math.hypot((e[o] + e[o + 3]) / 2 - x, (e[o + 2] + e[o + 5]) / 2 - z);
      if (d < GAP) return;
      if (d < BREAK) this.quad(w, lx, rx, lz, rz, y, strength, rgb);
    }
    this.on[w] = 1;
    e[o] = lx; e[o + 1] = y; e[o + 2] = lz; e[o + 3] = rx; e[o + 4] = y; e[o + 5] = rz;
    this.strength[w] = strength;
  }

  quad(w, lx, rx, lz, rz, y, strength, rgb) {
    const q = this.next, v = q * 12, e = this.edge, o = w * 6;
    const p = this.pos.array, m = this.markAttr.array, c = this.tint.array;
    for (let k = 0; k < 6; k++) p[v + k] = e[o + k];
    p[v + 6] = lx; p[v + 7] = y; p[v + 8] = lz; p[v + 9] = rx; p[v + 10] = y; p[v + 11] = rz;
    for (let k = 0; k < 4; k++) {
      m[v + k * 3] = this.time;
      m[v + k * 3 + 1] = k < 2 ? this.strength[w] : strength;
      m[v + k * 3 + 2] = k % 2 ? 1 : -1;
      c[v + k * 3] = rgb[0]; c[v + k * 3 + 1] = rgb[1]; c[v + k * 3 + 2] = rgb[2];
    }
    this.fresh++;
    this.next = (q + 1) % QUADS;
    if (this.used < QUADS) this.mesh.geometry.setDrawRange(0, ++this.used * 6);
  }
}
