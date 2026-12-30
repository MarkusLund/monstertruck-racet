// Fremgangen i kampanjen, lagret i localStorage. Alt i den går bare oppover (stjerner, forsøk, poeng), så to lagringer slås sammen
// med den største verdien. Poeng legges til: kall refresh() først, så ingenting går tapt om spillet er åpent i to faner. All tilgang er pakket inn i try/catch, så kampanjen
// kan spilles også når lagring er blokkert.
import { cleanLevel, cleanRecord } from './sim/campaign.js';

const KEY = 'monstertruck.kampanje.v1';
const BACKUP = `${KEY}.forrige`; // forrige utgave, i tilfelle den nye ikke kan leses
const VERSION = 1;

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const points = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const larger = (a = 0, b = 0) => Math.max(a, b);

// Ikke Math.random: det ville flyttet strømmen banene trekkes fra.
const newId = () => crypto.getRandomValues(new Uint32Array(1))[0].toString(36);

const newProfile = () => ({
  id: newId(), figure: null, lvl: 0, help: 0, earned: 0, spent: 0, events: {}, owned: [],
  look: { truck: null, color: null, skin: null, flame: null },
});

// En lagret figur med ødelagte og manglende felt rettet opp. Felt vi ikke kjenner, blir stående.
function cleanProfile(p) {
  const base = newProfile();
  return {
    ...base, ...p,
    lvl: cleanLevel(p.lvl), earned: points(p.earned), spent: points(p.spent),
    events: Object.fromEntries(Object.entries(isObject(p.events) ? p.events : {}).map(([id, r]) => [id, cleanRecord(r)])),
    owned: Array.isArray(p.owned) ? p.owned : [],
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
  const best = Math.min(a.best ?? Infinity, b.best ?? Infinity);
  return {
    ...a, ...b, stars: larger(a.stars, b.stars), tries: larger(a.tries, b.tries),
    ...(best < Infinity && { best }), ...((a.crown || b.crown) && { crown: true }),
  };
}

// Valgene (nivå, truck) er fra `mine`, og alt som er vunnet, er det beste fra begge.
function mergeProfiles(theirs, mine) {
  const events = { ...theirs.events };
  for (const [id, r] of Object.entries(mine.events)) events[id] = events[id] ? mergeRecords(events[id], r) : r;
  return {
    ...theirs, ...mine, id: theirs.id, events,
    earned: larger(theirs.earned, mine.earned), spent: larger(theirs.spent, mine.spent),
    owned: [...new Set([...theirs.owned, ...mine.owned])],
  };
}

const activeOf = (data) => data.profiles.find((p) => p.id === data.active) ?? data.profiles[0];

function browserStorage() {
  try { return globalThis.localStorage; } catch { return null; } // blokkert (null gir feil ved bruk, og den fanges)
}

export function createProgress(storage = browserStorage()) {
  let newer = false;
  let saved = canWrite();
  let isNew = false; // figuren ble laget her og er ikke lagret ennå
  let profile = load();

  function canWrite() {
    try {
      storage.setItem(`${KEY}.test`, '1');
      storage.removeItem(`${KEY}.test`);
      return true;
    } catch { return false; }
  }

  // Det som ligger lagret nå, eller fra reservekopien når det ikke kan leses. text: råteksten, bare når den selv kunne leses.
  function read() {
    try {
      const text = storage.getItem(KEY), data = parse(text);
      return data ? { ...data, text } : parse(storage.getItem(BACKUP));
    } catch { return null; }
  }

  function load() {
    const data = read();
    newer = !!data?.newer;
    isNew = !data?.profiles;
    return isNew ? newProfile() : activeOf(data);
  }

  // Den lagrede utgaven av `mine`. En annen fane kan ha lagret den første figuren etter at vi laget vår, og da er det den samme.
  const storedAs = (mine, data) => data?.profiles?.find((p) => p.id === mine.id) ?? (isNew && data?.profiles ? activeOf(data) : null);

  return {
    get profile() { return profile; }, // figuren som spiller nå. Byttes ut av save
    get saved() { return saved; }, // false: lagringen virker ikke, og fremgangen varer bare til siden lukkes
    get newer() { return newer; }, // true: lagringen er fra en nyere utgave av spillet og røres ikke
    // Henter inn det en annen fane har lagret siden sist.
    refresh() {
      const data = read(), theirs = storedAs(profile, data);
      newer = !!data?.newer;
      if (theirs) { profile = mergeProfiles(theirs, profile); isNew = false; }
    },
    save(next) {
      const mine = cleanProfile(next), data = read();
      profile = mine;
      newer = !!data?.newer; // en nyere utgave kan ha lagret i en annen fane
      if (newer) return;
      const others = data?.profiles ?? [];
      const theirs = storedAs(mine, data);
      if (theirs) profile = mergeProfiles(theirs, mine);
      const { text, ...rest } = data ?? {};
      const profiles = theirs ? others.map((p) => (p === theirs ? profile : p)) : [...others, profile];
      try {
        if (text) storage.setItem(BACKUP, text); // aldri en ødelagt lagring over en god kopi
        storage.setItem(KEY, JSON.stringify({ ...rest, v: VERSION, active: profile.id, profiles }));
        saved = true;
        isNew = false;
      } catch { saved = false; }
    },
  };
}
