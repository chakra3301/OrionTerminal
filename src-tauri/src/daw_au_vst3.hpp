#pragma once
// Private declarations for the macOS VST3 binary interface. These virtual
// methods follow the public slot order. No SDK source or libraries are built
// into the application. https://github.com/steinbergmedia/vst3_pluginterfaces
namespace vst {
using S = int16_t;
using Id = const char *;
using Text = char16_t;
using Speaker = uint64_t;
struct Guid {
    char bytes[16]{};
    constexpr Guid(U a, U b, U c, U d) {
        U words[4]={a,b,c,d};
        for (int i=0; i<16; i++) bytes[i]=char(words[i/4]>>(24-8*(i%4)));
    }
    bool matches(Id id) const {return id && std::memcmp(bytes,id,16)==0;}
};
constexpr Guid unknown{0,0,0xC0000000,0x00000046};
constexpr Guid factory2{0x0007B650,0xF24B4C0B,0xA464EDB9,0xF00B2ABB};
constexpr Guid factory3{0x4555A2AB,0xC1234E57,0x9B122910,0x36878931};
constexpr Guid component{0xE831FF31,0xF2D54301,0x928EBBEE,0x25697802};
constexpr Guid processor{0x42043F99,0xB7DA453C,0xA569E79D,0x9AAEC33D};
constexpr Guid controller{0xDCD7BBE3,0x7742448D,0xA874AACC,0x979C759E};
constexpr Guid channel{0x70A4156F,0x6E6E4026,0x989148BF,0xAA60D8D1};
constexpr Guid mapping{0xDF0FF9F7,0x49B74669,0xB63AB732,0x7ADBF5E5};
constexpr Guid expressions{0xB7F8F859,0x41234872,0x91169581,0x4F3721A3};
constexpr Guid hostApp{0x58E595CC,0xDB2D4969,0x8B6AAF8C,0x36A664E5};
constexpr Guid handler{0x93A0BEA3,0x0BD045DB,0x8E890B0C,0xC1E46AC6};
constexpr Guid eventList{0x3A2C4214,0x346349FE,0xB2C4F397,0xB9695A44};
constexpr Guid changes{0xA4779663,0x0BB64A56,0xB44384A8,0x466FEB9D};
constexpr Guid valueQueue{0x01263A18,0xED074F6F,0x98C9D356,0x4686F9BA};
constexpr Guid stream{0xC3BF6EA2,0x30994752,0x9B6BF990,0x1EE33E9B};
constexpr Guid plugFrame{0x367FAF01,0xAFA94693,0x8D4DA2A0,0xED0882A3};

struct Base {
    virtual I query(Id, void **)=0;
    virtual U retain()=0;
    virtual U release()=0;
};
template <class T> T *query(Base *from, const Guid &type) {
    void *out=nullptr;
    return from && !from->query(type.bytes,&out) ? static_cast<T *>(out) : nullptr;
}
struct Class { char key[16]; I cardinality; char category[32], title[64]; };
struct Class2 { Class info; U flags; char tags[128], vendor[64], version[64], sdk[64]; };
struct Factory : Base {
    virtual I about(void *)=0;
    virtual I count()=0;
    virtual I get(I,Class *)=0;
    virtual I make(Id,Id,void **)=0;
};
struct Factory2 : Factory { virtual I get2(I,Class2 *)=0; };
struct Factory3 : Factory2 {
    virtual I unicode(I,void *)=0;
    virtual I host(Base *)=0;
};
struct Module : Base {
    virtual I init(Base *)=0;
    virtual I finish()=0;
};
struct Port { I media, direction, channels; Text title[128]; I kind; U flags; };
struct Component : Module {
    virtual I controllerId(char *)=0;
    virtual I layout(I)=0;
    virtual I count(I,I)=0;
    virtual I bus(I,I,I,Port &)=0;
    virtual I route(void *,void *)=0;
    virtual I activate(I,I,I,uint8_t)=0;
    virtual I active(uint8_t)=0;
    virtual I load(Base *)=0;
    virtual I save(Base *)=0;
};
struct Setup { I mode, bits, frames; double rate; };
struct Buffer { I count; uint64_t silent; void *audio; };
struct Context {
    U flags;
    double rate;
    int64_t position, system, elapsed;
    double ppq, bar, cycleStart, cycleEnd, tempo;
    I numerator, denominator;
    char reserved[24];
};
struct Process {
    I mode, bits, frames, inputs, outputs;
    Buffer *in, *out;
    Base *params, *feedback, *notes, *generated;
    Context *clock;
};
struct Processor : Base {
    virtual I layout(Speaker *,I,Speaker *,I)=0;
    virtual I speakers(I,I,Speaker &)=0;
    virtual I accepts(I)=0;
    virtual U latency()=0;
    virtual I prepare(Setup &)=0;
    virtual I running(uint8_t)=0;
    virtual I render(Process &)=0;
    virtual U tail()=0;
};
struct Param { U id; Text title[128], shortTitle[128], units[128]; I steps; double initial; I group, flags; };
struct Controller : Module {
    virtual I sync(Base *)=0;
    virtual I load(Base *)=0;
    virtual I save(Base *)=0;
    virtual I count()=0;
    virtual I get(I,Param &)=0;
    virtual I display(U,double,Text *)=0;
    virtual I parse(U,Text *,double &)=0;
    virtual double plain(U,double)=0;
    virtual double normalized(U,double)=0;
    virtual double read(U)=0;
    virtual I write(U,double)=0;
    virtual I handler(Base *)=0;
    virtual Base *view(Id)=0;
};
struct Channel : Base {
    virtual I connect(Channel *)=0;
    virtual I disconnect(Channel *)=0;
    virtual I notify(Base *)=0;
};
struct Mapping : Base { virtual I find(I,S,S,U &)=0; };
struct ExpressionInfo {
    U id;
    Text title[128],shortTitle[128],units[128];
    I group;
    struct { double initial,min,max; I steps; } value;
    U key;
    I flags;
};
struct Expressions : Base {
    virtual I count(I,S)=0;
    virtual I get(I,S,I,ExpressionInfo &)=0;
};

struct NoteOn { S channel, pitch; float tuning, velocity; I length, id; };
struct NoteOff { S channel, pitch; float velocity; I id; float tuning; };
struct PolyPressure { S channel, pitch; float pressure; I id; };
struct Expression { U type; I id; double value; };
struct Event {
    I bus, offset;
    double beat;
    uint16_t live, type;
    union { NoteOn on; NoteOff off; PolyPressure pressure; Expression expression; uint64_t padding[3]; };
};
static_assert(sizeof(ExpressionInfo)==816 && sizeof(Expression)==16);
static_assert(sizeof(Class)==116 && sizeof(Class2)==440 && sizeof(Port)==276 && sizeof(Param)==792 &&
              sizeof(Event)==48 && sizeof(Context)==112 && sizeof(Process)==80 && sizeof(Setup)==24);
NSString *text(const Text *s) {
    NSUInteger n=0;
    while (n<128 && s[n]) n++;
    return [[NSString alloc] initWithCharacters:reinterpret_cast<const unichar *>(s) length:n] ?: @"";
}

// These objects belong to a single plugin instance and outlive all of the
// plugin's references. The host releases them after component termination.
template <const Guid &type> struct Borrowed : Base {
    I query(Id id, void **out) override {
        if (!out) return 2;
        *out=type.matches(id)||unknown.matches(id)?this:nullptr;
        return *out?0:-1;
    }
    U retain() override {return 2;}
    U release() override {return 1;}
};
// Split processors and controllers can exchange state through the host.
// Bound IDs, strings and payloads even though only this helper sees them.
constexpr Guid message{0x936F033B,0xC6C047DB,0xBB0882F8,0x13C1E613};
constexpr Guid attributes{0x1E5F0AEB,0xCC7F4533,0xA2544011,0x38AD5EE4};
template<class T,const Guid &type> struct Owned : Base {
    std::atomic<U> refs{1};
    I query(Id id,void **out) override {
        if (!out) return 2;
        *out=type.matches(id)||unknown.matches(id)?this:nullptr;
        if (!*out) return -1;
        retain();
        return 0;
    }
    U retain() override { return ++refs; }
    U release() override {
        U left=--refs;
        if (!left) delete static_cast<T *>(this);
        return left;
    }
};
struct Attributes final : Owned<Attributes,attributes> {
    enum Kind { Integer, Decimal, String, Bytes };
    struct Field { Kind type; std::vector<uint8_t> data; };
    std::unordered_map<std::string,Field> fields;
    size_t used=0;
    I put(Id key,Kind kind,const void *source,U size){
        if (!key || strnlen(key,256)>=256 || (size&&!source) || size>4194304 || used+size>8388608 ||
            fields.size()>1024) return 2;
        auto &row=fields[key];
        row.type=kind;
        used=used-row.data.size()+size;
        row.data.resize(size);
        if (size) std::memcpy(row.data.data(),source,size);
        return 0;
    }
    I get(Id key,Kind kind,const void *&value,U &size){
        if (!key || strnlen(key,256)>=256) return 2;
        auto row=fields.find(key);
        if (row==fields.end() || row->second.type!=kind) return 1;
        value=row->second.data.data();
        size=U(row->second.data.size());
        return 0;
    }
    virtual I setInt(Id id,int64_t v){return put(id,Integer,&v,sizeof(v));}
    virtual I getInt(Id id,int64_t &v){
        const void *p=nullptr; U size=0;
        if (get(id,Integer,p,size)) return 1;
        std::memcpy(&v,p,sizeof(v));
        return 0;
    }
    virtual I setFloat(Id id,double v){return put(id,Decimal,&v,sizeof(v));}
    virtual I getFloat(Id id,double &v){
        const void *p=nullptr; U size=0;
        if (get(id,Decimal,p,size)) return 1;
        std::memcpy(&v,p,sizeof(v));
        return 0;
    }
    virtual I setText(Id id,const Text *s){
        if (!s) return 2;
        U n=0;
        while (n<65536 && s[n]) n++;
        return put(id,String,s,n*sizeof(Text));
    }
    virtual I getText(Id id,Text *s,U capacity){
        const void *p=nullptr; U size=0;
        if (!s || capacity<2 || get(id,String,p,size)) return 1;
        U length=std::min(size/2,capacity/2-1);
        if (length) std::memcpy(s,p,length*2);
        s[length]=0;
        return 0;
    }
    virtual I setBytes(Id id,const void *p,U n){return put(id,Bytes,p,n);}
    virtual I getBytes(Id id,const void *&p,U &n){return get(id,Bytes,p,n);}
};
struct Notice final : Owned<Notice,message> {
    std::string label;
    Attributes *values=new Attributes;
    ~Notice(){values->release();}
    virtual Id topic(){return label.c_str();}
    virtual void setTopic(Id name){label.assign(name?name:"",name?strnlen(name,1024):0);}
    virtual Attributes *payload(){return values;}
};
struct Host final : Borrowed<hostApp> {
    virtual I name(Text *s){if (!s) return 2; std::copy_n(u"Orion Studio",13,s); return 0;}
    virtual I create(char *kind,char *requested,void **out){
        if (!out) return 2;
        *out=nullptr;
        if (message.matches(kind) && (message.matches(requested) || unknown.matches(requested)))
            *out=new Notice;
        if (attributes.matches(kind) && (attributes.matches(requested) || unknown.matches(requested)))
            *out=new Attributes;
        return *out?0:-1;
    }
};
struct Handler final : Borrowed<handler> {
    Adapter *owner=nullptr;
    std::atomic<bool> rescan{false};
    virtual I begin(U){return 0;}
    virtual I change(U key,double value){
        if (!owner || !owner->live || !pthread_main_np() || !std::isfinite(value)) return 1;
        value=std::clamp(value,0.,1.);
        if (!owner->Adapter::set(key,value)) return 1;
        owner->report(key,value);
        return 0;
    }
    virtual I end(U){return 0;}
    virtual I restart(I flags){
        if (flags&4) { rescan.store(true); return 0; }
        return 1;
    }
};
struct Rect { I left,top,right,bottom; };
struct View : Base {
    virtual I platform(Id)=0;
    virtual I attach(void *,Id)=0;
    virtual I detach()=0;
    virtual I wheel(float)=0;
    virtual I down(Text,S,S)=0;
    virtual I up(Text,S,S)=0;
    virtual I size(Rect *)=0;
    virtual I resize(Rect *)=0;
    virtual I focus(uint8_t)=0;
    virtual I frame(Base *)=0;
    virtual I canResize()=0;
    virtual I constrain(Rect *)=0;
};
struct Frame final : Borrowed<plugFrame> {
    NSView *parent=nil;
    View *current=nullptr;
    bool resizing=false;
    bool apply(Rect r) {
        return resizeEditor(parent,double(r.right)-r.left,double(r.bottom)-r.top);
    }
    virtual I resize(View *v,Rect *rect) {
        if (!pthread_main_np() || !v || v!=current || !rect || resizing) return 1;
        resizing=true;
        const bool ok=apply(*rect) && !v->resize(rect);
        resizing=false;
        return ok?0:1;
    }
};
struct Stream final : Borrowed<stream> {
    std::vector<uint8_t> data;
    int64_t cursor=0;
    int64_t limit=16*1024*1024;
    bool overflow=false;
    virtual I read(void *dest,I n,I *done){
        if (!dest || n<0) return 2;
        I size=I(std::clamp<int64_t>(int64_t(data.size())-cursor,0,n));
        if (size) std::memcpy(dest,data.data()+cursor,size);
        cursor+=size;
        if (done) *done=size;
        return size==n?0:1;
    }
    virtual I write(void *src,I n,I *done){
        if (!src || n<0 || cursor+n>limit) { overflow=true; if(done)*done=0; return 2; }
        if (int64_t(data.size())<cursor+n) data.resize(cursor+n);
        if (n) std::memcpy(data.data()+cursor,src,n);
        cursor+=n;
        if (done) *done=n;
        return 0;
    }
    virtual I seek(int64_t delta,I mode,int64_t *position){
        if (mode<0 || mode>2 || delta>limit || delta< -limit) return 2;
        const int64_t next=delta+(mode==0?0:mode==1?cursor:int64_t(data.size()));
        if (next<0 || next>limit) return 2;
        cursor=next;
        if (position) *position=cursor;
        return 0;
    }
    virtual I tell(int64_t *out){if (!out) return 2; *out=cursor;return 0;}
};
struct Events final : Borrowed<eventList> {
    Event entries[EventCapacity]{};
    DawMidiTake *destination=nullptr;
    I size=0;
    virtual I count(){return size;}
    virtual I get(I index,Event &e){if (index<0 || index>=size) return 1; e=entries[index];return 0;}
    virtual I add(Event &e){
        if (!destination || e.bus!=0 || e.offset<0) return 1;
        if (e.type==0 && std::isfinite(e.on.velocity)) {
            const int v=std::max(1,int(std::round(127*std::clamp(e.on.velocity,0.f,1.f))));
            orion_record_note(destination,e.offset,e.on.channel,e.on.pitch,v,e.on.id);
        } else if (e.type==1) orion_record_note(destination,e.offset,e.off.channel,e.off.pitch,0,e.off.id);
        return destination->overflow?1:0;
    }
};
struct ChangePoint { I offset; double value; ChangePoint *next; };
struct Point final : Borrowed<valueQueue> {
    U key=0;
    I size=0, cursor=0;
    ChangePoint *first=nullptr, *last=nullptr, *current=nullptr;
    virtual U id(){return key;}
    virtual I count(){return size;}
    virtual I get(I i,I &offset,double &v){
        if (i<0 || i>=size) return 1;
        if (i<cursor) {current=first;cursor=0;}
        if (i==size-1) {current=last;cursor=i;}
        while (cursor<i) {current=current->next;cursor++;}
        offset=current->offset;
        v=current->value;
        return 0;
    }
    virtual I add(I,double,I &){return 1;}
};
struct Changes final : Borrowed<changes> {
    Point values[MaxMessages];
    ChangePoint points[MaxMessages];
    I size=0, used=0;
    virtual I count(){return size;}
    virtual Point *get(I index){return index>=0 && index<size?&values[index]:nullptr;}
    virtual Point *add(const U &,I &){return nullptr;}
    void set(U key,double value,I offset){
        if (used==MaxMessages) return;
        I i=0;
        while (i<size && values[i].key!=key) i++;
        auto &queue=values[i];
        if (i==size) {
            queue.key=key;
            queue.size=queue.cursor=0;
            queue.last=nullptr;
            size++;
        }
        if (queue.last && queue.last->offset==offset) {queue.last->value=value;return;}
        auto *point=&points[used++];
        *point={offset,value,nullptr};
        if (queue.last) queue.last->next=point;
        else queue.first=queue.current=point;
        queue.last=point;
        queue.size++;
    }
};
struct Buses {
    static constexpr I MaxPorts=PluginAudio::MaxPorts;
    I count=0;
    Buffer buffers[MaxPorts]{};
    PluginAudio audio;
    bool inspect(Component *component,I dir,NSMutableArray *names) {
        count=component->count(0,dir);
        if (count<0 || count>MaxPorts) return false;
        for (I i=0; i<count; i++) {
            Port info{};
            if (component->bus(0,dir,i,info)) return false;
            [names addObject:@{@"name":text(info.title),@"channels":@(info.channels)}];
        }
        return audio.describe(names);
    }
    bool configure(Component *component,I dir,U mask,bool wide){
        if (count!=component->count(0,dir)) return false;
        for (I i=0; i<count; i++) {
            Port info{};
            const bool active=mask&(1u<<i);
            if (component->bus(0,dir,i,info) || info.channels<0 || (active&&!info.channels)) return false;
            if (audio.width[i] && audio.width[i]!=U(info.channels)) return false;
            audio.width[i]=U(info.channels);
            buffers[i]={info.channels,0,wide?static_cast<void *>(audio.dual[i]):static_cast<void *>(audio.single[i])};
            if (component->activate(0,dir,i,active) && active && i>0 && !(info.flags&1)) return false;
        }
        return audio.prepare(wide);
    }
    void clear(U n) {
        audio.clear(n);
        for (I i=0; i<count; i++) {
            const U width=audio.width[i];
            buffers[i].silent=!i?0:width==64?UINT64_MAX:(uint64_t(1)<<width)-1;
        }
    }
};

struct Engine final : Adapter {
    Host host;
    Handler handlerObject;
    Frame frame;
    bool attached=false;
    Stream sync;
    Factory *factory=nullptr;
    Component *unit=nullptr;
    Processor *dsp=nullptr;
    Controller *editor=nullptr;
    Channel *send=nullptr,*receive=nullptr;
    bool initialized=false, separate=false, active=false, started=false;
    bool (*exitBundle)()=nullptr;
    Buses input,output;
    Events events,generated;
    Changes automation;
    I mode=0;
    U mappingTable[16][130]{};
    Sustain keys[16];
    PitchWheel pitch[16];
    struct Tuning { bool accepted=false,dynamic=false; double lower=0,upper=1; } tuning[16];
    I expressionCount=0;
    U serial=0;
    I voices[16][128]{};

