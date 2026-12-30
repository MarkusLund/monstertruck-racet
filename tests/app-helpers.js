import { open } from './helpers.js';

// Later som siden kjører i appen. Meldingene spillet sender til Swift havner i window.__posts, og FakeNet (under)
// gjør det Swift ville gjort med nettmeldingene. Sider i samme nettleserkontekst når hverandre.
// options: code (vertens kode), loss (andel raske meldinger som mistes), delay og jitter (ms, jitter bytter om
// rekkefølgen), seed for tapene og device: navnet på enheten, så den får samme nummer hos verten etter en ny innlasting.
// Kopien Swift tar av fremgangen ligger i sessionStorage, så den overlever en ny innlasting og at localStorage tømmes.
export async function mockApp(page, options = {}) {
  await page.addInitScript(() => {
    window.__posts = [];
    window.webkit = { messageHandlers: { monstertruck: { postMessage: (m) => { window.__posts.push(m); window.__bro?.post(m); } } } };
  });
  await page.addInitScript(fakeNet, { code: 'ABC234', loss: 0, delay: 0, jitter: 0, seed: 1, device: null, ...options });
}

// Åpner appen i testmodus (/?manual=1&app&…), med samme frø og AI-valg som `open`.
export const openApp = (page, query = '') => open(page, { query: `app${query ? `&${query}` : ''}` });

// Kjører i siden. window.__bro.lose kan settes av testen for å miste bestemte raske meldinger.
function fakeNet({ code, loss, delay, jitter, seed, device }) {
  const SAVED = 'monstertruck-bro-lagret';
  window.__saved = sessionStorage.getItem(SAVED) ?? undefined;
  const channel = new BroadcastChannel('monstertruck-bro');
  const me = crypto.randomUUID(); // ny for hver innlasting, som en ny forbindelse
  const native = (type, ...args) => window.__native(type, ...args);
  const peers = new Map(); // vert: forbindelse -> nummer
  const numbers = new Map(); // vert: enhetsnavn -> nummer (som Swift, som husker enheten)
  let hosting = null, host = null, joining = null, next = 1; // hosting: det `host` ba om. host: verten vi er koblet til
  let a = seed;
  const random = () => (a = (a * 48271) % 2147483647) / 2147483647;
  const tell = (to, msg) => channel.postMessage({ ...msg, from: me, to });

  function leave(why = 'quit') {
    if (hosting) for (const id of peers.keys()) tell(id, { type: 'gone', why });
    if (host) tell(host, { type: 'left' });
    hosting = host = joining = null;
    peers.clear();
  }

  window.__bro = {
    lose: null,
    // Verten går i bakgrunnen (true) og kommer tilbake (false).
    away(on) {
      if (!on) { hosting = this.paused; tell(null, { type: 'back' }); return; }
      this.paused = hosting;
      const ids = [...peers.values()];
      leave('bg');
      for (const n of ids) native('peer', n, false);
    },
    post(m) {
      if (m.c === 'ready' || m.c === 'leave') leave();
      else if (m.c === 'save') sessionStorage.setItem(SAVED, m.text);
      else if (m.c === 'unhost') { leave(); queueMicrotask(() => native('hosting', false, null, null)); }
      else if (m.c === 'host') { hosting = m; queueMicrotask(() => native('hosting', true, null, code)); }
      else if (m.c === 'join') { joining = m; tell(null, { type: 'join', join: m, device }); }
      else if (m.c === 'send') {
        const to = hosting ? [...peers].filter(([, n]) => (m.to == null || n === m.to) && !m.not?.includes(n)).map(([id]) => id) : host ? [host] : [];
        for (const id of to) {
          if (m.fast && (random() < loss || this.lose?.(m.text))) continue;
          if (m.fast && (delay || jitter)) setTimeout(tell, delay + random() * jitter, id, { type: 'data', text: m.text });
          else tell(id, { type: 'data', text: m.text });
        }
      }
    },
  };
  channel.onmessage = ({ data: m }) => {
    if (m.to != null && m.to !== me) return;
    if (m.type === 'join' && hosting) {
      const problem = m.join.v !== hosting.v ? 'version' : m.join.code !== code ? 'code' : null;
      if (problem) return tell(m.from, { type: 'joinfail', problem });
      const n = numbers.get(m.device) ?? next++;
      if (m.device) numbers.set(m.device, n);
      peers.set(m.from, n);
      tell(m.from, { type: 'welcome', n });
      native('peer', n, true);
    } else if (m.type === 'welcome' && joining) { host = m.from; native('hello', m.n); }
    else if (m.type === 'joinfail' && joining) native('joinfail', m.problem);
    else if (m.type === 'data') {
      if (hosting && peers.has(m.from)) native('data', peers.get(m.from), m.text);
      else if (m.from === host) native('data', 0, m.text);
    } else if (m.type === 'gone' && m.from === host) { host = null; if (m.why === 'quit') joining = null; native('hostgone', m.why); }
    else if (m.type === 'back' && joining && !host) tell(m.from, { type: 'join', join: joining, device });
    else if (m.type === 'left' && peers.has(m.from)) { const n = peers.get(m.from); peers.delete(m.from); native('peer', n, false); }
  };
  addEventListener('pagehide', () => leave());
}
