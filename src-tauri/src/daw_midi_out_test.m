// Standalone macOS integration test. The compile-time test guard in the
// transport rejects every endpoint except this test's own virtual port.
#define ORION_MIDI_LOOPBACK_TEST 1
#import "daw_midi_out.m"
#import "daw_midi.m"
#import <assert.h>
#import <stdatomic.h>

static uint32_t received[40];
static double stamp[40];
static atomic_int total;
static int32_t uid;
static BOOL found;
static void inspect(void *context, uint32_t ref, int32_t unique, const char *name) {
    (void)context;
    if (ref != testDestination) return;
    found = YES;
    assert(name && *name);
    uid = unique;
}

static void waitFor(unsigned n) {
    NSDate *end = [NSDate dateWithTimeIntervalSinceNow:2];
    while ((unsigned)atomic_load(&total) < n && end.timeIntervalSinceNow > 0) {
        [[NSRunLoop mainRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:.005]];
    }
    assert((unsigned)atomic_load(&total) >= n);
}

static unsigned pulses;
static void captureClock(uint32_t session, uint32_t word, double timestamp, double now) {
    assert(session == 17 && timestamp > 0 && now >= timestamp);
    assert(word == (pulses == 0 ? 0xf20004 : 0xf80000));
    pulses++;
}

static void testSyncPackets(void) {
    // Construct packets in memory. No input ports are opened.
    mach_timebase_info(&syncRatio);
    syncSession = 17;
    uint64_t storage[128];
    MIDIEventList *list = (MIDIEventList *)storage;
    MIDIEventPacket *packet = MIDIEventListInit(list, kMIDIProtocol_1_0);
    uint32_t words[] = {0x20903c46,0x30100000,0x10f80000,0x10f20004,0x10fe0000,
        0x10f88000,0x10f28000,0x10ff0000,0x10f80000};
    assert(MIDIEventListAdd(list,sizeof(storage),packet,mach_absolute_time(),9,words));
    syncPackets(17,list,captureClock);
    [[NSRunLoop mainRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:.04]];
    assert(pulses == 2);
    syncSession = 0;
}

int main(void) {
    @autoreleasepool {
        testSyncPackets();
        MIDIClientRef client = 0;
        assert(MIDIClientCreateWithBlock(CFSTR("Orion test receiver"), &client, nil) == noErr);
        OSStatus result = MIDIDestinationCreateWithProtocol(client, CFSTR("Orion private loopback"),
            kMIDIProtocol_1_0, &testDestination, ^(const MIDIEventList *list, void *source) {
                (void)source;
                const MIDIEventPacket *p = list->packet;
                for (uint32_t i = 0; i < list->numPackets; ++i) {
                    for (uint32_t j = 0; j < p->wordCount; ++j) {
                        int index = atomic_load(&total);
                        assert(index < 40);
                        received[index] = p->words[j];
                        stamp[index] = (double)p->timeStamp * ratio.numer / ratio.denom / 1000000.;
                        atomic_store(&total, index+1);
                    }
                    p = MIDIEventPacketNext(p);
                }
            });
        assert(result == noErr && testDestination);
        assert(orion_midi_out_list(NULL, inspect) == 0 && found);
        assert(orion_midi_out_open(1,testDestination,uid+1) < 0);
        double t = orion_midi_out_open(1,testDestination,uid);
        assert(t > 0);
        assert(orion_midi_out_open(2,testDestination,uid) == -2);
        OrionMidiMessage events[] = {{t+20,0x20b30002},{t+20,0x20b32007},{t+20,0x20c32800},
            {t+21,0x20b30122},{t+22,0x20e30244},{t+24,0x20933c7f},{t+75,0x20833c00}};
        assert(orion_midi_out_send(1,0,events,7) > 0);
        waitFor(7);
        for (int i = 0; i < 7; ++i) assert(received[i] == events[i].word);
        assert(fabs((stamp[6]-stamp[5])-51.) < .05);
        OrionMidiMessage invalid = {t,0x20f81200};
        assert(orion_midi_out_send(1,0,&invalid,1) < 0);
        invalid.word = 0x20937fff;
        assert(orion_midi_out_send(1,0,&invalid,1) < 0);
        invalid.word = 0x20b37f01;
        assert(orion_midi_out_send(1,0,&invalid,1) < 0);
        invalid.word = 0x20933c7f;
        invalid.when = hostTime()+1100;
        assert(orion_midi_out_send(1,0,&invalid,1) < 0);
        assert(orion_midi_out_send(1,0,events+5,1) > 0);
        waitFor(8);
        orion_midi_out_panic(1,1);
        waitFor(13);
        assert(received[8] == 0x20b34000 && received[9] == 0x20833c00);
        assert(received[10] == 0x20b37b00 && received[11] == 0x20b37800 && received[12] == 0x20e30040);
        assert(orion_midi_out_send(1,0,events+5,1) > 0);
        assert(orion_midi_out_send(1,1,events+5,1) > 0);
        waitFor(14);
        [[NSNotificationCenter defaultCenter] postNotificationName:NSApplicationDidResignActiveNotification object:nil];
        waitFor(18);
        assert(received[14] == 0x20b34000 && received[15] == 0x20833c00);
        assert(orion_midi_out_send(1,1,events+5,1) < 0);
        orion_midi_out_close(1);
        // An immediate stop must cancel the local lookahead, without
        // injecting a system reset into neighbouring MIDI channels.
        double next = orion_midi_out_open(4,testDestination,uid);
        assert(next > 0);
        OrionMidiMessage later = {next+50,0x20933c7f};
        assert(orion_midi_out_send(4,0,&later,1) > 0);
        orion_midi_out_panic(4,1);
        [[NSRunLoop mainRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:.09]];
        assert(atomic_load(&total) == 18);
        OrionMidiMessage start = {hostTime(),0x10fa0000};
        assert(orion_midi_out_send(4,1,&start,1) < 0);
        orion_midi_out_close(4);
        double at = orion_midi_clock_open(5, testDestination, uid);
        assert(at > 0);
        assert(orion_midi_out_send(5,0,events,1) < 0);
        OrionMidiMessage forbidden[] = {{at,0x10ff0000},{at,0x10f00000},
            {at,0x10f28000},{at,0x10f80080},{at,0x11fa0000}};
        for (int i=0;i<5;i++) assert(orion_midi_out_send(5,0,forbidden+i,1) < 0);
        OrionMidiMessage timing[] = {{at,0x10f2070a},{at,0x10fb0000},{at+12,0x10f80000},{at+24,0x10f80000},{at+180,0x10f80000}};
        assert(orion_midi_out_send(5,0,timing,5) > 0);
        waitFor(22);
        for (int i=0;i<4;i++)assert(received[i+18] == timing[i].word);
        assert(fabs(stamp[21]-stamp[20]-12) < .05);
        orion_midi_out_panic(5,1);
        waitFor(23);
        assert(received[22] == 0x10fc0000);
        orion_midi_out_close(5);
        [[NSRunLoop mainRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:.19]];
        assert(atomic_load(&total)==23);
        MIDIEndpointDispose(testDestination);
        MIDIClientDispose(client);
        printf("Private CoreMIDI loopback passed, %d events, %.3f ms between notes\n",atomic_load(&total),stamp[6]-stamp[5]);
    }
    return 0;
}
