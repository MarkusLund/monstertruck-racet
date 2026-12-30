// Låtene: ren komposisjon uten Web Audio. Hvert biom har egne håndskrevne refrenger og vers med en krok som kan nynnes, og
// banens frø velger blant dem og bestemmer toneart, tempo, bass- og akkordrytmer. music.js spiller det som lages her.
//
// Alle rytmer er skrevet i 16-deler, 16 tegn per takt (mellomrom er bare for øyet):
//   melodi: 0–9, a–d = skalatrinn (0 = grunntonen, 7 = oktaven), «-» = tonen holdes, «.» = pause
//   slag:   1–9 = styrke, «.» = ingenting
//   bass:   r = grunntone, f = kvint, o = oktav, n = neste akkords grunntone, «-» og «.» som i melodien
//   arp:    0–5 = akkordens toner nedenfra, «.» = ingenting
//
// En melodi er åtte takter bygget som spørsmål og svar: a (kroken), b (svaret, åpent), a (kroken igjen), c (svaret som
// lander). Akkordene er ett skalatrinn per takt, og takt 5–6 må ha de samme akkordene som takt 1–2, så kroken passer begge steder.
import { rng } from './engine-sound.js';

const DUR = [0, 2, 4, 5, 7, 9, 11];
const LYDISK = [0, 2, 4, 6, 7, 9, 11]; // dur med hevet fjerde trinn: svevende
const MOLL = [0, 2, 3, 5, 7, 8, 10];
const DORISK = [0, 2, 3, 5, 7, 9, 10]; // moll med lys sekst: folketone
const HIJAZ = [0, 1, 4, 5, 7, 8, 10]; // orientalsk, med stor ters

const mod7 = (d) => ((d % 7) + 7) % 7;
// Halvtoner over grunntonen for et skalatrinn (trinn kan være negative eller gå over flere oktaver).
export const semis = (d, scale) => scale[mod7(d)] + 12 * Math.floor(d / 7);
// Akkorden på et trinn, som skalatrinn: treklang, eller firklang når låten er myk (`seventh`).
export const chordDegrees = (d, seventh) => (seventh ? [d, d + 2, d + 4, d + 6] : [d, d + 2, d + 4]);
export const inChord = (deg, chord, seventh) => chordDegrees(chord, seventh).some((c) => mod7(c) === mod7(deg));

const strip = (s) => s.replace(/ /g, '');

// «4--4 ....» → [{ step, dur, deg }]
function parseMelody(text, at) {
  const notes = [];
  [...strip(text)].forEach((c, i) => {
    if (c === '-') notes[notes.length - 1].dur++;
    else if (c !== '.') notes.push({ step: at + i, dur: 1, deg: parseInt(c, 16) });
  });
  return notes;
}
const melody = (t) => [t.a, t.b, t.a, t.c].flatMap((phrase, i) => parseMelody(phrase, i * 32));

// Pyntet gjentakelse: kroken (a) står urørt, men i svarene får noen lange toner en liten overgang til den neste.
export function decorate(mel, r) {
  return mel.flatMap((n, i) => {
    const next = mel[i + 1];
    const answer = n.step % 64 >= 32;
    if (!answer || !next || n.dur < 4 || n.step + n.dur !== next.step || r() < 0.4) return [{ ...n }];
    const between = n.deg + Math.sign(next.deg - n.deg) * (Math.abs(next.deg - n.deg) > 1 ? 1 : 0);
    return [{ ...n, dur: n.dur - 2 }, { step: next.step - 2, dur: 2, deg: between }];
  });
}

