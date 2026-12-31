// Berøringskontroller for iPhone og iPad: styrepute og hopp for venstre tommel, gass og brems for høyre.
//
// Høyre tommel holder gassen hele tiden, så venstre må kunne svinge og hoppe samtidig (hopp-drift). Derfor er styringen
// bare vannrett og hoppet bare loddrett for den samme fingeren: hopp ligger rett over puta og flytter seg sammen med den,
// og tommelen skyves opp for å hoppe uten at svingen endrer seg. Puta legger seg der tommelen settes ned.
const REACH = 1.3; // de runde knappene: hvor langt utenfor knappen fingeren fortsatt teller (i radier)
const FULL = 0.62; // full sving før fingeren er helt ute ved kanten av puta
const DEAD = 0.08;
// Hoppet, i px fra underkanten av knappen (tommelen er like stor på alle skjermer):
const PRESS = -4; // skyves tommelen opp hit, er hoppet trykket,
const RELEASE = -18; // og det slippes først her, så en skjelvende tommel ikke hopper to ganger
const OVER = 16; // lenger opp følger puta med, så veien ned igjen (og til neste hopp) alltid er kort
const UNDER = 20; // så langt under midten av puta kan tommelen være før den følger med ned
const SLANT = 0.6; // en bevegelse som er slakere enn dette er styring: tommelen går i bue når den svinger
const STRETCH = 8; // px mellom hver gang retningen vurderes
const MARGIN = 12; // px utenfor hopp (oppover og til sidene) der et trykk fortsatt treffer
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const near = (f, el) => {
  const r = el.getBoundingClientRect();
  return Math.hypot(f.x - r.left - r.width / 2, f.y - r.top - r.height / 2) < (r.width / 2) * REACH;
};

export class TouchControls {
  constructor(root) {
    this.root = root;
    this.on = false;
    // pointerId -> { x, y, from, hop, last }. from: midten av puta for en finger som styrer (den blir på puta til den løftes),
    // ellers null. hop: fingeren holder hoppet. last: der retningen sist ble vurdert.
    this.fingers = new Map();
    this.stick = root.querySelector('[data-touch="stick"]'); // puta og hopp, som flyttes sammen
    this.pad = root.querySelector('[data-touch="steer"]');
    this.knob = this.pad.querySelector('i');
    this.jump = root.querySelector('[data-touch="jump"]');
    this.pedals = ['gas', 'brake'].map((id) => ({ el: root.querySelector(`[data-touch="${id}"]`), held: false }));
    this.steer = 0;
    this.jumping = false;
    root.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      e.preventDefault();
      try { root.setPointerCapture(e.pointerId); } catch { /* fingeren er alt borte */ }
      this.fingers.set(e.pointerId, this.land(e.clientX, e.clientY));
      this.update();
    });
    root.addEventListener('pointermove', (e) => {
      const f = this.fingers.get(e.pointerId);
      if (f) { f.x = e.clientX; f.y = e.clientY; this.update(); }
    });
    const release = (e) => { if (this.fingers.delete(e.pointerId)) this.update(); };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) root.addEventListener(type, release);
    root.addEventListener('contextmenu', (e) => e.preventDefault());
    // Dobbelttrykk og hold gir ellers tekstlupa til iOS over knappen, også med user-select: none. Den starter fra
    // touchstart, og preventDefault på pointerdown stopper den ikke.
    root.addEventListener('touchstart', (e) => { if (!e.target.closest('button')) e.preventDefault(); }, { passive: false });
  }

  show(on) {
    if (on === this.on) return;
    this.on = on;
    this.root.classList.toggle('hidden', !on);
    this.fingers.clear();
    this.update();
  }

  // Puta er skjult når telefonen er et ratt. Da er hopp en vanlig knapp.
  get steering() { return this.pad.offsetWidth > 0; }
  wheel() { return this.steering ? [...this.fingers.values()].find((f) => f.from) : null; }
  // Fra midten av puta opp til underkanten av hopp.
  get rise() { return this.pad.offsetTop + this.pad.offsetHeight / 2 - this.jump.offsetTop - this.jump.offsetHeight; }

  // Hva en finger som settes ned skal gjøre.
  land(x, y) {
    const r = this.root.getBoundingClientRect(), j = this.jump.getBoundingClientRect();
    const f = { x, y, from: null, hop: false, last: { x, y } };
    const onJump = x > j.left - MARGIN && x < j.right + MARGIN && y > j.top - MARGIN && y < j.bottom;
    if (!this.steering || x >= r.left + r.width / 2) return f;
    const wheel = this.wheel();
    // En finger til på venstre side, over puta, hopper bare. Den første beholder styringen.
    if (wheel && (onJump || y < wheel.from.y - this.pad.offsetHeight / 2)) { f.hop = true; return f; }
    // Holder den første hopp uten å ha svingt, er det den nye som skal styre.
    if (wheel?.hop && this.steer === 0) wheel.from = null;
    // Settes tommelen rett på hopp, legger puta seg under den, så den kan svinge derfra.
    f.hop = onJump;
    f.from = { x, y: onJump ? y + this.rise + OVER : y };
    return f;
  }

  update() {
    const all = [...this.fingers.values()], wheel = this.wheel();
    this.steer = 0;
    let reach = 0;
    if (wheel) {
      const { from, last } = wheel, { rise } = this;
      reach = (this.pad.offsetWidth / 2) * FULL;
      // Dras fingeren forbi full sving, følger midten med, så det svinger andre veien med en gang den snur.
      from.x = clamp(from.x, wheel.x - reach, wheel.x + reach);
      const v = (wheel.x - from.x) / reach;
      this.steer = Math.abs(v) < DEAD ? 0 : v;

      const dx = wheel.x - last.x, dy = wheel.y - last.y;
      if (Math.hypot(dx, dy) >= STRETCH) {
        if (Math.abs(dy) < Math.abs(dx) * SLANT) from.y += dy;
        wheel.last = { x: wheel.x, y: wheel.y };
      }
      from.y = clamp(from.y, wheel.y - UNDER, wheel.y + rise + OVER);
      wheel.hop = from.y - wheel.y > rise + (wheel.hop ? RELEASE : PRESS);
    }
    this.place(wheel?.from);
    this.knob.style.transform = `translateX(${this.steer * reach}px)`;
    this.jumping = this.steering ? all.some((f) => f.hop) : all.some((f) => near(f, this.jump));
    this.jump.classList.toggle('on', this.jumping);
    for (const b of this.pedals) {
      b.held = all.some((f) => !f.from && !f.hop && near(f, b.el));
      b.el.classList.toggle('on', b.held);
    }
  }

  // Midten av puta der tommelen står (innenfor skjermen), eller hvileplassen fra stilarket.
  place(at) {
    const { style, offsetWidth: w, offsetHeight: h } = this.stick;
    if (!at) { style.left = style.top = style.bottom = ''; return; }
    const r = this.root.getBoundingClientRect(), middle = this.pad.offsetTop + this.pad.offsetHeight / 2;
    style.left = `${clamp(at.x - r.left - w / 2, 0, r.width - w)}px`;
    style.top = `${clamp(at.y - r.top - middle, 0, r.height - h)}px`;
    style.bottom = 'auto';
  }

  player() {
    const [gas, brake] = this.pedals.map((b) => b.held);
    return { throttle: gas ? 1 : 0, steer: this.steer, brake: brake ? 1 : 0, jump: this.jumping };
  }
}
