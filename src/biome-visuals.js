// Oppslag fra biomnavn til utseendet (src/biomes/<navn>-visual.js). Brukes av render.js og scenery.js.
import fjord from './biomes/fjord-visual.js';
import orken from './biomes/orken-visual.js';
import sno from './biomes/sno-visual.js';
import strand from './biomes/strand-visual.js';

export const VISUALS = { fjord, orken, sno, strand };
export const visualForBiome = (name) => VISUALS[name] ?? fjord;
