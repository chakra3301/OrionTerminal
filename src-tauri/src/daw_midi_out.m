#import <AppKit/AppKit.h>
#import <CoreMIDI/CoreMIDI.h>
#import <mach/mach_time.h>
#import <math.h>

// Destination grants are short lived. Never open a device by its display
// name or by a remembered enumeration index. Require the pair returned by
// the current session's picker, and check it again on every dispatch.
typedef struct {
    double when;
    uint32_t word;
} OrionMidiMessage;

typedef void (*OrionMidiFound)(void *, uint32_t, int32_t, const char *);

@interface OrionMidiDestination : NSObject {
@public
    MIDIEndpointRef endpoint;
    MIDIUniqueID unique;
    MIDIPortRef port;
    uint32_t generation;
    BOOL clockOnly;
    BOOL clockStarted;
    uint16_t touched;
    uint16_t bent;
    BOOL sounding[16][128];
    MIDITimeStamp lastStamp;
    dispatch_source_t timer;
    OrionMidiMessage pending[2048];
    unsigned waiting;
}
@end

@implementation OrionMidiDestination
@end

static MIDIClientRef sender;
static NSMutableDictionary<NSNumber *, OrionMidiDestination *> *grants;
static mach_timebase_info_data_t ratio;

static double hostTime(void) {
    return (double)mach_absolute_time() * (double)ratio.numer / ((double)ratio.denom * 1000000.);
}

static BOOL available(MIDIEndpointRef endpoint, MIDIUniqueID *unique) {
    SInt32 offline = 0;
    if (!endpoint || MIDIObjectGetIntegerProperty(endpoint, kMIDIPropertyUniqueID, unique) != noErr) return NO;
    MIDIObjectGetIntegerProperty(endpoint, kMIDIPropertyOffline, &offline);
    return offline == 0;
}

static BOOL matches(OrionMidiDestination *grant) {
    MIDIUniqueID uid = 0;
    return available(grant->endpoint, &uid) && uid == grant->unique;
}

static uint32_t voice(uint32_t channel, uint32_t event, uint32_t first, uint32_t second) {
    return 0x20000000u | ((event | channel) << 16) | (first << 8) | second;
}

#ifdef ORION_MIDI_LOOPBACK_TEST
// Tests cannot dispatch to any endpoint other than their private loopback.
static MIDIEndpointRef testDestination;
#endif

static OSStatus transmit(OrionMidiDestination *grant, const MIDIEventList *list) {
#ifdef ORION_MIDI_LOOPBACK_TEST
    if (!testDestination || grant->endpoint != testDestination) abort();
#endif
    return MIDISendEventList(grant->port, grant->endpoint, list);
}

static void silence(OrionMidiDestination *grant) {
    grant->waiting = 0;
    dispatch_source_set_timer(grant->timer, DISPATCH_TIME_FOREVER, DISPATCH_TIME_FOREVER, 0);
    if ((!grant->touched && !grant->clockStarted) || !matches(grant)) return;
    MIDITimeStamp stamp = MAX(mach_absolute_time(), grant->lastStamp+1);
    if (grant->clockOnly) {
        // Stop only a clock we started, without sending voice controller data.
        uint32_t stop = 0x10fc0000;
        uint64_t storage[16];
        MIDIEventList *list = (MIDIEventList *)storage;
        MIDIEventPacket *packet = MIDIEventListInit(list, kMIDIProtocol_1_0);
        if (MIDIEventListAdd(list, sizeof(storage), packet, stamp, 1, &stop)) transmit(grant, list);
        grant->clockStarted = NO;
        return;
    }
    for (unsigned ch = 0; ch < 16; ch++) {
        if (!(grant->touched & (1u << ch))) continue;
        // Some older instruments ignore all-notes-off. Include individual
        // note-offs and release the pedal even when no key remains down.
        uint32_t words[132];
        unsigned n = 0;
        words[n++] = voice(ch, 0xb0, 64, 0);
        for (unsigned k = 0; k < 128; k++) {
            if (grant->sounding[ch][k]) words[n++] = voice(ch, 0x80, k, 0);
        }
        words[n++] = voice(ch, 0xb0, 123, 0);
        words[n++] = voice(ch, 0xb0, 120, 0);
        if (grant->bent & (1u << ch)) words[n++] = voice(ch, 0xe0, 0, 64);
        uint64_t storage[128];
        MIDIEventList *list = (MIDIEventList *)storage;
        MIDIEventPacket *packet = MIDIEventListInit(list, kMIDIProtocol_1_0);
        if (MIDIEventListAdd(list, sizeof(storage), packet, stamp, n, words)) transmit(grant, list);
    }
    grant->touched = grant->bent = 0;
    memset(grant->sounding, 0, sizeof(grant->sounding));
}

