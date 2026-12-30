// Kort forklaring av triksene i kjøringen, vist på startskjermen og i lobbyen til fjernspillere.
const icon = (body) => `<svg viewBox="0 0 48 32" aria-hidden="true">${body}</svg>`;
const wheel = (x, y) => `<circle cx="${x}" cy="${y}" r="4.6" class="dark"/><circle cx="${x}" cy="${y}" r="1.7" class="hub"/>`;
// Liten monstertruck sett fra siden, brukt i flere av ikonene.
const truck = (attr = '') => `<g ${attr}><path class="body" d="M-12 -4h5l3 -6h9l2 6h5v6h-24z"/>${wheel(-7, 4)}${wheel(7, 4)}</g>`;

export const MOVES = [
  ['Drift', icon(`<path class="skid" d="M4 28C14 28 24 24 30 14M10 31C20 31 31 27 36 17"/>${truck('transform="translate(34 13) rotate(-24)"')}`),
    'Hold full sving med gass til måleren lyser <i class="y">gul</i>, <i class="o">oransje</i> eller <i class="b">blå</i>. Slipp for turbo.'],
  ['Hopp-drift', icon(`<path class="skid" d="M4 28C12 28 16 27 19 24"/><path class="line" d="M15 20q8 -16 18 -10"/>${truck('transform="translate(33 17) rotate(-16)"')}`),
    'Hopp i full sving, og hold svingen når du lander. Da lades driften mye raskere.'],
  ['Triks', icon(`<path class="line" d="M10 22A15 13 0 1 1 38 22"/><path class="fill" d="M33 20l10 -1 -6 9z"/>${truck('transform="translate(24 17) rotate(-150) scale(.8)"')}`),
    'Hopp igjen i lufta: rett fram gir salto, sving gir rulle. Land rent og få turbo.'],
  ['Knus vrak', icon(`<path class="car" d="M10 29v-5l6 -1 4 -3h9l5 3 5 1v5z"/><path class="glass" d="M20 23l2 -2h6l2 2z"/>${truck('transform="translate(24 12) rotate(6)"')}<path class="spark" d="M7 21l-5 -3M41 21l5 -3M8 26l-6 0M40 26l6 0"/>`),
    'Kjør rett over bilvrakene. Hvert vrak gir en mynt og litt turbo, og flere på rad gir mer stil.'],
  ['Rakettstart', icon(`${truck('transform="translate(31 18)"')}<path class="flame" d="M17 15l-13 3 13 4 -4 -3.5z"/><path class="line" d="M12 9h-8M14 27h-9"/>`),
    'Trykk inn gassen rett før <b>GO</b>, og hold den. Treffer du helt på slutten, er starten perfekt og farten større.'],
];

export function renderMoves(el) {
  el.innerHTML = MOVES.map(([name, svg, text]) => `<div class="move">${svg}<h3>${name}</h3><p>${text}</p></div>`).join('');
}