    ~Engine() override {
        detach();
        if (started) dsp->running(0);
        if (active) unit->active(0);
        if (send && receive) { send->disconnect(receive); receive->disconnect(send); }
        if (send) send->release();
        if (receive) receive->release();
        if (editor) {
            editor->handler(nullptr);
            if (separate) editor->finish();
            editor->release();
        }
        if (dsp) dsp->release();
        if (initialized) unit->finish();
        if (unit) unit->release();
        if (factory) factory->release();
        if (exitBundle) exitBundle();
    }

    NSString *load(CFBundleRef bundle,U index) {
        auto enter=reinterpret_cast<bool (*)(CFBundleRef)>(CFBundleGetFunctionPointerForName(bundle,CFSTR("bundleEntry")));
        if (enter && !enter(bundle)) return @"The VST3 module rejected initialization.";
        if (enter) exitBundle=reinterpret_cast<bool (*)()>(CFBundleGetFunctionPointerForName(bundle,CFSTR("bundleExit")));
        auto get=reinterpret_cast<Factory *(*)()>(CFBundleGetFunctionPointerForName(bundle,CFSTR("GetPluginFactory")));
        if (!get || !(factory=get())) return @"This bundle has no VST3 plugin factory.";
        if (auto *v3=query<Factory3>(factory,factory3)) {
            v3->host(&host);
            v3->release();
        }
        Factory2 *v2=query<Factory2>(factory,factory2);
        Class selected{};
        const I n=std::min<I>(factory->count(),512);
        for (I i=0; i<n && classes.count<256; i++) {
            Class entry{};
            if (factory->get(i,&entry) || strncmp(entry.category,"Audio Module Class",32)) continue;
            auto title=utf8(entry.title,64);
            if (classes.count==index) {
                selected=entry;
                name=title;
                Class2 full{};
                if (v2 && !v2->get2(i,&full)) instrument=[utf8(full.tags,128) containsString:@"Instrument"];
            }
            [classes addObject:@{@"name": title, @"id": @(classes.count)}];
        }
        if (v2) v2->release();
        if (index>=classes.count) return @"The selected VST3 audio class was not found.";
        classKey=digestKey([NSData dataWithBytes:selected.key length:sizeof(selected.key)],@"");
        NSMutableString *hex=[NSMutableString stringWithCapacity:32];
        for (char byte:selected.key) [hex appendFormat:@"%02X",static_cast<unsigned char>(byte)];
        vstId=hex;
        void *obj=nullptr;
        if (factory->make(selected.key,component.bytes,&obj) || !obj) return @"Could not create this VST3 component.";
        unit=static_cast<Component *>(obj);
        unit->layout(0);
        if (unit->init(&host)) return @"The VST3 component did not initialize.";
        initialized=true;
        dsp=query<Processor>(unit,processor);
        if (!dsp) return @"This VST3 class has no audio processor.";
        wide=dsp->accepts(0)!=0;
        if (wide && dsp->accepts(1)) return @"This VST3 processor rejected float32 and float64 audio.";
        editor=query<Controller>(unit,controller);
        if (!editor) {
            char key[16]{};
            obj=nullptr;
            if (!unit->controllerId(key) && !factory->make(key,controller.bytes,&obj) && obj) {
                auto *control=static_cast<Controller *>(obj);
                if (control->init(&host)) control->release();
                else { editor=control; separate=true; }
            }
        }
        handlerObject.owner=this;
        if (editor) editor->handler(&handlerObject);
        if (separate) {
            send=query<Channel>(unit,channel);
            receive=query<Channel>(editor,channel);
            if (send && receive) { send->connect(receive); receive->connect(send); }
            if (!requestedState && !unit->save(&sync)) {sync.cursor=0;editor->sync(&sync);}
        }
        return nil;
    }