static void releaseGrant(NSNumber *session) {
    OrionMidiDestination *grant = grants[session];
    if (!grant) return;
    silence(grant);
    dispatch_source_cancel(grant->timer);
    if (grant->port) MIDIPortDispose(grant->port);
    [grants removeObjectForKey:session];
}

static void closeAll(void) {
    @synchronized ([OrionMidiDestination class]) {
        for (NSNumber *session in grants.allKeys) releaseGrant(session);
    }
}

static BOOL prepareClient(void) {
    if (sender) return YES;
    mach_timebase_info(&ratio);
    if (MIDIClientCreateWithBlock(CFSTR("Orion MIDI Out"), &sender, ^(const MIDINotification *note) {
        if (note->messageID != kMIDIMsgObjectRemoved && note->messageID != kMIDIMsgSetupChanged &&
            note->messageID != kMIDIMsgPropertyChanged) return;
        dispatch_async(dispatch_get_main_queue(), ^{
            @synchronized ([OrionMidiDestination class]) {
                for (NSNumber *session in grants.allKeys)
                    if (!matches(grants[session])) releaseGrant(session);
            }
        });
    }) != noErr) return NO;
    grants = [NSMutableDictionary dictionary];
    for (NSString *name in @[NSApplicationDidResignActiveNotification, NSApplicationWillTerminateNotification]) {
        [[NSNotificationCenter defaultCenter] addObserverForName:name object:nil queue:nil usingBlock:^(__unused NSNotification *n) {
            closeAll();
        }];
    }
    return YES;
}

static int listPorts(void *ctx, OrionMidiFound found, BOOL input) {
    @synchronized ([OrionMidiDestination class]) {
        if (!prepareClient()) return -1;
        ItemCount n = MIN(input ? MIDIGetNumberOfSources() : MIDIGetNumberOfDestinations(), 512);
        for (ItemCount i = 0; i < n; ++i) {
            MIDIEndpointRef endpoint = input ? MIDIGetSource(i) : MIDIGetDestination(i);
            MIDIUniqueID uid = 0;
            if (!available(endpoint, &uid)) continue;
            CFStringRef value = NULL;
            MIDIObjectGetStringProperty(endpoint, kMIDIPropertyDisplayName, &value);
            if (!value) MIDIObjectGetStringProperty(endpoint, kMIDIPropertyName, &value);
            NSString *name = CFBridgingRelease(value);
            found(ctx, endpoint, uid, name.UTF8String ?: (input ? "MIDI input" : "MIDI output"));
        }
        return 0;
    }
}

int orion_midi_out_list(void *ctx, OrionMidiFound found) {
    return listPorts(ctx, found, NO);
}

int orion_midi_clock_list(void *ctx, OrionMidiFound found) {
    return listPorts(ctx, found, YES);
}

// MIDIFlushOutput sends a system reset to virtual destinations, including
// unrelated channels. Own the cancellable lookahead locally instead. Only
// hand the final 2 ms to CoreMIDI for timestamped delivery.
static BOOL dispatchReady(OrionMidiDestination *grant);

static double openDestination(uint32_t session, uint32_t endpoint, int32_t unique, BOOL clockOnly) {
    @synchronized ([OrionMidiDestination class]) {
        if (!session || !endpoint || !prepareClient() || grants[@(session)] || grants.count >= 16) return -1;
#ifdef ORION_MIDI_LOOPBACK_TEST
        if (!testDestination || endpoint != testDestination) return -1;
#endif
        for (OrionMidiDestination *other in grants.allValues) {
            if (other->endpoint == endpoint) return -2;
        }
        BOOL found = NO;
        ItemCount count = MIN(MIDIGetNumberOfDestinations(), 512);
        for (ItemCount i = 0; i < count; ++i) {
            if (MIDIGetDestination(i) == endpoint) { found = YES; break; }
        }
        OrionMidiDestination *grant = [OrionMidiDestination new];
        grant->clockOnly = clockOnly;
        grant->endpoint = endpoint;
        grant->unique = unique;
        if (!found || !matches(grant)) return -1;
        if (MIDIOutputPortCreate(sender, CFSTR("Orion output"), &grant->port) != noErr) return -1;
        grant->timer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, DISPATCH_TIMER_STRICT,
            dispatch_get_global_queue(QOS_CLASS_USER_INTERACTIVE, 0));
        dispatch_source_set_event_handler(grant->timer, ^{
            @synchronized ([OrionMidiDestination class]) {
                OrionMidiDestination *current = grants[@(session)];
                if (current && (!matches(current) || !dispatchReady(current))) releaseGrant(@(session));
            }
        });
        dispatch_resume(grant->timer);
        grants[@(session)] = grant;
        return hostTime();
    }
}

