#pragma once
// Binary layouts for the CLAP 1.x entry point, factory, processing and
// control extensions. Keep these internal to the helper translation unit.
// Public ABI reference: https://github.com/free-audio/clap/tree/main/include/clap
namespace cp {
using S = int16_t;
using Time = int64_t;
struct Version { U major, minor, patch; };
struct Entry {
    Version version;
    bool (*init)(const char *);
    void (*exit)();
    const void *(*factory)(const char *);
};
struct Desc {
    Version version;
    const char *id, *name, *maker, *url, *manual, *support, *release, *description;
    const char *const *features;
};
struct Host {
    Version version;
    void *owner;
    const char *name, *maker, *url, *release;
    const void *(*extension)(const Host *, const char *);
    void (*restart)(const Host *), (*wake)(const Host *), (*callback)(const Host *);
};
struct Process;
struct Plugin {
    const Desc *info;
    void *instance;
    bool (*init)(const Plugin *);
    void (*destroy)(const Plugin *);
    bool (*activate)(const Plugin *, double, U, U);
    void (*deactivate)(const Plugin *);
    bool (*start)(const Plugin *);
    void (*stop)(const Plugin *), (*reset)(const Plugin *);
    I (*process)(const Plugin *, const Process *);
    const void *(*extension)(const Plugin *, const char *);
    void (*tick)(const Plugin *);
};
struct Factory {
    U (*count)(const Factory *);
    const Desc *(*describe)(const Factory *, U);
    const Plugin *(*create)(const Factory *, const Host *, const char *);
};
struct Header { U bytes, offset; uint16_t space, type; U flags; };
struct Note { Header header; I id; S port, channel, pitch; double velocity; };
struct Expression { Header header; I type, id; S port, channel, pitch; double value; };
struct Midi { Header header; uint16_t port; uint8_t data[3]; };
struct Param { Header header; U key; void *cookie; I id; S port, channel, pitch; double value; };
union Event { Header header; Note note; Midi midi; Param parameter; Expression expression; };
struct Input { void *data; U (*size)(const Input *); const Header *(*at)(const Input *, U); };
struct Output { void *data; bool (*push)(const Output *, const Header *); };
struct Transport {
    Header header;
    U flags;
    Time beats, seconds;
    double tempo, slope;
    Time loopStart, loopEnd, loopStartTime, loopEndTime, barStart;
    I bar;
    uint16_t numerator, denominator;
};
struct Buffer { float **single; double **wide; U channels, latency; uint64_t silent; };
struct Process {
    Time sample;
    U frames;
    const Transport *clock;
    const Buffer *inputs;
    Buffer *outputs;
    U inCount, outCount;
    const Input *events;
    const Output *generated;
};
struct Port { U id; char name[256]; U flags, channels; const char *type; U inPlace; };
struct Notes { U id, dialects, preferred; char name[256]; };
template <class T> struct Ports { U (*size)(const Plugin *, bool); bool (*get)(const Plugin *, U, bool, T *); };
struct ParamInfo {
    U key, flags;
    void *cookie;
    char title[256], group[1024];
    double min, max, initial;
};
struct Params {
    U (*size)(const Plugin *);
    bool (*info)(const Plugin *, U, ParamInfo *);
    bool (*value)(const Plugin *, U, double *);
    bool (*label)(const Plugin *, U, double, char *, U);
    bool (*parse)(const Plugin *, U, const char *, double *);
    void (*flush)(const Plugin *, const Input *, const Output *);
};
struct Render { bool (*realtime)(const Plugin *); bool (*mode)(const Plugin *, I); };
struct InStream { void *ctx; int64_t (*read)(const InStream *,void *,uint64_t); };
struct OutStream { void *ctx; int64_t (*write)(const OutStream *,const void *,uint64_t); };
struct State {
    bool (*save)(const Plugin *,const OutStream *);
    bool (*load)(const Plugin *,const InStream *);
};
struct Latency { U (*samples)(const Plugin *); };
struct ThreadCheck { bool (*main)(const Host *); bool (*audio)(const Host *); };
struct Window { const char *platform; void *view; };
struct Gui {
    bool (*supports)(const Plugin *,const char *,bool);
    bool (*preferred)(const Plugin *,const char **,bool *);
    bool (*create)(const Plugin *,const char *,bool);
    void (*destroy)(const Plugin *);
    bool (*scale)(const Plugin *,double);
    bool (*size)(const Plugin *,U *,U *);
    bool (*resizable)(const Plugin *);
    bool (*hints)(const Plugin *,void *);
    bool (*adjust)(const Plugin *,U *,U *);
    bool (*resize)(const Plugin *,U,U);
    bool (*parent)(const Plugin *,const Window *);
    bool (*transient)(const Plugin *,const Window *);
    void (*title)(const Plugin *,const char *);
    bool (*show)(const Plugin *);
    bool (*hide)(const Plugin *);
};
struct HostGui {
    void (*hints)(const Host *);
    bool (*size)(const Host *,U,U);
    bool (*show)(const Host *);
    bool (*hide)(const Host *);
    void (*closed)(const Host *,bool);
};
struct HostParams {
    void (*rescan)(const Host *,U);
    void (*clear)(const Host *,U,U);
    void (*flush)(const Host *);
};
static_assert(sizeof(Desc)==88 && sizeof(Plugin)==96 && sizeof(Transport)==104 && sizeof(Port)==288 &&
              sizeof(Notes)==268 && sizeof(ParamInfo)==1320 && sizeof(Process)==64 && sizeof(Note)==40 &&
              sizeof(Midi)==24 && sizeof(Param)==56);
thread_local bool rendering = false;
struct AudioScope { AudioScope(){ rendering=true; } ~AudioScope(){ rendering=false; } };
struct Ports32 {
    static constexpr U MaxPorts=PluginAudio::MaxPorts;
    U count=0;
    Buffer buses[MaxPorts]{};
    PluginAudio audio;
    bool prepare(const Plugin *p, const Ports<Port> *ports, bool input, NSMutableArray *names) {
        count = ports->size(p, input);
        if (count > MaxPorts) return false;
        for (U i=0; i<count; i++) {
            Port info{};
            if (!ports->get(p,i,input,&info) || info.channels<1) return false;
            buses[i]={audio.single[i],nullptr,info.channels,0,0};
            [names addObject:@{@"name":utf8(info.name),@"channels":@(info.channels)}];
        }
        return audio.describe(names) && audio.prepare(false);
    }
    void clear(U countFrames) {
        audio.clear(countFrames);
        for (U i=0; i<count; i++) buses[i].silent=0;
    }
};

struct Engine final : Adapter {
    const Entry *entry=nullptr;
    const Plugin *p=nullptr;
    bool active=false, started=false, notes=false, midi=false;
    std::atomic<bool> wantsTick{false};
    std::atomic<bool> rescan{false}, hidden{false}, destroyed{false};
    std::atomic<uint64_t> resized{0};
    NSView *container=nil;
    const Gui *gui=nullptr;
    static Engine *owner(const Host *h){ return static_cast<Engine *>(h->owner); }
    Host host{{1,2,0}, this, "Orion Studio", "Orion", "", "1",
        [](const Host *, const char *id)->const void *{
            static const ThreadCheck check{
                [](const Host *){ return pthread_main_np()!=0 && !rendering; },
                [](const Host *){ return rendering; }};
            static const HostGui guiHost{
                [](const Host *){},
                [](const Host *h,U w,U y){
                    if (w<32||w>8192||y<24||y>8192) return false;
                    owner(h)->resized.store((uint64_t(w)<<32)|y);
                    return true;
                },
                [](const Host *){return false;},
                [](const Host *h){owner(h)->hidden.store(true);return true;},
                [](const Host *h,bool gone){owner(h)->destroyed.store(gone);owner(h)->hidden.store(true);}
            };
            static const HostParams controlHost{
                [](const Host *h,U flags){if (flags&1) owner(h)->rescan.store(true);},
                [](const Host *,U,U){}, [](const Host *){}
            };
            if (!id) return nullptr;
            if (!strcmp(id,"clap.gui")) return &guiHost;
            if (!strcmp(id,"clap.params")) return &controlHost;
            return !strcmp(id,"clap.thread-check") ? &check : nullptr;
        },
        [](const Host *){}, [](const Host *){},
        [](const Host *h){ static_cast<Engine *>(h->owner)->wantsTick.store(true); }};
    Ports32 in, out;
    Event events[EventCapacity]{};
    PitchWheel pitch[16];
    Sustain keys[16];
    U eventCount=0;
    Input input{this, [](const Input *s){ return static_cast<Engine *>(s->data)->eventCount; },
        [](const Input *s, U i)->const Header *{
            auto *self=static_cast<Engine *>(s->data);
            return i<self->eventCount ? &self->events[i].header : nullptr;
        }};
    Output output{this, [](const Output *out, const Header *e){
        auto *take=static_cast<Engine *>(out->data)->take;
        if (take && e && e->space==0) {
            if (e->type<=2 && e->bytes>=sizeof(Note)) {
                const auto *note=reinterpret_cast<const Note *>(e);
                if (!note->port && std::isfinite(note->velocity)) {
                    int v=e->type?0:std::max(1,int(std::round(127*std::clamp(note->velocity,0.,1.))));
                    orion_record_note(take,e->offset,note->channel,note->pitch,v,note->id);
                }
            } else if (e->type==10 && e->bytes>=sizeof(Midi)){
                const auto *message=reinterpret_cast<const Midi *>(e);
                const auto *bytes=message->data;
                if (!message->port && (bytes[0]&224)==128)
                    orion_record_note(take,e->offset,bytes[0]&15,bytes[1],bytes[0]&16?bytes[2]:0,-1);
            }
        }
        if (e && e->space==0 && e->type==5 && e->bytes>=sizeof(Param)) {
            const auto *param=reinterpret_cast<const Param *>(e);
            if (param->id<0 && param->pitch<0 && param->channel<0 && param->port<0)
                static_cast<Engine *>(out->data)->report(param->key,param->value);
        }
        return true;
    }};

