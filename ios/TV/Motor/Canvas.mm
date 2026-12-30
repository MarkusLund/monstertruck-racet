// Lerret med 2D-kontekst oppå CoreGraphics. Tilstanden (farger, skrift, strekbredde) ligger i JS (src/tv/browser.js) og sendes
// med når noe tegnes. Her ligger pikslene, stien, klippingen og koordinatsystemet.
#import <CoreText/CoreText.h>
#import <UIKit/UIKit.h>
#include "JSKit.h"
#include "Motor.h"

using namespace js;

struct Canvas2D {
    CGContextRef g = nullptr;
    int w = 0, h = 0;
    ~Canvas2D() { CGContextRelease(g); }

    // Nytt innhold: tomt, uten sti og med øverste venstre hjørne som origo, slik nettleseren gjør det når bredde eller høyde settes.
    void size(int width, int height) {
        CGContextRelease(g);
        w = MAX(1, width); h = MAX(1, height);
        static CGColorSpaceRef rgb = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
        g = CGBitmapContextCreate(nullptr, w, h, 8, (size_t)w * 4, rgb, (CGBitmapInfo)kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big);
        CGContextTranslateCTM(g, 0, h);
        CGContextScaleCTM(g, 1, -1);
    }
    uint8_t *data() { return (uint8_t *)CGBitmapContextGetData(g); }
    size_t stride() { return CGBitmapContextGetBytesPerRow(g); }
};

static JSClassRef canvasClass;
static Canvas2D &of(Obj o) { return *(Canvas2D *)o.ptr; }

// JavaScriptCore vet ikke at det ligger flere MB bak det lille objektet, og ville latt lerretene hope seg opp før det ryddet. Derfor
// henger pikslene ved som en ArrayBuffer: størrelsen teller med, men ingen leser den.
static JSObjectRef weigh(JSContextRef c, JSObjectRef o) {
    Canvas2D *k = (Canvas2D *)JSObjectGetPrivate(o);
    set(c, o, "pixels", JSObjectMakeArrayBufferWithBytesNoCopy(c, k->data(), k->stride() * k->h, nullptr, nullptr, nullptr));
    return o;
}

Pixels canvasPixels(uintptr_t p) { Canvas2D &c = *(Canvas2D *)p; return { c.data(), c.w, c.h, c.stride() }; }
CGImageRef canvasImage(uintptr_t p) { return p ? CGBitmapContextCreateImage(((Canvas2D *)p)->g) : nullptr; }
bool isCanvas(JSContextRef c, JSValueRef v) { return JSValueIsObjectOfClass(c, v, canvasClass); }

