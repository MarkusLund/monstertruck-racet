// WebGL2 oppå OpenGL ES 3. Funksjonene heter og oppfører seg som i nettleseren, men bare det three.js bruker er med.
// Hver WebGL-kontekst har sin egen EAGLContext og tegner på en egen flate: spillet på skjermen, portrettene i minnet.
#import <Accelerate/Accelerate.h>
#import <OpenGLES/ES3/gl.h>
#import <OpenGLES/ES3/glext.h>
#import <OpenGLES/EAGL.h>
#import <OpenGLES/EAGLDrawable.h>
#import <QuartzCore/QuartzCore.h>
#include <atomic>
#include <condition_variable>
#include "JSKit.h"
#include "Motor.h"
#include "Screen.h"
#include "Simulator.h"

using namespace js;

namespace {

struct GL {
    EAGLContext *eagl;
    CAEAGLLayer *layer; // nil: tegner i minnet
    GLuint fbo = 0, color = 0, depth = 0; // det tegningen går til, med flere prøver per piksel når samples > 1
    GLuint shown = 0, shownColor = 0; // det som vises, eller leses tilbake
    int w = 0, h = 0, samples = 0;
    bool flip = false, premultiply = false;
    GLuint draw = 0, read = 0; // framebufferne JS har bundet (0 = skjermen)
};
GL *current = nullptr;
GL *screen = nullptr;
bool drawn = false; // noe er tegnet på skjermen siden sist den ble vist

// Porten som holder spilltråden unna OpenGL i bakgrunnen (se Screen.h).
std::atomic<bool> closed{ false };
std::mutex gate;
std::condition_variable changed;
bool stopped = false, late = false; // late: hovedtråden rakk ikke å vente, så appen kan alt være i bakgrunnen

void stop() {
    std::lock_guard lock(gate);
    if (!stopped && !late && current) {
        glFinish();
        if (screen && screen != current) { current = screen; [EAGLContext setCurrentContext:screen->eagl]; glFinish(); }
    }
    stopped = true;
    changed.notify_all();
}
void hold() {
    stop();
    std::unique_lock lock(gate);
    changed.wait(lock, [] { return !closed; });
}

// Kalles før hvert GL-kall: bytter kontekst når det gjelder en annen enn sist.
inline GL &use(GL *gl) {
    if (closed.load(std::memory_order_relaxed)) hold();
    if (gl != current) { current = gl; [EAGLContext setCurrentContext:gl->eagl]; }
    return *gl;
}
inline GL &use() { return use((GL *)JSObjectGetPrivate(self)); }
struct Current { GL &gl; Current() : gl(use()) {} };

void allocate(GL &gl, int w, int h) {
    w = MAX(1, w); h = MAX(1, h);
    if (gl.w == w && gl.h == h && gl.fbo) return;
    gl.w = w; gl.h = h;
    if (!gl.fbo) {
        glGenFramebuffers(1, &gl.fbo); glGenRenderbuffers(1, &gl.color); glGenRenderbuffers(1, &gl.depth);
        glGenFramebuffers(1, &gl.shown); glGenRenderbuffers(1, &gl.shownColor);
    }
    glBindFramebuffer(GL_FRAMEBUFFER, gl.shown);
    glBindRenderbuffer(GL_RENDERBUFFER, gl.shownColor);
    if (gl.layer) {
        // Flaten følger størrelsen spillet ber om (det senker den når det går tregt), og laget strekkes over hele skjermen.
        [CATransaction begin];
        [CATransaction setDisableActions:YES];
        gl.layer.contentsScale = w / gl.layer.bounds.size.width;
        [CATransaction commit];
        [CATransaction flush];
        gl.layer.drawableProperties = @{ kEAGLDrawablePropertyRetainedBacking: @NO, kEAGLDrawablePropertyColorFormat: kEAGLColorFormatRGBA8 };
        [gl.eagl renderbufferStorage:GL_RENDERBUFFER fromDrawable:gl.layer];
        glGetRenderbufferParameteriv(GL_RENDERBUFFER, GL_RENDERBUFFER_WIDTH, &gl.w);
        glGetRenderbufferParameteriv(GL_RENDERBUFFER, GL_RENDERBUFFER_HEIGHT, &gl.h);
    } else glRenderbufferStorage(GL_RENDERBUFFER, GL_RGBA8, gl.w, gl.h);
    glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_RENDERBUFFER, gl.shownColor);