// Biomenes musikk. leads: melodiinstrumentene, refrenget bytter for hver runde og verset bruker det neste i rekken.
// calm: akkordtrinnet under nedtellingen (drar mot grunntonen). keys: bassens grunntone (MIDI), valgt så A finnes i
// skalaen, for der ligger pipene i nedtellingen. hold: hvor mange 16-deler akkordene klinger før de dempes (standard 3).
const STYLES = {
  // Friskt og åpent, som en folketone med driv.
  fjord: {
    scale: DUR, keys: [38, 40, 43], bpm: [122, 128], groove: 'marsj', leads: ['floyte', 'fele', 'floyte'], pad: 0.7,
    bass: { sound: 'bassgitar', rhythms: ['r--- --r- f--- r-f-', 'r-.r --r- r-.r --o-'] },
    comp: { sound: 'gitar', rhythms: ['..5. ..4. ..5. ..4.', '..5. .... ..5. .35.'] },
    arp: { sound: 'gitar', rhythms: ['0.1. 2... 3.2. 1...', '0..1 ..2. ..3. 2...'] },
    choruses: [
      { chords: '0453 0440', a: '4--4 --5- 4--- 2--- 1--1 --2- 4--- ----', b: '5--5 --7- 9--- 7--- 7--5 --4- 5--- ----', c: '4--4 --5- 6--- 8--- 7--- ---- ---- ....' },
      { chords: '0304 0340', a: '0-2- 4--4 --5- 4--- 5-5- 4--5 --7- 5---', b: '7-7- 6--7 --4- 2--- 1--- 2-1- 4--- ----', c: '8-8- 7--5 --7- 5--- 4--6 --8- 7--- ----' },
    ],
    verses: [
      { chords: '5304 5344', a: '.... 2-4- 5--- ---- .... 5-4- 3--- ----', b: '.... 2-3- 4--- 2--- 1--- ---- ---- ....', c: '.... 1-2- 4--- 6--- 8--- ---- ---- ....' },
      { chords: '0030 0044', a: '4-4- ..2- 4-4- ..2- 4-5- 4-2- 0--- ....', b: '5-5- ..3- 5-5- ..3- 4--- 2--- 0--- ....', c: '4-4- ..2- 1-1- ..4- 6--- 8--- 6--- ....' },
    ],
  },
  // Solo med oud over en darbuka-rytme.
  orken: {
    scale: HIJAZ, keys: [38, 40], bpm: [112, 118], groove: 'maqsum', leads: ['oud', 'trekkspill', 'oud'], pad: 0.6,
    bass: { sound: 'bassgitar', rhythms: ['r--r --r- r--- f---', 'r--- ..r- f-r- ....'] },
    comp: { sound: 'gitar', rhythms: ['.... ..4. .... 4...', '..4. ..5. .... ....'] },
    arp: { sound: 'oud', rhythms: ['0... ..1. 0... 2.1.', '..0. ..2. ..1. ....'] },
    choruses: [
      { chords: '0010 0010', a: '4--4 --5- 4-2- 4--- 4-3- 2-1- 0--- ----', b: '5--5 --6- 5-3- 5--- 4-3- 2-3- 4--- ----', c: '5--3 --1- 3--- 1--- 0--- ---- ---- ....' },
      { chords: '0160 0160', a: '7--- 4-5- 4-2- 4--- 5--- 3-4- 3-1- 3---', b: '6--- 3-4- 3-1- 3--- 2--- 3-1- 0--- ----', c: '6--- 8-7- 6-5- 6--- 7--- ---- ---- ....' },
    ],
    verses: [
      { chords: '0001 0010', a: '0--0 --1- 2--- ---- .... ..3- 2-1- 0---', b: '0--0 --1- 2--- 4--- 3--- ---- ---- ....', c: '1--1 --2- 3--- 5--- 4--- ---- ---- ....' },
      { chords: '3030 3011', a: '3-5- 7--- ..5- 3--- 4--- 2--- ---- ....', b: '3-5- 7--- ..5- 7--- 4--- ---- ---- ....', c: '5-3- 1--- ..3- 5--- 5--- 3--- ---- ....' },
    ],
  },
  // Klokkespill og spilledåse.
  sno: {
    scale: DUR, keys: [36, 38, 41], bpm: [116, 122], groove: 'lett', leads: ['klokke', 'floyte', 'klokke'], pad: 1,
    bass: { sound: 'bassgitar', rhythms: ['r--- ..r- o--- ..f-', 'r--- ---- f--- ..o-'] },
    comp: { sound: 'elpiano', hold: 16, rhythms: ['5--- .... ..4. ....', '.... 4... .... 4...'] },
    arp: { sound: 'klokke', rhythms: ['0... 2... 1... 3...', '..2. ..1. ..3. ..2.'] },
    choruses: [
      { chords: '0534 0540', a: '9-7- 4--7 --9- 7--- 5--- 7--- 5-4- 2---', b: '5-7- 5--7 --8- 7--- 6--- 4--- 6--- ----', c: '8-6- 4--6 --8- 6--- 7--- ---- ---- ....' },
      { chords: '3405 3400', a: '7--- 5-4- 5--7 --5- 6--- 4-2- 4--- ----', b: '7--- 9-7- 4--- 2--- 5--- ---- 2-4- 5---', c: '7--- 8--- 9--- 7--- 4--- 7--- ---- ....' },
    ],
    verses: [
      { chords: '0534 0534', a: '4... 2... 4.5. 4... 2... 0... 2--- ....', b: '5... 3... 5.7. 5... 4... 6... 8--- ....', c: '7... 5... 3.5. 7... 6... 4... 6--- ....' },
      { chords: '5533 5544', a: '..9- 7-5- ..9- 7-5- 7--- 5--- ---- ....', b: '..7- 5-3- ..7- 5-3- 5--- ---- ---- ....', c: '..8- 6-4- ..8- 6-4- 6--- 8--- ---- ....' },
    ],
  },
  // Calypso: marimba og stålpanne med akkorder på baktakten.
  strand: {
    scale: DUR, keys: [36, 38, 41, 43], bpm: [106, 112], groove: 'calypso', leads: ['stalpanne', 'marimba', 'floyte'], pad: 0,
    bass: { sound: 'bassgitar', rhythms: ['r--- --f- ..o- f---', 'r--- --f- ---- o---'] },
    comp: { sound: 'gitar', rhythms: ['..5. ..5. ..5. ..5.', '..5. ..53 ..5. ..5.'] },
    arp: { sound: 'marimba', rhythms: ['0..1 ..2. ...1 ..2.', '..2. 1..2 .... 1.0.'] },
    choruses: [
      { chords: '0340 0340', a: '2--4 --7- --7- 5-4- 5--- --3- ---- ....', b: '1--4 --6- --6- 5-4- 4--- --2- ---- ....', c: '8--8 --6- --6- 5-6- 7--- --7- ---- ....' },
      { chords: '0534 0540', a: '4-4- .4-5 --4- 2--- 0--2 --5- ---- ....', b: '5-5- .5-7 --5- 3--- 1--4 --6- ---- ....', c: '8-8- .8-7 --6- 4--- 7--4 --7- ---- ....' },
    ],
    verses: [
      { chords: '0034 0044', a: '..2- 4--2 --4- .... ..2- 4--5 --4- 2---', b: '..3- 5--3 --5- .... ..4- 6--4 --1- ----', c: '..6- 8--6 --8- .... ..6- 8--6 --4- ----' },
      { chords: '3040 3044', a: '5--- 7-5- --3- .... 4--- 2-0- --2- ....', b: '4--- 6-4- --1- .... 2--- 4-2- --0- ....', c: '4--- 6-8- --6- .... 8--- --6- --4- ....' },
    ],
  },
  // Tung halvtakt med messing.
  vulkan: {
    scale: MOLL, keys: [38, 40, 42], bpm: [128, 134], groove: 'tung', leads: ['messing', 'synth', 'messing'], pad: 0.8,
    bass: { sound: 'synthbass', rhythms: ['r-r. ..r- r-.. o-r-', 'r--r --r- ..r- f-o-'] },
    comp: { sound: 'stikk', rhythms: ['5... .... ..4. ....', '...4 ..5. .... ....'] },
    arp: { sound: 'stikk', rhythms: ['0... 0.1. .... 2...', '..0. ..0. ..2. 1...'] },
    choruses: [
      { chords: '0560 0560', a: '0--0 --2- 4--- --2- 5--5 --4- 2--- ----', b: '6--6 --8- 6--- --5- 4--- 2-1- 0--- ----', c: '8--8 --7- 6--- --6- 7--- ---- ---- ....' },
      { chords: '0056 0060', a: '7-7- ..4- 7--- 8--- 9--- 8-7- 4--- ----', b: '5-5- ..2- 5--- 7--- 8--- 7-6- 3--- ----', c: '6-6- ..3- 6--- 8--- 7--- ---- ---- ....' },
    ],
    verses: [
      { chords: '0056 0066', a: '0-.. 0-.. 2--- --1- 0--- ---- ---- ....', b: '2-.. 2-.. 5--- --4- 3--- ---- ---- ....', c: '3-.. 3-.. 6--- --5- 6--- ---- 8--- ....' },
      { chords: '0656 0656', a: '.... 4--- --2- 4--- .... 3--- --1- 3---', b: '.... 2--- --0- 2--- .... 1-2- 3--- ----', c: '.... 5--- --4- 5--- .... 6-7- 8--- ----' },
    ],
  },
  // Trekkspill i swing, dorisk folketone.
  host: {
    scale: DORISK, keys: [38, 40, 43], bpm: [108, 114], swing: 0.3, groove: 'swing', leads: ['trekkspill', 'gitar', 'floyte'], pad: 0,
    bass: { sound: 'bassgitar', rhythms: ['r--- f--- o--- f---', 'r--- r-f- r--- f-o-'] },
    comp: { sound: 'gitar', rhythms: ['.... 5... .... 5..3', '..4. 5... ..4. 5...'] },
    arp: { sound: 'gitar', rhythms: ['0..1 2... 3..2 1...', '..0. 1..2 ..3. 2...'] },
    choruses: [
      { chords: '0306 0360', a: '4--4 5-4- 2--- 0--- 3--3 5-3- 0--- ----', b: '4--4 5-4- 7--- 4--- 6--- 5-3- 1--- ----', c: '6--6 5-3- 1--- 3--- 0--- ---- ---- ....' },
      { chords: '0603 0660', a: '7--- 4-6- 7-6- 4--- 6--- 3-4- 6--- ----', b: '7--- 4-6- 7-8- 9--- 7--- 5--- 3--- ----', c: '8--- 6-7- 8-6- 3--- 4--6 --4- 7--- ----' },
    ],
    verses: [
      { chords: '0033 0066', a: '0-2- 4--- ..4- 2--- 0--- ---- ..0- 1---', b: '3-5- 7--- ..7- 5--- 3--- ---- ---- ....', c: '6-4- 3--- ..3- 4--- 6--- 8--- ---- ....' },
      { chords: '0303 0366', a: '..4- 5-4- ..2- 4--- ..3- 5-3- ..0- 3---', b: '..4- 5-4- ..7- 4--- 5--- 3--- ---- ....', c: '..6- 8-6- ..3- 6--- 8--- 6--- ---- ....' },
    ],
  },
  // Svevende og glissent, med god plass til ekkoet.
  mane: {
    scale: LYDISK, keys: [36, 38, 41], bpm: [96, 102], groove: 'svev', leads: ['teremin', 'klokke', 'teremin'], pad: 0.9, seventh: true, calm: 1,
    bass: { sound: 'dypbass', rhythms: ['r--- ---- ---- f---', 'r--- ---- --o- f---'] },
    comp: { sound: 'elpiano', hold: 16, rhythms: ['5... .... .... ..3.', '.... ..4. .... ....'] },
    arp: { sound: 'klokke', rhythms: ['0..1 ..2. .... ....', '.... ..3. .2.. 1...'] },
    choruses: [
      { chords: '0151 0140', a: '4--- --5- 6--- 4--- 5--- ---- 3--- ----', b: '7--- --8- 9--- 7--- 8--- ---- 5--- ----', c: '8--- --6- 4--- 6--- 7--- ---- ---- ....' },
      { chords: '0451 0410', a: '2--4 --6- ---- ---- 1--4 --6- ---- ----', b: '7--- --6- 5--- 4--- 5--- ---- 3--- ----', c: '8--- --7- 5--- 3--- 4--- ---- 7--- ----' },
    ],
    verses: [
      { chords: '0011 0011', a: '..4- 6--- ---- ---- ..4- 2--- ---- ....', b: '..5- 8--- ---- ---- ..5- 3--- ---- ....', c: '..3- 5--- 8--- ---- ..7- 5--- ---- ....' },
      { chords: '5100 5144', a: '.... 7--- 5--- ---- .... 5--- 3--- ----', b: '.... 4--- 2--- 4--- 6--- ---- ---- ....', c: '.... 4--- 6--- 8--- 8--- ---- 6--- ....' },
    ],
  },
  // Synthwave: jevn, rund bass i åttendedeler og en bred, sangbar synth.
  by: {
    scale: MOLL, keys: [38, 40, 43], bpm: [112, 118], groove: 'natt', leads: ['synth', 'teremin', 'synth'], pad: 1,
    bass: { sound: 'synthbass', rhythms: ['r-r- r-r- r-r- r-o-', 'r-r- r-r- r-o- r-n-'] },
    comp: { sound: 'stikk', rhythms: ['...5 ..5. .... ....', '..5. .... ..5. ....'] },
    arp: { sound: 'stikk', rhythms: ['0.1. 2... 3.2. ....', '..0. 1.2. ..3. 2...'] },
    choruses: [
      { chords: '5602 5600', a: '9--- --8- 7--- 5--- 6--- --7- 8--- ----', b: '9--- --8- 7--- 4--- 6--- ---- 4--- ----', c: '9--- --8- 7--- 8--- 7--- ---- ---- ....' },
      { chords: '0526 0560', a: '4-4- 4--7 --4- 7--- 7--9 --7- 5--- ----', b: '4-4- 4--6 --4- 6--- 6--8 --6- 3--- ----', c: '6-6- 6--8 --6- 8--- 7--- ---- ---- ....' },
    ],
    verses: [
      { chords: '0526 0526', a: '..2- 4--- 2-1- 0--- ..2- 5--- 2--- ----', b: '..2- 4--- 6--- 4--- 3--- ---- ---- ....', c: '..4- 6--- 6-7- 8--- 8--- ---- ---- ....' },
      { chords: '5600 5600', a: '2--- ---- ..0- 2--- 3--- ---- ..1- 3---', b: '4--- ---- ..2- 4--- 7--- ---- 4--- ....', c: '4--- ---- 7--- 8--- 9--- 7--- 4--- ....' },
    ],
  },
  // Menyen: rolig, myke firklanger og mye luft, så den tåler å stå på lenge.
  meny: {
    scale: DUR, keys: [38, 41], bpm: [86, 90], groove: 'rolig', leads: ['elpiano', 'floyte'], pad: 0.9, seventh: true,
    bass: { sound: 'dypbass', rhythms: ['r--- ---- --r- f---', 'r--- ---- f--- ..n-'] },
    comp: { sound: 'elpiano', hold: 16, rhythms: ['4... .... ..3. ....', '4... ..3. .... ....'] },
    arp: { sound: 'gitar', rhythms: ['0... 1... 2... 1...', '..0. ..1. ..2. ....'] },
    choruses: [
      { chords: '3425 3400', a: '.... 5-7- 5--- ---- .... 4-6- 4--- ----', b: '.... 4-6- 8--- 6--- 7--- ---- 5--- ....', c: '.... 4-5- 7--- 9--- 7--- ---- ---- ....' },
      { chords: '0234 0230', a: '4--- 2-4- ---- ---- 6--- 4-2- ---- ----', b: '5--- 3-5- ---- ---- 8--- 6-4- ---- ----', c: '5--- 7-5- 3--- ---- 4--- 2--- 0--- ....' },
    ],
    verses: [
      { chords: '0534 0534', a: '.... .... 2-4- ---- 4--- 2--- ---- ....', b: '.... .... 3-5- ---- 6--- 4--- ---- ....', c: '.... .... 5-7- ---- 6--- ---- ---- ....' },
      { chords: '5304 5304', a: '.... 4--- ..5- 4--- 5--- ---- ---- ....', b: '.... 4--- ..5- 4--- 1--- ---- ---- ....', c: '.... 2--- ..4- 7--- 6--- ---- ---- ....' },
    ],
  },
};