    NSString *choicesFor(const Param &p,I n) {
        Text label[128]{};
        if (!editor->display(p.id,double(n)/p.steps,label) && label[0]) return text(label);
        return [NSString stringWithFormat:@"%d",n];
    }
    NSString *controlsFor(NSNumber *wanted) {
        if (!editor) return wanted ? @"No factory preset is available." : nil;
        const I count=std::min<I>(editor->count(),65536);
        std::vector<Param> visible;
        bool program=false;
        for (I i=0; i<count; i++) {
            Param p{};
            if (editor->get(i,p) || p.steps<0) continue;
            if ((p.flags & 32768) && p.steps>0 && !program) {
                for (I i=0; i<=std::min<I>(p.steps,255); i++)
                    [presets addObject:@{@"id": @(i), @"name": choicesFor(p,i)}];
                if (wanted) {
                    if (wanted.unsignedIntValue>=presets.count) return @"The VST3 preset is not available.";
                    const double value=wanted.doubleValue/p.steps;
                    if (editor->write(p.id,value) || !Adapter::set(p.id,value)) return @"Could not select the VST3 program.";
                }
                program=true;
                continue;
            }
            if (!(p.flags & 18) && visible.size()<MaxParameters) visible.push_back(p);
        }
        if (wanted && !program) return @"The VST3 plugin does not expose a program list.";
        for (const auto &p : visible) {
            NSMutableArray *choices=nil;
            if (p.steps>0 && p.steps<32) {
                choices=[NSMutableArray array];
                for (I i=0; i<=p.steps; i++) [choices addObject:choicesFor(p,i)];
            }
            // The generic editor uses percentages for normalized parameters.
            // A controller's plain-unit mapping is not necessarily linear.
            double scale=p.steps>0 ? p.steps : 100.;
            double current=editor->read(p.id)*scale;
            parameter(p.id,text(p.title),p.steps?@"":@"%",0,scale,
                p.steps?std::round(p.initial*scale):p.initial*scale,p.steps?std::round(current):current,p.steps>0,choices);
        }
        return nil;
    }
    bool set(U key,double value) override {
        double scale=[controls[@(key)][@"max"] doubleValue];
        if (!editor || scale<=0) return false;
        const double normalized=value/scale;
        editor->write(key,normalized);
        return Adapter::set(key,normalized);
    }
    double displayValue(U key,double value) override {
        return value*[controls[@(key)][@"max"] doubleValue];
    }
    void tick() override {
        if (live && editor && handlerObject.rescan.exchange(false)) {
            for (NSDictionary *control in parameters) {
                U key=[control[@"id"] unsignedIntValue];
                double value=editor->read(key);
                if (std::isfinite(value) && displayValue(key,value)!=[control[@"value"] doubleValue])
                    handlerObject.change(key,value);
            }
        }
    }
    bool attach(NSView *parent) override {
        if (!editor || frame.current || !parent) return false;
        auto *view=static_cast<View *>(editor->view("editor"));
        if (!view) return false;
        frame.current=view;
        frame.parent=parent;
        if (view->platform("NSView")) return false;
        view->frame(&frame);
        Rect rect{};
        if (view->size(&rect) || !frame.apply(rect)) return false;
        attached=!view->attach((__bridge void *)parent,"NSView");
        if (attached && !view->size(&rect)) frame.apply(rect);
        return attached;
    }
    void detach() override {
        if (!frame.current) return;
        auto *view=frame.current;
        frame.current=nullptr;
        if (attached) view->detach();
        view->frame(nullptr);
        view->release();
        frame.parent=nil;
        attached=false;
    }
    // The controller chunk is optional. A combined component may implement
    // both interfaces with the same state methods and needs only one copy.
    NSData *snapshot() override {
        Stream processorState,controllerState;
        processorState.limit=OrionStateBytes-4;
        if (unit->save(&processorState) || processorState.overflow || processorState.data.empty()) return nil;
        const auto &componentData=processorState.data;
        controllerState.limit=OrionStateBytes-4-componentData.size();
        if (separate && editor->save(&controllerState)) controllerState.data.clear();
        if (controllerState.overflow) return nil;
        U n=CFSwapInt32HostToLittle(U(componentData.size()));
        NSMutableData *data=[NSMutableData dataWithBytes:&n length:4];
        [data appendBytes:componentData.data() length:componentData.size()];
        if (!controllerState.data.empty())
            [data appendBytes:controllerState.data.data() length:controllerState.data.size()];
        return data;
    }
    bool restore() {
        NSData *data=orion_decode_state(classKey,requestedState);
        if (data.length<5) return false;
        U n=0;
        [data getBytes:&n length:4];
        n=CFSwapInt32LittleToHost(n);
        if (!n || n>data.length-4) return false;
        const auto *bytes=static_cast<const uint8_t *>(data.bytes)+4;
        Stream state;
        state.data.assign(bytes,bytes+n);
        if (unit->load(&state)) return false;
        state.cursor=0;
        if (editor) editor->sync(&state);
        if (data.length==4+n) return true;
        // Preset writers sometimes store the identical state twice for
        // combined components. Never apply distinct controller data to one.
        if (!separate) return data.length==4+2*n && !std::memcmp(bytes,bytes+n,n);
        Stream detail;
        detail.data.assign(bytes+n,bytes+data.length-4);
        return !editor->load(&detail);
    }
    NSString *open(CFBundleRef bundle,NSURL *,U index,NSNumber *wanted,bool play) override {
        NSString *error=load(bundle,index);
        if (error) return error;
        if (requestedState && !restore()) return @"This VST3 class could not restore the snapshot. Try Controls only.";
        const I notes=unit->count(1,0);
        midiInput=notes>0;
        midiOutput=unit->count(1,1)>0;
        midiOnly=midiOutput&&!unit->count(0,1);
        if (!midiOutput&&!unit->count(0,1))return @"This VST3 plugin has no audio or MIDI outputs.";
        if (notes>0 && !unit->count(0,0)) instrument=true;
        if (midiOnly) instrument=false;
        if (instrument && !notes) return @"This VST3 instrument has no note input.";
        if (!instrument && !unit->count(0,0) && !midiOnly) return @"Choose a MIDI instrument or audio effect.";
        error=controlsFor(wanted);
        if (error) return error;
        if (!input.inspect(unit,0,inputs) || !output.inspect(unit,1,outputs)) return @"Unsupported VST3 audio layout.";
        if (!play) return nil;
        if (!acceptsBuses()) return @"This VST3 bus is unavailable. Reopen the routing panel.";
        std::memset(mappingTable,0xff,sizeof(mappingTable));
        if (editor) {
            if (auto *map=query<Mapping>(editor,mapping)) {
                for (S c=0;c<16;c++) for (S k=0;k<130;k++) {
                    U key=0;
                    if (!map->find(0,c,k,key)) mappingTable[c][k]=key;
                }
                map->release();
            }
            // Prefer the plugin's own pitch wheel mapping. Otherwise ask
            // each event channel about VST3 per-note tuning support.
            if (auto *list=notes>0?query<Expressions>(editor,expressions):nullptr) {
                for (S c=0;c<16;c++) if (mappingTable[c][129]==UINT32_MAX) {
                    const I count=std::min(256,list->count(0,c));
                    for (I i=0;i<count;i++) {
                        ExpressionInfo info{};
                        if (list->get(0,c,i,info) || info.id!=2) continue;
                        auto &t=tuning[c];
                        t.accepted=true;
                        t.dynamic=!(info.flags&2);
                        if (info.value.min>=0 && info.value.min<.5 &&
                            info.value.max>.5 && info.value.max<=1) {
                            t.lower=info.value.min;
                            t.upper=info.value.max;
                        }
                        break;
                    }
                }
                list->release();
            }
        }
        if (notes>0) unit->activate(1,0,0,1);
        if (midiOutput) unit->activate(1,1,0,1);
        const U inputMask=input.audio.physical(1u|(1u<<inputBus));
        const U physicalOutputs=output.audio.physical(outputMask);
        // Some effects report zero channels on dormant sidechains. Supply
        // a stereo layout for those ports before activation. Keep all
        // existing mono and stereo arrangements when requesting the layout.
        if (inputBus || outputMask!=1) {
            Speaker ins[Buses::MaxPorts]{}, outs[Buses::MaxPorts]{};
            for (I i=0;i<input.count;i++) {
                dsp->speakers(0,i,ins[i]);
                if (!ins[i] && (inputMask&(1u<<i))) ins[i]=3;
            }
            for (I i=0;i<output.count;i++) {
                dsp->speakers(1,i,outs[i]);
                if (!outs[i] && (physicalOutputs&(1u<<i))) outs[i]=3;
            }
            dsp->layout(ins,input.count,outs,output.count);
            if (unit->count(0,0)!=input.count || unit->count(0,1)!=output.count)
                return @"The VST3 bus layout changed. Reopen the plugin.";
        }
        if (!input.configure(unit,0,inputMask,wide) || !output.configure(unit,1,physicalOutputs,wide))
            return @"This VST3 plugin did not accept the selected bus layout.";
        mode=realtime?0:2;
        Setup setup{mode,wide?1:0,fixedBlock?I(fixedBlock):Block,rate};
        if (dsp->prepare(setup)) {
            mode=setup.mode=0;
            if (dsp->prepare(setup)) return @"The VST3 processor rejected the sample rate or processing buffer. Check Wrapper setup.";
        }
        if (unit->active(1)) return @"The VST3 component could not start.";
        active=true;
        latency=dsp->latency();
        return nil;
    }
    void tune(S c,S key,double ppq,I offset) {
        if (events.size>=EventCapacity || expressionCount>=MaxMessages || !voices[c][key]) return;
        ++expressionCount;
        auto &e=events.entries[events.size++];
        e={};
        e.live=live?1:0;
        e.offset=offset;
        e.beat=ppq;
        e.type=4;
        const auto &t=tuning[c];
        e.expression={2,voices[c][key],std::clamp(.5+pitch[c].semitones()/240.,t.lower,t.upper)};
    }
    void note(S channel,S key,U velocity,bool on,double ppq,I offset){
        I &id=voices[channel][key];
        if (on && id) note(channel,key,0,false,ppq,offset);
        if (events.size>=EventCapacity) return;
        auto &e=events.entries[events.size++];
        e={};
        e.live=live?1:0;
        e.offset=offset;
        e.beat=ppq;
        e.type=on?0:1;
        const bool express=tuning[channel].accepted;
        const float cents=express?0:float(100*pitch[channel].semitones());
        if (on) {
            if (express) id=I((serial++&0x3fffffff)+1);
            e.on={channel,key,cents,velocity/127.f,0,id?id:-1};
            if (express && pitch[channel].semitones()) tune(channel,key,ppq,offset);
        } else {
            e.off={channel,key,velocity/127.f,id?id:-1,cents};
            id=0;
        }
    }

