// Kjører lydmotoren på Mac uten lydkort. Bygges og startes av kjor.mjs.
//   lyd <pakke.js> spill <graf> <fil>     regner ut en graf og skriver prøvene (venstre, så høyre)
//   lyd <pakke.js> tid <graf>             måler lydtråden og JavaScript hver for seg
//   lyd <pakke.js> traader <sek> [fart]   JS og lyd i hver sin tråd, `fart` ganger så fort som i virkeligheten (0: så fort det går)
#import <Foundation/Foundation.h>
#if TARGET_OS_OSX
#include <malloc/malloc.h>
#include <atomic>
#include <mach/mach.h>
#include <thread>
#include "../../Motor/JSKit.h"
#include "../../Motor/Motor.h"

void renderAudioOffline(float *l, float *r, int blocks);
extern "C" void (*malloc_logger)(uint32_t type, uintptr_t, uintptr_t, uintptr_t, uintptr_t, uint32_t);

using namespace js;
using Clock = std::chrono::steady_clock;
static double since(Clock::time_point t) { return std::chrono::duration<double>(Clock::now() - t).count(); }

static std::vector<float> left, right;
static double busy = 0, worst = 0;
static std::atomic<pthread_t> onAudio{ nullptr }; // tråden som rendrer nå (thread_local kan ikke brukes: den kaller selv malloc)
static std::atomic<int> allocs{ 0 }, frees{ 0 };

static void render(float *l, float *r) {
    auto t = Clock::now();
    onAudio = pthread_self();
    renderAudioOffline(l, r, 1);
    onAudio = nullptr;
    double s = since(t);
    busy += s;
    worst = std::max(worst, s);
}
static double memory() {
    task_vm_info_data_t i; mach_msg_type_number_t n = TASK_VM_INFO_COUNT;
    task_info(mach_task_self(), TASK_VM_INFO, (task_info_t)&i, &n);
    return i.phys_footprint / 1048576.0;
}
static double inUse() { malloc_statistics_t s; malloc_zone_statistics(nullptr, &s); return s.size_in_use / 1048576.0; }

int main(int argc, char **argv) {
    std::string mode = argv[2], name = argv[3];
    JSGlobalContextRef c = JSGlobalContextCreate(nullptr);
    JSObjectRef global = JSContextGetGlobalObject(c), n = JSObjectMake(c, nullptr, nullptr);
    set(c, global, "__n", n);
    set(c, n, "width", JSValueMakeNumber(c, 1920)); set(c, n, "height", JSValueMakeNumber(c, 1080)); set(c, n, "query", str(c, ""));
    def<[]() -> double { static auto t = Clock::now(); return since(t) * 1000; }>(c, n, "now");
    def<[](std::string s) { fprintf(stderr, "%s\n", s.c_str()); }>(c, n, "log");
    def<[](std::string) -> JSValueRef { return JSValueMakeNull(context); }>(c, n, "load");
    def<[](std::string) {}>(c, n, "save");
    def<[](int blocks) { size_t at = left.size(); left.resize(at + blocks * 128); right.resize(at + blocks * 128); for (int i = 0; i < blocks; i++) render(&left[at + i * 128], &right[at + i * 128]); }>(c, global, "render");
    installAudio(c, n);

    JSValueRef error = nullptr;
    auto check = [&] { if (error) { fprintf(stderr, "feil: %s\n%s\n", text(c, error).c_str(), text(c, get(c, (JSObjectRef)error, "stack")).c_str()); exit(1); } };
    NSString *source = [NSString stringWithContentsOfFile:@(argv[1]) encoding:NSUTF8StringEncoding error:nil];
    JSStringRef code = JSStringCreateWithCFString((__bridge CFStringRef)source);
    JSEvaluateScript(c, code, nullptr, nullptr, 1, &error);
    check();

    malloc_logger = [](uint32_t type, uintptr_t, uintptr_t, uintptr_t, uintptr_t result, uint32_t) {
        if (onAudio == pthread_self()) (result ? allocs : frees)++;
    };
    if (mode != "traader") {
        JSValueRef a = str(c, name);
        auto t = Clock::now();
        JSObjectCallAsFunction(c, (JSObjectRef)get(c, global, "play"), nullptr, 1, &a, &error);
        check();
        double all = since(t), secs = left.size() / 48000.0;
        if (mode == "tid") printf("%-28s lydtråden %.2f %% av en kjerne, verste blokk %.0f µs av 2667, JavaScript %.1f %%, %d malloc og %d free i lydtråden\n", argv[3], 100 * busy / secs, worst * 1e6, 100 * (all - busy) / secs, allocs.load(), frees.load());
        else { FILE *f = fopen(argv[4], "wb"); fwrite(left.data(), 4, left.size(), f); fwrite(right.data(), 4, right.size(), f); fclose(f); }
        return 0;
    }

    double secs = atof(argv[3]), speed = argc > 4 ? atof(argv[4]) : 0;
    JSObjectRef step = (JSObjectRef)JSObjectCallAsFunction(c, (JSObjectRef)get(c, global, "live"), nullptr, 0, nullptr, &error);
    check();
    JSValueProtect(c, step);
    std::atomic<double> at{ 0 };
    std::atomic<int> silent{ 0 };
    std::thread audio([&] {
        auto t = Clock::now();
        float l[128], r[128];
        int quiet = 0;
        for (int i = 0; i * 128 < secs * 48000; i++) {
            render(l, r);
            float peak = 0;
            for (int k = 0; k < 128; k++) peak = std::max({ peak, fabsf(l[k]), fabsf(r[k]) });
            if (!(peak <= 1)) { fprintf(stderr, "ugyldig prøve i blokk %d: %g\n", i, peak); exit(1); }
            quiet = peak < 1e-5 ? quiet + 1 : 0;
            silent = std::max(silent.load(), quiet);
            at = i * 128 / 48000.0;
            if (speed) std::this_thread::sleep_until(t + std::chrono::duration<double>(at / speed));
        }
        at = INFINITY;
    });
    for (double next = 10; at < secs;) {
        double t = at;
        JSObjectCallAsFunction(c, step, nullptr, 0, nullptr, &error);
        check();
        if (t >= next) { printf("%4.0f s: %.1f MB i bruk, %.0f MB i alt\n", t, inUse(), memory()); fflush(stdout); next = t < 60 ? next + 10 : next + 60; }
        if (speed) std::this_thread::sleep_for(std::chrono::duration<double>(1 / 60.0 / speed));
    }
    audio.join();
    printf("lydtråden %.2f %% av en kjerne, verste blokk %.0f µs, lengste stillhet %.2f s, %d malloc og %d free i lydtråden\n", 100 * busy / secs, worst * 1e6, silent * 128 / 48000.0, allocs.load(), frees.load());
}
#endif
