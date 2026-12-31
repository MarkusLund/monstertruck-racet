// Hovedmenyen: velg spillmodus. Den er på eller av (on), og vises når ingenting dekker den (open), så den som åpner kampanjen
// herfra kommer tilbake hit. Bare verten har den. Se docs/hovedmeny.md.
import { TYPE_ICONS, icon, star } from './campaignicons.js';
import { figureSvg } from './figures.js';
import { $ } from './util.js';

const FRIENDS = icon('M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.8 2.9-6 6.5-6s6.5 2.2 6.5 6M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.4c2.2.8 3.5 2.7 3.5 5.6');
const TROPHY = icon('M7 3.5h10v6a5 5 0 0 1-10 0zM7 5.5H3.5c0 3.5 1.5 5 4 5M17 5.5h3.5c0 3.5-1.5 5-4 5M12 14.5v4M8 20.5h8');
const SLIDERS = icon('M3.5 7.5h9M18 7.5h2.5M3.5 16.5H6M11.5 16.5h9M15 5v5M8.5 14v5');
const HELP = icon('M8.5 9a3.5 3.5 0 1 1 5.2 3c-1.1.6-1.7 1.3-1.7 2.5M12 19v.1');

export function createHome(ctx, host) {
  const { platform, game, input, sound } = ctx, el = $('home'), cue = (what) => sound.event({ type: 'ui', cue: what });
  let on = false, at = 0, html = '';

  // Løpet er oppsettet, som ligger under hovedmenyen. together: med adressen de andre åpner (bare nettet).
  function race(together) {
    home.together = together;
    home.toggle(false);
  }
  // keys: valgt med taster eller kontroller, så det neste panelet viser markøren
  const act = {
    race: () => race(false),
    campaign: () => ctx.campaign.show(),
    together: (keys) => (platform.together ? platform.together(keys) : race(true)),
    settings: () => ctx.soundPanel.toggle(true),
    help: () => ctx.help.toggle(true),
  };

  const mode = (id, img, name, text) => `<button class="mode" data-home="${id}"><i>${img}</i><b>${name}</b><span>${text}</span></button>`;
  function markup() {
    const { stars, maxStars, figure } = ctx.campaign.summary, peers = host.state.peers.size;
    return `<div class="modes">
      <h1>MONSTERTRUCK<span>-RACET</span></h1>
      ${mode('race', TYPE_ICONS.race, 'Raskt løp', 'Velg truck og bane, og kjør')}
      ${mode('campaign', figure ? figureSvg(figure) : TROPHY, 'Kampanje', stars ? `${star('on')}${stars} av ${maxStars} stjerner` : 'Åtte verdener, bosser og premier')}
      ${mode('together', FRIENDS, 'Spill sammen', peers ? `${peers} ${peers === 1 ? 'enhet' : 'enheter'} koblet til` : 'Med venner her eller på nett')}
      <div class="extra"><button data-home="settings">${SLIDERS}Innstillinger</button><button data-home="help">${HELP}Slik spiller du</button></div>
    </div><div class="stand" data-hero></div>`;
  }

  const items = () => [...el.querySelectorAll('[data-home]')];
  const mark = () => items().forEach((b, i) => b.classList.toggle('at', i === at));
  const home = {
    together: false,
    get on() { return on; },
    get open() { return on && game.state === 'menu' && !ctx.campaign.open; },
    toggle(next) {
      on = next;
      ctx.menu.show('hub'); // i løpet står markøren på START
      at = 0;
      home.render();
      mark();
    },
    nav({ dx, dy }, confirm) {
      const shortcut = { KeyC: 'campaign', KeyH: 'help' }, code = Object.keys(shortcut).find((c) => input.pressed.has(c));
      if (code || confirm) { cue('tap'); act[code ? shortcut[code] : items()[at].dataset.home](true); return; }
      if (!dx && !dy) return;
      at = (at + (dy || dx) + items().length) % items().length;
      el.classList.remove('pointer');
      cue('move');
      mark();
    },
    render() {
      el.classList.toggle('hidden', !home.open);
      if (!home.open) return;
      const next = markup();
      if (next === html) return;
      html = el.innerHTML = next;
      mark();
    },
  };
  el.classList.add('pointer'); // markøren vises først når noen bruker taster eller kontroller
  el.addEventListener('mousedown', (e) => e.preventDefault()); // musa tar ikke fokus, så Enter gjelder markøren
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-home]'); if (b) { cue('tap'); act[b.dataset.home](false); } });
  return home;
}
