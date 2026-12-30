// En lagret kampanje der de første verdenene er kjørt. til: verdenen som er i gang (bossen der er ikke slått ennå).
import { BOSSES, CHAPTERS } from '../../src/sim/campaign.js';
import { TRUCKS } from '../../src/sim/trucks.js';

// Premiene er sett, så kampanjen åpner på kartet.
export function lagretKampanje({ til = 'vulkan', look = {}, eid = [], poeng = 4000, figur = 'rev' } = {}) {
  const slutt = CHAPTERS.findIndex((c) => c.id === til), events = {}, seen = [];
  CHAPTERS.slice(0, slutt + 1).forEach((c, i) => c.events.forEach((e, k) => {
    const boss = e.type === 'boss';
    if (i === slutt && boss) return;
    if (boss) seen.push(`truck:${TRUCKS[BOSSES[e.boss].truck].id}`, `skin:${c.skin}`);
    events[e.id] = { stars: boss || (i + k) % 3 ? 3 : 2, tries: 1 };
  }));
  const spiller = { id: 'spiller', figure: figur, lvl: 1, help: 0, earned: poeng, events, owned: eid, seen, look: { truck: 'glod', color: null, skin: null, flame: null, ...look } };
  return { v: 1, active: spiller.id, profiles: [spiller] };
}