namespace {

// Malingen: fire tall er en farge. Ellers [type, x0, y0, r0, x1, y1, r1, så posisjon og farge for hvert stopp].
struct Paint {
    const List<float> &p;
    bool gradient() const { return p.n > 4; }
    void color(CGContextRef g, bool stroke) const {
        if (p.n < 4) return;
        if (stroke) CGContextSetRGBStrokeColor(g, p.data[0], p.data[1], p.data[2], p.data[3]);
        else CGContextSetRGBFillColor(g, p.data[0], p.data[1], p.data[2], p.data[3]);
    }
    // Fyller det som er klippet ut.
    void draw(CGContextRef g) const {
        const float *v = p.data;
        size_t n = (p.n - 7) / 5;
        std::vector<CGFloat> at(n), rgba(n * 4);
        for (size_t i = 0; i < n; i++) { at[i] = v[7 + i * 5]; for (int k = 0; k < 4; k++) rgba[i * 4 + k] = v[8 + i * 5 + k]; }
        static CGColorSpaceRef rgb = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
        CGGradientRef gr = CGGradientCreateWithColorComponents(rgb, rgba.data(), at.data(), n);
        CGGradientDrawingOptions both = kCGGradientDrawsBeforeStartLocation | kCGGradientDrawsAfterEndLocation;
        if (v[0] == 0) CGContextDrawLinearGradient(g, gr, CGPointMake(v[1], v[2]), CGPointMake(v[4], v[5]), both);
        else CGContextDrawRadialGradient(g, gr, CGPointMake(v[1], v[2]), v[3], CGPointMake(v[4], v[5]), v[6], both);
        CGGradientRelease(gr);
    }
};

// Blandingen, gjennomsiktigheten og skyggen som gjelder mens noe tegnes. fx: [alfa, blanding, skygge x, y, uskarphet, r, g, b, a].
struct Effects {
    CGContextRef g;
    bool layer;
    Effects(CGContextRef g, const List<float> &fx, bool gradient) : g(g), layer(false) {
        CGContextSaveGState(g);
        if (fx.n < 2) return;
        CGContextSetAlpha(g, fx.data[0]);
        CGContextSetBlendMode(g, (CGBlendMode)(int)fx.data[1]);
        if (fx.n >= 9 && fx.data[8] > 0) {
            CGColorRef color = CGColorCreateSRGB(fx.data[5], fx.data[6], fx.data[7], fx.data[8]);
            CGContextSetShadowWithColor(g, CGSizeMake(fx.data[2], -fx.data[3]), fx.data[4], color); // skyggen følger ikke koordinatsystemet
            CGColorRelease(color);
            if (gradient) { CGContextBeginTransparencyLayer(g, nullptr); layer = true; } // skyggen skal komme av formen, ikke av fargeovergangen
        }
    }
    ~Effects() { if (layer) CGContextEndTransparencyLayer(g); CGContextRestoreGState(g); }
};

void path(CGContextRef g, CGPathRef p) { CGContextBeginPath(g); CGContextAddPath(g, p); }

// En sti som skal beholdes: CoreGraphics tømmer den når den tegnes, men nettleseren gjør ikke det.
struct Keep {
    CGContextRef g;
    CGPathRef p;
    explicit Keep(CGContextRef g) : g(g), p(CGContextIsPathEmpty(g) ? nullptr : CGContextCopyPath(g)) {}
    ~Keep() { if (p) { path(g, p); CGPathRelease(p); } }
};

void fill(CGContextRef g, const List<float> &paint, const List<float> &fx, bool evenOdd) {
    Paint p{ paint };
    Effects e(g, fx, p.gradient());
    if (p.gradient()) { evenOdd ? CGContextEOClip(g) : CGContextClip(g); p.draw(g); }
    else { p.color(g, false); evenOdd ? CGContextEOFillPath(g) : CGContextFillPath(g); }
}
// line: [bredde, ende, hjørne, gjæring, så streker og mellomrom]
void stroke(CGContextRef g, const List<float> &paint, const List<float> &fx, const List<float> &line) {
    Paint p{ paint };
    Effects e(g, fx, p.gradient());
    CGContextSetLineWidth(g, line.data[0]);
    CGContextSetLineCap(g, (CGLineCap)(int)line.data[1]);
    CGContextSetLineJoin(g, (CGLineJoin)(int)line.data[2]);
    CGContextSetMiterLimit(g, line.data[3]);
    if (line.n > 5) {
        std::vector<CGFloat> dash(line.data + 5, line.data + line.n);
        CGContextSetLineDash(g, line.data[4], dash.data(), dash.size());
    }
    if (p.gradient()) { CGContextReplacePathWithStrokedPath(g); CGContextClip(g); p.draw(g); }
    else {
        // CoreGraphics deler lange streker i biter, og er fargen gjennomsiktig, blir det mørke flekker der de møtes. Som en flate er det én form.
        const bool clear = p.p.n == 4 && p.p.data[3] * (fx.n ? fx.data[0] : 1) < 1;
        p.color(g, !clear);
        if (clear) { CGContextReplacePathWithStrokedPath(g); CGContextFillPath(g); }
        else CGContextStrokePath(g);
    }
}

// Skriften fra CSS-teksten er alt delt opp i JS: størrelse, vekt (100–900), kursiv og et eventuelt navn.
UIFont *fontFor(float px, float weight, bool italic, const std::string &family) {
    static const CGFloat weights[] = { UIFontWeightUltraLight, UIFontWeightThin, UIFontWeightLight, UIFontWeightRegular, UIFontWeightMedium, UIFontWeightSemibold, UIFontWeightBold, UIFontWeightHeavy, UIFontWeightBlack };
    CGFloat w = weights[MAX(0, MIN(8, (int)roundf(weight / 100) - 1))];
    // Den i familien som er nærmest i vekt. (Et søk med familie og vekt i én beskrivelse gir bare halvfet.)
    UIFont *best = nil;
    CGFloat off = INFINITY;
    if (!family.empty()) for (NSString *name in [UIFont fontNamesForFamilyName:@(family.c_str())]) {
        UIFont *f = [UIFont fontWithName:name size:px];
        NSDictionary *traits = [f.fontDescriptor objectForKey:UIFontDescriptorTraitsAttribute];
        const bool leans = f.fontDescriptor.symbolicTraits & UIFontDescriptorTraitItalic;
        const CGFloat d = fabs([traits[UIFontWeightTrait] doubleValue] - w) + (leans == italic ? 0 : 10);
        if (f && d < off) { best = f; off = d; }
    }
    if (best) return best;
    UIFont *font = [UIFont systemFontOfSize:px weight:w];
    if (italic) {
        UIFontDescriptor *d = [font.fontDescriptor fontDescriptorWithSymbolicTraits:font.fontDescriptor.symbolicTraits | UIFontDescriptorTraitItalic];
        if (d) font = [UIFont fontWithDescriptor:d size:px];
    }
    return font;
}
CTLineRef textLine(const std::string &s, UIFont *font) {
    NSAttributedString *a = [[NSAttributedString alloc] initWithString:@(s.c_str()) ?: @"" attributes:@{ NSFontAttributeName: font, (id)kCTForegroundColorFromContextAttributeName: @YES }];
    return CTLineCreateWithAttributedString((CFAttributedStringRef)a);
}

} // namespace

