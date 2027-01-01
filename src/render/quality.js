// Dynamisk oppløsning: går bildefrekvensen ned, tegnes det med færre piksler, så simuleringen og øyeblikksbildene til
// fjernspillerne (som går i samme løkke hos verten) holder jevn takt. Ren logikk: frame(ms) kalles for hvert bilde.
//  - Senkes raskt når det hakker, heves forsiktig når det har gått jevnt en stund.
//  - Må den ned igjen like etter en heving, dobles ventetiden før neste forsøk (så den ikke pendler).
//  - Vet vi at skjermkortet rekker det (late er false), er det prosessoren som er treg, og da hjelper det ikke å senke.
//  - Hjelper det ikke å senke (fanen er begrenset til 30 bilder/s, eller prosessoren er flaskehalsen), går den opp igjen og venter.
export const STEPS = [1, 0.86, 0.74, 0.62, 0.5];
const SLOW = 21; // ms per bilde (under ca. 48 bilder/s)
const SMOOTH = 17.6; // holder 60 bilder/s
const WINDOW = 1200; // ms mellom vurderingene
const FIRST_WAIT = 5000, MAX_WAIT = 160000;
// strict: plattformen vet om det er skjermkortet som er for sent ute, så vi kan senke alt når noen få bilder i sekundet blir borte, og
// bør gå forsiktig opp igjen. Ellers må det være så tregt at det ikke kan være noe annet.
const LIMIT = 1.26, STRICT = 1.08, STRICT_WAIT = 20000;

export class AdaptiveQuality {
  // saved: trinnene fra sist, [1–2 ruter, flere].
  constructor(minStep = 0, strict = false, saved = null) {
    this.steps = STEPS.filter((s) => s >= minStep);
    this.kept = [0, 1].map((k) => (Number.isInteger(saved?.[k]) && this.steps[saved[k]] ? saved[k] : 0));
    this.many = 0;
    this.step = this.kept[0];
    this.strict = strict;
    this.target = 0; // ønsket bildetid i ms (0 = 60 bilder/s)
    this.reset();
  }

  // Bytter mellom 1–2 ruter og flere. Hver har sitt eget trinn, så et løp med fire ikke gir et uskarpt bilde til den som kjører alene
  // etterpå. Gir true når kvaliteten endres.
  use(many) {
    if (+many === this.many) return false;
    const was = this.step;
    this.kept[this.many] = was;
    this.many = +many;
    this.step = this.kept[this.many];
    this.reset();
    return this.step !== was;
  }

  // Nedtellingen og det som lastes der, sier ikke noe om hvordan løpet går.
  rest() { this.ms = this.clock = 0; }

  get levels() { return this.kept.map((s, k) => (k === this.many ? this.step : s)); }

  // Et nytt mål (bildetak og strømsparing) gjør målingene verdiløse; trinnet beholdes. tvOS
  // melder 20,00000 ms det ene bildet og 20,00004 det neste, og det er ikke et nytt mål.
  aim(target = 0) {
    if (Math.abs(target - this.target) < 0.5) return;
    this.target = target;
    this.reset();
  }

  reset() {
    this.ms = 0; // glattet bildetid
    this.clock = 0; // tid siden forrige vurdering
    this.good = 0; // sammenhengende tid med jevn gang
    this.wait = this.strict ? STRICT_WAIT : FIRST_WAIT;
    this.since = Infinity; // tid siden forrige heving
    this.before = 0; // bildetiden før siste senking (0 = ikke noe å sammenligne med)
    this.futile = 0;
    this.hold = 0; // tid igjen der den lar være å senke
    this.late = 1; // andelen bilder der skjermkortet har hengt etter (1 når plattformen ikke kan si det)
  }

  get value() { return this.steps[this.step]; }
  // Skjermkortet har skylden, og oppløsningen kan fortsatt hjelpe.
  get blamed() { return this.late >= 0.3 && this.hold === 0 && this.step < this.steps.length - 1; }

  // Gir true når kvaliteten endres.
  frame(ft, late = true) {
    if (ft <= 0 || ft > 250) return false; // første bilde, eller fanen har vært skjult
    if (this.strict && this.target) ft = Math.min(ft, 2 * this.target); // ett langt hakk sier ikke at skjermkortet er for tregt
    this.ms = this.ms ? this.ms * 0.94 + ft * 0.06 : ft;
    this.late += (late - this.late) * 0.06;
    this.clock += ft;
    if (this.clock < WINDOW) return false;
    const dt = this.clock;
    this.clock = 0;
    this.since += dt;
    this.hold = Math.max(0, this.hold - dt);
    if (this.ms > (this.target ? (this.strict ? STRICT : LIMIT) * this.target : SLOW)) return this.lower();
    this.before = 0;
    this.futile = 0;
    this.good = this.ms < (this.target ? 1.056 * this.target : SMOOTH) ? this.good + dt : 0;
    if (this.step === 0 || this.good < this.wait) return false;
    this.step--;
    this.good = 0;
    this.since = 0;
    return true;
  }