    ~Engine() override {
        detach();
        if (started) { AudioScope audio; p->stop(p); }
        if (active) p->deactivate(p);
        if (p) p->destroy(p);
        if (entry) entry->exit();
    }
    void tick() override {
        if (wantsTick.exchange(false) && p->tick) p->tick(p);
        if (gui) {
            uint64_t size=resized.exchange(0);
            if (size) resizeEditor(container,U(size>>32),U(size));
        }
        if (live && rescan.exchange(false)) {
            if (auto *params=ext<Params>("clap.params")) for (NSDictionary *row in parameters) {
                U key=[row[@"id"] unsignedIntValue];
                double value=0;
                if (params->value(p,key,&value)) report(key,value);
            }
        }
    }
    template <class T> const T *ext(const char *id) { return static_cast<const T *>(p->extension(p,id)); }

    bool attach(NSView *parent) override {
        const auto *ui=ext<Gui>("clap.gui");
        if (gui || !parent || !ui || !ui->supports(p,"cocoa",false)) return false;
        hidden.store(false);
        destroyed.store(false);
        resized.store(0);
        if (!ui->create(p,"cocoa",false)) return false;
        container=parent;
        gui=ui;
        U width=0,height=0;
        const Window window{"cocoa",(__bridge void *)parent};
        return ui->size(p,&width,&height) && resizeEditor(parent,width,height) &&
            ui->parent(p,&window) && ui->show(p);
    }
    void detach() override {
        if (!gui) return;
        if (!destroyed.load()) gui->hide(p);
        gui->destroy(p);
        gui=nullptr;
        container=nil;
    }
    bool wantsClose() override {return hidden.load();}

