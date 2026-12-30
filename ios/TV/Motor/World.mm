// De tyngste løkkene når en bane bygges, fordi JavaScript uten JIT bruker sekunder på dem: terrenghøydene, støyteksturene og
// geometrien. Koden er en kopi av src/sim/terrain.js, src/sim/biomes/, noe i src/render/ og løkker i three.js, og må gi de samme
// tallene bit for bit: terrain.js tar stikkprøver og bruker sin egen kode hvis noe er forskjellig. Endres en form der, må den
// endres her også.
#import "JSKit.h"
#import "Motor.h"
#include "SimMath.h"
#include <algorithm>
#include <cmath>

#pragma STDC FP_CONTRACT OFF // sammenslått gange og pluss runder av annerledes enn JavaScript

using namespace js;

namespace {

double smooth(double a, double b, double x) {
    double t = std::max(0.0, std::min(1.0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
}
double roundJS(double x) { double c = std::ceil(x); return c - 0.5 > x ? c - 1 : c; }
int wrap32(double x) { return (int)(uint32_t)(int64_t)x; }

constexpr double CELL = 3, MARGIN = 150;

struct World {
    double biome, base, water, cx, cz, reach, amp, up, down, crag, x0, z0;
    int nx, nz;
    double hx, hz, cliffIn;
    std::vector<uint8_t> p;
    std::vector<float> gx, gz;
    std::vector<double> bumps, peaks; // { kx, kz, fase, amplitude } per bølge
    double side, canal, sway, salt; // banens eget minne (mem i by.js og mane.js)

    double noise(double x, double z) const {
        double fx = std::floor(x), fz = std::floor(z), xf = x - fx, zf = z - fz;
        int X = wrap32(fx) & 255, Z = wrap32(fz) & 255;
        int a = p[X + p[Z]], b = p[X + 1 + p[Z]], c = p[X + p[Z + 1]], d = p[X + 1 + p[Z + 1]];
        double u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = zf * zf * zf * (zf * (zf * 6 - 15) + 10);
        double n00 = gx[a] * xf + gz[a] * zf, n10 = gx[b] * (xf - 1) + gz[b] * zf;
        double n01 = gx[c] * xf + gz[c] * (zf - 1), n11 = gx[d] * (xf - 1) + gz[d] * (zf - 1);
        double top = n00 + (n10 - n00) * u, bot = n01 + (n11 - n01) * u;
        return (top + (bot - top) * v) * 1.4;
    }
    double fbm(double x, double z, int oct) const {
        double h = 0, a = 0.5, norm = 0;
        for (int o = 0; o < oct; o++) { h += noise(x, z) * a; norm += a; x = x * 2.03 + 17.1; z = z * 2.03 - 9.7; a *= 0.5; }
        return h / norm;
    }
    double ridged(double x, double z, int oct) const {
        double h = 0, a = 0.5, norm = 0, weight = 1;
        for (int o = 0; o < oct; o++) {
            double n = 1 - std::fabs(noise(x, z));
            n *= n;
            n *= weight;
            weight = std::min(1.0, n * 1.6);
            h += n * a; norm += a;
            x = x * 2.1 + 5.3; z = z * 2.1 + 11.9; a *= 0.52;
        }
        return h / norm;
    }
    static double waves(const std::vector<double> &w, double x, double z) {
        double h = 0;
        for (size_t i = 0; i < w.size(); i += 4) h += w[i + 3] * sim::sin(w[i] * x + w[i + 1] * z + w[i + 2]);
        return h;
    }

    // Formen til hvert biom, i samme rekkefølge som BIOMES i src/sim/biomes.js.
    double orken(double m, double x, double z, double far) const {
        double h = m * 0.28;
        double wx = x + 60 * fbm(x * 0.004, z * 0.004, 2), wz = z + 60 * fbm(x * 0.004 + 9.1, z * 0.004 - 4.7, 2);
        double u = wx * 0.0058 + wz * 0.0021;
        double dune = 1 - std::fabs(sim::sin(u * M_PI + 0.6 * sim::sin(wz * 0.006)));
        double dunes = (dune * dune - 0.35) * 15 + fbm(x * 0.012, z * 0.012, 2) * 3.5;
        double big = fbm(x * 0.0016 + 40, z * 0.0016, 2) * 11;
        h += (dunes + big) * (0.6 + 0.4 * smooth(0, 1, std::fabs(fbm(x * 0.002 + 3, z * 0.002, 2)) * 3));
        double mask = fbm(x * 0.00125 + 7.3, z * 0.00125 - 2.1, 3);
        double t = smooth(0.14 - 0.06 * far, 0.2 - 0.06 * far, mask);
        if (t > 0) {
            double top = 42 + 22 * smooth(0.2, 0.45, mask) + 30 * far;
            double plateau = roundJS(top / 11) * 11 + fbm(x * 0.02, z * 0.02, 2) * 1.2;
            h = h + (plateau - h) * t;
        }
        return h;
    }
    double strand(double x, double z, double broad, double far, double land) const {
        double knoll = std::max(0.0, fbm(x * 0.0035 + 7.1, z * 0.0035 - 3.3, 2)) * 22 * land;
        double island = std::max(0.0, fbm(x * 0.0065 - 11.9, z * 0.0065 + 5.2, 2) - 0.12) * 60;
        return water - base + 1.5 + broad * 11 + knoll + island - far * 6;
    }
    double vulkan(double x, double z, double broad, double far) const {
        double wx = x + 45 * fbm(x * 0.005 + 3.1, z * 0.005 - 8.2, 2), wz = z + 45 * fbm(x * 0.005 - 6.4, z * 0.005 + 1.9, 2);
        double slabs = fbm(x * 0.022, z * 0.022, 3);
        double h = 4.5 + broad * 5 + slabs * 2.2 + 1.6 * sim::tanh(slabs * 7);
        double mask = smooth(0.02 - 0.12 * far, 0.34, fbm(x * 0.0021 + 11.3, z * 0.0021 + 4.4, 2));
        double ridge = ridged(wx * 0.0052, wz * 0.0052, 5), wall = ridged(x * 0.0017, z * 0.0017, 4);
        h += mask * ridge * ridge * (62 + 120 * far) + far * (18 + 60 * (wall * wall));
        double course = std::fabs(fbm(wx * 0.0027 + 21.7, wz * 0.0027 - 13.9, 2));
        double width = 0.035 + 0.05 * smooth(-0.1, 0.45, fbm(x * 0.003 - 17, z * 0.003 + 29, 2));
        double channel = (1 - smooth(width, width + 0.05, course)) * (1 - 0.8 * mask);
        h += (-5 - h) * channel;
        return water - base + h;
    }
    double host(double x, double z, double broad, double far) const {
        double v = sim::sin(x * 0.0083 + 1.3 * sim::sin(z * 0.0061 + 0.8)) * sim::cos(z * 0.0092 - 1.1 * sim::sin(x * 0.0055 - 2.1));
        double t = std::max(0.0, std::min(1.0, (v - 0.3) / 0.22)), field = t * t * (3 - 2 * t) * (1 - far);
        double h = -4 + broad * 17 + fbm(x * 0.0075, z * 0.0075, 3) * 12 * (1 - 0.8 * field) - 3 * field;
        h += far * (30 + 210 * sim::pow(ridged(x * 0.00085 + 3.7, z * 0.00085 - 1.9, 4), 1.7) + 40 * fbm(x * 0.0031, z * 0.0031, 3));
        double basin = fbm(x * 0.0036 - 14.2, z * 0.0036 + 8.8, 2);
        return h + (water - base - 4 - h) * smooth(0.2, 0.34, basin) * (1 - far);
    }
    double hash(int i, int j, int k) const {
        uint32_t h = (uint32_t)wrap32((double)(int)((uint32_t)i * 374761393u ^ (uint32_t)j * 668265263u ^ (uint32_t)k * 1440662683u) + salt);
        h = (h ^ (h >> 13)) * 1274126177u;
        h = (h ^ (h >> 15)) * 1911520717u;
        return (h ^ (h >> 16)) / 4294967296.0;
    }
    double craters(double x, double z) const {
        static constexpr struct { double cell, r0, r1, share, depth, rim; } LEVELS[] = {
            { 460, 80, 165, 0.6, 0.2, 0.085 }, { 150, 24, 58, 0.72, 0.27, 0.09 }, { 52, 8, 21, 0.74, 0.3, 0.12 },
        };
        double h = 0;
        for (int k = 0; k < 3; k++) {
            auto &l = LEVELS[k];
            int ci = (int)std::floor(x / l.cell), cj = (int)std::floor(z / l.cell);
            for (int i = ci - 1; i <= ci + 1; i++) for (int j = cj - 1; j <= cj + 1; j++) {
                if (hash(i, j, k * 5) > l.share) continue;
                double u = hash(i, j, k * 5 + 1), r = l.r0 + (l.r1 - l.r0) * u * u;
                double dx = x - (i + 0.2 + 0.6 * hash(i, j, k * 5 + 2)) * l.cell, dz = z - (j + 0.2 + 0.6 * hash(i, j, k * 5 + 3)) * l.cell;
                double t = std::sqrt(dx * dx + dz * dz) / r;
                if (t > 1.9) continue;
                double e = (t - 1) / 0.16, q = t / 0.17;
                double bowl = t < 1 ? -l.depth * std::min(1.0, (1 - t * t) * 1.5) : 0;
                double edge = l.rim * (t < 1 ? sim::exp(-(e * e)) : sim::pow((1.9 - t) / 0.9, 2.6));
                double peak = k < 1 ? 0.09 * sim::exp(-(q * q)) : 0;
                h += (bowl + edge + peak) * r;
            }
        }
        return h;
    }
    double mane(double m, double x, double z, double far) const {
        double plain = fbm(x * 0.0035, z * 0.0035, 2) * 9 + fbm(x * 0.021 + 5, z * 0.021, 2) * 1.6;
        double massif = std::max(0.0, fbm(x * 0.0019 + 11, z * 0.0019 - 4, 4) + 0.32);
        return m * (0.16 + 0.24 * far) + far * (15 + 175 * massif) + plain + craters(x, z);
    }
    double by(double x, double z, double far) const {
        double v = (z - cz) * side - hz + 14 * sim::sin(x * 0.011 + sway);
        double harbour = smooth(44, 53, v) * (1 - smooth(290, 300, v));
        double cut = (1 - smooth(10, 15, std::fabs(x - cx - canal * hx - 18 * sim::sin(z * 0.012 + sway)))) * smooth(-2 * hz - 300, -2 * hz - 280, v);
        double street = std::max(1.2, water - base + 5) + fbm(x * 0.004, z * 0.004, 2) * 2 + far * 3;
        return street + (water - base - 9 - street) * std::max(harbour, cut);
    }

    double mountain(double x, double z) const {
        double wx = x + 90 * fbm(x * 0.0019, z * 0.0019, 2), wz = z + 90 * fbm(x * 0.0019 + 31.7, z * 0.0019 - 12.3, 2);
        double broad = waves(peaks, wx, wz) / 1.5;
        double far = smooth(reach, reach + 1100, sim::hypot(x - cx, z - cz));
        double land = smooth(-0.55, 0.35, broad);
        double m = 0;
        int b = (int)biome;
        if (b == 0 || b == 1 || b == 2 || b == 6) { // de andre formene bruker ikke fjellet
            double ridge = ridged(wx * 0.0024, wz * 0.0024, 6);
            m = broad * amp + (ridge - 0.3) * (45 + 150 * far) * land + far * 75 * land;
            m += fbm(x * 0.017, z * 0.017, 3) * (2.5 + 4 * land);
        }
        switch (b) {
            case 1: m = orken(m, x, z, far); break;
            case 2: m = m + fbm(x * 0.0065 + 11.3, z * 0.0065 - 4.1, 2) * 7 * land; break;
            case 3: m = strand(x, z, broad, far, land); break;
            case 4: m = vulkan(x, z, broad, far); break;
            case 5: m = host(x, z, broad, far); break;
            case 6: m = mane(m, x, z, far); break;
            case 7: m = by(x, z, far); break;
        }
        return base + m + crag * sim::tanh(m / 9) + std::max(0.0, m - 25) * 0.5;
    }
    double terrain(double x, double z, double r, double c, double d, double factor) const {
        double h = r + waves(bumps, x, z) * factor;
        if (c < 0.001) return h;
        double t = std::max(0.0, d - cliffIn), off = mountain(x, z) - r;
        double A = off > 0 ? 8 + up * t : 4 + down * t, held = A * sim::tanh(off / A);
        double free = smooth(MARGIN - 75, MARGIN - 12, d);
        return h + (held + (off - held) * free) * c;
    }
    double ground(const float *h, double x, double z) const {
        double fx = (x - x0) / CELL, fz = (z - z0) / CELL, ix = roundJS(fx), iz = roundJS(fz);
        if (!(ix >= 1 && iz >= 1 && ix < nx - 1 && iz < nz - 1)) return terrain(x, z, base, 1, 1e4, 1);
        double u = fx - ix, v = fz - iz;
        double a0 = 0.5 * (0.5 - u) * (0.5 - u), a2 = 0.5 * (0.5 + u) * (0.5 + u), a1 = 1 - a0 - a2;
        double b0 = 0.5 * (0.5 - v) * (0.5 - v), b2 = 0.5 * (0.5 + v) * (0.5 + v), b1 = 1 - b0 - b2;
        const float *q = h + (long)ix + (long)iz * nx;
        return b0 * (a0 * q[-nx - 1] + a1 * q[-nx] + a2 * q[-nx + 1]) + b1 * (a0 * q[-1] + a1 * q[0] + a2 * q[1]) + b2 * (a0 * q[nx - 1] + a1 * q[nx] + a2 * q[nx + 1]);
    }
    double sample(const float *f, double x, double z, double fallback) const {
        double fx = (x - x0) / CELL, fz = (z - z0) / CELL;
        if (fx < 0 || fz < 0 || fx >= nx - 1 || fz >= nz - 1) return fallback;
        int ix = (int)fx, iz = (int)fz;
        double u = fx - ix, v = fz - iz;
        const float *q = f + ix + (long)iz * nx;
        double top = q[0] * (1 - u) + q[1] * u, bot = q[nx] * (1 - u) + q[nx + 1] * u;
        return top * (1 - v) + bot * v;
    }
};

const double *doubles(const Bytes &b) { return (const double *)b.data; }
const float *floats(const Bytes &b) { return (const float *)b.data; }
template <class T> std::vector<T> copy(const Bytes &b) { return { (const T *)b.data, (const T *)(b.data + b.size) }; }

World world; // terrenget til den siste banen (terrain.js holder rede på hvilken det er)

// Vektoren med lengde 1 (Vector3.normalize).
inline void unit(float *o, double x, double y, double z) {
    const double l = std::sqrt(x * x + y * y + z * z), k = 1 / (l ? l : 1);
    o[0] = x * k; o[1] = y * k; o[2] = z * k;
}

// Radene fordeles på kjernene.
template <class F> void rows(int n, F f) {
    dispatch_apply(n, DISPATCH_APPLY_AUTO, ^(size_t i) { f((int)i); });
}

// Nærmeste banepunkt for hver node (nearestPoints i terrain.js, med samme fremgangsmåte: svaret kan ellers bli et annet punkt).
struct TrackPoint { double x, z, nx, nz, tx, tz, hw; };
std::vector<int> nearestPoints(const TrackPoint *pt, int count, double x0, double z0, int nx, int nz) {
    constexpr int COARSE = 3;
    const double cell = CELL * COARSE;
    const int mx = (nx + COARSE - 1) / COARSE + 1, mz = (nz + COARSE - 1) / COARSE + 1;
    std::vector<int> near(mx * mz, -1), out(nx * nz);
    auto d2 = [&](int i, double x, double z) { return (pt[i].x - x) * (pt[i].x - x) + (pt[i].z - z) * (pt[i].z - z); };
    auto walk = [&](int i, double x, double z) {
        double d = d2(i, x, z);
        int best = i;
        for (;;) { int j = best + 1 == count ? 0 : best + 1; double e = d2(j, x, z); if (e >= d) break; best = j; d = e; }
        if (best != i) return best;
        for (;;) { int j = best == 0 ? count - 1 : best - 1; double e = d2(j, x, z); if (e >= d) break; best = j; d = e; }
        return best;
    };
    for (int i = 0; i < count; i++) {
        double cx = roundJS((pt[i].x - x0) / cell), cz = roundJS((pt[i].z - z0) / cell), x = x0 + cx * cell, z = z0 + cz * cell;
        int k = (int)cx + (int)cz * mx;
        if (near[k] < 0 || d2(i, x, z) < d2(near[k], x, z)) near[k] = i;
    }
    auto visit = [&](int ix, int iz, int dir) {
        double x = x0 + ix * cell, z = z0 + iz * cell;
        int &here = near[ix + iz * mx], best = here;
        double d = best < 0 ? INFINITY : d2(best, x, z);
        for (int n = 0; n < 4; n++) {
            int jx = n == 0 || n == 2 ? ix - dir : n == 3 ? ix + dir : ix, jz = n ? iz - dir : iz;
            if (jx < 0 || jz < 0 || jx >= mx || jz >= mz) continue;
            int i = near[jx + jz * mx];
            if (i < 0 || i == best || d2(i, x, z) > d + 400) continue;
            int j = walk(i, x, z);
            double e = d2(j, x, z);
            if (e < d) { best = j; d = e; }
        }
        here = best;
    };
    for (int iz = 0; iz < mz; iz++) for (int ix = 0; ix < mx; ix++) visit(ix, iz, 1);
    for (int iz = mz - 1; iz >= 0; iz--) for (int ix = mx - 1; ix >= 0; ix--) visit(ix, iz, -1);
    for (int iz = 0; iz < mz; iz++) for (int ix = 0; ix < mx; ix++) visit(ix, iz, 1);
    int *o = out.data();
    const int *from = near.data();
    rows(nz, [&](int iz) {
        for (int ix = 0; ix < nx; ix++) {
            double x = x0 + ix * CELL, z = z0 + iz * CELL, d = INFINITY;
            int q = ix / COARSE + iz / COARSE * mx, best = -1;
            for (int n = 0; n < 4; n++) {
                int i = from[q + (n & 1) + (n >> 1) * mx];
                if (i == best) continue;
                double e = d2(i, x, z);
                if (e < d) { best = i; d = e; }
            }
            o[ix + iz * nx] = walk(best, x, z);
        }
    });
    return out;
}

// Avstanden til nærmeste av punktene { x, z }, høyst reach (splat i terrain.js).
std::vector<float> splat(const Bytes &points, double reach, double x0, double z0, int nx, int nz) {
    std::vector<float> out((size_t)nx * nz, (float)(reach * reach));
    const int r = (int)std::ceil(reach / CELL);
    const double *p = doubles(points);
    for (size_t i = 0; i < points.size / 16; i++, p += 2) {
        int cx = (int)roundJS((p[0] - x0) / CELL), cz = (int)roundJS((p[1] - z0) / CELL);
        for (int iz = std::max(0, cz - r); iz <= std::min(nz - 1, cz + r); iz++) for (int ix = std::max(0, cx - r); ix <= std::min(nx - 1, cx + r); ix++) {
            double a = x0 + ix * CELL - p[0], b = z0 + iz * CELL - p[1], d = a * a + b * b;
            float &o = out[ix + (size_t)iz * nx];
            if (d < o) o = d;
        }
    }
    for (float &o : out) o = std::sqrt((double)o);
    return out;
}

} // namespace

void installWorld(JSContextRef c, JSObjectRef n) {
    // Rutenettet rundt banen (buildGrid). box = x0, z0, nx, nz. Bare de fire regneartene og kvadratrot, så svaret er alltid likt.
    def<[](Bytes points, Bytes profile, Bytes bank, Bytes flatAt, Bytes cutAt, Bytes box, double cliffIn, Bytes dist, Bytes road, Bytes cliff, Bytes clear, Bytes factor) {
        constexpr double SPACING = 2, CUT_REACH = 34, FLAT_REACH = 26;
        const TrackPoint *pt = (const TrackPoint *)points.data;
        const int count = (int)(points.size / sizeof(TrackPoint)), nx = (int)doubles(box)[2], nz = (int)doubles(box)[3];
        const double x0 = doubles(box)[0], z0 = doubles(box)[1], *bk = doubles(bank);
        const float *pr = floats(profile);
        const auto near = nearestPoints(pt, count, x0, z0, nx, nz);
        const auto flat = splat(flatAt, FLAT_REACH, x0, z0, nx, nz), cut = splat(cutAt, CUT_REACH, x0, z0, nx, nz);
        float *D = (float *)dist.data, *R = (float *)road.data, *C = (float *)cliff.data, *K = (float *)clear.data, *F = (float *)factor.data;
        std::vector<uint8_t> loose((size_t)nx * nz);
        uint8_t *lo = loose.data();
        rows(nz, [&](int iz) {
            for (int ix = 0, k = iz * nx; ix < nx; ix++, k++) {
                const double x = x0 + ix * CELL, z = z0 + iz * CELL;
                const int i = near[k];
                const TrackPoint &p = pt[i];
                const double d = std::sqrt((p.x - x) * (p.x - x) + (p.z - z) * (p.z - z));
                const double side = (x - p.x) * p.nx + (z - p.z) * p.nz < 0 ? -1 : 1;
                double along = 0;
                if (d < 60) { // alongFrom i track.js
                    double a = (x - p.x) * p.tx + (z - p.z) * p.tz;
                    const TrackPoint &q = pt[a > 0 ? (i + 1) % count : (i - 1 + count) % count];
                    double b = (x - q.x) * q.tx + (z - q.z) * q.tz;
                    along = a * b >= 0 ? std::max(-SPACING, std::min(SPACING, a)) : a / std::fabs(a - b) * SPACING;
                }
                const double f = i + along / SPACING + count, j = std::floor(f), u = f - j;
                const int i0 = (int)j % count, i1 = i0 + 1 == count ? 0 : i0 + 1;
                const double edge = p.hw + 2, tilt = side * std::min(d, edge) * (1 - smooth(edge, edge + 14, d));
                D[k] = d;
                R[k] = pr[i0] * (1 - u) + pr[i1] * u + (bk[i0] * (1 - u) + bk[i1] * u) * tilt;
                lo[k] = d > p.hw + 7 && d < 100 && ix && iz && ix < nx - 1 && iz < nz - 1;
                const double e = cut[k];
                C[k] = smooth(cliffIn, cliffIn + 28.5, d) * smooth(12, 32, e);
                K[k] = e < CUT_REACH ? std::min(d, e + 11 + 80 * smooth(16, CUT_REACH, e)) : d;
                F[k] = (0.22 + (1 - 0.22) * smooth(12, 45, d) * smooth(10, 32, e)) * smooth(10, FLAT_REACH, flat[k]);
            }
        });
        auto even = [&](int k) { R[k] = R[k] + (((double)R[k - 1] + R[k + 1] + R[k - nx] + R[k + nx]) / 4 - R[k]) * 1.5; };
        for (int pass = 0; pass < 8; pass++) {
            if (pass % 2) { for (int k = nx * nz - 1; k >= 0; k--) if (lo[k]) even(k); }
            else for (int k = 0; k < nx * nz; k++) if (lo[k]) even(k);
        }
    }>(c, n, "grid");
    // Terrenghøyden i alle nodene i rutenettet (fillNode). De andre funksjonene bruker denne banen til den neste kommer.
    // spec: tallene i samme rekkefølge som i terrain.js.
    def<[](Bytes spec, Bytes perm, Bytes gx, Bytes gz, Bytes bumps, Bytes peaks, Bytes road, Bytes cliff, Bytes dist, Bytes factor, Bytes out) {
        const double *s = doubles(spec);
        World &w = world;
        w = { s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7], s[8], s[9], s[10], s[11], (int)s[12], (int)s[13], s[14], s[15], s[16],
            copy<uint8_t>(perm), copy<float>(gx), copy<float>(gz), copy<double>(bumps), copy<double>(peaks) };
        w.side = w.noise(0.37, 0.61) > 0 ? 1 : -1;
        w.canal = (w.noise(3.71, 1.37) > 0 ? 1 : -1) * (0.4 + 0.2 * std::fabs(w.noise(9.13, 4.77)));
        w.sway = w.noise(5.21, 8.43) * 6;
        w.salt = std::floor((w.noise(0.37, 0.61) + w.noise(7.23, 3.41)) * 1e8);
        const float *r = floats(road), *cl = floats(cliff), *d = floats(dist), *fa = floats(factor);
        float *h = (float *)out.data;
        rows(w.nz, [&](int iz) {
            for (int ix = 0, k = iz * w.nx; ix < w.nx; ix++, k++) {
                double y = w.terrain(w.x0 + ix * CELL, w.z0 + iz * CELL, r[k], cl[k], d[k], fa[k]);
                h[k] = std::isfinite(y) ? y : r[k];
            }
        });
    }>(c, n, "terrain");
    // groundHeight og roadDistance for alle kryssene mellom xs og zs.
    def<[](Bytes h, Bytes clear, Bytes xs, Bytes zs, Bytes height, Bytes away) {
        const double *X = doubles(xs), *Z = doubles(zs);
        double *y = (double *)height.data, *d = (double *)away.data;
        const int nx = (int)(xs.size / 8);
        rows((int)(zs.size / 8), [&](int iz) {
            for (int ix = 0, k = iz * nx; ix < nx; ix++, k++) {
                y[k] = world.ground(floats(h), X[ix], Z[iz]);
                d[k] = world.sample(floats(clear), X[ix], Z[iz], 999);
            }
        });
    }>(c, n, "heights");
    // Høyden i ett punkt utenfor rutenettet.
    def<[](double x, double z) -> double { return world.terrain(x, z, world.base, 1, 1e4, 1); }>(c, n, "far");
    // tileNoise: lat er de tilfeldige tallene til alle oktavene etter hverandre.
    def<[](Bytes out, int size, Bytes lat, List<int> cells, Bytes amps) {
        std::vector<const float *> at(cells.n);
        const float *l = floats(lat);
        for (size_t i = 0; i < cells.n; i++) { at[i] = l; l += cells.data[i] * cells.data[i]; }
        float *o = (float *)out.data;
        rows(size, [&](int y) {
            for (size_t q = 0; q < at.size(); q++) {
                int n = cells.data[q];
                double amp = doubles(amps)[q], fy = (double)y / size * n;
                int iy = (int)fy;
                double v = fy - iy, sv = v * v * (3 - 2 * v);
                const float *r0 = at[q] + iy % n * n, *r1 = at[q] + (iy + 1) % n * n;
                float *row = o + (size_t)y * size;
                for (int x = 0; x < size; x++) {
                    double fx = (double)x / size * n;
                    int i = (int)fx, i0 = i % n, i1 = (i + 1) % n;
                    double u = fx - i, su = u * u * (3 - 2 * u);
                    double top = r0[i0] + ((double)r0[i1] - r0[i0]) * su, bot = r1[i0] + ((double)r1[i1] - r1[i0]) * su;
                    row[x] = row[x] + (top + (bot - top) * sv) * amp;
                }
            }
        });
    }>(c, n, "tileNoise");
    // De tyngste løkkene i three.js (se src/tv/kernels.js), i samme rekkefølge som der.
    // BufferGeometry.computeVertexNormals. index kan være Uint16, Uint32 eller tom.
    def<[](Bytes pos, Bytes index, Bytes out) {
        const float *p = floats(pos);
        float *n = (float *)out.data;
        const size_t count = index.data ? index.size / index.unit : pos.size / 12;
        auto at = [&](size_t i) -> size_t { return 3 * (!index.data ? i : index.unit == 2 ? ((const uint16_t *)index.data)[i] : ((const uint32_t *)index.data)[i]); };
        memset(n, 0, out.size);
        for (size_t i = 0; i + 2 < count; i += 3) {
            const size_t a = at(i), b = at(i + 1), d = at(i + 2);
            const double bx = p[b], by = p[b + 1], bz = p[b + 2];
            const double cx = p[d] - bx, cy = p[d + 1] - by, cz = p[d + 2] - bz, ax = p[a] - bx, ay = p[a + 1] - by, az = p[a + 2] - bz;
            const double x = cy * az - cz * ay, y = cz * ax - cx * az, z = cx * ay - cy * ax;
            if (!index.data) { for (size_t v : { a, b, d }) { n[v] = x; n[v + 1] = y; n[v + 2] = z; } continue; }
            for (size_t v : { a, b, d }) { n[v] = n[v] + x; n[v + 1] = n[v + 1] + y; n[v + 2] = n[v + 2] + z; }
        }
        for (size_t i = 0; i + 2 < out.size / 4; i += 3) unit(n + i, n[i], n[i + 1], n[i + 2]);
    }>(c, n, "vertexNormals");
    // BufferAttribute.applyMatrix4 (16 tall) og applyNormalMatrix (9 tall).
    def<[](Bytes array, Bytes matrix) {
        float *p = (float *)array.data, *end = p + array.size / 4;
        const double *e = doubles(matrix);
        if (matrix.size == 72) {
            for (; p + 2 < end; p += 3) {
                const double x = p[0], y = p[1], z = p[2];
                unit(p, e[0] * x + e[3] * y + e[6] * z, e[1] * x + e[4] * y + e[7] * z, e[2] * x + e[5] * y + e[8] * z);
            }
        } else for (; p + 2 < end; p += 3) {
            const double x = p[0], y = p[1], z = p[2], w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
            p[0] = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
            p[1] = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
            p[2] = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
        }
    }>(c, n, "transform");
    // BufferGeometry.toNonIndexed: verdiene (size per hjørne) i rekkefølgen indeksen gir.
    def<[](Bytes from, Bytes index, int size, Bytes to) {
        const float *f = floats(from);
        float *o = (float *)to.data;
        for (size_t i = 0; i < index.size / index.unit; i++, o += size) {
            const size_t v = index.unit == 2 ? ((const uint16_t *)index.data)[i] : ((const uint32_t *)index.data)[i];
            for (int k = 0; k < size; k++) o[k] = f[v * size + k];
        }
    }>(c, n, "pick");
    // BufferGeometry.computeBoundingSphere: out = midtpunkt og radius.
    def<[](Bytes pos, Bytes out) {
        const float *p = floats(pos), *end = p + pos.size / 4;
        double *o = (double *)out.data, lo[3] = { INFINITY, INFINITY, INFINITY }, hi[3] = { -INFINITY, -INFINITY, -INFINITY }, far = 0;
        for (const float *q = p; q + 2 < end; q += 3) for (int k = 0; k < 3; k++) { lo[k] = std::min(lo[k], (double)q[k]); hi[k] = std::max(hi[k], (double)q[k]); }
        for (int k = 0; k < 3; k++) o[k] = lo[0] > hi[0] ? 0 : (lo[k] + hi[k]) * 0.5;
        for (const float *q = p; q + 2 < end; q += 3) {
            const double x = o[0] - q[0], y = o[1] - q[1], z = o[2] - q[2];
            far = std::max(far, x * x + y * y + z * z);
        }
        o[3] = std::sqrt(far);
    }>(c, n, "bounds");
    // InstancedMesh.computeBoundingSphere: kula rundt alle instansene av en geometri med kula `ball`.
    def<[](Bytes matrices, int count, Bytes ball, Bytes out) {
        const float *e = floats(matrices);
        const double *b = doubles(ball);
        double *o = (double *)out.data, r = -1;
        double cx = 0, cy = 0, cz = 0;
        auto add = [&](double x, double y, double z) { // Sphere.expandByPoint
            const double dx = x - cx, dy = y - cy, dz = z - cz, l2 = dx * dx + dy * dy + dz * dz;
            if (l2 <= r * r) return;
            const double l = std::sqrt(l2), d = (l - r) * 0.5, k = d / l;
            cx += dx * k; cy += dy * k; cz += dz * k;
            r += d;
        };
        for (int i = 0; i < count; i++, e += 16) {
            const double w = 1 / ((double)e[3] * b[0] + (double)e[7] * b[1] + (double)e[11] * b[2] + e[15]);
            double at[3], scale = 0;
            for (int k = 0; k < 3; k++) at[k] = ((double)e[k] * b[0] + (double)e[k + 4] * b[1] + (double)e[k + 8] * b[2] + e[k + 12]) * w;
            for (int k = 0; k < 12; k += 4) scale = std::max(scale, (double)e[k] * e[k] + (double)e[k + 1] * e[k + 1] + (double)e[k + 2] * e[k + 2]);
            const double q = b[3] * std::sqrt(scale);
            if (q < 0) continue;
            if (r < 0) { cx = at[0]; cy = at[1]; cz = at[2]; r = q; continue; }
            if (cx == at[0] && cy == at[1] && cz == at[2]) { r = std::max(r, q); continue; }
            double v[3] = { at[0] - cx, at[1] - cy, at[2] - cz }, l = std::sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]), k = 1 / (l ? l : 1);
            for (double &x : v) x = x * k * q;
            add(at[0] + v[0], at[1] + v[1], at[2] + v[2]);
            add(at[0] - v[0], at[1] - v[1], at[2] - v[2]);
        }
        o[0] = cx; o[1] = cy; o[2] = cz; o[3] = r;
    }>(c, n, "instanceBounds");
    // Builder.build i truckparts.js: finner like hjørner (14 tall hver). index får nummeret til hvert hjørne, first det første av hver
    // sort. Gir antallet.
    def<[](Bytes values, int count, Bytes index, Bytes first) -> int {
        const double *v = doubles(values);
        uint32_t *at = (uint32_t *)index.data, *fi = (uint32_t *)first.data;
        size_t size = 1;
        while (size < (size_t)count * 2 + 1) size *= 2;
        std::vector<int> table(size, -1), keys((size_t)count * 14);
        int found = 0;
        for (int i = 0; i < count; i++) {
            const int *key = &keys[(size_t)i * 14];
            uint32_t h = 17;
            for (int k = 0; k < 14; k++) {
                const int q = (int)roundJS(v[(size_t)i * 14 + k] * 1e4);
                keys[(size_t)i * 14 + k] = q;
                h = ((h ^ (uint32_t)q) * 0x01000193u) ^ (h >> 13);
            }
            size_t slot = (h ^ (h >> 15)) & (size - 1);
            for (; table[slot] >= 0; slot = (slot + 1) & (size - 1)) if (!memcmp(&keys[(size_t)fi[table[slot]] * 14], key, 56)) break;
            if (table[slot] < 0) { table[slot] = found; fi[found++] = i; }
            at[i] = table[slot];
        }
        return found;
    }>(c, n, "weld");
}
