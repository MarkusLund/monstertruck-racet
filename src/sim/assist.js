// Kjørehjelp i kampanjen: gassen går av seg selv, og en rolig AI hjelper til med å styre. Bremsen og hoppet er spillerens.
import { createAI } from './ai.js';
import { halfWidthAt } from './track.js';
import * as M from './math.js';

const SHARE = [0, 0.35, 0.65]; // så mye av styringen AI-en har på Av, Litt og Mye når spilleren slipper eller er på vei ut
const LISTEN = 0.7; // så mye av den andelen spilleren får tilbake ved fullt utslag midt på veien, så bilen hører etter
const AHEAD = 0.4; // sekunder framover som avgjør om trucken er på vei ut av veien
const SAFE = 0.7, EDGE = 1; // andel av halve veibredden: innenfor SAFE bestemmer spilleren mest, og fra EDGE hjelper AI-en fullt ut
const STEADY = { wobble: 0, steerErr: 0, delay: 4 }; // AI-en på Lett, men uten feilene dens
const CRAWL = 5; // m/s. Bremser AI-en saktere enn dette, er det fordi den rygger løs

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// help: 0 (av), 1 (litt) eller 2 (mye). input(game, player) kalles i hvert steg med det spilleren gjør, og gir det trucken skal få.
export function createAssist(seed, truckId, help) {
  const share = SHARE[help] ?? 0;
  const ai = createAI(seed, truckId, 0, STEADY);
  return {
    input(game, player) {
      const t = game.trucks[truckId];
      if (!share || game.state !== 'racing' || t.plane > 0) return player; // rakettstarten og flyturen er spillerens
      const own = ai.input(game, truckId);
      const forward = t.vx * M.cos(t.theta) + t.vz * M.sin(t.theta);
      if (own.brake > 0 && forward < CRAWL) return own;
      const n = t.nearest;
      const lat = Math.abs(t.lat + (t.vx * n.nx + t.vz * n.nz) * AHEAD) / halfWidthAt(game.track, t.s);
      const danger = clamp((lat - SAFE) / (EDGE - SAFE), 0, 1);
      const steer = clamp(player.steer, -1, 1);
      const mix = share * (1 - LISTEN * Math.abs(steer) * (1 - danger));
      return { ...player, throttle: 1, steer: steer * (1 - mix) + own.steer * mix };
    },
  };
}
