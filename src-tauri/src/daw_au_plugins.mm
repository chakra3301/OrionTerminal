// Discovery is data-only. The child resolves a hash to an installed bundle
// again when opening, and never takes a filesystem path from the renderer.
#import "daw_au_plugins.h"
#import <AppKit/AppKit.h>
#import <CommonCrypto/CommonDigest.h>
#include <algorithm>
#include <atomic>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string>
#include <unordered_map>
#include <vector>
#include <pthread.h>

namespace {
constexpr int Block = 512, SampleRate = 44100, MaxParameters = 1024, MaxMessages = 4096;
using U = uint32_t;
using I = int32_t;

bool integer(id n, U max = UINT32_MAX) {
    if (![n isKindOfClass:NSNumber.class]) return false;
    double x = [n doubleValue];
    return x >= 0 && x <= max && std::floor(x) == x;
}

NSString *shortText(id text, NSString *fallback = @"") {
    if (![text isKindOfClass:NSString.class] || ![text length]) return fallback;
    return [text length] > 180 ? [text substringToIndex:180] : text;
}

NSString *utf8(const char *s, size_t capacity = 256) {
    if (!s) return @"";
    return shortText([[NSString alloc] initWithBytes:s length:strnlen(s, capacity) encoding:NSUTF8StringEncoding]);
}

NSString *digestKey(NSData *bytes, NSString *prefix) {
    uint8_t digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(bytes.bytes, (CC_LONG)bytes.length, digest);
    NSMutableString *out = [NSMutableString stringWithString:prefix];
    for (uint8_t byte : digest) [out appendFormat:@"%02x", byte];
    return out;
}
NSString *identity(NSURL *url, bool clap) {
    return digestKey([url.path dataUsingEncoding:NSUTF8StringEncoding], clap ? @"cp:" : @"v3:");
}

bool regular(NSURL *file) {
    NSNumber *symlink = nil, *regular = nil;
    return [file getResourceValue:&symlink forKey:NSURLIsSymbolicLinkKey error:nil] && !symlink.boolValue &&
           [file getResourceValue:&regular forKey:NSURLIsRegularFileKey error:nil] && regular.boolValue;
}

NSDictionary *metadata(NSURL *url) {
    NSNumber *size = nil;
    if (!regular(url) || ![url getResourceValue:&size forKey:NSURLFileSizeKey error:nil] ||
        !size.unsignedLongValue || size.unsignedLongValue > 1048576) return nil;
    NSData *bytes = [NSData dataWithContentsOfURL:url options:NSDataReadingMappedIfSafe error:nil];
    if (!bytes.length || bytes.length > 1048576) return nil;
    id obj = [NSPropertyListSerialization propertyListWithData:bytes options:NSPropertyListImmutable format:nil error:nil];
    return [obj isKindOfClass:NSDictionary.class] ? obj : nil;
}

NSURL *discover(NSMutableArray *list, NSString *wanted) {
#ifdef ORION_DAW_PLUGIN_TEST_ROOT
    NSArray *roots = @[@ORION_DAW_PLUGIN_TEST_ROOT];
#else
    NSArray *roots = @[@"/Library/Audio/Plug-Ins", [NSHomeDirectory() stringByAppendingPathComponent:@"Library/Audio/Plug-Ins"]];
#endif
    NSFileManager *fs = NSFileManager.defaultManager;
    unsigned visited = 0;
    for (NSString *root in roots) for (NSString *folder in @[@"VST3", @"CLAP"]) {
        bool clap = [folder isEqual:@"CLAP"];
        if (wanted && ![wanted hasPrefix:clap ? @"cp:" : @"v3:"]) continue;
        NSURL *base = [NSURL fileURLWithPath:[root stringByAppendingPathComponent:folder] isDirectory:YES];
        NSArray *keys = @[NSURLIsDirectoryKey, NSURLIsSymbolicLinkKey];
        NSDirectoryEnumerator *files = [fs enumeratorAtURL:base includingPropertiesForKeys:keys
            options:NSDirectoryEnumerationSkipsHiddenFiles errorHandler:nil];
        for (NSURL *url in files) @autoreleasepool {
            if (++visited > 32768 || list.count >= 4096) return nil;
            NSDictionary *flags = [url resourceValuesForKeys:keys error:nil];
            if (![flags[NSURLIsDirectoryKey] boolValue]) continue;
            if ([flags[NSURLIsSymbolicLinkKey] boolValue] || files.level > 8) { [files skipDescendants]; continue; }
            if (![url.pathExtension.lowercaseString isEqual:folder.lowercaseString]) continue;
            [files skipDescendants];
            NSString *key = identity(url, clap);
            if (wanted && ![key isEqual:wanted]) continue;
            NSURL *info = [url URLByAppendingPathComponent:@"Contents/Info.plist"];
            if (![info.URLByResolvingSymlinksInPath.path hasPrefix:[url.URLByResolvingSymlinksInPath.path stringByAppendingString:@"/"]]) continue;
            NSDictionary *meta = metadata(info);
            NSString *filename = shortText(meta[@"CFBundleExecutable"]);
            if (!filename.length || ![filename isEqual:filename.lastPathComponent]) continue;
            NSURL *binary = [[url URLByAppendingPathComponent:@"Contents/MacOS"] URLByAppendingPathComponent:filename];
            if (!regular(binary) || ![binary.URLByResolvingSymlinksInPath.path hasPrefix:[url.URLByResolvingSymlinksInPath.path stringByAppendingString:@"/"]]) continue;
            if (wanted) return url;
            NSString *name = shortText(meta[@"CFBundleDisplayName"], shortText(meta[@"CFBundleName"],
                shortText(url.lastPathComponent.stringByDeletingPathExtension, filename)));
            [list addObject:@{@"id": key, @"name": name, @"format": folder, @"kind": @"unknown",
                @"version": shortText(meta[@"CFBundleShortVersionString"], shortText(meta[@"CFBundleVersion"], @"—")),
                @"v3": @NO, @"gm": @NO}];
        }
    }
    return nil;
}

struct Message {
    U key;
    double value;
    uint8_t status, number, velocity;
    U offset = 0;
};

// A processor may accept typed note events without a MIDI input. Interpret
// pitch range and sustain in the host only where a real MIDI path is absent.
struct PitchWheel {
    uint8_t range=2, cents=0, rpnA=127, rpnB=127;
    double wheel=0;
    double semitones() const { return wheel*(range+.01*cents); }
    bool update(const Message &m) {
        const double before=semitones();
        if ((m.status&240)==224) wheel=(int(m.number)+128*m.velocity-8192)/8192.;
        else if (m.number==101) rpnA=m.velocity;
        else if (m.number==100) rpnB=m.velocity;
        else if (m.number==98 || m.number==99) rpnA=rpnB=127;
        else if (!rpnA && !rpnB) {
            if (m.number==6) range=m.velocity;
            else if (m.number==38) cents=std::min<uint8_t>(m.velocity,99);
        }
        return before!=semitones();
    }
};
struct Sustain {
    bool down=false;
    bool held[128]{};
    uint8_t pending[128]{}; // zero means none, 1..128 stores release velocity + 1
    template<class F> void key(uint8_t pitch,uint8_t velocity,bool on,F send) {
        held[pitch]=on;
        if (on && pending[pitch]) send(pitch,pending[pitch]-1,false);
        pending[pitch]=0;
        if (down && !on) pending[pitch]=velocity+1;
        else send(pitch,velocity,on);
    }
    template<class F> void pedal(bool value,bool panic,F send) {
        down=value;
        if (!down) for (int i=0;i<128;i++) if (pending[i] || (panic && held[i])) {
            send(i,pending[i]?pending[i]-1:0,false);
            held[i]=false;
            pending[i]=0;
        }
    }
};
// Every queued input can yield a retrigger, a note and a tuning event, plus
// up to 16 * 128 note releases already held from a previous block.
constexpr int EventCapacity=3*MaxMessages+16*128;

// Preserve the first pair's physical bus number. Extra channels of a larger
// port appear as additional stereo pairs after the ordinary buses. These are
// raw channels in plugin order, without interpreting a surround layout.
struct PluginAudio {
    static constexpr U MaxPorts=32, MaxWidth=64, MaxChannels=128;
    struct Pair { U bus, channel; } pairs[MaxPorts]{};
    U width[MaxPorts]{}, pairCount=0, portCount=0;
    bool wide=false;
    float *single[MaxPorts][MaxWidth]{};
    double *dual[MaxPorts][MaxWidth]{};
    std::vector<float> samples;
    std::vector<double> precise;

