// Dynamisk oppløsning: går bildefrekvensen ned, tegnes det med færre piksler, så simuleringen og øyeblikksbildene til
// fjernspillerne (som går i samme løkke hos verten) holder jevn takt. Ren logikk: frame(ms) kalles for hvert bilde.
//  - Senkes raskt når det hakker, heves forsiktig når det har gått jevnt en stund.
//  - Må den ned igjen like etter en heving, dobles ventetiden før neste forsøk (så den ikke pendler).
//  - Hjelper det ikke å senke (fanen er begrenset til 30 bilder/s, eller prosessoren er flaskehalsen), går den opp igjen og venter.
export const STEPS = [1, 0.86, 0.74, 0.62, 0.5];
const SLOW = 21; // ms per bilde (under ca. 48 bilder/s)
const SMOOTH = 17.6; // holder 60 bilder/s
const WINDOW = 1200; // ms mellom vurderingene
const FIRST_WAIT = 5000, MAX_WAIT = 160000;

export class AdaptiveQuality {
  constructor(minStep = 0) {
    this.steps = STEPS.filter((s) => s >= minStep);
    this.step = 0;
    this.target = 0; // ønsket bildetid i ms (0 = 60 bilder/s)
    this.reset();
  }

  // Et nytt mål (bildetak og strømsparing) gjør målingene verdiløse; trinnet beholdes.
  aim(target = 0) {
    if (target === this.target) return;
    this.target = target;
    this.reset();
  }

  reset() {
    this.ms = 0; // glattet bildetid
    this.clock = 0; // tid siden forrige vurdering
    this.good = 0; // sammenhengende tid med jevn gang
    this.wait = FIRST_WAIT;
    this.since = Infinity; // tid siden forrige heving
    this.before = 0; // bildetiden før siste senking (0 = ikke noe å sammenligne med)
    this.futile = 0;
    this.hold = 0; // tid igjen der den lar være å senke
  }

  get value() { return this.steps[this.step]; }

  // Gir true når kvaliteten endres.
  frame(ft) {
    if (ft <= 0 || ft > 250) return false; // første bilde, eller fanen har vært skjult
    this.ms = this.ms ? this.ms * 0.94 + ft * 0.06 : ft;
    this.clock += ft;
    if (this.clock < WINDOW) return false;
    const dt = this.clock;
    this.clock = 0;
    this.since += dt;
    this.hold = Math.max(0, this.hold - dt);
    if (this.ms > (this.target ? 1.26 * this.target : SLOW)) return this.lower();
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
    if (this.hold > 0) return false;
    if (this.since < 12000) { this.wait = Math.min(MAX_WAIT, this.wait * 2); this.since = Infinity; }
    if (this.before) this.futile = this.ms > this.before * 0.95 ? this.futile + 1 : 0;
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
