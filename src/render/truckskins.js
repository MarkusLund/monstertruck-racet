// Mønstrene man kan kjøpe eller vinne til trucken. Et mønster erstatter side og top i PAINT (truckpaint.js) på alle modellene;
// navn, startnummer, seil og nakkekrage tegnes oppå som før. side: 640×280 sett fra høyre side (snuten til høyre), top: 640×360
// med snuten til høyre. Flatene har samme x, så striper og felter møtes over kanten.
// Grunnfargen skal alltid vinne: et mønster dekker høyst 45 prosent av lakken (se tests/utseende.spec.js).
import { mulberry } from '../sim/game.js';

const WHITE = 0xfbfaf4, NIGHT = 0x14151a;
const css = (n) => '#' + n.toString(16).padStart(6, '0');
const mix = (a, b, k) => [16, 8, 0].reduce((n, s) => n | (Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k) << s), 0);
// Hvor lys fargen ser ut (0..1).
export const brightness = (n) => (0.3 * ((n >> 16) & 255) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255;

// Fargene mønstrene bruker, valgt så de synes godt på grunnfargen: ink = mørk (på mørke trucker aksentfargen), paper = lys
// (på hvite trucker aksentfargen).
const ink = (c) => css(brightness(c.body) < 0.25 ? c.accent : mix(c.dark, NIGHT, 0.7));
const paper = (c) => css(brightness(c.body) > 0.8 ? c.accent : WHITE);

// Bølger som velter framover, med skum på toppen og dyp sjø under (uten sea: bare skumstripa).
function wave(g, y, h, P, x0, foam, width, sea) {
  g.beginPath();
  g.moveTo(x0 - P, 400);
  g.lineTo(x0 - P, y);
  for (let x = x0 - P; x < 640 + P; x += P) {
    g.bezierCurveTo(x + P * 0.42, y + h * 0.1, x + P * 0.5, y - h, x + P * 0.94, y - h * 0.82);
    g.bezierCurveTo(x + P * 0.74, y - h * 0.7, x + P * 0.72, y - h * 0.02, x + P, y);
  }
  g.lineTo(640 + P * 2, 400);
  if (sea) { g.fillStyle = sea; g.fill(); }
  g.strokeStyle = foam;
  g.lineWidth = width;
  g.lineJoin = 'round';
  g.stroke();
}

function heart(g, x, y, r, rot, fill, edge) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.beginPath();
  g.moveTo(0, r);
  g.bezierCurveTo(-r * 1.5, -r * 0.05, -r * 0.95, -r * 1.15, 0, -r * 0.38);
  g.bezierCurveTo(r * 0.95, -r * 1.15, r * 1.5, -r * 0.05, 0, r);
  g.closePath();
  g.fillStyle = fill;
  g.strokeStyle = edge;
  g.lineWidth = r * 0.28;
  g.lineJoin = 'round';
  g.stroke();
  g.fill();
  g.restore();
}

// Sikksakk-lyn fra høyre mot venstre: tykt ved snuten og spisst bak.
function zigzag(g, y, amp, thick, fill, edge) {
  const xs = [660, 545, 560, 415, 430, 280, 296, 150, 164, 18], n = xs.length;
  const line = (side) => xs.map((x, i) => [x, y + (i % 2 ? amp : -amp) * (1 - i * 0.04) + side * thick * (1 - i / (n - 1))]);
  g.beginPath();
  for (const [x, yy] of [...line(-1), ...line(1).reverse()]) g.lineTo(x, yy);
  g.closePath();
  g.lineJoin = 'miter';
  g.strokeStyle = edge;
  g.lineWidth = 12;
  g.stroke();
  g.fillStyle = fill;
  g.fill();
}

// Tigerstriper: spisse, bølgete tunger fra y0 mot y1.
function claws(g, xs, y0, y1, w, fill) {
  g.fillStyle = fill;
  xs.forEach((x, i) => {
    const tip = y0 + (y1 - y0) * [1, 0.68, 0.88][i % 3], mid = (y0 + tip) / 2, lean = i % 2 ? 10 : -8;
    g.beginPath();
    g.moveTo(x - w, y0);
    g.bezierCurveTo(x - w * 0.3 + lean, mid, x - w * 0.9 - lean, mid, x + lean, tip);
    g.bezierCurveTo(x + w * 0.9 - lean, mid, x + w * 0.9 + lean, mid, x + w, y0);
    g.fill();
  });
}

const STRIPES = Array.from({ length: 11 }, (_, i) => 26 + i * 59);

