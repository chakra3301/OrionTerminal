// Audio Unit worker. This file is only entered by the short-lived helper
// process. Its input contains a JSON request, NUL, then optional PCM WAV data.
// It never accepts a bundle path or plugin binary. It may receive a bounded
// plugin snapshot after a user explicitly selects Restore snapshot.
#import <Foundation/Foundation.h>
#import <AudioToolbox/AudioToolbox.h>
#import <AudioUnit/AudioUnit.h>
#import <AudioToolbox/AUCocoaUIView.h>
#import <CoreMIDI/MIDIServices.h>
#import <AppKit/AppKit.h>
#import "daw_au_plugins.h"
#include <unistd.h>
#include <fcntl.h>
#include <errno.h>
#include <math.h>
#include <poll.h>
#include <stdatomic.h>

enum {
    Rate = 44100, Slice = 512, MaxFrames = 180 * Rate, MaxNotes = 8192,
    MaxParams = 1024, MaxHeader = 1024 * 1024, MaxAudio = 44 + MaxFrames * 4,
};

static NSDictionary *failure(NSString *message) {
    return @{@"error": message};
}

static NSDictionary *statusError(NSString *what, OSStatus code) {
    return failure([NSString stringWithFormat:@"%@ (Audio Unit status %d).", what, (int)code]);
}

static BOOL number(id value, double lo, double hi) {
    return [value isKindOfClass:NSNumber.class] && isfinite([value doubleValue]) &&
        [value doubleValue] >= lo && [value doubleValue] <= hi;
}

static BOOL integer(id value, double lo, double hi) {
    return number(value, lo, hi) && floor([value doubleValue]) == [value doubleValue];
}

static NSString *label(NSString *text) {
    if (![text isKindOfClass:NSString.class]) return @"";
    return text.length <= 180 ? text : [text substringToIndex:180];
}

static NSString *identifier(AudioComponentDescription d) {
    return [NSString stringWithFormat:@"%08x%08x%08x", (unsigned)d.componentType,
        (unsigned)d.componentSubType, (unsigned)d.componentManufacturer];
}

static NSString *kind(OSType type) {
    if (type == kAudioUnitType_MusicDevice) return @"instrument";
    if (type == kAudioUnitType_MusicEffect) return @"musicEffect";
    if (type == kAudioUnitType_Effect) return @"effect";
    return nil;
}

static BOOL supported(AudioComponentDescription d) {
    // AUNetSend streams audio over the network. It is not a file processor.
    return kind(d.componentType) != nil && !(d.componentManufacturer == kAudioUnitManufacturer_Apple &&
        d.componentType == kAudioUnitType_Effect && d.componentSubType == kAudioUnitSubType_NetSend);
}

// Discovery only asks the component registry for descriptors. Loading native
// code is deferred until the user explicitly chooses an installed component.
static NSDictionary *catalog(void) {
    NSMutableArray *units = [NSMutableArray array];
    NSMutableSet *seen = [NSMutableSet set];
    const OSType types[] = {kAudioUnitType_MusicDevice, kAudioUnitType_Effect, kAudioUnitType_MusicEffect};
    for (int i = 0; i < 3; i++) {
        AudioComponentDescription filter = {.componentType = types[i]};
        AudioComponent component = NULL;
        while ((component = AudioComponentFindNext(component, &filter))) {
            AudioComponentDescription d = {0};
            if (AudioComponentGetDescription(component, &d) || !supported(d)) continue;
            NSString *key = identifier(d);
            if ([seen containsObject:key]) continue;
            [seen addObject:key];
            CFStringRef ref = NULL;
            if (AudioComponentCopyName(component, &ref) || !ref) continue;
            NSString *name = label(CFBridgingRelease(ref));
            UInt32 version = 0;
            AudioComponentGetVersion(component, &version);
            [units addObject:@{
                @"id": key, @"name": name, @"kind": kind(d.componentType),
                @"version": [NSString stringWithFormat:@"%u.%u.%u", version >> 16,
                    (version >> 8) & 255, version & 255],
                @"v3": @((BOOL)((d.componentFlags & kAudioComponentFlag_IsV3AudioUnit) != 0)),
                @"gm": @((BOOL)(d.componentType == kAudioUnitType_MusicDevice &&
                    d.componentManufacturer == kAudioUnitManufacturer_Apple &&
                    d.componentSubType == kAudioUnitSubType_DLSSynth))
            }];
            if (units.count >= 4096) return @{@"units": units};
        }
    }
    [units addObjectsFromArray:orion_plugin_catalog()];
    return @{@"units": units};
}

static AudioComponent findComponent(NSString *key, AudioComponentDescription *d) {
    if (![key isKindOfClass:NSString.class] || key.length != 24) return NULL;
    unsigned type, sub, vendor;
    if (sscanf(key.UTF8String, "%8x%8x%8x", &type, &sub, &vendor) != 3 ||
        !kind(type) || !sub || !vendor) return NULL;
    AudioComponentDescription query = {type, sub, vendor, 0, 0};
    AudioComponent component = AudioComponentFindNext(NULL, &query);
    if (!component || AudioComponentGetDescription(component, d) || !supported(*d) ||
        ![identifier(*d) isEqualToString:key]) return NULL;
    return component;
}

static OSStatus instantiate(AudioComponent component, AudioComponentDescription d, AudioUnit *result) {
    if (!(d.componentFlags & (kAudioComponentFlag_RequiresAsyncInstantiation | kAudioComponentFlag_IsV3AudioUnit))) {
        return AudioComponentInstanceNew(component, result);
    }
    // AUv3 can require the main run loop during asynchronous instantiation.
    __block AudioUnit created = NULL;
    __block OSStatus error = kAudioUnitErr_FailedInitialization;
    __block BOOL done = NO;
    AudioComponentInstantiate(component, 0, ^(AudioComponentInstance unit, OSStatus code) {
        dispatch_async(dispatch_get_main_queue(), ^{
            created = unit;
            error = code;
            done = YES;
        });
    });
    const CFAbsoluteTime deadline = CFAbsoluteTimeGetCurrent() + 12;
    while (!done && CFAbsoluteTimeGetCurrent() < deadline)
        CFRunLoopRunInMode(kCFRunLoopDefaultMode, .025, true);
    *result = created;
    return error;
}

static NSString *unitText(AudioUnitParameterInfo p) {
    switch (p.unit) {
        case kAudioUnitParameterUnit_CustomUnit: return label((__bridge NSString *)p.unitName);
        case kAudioUnitParameterUnit_Hertz: return @"Hz";
        case kAudioUnitParameterUnit_Percent: return @"%";
        case kAudioUnitParameterUnit_Seconds: return @"s";
        case kAudioUnitParameterUnit_Milliseconds: return @"ms";
        case kAudioUnitParameterUnit_Decibels: return @"dB";
        case kAudioUnitParameterUnit_Cents: return @"ct";
        case kAudioUnitParameterUnit_RelativeSemiTones: return @"st";
        case kAudioUnitParameterUnit_Degrees: return @"°";
        case kAudioUnitParameterUnit_BPM: return @"BPM";
        case kAudioUnitParameterUnit_Beats: return @"beats";
        case kAudioUnitParameterUnit_Octaves: return @"oct";
        case kAudioUnitParameterUnit_Ratio: return @":1";
        case kAudioUnitParameterUnit_SampleFrames: return @"frames";
        default: return @"";
    }
}

static NSDictionary *parameter(AudioUnit unit, AudioUnitParameterID key) {
    AudioUnitParameterInfo p = {0};
    UInt32 bytes = sizeof(p);
    if (AudioUnitGetProperty(unit, kAudioUnitProperty_ParameterInfo, kAudioUnitScope_Global, key, &p, &bytes)) return nil;
    NSString *name = nil;
    if (p.flags & kAudioUnitParameterFlag_HasCFNameString) name = label((__bridge NSString *)p.cfNameString);
    if (!name.length) name = [[NSString alloc] initWithBytes:p.name length:strnlen(p.name, sizeof(p.name)) encoding:NSUTF8StringEncoding];
    if (!name.length) name = [NSString stringWithFormat:@"Parameter %u", (unsigned)key];
    NSString *text = unitText(p);
    if (p.flags & kAudioUnitParameterFlag_CFNameRelease) {
        if (p.cfNameString && (p.flags & kAudioUnitParameterFlag_HasCFNameString)) CFRelease(p.cfNameString);
        if (p.unitName && p.unit == kAudioUnitParameterUnit_CustomUnit) CFRelease(p.unitName);
    }
    if (!(p.flags & kAudioUnitParameterFlag_IsWritable) || !isfinite(p.minValue) ||
        !isfinite(p.maxValue) || p.minValue >= p.maxValue) return nil;
    float current = NAN;
    AudioUnitGetParameter(unit, key, kAudioUnitScope_Global, 0, &current);
    float initial = isfinite(p.defaultValue) ? fminf(p.maxValue, fmaxf(p.minValue, p.defaultValue)) : p.minValue;
    if (!isfinite(current) || current < p.minValue || current > p.maxValue) current = initial;
    BOOL indices = p.unit == kAudioUnitParameterUnit_Indexed;
    BOOL toggle = p.unit == kAudioUnitParameterUnit_Boolean;
    BOOL discrete = toggle || indices || p.unit == kAudioUnitParameterUnit_MIDINoteNumber ||
        p.unit == kAudioUnitParameterUnit_MIDIController || p.unit == kAudioUnitParameterUnit_SampleFrames;
    NSMutableDictionary *row = [@{
        @"id": @(key), @"name": name, @"unit": text, @"min": @(p.minValue), @"max": @(p.maxValue),
        @"value": @(current), @"initial": @(initial), @"integer": @(discrete),
        @"log": @((BOOL)(p.minValue > 0 && (GetAudioUnitParameterDisplayType(p.flags) == kAudioUnitParameterFlag_DisplayLogarithmic)))
    } mutableCopy];
    if (toggle) row[@"choices"] = @[@"Off", @"On"];
    if (indices && p.maxValue - p.minValue < 128) {
        CFArrayRef array = NULL;
        bytes = sizeof(array);
        if (!AudioUnitGetProperty(unit, kAudioUnitProperty_ParameterValueStrings, kAudioUnitScope_Global, key, &array, &bytes) && array) {
            NSArray *names = CFBridgingRelease(array);
            if (names.count == (NSUInteger)(1 + p.maxValue - p.minValue)) {
                NSMutableArray *shortNames = [NSMutableArray array];
                for (NSString *s in names) [shortNames addObject:label(s)];
                row[@"choices"] = shortNames;
            }
        }
    }
    return row;
}

