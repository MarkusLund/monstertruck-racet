// Bossens evne i et kampanjeløp: et varsel, og ett sekund senere en power-up. Alt som skjer, ligger dermed i det vanlige
// øyeblikksbildet. Klokka er løpstiden, så den går bare mens løpet er i gang.
const WARN = 1; // sekunder mellom varselet og evnen
const GRACE = 1; // så lenge etterpå kan bossen vente på å få hjulene i bakken før et nytt varsel må til
const RETRY = 2; // pausen før det nye varselet

const helpless = (t) => t.air || t.stun > 0 || t.spin > 0 || t.slick > 0 || t.noWheels > 0 || t.plane > 0 || t.rescue > 0;

// boss: fra BOSSES i campaign.js. truckId: plassen bossen kjører på. step kalles rett før game.step.
export function createBoss({ moves, warn }, truckId) {
  if (!moves) return { step() {} }; // særtrekket er bare kjørestilen (style)
  let warnAt = moves.first - WARN; // løpstiden da varselet tidligst kan komme
  let useAt = null; // satt når varselet er gitt
  let next = null; // det varselet gjaldt
  let used = 0;

  return {
    step(game) {
      const { time } = game;
      if (game.state !== 'racing' || time < (useAt ?? warnAt)) return;
      const t = game.trucks[truckId];
      const items = game.place(t) === 1 ? moves.lead : moves.behind;
      if (useAt === null) {
        if (!items.length || helpless(t)) return;
        useAt = time + WARN;
        next = items[used % items.length];
        for (const o of game.trucks) if (o !== t) game.emit({ type: 'boss', truck: o.id, text: warn[next] ?? warn });
      } else if (items.includes(next) && !helpless(t)) {
        used++;
        game.giveItem(t, next);
        warnAt = time + moves.every - WARN;
        useAt = null;
      } else if (time > useAt + GRACE) {
        warnAt = time + RETRY;
        useAt = null;
      }
    },
  };
}
