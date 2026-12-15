#import <AVFoundation/AVFoundation.h>
#import <AudioToolbox/AudioToolbox.h>
#import <CoreAudio/CoreAudio.h>
#include <stdatomic.h>
#include <stdint.h>
#include <math.h>
#include "daw_pitch.h"

// Only a nonzero, explicitly requested monitor level opens an output unit.
// PCM never crosses the WebView boundary while a take is running.
typedef struct {
    uint32_t id, channels, rate, active;
    char name[256];
} OrionInput;

enum { kCapturePins = 16 };
typedef struct {
    uint32_t frames, rate, capacity, peak, error;
    int32_t trim;
    uint32_t hz, aim, monitoring, levels[kCapturePins];
} OrionMeter;

static BOOL property(AudioObjectID id, AudioObjectPropertySelector selector,
                     AudioObjectPropertyScope scope, void *data, UInt32 size) {
    AudioObjectPropertyAddress addr = {selector, scope, 0};
    return AudioObjectGetPropertyData(id, &addr, 0, NULL, &size, data) == noErr;
}

static uint32_t inputChannels(AudioDeviceID id) {
    AudioObjectPropertyAddress stream = {kAudioDevicePropertyStreamConfiguration, kAudioDevicePropertyScopeInput, 0};
    UInt32 bytes = 0, count = 0;
    if (AudioObjectGetPropertyDataSize(id, &stream, 0, NULL, &bytes) ||
        bytes < sizeof(UInt32) || bytes > 1024 * 1024) return 0;
    AudioBufferList *list = calloc(1, bytes);
    if (!list) return 0;
    if (!AudioObjectGetPropertyData(id, &stream, 0, NULL, &bytes, list)) {
        for (UInt32 i = 0; i < list->mNumberBuffers; ++i) count += list->mBuffers[i].mNumberChannels;
    }
    free(list);
    return count;
}

uint32_t orion_inputs(OrionInput *out, uint32_t maximum) {
    AudioObjectPropertyAddress addr = {kAudioHardwarePropertyDevices, kAudioObjectPropertyScopeGlobal, 0};
    AudioDeviceID active = 0;
    property(kAudioObjectSystemObject, kAudioHardwarePropertyDefaultInputDevice,
             kAudioObjectPropertyScopeGlobal, &active, sizeof(active));
    UInt32 bytes = 0;
    if (AudioObjectGetPropertyDataSize(kAudioObjectSystemObject, &addr, 0, NULL, &bytes) ||
        bytes == 0 || bytes > 1024 * 1024) return 0;
    AudioDeviceID *ids = malloc(bytes);
    if (!ids) return 0;
    uint32_t length = 0;
    if (!AudioObjectGetPropertyData(kAudioObjectSystemObject, &addr, 0, NULL, &bytes, ids)) {
        for (UInt32 i = 0; i < bytes / sizeof(AudioDeviceID) && length < maximum; ++i) {
            const AudioDeviceID id = ids[i];
            UInt32 channels = inputChannels(id);
            Float64 rate = 0;
            if (!channels || !property(id, kAudioDevicePropertyNominalSampleRate,
                kAudioObjectPropertyScopeGlobal, &rate, sizeof(rate)) || !isfinite(rate) || rate <= 0) continue;
            OrionInput *item = out + length++;
            item->id = id;
            item->channels = MIN(512, channels);
            item->rate = (uint32_t)round(rate);
            item->active = id == active;
            CFStringRef name = NULL;
            if (property(id, kAudioObjectPropertyName, kAudioObjectPropertyScopeGlobal, &name, sizeof(name)) && name) {
                if (!CFStringGetCString(name, item->name, sizeof(item->name), kCFStringEncodingUTF8)) item->name[0] = 0;
                CFRelease(name);
            }
        }
    }
    free(ids);
    return length;
}

