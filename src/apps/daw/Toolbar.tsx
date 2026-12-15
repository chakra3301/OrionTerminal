import { slotCountMenu, useSlotCount } from './mixerSlotCount'
import { canExportChannelPreset } from './presets'
import { useRef, useState, type MouseEvent } from 'react'
import { AudioLines, AudioWaveform, Footprints, Grid3X3, Mic, FilePlus, BookOpen, History, ChevronDown, Circle, FolderOpen, Grid2X2, KeyboardMusic, ListMusic, Magnet,
  Network, Piano, Play, Pause, Plus, Redo2, Repeat, Save, SlidersVertical, Square, Timer, Undo2, FileMusic, PanelLeft, LayoutGrid, Music2, CircleHelp } from 'lucide-react'
import { recordingLabels, type RecordingOptions } from './recordControls'
import { missingImpulses } from './linkedEffects'
import { isMissing, nativeLibrary } from './library'
import { clamp, makePattern, stepsPerBar, uid, type Project } from './model'
import { canSplit, copyPattern, removePattern, splitChannels } from './project'
import { rhythmsFor } from './editorsCompose'
import { type EditorSession, type Transport } from './session'
import { drag, Knob, Tool, usePopup, type MenuItem, dbText } from './controls'
import { labels, type Windows } from './Windows'
import { Clock, PerformanceMeter, Position, Scope } from './TransportView'
import { mixerLevel, type MixerControls } from './MixerLevel'
import { classicNames } from './classicSynth'
import { controllerNames } from './noteController'
import { percussionNames } from './percussion'
export { clockText } from './TransportView'

export type Command = 'new'|'templates'|'saveTemplate'|'open'|'save'|'sourcePreset'|'saveOriginal'|'events'|'sample'|'wav'|'midi'|'flp'|'fsc'|'dmpatch'|'tbio'|'fst'|'zip'|'stems'|'demo'|'rename'|'duplicate'|'midiIn'|'midiSurface'|'panic'|'multilink'|'audioIn'|'audioEdit'|'help'|'undo'|'redo'|'playlist'|'rack'|'mixer'|'piano'|'browser'|'arrange'|'tail'|'picker'|'projectPicker'|'keyboard'|'score'|'notes'|'folder'|'factory'|'relink'|'sequence'|'patch'|'live'|'units'|'render'|'saveTake'|'projects'
type Props={externalBpm?:number;clockStatus?:string;macros?:()=>MenuItem[];linkActions?:()=>MenuItem[];rack?:(cmd:import('./rackCommands').RackCommand)=>void;original:boolean;controls:MixerControls; session:EditorSession; transport:Transport; win:Windows; run:(action:Command)=>void; add:(e:MouseEvent)=>void; hint:string; tail:boolean; midi:boolean; hasTake:boolean|'multi'; recording:boolean; finish:()=>void; visible:boolean}