    glBindFramebuffer(GL_FRAMEBUFFER, gl.fbo);
    if (gl.samples > 1) {
        glBindRenderbuffer(GL_RENDERBUFFER, gl.color);
        glRenderbufferStorageMultisample(GL_RENDERBUFFER, gl.samples, GL_RGBA8, gl.w, gl.h);
        glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_RENDERBUFFER, gl.color);
    } else glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_RENDERBUFFER, gl.shownColor);
    glBindRenderbuffer(GL_RENDERBUFFER, gl.depth);
    if (gl.samples > 1) glRenderbufferStorageMultisample(GL_RENDERBUFFER, gl.samples, GL_DEPTH24_STENCIL8, gl.w, gl.h);
    else glRenderbufferStorage(GL_RENDERBUFFER, GL_DEPTH24_STENCIL8, gl.w, gl.h);
    glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_DEPTH_STENCIL_ATTACHMENT, GL_RENDERBUFFER, gl.depth);
    GLenum status = glCheckFramebufferStatus(GL_FRAMEBUFFER);
    if (status != GL_FRAMEBUFFER_COMPLETE) NSLog(@"WebGL: tegneflaten %dx%d er ikke klar (0x%x)", gl.w, gl.h, status);
    glBindFramebuffer(GL_DRAW_FRAMEBUFFER, gl.draw ?: gl.fbo);
    glBindFramebuffer(GL_READ_FRAMEBUFFER, gl.read ?: gl.fbo);
}

// Slår sammen prøvene, så bildet kan vises eller leses.
void resolve(GL &gl) {
    if (gl.samples > 1) {
        glBindFramebuffer(GL_READ_FRAMEBUFFER, gl.fbo);
        glBindFramebuffer(GL_DRAW_FRAMEBUFFER, gl.shown);
        GLboolean scissor = glIsEnabled(GL_SCISSOR_TEST);
        if (scissor) glDisable(GL_SCISSOR_TEST);
        glBlitFramebuffer(0, 0, gl.w, gl.h, 0, 0, gl.w, gl.h, GL_COLOR_BUFFER_BIT, GL_NEAREST);
        if (scissor) glEnable(GL_SCISSOR_TEST);
        const GLenum drop[] = { GL_COLOR_ATTACHMENT0, GL_DEPTH_STENCIL_ATTACHMENT };
        glInvalidateFramebuffer(GL_READ_FRAMEBUFFER, 2, drop);
    }
}
void rebind(GL &gl) {
    glBindFramebuffer(GL_DRAW_FRAMEBUFFER, gl.draw ?: gl.fbo);
    glBindFramebuffer(GL_READ_FRAMEBUFFER, gl.read ?: gl.fbo);
}

JSClassRef plain; // et objekt som bare bærer på et tall
JSObjectRef wrap(uintptr_t id) { return JSObjectMake(context, plain, (void *)id); }

size_t pixelSize(GLenum format, GLenum type) {
    switch (type) {
        case GL_UNSIGNED_SHORT_5_6_5: case GL_UNSIGNED_SHORT_4_4_4_4: case GL_UNSIGNED_SHORT_5_5_5_1: return 2;
        case GL_UNSIGNED_INT_2_10_10_10_REV: case GL_UNSIGNED_INT_10F_11F_11F_REV: case GL_UNSIGNED_INT_5_9_9_9_REV: case GL_UNSIGNED_INT_24_8: return 4;
    }
    size_t n = 4;
    switch (format) {
        case GL_RED: case GL_RED_INTEGER: case GL_ALPHA: case GL_LUMINANCE: case GL_DEPTH_COMPONENT: n = 1; break;
        case GL_RG: case GL_RG_INTEGER: case GL_LUMINANCE_ALPHA: n = 2; break;
        case GL_RGB: case GL_RGB_INTEGER: n = 3; break;
    }
    return n * (type == GL_UNSIGNED_BYTE || type == GL_BYTE ? 1 : type == GL_FLOAT || type == GL_INT || type == GL_UNSIGNED_INT ? 4 : 2);
}

// Pikslene til et teksturkall, klare for OpenGL. Nettleseren snur radene og ganger alfa på forespørsel, og det må vi gjøre selv.
struct Upload {
    const void *data = nullptr;
    std::vector<uint8_t> own;
    int w = 0, h = 0;