// Only called on the blocking worker for an explicit Start recording action.
int32_t orion_input_authorize(void) {
    @autoreleasepool {
        AVAuthorizationStatus status = [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeAudio];
        if (status == AVAuthorizationStatusAuthorized) return 0;
        if (status != AVAuthorizationStatusNotDetermined) return -1;
        if (![[NSBundle mainBundle] objectForInfoDictionaryKey:@"NSMicrophoneUsageDescription"]) return -2;
        dispatch_semaphore_t wait = dispatch_semaphore_create(0);
        __block BOOL granted = NO;
        [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL allowed) {
            granted = allowed;
            dispatch_semaphore_signal(wait);
        }];
        if (dispatch_semaphore_wait(wait, dispatch_time(DISPATCH_TIME_NOW, 90 * NSEC_PER_SEC))) return -3;
        return granted ? 0 : -1;
    }
}

enum { kChunk = 8192, kPhones = 65536, kTakeBytes = 96 * 1024 * 1024 - 64 };
typedef struct {
    AudioUnit unit, output;
    AudioDeviceID route;
    OrionPitch pitch;
    OrionMonitor settings;
    uint64_t start;
    uint32_t skip;
    atomic_uint hz, aim;
    atomic_bool monitoring, muted;
    // One producer (input tap) and one consumer (output device), each
    // publishing its cursor only after accessing the associated samples.
    atomic_uint written, consumed;
    float phones[2 * kPhones];
    double step, fraction, gain;
    bool primed;
    UInt32 channels, stride, rate, capacity;
    uint8_t *pcm;
    float scratch[kChunk * kCapturePins];
    atomic_uint levels[kCapturePins];
    atomic_uint frames, peak, error;
    _Atomic(uint64_t) first, anchor;
} OrionCapture;

// A single writer. All buffers are allocated before starting the unit.
static void appendFrames(OrionCapture *s, const float *samples, UInt32 count, uint64_t time) {
    UInt32 at = atomic_load_explicit(&s->frames, memory_order_relaxed);
    if (at >= s->capacity || count == 0) return;
    const UInt32 take = MIN(count, s->capacity - at);
    if (!at) atomic_store_explicit(&s->first, time, memory_order_release);
    uint8_t *out = s->pcm + (size_t)at * s->stride;
    const BOOL wide = s->stride == s->channels * 3;
    const int32_t scale = wide ? 8388608 : 32768;
    float peak = 0, pins[kCapturePins] = {0};
    UInt32 pin = 0;
    for (UInt32 i = 0; i < take * s->channels; ++i) {
        float x = isfinite(samples[i]) ? fmaxf(-1, fminf(1, samples[i])) : 0;
        pins[pin] = fmaxf(pins[pin], fabsf(x));
        if (++pin == s->channels) pin = 0;
        int32_t q = (int32_t)lrintf(x * scale);
        if (q >= scale) q = scale - 1;
        *out++ = (uint8_t)q;
        *out++ = (uint8_t)(q >> 8);
        if (wide) *out++ = (uint8_t)(q >> 16);
    }
    for (UInt32 i = 0; i < s->channels; ++i) {
        peak = fmaxf(peak, pins[i]);
        UInt32 level = (UInt32)lrintf(pins[i] * 65535);
        UInt32 old = atomic_load_explicit(&s->levels[i], memory_order_relaxed);
        while (level > old && !atomic_compare_exchange_weak_explicit(&s->levels[i], &old, level,
               memory_order_relaxed, memory_order_relaxed)) {}
    }
    atomic_store_explicit(&s->frames, at + take, memory_order_release);
    UInt32 level = (UInt32)lrintf(peak * 65535);
    UInt32 old = atomic_load_explicit(&s->peak, memory_order_relaxed);
    while (level > old && !atomic_compare_exchange_weak_explicit(&s->peak, &old, level,
           memory_order_relaxed, memory_order_relaxed)) {}
}


