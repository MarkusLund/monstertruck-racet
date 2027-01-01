// Input: tastatur (én eller to spillere) + opptil fire kontrollere (PS5 DualSense og Nintendo Switch 2), én per spiller.
// Each player's input is the combination of their keys and their assigned controller,
// so keyboard and controllers can be mixed freely.

// Tasteoppsettene. `truck` blar i truckene i menyen, og `turn`, `steer` og `leap` er teksten oppsettskjermen viser.
// Ikke bruk ⌘ eller ⌥: sammen med bokstavene til den andre spilleren blir de snarveier (⌘W lukker fanen).
export const SOLO_KEYS = {
  accel: ['ArrowUp', 'KeyW'], back: ['ArrowDown', 'KeyS'], left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], jump: ['Space', 'ShiftLeft', 'ShiftRight'],
  truck: ['KeyQ', 'KeyE'], turn: ['Q', 'E'], steer: 'Piltaster', leap: 'mellomrom',
};
export const LEFT_KEYS = {
  accel: ['KeyW'], back: ['KeyS'], left: ['KeyA'], right: ['KeyD'], jump: ['Space', 'ShiftLeft'],
  truck: ['KeyQ', 'KeyE'], turn: ['Q', 'E'], steer: 'WASD', leap: 'mellomrom',
};
export const RIGHT_KEYS = {
  accel: ['ArrowUp'], back: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], jump: ['ShiftRight'],
  truck: ['Comma', 'Period'], turn: [',', '.'], steer: 'Piltaster', leap: 'høyre ⇧',
};
// Spiller 5: tastaturet alene når fire kontrollere (Joy-Con) tar plass 1–4.
export const KEYBOARD_SEAT = 4;

// Standard Gamepad mapping (Chrome/Safari/Firefox on macOS map DualSense to this).
const BTN_CROSS = 0; // X
const BTN_R2 = 7;
const BTN_L2 = 6;
const BTN_CIRCLE = 1;
const BTN_TRIANGLE = 3;
const BTN_L1 = 4;
const BTN_R1 = 5;
const BTN_SHARE = 8;
const BTN_SQUARE = 2;
const BTN_OPTIONS = 9;
const BTN_DPAD_UP = 12;
const BTN_DPAD_DOWN = 13;
const BTN_DPAD_LEFT = 14;
const BTN_DPAD_RIGHT = 15;
const STICK_DEADZONE = 0.12;
const STICK_ON = 0.6, STICK_OFF = 0.35; // stikken som piltast i menyen: teller én gang per utslag
export const PAD_SLOTS = 4;
const BRIDGE_PAD_INDEX = 100; // Gamepad-indeks for Joy-Con via UDP-broen (src/web/joycon.js)
const NO_KEYS = { accel: [], back: [], jump: [], left: [], right: [] }; // spillere som bare har kontroller

// Hvem som får hvilke taster (plass -> oppsett). Er bare én av spiller 1 og 2 med, får den hele tastaturet, ellers deler
// de det. `active` er plassene som er med, og `hasPad` sier om en plass har kontroller.
export function keyboardLayout(active, hasPad) {
  if (active.includes(KEYBOARD_SEAT)) return { [KEYBOARD_SEAT]: SOLO_KEYS };
  const own = [0, 1].filter((k) => active.includes(k));
  if (own.length < 2) return own.length ? { [own[0]]: SOLO_KEYS } : {};
  // Kjører spiller 1 med kontroller, er mellomrom ledig for den som sitter alene ved tastaturet.
  if (hasPad(0) && !hasPad(1)) return { 0: { ...LEFT_KEYS, jump: ['ShiftLeft'], leap: 'venstre ⇧' }, 1: { ...RIGHT_KEYS, jump: ['Space', 'ShiftRight'], leap: 'mellomrom' } };
  return { 0: LEFT_KEYS, 1: RIGHT_KEYS };
}