    Upload(GL &gl, JSContextRef c, JSValueRef v, int width, int height, GLenum format, GLenum type, size_t offset = 0) : w(width), h(height) {
        if (isCanvas(c, v)) {
            Pixels p = canvasPixels(handle(c, v));
            w = p.w; h = p.h;
            own.resize((size_t)w * h * 4);
            vImage_Buffer src = { p.data, (vImagePixelCount)h, (vImagePixelCount)w, p.stride }, dst = { own.data(), (vImagePixelCount)h, (vImagePixelCount)w, (size_t)w * 4 };
            if (gl.premultiply) vImageCopyBuffer(&src, &dst, 4, kvImageNoFlags);
            else vImageUnpremultiplyData_RGBA8888(&src, &dst, kvImageNoFlags);
            if (gl.flip) vImageVerticalReflect_ARGB8888(&dst, &dst, kvImageNoFlags);
            data = own.data();
            return;
        }
        Bytes b = bytes(c, v);
        if (!b.data) return;
        data = b.data + offset * b.unit;
        if (!gl.flip || h < 2) return;
        GLint align = 4;
        glGetIntegerv(GL_UNPACK_ALIGNMENT, &align);
        size_t row = (w * pixelSize(format, type) + align - 1) / align * align;
        if (row * h > b.size) return;
        own.resize(row * h);
        for (int y = 0; y < h; y++) memcpy(own.data() + row * y, (const uint8_t *)data + row * (h - 1 - y), row);
        data = own.data();
    }
};

JSValueRef numbers(JSContextRef c, JSTypedArrayType type, std::initializer_list<double> list) {
    JSObjectRef a = JSObjectMakeTypedArray(c, type, list.size(), nullptr);
    unsigned i = 0;
    for (double d : list) JSObjectSetPropertyAtIndex(c, a, i++, JSValueMakeNumber(c, d), nullptr);
    return a;
}

JSValueRef parameter(GLenum p) {
    Current k;
    JSContextRef c = context;
    switch (p) {
        case GL_VERSION: return str(c, "WebGL 2.0 (OpenGL ES 3.0)");
        case GL_SHADING_LANGUAGE_VERSION: return str(c, "WebGL GLSL ES 3.00");
        case GL_VENDOR: case GL_RENDERER: return str(c, (const char *)glGetString(p));
        case GL_VIEWPORT: case GL_SCISSOR_BOX: { GLint v[4]; glGetIntegerv(p, v); return numbers(c, kJSTypedArrayTypeInt32Array, { (double)v[0], (double)v[1], (double)v[2], (double)v[3] }); }
        case GL_COLOR_CLEAR_VALUE: { GLfloat v[4]; glGetFloatv(p, v); return numbers(c, kJSTypedArrayTypeFloat32Array, { v[0], v[1], v[2], v[3] }); }
        case GL_MAX_TEXTURE_MAX_ANISOTROPY_EXT: { GLfloat f = 1; glGetFloatv(p, &f); return JSValueMakeNumber(c, f); }
        case 0x9240: return JSValueMakeBoolean(c, k.gl.flip);
        case 0x9241: return JSValueMakeBoolean(c, k.gl.premultiply);
        case GL_SAMPLES: return JSValueMakeNumber(c, k.gl.samples);
        case GL_CURRENT_PROGRAM: case GL_TEXTURE_BINDING_2D: case GL_FRAMEBUFFER_BINDING: return JSValueMakeNull(c);
    }
    GLint v = 0;
    glGetIntegerv(p, &v);
    return JSValueMakeNumber(c, v);
}

bool supports(const char *name) {
    static NSSet *all = [NSSet setWithArray:[@((const char *)glGetString(GL_EXTENSIONS)) componentsSeparatedByString:@" "]];
    return [all containsObject:@(name)];
}
JSValueRef extension(std::string name) {
    Current k;
    JSContextRef c = context;
    JSObjectRef o = JSObjectMake(c, nullptr, nullptr);
    if (name == "EXT_texture_filter_anisotropic") {
        if (!supports("GL_EXT_texture_filter_anisotropic")) return JSValueMakeNull(c);
        set(c, o, "TEXTURE_MAX_ANISOTROPY_EXT", JSValueMakeNumber(c, GL_TEXTURE_MAX_ANISOTROPY_EXT));
        set(c, o, "MAX_TEXTURE_MAX_ANISOTROPY_EXT", JSValueMakeNumber(c, GL_MAX_TEXTURE_MAX_ANISOTROPY_EXT));
        return o;
    }
    // Navnene som er like i OpenGL ES (OES_texture_float_linear, EXT_color_buffer_half_float).
    if ((name == "OES_texture_float_linear" || name == "EXT_color_buffer_half_float" || name == "EXT_color_buffer_float") && supports(("GL_" + name).c_str())) return o;
    return JSValueMakeNull(c);
}

