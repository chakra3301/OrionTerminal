#import <CoreMIDI/CoreMIDI.h>
#import <Foundation/Foundation.h>

// CoreMIDI owns the receive thread. Copy plain words before returning and keep
// all changes to the port, connection list and delivery session on the main queue.
typedef void (*OrionMidiSend)(uint32_t session, uint32_t source, uint32_t word);
static MIDIClientRef client;
static MIDIPortRef port;
static NSMutableSet<NSNumber *> *connected;
static uint32_t current;
static OrionMidiSend deliver;

static void refreshSources(void) {
    if (!port) return;
    NSMutableSet<NSNumber *> *live = [NSMutableSet set];
    ItemCount count = MIDIGetNumberOfSources();
    for (ItemCount i = 0; i < count; ++i) {
        MIDIEndpointRef ref = MIDIGetSource(i);
        SInt32 offline = 0;
        if (!ref) continue;
        MIDIObjectGetIntegerProperty(ref, kMIDIPropertyOffline, &offline);
        if (offline) continue;
        if ([connected containsObject:@(ref)] ||
            MIDIPortConnectSource(port, ref, (void *)(uintptr_t)ref) == noErr) {
            [live addObject:@(ref)];
        }
    }
    for (NSNumber *item in connected) {
        if (![live containsObject:item]) MIDIPortDisconnectSource(port, item.unsignedIntValue);
    }
    BOOL changed = ![connected isEqualToSet:live];
    connected = live;
    if (changed && deliver) deliver(current, 0, (uint32_t)connected.count);
}

static void receiveMidi(uint32_t session, uint32_t source, const MIDIEventList *list) {
    // MIDI 1.0 UMP packets. A two-word SysEx payload can begin with bytes that
    // look like a note. Always skip the whole message before inspecting the next.
    static const uint8_t words[] = {1,1,1,2,2,4,1,1,2,2,2,3,3,4,4,4};
    const MIDIEventPacket *packet = list->packet;
    for (UInt32 i = 0; i < list->numPackets; ++i) {
        for (UInt32 j = 0; j < packet->wordCount;) {
            UInt32 word = packet->words[j];
            UInt32 kind = word >> 28;
            j += words[kind];
            if (kind != kMIDIMessageTypeChannelVoice1) continue;
            UInt32 status = (word >> 20) & 15;
            if (status != 8 && status != 9 && status != 11 && status != 14) continue;
            dispatch_async(dispatch_get_main_queue(), ^{
                if (deliver && session == current) deliver(session, source, word);
            });
        }
        packet = MIDIEventPacketNext(packet);
    }
}

static void closePort(void) {
    deliver = NULL;
    current = 0;
    if (port) MIDIPortDispose(port);
    port = 0;
    connected = nil;
}

int orion_midi_open(uint32_t session, OrionMidiSend callback) {
    if (![NSThread isMainThread]) {
        __block int result;
        dispatch_sync(dispatch_get_main_queue(), ^{ result = orion_midi_open(session, callback); });
        return result;
    }
    closePort();
    // Reuse a single client as recommended by CoreMIDI. Disposing the last
    // client may stop the MIDI server, preventing subsequent reconnects.
    if (!client && MIDIClientCreateWithBlock(CFSTR("Orion DAW"), &client, ^(const MIDINotification *note) {
        if (note->messageID == kMIDIMsgObjectAdded || note->messageID == kMIDIMsgObjectRemoved ||
            note->messageID == kMIDIMsgSetupChanged || note->messageID == kMIDIMsgPropertyChanged) {
            dispatch_async(dispatch_get_main_queue(), ^{ refreshSources(); });
        }
    }) != noErr) return -1;
    OSStatus result = MIDIInputPortCreateWithProtocol(client, CFSTR("Orion DAW input"), kMIDIProtocol_1_0,
        &port, ^(const MIDIEventList *list, void *source) {
            receiveMidi(session, (uint32_t)(uintptr_t)source, list);
        });
    if (result != noErr) { closePort(); return -2; }
    current = session;
    connected = [NSMutableSet set];
    refreshSources();
    deliver = callback;
    return (int)connected.count;
}

