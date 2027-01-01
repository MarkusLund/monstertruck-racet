// Utseendet til månen: grått, krateret støv i skarpt sollys under svart stjernehimmel, med jordkloden og Melkeveien over fjellene.
// Langs veien: lysende markører, romstasjoner med kupler, raketter, solcellepaneler, paraboler, flagg, astronauter og krystaller.
// Samme form på default-eksporten som fjord-visual.js.
import * as THREE from 'three';
import { groundHeight, roadDistance } from '../../sim/terrain.js';
import { mix, clamp01, mulberry, tileNoise, canvasTex, instancedCells, softBlob } from '../scenery-util.js';
import {
  part, box, cyl, ball, rod, assemble, glowMaterial, placer, halos, skyDome, skyPanorama, stars, alongRoad, sightLines, prominentSites,
} from './glow.js';

const SUN = new THREE.Vector3(-95, 66, 62).normalize(); // lav sol gir lange, skarpe skygger

// Bakkefarger (lineære RGB, ganges med den grå teksturen).
const C_DUST = [0.33, 0.325, 0.335], C_LIGHT = [0.62, 0.61, 0.6], C_MARE = [0.1, 0.105, 0.135], C_WARM = [0.4, 0.34, 0.285];
const WHITE = [0.82, 0.83, 0.86], GREY = [0.3, 0.32, 0.36], DARK = [0.06, 0.065, 0.08], GOLD = [0.8, 0.5, 0.12], RED = [0.72, 0.07, 0.05];
const CYAN = [0.16, 0.85, 1], AMBER = [1, 0.5, 0.1], WINDOW = [1, 0.74, 0.36];

// Fargen til ett punkt i bakkenettet (se fjord-visual.js for ctx).
function groundColor({ grade, cav, wob, patch, x, z, tint }) {
  let c = mix(C_DUST, C_WARM, patch * 0.4);
  // Mørke hav av størknet lava i store flekker.
  const mare = Math.sin(x * 0.0047 + tint[0].a) * Math.cos(z * 0.0053 + tint[1].b) + 0.35 * Math.sin(x * 0.013 + z * 0.009 + tint[2].a);
  c = mix(c, C_MARE, clamp01(mare * 1.5 - 0.1) * 0.75);
  // Kraterkanter og bratte sider er lyse (ferskt støv), bunnen er mørkere.
  c = mix(c, C_LIGHT, clamp01(-cav * 7) * 0.85 + clamp01((grade - 0.22) / 0.4) * 0.35);
  c = mix(c, C_MARE, clamp01(cav * 5) * 0.6);
  return c.map((v) => v * (1 + wob * 0.012));
}

// ---- Himmelen ----

let milkyWay = null, earthTex = null; // tunge teksturer som bare lages én gang (render.js frigjør dem på skjermkortet mellom banene)

function milkyWayTexture(share) {
  if (milkyWay) return milkyWay;
  const rand = mulberry(90210), S = 256;
  const n = tileNoise(S, rand);
  const at = (u, v) => n[(Math.floor(v * S) & 255) * S + (Math.floor(u * S) & 255)];
  const pole = new THREE.Vector3(0.62, 0.52, -0.4).normalize(), core = new THREE.Vector3(0.45, 0.35, 0.95).normalize();
  milkyWay = skyPanorama(1024 * share, 512 * share, rand, (d, out) => {
    const lat = d.x * pole.x + d.y * pole.y + d.z * pole.z;
    const toCore = Math.max(0, d.x * core.x + d.y * core.y + d.z * core.z);
    const cloud = at(d.x * 0.9 + d.y * 0.4 + 3, d.z * 0.9 - d.y * 0.5 + 3), fine = at(d.z * 2.3 + 5, d.x * 2.3 + d.y * 1.7 + 5);
    const band = Math.exp(-(((lat + (cloud - 0.5) * 0.16) / (0.13 + 0.09 * toCore)) ** 2));
    const lane = 1 - 0.75 * Math.exp(-(((lat + 0.015 + (fine - 0.5) * 0.2) / 0.035) ** 2)) * band; // støvbåndet i midten
    const v = band * lane * (0.35 + 0.65 * toCore) * (0.35 + cloud * 1.3);
    out[0] = 4 + v * 112 + v * toCore * 45;
    out[1] = 5 + v * 104 + v * toCore * 18;
    out[2] = 11 + v * 142;
  });
  return milkyWay;
}

