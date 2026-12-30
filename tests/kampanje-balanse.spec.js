import { test, expect } from '@playwright/test';
import { CHAPTERS, BOSSES, eventById, isCleared, isOpen, settle, worldMap } from '../src/sim/campaign.js';
import { runEvent } from './kampanje-helpers.js';

// Hvor vanskelig kampanjen er, uten nettleser: sjåførmodellene i kampanje-helpers.js kjører løpene slik verten gjør det.
const START = { earned: 0, events: {} };
const TRIES = 4;

// Kjører løpet til det er klart, høyst fire ganger, og gir fremgangen, tallet på forsøk og hvert løp.
function play(profile, event, lvl, driver, salt) {
  const runs = [];
  let now = profile;
  do {
    runs.push(runEvent(event, lvl, driver, { record: now.events[event.id], salt: salt * 10 + runs.length }));
    now = settle(now, event, lvl, runs.at(-1).result).profile;
  } while (!isCleared(event, now.events[event.id]) && runs.length < TRIES);
  return { profile: now, runs, cleared: isCleared(event, now.events[event.id]) };
}

for (const event of CHAPTERS.flatMap((c) => c.events).filter((e) => e.boss)) {
  const { name } = BOSSES[event.boss];
  test(`${name} kan slås på Lett innen fire forsøk, og spilleren ser særtrekket`, () => {
    const seen = [];
    for (const driver of ['hjulpet', 'liten', 'barn']) for (const salt of [1, 2]) {
      const { cleared, runs } = play(START, event, 0, driver, salt);
      expect(runs.every((r) => r.result.finished), `${driver} ${salt}`).toBe(true);
      expect(cleared, `${driver} ${salt}`).toBe(true);
      if (driver !== 'barn') seen.push(runs[0].duel.seen); // «barn» kjører fra alle på Lett
    }
    expect(seen.reduce((sum, n) => sum + n, 0) / seen.length, `sett: ${seen}`).toBeGreaterThanOrEqual(2);
  });
}

for (const [driver, lvl, level] of [['liten', 0, 'Lett'], ['barn', 2, 'Vanskelig']]) {
  test(`hele kampanjen kan fullføres fra tom lagring på ${level} med sjåføren «${driver}»`, () => {
    let profile = START, races = 0;
    for (const { events, name } of CHAPTERS) for (const { id } of events) {
      expect(isOpen(id, profile.events), id).toBe(true);
      const { profile: after, runs } = play(profile, eventById(id), lvl, driver, 3);
      profile = after;
      races += runs.length;
      expect(profile.events[id].stars, `${name} ${id}`).toBeGreaterThan(0);
    }
    const map = worldMap(profile);
    expect(map.filter((w) => w.cleared).map((w) => w.id)).toEqual(CHAPTERS.map((c) => c.id));
    expect(map.every((w) => w.crown === (lvl === 2))).toBe(true);
    expect(races).toBeLessThan(CHAPTERS.length * 4 * 2); // færre enn to forsøk per løp i snitt
  });
}