    bool describe(NSMutableArray *names) {
        if (names.count>MaxPorts) return false;
        portCount=pairCount=U(names.count);
        U total=0;
        for (U bus=0;bus<portCount;bus++) {
            NSDictionary *info=names[bus];
            U size=[info[@"channels"] unsignedIntValue];
            if (size>MaxWidth || (total+=size)>MaxChannels) return false;
            width[bus]=size;
            pairs[bus]={bus,0};
            if (size<=2) continue;
            NSString *name=[info[@"name"] length]?info[@"name"]:[NSString stringWithFormat:@"Bus %u",bus+1];
            for (U c=0;c<size;c+=2) {
                if (c && pairCount>=MaxPorts) break;
                U index=c?pairCount++:bus;
                pairs[index]={bus,c};
                NSString *suffix=c+1==size?[NSString stringWithFormat:@"%u",c+1]:
                    [NSString stringWithFormat:@"%u–%u",c+1,c+2];
                names[index]=@{@"name":[NSString stringWithFormat:@"%@ · %@",name,suffix],
                               @"channels":@(std::min(2u,size-c))};
            }
        }
        return true;
    }
    U physical(U mask) const {
        U ports=0;
        for (U i=0;i<pairCount;++i) if (mask&(1u<<i)) ports|=1u<<pairs[i].bus;
        return ports;
    }
    bool prepare(bool highPrecision) {
        U channels=0;
        for (U i=0;i<portCount;++i)
            if (width[i]>MaxWidth || (channels+=width[i])>MaxChannels) return false;
        wide=highPrecision;
        if (wide) precise.resize(channels*Block);
        else samples.resize(channels*Block);
        U offset=0;
        for (U i=0;i<portCount;i++) for (U c=0;c<width[i];c++,offset+=Block) {
            if (wide) dual[i][c]=precise.data()+offset;
            else single[i][c]=samples.data()+offset;
        }
        return true;
    }
    void clear(U frames) {
        for (U i=0;i<portCount;++i) for (U c=0;c<width[i];++c) {
            if (wide) std::fill_n(dual[i][c],frames,0.);
            else std::fill_n(single[i][c],frames,0.f);
        }
    }
    void write(U index,U frames,const float *a,const float *b) {
        if (index>=pairCount) return;
        const auto [bus,c]=pairs[index];
        if (c>=width[bus]) return;
        const bool mono=c+1==width[bus];
        if (wide) {
            if (mono) for (U j=0;j<frames;j++) dual[bus][c][j]=.5*(a[j]+b[j]);
            else {std::copy_n(a,frames,dual[bus][c]);std::copy_n(b,frames,dual[bus][c+1]);}
        } else {
            if (mono) for (U j=0;j<frames;j++) single[bus][c][j]=.5f*(a[j]+b[j]);
            else {std::copy_n(a,frames,single[bus][c]);std::copy_n(b,frames,single[bus][c+1]);}
        }
    }
    bool read(U index,U frames,float *a,float *b) const {
        if (index>=pairCount) return false;
        const auto [bus,c]=pairs[index];
        if (c>=width[bus]) return false;
        const auto r=std::min(c+1,width[bus]-1);
        if (wide) {std::copy_n(dual[bus][c],frames,a);std::copy_n(dual[bus][r],frames,b);}
        else {std::copy_n(single[bus][c],frames,a);std::copy_n(single[bus][r],frames,b);}
        return true;
    }
};

bool resizeEditor(NSView *view, double width, double height) {
    if (!view.window || !(width>=32 && width<=8192 && height>=24 && height<=8192)) return false;
    [view.window setContentSize:NSMakeSize(width,height)];
    return true;
}

struct Adapter {
    // Only a native monitor has asynchronous MIDI. Project playback is
    // still sample scheduled, but plugins should run in real-time mode.
    bool instrument = false, live = false, realtime = false, wide = false;
    bool midiInput=false,midiOutput=false,midiOnly=false;
    DawMidiTake *take=nullptr;
    double shift=0;
    double tempo = 120, rate = SampleRate;
    DawMeter meter{4,4,0,0,0,0,0,0,0};
    double beatsPerBar() const { return 4.*meter.numerator/meter.denominator; }
    I barsSinceCue(double beat) const { return I(std::floor(std::max(0.,beat-meter.downbeat)/beatsPerBar())); }
    U latency = 0;
    U fixedBlock = 0, messageOffset = 0;
    U inputBus = 0, outputMask = 1;
    const float *auxL = nullptr, *auxR = nullptr;
    NSMutableArray *inputs = [NSMutableArray array], *outputs = [NSMutableArray array];
    NSMutableArray *classes = [NSMutableArray array];
    NSMutableArray *presets = [NSMutableArray array];
    NSMutableArray *parameters = [NSMutableArray array];
    NSMutableDictionary *controls = [NSMutableDictionary dictionary];
    NSString *name = @"";
    NSString *classKey = nil, *vstId = nil, *requestedState = nil;
    virtual ~Adapter() = default;
    virtual NSData *snapshot() = 0;
    virtual NSString *open(CFBundleRef, NSURL *, U, NSNumber *, bool) = 0;
    virtual bool process(U, U, const float *, const float *, float *, float *) = 0;
    virtual bool readBus(U, U, float *, float *) = 0;
    bool acceptsBuses() const {
        if (inputBus && (instrument || inputBus >= inputs.count)) return false;
        if (!midiOnly && outputs.count < 32 && outputMask >> outputs.count) return false;
        return true;
    }
    virtual void tick() {}
    virtual bool set(U key, double value) { return push({key, value, 0, 0, 0}); }
    virtual bool attach(NSView *) { return false; }
    virtual void detach() {}
    virtual bool wantsClose() { return false; }
    virtual double displayValue(U, double value) { return value; }

