// Verdenskartet i kampanjen: ett bilde per biom og veien mellom dem, tegnet som SVG. Hvert bilde er laget så et barn som ikke leser,
// kjenner verdenen igjen, og det samme bildet følger den på kartet, i kapitlet og på knappen «Neste verden».
const INK = '#10131a';

const shape = (d, fill, width = 3) => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="${width}" stroke-linejoin="round"/>`;
const flat = (d, fill) => `<path d="${d}" fill="${fill}"/>`;
const line = (d, color, width = 3) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const ball = (x, y, r, fill, width = 3) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${INK}" stroke-width="${width}"/>`;
const at = (x, y, k, svg) => `<g transform="translate(${x} ${y}) scale(${k})">${svg}</g>`;
// Øya bildet står på: kanten under og bakken oppå.
const land = (top, side) => shape('M6 104 C6 92 46 86 100 86 S194 92 194 104 C190 119 152 128 100 128 S10 119 6 104 Z', side) + flat('M8 103 C10 93 48 88 100 88 S190 93 192 103 C188 113 150 118 100 118 S12 113 8 103 Z', top);

const spruce = (snow) => shape('M0 -62 L15 -36 L9 -37 L21 -16 L13 -17 L25 4 H-25 L-13 -17 L-21 -16 L-9 -37 L-15 -36 Z', '#2f7d57') + flat(snow, '#fff') + shape('M-4 4 H4 V12 H-4 Z', '#6b4226', 2.4);
const cactus = shape('M-7 0 V-54 a7 7 0 0 1 14 0 V-28 H13 V-40 a6 6 0 0 1 12 0 V-24 q0 9 -9 9 H7 V0 Z M-7 -20 H-14 q-9 0 -9 -9 V-34 a6 6 0 0 1 12 0 V-32 H-7', '#3aa655') + line('M0 -50 V-6 M-17 -31 v-2 M19 -26 v-12', '#8fe08a', 2.4);
const tree = (crown, light) => shape('M-5 0 L-4 -26 H4 L5 0 Z', '#6b4226') + shape('M0 -76 C16 -78 24 -66 21 -58 C33 -54 32 -36 20 -33 C14 -22 -12 -22 -18 -32 C-32 -35 -33 -54 -21 -58 C-24 -68 -14 -78 0 -76 Z', crown) + line('M-13 -56 q6 -10 15 -9 M-18 -43 q4 -6 9 -6', light, 4);
const fall = (x, y, r, fill) => `<path transform="translate(${x} ${y}) rotate(${r})" d="M0 -7 C6 -3 6 3 0 7 C-6 3 -6 -3 0 -7 Z" fill="${fill}" stroke="${INK}" stroke-width="1.8"/>`;
const windows = (x, y, cols, rows, colors) => Array.from({ length: cols * rows }, (_, i) => (i * 7 % 5 === 3 ? '' : `<rect x="${x + (i % cols) * 9}" y="${y + Math.floor(i / cols) * 11}" width="5" height="6" fill="${colors[i % colors.length]}"/>`)).join('');
const tower = (x, y, w, fill, cols, rows, colors) => shape(`M${x} 104 V${y} H${x + w} V104 Z`, fill) + windows(x + 5, y + 7, cols, rows, colors);
const twinkle = (x, y, r) => flat(`M${x} ${y - r} L${x + r * 0.28} ${y - r * 0.28} L${x + r} ${y} L${x + r * 0.28} ${y + r * 0.28} L${x} ${y + r} L${x - r * 0.28} ${y + r * 0.28} L${x - r} ${y} L${x - r * 0.28} ${y - r * 0.28} Z`, '#fff');

