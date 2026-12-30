// Nettet og kontrollerne i appen. Appen viser det samme spillet i en WKWebView og gir det tre ting nettleseren mangler:
// spill mellom enheter uten internett (Network.framework), kontrollerne (GameController) og vibrasjon i selve telefonen.
import { Net, FROM_CLIENT, FAST } from '../net.js';
import { SIM_VERSION } from '../sim/version.js';
import { app } from './bridge.js';

export { app };

// Samme grensesnitt som Net, men meldingene går rett mellom enhetene. Verten gir hver enhet et fast nummer, så en spiller
// som har vært innom en annen app får tilbake plassen sin. `room` er vertens id (klient) eller navnet andre ser (vert).
export class NativeNet extends Net {
  open() {
    this.up = false;
    this.fast = 0;
    app.on('peer', (id, open) => {
      if (open) this.peers.add(id); else this.peers.delete(id);
      this.deliver({ t: 'peer', id, open });
    });
    app.on('data', (from, text) => {
      let m;
      try { m = JSON.parse(text); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (this.role === 'host') {
        if (!FROM_CLIENT.has(m.t)) return;
        m.from = from;
      }
      this.deliver(m);
    });
    app.on('hello', (id) => { this.up = true; this.lastQ = -1; this.handlers.open?.(); this.deliver({ t: 'hello', id, host: true }); });
    // Er verten bare borte en stund, kobler Swift til igjen av seg selv. Ved quit og kick er det slutt.
    app.on('hostgone', (why) => {
      this.up = false;
      this.lastQ = -1;
      this.deliver({ t: 'hostgone' });
      if (why === 'quit' || why === 'kick') this.handlers.ended?.(why);
    });
    app.on('fast', (n) => { this.fast = n; });
    app.on('joinfail', (reason) => this.handlers.joinfail?.(reason));
    app.on('link', (info) => this.handlers.link?.(info));
    app.on('hosting', (on, problem, code) => {
      this.up = on;
      if (!on) for (const id of [...this.peers]) { this.peers.delete(id); this.deliver({ t: 'peer', id, open: false }); }
      this.handlers.hosting?.(on, problem, code);
    });
    if (this.role !== 'host') app.post('join', { id: this.room, pid: this.pid, code: new URLSearchParams(location.search).get('code'), v: SIM_VERSION });
  }

  // Verten er bare synlig for andre når spilleren har åpnet for det. p2p: tillat direkte Wi-Fi mellom enhetene.
  share(on, { p2p = false } = {}) {
    if (on) app.post('host', { name: this.room, pid: this.pid, v: SIM_VERSION, p2p });
    else app.post('unhost', { name: this.room, pid: this.pid });
  }

  get connected() { return this.up; }
  get direct() { return this.fast; }

  send(msg) {
    if (!this.up) return;
    if (msg.t === 'snap') msg.q = ++this.q;
    const { not, ...rest } = msg; // `not` (kontrollerne skal ikke ha bildet) leses av Swift og sendes ikke videre
    app.post('send', { to: msg.to ?? null, fast: FAST.has(msg.t), text: JSON.stringify(rest), ...(not && { not }) });
  }
}

// Kontrollerne fra GameController, som Gamepad-lignende objekter med standard knappeindekser (som JoyconBridge).
export class NativePads {
  constructor() {
    this.exclusive = true; // WKWebView kan også vise kontrollerne selv, og da ville hver av dem telt to ganger
    this.list = [];
    app.on('pads', (list) => {
      this.list = list.map((p) => ({
        id: p.id, index: 100 + p.slot, connected: true, mapping: 'standard', axes: p.a,
        buttons: p.b.map((value) => ({ pressed: value > 0.5, touched: value > 0, value })),
      }));
    });
    app.post('pads');
  }
  pads() { return this.list; }
  rumble(slot, strong, weak) { app.post('rumble', { slot, strong, weak }); }
  forget() {}
}

// Navnet de andre ser i lista. Appen får ikke lese enhetens eget navn, så hver enhet får et lagnavn med nummer.
const TEAMS = ['Torden', 'Lava', 'Storm', 'Rabalder', 'Komet', 'Gnist', 'Virvel', 'Skred', 'Brøl', 'Turbo', 'Rakett', 'Grus'];
export function teamName(id) {
  let h = 7;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `Team ${TEAMS[h % TEAMS.length]} ${1 + (Math.floor(h / TEAMS.length) % 99)}`;
}
