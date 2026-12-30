// Krokene testene styrer spillet med (window.__game). Utvid dem når en ny test trenger tilgang til intern tilstand.
import { DT, barricadeHalfWidth } from './sim/game.js';
import { groundHeight } from './sim/terrain.js';
import { deckAt } from './sim/track.js';

export function installHooks({ ctx, host, client, interp, screen, draw }) {
  const { game, input, renderer, role, sound, stats } = ctx;
  window.__game = {
    game, input, renderer, role, host: host.state, client: client.state, setAi: host.setAi, sound, stats, interp, menu: ctx.menu, campaign: ctx.campaign, home: ctx.home, help: ctx.help,
    // Som advance, men uten å tegne mellom hvert steg (raskt nok for lange simuleringer).
    simulate(seconds) {
      const n = Math.round(seconds / DT);
      for (let i = 0; i < n; i++) host.step();
    },
    advance(seconds) {
      const n = Math.round(seconds / DT);
      for (let i = 0; i < n; i++) host.step();
      draw();
      screen.update();
    },
    state() {
      return {
        state: game.state,
        winner: game.winner,
        time: game.time,
        countdown: game.countdown,
        coinsLeft: game.coins.filter((c) => !c.taken).length,
        trackLength: game.track.length,
        trucks: game.trucks.map((t) => ({
          x: t.x, z: t.z, theta: t.theta, speed: t.speed, score: t.score,
          lat: t.lat, s: t.s, dist: t.dist, lap: game.lap(t), place: game.place(t),
          onRoad: t.onRoad, wrongWay: t.wrongWay, offTime: t.offTime, rescue: t.rescue,
          y: t.y, ground: groundHeight(t.x, t.z), deck: deckAt(game.track, t.s), air: t.air, drift: t.drift, turbo: t.turbo, shield: t.shield, stun: t.stun, slick: t.slick, draft: t.draft, catchup: t.catchup, msg: t.msg,
          hop: t.hop, airTime: t.airTime, trick: t.trick, trickKind: t.trickKind, tricks: t.tricks, surface: t.surface, steerIn: t.steerIn,
        })),
        boxes: game.boxes.length,
        barricades: game.barricades.map((b) => ({ s: b.s, life: b.life })),
        projectiles: game.projectiles.length,
        oils: game.oils.length,
        mines: game.mines.length,
        wrecks: game.wrecks.map((w) => ({ s: w.s, lat: w.lat, crushed: w.crushed })),
        surfaces: game.track.surfaces,
        trackName: game.track.name,
        stats: stats.trucks.map(({ tricks, wrecks, style, laps, best }) => ({ tricks, wrecks, style, laps, best })),
        jumps: game.track.jumps,
        padList: game.track.pads,
        pads: [input.padInfo(0), input.padInfo(1)],
        triangles: renderer.renderer.info.render.triangles,
        net: { role, ai: host.state.ai, lvl: host.state.lvl, aiSlots: host.bots(), clientAi: client.state.ai, peers: host.state.peers.size, slots: host.state.slots.length, direct: ctx.net ? ctx.net.direct : 0, clientStatus: client.state.status, clientSlot: client.state.slot, seed: game.seed },
      };
    },
    // Flytter en truck til avstand s langs banen (og sideforskyvning lat). `lap` = antall fullførte runder.
    teleport(i, s, lat = 0, lap = 0) {
      game.trucks[i].place(game.track, s, lat, lap * game.track.length + s);
    },
    // Fjerner item-bokser (boost-pads og eventuelt ramper) så fysikktester ikke forstyrres av tilfeldige power-ups.
    quiet(keepJumps = false) {
      game.boxes.forEach((b) => { b.cooldown = 1e9; });
      game.track.pads = [];
      game.track.surfaces = [];
      game.track.wrecks = [];
      game.wrecks = [];
      if (!keepJumps) game.track.jumps = [];
    },
    addBarricade(s) {
      const p = game.track.pts[Math.round(s / 2) % game.track.count];
      game.barricades.push({ s, x: p.x, z: p.z, theta: Math.atan2(p.tz, p.tx), lat: 0, halfWidth: barricadeHalfWidth(game.track, s), life: 14, hit: false });
    },
    // Bilvrak på veien, på tvers av kjøreretningen. Nye lister, så rendereren ser at noe er endret.
    addWreck(s, lat = 0, color = 0) {
      const p = game.track.pts[Math.round(s / 2) % game.track.count];
      const w = { s, lat, x: p.x + p.nx * lat, z: p.z + p.nz * lat, theta: Math.atan2(p.tz, p.tx) + Math.PI / 2, color };
      game.track.wrecks = [...game.track.wrecks, w];
      game.wrecks = [...game.wrecks, { ...w, crushed: false }];
    },
    // Felt med annet underlag (kind: se surfaces.js).
    addSurface(kind, s0, s1, lat0 = -50, lat1 = 50) {
      game.track.surfaces = [...game.track.surfaces, { s0, s1, lat0, lat1, kind }];
    },
    addCoin(i, s, lat = 0) {
      const p = game.track.pts[Math.round(s / 2) % game.track.count];
      game.coins.push({ x: p.x + p.nx * lat, z: p.z + p.nz * lat, s, taken: false, takenBy: null });
    },
  };
}