    // Immutable after prepare(). Audio-thread output events overwrite a
    // bounded mailbox per parameter. Project/UI changes are merged only on
    // the helper's main thread. Never call Cocoa from a DSP callback.
    void prepare(){
        for (NSDictionary *control in parameters) {
            U key=[control[@"id"] unsignedIntValue];
            updates[index.size()].store(NAN);
            index.emplace(key,U(index.size()));
        }
    }
    void report(U key,double value){
        if (!live || !std::isfinite(value)) return;
        const auto &lookup=index;
        auto it=lookup.find(key);
        if (it==lookup.end()) return;
        updates[it->second].store(value);
        dirty.store(true);
    }
    NSArray *edits(){
        if (!dirty.exchange(false)) return nil;
        NSMutableArray *pairs=[NSMutableArray array];
        for (auto [key,i]:index){
            double raw=updates[i].exchange(NAN);
            if (!std::isfinite(raw)) continue;
            NSMutableDictionary *control=controls[@(key)];
            double value=std::clamp(displayValue(key,raw), [control[@"min"] doubleValue], [control[@"max"] doubleValue]);
            if ([control[@"integer"] boolValue]) value=std::round(value);
            if (!std::isfinite(value) || value==[control[@"value"] doubleValue]) continue;
            [pairs addObject:@[@(key),@(value)]];
            control[@"value"]=@(value);
        }
        return pairs;
    }

