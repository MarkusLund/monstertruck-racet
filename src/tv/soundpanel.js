// Innstillingene på Apple TV (i et løp er det bare lyden, og da heter de «Lyd»), med samme styring som src/soundpanel.js: opp og ned flytter markøren, sidelengs endrer nivået, og
// bekreft trykker på knappene. Tegnes i ios/TV/UI/Panels.swift.
import { show } from './ui.js';

const STEP = 5; // prosent per trykk
const ITEMS = ['music', 'fx', 'toggle', 'done'];

export class TvSoundPanel {
  constructor(sound, platform) { this.sound = sound; this.platform = platform; this.open = false; this.at = 0; }

  toggle(on = !this.open) {
    this.open = on;
    this.at = 0;
    this.render();
  }

  nav({ dx, dy }, confirm, back) {
    const { sound } = this, item = ITEMS[this.at];
    if (back || (confirm && item === 'done')) { this.toggle(false); return; }
    if (dy) this.at = (this.at + dy + ITEMS.length) % ITEMS.length;
    else if (dx && item in sound.levels) {
      const before = Math.round(sound.levels[item] * 100), next = Math.max(0, Math.min(100, before + dx * STEP));
      if (next === before) return;
      sound.setLevel(item, next / 100);
      if (item === 'fx') sound.event({ type: 'coin' }); // så man hører hvor høyt det er
    } else if (confirm && item === 'toggle') sound.toggleMusic();
    else return;
    this.render();
  }

  render() {
    const { levels, musicOn } = this.sound;
    show('sound', this.open ? { title: this.platform.racing ? 'Lyd' : 'Innstillinger', at: ITEMS[this.at], music: Math.round(levels.music * 100), fx: Math.round(levels.fx * 100), on: musicOn } : null);
  }
}
