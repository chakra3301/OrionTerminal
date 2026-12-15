import { MAX_EFFECT_SLOTS } from './slotCount'
import { ExportMixerNote } from './ExportMixerNote'
import { ControllerLink, type LinkRequest } from './ControllerLink'
import { isClassic } from './classicSynth'
import { isPercussion } from './percussion'
import { flTimebases } from './flTiming'
import { patternKey } from './patternKeys'
import { splitPlacement } from './splitPlacement'
import { arrangeTakes } from './editorsTakes'
import { refreshFades } from './editorsFades'
import { audioPattern, audioSources, sourceLength } from './editorsSources'
import { prepareMultitrack } from './capturePlacement'
import { inputArchive } from './captureRoutes'
import { splitTake, takeCapacity, type CapturePlan, type CaptureRoute } from './takePlan'
import { printCapture } from './printCapture'
import { defaultGranular } from './granular'
import { defaultTraveller } from './traveller'
import { openSlices, updateSlices } from './sliceTools'
import { linkAudioTrack, linkInstrumentTrack, recordingTrack } from './editorsLinks'
import { tempoMap } from './tempo'
import { refreshAudioClips } from './editorsAudio'
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import { AudioLines, Grid3X3, ListMusic, Network, X } from 'lucide-react'
import { useShell } from '@/shell/store/useShell'
import { useWindowVisible } from '@/shell/WindowOcclusionContext'
import { useFileDropZone } from '@/lib/fileDrop'
import { makeChannel, makePattern, stepsPerBar, uid, type Channel, type EffectType, type Voice } from './model'
import { addChannel, cloneProject, demoProject, effects, kits, replaceInstrument, synths } from './project'
import { writeExport, fromPath, recents, restore, audioExt, type Recent, type Session } from './persistence'
import { embeddedBytes, exportProject, mergeSequence, placeAudio, prepareAudio, readProject, setSample, type ExportType, type Sample } from './media'
import { errorText, openSession, useSession, useTransport, useStep, type Playhead } from './session'
import { useInput } from './input'
import { ProjectFiles } from './ProjectFiles'
import { InputMeter, RecordPanel } from './RecordPanel'
import type { Target } from './automation'
import { useMixerControls } from './useMixerControls'
import { scriptLaunchFor, type ScriptLaunch } from './editorsScripts'
import { scoreWidget, type ScoreFile } from './editorsMusicLibrary'
import { PianoWindows } from './editorsWindows'
import { useWindows, Frame, isPianoPanel } from './Windows'
import { Dialog, PopupContext, useMenus } from './controls'
import { Toolbar, type Command } from './Toolbar'
import { ProjectTemplates } from './ProjectTemplates'
import { readTemplate, templateSettings } from './templateStore'
import { Browser } from './Browser'
import { chooseLibrary, fromSelection, isMissing, linkSources, nativeLibrary, type Library } from './library'
import { filePreview, type FilePreview } from './filePreview'
import { libraryTransfer, type LibraryAction } from './LibraryTree'
import { Rack } from './Rack'
import type { RackCommands } from './rackCommands'
import { LivePanel } from './livePanel'
import { PatchBay } from './PatchBay'
import { createDrumKit } from './drumKit'
import { keyChord } from './typing'
import { drumDrop } from './drumPanel'
import { AutomationPresetDialog, type AutomationPresetRequest } from './AutomationPresetDialog'
import { importAutomationPreset } from './formatsAutomationPreset'
import { VfxImportDialog, type VfxPreset } from './routingVfxPreset'
import { importVfxPreset, preparePatcher, exportFlEdits, type FlSource } from './formats'
import { EventEditor } from './EventEditor'
import { WrapperParameters, type ParameterRequest } from './WrapperParameters'
import { useWrapperTools } from './wrapperTools'
import { FlPresetManager } from './FlPresetManager'
import { OriginalFlp } from './OriginalFlp'
import { linkImpulses, missingImpulses } from './linkedEffects'
import { relinkImpulses } from './fxRelink'
import { mixerSlot, preparePresets, saveMixerPreset } from './presets'
import { Mixer, setEffect } from './Mixer'
import { MixerStates } from './MixerStates'
import { readMixerPreset, type MixerRequest } from './mixerState'
import { Sampler } from './Sampler'
import { SoundFontBrowser } from './fontBrowser'
import { fontChannel } from './font'
import { projectMacros } from './editorsMacros'
import { useMidiSurface } from './midiSurfaceHost'
import { MidiSurfacePanel } from './MidiSurfacePanel'
import type { RemoteInput } from './midiInput'
import { midiOutClose } from './midiOut'
import { UnitBrowser } from './unitBrowser'
import { monitorKey, monitorSelector } from './unitLive'
import { nativeTarget, type NativeSlot } from './unitNative'
import { clearReplacedNative, enableNative, enableNativeFx, resetNative, type NativePatch, type NativeFxPatch } from './unitNative'
import { BouncePanel } from './BouncePanel'
import { renderDefaults, renderFile } from './bounce'
import { WaveEditor } from './WaveEditor'
import { EdisonPanel, type EdisonTarget, type CapturedAudio } from './EdisonPanel'
import { edisonSample } from './formatsEdison'
import { Picker } from './Picker'
import { KeyboardPanel, ScorePanel } from './KeyboardPanel'
import { plugins, type Pick as PickerEntry } from './catalog'
import { soundById, soundTransfer, type Sound, type Setting } from './tones'
import { PianoRoll, Playlist, playlistDropAt, routePianoDrop, type EditorProps } from './Editors'
import { freeTrack } from './editorsPlacement'
import './daw.css'
import './panels.css'
import './mixer.css'

function Timeline({cursor,piano,...props}:Omit<EditorProps,'step'>&{cursor:Playhead;piano?:boolean}) {
  const Editor=piano?PianoRoll:Playlist
  return <Editor {...props} step={useStep(cursor)}/>
}

const help = [
  'Space    Play or pause       0    Stop and rewind',
  'F5    Playlist       F6    Channel rack       F7    Piano roll',
  'F8    Plugin picker       ⌘F8    Project picker       ⌥F8    Browser       F9    Mixer',
  '⌥F5    Performance · 1–8 scenes, Q–I / A–K / Z–, pads       ⌘P from Playlist',
  'Numpad    1–9 patterns, +/- cycle, 0 fast forward, * / next or previous bar',
  'F10    Patch bay       ⌘T then Z X C V / A S D F / Q W E R / 1 2 3 4    Drum pads',
  'F2    Rename pattern       F4    Name next empty       ⌘F4    Next empty       ⇧F4    First empty',
  '⌘⇧C    Clone pattern in rack       ⌘⇧↑ / ↓    Move pattern       F11    Project notes',
  '⌘O    Open       ⌘S    Save project       ⌘R    Export WAV',
  '⌘Z    Undo       ⌘⇧Z    Redo       ⌘T    Typing keyboard',
  '',
  'PAT loops the selected pattern. SONG plays the Playlist.',
  'Drag across step buttons to draw. Right-drag erases. Right-click a channel for fills, rename, clone or Piano roll.',
  'Choose a sound in the Browser to preview. Double-click to add it. Drop audio on a track or a channel to load it.',
  'Drag a knob up or down. Hold Shift for fine changes. Double-click to reset. Right-click a mute light to solo.',
  'Right-click a mixer fader or pan knob to link MIDI or create automation. Choose Edit events to draw a pattern envelope. Arm Record and move controls to write events in PAT or Playlist automation in SONG.',
  'Press R to arm note recording, then Play. The Z and Q rows play two octaves. Right-click Record to record audio.',
  'Right-click Typing keyboard for scales, chords and layout files. Step input writes notes with playback stopped. Use numpad * or / to skip or step back.',
  'Use Options → MIDI controller settings for banks and transport, or Ctrl+J to assign several project controls in order.',
  'Tools → Dump score log recovers up to 30 minutes of MIDI and typing keyboard notes in this session.',
  'Double-click a window title to maximize or restore it. Right-click a view button to maximize.',
].join('\n')

const sources=new WeakMap<Session,FlSource>()

export function DawApp() {
  const [first,setFirst]=useState<Session>()
  const [recent,setRecent]=useState<Recent[]>([])
  const [warning,setWarning]=useState('')
  const [libraries,setLibraries]=useState<Library[]>([])
  function setLibrary(next:Library) {
    setLibraries(list=>[next,...list.filter(item=>item!==next&&(!next.root||item.root!==next.root))].slice(0,8))
  }
  useEffect(()=>{
    let live=true
    void (async()=>{
      try {
        const rows=await recents()
        if(!live)return
        setRecent(rows)
        const settings=templateSettings()
        if(settings.startup){
          try {
            const project=await readTemplate(settings.defaultId)
            if(live)setFirst(openSession(project))
            return
          }catch(e){
            if(!live)return
            setWarning('Could not open the default template. '+errorText(e))
          }
        }
        if(rows[0]) {
          const session=await restore(rows[0].id)
          if(live)setFirst(session)
          return
        }
      } catch(e) {
        if(live)setWarning('Could not restore the last session. '+errorText(e))
      }
      if(live)setFirst(openSession(demoProject()))
    })()
    return ()=>{live=false}
  },[])
  return first?<Workspace key={first.id} initial={first} recent={recent} library={libraries[0]} libraries={libraries} setLibrary={setLibrary}
    warning={warning} switchTo={(s,message,rows)=>{setWarning(message);setRecent(rows);setFirst(s)}}/>:
    <div className="daw"><div className="dw-loading">Opening Orion DAW…</div></div>
}

