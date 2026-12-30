// Web Audio oppå AVAudioEngine: nodene og parameterne spillet bruker (src/sound.js, engine-sound.js og music.js).
// JS-tråden lager noder og sender endringer i en kø. Lydtråden eier grafen: den tar køen først i hver blokk og regner så ut
// 128 prøver om gangen, bakover fra utgangen. Lydtråden venter aldri på JS, så et tungt bilde gir ikke hakk i lyden, og den
// ber ikke om minne: alt lages og slettes av JS-tråden. tests/lyd sammenligner resultatet med Chrome.
#import <Accelerate/Accelerate.h>
#if TARGET_OS_TV
#import <AVFoundation/AVFoundation.h>
#endif
#include <atomic>
#include <algorithm>
#include <cfenv>
#include <functional>
#include <memory>
#include <mutex>
#include <unordered_map>
#include "JSKit.h"
#include "Motor.h"

using namespace js;

namespace audio {

constexpr int N = 128; // prøver per blokk
double rate = 48000;
std::atomic<uint64_t> played{ 0 }; // prøver spilt
uint64_t frame = 0; // starten på blokka som regnes ut nå (bare lydtråden)
double now() { return frame / rate; }
// Første prøve i blokka som er på eller etter tidspunktet t.
int index(double t) { return (int)std::min<double>(N, std::max(0.0, ceil(t * rate - frame - 1e-6))); }

struct Block { float ch[2][N]; bool stereo = false; bool silent = true; };

struct Node;

// Et tall som kan endres over tid, og som andre noder kan svinge.
struct Param {
    enum Kind { Set, Linear, Exponential, Target };
    struct Event { Kind kind; double t; float v; double tau; };
    std::vector<Event> events;
    std::vector<Node *> inputs;
    float low, high;
    double value; // nå, uten nodene som svinger den
    double from, fromAt = -1; // der den siste hendelsen satte den
    bool targeting = false; // er på vei mot goal
    float goal = 0; double tau = 0;
    float buf[N];

    Param(float v, float low = -3.4e38f, float high = 3.4e38f) : low(low), high(high), value(v), from(v) { events.reserve(6); inputs.reserve(2); }

    void jump(double v) { value = from = v; fromAt = now(); targeting = false; }
    void add(Event e) {
        settle(now()); // en node som er stille regnes ikke ut, og da skal ikke hendelsene hope seg opp
        if (fromAt < 0) fromAt = now();
        size_t i = events.size();
        while (i && events[i - 1].t > e.t) i--;
        events.insert(events.begin() + i, e);
    }
    void cancel(double t) { std::erase_if(events, [t](const Event &e) { return e.t >= t; }); }

    double toward(double t) const { return goal + (from - goal) * exp((fromAt - t) / tau); }
    // Tar hendelsene som har skjedd ved tidspunktet t.
    void settle(double t) {
        while (!events.empty() && events.front().t <= t + 1e-6 / rate) {
            Event e = events.front();
            events.erase(events.begin());
            if (targeting) value = toward(std::max(e.t, fromAt));
            // En endring som kom for sent, begynner nå (som i nettleseren).
            double at = e.kind == Target ? std::max(e.t, now()) : e.t;
            targeting = e.kind == Target && e.tau > 0 && e.v != value;
            if (targeting) { goal = e.v; tau = e.tau; } else value = e.v;
            from = value;
            fromAt = at;
        }
    }
    // Verdiene gjennom blokka. true: alle er like (da er bare den første regnet ut).
    bool run();
};

struct Node {
    std::vector<Node *> inputs, outputs;
    std::vector<Param *> drives; // parametere noden svinger
    Param *params[5] = {};
    uint64_t done = UINT64_MAX;
    Block out;
    bool held = true; // JS har den ennå
    bool gone = false; // tatt ut av grafen
    bool mono = false; // blander inngangen til én kanal
    Node() { inputs.reserve(16); outputs.reserve(4); drives.reserve(2); }
    virtual ~Node() = default;
    virtual void render(const Block &in) = 0;
    virtual bool sourcing() const { return false; } // spiller, eller skal gjøre det
    virtual bool muted() { return false; } // utgangen er stille uansett hva som kommer inn

