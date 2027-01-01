#pragma once
#import <QuartzCore/QuartzCore.h>
#ifdef __cplusplus
extern "C" {
#endif
extern CALayer *gameLayer; // flaten spillet tegnes på (settes før motoren starter)
// Viser bildet som er tegnet. Gir false når det ikke er noe nytt.
// gpu: er den satt, venter vi til skjermkortet er ferdig og måler hvor lenge (bare til prøver: da går ikke de to samtidig).
bool presentGL(double *gpu);
// tvOS stopper apper som tegner i bakgrunnen. closeGL (hovedtråden) gjør at neste GL-kall venter til openGL, også midt i byggingen av en bane.
// finishGL (spilltråden) melder at alt er tegnet, og waitGL (hovedtråden) venter på det.
void closeGL(void);
void finishGL(void);
void waitGL(void);
void openGL(void);
#ifdef __cplusplus
}
#endif