    void parameter(U key, NSString *title, NSString *suffix, double min, double max, double initial,
                   double current, bool stepped, NSArray *choices = nil) {
        if (parameters.count >= MaxParameters || controls[@(key)] || !std::isfinite(min) || !std::isfinite(max) ||
            min >= max || !std::isfinite(initial) || !std::isfinite(current)) return;
        NSMutableDictionary *row = [@{@"id": @(key), @"name": title.length ? title : [NSString stringWithFormat:@"Parameter %u", key],
            @"unit": suffix, @"min": @(min), @"max": @(max), @"initial": @(std::clamp(initial,min,max)),
            @"value": @(std::clamp(current,min,max)), @"integer": @(stepped), @"log": @NO} mutableCopy];
        if (choices.count) row[@"choices"] = choices;
        controls[@(key)] = row;
        [parameters addObject:row];
    }

    bool push(Message msg) {
        const U next = head.load(std::memory_order_relaxed);
        if (next - tail.load(std::memory_order_acquire) >= MaxMessages) return false;
        // Stream/render commands share a single thread. Asynchronous monitor
        // events instead target the next available processing block.
        if (!live) msg.offset=messageOffset;
        queue[next % MaxMessages] = msg;
        head.store(next + 1, std::memory_order_release);
        return true;
    }