    const Block &pull() {
        if (done == frame) return out; // også når grafen går i ring (ekkoet): da brukes forrige blokk, som i Chrome
        done = frame;
        if (muted()) { quiet(); return out; }
        Block sum;
        const Block *in = &mix(inputs, sum);
        if (mono && in->stereo) { vDSP_vasm(in->ch[0], 1, in->ch[1], 1, &half, sum.ch[0], 1, N); sum.stereo = sum.silent = false; in = &sum; }
        render(*in);
        return out;
    }
    static constexpr float half = 0.5f;
    // Summen av nodene. Er det bare lyd fra én, brukes den som den er, ellers legges de sammen i `sum`.
    static const Block &mix(const std::vector<Node *> &from, Block &sum) {
        const Block *only = &sum;
        for (Node *n : from) {
            const Block &b = n->pull();
            if (b.silent) continue;
            if (only->silent) { only = &b; continue; }
            bool stereo = only->stereo || b.stereo;
            if (stereo) vDSP_vadd(only->ch[only->stereo], 1, b.ch[b.stereo], 1, sum.ch[1], 1, N);
            vDSP_vadd(only->ch[0], 1, b.ch[0], 1, sum.ch[0], 1, N);
            sum.stereo = stereo; sum.silent = false;
            only = &sum;
        }
        return *only;
    }
    void quiet() { out.silent = true; out.stereo = false; }
    void loud(bool stereo) { out.silent = false; out.stereo = stereo; }
};

bool Param::run() {
    for (int i = 0; i < N;) {
        double t = now() + i / rate;
        settle(t);
        const Event *next = events.empty() ? nullptr : &events.front();
        int end = next ? std::max(i + 1, index(next->t)) : N;
        if (next && (next->kind == Linear || next->kind == Exponential)) {
            if (targeting) { from = value = toward(t); fromAt = t; targeting = false; }
            double span = std::max(next->t - fromAt, 1 / rate), k = std::max(0.0, t - fromAt) / span, d = 1 / (rate * span);
            if (next->kind == Linear) for (; i < end; i++, k += d) buf[i] = value = from + (next->v - from) * k;
            else if (from * next->v > 0) { double x = from * pow(next->v / from, k), r = pow(next->v / from, d); for (; i < end; i++, x *= r) buf[i] = value = x; }
            else for (value = from; i < end; i++) buf[i] = value;
        } else if (targeting) {
            double left = toward(t) - goal, r = exp(-1 / (tau * rate));
            for (; i < end; i++, left *= r) buf[i] = goal + left;
            value = goal + left;
            if (fabs(left) < 1e-6 * std::max(1.0, fabs((double)goal))) { value = from = goal; targeting = false; }
        } else if (!i && end == N && inputs.empty()) {
            buf[0] = std::min<double>(high, std::max<double>(low, value));
            return true;
        } else for (; i < end; i++) buf[i] = value;
    }
    if (!inputs.empty()) {
        Block sum;
        const Block &in = Node::mix(inputs, sum);
        if (!in.silent) for (int i = 0; i < N; i++) buf[i] += in.stereo ? (in.ch[0][i] + in.ch[1][i]) * 0.5f : in.ch[0][i];
    }
    vDSP_vclip(buf, 1, &low, &high, buf, 1, N);
    return false;
}

struct Gain : Node {
    Param gain{ 1 };
    bool flat = false;
    Gain() { params[0] = &gain; }
    // Et lag som er skrudd ned til null, trenger ikke det som ligger foran (støylagene til motorene er det meste av tiden stille).
    bool muted() override { return (flat = gain.run()) && gain.buf[0] == 0; }
    void render(const Block &in) override {
        if (in.silent) return quiet();
        loud(in.stereo);
        for (int c = 0; c <= in.stereo; c++) {
            if (flat) vDSP_vsmul(in.ch[c], 1, gain.buf, out.ch[c], 1, N);
            else vDSP_vmul(in.ch[c], 1, gain.buf, 1, out.ch[c], 1, N);
        }
    }
};

// Kilder som starter og stopper til avtalt tid.
struct Source : Node {
    double start = INFINITY, stop = INFINITY;
    bool ended = false;
    int id = 0; // meldes tilbake til JS når den er ferdig
    bool sourcing() const override { return !ended && start != INFINITY; }
    // Delen av blokka der kilden spiller. false: ikke noe av den.
    int first, last;
    bool active() {
        if (start == INFINITY || ended) return false;
        first = index(start); last = index(stop);
        if (last < N) ended = true;
        if (first >= last) return false;
        loud(false);
        memset(out.ch, 0, sizeof out.ch);
        return true;
    }
};

// Én runde av bølgen, med færre deltoner jo lysere tonen er: tre tabeller per oktav, og to nabotabeller blandes, som i Chrome.
constexpr int WAVE = 4096, WAVE_LOG = 12;
FFTSetup fft() { static FFTSetup s = vDSP_create_fftsetup(WAVE_LOG, kFFTRadix2); return s; }
struct Wave {
    std::vector<std::vector<float>> tables;
    std::vector<int> range; // hvilken tabell hvert trinn bruker (trinn med de samme deltonene deler)
};
std::shared_ptr<Wave> makeWave(const std::vector<float> &re, const std::vector<float> &im) {
    auto w = std::make_shared<Wave>();
    int size = (int)std::min<size_t>({ re.size(), im.size(), WAVE / 2 }), before = -1;
    float peak = 0;
    for (int k = 0; k <= 33; k++) {
        int top = std::min(size - 1, (int)(WAVE / 2 * exp2(-k / 3.0)));
        if (top != before) {
            std::vector<float> t(WAVE + 1), a(WAVE / 2), b(WAVE / 2);
            for (int h = 1; h <= top; h++) { a[h] = re[h]; b[h] = -im[h]; }
            DSPSplitComplex z{ a.data(), b.data() };
            vDSP_fft_zrip(fft(), &z, 1, WAVE_LOG, FFT_INVERSE);
            vDSP_ztoc(&z, 1, (DSPComplex *)t.data(), 2, WAVE / 2);
            t[WAVE] = t[0];
            if (!peak) vDSP_maxmgv(t.data(), 1, &peak, WAVE);
            if (peak) vDSP_vsdiv(t.data(), 1, &peak, t.data(), 1, WAVE + 1);
            w->tables.push_back(std::move(t));
            before = top;
        }
        w->range.push_back((int)w->tables.size() - 1);
    }
    return w;
}
// Formene med navn, som rekker av deltoner.
std::shared_ptr<Wave> shape(const std::string &type) {
    static std::unordered_map<std::string, std::shared_ptr<Wave>> all;
    auto &w = all[type];
    if (w) return w;
    int n = type == "sine" ? 2 : WAVE / 2;
    std::vector<float> re(n), im(n);
    for (int h = 1; h < n; h++) {
        double k = 2 / (M_PI * h);
        im[h] = type == "square" ? (h % 2 ? 2 * k : 0) : type == "sawtooth" ? (h % 2 ? k : -k) : type == "triangle" ? (h % 2 ? 8 * sin(M_PI * h / 2) / (M_PI * M_PI * h * h) : 0) : 1;
    }
    return w = makeWave(re, im);
}

struct Oscillator : Source {
    Param frequency{ 440, -24000, 24000 }, detune{ 0 };
    std::shared_ptr<Wave> wave = shape("sine");
    double phase = 0;
    bool begun = false;
    Oscillator() { params[0] = &frequency; params[1] = &detune; }
    void render(const Block &) override {
        if (!active()) return quiet();
        bool a = frequency.run(), b = detune.run();
        double bend = b ? exp2(detune.buf[0] / 1200) : 1;
        double f0 = fabs(frequency.buf[0]) * (b ? bend : exp2(detune.buf[0] / 1200));
        double step = std::min(33.0, std::max(0.0, 1 + 3 * log2(std::max(1.0, f0) / (rate / WAVE))));
        int low = (int)step;
        const float *x = wave->tables[wave->range[low]].data(), *y = wave->tables[wave->range[std::min(33, low + 1)]].data();
        float blend = x == y ? 0 : step - low;
        double fixed = frequency.buf[0] * bend / rate;
        if (!begun) { begun = true; phase = std::max(0.0, frame + first - start * rate) * fixed; } // starten kan ligge mellom to prøver
        for (int i = first; i < last; i++) {
            double at = phase * WAVE;
            int k = (int)at;
            float u = at - k, v = x[k] + (x[k + 1] - x[k]) * u;
            if (blend) v += (y[k] + (y[k + 1] - y[k]) * u - v) * blend;
            out.ch[0][i] = v;
            phase += a && b ? fixed : frequency.buf[a ? 0 : i] * (b ? bend : exp2(detune.buf[i] / 1200)) / rate;
            phase -= floor(phase);
        }
    }
};

struct Buffer { int channels, length; double rate; std::vector<std::vector<float>> data; };

struct BufferSource : Source {
    Param speed{ 1 }, detune{ 0 };
    std::shared_ptr<Buffer> buffer;
    bool loop = false, begun = false;
    double pos = 0, left = INFINITY; // plassen i bufferen, og hvor mye av den som er igjen å spille (i prøver)
    BufferSource() { params[0] = &speed; params[1] = &detune; }
    // Rette streker mellom prøvene og én fart per blokk, som i Chrome.
    void render(const Block &) override {
        if (!active()) return quiet();
        if (!buffer || !buffer->length) { ended = true; return quiet(); }
        speed.run(); detune.run();
        const Buffer &b = *buffer;
        const double step = std::max(0.0f, speed.buf[0]) * exp2(detune.buf[0] / 1200) * b.rate / rate, n = b.length;
        out.stereo = b.channels > 1;
        if (!begun) { begun = true; pos += std::max(0.0, frame + first - start * rate) * step; } // starten kan ligge mellom to prøver
        for (int i = first; i < last;) {
            if (loop) while (pos >= n) pos -= n;
            if (left <= 1e-6 || pos >= n) { ended = true; break; }
            double room = std::min(left, n - pos);
            int end = step > 0 ? (int)std::min<double>(last, i + ceil(room / step - 1e-6)) : last;
            end = std::max(end, i + 1);
            for (int c = 0; c <= out.stereo; c++) {
                const float *d = b.data[c].data();
                const float after = d[loop ? 0 : b.length - 1];
                double p = pos;
                for (int j = i; j < end; j++, p += step) {
                    int k = std::min(b.length - 1, (int)p);
                    float next = k + 1 < b.length ? d[k + 1] : after;
                    out.ch[c][j] = d[k] + (next - d[k]) * (float)(p - k);
                }
            }
            pos += step * (end - i);
            left -= step * (end - i);
            i = end;
        }
    }
};

struct Biquad : Node {
    enum Type { Lowpass, Highpass, Bandpass, Notch, Peaking, Lowshelf, Highshelf };
    static Type named(const std::string &s) {
        static const char *const names[] = { "lowpass", "highpass", "bandpass", "notch", "peaking", "lowshelf", "highshelf" };
        for (int i = 0; i < 7; i++) if (s == names[i]) return (Type)i;
        return Lowpass;
    }
    Param frequency{ 350, 0, 24000 }, Q{ 1 }, gain{ 0 }, detune{ 0 };
    Type type = Lowpass, lastType = Lowpass;
    double b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
    double z[2][2] = {};
    double lf = -1, lq = NAN, lg = NAN, damp = 1, A = 1;
    Biquad() { params[0] = &frequency; params[1] = &Q; params[2] = &gain; params[3] = &detune; }
    // Formlene fra Web Audio-standarden. Q er i desibel for lavpass og høypass.
    void design(double f, double q, double g) {
        if (q != lq || g != lg) { damp = pow(10, -q / 20); A = pow(10, g / 40); }
        else if (type == lastType && fabs(f - lf) <= 1e-6 * f) return;
        lf = f; lq = q; lg = g; lastType = type;
        double s, k, a0 = 1;
        __sincos(2 * M_PI * std::min(f, rate * 0.4999) / rate, &s, &k);
        const double al = s / (2 * std::max(1e-4, q)), ad = s / 2 * damp, r = s * M_SQRT2 * sqrt(A);
        switch (type) {
            case Lowpass: b0 = b2 = (1 - k) / 2; b1 = 1 - k; a0 = 1 + ad; a1 = -2 * k; a2 = 1 - ad; break;
            case Highpass: b0 = b2 = (1 + k) / 2; b1 = -(1 + k); a0 = 1 + ad; a1 = -2 * k; a2 = 1 - ad; break;
            case Bandpass: b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * k; a2 = 1 - al; break;
            case Notch: b0 = b2 = 1; b1 = a1 = -2 * k; a0 = 1 + al; a2 = 1 - al; break;
            case Peaking: b0 = 1 + al * A; b1 = a1 = -2 * k; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; break;
            case Lowshelf: b0 = A * (A + 1 - (A - 1) * k + r); b1 = 2 * A * (A - 1 - (A + 1) * k); b2 = A * (A + 1 - (A - 1) * k - r); a0 = A + 1 + (A - 1) * k + r; a1 = -2 * (A - 1 + (A + 1) * k); a2 = A + 1 + (A - 1) * k - r; break;
            case Highshelf: b0 = A * (A + 1 + (A - 1) * k + r); b1 = -2 * A * (A - 1 + (A + 1) * k); b2 = A * (A + 1 + (A - 1) * k - r); a0 = A + 1 - (A - 1) * k + r; a1 = 2 * (A - 1 - (A + 1) * k); a2 = A + 1 - (A - 1) * k - r; break;
        }
        a0 = 1 / a0; b0 *= a0; b1 *= a0; b2 *= a0; a1 *= a0; a2 *= a0;
    }
    void render(const Block &in) override {
        if (in.silent && fabs(z[0][0]) + fabs(z[0][1]) + fabs(z[1][0]) + fabs(z[1][1]) < 1e-6) { memset(z, 0, sizeof z); return quiet(); }
        bool ff = frequency.run(), fq = Q.run(), fg = gain.run(), fd = detune.run(), flat = ff && fq && fg && fd;
        loud(in.stereo || memcmp(z[0], z[1], sizeof z[0])); // venstre og høyre kan ha hver sin hale etter at inngangen ble mono
        for (int from = 0, count = flat ? N : 16; from < N; from += count) { // regnes om 8 ganger per blokk når det beveger seg
            double bend = detune.buf[fd ? 0 : from];
            design(frequency.buf[ff ? 0 : from] * (bend ? exp2(bend / 1200) : 1), Q.buf[fq ? 0 : from], gain.buf[fg ? 0 : from]);
            for (int c = 0; c <= out.stereo; c++) {
                double z1 = z[c][0], z2 = z[c][1];
                const float *x = in.ch[in.stereo ? c : 0];
                for (int i = from; i < from + count; i++) {
                    double v = in.silent ? 0 : x[i], y = b0 * v + z1;
                    z1 = b1 * v - a1 * y + z2;
                    z2 = b2 * v - a2 * y;
                    out.ch[c][i] = y;
                }
                z[c][0] = z1; z[c][1] = z2;
            }
            if (!out.stereo) memcpy(z[1], z[0], sizeof z[0]);
        }
    }
};

struct Panner : Node {
    Param pan{ 0, -1, 1 };
    Panner() { params[0] = &pan; }
    void render(const Block &in) override {
        if (in.silent) return quiet();
        bool flat = pan.run();
        loud(true);
        const float *a = in.ch[0], *b = in.ch[1];
        for (int from = 0, count = flat ? N : 8; from < N; from += count) { // vinkelen regnes ut hver åttende prøve, med rette streker mellom
            float p = pan.buf[from], l, r, l2, r2;
            weights(p, in.stereo, l, r);
            if (flat) { l2 = l; r2 = r; }
            else { int e = std::min(N - 1, from + count); weights(pan.buf[e], in.stereo, l2, r2); l2 = l + (l2 - l) * count / (e - from); r2 = r + (r2 - r) * count / (e - from); }
            const float dl = (l2 - l) / count, dr = (r2 - r) / count;
            for (int i = from; i < from + count; i++, l += dl, r += dr) {
                if (!in.stereo) { out.ch[0][i] = a[i] * l; out.ch[1][i] = a[i] * r; }
                else if (p <= 0) { out.ch[0][i] = a[i] + b[i] * l; out.ch[1][i] = b[i] * r; }
                else { out.ch[0][i] = a[i] * l; out.ch[1][i] = b[i] + a[i] * r; }
            }
        }
    }
    static void weights(float p, bool stereo, float &l, float &r) { __sincosf((stereo ? (p <= 0 ? p + 1 : p) : (p + 1) / 2) * (float)M_PI_2, &r, &l); }
};

struct Delay : Node {
    Param time;
    std::vector<float> line[2]; // lengden er en toerpotens
    size_t at = 0, mask;
    int idle = 1 << 30;
    explicit Delay(double most) : time(0, 0, most) {
        params[0] = &time;
        size_t n = 1024;
        while (n < most * rate + 2 * N) n *= 2;
        for (auto &l : line) l.resize(n);
        mask = n - 1;
    }
    void render(const Block &in) override {
        idle = in.silent ? std::min(1 << 30, idle + N) : 0;
        if (idle > (int)mask) return quiet();
        bool flat = time.run();
        loud(true);
        for (int c = 0; c < 2; c++) for (int i = 0; i < N; i++) line[c][(at + i) & mask] = in.silent ? 0 : in.ch[in.stereo ? c : 0][i];
        for (int i = 0; i < N; i++, at++) {
            double p = at + mask + 1 - time.buf[flat ? 0 : i] * rate;
            size_t k = (size_t)p;
            float u = p - k;
            for (int c = 0; c < 2; c++) { float x = line[c][k & mask]; out.ch[c][i] = x + (line[c][(k + 1) & mask] - x) * u; }
        }
    }
};

struct Shaper : Node {
    std::shared_ptr<std::vector<float>> curve;
    void render(const Block &in) override {
        if (in.silent) return quiet();
        loud(in.stereo);
        const float *d = curve ? curve->data() : nullptr;
        const int n = curve ? (int)curve->size() : 0;
        for (int c = 0; c <= in.stereo; c++) {
            if (n < 2) { memcpy(out.ch[c], in.ch[c], sizeof in.ch[c]); continue; }
            for (int i = 0; i < N; i++) {
                float v = std::min<float>(n - 1, std::max(0.0f, (n - 1) / 2.0f * (in.ch[c][i] + 1)));
                int k = std::min(n - 2, (int)v);
                out.ch[c][i] = d[k] + (d[k + 1] - d[k]) * (v - k);
            }
        }
    }
};

// Den samme utregningen som i Chrome og Safari: lyden er 6 ms forsinket så dempingen rekker å komme før støtet, dempingen slipper
// fortere jo mer den demper, og resten løftes litt.
struct Compressor : Node {
    Param threshold{ -24, -100, 0 }, knee{ 30, 0, 40 }, ratio{ 12, 1, 20 }, attack{ 0.003f, 0, 1 }, release{ 0.25f, 0, 1 };
    float set[5] = { NAN }; // det kurven er laget for
    float k = 0, line = 0, kneeAt = 0, kneeDb = 0, kneeOut = 0, slope = 1, makeup = 1, curve[5];
    float average = 0, level = 1, worst = -1; // dempingen som trengs, dempingen nå, og den største forskjellen i dette støtet
    float past[2][1024] = {};
    unsigned at = 0;
    int idle = 1 << 30;
    Compressor() { params[0] = &threshold; params[1] = &knee; params[2] = &ratio; params[3] = &attack; params[4] = &release; }
    static float toDb(float x) { return 20 * log10f(x); }
    static float fromDb(float x) { return powf(10, x / 20); }
    float bent(float x, float k) const { return x < line ? x : line + (1 - expf(-k * (x - line))) / k; }
    float squeezed(float x) const { return x < kneeAt ? bent(x, k) : fromDb(kneeOut + slope * (toDb(x) - kneeDb)); }
    void design() {
        float v[5];
        for (int i = 0; i < 5; i++) { params[i]->run(); v[i] = params[i]->buf[0]; }
        if (!memcmp(v, set, sizeof v)) return;
        memcpy(set, v, sizeof v);
        line = fromDb(v[0]); slope = 1 / v[2]; kneeDb = v[0] + v[1]; kneeAt = fromDb(kneeDb);
        // Leter etter bøyningen som gir riktig stigning der kneet slutter.
        float small = 0.1f, big = 10000, x = kneeAt, x2 = x * 1.001f;
        k = 5;
        for (int i = 0; i < 15; i++) {
            float now = x < line ? 1 : (toDb(bent(x2, k)) - toDb(bent(x, k))) / (toDb(x2) - toDb(x));
            (now < slope ? big : small) = k;
            k = sqrtf(small * big);
        }
        kneeOut = toDb(bent(kneeAt, k));
        makeup = powf(1 / squeezed(1), 0.6f);
        // Hvor fort dempingen slipper: et polynom gjennom fire punkter.
        const float f = v[4] * rate, y1 = f * 0.09f, y2 = f * 0.16f, y3 = f * 0.42f, y4 = f * 0.98f;
        curve[0] = y1;
        curve[1] = -1.5788320352845888f * y1 + 2.3305837032074286f * y2 - 0.9141194204840429f * y3 + 0.1623677525612032f * y4;
        curve[2] = 0.5334142869106424f * y1 - 1.272736789213631f * y2 + 0.9258856042207512f * y3 - 0.18656310191776226f * y4;
        curve[3] = 0.08783463138207234f * y1 - 0.1694162967925622f * y2 + 0.08588057951595272f * y3 - 0.00429891410546283f * y4;
        curve[4] = -0.042416883008123074f * y1 + 0.1115693827987602f * y2 - 0.09764676325265872f * y3 + 0.028494263462021576f * y4;
    }
    void render(const Block &in) override {
        idle = in.silent ? std::min(1 << 30, idle + N) : 0;
        if (idle > rate) return quiet(); // etter et sekund er lyden ute og dempingen sluppet
        design();
        loud(in.stereo || idle < 1024);
        const unsigned lag = (unsigned)(0.006 * rate);
        const float letGo = 0.0025f * rate, half = M_PI_2, slow = expf(2 * (float)M_LN10 / 20 / letGo) - 1;
        for (int from = 0; from < N; from += 32) {
            const float want = asinf(average) / half;
            float diff = toDb(level / want), pace;
            const bool rising = want > level;
            if (!std::isfinite(diff)) diff = 1; // helt i starten
            if (rising) {
                worst = -1;
                float x = 0.25f * (std::min(0.0f, std::max(-12.0f, diff)) + 12);
                pace = fromDb(5 / (curve[0] + x * (curve[1] + x * (curve[2] + x * (curve[3] + x * curve[4])))));
            } else {
                worst = std::max(worst, diff);
                pace = 1 - powf(0.25f / std::max(0.5f, worst), 1 / (std::max(0.001f, set[3]) * (float)rate));
            }
            for (int i = from; i < from + 32; i++, at++) {
                float a = in.silent ? 0 : in.ch[0][i], b = in.silent ? 0 : in.ch[in.stereo][i], x = std::max(fabsf(a), fabsf(b));
                past[0][at & 1023] = a; past[1][at & 1023] = b;
                float keep = x < line || x <= 0.0001f ? 1 : squeezed(x) / x;
                if (keep > average) average = std::min(1.0f, average + (keep - average) * (keep > 0.794f ? slow : expf(-logf(keep) / letGo) - 1));
                else average = keep;
                level = rising ? std::min(1.0f, level * pace) : level + (want - level) * pace;
                float total = makeup * sinf(half * level);
                out.ch[0][i] = past[0][(at - lag) & 1023] * total;
                out.ch[1][i] = past[1][(at - lag) & 1023] * total;
            }
        }
    }
};

// Romklang: lyden ganges med klangen i frekvensrommet, i biter. De første 1024 prøvene av klangen tas i biter på 128 og er klare med
// en gang. Resten tas i biter på 1024, og de er ferdige akkurat når de trengs. Derfor er det ingen forsinkelse.
struct Convolver : Node {
    // En del av klangen (parts biter på B prøver) og det den husker av lyden.
    struct Stage {
        int B, log, parts, head = 0, fill = 0;
        std::vector<float> re[2], im[2], pastRe[2], pastIm[2], in[2], ready[2], sumRe, sumIm, t;
        Stage(const Buffer &b, float scale, int from, int length, int B) : B(B), log((int)log2(B * 2)), parts((length + B - 1) / B), sumRe(B), sumIm(B), t(B * 2) {
            for (int c = 0; c < 2; c++) {
                for (auto *v : { &re[c], &im[c], &pastRe[c], &pastIm[c] }) v->resize(parts * B);
                in[c].resize(B * 2);
                ready[c].resize(B);
                const auto &d = b.data[std::min(c, b.channels - 1)];
                for (int p = 0; p < parts; p++) {
                    for (int i = 0; i < B * 2; i++) { int at = from + p * B + i; t[i] = i < B && p * B + i < length && at < b.length ? d[at] * scale : 0; }
                    forward(t.data(), &re[c][p * B], &im[c][p * B]);
                }
            }
        }
        void forward(const float *x, float *re, float *im) {
            DSPSplitComplex z{ re, im };
            vDSP_ctoz((const DSPComplex *)x, 2, &z, 1, B);
            vDSP_fft_zrip(fft(), &z, 1, log, FFT_FORWARD);
        }
        void write(const Block &x) {
            for (int c = 0; c < 2; c++) {
                if (x.silent) memset(&in[c][B + fill], 0, N * sizeof(float));
                else memcpy(&in[c][B + fill], x.ch[x.stereo ? c : 0], N * sizeof(float));
            }
            fill += N;
            if (fill < B) return;
            fill = 0;
            head = (head + parts - 1) % parts;
            for (int c = 0; c < 2; c++) {
                forward(in[c].data(), &pastRe[c][head * B], &pastIm[c][head * B]);
                std::fill(sumRe.begin(), sumRe.end(), 0); std::fill(sumIm.begin(), sumIm.end(), 0);
                DSPSplitComplex z{ sumRe.data(), sumIm.data() };
                float dc = 0, top = 0;
                for (int p = 0; p < parts; p++) {
                    int h = (head + p) % parts * B;
                    DSPSplitComplex x{ &pastRe[c][h], &pastIm[c][h] }, y{ &re[c][p * B], &im[c][p * B] };
                    dc += x.realp[0] * y.realp[0]; top += x.imagp[0] * y.imagp[0]; // de to ytterste er pakket sammen
                    vDSP_zvma(&x, 1, &y, 1, &z, 1, &z, 1, B);
                }
                z.realp[0] = dc; z.imagp[0] = top;
                vDSP_fft_zrip(fft(), &z, 1, log, FFT_INVERSE);
                vDSP_ztoc(&z, 1, (DSPComplex *)t.data(), 2, B);
                float k = 1.0f / (8 * B);
                vDSP_vsmul(&t[B], 1, &k, ready[c].data(), 1, B); // bare den siste halvdelen er gyldig (overlap-save)
                memcpy(in[c].data(), &in[c][B], B * sizeof(float));
            }
        }
    };
    struct Response { std::unique_ptr<Stage> near, far; int length; };
    std::shared_ptr<Response> response;
    int idle = 1 << 30;
    static std::shared_ptr<Response> prepare(const Buffer &b) {
        // Samme nivå uansett hvor lang og kraftig klangen er (normalize i standarden).
        double power = 0;
        for (auto &ch : b.data) for (float v : ch) power += v * v;
        power = sqrt(power / (b.channels * (double)b.length));
        float k = 1 / std::max(power, 0.000125) * pow(10, -58 / 20.0) * (44100 / b.rate);
        auto r = std::make_shared<Response>();
        r->length = b.length;
        r->near = std::make_unique<Stage>(b, k, 0, std::min(b.length, 1024), N);
        if (b.length > 1024) r->far = std::make_unique<Stage>(b, k, 1024, b.length - 1024, 1024);
        return r;
    }
    void render(const Block &in) override {
        idle = in.silent ? std::min(1 << 30, idle + N) : 0;
        if (!response || idle > response->length + 2048) return quiet();
        loud(true);
        Stage &near = *response->near, *far = response->far.get();
        near.write(in);
        for (int c = 0; c < 2; c++) {
            if (far) vDSP_vadd(near.ready[c].data(), 1, &far->ready[c][far->fill], 1, out.ch[c], 1, N);
            else memcpy(out.ch[c], near.ready[c].data(), N * sizeof(float));
        }
        if (far) far->write(in);
    }
};

// Én kanal av inngangen. Delingen er en liten node per utgang.
struct Channel : Node {
    int which = 0;
    void render(const Block &in) override {
        if (in.silent || (which && !in.stereo)) return quiet();
        loud(false);
        memcpy(out.ch[0], in.ch[which], sizeof out.ch[0]);
    }
};
struct Output : Node {
    void render(const Block &in) override {
        if (in.silent) return quiet();
        loud(true);
        for (int c = 0; c < 2; c++) memcpy(out.ch[c], in.ch[in.stereo ? c : 0], sizeof out.ch[c]);
    }
};

// ---------- Kø og livsløp ----------

using Command = std::function<void()>;
template <class T> std::vector<T> room(size_t n) { std::vector<T> v; v.reserve(n); return v; }

Output *output = new Output;
std::vector<Source *> sources = room<Source *>(1024); // kilder som er startet

// Det trådene gir hverandre. Lydtråden venter aldri på låsen: er den opptatt, tas det i neste blokk (3 ms senere).
struct {
    std::mutex lock;
    std::vector<Command> queue; // fra JS
    std::vector<Command> used; // utført, slettes av JS-tråden
    std::vector<Node *> dead = room<Node *>(4096); // tatt ut av grafen, slettes av JS-tråden
    std::vector<int> finished = room<int>(4096); // kilder som er ferdige
} shared;
std::vector<Node *> dead = room<Node *>(4096); // de samme, før lydtråden har fått levert dem
std::vector<int> finished = room<int>(4096);

void post(Command f) {
    static std::vector<Command> junk; // bare JS-tråden
    {
        std::lock_guard g(shared.lock);
        shared.queue.push_back(std::move(f));
        junk.swap(shared.used);
    }
    junk.clear();
}

template <class T, class U> void drop(std::vector<T> &v, U x) { std::erase(v, x); }

void unlink(Node *n);
// En node lever så lenge JS har den, den spiller, eller noe er koblet til den. Når den siste kilden er ferdig, faller alt
// som bare hørte til den.
void sweep(Node *n) {
    if (n->gone || n == output || n->held || n->sourcing() || !n->inputs.empty()) return;
    n->gone = true;
    unlink(n);
    for (Param *p : n->params) while (p && !p->inputs.empty()) { Node *m = p->inputs.back(); p->inputs.pop_back(); drop(m->drives, p); sweep(m); }
    dead.push_back(n);
}
void unlink(Node *n) {
    while (!n->outputs.empty()) { Node *o = n->outputs.back(); n->outputs.pop_back(); drop(o->inputs, n); sweep(o); }
    while (!n->drives.empty()) { drop(n->drives.back()->inputs, n); n->drives.pop_back(); }
}

void takeCommands() {
    static std::vector<Command> todo;
    static bool done = false; // todo er utført og venter på å bli levert tilbake
    if (!shared.lock.try_lock()) return;
    if (done && shared.used.empty()) { shared.used.swap(todo); done = false; }
    if (!done) todo.swap(shared.queue);
    if (shared.dead.empty()) shared.dead.swap(dead);
    if (shared.finished.empty()) shared.finished.swap(finished);
    shared.lock.unlock();
    if (done) return;
    for (auto &f : todo) f();
    done = !todo.empty();
}

void render(float *l, float *r) {
    fenv_t before;
    fegetenv(&before);
    fesetenv(FE_DFL_DISABLE_DENORMS_ENV); // haler som dør ut, går ellers over i tall som er svært trege å regne med
    takeCommands();
    const Block &b = output->pull();
    for (Source *s : sources) s->pull(); // en kilde som ikke er koblet til noe som høres, skal også gå videre og bli ferdig
    if (b.silent) { memset(l, 0, N * sizeof(float)); memset(r, 0, N * sizeof(float)); }
    else { memcpy(l, b.ch[0], N * sizeof(float)); memcpy(r, b.ch[1], N * sizeof(float)); }
    frame += N;
    played.store(frame, std::memory_order_relaxed);
    for (size_t i = 0; i < sources.size();) {
        Source *s = sources[i];
        if (!s->ended) { i++; continue; }
        sources[i] = sources.back();
        sources.pop_back();
        if (s->id) finished.push_back(s->id);
        unlink(s);
        sweep(s);
    }
    fesetenv(&before);
}

// ---------- Lydutgangen ----------

#if TARGET_OS_TV
AVAudioEngine *engine;
// Motoren røres bare fra sin egen kø: å starte den kan ta et tidels sekund, og varslene kommer fra andre tråder.
dispatch_queue_t desk;
bool wanted = false; // spillet vil ha lyd (av i bakgrunnen)
uint64_t seen = 0; // `played` ved forrige sjekk

void build() {
    [engine stop];
    engine = [AVAudioEngine new];
    AVAudioFormat *format = [[AVAudioFormat alloc] initStandardFormatWithSampleRate:rate channels:2];
    AVAudioSourceNode *source = [[AVAudioSourceNode alloc] initWithFormat:format renderBlock:^OSStatus(BOOL *, const AudioTimeStamp *, AVAudioFrameCount count, AudioBufferList *to) {
        static float rest[2][N];
        static int have = 0; // prøver igjen av forrige blokk
        float *l = (float *)to->mBuffers[0].mData, *r = (float *)to->mBuffers[to->mNumberBuffers > 1 ? 1 : 0].mData;
        for (AVAudioFrameCount i = 0; i < count;) {
            if (!have) { render(rest[0], rest[1]); have = N; }
            int n = MIN(have, (int)(count - i));
            memcpy(l + i, rest[0] + N - have, n * sizeof(float));
            memcpy(r + i, rest[1] + N - have, n * sizeof(float));
            have -= n;
            i += n;
        }
        return noErr;
    }];
    [engine attachNode:source];
    [engine connect:source to:engine.mainMixerNode format:format];
}

// Får lyden i gang hvis den skulle gått og ikke gjør det. Kalles ved varslene og hvert sekund: etter et avbrudd, et bytte av
// lydutstyr eller en tur i bakgrunnen kan motoren stå, eller si at den går uten at noe blir hentet.
void revive() {
    uint64_t at = played.load(std::memory_order_relaxed);
    if (!wanted || (engine.running && at != seen)) { seen = at; return; }
    seen = at;
    NSError *error = nil;
    [engine stop];
    [AVAudioSession.sharedInstance setActive:YES error:nil];
    [engine connect:engine.mainMixerNode to:engine.outputNode format:nil]; // det nye utstyret kan ha et annet format
    if (![engine startAndReturnError:&error]) NSLog(@"lyd: %@", error);
}

void begin() {
    AVAudioSession *session = AVAudioSession.sharedInstance;
    [session setCategory:AVAudioSessionCategoryAmbient error:nil];
    [session setActive:YES error:nil];
    rate = session.sampleRate ?: 48000;
    desk = dispatch_queue_create("lyd", dispatch_queue_attr_make_with_qos_class(nil, QOS_CLASS_USER_INITIATED, 0));
    NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
    auto on = ^(NSNotificationName name, void (^then)(NSNotification *)) { [center addObserverForName:name object:nil queue:nil usingBlock:^(NSNotification *n) { dispatch_async(desk, ^{ then(n); }); }]; };
    on(AVAudioEngineConfigurationChangeNotification, ^(NSNotification *n) { if (n.object == engine) revive(); });
    on(AVAudioSessionInterruptionNotification, ^(NSNotification *n) { if ([n.userInfo[AVAudioSessionInterruptionTypeKey] unsignedIntegerValue] == AVAudioSessionInterruptionTypeEnded) revive(); });
    on(AVAudioSessionMediaServicesWereResetNotification, ^(NSNotification *) { [session setCategory:AVAudioSessionCategoryAmbient error:nil]; build(); revive(); });
    dispatch_async(desk, ^{ wanted = true; build(); revive(); });
}
void run(bool on) { dispatch_async(desk, ^{ wanted = on; if (on) revive(); else [engine pause]; }); }
void check() {
    static CFTimeInterval last = 0;
    CFTimeInterval t = CACurrentMediaTime();
    if (!desk || t - last < 1) return;
    last = t;
    dispatch_async(desk, ^{ revive(); });
}
#else // tests/lyd kaller renderAudioOffline i stedet
void begin() {}
void run(bool) {}
void check() {}
#endif

// ---------- JavaScript ----------

JSClassRef nodeClass, boxClass;
struct Box { std::shared_ptr<Buffer> buffer; std::shared_ptr<Wave> wave; };

JSObjectRef expose(Node *n) { return JSObjectMake(context, nodeClass, n); }
Node *node(Obj o) { return (Node *)o.ptr; }

} // namespace audio

