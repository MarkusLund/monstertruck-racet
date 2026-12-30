// Biomer: hver bane har ett biom, valgt deterministisk fra bane-seed (så verten, klientene og workeren er enige).
// Ren kode (ingen three/DOM). Terrengparametrene ligger i src/biomes/<navn>.js, utseendet i src/biomes/<navn>-visual.js.
export const BIOMES = ['fjord', 'orken', 'sno', 'strand', 'vulkan', 'host', 'mane', 'by'];

// Frøet er et heltall (Game.newRace); >>> 0 gjør det til et ikke-negativt heltall også for uvanlige verdier.
// Frø 7 (standard i testene) gir fjord.
export const biomeForSeed = (seed) => BIOMES[(((seed >>> 0) + 1) % BIOMES.length)];