const SCENES = {
  fjord: `${land('#3fa0dc', '#2b6fa8')}
    ${shape('M6 102 L44 22 L58 44 L66 34 L98 98 C70 108 26 110 6 102 Z', '#4f7d5c')}${flat('M44 22 L58 44 L54 52 L47 44 L40 54 L33 45 Z M66 34 L77 56 L69 51 L62 57 L61 40 Z', '#fff')}
    ${line('M52 56 C50 68 57 74 54 86 V99', '#dff4ff', 5)}
    ${shape('M112 98 L146 14 L164 46 L194 102 C176 110 132 108 112 98 Z', '#3f6b52')}${flat('M146 14 L164 46 L157 53 L149 42 L140 53 L131 51 Z', '#fff')}
    ${shape('M152 100 V86 L163 76 L174 86 V100 Z', '#d8372a')}${shape('M148 88 L163 74 L178 88', 'none', 4)}${flat('M160 90 h7 v10 h-7 Z', '#ffe9b0')}
    ${shape('M82 104 H128 C124 116 116 118 104 118 C94 118 86 116 82 104 Z', '#8a5230')}${line('M105 104 V60', '#5a3520', 4)}${shape('M86 66 C98 62 112 62 124 66 C128 78 126 88 122 96 C110 92 98 92 88 96 C92 86 90 76 86 66 Z', '#fff')}${flat('M96 64.5 C100 63.5 104 63.5 108 63.5 C110 76 110 86 108 93 C104 92.5 101 92.5 98 93 C101 84 99 74 96 64.5 Z M118 65 L124 66 C128 78 126 88 122 96 L117 94 C120 84 120 74 118 65 Z', '#e23d2e')}`,

  host: `${land('#c8782a', '#8a4a1c')}
    ${at(38, 102, 1.02, tree('#d8431f', '#ff8a5a'))}${at(162, 102, 1.08, tree('#f2a81a', '#ffe07a'))}${at(100, 98, 1.22, tree('#ef7a18', '#ffb45a'))}
    ${shape('M66 112 C67 104 65 98 66 94 H80 C81 98 79 104 80 112 C76 115 70 115 66 112 Z', '#fff4e0')}${shape('M50 96 C50 80 61 73 73 73 S96 80 96 96 C84 100 62 100 50 96 Z', '#e02f22')}${ball(63, 87, 4, '#fff', 0)}${ball(78, 82, 4.6, '#fff', 0)}${ball(87, 92, 3.2, '#fff', 0)}
    ${shape('M112 104 C112 95 119 92 128 92 S145 95 145 104 S138 115 128 115 S112 113 112 104 Z', '#ff8a14')}${line('M121 93.5 q-4 10 0 20 M136 93.5 q4 10 0 20', '#c85a08', 2.4)}${line('M128 92 q0 -6 5 -7', '#3a7a2e', 4)}
    ${fall(16, 44, 30, '#ffb52a')}${fall(68, 20, -40, '#e8541f')}${fall(134, 22, 60, '#ffb52a')}${fall(188, 58, -20, '#e8541f')}`,

  strand: `${shape('M4 105 C4 92 46 85 100 85 S196 92 196 105 C192 121 152 129 100 129 S8 121 4 105 Z', '#22b4c8')}${line('M14 112 q8 -6 16 0 t16 0 M150 118 q8 -6 16 0 t16 0', '#c9f6fb', 3)}${flat('M22 101 C28 90 60 86 104 87 S178 92 180 102 C176 112 142 117 98 116 S24 111 22 101 Z', '#f7dd9a')}
    ${ball(150, 34, 20, '#ffd42a')}
    ${shape('M58 102 C62 76 70 56 86 38 L94 43 C80 60 74 80 74 102 Z', '#a8703a')}${line('M65 86 l10 2 M69 72 l9 4 M76 58 l8 5', '#7a4a20', 2.6)}
    ${shape('M89 38 C74 26 58 28 46 42 C58 38 66 40 72 44 C58 46 50 56 50 68 C60 56 76 50 89 42 C92 52 94 60 90 72 C102 64 104 52 98 42 C112 44 122 50 128 60 C130 46 120 36 108 34 C114 28 124 26 134 28 C122 14 102 18 92 34 C92 24 84 14 72 12 C80 20 84 28 89 38 Z', '#2fa84f')}${ball(86, 46, 5, '#7a4a20', 2.4)}${ball(95, 48, 5, '#7a4a20', 2.4)}
    ${line('M146 60 L134 106', '#fff', 5)}${shape('M110 76 C114 54 138 44 154 52 C172 58 178 76 170 92 C152 80 130 74 110 76 Z', '#fff')}${flat('M124 58 C132 51 142 49 150 51 C142 58 138 68 137 78 L124 76 C120 72 121 63 124 58 Z M160 54.5 C172 61 176 78 170 92 L154 83 C160 74 162 64 160 54.5 Z', '#ff4f7a')}
    ${ball(100, 106, 9, '#ffd42a', 2.6)}${flat('M100 97 A9 9 0 0 1 109 106 L100 106 Z M100 115 A9 9 0 0 1 91 106 L100 106 Z', '#e23d2e')}`,

  orken: `${land('#e8a04a', '#a85e22')}
    ${ball(60, 40, 23, '#ffd42a')}
    ${shape('M96 98 L104 44 L116 40 L122 30 H158 L164 42 L176 46 L186 98 Z', '#c8542a')}${line('M103 58 H178 M100 76 H182', '#8f3517', 3.4)}${line('M130 32 L128 56 M150 32 L154 56', '#e88a54', 3)}
    ${shape('M6 104 C30 84 56 78 78 92 C100 80 140 84 194 104 C188 114 150 119 100 119 S12 114 6 104 Z', '#f5c46a')}${line('M78 92 C70 98 72 106 82 112', '#c88238', 3)}
    ${at(40, 110, 1.25, cactus)}${at(140, 112, 0.85, cactus)}
    ${shape('M82 108 a10 9 0 1 1 18 0 l-3 6 h-12 Z', '#fff6e4', 2.6)}${ball(87.5, 104, 2.6, INK, 0)}${ball(95, 104, 2.6, INK, 0)}`,

  sno: `${land('#f2f8ff', '#9cc4e6')}
    ${shape('M22 98 L74 14 L100 58 L116 38 L152 98 Z', '#7fa3c8')}${flat('M74 14 L100 58 L92 62 L84 50 L74 64 L62 50 L54 58 L49 55 Z M116 38 L130 62 L121 57 L112 64 L106 50 Z', '#fff')}
    ${at(28, 100, 1.05, spruce('M0 -62 L15 -36 L8 -39 L2 -33 L-5 -40 L-15 -36 Z M-20 -16 L-14 -26 L-6 -18 L2 -25 L10 -18 L15 -26 L21 -16 L13 -17 L4 -12 L-4 -17 L-13 -17 Z'))}${at(174, 100, 0.95, spruce('M0 -62 L15 -36 L8 -39 L2 -33 L-5 -40 L-15 -36 Z M-20 -16 L-14 -26 L-6 -18 L2 -25 L10 -18 L15 -26 L21 -16 L13 -17 L4 -12 L-4 -17 L-13 -17 Z'))}
    ${line('M100 80 L82 68 M136 80 L154 66', '#6b4226', 4)}${ball(118, 98, 19, '#fff')}${ball(118, 68, 14, '#fff')}${shape('M105 58 H131 L129 53 H127 V40 H109 V53 H107 Z', '#26304d')}${flat('M109 48 h18 v5 h-18 Z', '#e23d2e')}
    ${ball(113, 66, 2.2, INK, 0)}${ball(123, 66, 2.2, INK, 0)}${shape('M118 69 L136 73 L118 75 Z', '#ff8a14', 2)}${line('M106 80 q12 6 24 0', '#e23d2e', 6)}${line('M126 82 l3 12', '#e23d2e', 6)}${ball(114, 97, 2.2, INK, 0)}${ball(114, 106, 2.2, INK, 0)}
    ${ball(18, 26, 3, '#fff', 0)}${ball(46, 40, 2.4, '#fff', 0)}${ball(142, 22, 3, '#fff', 0)}${ball(176, 34, 2.4, '#fff', 0)}${ball(160, 8, 2.4, '#fff', 0)}`,

  by: `${land('#4a4f74', '#2b2d4d')}
    ${ball(172, 26, 12, '#ffe9a0')}
    ${tower(18, 50, 30, '#5a4bb4', 3, 4, ['#ffe066', '#ffe066', '#7af0ff'])}${tower(142, 44, 34, '#4a63c8', 3, 5, ['#ffe066', '#ff9ad2', '#ffe066'])}${tower(50, 24, 32, '#33458f', 3, 7, ['#7af0ff', '#ffe066', '#ffe066'])}${shape('M100 14 L106 0 L112 14', '#ff3fa4')}${tower(86, 14, 40, '#7a3fb0', 4, 8, ['#ffe066', '#ffe066', '#ff9ad2', '#7af0ff'])}
    ${shape('M120 104 V72 H148 V104 Z', '#22274a')}${line('M126 80 H142 M126 88 H142', '#ff3fa4', 4)}${flat('M129 95 h10 v9 h-10 Z', '#7af0ff')}
    ${line('M30 108 H172', '#22253f', 11)}${line('M36 108 H168', '#ffd400', 2.4).replace('/>', ' stroke-dasharray="9 8"/>')}
    ${shape('M58 107 V101 L64 100 L68 94 H82 L88 100 L94 101 V107 Z', '#ffcf1a', 2.6)}${ball(67, 108, 4, INK, 0)}${ball(86, 108, 4, INK, 0)}`,

  vulkan: `${land('#5a2f2a', '#33181a')}
    ${shape('M58 38 C40 40 32 24 46 16 C46 4 66 0 74 8 C84 -4 108 -2 112 10 C128 4 144 14 138 26 C146 38 128 46 118 38 Z', '#8f8790')}${line('M56 24 q4 -8 12 -6 M96 10 q8 -4 12 4', '#c9c2ca', 4)}
    ${shape('M10 102 L74 44 C84 50 116 50 126 44 L190 102 C170 112 30 112 10 102 Z', '#6e3730')}${flat('M10 102 L74 44 C78 46 84 48 90 49 L58 108 C36 107 18 105 10 102 Z', '#8a4a3c')}
    ${shape('M74 44 C80 34 90 38 92 26 C96 34 102 34 104 20 C110 32 120 34 126 44 C122 50 118 52 114 53 C116 66 128 70 126 84 C124 96 134 100 130 110 C120 112 112 112 106 111 C108 98 98 94 102 80 C104 70 96 66 94 54 C86 53 78 50 74 44 Z', '#ff5a14')}${flat('M92 40 C95 46 100 42 103 34 C106 42 110 42 113 45 C108 49 108 58 112 68 C120 78 114 88 118 98 L118 107 L113 107 C114 96 106 90 110 80 C108 70 102 62 101 50 C97 49 93 45 92 40 Z', '#ffd02a')}
    ${shape('M52 34 l8 -4 l4 8 l-8 4 Z M140 40 l9 2 l-2 9 l-9 -3 Z M30 62 l7 -1 l1 7 l-7 1 Z', '#ff7a1a', 2.4)}
    ${shape('M34 104 C40 96 66 96 72 104 C66 112 40 112 34 104 Z M146 105 C152 98 172 98 176 104 C172 111 152 112 146 105 Z', '#ff7a1a', 2.6)}`,

  mane: `${twinkle(20, 28, 9)}${twinkle(178, 94, 8)}${twinkle(40, 92, 6)}${twinkle(56, 12, 5)}${twinkle(186, 52, 5)}${twinkle(14, 62, 4)}
    ${ball(100, 72, 52, '#d3d6e2')}${flat('M100 22 A50 50 0 0 0 100 122 A62 62 0 0 1 72 72 A62 62 0 0 1 100 22 Z', '#a5a9bd')}
    ${ball(84, 88, 13, '#9a9eb4')}${ball(124, 98, 8, '#9a9eb4')}${ball(66, 62, 7, '#8a8ea6')}${ball(100, 110, 5, '#9a9eb4')}
    ${line('M82 46 V16', '#fff', 4)}${shape('M83 16 L106 20 L83 32 Z', '#e23d2e', 2.6)}
    <g transform="translate(136 46) rotate(34)">${shape('M-9 28 L0 50 L9 28 Z', '#ff8a14', 2.6)}${flat('M-4 28 L0 40 L4 28 Z', '#ffe04a')}${shape('M-13 12 L-24 32 L-11 28 Z M13 12 L24 32 L11 28 Z', '#e23d2e')}${shape('M0 -40 C14 -26 16 4 11 28 H-11 C-16 4 -14 -26 0 -40 Z', '#fff')}${flat('M0 -38 C6 -32 9 -26 11 -18 H-11 C-9 -26 -6 -32 0 -38 Z', '#e23d2e')}${ball(0, -4, 6.5, '#4fc3ff')}</g>`,
};

