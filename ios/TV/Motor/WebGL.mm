// WebGL2 oppå OpenGL ES 3. Funksjonene heter og oppfører seg som i nettleseren, men bare det three.js bruker er med.
// Hver WebGL-kontekst har sin egen EAGLContext og tegner på en egen flate: spillet på skjermen, portrettene i minnet.
#import <Accelerate/Accelerate.h>
#import <OpenGLES/ES3/gl.h>
#import <OpenGLES/ES3/glext.h>
#import <OpenGLES/EAGL.h>
#import <OpenGLES/EAGLDrawable.h>
#import <QuartzCore/QuartzCore.h>
#include <array>
#include <atomic>
#include <condition_variable>
#include <unordered_map>
#include "JSKit.h"
#include "Motor.h"
#include "Screen.h"
#include "Simulator.h"

using namespace js;

namespace {

// En rute i delt skjerm, og det som er annerledes i hver av dem for shaderne til three.js.
struct Pane { GLint rect[4]; double view[16]; GLfloat projection[16], camera[16], eye[3], sun[3], sky[3]; double planes[6][4]; GLuint shadow = 0; GLfloat shade[16]; };
// Hvor de uniformene ligger i et program, og plassen i verden three.js sendte sist (den sendes bare når den er endret).
struct Slots { GLint projection, camera, eye, modelView, normal, model, sun, sky, shadow, shade; std::array<GLfloat, 16> matrix; };
struct Draw { GLuint array; GLenum mode, type; int first, n, count; bool indexed; const void *offset; unsigned panes; std::array<GLfloat, 16> matrix; };

struct GL {
    EAGLContext *eagl;
    CAEAGLLayer *layer; // nil: tegner i minnet
    GLuint fbo = 0, color = 0, depth = 0; // det tegningen går til, med flere prøver per piksel når samples > 1
    GLuint shown = 0, shownColor = 0; // det som vises, eller leses tilbake
    GLuint mid = 0, midColor = 0; // sammenslåtte prøver før de strekkes ut (bare når det både er flere prøver og lavere oppløsning)
    int w = 0, h = 0, samples = 0;
    int shownW = 0, shownH = 0;
    bool scaled() const { return w != shownW || h != shownH; }
    bool flip = false, premultiply = false;
    GLuint draw = 0, read = 0; // framebufferne JS har bundet (0 = skjermen)
    std::unordered_map<GLuint, Slots> programs;
    GLuint program = 0; // det som er i bruk
    Slots *slots = nullptr;
    std::vector<Pane> panes; // ikke tom: alt tegnes i alle rutene samtidig (se panes lenger ned)
    unsigned mask = ~0u; // hvilke ruter det neste vises i
    std::vector<Draw> waiting;
    GLuint array = 0, bound = 0; // hjørnelista JS har valgt, og den OpenGL har
    GLint viewport[4] = {}, scissor[4] = {};
    GLenum unit = GL_TEXTURE0;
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
inline GL &peek(GL *gl) {
    if (closed.load(std::memory_order_relaxed)) hold();
    if (gl != current) { current = gl; [EAGLContext setCurrentContext:gl->eagl]; }
    return *gl;
}
// Skriver til en buffer. Brukes den fortsatt av det forrige bildet, venter OpenGL til skjermkortet er ferdig med det, og da jobber ikke de
// to samtidig lenger. Byttes alt ut, får bufferen derfor et nytt område, og det gamle blir frigitt når det er tegnet.
void replace(GLenum target, GLintptr to, GLsizeiptr size, const void *data) {
    GLint whole = 0, usage = 0;
    if (to == 0) glGetBufferParameteriv(target, GL_BUFFER_SIZE, &whole);
    if (whole != size) {
        // En bit: bare bremsesporene gjør det, og de skriver nye felt bak dem som tegnes. Da er det ingenting å vente på.
        void *at = size ? glMapBufferRange(target, to, size, GL_MAP_WRITE_BIT | GL_MAP_INVALIDATE_RANGE_BIT | GL_MAP_UNSYNCHRONIZED_BIT) : nullptr;
        if (at) { memcpy(at, data, size); if (glUnmapBuffer(target)) return; }
        glBufferSubData(target, to, size, data);
        return;
    }
    glGetBufferParameteriv(target, GL_BUFFER_USAGE, &usage);
    glBufferData(target, size, data, (GLenum)usage);
}
void flush(GL &gl);
// Det samme for alt som endrer noe: tegningene som venter på det (se flush) må ut først.
inline GL &use(GL *gl) {
    if (!peek(gl).panes.empty()) flush(*gl);
    return *gl;
}
inline GL &use() { return use((GL *)JSObjectGetPrivate(self)); }
struct Current { GL &gl; Current() : gl(use()) {} };
struct Waiting { GL &gl; Waiting() : gl(peek((GL *)JSObjectGetPrivate(self))) {} };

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
    if (!gl.layer) {
        glRenderbufferStorage(GL_RENDERBUFFER, GL_RGBA8, w, h);
        gl.shownW = w; gl.shownH = h;
    } else if (!gl.shownW) {
        // Flaten på skjermen har alltid full størrelse. Ber spillet om færre piksler (når det går tregt), tegnes bildet på en mindre flate og
        // strekkes ut i resolve. Å bytte størrelse på selve skjermflaten ga et svart blink.
        gl.layer.drawableProperties = @{ kEAGLDrawablePropertyRetainedBacking: @NO, kEAGLDrawablePropertyColorFormat: kEAGLColorFormatRGBA8 };
        [gl.eagl renderbufferStorage:GL_RENDERBUFFER fromDrawable:gl.layer];
        glGetRenderbufferParameteriv(GL_RENDERBUFFER, GL_RENDERBUFFER_WIDTH, &gl.shownW);
        glGetRenderbufferParameteriv(GL_RENDERBUFFER, GL_RENDERBUFFER_HEIGHT, &gl.shownH);
    }
    glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_RENDERBUFFER, gl.shownColor);
    if (gl.samples > 1 && gl.scaled()) {
        if (!gl.mid) { glGenFramebuffers(1, &gl.mid); glGenRenderbuffers(1, &gl.midColor); }
        glBindFramebuffer(GL_FRAMEBUFFER, gl.mid);
        glBindRenderbuffer(GL_RENDERBUFFER, gl.midColor);
        glRenderbufferStorage(GL_RENDERBUFFER, GL_RGBA8, w, h);
        glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_RENDERBUFFER, gl.midColor);
    }

    glBindFramebuffer(GL_FRAMEBUFFER, gl.fbo);
    if (gl.samples > 1) {
        glBindRenderbuffer(GL_RENDERBUFFER, gl.color);
        glRenderbufferStorageMultisample(GL_RENDERBUFFER, gl.samples, GL_RGBA8, gl.w, gl.h);
        glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_RENDERBUFFER, gl.color);
    } else if (gl.scaled()) {
        glBindRenderbuffer(GL_RENDERBUFFER, gl.color);
        glRenderbufferStorage(GL_RENDERBUFFER, GL_RGBA8, gl.w, gl.h);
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

// Slår sammen prøvene og strekker bildet til full størrelse, så det kan vises eller leses. Det som ikke skal brukes mer, kastes, så
// skjermkortet slipper å skrive det til minnet.
void resolve(GL &gl) {
    const GLenum drop[] = { GL_DEPTH_STENCIL_ATTACHMENT, GL_COLOR_ATTACHMENT0 };
    const bool many = gl.samples > 1, scaled = gl.scaled();
    glBindFramebuffer(GL_READ_FRAMEBUFFER, gl.fbo);
    if (!many && !scaled) { glInvalidateFramebuffer(GL_READ_FRAMEBUFFER, 1, drop); return; } // tegnet rett på skjermflaten
    GLboolean scissor = glIsEnabled(GL_SCISSOR_TEST);
    if (scissor) glDisable(GL_SCISSOR_TEST);
    if (many) {
        glBindFramebuffer(GL_DRAW_FRAMEBUFFER, scaled ? gl.mid : gl.shown);
        glBlitFramebuffer(0, 0, gl.w, gl.h, 0, 0, gl.w, gl.h, GL_COLOR_BUFFER_BIT, GL_NEAREST);
        glInvalidateFramebuffer(GL_READ_FRAMEBUFFER, 2, drop);
        if (scaled) glBindFramebuffer(GL_READ_FRAMEBUFFER, gl.mid);
    }
    if (scaled) {
        glBindFramebuffer(GL_DRAW_FRAMEBUFFER, gl.shown);
        glBlitFramebuffer(0, 0, gl.w, gl.h, 0, 0, gl.shownW, gl.shownH, GL_COLOR_BUFFER_BIT, GL_LINEAR);
        if (many) glInvalidateFramebuffer(GL_READ_FRAMEBUFFER, 1, drop + 1); else glInvalidateFramebuffer(GL_READ_FRAMEBUFFER, 2, drop);
    }
    if (scissor) glEnable(GL_SCISSOR_TEST);
}
void rebind(GL &gl) {
    glBindFramebuffer(GL_DRAW_FRAMEBUFFER, gl.draw ?: gl.fbo);
    glBindFramebuffer(GL_READ_FRAMEBUFFER, gl.read ?: gl.fbo);
}

// ---------- Alle rutene i én omgang ----------
// Delt skjerm viser de samme tingene fra flere kameraer. I stedet for at three.js går gjennom hele scenen én gang per rute (dyrt
// uten JIT), gjør den det én gang, og hver tegning gjentas her i rutene den skal vises i. Det eneste som er ulikt fra rute til rute
// er utsnittet og uniformene i Slots, og dem regner vi ut likt som three.js. Se src/render/panes.js.
Slots find(GLuint p) {
    auto at = [p](const char *name) { return glGetUniformLocation(p, name); };
    return { at("projectionMatrix"), at("viewMatrix"), at("cameraPosition"), at("modelViewMatrix"), at("normalMatrix"), at("modelMatrix"), at("directionalLights[0].direction"), at("hemisphereLights[0].direction"), at("directionalShadowMap[0]"), at("directionalShadowMatrix[0]"), {} };
}
void setProgram(GL &gl, GLuint p) {
    glUseProgram(gl.program = p);
    auto known = gl.programs.find(p);
    gl.slots = !p ? nullptr : &(known == gl.programs.end() ? gl.programs.emplace(p, find(p)).first : known)->second;
}
void forget(GL &gl, GLuint p) { if (gl.slots && gl.programs.count(p) && gl.slots == &gl.programs[p]) gl.slots = nullptr; gl.programs.erase(p); }

void issue(const Draw &d) {
    if (d.indexed) d.count < 0 ? glDrawElements(d.mode, d.n, d.type, d.offset) : glDrawElementsInstanced(d.mode, d.n, d.type, d.offset, d.count);
    else d.count < 0 ? glDrawArrays(d.mode, d.first, d.n) : glDrawArraysInstanced(d.mode, d.first, d.n, d.count);
}
void bindArray(GL &gl, GLuint a) { if (a != gl.bound) glBindVertexArray(gl.bound = a); }

// matrixWorldInverse · matrixWorld, og den inverse transponerte av de tre første radene (Matrix3.getNormalMatrix).
void setModel(const Slots &s, const Pane &p, const GLfloat *m) {
    double a[16];
    GLfloat mv[16], n[9];
    for (int c = 0; c < 4; c++) for (int r = 0; r < 4; r++) {
        double v = 0;
        for (int k = 0; k < 4; k++) v += p.view[k * 4 + r] * m[c * 4 + k];
        mv[c * 4 + r] = a[c * 4 + r] = v;
    }
    glUniformMatrix4fv(s.modelView, 1, GL_FALSE, mv);
    if (s.normal < 0) return;
    double x = a[5] * a[10] - a[6] * a[9], y = a[6] * a[8] - a[4] * a[10], z = a[4] * a[9] - a[5] * a[8], det = a[0] * x + a[1] * y + a[2] * z;
    double k = det ? 1 / det : 0;
    const double out[9] = { x, y, z, a[2] * a[9] - a[1] * a[10], a[0] * a[10] - a[2] * a[8], a[1] * a[8] - a[0] * a[9], a[1] * a[6] - a[2] * a[5], a[2] * a[4] - a[0] * a[6], a[0] * a[5] - a[1] * a[4] };
    for (int i = 0; i < 9; i++) n[i] = out[i] * k;
    glUniformMatrix3fv(s.normal, 1, GL_FALSE, n);
}

// Tegner det som venter. Tegninger etter hverandre med samme program og materiale (bitene av bakken, ruter med trær) samles, så
// hver rute bare settes opp én gang for dem. Rekkefølgen i hver rute er den three.js valgte.
void flush(GL &gl) {
    if (gl.waiting.empty() || !gl.slots) { gl.waiting.clear(); bindArray(gl, gl.array); return; }
    const Slots &s = *gl.slots;
    const std::array<GLfloat, 16> *sent = nullptr;
    GLint unit = -1;
    if (s.shadow >= 0 && gl.panes[0].shadow) glGetUniformiv(gl.program, s.shadow, &unit);
    auto shadow = [&](const Pane &p) { glActiveTexture(GL_TEXTURE0 + unit); glBindTexture(GL_TEXTURE_2D, p.shadow); glActiveTexture(gl.unit); };
    for (size_t i = 0; i < gl.panes.size(); i++) {
        const Pane &p = gl.panes[i];
        const std::array<GLfloat, 16> *last = nullptr;
        for (const Draw &d : gl.waiting) {
            if (!(d.panes >> i & 1)) continue;
            if (!last) {
                glViewport(p.rect[0], p.rect[1], p.rect[2], p.rect[3]);
                glScissor(p.rect[0], p.rect[1], p.rect[2], p.rect[3]);
                glUniformMatrix4fv(s.projection, 1, GL_FALSE, p.projection);
                if (s.camera >= 0) glUniformMatrix4fv(s.camera, 1, GL_FALSE, p.camera);
                if (s.eye >= 0) glUniform3fv(s.eye, 1, p.eye);
                if (s.sun >= 0) glUniform3fv(s.sun, 1, p.sun);
                if (s.sky >= 0) glUniform3fv(s.sky, 1, p.sky);
                if (unit >= 0) { shadow(p); glUniformMatrix4fv(s.shade, 1, GL_FALSE, p.shade); }
            }
            if (s.model >= 0 && (!sent || *sent != d.matrix)) glUniformMatrix4fv(s.model, 1, GL_FALSE, d.matrix.data());
            if (!last || *last != d.matrix) setModel(s, p, d.matrix.data());
            sent = last = &d.matrix;
            bindArray(gl, d.array);
            issue(d);
        }
    }
    if (unit >= 0) shadow(gl.panes[0]); // det three.js tror er valgt
    gl.waiting.clear();
    bindArray(gl, gl.array);
}

void draw(GL &gl, Draw d) {
    if (gl.panes.empty()) { issue(d); return; }
    if (!gl.slots) return;
    d.array = gl.array; d.panes = gl.mask; d.matrix = gl.slots->matrix;
    gl.waiting.push_back(d);
}

// En uniform three.js setter. De som er ulike i hver rute settes i flush, utenom modellmatrisen, som huskes.
template <class F> void uniform(GL &gl, GLint at, const GLfloat *v, F send) {
    if (at < 0 || !v) return;
    Slots *s = gl.slots;
    const bool all = !gl.panes.empty();
    if (s && (at == s->model || (all && at == s->modelView))) std::copy(v, v + 16, s->matrix.begin()); // begge er plassen i verden (se panes.js)
    if (all) {
        if (s) for (GLint mine : { s->projection, s->camera, s->eye, s->modelView, s->normal, s->model, s->sun, s->sky }) if (at == mine) return;
        flush(gl);
    }
    send();
}

// tall: retningen til sola og opp (i verden), så utsnitt (4), projeksjon (16), kameramatrise (16) og kameraets plass (3) per rute.
void setPanes(GL &gl, const double *v, size_t n) {
    flush(gl);
    gl.panes.clear();
    gl.mask = ~0u;
    const double *dir = v;
    for (size_t at = 6; v && at + 39 <= n; at += 39) {
        const double *r = v + at, *proj = r + 4, *view = r + 20;
        Pane p;
        for (int i = 0; i < 4; i++) p.rect[i] = r[i];
        std::copy(view, view + 16, p.view);
        std::copy(view, view + 16, p.camera);
        std::copy(proj, proj + 16, p.projection);
        std::copy(r + 36, r + 39, p.eye);
        for (int k = 0; k < 2; k++) { // transformDirection
            const double *d = dir + k * 3;
            double o[3], len = 0;
            for (int i = 0; i < 3; i++) { o[i] = view[i] * d[0] + view[4 + i] * d[1] + view[8 + i] * d[2]; len += o[i] * o[i]; }
            for (int i = 0; i < 3; i++) (k ? p.sky : p.sun)[i] = o[i] / std::sqrt(len);
        }
        double m[16];
        for (int c = 0; c < 4; c++) for (int i = 0; i < 4; i++) { m[c * 4 + i] = 0; for (int k = 0; k < 4; k++) m[c * 4 + i] += proj[k * 4 + i] * view[c * 4 + k]; }
        for (int i = 0; i < 6; i++) { // planene rundt synsfeltet (Frustum.setFromProjectionMatrix)
            double *q = p.planes[i], sign = i % 2 ? -1 : 1, len = 0;
            for (int c = 0; c < 4; c++) q[c] = m[c * 4 + 3] + sign * m[c * 4 + i / 2];
            len = std::sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2]);
            for (int c = 0; c < 4; c++) q[c] /= len;
        }
        gl.panes.push_back(p);
    }
    if (gl.panes.empty()) { // three.js tror utsnittet er det den satte sist
        glViewport(gl.viewport[0], gl.viewport[1], gl.viewport[2], gl.viewport[3]);
        glScissor(gl.scissor[0], gl.scissor[1], gl.scissor[2], gl.scissor[3]);
    }
}

