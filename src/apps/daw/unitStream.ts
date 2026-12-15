import { usesAutomation } from './patternEvents'
import { layerSolo } from './routingLayers'
import { clamp, type Channel, type Project } from './model'
import type { Mixer } from './audioMixer'
import { cycleOffset, clipGainAt, loopStep, valueAt, visitWindow, type Curve, type Score } from './audioPlan'
import { projectedPoints } from './automation'
import { defaultNativeMidi, isNativeParameter, nativeEnabled, nativeExpression, sameNativeSession, type NativePatch } from './unitNative'
import { UnitAutomation, type UnitValue } from './unitAutomation'
import { bindUnitClock, clockCue, unitClock } from './unitClock'
import { UnitPerformance } from './unitPerformance'
import { unitCommand } from './unitTransport'
import { readyNativeEffects } from './unitWorklet'
import { midiFraction, midiTuning } from './midiOutPitch'

type Event=[number,number,number,number] // frame, status, data1, data2
const blockLimit=32768
const problem=(error:unknown)=>error instanceof Error?error:new Error(String(error))
const pitchKey=(ch:Channel,key:number)=>clamp(key+Math.round(midiTuning(ch)),0,127)
function pitchRange(ch:Channel,master:number,lane?:Curve,global?:Curve) {
  const extent=(curve:Curve|undefined,span:number,value:number)=>{
    if(!curve?.length)return Math.abs(value)
    let maximum=0
    for(const point of curve)maximum=Math.max(maximum,Math.abs(point.value-.5)*span)
    return maximum
  }
  const spread=extent(lane,96,ch.bend??0)+extent(global,24,master)+Math.abs(midiFraction(ch))
  return clamp(Math.max(ch.bendRange??2,Math.ceil(spread-1e-8)),1,127)
}

function rangeEvent(events:Event[],range:number,channel=0) {
  const cc=176|channel
  events.push([0,cc,101,0],[0,cc,100,0],[0,cc,6,range],[0,cc,101,127],[0,cc,100,127])
}
const priority=(status:number)=>(status&240)===144?1:(status&240)===160?2:0
const eventOrder=(a:Event,b:Event)=>a[0]-b[0]||priority(a[1])-priority(b[1])

function wheel(ch:Channel,bend:number,range:number){
  const semitones=bend+midiFraction(ch)
  return clamp(Math.round(8192*(1+semitones/range)),0,16383)
}

function requestPatch(ch:Channel){
  if(!ch.native||!nativeEnabled(ch.native))
    throw new Error('Open '+ch.name+' in Native plugins and load the instrument for this project before playing or exporting.')
  return ch.native
}

// One worker, one outstanding block and one explicit shutdown per channel.
// The GUI monitor uses a separate session and never shares a device or queue.
class Client {
  readonly job:number
  readonly outputs:number[]
  latency=0
  closed=false
  constructor(readonly ctx:BaseAudioContext,readonly patch:NativePatch){
    this.outputs=[0,...(patch.outputs??[]).map(d=>d.bus)]
    const random=crypto.getRandomValues(new Uint32Array(2))
    this.job=(random[0]!+4294967296*(random[1]!&0x1fffff))||1
  }
  async open(bpm:number,realtime:boolean){
    const {id,classIndex,preset,params,program,state}=this.patch
    const bytes=await unitCommand({op:'stream',job:this.job,id,classIndex,preset,params,program,state,bpm,realtime,
      fixedBlock:this.patch.fixedBlock,programChannel:this.patch.midi?.channel,outputBuses:this.outputs,rate:this.ctx.sampleRate})
    if(this.closed){this.end();throw new Error('Instrument closed.')}
    const data=JSON.parse(new TextDecoder().decode(bytes))
    if((data.pairs??1)!==this.outputs.length)throw new Error('Reopen '+this.patch.name+' to check its output buses.')
    if(!Number.isSafeInteger(data.latency)||data.latency<0||data.latency>this.ctx.sampleRate*10)
      throw new Error('Unsupported latency for '+this.patch.name+'.')
    this.latency=data.latency
  }
  async pull(frames:number,events:Event[],transport?:{bpm:number;beat:number;transport?:number[][]},changes?:UnitValue[]){
    if(this.closed)throw new Error('Instrument closed.')
    if(events.length>4096)throw new Error('Thin the MIDI data on '+this.patch.name+' before playing.')
    const bytes=await unitCommand({op:'block',job:this.job,frames,events,...transport,changes})
    if(this.closed)throw new Error('Instrument closed.')
    if(bytes.byteLength!==frames*8*this.outputs.length)throw new Error('Incomplete native instrument audio.')
    const samples=new Float32Array(bytes)
    // A native module can corrupt its own response, even in a separate worker.
    for(let i=0;i<samples.length;i++)if(!(Math.abs(samples[i]!)<=64))
      throw new Error('Invalid audio from '+this.patch.name+'.')
    return this.outputs.map((_,i)=>{
      const buffer=this.ctx.createBuffer(2,frames,this.ctx.sampleRate)
      buffer.getChannelData(0).set(samples.subarray(2*i*frames,(2*i+1)*frames))
      buffer.getChannelData(1).set(samples.subarray((2*i+1)*frames,(2*i+2)*frames))
      return buffer
    })
  }
  private end(){void unitCommand({op:'end',job:this.job}).catch(()=>{})}
  close(){if(!this.closed){this.closed=true;this.end()}}
}

