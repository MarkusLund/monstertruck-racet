// Portretter av truckene til menyen: trekvart forfra, gjennomsiktig bakgrunn, samme kamera for alle modellene så de kan sammenlignes.
// Alt tegnes med én egen WebGL-kontekst (opprettes ved første bruk) og kopieres til vanlige 2D-lerreter, som hurtiglagres.
import * as THREE from 'three';
import { PIVOT, PLAYER_COLORS, buildRig, disposeRig, sharedAssets, standStill, truckMaterial } from './truckmesh.js';
import { liveryTexture } from './truckgeo.js';
import { modelOr } from '../sim/trucks.js';

const MAX = 120; // portretter i hurtiglageret (rommer alle modeller og farger i to størrelser)
const FOV = 21.4;
const cache = new Map();
let studio = null;

function openStudio() {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(24, 1.6, 1, 60);
  const key = new THREE.DirectionalLight(0xfff2dc, 3.2), rim = new THREE.DirectionalLight(0xbcd6ff, 1.6);
  key.position.set(5, 8, 7);
  rim.position.set(-6, 5, -6);
  scene.add(new THREE.HemisphereLight(0xdfeaff, 0x5a5048, 1.5), key, rim);
  const { env, shadow } = sharedAssets();
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 4.8).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: shadow, color: 0, transparent: true, opacity: 0.55, depthWrite: false }));
  scene.add(blob);
  // Materialet beholdes mellom portrettene (bare lakkbildet byttes), så shaderen kompileres én gang.
  const mat = truckMaterial(null, env);
  mat.envMapIntensity = 0.9;
  mat.userData.brake.value = 0.9;
  return { renderer, scene, camera, mat };
}

function draw(model, color, width, height) {
  if (studio?.renderer.getContext().isContextLost()) { studio.renderer.dispose(); studio = null; }
  studio ??= openStudio();
  const { renderer, scene, camera, mat } = studio, c = PLAYER_COLORS[color];
  const aspect = width / height;
  camera.aspect = aspect;
  camera.position.set(12.5, 5.6, 10.2);
  camera.lookAt(0, 2.05, 0);
  // Synsfeltet passer til en rute på 1,6:1; smalere ruter får det videre, så trucken aldri kuttes.
  camera.fov = (2 * Math.atan(Math.tan((FOV * Math.PI) / 360) * Math.max(1, 1.6 / aspect)) * 180) / Math.PI;
  camera.updateProjectionMatrix();

  const spin = new THREE.Group();
  spin.position.y = PIVOT;
  mat.map = liveryTexture(model, c, color + 1);
  standStill(buildRig(spin, c, model, mat), 0.45);
  scene.add(spin);
  renderer.setSize(width, height, false);
  renderer.render(scene, camera);
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  out.getContext('2d').drawImage(renderer.domElement, 0, 0);
  scene.remove(spin);
  disposeRig(spin);
  mat.map.dispose();
  return out;
}

// Samme argumenter gir samme lerret hver gang: skal det vises to steder samtidig, må det kopieres.
export function truckPortrait(model, colorIndex, width = 320, height = 200) {
  const color = PLAYER_COLORS[colorIndex] ? colorIndex : 0, m = modelOr(model, color), w = Math.max(1, Math.round(width)), h = Math.max(1, Math.round(height));
  const key = `${m} ${color} ${w} ${h}`;
  let out = cache.get(key);
  if (!out) {
    out = draw(m, color, w, h);
    if (cache.size >= MAX) cache.delete(cache.keys().next().value);
    cache.set(key, out);
  }
  return out;
}