    void controlsFor(const Params *params) {
        if (!params) return;
        U count=std::min<U>(params->size(p),65536);
        for (U i=0; i<count && parameters.count<MaxParameters; i++) {
            ParamInfo info{};
            if (!params->info(p,i,&info) || info.flags & 12 || info.key==UINT32_MAX) continue;
            double value=info.initial;
            if (!params->value(p,info.key,&value)) value=info.initial;
            NSMutableArray *choices=nil;
            if (params->label && (info.flags & 1) && info.min==0 && info.max>=1 && info.max<32) {
                choices=[NSMutableArray array];
                for (int n=0; n<=info.max; n++) {
                    char text[128]{};
                    if (!params->label(p,info.key,n,text,sizeof(text))) { choices=nil; break; }
                    [choices addObject:utf8(text,sizeof(text))];
                }
            }
            NSString *title=utf8(info.title);
            NSString *group=utf8(info.group,sizeof(info.group));
            if (group.length) title=shortText([NSString stringWithFormat:@"%@ · %@",group,title]);
            parameter(info.key,title,@"",info.min,info.max,info.initial,value,info.flags&1,choices);
        }
    }

    NSData *snapshot() override {
        auto *api=ext<State>("clap.state");
        if (!api || !api->save) return nil;
        struct Sink { NSMutableData *bytes; bool overflow; } data{[NSMutableData data],false};
        const OutStream stream{&data,[](const OutStream *out,const void *src,uint64_t n)->int64_t{
            auto &target=*static_cast<Sink *>(out->ctx);
            if ((n&&!src) || n>OrionStateBytes-target.bytes.length) {
                target.overflow=true;
                return -1;
            }
            if (n) [target.bytes appendBytes:src length:n];
            return n;
        }};
        return api->save(p,&stream)&&!data.overflow ? data.bytes : nil;
    }

