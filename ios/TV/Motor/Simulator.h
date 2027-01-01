// Bare i simulatoren: Apples OpenGL ES tegner der på prosessoren (minutter per bilde), så vi låner ANGLE fra WebKit, som bruker Metal.
// Det er et privat bibliotek og er aldri med i appen for en ekte Apple TV, der OpenGLES.framework bruker GPU-en.
#pragma once
#import <TargetConditionals.h>
#if TARGET_OS_SIMULATOR
#import <OpenGLES/ES3/gl.h>
#import <OpenGLES/ES3/glext.h>
#import <QuartzCore/QuartzCore.h>
#include <dlfcn.h>

namespace angle {
inline void *lib() { static void *h = dlopen("/System/Library/PrivateFrameworks/WebCore.framework/Frameworks/libANGLE-shared.dylib", RTLD_NOW); return h; }
template <typename F> F *find(const char *name, F *) {
    F *f = (F *)dlsym(lib(), name);
    if (!f) NSLog(@"ANGLE mangler %s", name);
    return f;
}
#define ANGLE(f) inline auto *const f = find("GL_" #f, &::gl##f);
ANGLE(ActiveTexture) ANGLE(AttachShader) ANGLE(BindAttribLocation) ANGLE(BindBuffer) ANGLE(BindBufferBase) ANGLE(BindFramebuffer)
ANGLE(BindRenderbuffer) ANGLE(BindTexture) ANGLE(BindVertexArray) ANGLE(BlendColor) ANGLE(BlendEquation) ANGLE(BlendEquationSeparate)
ANGLE(BlendFunc) ANGLE(BlendFuncSeparate) ANGLE(BlitFramebuffer) ANGLE(BufferData) ANGLE(BufferSubData) ANGLE(CheckFramebufferStatus)
ANGLE(Clear) ANGLE(ClearBufferiv) ANGLE(ClearBufferuiv) ANGLE(ClearColor) ANGLE(ClearDepthf) ANGLE(ClearStencil)
ANGLE(ColorMask) ANGLE(CompileShader) ANGLE(CopyTexSubImage2D) ANGLE(CreateProgram) ANGLE(CreateShader) ANGLE(CullFace)
ANGLE(DeleteBuffers) ANGLE(DeleteFramebuffers) ANGLE(DeleteProgram) ANGLE(DeleteRenderbuffers) ANGLE(DeleteShader) ANGLE(DeleteTextures)
ANGLE(DeleteVertexArrays) ANGLE(DepthFunc) ANGLE(DepthMask) ANGLE(DetachShader) ANGLE(Disable) ANGLE(DisableVertexAttribArray)
ANGLE(DrawArrays) ANGLE(DrawArraysInstanced) ANGLE(DrawBuffers) ANGLE(DrawElements) ANGLE(DrawElementsInstanced) ANGLE(Enable)
ANGLE(EnableVertexAttribArray) ANGLE(Finish) ANGLE(Flush) ANGLE(FramebufferRenderbuffer) ANGLE(FramebufferTexture2D) ANGLE(FramebufferTextureLayer)
ANGLE(FrontFace) ANGLE(GenBuffers) ANGLE(GenFramebuffers) ANGLE(GenRenderbuffers) ANGLE(GenTextures) ANGLE(GenVertexArrays)
ANGLE(GenerateMipmap) ANGLE(GetActiveAttrib) ANGLE(GetActiveUniform) ANGLE(GetAttribLocation) ANGLE(GetError) ANGLE(GetFloatv)
ANGLE(GetIntegerv) ANGLE(GetProgramInfoLog) ANGLE(GetProgramiv) ANGLE(GetRenderbufferParameteriv) ANGLE(GetShaderInfoLog) ANGLE(GetShaderPrecisionFormat)
ANGLE(GetShaderSource) ANGLE(GetShaderiv) ANGLE(GetString) ANGLE(GetUniformBlockIndex) ANGLE(GetUniformiv) ANGLE(GetUniformLocation) ANGLE(InvalidateFramebuffer)
ANGLE(IsEnabled) ANGLE(LineWidth) ANGLE(LinkProgram) ANGLE(PixelStorei) ANGLE(PolygonOffset) ANGLE(ReadBuffer)
ANGLE(ReadPixels) ANGLE(RenderbufferStorage) ANGLE(RenderbufferStorageMultisample) ANGLE(Scissor) ANGLE(ShaderSource) ANGLE(StencilFunc)
ANGLE(StencilMask) ANGLE(StencilOp) ANGLE(TexImage2D) ANGLE(TexImage3D) ANGLE(TexParameterf) ANGLE(TexParameteri)
ANGLE(TexStorage2D) ANGLE(TexStorage3D) ANGLE(TexSubImage2D) ANGLE(TexSubImage3D) ANGLE(Uniform1f) ANGLE(Uniform1fv)
ANGLE(Uniform1i) ANGLE(Uniform1iv) ANGLE(Uniform1ui) ANGLE(Uniform1uiv) ANGLE(Uniform2f) ANGLE(Uniform2fv)
ANGLE(Uniform2i) ANGLE(Uniform2iv) ANGLE(Uniform2uiv) ANGLE(Uniform3f) ANGLE(Uniform3fv) ANGLE(Uniform3i)
ANGLE(Uniform3iv) ANGLE(Uniform3uiv) ANGLE(Uniform4f) ANGLE(Uniform4fv) ANGLE(Uniform4i) ANGLE(Uniform4iv)
ANGLE(Uniform4uiv) ANGLE(UniformBlockBinding) ANGLE(UniformMatrix2fv) ANGLE(UniformMatrix3fv) ANGLE(UniformMatrix4fv) ANGLE(UseProgram)
ANGLE(VertexAttrib1fv) ANGLE(VertexAttrib2fv) ANGLE(VertexAttrib3fv) ANGLE(VertexAttrib4fv) ANGLE(VertexAttribDivisor) ANGLE(VertexAttribIPointer)
ANGLE(VertexAttribPointer) ANGLE(Viewport)
#undef ANGLE
} // namespace angle
#define glActiveTexture angle::ActiveTexture
#define glAttachShader angle::AttachShader
#define glBindAttribLocation angle::BindAttribLocation
#define glBindBuffer angle::BindBuffer
#define glBindBufferBase angle::BindBufferBase
#define glBindFramebuffer angle::BindFramebuffer
#define glBindRenderbuffer angle::BindRenderbuffer
#define glBindTexture angle::BindTexture
#define glBindVertexArray angle::BindVertexArray
#define glBlendColor angle::BlendColor
#define glBlendEquation angle::BlendEquation
#define glBlendEquationSeparate angle::BlendEquationSeparate
#define glBlendFunc angle::BlendFunc
#define glBlendFuncSeparate angle::BlendFuncSeparate
#define glBlitFramebuffer angle::BlitFramebuffer
#define glBufferData angle::BufferData
#define glBufferSubData angle::BufferSubData
#define glCheckFramebufferStatus angle::CheckFramebufferStatus
#define glClear angle::Clear
#define glClearBufferiv angle::ClearBufferiv
#define glClearBufferuiv angle::ClearBufferuiv
#define glClearColor angle::ClearColor
#define glClearDepthf angle::ClearDepthf
#define glClearStencil angle::ClearStencil
#define glColorMask angle::ColorMask
#define glCompileShader angle::CompileShader
#define glCopyTexSubImage2D angle::CopyTexSubImage2D
#define glCreateProgram angle::CreateProgram
#define glCreateShader angle::CreateShader
#define glCullFace angle::CullFace
#define glDeleteBuffers angle::DeleteBuffers
#define glDeleteFramebuffers angle::DeleteFramebuffers
#define glDeleteProgram angle::DeleteProgram
#define glDeleteRenderbuffers angle::DeleteRenderbuffers
#define glDeleteShader angle::DeleteShader
#define glDeleteTextures angle::DeleteTextures
#define glDeleteVertexArrays angle::DeleteVertexArrays
#define glDepthFunc angle::DepthFunc
#define glDepthMask angle::DepthMask
#define glDetachShader angle::DetachShader
#define glDisable angle::Disable
#define glDisableVertexAttribArray angle::DisableVertexAttribArray
#define glDrawArrays angle::DrawArrays
#define glDrawArraysInstanced angle::DrawArraysInstanced
#define glDrawBuffers angle::DrawBuffers
#define glDrawElements angle::DrawElements
#define glDrawElementsInstanced angle::DrawElementsInstanced
#define glEnable angle::Enable
#define glEnableVertexAttribArray angle::EnableVertexAttribArray
#define glFinish angle::Finish
#define glFlush angle::Flush
#define glFramebufferRenderbuffer angle::FramebufferRenderbuffer
#define glFramebufferTexture2D angle::FramebufferTexture2D
#define glFramebufferTextureLayer angle::FramebufferTextureLayer
#define glFrontFace angle::FrontFace
#define glGenBuffers angle::GenBuffers
#define glGenFramebuffers angle::GenFramebuffers
#define glGenRenderbuffers angle::GenRenderbuffers
#define glGenTextures angle::GenTextures
#define glGenVertexArrays angle::GenVertexArrays
#define glGenerateMipmap angle::GenerateMipmap
#define glGetActiveAttrib angle::GetActiveAttrib
#define glGetActiveUniform angle::GetActiveUniform
#define glGetAttribLocation angle::GetAttribLocation
#define glGetError angle::GetError
#define glGetFloatv angle::GetFloatv
#define glGetIntegerv angle::GetIntegerv
#define glGetProgramInfoLog angle::GetProgramInfoLog
#define glGetProgramiv angle::GetProgramiv
#define glGetRenderbufferParameteriv angle::GetRenderbufferParameteriv
#define glGetShaderInfoLog angle::GetShaderInfoLog
#define glGetShaderPrecisionFormat angle::GetShaderPrecisionFormat
#define glGetShaderSource angle::GetShaderSource
#define glGetShaderiv angle::GetShaderiv
#define glGetString angle::GetString
#define glGetUniformBlockIndex angle::GetUniformBlockIndex
#define glGetUniformLocation angle::GetUniformLocation
#define glGetUniformiv angle::GetUniformiv
#define glInvalidateFramebuffer angle::InvalidateFramebuffer
#define glIsEnabled angle::IsEnabled
#define glLineWidth angle::LineWidth
#define glLinkProgram angle::LinkProgram
#define glPixelStorei angle::PixelStorei
#define glPolygonOffset angle::PolygonOffset
#define glReadBuffer angle::ReadBuffer
#define glReadPixels angle::ReadPixels
#define glRenderbufferStorage angle::RenderbufferStorage
#define glRenderbufferStorageMultisample angle::RenderbufferStorageMultisample
#define glScissor angle::Scissor
#define glShaderSource angle::ShaderSource
#define glStencilFunc angle::StencilFunc
#define glStencilMask angle::StencilMask
#define glStencilOp angle::StencilOp
#define glTexImage2D angle::TexImage2D
#define glTexImage3D angle::TexImage3D
#define glTexParameterf angle::TexParameterf
#define glTexParameteri angle::TexParameteri
#define glTexStorage2D angle::TexStorage2D
#define glTexStorage3D angle::TexStorage3D
#define glTexSubImage2D angle::TexSubImage2D
#define glTexSubImage3D angle::TexSubImage3D
#define glUniform1f angle::Uniform1f
#define glUniform1fv angle::Uniform1fv
#define glUniform1i angle::Uniform1i
#define glUniform1iv angle::Uniform1iv
#define glUniform1ui angle::Uniform1ui
#define glUniform1uiv angle::Uniform1uiv
#define glUniform2f angle::Uniform2f
#define glUniform2fv angle::Uniform2fv
#define glUniform2i angle::Uniform2i
#define glUniform2iv angle::Uniform2iv
#define glUniform2uiv angle::Uniform2uiv
#define glUniform3f angle::Uniform3f
#define glUniform3fv angle::Uniform3fv
#define glUniform3i angle::Uniform3i
#define glUniform3iv angle::Uniform3iv
#define glUniform3uiv angle::Uniform3uiv
#define glUniform4f angle::Uniform4f
#define glUniform4fv angle::Uniform4fv
#define glUniform4i angle::Uniform4i
#define glUniform4iv angle::Uniform4iv
#define glUniform4uiv angle::Uniform4uiv
#define glUniformBlockBinding angle::UniformBlockBinding
#define glUniformMatrix2fv angle::UniformMatrix2fv
#define glUniformMatrix3fv angle::UniformMatrix3fv
#define glUniformMatrix4fv angle::UniformMatrix4fv
#define glUseProgram angle::UseProgram
#define glVertexAttrib1fv angle::VertexAttrib1fv
#define glVertexAttrib2fv angle::VertexAttrib2fv
#define glVertexAttrib3fv angle::VertexAttrib3fv
#define glVertexAttrib4fv angle::VertexAttrib4fv
#define glVertexAttribDivisor angle::VertexAttribDivisor
#define glVertexAttribIPointer angle::VertexAttribIPointer
#define glVertexAttribPointer angle::VertexAttribPointer
#define glViewport angle::Viewport

