// Sinus og de andre funksjonene som simuleringen bruker i stedet for Math. Nettleserne regner dem ut hver på sin måte, og siste siffer
// kan bli ulikt. Når en bane lages, kan det avgjøre hvilket forslag som velges, så samme frø ga en annen bane i Safari enn i Chrome.
// Her brukes bare de fire regneartene og kvadratrot, som er like overalt. Metodene er fra fdlibm (Sun Microsystems, 1993), som også
// Chrome bruker, så banene er de samme som før der. ios/TV/Motor/SimMath.h er den samme koden i C++. tests/matte.spec.js passer på.
const f64 = new Float64Array(1), i32 = new Int32Array(f64.buffer); // i32[1] er de øverste 32 bitene (alle nettlesere er little-endian)
const high = (x) => { f64[0] = x; return i32[1]; };
const cutLow = (x) => { f64[0] = x; i32[0] = 0; return f64[0]; };
const pack = (hi, lo) => { i32[1] = hi; i32[0] = lo; return f64[0]; };

const { abs, sqrt, floor } = Math;
const PIO2_1 = 1.57079632673412561417e+00, PIO2_1T = 6.07710050650619224932e-11, PIO2_2 = 6.07710050630396597660e-11;
const PIO2_2T = 2.02226624879595063154e-21, PIO2_3 = 2.02226624871116645580e-21, PIO2_3T = 8.47842766036889956997e-32;
const INV_PIO2 = 6.36619772367581382433e-01, PIO4 = 7.85398163397448278999e-01, PIO4_LO = 3.06161699786838301793e-17;

// x mellom -pi/4 og pi/4, pluss halen y som ikke fikk plass i x.
function kSin(x, y, tail) {
  const z = x * x, v = z * x;
  const r = 8.33333333332248946124e-03 + z * (-1.98412698298579493134e-04 + z * (2.75573137070700676789e-06 + z * (-2.50507602534068634195e-08 + z * 1.58969099521155010221e-10)));
  return tail ? x - ((z * (0.5 * y - v * r) - y) - v * -1.66666666666666324348e-01) : x + v * (-1.66666666666666324348e-01 + z * r);
}
function kCos(x, y) {
  const z = x * x, ix = high(x) & 0x7fffffff;
  const r = z * (4.16666666666666019037e-02 + z * (-1.38888888888741095749e-03 + z * (2.48015872894767294178e-05 + z * (-2.75573143513906633035e-07 + z * (2.08757232129817482790e-09 + z * -1.13596475577881948265e-11)))));
  if (ix < 0x3fd33333) return 1 - (0.5 * z - (z * r - x * y));
  const qx = ix > 0x3fe90000 ? 0.28125 : pack(ix - 0x00200000, 0);
  return (1 - qx) - ((0.5 * z - qx) - (z * r - x * y));
}

// Trekker fra hele kvarte omdreininger. Resten er y0 + y1, og svaret er antallet. Nøyaktig nok til rundt en million, og spillet er aldri i nærheten.
let y0 = 0, y1 = 0;
function reduce(x) {
  const t = abs(x), ix = high(t), n = floor(t * INV_PIO2 + 0.5), j0 = ix >> 20;
  let r = t - n * PIO2_1, w = n * PIO2_1T;
  y0 = r - w;
  if (j0 - ((high(y0) >> 20) & 0x7ff) > 16) {
    let q = r;
    w = n * PIO2_2; r = q - w; w = n * PIO2_2T - ((q - r) - w); y0 = r - w;
    if (j0 - ((high(y0) >> 20) & 0x7ff) > 49) { q = r; w = n * PIO2_3; r = q - w; w = n * PIO2_3T - ((q - r) - w); y0 = r - w; }
  }
  y1 = (r - y0) - w;
  if (x < 0) { y0 = -y0; y1 = -y1; return -n; }
  return n;
}

export function sin(x) {
  if (abs(x) <= PIO4) return abs(x) < 7.450580596923828e-9 ? x : kSin(x, 0, false);
  const n = reduce(x) & 3;
  return n === 0 ? kSin(y0, y1, true) : n === 1 ? kCos(y0, y1) : n === 2 ? -kSin(y0, y1, true) : -kCos(y0, y1);
}

