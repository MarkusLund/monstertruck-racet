// Nettet i appen: mellom enheter i nærheten (NativeNet), eller i et rom på Cloudflare (?role=client&net=1&room=KODE).
import { Net } from '../net.js';
import { NativeNet, teamName } from './native.js';

// Spillserveren (server/worker.js). Appen lastes ikke derfra, så adressen må stå her.
const SERVER = 'wss://monstertruck-racet.markuslund92.workers.dev';

export function connect(params, role, handlers, pid) {
  let net;
  if (role === 'host') net = new NativeNet('host', teamName(pid), handlers, pid);
  else if (params.has('net')) net = new Net('client', params.get('room'), handlers, pid, SERVER);
  else net = new NativeNet('client', params.get('join') || '', handlers, pid);
  net.numbered = true; // klienten i appen nummererer `in` og sender høyst 30 i sekundet
  return net;
}

// Å bli med i et annet spill (eller forlate det) laster siden på nytt i den andre rollen. Valgene for utvikling og test blir med.
export function goTo(query = {}) {
  const now = new URLSearchParams(location.search), next = new URLSearchParams(query);
  for (const k of ['app', 'manual']) if (now.has(k)) next.set(k, now.get(k));
  location.href = location.pathname + (next.size ? `?${next}` : '');
}

// Spill over internett: joinCloud(kode) blir med i et rom, og newCode() lager en ny romkode. Koden har ingen tegn
// som kan forveksles (0/O, 1/I/L), siden den leses opp og tastes inn.
const CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function joinCloud(code) { goTo({ role: 'client', net: 1, room: code.trim().toUpperCase() }); }
export function newCode() {
  return Array.from(crypto.getRandomValues(new Uint32Array(6)), (n) => CHARS[n % CHARS.length]).join('');
}