// Jordkloden malt som en kule: hav, kontinenter, is og skyer, opplyst fra venstre (skiva dreies så lyset kommer fra sola), med blå atmosfære.
function earthTexture() {
  if (earthTex) return earthTex;
  const rand = mulberry(1969), N = 256;
  const land = tileNoise(N, rand, [[5, 0.5], [10, 0.27], [20, 0.14], [40, 0.09]]), cloud = tileNoise(N, rand, [[6, 0.35], [14, 0.3], [30, 0.22], [60, 0.13]]);
  const at = (map, u, v) => map[(Math.floor(v * N) & 255) * N + (Math.floor(u * N) & 255)];
  const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const light = new THREE.Vector3(-0.78, 0.12, 0.6).normalize();
  earthTex = canvasTex(512, (g, s) => {
    const img = g.createImageData(s, s), d = img.data;
    for (let py = 0; py < s; py++) {
      for (let px = 0; px < s; px++) {
        const x = ((px + 0.5) / s * 2 - 1) * 1.16, y = (1 - (py + 0.5) / s * 2) * 1.16, r2 = x * x + y * y, r = Math.sqrt(r2);
        const k = (py * s + px) * 4;
        const lit = (x * light.x + y * light.y) / Math.max(r, 1e-3);
        if (r > 1) { // atmosfæren utenfor kanten
          const a = Math.max(0, 1 - (r - 1) / 0.16) ** 2.4 * clamp01(0.35 + lit * 0.8);
          d[k] = 90; d[k + 1] = 165; d[k + 2] = 255; d[k + 3] = a * 190;
          continue;
        }
        const nz = Math.sqrt(1 - r2);
        const lon = Math.atan2(x * 0.94 - y * 0.34, nz), la = Math.asin(clamp01((x * 0.34 + y * 0.94 + 1) / 2) * 2 - 1); // skrå akse
        const u = lon / 6.283 * 1.6 + 0.3, v = la / 6.283 * 1.6 + 0.31;
        const L = smooth(0.5, 0.535, at(land, u, v)), warm = at(land, u + 0.4, v * 1.7);
        const ice = smooth(1.02, 1.18, Math.abs(la) + (warm - 0.5) * 0.5);
        const C = smooth(0.5, 0.72, at(cloud, u * 1.1 + 0.1 * Math.sin(la * 5), v * 1.9));
        const dry = smooth(0.42, 0.62, warm) * smooth(1, 0.35, Math.abs(la));
        let R = 0.02 + L * (0.07 + dry * 0.4), G = 0.12 + L * (0.13 + dry * 0.16), B = 0.36 - L * (0.28 - dry * 0.06);
        for (const w of [ice, C * 0.92]) { R += (0.92 - R) * w; G += (0.95 - G) * w; B += (1 - B) * w; }
        const dif = x * light.x + y * light.y + nz * light.z;
        const day = smooth(-0.1, 0.75, dif) * 1.15 + 0.012;
        const rim = (1 - nz) ** 3 * smooth(-0.25, 0.5, dif);
        const spec = L < 0.3 && C < 0.3 ? 0.3 * Math.max(0, dif) ** 24 : 0;
        const put = (o, c, a) => { d[k + o] = 255 * clamp01(c * day + a * rim + spec) ** 0.4545; };
        put(0, R, 0.25); put(1, G, 0.5); put(2, B, 0.95);
        d[k + 3] = 255 * clamp01((1.004 - r) * 120 + 0.75);
      }
    }
    g.putImageData(img, 0, 0);
  });
  return earthTex;
}