    bool restore() {
        auto *api=ext<State>("clap.state");
        if (!api || !api->load) return false;
        __attribute__((objc_precise_lifetime)) NSData *data=orion_decode_state(classKey,requestedState);
        if (!data) return false;
        struct Source { const uint8_t *pos; uint64_t remaining; } src{static_cast<const uint8_t *>(data.bytes),data.length};
        const InStream stream{&src,[](const InStream *in,void *dest,uint64_t n)->int64_t{
            if (!dest && n) return -1;
            auto &source=*static_cast<Source *>(in->ctx);
            n=std::min(source.remaining,n);
            if (n) std::memcpy(dest,source.pos,n);
            source.pos+=n;
            source.remaining-=n;
            return n;
        }};
        return api->load(p,&stream);
    }
    NSString *open(CFBundleRef bundle, NSURL *url, U index, NSNumber *preset, bool play) override {
        if (preset) return @"Select a saved Orion preset for this CLAP plugin.";
        auto *api=static_cast<const Entry *>(CFBundleGetDataPointerForName(bundle,CFSTR("clap_entry")));
        if (!api || api->version.major!=1 || !api->init || !api->factory || !api->exit ||
            !api->init(url.fileSystemRepresentation)) return @"The CLAP module did not initialize.";
        entry=api;
        auto *factory=static_cast<const Factory *>(api->factory("clap.plugin-factory"));
        if (!factory) return @"This CLAP module does not publish a plugin factory.";
        const Desc *selected=nullptr;
        const U n=std::min<U>(factory->count(factory),256);
        for (U i=0; i<n; i++) {
            auto *d=factory->describe(factory,i);
            if (!d || !d->id || !d->name || d->version.major!=1) continue;
            [classes addObject:@{@"id": @(i), @"name": utf8(d->name)}];
            if (i==index) selected=d;
        }
        if (!selected) return @"This CLAP class is unavailable.";
        name=utf8(selected->name);
        if (selected->features) for (U i=0; i<128 && selected->features[i]; i++)
            if (!strcmp(selected->features[i],"instrument")) instrument=true;
        p=factory->create(factory,&host,selected->id);
        if (!p || !p->init(p)) return @"The CLAP plugin rejected initialization.";
        const size_t length=strnlen(selected->id,4096);
        if (length && length<4096) classKey=digestKey([NSData dataWithBytes:selected->id length:length],@"");
        if (requestedState && !restore()) return @"This CLAP class could not restore the snapshot. Try Controls only.";
        auto *ports=ext<Ports<Port>>("clap.audio-ports");
        if (ports && (!in.prepare(p,ports,true,inputs) || !out.prepare(p,ports,false,outputs)))
            return @"Unsupported CLAP audio layout.";
        auto *notesExt=ext<Ports<Notes>>("clap.note-ports");
        Notes port{};
        if (notesExt && notesExt->size(p,true) && notesExt->get(p,0,true,&port)) {
            notes=(port.dialects&1)!=0;
            midi=(port.dialects&2)!=0;
            if (midi && port.preferred==2) notes=false;
        }
        midiInput=notes||midi;
        midiOutput=notesExt && notesExt->size(p,false) && notesExt->get(p,0,false,&port) && (port.dialects & 3);
        midiOnly=midiOutput&&!out.count;
        if (!midiOnly&&!out.count) return @"This CLAP plugin has no supported audio or MIDI outputs.";
        instrument=instrument || (!in.count && (notes || midi));
        if (midiOnly) instrument=false;
        if (instrument && !notes && !midi) return @"This instrument has no supported note input.";
        if (!instrument && !in.count && !midiOnly) return @"Choose an effect or MIDI instrument.";
        controlsFor(ext<Params>("clap.params"));
        if (!play) return nil;
        if (!acceptsBuses()) return @"This CLAP port is unavailable. Reopen the routing panel.";
        auto *render=ext<Render>("clap.render");
        if (render && render->mode && (realtime || !render->realtime || !render->realtime(p)))
            render->mode(p,realtime?0:1);
        active=p->activate(p,rate,fixedBlock?fixedBlock:1,fixedBlock?fixedBlock:Block);
        if (!active) return @"The CLAP plugin rejected the sample rate or processing buffer. Check Wrapper setup.";
        if (auto *delay=ext<Latency>("clap.latency")) latency=delay->samples(p);
        return nil;
    }

