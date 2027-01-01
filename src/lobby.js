// Det verten og spillerne i en nettlobby har felles i oppsettskjermen: tastene, og teksten om hva en spiller styrer med.
export const padMenus = (input) => input.pads.map((_, k) => input.menuPad(k));

// Panelet som ligger oppå spillet og har inndataene nå, det øverste først: innstillingene, hjelpen, «Spill sammen» i appen,
// kampanjeskjermene eller hovedmenyen.
export const openPanel = (ctx) => [ctx.soundPanel, ctx.help, ctx.platform.overlay, ctx.campaign, ctx.home].find((p) => p?.open);
// Mens det kjøres hører kontrollerne til truckene, også om et panel er åpent: ellers ville den som svinger endret lydnivået.
export const racing = (game) => game.state === 'countdown' || game.state === 'racing';

// Snarveiene som er like for verten og spillerne i en nettlobby. Gir false når noe annet tok over: hjelpen eller kampanjen.
export function menuKeys(ctx, pads) {
  const { input, menu } = ctx;
  if (input.pressed.has('KeyH') || pads.some((p) => p.help)) { ctx.help.toggle(true); return false; }
  if (menu.act.campaign && input.pressed.has('KeyC')) { menu.act.campaign(); return false; }
  if (menu.view && (input.pressed.has('KeyR') || pads.some((p) => p.deal))) menu.deal();
  return true;
}

// Etter målgang er ✕ hoppknappen litt til: så mange sekunder går det før den trykker på «Kjør igjen».
export const CROSS_AFTER = 2.5;

// Markøren, etter at de andre tastene i samme steg har virket: Enter kan starte løpet. En kontroller blar for sin egen spiller.
// each: alle velger truck samtidig, så menyen får det hver av dem trykker (Apple TV).
export function moveMenu(ctx) {
  const { input, menu, game } = ctx;
  if (menu.each) {
    for (const { pad, confirm, back, ...dir } of input.menuEach()) {
      if (game.state !== 'menu' || openPanel(ctx)) return; // en av de andre startet løpet eller gikk til hovedmenyen
      menu.nav({ ...dir, key: pad < 0 ? null : `l${pad}` }, confirm, back);
    }
    return;
  }
  const { pad, ...dir } = input.menuNav();
  menu.nav({ ...dir, key: pad < 0 ? null : `l${pad}` }, input.confirmPressed(), input.menuBack());
}

// Teksten på START, med knappene som trykker på den.
export const startText = ({ platform, input }, text) => text + (platform.keyboard ? ' <kbd>Enter</kbd>' : '') + (input.pads.some(Boolean) ? ' <kbd>✕</kbd>' : '');

// Tastene som blar i truckene for et tasteoppsett: 1 = neste, -1 = forrige.
export const turnKeys = (input, { truck: [prev, next] }) => (input.pressed.has(next) ? 1 : 0) - (input.pressed.has(prev) ? 1 : 0);

// Hva en spiller styrer med: kontrolleren, tastene eller begge.
export const keysText = ({ steer, leap }, pad, keyboard) => (!keyboard ? pad || 'Styrer på skjermen' : pad ? `${pad} eller ${steer.replace('Pil', 'pil')}` : `${steer} + ${leap}`);
