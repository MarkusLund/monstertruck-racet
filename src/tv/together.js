// «Spill sammen» på Apple TV: koden telefonene skal ha, hvordan kontrollerne kobles til, og hvem som er med så langt. TV-en er alltid
// vert, så det er ingenting å velge her. Tegnes i ios/TV/UI/Together.swift.
import { show } from './ui.js';

const SLOTS = 5;

export class TvTogether {
  // invite(): { name, code, problem, pads } fra platform.js
  constructor(platform, invite) { Object.assign(this, { platform, invite, open: false, players: [], next() {}, onToggle() {} }); }

  toggle(on = !this.open) {
    if (on === this.open) return;
    this.open = on;
    this.render();
    this.onToggle(); // hovedmenyen under vises eller skjules i samme bilde
  }

  nav(dir, confirm, back) {
    if (confirm) { this.toggle(false); this.next(); } else if (back) this.toggle(false);
  }

  // players: plassene som er med, slik oppsettet viser dem (TvMenu.slot)
  render(players = this.players) {
    this.players = players;
    const { keys } = this.platform;
    show('together', this.open ? { ...this.invite(), players: Array.from({ length: SLOTS }, (_, i) => players[i] ?? null), hints: [[keys.ok, 'Velg bane og start'], [keys.back, 'Hovedmeny']] } : null);
  }
}
