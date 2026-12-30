// Bossens evne i et kampanjeløp: et varsel, og ett sekund senere en power-up. Alt som skjer, ligger dermed i det vanlige
// øyeblikksbildet. Klokka er løpstiden, så den går bare mens løpet er i gang.
const WARN = 1; // sekunder mellom varselet og evnen
const GRACE = 1; // så lenge etterpå kan bossen vente på å få hjulene i bakken før et nytt varsel må til
const RETRY = 2; // pausen før det nye varselet

const helpless = (t) => t.air || t.stun > 0 || t.spin > 0 || t.slick > 0 || t.noWheels > 0 || t.plane > 0 || t.rescue > 0;

// boss: fra BOSSES i campaign.js. truckId: plassen bossen kjører på. step kalles rett før game.step.
export function createBoss({ moves, warn }, truckId) {
  let warnAt = moves.first - WARN; // løpstiden da varselet tidligst kan komme
  let useAt = null; // satt når varselet er gitt
  let used = 0;

  return {
    step(game) {
      const { time } = game;
      if (game.state !== 'racing' || time < (useAt ?? warnAt)) return;
      const t = game.trucks[truckId];
      const items = game.place(t) === 1 ? moves.lead : moves.behind;
      const ready = items.length > 0 && !helpless(t);
      if (useAt === null) {
        if (!ready) return;
        useAt = time + WARN;
        for (const o of game.trucks) if (o !== t) game.emit({ type: 'boss', truck: o.id, text: warn });
      } else if (ready) {
        game.giveItem(t, items[used++ % items.length]);
        warnAt = time + moves.every - WARN;
        useAt = null;
      } else if (time > useAt + GRACE) {
        warnAt = time + RETRY;
        useAt = null;
      }
    },
  };
}