static void processInput(OrionCapture *s, UInt32 frames, uint64_t when) {
    const bool monitor = atomic_load_explicit(&s->monitoring, memory_order_acquire);
    if (!s->settings.mask && !monitor) {
        appendFrames(s, s->scratch, frames, when);
        return;
    }
    if (!s->start) s->start = when;
    unsigned read = atomic_load_explicit(&s->consumed, memory_order_acquire);
    unsigned write = atomic_load_explicit(&s->written, memory_order_relaxed);
    for (unsigned i = 0; i < frames; ++i) {
        float *frame = s->scratch + i * s->channels;
        float l = isfinite(frame[0]) ? frame[0] : 0;
        float r = s->channels == 2 && isfinite(frame[1]) ? frame[1] : l;
        if (s->settings.mask) orion_pitch_tick(&s->pitch, &l, &r);
        if (s->settings.print) {
            frame[0] = l;
            if (s->channels == 2) frame[1] = r;
        }
        if (monitor && write - read < kPhones) {
            unsigned at = 2 * (write++ % kPhones);
            s->phones[at] = fmaxf(-1, fminf(1, l));
            s->phones[at + 1] = fmaxf(-1, fminf(1, r));
        }
    }
    atomic_store_explicit(&s->written, write, memory_order_release);
    atomic_store_explicit(&s->hz, (unsigned)round(100 * s->pitch.hz), memory_order_relaxed);
    atomic_store_explicit(&s->aim, (unsigned)round(100 * s->pitch.aim), memory_order_relaxed);
    // Drop only the initial delay, then drain exactly that many frames at
    // stop. The first timestamp still refers to the original input frame.
    unsigned skip = MIN(frames, s->skip);
    s->skip -= skip;
    appendFrames(s, s->scratch + skip * s->channels, frames - skip, s->start);
}

static OSStatus phones(void *opaque, AudioUnitRenderActionFlags *flags, const AudioTimeStamp *stamp,
                       UInt32 bus, UInt32 frames, AudioBufferList *buffers) {
    OrionCapture *s = opaque;
    if (!buffers || buffers->mNumberBuffers != 1 || !buffers->mBuffers[0].mData ||
        buffers->mBuffers[0].mNumberChannels != 2 || frames > buffers->mBuffers[0].mDataByteSize / 8) {
        atomic_store(&s->muted, true);
        atomic_store(&s->monitoring, false);
        return kAudioUnitErr_FormatNotSupported;
    }
    float *audio = buffers->mBuffers[0].mData;
    memset(audio, 0, frames * 8);
    if (!atomic_load(&s->monitoring)) return noErr;
    unsigned read = atomic_load_explicit(&s->consumed, memory_order_relaxed);
    unsigned write = atomic_load_explicit(&s->written, memory_order_acquire);
    unsigned target = (unsigned)ceil(frames * s->step) + s->rate / 160 + 2;
    if (!s->primed && write - read < target) return noErr;
    if (write - read > target + s->rate / 24) {
        read = write - target;
        s->gain = 0;
        s->fraction = 0;
    }
    // Small clock drift between separate interfaces is absorbed with a
    // gentle ratio change. Re-prime on a dropped block instead of looping.
    s->primed = true;
    double bias = ((double)(write - read) - target) / s->rate;
    double step = s->step * (1 + fmax(-.001, fmin(.001, bias * .12)));
    unsigned needed = (unsigned)ceil(step) + 1;
    for (unsigned i = 0; i < frames; ++i) {
        if (write - read < needed) {
            s->primed = false;
            s->gain = 0;
            break;
        }
        s->gain += .002 * (.01 * s->settings.level - s->gain);
        unsigned x = 2 * (read % kPhones), y = 2 * ((read + 1) % kPhones);
        for (unsigned ch = 0; ch < 2; ++ch) {
            double sample = (1 - s->fraction) * s->phones[x + ch] + s->fraction * s->phones[y + ch];
            audio[2 * i + ch] = (float)(sample * s->gain);
        }
        s->fraction += step;
        unsigned consumed = (unsigned)s->fraction;
        s->fraction -= consumed;
        read += consumed;
    }
    atomic_store_explicit(&s->consumed, read, memory_order_release);
    return noErr;
}

static AudioDeviceID defaultOutput(void) {
    AudioDeviceID device = 0;
    property(kAudioObjectSystemObject, kAudioHardwarePropertyDefaultOutputDevice,
             kAudioObjectPropertyScopeGlobal, &device, sizeof(device));
    return device;
}

