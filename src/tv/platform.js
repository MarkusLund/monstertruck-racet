// Setter sammen delene som er egne for Apple TV. TV-en er alltid vert: iPhone og iPad kan bli med som spiller eller kontroller.
import { gfxFor } from '../app/gfx.js';
import { app, NativeNet, teamName } from '../app/native.js';
import { TvCampaignScreen } from './campaignscreen.js';
import { TvHelp } from './help.js';
import { createTvHome } from './home.js';
import { helpRows, keysFor } from './keys.js';
import { TvMenu } from './menu.js';
import { asPad, REMOTE, TvPads } from './pads.js';
import { Remote } from './remote.js';
import { createTvScreen } from './screen.js';
import { TvSoundPanel } from './soundpanel.js';
import { TvTogether } from './together.js';
import { show } from './ui.js';

const WAITED = 2; // ms: så lenge må tråden ha ventet før skjermkortet får skylden

// Det som er så langt unna at det bare er noen få piksler, tegnes ikke eller tegnes enklere (se STANDARD i render/render.js).
const FAR = { terrainLod: 300, smallRange: 450 };

// 1080p også på en 4K-TV: skjermkortet rekker ikke mer. Ikke noe tak på bildene i løpet: på en Apple TV 4K fra 2017 går fire ruter i 50
// av 50 når oppløsningen får gå litt ned, og er prosessoren for treg, setter Savings taket selv.
const gfx = (device, building) => ({ ...gfxFor(device), steadyMenu: true, maxMp: 2.1, menuFps: 30, raceFpsMany: 0, strict: true, skyLight: true, skyShare: 0.5, ...FAR, building });

const LONG = 4000, AGAIN = 2500; // ms: så lenge vises en beskjed det haster å lese, og så lenge venter vi på trykk nummer to
const RETRY = 15000; // ms til vi prøver å bli synlig for telefonene igjen
const PROBLEMS = { denied: 'Telefoner kan ikke bli med. Slå på «Lokalt nettverk» for Monstertruck i Innstillinger.', network: 'Telefoner kan ikke bli med: Apple TV er ikke på nett.' };
const IDLE = { throttle: 0, steer: 0, brake: 0, jump: false };