// Stjerner, Melkeveien, jorda og ei skarp, hvit sol. Jorda står litt til siden for startretningen, så den er det første man ser.
function sky({ track, cx, cz, rand, levels, gfx }, out) {
  const y = levels.base;
  out.add(skyDome(cx, y, cz, milkyWayTexture(gfx.skyShare)));
  out.add(stars(cx, y, cz, rand, 2600, 1.5, -0.03, 0.85), stars(cx, y, cz, rand, 260, 2.8, 0, 1));
  const sunA = Math.atan2(SUN.z, SUN.x), startA = Math.atan2(track.pts[0].tz, track.pts[0].tx);
  const away = (a) => Math.abs(Math.atan2(Math.sin(a - sunA), Math.cos(a - sunA)));
  const a = [startA + 0.27, startA - 0.27].sort((p, q) => away(q) - away(p))[0];
  const el = 0.275, R = 6400;
  const dir = new THREE.Vector3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el));
  const earth = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: earthTexture(), transparent: true, depthWrite: false, fog: false, toneMapped: false }));
  earth.scale.setScalar(2150);
  earth.position.set(cx, y, cz).addScaledVector(dir, R);
  earth.lookAt(cx, y, cz);
  // Dreies så den opplyste siden vender mot sola slik den ser ut fra banen.
  const right = new THREE.Vector3(-dir.z, 0, dir.x).normalize(), upv = new THREE.Vector3().crossVectors(right, dir);
  earth.rotateZ(Math.atan2(SUN.dot(upv), SUN.dot(right)) - Math.PI);
  earth.renderOrder = 1; // etter stjernene
  out.add(earth);
  const disc = new THREE.Sprite(new THREE.SpriteMaterial({ map: softBlob(), color: 0xffffff, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  disc.position.set(cx, y, cz).addScaledVector(SUN, 5200);
  disc.scale.set(330, 330, 1);
  out.add(disc);
}

// ---- Terrengdetaljer ----

// Trekker tilfeldige punkter på flat nok grunn utenfor veien. near: andelen som legges tett på veien (gir fartsfølelse).
function scatter({ track, cx, cz, inner, rand }, count, { minD = 3, maxD = Infinity, maxSlope = 0.4, near = 0.4 }) {
  const items = [];
  for (let tries = 0; tries < count * 14 && items.length < count; tries++) {
    let x, z;
    if (rand() < near) {
      const p = track.pts[Math.floor(rand() * track.count)], lat = (rand() < 0.5 ? -1 : 1) * (track.wallLat + minD + rand() ** 2 * 40);
      x = p.x + p.nx * lat; z = p.z + p.nz * lat;
    } else {
      x = cx + (rand() * 2 - 1) * inner * 0.92; z = cz + (rand() * 2 - 1) * inner * 0.92;
    }
    const d = roadDistance(x, z);
    if (d < track.wallLat + minD || d > maxD) continue;
    const gx = (groundHeight(x + 2, z) - groundHeight(x - 2, z)) / 4, gz = (groundHeight(x, z + 2) - groundHeight(x, z - 2)) / 4;
    if (Math.hypot(gx, gz) > maxSlope) continue;
    items.push({ x, y: groundHeight(x, z), z, gx, gz, d, rot: rand() * 6.3, shade: rand() });
  }
  return items;
}

// Kantete steiner og små nedslagskratre (lave ringer som legger seg etter bakken).
function rubble(ctx, out) {
  const { rand, track } = ctx;
  const e = new THREE.Euler(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3();
  const rocks = scatter(ctx, 900, { minD: 2.5, maxSlope: 0.7, near: 0.5 }).map((t) => ({
    ...t, s: (0.35 + rand() ** 4 * 4.2) * (t.d < track.wallLat + 14 ? 0.5 : 1), r: [rand(), rand(), rand()],
  })).filter((t) => t.d > track.wallLat + 2 + t.s * 1.7);
  instancedCells(rocks, new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), (t, m4) => {
    q.setFromEuler(e.set(t.r[0] * 6, t.r[1] * 6, t.r[2] * 6));
    m4.compose(v.set(t.x, t.y + t.s * 0.25, t.z), q, sc.set(t.s * (1 + t.r[0] * 0.6), t.s * (0.6 + t.r[1] * 0.5), t.s * (1 + t.r[2] * 0.5)));
  }, (t, c) => c.setRGB(0.24 + t.shade * 0.2, 0.235 + t.shade * 0.19, 0.24 + t.shade * 0.18), out);

  const profile = [[0.02, 0.03], [0.5, 0.06], [0.78, 0.2], [0.93, 0.36], [1.02, 0.36], [1.2, 0.14], [1.5, -0.12]].map(([r, h]) => new THREE.Vector2(r, h));
  const pits = scatter(ctx, 190, { minD: 5, maxSlope: 0.3, near: 0.35, maxD: 260 }).map((t) => ({ ...t, s: 0.8 + rand() ** 3 * 4.4 })).filter((t) => t.d > track.wallLat + 2 + t.s * 1.5);
  instancedCells(pits, new THREE.LatheGeometry(profile, 11), new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide }), (t, m4) => {
    q.setFromUnitVectors(up, nrm.set(-t.gx, 1, -t.gz).normalize());
    m4.compose(v.set(t.x, t.y, t.z), q, sc.set(t.s, t.s * 0.75, t.s));
  }, (t, c) => c.setRGB(0.34 + t.shade * 0.14, 0.335 + t.shade * 0.14, 0.34 + t.shade * 0.13), out, { shadow: false });
}

// Krystaller i klynger: skrå sekskantede spisser som lyser svakt i cyan og fiolett.
function crystals(ctx, out, glows) {
  const { rand } = ctx;
  const spike = (h, r, x, z, tilt, dir, v) => {
    const g = new THREE.CylinderGeometry(r * 0.75, r, h, 6).translate(0, h / 2, 0);
    const tip = new THREE.ConeGeometry(r * 0.75, r * 1.7, 6).translate(0, h + r * 0.85, 0);
    return [[g, 0.35], [tip, 0.7]].map(([o, k]) => part(o.rotateZ(tilt).rotateY(dir).translate(x, -0.3, z), [v, v, v], k));
  };
  const geo = assemble([spike(3.4, 0.55, 0, 0, 0.08, 0, 1), spike(2.2, 0.42, 0.7, 0.3, -0.5, 0.3, 0.8), spike(1.8, 0.36, -0.6, 0.4, 0.55, -0.6, 0.9), spike(1.5, 0.3, 0.1, -0.7, 0.5, 1.6, 0.75), spike(1, 0.26, -0.3, 0.9, 0.5, -2, 0.7)].flat());
  const items = scatter(ctx, 70, { minD: 5, maxSlope: 0.35, near: 0.75, maxD: 170 }).map((t) => ({ ...t, s: 0.65 + rand() ** 2 * 1.5, rgb: t.shade < 0.6 ? [0.1, 0.62, 0.85] : [0.45, 0.16, 0.95] }))
    .filter((t) => t.d > ctx.track.wallLat + 2 + t.s * 2);
  instancedCells(items, geo, glowMaterial({ roughness: 0.25, flatShading: true }), placer(), (t, c) => c.setRGB(...t.rgb), out);
  for (const t of items) glows.push({ x: t.x, y: t.y + t.s * 1.3, z: t.z, size: t.s * 5, rgb: t.rgb.map((v) => v * 0.3) });
}

