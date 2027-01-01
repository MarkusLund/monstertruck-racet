// Kart over banen sett rett ovenfra: brukt av tilskuerpanelet under løpet og av banekortene i menyen.

const SURFACE_COLORS = ['', '#6b4a2b', '#8fdcff', '#c9a25a', '#8a6238']; // gjørme, is, grus og jord (se surfaces.js)
// Bakkefargen på kartet (midten og kanten) følger biomet.
export const GROUND = {
  fjord: ['#2c4a2a', '#1c2c1d'], orken: ['#8a5a2e', '#57371d'], sno: ['#7f93a8', '#4f6175'], strand: ['#2f7a72', '#1c4a4c'],
  vulkan: ['#4a2620', '#211316'], host: ['#6b4420', '#3a2817'], mane: ['#4a4d5c', '#22242e'], by: ['#2c2f55', '#171930'],
};

// Skalerer banen inn i et kvadrat med litt luft rundt. x mot høyre, z nedover (sett rett ovenfra).
function fit(track, size) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of track.pts) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  const pad = size * 0.09;
  const k = (size - pad * 2) / Math.max(maxX - minX, maxZ - minZ, 1);
  const ox = (size - (maxX - minX) * k) / 2 - minX * k, oz = (size - (maxZ - minZ) * k) / 2 - minZ * k;
  return (x, z) => [x * k + ox, z * k + oz];
}

// Banen tegnet på et eget lerret, og funksjonen som gjør om fra verden til kartet.
export function drawTrack(track, size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const map = fit(track, size);
  g.lineJoin = g.lineCap = 'round';
  g.beginPath();
  track.pts.forEach((p, i) => { const [x, y] = map(p.x, p.z); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
  g.closePath();
  g.strokeStyle = 'rgba(8, 10, 16, .85)';
  g.lineWidth = size * 0.06;
  g.stroke();
  g.strokeStyle = '#c9ced8';
  g.lineWidth = size * 0.032;
  g.stroke();
  const line = (i0, i1, color, width) => {
    g.beginPath();
    for (let i = i0; i <= i1; i++) { const p = track.pts[(i + track.count) % track.count]; g.lineTo(...map(p.x, p.z)); }
    g.strokeStyle = color;
    g.lineWidth = size * width;
    g.stroke();
  };
  // Tunnelene er mørke, og der banen krysser seg selv ligger den øverste delen over den andre.
  for (const t of track.tunnels || []) line(Math.round(t.s0 / 2), Math.round(t.s1 / 2), '#3b4150', 0.032);
  g.lineCap = 'butt';
  for (const b of track.bridges || []) {
    if (b.under < 0) continue;
    line(b.index - 9, b.index + 9, 'rgba(8, 10, 16, .85)', 0.06);
    line(b.index - 10, b.index + 10, '#c9ced8', 0.032);
  }
  g.lineCap = 'round';
  g.lineWidth = size * 0.032;
  // Felt med annet underlag (og snarveier ved siden av veien) i egen farge.
  for (const f of track.surfaces || []) {
    const lat = (f.lat0 + f.lat1) / 2;
    g.beginPath();
    for (let i = Math.ceil(f.s0 / 2); i <= f.s1 / 2; i++) {
      const p = track.pts[i % track.count], [x, y] = map(p.x + p.nx * lat, p.z + p.nz * lat);
      g.lineTo(x, y);
    }
    g.strokeStyle = SURFACE_COLORS[f.kind] || '#c9ced8';
    g.stroke();
  }
  // Ramper og boost-pads som små markeringer langs banen.
  const mark = (p, color) => {
    const [x, y] = map(p.x, p.z);
    g.fillStyle = color;
    g.beginPath(); g.arc(x, y, size * 0.014, 0, Math.PI * 2); g.fill();
  };
  for (const j of track.jumps || []) mark(track.pts[Math.round(j.s0 / 2) % track.count], '#ff9f2e');
  for (const pad of track.pads || []) mark(pad, '#3ad1ff');
  // Start/mål: rutete strek på tvers av banen.
  const p0 = track.pts[0];
  const [sx, sy] = map(p0.x, p0.z);
  g.save();
  g.translate(sx, sy);
  g.rotate(Math.atan2(p0.tz, p0.tx));
  const w = size * 0.022, h = size * 0.07;
  for (let k = 0; k < 4; k++) for (let m = 0; m < 2; m++) {
    g.fillStyle = (k + m) % 2 ? '#111' : '#fff';
    g.fillRect(-w / 2 + (m * w) / 2, -h / 2 + (k * h) / 4, w / 2, h / 4);
  }
  g.restore();
  return { canvas: c, map };
}