// Audio output latency is compensated by discarding the first N frames of
// processed audio, not by delaying the other mixer channels. Events retain
// sample offsets across both the lookahead and the offline export boundaries.
export class NativeTimeline {
  private controls=new UnitAutomation()
  private cursor=0
  private held:Event[]=[]
  private channels=new Set<number>()
  private first=true
  private lastWheel=-1
  private lane?:Curve
  private master?:Curve
  private pitch=0
  private range=2
  private sentRange=2
  private panic=false
  constructor(private ch:Channel,private rate:number,private score:Score,private loop:boolean,
    private step:number,project:Project){
    this.update(ch,score,loop,project)
  }
  update(ch:Channel,score:Score,loop:boolean,project:Project){
    this.ch=ch
    this.score=score
    this.loop=loop
    const active=usesAutomation(project,score.clips[0]?.id===''?'pattern':'song')
    const lane=active&&project.automation.find(a=>a.target==='ch:'+ch.id+':bend')
    this.lane=lane?projectedPoints(project,lane):undefined
    this.pitch=ch.ignoreMasterPitch?0:project.masterPitch??0
    this.controls.clear()
    if(ch.native)this.controls.update(ch.native)
    if(active&&ch.native?.controls?.length){
      const prefix='ch:'+ch.id+':'
      for(const lane of project.automation)if(lane.target.startsWith(prefix)){
        const name=lane.target.slice(prefix.length)
        if(isNativeParameter(name))this.controls.lane(Number(name.slice(6)),projectedPoints(project,lane))
      }
    }
    const master=!ch.ignoreMasterPitch&&active&&project.automation.find(a=>a.target==='masterPitch')
    this.master=master?projectedPoints(project,master):undefined
    this.range=pitchRange(ch,this.pitch,this.lane,this.master)
  }
  seek(step:number){
    this.first=this.panic=true
    this.step=step
    this.lastWheel=-1
  }
  position(frames:number) {
    const run=unitClock(this.score,this.loop)
    const transport:number[][]=[]
    for(let i=0;i<frames;i+=512){
      const step=i?this.after(this.step,i/this.rate):this.step
      transport.push(clockCue(run,this.loop?loopStep(step,this.score.span,true):step))
    }
    return {bpm:transport[0]![0]!,beat:transport[0]![1]!,transport}
  }
  after(step:number,seconds:number) {
    const run=this.loop?this.score.cycles:this.score.clock
    return run.step(run.time(step)+seconds)
  }
  changes(frames:number) {
    return this.controls.changes(frames,i=>loopStep(this.after(this.step,i/this.rate),this.score.span,this.loop))
  }
  events(frames:number){
    const {ch,rate,score,loop,step}=this
    const {span}=score
    const events:Event[]=[]
    const cursor=this.cursor
    const midi=ch.native?.midi??defaultNativeMidi
    if(midi.channel>=0)this.channels.add(midi.channel)
    if(this.panic){
      for(const off of this.held)events.push([0,off[1],off[2],off[3]])
      for(const c of this.channels)events.push([0,176|c,123,0],[0,176|c,120,0])
      this.held=[]
      this.panic=false
    }
    const previous=this.channels.size
    const reset=this.range!==this.sentRange||this.first&&this.range!==2
    const run=loop?score.cycles:score.clock
    const origin=run.time(step)
    const to=run.step(origin+frames/rate)
    const finish=loop?to:Math.min(span.end,to)
    for(let at=step,iterations=0;at<finish;){
      if(++iterations>2048)throw new Error('Choose a longer native instrument loop.')
      const base=cycleOffset(at,span)
      const end=Math.min(finish,base+span.end)
      if(end<=at)break
      const chase=this.first||(!!score.range||span.repeat!==undefined)&&Math.abs(at-base-(span.repeat??span.start))<1e-9
      visitWindow(score,Math.max(span.start,at-base),Math.min(span.end,end-base),chase,
        (channel,note,onset,_elapsed,duration,id)=>{
          if(channel.id!==ch.id)return
          if(events.length>=4096||this.held.length>=4096)throw new Error('Too many overlapping native instrument notes.')
          const clip=score.byId.get(id)!
          if(clip.gain===0)return
          const gain=clipGainAt(clip,score.clock.step(score.clock.time(onset)+Math.min(duration*.5,.02)))
          const pitch=pitchKey(ch,note.pitch)
          const on=clamp(Math.round((run.time(onset+base)-origin)*rate),0,frames-1)
          const off=cursor+on+Math.max(1,Math.round(duration*rate))
          const [target,release,pressure]=nativeExpression(midi,note)
          this.channels.add(target)
          events.push([on,144|target,pitch,clamp(Math.round(note.velocity*gain*127),1,127)])
          if(pressure>=0)events.push([on,160|target,pitch,pressure])
          this.held.push([off,128|target,pitch,release])
        })
      this.first=false
      at=end
    }
    const next:Event[]=[]
    for(const off of this.held){
      if(off[0]>=cursor+frames)next.push(off)
      else events.push([Math.max(0,off[0]-cursor),off[1],off[2],off[3]])
    }
    this.held=next
    if(reset||this.channels.size!==previous){
      if(midi.sendRange&&(reset||this.range!==2))for(const c of this.channels)rangeEvent(events,this.range,c)
      this.sentRange=this.range
      this.lastWheel=-1
    }
    // Include exact note offsets as well as a regular wheel ramp so the
    // instrument sees the correct tuning before each attack.
    const times=new Set(events.filter(e=>(e[1]&240)===144).map(e=>e[0]))
    times.add(0)
    const interval=Math.max(128,Math.ceil(frames*this.channels.size/2048))
    if(this.lane?.length||this.master?.length)for(let i=interval;i<frames;i+=interval)times.add(i)
    for(const i of [...times].sort((a,b)=>a-b)){
      const at=loopStep(run.step(origin+i/rate),span,loop)
      const value=this.lane?.length?(valueAt(this.lane,at)-.5)*96:ch.bend??0
      const pitch=this.master?.length?(valueAt(this.master,at)-.5)*24:this.pitch
      const bend=wheel(ch,value+pitch,this.range)
      if(bend!==this.lastWheel)for(const c of this.channels)events.push([i,224|c,bend&127,bend>>7])
      if(events.length>4096)throw new Error('Thin the MIDI data on '+ch.name+' before playing.')
      this.lastWheel=bend
    }
    this.cursor+=frames
    this.step=to
    return events.sort(eventOrder)
  }
}

