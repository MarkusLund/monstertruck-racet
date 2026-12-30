#import <CoreGraphics/CoreGraphics.h>
#import <Foundation/Foundation.h>
#import <QuartzCore/QuartzCore.h>

NS_ASSUME_NONNULL_BEGIN

/// Kjører spillet: JavaScriptCore på en egen tråd, ett bilde per oppdatering av skjermen. Alle meldingene ut kommer på hovedtråden.
@interface Game : NSObject
@property (copy, nullable) void (^onPost)(NSDictionary<NSString *, id> *message); // det siden ville sendt til webkit.messageHandlers
@property (copy, nullable) void (^onShow)(NSString *part, id _Nullable state); // en del av skjermen har ny tilstand (src/tv/ui.js)
@property (copy, nullable) void (^onImage)(NSString *key, CGImageRef _Nullable image); // et portrett eller kart til skjermen
@property (copy, nullable) void (^onError)(NSString *text);
@property (class, readonly) NSString *query; // samme parametere som i adressen på nettet

- (instancetype)initWithLayer:(CALayer *)layer globals:(NSDictionary *)globals;
- (void)startWithScript:(NSURL *)script width:(int)width height:(int)height;
/// window.__native(type, …verdier)
- (void)emit:(NSString *)type values:(NSArray *)values;
- (void)pause;
- (void)resume;
@end

NS_ASSUME_NONNULL_END