// ---- Langs veien ----

// Markører med lysende topp på begge sider: gir fart og viser hvor veien går.
function markers(ctx, out, glows) {
  const geo = assemble([cyl(0.3, 0.42, 0.35, 0, 0.1, 0, GREY, 0, 8), cyl(0.09, 0.12, 1.9, 0, 1.1, 0, WHITE, 0, 6), cyl(0.22, 0.22, 0.75, 0, 2.3, 0, [1, 1, 1], 1.6, 8), cyl(0.27, 0.27, 0.1, 0, 2.73, 0, DARK, 0, 8)]);
  const items = alongRoad(ctx.track, 24, 23.4).map((t) => ({ ...t, rgb: Math.floor(t.i / 60) % 2 ? AMBER : CYAN }));
  instancedCells(items, geo, glowMaterial(), placer(), (t, c) => c.setRGB(...t.rgb), out, { thin: false });
  for (const t of items) glows.push({ x: t.x, y: t.y + 2.3, z: t.z, size: 2.6, rgb: t.rgb.map((v) => v * 0.75) });
}

// Flagg (stivet opp med en stang øverst, som på månen): norske, røde og blå.
function flags(ctx, out) {
  const cloth = (list) => assemble([rod([0, 0, 0], [0, 6.2, 0], 0.07, WHITE, 0), rod([0, 6.1, 0], [3.3, 6.1, 0], 0.05, WHITE, 0), ...list]);
  // Felt [x0, x1, y0, y1, farge, dybde] på duken, der begge sider har samme mønster.
  const field = (x0, x1, y0, y1, rgb, d) => box(x1 - x0, y1 - y0, d, (x0 + x1) / 2, (y0 + y1) / 2, 0, rgb, 0.25);
  const R = [0.68, 0.03, 0.05], B = [0.01, 0.05, 0.28], W = [0.9, 0.9, 0.9];
  const norsk = cloth([field(0.08, 3.28, 3.7, 6.05, R, 0.04), field(0.08, 3.28, 4.58, 5.17, W, 0.06), field(0.95, 1.55, 3.7, 6.05, W, 0.06), field(0.08, 3.28, 4.73, 5.02, B, 0.08), field(1.1, 1.4, 3.7, 6.05, B, 0.08)]);
  const vimpel = cloth([field(0.08, 3.28, 3.9, 6.05, [1, 1, 1], 0.05), field(0.08, 3.28, 4.75, 5.2, W, 0.07)]);
  const place = placer();
  const spots = alongRoad(ctx.track, 58, 26, 20).map((t) => ({ ...t, rot: t.rot + Math.PI })); // duken peker bort fra veien og ses rett på når man kommer kjørende
  const mat = glowMaterial();
  instancedCells(spots.filter((_, i) => i % 3 === 0), norsk, mat, place, null, out);
  instancedCells(spots.filter((_, i) => i % 3 !== 0), vimpel, mat, place, (t, c) => (t.i % 4 < 2 ? c.setRGB(0.8, 0.3, 0.03) : c.setRGB(0.03, 0.22, 0.7)), out);
}

// Astronauter som heier: hvit drakt, gullvisir og ryggsekk. Noen vinker.
function astronauts(ctx, out) {
  const { rand, track } = ctx;
  const suit = [0.78, 0.79, 0.82];
  const figure = (wave) => assemble([
    cyl(0.24, 0.28, 0.95, 0, 0.5, 0.26, suit, 0, 7), cyl(0.24, 0.28, 0.95, 0, 0.5, -0.26, suit, 0, 7), box(0.62, 0.22, 0.44, 0.08, 0.1, 0.27, GREY), box(0.62, 0.22, 0.44, 0.08, 0.1, -0.27, GREY),
    cyl(0.46, 0.42, 1.05, 0, 1.45, 0, suit, 0, 9), box(0.4, 1.1, 0.85, -0.5, 1.6, 0, [0.55, 0.57, 0.6]), box(0.1, 0.28, 0.5, 0.42, 1.55, 0, [0.9, 0.35, 0.05], 0.3),
    ball(0.5, 0, 2.35, 0, suit, 0, 8), ball(0.4, 0.17, 2.37, 0, GOLD, 0.25, 8),
    rod([0, 1.85, 0.42], wave ? [0.1, 2.9, 0.95] : [0.25, 1.05, 0.72], 0.17, suit, 0, 6), rod([0, 1.85, -0.42], [0.25, 1.05, -0.72], 0.17, suit, 0, 6),
  ]);
  const groups = [];
  for (const t of alongRoad(track, 74, 24.5, 34)) {
    if (rand() < 0.45) continue;
    const n = 1 + Math.floor(rand() * 4);
    for (let k = 0; k < n; k++) {
      const x = t.x - Math.cos(t.rot) * rand() * 3.5 + Math.sin(t.rot) * (k - n / 2) * 2, z = t.z + Math.sin(t.rot) * rand() * 3.5 + Math.cos(t.rot) * (k - n / 2) * 2;
      if (roadDistance(x, z) > track.wallLat + 3) groups.push({ x, y: groundHeight(x, z), z, rot: t.rot + (rand() - 0.5) * 0.7, s: 1.1, wave: rand() < 0.6 });
    }
  }
  const mat = glowMaterial({ roughness: 0.45 }), place = placer();
  instancedCells(groups.filter((t) => t.wave), figure(true), mat, place, null, out);
  instancedCells(groups.filter((t) => !t.wave), figure(false), mat, place, null, out);
}

