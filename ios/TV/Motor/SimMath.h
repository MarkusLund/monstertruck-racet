// src/sim/math.js i C++, for løkkene i World.mm. Må gi de samme tallene bit for bit, så metodene, rekkefølgen og konstantene er de samme.
// Forklaringene står i JavaScript-filen. Endres den, må denne endres likt: node ios/TV/tests/matte/kjor.mjs sammenligner dem.
#pragma once
#include <algorithm>
#include <bit>
#include <cmath>
#include <cstdint>

#pragma STDC FP_CONTRACT OFF

namespace sim {

inline int32_t high(double x) { return (int32_t)(std::bit_cast<uint64_t>(x) >> 32); }
inline double pack(int32_t hi, uint32_t lo) { return std::bit_cast<double>((uint64_t)(uint32_t)hi << 32 | lo); }
inline double cutLow(double x) { return std::bit_cast<double>(std::bit_cast<uint64_t>(x) & 0xffffffff00000000ull); }

inline double kSin(double x, double y, bool tail) {
    double z = x * x, v = z * x;
    double r = 8.33333333332248946124e-03 + z * (-1.98412698298579493134e-04 + z * (2.75573137070700676789e-06 + z * (-2.50507602534068634195e-08 + z * 1.58969099521155010221e-10)));
    return tail ? x - ((z * (0.5 * y - v * r) - y) - v * -1.66666666666666324348e-01) : x + v * (-1.66666666666666324348e-01 + z * r);
}
inline double kCos(double x, double y) {
    double z = x * x;
    int32_t ix = high(x) & 0x7fffffff;
    double r = z * (4.16666666666666019037e-02 + z * (-1.38888888888741095749e-03 + z * (2.48015872894767294178e-05 + z * (-2.75573143513906633035e-07 + z * (2.08757232129817482790e-09 + z * -1.13596475577881948265e-11)))));
    if (ix < 0x3fd33333) return 1 - (0.5 * z - (z * r - x * y));
    double qx = ix > 0x3fe90000 ? 0.28125 : pack(ix - 0x00200000, 0);
    return (1 - qx) - ((0.5 * z - qx) - (z * r - x * y));
}
inline int reduce(double x, double &y0, double &y1) {
    double t = std::fabs(x), n = std::floor(t * 6.36619772367581382433e-01 + 0.5);
    int j0 = high(t) >> 20;
    double r = t - n * 1.57079632673412561417e+00, w = n * 6.07710050650619224932e-11;
    y0 = r - w;
    if (j0 - ((high(y0) >> 20) & 0x7ff) > 16) {
        double q = r;
        w = n * 6.07710050630396597660e-11; r = q - w; w = n * 2.02226624879595063154e-21 - ((q - r) - w); y0 = r - w;
        if (j0 - ((high(y0) >> 20) & 0x7ff) > 49) { q = r; w = n * 2.02226624871116645580e-21; r = q - w; w = n * 8.47842766036889956997e-32 - ((q - r) - w); y0 = r - w; }
    }
    y1 = (r - y0) - w;
    if (x < 0) { y0 = -y0; y1 = -y1; return -(int)n; }
    return (int)n;
}
constexpr double PIO4 = 7.85398163397448278999e-01;
inline double sin(double x) {
    if (std::fabs(x) <= PIO4) return std::fabs(x) < 7.450580596923828e-9 ? x : kSin(x, 0, false);
    double a, b;
    int n = reduce(x, a, b) & 3;
    return n == 0 ? kSin(a, b, true) : n == 1 ? kCos(a, b) : n == 2 ? -kSin(a, b, true) : -kCos(a, b);
}
inline double cos(double x) {
    if (std::fabs(x) <= PIO4) return std::fabs(x) < 7.450580596923828e-9 ? 1 : kCos(x, 0);
    double a, b;
    int n = reduce(x, a, b) & 3;
    return n == 0 ? kCos(a, b) : n == 1 ? -kSin(a, b, true) : n == 2 ? -kCos(a, b) : kSin(a, b, true);
}

constexpr double LN2_HI = 6.93147180369123816490e-01, LN2_LO = 1.90821492927058770002e-10, INV_LN2 = 1.44269504088896338700e+00;
inline double exp(double x) {
    if (x != x || x > 709.782712893384) return x > 0 ? INFINITY : NAN;
    if (x < -708) return 0;
    double ax = std::fabs(x), hi = 0, lo = 0;
    int k = 0;
    if (ax > 0.5 * M_LN2) {
        if (high(ax) < 0x3ff0a2b2) { k = x < 0 ? -1 : 1; if (x == 1) return M_E; } else k = (int)(INV_LN2 * x + (x < 0 ? -0.5 : 0.5));
        hi = x - k * LN2_HI;
        lo = k * LN2_LO;
        x = hi - lo;
    } else if (ax < 3.725290298461914e-9) return 1 + x;
    double t = x * x;
    double c = x - t * (1.66666666666666019037e-01 + t * (-2.77777777770155933842e-03 + t * (6.61375632143793436117e-05 + t * (-1.65339022054652515390e-06 + t * 4.13813679705723846039e-08))));
    if (k == 0) return 1 - ((x * c) / (c - 2) - x);
    double y = 1 - ((lo - (x * c) / (2 - c)) - hi);
    return k == 1024 ? y * 2 * 8.98846567431158e307 : y * pack(0x3ff00000 + k * 0x100000, 0);
}

inline double expm1(double x) {
    int32_t hx = high(std::fabs(x));
    int k = 0;
    double c = 0;
    if (hx > 0x3fd62e42) {
        k = hx < 0x3ff0a2b2 ? (x < 0 ? -1 : 1) : (int)(INV_LN2 * x + (x < 0 ? -0.5 : 0.5));
        double hi = x - k * LN2_HI, lo = k * LN2_LO;
        x = hi - lo;
        c = (hi - x) - lo;
    } else if (hx < 0x3c900000) return x;
    double half = 0.5 * x, hxs = x * half;
    double r1 = 1 + hxs * (-3.33333333333331316428e-02 + hxs * (1.58730158725481460165e-03 + hxs * (-7.93650757867487942473e-05 + hxs * (4.00821782732936239552e-06 + hxs * -2.01099218183624371326e-07))));
    double t = 3 - r1 * half, e = hxs * ((r1 - t) / (6 - x * t));
    if (k == 0) return x - (x * e - hxs);
    double pow2 = pack(0x3ff00000 + k * 0x100000, 0);
    e = (x * (e - c) - c) - hxs;
    if (k == -1) return 0.5 * (x - e) - 0.5;
    if (k == 1) return x < -0.25 ? -2 * (e - (x + 0.5)) : 1 + 2 * (x - e);
    if (k <= -2 || k > 56) return (1 - (e - x)) * pow2 - 1;
    if (k < 20) { t = pack(0x3ff00000 - (0x200000 >> k), 0); return (t - (e - x)) * pow2; }
    t = pack((0x3ff - k) << 20, 0);
    return ((x - (e + t)) + 1) * pow2;
}
inline double tanh(double x) {
    double ax = std::fabs(x);
    if (!(ax < 22)) return x != x ? x : x > 0 ? 1 : -1;
    if (ax < 3.725290298461914e-9) return x;
    double t = expm1(ax >= 1 ? 2 * ax : -2 * ax), z = ax >= 1 ? 1 - 2 / (t + 2) : -t / (t + 2);
    return x < 0 ? -z : z;
}

inline double hypot(double x, double y) {
    x = std::fabs(x); y = std::fabs(y);
    double max = x > y ? x : y;
    if (max == 0 || max == INFINITY || x != x) return x + y;
    double a = (x / max) * (x / max), n = (y / max) * (y / max), sum = a + n;
    return std::sqrt(sum) * max;
}

inline double pow(double x, double y) {
    if (y == 0 || x == 1) return 1;
    if (x == 0) return y > 0 ? 0 : INFINITY;
    if (!(x > 0 && x < INFINITY && std::fabs(y) < 1e6)) return NAN;
    int n = 0;
    if (x < 2.2250738585072014e-308) { x *= 9007199254740992.0; n = -53; }
    int32_t ix = high(x), k = 0, j = ix & 0xfffff;
    uint32_t lo = (uint32_t)std::bit_cast<uint64_t>(x);
    n += (ix >> 20) - 0x3ff;
    ix = j | 0x3ff00000;
    if (j > 0x3988e) { if (j < 0xbb67a) k = 1; else { n++; ix -= 0x00100000; } }
    x = pack(ix, lo);
    double bp = k ? 1.5 : 1, a = x - bp, b = 1 / (x + bp), ss = a * b, sH = cutLow(ss);
    double tH = pack(((ix >> 1) | 0x20000000) + 0x00080000 + (k << 18), 0), tL = x - (tH - bp);
    double sL = b * ((a - sH * tH) - sH * tL), q = ss * ss, sq = sH * sH;
    double r = q * q * (5.99999999999994648725e-01 + q * (4.28571428578550184252e-01 + q * (3.33333329818377432918e-01 + q * (2.72728123808534006489e-01 + q * (2.30660745775561754067e-01 + q * 2.06975017800338417784e-01))))) + sL * (sH + ss);
    tH = cutLow(3 + sq + r);
    tL = r - ((tH - 3) - sq);
    double u = sH * tH, v = sL * tH + tL * ss, pH = cutLow(u + v), pL = v - (pH - u);
    double zH = 9.61796700954437255859e-01 * pH, zL = -7.02846165095275826516e-09 * pH + pL * 9.61796693925975554329e-01 + (k ? 1.35003920212974897128e-08 : 0), dp = k ? 5.84962487220764160156e-01 : 0;
    double t1 = cutLow(((zH + zL) + dp) + n), t2 = zL - (((t1 - n) - dp) - zH);
    double y1 = cutLow(y), l = (y - y1) * t1 + y * t2, sum = l + y1 * t1, h = y1 * t1;
    if (sum >= 1024) return INFINITY;
    if (sum <= -1022) return 0;
    int m = (int)std::floor(std::fabs(sum) + 0.5) * (sum < 0 ? -1 : 1);
    h -= m;
    double t = cutLow(l + h), g = t * 6.93147182464599609375e-01, f = (l - (t - h)) * 6.93147180559945286227e-01 + t * -1.90465429995776804525e-09, z = g + f, w = f - (z - g), zz = z * z;
    double c = z - zz * (1.66666666666666019037e-01 + zz * (-2.77777777770155933842e-03 + zz * (6.61375632143793436117e-05 + zz * (-1.65339022054652515390e-06 + zz * 4.13813679705723846039e-08))));
    double out = 1 - (((z * c) / (c - 2) - (w + z * w)) - z);
    return pack(high(out) + m * 0x100000, (uint32_t)std::bit_cast<uint64_t>(out));
}

} // namespace sim
