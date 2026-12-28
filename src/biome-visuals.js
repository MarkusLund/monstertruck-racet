// Oppslag fra biomnavn til utseendet (src/biomes/<navn>-visual.js). Brukes av render.js og scenery.js.
import fjord from './biomes/fjord-visual.js';
import orken from './biomes/orken-visual.js';
import sno from './biomes/sno-visual.js';
import strand from './biomes/strand-visual.js';
import vulkan from './biomes/vulkan-visual.js';
import host from './biomes/host-visual.js';
import mane from './biomes/mane-visual.js';
import by from './biomes/by-visual.js';
import { mulberry } from './scenery-util.js';

export const VISUALS = { fjord, orken, sno, strand, vulkan, host, mane, by };

// Stemninger: et biom kan ha en liste `moods` med varianter av himmel, lys og vær (feltene som avviker fra grunnutseendet).
// Hver variant bygges én gang, så samme bane alltid får samme objekt (render.js bytter himmel når referansen endres).
const variants = new Map();
function variant(base, k) {
  const list = variants.get(base) ?? variants.set(base, [base]).get(base);
  return (list[k] ??= { ...base, ...base.moods[k - 1] });
}

// Utseendet til et biom. Med frø velges stemningen deterministisk (alle maskinene ser samme vær); uten frø er det grunnutseendet.
export function visualForBiome(name, seed = null) {
  const base = VISUALS[name] ?? fjord;
  if (seed === null || !base.moods?.length) return base;
  const r = mulberry((seed ^ 0x3c6ef372) >>> 0)();
  return variant(base, Math.floor(r * (base.moods.length + 1)));
}