export function cos(x) {
  if (abs(x) <= PIO4) return abs(x) < 7.450580596923828e-9 ? 1 : kCos(x, 0);
  const n = reduce(x) & 3;
  return n === 0 ? kCos(y0, y1) : n === 1 ? -kSin(y0, y1, true) : n === 2 ? -kCos(y0, y1) : kSin(y0, y1, true);
}

function kTan(x, y, k) { // k = 1: tan, k = -1: -1 / tan
  const hx = high(x), big = (hx & 0x7fffffff) >= 0x3fe59428;
  if (big) {
    if (hx < 0) { x = -x; y = -y; }
    x = (PIO4 - x) + (PIO4_LO - y);
    y = 0;
  }
  const z = x * x, w = z * z;
  let r = 1.33333333333201242699e-01 + w * (2.18694882948595424599e-02 + w * (3.59207910759131235356e-03 + w * (5.88041240820264096874e-04 + w * (7.81794442939557092300e-05 + w * -1.85586374855275456654e-05))));
  const v = z * (5.39682539762260521377e-02 + w * (8.86323982359930005737e-03 + w * (1.45620945432529025516e-03 + w * (2.46463134818469906812e-04 + w * (7.14072491382608190305e-05 + w * 2.59073051863633712884e-05)))));
  let s = z * x;
  r = y + z * (s * (r + v) + y);
  r += 3.33333333333334091986e-01 * s;
  const sum = x + r;
  if (big) return (1 - ((hx >> 30) & 2)) * (k - 2 * (x - (sum * sum / (sum + k) - r)));
  if (k === 1) return sum;
  const head = cutLow(sum), rest = r - (head - x), a = -1 / sum, t = cutLow(a);
  s = 1 + t * head;
  return t + a * (s + t * rest);
}
export function tan(x) {
  if (abs(x) <= PIO4) return abs(x) < 7.450580596923828e-9 ? x : kTan(x, 0, 1);
  const n = reduce(x);
  return kTan(y0, y1, n & 1 ? -1 : 1);
}

const ATAN_HI = [4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01, 1.57079632679489655800e+00];
const ATAN_LO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
export function atan(x) {
  const ax = abs(x), sign = x < 0 ? -1 : 1;
  if (ax >= 7.378697629483821e19) return x > 0 ? ATAN_HI[3] + ATAN_LO[3] : -ATAN_HI[3] - ATAN_LO[3];
  let id = -1;
  if (ax < 0.4375) { if (ax < 7.450580596923828e-9) return x; }
  else if (ax < 1.1875) { if (ax < 0.6875) { id = 0; x = (2 * ax - 1) / (2 + ax); } else { id = 1; x = (ax - 1) / (ax + 1); } }
  else if (ax < 2.4375) { id = 2; x = (ax - 1.5) / (1 + 1.5 * ax); }
  else { id = 3; x = -1 / ax; }
  const z = x * x, w = z * z;
  const s1 = z * (3.33333333333329318027e-01 + w * (1.42857142725034663711e-01 + w * (9.09088713343650656196e-02 + w * (6.66107313738753120669e-02 + w * (4.97687799461593236017e-02 + w * 1.62858201153657823623e-02)))));
  const s2 = w * (-1.99999999998764832476e-01 + w * (-1.11111104054623557880e-01 + w * (-7.69187620504482999495e-02 + w * (-5.83357013379057348645e-02 + w * -3.65315727442169155270e-02))));
  if (id < 0) return x - x * (s1 + s2);
  return sign * (ATAN_HI[id] - ((x * (s1 + s2) - ATAN_LO[id]) - x));
}

export function atan2(y, x) {
  if (x !== x || y !== y) return NaN;
  if (abs(x) === Infinity && abs(y) === Infinity) { x = x < 0 ? -1 : 1; y = y < 0 ? -1 : 1; }
  const PI_LO = 1.2246467991473531772e-16, back = x < 0 || Object.is(x, -0);
  if (x === 1) return atan(y);
  if (y === 0) return back ? (Object.is(y, -0) ? -Math.PI : Math.PI) : y;
  if (x === 0) return y < 0 ? -Math.PI / 2 : Math.PI / 2;
  const k = (high(y) & 0x7fffffff) - (high(x) & 0x7fffffff) >> 20;
  let z, flip = back;
  if (k > 60) { z = Math.PI / 2 + 0.5 * PI_LO; flip = false; } else z = back && k < -60 ? 0 : atan(abs(y / x));
  if (!flip) return y < 0 ? -z : z;
  return y < 0 ? (z - PI_LO) - Math.PI : Math.PI - (z - PI_LO);
}