static NSArray *parameters(AudioUnit unit) {
    UInt32 size = 0;
    if (AudioUnitGetPropertyInfo(unit, kAudioUnitProperty_ParameterList, kAudioUnitScope_Global, 0, &size, NULL) ||
        !size || size > 1024 * 1024) return @[];
    NSMutableData *ids = [NSMutableData dataWithLength:size];
    if (AudioUnitGetProperty(unit, kAudioUnitProperty_ParameterList, kAudioUnitScope_Global, 0, ids.mutableBytes, &size)) return @[];
    const AudioUnitParameterID *keys = ids.bytes;
    NSMutableArray *rows = [NSMutableArray array];
    size_t count = MIN(ids.length, size) / sizeof(AudioUnitParameterID);
    for (size_t i = 0; i < count && rows.count < MaxParams; i++) {
        NSDictionary *row = parameter(unit, keys[i]);
        if (row) [rows addObject:row];
    }
    return rows;
}

static NSArray *presets(AudioUnit unit) {
    CFArrayRef array = NULL;
    UInt32 size = sizeof(array);
    if (AudioUnitGetProperty(unit, kAudioUnitProperty_FactoryPresets, kAudioUnitScope_Global, 0, &array, &size) || !array) return @[];
    NSMutableArray *rows = [NSMutableArray array];
    CFIndex count = MIN(CFArrayGetCount(array), 2048);
    for (CFIndex i = 0; i < count; i++) {
        const AUPreset *preset = CFArrayGetValueAtIndex(array, i);
        if (!preset || preset->presetNumber < 0) continue;
        [rows addObject:@{@"id": @(preset->presetNumber), @"name": label((__bridge NSString *)preset->presetName)}];
    }
    CFRelease(array);
    return rows;
}

// Audio Unit document state is a property list. Never unarchive arbitrary
// objects, URLs or files in the host. Leave interpretation to this unit.
static NSString *saveUnitState(AudioUnit unit, NSString *key, NSString *presetName) {
    AudioUnitPropertyID properties[]={kAudioUnitProperty_ClassInfoFromDocument,kAudioUnitProperty_ClassInfo};
    for (unsigned i=presetName?1:0;i<2;i++) {
        CFPropertyListRef raw=NULL;
        UInt32 size=sizeof(raw);
        OSStatus status=AudioUnitGetProperty(unit,properties[i],kAudioUnitScope_Global,0,&raw,&size);
        if (status || !raw) continue;
        id plist=CFBridgingRelease(raw);
        if (![plist isKindOfClass:NSDictionary.class]) continue;
        if (presetName) {
            NSMutableDictionary *named=[plist mutableCopy];
            named[@kAUPresetNameKey]=label(presetName);
            plist=named;
        }
        NSData *bytes=[NSPropertyListSerialization dataWithPropertyList:plist
            format:NSPropertyListBinaryFormat_v1_0 options:0 error:nil];
        return orion_encode_state(key,bytes);
    }
    return nil;
}
static BOOL restoreUnitState(AudioUnit unit, NSDictionary *request) {
    NSData *bytes=orion_decode_state(request[@"id"],request[@"state"]);
    if (bytes.length<8) return NO;
    const BOOL xml=memcmp(bytes.bytes,"bplist00",8)!=0;
    if (xml) {
        NSString *text=[[NSString alloc] initWithData:bytes encoding:NSUTF8StringEncoding];
        if (!text || [text containsString:@"<!ENTITY"] ||
            (![text hasPrefix:@"<?xml"] && ![text hasPrefix:@"<plist"])) return NO;
    }
    NSPropertyListFormat format;
    NSDictionary *plist=[NSPropertyListSerialization propertyListWithData:bytes
        options:NSPropertyListImmutable format:&format error:nil];
    if (![plist isKindOfClass:NSDictionary.class] ||
        (xml && format!=NSPropertyListXMLFormat_v1_0)) return NO;
    NSNumber *type=plist[@kAUPresetTypeKey],*sub=plist[@kAUPresetSubtypeKey],*vendor=plist[@kAUPresetManufacturerKey];
    const BOOL external=xml || [request[@"externalPreset"] boolValue];
    if (external || (type && sub && vendor)) {
        if (!integer(type,INT32_MIN,UINT32_MAX) || !integer(sub,INT32_MIN,UINT32_MAX) ||
            !integer(vendor,INT32_MIN,UINT32_MAX)) return NO;
        AudioComponentDescription d={type.unsignedIntValue,sub.unsignedIntValue,vendor.unsignedIntValue,0,0};
        if (![identifier(d) isEqualToString:request[@"id"]]) return NO;
    }
    CFPropertyListRef data=(__bridge CFPropertyListRef)plist;
    AudioUnitPropertyID primary=external?kAudioUnitProperty_ClassInfo:kAudioUnitProperty_ClassInfoFromDocument;
    AudioUnitPropertyID fallback=external?kAudioUnitProperty_ClassInfoFromDocument:kAudioUnitProperty_ClassInfo;
    OSStatus code=AudioUnitSetProperty(unit,primary,kAudioUnitScope_Global,0,&data,sizeof(data));
    if (code) code=AudioUnitSetProperty(unit,fallback,kAudioUnitScope_Global,0,&data,sizeof(data));
    return !code;
}

static NSDictionary *apply(AudioUnit unit, NSDictionary *request, NSArray *factory) {
    if (request[@"state"] && !restoreUnitState(unit,request))
        return failure(@"This Audio Unit could not restore the snapshot. Try Controls only.");
    NSNumber *wanted = request[@"state"] ? nil : request[@"preset"];
    if (wanted) {
        if (!integer(wanted, 0, INT32_MAX)) return failure(@"Invalid Audio Unit preset.");
        NSDictionary *found = nil;
        for (NSDictionary *item in factory) if ([item[@"id"] isEqual:wanted]) { found = item; break; }
        if (!found) return failure(@"The selected factory preset is unavailable.");
        AUPreset preset = {wanted.intValue, (__bridge CFStringRef)found[@"name"]};
        OSStatus code = AudioUnitSetProperty(unit, kAudioUnitProperty_PresentPreset, kAudioUnitScope_Global, 0, &preset, sizeof(preset));
        if (code) return statusError(@"The unit could not load this preset", code);
    }
    NSArray *params = request[@"params"] ?: @[];
    if (![params isKindOfClass:NSArray.class] || params.count > MaxParams) return failure(@"Invalid parameter list.");
    for (NSArray *pair in params) {
        if (![pair isKindOfClass:NSArray.class] || pair.count != 2 || !integer(pair[0], 0, UINT32_MAX))
            return failure(@"Invalid Audio Unit parameter.");
        UInt32 key = [pair[0] unsignedIntValue];
        NSDictionary *row = parameter(unit, key);
        if (!row || !number(pair[1], [row[@"min"] doubleValue], [row[@"max"] doubleValue]))
            return failure(@"An Audio Unit parameter is out of range. Reload the unit.");
        OSStatus code = AudioUnitSetParameter(unit, key, kAudioUnitScope_Global, 0, [pair[1] floatValue], 0);
        if (code) return statusError(@"The unit rejected a parameter", code);
    }
    return nil;
}

typedef struct {
    const int16_t *pcm;
    const float *planar;
    UInt32 offset;
    DawPlugin *plugin;
    DawMidiTake *take;
    UInt32 length, position;
    SInt32 programChannel;
    double tempo, rate, beatShift;
    DawMeter meter;
    UInt32 inputBus, pairs, outputBuses[8], busChannels[32];
    Float32 input[4][Slice];
} Host;

static NSArray *busInfo(AudioUnit unit, AudioUnitScope scope) {
    UInt32 n=0, size=sizeof(n);
    if (AudioUnitGetProperty(unit,kAudioUnitProperty_ElementCount,scope,0,&n,&size)) return @[];
    NSMutableArray *rows=[NSMutableArray array];
    for (UInt32 i=0;i<MIN(n,32);i++) {
        AudioStreamBasicDescription fmt={0};
        size=sizeof(fmt);
        AudioUnitGetProperty(unit,kAudioUnitProperty_StreamFormat,scope,i,&fmt,&size);
        CFStringRef name=NULL;
        size=sizeof(name);
        AudioUnitGetProperty(unit,kAudioUnitProperty_ElementName,scope,i,&name,&size);
        [rows addObject:@{@"name":label(CFBridgingRelease(name)),@"channels":@(fmt.mChannelsPerFrame)}];
    }
    return rows;
}

static OSStatus beatTempo(void *ref, Float64 *beat, Float64 *tempo) {
    Host *host = ref;
    if (beat) *beat = host->beatShift + host->position * host->tempo / (60.0 * host->rate);
    if (tempo) *tempo = host->tempo;
    return noErr;
}

static OSStatus musicalTime(void *ref, UInt32 *delta, Float32 *numerator, UInt32 *denominator, Float64 *downbeat) {
    double beat, tempo;
    beatTempo(ref, &beat, &tempo);
    Host *host=ref;
    const DawMeter m=host->meter;
    const double local=fmax(0,beat-m.downbeat);
    const double bar=4.*m.numerator/m.denominator;
    if (delta) *delta = (UInt32)llround((ceil(local) - local) * 60 * host->rate / tempo);
    if (numerator) *numerator = m.numerator;
    if (denominator) *denominator = m.denominator;
    if (downbeat) *downbeat = m.downbeat+bar*floor(local/bar);
    return noErr;
}