double orion_midi_out_open(uint32_t session, uint32_t endpoint, int32_t unique) {
    return openDestination(session, endpoint, unique, NO);
}

double orion_midi_clock_open(uint32_t session, uint32_t endpoint, int32_t unique) {
    return openDestination(session, endpoint, unique, YES);
}

static BOOL clockMessage(uint32_t word) {
    // UMP system group 0 only. Position is a 14-bit value in two 7-bit fields.
    return word == 0x10f80000 || word == 0x10fa0000 || word == 0x10fb0000 ||
        word == 0x10fc0000 || (word & 0xffff8080) == 0x10f20000;
}

double orion_midi_out_send(uint32_t session, uint32_t generation, const OrionMidiMessage *events, uint32_t count) {
    @synchronized ([OrionMidiDestination class]) {
        OrionMidiDestination *grant = grants[@(session)];
        if (!grant || !matches(grant) || count > 1024) return -1;
        double now = hostTime();
        if (generation < grant->generation) return now;
        if (generation != grant->generation) return -2;
        for (unsigned i = 0; i < count; i++) {
            uint32_t word = events[i].word;
            uint32_t kind = (word >> 20) & 15;
            double when = events[i].when;
            if (!isfinite(when) || when < 0 || when > now + 500 ||
                (i && when < events[i-1].when)) return -3;
            if (grant->clockOnly) {
                if (!clockMessage(word)) return -3;
            } else if ((word & 0xff008080u) != 0x20000000u || kind < 8 || kind >= 15 ||
                       (kind == 11 && ((word >> 8) & 127) >= 120)) return -3;
        }
        if (grant->waiting + count > 2048) { releaseGrant(@(session)); return -4; }
        for (unsigned i = 0; i < count; ++i) {
            unsigned j = grant->waiting++;
            while (j && grant->pending[j-1].when > events[i].when) {
                grant->pending[j] = grant->pending[j-1];
                --j;
            }
            grant->pending[j] = events[i];
        }
        if (count && !dispatchReady(grant)) { releaseGrant(@(session)); return -1; }
        return now;
    }
}

static BOOL dispatchReady(OrionMidiDestination *grant) {
    double now = hostTime();
    unsigned count = 0;
    while (count < grant->waiting && grant->pending[count].when <= now+2.) ++count;
    if (count) {
        OrionMidiMessage *events = grant->pending;
        uint64_t storage[8192];
        MIDIEventList *list = (MIDIEventList *)storage;
        MIDIEventPacket *packet = MIDIEventListInit(list, kMIDIProtocol_1_0);
        for (unsigned i = 0; i < count; i++) {
            uint32_t word = events[i].word;
            MIDITimeStamp stamp = (MIDITimeStamp)((events[i].when > 0 ? events[i].when : now) * 1000000. *
                (double)ratio.denom / (double)ratio.numer);
            grant->lastStamp = MAX(stamp, grant->lastStamp);
            packet = MIDIEventListAdd(list, sizeof(storage), packet, stamp, 1, &word);
            if (!packet) return NO;
            uint32_t kind = (word >> 20) & 15, ch = (word >> 16) & 15, key = (word >> 8) & 127;
            if (grant->clockOnly) {
                if (word == 0x10fa0000 || word == 0x10fb0000) grant->clockStarted = YES;
                if (word == 0x10fc0000) grant->clockStarted = NO;
                continue;
            }
            grant->touched |= 1u << ch;
            if (kind == 8 || kind == 9) grant->sounding[ch][key] = kind == 9 && (word & 127);
            if (kind == 14) grant->bent |= 1u << ch;
        }
        if (transmit(grant, list) != noErr) return NO;
        grant->waiting -= count;
        memmove(events, events+count, sizeof(OrionMidiMessage)*grant->waiting);
    }
    if (grant->waiting) {
        int64_t wait = (int64_t)(MAX(0.,grant->pending[0].when-hostTime()-2.) * 1000000.);
        dispatch_source_set_timer(grant->timer, dispatch_time(DISPATCH_TIME_NOW, wait), DISPATCH_TIME_FOREVER, 20000);
    }
    return YES;
}

void orion_midi_out_panic(uint32_t session, uint32_t generation) {
    @synchronized ([OrionMidiDestination class]) {
        OrionMidiDestination *grant = grants[@(session)];
        if (grant && generation > grant->generation) {
            grant->generation = generation;
            silence(grant);
        }
    }
}

void orion_midi_out_close(uint32_t session) {
    @synchronized ([OrionMidiDestination class]) { releaseGrant(@(session)); }
}