    template<typename F> void drain(F accept) {
        U i = tail.load(std::memory_order_relaxed);
        const U stop = head.load(std::memory_order_acquire);
        for (; i != stop; i++) accept(queue[i % MaxMessages]);
        tail.store(stop, std::memory_order_release);
    }
private:
    static_assert(std::atomic<double>::is_always_lock_free);
    std::atomic<bool> dirty{false};
    std::atomic<double> updates[MaxParameters];
    std::unordered_map<U,U> index;
    std::atomic<U> head{0}, tail{0};
    Message queue[MaxMessages]{};
};
#include "daw_au_clap.hpp"
#include "daw_au_vst3.hpp"

// Bridge arbitrary host slices to a constant-sized plugin callback. Preserve
// one full block of output, including the tail of every selected return.
// All buffers are allocated once, outside the audio thread.
struct FixedBlocks {
    U used=0, count=0, buses[9]{}, start=0;
    double tempo=120, shift=0;
    DawMeter meter{};
    float input[4][Block]{}, previous[9][2][Block]{}, result[9][2][Block]{};

    bool configure(U mask) {
        for (U i=0;i<32;i++) if (mask&(1u<<i)) {
            if (count==9) return false;
            buses[count++]=i;
        }
        return count>0 && !buses[0];
    }
    bool read(U bus,U n,float *left,float *right) const {
        for (U i=0;i<count;i++) if (buses[i]==bus) {
            std::copy_n(result[i][0],n,left);
            std::copy_n(result[i][1],n,right);
            return true;
        }
        return false;
    }
    bool process(Adapter &unit,U position,U frames,const float *a,const float *b,
                 const float *auxL,const float *auxR,float *left,float *right) {
        U offset=0;
        const double currentTempo=unit.tempo, currentShift=unit.shift;
        const DawMeter currentMeter=unit.meter;
        while (offset<frames) {
            if (!used) {
                start=position+offset;
                tempo=currentTempo;
                shift=currentShift;
                meter=currentMeter;
            }
            const U n=std::min(unit.fixedBlock-used, frames-offset);
            std::copy_n(a+offset,n,input[0]+used);
            std::copy_n(b+offset,n,input[1]+used);
            if (auxL && auxR) {
                std::copy_n(auxL+offset,n,input[2]+used);
                std::copy_n(auxR+offset,n,input[3]+used);
            }
            for (U i=0;i<count;i++) for (U c=0;c<2;c++)
                std::copy_n(previous[i][c]+used,n,result[i][c]+offset);
            used+=n;
            offset+=n;
            if (used<unit.fixedBlock) continue;
            unit.auxL=input[2];
            unit.auxR=input[3];
            unit.tempo=tempo;
            unit.shift=shift;
            unit.meter=meter;
            if (!unit.process(start,used,input[0],input[1],previous[0][0],previous[0][1])) return false;
            unit.tempo=currentTempo;
            unit.shift=currentShift;
            unit.meter=currentMeter;
            for (U i=1;i<count;i++)
                if (!unit.readBus(buses[i],used,previous[i][0],previous[i][1])) return false;
            used=0;
        }
        if (!unit.live) unit.messageOffset=used;
        return read(0,frames,left,right);
    }
};
}

struct DawPlugin {
    CFBundleRef bundle = nullptr;
    std::unique_ptr<Adapter> unit;
    std::unique_ptr<FixedBlocks> fixed;
    float in[2][Block]{};
    ~DawPlugin() {
        unit.reset();
        if (bundle) CFRelease(bundle);
    }
};

NSArray *orion_plugin_catalog() {
    NSMutableArray *rows = [NSMutableArray array];
    discover(rows, nil);
    return rows;
}

// A bundle may reorder its factory classes on update. Require the actual
// stable class UID as well as the current catalog identity before restore.
NSString *orion_encode_state(NSString *key, NSData *data) {
    if (!key.length || !data.length || data.length>OrionStateBytes) return nil;
    return [NSString stringWithFormat:@"%@:%@",key,[data base64EncodedStringWithOptions:0]];
}
NSData *orion_decode_state(NSString *key,NSString *text) {
    if (!key.length || ![text isKindOfClass:NSString.class] ||
        text.length>key.length+1+4*((OrionStateBytes+2)/3) ||
        ![text hasPrefix:[key stringByAppendingString:@":"]]) return nil;
    NSData *data=[[NSData alloc] initWithBase64EncodedString:[text substringFromIndex:key.length+1] options:0];
    return data.length>0 && data.length<=OrionStateBytes ? data : nil;
}
NSString *orion_plugin_state(DawPlugin *plugin) {
    try {
        auto &unit=*plugin->unit;
        return orion_encode_state(unit.classKey,unit.snapshot());
    } catch (...) {return nil;}
}