// A fader drag retargets a score without changing its time index. Walk the
// arrangement just once per compiled index, then recheck mute, solo and the
// current approved patch for every edit.
const sounding=new WeakMap<Score['patterns'],Set<string>>()
function activeChannels(project:Project,score:Score){
  const solo=layerSolo(project)
  const candidates=project.channels.filter(ch=>ch.voice==='native'&&!ch.muted&&(!solo.size||solo.has(ch.id)))
  if(!candidates.length)return []
  let used=sounding.get(score.patterns)
  if(!used){
    const ids=new Set<string>()
    visitWindow(score,score.span.start,score.span.end,true,(ch,_n,_step,_elapsed,_duration,id)=>{
      if(!ids.has(ch.id)&&score.byId.get(id)?.gain!==0)ids.add(ch.id)
    })
    sounding.set(score.patterns,ids)
    used=ids
  }
  const channels=candidates.filter(ch=>used.has(ch.id))
  for(const ch of channels)requestPatch(ch)
  if(channels.length>8)throw new Error('Play up to eight native instruments at once. Capture or render a channel to free a slot.')
  return channels
}

class Part extends Client {
  private readonly sources=new Set<AudioBufferSourceNode>()
  private readonly key:string
  private stats?:UnitPerformance
  private primed?:AudioBuffer[]
  private busy=false
  private next=0
  private fresh=true
  private ready=false
  private catchUp=false
  readonly timeline:NativeTimeline
  constructor(ctx:BaseAudioContext,ch:Channel,project:Project,score:Score,first:number,loop:boolean,
    private targets:AudioNode[]){
    super(ctx,requestPatch(ch))
    this.key='ch:'+ch.id
    this.timeline=new NativeTimeline(ch,ctx.sampleRate,score,loop,first,project)
  }
  private size(){return Math.min(blockLimit,Math.round(this.ctx.sampleRate*.105))}
  private read(n:number) {
    const start=this.stats?performance.now():0
    const transport=this.timeline.position(n)
    const changes=this.timeline.changes(n)
    const data=this.pull(n,this.timeline.events(n),transport,changes)
    if(!this.stats)return data
    return data.then(block=>{
      this.stats?.record(performance.now()-start,n,this.ctx.sampleRate)
      return block
    })
  }
  private async compensate(){
    for(let remaining=this.latency;remaining>0;remaining-=blockLimit){
      const n=Math.min(remaining,blockLimit)
      await this.read(n)
    }
  }
  async prepare(bpm:number,realtime:boolean,joining=false){
    await this.open(bpm,realtime)
    if(realtime&&!this.closed)this.stats=new UnitPerformance(this.key,this.latency)
    if(joining)this.catchUp=true
    else {
      await this.compensate()
      if(realtime)this.primed=await this.read(this.size())
    }
    this.ready=true
  }
  private queue(buffers:AudioBuffer[],time:number){
    if(this.closed)return
    const late=Math.max(0,this.ctx.currentTime-time)
    if(this.stats&&late>0)++this.stats.late
    if(late>=buffers[0]!.duration)return
    buffers.forEach((buffer,i)=>{
      const source=this.ctx.createBufferSource()
      source.buffer=buffer
      source.connect(this.targets[i]!)
      this.sources.add(source)
      source.onended=()=>{this.sources.delete(source);source.disconnect()}
      source.start(time+late,late)
    })
  }
  async render(from:number,to:number,signal?:AbortSignal){
    const rate=this.ctx.sampleRate
    const last=Math.round(to*rate)
    for(let i=Math.round(from*rate);i<last;i+=blockLimit){
      signal?.throwIfAborted()
      const n=Math.min(last-i,blockLimit)
      this.queue(await this.read(n),i/rate)
    }
  }
  pump(step:number,time:number,failed:(error:unknown)=>void){
    if(this.closed||this.busy||!this.ready)return
    if(this.fresh){
      this.fresh=false
      this.next=time
      if(this.primed){
        this.queue(this.primed,time)
        this.next+=this.primed[0]!.duration
        this.primed=undefined
      }
    }
    if(this.next-time>.14)return
    const missed=this.catchUp||this.next+.03<time
    if(missed){
      if(!this.catchUp&&this.stats)++this.stats.late
      this.catchUp=false
      this.next=time+.04
      this.timeline.seek(this.timeline.after(step,.04))
    }
    const n=this.size()
    const at=this.next
    this.next+=n/this.ctx.sampleRate
    this.busy=true
    void (async()=>{
      if(missed)await this.compensate()
      const block=await this.read(n)
      this.queue(block,at)
    })().catch(e=>{if(!this.closed)failed(e)}).finally(()=>{this.busy=false})
  }
  override close(){
    this.stats?.close()
    super.close()
    for(const source of this.sources){source.stop();source.disconnect()}
    this.sources.clear()
  }
}