const acosR = (z) => z * (1.66666666666666657415e-01 + z * (-3.25565818622400915405e-01 + z * (2.01212532134862925881e-01 + z * (-4.00555345006794114027e-02 + z * (7.91534994289814532176e-04 + z * 3.47933107596021167570e-05)))))
  / (1 + z * (-2.40339491173441421878e+00 + z * (2.02094576023350569471e+00 + z * (-6.88283971605453293030e-01 + z * 7.70381505559019352791e-02))));
export function acos(x) {
  const HI = 1.57079632679489655800e+00, LO = 6.12323399573676603587e-17;
  if (x >= 1) return x === 1 ? 0 : NaN;
  if (x <= -1) return x === -1 ? Math.PI + 2 * LO : NaN;
  if (abs(x) < 0.5) return abs(x) < 6.938893903907228e-18 ? HI + LO : HI - (x - (LO - x * acosR(x * x)));
  if (x < 0) { const z = (1 + x) * 0.5, s = sqrt(z); return Math.PI - 2 * (s + (acosR(z) * s - LO)); }
  const z = (1 - x) * 0.5, s = sqrt(z), d = cutLow(s), c = (z - d * d) / (s + d);
  return 2 * (d + (acosR(z) * s + c));
}

const LN2_HI = 6.93147180369123816490e-01, LN2_LO = 1.90821492927058770002e-10, INV_LN2 = 1.44269504088896338700e+00;
export function exp(x) {
  if (x !== x || x > 709.782712893384) return x > 0 ? Infinity : NaN;
  if (x < -708) return 0; // fdlibm gir de aller minste tallene her
  const ax = abs(x);
  let hi = 0, lo = 0, k = 0;
  if (ax > 0.5 * Math.LN2) {
    if (high(ax) < 0x3ff0a2b2) { k = x < 0 ? -1 : 1; if (x === 1) return Math.E; } else k = Math.trunc(INV_LN2 * x + (x < 0 ? -0.5 : 0.5));
    hi = x - k * LN2_HI;
    lo = k * LN2_LO;
    x = hi - lo;
  } else if (ax < 3.725290298461914e-9) return 1 + x;
  const t = x * x;
  const c = x - t * (1.66666666666666019037e-01 + t * (-2.77777777770155933842e-03 + t * (6.61375632143793436117e-05 + t * (-1.65339022054652515390e-06 + t * 4.13813679705723846039e-08))));
  if (k === 0) return 1 - ((x * c) / (c - 2) - x);
  const y = 1 - ((lo - (x * c) / (2 - c)) - hi);
  return k === 1024 ? y * 2 * 8.98846567431158e307 : y * pack(0x3ff00000 + (k << 20), 0);
}

function expm1(x) { // bare for tanh, der x er mellom -2 og 44
  const ax = abs(x), hx = high(ax);
  let k = 0, c = 0;
  if (hx > 0x3fd62e42) {
    k = hx < 0x3ff0a2b2 ? (x < 0 ? -1 : 1) : Math.trunc(INV_LN2 * x + (x < 0 ? -0.5 : 0.5));
    const hi = x - k * LN2_HI, lo = k * LN2_LO;
    x = hi - lo;
    c = (hi - x) - lo;
  } else if (hx < 0x3c900000) return x;
  const half = 0.5 * x, hxs = x * half;
  const r1 = 1 + hxs * (-3.33333333333331316428e-02 + hxs * (1.58730158725481460165e-03 + hxs * (-7.93650757867487942473e-05 + hxs * (4.00821782732936239552e-06 + hxs * -2.01099218183624371326e-07))));
  let t = 3 - r1 * half, e = hxs * ((r1 - t) / (6 - x * t));
  if (k === 0) return x - (x * e - hxs);
  const pow2 = pack(0x3ff00000 + (k << 20), 0);
  e = (x * (e - c) - c) - hxs;
  if (k === -1) return 0.5 * (x - e) - 0.5;
  if (k === 1) return x < -0.25 ? -2 * (e - (x + 0.5)) : 1 + 2 * (x - e);
  if (k <= -2 || k > 56) return (1 - (e - x)) * pow2 - 1;
  if (k < 20) { t = pack(0x3ff00000 - (0x200000 >> k), 0); return (t - (e - x)) * pow2; }
  t = pack((0x3ff - k) << 20, 0);
  return ((x - (e + t)) + 1) * pow2;
}
export function tanh(x) {
  const ax = abs(x);
  if (!(ax < 22)) return x !== x ? x : x > 0 ? 1 : -1;
  if (ax < 3.725290298461914e-9) return x;
  const t = expm1(ax >= 1 ? 2 * ax : -2 * ax), z = ax >= 1 ? 1 - 2 / (t + 2) : -t / (t + 2);
  return x < 0 ? -z : z;
}

