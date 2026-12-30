// Alt som er eget for nettutgaven: rollen etter adressen, Joy-Con-broen og nettet mot relayen eller Cloudflare.
import { Net } from '../net.js';
import { esc } from '../util.js';
import { JoyconBridge } from './joycon.js';

export function createPlatform(params) {
  // Maskinen som kjører spillet (localhost) er verten. Alle andre (LAN-adresse eller tunnel) er fjernspillere.
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const manual = params.has('manual'), online = !manual || params.has('room');
  let info = null; // adressene andre kan bli med på (/api/info)
  return {
    role: params.get('role') || (isLocal ? 'host' : 'client'),
    keyboard: true,
    // Joy-Con 2 via UDP-broen i dev-serveren (bare på verts-maskinen, der kontrollerne sitter).
    bridge: !manual && isLocal ? new JoyconBridge() : null,
    connect(role, handlers, pid) {
      if (!online) return null;
      const room = params.get('room') || 'main';
      if (role !== 'host') return new Net('client', room, handlers, pid);
      const net = new Net('host', room, handlers);
      // Adressene hentes med jevne mellomrom, så en ngrok-tunnel som startes senere dukker opp av seg selv.
      const loadInfo = () => fetch('/api/info').then((r) => r.json()).then((i) => { info = i; }).catch(() => {});
      loadInfo();
      setInterval(loadInfo, 5000);
      return net;
    },
    hostJoin() {
      const urls = info ? [...info.lan, info.public].filter(Boolean) : [];
      const links = urls.map((u) => `<b>${esc(u)}</b>`).join(' &nbsp; ');
      return {
        menu: !online ? '' : links ? `Andre blir med ved å åpne ${links}` : 'Henter adressen andre kan bli med på …',
        bar: urls.length ? `Bli med: ${urls.join(' \u00a0 ')}` : '', // ren tekst, vises i tilskuerpanelet
      };
    },
    clientJoin: ({ cloud, room }) => (cloud ? `Send lenken til de andre: <b>${esc(`${location.origin}/?room=${encodeURIComponent(room)}`)}</b>` : ''),
  };
}