// Kamuflasje: avrundede flekker satt sammen av noen sirkler hver, spredt jevnt med litt slinger.
function blobs(g, w, h, seed, colors) {
  const rand = mulberry(seed), S = 82;
  let n = 0;
  for (let y = 24; y < h + 30; y += 58) for (let x = (n % 2) * 41; x < w + 40; x += S, n++) {
    const cx = x + (rand() - 0.5) * 30, cy = y + (rand() - 0.5) * 22, a = (rand() - 0.5) * 1.2;
    g.fillStyle = colors[n % colors.length];
    for (let k = -1; k <= 1; k++) {
      g.beginPath();
      g.ellipse(cx + Math.cos(a) * k * 17, cy + Math.sin(a) * k * 17 + (rand() - 0.5) * 14, 15 + rand() * 6, 11 + rand() * 5, a, 0, 7);
      g.fill();
    }
  }
}

function dots(g, w, h, y0, r, fill, edge) {
  g.fillStyle = fill;
  g.strokeStyle = edge;
  g.lineWidth = 4;
  for (let j = 0, y = y0; y < h + r; j++, y += 50) for (let x = j % 2 ? 32 : 0; x < w + r; x += 64) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.stroke(); }
}

// Ruter som blir mindre framover, som om de blåser av i fart.
function checks(g, y0, rows, fill) {
  const S = 34;
  g.fillStyle = fill;
  for (let i = 0; i < 19; i++) for (let j = 0; j < rows; j++) if ((i + j) % 2) {
    const s = S * Math.min(1, 1.2 - i / 26);
    g.fillRect(i * S + (S - s) / 2, y0 + j * S + (S - s) / 2, s, s);
  }
}

// Lynene (gule, men hvite på gule trucker), sjøen under bølgene og flekkene i kamuflasjen.
const bright = (c) => css(['gul', 'lime', 'gull'].includes(c.id) ? WHITE : 0xffe23a);
const sea = (c) => css(['hvit', 'svart'].includes(c.id) ? 0x1d62c4 : c.dark);
const camo = (c) => [css(mix(c.dark, NIGHT, 0.6)), css(c.id === 'svart' ? 0x6d7686 : c.dark), css(mix(c.body, c.id === 'hvit' ? c.dark : WHITE, 0.55))];

function hearts(g, c, list) {
  const red = '#ff2f6d', pale = css(brightness(c.body) > 0.8 ? 0xff8fb4 : WHITE);
  list.forEach(([x, y, r], i) => heart(g, x, y, r, (i % 3 - 1) * 0.22, i % 2 ? pale : red, i % 2 ? css(mix(c.dark, NIGHT, 0.3)) : css(WHITE)));
}

export const SKIN_PAINT = {
  bolger: {
    side(g, c) {
      wave(g, 182, 40, 118, -40, css(WHITE), 8);
      wave(g, 226, 44, 118, 10, css(WHITE), 10, sea(c));
    },
    top(g, c) {
      for (const s of [1, -1]) {
        g.save();
        g.translate(0, 180);
        g.scale(1, s);
        wave(g, 74, 34, 118, -40, css(WHITE), 8);
        wave(g, 116, 36, 118, 10, css(WHITE), 10, sea(c));
        g.restore();
      }
    },
  },
  sjakkruter: {
    side(g, c) { checks(g, 8, 8, ink(c)); },
    top(g, c) { checks(g, 10, 10, ink(c)); },
  },
  lyn: {
    side(g, c) { zigzag(g, 182, 34, 24, bright(c), css(mix(c.dark, NIGHT, 0.6))); },
    top(g, c) { zigzag(g, 180, 62, 34, bright(c), css(mix(c.dark, NIGHT, 0.6))); },
  },
  tiger: {
    side(g, c) { claws(g, STRIPES, 40, 214, 15, ink(c)); claws(g, STRIPES.map((x) => x + 30), 285, 190, 12, ink(c)); },
    top(g, c) { claws(g, STRIPES, 0, 168, 15, ink(c)); claws(g, STRIPES, 360, 192, 15, ink(c)); },
  },
  prikker: {
    side(g, c) { dots(g, 640, 280, 12, 17, paper(c), css(c.dark)); },
    top(g, c) { dots(g, 640, 360, 5, 17, paper(c), css(c.dark)); },
  },
  kamuflasje: {
    side(g, c) { blobs(g, 640, 280, 5, camo(c)); },
    top(g, c) { blobs(g, 640, 360, 11, camo(c)); },
  },
  hjerter: {
    side(g, c) { hearts(g, c, [[60, 120, 28], [118, 214, 25], [180, 100, 22], [212, 180, 30], [262, 246, 20], [290, 118, 30], [380, 160, 28], [410, 92, 20], [396, 236, 25], [470, 136, 25], [530, 190, 28], [560, 122, 19], [606, 160, 22]]); },
    top(g, c) { hearts(g, c, [[46, 110, 30], [60, 240, 28], [130, 176, 30], [170, 80, 25], [176, 282, 25], [230, 210, 25], [300, 100, 28], [320, 270, 30], [390, 180, 32], [440, 96, 25], [450, 262, 28], [520, 200, 28], [560, 120, 25], [580, 262, 22]]); },
  },
};