    void event(const Message &m) {
        if (eventCount>=EventCapacity) return;
        auto &e=events[eventCount];
        const U flags=live?1:0;
        const U kind=m.status&0xf0;
        const S channel=m.status&15;
        auto trigger=[&](S key,U velocity,bool on){
            if (eventCount>=EventCapacity) return;
            events[eventCount++].note={{sizeof(Note),m.offset,0,uint16_t(on?0:1),flags},-1,0,channel,key,velocity/127.};
            if (on && pitch[channel].semitones() && eventCount<EventCapacity)
                events[eventCount++].expression={{sizeof(Expression),m.offset,0,4,flags},2,-1,0,channel,key,pitch[channel].semitones()};
        };
        if (!kind) {
            e.parameter={{sizeof(Param),m.offset,0,5,flags},m.key,nullptr,-1,-1,-1,-1,m.value};
        } else if (notes && (kind==128 || kind==144)) {
            if (midi) trigger(m.number,m.velocity,kind==144 && m.velocity);
            else keys[channel].key(m.number,m.velocity,kind==144 && m.velocity,trigger);
            return;
        } else if (midi) {
            e.midi={{sizeof(Midi),m.offset,0,10,flags},0,{m.status,m.number,m.velocity}};
        } else if (notes && kind==160) {
            e.expression={{sizeof(Expression),m.offset,0,4,flags},6,-1,0,channel,m.number,m.velocity/127.};
        } else if (notes && kind==176 && (m.number==123 || m.number==120)) {
            keys[channel]={};
            e.note={{sizeof(Note),m.offset,0,2,flags},-1,0,channel,-1,0};
        } else if (notes && kind==176 && m.number==64) {
            keys[channel].pedal(m.velocity>=64,false,trigger);
            return;
        } else if (notes && (kind==224 || kind==176) && pitch[channel].update(m)) {
            e.expression={{sizeof(Expression),m.offset,0,4,flags},2,-1,0,channel,-1,pitch[channel].semitones()};
        } else return;
        eventCount++;
    }

    bool process(U position,U count,const float *left,const float *right,float *a,float *b) override {
        AudioScope audio;
        if (!started && !(started=p->start(p))) return false;
        eventCount=0;
        drain([this](const Message &m){event(m);});
        in.clear(count);
        out.clear(count);
        if (in.count) in.audio.write(0,count,left,right);
        if (inputBus) in.audio.write(inputBus,count,auxL,auxR);
        Transport clock{};
        const double seconds=double(position)/rate, beats=shift+seconds*tempo/60.;
        clock.header={sizeof(Transport),0,0,9,0};
        clock.flags=31;
        clock.tempo=tempo;
        clock.seconds=Time((meter.timeShift+seconds)*2147483648.);
        clock.beats=Time(beats*2147483648.);
        const I bars=barsSinceCue(beats);
        clock.bar=I(meter.bar)+bars;
        clock.barStart=Time((meter.downbeat+bars*beatsPerBar())*2147483648.);
        clock.numerator=meter.numerator;
        clock.denominator=meter.denominator;
        if (meter.to>meter.from) {
            clock.flags|=64;
            clock.loopStart=Time(meter.from*2147483648.);
            clock.loopEnd=Time(meter.to*2147483648.);
            clock.loopStartTime=Time(meter.fromSeconds*2147483648.);
            clock.loopEndTime=Time(meter.toSeconds*2147483648.);
        }
        Process block{position,count,&clock,in.buses,out.buses,in.count,out.count,&input,&output};
        if (p->process(p,&block)<=0) return false;
        if (!out.count) {std::fill_n(a,count,0.f);std::fill_n(b,count,0.f);return true;}
        return readBus(0,count,a,b);
    }
    bool readBus(U bus,U count,float *a,float *b) override {
        return out.audio.read(bus,count,a,b);
    }
};
}
using ClapAdapter=cp::Engine;
