#pragma once
#import <Foundation/Foundation.h>

#ifdef __cplusplus
extern "C" {
#endif
// The native plugin adapter exists exclusively inside the isolated worker.
typedef struct DawPlugin DawPlugin;
typedef struct {
    UInt32 frame;
    int32_t note;
    UInt8 channel,pitch,velocity;
} DawMidiEvent;
typedef struct {
    UInt32 count,frame,frames;
    bool overflow;
    DawMidiEvent events[16384];
} DawMidiTake;
static inline void orion_record_note(DawMidiTake *take, UInt32 offset, int channel, int key, int velocity, int32_t note) {
    if (!take || offset>=take->frames || channel<0 || channel>15 || key<0 || key>127 || velocity<0 || velocity>127) return;
    if (take->count>=16384) {take->overflow=true;return;}
    DawMidiEvent event={take->frame+offset,note,(UInt8)channel,(UInt8)key,(UInt8)velocity};
    take->events[take->count++]=event;
}
void orion_plugin_take(DawPlugin *plugin,DawMidiTake *take);
typedef struct {
    UInt32 numerator,denominator,bar;
    double downbeat,timeShift;
    double from,to,fromSeconds,toSeconds;
} DawMeter;
void orion_plugin_clock(DawPlugin *plugin,double tempo,double shift,DawMeter meter);
enum { OrionStateBytes = 512 * 1024 };
@class NSView;
NSString *orion_encode_state(NSString *key,NSData *data);
NSData *orion_decode_state(NSString *key,NSString *text);
NSString *orion_plugin_state(DawPlugin *plugin);
NSArray *orion_plugin_catalog(void);
DawPlugin *orion_plugin_open(NSDictionary *request, BOOL live, double tempo, NSString **error);
void orion_plugin_close(DawPlugin *plugin);
NSDictionary *orion_plugin_details(DawPlugin *plugin);
BOOL orion_plugin_instrument(DawPlugin *plugin);
UInt32 orion_plugin_latency(DawPlugin *plugin);
BOOL orion_plugin_midi(DawPlugin *plugin, UInt32 status, UInt32 key, UInt32 level);
NSString *orion_plugin_update(DawPlugin *plugin, NSDictionary *request);
BOOL orion_plugin_attach(DawPlugin *plugin, NSView *parent);
void orion_plugin_detach(DawPlugin *plugin);
BOOL orion_plugin_wants_close(DawPlugin *plugin);
NSArray *orion_plugin_edits(DawPlugin *plugin);
BOOL orion_plugin_process(DawPlugin *plugin, UInt32 position, UInt32 count, const int16_t *pcm,
                          UInt32 length, float *left, float *right);
BOOL orion_plugin_effect(DawPlugin *plugin, UInt32 position, UInt32 count, const float *a,
                         const float *b, const float *auxA, const float *auxB, float *left, float *right);
BOOL orion_plugin_bus(DawPlugin *plugin, UInt32 bus, UInt32 count, float *left, float *right);
#ifdef __cplusplus
}
#endif