    void event(const Message &msg,double ppq) {
        const U kind=msg.status&240;
        S c=msg.status&15;
        S k=msg.number;
        auto trigger=[&](S key,U velocity,bool on){ note(c,key,velocity,on,ppq,msg.offset); };
        if (!kind) { automation.set(msg.key,msg.value,msg.offset); return; }
        if (kind==144 || kind==128) {
            keys[c].key(k,msg.velocity,kind==144 && msg.velocity,trigger);
        } else if (kind==160 && events.size<EventCapacity) {
            auto &e=events.entries[events.size++];
            e={};
            e.type=3;
            e.live=live?1:0;
            e.offset=msg.offset;
            e.beat=ppq;
            e.pressure={c,k,msg.velocity/127.f,voices[c][k]?voices[c][k]:-1};
        } else if (kind==176 || kind==224 || kind==208) {
            const U key=mappingTable[c][kind==224?129:kind==208?128:k];
            if (key!=UINT32_MAX) {
                double value=kind==224?(k+128*msg.velocity)/16383.:kind==208?k/127.:msg.velocity/127.;
                automation.set(key,value,msg.offset);
            }
            if (mappingTable[c][129]==UINT32_MAX && kind!=208 && pitch[c].update(msg) && tuning[c].dynamic)
                for (S i=0;i<128 && expressionCount<MaxMessages;i++) if (voices[c][i]) tune(c,i,ppq,msg.offset);
            if (kind!=176) return;
            const bool all=k==120 || k==123;
            if (all || (k==64 && key==UINT32_MAX))
                keys[c].pedal(!all && msg.velocity>=64,all,trigger);
        }
    }