// Bildet av en verden. Et ukjent biom fra en nyere utgave gir bare øya.
export const sceneSvg = (biome) => `<svg class="scene" viewBox="0 -8 200 140" preserveAspectRatio="xMidYMax meet" aria-hidden="true">${(SCENES[biome] ?? land('#5a6484', '#39425f')).replace(/\s*\n\s*/g, '')}</svg>`;

// Fargen bossens truck har på kartet og i finalen, så de åtte er lette å skille.
const COLORS = { fjord: 'bla', host: 'oransje', strand: 'rosa', orken: 'gul', sno: 'hvit', by: 'lilla', vulkan: 'rod', mane: 'turkis' };
export const bossLook = (biome) => ({ color: COLORS[biome] ?? null, skin: null, flame: null });

// Veien i prosent av kartet, ett stykke fram til hver verden: fire i bredden på liggende skjerm og to på stående (se PLACES).
// Den går oppover og ender på månen.
const ROADS = {
  wide: ['M-20 88 H12.6', 'M12.6 88 H35.9', 'M35.9 88 H59.1', 'M59.1 88 H82.4', 'M82.4 88 H86 C103 88 103 38 86 38 H82.4', 'M82.4 38 H59.1', 'M59.1 38 H35.9', 'M35.9 38 H12.6'],
  tall: ['M-20 94 H29', 'M29 94 H71', 'M71 94 H74 C103 94 103 69 74 69 H71', 'M71 69 H29', 'M29 69 H26 C-3 69 -3 44 26 44 H29', 'M29 44 H71', 'M71 44 H74 C103 44 103 19 74 19 H71', 'M71 19 H29'],
};
// Plassen til hver verden i rutenettet, telt fra øverst til venstre.
export const PLACES = { wide: [5, 6, 7, 8, 4, 3, 2, 1], tall: [7, 8, 6, 5, 3, 4, 2, 1] };
// open: hvor mange verdener veien er åpen til. Hvert lag tegnes ferdig før det neste, så skjøtene ikke synes.
export const roadSvg = (open) => Object.entries(ROADS).map(([shape, parts]) => `<svg class="road ${shape}" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${['edge', 'tar', 'dash']
  .map((layer) => parts.map((d, i) => `<path class="${layer}${i < open ? '' : ' off'}${i === parts.length - 1 ? ' space' : ''}" d="${d}"/>`).join('')).join('')}</svg>`).join('');
