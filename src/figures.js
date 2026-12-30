// Figurene barna velger mellom, tegnet som SVG: ett dyr hver, sett rett forfra, med hver sin form og farge så de kjennes igjen uten
// å lese. Alt ligger i en rute på 100×100. Id-ene er de samme som FIGURES i sim/campaign.js.
const INK = '#10131a';

// Speiler en tegning til høyre side, så ører, øyne og kinn blir like.
const both = (svg) => `${svg}<g transform="matrix(-1 0 0 1 100 0)">${svg}</g>`;
const line = (d, width = 3.4, color = INK) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const shape = (d, fill) => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="3.4" stroke-linejoin="round"/>`;
const eye = (x, y, r = 5) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${INK}"/><circle cx="${x + r * 0.35}" cy="${y - r * 0.4}" r="${r * 0.36}" fill="#fff"/>`;
const eyes = (x, y, r) => eye(x, y, r) + eye(100 - x, y, r);

// bg: fargen bak dyret. Den er ulik for alle seks, så ruta også er et kjennetegn.
const FIGURES = {
  rev: { bg: '#2f7d6d', svg: `
    ${both(`${shape('M20 48 L15 9 L45 27 Z', '#f07a1e')}<path d="M23 37 L21 19 L35 28 Z" fill="${INK}"/>`)}
    ${shape('M50 22 C70 22 84 36 88 54 C80 62 70 72 62 82 C57 89 43 89 38 82 C30 72 20 62 12 54 C16 36 30 22 50 22 Z', '#f07a1e')}
    ${both('<path d="M14 54 C24 50 38 54 44 68 C46 74 48 80 50 86 C45 86.5 41 84.5 39 81 C32 71 22 62 14 54 Z" fill="#fff6e6"/>')}
    ${eyes(34, 50, 5)}
    <ellipse cx="50" cy="79" rx="7.5" ry="6" fill="${INK}"/>` },

  ugle: { bg: '#4b3a9c', svg: `
    ${shape('M50 24 C64 24 74 20 84 10 C90 28 90 42 88 58 C86 80 70 92 50 92 C30 92 14 80 12 58 C10 42 10 28 16 10 C26 20 36 24 50 24 Z', '#8a5a34')}
    <path d="M50 92 C36 92 26 86 22 76 C32 68 68 68 78 76 C74 86 64 92 50 92 Z" fill="#e8c998"/>
    ${both(line('M36 80 q4 4.5 8 0', 3, '#8a5a34'))}
    ${both('<circle cx="31" cy="48" r="19" fill="#f6dcae"/><circle cx="31" cy="48" r="13" fill="#ffd400"/>')}
    ${both(`<circle cx="31" cy="48" r="19" fill="none" stroke="${INK}" stroke-width="3.4"/>`)}
    ${eyes(32, 48, 7.5)}
    ${shape('M42 55 L58 55 L50 71 Z', '#ff9430')}` },

  bjorn: { bg: '#d9a02c', svg: `
    ${both(`<circle cx="21" cy="27" r="14" fill="#6d3f22" stroke="${INK}" stroke-width="3.4"/><circle cx="22" cy="28" r="6.5" fill="#d59a68"/>`)}
    <ellipse cx="50" cy="54" rx="39" ry="36" fill="#6d3f22" stroke="${INK}" stroke-width="3.4"/>
    <ellipse cx="50" cy="68" rx="20" ry="16" fill="#e2b483"/>
    ${eyes(33, 47, 5)}
    <ellipse cx="50" cy="60" rx="8.5" ry="6" fill="${INK}"/>
    ${line('M50 66 V72 M41 73 q4.5 5.5 9 0 q4.5 5.5 9 0')}` },

  gaupe: { bg: '#b8433a', svg: `
    ${both(`${line('M20 20 L13 2', 6)}${shape('M17 50 L18 15 L44 29 Z', '#cdb79a')}<path d="M23 38 L23 25 L35 31 Z" fill="${INK}"/>`)}
    ${both(shape('M20 50 L4 62 L15 66 L9 80 L23 78 L26 91 L44 80 Z', '#f4ead8'))}
    <ellipse cx="50" cy="55" rx="34" ry="31" fill="#cdb79a" stroke="${INK}" stroke-width="3.4"/>
    <path d="M50 46 C58 58 70 58 72 66 C68 80 60 85 50 85 C40 85 32 80 28 66 C30 58 42 58 50 46 Z" fill="#fff8ea"/>
    ${line('M50 27 V37', 4.5)}${both(line('M40 28 L42 37 M31 33 L34 40 M22 60 h5', 4.5))}
    ${both(`<ellipse cx="34" cy="51" rx="8" ry="6.5" fill="#b9e24a" stroke="${INK}" stroke-width="3"/><ellipse cx="35" cy="51" rx="2.6" ry="5.5" fill="${INK}"/>`)}
    <path d="M42 64 H58 L50 72 Z" fill="#e0687a" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
    ${line('M42 77 q4 4 8 -1 q4 5 8 1', 3)}` },

  elg: { bg: '#3f7fc4', svg: `
    ${both(shape('M39 30 C32 33 25 32 20 28 C9 27 3 18 4 5 L12 13 L16 2 L22 13 L29 3 L31 16 C35 20 39 22 43 24 Z', '#f0cf93'))}
    ${both(shape('M34 36 C24 32 14 36 10 44 C18 50 28 48 35 43 Z', '#8a5733'))}
    ${shape('M50 24 C64 24 69 34 68 46 C67 58 74 66 74 77 C74 90 63 95 50 95 C37 95 26 90 26 77 C26 66 33 58 32 46 C31 34 36 24 50 24 Z', '#8a5733')}
    <path d="M50 64 C62 64 71.5 68 72 77 C72 88 62 93 50 93 C38 93 28 88 28 77 C28.5 68 38 64 50 64 Z" fill="#c79a6b"/>
    ${eyes(41, 45, 4.6)}
    ${both(`<ellipse cx="40" cy="74" rx="3.6" ry="4.6" fill="${INK}"/>`)}
    ${line('M39 85 q11 6 22 0')}` },

  sel: { bg: '#1f9fb4', svg: `
    ${shape('M50 12 C74 12 90 32 90 58 C90 80 74 92 50 92 C26 92 10 80 10 58 C10 32 26 12 50 12 Z', '#aebccb')}
    ${both('<circle cx="30" cy="27" r="3.5" fill="#7f90a3"/><circle cx="41" cy="21" r="2.6" fill="#7f90a3"/><circle cx="22" cy="37" r="2.6" fill="#7f90a3"/>')}
    ${eyes(29, 49, 9.5)}
    ${both(`<ellipse cx="40" cy="70" rx="13" ry="11" fill="#f4f8fc" stroke="${INK}" stroke-width="3"/>`)}
    ${both(line('M33 69 L7 65 M33 74 L9 78', 2.6))}
    <path d="M41 57 H59 C59 64 54 67 50 67 C46 67 41 64 41 57 Z" fill="${INK}"/>` },
};

// En hjelm for den som ikke har egen figur (gjesten), og for figurer fra en nyere utgave.
const HELMET = { bg: '#4a5575', svg: `
  ${shape('M50 14 C76 14 90 32 90 56 V74 C90 80 86 84 80 84 H20 C14 84 10 80 10 74 V56 C10 32 24 14 50 14 Z', '#e9edf6')}
  <path d="M42 15 H58 V38 H42 Z" fill="#ffd400"/>
  ${shape('M18 42 H82 V58 C82 64 78 67 73 67 H27 C22 67 18 64 18 58 Z', '#26304d')}
  ${line('M27 50 H46', 4.5, '#8fb4ff')}` };

// Plassen i rekka. Dyrene står på samme sted enten de er i bruk eller ikke, så et barn finner sin der den var sist.
export const figureOrder = (id) => (Object.keys(FIGURES).indexOf(id) + 1 || 99);

export function figureSvg(id) {
  const { bg, svg } = Object.hasOwn(FIGURES, id) ? FIGURES[id] : HELMET;
  return `<svg class="face" viewBox="-6 -6 112 112" style="background:${bg}" aria-hidden="true">${svg.replace(/\s*\n\s*/g, '')}</svg>`;
}
