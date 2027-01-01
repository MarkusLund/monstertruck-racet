// Fremgangen i kampanjen, lagret i localStorage: én figur per barn. Alt som er vunnet går bare oppover (stjerner, forsøk, poeng,
// kjøpte ting), så to lagringer slås sammen figur for figur med den største verdien. Poeng legges til: kall refresh() først, så
// ingenting går tapt om spillet er åpent i to faner. All tilgang er pakket inn i try/catch, så kampanjen kan spilles også når
// lagring er blokkert.
import { FIGURES, TRACKS, cleanLevel, cleanRecord } from './sim/campaign.js';

const KEY = 'monstertruck.kampanje.v1';
const BACKUP = `${KEY}.forrige`; // forrige utgave, i tilfelle den nye ikke kan leses
const VERSION = 1;

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isFigure = (id) => FIGURES.some((f) => f.id === id);
const points = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const larger = (a = 0, b = 0) => Math.max(a, b);
const texts = (v) => (Array.isArray(v) ? v : []).filter((x) => typeof x === 'string');

// Ikke Math.random: det ville flyttet strømmen banene trekkes fra.
const newId = () => crypto.getRandomValues(new Uint32Array(1))[0].toString(36);

// figure: null er en figur uten tegning. Den er fra før figurvalget kom, eller ny og ikke valgt ennå.
const newProfile = () => ({
  id: newId(), figure: null, lvl: 0, help: 0, earned: 0, tracks: TRACKS, events: {}, owned: [], seen: [],
  look: { truck: null, color: null, skin: null, flame: null },
});

// En lagret figur med ødelagte og manglende felt rettet opp. Felt vi ikke kjenner, blir stående.
function cleanProfile(p) {
  const base = newProfile(), same = p.tracks === TRACKS; // tider og avstander fra eldre baner kan ikke slås, og tas bort. Stjernene blir
  return {
    ...base, ...p,
    figure: isFigure(p.figure) ? p.figure : null,
    tracks: TRACKS, lvl: cleanLevel(p.lvl), help: cleanLevel(p.help), earned: points(p.earned), // hjelpen går også fra 0 til 2
    events: Object.fromEntries(Object.entries(isObject(p.events) ? p.events : {}).map(([id, r]) => [id, cleanRecord(same ? r : { ...r, best: null, top: null })])),
    owned: texts(p.owned), seen: texts(p.seen), // seen: premiene som er vist (unseenPrizes i sim/campaign.js)
    look: { ...base.look, ...(isObject(p.look) && p.look) },
  };
}

// Teksten fra lagringen: { active, profiles }, { newer: true } når den er fra en nyere utgave, eller null når den ikke kan leses.
function parse(text) {
  let data = null;
  try { data = JSON.parse(text); } catch { return null; }
  if (!isObject(data) || !Number.isInteger(data.v)) return null;
  if (data.v > VERSION) return { newer: true };
  const profiles = (Array.isArray(data.profiles) ? data.profiles : []).filter((p) => isObject(p) && typeof p.id === 'string').map(cleanProfile);
  return profiles.length ? { ...data, profiles } : null;
}

function mergeRecords(a, b) {
  const best = Math.min(a.best ?? Infinity, b.best ?? Infinity), top = Math.max(a.top ?? -1, b.top ?? -1);
  return {
    ...a, ...b, stars: larger(a.stars, b.stars), tries: larger(a.tries, b.tries),
    ...(best < Infinity && { best }), ...(top >= 0 && { top }), ...((a.crown || b.crown) && { crown: true }),
  };
}

// To utgaver av den samme figuren. Valgene (nivå, hjelp, utseende) er fra `mine`, og alt som er vunnet, er det beste fra begge.
function mergeProfiles(theirs, mine) {
  const events = { ...theirs.events };
  for (const [id, r] of Object.entries(mine.events)) events[id] = events[id] ? mergeRecords(events[id], r) : r;
  return {
    ...theirs, ...mine, events,
    figure: mine.figure ?? theirs.figure, // en eldre kopi tar aldri bort tegningen
    earned: larger(theirs.earned, mine.earned),
    owned: [...new Set([...theirs.owned, ...mine.owned])], seen: [...new Set([...theirs.seen, ...mine.seen])],
  };
}

// Alle figurene fra to lister, i rekkefølgen de står i. Valgene er fra theirs, unntatt for figuren `active`.
function mergeLists(theirs, ours, active) {
  const all = [...ours.filter((p) => p.id !== active), ...theirs, ...ours.filter((p) => p.id === active)];
  const ids = new Set([...theirs, ...ours].map((p) => p.id));
  return [...ids].map((id) => all.filter((p) => p.id === id).reduce(mergeProfiles));
}

const activeOf = (data) => data.profiles.find((p) => p.id === data.active) ?? data.profiles[0];