export function Toolbar({externalBpm,clockStatus,macros,linkActions,rack,original,controls,session:s,transport:t,win,run,add,hint,tail,midi,hasTake,recording,finish,visible}:Props) {
  const {menu,rename,message}=usePopup()
  const [tempo,setTempo]=useState('')
  const [editing,editingTempo]=useState(false)
  const {project:p,pattern:a,mode,edit}=s
  const signature=p.signature??{numerator:4,denominator:4}
  const meter=signature.numerator+'/'+signature.denominator
  function setSignature(label:string) {
    const parts=/^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(label)
    const numerator=Number(parts?.[1]),denominator=Number(parts?.[2])
    if(!(numerator>=1&&numerator<=32&&[1,2,4,8,16,32].includes(denominator))) {
      queueMicrotask(()=>message('Time signature','Enter 1 to 32 beats over 1, 2, 4, 8, 16 or 32. For example, 7/8.'))
      return
    }
    edit(d=>{
      const bar=stepsPerBar(d)
      d.signature={numerator,denominator} as NonNullable<Project['signature']>
      for(const a of d.patterns)if(!a.notes.length&&a.length===bar&&!d.clips.some(c=>c.pattern===a.id)&&!d.alternates?.some(row=>row.clips.some(c=>c.pattern===a.id)))a.length=stepsPerBar(d)
    })
  }
  const custom=()=>rename({title:'Time signature',value:meter,save:setSignature})
  const signatures:MenuItem[]=[...['4/4','3/4','2/4','5/4','6/4','7/4','3/8','5/8','6/8','7/8','9/8','12/8','2/2']
    .map(label=>({text:label,checked:meter===label,run:()=>setSignature(label)})),null,{text:'Custom…',run:custom}]
  const masterPitch={insert:0,target:'masterPitch'} as const
  const bpmTarget={insert:0,target:'tempo'} as const
  const master=p.inserts[0]!
  const masterVolume={insert:0,target:'volume'} as const
  const song=mode==='song'
  const taps=useRef<number[]>([])
  const tap=()=>{
    const now=performance.now()
    const last=taps.current.at(-1)
    if(last===undefined||now-last>2400)taps.current=[]
    taps.current=[...taps.current.slice(-7),now]
    if(taps.current.length<2)return
    const bpm=clamp(Math.round(60000*(taps.current.length-1)/(now-taps.current[0]!)),10,522)
    controls.change(bpmTarget,bpm,'tap'+taps.current[0])
  }
  function setBpm() {
    if(+tempo>0&&Number.isFinite(+tempo))controls.change(bpmTarget,clamp(Math.round(+tempo*1000)/1000,10,522))
    editingTempo(false)
  }
  function newPattern() {
    if(p.patterns.length>=1024)return
    const pat=makePattern(p.patterns.length+1,stepsPerBar(p))
    edit(d=>d.patterns.push(pat))
    s.selectPattern(pat.id)
    win.open('rack')
  }
  const namePattern=()=>rename({title:'Pattern name',value:a.name,color:a.color,save:(name,color)=>edit(d=>{
    Object.assign(d.patterns.find(pat=>pat.id===a.id)!,{name,color})
  })})
  const clonePattern=()=>{
    if(p.patterns.length>=1024)return
    const id=uid()
    edit(d=>{copyPattern(d,a,undefined,id)})
    s.selectPattern(id)
  }
  const patterns:MenuItem[]=[
    {text:'New pattern',run:newPattern,hint:'F4'},
    {text:'Rename and color…',run:namePattern,hint:'F2'},
    {text:'Clone',run:clonePattern,hint:'⌘⇧C',disabled:p.patterns.length>=1024},
    {text:'Split by channel',run:()=>edit(d=>splitChannels(d,a.id)),disabled:!canSplit(p,a)},
    {text:'Delete pattern and clips',disabled:p.patterns.length===1,run:()=>edit(d=>removePattern(d,a.id))},
    null,...p.patterns.map(pat=>({text:pat.name,color:pat.color,checked:pat.id===a.id,run:()=>s.selectPattern(pat.id)})),
  ]
  const command=(text:string,action:Command,hint?:string,checked?:boolean,disabled?:boolean):MenuItem=>({text,hint,checked,disabled,run:()=>run(action)})
  const file:MenuItem[]=[
    command('New project','new','⌘N'),command('New from template…','templates'),command('Open project or sequence…','open','⌘O'),command('Save project…','save','⌘S'),command('Save as template…','saveTemplate'),
    ...(original?[command('Save edited FLP copy…','saveOriginal')]:[]),
    command('Original FL generator presets…','sourcePreset'),
    command('Local projects and versions…','projects'),command('Save as local copy','duplicate'),...(hasTake?[command(hasTake==='multi'?'Save last inputs as WAVs (ZIP)…':'Save last recording as WAV…','saveTake')]:[]),command('Rename project…','rename'),null,
    command('Import audio…','sample'),command('Insert MIDI or score…','sequence'),
    command('Open music folder…','folder'),...(nativeLibrary?[command('Browse FL Studio library','factory')]:[]),
    command('Find missing samples…','relink',undefined,undefined,!missingImpulses(p)&&!p.channels.some(isMissing)),null,
    command('Render audio…','render','⌘⇧R'),command('Export WAV…','wav','⌘R'),command('Export mixer stems…','stems'),
    command('Export MIDI…','midi'),command('Export FL score…','fsc'),
    ...(s.channel.classic?.kind==='toxic'?[command('Export Toxic Biohazard preset (.tbio)…','tbio')]:[]),
    ...(s.channel.percussion?.kind==='drumpad'?[command('Export drum patch (.dmpatch)…','dmpatch')]:[]),
    command('Export '+(s.channel.classic?classicNames[s.channel.classic.kind]:s.channel.percussion?percussionNames[s.channel.percussion.kind]:s.channel.slices?s.channel.slices.plugin:s.channel.controller?controllerNames[s.channel.controller.kind]:s.channel.granular?'Fruity Granulizer':s.channel.traveller?'Wave Traveller':s.channel.transistor?'Transistor Bass':s.channel.drum?'FPC':s.channel.midiOut?'MIDI Out':s.channel.gms?'GMS':s.channel.ogun?'Ogun':s.channel.piano?'FL Keys':s.channel.flex?'FLEX':s.channel.directWave||s.channel.font?'DirectWave':
      s.channel.voice==='sample'?(s.channel.audioClip?'Audio Clip':'Sampler')+' (file reference)':s.channel.voice==='mini'?'MiniSynth':s.channel.voice==='additive'?'as Sytrus':s.channel.voice==='fm'?'Sytrus':'3x Osc')+' preset (beta)…',
      'fst',undefined,undefined,!canExportChannelPreset(s.channel)),
    command('Export FLP score (beta)…','flp'),
    command('Export zipped FLP (beta)…','zip'),null,command('Open demo song','demo'),
  ]
  const editItems:MenuItem[]=[command('Undo','undo','⌘Z',undefined,!s.history.past.length),command('Redo','redo','⌘⇧Z',undefined,!s.history.future.length),
    ...(win.front==='rack'&&rack?[null,
      {text:'Cut channel score',hint:'⌘X',run:()=>rack('cut')},
      {text:'Copy channel score',hint:'⌘C',run:()=>rack('copy')},
      {text:'Paste channel score',hint:'⌘V',run:()=>rack('paste')},
      {text:'Rotate left',hint:'⇧⌘←',run:()=>rack('rotateLeft')},
      {text:'Rotate right',hint:'⇧⌘→',run:()=>rack('rotateRight')},
      {text:'Select all channels',hint:'⌘A',run:()=>rack('selectAll')}]:[]),
    null,command('Edit channel audio…','audioEdit'),command('Project notes…','notes')]
  const views:MenuItem[]=[command('Playlist','playlist','F5',win.order.includes('playlist')),command('Channel rack','rack','F6',win.order.includes('rack')),
    command('Piano roll','piano','F7',win.order.includes('piano')),command('Browser','browser','⌥F8',win.browser),
    command('Mixer','mixer','F9',win.order.includes('mixer')),command('Patch bay','patch','F10',win.order.includes('patch')),
    command('Performance','live','⌥F5',win.order.includes('live')),
    command('Plugin picker','picker','F8'),command('Project picker','projectPicker','⌘F8'),null,command('Arrange windows','arrange')]
  const counts=[0,signature.numerator,2*signature.numerator]
  const capture=t.recordOptions
  const recordingOption=(next:Partial<RecordingOptions>)=>t.setRecordOptions({...capture,...next})
  function armFilter(filter:RecordingOptions['filter']){
    const arm=!t.armed||capture.filter!==filter
    recordingOption({filter})
    t.arm(arm)
    if(arm&&filter!=='automation')t.setTyping(true)
  }
  const waitItem={text:'Wait for input',hint:'⌘I',checked:t.waitForInput,run:t.toggleWait}
  const captureMenu:MenuItem[]=[
    ...(['both','notes','automation'] as const).map(filter=>({
      text:recordingLabels[filter],checked:capture.filter===filter&&t.armed,run:()=>armFilter(filter),
    })),command('Record audio…','audioIn'),waitItem,null,
    {text:'Automation in Song mode',children:[
      {text:'Playlist automation',checked:!capture.events,run:()=>recordingOption({events:false})},
      {text:'Selected pattern events',checked:capture.events,run:()=>recordingOption({events:true})},
    ]},
    {text:'Automation recording',children:[
      {text:'Replace crossed points',checked:capture.replace,run:()=>recordingOption({replace:true})},
      {text:'Blend with existing points',checked:!capture.replace,run:()=>recordingOption({replace:false})},null,
      {text:'Preserve values before first touch',checked:capture.protect,run:()=>recordingOption({protect:!capture.protect})},
      {text:'Hold values between movements',checked:capture.stepped,run:()=>recordingOption({stepped:!capture.stepped})},
      {text:'Snap automation to grid',checked:capture.quantize,run:()=>recordingOption({quantize:!capture.quantize})},
    ]},
  ]
  const countItems=counts.map(beats=>({text:beats?'Count in '+beats+' beats':'No count-in',checked:t.countIn===beats,run:()=>t.setCountIn(beats)}))
  const entry=t.stepOptions
  const stepItems:MenuItem[]=[
    {text:'Step back',hint:'Numpad /',disabled:!t.stepEdit||t.playing,run:()=>t.stepAdvance(-1)},
    {text:'Skip or extend held notes',hint:'Numpad *',disabled:!t.stepEdit||t.playing,run:()=>t.stepAdvance(1)},null,
    ...([['piano','Follow Piano roll snap'],['main','Main snap'],['rack','One rack step']] as const).map(([timing,text])=>({
      text,checked:entry.timing===timing,run:()=>t.setStepOptions({...entry,timing}),
    })),
    {text:'Note length',hint:Math.round(entry.gate*100)+'%',children:[.25,.5,.75,.9,1].map(gate=>({
      text:Math.round(gate*100)+'%',checked:gate===entry.gate,run:()=>t.setStepOptions({...entry,gate}),
    }))},
    {text:'Overdub other pitches',checked:entry.overdub,run:()=>t.setStepOptions({...entry,overdub:!entry.overdub})},
    null,command('Dump score log to selected pattern…','score'),
  ]
  const slotPreference=useSlotCount()
  const settings:MenuItem[]=[
    {text:'General settings',children:[slotCountMenu(slotPreference)]},
    {text:'Time signature…',hint:meter,run:custom},
    command('Project settings…','notes',(p.ppq??960)+' PPQ'),
    {text:'Typing keyboard to piano',checked:t.typing,run:()=>t.setTyping(!t.typing),hint:'⌘T'},
    command('Typing keyboard layout…','keyboard'),
    {text:'Step input',checked:t.stepEdit,run:t.toggleStep,disabled:recording},
    {text:'Step input settings',children:stepItems},
    command('MIDI input','midiIn',undefined,midi),command('MIDI controller settings…','midiSurface'),
    command('Multilink controllers','multilink','⌘J'),waitItem,
    {text:'Metronome',checked:t.metronome,run:()=>t.setMetronome(!t.metronome)},
    {text:'Play patterns once per clip and sustain notes',checked:!!p.triggerPatterns,run:()=>edit(d=>{d.triggerPatterns=!p.triggerPatterns})},
    {text:'Play truncated notes in clips',checked:p.playTruncated??p.chaseNotes!==false,run:()=>edit(d=>{d.playTruncated=!(p.playTruncated??p.chaseNotes!==false)})},
    {text:'Chase sustained notes on seek',checked:p.chaseNotes!==false,run:()=>edit(d=>{
      d.playTruncated=p.playTruncated??p.chaseNotes!==false
      d.chaseNotes=p.chaseNotes===false
    })},
    {text:'Clear time selection',disabled:!t.range,run:()=>t.setRange(undefined,s.mode)},
    {text:'Loop playback',checked:t.loop,run:()=>t.setLoop(!t.loop)},
    command('Leave effect tail on WAV export','tail',undefined,tail),
  ]
  const tools=():MenuItem[]=>[command('Record audio…','audioIn',undefined,recording),command('Dump score log to selected pattern…','score'),command('Edit events…','events'),command('Audio editor…','audioEdit'),command('Performance','live','⌥F5',win.order.includes('live')),command('Plugin picker','picker','F8'),command('Project picker','projectPicker','⌘F8'),
    ...(nativeLibrary&&/Mac/i.test(navigator.platform)?[command('Native plugins (AU, VST3, CLAP)…','units')]:[]),
    command('Multilink controllers','multilink','⌘J'),
    command('Panic · stop all voices','panic','Ctrl+H'),
    ...(macros?[{text:'Macros',children:macros()}]:[]),
    ...(linkActions?[{text:'Last tweaked controls',children:linkActions()}]:[]),
    {text:'Tap tempo',run:tap},command('Arrange windows','arrange')]
  const menus:[string,MenuItem[]][]=[['File',file],['Edit',editItems],['Add',[]],['Patterns',patterns],['View',views],['Options',settings],['Tools',[]],['Help',[command('Keyboard shortcuts','help','F1'),command('Project notes','notes','F11')]]]
  const buttons=[['playlist','F5',ListMusic],['piano','F7',Piano],['rack','F6',Grid2X2],['mixer','F9',SlidersVertical]] as const
  return <div className="dw-bar">
    <div className="dw-bar-left">
      <div className="dw-menus">{menus.map(([title,items])=><button key={title} aria-label={title} onClick={e=>title==='Add'?add(e):menu(e,title==='Tools'?tools():items)}>{title}</button>)}</div>
      <button className="dw-hint" title="Rename project" onClick={()=>run('rename')}>
        <span>{p.name}.oriondaw</span><strong>{hint||s.status}</strong>
      </button>
    </div>
    <div className="dw-transport">
      <div className="dw-bar-line">
        {mixerLevel(master.volume,(controls.project??p).automation.find(r=>!r.insert&&r.target==='volume'),controls,value=>
          <Knob title="Master volume" value={value} size={28} max={1.25} reset={.8} display={dbText}
            menu={e=>controls.menu(e,masterVolume)} set={(v,g)=>controls.change(masterVolume,v,g)}/>,masterVolume)}
        <div className="dw-transport-buttons">
          <button className="dw-mode" title="Pattern / Song mode" aria-label="Pattern / Song mode" onClick={()=>t.seek(0,song?'pattern':'song')}>
            <span className={!song?'active':''}>PAT</span><span className={song?'active':''}>SONG</span>
          </button>
          <Tool active={t.playing||!!t.pendingInput} title={t.playing?'Pause (Space)':t.pendingInput?'Cancel waiting (Space)':t.waitForInput?'Wait for input (Space)':'Play (Space)'}
            onContextMenu={e=>menu(e,[waitItem,...countItems])} onClick={()=>{if(recording){finish();t.stop(true)}else t.toggle()}}>
            {t.pendingInput||t.waitForInput&&!t.playing?<Timer size={14}/>:t.playing?<Pause size={13} fill="currentColor"/>:<Play size={13} fill="currentColor"/>}
          </Tool>
          <Tool title="Stop (0)" onClick={()=>{if(recording)finish();t.stop()}}><Square size={11} fill="currentColor"/></Tool>
        </div>
        <Tool className="dw-record" title={capture.filter==='both'?'Record notes (R) · right-click for audio and filters':
          recordingLabels[capture.filter]+' (R) · right-click for recording options'} active={t.armed||recording}
          onClick={()=>{if(recording){run('audioIn');return}armFilter(capture.filter)}}
          onContextMenu={e=>menu(e,[...captureMenu,null,...countItems])}>
          <Circle size={12} fill="currentColor"/>
        </Tool>
        {externalBpm&&!editing?<button className="dw-bpm" title="External MIDI clock · Open controller settings"
          style={{color:'#1b4938',background:'#bde5cc'}} onClick={()=>run('midiSurface')}>
          {Math.floor(externalBpm)}<small>{externalBpm.toFixed(3).slice(-4)}</small></button>:editing?<input autoFocus aria-label="Tempo" className="dw-bpm field" value={tempo} type="number" min={10} max={522} step={.001}
          onFocus={e=>e.target.select()} onChange={e=>setTempo(e.target.value)} onBlur={setBpm}
          onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape')editingTempo(false)}}/>:
          mixerLevel(p.bpm,(controls.project??p).automation.find(r=>r.target==='tempo'),controls,bpm=>
          <button className="dw-bpm" title="Tempo (BPM) · drag or double-click to type" onDoubleClick={()=>{setTempo(String(p.bpm));editingTempo(true)}}
            onClick={e=>{if(!e.detail){setTempo(String(p.bpm));editingTempo(true)}}}
            onContextMenu={e=>controls.menu(e,bpmTarget,[{text:'Type in value…',run:()=>{setTempo(String(p.bpm));editingTempo(true)}},{text:'Tap tempo',run:tap},null,
              ...[80,90,100,110,120,128,130,140,150,160,174].map(bpm=>({text:bpm+' BPM',checked:p.bpm===bpm,run:()=>controls.change(bpmTarget,bpm)})),null])}
            onPointerDown={e=>{
              if(e.button)return
              const group=uid()
              drag(e,(_,dy,event)=>controls.change(bpmTarget,clamp(bpm-Math.round(dy/2)*(event.shiftKey?.1:1),10,522),group))
            }}>{Math.floor(+bpm.toFixed(3))}<small>{bpm.toFixed(3).slice(-4)}</small></button>)}
      </div>
      <div className="dw-bar-line">
        {mixerLevel(p.masterPitch??0,(controls.project??p).automation.find(r=>r.target==='masterPitch'),controls,value=>
          <Knob title="Master pitch" value={value} size={28} min={-12} max={12} reset={0} step={.01} display={v=>Math.round(v*100)+' ct'}
            menu={e=>controls.menu(e,masterPitch)} set={(v,g)=>controls.change(masterPitch,v,g)}/>)}
        <Position transport={t} mode={mode}/>
      </div>
    </div>
    <div className="dw-bar-main">
      <div className="dw-bar-line">
        <Tool title="Metronome" active={t.metronome} onClick={()=>t.setMetronome(!t.metronome)}><Timer size={17}/></Tool>
        <Tool title="Loop playback" active={t.loop} onClick={()=>t.setLoop(!t.loop)}><Repeat size={17}/></Tool>
        <Tool className="dw-secondary" title="Tap tempo" onClick={tap}>TAP</Tool>
        <Tool className="dw-medium" title="Count-in before recording" active={!!t.countIn}
          onClick={()=>t.setCountIn(t.countIn?0:signature.numerator)} onContextMenu={e=>menu(e,countItems)}>3.2.1</Tool>
        <Tool className="dw-medium" title="Time signature" onClick={e=>menu(e,signatures)} onContextMenu={custom}>{meter}</Tool>
        <Clock transport={t} project={controls.project??p} mode={mode} pattern={a.id}/>
        <Scope audio={t.audio} visible={visible}/>
        <PerformanceMeter audio={t.audio} visible={visible}/>
        <Tool className="dw-large" title="New project (⌘N) · Right-click for templates" onClick={()=>run('new')} onContextMenu={()=>run('templates')}><FilePlus size={16}/></Tool>
        <Tool title="Undo (⌘Z)" disabled={!s.history.past.length} onClick={s.undo}><Undo2 size={16}/></Tool>
        <Tool title="Redo (⌘⇧Z)" disabled={!s.history.future.length} onClick={s.redo}><Redo2 size={16}/></Tool>
        <Tool title="Open project or sequence (⌘O)" onClick={()=>run('open')}><FolderOpen size={16}/></Tool>
        <Tool title="Save project (⌘S)" onClick={()=>run('save')}><Save size={16}/></Tool>
        <Tool title="Export WAV (⌘R)" onClick={()=>run('wav')} onContextMenu={()=>run('render')}><FileMusic size={16}/></Tool>
        <Tool className="dw-medium" title="Record audio" active={recording} onClick={()=>run('audioIn')}><Mic size={16}/></Tool>
        <Tool className="dw-large" title="Local projects and versions" onClick={()=>run('projects')}><History size={16}/></Tool>
        <Tool className="dw-secondary" title="Help (F1)" onClick={()=>run('help')}><CircleHelp size={16}/></Tool>
      </div>
      <div className="dw-bar-line">
        <Tool title="Typing keyboard to piano (⌘T)" active={t.typing} onClick={()=>t.setTyping(!t.typing)} onContextMenu={()=>run('keyboard')}><KeyboardMusic size={17}/></Tool>
        <Tool className="dw-wide-step" title="Step input · hold notes and press numpad * to extend" active={t.stepEdit} disabled={recording}
          onClick={t.toggleStep} onContextMenu={e=>menu(e,stepItems)}><Footprints size={16}/></Tool>
        <label className="dw-snap"><Magnet size={13}/>
          <select aria-label="Snap" value={s.snap} onChange={e=>s.setSnap(+e.target.value)}>
            {([[0,'None'],...rhythmsFor(p,s.snap)] as const).map(([value,name])=>
              <option key={name} value={value}>{name}</option>)}
          </select></label>
        <div className="dw-pattern">
          <button title="Patterns" onClick={e=>menu(e,patterns)}><ChevronDown size={14}/></button>
          <select title="Pattern selector" aria-label="Pattern selector" value={a.id} onChange={e=>s.selectPattern(e.target.value)}
            onContextMenu={e=>menu(e,patterns)}>
            {p.patterns.map(pat=><option key={pat.id} value={pat.id}>{pat.name}</option>)}
          </select>
          <button title="New pattern (F4)" onClick={newPattern}><Plus size={14}/></button>
        </div>
        {buttons.map(([key,shortcut,Icon])=><Tool key={key} title={labels[key]+' ('+shortcut+')'}
          active={win.order.includes(key)} onClick={()=>run(key)} onContextMenu={()=>win.maximize(key)}><Icon size={18}/></Tool>)}
        <Tool title="Browser (⌥F8)" active={win.browser} onClick={win.toggleBrowser}><PanelLeft size={17}/></Tool>
        <Tool className="dw-secondary" title="Patch bay (F10)" active={win.order.includes('patch')} onClick={()=>run('patch')} onContextMenu={()=>win.maximize('patch')}><Network size={17}/></Tool>
        <Tool className="dw-medium" title="Performance (⌥F5)" active={win.order.includes('live')} onClick={()=>run('live')}><Grid3X3 size={16}/></Tool>
        <Tool className="dw-secondary" title="Plugin picker (F8) · right-click for project picker" onClick={()=>run('picker')} onContextMenu={()=>run('projectPicker')}><LayoutGrid size={16}/></Tool>
        <Tool className="dw-secondary" title="Import audio" onClick={()=>run('sample')}><AudioLines size={17}/></Tool>
        <Tool className="dw-secondary" title="Audio editor" onClick={()=>run('audioEdit')}><AudioWaveform size={17}/></Tool>
        <Tool className="dw-medium" title="Project notes (F11)" onClick={()=>run('notes')}><BookOpen size={16}/></Tool>
        <Tool className="dw-secondary" title={clockStatus?'MIDI input · '+clockStatus+' · Right-click for settings':'MIDI input'} active={midi||!!clockStatus} onClick={()=>run('midiIn')} onContextMenu={e=>{e.preventDefault();run('midiSurface')}}><Music2 size={16}/></Tool>
        <button type="button" className="dw-selection" title="Current channel · show Channel rack" onClick={()=>run('rack')}>
          <span style={{background:s.channel.color}}/>
          <b>{s.channel.name}</b>
          <small>{s.channel.insert?'Insert '+s.channel.insert:'Master'}</small>
        </button>
      </div>
    </div>
  </div>
}