static OSStatus transport(void *ref, Boolean *playing, Boolean *changed, Float64 *position,
                          Boolean *cycling, Float64 *from, Float64 *to) {
    Host *host = ref;
    if (playing) *playing = true;
    if (changed) *changed = host->position == 0;
    if (position) *position = host->position+host->meter.timeShift*host->rate;
    if (cycling) *cycling = host->meter.to>host->meter.from;
    if (from) *from = host->meter.from;
    if (to) *to = host->meter.to;
    return noErr;
}

static OSStatus audioInput(void *ref, AudioUnitRenderActionFlags *flags, const AudioTimeStamp *stamp,
                           UInt32 bus, UInt32 count, AudioBufferList *io) {
    Host *host = ref;
    if (!io || (bus && host->inputBus!=bus) || !io->mNumberBuffers || io->mNumberBuffers > 2 || count > Slice)
        return kAudio_ParamError;
    uint32_t index = host->position;
    if (stamp && (stamp->mFlags & kAudioTimeStampSampleTimeValid) && stamp->mSampleTime >= 0 &&
        stamp->mSampleTime <= MaxFrames + Rate * 10) index = (uint32_t)stamp->mSampleTime;
    if (host->planar) index -= host->offset;
    const UInt32 available = index < host->length ? MIN(count, host->length - index) : 0;
    for (UInt32 ch = 0; ch < io->mNumberBuffers; ch++) {
        AudioBuffer *buf = &io->mBuffers[ch];
        if (buf->mData && buf->mDataByteSize < count * sizeof(float)) return kAudio_ParamError;
        if (!buf->mData) buf->mData = host->input[(bus?2:0)+ch];
        buf->mNumberChannels = 1;
        buf->mDataByteSize = count * sizeof(float);
        float *out = buf->mData;
        for (UInt32 j = 0; j < available; j++) {
            if (host->planar) {
                const float *src = host->planar + (bus?2*host->length:0) + index + j;
                out[j] = io->mNumberBuffers == 1 ? .5f*(src[0]+src[host->length]) : src[host->length*ch];
                continue;
            }
            const int16_t *src = host->pcm + 2 * (index + j);
            out[j] = io->mNumberBuffers == 1 ? (src[0] + src[1]) / 65536.0f : src[ch] / 32768.0f;
        }
        memset(out + available, 0, (count - available) * sizeof(float));
    }
    if (!available && flags) *flags |= kAudioUnitRenderAction_OutputIsSilence;
    return noErr;
}

static OSStatus setup(AudioUnit unit, Host *host, BOOL instrument, UInt32 channels, BOOL live) {
    const AudioStreamBasicDescription format = {
        .mSampleRate = host->rate, .mFormatID = kAudioFormatLinearPCM,
        .mFormatFlags = kAudioFormatFlagsNativeFloatPacked | kAudioFormatFlagIsNonInterleaved,
        .mBytesPerPacket = 4, .mFramesPerPacket = 1, .mBytesPerFrame = 4,
        .mChannelsPerFrame = channels, .mBitsPerChannel = 32
    };
    UInt32 slice = Slice, offline = live ? 0 : 1;
    AudioUnitSetProperty(unit, kAudioUnitProperty_MaximumFramesPerSlice, kAudioUnitScope_Global, 0, &slice, sizeof(slice));
    AudioUnitSetProperty(unit, kAudioUnitProperty_OfflineRender, kAudioUnitScope_Global, 0, &offline, sizeof(offline));
    HostCallbackInfo callbacks = {host, beatTempo, musicalTime, transport, NULL};
    AudioUnitSetProperty(unit, kAudioUnitProperty_HostCallbacks, kAudioUnitScope_Global, 0, &callbacks, sizeof(callbacks));
    if (!instrument) {
        OSStatus code = AudioUnitSetProperty(unit, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Input, 0, &format, sizeof(format));
        if (code) return code;
        const AURenderCallbackStruct input = { audioInput, host };
        code = AudioUnitSetProperty(unit, kAudioUnitProperty_SetRenderCallback, kAudioUnitScope_Input, 0, &input, sizeof(input));
        if (code) return code;
    }
    OSStatus code=AudioUnitSetProperty(unit, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Output, 0, &format, sizeof(format));
    if (code) return code;
    host->busChannels[0]=channels;
    for (UInt32 i=0;i<=host->pairs;i++) {
        UInt32 bus=i==host->pairs ? host->inputBus : host->outputBuses[i];
        if (!bus) continue;
        const AudioUnitScope scope=i==host->pairs ? kAudioUnitScope_Input : kAudioUnitScope_Output;
        UInt32 count=0, size=sizeof(count);
        code=AudioUnitGetProperty(unit,kAudioUnitProperty_ElementCount,scope,0,&count,&size);
        if (code || bus>=count) return kAudioUnitErr_InvalidElement;
        AudioStreamBasicDescription current={0}, requested=format;
        size=sizeof(current);
        AudioUnitGetProperty(unit,kAudioUnitProperty_StreamFormat,scope,bus,&current,&size);
        requested.mChannelsPerFrame=current.mChannelsPerFrame==1?1:2;
        code=AudioUnitSetProperty(unit,kAudioUnitProperty_StreamFormat,scope,bus,&requested,sizeof(requested));
        if (code) {
            requested.mChannelsPerFrame=3-requested.mChannelsPerFrame;
            code=AudioUnitSetProperty(unit,kAudioUnitProperty_StreamFormat,scope,bus,&requested,sizeof(requested));
            if (code) return code;
        }
        if (scope==kAudioUnitScope_Output) host->busChannels[bus]=requested.mChannelsPerFrame;
        else {
            const AURenderCallbackStruct callback={audioInput,host};
            code=AudioUnitSetProperty(unit,kAudioUnitProperty_SetRenderCallback,scope,bus,&callback,sizeof(callback));
            if (code) return code;
        }
    }
    return noErr;
}

static UInt32 read32(const uint8_t *bytes) {
    UInt32 value;
    memcpy(&value, bytes, sizeof(value));
    return value;
}

static BOOL sourceAudio(NSData *source, Host *host) {
    const uint8_t *p = source.bytes;
    if (source.length <= 44 || source.length > MaxAudio || source.length % 4 ||
        memcmp(p, "RIFF", 4) || memcmp(p + 8, "WAVEfmt ", 8) || memcmp(p + 36, "data", 4) ||
        read32(p + 4) != source.length - 8 || read32(p + 16) != 16 ||
        read32(p + 20) != 0x00020001 || read32(p + 24) != Rate || read32(p + 28) != Rate * 4 ||
        read32(p + 32) != 0x00100004 || read32(p + 40) != source.length - 44) return NO;
    host->pcm = (const int16_t *)(p + 44);
    host->length = (UInt32)((source.length - 44) / 4);
    return YES;
}

static NSMutableData *outputWav(UInt32 frames) {
    NSMutableData *data = [NSMutableData dataWithLength:44 + frames * 4];
    uint8_t *bytes = data.mutableBytes;
    memcpy(bytes, "RIFF", 4);
    const UInt32 length = 36 + frames * 4, pcm = frames * 4;
    memcpy(bytes + 4, &length, 4);
    memcpy(bytes + 8, "WAVEfmt ", 8);
    const UInt32 format[] = {16, 0x00020001, Rate, Rate * 4, 0x00100004};
    memcpy(bytes + 16, format, sizeof(format));
    memcpy(bytes + 36, "data", 4);
    memcpy(bytes + 40, &pcm, 4);
    return data;
}

typedef struct { UInt32 frame; uint8_t pitch, velocity, channel, release; int16_t pressure; } NoteEvent;
static int compareNotes(const void *a, const void *b) {
    const NoteEvent *x = a, *y = b;
    if (x->frame != y->frame) return x->frame < y->frame ? -1 : 1;
    // Note-off before retrigger at the same frame.
    if (!x->velocity != !y->velocity) return x->velocity ? 1 : -1;
    return (int)x->pitch - (int)y->pitch;
}

static OSStatus sendMidi(AudioUnit unit, Host *host, UInt32 status, UInt32 key, UInt32 velocity) {
    if (host->plugin) return orion_plugin_midi(host->plugin, status, key, velocity) ? noErr : kAudio_ParamError;
    return MusicDeviceMIDIEvent(unit, status, key, velocity, 0);
}

static OSStatus selectProgram(AudioUnit unit, Host *host, UInt32 program) {
    const int first = host->programChannel < 0 ? 0 : host->programChannel;
    const int last = host->programChannel < 0 ? 15 : host->programChannel;
    for (int c = first; c <= last; c++) {
        OSStatus code = sendMidi(unit, host, 0xc0 | c, program, 0);
        if (code) return code;
    }
    return noErr;
}

static OSStatus renderBlock(AudioUnit unit, Host *host, UInt32 size, AudioBufferList *list) {
    if (host->plugin) {
        if (host->planar) {
            const float *in = host->planar+(host->position-host->offset);
            return orion_plugin_effect(host->plugin,host->position,size,in,in+host->length,
                host->inputBus?in+2*host->length:NULL,host->inputBus?in+3*host->length:NULL,
                list->mBuffers[0].mData,list->mBuffers[1].mData) ? noErr : kAudio_ParamError;
        }
        return orion_plugin_process(host->plugin, host->position, size, host->pcm, host->length,
            list->mBuffers[0].mData, list->mBuffers[1].mData) ? noErr : kAudio_ParamError;
    }
    AudioTimeStamp time = {.mSampleTime = host->position, .mFlags = kAudioTimeStampSampleTimeValid};
    AudioUnitRenderActionFlags flags = 0;
    return AudioUnitRender(unit, &flags, &time, 0, size, list);
}

static BOOL hasMidiOutput(AudioUnit unit) {
    CFArrayRef names=NULL;
    UInt32 size=sizeof(names);
    if (AudioUnitGetProperty(unit,kAudioUnitProperty_MIDIOutputCallbackInfo,kAudioUnitScope_Global,0,&names,&size)||!names)
        return NO;
    BOOL available=CFArrayGetCount(names)>0;
    CFRelease(names);
    return available;
}

