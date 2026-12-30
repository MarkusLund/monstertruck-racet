// «Slik spiller du» på Apple TV: knappene på det som er i bruk og på fjernkontrollen, og kjøretriksene. Tegnes i ios/TV/UI/Panels.swift.
import { MOVES } from '../moves.js';
import { show } from './ui.js';

const TONES = { y: '#ffe23a', o: '#ff8a1f', b: '#5cb6ff' }; // som .move i style.css

// «Hold til måleren lyser <i class="y">gul</i>» → [['Hold til måleren lyser '], ['gul', '#ffe23a']]
const colored = (html) => html.split(/(<i class="\w">.*?<\/i>|<b>.*?<\/b>)/).filter(Boolean).map((part) => {
  const m = /^<(i|b)(?: class="(\w)")?>(.*)<\//.exec(part);
  return m ? [m[3], TONES[m[2]] ?? '#ffffff'] : [part];
});

export class TvHelp {
  constructor(platform) { this.platform = platform; this.open = false; }

  toggle(on = !this.open) {
    this.open = on;
    const { keys, help } = this.platform;
    show('help', on ? { ...help, hints: [[keys.back, 'Lukk']], moves: MOVES.map(([name, , text]) => ({ name, text: colored(text) })) } : null);
  }

  nav(dir, confirm, back) { if (confirm || back) this.toggle(false); }
}
