// Hendelsene (lyd, effekter, statistikk) som følger med øyeblikksbildene. Bildene kan gå tapt (WebRTC uten gjensending, eller en
// WebSocket som ligger etter), så hver bunke har et løpenummer og sendes på nytt i de neste bildene. Mottakeren tar hver bunke én gang.
const REPEAT = 8; // så mange bilder på rad (ca. 0,27 s) har med den samme bunken

export class EventLog {
  constructor() {
    this.nr = 0;
    this.frame = 0;
    this.clear();
  }

  // Nytt løp: gamle hendelser hører ikke til den nye banen. Løpenummeret fortsetter.
  clear() {
    this.pending = [];
    this.recent = [];
  }

  add(events) { this.pending.push(...events); }

  // Det som skal med i neste øyeblikksbilde: [[løpenummer, hendelser], …], eldste først.
  take() {
    this.frame++;
    if (this.pending.length) {
      this.recent.push({ nr: ++this.nr, frame: this.frame, events: this.pending });
      this.pending = [];
    }
    this.recent = this.recent.filter((b) => this.frame - b.frame < REPEAT);
    return this.recent.map((b) => [b.nr, b.events]);
  }
}

export class EventReader {
  constructor() { this.reset(); }

  // Ny vert (eller ny tilkobling): numrene begynner på nytt.
  reset() { this.last = 0; }

  // Hendelsene som ikke er sett før, i rekkefølge.
  read(batches = []) {
    const out = [];
    for (const [nr, events] of batches) {
      if (nr <= this.last) continue;
      this.last = nr;
      out.push(...events);
    }
    return out;
  }
}
