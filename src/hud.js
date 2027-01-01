// HUD-en i én spillerrute: plassering, kort (mynter og runde), meldinger, driftmåler og fartsmåler.
// Elementene hentes én gang, og DOM-en røres bare når noe faktisk er endret, så HUD-en koster nesten ingenting per bilde.
import { driftTier, DRIFT_TIERS } from './sim/truck.js';
import { TYPE_ICONS, star } from './campaignicons.js';
import { fmtTime } from './stats.js';

const GAUGE_MAX = 240; // km/t ved fullt utslag
const GAUGE_SWEEP = 240; // grader fra 0 til fullt
const TURBO_FULL = 2.2; // sekunder turbo som fyller måleren
const NUMBER_EVERY = 70; // ms mellom hver gang farten skrives, så tallet er lesbart
const ROCKET_NEAR = 110;
// Det simuleringen sier om triks, vrak og start vises større (og med poeng) i «pop», så det gjentas ikke nederst.
const IN_POP = new Set(['KNUST!', 'RAKETTSTART!', 'TRIKS!', 'DOBBELT TRIKS!', 'TRIPPELT TRIKS!', 'Bommet på landingen!']);
const STAR_STEPS = 20; // så mange trinn fylles en stjerne i
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

class Text {
  constructor(el) { this.el = el; this.value = el.textContent; }
  set(v) { if (v !== this.value) { this.value = v; this.el.textContent = v; } }
}
class Style {
  constructor(el, prop) { this.el = el; this.prop = prop; this.value = null; }
  set(v) { if (v !== this.value) { this.value = v; this.el.style[this.prop] = v; } }
}
class Class {
  constructor(el) { this.el = el; this.value = el.className; }
  set(v) { if (v !== this.value) { this.value = v; this.el.className = v; } }
}

// Oppdraget i kortet, i et kampanjeløp uten motstandere: ditt eget tall mot det neste målet, og de tre stjernene. Den som er neste, fylles
// opp mens man nærmer seg. Mot klokka er alle tatt fra start, og den ytterste tømmes mens tiden går.
export class Mission {
  constructor(el, type, ti) {
    el.innerHTML = `<p>${TYPE_ICONS[type]}<b></b><small></small></p><div>${[0, 1, 2].map(() => `<i>${star()}${star('on')}</i>`).join('')}</div>`;
    this.ti = ti;
    this.time = type === 'time';
    this.value = new Text(el.querySelector('b'));
    this.goal = new Text(el.querySelector('small'));
    this.stars = [...el.querySelectorAll(':scope > div i')];
    this.got = this.stars.map((i) => new Class(i));
    this.fill = this.stars.map((i) => new Style(i.lastChild, 'clipPath'));
    this.last = 0;
  }

  // Det campaign.mission gir: { stars, goals: [★★, ★★★], values: tallet til hver spiller }.
  update({ stars, goals, values }) {
    const { time } = this, edge = time ? stars - 1 : stars; // stjernen som fylles eller tømmes
    const to = goals[edge - 1], from = goals[time ? edge : edge - 2] ?? 0; // to er undefined når det ikke er flere mål
    const show = (n) => (time ? fmtTime(n).slice(0, -2) : String(n)), k = to ? clamp((Math.max(...values) - from) / (to - from), 0, 1) : 0;
    this.value.set(show(values[this.ti]));
    this.goal.set(to ? `/${show(to)}` : '');
    this.fill.forEach((fill, i) => {
      const full = to && i === edge ? (time ? 1 - k : k) : i < stars ? 1 : 0;
      this.got[i].set(i < stars ? 'got' : '');
      fill.set(`inset(${Math.round((1 - full) * STAR_STEPS) * (100 / STAR_STEPS)}% 0px 0px)`);
    });
    if (this.last && stars !== this.last && (stars > this.last) !== time) { // den andre veien er det et nytt forsøk
      const up = stars > this.last;
      this.stars[Math.max(stars, this.last) - 1].animate([{ transform: 'none' }, { transform: up ? 'scale(2) rotate(-14deg)' : 'scale(.6)', offset: 0.3 }, { transform: up ? 'scale(.9) rotate(6deg)' : 'scale(1.1)', offset: 0.65 }, { transform: 'none' }], { duration: up ? 700 : 400, easing: 'ease-out' });
    }
    this.last = stars;
  }
}