// ---- Store motiver ----

// Romstasjon: hovedkuppel, to mindre, tunneler, sluse med lys og antenne. Midten i origo, slusa mot +x.
function baseGeometry() {
  const dome = (r, x, z) => {
    const parts = [cyl(r * 1.06, r * 1.12, 4.2, x, -0.9, z, GREY, 0, 20), cyl(r * 1.075, r * 1.075, 0.35, x, 1, z, CYAN, 1.3, 20)];
    parts.push(part(new THREE.SphereGeometry(r, 20, 7, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, 1.1, z), WHITE));
    for (let k = 0; k < 10; k++) { // ribber og en rad vinduer
      const a = (k / 10) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const at = (e, o) => [x + c * r * Math.cos(e) * o, 1.1 + r * Math.sin(e) * o, z + s * r * Math.cos(e) * o];
      parts.push(rod(at(0, 1.005), at(0.5, 1.005), 0.13, GREY), rod(at(0.5, 1.005), at(1.05, 1.005), 0.13, GREY), rod(at(1.05, 1.005), at(1.5, 1.005), 0.13, GREY));
      const b = a + Math.PI / 10, w = new THREE.CircleGeometry(r * 0.115, 10);
      w.rotateY(Math.PI / 2).rotateZ(0.42).translate(r * 0.915, r * 0.4, 0).rotateY(-b).translate(x, 1.15, z);
      parts.push(part(w, WINDOW, 1.7));
    }
    parts.push(cyl(r * 0.16, r * 0.2, 0.6, x, r + 1.2, z, GREY, 0, 10), ball(0.28, x, r + 1.8, z, [1, 0.1, 0.05], 2, 6));
    return parts;
  };
  const tunnel = (a, b) => [rod(a, b, 1.9, [0.68, 0.7, 0.74], 0, 12)];
  return assemble([
    ...dome(9.5, 0, 0), ...dome(6, -6, 16), ...dome(5, -7, -14.5), ...tunnel([-1, 1.4, 6], [-5, 1.4, 13]), ...tunnel([-1, 1.4, -6], [-6, 1.4, -11]),
    ...tunnel([8, 1.6, 0], [14.5, 1.6, 0]), box(3, 5.8, 5.2, 15, 0.9, 0, [0.6, 0.62, 0.66]), box(0.2, 3, 2.6, 16.55, 1.9, 0, WINDOW, 1.5), box(0.25, 0.4, 4.6, 16.55, 3.75, 0, AMBER, 1.8),
    box(6, 0.8, 3.4, 18, -0.1, 0, GREY),
    rod([-13, 0, 2], [-13, 15, 2], 0.18, WHITE), rod([-15, 9, 2], [-11, 9, 2], 0.1, WHITE), rod([-14.4, 11.5, 2], [-11.6, 11.5, 2], 0.1, WHITE), ball(0.35, -13, 15.2, 2, [1, 0.1, 0.05], 2, 6),
    ...[0, 1, 2].map((k) => cyl(1.7, 1.7, 5.4, 6 - k * 4.2, 1.4, 21, k % 2 ? GOLD : WHITE, 0, 12)),
  ]);
}