export function hypot(x, y) {
  x = abs(x); y = abs(y);
  const max = x > y ? x : y;
  if (max === 0 || max === Infinity || x !== x) return x + y;
  const a = (x / max) * (x / max), n = (y / max) * (y / max), sum = a + n; // andre ledd har ingenting å rette opp fra det første
  return sqrt(sum) * max;
}

const LG2 = 6.93147180559945286227e-01, LG2_H = 6.93147182464599609375e-01, LG2_L = -1.90465429995776804525e-09;
const CP = 9.61796693925975554329e-01, CP_H = 9.61796700954437255859e-01, CP_L = -7.02846165095275826516e-09; // 2 / (3 ln 2)
export function pow(x, y) { // bare for x fra 0 og oppover, og vanlige y
  if (y === 0 || x === 1) return 1;
  if (x === 0) return y > 0 ? 0 : Infinity;
  if (!(x > 0 && x < Infinity && abs(y) < 1e6)) return NaN;
  let n = 0;
  if (x < 2.2250738585072014e-308) { x *= 9007199254740992; n = -53; }
  let ix = high(x), k = 0;
  const lo = i32[0], j = ix & 0xfffff;
  n += (ix >> 20) - 0x3ff;
  ix = j | 0x3ff00000;
  if (j > 0x3988e) { if (j < 0xbb67a) k = 1; else { n++; ix -= 0x00100000; } }
  x = pack(ix, lo);
  // Logaritmen med grunntall 2, i to deler: t1 + t2.
  const bp = k ? 1.5 : 1, a = x - bp, b = 1 / (x + bp), ss = a * b, sH = cutLow(ss);
  let tH = pack(((ix >> 1) | 0x20000000) + 0x00080000 + (k << 18), 0), tL = x - (tH - bp);
  const sL = b * ((a - sH * tH) - sH * tL), q = ss * ss, sq = sH * sH;
  const r = q * q * (5.99999999999994648725e-01 + q * (4.28571428578550184252e-01 + q * (3.33333329818377432918e-01 + q * (2.72728123808534006489e-01 + q * (2.30660745775561754067e-01 + q * 2.06975017800338417784e-01))))) + sL * (sH + ss);
  tH = cutLow(3 + sq + r);
  tL = r - ((tH - 3) - sq);
  const u = sH * tH, v = sL * tH + tL * ss, pH = cutLow(u + v), pL = v - (pH - u);
  const zH = CP_H * pH, zL = CP_L * pH + pL * CP + (k ? 1.35003920212974897128e-08 : 0), dp = k ? 5.84962487220764160156e-01 : 0;
  const t1 = cutLow(((zH + zL) + dp) + n), t2 = zL - (((t1 - n) - dp) - zH);
  // To opphøyd i y ganger den.
  const y1 = cutLow(y), l = (y - y1) * t1 + y * t2, sum = l + y1 * t1;
  let h = y1 * t1;
  if (sum >= 1024) return Infinity;
  if (sum <= -1022) return 0; // fdlibm gir de aller minste tallene her
  const m = floor(abs(sum) + 0.5) * (sum < 0 ? -1 : 1);
  h -= m;
  const t = cutLow(l + h), g = t * LG2_H, f = (l - (t - h)) * LG2 + t * LG2_L, z = g + f, w = f - (z - g), zz = z * z;
  const c = z - zz * (1.66666666666666019037e-01 + zz * (-2.77777777770155933842e-03 + zz * (6.61375632143793436117e-05 + zz * (-1.65339022054652515390e-06 + zz * 4.13813679705723846039e-08))));
  const out = 1 - (((z * c) / (c - 2) - (w + z * w)) - z);
  const top = high(out), low = i32[0];
  return pack(top + (m << 20), low);
}