// Skalaen på fartsmåleren: strek for hver 20 km/t, tall for hver 60 (endene ville kollidert med farten i midten).
function gaugeSvg() {
  const at = (kmh, r) => {
    const a = ((kmh / GAUGE_MAX) * GAUGE_SWEEP - GAUGE_SWEEP / 2 - 90) * (Math.PI / 180);
    return [(Math.cos(a) * r).toFixed(1), (Math.sin(a) * r).toFixed(1)];
  };
  const arc = (from, to, r, cls) => {
    const [x0, y0] = at(from, r), [x1, y1] = at(to, r);
    return `<path class="${cls}" d="M${x0} ${y0}A${r} ${r} 0 ${((to - from) / GAUGE_MAX) * GAUGE_SWEEP > 180 ? 1 : 0} 1 ${x1} ${y1}"/>`;
  };
  let ticks = '', labels = '';
  for (let v = 0; v <= GAUGE_MAX; v += 20) {
    const big = v % 60 === 0;
    const [x0, y0] = at(v, 43), [x1, y1] = at(v, big ? 35 : 39);
    ticks += `<path class="${big ? 'tick big' : 'tick'}" d="M${x0} ${y0}L${x1} ${y1}"/>`;
    if (big && v > 0 && v < GAUGE_MAX) { const [x, y] = at(v, 27.5); labels += `<text x="${x}" y="${+y + 2.6}">${v}</text>`; }
  }
  return `<svg viewBox="-50 -50 100 100" aria-hidden="true"><circle class="face" r="49"/>${arc(0, 150, 46, 'arc')}${arc(150, GAUGE_MAX, 46, 'arc hot')}${ticks}${labels}</svg>`;
}

export class PlayerHud {
  // rect: ruta i brøkdeler av skjermen. cls: 'small' (kompakt utgave), 'narrow' (meldingene under kortet), 'low' (plassering
  // og kort nederst) og 'right' (farten til høyre). color: fargen til trucken. mission: oppdragstypen i et kampanjeoppdrag.
  constructor(parent, ti, name, rect, cls, color, mission) {
    this.ti = ti;
    const el = document.createElement('div');
    el.className = `vp vp${ti} ${cls}`;
    el.style.cssText = `--c:${color};left:${rect.x * 100}%;top:${rect.y * 100}%;width:${rect.w * 100}%;height:${rect.h * 100}%`;
    el.innerHTML = `<div class="lines"></div>
      <div class="place"><span class="pos" id="pos-${ti}"></span><span class="of"></span></div>
      <div class="card"><div class="pname"></div>
        <div class="score"><span class="coin-icon"></span><span class="score-val" id="score-${ti}">0</span><span class="score-label">mynter</span></div>${mission ? '<div class="mission"></div>' : ''}
        <div class="lap" id="lap-${ti}"></div><div class="laptime"></div><div class="lapbest"></div></div>
      <div class="alerts"><div class="banner"><b></b><small></small></div><div class="rocket-warn" id="rw-${ti}"></div><div class="wrong" id="wrong-${ti}">Feil vei!</div><div class="pop" id="pop-${ti}"><b></b><small></small></div></div>
      <div class="dash"><div class="fx" id="fx-${ti}"></div><div class="meter"><i></i><u></u><u></u></div></div>
      <div class="speedo"><div class="dial">${gaugeSvg()}<div class="needle"></div></div><div class="kmh"><b id="speed-${ti}">0</b><small>km/t</small></div></div>`;
    el.querySelector('.pname').textContent = name;
    parent.append(el);
    const q = (s) => el.querySelector(s);
    this.pos = new Text(q('.pos'));
    this.of = new Text(q('.of'));
    this.score = new Text(q('.score-val'));
    this.lap = new Text(q('.lap'));
    this.lapTime = new Text(q('.laptime'));
    this.lapBest = new Text(q('.lapbest'));
    this.wrong = new Class(q('.wrong'));
    this.warn = new Text(q('.rocket-warn'));
    this.warnCls = new Class(q('.rocket-warn'));
    this.fx = new Text(q('.fx'));
    this.fxCls = new Class(q('.fx'));
    this.meter = new Class(q('.meter'));
    this.fill = new Style(q('.meter i'), 'transform');
    this.speed = new Text(q('.kmh b'));
    this.needle = new Style(q('.needle'), 'transform');
    this.lines = new Class(q('.lines'));
    this.pop = q('.pop');
    this.banner = q('.banner');
    this.mission = mission && new Mission(q('.mission'), mission, ti);
    this.speedAt = 0;
    this.lastPlace = 0;
  }

  // Melding fra RaceStats: triks, vrak og rakettstart i «pop», runder i «banner».
  show({ kind, text, sub, tone }) {
    const el = kind === 'banner' ? this.banner : this.pop;
    el.className = `${kind} ${tone}`;
    el.firstChild.textContent = text;
    el.lastChild.textContent = sub;
    el.getAnimations?.().forEach((a) => a.cancel());
    const hold = tone === 'last' ? 2600 : kind === 'banner' ? 1900 : 1300;
    el.animate([
      { opacity: 0, transform: 'scale(.3) rotate(-8deg)' },
      { opacity: 1, transform: 'scale(1.18) rotate(1deg)', offset: 130 / hold },
      { opacity: 1, transform: 'scale(1) rotate(-2deg)', offset: 230 / hold },
      { opacity: 1, transform: 'scale(1) rotate(-2deg)', offset: 0.8 },
      { opacity: 0, transform: 'translateY(-22px) scale(.92) rotate(-2deg)' },
    ], { duration: hold, easing: 'ease-out' });
  }