// Rakett på utskytingsrampe med tårn. Høyde ca. 40 m.
const rocketParts = (y = 0) => [
  cyl(3, 3, 18, 0, y + 14, 0, WHITE, 0, 18), cyl(3.04, 3.04, 1.6, 0, y + 8.2, 0, RED, 0, 18), cyl(3.04, 3.04, 1, 0, y + 21.6, 0, DARK, 0, 18), cyl(3.04, 3.04, 0.45, 0, y + 20.2, 0, RED, 0, 18),
  cyl(2.1, 3, 3, 0, y + 24.5, 0, WHITE, 0, 18), cyl(2.1, 2.1, 5, 0, y + 28.5, 0, [0.7, 0.72, 0.76], 0, 18), part(new THREE.ConeGeometry(2.1, 5.5, 18).translate(0, y + 33.7, 0), RED), rod([0, y + 36, 0], [0, y + 39.5, 0], 0.12, WHITE),
  part(new THREE.CylinderGeometry(1.5, 2.6, 2.6, 16, 1, true).translate(0, y + 3.8, 0), DARK),
  ...[0, 1, 2, 3].flatMap((k) => {
    const fin = new THREE.Shape([[0, 0], [3.4, -3.2], [3.4, -0.4], [0, 6]].map(([x, h]) => new THREE.Vector2(x, h)));
    const g = new THREE.ExtrudeGeometry(fin, { depth: 0.4, bevelEnabled: false }).translate(2.7, y + 5.4, -0.2).rotateY((k * Math.PI) / 2 + Math.PI / 4);
    const w = new THREE.CircleGeometry(0.62, 12).rotateY(Math.PI / 2).translate(2.16, y + 28.6, 0).rotateY((k * Math.PI) / 2);
    return [part(g, RED), part(w, WINDOW, 1.8)];
  }),
];
function rocketGeometry() {
  const tower = [];
  const X = -8.5, H = 34, leg = [[-1.6, -1.6], [-1.6, 1.6], [1.6, 1.6], [1.6, -1.6]];
  leg.forEach(([dx, dz], k) => {
    const [ex, ez] = leg[(k + 1) % 4];
    tower.push(rod([X + dx, -2, dz], [X + dx, H, dz], 0.24, RED));
    for (let h = 1; h < H; h += 5.5) tower.push(rod([X + dx, h, dz], [X + ex, Math.min(H, h + 5.5), ez], 0.13, WHITE, 0, 4), rod([X + dx, h, dz], [X + ex, h, ez], 0.13, WHITE, 0, 4));
  });
  for (const h of [12, 21, 28.5]) tower.push(box(4.4, 0.6, 1.2, X + 3.6, h, 0, GREY), box(4.4, 0.12, 1.3, X + 3.6, h - 0.4, 0, AMBER, 1.2));
  return assemble([
    cyl(13, 14.5, 5, 0, -2.1, 0, [0.42, 0.43, 0.46], 0, 28), part(new THREE.RingGeometry(11.6, 12.3, 40).rotateX(-Math.PI / 2).translate(0, 0.45, 0), AMBER, 1.1), cyl(4.6, 5, 1.2, 0, 0.8, 0, DARK, 0, 16),
    ...[0, 1, 2, 3].map((k) => { const a = (k * Math.PI) / 2; return rod([Math.cos(a) * 4.4, 0.5, Math.sin(a) * 4.4], [Math.cos(a) * 2.6, 5.6, Math.sin(a) * 2.6], 0.3, GREY); }),
    ...rocketParts(), ...tower, rod([X, H, 0], [X, H + 5, 0], 0.12, WHITE), ball(0.4, X, H + 5, 0, [1, 0.1, 0.05], 2, 6),
  ]);
}

// Stor parabol på fagverksfot, rettet oppover mot +x.
function dishGeometry() {
  const bowl = new THREE.LatheGeometry([[0.4, 0], [3, 0.45], [5.4, 1.5], [7.4, 3]].map(([r, h]) => new THREE.Vector2(r, h)), 24);
  const rim = new THREE.TorusGeometry(7.4, 0.16, 5, 28).rotateX(Math.PI / 2).translate(0, 3, 0);
  const head = [part(bowl.clone(), WHITE), part(bowl.scale(1, 1.06, 1).translate(0, -0.12, 0), [0.45, 0.47, 0.5]), part(rim, CYAN, 0.7), ...[0, 2.09, 4.19].map((a) => rod([Math.cos(a) * 5.4, 1.5, Math.sin(a) * 5.4], [0, 6.6, 0], 0.09, GREY)), cyl(0.5, 0.3, 1, 0, 6.6, 0, RED, 0, 8), ball(0.25, 0, 7.4, 0, [1, 0.1, 0.05], 2, 6)];
  for (const g of head) g.rotateZ(-0.85).translate(0, 9, 0);
  return assemble([
    ...head, cyl(0.9, 1.2, 3.4, -0.4, 7.4, 0, GREY, 0, 10), cyl(3.4, 3.8, 3.2, 0, -0.6, 0, [0.5, 0.52, 0.55], 0, 12),
    ...[0, 1, 2, 3].map((k) => { const a = (k * Math.PI) / 2 + 0.785; return rod([Math.cos(a) * 3, 0.8, Math.sin(a) * 3], [Math.cos(a) * 0.7, 6.6, Math.sin(a) * 0.7], 0.2, WHITE); }),
    box(2.6, 2.4, 3.4, -5, 0.6, 1.5, WHITE), box(0.1, 0.8, 1.6, -3.66, 0.9, 1.5, WINDOW, 1.5),
  ]);
}