/// Samme metoder som EAGLContext.
@interface AngleContext : NSObject
@end
@implementation AngleContext {
    void *_context, *_surface;
    GLuint _fbo;
    int _w, _h;
}
static void *display, *config;
#define EGL(name, R, ...) ((R (*)(__VA_ARGS__))dlsym(angle::lib(), "EGL_" #name))

- (instancetype)initWithAPI:(int)api {
    self = [super init];
    if (!display) {
        const intptr_t metal[] = { 0x3203, 0x3489, 0x3038 }; // EGL_PLATFORM_ANGLE_TYPE_ANGLE, …_METAL_ANGLE, EGL_NONE
        display = EGL(GetPlatformDisplay, void *, unsigned, void *, const intptr_t *)(0x3202, nullptr, metal);
        EGL(Initialize, unsigned, void *, int *, int *)(display, nullptr, nullptr);
        const int want[] = { 0x3024, 8, 0x3023, 8, 0x3022, 8, 0x3021, 8, 0x3040, 0x40, 0x3033, 4, 0x3038 }; // RGBA8, ES3, vindu
        int n = 0;
        EGL(ChooseConfig, unsigned, void *, const int *, void **, int, int *)(display, want, &config, 1, &n);
    }
    const int version[] = { 0x3098, 3, 0x3038 };
    _context = EGL(CreateContext, void *, void *, void *, void *, const int *)(display, config, nullptr, version);
    return _context ? self : nil;
}
+ (void)setCurrentContext:(AngleContext *)c { EGL(MakeCurrent, unsigned, void *, void *, void *, void *)(display, c->_surface, c->_surface, c->_context); }