// Nintendo Switch 2 (Pro Controller 2, Joy-Con 2, GameCube) via switch2mac eller annen Bluetooth-bro.
// Kjenner nettleseren enheten, får vi standard mapping (samme knappeindekser som over).
// Ellers (mapping !== 'standard') brukes Nintendos HID-rekkefølge: A=1, + =9, d-pad som hat-akse.
const SWITCH_ID = /057e|nintendo|switch|joy-?con|pro controller/i;
const BTN_A_RAW = 1;
const HAT_AXIS = 9;
export const isSwitchPad = (pad) => !!pad && SWITCH_ID.test(pad.id || '');
const isRawPad = (pad) => !!pad && pad.mapping !== 'standard';

// Hat-bryteren (d-pad) på ikke-standard kontrollere: åtte retninger fra -1 (opp) med steg på 2/7 med klokka, 1.29 = nøytral.
function hatDir(pad) {
  const v = pad.axes[HAT_AXIS];
  if (typeof v !== 'number' || v > 1.1 || v < -1.1) return { x: 0, y: 0 };
  const step = Math.round((v + 1) * 3.5); // 0=opp, 1=opp+høyre, 2=høyre, ...
  const dirs = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]];
  const [x, y] = dirs[step] || [0, 0];
  return { x, y };
}

// Kontrollerne fra UDP-broen (web/joycon.js) har ikke ○, så i menyene er bremseknappen «tilbake» der.
const brakeIsBack = (pad) => /UDP-bro/.test(pad.id || '');

const CONFIRM_KEYS = new Set(['Enter', 'NumpadEnter', 'Space']);