NSString *orion_plugin_update(DawPlugin *plugin, NSDictionary *request) {
    NSArray *values = request[@"params"] ?: @[];
    if (![values isKindOfClass:NSArray.class] || values.count > MaxParameters) return @"Invalid plugin parameter list.";
    auto &unit = *plugin->unit;
    try {
        unit.tick();
        for (NSArray *pair in values) {
            if (![pair isKindOfClass:NSArray.class] || pair.count != 2 || !integer(pair[0]) ||
                ![pair[1] isKindOfClass:NSNumber.class]) return @"Invalid plugin control.";
            NSDictionary *control = unit.controls[pair[0]];
            double v = [pair[1] doubleValue];
            if (!control || !std::isfinite(v) || v < [control[@"min"] doubleValue] || v > [control[@"max"] doubleValue])
                return @"Plugin controls changed. Reopen the plugin.";
            if (!unit.set([pair[0] unsignedIntValue], v)) return @"The plugin could not apply a parameter change.";
            unit.controls[pair[0]][@"value"]=@(v);
        }
    } catch (...) { return @"The plugin rejected a control change."; }
    return nil;
}

DawPlugin *orion_plugin_open(NSDictionary *request, BOOL live, double tempo, NSString **error) {
    *error = @"Choose an installed plugin.";
    NSString *key = request[@"id"];
    if (![key isKindOfClass:NSString.class] || key.length != 67) return nullptr;
    NSNumber *index = request[@"classIndex"] ?: @0, *preset = request[@"preset"];
    if (!integer(index,255) || (preset && !integer(preset, 65535))) return nullptr;
    NSNumber *fixed=request[@"fixedBlock"];
    if (fixed && (!integer(fixed,512) || (fixed.intValue!=128 && fixed.intValue!=256 && fixed.intValue!=512)
                  || [request[@"op"] isEqual:@"midi"])) {
        *error=@"Choose a supported processing buffer.";
        return nullptr;
    }
    NSURL *url = discover(nil, key);
    if (!url) return nullptr;
    auto plugin = std::make_unique<DawPlugin>();
    plugin->bundle = CFBundleCreate(NULL, (__bridge CFURLRef)url);
    *error = @"The plugin could not be opened. Check its installation and Mac architecture.";
    if (!plugin->bundle || !CFBundleLoadExecutableAndReturnError(plugin->bundle, NULL)) return nullptr;
    try {
        if ([key hasPrefix:@"cp:"]) plugin->unit = std::make_unique<ClapAdapter>();
        else plugin->unit = std::make_unique<VstAdapter>();
        auto &unit = *plugin->unit;
        unit.live = live;
        unit.realtime = live || ([request[@"op"] isEqual:@"stream"] && [request[@"realtime"] boolValue]);
        unit.tempo = tempo;
        unit.requestedState = request[@"state"];
        if ([request[@"op"] isEqual:@"stream"]) {
            unit.inputBus=[request[@"inputBus"] unsignedIntValue];
            for (NSNumber *bus in request[@"outputBuses"]) {
                if (!integer(bus,31)) { *error=@"Unknown plugin output.";return nullptr; }
                unit.outputMask|=1u<<bus.unsignedIntValue;
            }
        }
        if (unit.requestedState) preset=nil;
        if (fixed) {
            unit.fixedBlock=fixed.unsignedIntValue;
            plugin->fixed=std::make_unique<FixedBlocks>();
            if (!plugin->fixed->configure(unit.outputMask)) { *error=@"Too many plugin outputs.";return nullptr; }
        }
        if (request[@"rate"]) unit.rate = [request[@"rate"] doubleValue];
        const bool play=![request[@"op"] isEqual:@"inspect"] || [request[@"exportPreset"] boolValue];
        NSString *message = unit.open(plugin->bundle, url, index.unsignedIntValue, preset, play);
        if (!message && unit.midiOnly && ![request[@"op"] isEqual:@"inspect"] &&
            ![request[@"op"] isEqual:@"midi"] && ![request[@"op"] isEqual:@"monitor"])
            message=@"This MIDI processor can burn notes into a new pattern.";
        if (!message && live) unit.prepare();
        if (!message) message = orion_plugin_update(plugin.get(), request);
        if (message) { *error = message; return nullptr; }
        return plugin.release();
    } catch (...) { *error = @"The plugin failed during initialization."; return nullptr; }
}

