// Truckmodellene. Plassen i lista er modellens identitet (truck.model), så nye legges til bakerst. De ti første er frie for alle,
// og resten er bosstrucker (boss: hvem som eier den i kampanjen) som må vinnes. De deles aldri ut av seg selv (setup.js).
// Bare visning: alle modellene kjører likt. Filen er ren (ingen three.js eller DOM), for den brukes også av serveren.
export const TRUCKS = [
  { id: 'glod', name: 'Glød', blurb: 'Pickup med flammer og veltebur' },
  { id: 'storm', name: 'Storm', blurb: 'Ekspedisjonsbil med lyn og takgrind' },
  { id: 'troll', name: 'Troll', blurb: 'Trollbuggy med manke og støttenner' },
  { id: 'torden', name: 'Torden', blurb: 'Lav muskelbil med kompressor' },
  { id: 'rabalder', name: 'Rabalder', blurb: 'Partybuss med svære høyttalere' },
  { id: 'glefs', name: 'Glefs', blurb: 'Hai med sylskarpe tenner og halefinne' },
  { id: 'berserk', name: 'Berserk', blurb: 'Vikingskip med dragehode og skjold' },
  { id: 'sirene', name: 'Sirene', blurb: 'Brannbil med stige og blålys' },
  { id: 'toffe', name: 'Tøffe', blurb: 'Damplokomotiv med skorstein og plog' },
  { id: 'trehorn', name: 'Trehorn', blurb: 'Dinosaur med tre horn og nakkekrage' },
  { id: 'makrellen', name: 'Makrellen', blurb: 'Fiskeskøyte med kran og livbøyer', boss: 'makrell' },
  { id: 'geviret', name: 'Geviret', blurb: 'Elg med diger mule og enda større gevir', boss: 'elgar' },
  { id: 'klypa', name: 'Klypa', blurb: 'Krabbe med badeball og to svære klør', boss: 'klara' },
  { id: 'brodden', name: 'Brodden', blurb: 'Skorpion med kaktus og diger giftbrodd', boss: 'gro' },
  { id: 'fresen', name: 'Fresen', blurb: 'Snøfreser som spruter høyere enn hus', boss: 'frida' },
  { id: 'trommelen', name: 'Trommelen', blurb: 'Betongbil med svær tønne på ryggen', boss: 'berit' },
  { id: 'ildtunga', name: 'Ildtunga', blurb: 'Drage med vinger og eksos i gapet', boss: 'dag' },
  { id: 'tallerkenen', name: 'Tallerkenen', blurb: 'UFO på hjul, helt fra månen', boss: 'komet' },
];
export const FREE_TRUCKS = 10;

// Modellen som skal vises: ukjente og manglende verdier gir modellen med samme nummer som plassen.
export const modelOr = (model, fallback) => (Number.isInteger(model) && TRUCKS[model] ? model : fallback);