    bool process(U position,U n,const float *left,const float *right,float *a,float *b) override {
        if (!started) {dsp->running(1); started=true;}
        Context clock{};
        clock.flags=2|512|1024|2048|8192|131072;
        clock.rate=rate;
        clock.elapsed=position;
        clock.position=std::llround(position+meter.timeShift*rate);
        clock.ppq=shift+position*tempo/(60.*rate);
        clock.bar=meter.downbeat+barsSinceCue(clock.ppq)*beatsPerBar();
        clock.tempo=tempo;
        clock.numerator=meter.numerator;
        clock.denominator=meter.denominator;
        if (meter.to>meter.from) {
            clock.flags|=4|4096;
            clock.cycleStart=meter.from;
            clock.cycleEnd=meter.to;
        }
        automation.size=automation.used=events.size=expressionCount=0;
        drain([&](const Message &msg){event(msg,clock.ppq+msg.offset*tempo/(60.*rate));});
        input.clear(n);
        output.clear(n);
        if (input.count) input.audio.write(0,n,left,right);
        if (inputBus) {
            input.buffers[input.audio.pairs[inputBus].bus].silent=0;
            input.audio.write(inputBus,n,auxL,auxR);
        }
        const U activeMask=output.audio.physical(outputMask);
        for (I i=1; i<output.count; ++i) if (activeMask&(1u<<i)) output.buffers[i].silent=0;
        generated.destination=take;
        Process block{mode,wide?1:0,I(n),input.count,output.count,input.buffers,output.buffers,
            &automation,nullptr,&events,midiOutput?&generated:nullptr,&clock};
        if (dsp->render(block)) return false;
        if (!output.count) {std::fill_n(a,n,0.f);std::fill_n(b,n,0.f);return true;}
        return readBus(0,n,a,b);
    }
    bool readBus(U bus,U n,float *a,float *b) override {
        return output.audio.read(bus,n,a,b);
    }
};
}
using VstAdapter=vst::Engine;
