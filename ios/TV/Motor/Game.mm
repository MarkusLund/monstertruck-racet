#import "Game.h"
#import <UIKit/UIKit.h>
#include "JSKit.h"
#include "Motor.h"
#include "Screen.h"

using namespace js;

CALayer *gameLayer;
static __weak Game *running; // det finnes bare ett spill

@interface Game ()
@property NSDictionary *globals;
@end

@implementation Game {
    NSThread *_thread;
    JSGlobalContextRef _js;
    JSObjectRef _frame;
    CADisplayLink *_link;
    NSUInteger _errors;
}

+ (NSString *)query {
    NSArray *args = NSProcessInfo.processInfo.arguments;
    NSUInteger i = [args indexOfObject:@"-side"];
    return i != NSNotFound && i + 1 < args.count ? args[i + 1] : @"";
}

- (instancetype)initWithLayer:(CALayer *)layer globals:(NSDictionary *)globals {
    self = [super init];
    gameLayer = layer;
    _globals = globals;
    running = self;
    return self;
}

- (void)startWithScript:(NSURL *)script width:(int)width height:(int)height {
    _thread = [[NSThread alloc] initWithBlock:^{
        @autoreleasepool { [self load:script width:width height:height]; }
        while (true) @autoreleasepool { [NSRunLoop.currentRunLoop runMode:NSDefaultRunLoopMode beforeDate:NSDate.distantFuture]; }
    }];
    _thread.stackSize = 8 << 20;
    _thread.qualityOfService = NSQualityOfServiceUserInteractive;
    _thread.name = @"spill";
    [_thread start];
}

static JSValueRef json(JSContextRef c, id value) {
    NSData *data = [NSJSONSerialization dataWithJSONObject:value options:NSJSONWritingFragmentsAllowed error:nil];
    std::string s((const char *)data.bytes, data.length);
    JSStringRef j = JSStringCreateWithUTF8CString(s.c_str());
    JSValueRef v = JSValueMakeFromJSONString(c, j);
    JSStringRelease(j);
    return v ?: JSValueMakeNull(c);
}
static id parse(const std::string &s) { return [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:s.data() length:s.size()] options:NSJSONReadingFragmentsAllowed error:nil]; }

- (void)load:(NSURL *)script width:(int)width height:(int)height {
    _js = JSGlobalContextCreate(nullptr);
#if DEBUG
    JSGlobalContextSetInspectable(_js, true); // Safari: Utvikler-menyen
    JSStringRef title = JSStringCreateWithUTF8CString("Monstertruck");
    JSGlobalContextSetName(_js, title);
    JSStringRelease(title);
#endif
    JSObjectRef global = JSContextGetGlobalObject(_js), n = JSObjectMake(_js, nullptr, nullptr);
    set(_js, global, "__n", n);
    set(_js, n, "width", JSValueMakeNumber(_js, width));
    set(_js, n, "height", JSValueMakeNumber(_js, height));
    set(_js, n, "query", str(_js, Game.query.UTF8String));
    set(_js, n, "globals", json(_js, _globals));
    def<[]() -> double { return CACurrentMediaTime() * 1000; }>(_js, n, "now");
    def<[]() -> double { Game *g = running; return g ? g->_link.duration * 1000 : 0; }>(_js, n, "refresh"); // ms mellom bildene på skjermen: 16,7 på 60 Hz og 20 på 50 Hz
    def<[](std::string s) { NSLog(@"SPILL %s", s.c_str()); }>(_js, n, "log");
    def<[](std::string s) { NSDictionary *m = parse(s); Game *g = running; dispatch_async(dispatch_get_main_queue(), ^{ if (g.onPost && m) g.onPost(m); }); }>(_js, n, "post");
    def<[](std::string part, std::string s) { NSString *p = @(part.c_str()); id state = parse(s); Game *g = running; dispatch_async(dispatch_get_main_queue(), ^{ if (g.onShow) g.onShow(p, state == NSNull.null ? nil : state); }); }>(_js, n, "show");
    def<[](std::string key, Obj canvas) {
        CGImageRef image = canvas.ptr ? canvasImage(canvas.ptr) : nil; // nil: bildet slippes
        NSString *k = @(key.c_str());
        Game *g = running;
        dispatch_async(dispatch_get_main_queue(), ^{ if (g.onImage) g.onImage(k, image); CGImageRelease(image); });
    }>(_js, n, "image");
    // localStorage. Alt spillet lagrer er noen få kB, og UserDefaults blir stående når tvOS rydder i filene.
    def<[](std::string k) -> JSValueRef { NSString *v = [NSUserDefaults.standardUserDefaults stringForKey:[@"spill." stringByAppendingString:@(k.c_str())]]; return v ? str(context, v.UTF8String) : JSValueMakeNull(context); }>(_js, n, "load");
    def<[](std::string k, Any v) {
        NSString *key = [@"spill." stringByAppendingString:@(k.c_str())];
        if (JSValueIsString(v.c, v.v)) [NSUserDefaults.standardUserDefaults setObject:@(text(v.c, v.v).c_str()) forKey:key];
        else [NSUserDefaults.standardUserDefaults removeObjectForKey:key];
    }>(_js, n, "save");
    def<[](Bytes b) { if (b.data) arc4random_buf(b.data, b.size); }>(_js, n, "random");
    installCanvas(_js, n);
    installGL(_js, n);
    installAudio(_js, n);
    installWorld(_js, n);

    NSString *source = [NSString stringWithContentsOfURL:script encoding:NSUTF8StringEncoding error:nil];
    if (!source) { [self fail:@"Fant ikke spill.js. Kjør npm run build:tv"]; return; }
    JSStringRef code = JSStringCreateWithCFString((__bridge CFStringRef)source), name = JSStringCreateWithUTF8CString("spill.js");
    JSValueRef error = nullptr;
    JSEvaluateScript(_js, code, nullptr, name, 1, &error);
    JSStringRelease(code);
    JSStringRelease(name);
    if (error) { [self report:error]; return; }
    _frame = (JSObjectRef)get(_js, n, "frame");
    JSValueProtect(_js, _frame);
#if DEBUG
    // -js "kode": kjøres når spillet er lastet, for prøver i simulatoren (window.__game, __native og setTimeout virker)
    NSUInteger i = [NSProcessInfo.processInfo.arguments indexOfObject:@"-js"];
    if (i != NSNotFound && i + 1 < NSProcessInfo.processInfo.arguments.count) {
        JSStringRef js = JSStringCreateWithCFString((__bridge CFStringRef)NSProcessInfo.processInfo.arguments[i + 1]);
        JSEvaluateScript(_js, js, nullptr, nullptr, 1, &error);
        JSStringRelease(js);
        if (error) [self report:error];
    }
#endif
    _link = [CADisplayLink displayLinkWithTarget:self selector:@selector(step:)];
    _link.preferredFrameRateRange = CAFrameRateRangeMake(30, 60, 60);
    [_link addToRunLoop:NSRunLoop.currentRunLoop forMode:NSDefaultRunLoopMode];
}