// Månebil og landingsfartøy (gullfolie og bein) som står parkert.
function roverGeometry() {
  const wheels = [-1.7, 0, 1.7].flatMap((x) => [-1.35, 1.35].map((z) => part(new THREE.CylinderGeometry(0.62, 0.62, 0.5, 12).rotateX(Math.PI / 2).translate(x, 0.6, z), DARK)));
  return assemble([...wheels, box(4.6, 0.35, 2, 0, 1.15, 0, GREY), box(1.7, 1.3, 1.9, 0.9, 1.95, 0, WHITE), box(0.08, 0.7, 1.6, 1.78, 2.1, 0, CYAN, 0.7), box(1.7, 0.6, 1.8, -1.2, 1.6, 0, GOLD),
    rod([-1.8, 1.8, 0.6], [-1.8, 4, 0.6], 0.06, WHITE), part(new THREE.ConeGeometry(0.75, 0.5, 12, 1, true).rotateZ(2.2).translate(-1.8, 4.1, 0.6), WHITE), box(0.1, 0.3, 0.4, 2.34, 1.2, 0.65, WINDOW, 2), box(0.1, 0.3, 0.4, 2.34, 1.2, -0.65, WINDOW, 2)]);
}
function landerGeometry() {
  const legs = [0, 1, 2, 3].flatMap((k) => {
    const a = (k * Math.PI) / 2 + 0.785, c = Math.cos(a), s = Math.sin(a);
    return [rod([c * 2.3, 3, s * 2.3], [c * 4.6, 0.1, s * 4.6], 0.14, GOLD), rod([c * 2.3, 1.7, s * 2.3], [c * 4.2, 0.7, s * 4.2], 0.09, GOLD), cyl(0.8, 0.9, 0.3, c * 4.6, 0.05, s * 4.6, GREY, 0, 10)];
  });
  return assemble([...legs, cyl(2.6, 2.6, 2, 0, 2.6, 0, GOLD, 0, 8), cyl(0.7, 1.3, 1.2, 0, 1, 0, DARK, 0, 12), cyl(1.6, 2.2, 1.9, 0, 4.5, 0, WHITE, 0, 8), cyl(0.8, 1.5, 0.8, 0, 5.8, 0, [0.6, 0.62, 0.66], 0, 8),
    box(0.1, 0.55, 0.7, 1.9, 4.7, 0.55, WINDOW, 1.6), box(0.1, 0.55, 0.7, 1.9, 4.7, -0.55, WINDOW, 1.6), rod([0, 6, 0], [0, 8, 0], 0.06, WHITE), ball(0.2, 0, 8, 0, [1, 0.1, 0.05], 2, 6), rod([2.5, 3, 0], [4.4, 0, 0], 0.1, WHITE)]);
}

// Solcellepaneler i rader, vendt mot sola. Rutenettet er en tekstur, så hele panelet er to tegninger (panel og stativ).
function solarFarms(ctx, sites, out) {
  const cells = canvasTex(128, (g, s) => {
    g.fillStyle = '#c9d2e0';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const grad = g.createLinearGradient(0, (j * s) / 4, 0, ((j + 1) * s) / 4);
      grad.addColorStop(0, '#1b3fa8'); grad.addColorStop(1, '#0a1c5c');
      g.fillStyle = grad;
      g.fillRect((i * s) / 4 + 2, (j * s) / 4 + 2, s / 4 - 4, s / 4 - 4);
    }
  });
  const panel = new THREE.BoxGeometry(0.16, 4.2, 8.4).rotateZ(0.9).translate(0, 3.1, 0);
  const stand = assemble([rod([0, -1.5, 2.4], [0, 3, 2.4], 0.14, GREY), rod([0, -1.5, -2.4], [0, 3, -2.4], 0.14, GREY)]);
  const rot = Math.atan2(-SUN.z, SUN.x);
  const items = [];
  for (const s of sites) {
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      const a = i * 6.4, b = j * 9.4;
      const x = s.x + Math.cos(rot) * a + Math.sin(rot) * b, z = s.z - Math.sin(rot) * a + Math.cos(rot) * b;
      if (roadDistance(x, z) > ctx.track.wallLat + 7) items.push({ x, y: groundHeight(x, z), z, rot });
    }
  }
  instancedCells(items, panel, new THREE.MeshStandardMaterial({ map: cells, roughness: 0.3, metalness: 0.2 }), placer(), null, out);
  instancedCells(items, stand, glowMaterial(), placer(), null, out, { shadow: false });
}

// En rakett som letter i det fjerne med jevne mellomrom.
function launch({ cx, cz, inner, rand }, out) {
  const a = rand() * Math.PI * 2, r = inner * 0.95, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, y0 = groundHeight(x, z);
  const ship = new THREE.Mesh(assemble(rocketParts(-2)), glowMaterial());
  const flame = halos([{ x: 0, y: -5, z: 0, size: 16, sizeY: 34, rgb: [1, 0.55, 0.18] }, { x: 0, y: -1, z: 0, size: 8, rgb: [0.8, 0.8, 1] }], 4000);
  ship.add(flame);
  ship.scale.setScalar(1.3);
  ship.position.set(x, y0, z);
  ship.userData.moves = true; // resten av banen står stille (se panes.js)
  out.add(ship);
  const PERIOD = 34, BURN = 20;
  return (t) => {
    const u = (t + 26) % PERIOD; // letter ca. 8 s ut i løpet
    flame.visible = u < BURN;
    ship.visible = u < BURN || u > BURN + 4;
    ship.position.y = y0 + (u < BURN ? 2.6 * u * u : 0);
  };
}