export function createPlatform() {
  let net = null, code = null, problem = null, input = null, now = {}, asked = -Infinity, latest = 'remote', greeted = false, menu = null;
  const bridge = new TvPads(), remote = new Remote();
  const device = () => (latest === 'pad' && bridge.latest ? { pad: bridge.latest } : latest === 'keyboard' ? 'keyboard' : 'remote');

  // Løpet avsluttes først når knappen trykkes to ganger, så ingen avbryter for de andre ved et uhell.
  function quits(name) {
    const sure = performance.now() - asked < AGAIN;
    asked = sure ? -Infinity : performance.now();
    if (!sure) platform.say(`Trykk ${name} en gang til for å avslutte løpet`, AGAIN);
    return sure;
  }
  // Fjernkontrollen kan også kjøre når det er kontrollere her, som en egen spiller. Ellers har den spiller 1.
  function join(on) { bridge.extra = on ? () => asPad(remote.used && remote.live ? remote.player() : IDLE) : null; }

  bridge.onUse = () => { latest = 'pad'; };
  remote.onUse = (what) => { latest = what; };
  remote.free = () => !bridge.extra && !input?.pads[0];
  remote.onBack = () => !now.conclude?.(platform.remoteKey) && quits('tilbake'); // er man i mål, avslutter den løpet for dem som er igjen
  remote.onPlay = () => !!menu?.play();
  bridge.onMenu = (p) => { if (quits(p.signs[9])) now.quit?.(); };
  bridge.onLost = (p) => {
    const { live, who } = now, truck = who?.(input?.pads.findIndex((q) => q?.index === p.index)); // Input har den ennå
    if (live && truck) platform.say(`${truck} mistet kontrolleren. Slå den på igjen${bridge.list.length ? '' : ', eller bruk fjernkontrollen'}`, LONG);
    else if (!live) platform.say(`${p.name} er koblet fra`, LONG);
  };

  const share = () => net.share(true); // alltid synlig for telefonene i stua
  const platform = {
    role: 'host',
    keyboard: false, // et Bluetooth-tastatur styrer spiller 1, og gir ingen spiller 2 som ikke er der
    get typing() { return remote.typing; },
    bridge,
    touch: remote,
    ownViews: true, // spillere med egen skjerm får ikke en rute her
    // Tiden mellom to bilder når alt går som det skal. Skjermen kan gå i 50 Hz, og da er et tak på 30 bilder i praksis 25: spillet må
    // ikke tro at det henger etter og senke oppløsningen.
    frameTime(cap) { const ms = globalThis.__n?.refresh?.() || 1000 / 60; return Math.ceil(1000 / (cap || 60) / ms - 0.25) * ms; },
    // Er det skjermkortet som er for sent ute? Da har spilltråden stått og ventet på det i det forrige bildet, ellers bruker den hele tiden selv.
    gpuLate: () => (globalThis.__n?.waited?.() ?? Infinity) > WAITED,
    cpuTime: globalThis.__n?.cpu,
    debugText: () => globalThis.__n?.times?.() ?? '',
    previewWait: Infinity, // å bygge en bane tar sekunder
    // Mens banen bygges står JavaScript stille, så Swift må vite på forhånd at tilbake ikke skal gå ut av appen.
    gfx: gfx(window.__device, () => { show('loading', true); remote.home(false); }),
    say() {}, // beskjed øverst på skjermen: (tekst, ms). Settes av screen.js
    get keys() { return keysFor(device()); },
    get help() { return helpRows(latest === 'remote' && bridge.latest ? { pad: bridge.latest } : device(), remote.kinds); },
    overlay: null, // «Spill sammen»
    get racing() { return !!now.live; },
    // Plassen fjernkontrollen (eller tastaturet) har, eller null når kontrollerne har dem alle.
    get remoteKey() {
      if (remote.typing) return 'l0';
      const k = bridge.extra ? input.pads.findIndex((p) => p?.index === REMOTE) : input?.pads[0] ? -1 : 0;
      return k < 0 ? null : `l${k}`;
    },
    // Kan fjernkontrollen få en egen plass ved siden av kontrollerne? joinRemote tar den med eller ut.
    get canJoin() { return !bridge.extra && bridge.list.length > 0 && bridge.list.length < 4; },
    joinRemote: join,
    // Er dette den ekstra plassen til fjernkontrollen? Da forsvinner den når den går ut.
    isExtra: (key) => !!bridge.extra && key === platform.remoteKey,
    // OK-knappen til den som har plassen, slik det står på kontrolleren.
    okFor(key) { return input?.pads[key.slice(1)]?.signs?.[0] ?? (key[0] === 'p' ? 'OK' : remote.typing ? 'Enter' : 'Klikk'); },
    connect(role, handlers, pid) {
      net = new NativeNet('host', teamName(pid), {
        ...handlers,
        hosting(on, why, c) {
          code = on ? c : null;
          if (!on && why !== problem && PROBLEMS[why]) platform.say(PROBLEMS[why], LONG);
          problem = on ? null : why;
          if (!on) setTimeout(() => { if (!code) share(); }, RETRY);
        },
      }, pid);
      return net;
    },
    mount(parts) { input = parts.input; share(); },
    // Koden står i løpet når noen skal spille sammen, og ellers bare i «Spill sammen» og i panelet i midten av delt skjerm.
    hostJoin: ({ peers, together }) => ({ menu: together ? { code: code ?? '', peers } : null, bar: code ? `Bli med fra iPhone: ${code}` : '' }),
    // Fra screen.js i hvert bilde. who(k): navnet på spilleren som har kontroller k. color(k): fargen på trucken. quit(): avslutter løpet.
    update(state) {
      if (now.live !== state.live) asked = -Infinity;
      now = state;
      bridge.live = state.live;
      if (!state.live && !bridge.list.length) join(false);
      input?.pads.forEach((p, k) => { const c = p && state.color?.(k); if (c) bridge.light(p.index, c); });
      remote.update(state);
      if (!greeted && state.top && performance.now() > LONG) {
        greeted = true;
        if (!bridge.list.length) platform.say('Ingen kontroller er koblet til. Du kan kjøre med fjernkontrollen!', LONG);
      }
    },
    stage(live) { app.post('awake', { on: live, race: live }); },
    ui: {
      menu: (act) => (menu = new TvMenu(act, platform)),
      campaign: (act, settle) => new TvCampaignScreen(act, settle),
      screen: createTvScreen,
      soundPanel: (sound) => new TvSoundPanel(sound, platform),
      help: () => new TvHelp(platform),
      home: createTvHome,
    },
  };
  platform.overlay = new TvTogether(platform, () => ({ name: net.room, code: code ?? '', problem: problem ? PROBLEMS[problem] ?? '' : '', pads: bridge.list.map((p) => p.name) }));
  return platform;
}