// Trommer: vers er lett, refreng fullt, og ekstra kommer til fra andre runde.
const GROOVE_TEXT = {
  marsj: {
    vers: { spark: '8... ..5. 8... ....', kant: '.... 6... .... 6..3', rasle: '..3. ..3. ..3. ..3.' },
    refreng: { spark: '9... ..6. 9.5. ....', skarp: '.... 7... .... 7...', hatt: '..5. ..5. ..5. ..5.' },
    ekstra: { konga: '...3 ..5. .... ..35' },
  },
  maqsum: {
    vers: { dum: '9... .... 8... ....', tek: '..6. ..7. .... 7.33' },
    refreng: { spark: '8... .... 8... ....', dum: '9... .... 8... ..5.', tek: '..6. ..7. .... 7.33', klapp: '.... .... .... 6...' },
    ekstra: { rasle: '2.4. 2.4. 2.4. 2.4.' },
  },
  lett: {
    vers: { spark: '7... .... 7... ....', kant: '.... 4... .... 4...', rasle: '..3. .... ..3. ....' },
    refreng: { spark: '8... ..5. 8... ....', klapp: '.... 6... .... 6...', rasle: '..4. ..3. ..4. ..3.' },
    ekstra: { konga: '.... ..3. ...3 ..4.' },
  },
  calypso: {
    vers: { spark: '7... 5... 7... 5...', kant: '...5 ..5. ...5 ..5.' },
    refreng: { spark: '8... 6... 8... 6...', kant: '...5 ..5. ...5 ..5.', rasle: '4... 3... 4... 3...', klapp: '.... 4... .... 5...' },
    ekstra: { konga: '..3. ..5. ..3. ..56' },
  },
  tung: {
    vers: { tungspark: '9... ..7. .... ....', kant: '.... .... 7... ....', tamme: '.... .... .... ..46' },
    refreng: { tungspark: '9..6 ..7. ..7. ....', skarp: '.... .... 9... ....', hatt: '4... 4... 4... 4...' },
    ekstra: { tamme: '.... ..4. .... .345' },
  },
  swing: {
    vers: { spark: '7... .... 7... ....', kant: '.... 5... .... 5..3', rasle: '3... 3..2 3... 3..2' },
    refreng: { spark: '8... ...4 8... ....', skarp: '.... 5... .... 5...', rasle: '4..2 4..3 4..2 4..3' },
    ekstra: { konga: '.... ...4 .... 4..5' },
  },
  svev: {
    vers: { spark: '7... .... .... ....', kant: '.... .... 4... ....' },
    refreng: { spark: '8... .... ..5. ....', klapp: '.... .... 5... ....', rasle: '..2. ..3. ..2. ..3.' },
    ekstra: { konga: '.... ..3. .... .4.3' },
  },
  natt: {
    vers: { spark: '8... 7... 8... 7...', kant: '.... 5... .... 5...' },
    refreng: { spark: '9... 7... 9... 7...', skarp: '.... 7... .... 7...', hatt: '..4. ..4. ..4. ..4.' },
    ekstra: { tamme: '.... .... ..4. .4..' },
  },
  rolig: {
    vers: { spark: '5... .... .... ....', rasle: '.... 3... .... 3...' },
    refreng: { spark: '6... .... ..4. ....', kant: '.... 3... .... 3...', rasle: '..2. .... ..2. ....' },
  },
  nedtelling: { vers: { tamme: '8... .... 8... ....' } }, // ett slag i sekundet, sammen med pipene
};
// Overganger på de to siste slagene i en del.
const FILL_TEXT = [
  { skarp: '.... .... ..3. 4.56' }, { tamme: '.... .... 5.4. 6.67' }, { konga: '.... .... 4.45 .466' }, { klapp: '.... .... .... 5.5.' },
];