static bool startPhones(OrionCapture *s, AudioComponent component) {
    // Pin the HAL unit to the selected route so losing headphones cannot
    // silently move this stream to the next default output device.
    s->route = defaultOutput();
    if (!s->route || AudioComponentInstanceNew(component, &s->output)) return false;
    AudioStreamBasicDescription hw = {0};
    UInt32 size = sizeof(hw);
    if (AudioUnitSetProperty(s->output, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0,
                             &s->route, sizeof(s->route)) ||
        AudioUnitGetProperty(s->output, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Output, 0, &hw, &size) ||
        !isfinite(hw.mSampleRate) || hw.mSampleRate < 8000 || hw.mSampleRate > 192000 ||
        hw.mChannelsPerFrame < 2) return false;
    s->step = s->rate / hw.mSampleRate;
    AudioStreamBasicDescription source = {hw.mSampleRate, kAudioFormatLinearPCM,
        kAudioFormatFlagsNativeFloatPacked, 8, 1, 8, 2, 32, 0};
    AURenderCallbackStruct callback = {phones, s};
    if (AudioUnitSetProperty(s->output, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Input, 0,
                             &source, sizeof(source)) ||
        AudioUnitSetProperty(s->output, kAudioUnitProperty_SetRenderCallback, kAudioUnitScope_Input, 0,
                             &callback, sizeof(callback)) ||
        AudioUnitInitialize(s->output) || s->route != defaultOutput()) return false;
    return !AudioOutputUnitStart(s->output);
}

void orion_capture_mute(OrionCapture *s) {
    atomic_store(&s->muted, true);
    atomic_store(&s->monitoring, false);
}

static OSStatus tap(void *opaque, AudioUnitRenderActionFlags *flags, const AudioTimeStamp *stamp,
                    UInt32 bus, UInt32 frames, AudioBufferList *unused) {
    OrionCapture *s = opaque;
    if (frames > kChunk) {
        atomic_store(&s->error, 1);
        return kAudioUnitErr_TooManyFramesToProcess;
    }
    AudioBufferList buffers = {1, {{s->channels, frames * (UInt32)sizeof(float) * s->channels, s->scratch}}};
    OSStatus rc = AudioUnitRender(s->unit, flags, stamp, bus, frames, &buffers);
    if (rc) {
        atomic_store(&s->error, 1);
        return rc;
    }
    uint64_t when = (stamp->mFlags & kAudioTimeStampHostTimeValid) ? stamp->mHostTime : AudioGetCurrentHostTime();
    processInput(s, frames, when);
    return noErr;
}

void orion_capture_stop(OrionCapture *s) {
    if (!s) return;
    orion_capture_mute(s);
    if (s->output) {
        AudioOutputUnitStop(s->output);
        AudioUnitUninitialize(s->output);
        AudioComponentInstanceDispose(s->output);
        s->output = NULL;
    }
    if (!s->unit) return;
    AudioOutputUnitStop(s->unit);
    AudioUnitUninitialize(s->unit);
    AudioComponentInstanceDispose(s->unit);
    s->unit = NULL;
    if (s->start && s->settings.print) {
        s->pitch.draining = true;
        memset(s->scratch, 0, sizeof(s->scratch));
        processInput(s, (UInt32)s->pitch.delay, s->start);
    }
}
void orion_capture_free(OrionCapture *s) {
    if (!s) return;
    orion_capture_stop(s);
    free(s->pcm);
    free(s);
}