function browserStorage() {
  try { return globalThis.localStorage; } catch { return null; } // blokkert (null gir feil ved bruk, og den fanges)
}

// backup: teksten i en kopi utenfor localStorage (appen har en), eller null. onSave(text): får hele lagringen hver gang noe
// lagres, også når localStorage er full eller blokkert, og ved oppstart når den og kopien er ulike.
export function createProgress(storage = browserStorage(), { backup = null, onSave = null } = {}) {
  const copy = parse(backup);
  let newer = false;
  let saved = canWrite();
  let isNew = false; // den aktive figuren ble laget her og er ikke lagret ennå
  let profiles, active;
  load();

  function canWrite() {
    try {
      storage.setItem(`${KEY}.test`, '1');
      storage.removeItem(`${KEY}.test`);
      return true;
    } catch { return false; }
  }

  // Det som ligger lagret nå, eller fra reservekopien når det ikke kan leses. text: råteksten, bare når den selv kunne leses.
  function read() {
    let data = null;
    try {
      const text = storage.getItem(KEY), found = parse(text);
      data = found ? { ...found, text } : parse(storage.getItem(BACKUP));
    } catch { /* blokkert */ }
    newer = !!(copy?.newer || data?.newer);
    return data;
  }

  function load() {
    const stored = read(), found = [stored, copy].filter((d) => d?.profiles);
    isNew = newer || !found.length;
    profiles = isNew ? [newProfile()] : mergeLists(stored?.profiles ?? [], copy?.profiles ?? [], null);
    active = isNew ? profiles[0].id : activeOf(found[0]).id;
    if (!isNew && onSave && stored?.text !== backup) write({ ...copy, ...stored });
  }

  const current = () => profiles.find((p) => p.id === active);
  const put = (p) => { profiles = profiles.map((q) => (q.id === p.id ? p : q)); };

  // Henter inn det en annen fane har lagret siden sist, og gir det som lå der. Valgene til den aktive figuren er våre, for det er
  // vi som skal til å lagre, unntatt når vi bare leser (latest): da er de i lagringen de nyeste.
  function sync(latest = false) {
    const data = read();
    if (!data?.profiles) return data;
    if (isNew) { // en annen fane har lagret den første figuren etter at vi laget vår, og da er det den samme
      const { id } = activeOf(data);
      profiles = profiles.map((p) => (p.id === active ? { ...p, id } : p));
      active = id;
      isNew = false;
    }
    profiles = mergeLists(data.profiles, profiles, latest ? null : active);
    return data;
  }

  // data: det som ligger lagret, fra sync. En nyere utgave av spillet kan ha lagret i en annen fane, og da røres ingenting.
  function write(data) {
    if (newer) return;
    const { text, ...rest } = data ?? {};
    const next = JSON.stringify({ ...rest, v: VERSION, active, profiles });
    try {
      if (text && text !== next) storage.setItem(BACKUP, text); // aldri en ødelagt lagring over en god kopi
      storage.setItem(KEY, next);
      saved = true;
      isNew = false;
    } catch { saved = false; }
    try { onSave?.(next); } catch { /* kopien er bare en reserve */ }
  }

  return {
    get profile() { return current(); }, // figuren som spiller nå. Byttes ut av save
    get profiles() { return profiles; }, // alle figurene, også den aktive før den er lagret
    get saved() { return saved; }, // false: lagringen virker ikke, og fremgangen varer bare til siden lukkes
    get newer() { return newer; }, // true: lagringen er fra en nyere utgave av spillet og røres ikke
    refresh() { sync(saved); },
    save(next) {
      const mine = cleanProfile(next);
      if (profiles.some((p) => p.id === mine.id)) put(mine);
      else profiles = [...profiles, mine];
      active = mine.id;
      write(sync());
    },
    // Bytter til en annen figur.
    select(id) {
      const data = sync();
      if (!profiles.some((p) => p.id === id)) return;
      active = id;
      write(data);
    },
    // Lager figuren og bytter til den. En figur uten tegning får den i stedet, så fremgangen fra før figurvalget følger med.
    create(figure) {
      if (!isFigure(figure)) return;
      const data = sync();
      const taken = profiles.find((p) => p.figure === figure); // laget i en annen fane
      const blank = current().figure ? profiles.find((p) => !p.figure) : current();
      const p = taken ?? { ...(blank ?? newProfile()), figure };
      if (blank || taken) put(p);
      else profiles = [...profiles, p];
      active = p.id;
      isNew = false;
      write(data);
    },
    // Endrer en figur som ikke er den aktive (medspilleren). fn får den slik den er lagret nå.
    update(id, fn) {
      const data = sync(), old = profiles.find((p) => p.id === id);
      if (!old) return;
      put(cleanProfile(fn(old)));
      write(data);
    },
  };
}