export class Input {
  constructor(target = window) {
    this.down = new Set();
    this.pressed = new Set(); // taster trykket siden forrige poll
    this.pressedQueue = new Set(); // samles opp her til neste poll
    this.metaKeys = new Set(); // taster trykket mens Cmd var nede (mister keyup på Mac)
    this.padSlots = Array(PAD_SLOTS).fill(null); // gamepad index assigned to player 0..3
    this.prevPadButtons = new Map(); // gamepad index -> boolean[]
    this.padEdges = new Map(); // gamepad index -> Set(button) newly pressed this poll
    this.pads = Array(PAD_SLOTS).fill(null);
    this.sticks = new Map(); // gamepad index -> { x, y, dx, dy } for stikken i menyen (dx/dy: nytt utslag i denne poll)
    this.rumbles = []; // per spiller: { strong, weak, until, sent, on } i performance.now()-tid
    this.keys = { 0: SOLO_KEYS }; // plass -> tasteoppsett (se keyboardLayout). Verten setter det når et løp starter.
    this.bridge = null; // JoyconBridge (UDP-bro) når switch2mac ikke kan lage virtuelle gamepader, eller NativePads i appen
    this.touch = null; // TouchControls (iPhone/iPad): hører til spiller 1

    target.addEventListener('keydown', (e) => {
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      const copy = e.code === 'KeyC' && (e.metaKey || e.ctrlKey); // adressen i menyen kopieres: det er ikke C for kampanjen
      if (!e.repeat && !copy) this.pressedQueue.add(e.code);
      this.down.add(e.code);
      // macOS sender ikke keyup for taster som trykkes mens Cmd holdes inne.
      if (e.metaKey && !e.code.startsWith('Meta')) this.metaKeys.add(e.code);
    });
    target.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      if (e.code.startsWith('Meta')) {
        for (const c of this.metaKeys) this.down.delete(c);
        this.metaKeys.clear();
      }
    });
    target.addEventListener('blur', () => {
      this.down.clear();
      this.metaKeys.clear();
    });
  }

  // Ble en tast eller kontrollerknapp trykket i siste poll? (padEdges har alle kontrollerne, også de som er i ro.)
  get anyPress() { return this.pressed.size > 0 || [...this.padEdges.values()].some((e) => e.size > 0); }

  // Call once per simulation step.
  poll() {
    const seen = this.pressed;
    this.pressed = this.pressedQueue;
    seen.clear();
    this.pressedQueue = seen;

    const list = [
      ...(navigator.getGamepads && !this.bridge?.exclusive ? Array.from(navigator.getGamepads()) : []),
      ...(this.bridge ? this.bridge.pads() : []),
    ].filter((p) => p && p.connected !== false);
    const present = new Set(list.map((p) => p.index));
    // Drop disconnected controllers from their slot.
    for (let s = 0; s < PAD_SLOTS; s++) {
      if (this.padSlots[s] !== null && !present.has(this.padSlots[s])) this.padSlots[s] = null;
    }
    // Assign new controllers to the first free player slot (stable assignment).
    for (const p of list.sort((a, b) => a.index - b.index)) {
      if (this.padSlots.includes(p.index)) continue;
      const free = this.padSlots.indexOf(null);
      if (free === -1) break;
      this.padSlots[free] = p.index;
    }

    this.padEdges.clear();
    const byIndex = new Map(list.map((p) => [p.index, p]));
    for (const p of list) {
      const now = p.buttons.map((b) => (typeof b === 'object' ? b.pressed : b > 0.5));
      if (isRawPad(p) && isSwitchPad(p)) {
        const h = hatDir(p);
        now[BTN_DPAD_UP] = now[BTN_DPAD_UP] || h.y > 0;
        now[BTN_DPAD_DOWN] = now[BTN_DPAD_DOWN] || h.y < 0;
        now[BTN_DPAD_LEFT] = now[BTN_DPAD_LEFT] || h.x < 0;
        now[BTN_DPAD_RIGHT] = now[BTN_DPAD_RIGHT] || h.x > 0;
        now[BTN_CROSS] = now[BTN_CROSS] || !!now[BTN_A_RAW]; // A bekrefter
      }
      const prev = this.prevPadButtons.get(p.index) || [];
      const edges = new Set();
      now.forEach((v, i) => v && !prev[i] && edges.add(i));
      this.padEdges.set(p.index, edges);
      this.prevPadButtons.set(p.index, now);
      const s = this.sticks.get(p.index) || { x: 0, y: 0, dx: 0, dy: 0 };
      for (const [axis, d, v] of [['x', 'dx', p.axes[0] || 0], ['y', 'dy', p.axes[1] || 0]]) {
        const at = Math.abs(v) > STICK_ON ? Math.sign(v) : Math.abs(v) < STICK_OFF ? 0 : s[axis];
        s[d] = at !== s[axis] ? at : 0;
        s[axis] = at;
      }
      this.sticks.set(p.index, s);
    }
    for (const idx of [...this.prevPadButtons.keys()]) {
      if (!present.has(idx)) { this.prevPadButtons.delete(idx); this.sticks.delete(idx); }
    }
    this.pads = this.padSlots.map((i) => (i === null ? null : byIndex.get(i) || null));
    this.refreshRumble();
  }

  // Vibrasjon til spiller k. Vanlige kontrollere får den som én effekt (vibrationActuator); Joy-Con
  // via broen, som må oppdateres jevnlig fordi appen stopper rumble av seg selv etter 0,5 s.
  rumble(k, strong, weak, ms) {
    const pad = this.pads[k];
    if (!pad) return;
    const now = performance.now();
    const r = (this.rumbles[k] ||= { strong: 0, weak: 0, until: 0, sent: 0, on: false });
    if (now >= r.until) { r.strong = 0; r.weak = 0; }
    else if (strong + weak < r.strong + r.weak) return; // en mynt skal ikke avbryte (eller forlenge) en eksplosjon
    r.strong = Math.max(r.strong, strong);
    r.weak = Math.max(r.weak, weak);
    r.until = Math.max(r.until, now + ms);
    r.sent = 0;
    if (pad.index < BRIDGE_PAD_INDEX) {
      try {
        pad.vibrationActuator?.playEffect('dual-rumble', {
          startDelay: 0, duration: ms, strongMagnitude: strong, weakMagnitude: weak,
        })?.catch?.(() => {});
      } catch { /* kontrolleren støtter ikke vibrasjon */ }
    }
  }

  refreshRumble() {
    if (!this.bridge) return;
    const now = performance.now();
    this.rumbles.forEach((r, k) => {
      const pad = this.pads[k];
      if (!r || !pad || pad.index < BRIDGE_PAD_INDEX) return;
      const slot = pad.index - BRIDGE_PAD_INDEX;
      if (now < r.until) {
        if (now - r.sent >= 150) { this.bridge.rumble(slot, r.strong, r.weak); r.sent = now; r.on = true; }
      } else if (r.on) {
        this.bridge.rumble(slot, 0, 0);
        r.on = false; r.strong = 0; r.weak = 0;
      }
    });
  }

  padButton(pad, i) {
    const b = pad && pad.buttons[i];
    if (!b) return 0;
    return typeof b === 'object' ? Math.max(b.value || 0, b.pressed ? 1 : 0) : b;
  }

  // Returns { throttle: 0..1, steer: -1..1 (positiv = høyre) }
  player(i) {
    const k = this.keys[i] || NO_KEYS;
    const pad = this.pads[i];
    const held = (codes) => codes.some((c) => this.down.has(c));
    let throttle = held(k.accel) ? 1 : 0;
    let steer = (held(k.right) ? 1 : 0) - (held(k.left) ? 1 : 0);
    let brake = held(k.back) ? 1 : 0;
    let jump = held(k.jump);
    if (pad) {
      const l2 = this.padButton(pad, BTN_L2);
      brake = Math.max(brake, l2 > 0.04 ? l2 : 0);
      jump = jump || this.padButton(pad, BTN_SQUARE) > 0.5 || this.padButton(pad, BTN_CROSS) > 0.5;
      const r2 = this.padButton(pad, BTN_R2);
      throttle = Math.max(throttle, r2 > 0.04 ? r2 : 0);
      const x = pad.axes[0] || 0;
      const stick = Math.abs(x) > STICK_DEADZONE ? (x - Math.sign(x) * STICK_DEADZONE) / (1 - STICK_DEADZONE) : 0;
      let dpad = this.padButton(pad, BTN_DPAD_RIGHT) - this.padButton(pad, BTN_DPAD_LEFT);
      if (isRawPad(pad) && isSwitchPad(pad)) dpad = hatDir(pad).x;
      steer = Math.max(-1, Math.min(1, steer + stick + dpad));
    }
    if (i === 0 && this.touch?.on) {
      const t = this.touch.player();
      throttle = Math.max(throttle, t.throttle);
      brake = Math.max(brake, t.brake);
      steer = Math.max(-1, Math.min(1, steer + t.steer));
      jump = jump || t.jump;
    }
    return { throttle, steer, brake, jump };
  }

  // "Start / confirm" from keyboard or any controller. Etter målgang teller ikke mellomrom, for det er hoppknappen. Det er ✕ også, men
  // den er OK på kontrolleren, så den teller igjen litt senere (cross).
  confirmPressed(space = true, cross = true) {
    for (const c of this.pressed) if (CONFIRM_KEYS.has(c) && (space || c !== 'Space')) return true;
    for (const edges of this.padEdges.values()) {
      if ((cross && edges.has(BTN_CROSS)) || edges.has(BTN_OPTIONS)) return true;
    }
    return false;
  }

  // Flytting i menyen: piltaster, d-pad og venstre stikke på alle kontrollerne. dy er positiv nedover, dx mot høyre, og pad er
  // plassen til kontrolleren som flyttet (-1: tastaturet).
  menuNav() {
    const key = (c) => (this.pressed.has(c) ? 1 : 0);
    let dx = key('ArrowRight') - key('ArrowLeft'), dy = key('ArrowDown') - key('ArrowUp'), pad = -1;
    for (const idx of this.padEdges.keys()) {
      const { x, y } = this.padMove(idx);
      if (x || y) pad = this.padSlots.indexOf(idx);
      dx += x;
      dy += y;
    }
    return { dx: Math.sign(dx), dy: Math.sign(dy), pad };
  }

  // Nye utslag på d-pad og stikke i denne poll.
  padMove(idx) {
    const edges = this.padEdges.get(idx), stick = this.sticks.get(idx), has = (b) => (edges.has(b) ? 1 : 0);
    return { x: has(BTN_DPAD_RIGHT) - has(BTN_DPAD_LEFT) + (stick?.dx || 0), y: has(BTN_DPAD_DOWN) - has(BTN_DPAD_UP) + (stick?.dy || 0) };
  }

  // menuNav, confirmPressed og menuBack for hver for seg, når flere velger samtidig: tastaturet (pad -1) og kontrollerne som gjorde noe.
  menuEach() {
    const key = (c) => (this.pressed.has(c) ? 1 : 0), list = [{
      pad: -1, dx: key('ArrowRight') - key('ArrowLeft'), dy: key('ArrowDown') - key('ArrowUp'), confirm: [...this.pressed].some((c) => CONFIRM_KEYS.has(c)), back: this.backPressed(),
    }];
    this.pads.forEach((p, k) => {
      if (!p) return;
      const edges = this.padEdges.get(p.index), { x, y } = this.padMove(p.index), { back, brakeBack } = this.menuPad(k);
      list.push({ pad: k, dx: Math.sign(x), dy: Math.sign(y), confirm: edges.has(BTN_CROSS) || edges.has(BTN_OPTIONS), back: back || brakeBack });
    });
    return list.filter((e) => e.dx || e.dy || e.confirm || e.back);
  }

  // Knappene spiller k trykket på kontrolleren sin i menyen. Kontrollere uten standard mapping har andre
  // knappenumre (A er 1 der), så de har bare hoppknappen.
  menuPad(k) {
    const pad = this.pads[k], edges = pad && this.padEdges.get(pad.index);
    if (!edges) return {};
    const has = (b) => !isRawPad(pad) && edges.has(b), brake = has(BTN_L2), bridged = brakeIsBack(pad);
    return {
      truck: (edges.has(BTN_SQUARE) || has(BTN_R1) ? 1 : 0) - (has(BTN_L1) ? 1 : 0),
      back: has(BTN_CIRCLE), brakeBack: bridged && brake, leave: !bridged && brake, deal: has(BTN_TRIANGLE), help: has(BTN_SHARE), options: has(BTN_OPTIONS),
    };
  }

  // R på tastaturet eller ☰ (Options) på en av kontrollerne holdes inne: starter et kampanjeløp på nytt (se host.js).
  get restartHeld() {
    return (this.down.has('KeyR') && !this.metaKeys.has('KeyR')) || this.pads.some((p) => !isRawPad(p) && this.padButton(p, BTN_OPTIONS) > 0.5);
  }

  backPressed() {
    return this.pressed.has('Escape');
  }

  // Tilbake i menyene og fra resultatskjermen. Under løpet er det bare Esc som teller, så ingen avbryter ved et uhell.
  // brake: bremseknappen teller på kontrollerne uten ○ (ikke rett etter målgang, da bremser folk fortsatt).
  menuBack(brake = true) {
    return this.backPressed() || this.pads.some((_, k) => { const p = this.menuPad(k); return p.back || (brake && p.brakeBack); });
  }

  padInfo(i) {
    const pad = this.pads[i];
    if (!pad) return null;
    const id = pad.id || '';
    if (pad.name) return { name: pad.name, index: pad.index }; // Apple TV vet det selv (tv/pads.js)
    if (/joy-?con/i.test(id)) return { name: 'Joy-Con', index: pad.index };
    if (isSwitchPad(pad)) return { name: 'Switch 2', index: pad.index };
    const name = /dualsense|0ce6|0df2/i.test(id) ? 'DualSense' : /054c/i.test(id) ? 'PlayStation' : 'Kontroller';
    return { name, index: pad.index };
  }
}