export default {
  sunDir: SUN.toArray(),
  ownSky: true, // egen kuppel med Melkeveien
  sky: [[0, '#04050c'], [1, '#07080f']],
  env: { horizon: [0.16, 0.17, 0.22], zenith: [0.05, 0.06, 0.1], below: [0.34, 0.34, 0.35] },
  fog: { color: 0x0a0b12, near: 2200, far: 9000 }, // ingen luft: bare de fjerneste fjellene tones ned
  hemi: { sky: 0xa9bdf0, ground: 0x8d8a90, intensity: 0.85 }, // jordskinn og lys fra bakken, så skyggesidene ikke blir svarte
  sunColor: 0xfffaf0,
  sunIntensity: 4,
  sunGlow: 0xbfcfff,
  exposure: 1.1,
  road: { asphalt: 0x4c4f5a, dust: 0x9a989a, dustAmount: 0.55, shoulder: 0x76757a, line: 0xf4f6ff, curbA: 0xff5a1f, curbB: 0xf2f4f8, surfaces: { 1: 0x3a3536, 3: 0xa39e98, 4: 0x6f6a68 } },
  water: null,
  groundColor,
  decorate(ctx) {
    const { track, group } = ctx;
    const blocks = sightLines(track);
    const glows = [];
    sky(ctx, group);
    // De store motivene får plassene man ser best fra veien. Lange baner får flere av dem.
    const KINDS = {
      rocket: { r: 15, minD: 44, maxD: 140 }, base: { r: 21, minD: 46, maxD: 130 }, dish: { r: 8, minD: 34, maxD: 100 }, farm: { r: 18, minD: 42, maxD: 120 }, lander: { r: 6, minD: 30, maxD: 70 },
    };
    const order = ['rocket', 'base', 'dish', 'farm', 'base', 'rocket', 'lander', 'dish', 'farm', 'base', 'lander', 'rocket', 'dish', 'base', 'farm'].slice(0, 6 + Math.round(track.length / 220));
    const found = prominentSites(ctx, blocks, order.map((k) => KINDS[k]), { spacing: 44, maxRise: 11 });
    const of = (kind) => found.filter((s, i) => s && order[i] === kind).map((s) => ({ ...s, rot: s.face }));
    const rockets = of('rocket'), bases = of('base'), dishes = of('dish'), landers = of('lander');
    const mat = glowMaterial({ roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide }), place = placer();
    const put = (geo, sites) => instancedCells(sites, geo, mat, place, null, group);
    put(rocketGeometry(), rockets);
    put(baseGeometry(), bases);
    put(dishGeometry(), dishes);
    put(landerGeometry(), landers);
    put(roverGeometry(), [...bases, ...rockets, ...landers].flatMap((s) => { // månebiler parkert ved siden av
      const x = s.x + Math.cos(s.rot) * (s.r + 1) + Math.sin(s.rot) * 9, z = s.z - Math.sin(s.rot) * (s.r + 1) + Math.cos(s.rot) * 9;
      return roadDistance(x, z) > track.wallLat + 5 ? [{ x, y: groundHeight(x, z), z, rot: s.rot + 0.7, s: 1.15 }] : [];
    }));
    solarFarms(ctx, of('farm'), group);
    // Glorier på de store motivene (lokale koordinater dreid med rot).
    const glow = (s, x, y, z, size, rgb, blink) => glows.push({ x: s.x + Math.cos(s.rot) * x + Math.sin(s.rot) * z, y: s.y + y, z: s.z - Math.sin(s.rot) * x + Math.cos(s.rot) * z, size, rgb, blink });
    const BEACON = [1, 0.12, 0.06];
    for (const s of rockets) { glow(s, 0, 3, 0, 17, [0.6, 0.3, 0.08]); glow(s, -8.5, 39, 0, 5, BEACON, 3); }
    for (const s of bases) { glow(s, 17, 3, 0, 8, [0.75, 0.42, 0.14]); glow(s, 0, 2, 0, 17, [0.05, 0.2, 0.28]); glow(s, -13, 15.2, 2, 4, BEACON, 3.4); }
    for (const s of dishes) glow(s, 5.5, 14, 0, 3.4, BEACON, 2.6);
    for (const s of landers) glow(s, 0, 8, 0, 2.6, BEACON, 4);

    markers(ctx, group, glows);
    flags(ctx, group);
    astronauts(ctx, group);
    crystals(ctx, group, glows);
    rubble(ctx, group);
    const shine = halos(glows, 1100);
    group.add(shine);
    const lift = launch(ctx, group);
    return { update: (dt, t) => { shine.userData.tick(t); lift(t); } };
  },
};