OrionCapture *orion_capture_start(uint32_t device, const uint32_t *inputs, uint32_t channels, uint32_t bits, const OrionMonitor *settings) {
    if (!settings || !orion_monitor_valid(*settings)) return NULL;
    if (!device || !inputs || !channels || channels > kCapturePins ||
        (channels > 2 && (settings->level || settings->mask)) || (bits != 16 && bits != 24)) return NULL;
    SInt32 map[kCapturePins];
    bool remap = false;
    UInt32 available = inputChannels(device);
    for (UInt32 i = 0; i < channels; ++i) {
        if (inputs[i] >= available || inputs[i] >= 512) return NULL;
        map[i] = (SInt32)inputs[i];
        if (inputs[i] != i) remap = true;
    }
    AudioComponentDescription desc = {kAudioUnitType_Output, kAudioUnitSubType_HALOutput,
                                      kAudioUnitManufacturer_Apple, 0, 0};
    AudioComponent component = AudioComponentFindNext(NULL, &desc);
    if (!component) return NULL;
    OrionCapture *s = calloc(1, sizeof(*s));
    if (!s) return NULL;
    s->stride = channels * (bits / 8);
    s->channels = channels;
    s->capacity = kTakeBytes / s->stride;
    s->pcm = malloc(kTakeBytes);
    UInt32 yes = 1, no = 0;
    AudioStreamBasicDescription input = {0};
    UInt32 size = sizeof(input);
    AURenderCallbackStruct callback = {tap, s};
    if (!s->pcm || AudioComponentInstanceNew(component, &s->unit)) goto failed;
    if (AudioUnitSetProperty(s->unit, kAudioOutputUnitProperty_EnableIO, kAudioUnitScope_Input, 1, &yes, sizeof(yes)) ||
        AudioUnitSetProperty(s->unit, kAudioOutputUnitProperty_EnableIO, kAudioUnitScope_Output, 0, &no, sizeof(no)) ||
        AudioUnitSetProperty(s->unit, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &device, sizeof(device)) ||
        AudioUnitGetProperty(s->unit, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Input, 1, &input, &size)) goto failed;
    if (!isfinite(input.mSampleRate) || input.mSampleRate < 8000 || input.mSampleRate > 192000) goto failed;
    s->rate = (UInt32)round(input.mSampleRate);
    AudioStreamBasicDescription dest = {input.mSampleRate, kAudioFormatLinearPCM, kAudioFormatFlagsNativeFloatPacked,
        channels * 4, 1, channels * 4, channels, 32, 0};
    if (AudioUnitSetProperty(s->unit, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Output, 1, &dest, sizeof(dest)) ||
        AudioUnitSetProperty(s->unit, kAudioOutputUnitProperty_SetInputCallback, kAudioUnitScope_Global, 0, &callback, sizeof(callback))) goto failed;
    if ((remap || input.mChannelsPerFrame != channels) &&
        AudioUnitSetProperty(s->unit, kAudioOutputUnitProperty_ChannelMap, kAudioUnitScope_Output, 1, map,
                             channels * sizeof(SInt32))) goto failed;
    s->settings = *settings;
    if (settings->mask) {
        orion_pitch_init(&s->pitch, (int)s->rate, *settings);
        if (settings->print) s->skip = (unsigned)s->pitch.delay;
    }
    if (AudioUnitInitialize(s->unit) || (settings->level && !startPhones(s, component)) ||
        AudioOutputUnitStart(s->unit)) goto failed;
    return s;
failed:
    orion_capture_free(s);
    return NULL;
}

void orion_capture_mark(OrionCapture *s, int32_t ms) {
    if (s->output && !atomic_load(&s->muted) && s->route == defaultOutput())
        atomic_store(&s->monitoring, true);
    uint64_t now = AudioGetCurrentHostTime();
    uint64_t delta = AudioConvertNanosToHostTime((uint64_t)abs(ms) * 1000000);
    atomic_store(&s->anchor, ms < 0 && now > delta ? now - delta : now + delta);
}

void orion_capture_poll(OrionCapture *s, OrionMeter *meter) {
    meter->frames = atomic_load(&s->frames);
    meter->rate = s->rate;
    meter->capacity = s->capacity;
    meter->peak = atomic_exchange(&s->peak, 0);
    for (UInt32 i = 0; i < kCapturePins; ++i) meter->levels[i] = atomic_exchange(&s->levels[i], 0);
    meter->error = atomic_load(&s->error);
    meter->hz = atomic_load(&s->hz);
    meter->aim = atomic_load(&s->aim);
    if (atomic_load(&s->monitoring) && s->route != defaultOutput()) orion_capture_mute(s);
    meter->monitoring = atomic_load(&s->monitoring);
    uint64_t first = atomic_load(&s->first);
    uint64_t anchor = atomic_load(&s->anchor);
    if (anchor && first) {
        double delta = (double)AudioConvertHostTimeToNanos(anchor) - (double)AudioConvertHostTimeToNanos(first);
        // A long MIDI wait can exceed two minutes. Limit to actual storage
        // so finishing before the trigger never returns pre-trigger samples.
        meter->trim = (int32_t)llround(fmax(-2. * s->rate, fmin(s->capacity, delta * s->rate / 1e9)));
    }
}
const uint8_t *orion_capture_data(OrionCapture *s) {
    return s->pcm;
}