export class NativeStreams {
  private parts=new Map<string,Part>()
  private score?:Score
  private project?:Project
  private loop=false
  private closed=false
  private detach?:()=>void
  constructor(private ctx:BaseAudioContext,private mixer:Mixer,private failed?:(error:Error)=>void){}
  private fail=(error:unknown)=>{
    if(this.closed)return
    this.close()
    this.failed?.(problem(error))
  }
  private create(ch:Channel,p:Project,score:Score,first:number,loop:boolean){
    const target=this.mixer.input(ch.id)
    if(!target)throw new Error('Cannot route '+ch.name+' to the mixer.')
    const targets=[target,...(ch.native?.outputs??[]).map(({bus})=>{
      const node=this.mixer.nativeInput(ch.id,bus)
      if(!node)throw new Error('Cannot route output '+(bus+1)+' of '+ch.name+'.')
      return node
    })]
    const part=new Part(this.ctx,ch,p,score,first,loop,targets)
    this.parts.set(ch.id,part)
    return part
  }
  async prepare(project:Project,score:Score,firstStep:number,loop:boolean,signal?:AbortSignal){
    signal?.throwIfAborted()
    bindUnitClock(this.ctx,score,loop)
    this.score=score
    this.project=project
    this.loop=loop
    const cancel=()=>this.close()
    signal?.addEventListener('abort',cancel,{once:true})
    this.detach=()=>signal?.removeEventListener('abort',cancel)
    try{
      const channels=activeChannels(project,score)
      await Promise.all([readyNativeEffects(this.ctx),...channels.map(ch=>this.create(ch,project,score,firstStep,loop).prepare(project.bpm,!!this.failed))])
    }catch(e){this.close();signal?.throwIfAborted();throw problem(e)}
  }
  pump(score:Score,step:number,time:number,loop:boolean,project=this.project){
    if(this.closed||!project)return
    if(score!==this.score||loop!==this.loop||project!==this.project){
      bindUnitClock(this.ctx,score,loop)
      const channels=activeChannels(project,score)
      const pat=(s?:Score)=>s?.clips[0]?.id===''?s.clips[0].pattern:undefined
      const tempo=(p?:Project)=>p?.automation.find(a=>a.target==='tempo')
      const restart=tempo(this.project)!==tempo(project)||score.seconds!==this.score?.seconds||score.span.start!==this.score?.span.start||
        score.span.end!==this.score?.span.end||score.span.repeat!==this.score?.span.repeat||loop!==this.loop||pat(score)!==pat(this.score)
      for(const [id,part] of this.parts){
        const ch=channels.find(c=>c.id===id)
        if(!ch?.native||restart||!sameNativeSession(ch.native,part.patch)){
          part.close()
          this.parts.delete(id)
        }else part.timeline.update(ch,score,loop,project)
      }
      for(const ch of channels)if(!this.parts.has(ch.id)){
        const part=this.create(ch,project,score,step,loop)
        void part.prepare(project.bpm,true,true).catch(e=>{if(!part.closed)this.fail(e)})
      }
      this.project=project
      this.score=score
      this.loop=loop
    }
    for(const part of this.parts.values())part.pump(step,time,this.fail)
  }
  async render(_score:Score,from:number,to:number,signal?:AbortSignal){
    signal?.throwIfAborted()
    try{await Promise.all([...this.parts.values()].map(part=>part.render(from,to,signal)))}
    catch(e){signal?.throwIfAborted();throw problem(e)}
  }
  close(){
    this.closed=true
    this.detach?.()
    for(const part of this.parts.values())part.close()
    this.parts.clear()
  }
}

