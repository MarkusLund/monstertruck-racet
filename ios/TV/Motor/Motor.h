// Delene av nettleseren spillet trenger: WebGL2, canvas 2D og Web Audio, oppå OpenGL ES 3, CoreGraphics og AVAudioEngine.
#pragma once
#import <CoreGraphics/CoreGraphics.h>
#import <JavaScriptCore/JavaScriptCore.h>
#ifdef __cplusplus
#include <vector>

struct Canvas2D; // et lerret med 2D-kontekst
struct Pixels { uint8_t *data; int w, h; size_t stride; }; // RGBA med ferdig ganget alfa, øverste rad først

void installCanvas(JSContextRef c, JSObjectRef native);
void installGL(JSContextRef c, JSObjectRef native);
void installAudio(JSContextRef c, JSObjectRef native);
void installWorld(JSContextRef c, JSObjectRef native);

Pixels canvasPixels(uintptr_t canvas);
CGImageRef canvasImage(uintptr_t canvas) CF_RETURNS_RETAINED;
bool isCanvas(JSContextRef c, JSValueRef v);
#endif