- (void)renderbufferStorage:(GLenum)target fromDrawable:(CALayer *)layer {
    if (!_surface) {
        const int none[] = { 0x3038 };
        _surface = EGL(CreateWindowSurface, void *, void *, void *, void *, const int *)(display, config, (__bridge void *)layer, none);
        [CATransaction flush];
        [AngleContext setCurrentContext:self];
        glGenFramebuffers(1, &_fbo);
    }
    _w = round(layer.bounds.size.width * layer.contentsScale);
    _h = round(layer.bounds.size.height * layer.contentsScale);
    glRenderbufferStorage(target, GL_RGBA8, _w, _h);
}

- (void)presentRenderbuffer:(GLenum)target {
    GLint shown = 0;
    glGetIntegerv(GL_RENDERBUFFER_BINDING, &shown);
    glBindFramebuffer(GL_READ_FRAMEBUFFER, _fbo);
    glFramebufferRenderbuffer(GL_READ_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_RENDERBUFFER, shown);
    glBindFramebuffer(GL_DRAW_FRAMEBUFFER, 0);
    GLboolean scissor = glIsEnabled(GL_SCISSOR_TEST);
    glDisable(GL_SCISSOR_TEST);
    glBlitFramebuffer(0, 0, _w, _h, 0, 0, _w, _h, GL_COLOR_BUFFER_BIT, GL_NEAREST);
    if (scissor) glEnable(GL_SCISSOR_TEST);
    EGL(SwapBuffers, unsigned, void *, void *)(display, _surface);
}
@end
#define EAGLContext AngleContext
#endif
