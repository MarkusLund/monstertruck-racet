// Utseendet en spiller kan velge til trucken: farge, mønster på lakken og turboflammer. Bare visning: alt kjører likt.
// Filen er ren (ingen three.js eller DOM). Mønstrene tegnes i render/truckskins.js.

// body, dark og accent er fargene på trucken. ui er den samme fargen i HUD og menyer, lys nok til å leses på mørk bunn.
// De fem første er plassfargene (plass 1 er rød, plass 2 er blå, …) og er gratis. ui er da --c0 til --c4 i style.css.
export const COLORS = [
  { id: 'rod', name: 'Rød', body: 0xe8412c, dark: 0xa82513, accent: 0xffc21a, ui: '#ff6a50' },
  { id: 'bla', name: 'Blå', body: 0x2f7fe8, dark: 0x1a4fa8, accent: 0xffe23a, ui: '#5aa2ff' },
  { id: 'gronn', name: 'Grønn', body: 0x2fb84a, dark: 0x1b7a2e, accent: 0xd8ff3a, ui: '#4fd36a' },
  { id: 'gul', name: 'Gul', body: 0xf2b21a, dark: 0xb07a00, accent: 0xe8412c, ui: '#ffc83a' },
  { id: 'lilla', name: 'Lilla', body: 0xa35ae0, dark: 0x6a2fa8, accent: 0x2be0e8, ui: '#b678ff' },
  { id: 'rosa', name: 'Rosa', body: 0xff62b0, dark: 0xb52a78, accent: 0xfff07a, ui: '#ff7fc4' },
  { id: 'turkis', name: 'Turkis', body: 0x18c4bc, dark: 0x0c7a78, accent: 0xff8a4a, ui: '#35e0d6' },
  { id: 'hvit', name: 'Hvit', body: 0xe9edf2, dark: 0x566272, accent: 0xe8304a, ui: '#f1f4f9' },
  { id: 'svart', name: 'Svart', body: 0x2a2d35, dark: 0x101217, accent: 0xff5a2a, ui: '#98a1b0' },
  { id: 'lime', name: 'Lime', body: 0xa4e01e, dark: 0x5c860c, accent: 0xff4fa8, ui: '#bdf23c' },
  { id: 'oransje', name: 'Oransje', body: 0xff7a14, dark: 0xb04a00, accent: 0x2be0e8, ui: '#ff9440' },
  { id: 'marine', name: 'Marine', body: 0x20358c, dark: 0x111d52, accent: 0xff9a2a, ui: '#5578ff' },
  { id: 'gull', name: 'Gull', body: 0xd9a42a, dark: 0x85600f, accent: 0xfff2c4, ui: '#e8c65a' },
];

// En av fargetallene over som rød, grønn og blå (0..1).
export const rgb = (n) => [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];

export const SKINS = [
  { id: 'bolger', name: 'Bølger' },
  { id: 'sjakkruter', name: 'Sjakkruter' },
  { id: 'lyn', name: 'Lyn' },
  { id: 'tiger', name: 'Tiger' },
  { id: 'prikker', name: 'Prikker' },
  { id: 'kamuflasje', name: 'Kamuflasje' },
  { id: 'hjerter', name: 'Hjerter' },
  { id: 'lovfall', name: 'Løvfall' },
  { id: 'palmer', name: 'Palmer' },
  { id: 'sanddyner', name: 'Sanddyner' },
  { id: 'snokrystaller', name: 'Snøkrystaller' },
  { id: 'neon', name: 'Neon' },
  { id: 'lavasprekker', name: 'Lavasprekker' },
  { id: 'stjernehimmel', name: 'Stjernehimmel' },
];

// colors: innerst ved eksosen, midt i flammen og ytterst på tungene.
export const FLAMES = [
  { id: 'bla', name: 'Blå', colors: [0xe6fbff, 0x35b4ff, 0x1440ff] },
  { id: 'gronn', name: 'Grønn', colors: [0xf2ffd6, 0x5cff3c, 0x06a83c] },
  { id: 'rosa', name: 'Rosa', colors: [0xffeef8, 0xff62bc, 0xff1488] },
  { id: 'lilla', name: 'Lilla', colors: [0xf4e8ff, 0xb060ff, 0x6a14ff] },
  { id: 'regnbue', name: 'Regnbue', colors: [0xff3030, 0x30ff50, 0x4060ff] },
];

// Farger som er for like til at to kan ha dem samtidig.
const ALIKE = [['rod', 'oransje'], ['gul', 'oransje'], ['gul', 'gull'], ['oransje', 'gull'], ['bla', 'marine']];
const alike = (a, b) => a === b || ALIKE.some((p) => p.includes(a) && p.includes(b));

const known = (list, id) => (list.some((x) => x.id === id) ? id : null);

// Utseende fra lagringen eller nettet: ukjente og manglende verdier blir null («Vanlig»).
export const cleanLook = (v) => ({ color: known(COLORS, v?.color), skin: known(SKINS, v?.skin), flame: known(FLAMES, v?.flame) });

// Fargen trucken på plass slot skal ha: ønsket fra utseendet, ellers plassens egen.
export const colorOf = (look, slot) => COLORS.find((c) => c.id === look?.color) ?? COLORS[slot] ?? COLORS[0];

// Ønskene (utseende eller null) i plassrekkefølge gir ett utseende per plass, der ingen farger er like eller ligner.
// Den som står først, får ønsket sitt. Er det tatt, prøves plassens farge, og så den neste ledige.
export function assignLooks(wants) {
  const taken = [];
  return wants.map((want, slot) => {
    const look = cleanLook(want);
    look.color = [look.color, COLORS[slot]?.id, ...COLORS.map((c) => c.id)].find((id) => id && !taken.some((t) => alike(t, id))) ?? COLORS[slot % COLORS.length].id;
    taken.push(look.color);
    return look;
  });
}