JSValueRef active(bool uniform, GLuint program, GLuint i) {
    Current k;
    char name[256] = "";
    GLint size = 0;
    GLenum type = 0;
    if (uniform) glGetActiveUniform(program, i, sizeof name, nullptr, &size, &type, name);
    else glGetActiveAttrib(program, i, sizeof name, nullptr, &size, &type, name);
    JSObjectRef o = JSObjectMake(context, nullptr, nullptr);
    set(context, o, "name", str(context, name));
    set(context, o, "size", JSValueMakeNumber(context, size));
    set(context, o, "type", JSValueMakeNumber(context, type));
    return o;
}

// Vedleggene heter noe annet når det er skjermen som er bundet.
std::vector<GLenum> attachments(const List<unsigned> &list, bool isScreen) {
    std::vector<GLenum> out(list.data, list.data + list.n);
    if (isScreen) for (GLenum &a : out) a = a == GL_BACK || a == GL_COLOR ? GL_COLOR_ATTACHMENT0 : a == GL_DEPTH ? GL_DEPTH_ATTACHMENT : a == GL_STENCIL ? GL_STENCIL_ATTACHMENT : a;
    return out;
}

inline const void *at(double offset) { return (const void *)(uintptr_t)offset; }
inline GLint loc(Obj o) { return (GLint)o.ptr - 1; } // 0 = uniformen finnes ikke