void orion_plugin_close(DawPlugin *plugin) { delete plugin; }
void orion_plugin_take(DawPlugin *plugin,DawMidiTake *take) {plugin->unit->take=take;}
void orion_plugin_clock(DawPlugin *plugin,double tempo,double shift,DawMeter meter) {
    plugin->unit->tempo=tempo;
    plugin->unit->shift=shift;
    plugin->unit->meter=meter;
}
BOOL orion_plugin_attach(DawPlugin *plugin, NSView *parent) {
    try { return plugin->unit->attach(parent); } catch (...) { return NO; }
}
void orion_plugin_detach(DawPlugin *plugin) {
    try { plugin->unit->detach(); } catch (...) {}
}
BOOL orion_plugin_wants_close(DawPlugin *plugin) {
    try { return plugin->unit->wantsClose(); } catch (...) { return YES; }
}
NSArray *orion_plugin_edits(DawPlugin *plugin) {
    try { return plugin->unit->edits(); } catch (...) { return nil; }
}
BOOL orion_plugin_instrument(DawPlugin *plugin) { return plugin->unit->instrument; }
UInt32 orion_plugin_latency(DawPlugin *plugin) {
    const auto &unit=*plugin->unit;
    return std::min(UINT32_MAX-unit.fixedBlock,unit.latency)+unit.fixedBlock;
}
NSDictionary *orion_plugin_details(DawPlugin *plugin) {
    const auto &unit = *plugin->unit;
    return @{@"kind": unit.instrument ? @"instrument" : @"effect", @"name": unit.name,
             @"latency":@(unit.latency),@"precision":@(unit.wide?64:32),
             @"vstId":unit.vstId?:@"",@"classKey":unit.classKey?:@"",
             @"midiInput":@(unit.midiInput),@"midiOutput":@(unit.midiOutput),@"midiOnly":@(unit.midiOnly),
             @"inputs":unit.inputs,@"outputs":unit.outputs,
             @"parameters": unit.parameters, @"classes": unit.classes, @"presets": unit.presets};
}
BOOL orion_plugin_midi(DawPlugin *plugin, UInt32 status, UInt32 key, UInt32 level) {
    return plugin->unit->push({0, 0, uint8_t(status), uint8_t(key), uint8_t(level)});
}
BOOL orion_plugin_process(DawPlugin *plugin, UInt32 position, UInt32 count, const int16_t *pcm,
                          UInt32 length, float *left, float *right) {
    if (!count || count > Block || !left || !right) return NO;
    for (U i = 0; i < count; i++) {
        const int16_t *p = pcm && position+i < length ? pcm+(position+i)*2 : nullptr;
        plugin->in[0][i] = p ? p[0] / 32768.f : 0;
        plugin->in[1][i] = p ? p[1] / 32768.f : 0;
    }
    try {
        if (plugin->fixed) return plugin->fixed->process(*plugin->unit,position,count,
            plugin->in[0],plugin->in[1],nullptr,nullptr,left,right);
        return plugin->unit->process(position,count,plugin->in[0],plugin->in[1],left,right);
    }
    catch (...) { return NO; }
}
BOOL orion_plugin_effect(DawPlugin *plugin, UInt32 position, UInt32 count, const float *a,
                         const float *b, const float *auxA, const float *auxB, float *left, float *right) {
    if (!count || count>Block || !a || !b || !left || !right) return NO;
    if (plugin->unit->inputBus && (!auxA || !auxB)) return NO;
    try {
        if (plugin->fixed) return plugin->fixed->process(*plugin->unit,position,count,a,b,auxA,auxB,left,right);
        plugin->unit->auxL=auxA;
        plugin->unit->auxR=auxB;
        return plugin->unit->process(position,count,a,b,left,right);
    }
    catch (...) { return NO; }
}
BOOL orion_plugin_bus(DawPlugin *plugin, UInt32 bus, UInt32 count, float *left, float *right) {
    if (!count || count>Block || !left || !right || bus>=32 || !(plugin->unit->outputMask&(1u<<bus))) return NO;
    if (plugin->fixed) return plugin->fixed->read(bus,count,left,right);
    return plugin->unit->readBus(bus,count,left,right);
}
