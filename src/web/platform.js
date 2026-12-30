// Alt som er eget for nettutgaven: rollen etter adressen, Joy-Con-broen og nettet mot relayen eller Cloudflare.
import { Net } from '../net.js';
import { esc } from '../util.js';
import { JoyconBridge } from './joycon.js';

export function createPlatform(params) {
  // Maskinen som kjører spillet (localhost) er verten. Alle andre (LAN-adresse eller tunnel) er fjernspillere.
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  // ?kampanje: bare kampanjen, som vert uten nett. Ellers ville nettadressen vært klient, og der er det serveren som kjører løpet.
  const solo = params.has('kampanje');
  const manual = params.has('manual'), online = !solo && (!manual || params.has('room'));
  const reload = (campaign) => {
    const next = new URLSearchParams(location.search);
    if (campaign) next.set('kampanje', '1'); else next.delete('kampanje');
    location.search = next;
  };
  let info = null; // adressene andre kan bli med på (/api/info)
  return {
    role: solo ? 'host' : params.get('role') || (isLocal ? 'host' : 'client'),
    solo,
    loadCampaign: () => reload(true), // for en klient
    leaveCampaign: solo ? () => reload(false) : null,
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
    hostJoin({ together }) {
      const urls = info ? [...info.lan, info.public].filter(Boolean) : [];
      const links = urls.map((u) => `<b>${esc(u)}</b>`).join(' &nbsp; ');
      return {
        menu: !online || !together ? '' : links ? `Andre blir med ved å åpne ${links}` : 'Henter adressen andre kan bli med på …',
        bar: urls.length ? `Bli med: ${urls.join(' \u00a0 ')}` : '', // ren tekst, vises i tilskuerpanelet
      };
    },
    clientJoin: ({ cloud, room }) => (cloud ? `Send lenken til de andre: <b>${esc(`${location.origin}/?room=${encodeURIComponent(room)}`)}</b>` : ''),
  };
}
