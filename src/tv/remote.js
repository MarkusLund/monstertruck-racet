// Fjernkontrollen. I menyene er den et tastatur (sveip eller pil = piltast, klikk = Enter, tilbake = Esc, spill/pause = neste truck).
// I løpet er den en kontroller som gir gass selv: fingeren eller pilene svinger, klikk hopper, og spill/pause eller pil ned er brems.
// x og y er fingeren på flaten (fra der den ble lagt ned), ringX og ringY er piler og klikk på ringen (se ios/TV/Remote.swift).
import { app } from '../app/native.js';

const ON = 0.55, OFF = 0.3; // sveipet teller én gang til fingeren er tilbake nær midten …
const WAIT = 450, REPEAT = 140; // … eller holdes ute så lenge (ms)
const TURN = 0.3; // så mye lenger ut på den andre aksen må fingeren før et sveip bytter retning
const DEAD = 0.08, FULL = 0.75; // styring: fingeren trenger ikke helt ut til kanten
const SLID = 0.4; // er fingeren skjøvet så langt når ringen klikkes, er det et hopp i svingen

const key = (type, code) => window.dispatchEvent({ type, code, repeat: false, preventDefault() {} });
export const tap = (code) => { key('keydown', code); key('keyup', code); };
const arrow = (x, y) => (Math.abs(x) > Math.abs(y) ? (x > 0 ? 'ArrowRight' : 'ArrowLeft') : y > 0 ? 'ArrowUp' : 'ArrowDown');
const across = (way) => way === 'ArrowLeft' || way === 'ArrowRight';

export class Remote {
  constructor() {
    Object.assign(this, { live: false, going: false, x: 0, y: 0, ringX: 0, ringY: 0, a: false, play: false, menu: false, kinds: [], way: null, timer: null, typing: false, used: false, driven: false, free: () => true, onUse() {}, onBack: () => true, onPlay: () => false });
    Object.assign(this, { ready: false, hop: false, spent: false });
    app.on('remote', (x, y, ringX, ringY, a, play, menu) => this.move({ x, y, ringX, ringY, a, play, menu }));
    app.on('remotes', (kinds) => { this.kinds = kinds; });
    app.on('key', (code, down) => { if (down) { this.used = false; this.typing = true; this.onUse('keyboard'); } key(down ? 'keydown' : 'keyup', code); });
  }

  // Den styrer spiller 1 når den plassen ikke har noen kontroller, og ikke når noen kjører med et tastatur.
  get on() { return this.used && this.live && this.free(); }
  player() {
    const size = Math.min(1, Math.max(0, Math.abs(this.x) - DEAD) / (FULL - DEAD)), brake = this.play || this.ringY < -0.5;
    return {
      // Under nedtellingen er det klikket som gir gass, så en rakettstart må treffes her også.
      throttle: (this.going ? !brake : this.a) ? 1 : 0, brake: brake ? 1 : 0,
      steer: Math.abs(this.ringX) > 0.5 ? Math.sign(this.ringX) : Math.sign(this.x) * size,
      jump: this.going && this.ready && (this.a || this.hop),
    };
  }

  move(now) {
    const was = { a: this.a, play: this.play, menu: this.menu, ringX: this.ringX };
    Object.assign(this, now);
    if (now.a || now.play || now.menu || Math.max(...[now.x, now.y, now.ringX, now.ringY].map(Math.abs)) > OFF) {
      this.used = true;
      this.typing = false;
      if (this.going) this.driven = true;
      this.onUse('remote');
    }
    if (!now.a) this.ready = this.going; // klikket som ga rakettstart er ikke et hopp før det har vært sluppet
    if (!now.ringX) this.hop = false;
    else if (!was.ringX) this.hop = now.x * now.ringX > SLID;
    if (now.menu && !was.menu && (!this.live || this.onBack())) tap('Escape');
    if (this.live) return;
    if (now.a && !was.a) tap('Enter');
    if (now.play && !was.play && !this.onPlay()) tap('KeyE');
    this.steer();
  }

  // Piltasten markøren skal ha nå. Ringen går foran fingeren, som så må tilbake til midten før den teller igjen.
  steer() {
    const { x, y, ringX, ringY, way } = this, size = Math.max(Math.abs(x), Math.abs(y));
    if (ringX || ringY) { this.spent = true; this.swipe(arrow(ringX, ringY)); return; }
    if (size < OFF) this.spent = false;
    if (size < OFF || this.spent) this.swipe(null);
    else if (size > ON) {
      const [along, other] = across(way) ? [x, y] : [y, x], next = arrow(x, y);
      if (!way || across(next) === across(way) || Math.abs(other) > Math.abs(along) + TURN) this.swipe(next);
    }
  }

  swipe(way) {
    if (way === this.way) return;
    clearTimeout(this.timer);
    this.way = way;
    if (!way) return;
    tap(way);
    const again = () => { tap(way); this.timer = setTimeout(again, REPEAT); };
    this.timer = setTimeout(again, WAIT);
  }

  // Fra skjermen, i hvert bilde: live = nedtelling eller løp, going = etter START, top = tilbake skal gå ut av appen.
  update({ live, going, top }) {
    if (live !== this.live) { this.swipe(null); this.spent = true; }
    if (live && !this.live) this.driven = false;
    if (going !== this.going) this.ready = false;
    if (going && !this.a) this.ready = true;
    this.live = live;
    this.going = going;
    this.home(top);
  }

  // Skal tilbake gå ut av appen? Swift må vite det før knappen trykkes.
  home(on) {
    if (on === this.top) return;
    this.top = on;
    app.post('home', { on });
  }
}