  setPlace(place, racing) {
    this.pos.set(`${place}.`);
    if (racing && this.lastPlace && place !== this.lastPlace) {
      const up = place < this.lastPlace;
      this.pos.el.getAnimations?.().forEach((a) => a.cancel());
      this.pos.el.animate([
        { transform: `translateY(${up ? 26 : -26}px) scale(.6)`, opacity: 0.2, color: up ? '#5dff7a' : '#ff5a4a' },
        { transform: 'scale(1.45)', opacity: 1, color: up ? '#5dff7a' : '#ff5a4a', offset: 0.45 },
        { transform: 'none', opacity: 1 },
      ], { duration: 480, easing: 'cubic-bezier(.2,.9,.3,1)' });
    }
    this.lastPlace = place;
  }

  // Rakett på vei mot denne trucken: varsle, og si fra om den kommer bakfra.
  rocketWarning(t, projectiles) {
    let best = ROCKET_NEAR, behind = false;
    for (const p of projectiles) {
      if (p.target !== this.ti || p.missed) continue;
      const d = Math.hypot(p.x - t.x, p.z - t.z);
      if (d < best) { best = d; behind = (p.x - t.x) * Math.cos(t.theta) + (p.z - t.z) * Math.sin(t.theta) < 0; }
    }
    return best >= ROCKET_NEAR ? '' : behind ? 'RAKETT BAKFRA! HOPP!' : 'RAKETT! HOPP!';
  }

  // force: skriv også det som ellers bare oppdateres av og til. mission: hvordan det ligger an i oppdraget.
  update(t, game, stats, now, force, mission) {
    const racing = game.state === 'racing';
    this.setPlace(game.place(t), racing);
    this.of.set(game.trucks.length > 1 ? `/${game.trucks.length}` : '');
    this.score.set(String(t.score));
    this.mission?.update(mission);
    this.lap.set(`Runde ${game.lap(t)}/${game.laps}`);
    const lapTime = racing && !t.finished ? stats.lapTime(this.ti, game.time) : null;
    this.lapTime.set(lapTime === null ? '' : fmtTime(lapTime));
    const best = stats.trucks[this.ti]?.best ?? null;
    this.lapBest.set(best === null ? '' : `Beste ${fmtTime(best)}`);
    this.wrong.set(racing && !t.finished && t.wrongWay > 1 ? 'wrong show' : 'wrong');
    const warn = racing && t.stun <= 0 ? this.rocketWarning(t, game.projectiles) : '';
    this.warn.set(warn);
    this.warnCls.set(warn ? 'rocket-warn show' : 'rocket-warn');

    const tier = driftTier(t.drift);
    let text = '', cls = '';
    if (racing) {
      if (t.finished) { text = 'I mål!'; cls = 'shield'; }
      else if (t.msgTimer > 0 && !IN_POP.has(t.msg)) { text = t.msg; cls = t.stun > 0 ? 'stun' : t.slick > 0 ? 'slick' : t.turbo > 0 ? 'turbo' : t.shield > 0 ? 'shield' : ''; }
      else if (t.stun > 0) { text = 'Truffet!'; cls = 'stun'; }
      else if (t.slick > 0) { text = 'Sladd!'; cls = 'slick'; }
      else if (tier > 0) { text = 'DRIFT'; cls = `drift${tier}`; }
      else if (t.turbo > 0) { text = 'TURBO!'; cls = 'turbo'; }
      else if (t.draft > 0.3) { text = 'Slipstream'; cls = 'draft'; }
      else if (t.shield > 0) { text = `Skjold ${Math.ceil(t.shield)}s`; cls = 'shield'; }
    }
    this.fx.set(text);
    this.fxCls.set(`fx ${cls}`);

    // Måleren: ladning mens man drifter (tre like felt som skifter farge ved hvert trinn), ellers turboen som renner ut.
    let meter = 'meter', fill = 0;
    if (racing && t.drift > 0.15) { // et kort rykk i styringen skal ikke blinke i måleren
      meter = `meter on tier${tier}`;
      const from = tier ? DRIFT_TIERS[tier - 1] : 0, to = DRIFT_TIERS[tier];
      fill = to ? (tier + clamp((t.drift - from) / (to - from), 0, 1)) / DRIFT_TIERS.length : 1;
    } else if (racing && t.turbo > 0) { meter = 'meter on turbo'; fill = clamp(t.turbo / TURBO_FULL, 0, 1); }
    this.meter.set(meter);
    if (meter !== 'meter') this.fill.set(`scaleX(${fill.toFixed(3)})`);
    this.lines.set(racing && (t.turbo > 0 || t.plane > 0) && !(t.rescue > 0) ? 'lines on' : 'lines');

    const kmh = Math.round(t.speed * 3.6);
    if (force || now - this.speedAt >= NUMBER_EVERY) { this.speedAt = now; this.speed.set(String(kmh)); }
    this.needle.set(`rotate(${Math.round(clamp(kmh / GAUGE_MAX, 0, 1) * GAUGE_SWEEP - GAUGE_SWEEP / 2)}deg)`);
  }
}