// Real-time keyboard audition is polyphonic. Notes for the same channel
// share one worker, with explicit note-offs and a short natural release.
type Key={
  pitch:number; velocity:number; played:boolean; remaining:number; tail:number
  release:boolean; done:(error?:unknown)=>void
}
const previews=new WeakMap<AudioNode,Keyboard>()
class Keyboard extends Client {
  private controls=new UnitAutomation()
  private keys=new Set<Key>()
  private pending=true
  private time=0
  private timer?:ReturnType<typeof setInterval>
  private range=2
  private master=0
  private wheel=-1
  private last=performance.now()
  constructor(private ch:Channel,readonly bpm:number,private target:AudioNode,private mixer?:Mixer){
    super(target.context,requestPatch(ch))
    void this.open(bpm,true).then(()=>{
      if(this.closed)return
      this.pending=false
      this.timer=setInterval(()=>this.play(),12)
      this.play()
    }).catch(e=>this.finish(e))
  }
  update(ch:Channel,master:number) {
    if(!ch.native||!sameNativeSession(ch.native,this.patch)){this.finish();return}
    this.controls.update(ch.native)
    this.ch=ch
    this.master=ch.ignoreMasterPitch?0:master
  }
  note(ch:Channel,pitch:number,velocity:number,length:number,signal?:AbortSignal){
    this.ch=ch
    return new Promise<void>((resolve,reject)=>{
      const abort=()=>{
        key.release=true
        if(!key.played){
          key.done()
          if(!this.keys.size)this.finish()
        }
      }
      const key:Key={pitch:pitchKey(ch,pitch),velocity:clamp(Math.round(velocity*127),1,127),
        remaining:Math.max(1,Math.round(length*this.ctx.sampleRate)),played:false,tail:-1,release:false,
        done:error=>{
          this.keys.delete(key)
          signal?.removeEventListener('abort',abort)
          if(error&&!signal?.aborted)reject(problem(error))
          else resolve()
        }}
      this.keys.add(key)
      signal?.addEventListener('abort',abort,{once:true})
      if(signal?.aborted)abort()
      else this.play()
    })
  }
  finish(error?:unknown){
    clearInterval(this.timer)
    if(previews.get(this.target)===this)previews.delete(this.target)
    super.close()
    for(const key of this.keys)key.done(error)
  }
  private play(){
    if(this.closed||this.pending)return
    if(this.ctx.state==='closed'||performance.now()-this.last>5000){this.finish();return}
    if(this.time-this.ctx.currentTime>.027)return
    this.last=performance.now()
    const n=Math.round(this.ctx.sampleRate*.032)
    const events:Event[]=[]
    const range=pitchRange(this.ch,this.master)
    const midi=this.ch.native?.midi??defaultNativeMidi
    const [channel,release,pressure]=nativeExpression(midi)
    if(range!==this.range){
      if(midi.sendRange)rangeEvent(events,range,channel)
      this.range=range
      this.wheel=-1
    }
    const bend=wheel(this.ch,(this.ch.bend??0)+this.master,this.range)
    if(bend!==this.wheel){events.push([0,224|channel,bend&127,bend>>7]);this.wheel=bend}
    for(const key of this.keys){
      if(key.tail>=0){key.tail-=n;if(key.tail<=0)key.done();continue}
      if(!key.played){
        key.played=true
        events.push([0,144|channel,key.pitch,key.velocity])
        if(pressure>=0)events.push([0,160|channel,key.pitch,pressure])
      }
      if(key.remaining<n||key.release){
        const offset=key.release?0:key.remaining
        events.push([offset,128|channel,key.pitch,release])
        key.tail=Math.round(this.ctx.sampleRate*.55)+this.latency+offset
      }
      key.remaining-=n
    }
    if(!this.keys.size){this.finish();return}
    this.pending=true
    void this.pull(n,events.sort(eventOrder),undefined,this.controls.changes(n)).then(block=>{
      if(this.closed)return
      const at=Math.max(this.time,this.ctx.currentTime+.003)
      block.forEach((buffer,i)=>{
        const output=i?this.mixer?.nativeInput(this.ch.id,this.outputs[i]!):this.target
        if(!output)return
        const source=this.ctx.createBufferSource()
        source.buffer=buffer
        source.connect(output)
        source.onended=()=>source.disconnect()
        source.start(at)
      })
      this.time=at+block[0]!.duration
      this.pending=false
    }).catch(e=>this.finish(e))
  }
}

export function updateNativePreviews(mixer:Mixer,project:Project) {
  for(const ch of project.channels)if(ch.voice==='native'){
    const target=mixer.input(ch.id)
    if(target)previews.get(target)?.update(ch,project.masterPitch??0)
  }
}

export async function previewNative(channel:Channel,pitch:number,velocity:number,lengthSeconds:number,
  bpm:number,target:AudioNode,signal?:AbortSignal,master=0,mixer?:Mixer){
  if(signal?.aborted||velocity<=0)return
  const patch=requestPatch(channel)
  let keyboard=previews.get(target)
  if(!keyboard||keyboard.closed||keyboard.bpm!==bpm||!sameNativeSession(keyboard.patch,patch)){
    keyboard?.finish()
    keyboard=new Keyboard(channel,bpm,target,mixer)
    previews.set(target,keyboard)
  }
  keyboard.update(channel,master)
  await keyboard.note(channel,pitch,velocity,lengthSeconds,signal)
}