// Hvilke ruter hver kule (x, y, z, radius, rekkevidde) synes i, som bit i masks.
void cull(GL &gl, const float *b, int *masks, size_t n) {
    for (size_t i = 0; i < n; i++, b += 5) {
        masks[i] = 0;
        for (size_t k = 0; k < gl.panes.size(); k++) {
            const Pane &p = gl.panes[k];
            bool in = b[4] == INFINITY || std::sqrt(std::pow(b[0] - p.eye[0], 2) + std::pow(b[1] - p.eye[1], 2) + std::pow(b[2] - p.eye[2], 2)) - b[3] < b[4];
            for (int q = 0; in && q < 6; q++) in = p.planes[q][0] * b[0] + p.planes[q][1] * b[1] + p.planes[q][2] * b[2] + p.planes[q][3] >= -b[3];
            if (in) masks[i] |= 1 << k;
        }
    }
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
#define DRAW(name, params, ...) def<[] params { Waiting k; draw(k.gl, __VA_ARGS__); }>(c, o, #name);
#define MATRIX(N) \
    def<[](Obj u, bool t, List<float> v) { Waiting k; uniform(k.gl, loc(u), v.data, [&] { glUniformMatrix##N##fv(loc(u), (GLsizei)(v.n / (N * N)), t, v.data); }); }>(c, o, "uniformMatrix" #N "fv");

void methods(JSContextRef c, JSObjectRef o) {
    // Tilstand
    FN(activeTexture, (GLenum t), glActiveTexture(gl.unit = t);)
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
    FN(scissor, (int x, int y, int w, int h), glScissor(x, y, w, h); const GLint r[] = { x, y, w, h }; std::copy(r, r + 4, gl.scissor);)
    FN(viewport, (int x, int y, int w, int h), glViewport(x, y, w, h); const GLint r[] = { x, y, w, h }; std::copy(r, r + 4, gl.viewport);)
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
    MAKE(createVertexArray, glGenVertexArrays)
    FN(deleteVertexArray, (Obj a), GLuint id = a; if (!id) return; glDeleteVertexArrays(1, &id); if (gl.bound == id) gl.bound = gl.array = 0;)
    FN(bindBuffer, (GLenum t, Obj b), glBindBuffer(t, b);)
    FN(bindBufferBase, (GLenum t, GLuint i, Obj b), glBindBufferBase(t, i, b);)
    def<[](Obj a) { Waiting k; k.gl.array = a; if (k.gl.panes.empty()) bindArray(k.gl, a); }>(c, o, "bindVertexArray");
    FN(bufferData, (GLenum t, Any v, GLenum usage),
        if (JSValueIsNumber(v.c, v.v)) glBufferData(t, (GLsizeiptr)number(v.c, v.v), nullptr, usage);
        else { Bytes b = bytes(v.c, v.v); glBufferData(t, b.size, b.data, usage); })
    FN(bufferSubData, (GLenum t, double to, Bytes b, unsigned from, unsigned count),
        size_t start = from * b.unit; size_t size = count ? count * b.unit : b.size - start;
        if (b.data && start + size <= b.size) replace(t, (GLintptr)to, size, b.data + start);)
    FN(enableVertexAttribArray, (GLuint i), glEnableVertexAttribArray(i);)
    FN(disableVertexAttribArray, (GLuint i), glDisableVertexAttribArray(i);)
    FN(vertexAttribDivisor, (GLuint i, GLuint d), glVertexAttribDivisor(i, d);)
    FN(vertexAttribPointer, (GLuint i, int size, GLenum t, bool n, int stride, double offset), glVertexAttribPointer(i, size, t, n, stride, at(offset));)
    FN(vertexAttribIPointer, (GLuint i, int size, GLenum t, int stride, double offset), glVertexAttribIPointer(i, size, t, stride, at(offset));)
    FN(vertexAttrib1fv, (GLuint i, List<float> v), glVertexAttrib1fv(i, v.data);)
    FN(vertexAttrib2fv, (GLuint i, List<float> v), glVertexAttrib2fv(i, v.data);)
    FN(vertexAttrib3fv, (GLuint i, List<float> v), glVertexAttrib3fv(i, v.data);)
    FN(vertexAttrib4fv, (GLuint i, List<float> v), glVertexAttrib4fv(i, v.data);)
    DRAW(drawArrays, (GLenum m, int first, int n), { .mode = m, .first = first, .n = n, .count = -1 })
    DRAW(drawArraysInstanced, (GLenum m, int first, int n, int count), { .mode = m, .first = first, .n = n, .count = count })
    DRAW(drawElements, (GLenum m, int n, GLenum t, double offset), { .mode = m, .type = t, .n = n, .count = -1, .indexed = true, .offset = at(offset) })
    DRAW(drawElementsInstanced, (GLenum m, int n, GLenum t, double offset, int count), { .mode = m, .type = t, .n = n, .count = count, .indexed = true, .offset = at(offset) })
    // Alle rutene i én omgang (src/render/panes.js): panes(tall | null), shade(rute, skyggekart, matrise),
    // sees(rutene det neste vises i) og inside(kuler, svar).
    def<[](Bytes b) { Waiting k; setPanes(k.gl, (const double *)b.data, b.size / 8); }>(c, o, "panes");
    def<[](unsigned i, Obj map, List<float> m) { Waiting k; if (i >= k.gl.panes.size() || m.n < 16) return; Pane &p = k.gl.panes[i]; p.shadow = map; std::copy(m.data, m.data + 16, p.shade); }>(c, o, "shade");
    def<[](unsigned mask) { Waiting k; k.gl.mask = mask; }>(c, o, "sees");
    def<[](List<float> balls, List<int> masks) { Waiting k; if (masks.data) cull(k.gl, balls.data, (int *)masks.data, MIN(masks.n, balls.n / 5)); }>(c, o, "inside");

    // Shadere
    def<[](GLenum t) -> JSObjectRef { Current k; return wrap(glCreateShader(t)); }>(c, o, "createShader");
    def<[]() -> JSObjectRef { Current k; return wrap(glCreateProgram()); }>(c, o, "createProgram");
    FN(deleteShader, (Obj s), glDeleteShader(s);)
    FN(deleteProgram, (Obj p), glDeleteProgram(p); forget(gl, p);)
    FN(shaderSource, (Obj s, std::string t), const char *p = t.c_str(); glShaderSource(s, 1, &p, nullptr);)
    FN(compileShader, (Obj s), glCompileShader(s);)
    FN(attachShader, (Obj p, Obj s), glAttachShader(p, s);)
    FN(detachShader, (Obj p, Obj s), glDetachShader(p, s);)
    FN(bindAttribLocation, (Obj p, GLuint i, std::string n), glBindAttribLocation(p, i, n.c_str());)
    FN(linkProgram, (Obj p), glLinkProgram(p); forget(gl, p);)
    FN(useProgram, (Obj p), setProgram(gl, p);)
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
    def<[](Obj u, float x, float y, float z) { Waiting k; const float v[] = { x, y, z }; uniform(k.gl, loc(u), v, [&] { glUniform3f(loc(u), x, y, z); }); }>(c, o, "uniform3f");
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
        if (p.w != gl->w || p.h != gl->h || gl->scaled()) return;
        resolve(*gl);
        glBindFramebuffer(GL_READ_FRAMEBUFFER, gl->shown);
        std::vector<uint8_t> raw((size_t)gl->w * gl->h * 4);
        glPixelStorei(GL_PACK_ALIGNMENT, 4);
        glReadPixels(0, 0, gl->w, gl->h, GL_RGBA, GL_UNSIGNED_BYTE, raw.data());
        for (int y = 0; y < p.h; y++) memcpy(p.data + p.stride * y, raw.data() + (size_t)p.w * 4 * (p.h - 1 - y), (size_t)p.w * 4);
        rebind(*gl);
    }>(c, native, "glRead");
}

bool presentGL(double *gpu) {
    if (!screen || !drawn) return false; // bildetaket hopper over noen bilder
    drawn = false;
    GL &gl = use(screen);
    resolve(gl);
    if (gpu) {
        const double from = CACurrentMediaTime();
        glFinish();
        *gpu = CACurrentMediaTime() - from;
    }
    glBindRenderbuffer(GL_RENDERBUFFER, gl.shownColor);
    [gl.eagl presentRenderbuffer:GL_RENDERBUFFER]; // ikke afterMinimumDuration: på en ekte Apple TV sluttet bildet da å bli vist
    rebind(gl);
    return true;
}

void closeGL(void) { std::lock_guard lock(gate); stopped = late = false; closed = true; }
void finishGL(void) { stop(); }
void waitGL(void) { std::unique_lock lock(gate); late = !changed.wait_for(lock, std::chrono::seconds(3), [] { return stopped; }); }
void openGL(void) { std::lock_guard lock(gate); closed = false; changed.notify_all(); }