using namespace audio;

// For test uten høyttaler (tests/lyd): regner ut lyd med en gang.
void renderAudioOffline(float *l, float *r, int blocks) { for (int i = 0; i < blocks; i++) render(l + i * N, r + i * N); }

void installAudio(JSContextRef c, JSObjectRef native) {
    JSClassDefinition d = kJSClassDefinitionEmpty;
    d.className = "AudioNode";
    d.finalize = [](JSObjectRef o) { if (Node *n = (Node *)JSObjectGetPrivate(o)) if (n != output) post([n] { n->held = false; sweep(n); }); };
    nodeClass = JSClassCreate(&d);
    d.className = "AudioBuffer";
    d.finalize = [](JSObjectRef o) { delete (Box *)JSObjectGetPrivate(o); };
    boxClass = JSClassCreate(&d);

    JSObjectRef o = JSObjectMake(c, nullptr, nullptr);
    set(c, native, "audio", o);
    def<[]() -> double { begin(); return rate; }>(c, o, "start");
    def<[](bool on) { run(on); }>(c, o, "run");
    def<[]() -> double { return played.load(std::memory_order_relaxed) / rate; }>(c, o, "time");
    def<[]() -> JSObjectRef { return expose(output); }>(c, o, "output");
    // Kalles en gang per bilde: rydder, og gir id-ene til kildene som er ferdige siden sist.
    def<[]() -> JSValueRef {
        static std::vector<Command> junk;
        static std::vector<Node *> gone;
        static std::vector<int> ids;
        check();
        {
            std::lock_guard g(shared.lock);
            junk.swap(shared.used);
            gone.assign(shared.dead.begin(), shared.dead.end()); // kopieres, så lydtråden beholder plassen den har
            shared.dead.clear();
            ids.assign(shared.finished.begin(), shared.finished.end());
            shared.finished.clear();
        }
        junk.clear();
        for (Node *n : gone) delete n;
        if (ids.empty()) return JSValueMakeNull(context);
        std::vector<JSValueRef> v;
        for (int id : ids) v.push_back(JSValueMakeNumber(context, id));
        return JSObjectMakeArray(context, v.size(), v.data(), nullptr);
    }>(c, o, "tick");

    def<[](std::string kind, double x) -> JSValueRef {
        Node *n = kind == "gain" ? (Node *)new Gain : kind == "osc" ? new Oscillator : kind == "source" ? new BufferSource : kind == "biquad" ? new Biquad : kind == "pan" ? new Panner
            : kind == "delay" ? new audio::Delay(x) : kind == "shaper" ? new Shaper : kind == "comp" ? new Compressor : kind == "verb" ? new Convolver : (Node *)new Channel;
        if (auto *ch = dynamic_cast<Channel *>(n)) ch->which = (int)x;
        return expose(n);
    }>(c, o, "node");
    def<[](Obj a, Obj b) { Node *x = node(a), *y = node(b); post([=] { if (std::find(y->inputs.begin(), y->inputs.end(), x) == y->inputs.end()) { y->inputs.push_back(x); x->outputs.push_back(y); } }); }>(c, o, "connect");
    def<[](Obj a, Obj b, int p) { Node *x = node(a), *y = node(b); post([=] { Param *q = y->params[p]; q->inputs.push_back(x); x->drives.push_back(q); }); }>(c, o, "drive");
    // Uten mål: alt. Med mål: bare det.
    def<[](Obj a, Obj b) {
        Node *x = node(a), *y = node(b);
        post([=] {
            if (!y) unlink(x);
            else if (std::erase(x->outputs, y)) { drop(y->inputs, x); sweep(y); }
        });
    }>(c, o, "disconnect");

    // Parametere: noden, nummeret i params, og hva som skjer. Alt går i samme rekkefølge som i JS.
    def<[](Obj a, int p, double v) { Node *x = node(a); if (std::isfinite(v)) post([=] { x->params[p]->jump(v); }); }>(c, o, "value");
    def<[](Obj a, int p, int kind, double v, double t, double tau) { Node *x = node(a); if (!std::isfinite(v) || !std::isfinite(t)) return; post([=] { x->params[p]->add({ (Param::Kind)kind, t, (float)v, tau }); }); }>(c, o, "event");
    def<[](Obj a, int p, double t) { Node *x = node(a); post([=] { x->params[p]->cancel(t); }); }>(c, o, "cancel");
    def<[](Obj a, bool on) { Node *x = node(a); post([=] { x->mono = on; }); }>(c, o, "mono");
    def<[](Obj a, std::string t) { Node *x = node(a);
        if (auto *b = dynamic_cast<Biquad *>(x)) post([b, k = Biquad::named(t)] { b->type = k; });
        else if (auto *s = dynamic_cast<Oscillator *>(x)) post([s, w = shape(t)] { s->wave = w; });
    }>(c, o, "type");
    // Pekerne byttes, så det gamle slettes sammen med kommandoen og ikke i lydtråden.
    def<[](Obj a, List<float> v) { auto *s = static_cast<Shaper *>(node(a)); post([s, k = std::make_shared<std::vector<float>>(v.data, v.data + v.n)]() mutable { s->curve.swap(k); }); }>(c, o, "curve");
    def<[](Obj a, double from, double offset, double length) {
        auto *s = static_cast<Source *>(node(a));
        auto *b = dynamic_cast<BufferSource *>(s);
        post([=] {
            if (s->start != INFINITY) return;
            s->start = std::max(from, now());
            if (b && b->buffer) { b->pos = round(std::max(0.0, offset) * b->buffer->rate); if (length > 0) b->left = length * b->buffer->rate; if (b->loop) b->pos = fmod(b->pos, b->buffer->length); }
            sources.push_back(s);
        });
    }>(c, o, "begin");
    def<[](Obj a, double t) { auto *s = static_cast<Source *>(node(a)); post([=] { s->stop = std::max(t, now()); }); }>(c, o, "stop");
    def<[](Obj a, int id) { auto *s = static_cast<Source *>(node(a)); post([=] { s->id = id; }); }>(c, o, "notify");
    def<[](Obj a, bool on) { auto *s = static_cast<BufferSource *>(node(a)); post([=] { s->loop = on; }); }>(c, o, "loop");

    // Dataene kopieres når bufferen tas i bruk, så JS kan fylle den først.
    def<[](List<float> a, List<float> b, double r) -> JSObjectRef {
        auto buf = std::make_shared<Buffer>();
        buf->channels = b.n ? 2 : 1; buf->length = (int)a.n; buf->rate = r;
        buf->data.emplace_back(a.data, a.data + a.n);
        if (b.n) buf->data.emplace_back(b.data, b.data + b.n);
        return JSObjectMake(context, boxClass, new Box{ buf, nullptr });
    }>(c, o, "buffer");
    def<[](Obj a, Obj b) {
        auto buf = ((Box *)b.ptr)->buffer;
        if (auto *s = dynamic_cast<BufferSource *>(node(a))) post([s, buf]() mutable { s->buffer.swap(buf); });
        else if (auto *v = dynamic_cast<Convolver *>(node(a))) post([v, r = Convolver::prepare(*buf)]() mutable { v->response.swap(r); });
    }>(c, o, "use");
    def<[](List<float> re, List<float> im) -> JSObjectRef { return JSObjectMake(context, boxClass, new Box{ nullptr, makeWave({ re.data, re.data + re.n }, { im.data, im.data + im.n }) }); }>(c, o, "wave");
    def<[](Obj a, Obj w) { auto *s = static_cast<Oscillator *>(node(a)); post([s, wave = ((Box *)w.ptr)->wave]() mutable { s->wave.swap(wave); }); }>(c, o, "useWave");
}
