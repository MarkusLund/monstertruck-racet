// Banenavn: biom + banekarakter, f.eks. «Geitostkringla» eller «Kaktuslynet». Ren funksjon av frøet.
const PLACE = {
  fjord: ['Fjord', 'Troll', 'Geitost', 'Laks', 'Vaffel', 'Paraply', 'Ferjekai'],
  orken: ['Kaktus', 'Sandkasse', 'Skorpion', 'Solstikk', 'Kamel', 'Støv'],
  sno: ['Snømann', 'Brunost', 'Snøball', 'Kvikklunsj', 'Is', 'Isbjørn', 'Skiføre'],
  strand: ['Kokosnøtt', 'Badeball', 'Krabbe', 'Papegøye', 'Solkrem', 'Måke'],
  vulkan: ['Lava', 'Aske', 'Grillmat', 'Drage', 'Glo', 'Chili'],
  host: ['Gresskar', 'Eplekake', 'Elg', 'Løvhaug', 'Kantarell', 'Gummistøvel'],
  mane: ['Måne', 'Romskip', 'Krater', 'Ost', 'Stjernestøv', 'Marsboer'],
  by: ['Neon', 'Pølsebod', 'Rushtid', 'Takstein', 'Lyskryss', 'Asfalt'],
};
const KIND = {
  fart: ['lynet', 'ekspressen', 'flyet', 'stripa', 'raketten'],
  teknisk: ['krøllen', 'labyrinten', 'spagettien', 'knuten', 'slyngen'],
  atter: ['kringla', 'sløyfa', 'åttetallet', 'brua', 'floken'],
  motocross: ['humpa', 'gyngestolen', 'trampolina', 'hoppeslottet', 'dumpa'],
  fjellpass: ['passet', 'toppen', 'heisen', 'kneika', 'stupet'],
  rundbane: ['karusellen', 'ringen', 'runden', 'svingen', 'rundkjøringa'],
  knute: ['bretzelen', 'garnnøstet', 'virvaret', 'floka', 'kløveret'],
  sloyfe: ['spiralen', 'snurren', 'korketrekkeren', 'lassoen', 'snirkelen'],
};

export function trackName(seed, biome, style) {
  const h = Math.imul((seed ^ (seed >>> 15)) + 0x2545f491, 0x9e3779b1) >>> 8;
  const place = PLACE[biome], kind = KIND[style];
  const first = place[h % place.length], last = kind[Math.floor(h / place.length) % kind.length];
  return (first.at(-1) === first.at(-2) && first.at(-1) === last[0] ? first.slice(0, -1) : first) + last; // aldri tre like bokstaver på rad
}