// AU MIDI 1.0 sends packet times as offsets into the current render call.
// Capture channel notes only, without opening ports or forwarding messages.
static OSStatus collectMidi(void *ref,const AudioTimeStamp *stamp,UInt32 port,const MIDIPacketList *packets) {
    (void)stamp;
    if (!ref || !packets || port || packets->numPackets>16384) return noErr;
    DawMidiTake *take=ref;
    const MIDIPacket *packet=&packets->packet[0];
    UInt32 budget=65536;
    for (UInt32 i=0; i<packets->numPackets; i++,packet=MIDIPacketNext(packet)) {
        if (packet->length>budget) {take->overflow=true;break;}
        budget-=packet->length;
        if (packet->timeStamp>=take->frames) continue;
        UInt8 running=0;
        const UInt8 *bytes=packet->data;
        for (UInt32 j=0;j<packet->length;) {
            if (bytes[j]>=248) {j++;continue;}
            if (bytes[j]>=128) running=bytes[j++];
            if (running<128 || running>=240) break;
            const UInt32 n=(running&224)==192?1:2;
            if (j+n>packet->length)break;
            if ((running&224)==128)
                orion_record_note(take,(UInt32)packet->timeStamp,running&15,bytes[j],running&16?bytes[j+1]:0,-1);
            j+=n;
        }
    }
    return noErr;
}

static id render(AudioUnit unit, Host *host, UInt32 channels, NSDictionary *request, AudioComponentDescription d) {
    if (!integer(request[@"frames"], 1, MaxFrames)) return failure(@"Choose up to three minutes of audio.");
    const UInt32 frames = [request[@"frames"] unsignedIntValue];
    NSArray *notes = request[@"notes"] ?: @[];
    if (![notes isKindOfClass:NSArray.class] || notes.count > MaxNotes) return failure(@"Choose up to 8,192 notes.");
    if (notes.count && d.componentType == kAudioUnitType_Effect) return failure(@"Effects require an audio input.");
    if (!notes.count && d.componentType == kAudioUnitType_MusicDevice && !host->take) return failure(@"Add a note to the selected pattern.");
    const size_t count = notes.count * 2;
    NSMutableData *timeline = [NSMutableData dataWithLength:count * sizeof(NoteEvent)];
    NoteEvent *events = timeline.mutableBytes;
    for (NSUInteger i = 0; i < notes.count; i++) {
        NSArray *n = notes[i];
        if (![n isKindOfClass:NSArray.class] || (n.count != 4 && n.count != 7) || !integer(n[0], 0, frames - 1) ||
            !integer(n[1], [n[0] doubleValue] + 1, frames) || !integer(n[2], 0, 127) || !integer(n[3], 1, 127))
            return failure(@"Invalid note timing or velocity.");
        if (n.count == 7 && (!integer(n[4],0,15) || !integer(n[5],0,127) || !integer(n[6],-1,127)))
            return failure(@"Invalid note channel or expression.");
        const uint8_t key = [n[2] unsignedCharValue];
        const uint8_t target = n.count == 7 ? [n[4] unsignedCharValue] : 0;
        const uint8_t release = n.count == 7 ? [n[5] unsignedCharValue] : 0;
        const int16_t pressure = n.count == 7 ? [n[6] shortValue] : -1;
        events[2 * i] = (NoteEvent){[n[0] unsignedIntValue], key, [n[3] unsignedCharValue], target, 0, pressure};
        events[2 * i + 1] = (NoteEvent){[n[1] unsignedIntValue], key, 0, target, release, -1};
    }
    if (count) qsort(events, count, sizeof(NoteEvent), compareNotes);
    const BOOL gm = d.componentType == kAudioUnitType_MusicDevice && d.componentManufacturer == kAudioUnitManufacturer_Apple &&
        d.componentSubType == kAudioUnitSubType_DLSSynth;
    if (gm && request[@"program"]) {
        if (!integer(request[@"program"], 0, 127)) return failure(@"Invalid MIDI program.");
        OSStatus status = selectProgram(unit, host, [request[@"program"] unsignedIntValue]);
        if (status) return statusError(@"Could not select this instrument", status);
    }
    Float64 seconds = 0;
    UInt32 bytes = sizeof(seconds);
    if (host->plugin) seconds = orion_plugin_latency(host->plugin) / host->rate;
    else if (AudioUnitGetProperty(unit, kAudioUnitProperty_Latency, kAudioUnitScope_Global, 0, &seconds, &bytes)) seconds = 0;
    if (!isfinite(seconds) || seconds < 0 || seconds > 10) return failure(@"Unsupported plugin latency.");
    const UInt32 latency = (UInt32)llround(seconds * Rate);
    NSMutableData *wav = host->take ? nil : outputWav(frames);
    int16_t *out = wav ? (int16_t *)((uint8_t *)wav.mutableBytes + 44) : NULL;
    struct {UInt32 count; AudioBuffer buffers[2];} list;
    float pcm[2][Slice];
    size_t event = 0;
    const UInt32 total = frames + latency;
    for (UInt32 pos = 0; pos < total;) {
        host->position = pos;
        while (event < count && events[event].frame <= pos) {
            NoteEvent n = events[event++];
            OSStatus code = sendMidi(unit, host, (n.velocity ? 0x90 : 0x80) | n.channel,
                                     n.pitch, n.velocity ? n.velocity : n.release);
            if (!code && n.pressure >= 0) code = sendMidi(unit, host, 0xa0 | n.channel, n.pitch, n.pressure);
            if (code) return statusError(@"The unit rejected MIDI notes", code);
        }
        // Split each render call precisely at the next event. Older components
        // do not consistently honor nonzero MIDI sample offsets.
        UInt32 size = MIN(Slice, total - pos);
        if (event < count) size = MIN(size, events[event].frame - pos);
        list.count = channels;
        for (UInt32 ch = 0; ch < channels; ch++) {
            memset(pcm[ch], 0, size * sizeof(float));
            list.buffers[ch] = (AudioBuffer){1, size * sizeof(float), pcm[ch]};
        }
        if (host->take) {host->take->frame=pos;host->take->frames=size;}
        OSStatus code = renderBlock(unit, host, size, (AudioBufferList *)&list);
        if (code) return statusError(@"The unit stopped rendering", code);
        if (host->take) {
            if (host->take->overflow) return failure(@"Too many generated notes. Choose a shorter pattern.");
            pos+=size;
            continue;
        }
        if (list.count != channels) return failure(@"The unit changed its channel layout during rendering.");
        for (UInt32 ch = 0; ch < channels; ch++) {
            if (!list.buffers[ch].mData || list.buffers[ch].mDataByteSize < size * sizeof(float))
                return failure(@"The unit returned an incomplete buffer.");
        }
        for (UInt32 i = 0; i < size; i++) {
            if (pos + i < latency) continue;
            for (UInt32 ch = 0; ch < 2; ch++) {
                const float sample = ((const float *)list.buffers[ch % channels].mData)[i];
                if (!isfinite(sample)) return failure(@"The Audio Unit produced invalid samples.");
                const float bounded = fmaxf(-1.0f, fminf(1.0f, sample));
                out[(pos + i - latency) * 2 + ch] = (int16_t)lrintf(bounded * (bounded < 0 ? 32768 : 32767));
            }
        }
        pos += size;
    }
    if (host->take) {
        NSMutableArray *rows=[NSMutableArray arrayWithCapacity:host->take->count];
        for (UInt32 i=0;i<host->take->count;i++) {
            DawMidiEvent e=host->take->events[i];
            UInt32 at=e.frame>=latency?e.frame-latency:0;
            [rows addObject:@[@(at),@(e.channel),@(e.pitch),@(e.velocity),@(e.note)]];
        }
        return @{@"events":rows};
    }
    return wav;
}

// A live instrument owns the default output in this isolated process. IPC
// carries MIDI/control changes only. No allocations, locks or Objective-C
// objects are used by the host in the audio callback.
typedef struct {
    AudioUnit unit;
    Host *host;
    UInt32 channels;
    BOOL effect;
    __unsafe_unretained NSString *identity;
    atomic_int error;
    atomic_uint frames, peak, volume;
    float gain;
    float scratch[2][Slice];
} Monitor;

static OSStatus monitorOutput(void *ref, AudioUnitRenderActionFlags *actions, const AudioTimeStamp *clock,
                              UInt32 bus, UInt32 count, AudioBufferList *io) {
    Monitor *m = ref;
    (void)actions;
    (void)clock;
    if (bus || !io || io->mNumberBuffers != 2 || count > 16384) {
        atomic_store(&m->error, kAudio_ParamError);
        return kAudio_ParamError;
    }
    for (UInt32 i = 0; i < 2; i++) {
        if (!io->mBuffers[i].mData || io->mBuffers[i].mDataByteSize < count * sizeof(float)) {
            atomic_store(&m->error, kAudio_ParamError);
            return kAudio_ParamError;
        }
        memset(io->mBuffers[i].mData, 0, count * sizeof(float));
    }
    if (atomic_load(&m->error)) return noErr;
    float peak = 0;
    const float volume = atomic_load(&m->volume) / 65535.f;
    for (UInt32 at = 0; at < count;) {
        const UInt32 n = MIN(Slice, count - at);
        struct {UInt32 count; AudioBuffer buffers[2];} list;
        list.count = m->channels;
        for (UInt32 i = 0; i < m->channels; i++) {
            memset(m->scratch[i], 0, n * sizeof(float));
            list.buffers[i] = (AudioBuffer){1, n * sizeof(float), m->scratch[i]};
        }
        OSStatus status = renderBlock(m->unit, m->host, n, (AudioBufferList *)&list);
        if (status || list.count != m->channels) {
            atomic_store(&m->error, status ?: kAudio_ParamError);
            return noErr;
        }
        for (UInt32 i = 0; i < m->channels; i++) {
            if (!list.buffers[i].mData || list.buffers[i].mDataByteSize < n * sizeof(float)) {
                atomic_store(&m->error, kAudio_ParamError);
                return noErr;
            }
        }
        for (UInt32 j = 0; j < n; j++) {
            m->gain += .008f * (volume - m->gain);
            for (UInt32 ch = 0; ch < 2; ch++) {
                const float sample = ((const float *)list.buffers[ch % m->channels].mData)[j];
                if (!isfinite(sample)) {
                    atomic_store(&m->error, kAudio_ParamError);
                    return noErr;
                }
                peak = fmaxf(peak, fabsf(sample));
                float x = sample * m->gain;
                if (fabsf(x) > .75f) x = copysignf(.75f + .25f * tanhf((fabsf(x) - .75f) * 4.f), x);
                ((float *)io->mBuffers[ch].mData)[at + j] = x;
            }
        }
        m->host->position += n;
        at += n;
    }
    const unsigned level = (unsigned)(fminf(peak, 1.f) * 65535.f);
    if (level > atomic_load(&m->peak)) atomic_store(&m->peak, level);
    atomic_fetch_add(&m->frames, count);
    return noErr;
}

