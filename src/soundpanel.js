// Innstillingene: nivået på musikken og på motorer og effekter, og musikken av og på. Appen legger til grafikkvalget (app/screen.js).
// I et løp er det bare lyden, og da heter panelet «Lyd». Det ligger oppå spillet uten å stoppe det (flerspiller kan ikke pauses)
// og åpnes med L eller en knapp med data-sound="toggle". Mens det er åpent får spillet ingen taster, og kontrollerne styrer
// panelet (se openPanel i lobby.js).
const STEP = 5; // prosent per trykk på pil eller d-pad
const level = (kind, label) => `<div class="level"><label for="level-${kind}">${label}</label><output></output>
  <input id="level-${kind}" type="range" min="0" max="100" step="${STEP}" data-level="${kind}"></div>`;

export class SoundPanel {
  // blocked(): noe annet ligger oppå spillet, så L skal ikke åpne panelet.
  constructor(stage, sound, blocked) {
    this.sound = sound;
    stage.insertAdjacentHTML('beforeend', `<div id="sound" class="hidden"><div class="box" role="dialog" aria-labelledby="sound-title">
      <h2 id="sound-title"><span>Innstillinger</span><span>Lyd</span></h2>${level('music', 'Musikk')}${level('fx', 'Motorer og effekter')}
      <div class="buttons"><button data-music></button><button class="done">Ferdig <kbd>Esc</kbd></button></div></div></div>`);
    const el = this.el = stage.querySelector('#sound');
    this.box = el.querySelector('.box');
    this.music = el.querySelector('[data-music]');

    el.addEventListener('input', (e) => { sound.setLevel(e.target.dataset.level, e.target.value / 100); this.render(); });
    // Når effektnivået slippes, spilles en mynt, så man hører hvor høyt det er.
    el.addEventListener('change', (e) => { if (e.target.dataset.level === 'fx') sound.event({ type: 'coin' }); });
    this.music.addEventListener('click', () => { sound.toggleMusic(); this.render(); });
    el.querySelector('.done').addEventListener('click', () => this.toggle(false));
    // I menyen og etter målgang dekker bakgrunnen resten, så et trykk utenfor bare lukker panelet.
    el.addEventListener('click', (e) => { if (e.target === el) this.toggle(false); });
    // Under løpet slipper bakgrunnen trykk gjennom til berøringsknappene, og panelet lukkes likevel.
    document.addEventListener('pointerdown', (e) => {
      if (this.open && !el.contains(e.target) && !e.target.closest?.('[data-sound]')) this.toggle(false);
    });
    document.addEventListener('click', (e) => { if (e.target.closest('[data-sound="toggle"]')) this.toggle(); });
    // Fanges før spillet ser tastene, så piltaster, Enter, mellomrom og Esc bare gjelder panelet.
    window.addEventListener('keydown', (e) => this.key(e, blocked), true);
  }

  get open() { return !this.el.classList.contains('hidden'); }

  get items() { return [...this.el.querySelectorAll('input, button')].filter((b) => !b.disabled && b.offsetParent); }

  toggle(on = !this.open) {
    this.el.classList.toggle('hidden', !on);
    this.el.classList.remove('keys');
    if (on) { this.render(); this.items[0].focus(); }
    else if (this.el.contains(document.activeElement)) document.activeElement.blur();
  }

  key(e, blocked) {
    const shortcut = e.code === 'KeyL' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey;
    if (!this.open) {
      // L i et tekstfelt (romkoden) er en bokstav.
      if (!shortcut || blocked() || e.target.closest?.('input, select, textarea')) return;
    } else if (e.code === 'KeyM') return; // musikken av og på virker som ellers
    e.stopPropagation();
    this.sound.unlock();
    if (shortcut || e.code === 'Escape') this.toggle();
    this.el.classList.add('keys');
    const dir = { ArrowUp: { dx: 0, dy: -1 }, ArrowDown: { dx: 0, dy: 1 }, ArrowLeft: { dx: -1, dy: 0 }, ArrowRight: { dx: 1, dy: 0 } }[e.code];
    if (dir && (dir.dy || document.activeElement.type !== 'range')) { // glidebryteren tar pilene sidelengs selv
      e.preventDefault();
      this.nav(dir);
    }
  }

  // Kontroller (og pilene): opp og ned bytter rad, sidelengs drar glidebryteren eller flytter mellom knappene, bekreft trykker.
  nav({ dx, dy }, confirm, back) {
    if (back) { this.toggle(false); return; }
    if (!dx && !dy && !confirm) return;
    this.el.classList.add('keys');
    const { items } = this, now = items.find((b) => b === document.activeElement) ?? items[0];
    const rows = [...new Set(items.map((b) => b.parentElement))], inRow = (row) => items.filter((b) => b.parentElement === row);
    if (dy) {
      const row = inRow(rows[(rows.indexOf(now.parentElement) + dy + rows.length) % rows.length]);
      (row.find((b) => b.matches('[aria-pressed="true"]')) ?? row[0]).focus();
    } else if (dx && now.type !== 'range') {
      const row = inRow(now.parentElement);
      row[row.indexOf(now) + dx]?.focus();
    } else if (dx) {
      const before = now.value;
      now.stepUp(dx);
      if (now.value === before) return;
      for (const type of ['input', 'change']) now.dispatchEvent(new Event(type, { bubbles: true }));
    } else if (now.type !== 'range') now.click();
  }

  render() {
    const { levels, musicOn } = this.sound;
    for (const input of this.el.querySelectorAll('input')) {
      const kind = input.dataset.level, percent = Math.round(levels[kind] * 100);
      input.value = percent;
      input.previousElementSibling.textContent = kind === 'music' && !musicOn ? 'Av' : `${percent} %`;
    }
    this.music.innerHTML = `Musikk ${musicOn ? 'på' : 'av'} <kbd>M</kbd>`;
  }
}
