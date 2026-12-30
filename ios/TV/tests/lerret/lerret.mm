// Kjører Motor/Canvas.mm på en Mac (Catalyst, så UIKit er med) og skriver pikslene til filer. Bygges og startes av kjor.mjs.
//   lerret <pakke.js> <mappe> <uttrykk>  lerretene i tegninger.js med et navn som passer
//   lerret <pakke.js> minne            vokser minnet når lerreter blir til søppel?
#import <Foundation/Foundation.h>
#include <mach/mach.h>
#include "../../Motor/JSKit.h"
#include "../../Motor/Motor.h"

using namespace js;
static std::string folder;

static double memory() {
    task_vm_info_data_t i; mach_msg_type_number_t n = TASK_VM_INFO_COUNT;
    task_info(mach_task_self(), TASK_VM_INFO, (task_info_t)&i, &n);
    return i.phys_footprint / 1048576.0;
}

int main(int, char **argv) {
    @autoreleasepool {
        folder = argv[2];
        JSGlobalContextRef c = JSGlobalContextCreate(nullptr);
        JSObjectRef global = JSContextGetGlobalObject(c), n = JSObjectMake(c, nullptr, nullptr);
        set(c, global, "__n", n);
        set(c, n, "width", JSValueMakeNumber(c, 1920)); set(c, n, "height", JSValueMakeNumber(c, 1080)); set(c, n, "query", str(c, ""));
        set(c, n, "audio", JSObjectMake(c, nullptr, nullptr));
        def<[]() -> double { return CFAbsoluteTimeGetCurrent() * 1000; }>(c, n, "now");
        def<[](std::string s) { fprintf(stderr, "%s\n", s.c_str()); }>(c, n, "log");
        def<[](std::string) -> JSValueRef { return JSValueMakeNull(context); }>(c, n, "load");
        def<[](std::string) {}>(c, n, "save");
        def<[]() -> double { return memory(); }>(c, global, "memory");
        def<[](std::string name, Bytes b) { FILE *f = fopen((folder + "/" + name).c_str(), "wb"); fwrite(b.data, 1, b.size, f); fclose(f); }>(c, global, "write");
        installCanvas(c, n);
        auto run = [&](NSString *source) {
            JSValueRef error = nullptr;
            JSStringRef code = JSStringCreateWithCFString((__bridge CFStringRef)source);
            JSEvaluateScript(c, code, nullptr, nullptr, 1, &error);
            JSStringRelease(code);
            if (error) { fprintf(stderr, "feil: %s\n%s\n", text(c, error).c_str(), JSValueIsObject(c, error) ? text(c, get(c, (JSObjectRef)error, "stack")).c_str() : ""); exit(1); }
        };
        run([NSString stringWithContentsOfFile:@(argv[1]) encoding:NSUTF8StringEncoding error:nil]);
        if (folder == "minne") {
            run(@"for (let i = 0; i <= 300; i++) { new HTMLCanvasElement(1024, 1024).getContext('2d').fillRect(0, 0, 1024, 1024); if (i % 50 === 0) __n.log(`${i} lerreter à 4 MB laget: ${Math.round(memory())} MB i bruk`); }");
            return 0;
        }
        run([NSString stringWithFormat:@"for (const name of names.filter((n) => /%s/.test(n))) for (const { name: file, data } of play(name)) write(file, data);", argv[3]]);
        JSGlobalContextRelease(c); // alle lerretene ryddes, så feil i finalize også fanges
    }
}