static NSDictionary *readPacket(NSMutableData *payload, int timeout) {
    NSMutableData *packet = [NSMutableData data];
    while (packet.length <= MaxHeader) {
        struct pollfd pollfd = {STDIN_FILENO, POLLIN, 0};
        const int ready = poll(&pollfd, 1, timeout);
        if (ready < 0 && errno == EINTR) continue;
        if (ready <= 0) return nil;
        uint8_t buf[8192];
        ssize_t count = read(STDIN_FILENO, buf, sizeof(buf));
        if (count < 0 && errno == EINTR) continue;
        if (count <= 0 || packet.length + count > MaxHeader + 1) return nil;
        const uint8_t *end = memchr(buf, 0, count);
        [packet appendBytes:buf length:end ? (NSUInteger)(end - buf) : (NSUInteger)count];
        if (end) {
            NSDictionary *obj = [NSJSONSerialization JSONObjectWithData:packet options:0 error:nil];
            if (![obj isKindOfClass:NSDictionary.class]) return nil;
            if (!payload) return end==buf+count-1 ? obj : nil;
            if (![obj[@"effect"] boolValue] || !integer(obj[@"frames"],1,32768)) return nil;
            const size_t total = [obj[@"frames"] unsignedIntValue]*([obj[@"inputBus"] unsignedIntValue]?16:8);
            size_t received = buf+count-(end+1);
            if (received>total || total>payload.length) return nil;
            uint8_t *bytes = payload.mutableBytes;
            memcpy(bytes,end+1,received);
            while (received<total) {
                ssize_t n = read(STDIN_FILENO,bytes+received,total-received);
                if (n<0 && errno==EINTR) continue;
                if (n<=0) return nil;
                received+=n;
            }
            const float *values = payload.bytes;
            for (size_t i=0; i<total/4; i++) if (!isfinite(values[i])) return nil;
            return obj;
        }
    }
    return nil;
}

static NSDictionary *monitorRequest(void) { return readPacket(nil,12000); }

static BOOL monitorReply(int fd, NSDictionary *info) {
    NSMutableData *data = [[NSJSONSerialization dataWithJSONObject:info options:NSJSONWritingWithoutEscapingSlashes error:nil] mutableCopy];
    if (!data.length || data.length >= MaxHeader) return NO;
    [data appendBytes:"" length:1];
    for (NSUInteger i = 0; i < data.length;) {
        ssize_t n = write(fd, (const uint8_t *)data.bytes + i, data.length - i);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) return NO;
        i += n;
    }
    return YES;
}

// A sequenced channel renders ahead into the DAW mixer, never into the
// device. Keep one initialized instrument across calls so that overlapping
// notes, pedal, modulation, and release tails survive block boundaries.
// Each row is anchored to the next slice's first sample. Position in the
// project may wrap while the plugin's own processing sample counter never does.
static BOOL updateClock(Host *host, NSArray *cue) {
    if (![cue isKindOfClass:NSArray.class] || (cue.count!=2 && cue.count!=7 && cue.count!=11)
        || !number(cue[0],10,522) || !number(cue[1],0,1000000)) return NO;
    DawMeter meter={.numerator=4,.denominator=4};
    const double beat=[cue[1] doubleValue];
    if (cue.count>=7) {
        if (!number(cue[2],0,1e7) || !integer(cue[3],1,32) || !integer(cue[4],1,32)
            || !number(cue[5],0,beat+1e-6) || !integer(cue[6],0,10000000)) return NO;
        meter.numerator=[cue[3] unsignedIntValue];
        meter.denominator=[cue[4] unsignedIntValue];
        if (meter.denominator&(meter.denominator-1)) return NO;
        meter.downbeat=[cue[5] doubleValue];
        meter.bar=[cue[6] unsignedIntValue];
        meter.timeShift=[cue[2] doubleValue]-host->position/host->rate;
        if (cue.count==11) {
            if (!number(cue[7],0,1e6)||!number(cue[8],0,1e6)||!number(cue[9],0,1e7)||!number(cue[10],0,1e7)) return NO;
            meter.from=[cue[7] doubleValue];
            meter.to=[cue[8] doubleValue];
            meter.fromSeconds=[cue[9] doubleValue];
            meter.toSeconds=[cue[10] doubleValue];
            if (meter.from>=meter.to||meter.fromSeconds>=meter.toSeconds) return NO;
        }
    }
    host->meter=meter;
    host->tempo=[cue[0] doubleValue];
    host->beatShift=beat-host->position*host->tempo/(60.*host->rate);
    if (host->plugin) orion_plugin_clock(host->plugin,host->tempo,host->beatShift,meter);
    return YES;
}

static NSDictionary *streamPlugin(AudioUnit unit, Host *host, UInt32 channels, int fd, NSDictionary *request) {
    const BOOL effect = [request[@"effect"] boolValue];
    if (request[@"program"]) {
        if (host->plugin || effect || !integer(request[@"program"], 0, 127)) return failure(@"Invalid MIDI program.");
        OSStatus code = selectProgram(unit, host, [request[@"program"] unsignedIntValue]);
        if (code) return statusError(@"Could not select a program", code);
    }
    double seconds = 0;
    UInt32 bytes = sizeof(seconds);
    if (host->plugin) seconds = orion_plugin_latency(host->plugin) / host->rate;
    else if (AudioUnitGetProperty(unit, kAudioUnitProperty_Latency, kAudioUnitScope_Global, 0, &seconds, &bytes)) seconds = 0;
    if (!isfinite(seconds) || seconds < 0 || seconds > 10) return failure(@"Unsupported instrument latency.");
    if (!monitorReply(fd, @{@"latency": @(llround(seconds*host->rate)),@"pairs":@(host->pairs)})) return nil;
    enum { Capacity = 32768 };
    NSMutableData *stereo = [NSMutableData dataWithLength:Capacity * 2 * host->pairs * sizeof(float)];
    NSMutableData *payload = effect ? [NSMutableData dataWithLength:Capacity*(host->inputBus?16:8)] : nil;
    NSMutableDictionary *ranges=[NSMutableDictionary dictionary];
    float scratch[2][Slice];
    for (;;) @autoreleasepool {
        NSDictionary *packet = readPacket(payload,65000);
        if (!packet) break;
        NSArray *events = packet[@"events"];
        NSArray *changes=packet[@"changes"] ?: @[];
        if (![changes isKindOfClass:NSArray.class] || changes.count>4096)
            return failure(@"Invalid native plugin automation.");
        if (![packet[@"op"] isEqual:@"block"] || !integer(packet[@"frames"], 1, Capacity) ||
            [packet[@"inputBus"] unsignedIntValue]!=host->inputBus ||
            ![events isKindOfClass:NSArray.class] || events.count > 4096 || (effect && events.count))
            return failure(@"Invalid native instrument block.");
        if (packet[@"bpm"] || packet[@"beat"]) {
            if ((packet[@"bpm"]&&!number(packet[@"bpm"],10,522))||
                (packet[@"beat"]&&!number(packet[@"beat"],0,1000000)))return failure(@"Invalid transport data.");
            double beat;
            beatTempo(host,&beat,NULL);
            if (packet[@"beat"])beat=[packet[@"beat"] doubleValue];
            if (packet[@"bpm"])host->tempo=[packet[@"bpm"] doubleValue];
            host->beatShift=beat-host->position*host->tempo/(60.*host->rate);
            if (host->plugin) orion_plugin_clock(host->plugin,host->tempo,host->beatShift,host->meter);
        }
        if (host->plugin) {
            NSString *message = orion_plugin_update(host->plugin, packet);
            if (message) return failure(message);
        } else if (packet[@"params"]) {
            NSDictionary *error = apply(unit, @{@"params": packet[@"params"]}, @[]);
            if (error) return error;
        }
        const UInt32 frames = [packet[@"frames"] unsignedIntValue];
        NSArray *clock=packet[@"transport"];
        if (clock && (![clock isKindOfClass:NSArray.class] || clock.count!=(frames+Slice-1)/Slice))
            return failure(@"Invalid native plugin transport.");
        if (effect) {
            host->planar=payload.bytes;
            host->length=frames;
            host->offset=host->position;
        }
        float *samples = stereo.mutableBytes;
        NSUInteger next = 0, nextValue=0;
        for (UInt32 i = 0; i < frames;) {
            UInt32 size = MIN(Slice-(i%Slice), frames - i);
            if (clock && i%Slice==0 && !updateClock(host,clock[i/Slice]))
                return failure(@"Invalid native plugin transport segment.");
            // Offset zero changes precede note-on. All other changes split
            // the block without moving the transport's 512-frame anchors.
            while (nextValue<changes.count) {
                NSArray *row=changes[nextValue];
                if (![row isKindOfClass:NSArray.class] || row.count!=3 || !integer(row[0],i,frames-1) ||
                    !integer(row[1],0,UINT32_MAX)) return failure(@"Invalid plugin automation event.");
                UInt32 frame=[row[0] unsignedIntValue];
                if (frame>i) { size=MIN(size,frame-i);break; }
                if (host->plugin) {
                    NSString *message=orion_plugin_update(host->plugin,@{@"params":@[@[row[1],row[2]]]});
                    if (message) return failure(message);
                } else {
                    NSDictionary *range=ranges[row[1]];
                    if (!range && ranges.count<MaxParams) {
                        range=parameter(unit,[row[1] unsignedIntValue]);
                        if (range) ranges[row[1]]=range;
                    }
                    if (!range || !number(row[2],[range[@"min"] doubleValue],[range[@"max"] doubleValue]))
                        return failure(@"Invalid Audio Unit automation value.");
                    OSStatus error=AudioUnitSetParameter(unit,[row[1] unsignedIntValue],kAudioUnitScope_Global,0,[row[2] floatValue],0);
                    if (error) return statusError(@"The unit rejected automation",error);
                }
                nextValue++;
            }
            while (next < events.count) {
                NSArray *msg = events[next];
                if (![msg isKindOfClass:NSArray.class] || msg.count != 4 || !integer(msg[0], i, frames-1) ||
                    !integer(msg[1],128,239) || !integer(msg[2],0,127) || !integer(msg[3],0,127))
                    return failure(@"Invalid scheduled MIDI event.");
                UInt32 offset = [msg[0] unsignedIntValue];
                if (offset > i) { size = MIN(size, offset - i); break; }
                OSStatus code = sendMidi(unit, host, [msg[1] unsignedIntValue], [msg[2] unsignedIntValue], [msg[3] unsignedIntValue]);
                if (code) return statusError(@"The instrument rejected a MIDI event", code);
                next++;
            }
            struct { UInt32 count; AudioBuffer buffers[2]; } list = {.count = channels};
            for (UInt32 c = 0; c < channels; c++) {
                memset(scratch[c], 0, size*sizeof(float));
                list.buffers[c] = (AudioBuffer){1, size*sizeof(float), scratch[c]};
            }
            OSStatus code = renderBlock(unit, host, size, (AudioBufferList *)&list);
            if (code || list.count != channels) return statusError(@"The native instrument stopped", code ?: kAudio_ParamError);
            // One DSP call per timestamp. VST3/CLAP have already filled
            // all outputs. AU pulls each element at the same sample time.
            for (UInt32 k=0;k<host->pairs;k++) {
                UInt32 bus=host->outputBuses[k];
                UInt32 width=channels;
                if (bus) {
                    width=host->plugin?2:host->busChannels[bus];
                    if (width<1 || width>2) return failure(@"Unsupported output layout.");
                    list.count=width;
                    for (UInt32 c=0;c<width;c++) {
                        memset(scratch[c],0,size*sizeof(float));
                        list.buffers[c]=(AudioBuffer){1,size*sizeof(float),scratch[c]};
                    }
                    if (host->plugin) {
                        if (!orion_plugin_bus(host->plugin,bus,size,scratch[0],scratch[1])) return failure(@"Missing plugin bus.");
                    } else {
                        AudioTimeStamp stamp={.mSampleTime=host->position,.mFlags=kAudioTimeStampSampleTimeValid};
                        AudioUnitRenderActionFlags flags=0;
                        code=AudioUnitRender(unit,&flags,&stamp,bus,size,(AudioBufferList *)&list);
                        if (code || list.count!=width) return statusError(@"Cannot read this output bus",code ?: kAudio_ParamError);
                    }
                }
                for (UInt32 c = 0; c < 2; c++) {
                    AudioBuffer b = list.buffers[c%width];
                    if (!b.mData || b.mDataByteSize < size*sizeof(float)) return failure(@"The instrument returned a partial block.");
                    for (UInt32 j = 0; j < size; j++) {
                        float value = ((float *)b.mData)[j];
                        if (!isfinite(value)) return failure(@"The instrument returned invalid audio.");
                        samples[(2*k+c)*frames+i+j] = fmaxf(-64,fminf(value,64));
                    }
                }
            }
            host->position += size;
            i += size;
        }
        if (!monitorReply(fd, @{@"block": @(frames),@"pairs":@(host->pairs)})) break;
        size_t total = frames*2*host->pairs*sizeof(float);
        for (size_t sent = 0; sent < total;) {
            ssize_t n = write(fd, (const uint8_t *)stereo.bytes + sent, total - sent);
            if (n < 0 && errno == EINTR) continue;
            if (n <= 0) return nil;
            sent += n;
        }
    }
    return nil;
}

