// Hovedmenyen på Apple TV: tre store kort på rad under trucken, og innstillinger og hjelp under dem. Ansvaret er som i src/home.js:
// den er på eller av (on), og vises når ingenting dekker den (open). Tegnes i ios/TV/UI/Home.swift.
import { show } from './ui.js';

const ROWS = [['race', 'campaign', 'together'], ['settings', 'help']];
const HERO = { x: 0.4, y: 0.05, w: 0.56, h: 0.53 }; // her står 3D-trucken
const SHORTCUTS = { KeyC: 'campaign', KeyH: 'help' };

export function createTvHome(ctx, host) {
  const { platform, game, input } = ctx;
  let on = false, at = 'race';

  // Løpet er oppsettet, som ligger under hovedmenyen. together: med koden telefonene skal bruke.
  function race(together) {
    home.together = together;
    home.toggle(false);
    ctx.menu.begin(input.menuEach().find((e) => e.confirm)?.pad ?? -1);
  }
  const act = {
    race: () => race(false),
    campaign: () => ctx.campaign.show(),
    together: () => platform.overlay.toggle(true),
    settings: () => ctx.soundPanel.toggle(true),
    help: () => ctx.help.toggle(true),
  };
  platform.overlay.next = () => race(true);

  const home = {
    together: false,
    hero: HERO,
    get on() { return on; },
    get open() { return on && game.state === 'menu' && !ctx.campaign.open; },
    toggle(next) {
      on = next;
      if (on) at = 'race';
      home.render();
    },
    nav({ dx, dy }, confirm) {
      const code = Object.keys(SHORTCUTS).find((c) => input.pressed.has(c));
      if (code || confirm) { act[code ? SHORTCUTS[code] : at](); return; }
      const row = ROWS.findIndex((r) => r.includes(at)), list = ROWS[row], x = list.indexOf(at);
      if (dy > 0 && row === 0) at = ROWS[1][Math.min(x, 1)];
      else if (dy < 0 && row === 1) at = ROWS[0][x];
      else if (dx) at = list[Math.max(0, Math.min(list.length - 1, x + dx))];
      home.render();
    },
    render() {
      if (!home.open || platform.overlay.open) { show('home', null); return; } // «Spill sammen» dekker alt
      const { stars, maxStars, figure } = ctx.campaign.summary, peers = host.state.peers.size;
      show('home', {
        at, hints: [[platform.keys.ok, 'Velg']], stars: stars ? { got: stars, of: maxStars } : null, figure: figure ? `figur-${figure}` : null,
        joined: peers ? `${peers} ${peers === 1 ? 'telefon' : 'telefoner'} koblet til` : '',
      });
    },
  };
  platform.overlay.onToggle = home.render;
  return home;
}