void installCanvas(JSContextRef c, JSObjectRef native) {
    JSClassDefinition d = kJSClassDefinitionEmpty;
    d.className = "Canvas2D";
    d.finalize = [](JSObjectRef o) { delete (Canvas2D *)JSObjectGetPrivate(o); };
    canvasClass = JSClassCreate(&d);

    JSObjectRef o = JSObjectMake(c, nullptr, nullptr);
    set(c, native, "c2d", o);
#define FN(name, params, ...) def<[] params { __VA_ARGS__ }>(c, o, #name);
#define G of(k).g
    def<[](int w, int h) -> JSObjectRef { Canvas2D *k = new Canvas2D; k->size(w, h); return weigh(context, JSObjectMake(context, canvasClass, k)); }>(c, o, "make");
    FN(size, (Any k, int w, int h), of({ handle(k.c, k.v) }).size(w, h); weigh(k.c, (JSObjectRef)k.v);)
    FN(save, (Obj k), CGContextSaveGState(G);)
    FN(restore, (Obj k), CGContextRestoreGState(G);)
    FN(translate, (Obj k, double x, double y), CGContextTranslateCTM(G, x, y);)
    FN(scale, (Obj k, double x, double y), CGContextScaleCTM(G, x, y);)
    FN(rotate, (Obj k, double a), CGContextRotateCTM(G, a);)
    FN(transform, (Obj k, double a, double b, double d, double e, double x, double y), CGContextConcatCTM(G, CGAffineTransformMake(a, b, d, e, x, y));)
    FN(reset, (Obj k), CGContextConcatCTM(G, CGAffineTransformInvert(CGContextGetCTM(G))); CGContextTranslateCTM(G, 0, of(k).h); CGContextScaleCTM(G, 1, -1);)

    FN(begin, (Obj k), CGContextBeginPath(G);)
    FN(close, (Obj k), if (!CGContextIsPathEmpty(G)) CGContextClosePath(G);)
    FN(move, (Obj k, double x, double y), CGContextMoveToPoint(G, x, y);)
    FN(line, (Obj k, double x, double y), if (CGContextIsPathEmpty(G)) CGContextMoveToPoint(G, x, y); else CGContextAddLineToPoint(G, x, y);)
    FN(quad, (Obj k, double a, double b, double x, double y), if (CGContextIsPathEmpty(G)) CGContextMoveToPoint(G, a, b); CGContextAddQuadCurveToPoint(G, a, b, x, y);)
    FN(cubic, (Obj k, double a, double b, double d, double e, double x, double y), if (CGContextIsPathEmpty(G)) CGContextMoveToPoint(G, a, b); CGContextAddCurveToPoint(G, a, b, d, e, x, y);)
    FN(rect, (Obj k, double x, double y, double w, double h), CGContextAddRect(G, CGRectMake(x, y, w, h));)
    FN(round, (Obj k, double x, double y, double w, double h, double r),
        double c = MAX(0, MIN(r, MIN(fabs(w), fabs(h)) / 2)); // like mye i begge retninger, ellers blir hjørnene avlange
        CGPathRef p = CGPathCreateWithRoundedRect(CGRectStandardize(CGRectMake(x, y, w, h)), c, c, nullptr);
        CGContextAddPath(G, p); CGPathRelease(p);)
    // Bue og ellipse: samme retning som i nettleseren (y peker nedover, så «med klokka» er omvendt i CoreGraphics).
    FN(ellipse, (Obj k, double x, double y, double rx, double ry, double turn, double from, double to, bool counter),
        double full = 2 * M_PI; double sweep = to - from;
        if (!counter && sweep >= full) sweep = full; else if (counter && sweep <= -full) sweep = -full;
        else if (!counter) { sweep = fmod(sweep, full); if (sweep < 0) sweep += full; }
        else { sweep = fmod(sweep, full); if (sweep > 0) sweep -= full; }
        CGAffineTransform m = CGAffineTransformScale(CGAffineTransformRotate(CGAffineTransformMakeTranslation(x, y), turn), rx, ry);
        CGMutablePathRef p = CGPathCreateMutable();
        CGPathAddRelativeArc(p, &m, 0, 0, 1, from, sweep);
        CGPoint first = CGPointApplyAffineTransform(CGPointMake(cos(from), sin(from)), m);
        if (CGContextIsPathEmpty(G)) CGContextAddPath(G, p);
        else { // buen henger sammen med det som er tegnet før
            CGContextAddLineToPoint(G, first.x, first.y);
            CGPathApplyWithBlock(p, ^(const CGPathElement *e) { if (e->type == kCGPathElementAddCurveToPoint) CGContextAddCurveToPoint(G, e->points[0].x, e->points[0].y, e->points[1].x, e->points[1].y, e->points[2].x, e->points[2].y); });
        }
        CGPathRelease(p);)

    FN(fill, (Obj k, List<float> paint, List<float> fx, bool evenOdd), Keep keep(G); if (keep.p) fill(G, paint, fx, evenOdd);)
    FN(stroke, (Obj k, List<float> paint, List<float> fx, List<float> line), Keep keep(G); if (keep.p) stroke(G, paint, fx, line);)
    // Klippingen skal vare til restore, så stien kan ikke legges tilbake inne i en lagret tilstand.
    FN(clip, (Obj k, bool evenOdd), Keep keep(G); if (keep.p) { evenOdd ? CGContextEOClip(G) : CGContextClip(G); } else CGContextClipToRect(G, CGRectZero);)
    FN(fillRect, (Obj k, double x, double y, double w, double h, List<float> paint, List<float> fx), Keep keep(G); CGContextBeginPath(G); CGContextAddRect(G, CGRectMake(x, y, w, h)); fill(G, paint, fx, false);)
    FN(strokeRect, (Obj k, double x, double y, double w, double h, List<float> paint, List<float> fx, List<float> line), Keep keep(G); CGContextBeginPath(G); CGContextAddRect(G, CGRectMake(x, y, w, h)); stroke(G, paint, fx, line);)
    FN(clearRect, (Obj k, double x, double y, double w, double h), CGContextClearRect(G, CGRectMake(x, y, w, h));)

    // align: 0 = venstre, 0,5 = midten, 1 = høyre. base: 0 = grunnlinjen, 1 = midten, 2 = toppen, 3 = bunnen. line uten innhold: fylt tekst.
    FN(text, (Obj k, std::string s, double x, double y, float px, float weight, bool italic, std::string family, double align, int base, List<float> paint, List<float> fx, List<float> line),
        CGContextRef g = G;
        UIFont *font = fontFor(px, weight, italic, family);
        CTLineRef t = textLine(s, font);
        double width = CTLineGetTypographicBounds(t, nullptr, nullptr, nullptr);
        double up = font.ascender; double down = -font.descender; double em = px / (up + down); // midten, toppen og bunnen gjelder em-firkanten, som i Chrome
        double dy = (base == 1 ? (up - down) / 2 : base == 2 ? up : base == 3 ? -down : 0) * em;
        Keep keep(g);
        Paint p{ paint };
        Effects e(g, fx, false);
        p.color(g, false); p.color(g, true);
        CGContextSetTextMatrix(g, CGAffineTransformIdentity);
        CGContextTranslateCTM(g, x - width * align, y + dy);
        CGContextScaleCTM(g, 1, -1);
        CGContextSetTextPosition(g, 0, 0);
        if (line.n) { CGContextSetLineWidth(g, line.data[0]); CGContextSetLineJoin(g, (CGLineJoin)(int)line.data[2]); CGContextSetTextDrawingMode(g, kCGTextStroke); }
        else CGContextSetTextDrawingMode(g, p.gradient() ? kCGTextClip : kCGTextFill);
        CTLineDraw(t, g);
        if (p.gradient() && !line.n) { CGContextScaleCTM(g, 1, -1); CGContextTranslateCTM(g, width * align - x, -y - dy); p.draw(g); }
        CFRelease(t);)
    def<[](std::string s, float px, float weight, bool italic, std::string family) -> double {
        CTLineRef t = textLine(s, fontFor(px, weight, italic, family));
        double w = CTLineGetTypographicBounds(t, nullptr, nullptr, nullptr);
        CFRelease(t);
        return w;
    }>(c, o, "measure");

    // Et utsnitt av et annet lerret.
    FN(image, (Obj k, Obj from, double sx, double sy, double sw, double sh, double x, double y, double w, double h, List<float> fx),
        CGImageRef all = canvasImage(from.ptr);
        if (!all) return;
        Keep keep(G);
        Effects e(G, fx, false);
        // Hele bildet tegnes, og plassen til utsnittet klippes ut, så et utsnitt utenfor bildet eller midt i en piksel havner riktig.
        double kx = w / sw; double ky = h / sh;
        if (sx || sy || sw != of(from).w || sh != of(from).h) CGContextClipToRect(G, CGRectMake(x, y, w, h));
        CGContextTranslateCTM(G, x - sx * kx, y + (of(from).h - sy) * ky);
        CGContextScaleCTM(G, 1, -1);
        CGContextSetInterpolationQuality(G, kCGInterpolationHigh);
        CGContextDrawImage(G, CGRectMake(0, 0, of(from).w * kx, of(from).h * ky), all);
        CGImageRelease(all);)

    // Pikslene i JS har alfa for seg (ikke ganget inn). Det som er utenfor lerretet, er gjennomsiktig.
    FN(get, (Obj k, int x, int y, int w, int h, Bytes to),
        Canvas2D &s = of(k);
        CGContextFlush(s.g);
        for (int r = 0; r < h; r++) for (int q = 0; q < w; q++) {
            uint8_t *d = to.data + ((size_t)r * w + q) * 4;
            int px = x + q; int py = y + r;
            if (px < 0 || py < 0 || px >= s.w || py >= s.h) { memset(d, 0, 4); continue; }
            const uint8_t *p = s.data() + s.stride() * py + px * 4; int a = p[3];
            for (int i = 0; i < 3; i++) d[i] = a == 255 || !a ? p[i] : MIN(255, (p[i] * 255 + a / 2) / a);
            d[3] = a;
        })
    FN(put, (Obj k, int x, int y, int w, int h, Bytes from),
        Canvas2D &s = of(k);
        for (int r = 0; r < h; r++) for (int q = 0; q < w; q++) {
            int px = x + q; int py = y + r;
            if (px < 0 || py < 0 || px >= s.w || py >= s.h) continue;
            const uint8_t *p = from.data + ((size_t)r * w + q) * 4; uint8_t *d = s.data() + s.stride() * py + px * 4; int a = p[3];
            for (int i = 0; i < 3; i++) d[i] = a == 255 ? p[i] : (p[i] * a + 127) / 255;
            d[3] = a;
        })
}