static NSDictionary *control(Monitor *monitor, NSDictionary *request) {
    if (request[@"volume"]) {
        if (!number(request[@"volume"], 0, 1)) return failure(@"Invalid monitor volume.");
        atomic_store(&monitor->volume, (unsigned)([request[@"volume"] doubleValue] * 65535));
    }
    if (request[@"program"]) {
        if (!integer(request[@"program"], 0, 127)) return failure(@"Invalid MIDI program.");
        OSStatus code = selectProgram(monitor->unit, monitor->host, [request[@"program"] unsignedIntValue]);
        if (code) return statusError(@"Could not select this program", code);
    }
    NSArray *events = request[@"midi"] ?: @[];
    if (![events isKindOfClass:NSArray.class] || events.count > 256) return failure(@"Too many MIDI messages.");
    for (NSArray *message in events) {
        if (![message isKindOfClass:NSArray.class] || message.count != 3 || !integer(message[0], 128, 239) ||
            !integer(message[1], 0, 127) || !integer(message[2], 0, 127)) return failure(@"Invalid MIDI message.");
        OSStatus code = sendMidi(monitor->unit, monitor->host, [message[0] unsignedIntValue],
            [message[1] unsignedIntValue], [message[2] unsignedIntValue]);
        if (code) return statusError(@"This instrument rejected a MIDI message", code);
    }
    return nil;
}

// The native editor belongs entirely to the instrument's monitor worker.
// A run-loop source keeps the IPC heartbeat and MIDI working while AppKit
// tracks a mouse drag, presents a menu, or pumps a nested event loop.
@interface OrionMonitorPanel : NSObject <NSWindowDelegate>
@property(nonatomic) Monitor *monitor;
@property(nonatomic) int fd;
@property(nonatomic) BOOL stopped, closing, unavailable, launched;
@property(nonatomic) BOOL capture;
@property(nonatomic) CFAbsoluteTime lastPacket, lastRead;
@property(nonatomic, strong) NSWindow *window;
@property(nonatomic, strong) id viewOwner;
@property(nonatomic, strong) NSArray *parameters;
@property(nonatomic, strong) NSDictionary *error;
- (void)closeEditor;
- (void)receive;
- (BOOL)respond;
@end

@implementation OrionMonitorPanel
- (void)windowWillClose:(NSNotification *)note {
    if (note.object == self.window) self.closing = YES;
}

- (NSView *)audioUnitView {
    AudioUnit unit = self.monitor->unit;
    UInt32 bytes = 0;
    if (!AudioUnitGetPropertyInfo(unit, kAudioUnitProperty_CocoaUI, kAudioUnitScope_Global, 0, &bytes, NULL) &&
        bytes >= sizeof(AudioUnitCocoaViewInfo) && bytes <= 8192) {
        NSMutableData *data = [NSMutableData dataWithLength:bytes];
        AudioUnitCocoaViewInfo *info = data.mutableBytes;
        if (!AudioUnitGetProperty(unit, kAudioUnitProperty_CocoaUI, kAudioUnitScope_Global, 0, info, &bytes) &&
            bytes <= data.length && bytes >= sizeof(AudioUnitCocoaViewInfo)) {
            NSURL *url = CFBridgingRelease(info->mCocoaAUViewBundleLocation);
            NSMutableArray *classes = [NSMutableArray array];
            NSUInteger count = (bytes-sizeof(CFURLRef))/sizeof(CFStringRef);
            for (NSUInteger i=0; i<count; i++) {
                NSString *name = CFBridgingRelease(info->mCocoaAUViewClass[i]);
                if (name.length) [classes addObject:name];
            }
            NSBundle *bundle = url.isFileURL ? [NSBundle bundleWithURL:url] : nil;
            for (NSString *name in classes) {
                Class type = [bundle classNamed:name];
                if (![type instancesRespondToSelector:@selector(uiViewForAudioUnit:withSize:)]) continue;
                id<AUCocoaUIBase> factory = [[type alloc] init];
                NSView *view = [factory uiViewForAudioUnit:unit withSize:NSMakeSize(720,440)];
                if (view) { self.viewOwner = factory; return view; }
            }
        }
    }
    AudioComponentDescription d = {0};
    AudioComponent component = AudioComponentInstanceGetComponent(unit);
    if (!component || AudioComponentGetDescription(component,&d) || !(d.componentFlags & kAudioComponentFlag_IsV3AudioUnit))
        return nil;
    __block NSViewController *controller = nil;
    __block BOOL done = NO;
    void (^receiveView)(NSViewController *) = ^(NSViewController *result) {
        dispatch_async(dispatch_get_main_queue(), ^{ controller = result; done = YES; });
    };
    if (AudioUnitSetProperty(unit, kAudioUnitProperty_RequestViewController, kAudioUnitScope_Global, 0,
                             &receiveView, sizeof(receiveView))) return nil;
    const CFAbsoluteTime deadline = CFAbsoluteTimeGetCurrent() + 1.2;
    while (!done && CFAbsoluteTimeGetCurrent() < deadline)
        CFRunLoopRunInMode(kCFRunLoopDefaultMode, .015, true);
    self.viewOwner = controller;
    return controller.view;
}

- (BOOL)openEditor {
    if (self.window) return YES;
    if (!self.launched) {
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
        [NSApp finishLaunching];
        self.launched = YES;
    }
    DawPlugin *plugin = self.monitor->host->plugin;
    NSWindow *window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,720,440)
        styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable
        backing:NSBackingStoreBuffered defer:NO];
    self.window = window;
    window.releasedWhenClosed = NO;
    window.delegate = self;
    window.title = plugin ? orion_plugin_details(plugin)[@"name"] : @"Orion Studio · Audio Unit";
    window.level = NSFloatingWindowLevel;
    if (plugin) {
        if (!orion_plugin_attach(plugin,window.contentView)) return NO;
    } else {
        self.parameters = parameters(self.monitor->unit);
        NSView *view = [self audioUnitView];
        NSSize size = view.frame.size;
        if (!view || !(size.width>=32 && size.width<=8192 && size.height>=24 && size.height<=8192)) return NO;
        [window setContentSize:size];
        window.contentView = view;
    }
    [window center];
#ifndef ORION_DAW_TEST_HIDDEN_EDITOR
    if (@available(macOS 14.0, *)) [NSApp activate];
    [window makeKeyAndOrderFront:nil];
#endif
    return YES;
}