- (void)step:(CADisplayLink *)link {
    @autoreleasepool {
        JSValueRef error = nullptr;
        JSObjectCallAsFunction(_js, _frame, nullptr, 0, nullptr, &error);
        if (error) [self report:error];
        presentGL();
    }
}

- (void)report:(JSValueRef)error {
    std::string s = text(_js, error), stack = JSValueIsObject(_js, error) ? text(_js, get(_js, (JSObjectRef)error, "stack")) : "";
    NSLog(@"SPILL feil: %s\n%s", s.c_str(), stack.c_str());
    if (!_frame || ++_errors == 60) [self fail:@(s.c_str())]; // en feil i hvert bilde: spillet står
}
- (void)fail:(NSString *)message { dispatch_async(dispatch_get_main_queue(), ^{ if (self.onError) self.onError(message); }); }

- (void)perform:(void (^)(void))block {
    if (!_thread.executing) return;
    [self performSelector:@selector(run:) onThread:_thread withObject:[block copy] waitUntilDone:NO];
}
- (void)run:(void (^)(void))block { block(); }

- (void)emit:(NSString *)type values:(NSArray *)values {
    [self perform:^{
        if (!self->_frame) return;
        JSObjectRef n = (JSObjectRef)get(self->_js, JSContextGetGlobalObject(self->_js), "__n"), f = (JSObjectRef)get(self->_js, n, "emit");
        JSValueRef args[] = { json(self->_js, type), json(self->_js, values) }, error = nullptr;
        JSObjectCallAsFunction(self->_js, f, nullptr, 2, args, &error);
        if (error) [self report:error];
    }];
}

// OpenGL i bakgrunnen gir krasj, så hovedtråden venter til tegningen er ferdig. Bygges en bane, stopper den ved neste GL-kall.
// Blokkene kjøres i rekkefølge, og først når spillet er lastet, så de gjelder også om appen forlates før det.
- (void)pause {
    closeGL();
    [self emit:@"visible" values:@[@NO]];
    [self perform:^{ self->_link.paused = YES; finishGL(); }];
    waitGL();
}
- (void)resume {
    openGL();
    [self perform:^{ self->_link.paused = NO; }];
    [self emit:@"visible" values:@[@YES]];
}
@end
