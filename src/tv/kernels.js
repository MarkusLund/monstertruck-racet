// De tyngste løkkene i banebyggingen kjører i C++ (ios/TV/Motor/World.mm). Mangler de, brukes JavaScript-koden.
import * as THREE from 'three';
import { kernels } from '../sim/kernels.js';

const n = globalThis.__n;
if (n?.grid) {
  for (const k of ['grid', 'terrain', 'heights', 'far', 'tileNoise', 'weld']) kernels[k] = n[k];

  // De samme løkkene i three.js. Noe annet enn vanlige lister med tre desimaltall går den vanlige veien.
  const plain = (a) => a?.isBufferAttribute && a.itemSize === 3 && a.array instanceof Float32Array;
  const replace = (type, name, can, fn) => {
    const old = type.prototype[name];
    type.prototype[name] = function (...args) { return can(this) ? fn(this, ...args) : old.apply(this, args); };
  };
  for (const [name, m] of [['applyMatrix4', new Float64Array(16)], ['applyNormalMatrix', new Float64Array(9)]]) {
    replace(THREE.BufferAttribute, name, plain, (a, { elements }) => { m.set(elements); n.transform(a.array, m); return a; });
  }
  // Hele geometrien uten indeks.
  const floats = (g) => g.index && !Object.keys(g.morphAttributes).length && Object.values(g.attributes).every((a) => a.isBufferAttribute && a.array instanceof Float32Array);
  replace(THREE.BufferGeometry, 'toNonIndexed', floats, (g) => {
    const out = new THREE.BufferGeometry(), index = g.index.array;
    for (const [name, a] of Object.entries(g.attributes)) {
      const array = new Float32Array(index.length * a.itemSize);
      n.pick(a.array, index, a.itemSize, array);
      out.setAttribute(name, new THREE.BufferAttribute(array, a.itemSize, a.normalized));
    }
    for (const p of g.groups) out.addGroup(p.start, p.count, p.materialIndex);
    return out;
  });
  replace(THREE.BufferGeometry, 'computeVertexNormals', (g) => plain(g.attributes.position), (g) => {
    const { position, normal } = g.attributes;
    if (!plain(normal) || normal.count !== position.count) g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(position.count * 3), 3));
    n.vertexNormals(position.array, g.index?.array, g.attributes.normal.array);
    g.attributes.normal.needsUpdate = true;
  });
  const ball = new Float64Array(4), sphere = (o, [x, y, z, r]) => { (o.boundingSphere ??= new THREE.Sphere()).center.set(x, y, z); o.boundingSphere.radius = r; };
  replace(THREE.BufferGeometry, 'computeBoundingSphere', (g) => plain(g.attributes.position) && !g.morphAttributes.position, (g) => { n.bounds(g.attributes.position.array, ball); sphere(g, ball); });
  replace(THREE.InstancedMesh, 'computeBoundingSphere', (m) => m.count > 0, (m) => {
    const { geometry: g } = m;
    if (!g.boundingSphere) g.computeBoundingSphere();
    n.instanceBounds(m.instanceMatrix.array, m.count, Float64Array.of(...g.boundingSphere.center, g.boundingSphere.radius), ball);
    sphere(m, ball);
  });
}