- (void)closeEditor {
    if (!self.window) return;
    self.window.delegate = nil;
    [self.window orderOut:nil];
    if (self.monitor->host->plugin) orion_plugin_detach(self.monitor->host->plugin);
    self.window.contentView = nil;
    self.viewOwner = nil;
    [self.window close];
    self.window = nil;
    self.closing = NO;
}

// AU views may write directly into their instance. Read back only writable
// public parameters and only while the user has the editor open.
- (NSArray *)changes {
    DawPlugin *plugin = self.monitor->host->plugin;
    if (plugin) return orion_plugin_edits(plugin);
    if (!self.parameters.count) return nil;
    CFAbsoluteTime now = CFAbsoluteTimeGetCurrent();
    if (self.window && now-self.lastRead<.03) return nil;
    self.lastRead = now;
    NSMutableArray *updates = [NSMutableArray array];
    for (NSMutableDictionary *parameter in self.parameters) {
        UInt32 key = [parameter[@"id"] unsignedIntValue];
        float value = 0;
        if (AudioUnitGetParameter(self.monitor->unit,key,kAudioUnitScope_Global,0,&value) || !isfinite(value) ||
            value<[parameter[@"min"] floatValue] || value>[parameter[@"max"] floatValue] ||
            value==[parameter[@"value"] floatValue]) continue;
        parameter[@"value"] = @(value);
        [updates addObject:@[@(key),@(value)]];
    }
    if (!self.window) self.parameters = nil;
    return updates;
}

- (BOOL)respond {
    Monitor *m = self.monitor;
    OSStatus code = atomic_load(&m->error);
    if (code) {
        self.error = statusError(@"The live instrument stopped rendering", code);
        return NO;
    }
    if (self.closing || (self.window && m->host->plugin && orion_plugin_wants_close(m->host->plugin)))
        [self closeEditor];
    NSMutableDictionary *reply = [@{@"peak": @(atomic_exchange(&m->peak, 0) / 65535.),
        @"frames": @(atomic_load(&m->frames)),
        @"editor": self.window?@"open":self.unavailable?@"unsupported":@"closed"} mutableCopy];
    NSArray *edits = [self changes];
    if (edits.count) reply[@"edits"] = edits;
    if (self.capture) {
        self.capture=NO;
        NSString *state=nil;
        @try {
            state=m->host->plugin ? orion_plugin_state(m->host->plugin) : saveUnitState(m->unit,m->identity,nil);
        } @catch (NSException *exception) {state=nil;}
        if (state) reply[@"state"]=state;
        else reply[@"stateError"]=@"This plugin did not return a snapshot within 512 KiB. You can still save its exposed controls.";
    }
    return monitorReply(self.fd,reply);
}

- (void)receive {
    NSDictionary *packet = monitorRequest();
    self.lastPacket = CFAbsoluteTimeGetCurrent();
    if (!packet) { self.stopped = YES; return; }
    Monitor *m = self.monitor;
    if (![packet[@"op"] isEqual:@"live"]) self.error = failure(@"Unknown instrument monitor command.");
    else if (m->host->plugin) {
        NSString *message = orion_plugin_update(m->host->plugin,packet);
        if (message) self.error = failure(message);
    } else if (packet[@"params"]) {
        self.error = apply(m->unit, @{@"params": packet[@"params"]}, @[]);
    }
    if (!self.error && !m->effect) self.error = control(m,packet);
    if (!self.error && m->effect) {
        // A silent block flushes parameter queues for editor-only effects.
        // Never open a physical input or output device for this session.
        struct {UInt32 count; AudioBuffer buffers[2];} list={.count=m->channels};
        for (UInt32 i=0;i<m->channels;i++)
            list.buffers[i]=(AudioBuffer){1,Slice*sizeof(float),m->scratch[i]};
        OSStatus code=renderBlock(m->unit,m->host,Slice,(AudioBufferList *)&list);
        if (code) self.error=statusError(@"Could not update the effect editor",code);
        m->host->position+=Slice;
        atomic_fetch_add(&m->frames,Slice);
    }
    self.capture=[packet[@"capture"] boolValue];
    if (!self.error && packet[@"editor"]) {
        if (![packet[@"editor"] boolValue]) [self closeEditor];
        else if (!self.unavailable) {
            @try { self.unavailable = ![self openEditor]; }
            @catch (NSException *e) { self.unavailable = YES; }
            if (self.unavailable) [self closeEditor];
        }
    }
    self.stopped = self.error || ![self respond];
}
@end

static void monitorReadable(CFFileDescriptorRef source, CFOptionFlags flags, void *info) {
    (void)flags;
    @autoreleasepool {
        OrionMonitorPanel *panel = (__bridge OrionMonitorPanel *)info;
        @try { [panel receive]; }
        @catch (NSException *e) {
            panel.error = failure(@"The plugin could not update its live controls.");
            panel.stopped = YES;
        }
        if (!panel.stopped) CFFileDescriptorEnableCallBacks(source,kCFFileDescriptorReadCallBack);
    }
}

static NSDictionary *monitorLoop(Monitor *m, int fd) {
    OrionMonitorPanel *panel = [OrionMonitorPanel new];
    panel.monitor = m;
    panel.fd = fd;
    panel.lastPacket = CFAbsoluteTimeGetCurrent();
    CFFileDescriptorContext context = {.info=(__bridge void *)panel};
    CFFileDescriptorRef input = CFFileDescriptorCreate(NULL,STDIN_FILENO,false,monitorReadable,&context);
    if (!input) return failure(@"Cannot connect the live instrument controls.");
    CFRunLoopSourceRef source = CFFileDescriptorCreateRunLoopSource(NULL,input,0);
    @try {
        CFRunLoopRef loop = CFRunLoopGetMain();
        CFRunLoopAddCommonMode(loop,(__bridge CFStringRef)NSEventTrackingRunLoopMode);
        CFRunLoopAddCommonMode(loop,(__bridge CFStringRef)NSModalPanelRunLoopMode);
        CFRunLoopAddSource(loop,source,kCFRunLoopCommonModes);
        CFFileDescriptorEnableCallBacks(input,kCFFileDescriptorReadCallBack);
        if (![panel respond]) return panel.error;
        while (!panel.stopped && CFAbsoluteTimeGetCurrent()-panel.lastPacket<12) @autoreleasepool {
            if (panel.launched) {
                NSEvent *event = [NSApp nextEventMatchingMask:NSEventMaskAny untilDate:[NSDate dateWithTimeIntervalSinceNow:.02]
                    inMode:NSDefaultRunLoopMode dequeue:YES];
                if (event) [NSApp sendEvent:event];
                [NSApp updateWindows];
            } else CFRunLoopRunInMode(kCFRunLoopDefaultMode,.15,true);
        }
    } @finally {
        CFFileDescriptorInvalidate(input);
        CFRelease(source);
        CFRelease(input);
        [panel closeEditor];
    }
    return panel.error;
}

static NSDictionary *monitorInstrument(AudioUnit unit, Host *host, UInt32 channels, int fd, NSDictionary *request) {
    __attribute__((objc_precise_lifetime)) NSString *identity=request[@"id"];
    Monitor m = {.unit = unit, .host = host, .channels = channels, .volume = 26214,
        .effect=[request[@"effect"] boolValue],.identity=identity};
    if (m.effect) return monitorLoop(&m,fd);
    NSDictionary *error = control(&m, request);
    if (error) return error;
    AudioComponentDescription d = {kAudioUnitType_Output, kAudioUnitSubType_DefaultOutput, kAudioUnitManufacturer_Apple, 0, 0};
    AudioComponent component = AudioComponentFindNext(NULL, &d);
    if (!component) return failure(@"No default audio output is available.");
    AudioUnit device = NULL;
    OSStatus status = AudioComponentInstanceNew(component, &device);
    if (status || !device) return statusError(@"Could not open the default audio output", status);
    BOOL initialized = NO, started = NO;
    @try {
        const AudioStreamBasicDescription format = {
            .mSampleRate = Rate, .mFormatID = kAudioFormatLinearPCM,
            .mFormatFlags = kAudioFormatFlagsNativeFloatPacked | kAudioFormatFlagIsNonInterleaved,
            .mBytesPerPacket = 4, .mFramesPerPacket = 1, .mBytesPerFrame = 4,
            .mChannelsPerFrame = 2, .mBitsPerChannel = 32
        };
        status = AudioUnitSetProperty(device, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Input, 0, &format, sizeof(format));
        if (status) return statusError(@"The default output cannot play stereo audio", status);
        const AURenderCallbackStruct callback = {monitorOutput, &m};
        status = AudioUnitSetProperty(device, kAudioUnitProperty_SetRenderCallback, kAudioUnitScope_Input, 0, &callback, sizeof(callback));
        if (status) return statusError(@"Could not connect the live instrument", status);
        status = AudioUnitInitialize(device);
        if (status) return statusError(@"The default audio output could not initialize", status);
        initialized = YES;
        status = AudioOutputUnitStart(device);
        if (status) return statusError(@"Could not start the audio output", status);
        started = YES;
        return monitorLoop(&m, fd);
    } @finally {
        if (started) AudioOutputUnitStop(device);
        if (initialized) AudioUnitUninitialize(device);
        AudioComponentInstanceDispose(device);
    }
    return nil;
}

