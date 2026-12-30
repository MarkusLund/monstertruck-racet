// Det verten og spillerne i en nettlobby har felles i oppsettskjermen: tastene, og teksten om hva en spiller styrer med.
export const padMenus = (input) => input.pads.map((_, k) => input.menuPad(k));

// Tastene og knappene som er like for verten og spillerne i en nettlobby. Gir false når hjelpesiden er åpen og eier tastene.
export function menuKeys(ctx, pads) {
  const { input, menu } = ctx;
  const help = input.pressed.has('KeyH') || pads.some((p) => p.help);
  if (menu.helpOpen) {
    if (help || input.menuBack() || input.confirmPressed()) menu.toggleHelp(false);
    return false;
  }
  if (help) { menu.toggleHelp(true); return false; }
  menu.nav(input.menuNav());
  if (menu.view && (input.pressed.has('KeyR') || pads.some((p) => p.deal))) menu.deal();
  return true;
}

// Tastene som blar i truckene for et tasteoppsett: 1 = neste, -1 = forrige.
export const turnKeys = (input, { truck: [prev, next] }) => (input.pressed.has(next) ? 1 : 0) - (input.pressed.has(prev) ? 1 : 0);

// Hva en spiller styrer med: kontrolleren, tastene eller begge.
export const keysText = ({ steer, leap }, pad, keyboard) => (!keyboard ? pad || 'Styrer på skjermen' : pad ? `${pad} eller ${steer.replace('Pil', 'pil')}` : `${steer} + ${leap}`);
