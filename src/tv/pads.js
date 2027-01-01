// Kontrollerne på Apple TV: som på iPhone, og med tegnene på knappene, Joy-Con på tvers, fjernkontrollen som en ekstra spiller og
// beskjed når en kontroller blir borte.
import { app, NativePads } from '../app/native.js';
import { isSingle, padName, sign } from './keys.js';

export const REMOTE = 110; // plassen til fjernkontrollen når den er med sammen med kontrollere (de har 100–103)
const TAP = 500; // ms: holdes ☰ lenger, er det «start på nytt» i kampanjen
const MENU = 9;
const press = (value) => ({ pressed: value > 0.5, touched: value > 0, value });
const most = (...values) => Math.max(...values.map((v) => v ?? 0));

export class TvPads extends NativePads {
  constructor() {
    super();
    Object.assign(this, { info: new Map(), live: false, onUse() {}, onMenu() {}, onLost() {}, extra: null, lights: new Map(), used: null, held: new Map() });
    app.on('padnames', (list) => { this.info = new Map(list.map((p) => [100 + p.slot, p])); this.lights.clear(); });
    app.on('pads', (list) => this.receive(list));
  }

  receive(list) {
    const before = this.list;
    this.list = list.map((p) => {
      const index = 100 + p.slot, { kind = '', signs = [] } = this.info.get(index) ?? {};
      const b = this.live && isSingle(kind) ? sideways(p.b) : p.b;
      return { id: `${p.id} ${kind}`, name: padName(kind, p.id), kind, signs: Array.from({ length: 10 }, (_, i) => sign(signs[i], i)), index, connected: true, mapping: 'standard', axes: p.a, buttons: b.map(press) };
    });
    for (const p of this.list) {
      const was = before.find((q) => q.index === p.index);
      if (p.buttons.some((b, i) => b.pressed && !was?.buttons[i]?.pressed) || Math.abs(p.axes[0]) > 0.6 || Math.abs(p.axes[1]) > 0.6) { this.used = p.index; this.onUse(); }
      this.menu(p);
    }
    for (const p of before) if (!this.list.some((q) => q.index === p.index)) { this.held.delete(p.index); this.onLost(p); }
  }

  // Et kort trykk på ☰ mens det kjøres.
  menu(p) {
    const down = p.buttons[MENU].pressed, at = this.held.get(p.index);
    if (down && at === undefined) this.held.set(p.index, this.live ? performance.now() : -Infinity);
    else if (!down && at !== undefined) {
      this.held.delete(p.index);
      if (this.live && performance.now() - at < TAP) this.onMenu(p);
    }
  }

  // Kontrollerne, og fjernkontrollen når den er med som en egen spiller.
  pads() { return this.extra ? [...this.list, { id: 'Fjernkontroll', name: 'Fjernkontroll', index: REMOTE, connected: true, mapping: 'standard', joined: true, ...this.extra() }] : this.list; }
  // Den som ble brukt sist: den bestemmer hvilke tegn skjermen viser.
  get latest() { return this.list.find((p) => p.index === this.used) ?? this.list[0] ?? null; }

  light(index, color) {
    if (index === REMOTE || this.lights.get(index) === color) return;
    this.lights.set(index, color);
    app.post('light', { slot: index - 100, color });
  }
}

// En Joy-Con på tvers i løpet, som i Mario Kart og på nettet (src/web/joycon.js): knappen til høyre (X) er gass, den nederste (A) og SL
// er brems, og resten er hopp. I menyen gjør knappene det som står på dem.
function sideways(b) {
  const to = b.map(() => 0);
  [to[7], to[6], to[2], to[MENU]] = [b[2], most(b[0], b[4]), most(b[1], b[3], b[5], b[6], b[7]), most(b[8], b[MENU])];
  return to;
}
// Fjernkontrollen som kontroller: gassen, bremsen, hoppet og svingen.
export const asPad = ({ throttle, brake, steer, jump }) => {
  const buttons = Array.from({ length: 17 }, () => press(0));
  [buttons[7], buttons[6], buttons[2]] = [throttle, brake, jump ? 1 : 0].map(press);
  // Input trekker fra dødsonen til en stikke, så den legges til her.
  return { axes: [steer && Math.sign(steer) * (0.12 + 0.88 * Math.abs(steer)), 0, 0, 0], buttons };
};
