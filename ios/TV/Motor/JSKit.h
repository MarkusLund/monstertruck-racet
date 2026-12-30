// Hjelpere for å lage JavaScript-funksjoner av vanlige C++-lambdaer. Argumentene oversettes etter typen de har i lambdaen.
#pragma once
#import <JavaScriptCore/JavaScriptCore.h>
#include <cmath>
#include <cstring>
#include <string>
#include <type_traits>
#include <utility>
#include <vector>

namespace js {

// Et objekt motoren har laget (tekstur, buffer, lydnode …). `ptr` er tallet eller pekeren som ble lagt i det, 0 for null.
struct Obj { uintptr_t ptr; operator unsigned() const { return (unsigned)ptr; } };
// Innholdet i en TypedArray eller ArrayBuffer. size er bytes, unit er bytes per element.
struct Bytes { uint8_t *data = nullptr; size_t size = 0, unit = 1; };
// Tall fra en TypedArray eller en vanlig liste.
template <class T> struct List { const T *data; size_t n; std::vector<T> own; };
// Argumentet slik det er.
struct Any { JSContextRef c; JSValueRef v; };

inline double number(JSContextRef c, JSValueRef v) { return JSValueToNumber(c, v, nullptr); }
inline std::string text(JSContextRef c, JSValueRef v) {
    JSStringRef s = JSValueToStringCopy(c, v, nullptr);
    if (!s) return "";
    std::string out(JSStringGetMaximumUTF8CStringSize(s), 0);
    out.resize(JSStringGetUTF8CString(s, out.data(), out.size()) - 1);
    JSStringRelease(s);
    return out;
}
inline JSValueRef str(JSContextRef c, const std::string &s) {
    JSStringRef j = JSStringCreateWithUTF8CString(s.c_str());
    JSValueRef v = JSValueMakeString(c, j);
    JSStringRelease(j);
    return v;
}
inline void set(JSContextRef c, JSObjectRef o, const char *name, JSValueRef v) {
    JSStringRef j = JSStringCreateWithUTF8CString(name);
    JSObjectSetProperty(c, o, j, v, 0, nullptr);
    JSStringRelease(j);
}
inline JSValueRef get(JSContextRef c, JSObjectRef o, const char *name) {
    JSStringRef j = JSStringCreateWithUTF8CString(name);
    JSValueRef v = JSObjectGetProperty(c, o, j, nullptr);
    JSStringRelease(j);
    return v;
}
inline uintptr_t handle(JSContextRef c, JSValueRef v) {
    return JSValueIsObject(c, v) ? (uintptr_t)JSObjectGetPrivate((JSObjectRef)v) : 0;
}

inline Bytes bytes(JSContextRef c, JSValueRef v) {
    if (!v || !JSValueIsObject(c, v)) return {};
    JSObjectRef o = (JSObjectRef)v;
    JSTypedArrayType t = JSValueGetTypedArrayType(c, v, nullptr);
    if (t == kJSTypedArrayTypeNone) return {};
    if (t == kJSTypedArrayTypeArrayBuffer) return { (uint8_t *)JSObjectGetArrayBufferBytesPtr(c, o, nullptr), JSObjectGetArrayBufferByteLength(c, o, nullptr), 1 };
    // Pekeren viser til starten av bufferen, ikke til starten av utsnittet.
    size_t size = JSObjectGetTypedArrayByteLength(c, o, nullptr), n = JSObjectGetTypedArrayLength(c, o, nullptr);
    uint8_t *base = (uint8_t *)JSObjectGetTypedArrayBytesPtr(c, o, nullptr);
    return { base ? base + JSObjectGetTypedArrayByteOffset(c, o, nullptr) : nullptr, size, n ? size / n : 1 };
}

template <class T> List<T> list(JSContextRef c, JSValueRef v) {
    List<T> out{ nullptr, 0, {} };
    if (!v || !JSValueIsObject(c, v)) return out;
    JSTypedArrayType want = std::is_same_v<T, float> ? kJSTypedArrayTypeFloat32Array : std::is_same_v<T, int> ? kJSTypedArrayTypeInt32Array : kJSTypedArrayTypeUint32Array;
    if (JSValueGetTypedArrayType(c, v, nullptr) == want) {
        Bytes b = bytes(c, v);
        out.data = (const T *)b.data;
        out.n = b.size / sizeof(T);
        return out;
    }
    JSObjectRef o = (JSObjectRef)v;
    size_t n = (size_t)number(c, get(c, o, "length"));
    out.own.resize(n);
    for (size_t i = 0; i < n; i++) out.own[i] = (T)number(c, JSObjectGetPropertyAtIndex(c, o, (unsigned)i, nullptr));
    out.data = out.own.data();
    out.n = n;
    return out;
}

template <class T> T arg(JSContextRef c, size_t n, const JSValueRef a[], size_t i) {
    if constexpr (std::is_same_v<T, Any>) return { c, i < n ? a[i] : JSValueMakeUndefined(c) };
    else if constexpr (std::is_same_v<T, Obj>) return { i < n ? handle(c, a[i]) : 0 };
    else if constexpr (std::is_same_v<T, Bytes>) return i < n ? bytes(c, a[i]) : Bytes{};
    else if constexpr (std::is_same_v<T, List<float>>) return i < n ? list<float>(c, a[i]) : List<float>{};
    else if constexpr (std::is_same_v<T, List<int>>) return i < n ? list<int>(c, a[i]) : List<int>{};
    else if constexpr (std::is_same_v<T, List<unsigned>>) return i < n ? list<unsigned>(c, a[i]) : List<unsigned>{};
    else if constexpr (std::is_same_v<T, std::string>) return i < n ? text(c, a[i]) : std::string();
    else if constexpr (std::is_same_v<T, bool>) return i < n && JSValueToBoolean(c, a[i]);
    else if constexpr (std::is_floating_point_v<T>) return i < n ? (T)number(c, a[i]) : T(0);
    else {
        double d = i < n ? number(c, a[i]) : 0;
        return std::isfinite(d) ? (T)(long long)d : T(0); // også ~0 og 0xFFFFFFFF
    }
}

inline JSValueRef value(JSContextRef c, JSValueRef v) { return v; }
inline JSValueRef value(JSContextRef c, JSObjectRef v) { return v; }
inline JSValueRef value(JSContextRef c, bool v) { return JSValueMakeBoolean(c, v); }
inline JSValueRef value(JSContextRef c, double v) { return JSValueMakeNumber(c, v); }
inline JSValueRef value(JSContextRef c, int v) { return JSValueMakeNumber(c, v); }
inline JSValueRef value(JSContextRef c, unsigned v) { return JSValueMakeNumber(c, v); }
inline JSValueRef value(JSContextRef c, const std::string &v) { return str(c, v); }

// Objektet funksjonen ble kalt på, for dem som trenger det (WebGL med flere kontekster).
inline thread_local JSContextRef context = nullptr;
inline thread_local JSObjectRef self = nullptr;

template <auto F, class R, class... A> JSValueRef call(JSContextRef c, JSObjectRef, JSObjectRef me, size_t n, const JSValueRef a[], JSValueRef *, R (*)(A...)) {
    context = c;
    self = me;
    return [&]<size_t... I>(std::index_sequence<I...>) -> JSValueRef {
        if constexpr (std::is_void_v<R>) { F(arg<A>(c, n, a, I)...); return JSValueMakeUndefined(c); }
        else return value(c, F(arg<A>(c, n, a, I)...));
    }(std::index_sequence_for<A...>{});
}
template <auto F> JSValueRef entry(JSContextRef c, JSObjectRef f, JSObjectRef me, size_t n, const JSValueRef a[], JSValueRef *e) { return call<F>(c, f, me, n, a, e, +F); }

template <auto F> void def(JSContextRef c, JSObjectRef o, const char *name) {
    JSStringRef j = JSStringCreateWithUTF8CString(name);
    JSObjectSetProperty(c, o, j, JSObjectMakeFunctionWithCallback(c, j, entry<F>), 0, nullptr);
    JSStringRelease(j);
}

} // namespace js
