import { fmtTime } from './stats.js';
import { colorOf } from './sim/looks.js';
import { terrainBiome } from './sim/terrain.js';
import { GROUND, drawTrack } from './minimap.js';

// Tilskuerpanelet midt på delt skjerm: minikart over banen, hvor mange runder som gjenstår og stillingen.
// Vises for tilskuere (fjernspillere som ikke er med i løpet) og på vertens skjerm når den viser flere spillere.

const LIST_EVERY = 200; // ms mellom hver gang avstandene skrives, så de kan leses

export class RaceCenter {
  constructor(el) {
    this.el = el;
    el.innerHTML = `<div class="rc-badge" id="rc-badge"></div>
      <div class="rc-laps"><span id="rc-lap"></span><small id="rc-left"></small></div>
      <canvas class="rc-map"></canvas>
      <div class="rc-time" id="rc-time"></div>
      <ol class="rc-list" id="rc-list"></ol>
      <div class="rc-join" id="rc-join"></div>`;
    this.canvas = el.querySelector('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.base = null; // ferdigtegnet bane (lages på nytt når banen eller størrelsen endres)
    this.baseKey = '';
    this.listKey = '';
    this.listAt = -Infinity;
    this.final = false; // lederen er på siste runde
    this.texts = Object.fromEntries(['badge', 'lap', 'left', 'time', 'join'].map((id) => [id, el.querySelector(`#rc-${id}`)]));
    this.list = el.querySelector('#rc-list');
    // Bredden måles bare når den endres, så tegningen aldri tvinger fram ny layout.
    this.width = 0;
    new ResizeObserver(([e]) => { this.width = e.contentRect.width; }).observe(this.canvas);
  }

  // now: tidspunktet i ms (Infinity: oppdater alt med en gang).
  update(game, { badge = '', join = '', name = (i) => `Spiller ${i + 1}`, now = Infinity } = {}) {
    const order = game.order();
    if (this.width) this.drawMap(game, order);
    this.updateTexts(game, order[0], badge, join);
    if (now - this.listAt < LIST_EVERY && now !== Infinity) return;
    this.listAt = now === Infinity ? -Infinity : now;
    this.updateList(game, order, name);
  }

  drawMap(game, order) {
    const { canvas, ctx } = this;
    const size = Math.round(this.width * Math.min(window.devicePixelRatio || 1, 2));
    if (canvas.width !== size) canvas.width = canvas.height = size;
    const key = `${game.seed}|${size}|${game.track.pads?.length}|${game.track.jumps?.length}|${game.track.surfaces?.length}`;
    if (key !== this.baseKey) {
      this.baseKey = key;
      this.base = drawTrack(game.track, size);
      const [inner, outer] = GROUND[terrainBiome()] || GROUND.fjord;
      canvas.style.setProperty('--in', inner);
      canvas.style.setProperty('--out', outer);
    }
    const { map } = this.base;

    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(this.base.canvas, 0, 0);
    // Veisperrer og raketter.
    for (const b of game.barricades) {
      const [x, y] = map(b.x, b.z);
      ctx.fillStyle = '#ff7a1a';
      ctx.fillRect(x - size * 0.016, y - size * 0.016, size * 0.032, size * 0.032);
    }
    for (const p of game.projectiles) {
      const [x, y] = map(p.x, p.z);
      ctx.fillStyle = '#ff3b30';
      ctx.beginPath(); ctx.arc(x, y, size * 0.012, 0, Math.PI * 2); ctx.fill();
    }
    // Truckene, den bakerste tegnes først så lederen ligger øverst.
    for (let k = order.length - 1; k >= 0; k--) {
      const t = order[k];
      const [x, y] = map(t.x, t.z);
      const r = size * (t === order[0] ? 0.042 : 0.034);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(t.theta);
      ctx.fillStyle = colorOf(t.look, t.id).ui;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = size * 0.01;
      ctx.beginPath();
      ctx.moveTo(r * 1.25, 0);
      ctx.lineTo(-r * 0.8, r * 0.85);
      ctx.lineTo(-r * 0.45, 0);
      ctx.lineTo(-r * 0.8, -r * 0.85);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
      ctx.restore();
    }
  }

  updateTexts(game, leader, badge, join) {
    const lap = game.lap(leader);
    const left = game.laps - lap;
    this.text('badge', badge);
    this.texts.badge.classList.toggle('hidden', !badge);
    this.text('lap', game.state === 'countdown' ? 'Klar …' : `Runde ${lap}/${game.laps}`);
    this.text('left', game.state === 'countdown' ? `${game.laps} ${game.laps === 1 ? 'runde' : 'runder'}` : left === 0 ? 'Siste runde!' : `${left} ${left === 1 ? 'runde' : 'runder'} igjen`);
    this.final = game.state === 'racing' && left === 0;
    this.text('time', fmtTime(game.time));
    this.text('join', join);
  }

  updateList(game, order, name) {
    // Stillingen: plass, navn, runde og avstand til lederen.
    const { length } = game.track, front = Math.min(order[0].dist, length * game.laps); // den som er i mål, kjører videre
    const rows = order.map((t, i) => {
      const behind = Math.max(0, front - t.dist);
      const laps = Math.floor(behind / length);
      let gap = i === 0 ? 'Leder' : laps ? `−${laps} ${laps === 1 ? 'runde' : 'runder'}` : `−${Math.round(behind)} m`;
      if (t.finished) gap = 'I mål';
      const prog = Math.round(game.progress(t) * 100);
      return `<li style="--c:${colorOf(t.look, t.id).ui}"><b>${i + 1}</b><span class="nm">${name(t.id)}</span><span class="gp">${gap}</span><i style="width:${prog}%"></i></li>`;
    }).join('');
    if (rows !== this.listKey) { this.listKey = rows; this.list.innerHTML = rows; }
  }

  text(id, value) {
    const e = this.texts[id];
    if (e.textContent !== value) e.textContent = value;
  }
}