#define FN(name, params, ...) def<[] params { Current k; GL &gl = k.gl; (void)gl; __VA_ARGS__ }>(c, o, #name);
#define MAKE(name, gen) def<[]() -> JSObjectRef { Current k; GLuint id = 0; gen(1, &id); return wrap(id); }>(c, o, #name);
#define KILL(name, del) def<[](Obj x) { Current k; GLuint id = x; if (id) del(1, &id); }>(c, o, #name);
#define UNIFORM(N, T, suffix, L) \
    def<[](Obj u, List<L> v, unsigned from, unsigned count) { Current k; size_t m = count ? count : v.n - from; if (v.data && u.ptr) glUniform##N##suffix(loc(u), (GLsizei)(m / N), (const T *)v.data + from); }>(c, o, "uniform" #N #suffix);
#define MATRIX(N) \
    def<[](Obj u, bool t, List<float> v) { Current k; if (v.data && u.ptr) glUniformMatrix##N##fv(loc(u), (GLsizei)(v.n / (N * N)), t, v.data); }>(c, o, "uniformMatrix" #N "fv");

void methods(JSContextRef c, JSObjectRef o) {
    // Tilstand
    FN(activeTexture, (GLenum t), glActiveTexture(t);)
    FN(blendColor, (float r, float g, float b, float a), glBlendColor(r, g, b, a);)
    FN(blendEquation, (GLenum m), glBlendEquation(m);)
    FN(blendEquationSeparate, (GLenum a, GLenum b), glBlendEquationSeparate(a, b);)
    FN(blendFunc, (GLenum a, GLenum b), glBlendFunc(a, b);)
    FN(blendFuncSeparate, (GLenum a, GLenum b, GLenum d, GLenum e), glBlendFuncSeparate(a, b, d, e);)
    FN(clear, (GLuint m), glClear(m); if (&gl == screen && !gl.draw) drawn = true;)
    FN(clearColor, (float r, float g, float b, float a), glClearColor(r, g, b, a);)
    FN(clearDepth, (float d), glClearDepthf(d);)
    FN(clearStencil, (int s), glClearStencil(s);)
    FN(clearBufferiv, (GLenum b, int i, List<int> v), glClearBufferiv(b, i, v.data);)
    FN(clearBufferuiv, (GLenum b, int i, List<unsigned> v), glClearBufferuiv(b, i, v.data);)
    FN(colorMask, (bool r, bool g, bool b, bool a), glColorMask(r, g, b, a);)
    FN(cullFace, (GLenum m), glCullFace(m);)
    FN(depthFunc, (GLenum f), glDepthFunc(f);)
    FN(depthMask, (bool f), glDepthMask(f);)
    FN(disable, (GLenum m), glDisable(m);)
    FN(enable, (GLenum m), glEnable(m);)
    FN(finish, (), glFinish();)
    FN(flush, (), glFlush();)
    FN(frontFace, (GLenum m), glFrontFace(m);)
    FN(lineWidth, (float w), glLineWidth(w);)
    FN(polygonOffset, (float f, float u), glPolygonOffset(f, u);)
    FN(scissor, (int x, int y, int w, int h), glScissor(x, y, w, h);)
    FN(viewport, (int x, int y, int w, int h), glViewport(x, y, w, h);)
    FN(stencilFunc, (GLenum f, int r, GLuint m), glStencilFunc(f, r, m);)
    FN(stencilMask, (GLuint m), glStencilMask(m);)
    FN(stencilOp, (GLenum a, GLenum b, GLenum d), glStencilOp(a, b, d);)
    FN(pixelStorei, (GLenum p, int v), if (p == 0x9240) gl.flip = v; else if (p == 0x9241) gl.premultiply = v; else if (p != 0x9243) glPixelStorei(p, v);)
    def<parameter>(c, o, "getParameter");
    def<extension>(c, o, "getExtension");
    def<[]() -> int { Current k; return (int)glGetError(); }>(c, o, "getError");
    def<[]() -> bool { return false; }>(c, o, "isContextLost");
    def<[](GLenum shader, GLenum type) -> JSValueRef {
        Current k;
        GLint range[2] = { 0, 0 }, precision = 0;
        glGetShaderPrecisionFormat(shader, type, range, &precision);
        JSObjectRef r = JSObjectMake(context, nullptr, nullptr);
        set(context, r, "rangeMin", JSValueMakeNumber(context, range[0]));
        set(context, r, "rangeMax", JSValueMakeNumber(context, range[1]));
        set(context, r, "precision", JSValueMakeNumber(context, precision));
        return r;
    }>(c, o, "getShaderPrecisionFormat");

    // Buffere og hjørner
    MAKE(createBuffer, glGenBuffers) KILL(deleteBuffer, glDeleteBuffers)
    MAKE(createVertexArray, glGenVertexArrays) KILL(deleteVertexArray, glDeleteVertexArrays)
    FN(bindBuffer, (GLenum t, Obj b), glBindBuffer(t, b);)
    FN(bindBufferBase, (GLenum t, GLuint i, Obj b), glBindBufferBase(t, i, b);)
    FN(bindVertexArray, (Obj a), glBindVertexArray(a);)
    FN(bufferData, (GLenum t, Any v, GLenum usage),
        if (JSValueIsNumber(v.c, v.v)) glBufferData(t, (GLsizeiptr)number(v.c, v.v), nullptr, usage);
        else { Bytes b = bytes(v.c, v.v); glBufferData(t, b.size, b.data, usage); })
    FN(bufferSubData, (GLenum t, double to, Bytes b, unsigned from, unsigned count),
        size_t start = from * b.unit; size_t size = count ? count * b.unit : b.size - start;
        if (b.data && start + size <= b.size) glBufferSubData(t, (GLintptr)to, size, b.data + start);)
    FN(enableVertexAttribArray, (GLuint i), glEnableVertexAttribArray(i);)
    FN(disableVertexAttribArray, (GLuint i), glDisableVertexAttribArray(i);)
    FN(vertexAttribDivisor, (GLuint i, GLuint d), glVertexAttribDivisor(i, d);)
    FN(vertexAttribPointer, (GLuint i, int size, GLenum t, bool n, int stride, double offset), glVertexAttribPointer(i, size, t, n, stride, at(offset));)
    FN(vertexAttribIPointer, (GLuint i, int size, GLenum t, int stride, double offset), glVertexAttribIPointer(i, size, t, stride, at(offset));)
    FN(vertexAttrib1fv, (GLuint i, List<float> v), glVertexAttrib1fv(i, v.data);)
    FN(vertexAttrib2fv, (GLuint i, List<float> v), glVertexAttrib2fv(i, v.data);)
    FN(vertexAttrib3fv, (GLuint i, List<float> v), glVertexAttrib3fv(i, v.data);)
    FN(vertexAttrib4fv, (GLuint i, List<float> v), glVertexAttrib4fv(i, v.data);)
    FN(drawArrays, (GLenum m, int first, int n), glDrawArrays(m, first, n);)
    FN(drawArraysInstanced, (GLenum m, int first, int n, int count), glDrawArraysInstanced(m, first, n, count);)
    FN(drawElements, (GLenum m, int n, GLenum t, double offset), glDrawElements(m, n, t, at(offset));)
    FN(drawElementsInstanced, (GLenum m, int n, GLenum t, double offset, int count), glDrawElementsInstanced(m, n, t, at(offset), count);)

    // Shadere
    def<[](GLenum t) -> JSObjectRef { Current k; return wrap(glCreateShader(t)); }>(c, o, "createShader");
    def<[]() -> JSObjectRef { Current k; return wrap(glCreateProgram()); }>(c, o, "createProgram");
    FN(deleteShader, (Obj s), glDeleteShader(s);)
    FN(deleteProgram, (Obj p), glDeleteProgram(p);)
    FN(shaderSource, (Obj s, std::string t), const char *p = t.c_str(); glShaderSource(s, 1, &p, nullptr);)
    FN(compileShader, (Obj s), glCompileShader(s);)
    FN(attachShader, (Obj p, Obj s), glAttachShader(p, s);)
    FN(detachShader, (Obj p, Obj s), glDetachShader(p, s);)
    FN(bindAttribLocation, (Obj p, GLuint i, std::string n), glBindAttribLocation(p, i, n.c_str());)
    FN(linkProgram, (Obj p), glLinkProgram(p);)
    FN(useProgram, (Obj p), glUseProgram(p);)
    def<[](Obj s, GLenum p) -> JSValueRef { Current k; GLint v = 0; glGetShaderiv(s, p, &v); return p == GL_COMPILE_STATUS || p == GL_DELETE_STATUS ? JSValueMakeBoolean(context, v) : JSValueMakeNumber(context, v); }>(c, o, "getShaderParameter");
    def<[](Obj s, GLenum p) -> JSValueRef { Current k; GLint v = 0; glGetProgramiv(s, p, &v); return p == GL_LINK_STATUS || p == GL_VALIDATE_STATUS || p == GL_DELETE_STATUS ? JSValueMakeBoolean(context, v) : JSValueMakeNumber(context, v); }>(c, o, "getProgramParameter");
    def<[](Obj s) -> std::string { Current k; char log[4096] = ""; glGetShaderInfoLog(s, sizeof log, nullptr, log); return log; }>(c, o, "getShaderInfoLog");
    def<[](Obj s) -> std::string { Current k; char log[4096] = ""; glGetProgramInfoLog(s, sizeof log, nullptr, log); return log; }>(c, o, "getProgramInfoLog");
    def<[](Obj s) -> std::string { Current k; GLint n = 0; glGetShaderiv(s, GL_SHADER_SOURCE_LENGTH, &n); std::string t(MAX(1, n), 0); glGetShaderSource(s, n, nullptr, t.data()); return t.c_str(); }>(c, o, "getShaderSource");
    def<[](Obj p, GLuint i) -> JSValueRef { return active(true, p, i); }>(c, o, "getActiveUniform");
    def<[](Obj p, GLuint i) -> JSValueRef { return active(false, p, i); }>(c, o, "getActiveAttrib");
    def<[](Obj p, std::string n) -> int { Current k; return glGetAttribLocation(p, n.c_str()); }>(c, o, "getAttribLocation");
    def<[](Obj p, std::string n) -> JSValueRef { Current k; GLint i = glGetUniformLocation(p, n.c_str()); return i < 0 ? JSValueMakeNull(context) : (JSValueRef)wrap(i + 1); }>(c, o, "getUniformLocation");
    def<[](Obj p, std::string n) -> unsigned { Current k; return glGetUniformBlockIndex(p, n.c_str()); }>(c, o, "getUniformBlockIndex");
    FN(uniformBlockBinding, (Obj p, GLuint i, GLuint b), glUniformBlockBinding(p, i, b);)
    FN(uniform1f, (Obj u, float x), glUniform1f(loc(u), x);)
    FN(uniform2f, (Obj u, float x, float y), glUniform2f(loc(u), x, y);)
    FN(uniform3f, (Obj u, float x, float y, float z), glUniform3f(loc(u), x, y, z);)
    FN(uniform4f, (Obj u, float x, float y, float z, float w), glUniform4f(loc(u), x, y, z, w);)
    FN(uniform1i, (Obj u, int x), glUniform1i(loc(u), x);)
    FN(uniform2i, (Obj u, int x, int y), glUniform2i(loc(u), x, y);)
    FN(uniform3i, (Obj u, int x, int y, int z), glUniform3i(loc(u), x, y, z);)
    FN(uniform4i, (Obj u, int x, int y, int z, int w), glUniform4i(loc(u), x, y, z, w);)
    FN(uniform1ui, (Obj u, GLuint x), glUniform1ui(loc(u), x);)
    UNIFORM(1, GLfloat, fv, float) UNIFORM(2, GLfloat, fv, float) UNIFORM(3, GLfloat, fv, float) UNIFORM(4, GLfloat, fv, float)
    UNIFORM(1, GLint, iv, int) UNIFORM(2, GLint, iv, int) UNIFORM(3, GLint, iv, int) UNIFORM(4, GLint, iv, int)
    UNIFORM(1, GLuint, uiv, unsigned) UNIFORM(2, GLuint, uiv, unsigned) UNIFORM(3, GLuint, uiv, unsigned) UNIFORM(4, GLuint, uiv, unsigned)
    MATRIX(2) MATRIX(3) MATRIX(4)

    // Teksturer
    MAKE(createTexture, glGenTextures) KILL(deleteTexture, glDeleteTextures)
    FN(bindTexture, (GLenum t, Obj x), glBindTexture(t, x);)
    FN(generateMipmap, (GLenum t), glGenerateMipmap(t);)
    FN(texParameteri, (GLenum t, GLenum p, int v), glTexParameteri(t, p, v);)
    FN(texParameterf, (GLenum t, GLenum p, float v), glTexParameterf(t, p, v);)
    FN(texStorage2D, (GLenum t, int n, GLenum f, int w, int h), glTexStorage2D(t, n, f, w, h);)
    FN(texStorage3D, (GLenum t, int n, GLenum f, int w, int h, int d), glTexStorage3D(t, n, f, w, h, d);)
    // Seks argumenter: et lerret. Ni: tall, med bredde og høyde. x er argument 3 til 9.
    FN(texImage2D, (GLenum t, int level, int inner, Any a, Any b, Any d, Any e, Any f, Any g),
        if (isCanvas(d.c, d.v)) { GLenum fmt = number(a.c, a.v), type = number(b.c, b.v); Upload u(gl, d.c, d.v, 0, 0, fmt, type); glTexImage2D(t, level, inner, u.w, u.h, 0, fmt, type, u.data); return; }
        int w = number(a.c, a.v), h = number(b.c, b.v); GLenum fmt = number(e.c, e.v), type = number(f.c, f.v);
        Upload u(gl, g.c, g.v, w, h, fmt, type);
        glTexImage2D(t, level, inner, w, h, 0, fmt, type, u.data);)
    FN(texSubImage2D, (GLenum t, int level, int x, int y, Any a, Any b, Any d, Any e, Any f),
        if (isCanvas(d.c, d.v)) { GLenum fmt = number(a.c, a.v), type = number(b.c, b.v); Upload u(gl, d.c, d.v, 0, 0, fmt, type); glTexSubImage2D(t, level, x, y, u.w, u.h, fmt, type, u.data); return; }
        int w = number(a.c, a.v), h = number(b.c, b.v); GLenum fmt = number(d.c, d.v), type = number(e.c, e.v);
        Upload u(gl, f.c, f.v, w, h, fmt, type);
        if (u.data) glTexSubImage2D(t, level, x, y, w, h, fmt, type, u.data);)
    FN(texImage3D, (GLenum t, int level, int inner, int w, int h, int d, int, GLenum fmt, GLenum type, Bytes b), glTexImage3D(t, level, inner, w, h, d, 0, fmt, type, b.data);)
    FN(texSubImage3D, (GLenum t, int level, int x, int y, int z, int w, int h, int d, GLenum fmt, GLenum type, Bytes b), if (b.data) glTexSubImage3D(t, level, x, y, z, w, h, d, fmt, type, b.data);)
    FN(copyTexSubImage2D, (GLenum t, int level, int x, int y, int sx, int sy, int w, int h), glCopyTexSubImage2D(t, level, x, y, sx, sy, w, h);)

    // Tegneflater
    MAKE(createFramebuffer, glGenFramebuffers)
    // Slettes den som er bundet, er det skjermen som gjelder, og den har ikke nummer 0 her.
    FN(deleteFramebuffer, (Obj f), GLuint id = f; if (!id) return; glDeleteFramebuffers(1, &id); if (gl.draw == id) gl.draw = 0; if (gl.read == id) gl.read = 0; rebind(gl);)
    MAKE(createRenderbuffer, glGenRenderbuffers) KILL(deleteRenderbuffer, glDeleteRenderbuffers)
    FN(bindFramebuffer, (GLenum t, Obj f),
        if (t != GL_READ_FRAMEBUFFER) gl.draw = f;
        if (t != GL_DRAW_FRAMEBUFFER) gl.read = f;
        glBindFramebuffer(t, f.ptr ? (GLuint)f : gl.fbo);)
    FN(bindRenderbuffer, (GLenum t, Obj r), glBindRenderbuffer(t, r);)
    FN(framebufferTexture2D, (GLenum t, GLenum a, GLenum tt, Obj x, int level), glFramebufferTexture2D(t, a, tt, x, level);)
    FN(framebufferTextureLayer, (GLenum t, GLenum a, Obj x, int level, int layer), glFramebufferTextureLayer(t, a, x, level, layer);)
    FN(framebufferRenderbuffer, (GLenum t, GLenum a, GLenum rt, Obj r), glFramebufferRenderbuffer(t, a, rt, r);)
    FN(renderbufferStorage, (GLenum t, GLenum f, int w, int h), glRenderbufferStorage(t, f == GL_DEPTH_STENCIL ? GL_DEPTH24_STENCIL8 : f, w, h);)
    FN(renderbufferStorageMultisample, (GLenum t, int n, GLenum f, int w, int h), glRenderbufferStorageMultisample(t, n, f, w, h);)
    def<[](GLenum t) -> unsigned { Current k; return glCheckFramebufferStatus(t); }>(c, o, "checkFramebufferStatus");
    FN(blitFramebuffer, (int a, int b, int d, int e, int f, int g, int h, int i, GLuint m, GLenum q), glBlitFramebuffer(a, b, d, e, f, g, h, i, m, q);)
    FN(drawBuffers, (List<unsigned> l), auto v = attachments(l, !gl.draw); glDrawBuffers((GLsizei)v.size(), v.data());)
    FN(readBuffer, (GLenum b), glReadBuffer(b == GL_BACK && !gl.read ? GL_COLOR_ATTACHMENT0 : b);)
    FN(invalidateFramebuffer, (GLenum t, List<unsigned> l), auto v = attachments(l, t == GL_READ_FRAMEBUFFER ? !gl.read : !gl.draw); glInvalidateFramebuffer(t, (GLsizei)v.size(), v.data());)
    FN(readPixels, (int x, int y, int w, int h, GLenum f, GLenum t, Bytes b), if (b.data) glReadPixels(x, y, w, h, f, t, b.data);)
}

void constants(JSContextRef c, JSObjectRef o) {
    static const struct { const char *name; double value; } all[] = {
#include "GLConstants.inc"
    };
    for (auto &k : all) set(c, o, k.name, JSValueMakeNumber(c, k.value));
}

} // namespace

void installGL(JSContextRef c, JSObjectRef native) {
    JSClassDefinition d = kJSClassDefinitionEmpty;
    d.className = "GLObject";
    plain = JSClassCreate(&d);
    d.className = "WebGL2RenderingContext";
    static JSClassRef kind = JSClassCreate(&d);

    // gl(bredde, høyde, antialias, påSkjermen). Alle kontekstene deler metodene (en prototype).
    static JSObjectRef proto;
    proto = JSObjectMake(c, nullptr, nullptr);
    JSValueProtect(c, proto);
    constants(c, proto);
    methods(c, proto);
    def<[](int w, int h, bool antialias, bool onScreen) -> JSValueRef {
        if (closed) hold();
        GL *gl = new GL;
        gl->eagl = [[EAGLContext alloc] initWithAPI:kEAGLRenderingAPIOpenGLES3];
        if (!gl->eagl) { delete gl; return JSValueMakeNull(context); }
        current = gl;
        [EAGLContext setCurrentContext:gl->eagl];
        gl->samples = antialias ? 4 : 0;
        if (onScreen) { gl->layer = gameLayer; screen = gl; }
        allocate(*gl, w, h);
        JSObjectRef o = JSObjectMake(context, kind, gl);
        JSObjectSetPrototype(context, o, proto);
        return o;
    }>(c, native, "gl");
    def<[](Obj x, int w, int h) { allocate(use((GL *)x.ptr), w, h); }>(c, native, "glResize");
    // Leser bildet over til et 2D-lerret (portrettene). WebGL har nederste rad først.
    def<[](Obj x, Obj canvas) {
        GL *gl = &use((GL *)x.ptr);
        Pixels p = canvasPixels(canvas.ptr);
        if (p.w != gl->w || p.h != gl->h) return;
        resolve(*gl);
        glBindFramebuffer(GL_READ_FRAMEBUFFER, gl->shown);
        std::vector<uint8_t> raw((size_t)gl->w * gl->h * 4);
        glPixelStorei(GL_PACK_ALIGNMENT, 4);
        glReadPixels(0, 0, gl->w, gl->h, GL_RGBA, GL_UNSIGNED_BYTE, raw.data());
        for (int y = 0; y < p.h; y++) memcpy(p.data + p.stride * y, raw.data() + (size_t)p.w * 4 * (p.h - 1 - y), (size_t)p.w * 4);
        rebind(*gl);
    }>(c, native, "glRead");
}

void presentGL(void) {
    if (!screen || !drawn) return; // bildetaket hopper over noen bilder
    drawn = false;
    GL &gl = use(screen);
    resolve(gl);
    glBindRenderbuffer(GL_RENDERBUFFER, gl.shownColor);
    [gl.eagl presentRenderbuffer:GL_RENDERBUFFER];
    rebind(gl);
}

void closeGL(void) { std::lock_guard lock(gate); stopped = late = false; closed = true; }
void finishGL(void) { stop(); }
void waitGL(void) { std::unique_lock lock(gate); late = !changed.wait_for(lock, std::chrono::seconds(3), [] { return stopped; }); }
void openGL(void) { std::lock_guard lock(gate); closed = false; changed.notify_all(); }
