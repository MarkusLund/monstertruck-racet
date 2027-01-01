// Tegnene på knappene til det som er i bruk, og tabellen i hjelpen. Swift sender navnet på SF-symbolet (eller teksten) GameController
// har for hver knapp, så en DualSense får ✕ og ○, og på Nintendo er OK den knappen det står A på, selv om den sitter til høyre.
const SHAPES = { xmark: '✕', circle: '○', square: '□', triangle: '△', plus: '+', minus: '−', line: '☰' };
const ARROW = { up: '▲', down: '▼', left: '◀', right: '▶' };
const USUAL = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', '', '☰']; // når GameController ikke har noe navn

// «xmark.circle» → ✕, «r2.button.roundedtop.horizontal» → R2, «A Button» → A
export function sign(name, i) {
  const [first, second] = String(name || '').split('.');
  const arrow = /(up|down|left|right)\.circle/.exec(name);
  if (arrow) return ARROW[arrow[1]];
  if (SHAPES[first] && second) return SHAPES[first];
  if (/^[a-z]{1,2}\d?$/.test(first) && second) return first.toUpperCase();
  const word = /^(\S{1,2}) Button$/i.exec(name);
  return word ? word[1].toUpperCase() : USUAL[i] ?? '';
}

// Navnet spillerne kjenner kontrolleren på. kind er productCategory og id vendorName fra GameController.
export function padName(kind = '', id = '') {
  const known = [[/dualsense/i, 'DualSense'], [/dualshock/i, 'DualShock 4'], [/joy-?con/i, 'Joy-Con'], [/xbox/i, 'Xbox'], [/switch|pro controller/i, 'Pro Controller'], [/8bitdo/i, '8BitDo']];
  return known.find(([test]) => test.test(kind) || test.test(id))?.[1] ?? 'Kontroller';
}

// En enkelt Joy-Con holdes på tvers. I løpet er det da for få knapper til å bruke dem som på en stor kontroller (se pads.js).
export const isSingle = (kind) => /joy-?con \((l|r)\)$/i.test(kind);

// Det som vises rundt om på skjermen. device: { pad }, 'keyboard' eller 'remote'.
export function keysFor(device) {
  if (device === 'keyboard') return { ok: 'Enter', back: 'Esc', truck: 'E', campaign: 'C', help: 'H', deal: 'R', again: 'R', end: 'Enter' };
  if (device === 'remote') return { ok: 'Klikk', back: 'Tilbake', truck: 'playpause', end: 'Tilbake', remote: true };
  const { signs, kind } = device.pad;
  return { ok: signs[0], back: signs[1], truck: signs[2], deal: signs[3], leave: signs[6], again: signs[9], end: signs[9], ...(isSingle(kind) && { single: true }) };
}

// Hva fjernkontrollene her kan: berøring med ring (2. generasjon og nyere), bare berøring (1. generasjon), eller bare piler.
export function remoteType(kinds) {
  if (kinds.some((k) => /siri remote/i.test(k) && !/1st/.test(k))) return 'ring';
  return kinds.some((k) => /siri|control center|coalesced/i.test(k)) ? 'touch' : 'arrows';
}

const REMOTE = {
  ring: { steer: 'Skyv fingeren, eller trykk på ringen', brake: 'eller ned på ringen', jump: 'i midten', move: 'Sveip, eller trykk på ringen' },
  touch: { steer: 'Hold fingeren til siden', brake: '', jump: '', move: 'Sveip' },
  arrows: { steer: 'Venstre og høyre pil', brake: 'eller pil ned', jump: 'i midten', move: 'Piler' },
};

// Radene i hjelpen: hva det er, knappene og teksten for kontrolleren (eller tastaturet), og for fjernkontrollen.
export function helpRows(device, kinds) {
  const r = REMOTE[remoteType(kinds)], pad = device.pad, k = keysFor(device === 'remote' ? { pad: { signs: USUAL, kind: '', name: '' } } : device);
  const s = pad?.signs ?? USUAL, single = pad && isSingle(pad.kind), keyboard = device === 'keyboard';
  const [gas, brake, steer, jump] = keyboard ? [['↑'], ['↓'], '← →', ['Mellomrom']] : single ? [[s[2]], [s[0]], 'Stikka', [s[3], s[1]]] : [[s[7]], [s[6]], 'Venstre stikke', [s[0], s[2]]];
  const row = (name, caps, text, remote, note) => ({ name, caps, text, remote, note });
  return {
    title: keyboard ? 'Tastatur' : pad?.name ?? 'Kontroller',
    rows: [
      row('Gass', gas, '', '', 'Går av seg selv'),
      row('Brems og rygg', brake, '', 'playpause', r.brake),
      row('Sving', [], steer, '', r.steer),
      row('Hopp', jump, '', 'Klikk', r.jump),
      row('Bytt truck i menyen', [k.truck], '', 'playpause', ''),
      row('Velg i menyen', [], keyboard ? 'Piltaster' : single ? 'Stikka' : 'Stikke eller piler', '', r.move),
      row('Start og OK', [k.ok], '', 'Klikk', ''),
      row('Tilbake', [k.back], '', 'Tilbake', ''),
      row('Avslutt løpet', [keyboard ? k.back : k.again], keyboard ? '' : 'to ganger', 'Tilbake', 'to ganger'),
    ],
  };
}