void orion_midi_close(uint32_t session) {
    if (![NSThread isMainThread]) {
        dispatch_async(dispatch_get_main_queue(), ^{ orion_midi_close(session); });
        return;
    }
    if (session == current) closePort();
}


// A separate, single-source listener keeps synchronization independent of
// keyboard recording. Keep packet timestamps, including through UI stalls.
#import <mach/mach_time.h>
typedef void (*OrionSyncSend)(uint32_t, uint32_t, double, double);
static MIDIClientRef syncClient;
static MIDIPortRef syncPort;
static uint32_t syncSession;
static mach_timebase_info_data_t syncRatio;
static double syncMillis(uint64_t time) {
    return (double)time * syncRatio.numer / syncRatio.denom / 1000000.;
}
static void syncPackets(uint32_t session, const MIDIEventList *list, OrionSyncSend callback) {
    static const uint8_t size[] = {1,1,1,2,2,4,1,1,2,2,2,3,3,4,4,4};
    const MIDIEventPacket *packet = list->packet;
    for (UInt32 i = 0; i < list->numPackets; ++i) {
        const double stamp = syncMillis(packet->timeStamp ?: mach_absolute_time());
        for (UInt32 j = 0; j < packet->wordCount;) {
            const uint32_t word = packet->words[j];
            j += size[word >> 28];
            if ((word >> 28) != 1) continue;
            uint8_t status = word >> 16;
            if (status != 0xf8 && status != 0xfa && status != 0xfb && status != 0xfc && status != 0xf2) continue;
            if (status == 0xf2 ? word & 0x8080 : word & 0xffff) continue;
            dispatch_async(dispatch_get_main_queue(), ^{
                if (session == syncSession) callback(session, word & 0xffffff, stamp, syncMillis(mach_absolute_time()));
            });
        }
        packet = MIDIEventPacketNext(packet);
    }
}

static void closeSync(void) {
    syncSession = 0;
    if (syncPort) MIDIPortDispose(syncPort);
    syncPort = 0;
}

int orion_midi_clock_watch(uint32_t session, uint32_t endpoint, int32_t unique, OrionSyncSend callback) {
    if (![NSThread isMainThread]) {
        __block int result;
        dispatch_sync(dispatch_get_main_queue(), ^{
            result = orion_midi_clock_watch(session, endpoint, unique, callback);
        });
        return result;
    }
    if (!session) return -1;
    if (!endpoint) {
        if (syncSession == session) closeSync();
        return 0;
    }
    if (syncPort) return -2;
    if (!syncClient) {
        mach_timebase_info(&syncRatio);
        if (MIDIClientCreateWithBlock(CFSTR("Orion sync"), &syncClient, nil) != noErr) return -1;
        for (NSString *name in @[@"NSApplicationDidResignActiveNotification", @"NSApplicationWillTerminateNotification"]) {
            [[NSNotificationCenter defaultCenter] addObserverForName:name object:nil queue:[NSOperationQueue mainQueue]
                usingBlock:^(__unused NSNotification *n) { closeSync(); }];
        }
    }
    BOOL found = NO;
    ItemCount count = MIN(MIDIGetNumberOfSources(), 512);
    for (ItemCount i = 0; i < count; ++i) {
        if (MIDIGetSource(i) == endpoint) { found = YES; break; }
    }
    SInt32 offline = 0;
    MIDIUniqueID uid = 0;
    if (!found || MIDIObjectGetIntegerProperty(endpoint, kMIDIPropertyUniqueID, &uid) != noErr || uid != unique) return -1;
    MIDIObjectGetIntegerProperty(endpoint, kMIDIPropertyOffline, &offline);
    if (offline) return -1;
    if (MIDIInputPortCreateWithProtocol(syncClient, CFSTR("Orion clock in"), kMIDIProtocol_1_0, &syncPort,
        ^(const MIDIEventList *list, __unused void *source) { syncPackets(session, list, callback); }) != noErr) return -1;
    if (MIDIPortConnectSource(syncPort, endpoint, NULL) != noErr) { closeSync(); return -1; }
    syncSession = session;
    return 0;
}
