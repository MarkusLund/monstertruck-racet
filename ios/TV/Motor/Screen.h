#pragma once
#import <QuartzCore/QuartzCore.h>
#ifdef __cplusplus
extern "C" {
#endif
extern CALayer *gameLayer; // flaten spillet tegnes på (settes før motoren starter)
void presentGL(void); // viser bildet som er tegnet
// tvOS stopper apper som tegner i bakgrunnen. closeGL (hovedtråden) gjør at neste GL-kall venter til openGL, også midt i byggingen av en bane.
// finishGL (spilltråden) melder at alt er tegnet, og waitGL (hovedtråden) venter på det.
void closeGL(void);
void finishGL(void);
void waitGL(void);
void openGL(void);
#ifdef __cplusplus
}
#endif