type Props={initial:Session;warning:string;recent:Recent[];library?:Library;libraries:Library[];setLibrary:(library:Library)=>void; switchTo:(s:Session,message:string,recent:Recent[])=>void}
type Location={step:number; track:number; header?:boolean}
function dropSlot(element:Element|null) {
  const index=element?.closest<HTMLElement>('[data-strip]')?.dataset.strip
  return {mixIndex:index===undefined?undefined:+index,slot:mixerSlot(element)}
}
type Attachment={plugin?:boolean;curve?:Target; id?:string; mixIndex?:number; slot?:number; location?:Location; edited?:boolean; wave?:boolean; insert?:boolean;recordBus?:number;recordPlan?:CapturePlan}
type Layer='pluginParameters'|'curve'|'midiSurface'|'templates'|'saveTemplate'|'edison'|'mixerState'|'sourcePreset'|'controller'|'vfx'|'original'|'events'|'projects'|'notes'|'picker'|'projectPicker'|'keyboard'|'score'|'exchange'|'record'|'wave'|'font'|'units'|'render'
function Workspace({initial,warning,recent,library,libraries,setLibrary,switchTo}:Props) {
  const root=useRef<HTMLDivElement>(null)
  const original=sources.get(initial)
  const picker=useRef<HTMLInputElement>(null)
  const folder=useRef<HTMLInputElement>(null)
  const attach=useRef<Attachment>({})
  const [incomingScript,setScript]=useState<ScriptLaunch>()
  const [scorePreset,setScorePreset]=useState<ScoreFile>()
  const [libraryPreview,setPreview]=useState<FilePreview>()
  const audition=useRef<AbortController|null>(null)
  const findAfterScan=useRef(false)
  const [alert,report]=useState(warning)
  const [task,setTask]=useState('')
  const cancel=useRef<AbortController|null>(null)
  const [hint,setHint]=useState('')
  const [graph,setGraph]=useState(false)
  const [tail,setTail]=useState(false)
  const [exportOptions,setExportOptions]=useState(renderDefaults)
  const [layer,setLayer]=useState<Layer|null>(null)
  const [format,setFormat]=useState<ExportType>('flp')
  const [insert,chooseInsert]=useState(0)
  const [layerFocus,setLayerFocus]=useState<{id:string}>()
  const [parameterRequest,setParameterRequest]=useState<ParameterRequest>()
  const [parameterFocus,setParameterFocus]=useState<{id:string}>()
  const [liveRequest,setLiveRequest]=useState<{ids:string[];together:boolean}>()
  const [slot,setSlot]=useState<number|null>(null)
  const [nativeWindow,setNativeWindow]=useState<{channel:string;target?:string;slot?:NativeSlot}>()
  const [nativeBlocked,setNativeBlocked]=useState(false)
  const nativeSlot=nativeWindow?.slot
  const [recordBuses,setRecordBuses]=useState<number[]>([])
  const recordBus=recordBuses[0]
  const lastRoutes=useRef<{device:string|number;routes:CaptureRoute[]}|undefined>(undefined)
  const armBus=(bus?:number)=>setRecordBuses(bus===undefined?[]:[bus])
  const captureBus=useRef<number|undefined>(undefined)
  const nativeHost=nativeLibrary&&/Mac/i.test(navigator.platform)
  const setInsert=useCallback((i:number)=>{chooseInsert(i);setSlot(null)},[])
  const [drop,setDrop]=useState(false)
  const [wave,setWave]=useState<Channel>()
  const [edison,setEdison]=useState<EdisonTarget>()
  const edisonDismiss=useRef<(()=>void)|null>(null)
  const [recorded,setRecorded]=useState<CapturedAudio>()
  useEffect(()=>{if(layer!=='wave')setRecorded(undefined)},[layer])
  const [waveMode,setWaveMode]=useState<'warp'|'slice'|'stems'>()
  const [waveClip,setWaveClip]=useState<string>()
  const [font,setFont]=useState<File>()
  const [mixState,setMixState]=useState<MixerRequest>()
  function trackState(request:MixerRequest){setMixState(request);setLayer('mixerState')}
  const [curvePreset,setCurvePreset]=useState<AutomationPresetRequest>()
  const [vfx,setVfx]=useState<{file:string;data:VfxPreset;channelId:string}>()
  const win=useWindows()
  const rackCommands=useRef<RackCommands>(null)
  const {popup,layer:popupLayer,close}=useMenus()
  const session=useSession(initial,report)
  const {project:p,pattern:a,channel:c,edit,selectPattern,selectChannel}=session
  const visible=useWindowVisible()
  const focused=useShell(state=>!state.spotlightOpen&&(!state.windows.length ||
    state.windows.some(w=>w.app==='daw'&&w.id===state.focusedWindowId&&!w.minimized)))&&visible
  const nativeChannel=layer==='units'&&nativeWindow&&nativeWindow.target&&
    nativeTarget(p,nativeWindow.channel,nativeSlot)===nativeWindow.target?
    p.channels.find(ch=>ch.id===nativeWindow.channel):undefined
  useEffect(()=>{
    if(layer==='units'&&!nativeChannel){
      setLayer(null)
      report('Closed the native plugin window because its channel or mixer slot changed.')
    }
  },[layer,nativeChannel])
  const enabled=focused&&(!layer||layer==='units'&&!nativeBlocked)&&!popupLayer&&!task
  const performing=enabled&&win.front==='live'
  const t=useTransport(session,report,visible)
  const selected=p.inserts[insert]?insert:0
  const track=()=>freeTrack(p)??499
  const [automationFocus,focusAutomation]=useState<Target>()
  const [pickerPattern,focusPattern]=useState<{id:string}>()
  const [eventFocus,setEventFocus]=useState<{target?:Target;initialTool?:'LFO'|'Scale levels'|'Automation clip'}>({})
  const openEvents=useCallback((target?:Target,initialTool?:'LFO'|'Scale levels'|'Automation clip')=>{
    setEventFocus({target,initialTool})
    setLayer('events')
  },[])
  const [request,setRequest]=useState<LinkRequest>()
  const mapping=useMixerControls(session,t,focused,report,target=>{
    focusAutomation(target)
    setSlot(null)
    win.open('playlist')
  },popup.menu,openEvents,req=>{setRequest(req);setLayer('controller')},popup.typed)
  const remote=useRef<RemoteInput|undefined>(undefined)
  const input=useInput(t,focused,report,(file,step,recordPlan)=>{
    if(cancel.current){report('Audio captured. Use File → Save last recording as WAV to keep it.');return}
    void load([file],{location:{step,track:track()},recordBus:captureBus.current,recordPlan})
  },mapping.controller,performing&&!t.pendingInput,mapping.wheel,remote)
  const surface=useMidiSurface({session,transport:t,mapping,input,win,index:selected,select:setInsert,
    focused,enabled,panel:layer==='midiSurface',remote,report})
  const controls=mapping.controls(input.midi,input.toggleMidi)
  const wrapper=useWrapperTools({
    project:p,edit,report,parameters:(loc,link)=>{
      if(input.recording||input.waiting||input.preparing||t.pendingInput||t.playing&&t.armed){
        report('Finish recording before browsing parameters.');return
      }
      mapping.cancel()
      setParameterRequest({loc,link})
      setLayer('pluginParameters')
    },
    replace:(item,target)=>pickItem(item,'replace',undefined,target),
    save:(id,kind)=>save(kind,id),
    load:id=>{
      const field=picker.current!
      attach.current={id,plugin:true}
      field.accept='.fst,.gmsynth,.tbio,.dmpatch,.mrp'
      field.multiple=false
      field.click()
    },
  })
  const mounted=useRef(true)
  useEffect(()=>{
    mounted.current=true
    const warning=(e:Event)=>report(String((e as CustomEvent).detail))
    window.addEventListener('orion-daw-plugin-warning',warning)
    return ()=>{
      window.removeEventListener('orion-daw-plugin-warning',warning)
      mounted.current=false
      cancel.current?.abort()
      audition.current?.abort()
      resetNative()
    }
  },[])
  useEffect(()=>{
    if(!alert)return
    const handle=window.setTimeout(()=>report(''),12000)
    return ()=>clearTimeout(handle)
  },[alert])
  async function work(label:string,job:(signal:AbortSignal)=>Promise<void>) {
    if(cancel.current)return
    const controller=new AbortController()
    cancel.current=controller
    setTask(label)
    try {await job(controller.signal)}
    catch(e){if(!controller.signal.aborted)report(errorText(e))}
    finally {if(cancel.current===controller){cancel.current=null;setTask('')}}
  }
  async function changeProject(next:Session,notice='') {
    if(input.recording||input.waiting)throw new Error('Finish recording before opening another project.')
    if(next.id===initial.id)return
    t.stop()
    midiOutClose()
    await session.flush()
    const rows=await recents()
    if(mounted.current)switchTo(next,notice,rows)
  }
  function fromTemplate(id?:string) {
    void work('New project…',async signal=>{
      const project=await readTemplate(id)
      if(!signal.aborted)await changeProject(openSession(project))
    })
  }
  function chooseProject(id:string) {
    void work('Opening project…',async()=>changeProject(await restore(id)))
  }
  const showMixer=useCallback((i:number)=>{setInsert(i);win.open('mixer')},[win.open])
  const openPiano=useCallback((pattern:string,channel?:string)=>{
    selectPattern(pattern)
    if(channel)selectChannel(channel)
    win.open('piano')
  },[selectChannel,selectPattern,win.open])
  function openFiles(sampleOnly=false,id?:string,insert=false) {
    attach.current={id,insert}
    const field=picker.current!
    field.accept=insert?'.fsc,.mid,.midi':(sampleOnly?'':'.oriondaw,.orionmix,.pyscript,.orionscript,.flp,.fsc,.fst,.gmsynth,.dmpatch,.tbio,.mrp,.sf2,.zip,.midi,.mid,')+'audio/*,.wav,.wv,.aiff,.aif,.flac,.mp3,.ogg,.m4a,.aac'
    field.multiple=!id&&!insert
    field.click()
  }
  const sample=(id?:string)=>openFiles(true,id)
  function openMixerPreset(slot:number) {
    const field=picker.current!
    attach.current={slot}
    field.accept='.fst'
    field.multiple=false
    field.click()
  }
  function chooseFont() {
    const field=picker.current!
    attach.current={}
    field.accept='.sf2'
    field.multiple=false
    field.click()
  }
  function openEdison(insert:number,slot?:number){
    if(input.recording||input.waiting){report('Finish recording before opening Edison.');return}
    setEdison({insert,slot})
    setLayer('edison')
  }
  function editAudio(channel:Channel,mode?:'warp'|'slice'|'stems',clipId?:string) {
    setRecorded(undefined)
    setWaveClip(clipId)
    t.stop()
    setWave(channel)
    setWaveMode(mode)
    setLayer('wave')
  }
  async function returnStems(files:File[],muteOriginal=false) {
    if(!wave||cancel.current)throw new Error('Finish the current operation first.')
    if(files.reduce((size,f)=>size+f.size,0)>170*1024*1024)
      throw new Error('These stems exceed 170 MiB. Try a shorter selection.')
    const controller=new AbortController()
    cancel.current=controller
    const step=t.step
    const samples:Sample[]=[]
    try{
      for(const file of files){
        setTask('Preparing '+file.name+'…')
        samples.push(await prepareAudio(file))
        if(controller.signal.aborted)throw new Error('Stem import canceled.')
      }
      const {project,selected,first}=splitPlacement(p,samples,step,waveClip?{channel:wave.id,clip:waveClip,mute:muteOriginal}:undefined)
      edit(d=>Object.assign(d,project))
      selectChannel(selected.id)
      selectPattern(selected.pattern)
      win.open('playlist')
      session.setMode('song')
      setLayer(null)
      report(files.length+' stems placed on Playlist tracks '+(first+1)+'–'+(first+files.length))
    }finally{
      if(cancel.current===controller){cancel.current=null;setTask('')}
    }
  }
  function add(voice:Voice,name:string) {
    if(p.channels.length>=512){report('This project already has 512 channels.');return}
    const id=uid()
    edit(d=>{addChannel(d,voice,name).id=id})
    selectChannel(id)
    win.open('rack')
    if(voice==='keyctrl'||voice==='envctrl'||isClassic(voice)||isPercussion(voice)||voice==='osc3'||voice==='fm'||voice==='additive'||voice==='mini'||voice==='midiout'||voice==='ogun'||voice==='gms'||voice==='transistor'||voice==='flkeys'||voice==='flex')win.open('sampler')
    if(voice!=='midiout'&&voice!=='keyctrl'&&voice!=='envctrl')t.preview(makeChannel(voice,name,0))
  }
  function addSlicer() {
    if(p.channels.length>=512){report('This project already has 512 channels.');return}
    const id=uid()
    edit(d=>{
      const ch=addChannel(d,'sample','Slicer')
      Object.assign(ch,{id,attack:0,release:.008})
      openSlices(ch,d.bpm)
    })
    selectChannel(id)
    win.open('rack')
    win.open('sampler')
    setLayer(null)
  }
  function addDrums() {
    if(p.channels.length>=512){report('This project already has 512 channels.');return}
    const id=uid()
    const drum=createDrumKit()
    edit(d=>Object.assign(addChannel(d,'sample','Drum pads'),{id,drum,attack:0,release:.045}))
    selectChannel(id)
    win.open('rack')
    win.open('sampler')
    setLayer(null)
  }
  function nativeInstrument(patch:NativePatch,replace=!!nativeChannel?.native) {
    if(!nativeChannel)return
    if(!replace&&p.channels.length>=512)throw new Error('This project already has 512 channels.')
    enableNative(patch)
    const id=replace?nativeChannel.id:uid()
    edit(d=>{
      const target=replace?d.channels.find(ch=>ch.id===id):addChannel(d,'native',patch.name)
      if(!target)return
      target.id=id
      if(target.native?.name===target.name)target.name=patch.name
      clearReplacedNative(d,target.native,patch,{channel:id})
      if(target.voice==='native')target.native=patch
      else replaceInstrument(d,id,{...makeChannel('native',target.name,target.insert),native:patch})
    })
    selectChannel(id)
    win.open('rack')
    win.open('sampler')
    setLayer(null)
  }
  function openNativeFx(slot:number,insert=selected) {
    if(!nativeHost){report('Open Orion Studio for Mac to use installed plugin effects.');return}
    if(input.recording||input.waiting){report('Finish recording before opening native plugins.');return}
    setSlot(null)
    const destination={insert,slot}
    setNativeWindow({channel:c.id,target:nativeTarget(p,c.id,destination),slot:destination})
    setLayer('units')
  }
  function installNativeFx(patch:NativeFxPatch) {
    if(!nativeSlot||!nativeChannel)return
    const {insert,slot}=nativeSlot
    if(!p.inserts[insert])return
    enableNativeFx(patch)
    edit(d=>{
      const row=d.inserts[insert]!
      const previous=row.effects[slot]
      while(row.effects.length<=slot)row.effects.push(null)
      clearReplacedNative(d,previous?.native,patch,{insert,slot})
      const same=previous?.native?.id===patch.id&&(previous.native.classIndex??0)===(patch.classIndex??0)
      row.effects[slot]=same?{...previous,native:patch}:
        {type:'native',native:patch,mix:previous?.type==='native'?previous.mix:1,amount:.5,enabled:true}
    })
    setInsert(insert)
    setLayer(null)
    win.open('mixer')
    report('Enabled '+patch.name+' on '+p.inserts[insert]!.name)
  }
  function sendToKit(kits:Channel[]) {
    if(!kits.length)return
    if(p.channels.length+kits.length>512)throw new Error('Free up a channel before adding a drum kit.')
    if(embeddedBytes([...p.channels,...kits])>=235*1024*1024)throw new Error('These slices would exceed the portable project limit.')
    edit(d=>{d.channels.push(...kits)})
    selectChannel(kits[0]!.id)
    win.open('rack')
    win.open('sampler')
    setLayer(null)
  }
  function replace(voice:Voice,name:string,target=c) {
    const ch=makeChannel(voice,name,target.insert)
    Object.assign(ch,{id:target.id,color:target.color,volume:target.volume,pan:target.pan,muted:target.muted,solo:target.solo})
    edit(d=>{d.channels[d.channels.findIndex(row=>row.id===target.id)]=ch})
    selectChannel(target.id)
    if(voice==='keyctrl'||voice==='envctrl'||isClassic(voice)||isPercussion(voice)||voice==='osc3'||voice==='fm'||voice==='additive'||voice==='mini'||voice==='midiout'||voice==='ogun'||voice==='gms'||voice==='transistor'||voice==='flkeys'||voice==='flex')win.open('sampler')
    if(voice!=='midiout'&&voice!=='keyctrl'&&voice!=='envctrl')t.preview(ch)
  }
  function addMenu(e:MouseEvent) {
    const items=(list:[Voice,string][])=>list.map(([voice,name])=>({text:name,run:()=>add(voice,name)}))
    popup.menu(e,[{text:'Plugin picker',hint:'F8',run:()=>run('picker')},null,{text:'Sampler…',run:()=>sample()},{text:'Drum pads',run:addDrums},{text:'Slicer…',run:addSlicer},{text:'Granulizer',run:()=>pickItem({group:'Generators',category:'Sampler',voice:'granular',id:'granular',name:'Granulizer'})},{text:'Wave Traveller',run:()=>pickItem({group:'Generators',category:'Sampler',voice:'traveller',id:'traveller',name:'Wave Traveller'})},{text:'SoundFont 2…',run:chooseFont},
      ...(nativeLibrary&&/Mac/i.test(navigator.platform)?[{text:'Native plugins (AU, VST3, CLAP)…',run:()=>run('units')}]:[]),
      ...items(synths),null,...items(kits)])
  }
  function apply(type:EffectType,index=selected,targetSlot?:number,setting?:Setting) {
    const slot=targetSlot??Array.from({length:MAX_EFFECT_SLOTS},(_,i)=>i).find(i=>!p.inserts[index]!.effects[i])
    if(slot===undefined){report('This insert has no free effect slots.');return}
    if(type==='native'){openNativeFx(slot,index);return}
    edit(d=>{
      setEffect(d,index,slot,type)
      if(setting&&setting.type===type)d.inserts[index]!.effects[slot]=setting.patch()
    })
    setInsert(index)
    setSlot(slot)
    win.open('mixer')
    report(effects[type]+' added to '+p.inserts[index]!.name)
  }
  function useSound(sound:Sound,where?:{x:number;y:number}|'replace') {
    const entry=sound.kind==='setting'?
      {group:'Effects' as const,fx:sound.type}:{group:'Generators' as const,voice:sound.voice}
    pickItem({...entry,id:sound.id,name:sound.name,category:sound.instrument},where,sound)
  }
  function pickItem(item:PickerEntry,where?:{x:number;y:number}|'replace'|'edit',sound?:Sound,into?:Channel) {
    const point=typeof where==='object'?where:undefined
    const target=point?document.elementFromPoint(point.x,point.y):null
    const location=point?playlistDropAt(point.x,point.y,session.snap):undefined
    const channel=target?.closest<HTMLElement>('[data-daw-channel]')?.dataset.dawChannel
    const bus=target?.closest<HTMLElement>('[data-strip]')?.dataset.strip
    const insert=bus!==undefined&&p.inserts[+bus]?+bus:undefined
    const slot=mixerSlot(target)
    setLayer(null)
    function pickPattern(id:string) {
      selectPattern(id)
      focusPattern({id})
      focusAutomation(undefined)
    }
    if(item.group==='Patterns'){
      const pat=item.pattern
      pickPattern(pat.id)
      if(item.sample)selectChannel(item.sample.id)
      if(where==='edit'){
        if(item.sample&&!input.waiting&&!input.recording)editAudio(item.sample)
        else openPiano(pat.id,pat.notes[0]?.channel)
        return
      }
      if(location)edit(d=>{
        const id=uid()
        d.clips.push({id,pattern:pat.id,start:location.step,track:location.track,length:sourceLength(pat,!!item.sample)})
        if(item.sample&&d.autoCrossfade)refreshFades(d,[],new Set([id]),new Set())
      })
      win.open('playlist')
      return
    }
    if(item.group==='Channels') {
      const ch=item.channel
      selectChannel(ch.id)
      if(where==='edit'){openPiano(a.id,ch.id);return}
      if(insert!==undefined) {
        edit(d=>{d.channels.find(row=>row.id===ch.id)!.insert=insert})
        showMixer(insert)
      } else if(location) {
        const samples=audioSources(p)
        const current=p.patterns.find(pat=>ch.audioClip?samples.get(pat.id)?.id===ch.id:pat.notes.some(n=>n.channel===ch.id))
        const source=current??(ch.audioClip?audioPattern(p,ch):a)
        if(!current&&ch.audioClip&&p.patterns.length>=1024){report('No free pattern slots for an audio source.');return}
        edit(d=>{
          if(!current&&ch.audioClip)d.patterns.push(source)
          if(ch.audioClip)linkAudioTrack(d,location.track,ch.insert,ch.id)
          else linkInstrumentTrack(d,location.track,ch.insert,ch.id,source.id)
          if(!location.header&&ch.audioClip){
            const id=uid()
            d.clips.push({id,pattern:source.id,start:location.step,track:location.track,length:sourceLength(source,true)})
            if(d.autoCrossfade)refreshFades(d,[],new Set([id]),new Set())
          }
        })
        pickPattern(source.id)
        win.open('playlist')
      } else win.open('rack')
      return
    }
    if(item.group==='Automation') {
      const lane=item.lane
      focusAutomation({target:lane.target,insert:lane.insert})
      if(location&&lane.clips)edit(d=>{
        const row=d.automation.find(l=>l.id===lane.id)!
        row.clips!.push({id:uid(),track:location.track,start:location.step,length:row.points.at(-1)?.step||stepsPerBar(p)})
      })
      win.open('playlist')
      return
    }
    const row=where==='replace'?(into??c):p.channels.find(ch=>ch.id===channel)
    if(item.group==='Effects') {
      apply(item.fx,insert??row?.insert??selected,slot,sound?.kind==='setting'?sound:undefined)
      return
    }
    const {voice}=item
    if(voice==='native'){run('units');return}
    if(voice==='sample'&&!sound){sample(row?.id);return}
    if(voice==='font'){chooseFont();return}
    if(voice==='patcher'){
      if(insert!==undefined)setInsert(insert)
      const field=picker.current!
      attach.current={id:row?.id,slot,mixIndex:insert}
      field.multiple=false
      field.accept='.fst'
      field.click()
      return
    }
    const name=sound?.name??synths.find(([v])=>v===voice)?.[1]??item.name
    if(!sound&&!row&&insert===undefined&&!location&&voice!=='traveller'&&voice!=='granular') {
      if(voice==='drums')addDrums()
      else if(voice==='slicer')addSlicer()
      else add(voice,name)
      return
    }
    if(!row&&p.channels.length>=512){report('This project already has 512 channels.');return}
    const id=row?.id??uid()
    const type=voice==='drums'||voice==='slicer'||voice==='traveller'||voice==='granular'?'sample':voice
    const instrument=location&&p.patterns.length<1024?makePattern(p.patterns.length+1,stepsPerBar(p)):undefined
    edit(d=>{
      const ch=row?makeChannel(type,name,row.insert):addChannel(d,type,name)
      ch.id=id
      if(sound?.kind==='tone')Object.assign(ch,sound.patch())
      if(voice==='traveller')Object.assign(ch,{traveller:defaultTraveller(),attack:0,release:.001})
      if(voice==='granular')Object.assign(ch,{granular:defaultGranular(),attack:0,release:.01})
      if((ch.traveller||ch.granular)&&row?.voice==='sample'&&row.sample)
        Object.assign(ch,{sample:row.sample,duration:row.duration,source:row.source,peaks:row.peaks})
      if(row)replaceInstrument(d,id,ch)
      if(voice==='drums')Object.assign(ch,{drum:createDrumKit(),attack:0,release:.045})
      if(voice==='slicer'){ch.attack=0;ch.release=.008;openSlices(ch,d.bpm)}
      if(insert!==undefined)ch.insert=insert
      if(location) {
        if(instrument)d.patterns.push({...instrument,name:ch.name,color:ch.color})
        linkInstrumentTrack(d,location.track,ch.insert,ch.id,instrument?.id??a.id)
      }
    })
    selectChannel(id)
    if(instrument)selectPattern(instrument.id)
    if(insert!==undefined)setInsert(insert)
    win.open(location?'playlist':'rack')
    if(sound?.kind==='tone'&&!point&&sound.voice!=='sample')t.preview(Object.assign(makeChannel(sound.voice,name,0),sound.patch()))
    if(!point||!location)win.open('sampler')
  }
  async function load(files:File[],action:Attachment={}) {
    if(!files[0])return
    if(files.length===1 && /\.sf2$/i.test(files[0].name)) {
      if(action.id)selectChannel(action.id)
      setFont(files[0]);setLayer('font');return
    }
    await work('Opening '+files[0].name+'…',async signal=>{
      const destination=action.mixIndex!==undefined&&p.inserts[action.mixIndex]?action.mixIndex:selected
      const plan=action.recordPlan
      let preparedPasses:{file:File;complete:boolean}[]|undefined
      if(plan?.routes&&action.location){
        const batch=await prepareMultitrack(p,files[0]!,action.location.step,plan,signal,setTask)
        if(signal.aborted)return
        edit(batch.apply)
        selectChannel(batch.selected.id)
        selectPattern(batch.selected.pattern)
        session.setMode('song')
        win.open('playlist')
        report(batch.tracks.length+' synchronized inputs · '+batch.count+(batch.count===1?' pass':' passes')+' · Grouped on the Playlist')
        return
      }
      if(plan){
        preparedPasses=await splitTake(files[0]!,plan)
        files=preparedPasses.map(row=>row.file)
        if(!files.length)throw new Error('No audio reached the recording range.')
        if(files.length>takeCapacity(p))
          throw new Error('This recording exceeds the project limit. Save the dry WAV in File.')
      }
      if(action.insert&&(!/\.(fsc|mid|midi)$/i.test(files[0]!.name)||files.length!==1))throw new Error('Choose one score or MIDI file.')
      const documents=files.filter(f=>/\.(flp|fsc|fst|orionmix|gmsynth|dmpatch|tbio|mrp|oriondaw|mid|midi|zip|json)$/i.test(f.name)||(!audioExt.test(f.name)&&!f.type.startsWith('audio/')))
      if(documents.length) {
        if(files.length===1&&/\.(?:pyscript|orionscript)$/i.test(files[0]!.name)){
          const script=await scriptLaunchFor(files[0]!)
          if(signal.aborted)return
          if(action.id&&p.channels.some(ch=>ch.id===action.id))selectChannel(action.id)
          setScript(script)
          win.open(!action.id&&isPianoPanel(win.front)?win.front:'piano')
          return
        }
        if(documents.length===files.length && files.every(f=>/\.(fst|orionmix|gmsynth|dmpatch|tbio|mrp)$/i.test(f.name))) {
          if(files.length===1&&/\.(fst|orionmix)$/i.test(files[0]!.name)) {
            const file=files[0]!
            if(file.size>128*1024*1024)throw new Error('Preset exceeds 128 MiB.')
            const bytes=new Uint8Array(await file.arrayBuffer())
            if(signal.aborted)return
            const curve=importAutomationPreset(bytes,file.name)
            if(curve){
              if(action.slot!==undefined)throw new Error('Choose an effect preset for this mixer slot.')
              setCurvePreset({data:curve,location:action.location,target:action.curve??automationFocus??{insert:destination,target:'volume'}})
              setLayer('curve')
              return
            }
            if(action.curve)throw new Error('Choose a supported Automation Clip preset (.fst).')
            const mix=readMixerPreset(bytes,file.name,p.bpm)
            if(mix){
              if(library)await relinkImpulses(mix.state.effects,library)
              if(signal.aborted)return
              showMixer(destination)
              setSlot(null)
              trackState({index:destination,indices:[destination],source:mix})
              return
            }
            const vfxPreset=importVfxPreset(bytes)
            if(signal.aborted)return
            if(vfxPreset) {
              setVfx({file:file.name,data:vfxPreset,channelId:action.id??c.id})
              setLayer('vfx')
              return
            }
            const patch=preparePatcher(bytes,file.name,p,destination,action.id,action.slot)
            if(signal.aborted)return
            if(patch) {
              const {channels,index,apply,warnings}=patch
              if(library&&patch.effects.length){
                const ir=await relinkImpulses(patch.effects,library)
                if(signal.aborted)return
                if(ir.loaded)warnings.push(ir.loaded+' effect samples linked')
              }
              if(library&&channels.some(isMissing)) {
                const match=await linkSources(channels,library.entries,signal,setTask)
                if(signal.aborted)return
                match.apply(channels)
                warnings.push(match.message)
              }
              if(embeddedBytes([...p.channels.filter(ch=>ch.id!==action.id),...channels])>=235*1024*1024)
                throw new Error('This preset would exceed the portable project limit.')
              edit(apply)
              setInsert(index)
              const source=channels[0]
              if(source) {
                selectChannel(source.id)
                setLayerFocus({id:source.id})
                win.open('rack')
                t.preview(source,source.drum?.pads.find(pad=>pad.layers.length)?.pitch??60)
              } else {
                setLayerFocus(undefined)
                win.open('mixer')
              }
              win.open('patch')
              if(!patch.surface)setParameterFocus(undefined)
              if(patch.surface) {
                setParameterFocus({id:'fx:'+patch.surface.insert+':'+patch.surface.slot})
                showMixer(patch.surface.insert)
                setSlot(patch.surface.slot)
              }
              report(warnings.join(' '))
              return
            }
          }
          const {presets,inserts,apply}=await preparePresets(files,p,destination,signal,action.id,action.slot,action.plugin)
          if(signal.aborted)return
          if(library&&inserts.size) {
            await relinkImpulses([...inserts.values()],library)
            if(signal.aborted)return
          }
          if(library&&presets.some(isMissing)) {
            const match=await linkSources(presets,library.entries,signal,setTask)
            if(signal.aborted)return
            match.apply(presets)
            report(match.message)
          }
          if(embeddedBytes([...p.channels.filter(ch=>ch.id!==action.id),...presets])>=235*1024*1024)
            throw new Error('These presets would exceed the portable project limit.')
          edit(apply)
          if(presets[0]) {
            selectChannel(action.id??presets[0].id)
            win.open('rack')
            win.open('sampler')
            if(presets.some(preset=>preset.flex))report('FLEX preset controls loaded. Playback uses Orion tones.')
            else if(presets.some(preset=>preset.additive))report('Converted to Harmonic. Timbre, modulation and effects can sound different.')
            else if(presets.some(preset=>preset.fm))report('Converted to FM Operator. Modulation, filters and effects can sound different.')
            t.preview(presets[0],presets[0].drum?.pads.find(pad=>pad.layers.length)?.pitch??60)
          }
          if(inserts.size) {
            setInsert(destination)
            win.open('mixer')
            setSlot(inserts.keys().next().value??null)
            report('Loaded '+inserts.size+(inserts.size===1?' effect on ':' effects on ')+p.inserts[selected]!.name)
          }
          return
        }
        if(documents.length!==1||(action.id&&!action.insert))throw new Error('Choose one music project or a set of audio files.')
        const {project,warnings,source}=await readProject(documents[0]!)
        if(signal.aborted)return
        if(action.insert) {
          const score=/\.fsc$/i.test(documents[0]!.name)
          const draft=cloneProject(p)
          mergeSequence(draft,project,a.id,action.id??c.id,action.location?.step??t.step,action.location?.track??track(),score)
          edit(d=>Object.assign(d,draft))
          if(score)win.open('piano')
          else {selectPattern(project.patterns[0]!.id);selectChannel(project.channels[0]!.id);win.open('playlist');session.setMode('song')}
          if(warnings.length)report(warnings.join(' '))
          return
        }
        const supplied=fromSelection(files.filter(f=>audioExt.test(f.name)))
        const collection=supplied.entries.length?supplied:library
        const available=collection?.entries
        if(collection&&missingImpulses(project)){
          const impulses=await linkImpulses(project,collection,signal)
          impulses.apply(project)
          warnings.unshift(impulses.message)
        }
        if(available&&project.channels.some(isMissing)) {
          const match=await linkSources(project.channels,available,signal,setTask)
          if(signal.aborted)return
          match.apply(project.channels)
          warnings.unshift(match.message)
        }
        const next=openSession(project)
        if(source)sources.set(next,source)
        await changeProject(next,warnings.join(' '))
        return
      }
      if(files.length+p.channels.length>512&&!action.id)throw new Error('Select fewer samples. A project supports up to 512 channels.')
      if(files.reduce((n,f)=>n+f.size,0)>140*1024*1024)throw new Error('Import fewer than 140 MiB of samples at once.')
      const prepared:{audio:Sample;id:string;pattern:string}[]=[]
      for(const f of files){
        if(signal.aborted)return
        setTask((plan?.print?'Printing effects · ':'Decoding ')+f.name+'…')
        const file=plan?.print?await printCapture(p,plan.print,f,action.location!.step,signal):f
        prepared.push({audio:await prepareAudio(file),id:uid(),pattern:uid()})
      }
      if(signal.aborted)return
      const size=embeddedBytes(p.channels.filter(ch=>ch.id!==action.id))+prepared.reduce((n,o)=>n+o.audio.sample.length,0)
      if(size>=235*1024*1024)throw new Error('Sample data would exceed the portable project limit.')
      const {location,id}=action
      if(id) {
        const source=p.channels.find(ch=>ch.id===id)
        if(!source)throw new Error('The selected channel has been removed.')
        const ch={...source}
        setSample(ch,prepared[0]!.audio, !action.edited)
        if(source.slices)updateSlices(source,ch,!!action.edited)
        if(action.edited&&source.voice!=='sample'){ch.tune=0;ch.attack=0;ch.cutoff=20000}
        edit(d=>{
          d.channels[d.channels.findIndex(c=>c.id===id)]=ch
          if(source.audioClip)refreshAudioClips(d,source,ch)
        })
        selectChannel(id)
        t.preview(ch)
      } else {
        if(location&&p.patterns.length+prepared.length>1024)throw new Error('This would exceed 1,024 patterns.')
        const lastFull=preparedPasses?.map(row=>row.complete).lastIndexOf(true)??-1
        const selected=prepared[Math.max(0,lastFull)]!
        edit(d=>{
          const index=d.clips.length
          let bus=action.recordBus
          if(plan?.print)bus=d.inserts[plan.print]?.route??0
          prepared.forEach(({audio,id,pattern},i)=>{
            let row=location&&Math.min(499,location.track+(plan?0:i))
            if(location&&action.recordBus!==undefined&&!plan?.print) {
              const clock=tempoMap(d)
              const span=clock.step(clock.time(location.step)+audio.duration)-location.step
              row=recordingTrack(d,action.recordBus,location.step,span)??row
            }
            const ch=placeAudio(d,audio,location&&row!==undefined?{step:location.step,track:row}:undefined,id,pattern)
            if(plan&&bus===undefined)bus=ch.insert
            if(bus!==undefined&&d.inserts[bus])ch.insert=bus
            if(plan?.region&&preparedPasses?.[i]?.complete) {
              // Whole passes are grid-exact even at noninteger frames per bar.
              const length=plan.region.end-plan.region.start
              const take=d.patterns.at(-1)!
              take.length=Math.ceil(length)
              take.notes[0]!.length=length
              d.clips.at(-1)!.length=length
            }
            if(location?.header&&row!==undefined&&!d.tracks?.[row]?.mode)linkAudioTrack(d,row,ch.insert,ch.id)
          })
          if(plan?.mode==='passes'&&prepared.length>1)arrangeTakes(d,d.clips.slice(index),d.clips[index+Math.max(0,lastFull)])
          else if(location&&d.autoCrossfade)refreshFades(d,[],new Set(d.clips.slice(index).map(c=>c.id)),new Set())
        })
        if(plan?.mode==='passes'&&prepared.length>1)report(prepared.length+' takes recorded · Take '+(Math.max(0,lastFull)+1)+' is active')
        selectChannel(selected.id)
        if(location){selectPattern(selected.pattern);win.open('playlist');session.setMode('song')}
        else if(action.wave){
          const source=makeChannel('sample',selected.audio.filename,0)
          source.id=selected.id
          setSample(source,selected.audio,true)
          editAudio(source)
        } else {win.open('rack');if(prepared.length===1)win.open('sampler')}
      }
      if(action.edited)setLayer(null)
    })
  }
  function relink(collection=library) {
    if(!collection){openLibrary(false,true);return}
    void work('Finding samples…',async signal=>{
      const result=await linkSources(p.channels,collection.entries,signal,setTask)
      if(signal.aborted)return
      const impulses=await linkImpulses(p,collection,signal)
      if(result.linked||impulses.loaded)edit(d=>{
        result.apply(d.channels)
        impulses.apply(d)
      })
      report([result.message,impulses.message].filter(Boolean).join(' · '))
    })
  }
  function useCollection(collection:Library) {
    audition.current?.abort()
    setLibrary(collection)
    setPreview(undefined)
    if(!win.browser)win.toggleBrowser()
    if(findAfterScan.current&&(p.channels.some(isMissing)||missingImpulses(p)))relink(collection)
    else report(collection.entries.length+' files available in '+collection.name+(collection.truncated?' · Showing the first 32,000 files':''))
    findAfterScan.current=false
  }
  function openLibrary(factory=false,find=false) {
    findAfterScan.current=find
    if(!nativeLibrary){folder.current?.click();return}
    void chooseLibrary(factory).then(collection=>{
      if(mounted.current&&collection)useCollection(collection)
    }).catch(e=>report(errorText(e)))
  }
  function openScorePreset(section:ScoreFile['section'],file:File) {
    setPreview(undefined)
    setScorePreset({section,file})
    win.open(isPianoPanel(win.front)?win.front:'piano')
  }
  function dropScorePreset(target:Element|null,files:File[]){
    const widget=scoreWidget(target)
    if(widget&&files.length===1&&/\.fsc$/i.test(files[0]!.name)){
      openScorePreset(widget,files[0]!)
      return true
    }
  }
  function activate(index:number,action:LibraryAction,where:Attachment={}) {
    const entry=library?.entries[index]
    if(!entry)return
    audition.current?.abort()
    const controller=new AbortController()
    audition.current=controller
    void entry.file().then(async file=>{
      if(!mounted.current||controller.signal.aborted)return
      if(action==='scales'||action==='stamps')return openScorePreset(action,file)
      if(action!=='preview'&&action!=='full'&&action!=='target') {
        setPreview(undefined)
        await load([file],{id:action==='replace'?c.id:undefined,insert:action==='insert',wave:action==='edit',...where})
        return
      }
      const result=await filePreview(index,file,p,controller.signal,action!=='preview',action==='target'?c:undefined)
      if(!mounted.current||controller.signal.aborted)return
      setPreview(result)
    }).catch(e=>{if(!controller.signal.aborted)report(errorText(e))})
  }
  useFileDropZone(root,'daw',e=>{
    setDrop(e.type==='enter')
    if(e.type!=='drop')return
    const point=e.point
    const location=point?playlistDropAt(point.x,point.y,session.snap):null
    const target=point?document.elementFromPoint(point.x,point.y):null
    const id=target?.closest<HTMLElement>('[data-daw-channel]')?.dataset.dawChannel
    if(e.paths.length>512){report('Drop up to 512 files.');return}
    void (async()=>{
      const files:File[]=[]
      let size=0
      for(const path of e.paths) {
        if(!mounted.current)return
        const file=await fromPath(path)
        size+=file.size
        if(size>256*1024*1024)throw new Error('Drop up to 256 MiB of files at once.')
        files.push(file)
      }
      if(!mounted.current||drumDrop(target,files)||dropScorePreset(target,files)||point&&routePianoDrop(files,point.x,point.y))return
      await load(files,{location:location??undefined,id,...dropSlot(target)})
    })().catch(e=>report(errorText(e)))
  })
  const save=(kind:ExportType,channelId=c.id)=>{
    void work('Preparing '+kind.toUpperCase()+'…',async signal=>{
      // A user can immediately reload after seeing the download. Commit
      // this revision before delivering it, even inside the autosave delay.
      // A local storage failure must still allow an external backup.
      if(kind==='oriondaw')await session.flush().catch(()=>{})
      const ok=await exportProject(kind,p,session.mode,a.id,channelId,tail,setTask,signal,t.range)
      if(ok)report(kind==='oriondaw'?'Project saved':'Exported '+kind.toUpperCase())
    })
  }
  function run(command:Command) {
    if(task)return
    switch(command) {
      case 'new':fromTemplate();break
      case 'templates':case 'saveTemplate':setLayer(command);break
      case 'demo':void work('Opening demo…',()=>changeProject(openSession(demoProject())));break
      case 'open':openFiles();break
      case 'sequence':openFiles(false,undefined,true);break
      case 'folder':openLibrary();break
      case 'factory':openLibrary(true);break
      case 'relink':relink();break
      case 'save':save('oriondaw');break
      case 'events':openEvents();break
      case 'sourcePreset':setLayer('sourcePreset');break
      case 'saveOriginal':if(original)setLayer('original');break
      case 'wav':case 'stems':case 'fsc':case 'dmpatch':case 'tbio':case 'fst':save(command);break
      case 'midi':save('mid');break
      case 'zip':case 'flp':setFormat(command);setLayer('exchange');break
      case 'sample':sample();break
      case 'duplicate':popup.rename({title:'Save as local copy',value:p.name+' copy',save:name=>{
        void work('Creating project copy…',()=>changeProject(openSession({...cloneProject(p),name})))
      }});break
      case 'rename':popup.rename({title:'Project name',value:p.name,save:name=>edit(d=>{d.name=name})});break
      case 'panic':
        if(input.recording)input.finish()
        if(input.preparing)input.cancelPreparation()
        mapping.cancel()
        surface.performance.current?.stop()
        input.releaseMidi()
        t.stop()
        report('Stopped playback and released held notes')
        break
      case 'midiSurface':
        if(input.recording||input.waiting||input.preparing||t.pendingInput){report('Finish the current take before configuring MIDI.');break}
        mapping.cancel();report('');setLayer('midiSurface');break
      case 'multilink':
        if(input.recording||input.waiting||input.preparing||t.playing&&t.armed){report('Finish recording before linking controllers.');break}
        mapping.multilink();break
      case 'midiIn':if(input.midi||!mapping.batch)mapping.cancel();void input.toggleMidi();break
      case 'audioIn':
        if(input.recording)void input.record()
        else if(input.preparing)input.cancelPreparation()
        else if(!input.waiting) {
          if(!takeCapacity(p))report('Free up a channel, pattern, note and Playlist clip before recording.')
          else setLayer('record')
        }
        break
      case 'saveTake':
        if(input.lastTake)void work('Saving recording…',async signal=>{
          const file=input.lastTake!
          const data=input.lastRoutes?await inputArchive(file,input.lastRoutes,signal):file
          if(!signal.aborted&&await writeExport(file.name.slice(0,-4),input.lastRoutes?'zip':'wav',data))report('Saved recording')
        })
        break
      case 'audioEdit':editAudio(c);break
      case 'render':setLayer('render');break
      case 'units':
        if(input.recording||input.waiting){report('Finish recording before opening native plugins.');break}
        setNativeWindow({channel:c.id,target:nativeTarget(p,c.id)})
        setLayer('units')
        break
      case 'help':popup.message('Orion DAW shortcuts',help);break
      case 'undo':session.undo();break
      case 'redo':session.redo();break
      case 'rack':case 'piano':case 'mixer':case 'playlist':case 'patch':case 'live':win.toggle(command);break
      case 'browser':win.toggleBrowser();break
      case 'arrange':win.arrange();break
      case 'tail':setTail(!tail);break
      case 'projects':case 'notes':case 'picker':case 'projectPicker':case 'keyboard':case 'score':setLayer(command);break
    }
  }
  useEffect(()=>{
    if(!focused)return
    const key=(e:KeyboardEvent)=>{
      if(e.defaultPrevented||e.isComposing||document.querySelector('dialog[open]'))return
      const k=e.key.toLowerCase()
      if(layer==='units'&&!task&&!popupLayer){
        if(k==='escape'&&nativeBlocked&&root.current?.querySelector('.dw-unit-review'))return
        if(monitorKey(e)>=0&&root.current?.querySelector(monitorSelector))return
        if(k!=='escape'&&(e.target as Element)?.closest?.('.dw-unit input,.dw-unit textarea,.dw-unit select'))return
        if((k==='enter'||k===' ')&&(e.target as Element)?.closest?.('.dw-unit button'))return
      }
      if(k==='escape'&&(popupLayer||layer||task||mapping.learning)) {
        if(popupLayer)close()
        else if(task)cancel.current?.abort()
        else if(mapping.learning)mapping.cancel()
        else if(layer==='edison'&&edisonDismiss.current){if(!e.repeat)edisonDismiss.current()}
        else if(layer!=='wave'&&layer!=='events'){if(layer==='mixerState')setMixState(undefined);setLayer(null)}
        if(layer!=='wave'&&layer!=='events'||popupLayer){e.preventDefault();e.stopImmediatePropagation()}
        return
      }
      if(!enabled)return
      if(k==='escape'&&(t.pendingInput||input.preparing)){
        if(input.preparing)input.cancelPreparation()
        else t.trigger.cancel()
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }
      const target=e.target as HTMLElement|null
      if(target?.closest?.('.dw-browser')&&(k==='f3'||k==='escape'||k==='enter'||k.startsWith('arrow')))return
      if(target?.closest?.('input:not([type=range]),textarea,[contenteditable=true]'))return
      if(target&&target!==document.body&&target!==document.documentElement&&target.nodeType===1&&!root.current?.contains(target)) {
        if(target.closest?.('[role=dialog],[role=menu],.ot-spotlight,.ot-rosie-panel'))return
      }
      const mod=e.metaKey||e.ctrlKey
      if(e.ctrlKey&&!e.altKey&&!e.shiftKey&&!e.metaKey&&k==='h'){
        e.preventDefault()
        e.stopImmediatePropagation()
        if(!e.repeat)run('panic')
        return
      }
      if(win.front==='mixer'&&(k==='f2'||mod&&e.shiftKey&&!e.altKey&&k==='s'&&slot===null))return
      if(mod&&e.altKey&&(k==='y'||e.code==='KeyY')&&isPianoPanel(win.front))return
      if(performing&&!t.pendingInput&&!mod&&!/^f\d+$/.test(k))return
      if(win.front==='rack'&&rackCommands.current?.key(e,t.typing)){
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }
      const pitches=t.typing?keyChord(e.code,t.keyboard,c):undefined
      const command:Command|undefined=mod?
        ({o:'open',s:'save',n:'new',f8:'projectPicker',r:e.shiftKey?'render':'wav',z:e.shiftKey?'redo':'undo',y:'redo'} as Record<string,Command>)[k]:
        ({f1:'help',f5:e.altKey?'live':'playlist',f6:'rack',f7:'piano',f8:e.altKey?'browser':'picker',f9:'mixer',f10:'patch',f11:'notes'} as Record<string,Command>)[k]
      if(mod&&k==='f'||!mod&&k==='f3') {
        if(!win.browser)win.toggleBrowser()
        requestAnimationFrame(()=>{
          const box=root.current?.querySelector<HTMLInputElement>('.dw-search input')
          box?.focus()
          if(k==='f3')box?.dispatchEvent(new KeyboardEvent('keydown',{key:'F3',shiftKey:e.shiftKey,bubbles:true}))
          else box?.select()
        })
      }
      else if(mod&&k==='p'&&!e.shiftKey&&(win.front==='playlist'||win.front==='live')){
        if(win.front==='live'){win.close('live');win.open('playlist')}
        else win.open('live')
      }
      else if(patternKey(e,session,t,win,popup)){ /* handled */ }
      else if(command)run(command)
      else if(mod&&k==='j'&&!e.altKey&&!e.shiftKey){if(!e.repeat)run('multilink')}
      else if(mod&&k==='k'&&!e.shiftKey){win.open('rack');setGraph(v=>!v)}
      else if(mod&&k==='t')t.setTyping(!t.typing)
      else if(mod&&k==='i'&&!e.altKey&&!e.shiftKey&&!(isPianoPanel(win.front)&&root.current?.querySelector('.daw-event-graph'))){
        if(!e.repeat)t.toggleWait()
      }
      else if(mod)return
      else if(!e.altKey&&t.stepEdit&&!t.playing&&(e.code==='NumpadMultiply'||e.code==='NumpadDivide'||k==='*'||k==='/'&&!t.typing)) {
        t.stepAdvance(k==='*'||e.code==='NumpadMultiply'?1:-1)
      }
      else if(k===' '||k==='0'&&!t.typing) {
        if(!e.repeat){
          if(input.recording){input.finish();t.stop()}
          else if(input.preparing)input.cancelPreparation()
          else if(k==='0')t.stop()
          else t.toggle()
        }
      } else if(pitches!==undefined&&!e.altKey){
        if(!e.repeat)t.keyDown('key'+e.code,pitches,t.keyboard.velocity/127)
      } else if(k==='r'&&!e.altKey&&!e.shiftKey){t.arm(!t.armed);if(!t.armed&&t.recordOptions.filter!=='automation')t.setTyping(true)}
      else if(k==='l'&&!e.altKey)t.seek(0,session.mode==='pattern'?'song':'pattern')
      else return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    const up=(e:KeyboardEvent)=>t.keyUp('key'+e.code)
    const action=(e:Event)=>{if(enabled)run((e as CustomEvent<Command>).detail)}
    window.addEventListener('orion:daw',action)
    window.addEventListener('keydown',key,true)
    window.addEventListener('keyup',up,true)
    return ()=>{
      window.removeEventListener('orion:daw',action)
      window.removeEventListener('keydown',key,true)
      window.removeEventListener('keyup',up,true)
    }
  })
  function armInputs(inserts:number[]) {
    if(input.waiting||input.recording){report('Finish the current take before changing the recording route.');return}
    if(inserts.length>16){report('Arm up to 16 discrete recording inputs.');return}
    setRecordBuses(inserts)
  }
  function armInput(bus:number|undefined) {
    if(input.waiting||input.recording){report('Finish the current take before changing the recording route.');return}
    armBus(bus)
  }
  const editor={
    projectId:initial.id,pickerPattern,openProjectPicker:()=>run('projectPicker'),
    openPerformance:(ids?:string[],together=false)=>{
      setLiveRequest(ids?{ids,together}:undefined)
      win.open('live')
    },
    openEvents,openMixer:showMixer,recordBus,recordBuses,armMany:armInputs,armBus:armInput,recording:input.recording||input.waiting,
    recordTrack:(_row:number,bus:number)=>{
      if(input.waiting||input.recording)return
      if(!recordBuses.includes(bus))armInput(bus)
      run('audioIn')
    },
    incomingScript,receivedScript:()=>setScript(undefined),
    scorePreset,receivedPreset:()=>setScorePreset(undefined),
    setMidiScale:t.setMidiScale,setStepGrid:t.setStepGrid,
    importScore:()=>openFiles(false,undefined,true),exportScore:()=>save('fsc'),
    runEditorJob:(label:string,job:(signal:AbortSignal,status:(message:string)=>void)=>Promise<void>)=>{void work(label,signal=>job(signal,setTask))},
    stopTransport:t.stop,
    playEditor:(mode:typeof session.mode)=>{if(t.playing&&mode===session.mode)t.stop(true);else void t.play(mode===session.mode?t.step:0,mode)},
    onArrangementChange:()=>{if(session.mode==='song')t.stop();focusAutomation(undefined)},
    curvePreset:(target:Target,save:boolean)=>{
      if(save){
        setCurvePreset({target})
        setLayer('curve')
      }else{
        attach.current={curve:target}
        const field=picker.current!
        field.accept='.fst'
        field.multiple=false
        field.click()
      }
    },
    automationFocus,project:p,pattern:a,channel:c,edit,mode:session.mode,cursor:t.cursor,playing:t.playing,snap:session.snap,
    setRange:t.setRange,setSnap:session.setSnap,selectPattern,selectChannel,openPiano,seek:t.seek,
    openChannel:(id:string)=>{selectChannel(id);win.open('sampler')},
    previewChannel:t.preview,openWave:editAudio,openLayers:(id:string)=>{setParameterFocus(undefined);setLayerFocus({id});win.open('patch')},
    preview:(pitch:number,velocity?:number,length?:number,signal?:AbortSignal,color?:number)=>t.preview(c,pitch,velocity,length,signal,color),
    audioDrop:(files:File[],track:number,step:number,header?:boolean)=>{void load(files,{location:{track,step,header}})},
  }
  return <PopupContext.Provider value={popup}>
    <div ref={root} className="daw" onContextMenu={e=>e.preventDefault()}
      onPointerOver={e=>setHint((e.target as HTMLElement).closest<HTMLElement>('[title]')?.title??'')}
      onDragOver={e=>{if(e.dataTransfer.types.some(t=>['Files',libraryTransfer,soundTransfer,'application/x-daw-effect','application/x-daw-voice'].includes(t)))e.preventDefault()}}
      onDrop={e=>{
        e.preventDefault()
        const point={x:e.clientX,y:e.clientY}
        const soundId=e.dataTransfer.getData(soundTransfer)
        const pluginId=e.dataTransfer.getData('application/x-daw-voice')||e.dataTransfer.getData('application/x-daw-effect')
        const fileId=e.dataTransfer.getData(libraryTransfer)
        if(fileId!==''){
          const index=Number(fileId)
          const entry=library?.entries[index]
          if(!entry)return
          const pad=(e.target as HTMLElement).closest('[data-daw-pad]')
          if(pad) {
            void entry.file().then(file=>drumDrop(pad,[file])).catch(e=>report(errorText(e)))
            return
          }
          const id=(e.target as HTMLElement).closest<HTMLElement>('[data-daw-channel]')?.dataset.dawChannel
          const location=playlistDropAt(e.clientX,e.clientY,session.snap)??undefined
          const score=/\.(mid|midi|fsc)$/i.test(entry.name)
          const widget=scoreWidget(e.target as Element)
          if(widget&&/\.fsc$/i.test(entry.name))return activate(index,widget)
          if(id&&score)selectChannel(id)
          activate(index,score?'insert':'use',{id,location,...dropSlot(e.target as Element)})
        }
        else if(soundId){
          const sound=soundById(soundId)
          if(sound)useSound(sound,point)
        }
        else if(pluginId){
          const entry=plugins(nativeHost).find(row=>row.id===pluginId)
          if(entry)pickItem(entry,point)
        }
        else if(e.dataTransfer.files.length) {
          const id=(e.target as HTMLElement).closest<HTMLElement>('[data-daw-channel]')?.dataset.dawChannel
          const files=Array.from(e.dataTransfer.files)
          if(!dropScorePreset(e.target as Element,files))void load(files,{id,...dropSlot(e.target as Element)})
        }
      }}>
      <Toolbar externalBpm={surface.clock.bpm} clockStatus={surface.clock.connection&&'Clock '+surface.clock.direction+' · '+surface.clock.status} macros={()=>projectMacros({project:p,edit,rack:rackCommands.current,showRack:()=>win.open('rack'),report,
          busy:input.waiting||input.recording||input.preparing||!!t.pendingInput||t.playing&&t.armed})}
        linkActions={mapping.actions} rack={cmd=>rackCommands.current?.run(cmd)} original={!!original} controls={controls} session={session} transport={t} win={win} run={run} add={addMenu} hint={hint} tail={tail} midi={input.midi}
        hasTake={input.lastRoutes?'multi':!!input.lastTake} recording={input.recording||input.preparing} finish={input.preparing?input.cancelPreparation:input.finish} visible={visible}/>
      <div className="dw-work">
        {win.browser&&<Browser project={p} player={t.audio} recent={recent} width={win.width} setWidth={win.setWidth} hide={win.toggleBrowser}
          preview={t.preview} add={add} chooseChannel={id=>{selectChannel(id);win.open('rack')}} choosePattern={id=>{selectPattern(id);win.open('rack')}}
          chooseProject={chooseProject} apply={apply} sample={()=>sample()} open={()=>run('open')} demo={()=>run('demo')} replace={replace}
          useSound={useSound} libraries={libraries} switchLibrary={useCollection} pickItem={pickItem}
          showProjects={()=>run('projects')} loadFolder={openLibrary} library={library} activate={activate} relink={()=>relink()} libraryPreview={libraryPreview}/>}
        <div className="dw-stage" ref={win.ref}
          onPointerDown={e=>{if(e.button===3&&e.target===e.currentTarget&&enabled){e.preventDefault();run('projectPicker')}}}
          onAuxClick={e=>{if(e.button===3)e.preventDefault()}}>
          {!win.order.length&&<div className="dw-welcome"><AudioLines size={72}/><button onClick={win.arrange}>Arrange windows</button></div>}
          <Frame id="playlist" win={win} subtitle={'Arrangement · '+a.name} icon={<ListMusic size={14}/>}>
            <Timeline {...editor} range={t.songRange} active={enabled&&win.front==='playlist'}/>
          </Frame>
          <PianoWindows Timeline={Timeline} editor={{...editor,range:t.patternRange}} win={win} enabled={enabled}/>
          <Rack stopTransport={t.stop} recording={input.recording||input.waiting||input.preparing||!!t.pendingInput||t.playing&&t.armed}
            wrapper={wrapper} commands={rackCommands} snap={session.snap} selectPattern={selectPattern} restretch={()=>t.audio.restretch()} report={report}
            graph={graph} setGraph={setGraph} openLayers={id=>{setParameterFocus(undefined);setLayerFocus({id});win.open('patch')}} controls={controls} project={p} pattern={a} channel={c} edit={edit} win={win} cursor={t.cursor} mode={session.mode} playing={t.playing} selectChannel={selectChannel}
            preview={t.preview} showMixer={showMixer} add={addMenu} replace={replace} sample={sample} playPattern={()=>t.playing&&session.mode==='pattern'?t.stop():t.play(0,'pattern')}/>
          <Mixer wrapper={wrapper} remote={surface.mixer} onEditor={openEdison} trackState={trackState} editAudio={editAudio} enabled={enabled} rackCommands={rackCommands} library={library} openNativeFx={nativeHost?openNativeFx:undefined} recordBus={recordBus} armed={recordBuses} armMany={armInputs} arm={armInput} record={()=>run('audioIn')}
            typing={t.typing} recording={input.recording||input.waiting} render={ids=>{
              const range=session.mode==='pattern'?t.patternRange:t.songRange
              void work('Rendering mixer tracks…',async signal=>{
                const saved=await renderFile(p,session.mode,a.id,range,{...renderDefaults,split:true},signal,setTask,ids)
                if(saved)report('Exported mixer audio')
              })
            }}
            openPreset={openMixerPreset} savePreset={fx=>void work('Exporting effect…',async()=>{
            if(await saveMixerPreset(fx,p.bpm))report('Saved '+effects[fx.type]+' preset')
          })} editing={slot} setEditing={setSlot} win={win} project={p} edit={edit} index={selected} select={setInsert} audio={t.audio} controls={controls} visible={visible} current={c.id}/>
          <Frame id="live" win={win} icon={<Grid3X3 size={14}/>} subtitle={p.name}>
            <LivePanel surface={surface.performance} padMap={surface.active?surface.profile.pads:undefined} project={p} projectId={initial.id} edit={edit} active={performing} visible={visible&&!task}
              request={liveRequest} received={()=>setLiveRequest(undefined)}
              stopTransport={t.stop} playing={t.playing} showPlaylist={()=>{session.setMode('song');win.open('playlist')}}/>
          </Frame>
          <Frame id="patch" win={win} icon={<Network size={14}/>} subtitle={p.name}>
            <PatchBay parameterFocus={parameterFocus} link={req=>{setRequest(req);setLayer('controller')}} layerFocus={layerFocus} project={p} projectId={initial.id} edit={edit} channelId={c.id} selectChannel={selectChannel}
              openChannel={id=>{selectChannel(id);win.open('sampler')}}
              openMixer={(i,slot)=>{
                showMixer(i)
                if(slot!==undefined) {
                  if(p.inserts[i]?.effects[slot]?.native)openNativeFx(slot,i)
                  else setSlot(slot)
                }
              }} preview={t.preview} audio={t.audio} playing={visible&&t.playing}/>
          </Frame>
          {win.order.includes('sampler')&&<Sampler wrapper={wrapper} pattern={a} onPattern={id=>{selectPattern(id);session.setMode('pattern')}} openPiano={openPiano} controls={controls} key={c.id} project={p} win={win} bpm={p.bpm} channel={c} edit={edit} transport={t} sample={sample}
            replace={replace} mixer={showMixer} editSample={editAudio}
            openNative={nativeLibrary&&/Mac/i.test(navigator.platform)?()=>run('units'):undefined}/>}
        </div>
      </div>
      <input type="file" ref={picker} hidden onChange={e=>{void load(Array.from(e.target.files??[]),attach.current);e.target.value=''}}/>
      <input type="file" ref={folder} hidden multiple {...{webkitdirectory:''}} onChange={e=>{
        if(e.target.files?.length)useCollection(fromSelection(Array.from(e.target.files)))
        e.target.value=''
      }}/>
      {layer==='pluginParameters'&&parameterRequest&&<WrapperParameters project={p} controls={controls} request={parameterRequest}
        close={()=>setLayer(null)} link={targets=>{setLayer(null);mapping.multilink(targets)}}
        clips={targets=>{setLayer(null);mapping.makeClips(targets)}}
        init={targets=>{setLayer(null);mapping.initTargets(targets)}}/>}
      {layer==='midiSurface'&&<MidiSurfacePanel message={alert} surface={surface} session={session} midi={input.midi} toggle={input.toggleMidi}
        close={()=>setLayer(null)} batch={()=>{setLayer(null);run('multilink')}}/>}
      {layer==='controller'&&request&&<ControllerLink project={p} edit={edit} request={request} close={()=>setLayer(null)}
        open={(i,slot)=>{showMixer(i);setSlot(slot)}}/>}
      {layer==='notes'&&<Dialog title="Project info" close={()=>setLayer(null)}>
        <div className="dw-summary">{p.name} · {p.channels.length} channels · {p.clips.length} clips</div>
        <label className="dw-project-timebase">Timebase
          <select aria-label="Project timebase" value={p.ppq??960} onChange={e=>{
            const ppq=Number(e.target.value)
            edit(d=>{d.ppq=ppq})
          }}>
            {[...new Set([...flTimebases,p.ppq??960])].sort((a,b)=>a-b).map(n=><option key={n} value={n}>{n} PPQ</option>)}
          </select>
          <span>{(60000/p.bpm/(p.ppq??960)).toFixed(2)} ms per tick</span>
        </label>
        <textarea autoFocus aria-label="Project notes" className="dw-field" placeholder="Project notes" value={p.notes??''} maxLength={50000}
          onChange={e=>{const notes=e.target.value;edit(d=>{d.notes=notes},'notes')}}/>
      </Dialog>}
      {(layer==='templates'||layer==='saveTemplate')&&<ProjectTemplates project={p} saving={layer==='saveTemplate'}
        close={()=>setLayer(null)} library={library} browse={openLibrary} launch={row=>{
          if(row.libraryIndex!==undefined){setLayer(null);activate(row.libraryIndex,'use')}
          else fromTemplate(row.id)
        }}/>}
      {(layer==='picker'||layer==='projectPicker')&&<Picker project={p} native={nativeHost} key={layer}
        player={input.recording||input.waiting||!visible?undefined:t.audio}
        projectMode={layer==='projectPicker'} close={()=>setLayer(null)} choose={pickItem}
        switchMode={()=>setLayer(layer==='picker'?'projectPicker':'picker')}/>}
      {layer==='keyboard'&&<KeyboardPanel session={session} t={t} close={()=>setLayer(null)}/>}
      {layer==='score'&&<ScorePanel session={session} t={t} close={()=>setLayer(null)} open={()=>{setLayer(null);win.open('piano')}}/>}
      {layer==='projects'&&<ProjectFiles current={initial.id} name={p.name} close={()=>setLayer(null)}
        save={session.version} open={row=>void work('Restoring local project…',async()=>{
          const data=await restore(row.id)
          await changeProject(row.parent?{...data,id:uid(),project:{...data.project,name:data.project.name+' (restored)'}}:data,
            row.parent?'Version opened as a new copy.':'')
        })}/>}
      {layer==='record'&&<RecordPanel waitForInput={t.waitForInput} beats={t.countIn} bar={p.signature?.numerator??4} close={()=>setLayer(null)}
        project={p} step={t.step} range={t.songRange} loop={t.loop} bus={recordBus} armed={recordBuses} last={lastRoutes.current} arm={armBus} start={settings=>{
        setLayer(null)
        const routes=settings.plan.routes
        if(routes){
          lastRoutes.current={device:settings.device,routes}
          setRecordBuses(routes.map(r=>r.bus))
        }else armBus(recordBus)
        captureBus.current=recordBus
        t.setCountIn(settings.beats)
        void input.record(settings)
      }}/>}
      {layer==='mixerState'&&mixState&&<MixerStates project={p} request={mixState} edit={edit} close={()=>{setLayer(null);setMixState(undefined)}}/>}
      {layer==='curve'&&curvePreset&&<AutomationPresetDialog request={curvePreset} project={p} edit={edit} range={t.songRange}
        focus={target=>{focusAutomation(target);win.open('playlist')}}
        close={()=>{setLayer(null);setCurvePreset(undefined)}}/>}
      {layer==='vfx'&&vfx&&<VfxImportDialog {...vfx} project={p} edit={edit} close={()=>{setLayer(null);setVfx(undefined)}}
        openLayers={id=>{selectChannel(id);setParameterFocus(undefined);setLayerFocus({id});win.open('patch')}}/>}
      {layer==='events'&&<EventEditor session={session} transport={t} {...eventFocus} close={()=>setLayer(null)}/>}
      {layer==='sourcePreset'&&<FlPresetManager source={original} project={p} channelId={session.channel.id} onClose={()=>setLayer(null)}/>}
      {layer==='original'&&original&&<OriginalFlp source={original} project={p} close={()=>setLayer(null)} save={()=>{
        setLayer(null)
        void work('Writing edited FLP…',async signal=>{
          const bytes=exportFlEdits(original,p)
          const name=original.filename.replace(/\.flp$/i,'').slice(0,105)+' - Orion edit'
          signal.throwIfAborted()
          if(await writeExport(name,'flp',new Blob([Uint8Array.from(bytes)]),true))report('Saved an edited copy of '+original.filename)
        })
      }}/>}
      {layer==='exchange'&&<Dialog title="Export FL score · Beta" close={()=>setLayer(null)}>
        <p>This writes notes, Playlist data, mixer routing, supported automation clips and approximate 3x Osc and FPC settings.</p>
        {format!=='zip'&&<p>FM Operator channels become editable Sytrus patches. Check modulation and envelopes in FL Studio.</p>}
        {p.channels.some(c=>c.slices)&&<p>Slice markers are preserved. Standalone FLP and FST files need the original sample. A ZIP bundles the audio.</p>}
        {p.channels.some(c=>c.font||c.directWave)&&<p>Linked multisamples and compatible SoundFonts use DirectWave. Check envelopes, loops and velocity layers in FL Studio.</p>}
        <p>{format==='zip'?'The ZIP includes embedded audio and one sampled root note for other playable generators. Check pitch range and mix in FL Studio.':'External audio files are omitted. Relink samples, reassign other instruments and check the mix in FL Studio.'}</p>
        <ExportMixerNote project={p}/>
        <p>Unsupported automation is omitted. Save an Orion DAW project to keep the full session.</p>
        <div className="dw-actions"><button onClick={()=>setLayer(null)}>Cancel</button><button onClick={()=>{setLayer(null);save(format)}}>Export {format.toUpperCase()}</button></div>
      </Dialog>}
      {layer==='font'&&font&&<SoundFontBrowser file={font} project={p} channelId={c.id}
        onClose={()=>{setLayer(null);setFont(undefined)}} onPreview={t.preview}
        onApply={changes=>{
          edit(d=>d.channels.forEach(ch=>{const patch=changes.get(ch.id);if(patch)Object.assign(ch,patch)}))
          win.open('rack')
          report(changes.size+' SoundFont assignments applied')
        }}
        onAdd={channel=>{
          const id=uid()
          edit(d=>{
            const target=addChannel(d,channel.voice,channel.name)
            Object.assign(target,channel,{id,insert:target.insert})
          })
          selectChannel(id)
          win.open('rack')
        }}/>}
      {layer==='render'&&<BouncePanel session={session} transport={t} options={exportOptions} setOptions={setExportOptions}
        close={()=>setLayer(null)} run={(mode,range)=>{
          setLayer(null)
          void work('Preparing audio…',async signal=>{
            const saved=await renderFile(p,mode,a.id,range,exportOptions,signal,setTask)
            if(saved)report(exportOptions.split?'Exported mixer tracks as ZIP':'Exported '+exportOptions.format.toUpperCase())
          })
        }}/>}
      {layer==='units'&&nativeChannel&&<UnitBrowser controls={controls} key={nativeWindow?.target}
        focused={focused&&!popupLayer&&!task} onBlocked={setNativeBlocked}
        transport={{playing:t.playing,recording:t.armed,play:t.toggle,stop:()=>t.stop(),record:()=>t.arm(!t.armed)}}
        slot={nativeSlot?.slot} insertIndex={nativeSlot?.insert} project={p} pattern={a} channel={nativeChannel} edit={edit} close={()=>setLayer(null)}
        native={nativeInstrument} original={original}
        effect={nativeSlot?p.inserts[nativeSlot.insert]?.effects[nativeSlot.slot]?.native:undefined}
        insertEffect={nativeSlot?installNativeFx:undefined}
        capture={patch=>{
          const id=uid()
          edit(d=>Object.assign(addChannel(d,'sample',patch.preset),fontChannel(patch,patch.preset),{id}))
          selectChannel(id)
          win.open('rack')
          report('Captured '+patch.preset+' · '+patch.samples.length+' samples')
        }}
        selectChannel={id=>{selectChannel(id);win.open('rack')}} selectPattern={id=>{selectPattern(id);session.setMode('pattern')}}/>}
      {layer==='edison'&&edison&&p.inserts[edison.insert]&&<EdisonPanel session={session} transport={t} target={edison} dismiss={edisonDismiss}
        edit={(channel,capture)=>{
          setWaveClip(undefined)
          setWaveMode(undefined)
          setWave(channel)
          setRecorded(capture)
          setLayer('wave')
        }} close={()=>setLayer(null)}/>}
      {layer==='wave'&&wave && <WaveEditor capture={recorded} stemClip={!!waveClip} onStems={returnStems} signature={p.signature} channels={p.channels} mode={waveMode} bpm={p.bpm} channel={wave} close={()=>setLayer(null)} onSlices={files=>load(files,{edited:true})}
        onKit={sendToKit}
        onScore={(notes,length)=>{
          if(!notes.length){report('No pitched notes found.');return}
          if(p.channels.length>=512||p.patterns.length>=1024||p.patterns.reduce((n,pattern)=>n+pattern.notes.length,notes.length)>250000||!(length>0&&length<=1000000)){
            report('Not enough room for a new score. Shorten the selection or free a channel and pattern.')
            return
          }
          const id=uid()
          const name=(wave.name+' · Score').slice(0,128)
          const pattern=makePattern(p.patterns.length+1,Math.max(1/1024,length))
          pattern.name=name
          pattern.notes=notes.map(n=>({...n,id:uid(),channel:id}))
          edit(d=>{
            const keys=addChannel(d,'keys',name)
            keys.id=id
            pattern.color=keys.color
            d.patterns.push(pattern)
          })
          setLayer(null)
          session.setMode('pattern')
          openPiano(pattern.id,id)
          t.seek(0,'pattern')
          report('Sent '+notes.length+' notes to '+name)
        }}
        onSave={async(file,destination)=>{
          if(destination==='replace'&&recorded?.slot!==undefined) {
            const {insert,slot}=recorded
            const fx=p.inserts[insert]?.effects[slot]
            if(fx?.type!=='edison')throw new Error('Edison was removed. Add the edited audio to the rack instead.')
            const item=edisonSample(new Uint8Array(await file.arrayBuffer()),file.name.replace(/\.wav$/i,''))
            const bytes=p.inserts.reduce((sum,bus)=>sum+bus.effects.reduce((n,row)=>n+(row===fx?0:row?.edison?.sample.length??0),0),0)
            if(bytes+item.sample.length+embeddedBytes(p.channels)>=235*1024*1024)
              throw new Error('Sample data would exceed the portable project limit. Export the WAV or use a shorter clip.')
            edit(d=>{d.inserts[insert]!.effects[slot]!.edison=item})
            report('Stored '+item.name+' in Edison')
            setLayer(null)
            return
          }
          await load([file],{edited:true,id:destination==='replace'?wave.id:undefined,
            location:destination==='playlist'?{step:recorded?.step??t.step,track:track()}:undefined})
        }}/>}
      {popupLayer}
      {drop&&<div className="dw-drop">Drop to open a project or import audio</div>}
      {task&&<div className="dw-shade busy"><div role="status">{task}
        <button onClick={()=>{cancel.current?.abort();setTask('Cancelling…')}}>Cancel</button></div></div>}
      {t.pendingInput&&!input.recording?<div role="status" className="dw-notice">
        <span>{t.pendingInput==='audio'?'Input active · ':''}Waiting for {t.typing?'a MIDI or typing keyboard':'a MIDI'} note</span>
        {!t.typing&&!input.midi&&<button onClick={()=>t.setTyping(true)}>Enable typing</button>}
        <button onClick={()=>t.trigger.fire()}>Start now</button>
        <button onClick={()=>t.trigger.cancel()}>Cancel</button>
      </div>:layer!=='midiSurface'&&(mapping.learning||alert||input.waiting||input.recording)&&<div role="status" className="dw-notice">
        {input.recording?<InputMeter display={input.display}/>:input.waiting?'Preparing audio…':mapping.learning||alert}
        {mapping.batch&&!input.recording&&!input.waiting&&<>
          {!input.midi&&<button onClick={()=>void input.toggleMidi()}>Enable MIDI</button>}
          {!!mapping.batch.targets.length&&<button onClick={e=>popup.menu(e,mapping.actions())}>Actions ▸</button>}
        </>}
        {input.recording?<button onClick={()=>void input.record()}>Stop recording</button>:
          input.preparing?<button onClick={input.cancelPreparation}>Cancel</button>:input.waiting?null:
          <button title="Dismiss" onClick={()=>{mapping.cancel();report('')}}><X size={14}/></button>}
      </div>}
    </div>
  </PopupContext.Provider>
}