const mapValues = (o, fn) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fn(v)]));
export const GROOVES = mapValues(GROOVE_TEXT, (g) => mapValues(g, (lanes) => mapValues(lanes, strip)));
export const FILLS = FILL_TEXT.map((lanes) => mapValues(lanes, strip));

export function makeSong(seed, menu, biome = '') {
  const r = rng(seed * 7919 + 13);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const style = menu ? STYLES.meny : STYLES[biome] || STYLES.fjord;
  // To rytmer per lag, i den rekkefølgen frøet vil: verset får den første og refrenget den andre.
  const both = (list) => (r() < 0.5 ? list : [list[1], list[0]]).map(strip);
  const chorus = pick(style.choruses), verse = pick(style.verses);
  const chords = (t) => [...strip(t.chords)].map(Number);
  const melB = melody(chorus);
  return {
    root: pick(style.keys), // bassens grunntone
    bpm: style.bpm[0] + 2 * Math.floor(r() * ((style.bpm[1] - style.bpm[0]) / 2 + 1)),
    swing: style.swing || 0,
    scale: style.scale,
    seventh: !!style.seventh,
    calm: style.calm ?? 3,
    groove: style.groove,
    leads: style.leads,
    pad: style.pad,
    bass: { sound: style.bass.sound, rhythms: both(style.bass.rhythms) },
    comp: { sound: style.comp.sound, hold: style.comp.hold || 3, rhythms: both(style.comp.rhythms) },
    arp: { sound: style.arp.sound, rhythms: both(style.arp.rhythms) },
    chords: { A: chords(verse), B: chords(chorus) },
    melA: melody(verse), // verset
    melB, // refrenget med kroken
    melB2: decorate(melB, r), // refrenget pyntet litt
  };
}