  lower() {
    this.good = 0;
    if (this.hold > 0 || this.late < 0.3) return false;
    if (this.since < 12000) { this.wait = Math.min(MAX_WAIT, this.wait * 2); this.since = Infinity; }
    // Vet vi at det er skjermkortet, hjelper det alltid, selv om et tyngre stykke av banen kan skjule det.
    if (this.before && !this.strict) this.futile = this.ms > this.before * 0.95 ? this.futile + 1 : 0;
    if (this.futile >= 2) {
      const changed = this.step !== 0;
      this.step = 0;
      this.futile = this.before = 0;
      this.hold = 60000;
      return changed;
    }
    this.before = this.ms;
    if (this.step === this.steps.length - 1) return false;
    this.step++;
    return true;
  }
}

// Det spillet tar bort når det hakker og det er prosessoren som er for treg, for da hjelper det ikke med færre piksler. Hvert trinn
// gjelder i stedet for det forrige. Tallene ganges med det grafikknivået gir (feltene er forklart i render.js):
//  - far: rekkevidden til dekor, mynter og den tette bakken. smoke: antall partikler. rig: fjæring og aksler på de andre truckene.
//  - shadows og fps (bildetak): gir nye shadere eller en annen takt, så skyggene slås først av mellom to løp.
export const SAVINGS = [
  { far: 1, smoke: 1, rig: true, shadows: true, fps: 0 },
  { far: 0.7, smoke: 0.5, rig: false, shadows: true, fps: 0 },
  { far: 0.45, smoke: 0.25, rig: false, shadows: false, fps: 0 },
  { far: 0.45, smoke: 0.25, rig: false, shadows: false, fps: 30 },
];
const CHECK = 3000; // ms mellom vurderingene
const SETTLE = 2500; // ms i starten av løpet som ikke teller: der lages det siste for første gang
const LATE_SHARE = 0.06; // så stor andel av bildene må komme for sent
const STEADY = 20000; // så lenge må et løp ha vart før det kan gi et trinn tilbake

// Velger trinnet, ett for 1–2 ruter og ett for flere. Ned midt i løpet, men opp bare mellom løpene, så ting ikke kommer og går foran
// spillerne. Måtte den ned igjen etter å ha prøvd seg opp, går det dobbelt så mange løp før neste forsøk. Ren logikk: frame() kalles for
// hvert bilde med tiden siden forrige, tiden prosessoren brukte (busy), ønsket bildetid med og uten eget bildetak (target og full) og om
// oppløsningen alt er så lav den kan bli (stuck), eller om det er den som skal ned først (wait).
export class Savings {
  // saved: trinnene fra sist, [1–2 ruter, flere]. onChange(trinnene): de er endret, og bør lagres.
  constructor(saved, onChange) {
    const ok = (v) => (Number.isInteger(v) && v > 0 && v < SAVINGS.length ? v : 0);
    this.levels = [ok(saved?.[0]), ok(saved?.[1])];
    this.onChange = onChange;
    this.many = 0;
    this.wait = [1, 1]; // så mange gode løp må til før neste forsøk
    this.good = [0, 0];
    this.tried = [false, false]; // det forrige som skjedde var at den gikk opp
    this.race();
  }

  get level() { return this.levels[this.many]; }
  get now() { return SAVINGS[this.level]; }

  race() {
    Object.assign(this, { racing: false, time: 0, frames: 0, total: 0, late: 0, totalLate: 0, busy: 0, clock: 0 });
  }

  move(by) {
    this.levels[this.many] += by;
    this.good[this.many] = 0;
    this.onChange?.([...this.levels]);
  }

  // Gir true når trinnet endres.
  frame({ ft, busy, target, full = target, racing, many, stuck = false, wait = false }) {
    many = +many;
    if (many !== this.many) { this.many = many; this.race(); return true; }
    if (!racing) return this.racing ? this.finish(full) : false;
    this.racing = true;
    if (ft <= 0 || ft > 250) return false; // første bilde, eller appen har vært skjult
    this.time += ft;
    if (this.time < SETTLE) return false;
    const late = ft > target * 1.25;
    this.frames++; this.total++;
    this.late += late; this.totalLate += late;
    this.busy += (busy - this.busy) * (this.busy ? 0.03 : 1);
    this.clock += ft;
    if (this.clock < CHECK) return false;
    const slow = this.late / this.frames > LATE_SHARE;
    this.clock = this.frames = this.late = 0;
    if (!slow || wait || !(this.busy > target * 0.6 || stuck) || this.level === SAVINGS.length - 1) return false;
    if (this.tried[many]) { this.wait[many] = Math.min(32, this.wait[many] * 2); this.tried[many] = false; }
    this.move(1);
    this.total = this.totalLate = 0; // bare det som skjer etter dette sier noe om trinnet
    this.time = SETTLE;
    return true;
  }

  // Løpet er over: gikk det helt jevnt og med god tid til overs, får neste løp ett trinn tilbake.
  finish(full) {
    const { many, total, totalLate, busy, time } = this, fine = time > STEADY && totalLate < total * 0.01 && busy < full * 0.5;
    this.race();
    if (!this.level || !fine) return false;
    if (++this.good[many] < this.wait[many]) return false;
    this.tried[many] = true;
    this.move(-1);
    return true;
  }
}
