// Berøringskontroller for iPhone og iPad: styrepute til venstre (jo lenger ut, jo mer sving), gass, brems og hopp til høyre.
// Puta legger seg der tommelen settes ned, og svingen måles derfra.
// Knappene treffes etter avstand og overlapper litt, så én tommel kan holde gassen og hoppe samtidig.
const REACH = 1.3; // hvor langt utenfor knappen fingeren fortsatt teller (i radier)
const FULL = 0.62; // full sving før fingeren er helt ute ved kanten av puta
const DEAD = 0.08;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class TouchControls {
  constructor(root) {
    this.root = root;
    this.on = false;
    this.fingers = new Map(); // pointerId -> { x, y, from }: from er der en styrefinger ble satt ned (ellers null), og den blir på puta
    this.pad = root.querySelector('[data-touch="steer"]');
    this.knob = this.pad.querySelector('i');
    this.buttons = ['gas', 'brake', 'jump'].map((id) => ({ id, el: root.querySelector(`[data-touch="${id}"]`), held: false }));
    this.steer = 0;
    root.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      e.preventDefault();
      try { root.setPointerCapture(e.pointerId); } catch { /* fingeren er alt borte */ }
      const r = root.getBoundingClientRect(), left = e.clientX < r.left + r.width / 2;
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, from: left ? { x: e.clientX, y: e.clientY } : null });
      this.update();
    });
    root.addEventListener('pointermove', (e) => {
      const f = this.fingers.get(e.pointerId);
      if (f) { f.x = e.clientX; f.y = e.clientY; this.update(); }
    });
    const release = (e) => { if (this.fingers.delete(e.pointerId)) this.update(); };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) root.addEventListener(type, release);
    root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  show(on) {
    if (on === this.on) return;
    this.on = on;
    this.root.classList.toggle('hidden', !on);
    this.fingers.clear();
    this.update();
  }

  update() {
    const all = [...this.fingers.values()];
    const wheel = all.find((f) => f.from);
    this.steer = 0;
    let reach = 0;
    if (wheel) {
      reach = (this.pad.offsetWidth / 2) * FULL;
      // Dras fingeren forbi full sving, følger midten med, så det svinger andre veien med en gang den snur.
      wheel.from.x = clamp(wheel.from.x, wheel.x - reach, wheel.x + reach);
      const v = (wheel.x - wheel.from.x) / reach;
      this.steer = Math.abs(v) < DEAD ? 0 : v;
    }
    this.place(wheel?.from);
    this.knob.style.transform = `translateX(${this.steer * reach}px)`;
    for (const b of this.buttons) {
      const r = b.el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      b.held = all.some((f) => !f.from && Math.hypot(f.x - x, f.y - y) < (r.width / 2) * REACH);
      b.el.classList.toggle('on', b.held);
    }
  }

  // Midten av puta der tommelen står (innenfor skjermen), eller hvileplassen fra stilarket.
  place(at) {
    const { style, offsetWidth: w, offsetHeight: h } = this.pad;
    if (!at) { style.left = style.top = style.bottom = ''; return; }
    const r = this.root.getBoundingClientRect();
    style.left = `${clamp(at.x - r.left - w / 2, 0, r.width - w)}px`;
    style.top = `${clamp(at.y - r.top - h / 2, 0, r.height - h)}px`;
    style.bottom = 'auto';
  }

  player() {
    const [gas, brake, jump] = this.buttons.map((b) => b.held);
    return { throttle: gas ? 1 : 0, steer: this.steer, brake: brake ? 1 : 0, jump };
  }
}