static id run(NSDictionary *request, NSData *source, int output) {
    NSString *op = request[@"op"];
    const BOOL live = output >= 0;
    const BOOL stream = live && [op isEqual:@"stream"];
    if (request[@"rate"] && (!stream || !integer(request[@"rate"], 8000, 192000)))
        return failure(@"Unsupported native instrument sample rate.");
    const double rate = request[@"rate"] ? [request[@"rate"] doubleValue] : Rate;
    if (live && !stream && ![op isEqual:@"monitor"]) return failure(@"Invalid live instrument.");
    if ([op isEqual:@"list"]) return catalog();
    const BOOL midi = [op isEqual:@"midi"];
    const BOOL exporting=[op isEqual:@"inspect"] && [request[@"exportPreset"] boolValue];
    const BOOL rendering = live || [op isEqual:@"render"] || midi;
    Host host={0};
    host.meter.numerator=host.meter.denominator=4;
    host.rate=rate;
    if (request[@"programChannel"] && !integer(request[@"programChannel"],-1,15))
        return failure(@"Invalid program channel.");
    host.programChannel = [request[@"programChannel"] intValue];
    if (stream) {
        if (request[@"inputBus"] && (![request[@"effect"] boolValue] || !integer(request[@"inputBus"],1,31)))
            return failure(@"Invalid plugin sidechain.");
        host.inputBus=[request[@"inputBus"] unsignedIntValue];
        NSArray *buses=request[@"outputBuses"] ?: @[@0];
        if (![buses isKindOfClass:NSArray.class] || !buses.count || buses.count>8)
            return failure(@"Choose up to eight plugin outputs.");
        UInt32 mask=0;
        for (NSNumber *bus in buses) {
            if (!integer(bus,0,31) || (mask&(1u<<bus.unsignedIntValue))) return failure(@"Invalid output bus.");
            mask|=1u<<bus.unsignedIntValue;
            host.outputBuses[host.pairs++]=bus.unsignedIntValue;
        }
    }
    __attribute__((objc_precise_lifetime)) NSMutableData *take=midi?[NSMutableData dataWithLength:sizeof(DawMidiTake)]:nil;
    if (!rendering && ![op isEqual:@"inspect"]) return failure(@"Unknown Audio Unit operation.");
    if ([request[@"id"] isKindOfClass:NSString.class] && [request[@"id"] length] == 67) {
        if (request[@"bpm"] && !number(request[@"bpm"], 10, 522)) return failure(@"Invalid plugin tempo.");
        host.tempo = request[@"bpm"] ? [request[@"bpm"] doubleValue] : 120;
        NSString *error = nil;
        host.plugin = orion_plugin_open(request, live && !stream, host.tempo, &error);
        if (!host.plugin) return failure(error ?: @"Could not load this plugin.");
        @try {
            if (exporting) {
                // Apply queued controls in a silent, isolated DSP callback.
                // Some VST3 processors save changes only after processing.
                float silence[2][Slice]={{0}};
                if (!orion_plugin_process(host.plugin,0,Slice,NULL,0,silence[0],silence[1]))
                    return failure(@"The plugin did not accept the preset controls.");
                NSString *state=orion_plugin_state(host.plugin);
                if (!state) return failure(@"The plugin could not save a preset within 512 KiB.");
                NSMutableDictionary *info=[orion_plugin_details(host.plugin) mutableCopy];
                info[@"state"]=state;
                return info;
            }
            if (!rendering) return orion_plugin_details(host.plugin);
            const BOOL instrument = orion_plugin_instrument(host.plugin);
            if (midi) {
                NSDictionary *info=orion_plugin_details(host.plugin);
                if (![info[@"midiOutput"] boolValue])return failure(@"This plugin has no MIDI output.");
                host.take=take.mutableBytes;
                orion_plugin_take(host.plugin,host.take);
                if (source.length&&!sourceAudio(source,&host))return failure(@"Invalid MIDI processor source audio.");
                AudioComponentDescription desc={.componentType=kAudioUnitType_MusicEffect};
                return render(NULL,&host,2,request,desc);
            }
            if (stream) return instrument!=[request[@"effect"] boolValue] ?
                streamPlugin(NULL, &host, 2, output, request) : failure(@"Choose a matching plugin type.");
            if (live) return instrument!=[request[@"effect"] boolValue] ?
                monitorInstrument(NULL,&host,2,output,request) : failure(@"Choose a matching plugin type.");
            __attribute__((objc_precise_lifetime)) NSData *payload = source;
            if (instrument ? payload.length != 0 : !sourceAudio(payload, &host))
                return failure(@"The selected input does not match this plugin.");
            AudioComponentDescription d = {.componentType = instrument ? kAudioUnitType_MusicDevice : kAudioUnitType_Effect};
            return render(NULL, &host, 2, request, d);
        } @finally { orion_plugin_close(host.plugin); }
    }
    AudioComponentDescription d = {0};
    AudioComponent component = findComponent(request[@"id"], &d);
    if (!component) return failure(@"This Audio Unit is no longer registered. Refresh the list.");
    const BOOL instrument = d.componentType == kAudioUnitType_MusicDevice;
    if (stream && instrument==[request[@"effect"] boolValue]) return failure(@"Choose a matching plugin type.");
    if (live && !stream && instrument==[request[@"effect"] boolValue]) return failure(@"Choose a matching plugin type.");
    __attribute__((objc_precise_lifetime)) NSData *payload = source;
    if (rendering && !instrument && !live && (!midi||source.length) && !sourceAudio(payload, &host))
        return failure(@"Provide 44.1 kHz stereo PCM16 audio for this effect.");
    if (request[@"bpm"] && !number(request[@"bpm"], 10, 522)) return failure(@"Tempo is outside the supported range.");
    host.tempo = request[@"bpm"] ? [request[@"bpm"] doubleValue] : 120;
    AudioUnit unit = NULL;
    OSStatus code = instantiate(component, d, &unit);
    if (code || !unit) return statusError(@"Could not open this registered Audio Unit", code);
    BOOL initialized = NO;
    @try {
        NSArray *factory = presets(unit);
        if (!rendering) {
            NSDictionary *error = apply(unit, request, factory);
            if (error) return error;
            if (exporting) {
                NSString *state=saveUnitState(unit,request[@"id"],label(request[@"presetName"]));
                if (!state) return failure(@"The Audio Unit could not save a preset within 512 KiB.");
                return @{@"parameters":@[],@"presets":@[],@"state":state};
            }
            Float64 seconds=0;
            UInt32 bytes=sizeof(seconds);
            if (AudioUnitGetProperty(unit,kAudioUnitProperty_Latency,kAudioUnitScope_Global,0,&seconds,&bytes) ||
                !isfinite(seconds) || seconds<0 || seconds>10) seconds=0;
            return @{@"parameters": parameters(unit), @"presets": factory,@"midiOutput":@(hasMidiOutput(unit)),
                @"latency":@(llround(seconds*Rate)),
                @"inputs":busInfo(unit,kAudioUnitScope_Input),@"outputs":busInfo(unit,kAudioUnitScope_Output),
                @"midiInput":@(d.componentType!=kAudioUnitType_Effect)};
        }
        if (midi) {
            if (!hasMidiOutput(unit))return failure(@"This Audio Unit has no MIDI output.");
            host.take=take.mutableBytes;
            const AUMIDIOutputCallbackStruct sink={collectMidi,host.take};
            code=AudioUnitSetProperty(unit,kAudioUnitProperty_MIDIOutputCallback,kAudioUnitScope_Global,0,&sink,sizeof(sink));
            if (code)return statusError(@"Could not connect MIDI output",code);
        }
        UInt32 channels = 2;
        const BOOL realtime=live && (!stream || [request[@"realtime"] boolValue]);
        code = setup(unit, &host, instrument, channels, realtime);
        if (code) {
            channels = 1;
            code = setup(unit, &host, instrument, channels, realtime);
        }
        if (code) return statusError(@"The unit does not accept stereo or mono float audio", code);
        code = AudioUnitInitialize(unit);
        if (code) return statusError(@"The unit could not initialize for playback", code);
        initialized = YES;
        NSDictionary *error = apply(unit, request, factory);
        if (error) return error;
        if (stream) return streamPlugin(unit, &host, channels, output, request);
        if (live) return monitorInstrument(unit, &host, channels, output, request);
        return render(unit, &host, channels, request, d);
    } @finally {
        if (initialized) AudioUnitUninitialize(unit);
        AudioComponentInstanceDispose(unit);
    }
}

static id input(void) {
    NSMutableData *data = [NSMutableData data];
    uint8_t bytes[65536];
    while (true) {
        ssize_t n = read(STDIN_FILENO, bytes, sizeof(bytes));
        if (n < 0 && errno == EINTR) continue;
        if (n < 0) return failure(@"Could not read the Audio Unit request.");
        if (!n) break;
        if (data.length + n > MaxHeader + 1 + MaxAudio) return failure(@"Audio Unit request is too large.");
        [data appendBytes:bytes length:(NSUInteger)n];
    }
    const uint8_t *start = data.bytes;
    const uint8_t *end = start ? memchr(start, 0, MIN(data.length, MaxHeader + 1)) : NULL;
    if (!end) return failure(@"Invalid Audio Unit request.");
    const NSUInteger length = end - start;
    id request = [NSJSONSerialization JSONObjectWithData:[data subdataWithRange:NSMakeRange(0, length)] options:0 error:nil];
    if (![request isKindOfClass:NSDictionary.class]) return failure(@"Invalid Audio Unit command.");
    return run(request, [data subdataWithRange:NSMakeRange(length + 1, data.length - length - 1)], -1);
}

int orion_daw_au_run(void) {
    @autoreleasepool {
        // Protect the binary response against plugins which log to stdout.
        int output = dup(STDOUT_FILENO);
        if (output < 0 || dup2(STDERR_FILENO, STDOUT_FILENO) < 0) return 1;
        fcntl(output, F_SETFD, FD_CLOEXEC);
        const BOOL live = getenv("ORION_DAW_AU_MONITOR") != NULL;
        id result;
        @try {
            result = live ? run(monitorRequest(), [NSData data], output) : input();
        } @catch (NSException *exception) {
            result = failure(@"The Audio Unit raised an exception. Try another unit or preset.");
        }
        if (live) {
            if (result) monitorReply(output, result);
            close(output);
            return 0;
        }
        NSData *data = [result isKindOfClass:NSData.class] ? result :
            [NSJSONSerialization dataWithJSONObject:result options:0 error:nil];
        if (!data.length || data.length > MaxAudio) return 2;
        for (size_t sent = 0; sent < data.length;) {
            ssize_t n = write(output, (const uint8_t *)data.bytes + sent, data.length - sent);
            if (n < 0 && errno == EINTR) continue;
            if (n <= 0) return 3;
            sent += n;
        }
        close(output);
        return 0;
    }
}

#ifdef ORION_AU_STANDALONE
int main(void) { return orion_daw_au_run(); }
#endif
