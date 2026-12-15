import { ScoreSheet } from './editorsSheet'
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent, type PointerEvent as Pointer } from 'react'
import { AudioWaveform, Ban, Crosshair, ChevronLeft, ChevronRight, ChevronsUpDown, Diamond, Drum, Filter, Ghost, Layers, Magnet, Minus, MoveHorizontal, Music2, Paintbrush, PanelLeft, Pause, Pencil, Piano, Play, Plus, Repeat2, Scan, ScanSearch, Scissors, Spline, Stamp, Trash2, Volume2, VolumeX, Wrench, ZoomIn, ZoomOut } from 'lucide-react'
import { clamp, makePattern, songLength, stepsPerBar, stepsPerBeat, uid, type Automation, type Channel, type Mode, type Note, type Pattern, type Project } from './model'
import { burnLoop, ghosts, isRackHit, pointFor, rackPeriods } from './rackLoops'
import { tempoMap } from './tempo'
import { scrubIndex, scrubVoices } from './editorsScrub'
import { rackPreview, setPianoLoop } from './editorsRack'
import { compactItems, endOf, moved, noteName, pixelNudge, playlistZoom, quantize, railPage, resizeOverview, rowOf, scoreOnsets, shortClipName, transform, updateItems, wavePath, type Item } from './editorsTimeline'
import type { TimeRange } from './audioPlan'
import { matches, type Target } from './automation'
import { activeArrangement } from './project'
import { copiedLanes, pasteArrangement } from './editorsArrangement'
import { copyMidiNotes, readMidiClipboard, readMidiNotes, writeMidiClipboard } from './editorsMidiClipboard'
import { performanceClips } from './liveSelection'
import { ArrangementPicker } from './editorsArrangements'
import { CloneDialog } from './editorsCloneDialog'
import { BounceDialog } from './editorsBounceDialog'
import { pianoFocus } from './editorsSelectNotes'
import { FitAudio, type FitRequest } from './editorsFit'
import { ClipSlicer } from './editorsClipSlicer'
import { AudioProperties } from './editorsAudioDialog'
import { useZeroCrossings } from './editorsZero'
import type { SliceSource } from './editorsClipSlices'
import { bounceDefaults, placePrints, planPatternPrint, renderPrints, type BouncePlan, type BounceTarget } from './editorsBounce'
import { linkPattern, mergeAutomation, mergePatterns } from './editorsMerge'
import { automationTransfer, clipSpan, placementLabels, playlistItems } from './editorsPlacement'
import { usePlacementMenus } from './editorsPlacementMenus'
import { AutomationClipBody } from './editorsPlacementGraph'
import { AutomationLanes } from './editorsAutomation'
import { audioSources, clipPeriods, sourceLength } from './editorsSources'
import { selectedAudio, stretchSelection, type ResizeAudio } from './editorsAudio'
import { AudioImage } from './editorsSpectralView'
import { TimedAudioScore, useAudioClip } from './editorsAudioControls'
import { monoPaint, paintCells, ripple, rescaleClips, slices, spliceSelection, type SpliceAction } from './editorsGestures'
import { planTime, type TimeAction } from './editorsTime'
import { Overview } from './editorsOverview'
import { collisions, usePlaylistView } from './editorsPlaylistView'
import './editorsPlaylistView.css'
import { eventEdges, nearEdge, snapGrid, type LocalSnap } from './editorsSnap'
import { SnapControl, SnapContext } from './editorsSnapView'
import { EditorToolbar } from './editorsToolbar'
import { Picker, Score, patternBatch } from './editorsPicker'
import { adjacentRange, duplicateItems, neighbor, repeatItems, rotateItems, timeSpan, uniqueClips, withGroups } from './editorsSelection'
import { planRows, type RowAction } from './editorsRows'
import { useEditorTouch } from './editorsTouch'
import { planMute, rowLayout, type SoloState } from './editorsTracks'
import { useTrackMode } from './editorsTrackMode'
import { TrackHeader } from './editorsTrackHeader'
import { TakeUsage, useTakes } from './editorsTakeControls'
import { ClipControls } from './editorsClip'
import { useLevelMenu } from './editorsLevelMenu'
import { useRuler } from './editorsRuler'
import { meterMap } from './editorsMeter'
import { highlights, keyContext, MeterGrid, RulerBars, TimeBands } from './editorsGrid'
import { Appearance, saveAppearance, useAppearance } from './editorsAppearance'
import { gridColors, ink } from './editorsPalette'
import { keyNames, mappedKeys } from './editorsKeyNames'
import { NoteDialog } from './editorsDialog'
import { usePianoReference } from './editorsReference'
import { usePiano } from './editorsPiano'
import { AutomationLfo, type LfoTarget } from './editorsLfoControls'
import { detectKey, stampNotes, stampSets, stampSpan, type StampOptions } from './editorsStamps'
import { harmonicGuide } from './editorsHarmony'
import { defaultHarmony, generate, performanceNotes } from './editorsProgression'
import { switches } from './routingLayers'
export { routePianoDrop } from './editorsReference'
import { layerGuide, playlistGuide } from './editorsGuide'
import { Articulation, NoteLaunch, NoteProperties } from './editorsProperties'
import { adjustProperty, noteDefaults, groupNumber, nextProperty, noteColor, propertyLabels, propertyLevel, propertyText,
  type Flag, type Property } from './editorsParameters'
import { applyPiano, preparePiano, recentPiano } from './editorsPyPreset'
import { recentScript, scriptPlan, scriptScore } from './editorsScript'
import { ScriptDialog, scriptLibrary, type ScriptLaunch } from './editorsScripts'
import { processors, quantized, type Processor } from './editorsCompose'
import { ControlLane, denseGhosts } from './editorsControl'
import { drawEvents, eventLimits, eventPreview, eventTargets, pianoEvents, setEventData, type EventTool } from './editorsEvents'
import { GhostChannels, ghostVisible, useGhostChannels } from './editorsGhosts'
import { CutGroups } from './editorsCut'
import { cycleArticulation, gripTimer, jointResize, neighborGlue } from './editorsGrip'
import { dragAcross } from './editorsDrag'
import { drag, usePopup, type MenuItem } from './controls'
import { noteTools, usePlaylistMenus } from './editorsMenus'
import { MusicDialog } from './editorsMusicDialog'
import { observeMusic, musicLibrary, customDegrees, scaleTitle, stampTitle, type Section, type ScoreFile } from './editorsMusicLibrary'
import { fitPitch, inScale, processNotes, scales, type Process, type Scale } from './editorsTools'
import './editors.css'
import './editorsRuler.css'

export interface EditorProps {
  project: Project
  pattern: Pattern
  channel: Channel
  mode: Mode
  step: number
  playing: boolean
  snap: number
  setSnap: (steps: number) => void
  edit: (mutate: (draft: Project) => void, group?: string) => void
  selectPattern: (id: string) => void
  selectChannel: (id: string) => void
  seek: (step: number, mode: Mode) => void
  preview: (pitch: number, velocity?: number, lengthSeconds?:number, signal?:AbortSignal, color?:number) => void
  openPiano: (patternId: string, channelId?: string) => void
  previewChannel?: (source:Channel,pitch:number,velocity?:number,length?:number,signal?:AbortSignal,color?:number)=>void
  openWave?: (source:Channel,mode?:'warp'|'slice'|'stems',clipId?:string)=>void
  openChannel?: (id:string)=>void
  openLayers?: (id:string)=>void
  openEvents?: (target?:Target,initialTool?:'LFO'|'Scale levels'|'Automation clip')=>void
  openMixer?: (insert:number)=>void
  projectId?:string
  openPerformance?:(ids?:string[],together?:boolean)=>void
  recordBus?: number
  recordBuses?: number[]
  armMany?: (inserts:number[])=>void
  armBus?: (insert?:number)=>void
  recordTrack?: (row:number,insert:number)=>void
  runEditorJob?: (label:string,job:(signal:AbortSignal,status:(message:string)=>void)=>Promise<void>)=>void
  setStepGrid?:(value:import('./editorsStep').PianoStep)=>()=>void
  setMidiScale?: (root:number,scale:Scale|undefined)=>void
  incomingScript?:ScriptLaunch
  receivedScript?:()=>void
  scorePreset?:ScoreFile
  receivedPreset?:()=>void
  importScore?: ()=>void
  exportScore?: ()=>void
  recording?: boolean
  active: boolean
  pianoClipboard?:{current:Note[]}
  pinChannel?:(channel:string)=>void
  hidePlayhead?:boolean
  range?: TimeRange
  setRange?: (range:TimeRange|undefined, mode:Mode)=>void
  audioDrop?: (files: File[], track: number, step: number, header?:boolean) => void
  automationFocus?:Target
  curvePreset?:(target:Target,save:boolean)=>void
  openProjectPicker?:()=>void
  pickerPattern?:{id:string}
  onArrangementChange?:()=>void
  stopTransport?:()=>void
  playEditor?:(mode:Mode)=>void
}

const dropGrid=new WeakMap<HTMLElement,ReturnType<typeof snapGrid>>()
export function playlistDropAt(clientX: number, clientY: number, snap: number) {
  const target=document.elementFromPoint(clientX,clientY)
  const header=target?.closest<HTMLElement>('[data-daw-track-header]')
  if(header)return {track:Number(header.dataset.dawTrackHeader),step:0,header:true}
  const node = target?.closest<HTMLElement>('[data-daw-timeline="playlist"]')
  if (!node) return null
  const bounds = node.getBoundingClientRect()
  const y=clientY-bounds.top
  const row=Array.from(node.querySelectorAll<HTMLElement>('[data-track-row]')).find(el=>
    y>=el.offsetTop&&y<el.offsetTop+el.offsetHeight)
  const track = row ? Number(row.dataset.trackRow) : Math.floor(y / Number(node.dataset.rowHeight))
  const grid=dropGrid.get(node)
  const step = (grid?.map.quantize??quantize)((clientX - bounds.left) / Number(node.dataset.stepWidth), grid?.step??snap)
  return {track:clamp(track,0,499), step:clamp(step,0,1_000_000)}
}

const tools = [
  ['draw', 'P', Pencil], ['paint', 'B', Paintbrush], ['drum','N',Drum], ['delete', 'D', Ban],
  ['mute', 'T', VolumeX], ['slip', 'S', MoveHorizontal], ['slice', 'C', Scissors], ['comp','W',Layers], ['select', 'E', Scan], ['zoom','Z',ScanSearch], ['audition','Y',Volume2],
] as const
const eventTools:Record<string,EventTool>={p:'Draw',b:'Paint',d:'Erase',i:'Interpolate',l:'Line',e:'Select',v:'Edit'}
type Tool = typeof tools[number][0]
const idsOf = (items: Item[]) => new Set(items.map(i => i.id))
const range = (from: number, to: number) => Array.from({length: Math.max(0, to - from)}, (_,i) => i + from)
const isBlack = (pitch: number) => [1,3,6,8,10].includes(pitch % 12)
const vars = (values: Record<string,string>) => values as CSSProperties

// Transport frames should never rebuild the score or pattern previews.
function useCurrentCallback<A extends unknown[],R>(fn:(...args:A)=>R) {
  const ref=useRef(fn)
  useLayoutEffect(()=>{ref.current=fn})
  return useCallback((...args:A)=>ref.current(...args),[])
}

export function PianoRoll(props: EditorProps) { return <Sequencer {...props} piano/> }
export function Playlist(props: EditorProps) { return <Sequencer {...props} piano={false}/> }

function Sequencer(props: EditorProps & {piano: boolean}) {
  const { project, pattern, channel, piano, mode, step, playing, snap:mainSnap, setSnap, selectPattern:pickPattern, selectChannel, preview, openPiano, active } = props
  const edit=useCurrentCallback(props.edit)
  const bar=stepsPerBar(project),beat=stepsPerBeat(project)
  const baseGrid=useMemo(()=>meterMap(project,piano?pattern.id:undefined),[project.markers,project.signature,project.ppq,piano,pattern.id])
  const [localSnap,pickSnap]=useState<LocalSnap>('Main')
  const highlightEdge=useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const hover=useRef<{clientX:number;clientY:number}|undefined>(undefined)
  const wheelTool=useRef<((direction:number)=>void)|undefined>(undefined)
  const rightClick=useRef<{x:number;y:number;at:number}|undefined>(undefined)
  const held=useRef(new Set<string>())
  useEffect(()=>{
    const keys=held.current
    const update=(e:KeyboardEvent)=>{
      if(e.code==='ShiftRight'||e.code==='AltRight'||e.code==='KeyV') {
        if(e.type==='keydown')keys.add(e.code)
        else keys.delete(e.code)
      }
    }
    const reset=()=>keys.clear()
    window.addEventListener('keydown',update,true)
    window.addEventListener('keyup',update,true)
    window.addEventListener('blur',reset)
    return ()=>{
      reset()
      window.removeEventListener('keydown',update,true)
      window.removeEventListener('keyup',update,true)
      window.removeEventListener('blur',reset)
    }
  },[])
  const [leftTrim,allowLeft]=useState(true)
  const toggleTrim=()=>piano?pianoTools.toggleLeft():allowLeft(!leftTrim)
  const {menu, message, rename} = usePopup()
  const [trigger,setTrigger]=useState<number>()
  const [showNames,showLabels]=useState(true)
  const [color,setColor]=useState(0)
  const [music,showMusic]=useState<{section:Section;focus?:number;file?:File}>()
  useEffect(()=>{
    if(!piano||!active||!props.scorePreset)return
    showMusic(props.scorePreset)
    props.receivedPreset?.()
  },[piano,active,props.scorePreset])
  const library=useSyncExternalStore(observeMusic,musicLibrary)
  const [mapping,showMap]=useState(false)
  const mapped=useMemo(()=>piano?mappedKeys(project,channel,color):undefined,
    [piano,project.layers,project.channels,channel,color,library.scales])
  const names=useMemo(()=>piano?keyNames(project,channel):new Map<number,string>(),[piano,project.layers,project.channels,channel])
  const named=showNames&&!!(names.size||mapping&&mapped?.labels.size)
  const keyLabel=(pitch:number,name?:string)=>edit(d=>{
    const c=d.channels.find(c=>c.id===channel.id)
    if(!c)return
    if(name)c.keys={...c.keys,[pitch]:name}
    else if(c.keys)delete c.keys[pitch]
  })
  const [processor,setProcessor] = useState<Processor>()
  const [sheet,showSheet]=useState<'export'|'import'>()
  const [scripts,showScripts] = useState<false|ScriptLaunch>(false)
  useEffect(()=>{
    if(!piano||!active||!props.incomingScript)return
    showScripts(props.incomingScript)
    props.receivedScript?.()
  },[piano,active,props.incomingScript])
  const [oscillator,modulate]=useState<LfoTarget>()
  const [properties,inspect]=useState<Note[]>()
  const [cutGroups,showCuts]=useState(false)
  const [appearance,customize]=useState(false)
  const theme=useAppearance()
  const display=usePlaylistView()
  const palette=theme.notes
  const inks=useMemo(()=>palette.map(ink),[palette])
  const tints=useMemo(()=>gridColors(theme),[theme])
  const [flag,setFlag]=useState<Flag>()
  const [parameter,setParameter]=useState<Property>('velocity')
  const [eventTarget,chooseEvent]=useState<Target>()
  const [eventTool,setEventTool]=useState<EventTool>('Draw')
  const channelEvents=useMemo(()=>piano?pianoEvents(project,channel):[],[project.channels,channel,piano])
  const eventData=eventTarget&&pattern.events?.find(t=>matches(t,eventTarget))
  const eventControl=eventData??(eventTarget&&channelEvents.find(t=>matches(t,eventTarget)))
  function interpolate() {
    if(!eventControl&&pattern.events?.length)chooseEvent(pattern.events[0])
    else if(!eventControl)return props.openEvents?.()
    setControls(true)
    setEventTool(eventTool==='Interpolate'&&eventControl?'Draw':'Interpolate')
  }
  function insertControllerValue() {
    if(!eventControl)return
    const spec=eventTargets(project,eventControl.insert,pattern).find(t=>matches(t,eventControl))
    if(!spec)return
    const step=props.range?.start??0
    const next=drawEvents(eventData?.points??[],[{step,value:spec.initial,shape:'hold'}],spec.initial)
    const issue=eventLimits(project,pattern,spec,next)
    if(issue)return message('Pattern events',issue)
    edit(d=>setEventData(d,pattern.id,spec,next))
  }
  const [scaleChoice,chooseScale] = useState<Scale>('Chromatic')
  const [rootChoice,chooseRoot] = useState(0)
  const [automatic,detect]=useState(false)
  const [followKeys,follow]=useState(true)
  const detected=useMemo(()=>automatic?detectKey(pattern.notes.filter(n=>n.channel===channel.id),rootChoice):undefined,
    [pattern.notes,channel.id,automatic,rootChoice])
  const root=detected?.root??rootChoice
  const scale=detected?.scale??(Object.hasOwn(scales,scaleChoice)||customDegrees(scaleChoice)?scaleChoice:'Chromatic')
  const setRoot=(n:number)=>{detect(false);chooseScale(scale);chooseRoot(n)}
  const setScale=(s:Scale)=>{detect(false);chooseRoot(root);chooseScale(s)}
  const [shading,shade]=useState(true)
  const [blackKeysOnly,shadeBlack]=useState(false)
  const [snapMidi,snapIncoming]=useState(false)
  const publishScale=useCurrentCallback((note:number,s?:Scale)=>props.setMidiScale?.(note,s))
  useEffect(()=>()=>{if(piano)publishScale(0)},[piano])
  const [forceScale,setForceScale] = useState(false)
  const [view, setView] = useState({ x: 0, y: 0, width: 900, height: 500 })
  const [tool, setTool] = useState<Tool>('draw')
  const [chord,setChord]=useState('Note')
  const savedStamp=library.stamps.find(row=>stampTitle(row.name)===chord)?.value
  useEffect(()=>{
    if(chord.startsWith('My stamp · ')&&!savedStamp||chord.startsWith('Scale · User · ')&&!customDegrees(chord.slice(8)))setChord('Note')
  },[chord,library,savedStamp])
  const [onlyOne,stampOnce]=useState(false)
  const [groupStamp,stampGroup]=useState(true)
  const [contextual,contextualStamps]=useState(true)
  const [inversion,invertStamp]=useState(0)
  const [showPicker, setShowPicker] = useState(true)
  const [focusKind,focusOnly]=useState(false)
  type Edge=ResizeAudio|'stretch-copy'|'resample-copy'
  const [edges,chooseEdge]=useState<Edge>('trim')
  const [lastEdge,rememberEdge]=useState<Exclude<Edge,'trim'>>('stretch-copy')
  function setAudioEdge(edge:Edge) {
    if(edge!=='trim')rememberEdge(edge)
    chooseEdge(edge)
  }
  function toggleVariant() {
    const next=lastEdge==='stretch'?'stretch-copy':lastEdge==='resample'?'resample-copy':
      lastEdge==='stretch-copy'?'stretch':'resample'
    if(edges==='trim')rememberEdge(next)
    else setAudioEdge(next)
  }
  const copyStretch=edges.endsWith('-copy')
  const audioEdge:ResizeAudio=edges==='stretch-copy'?'stretch':edges==='resample-copy'?'resample':edges
  const [ghost, setGhost] = useState(true)
  const ghostChannels=useGhostChannels(piano&&ghost,channel.id,pattern.notes)
  const {showing,tinted,filter:ghostFilter}=ghostChannels
  const toggleGhostList=()=>{
    if(!ghostChannels.expanded)setGhost(true)
    ghostChannels.expand(!ghostChannels.expanded)
  }
  const [showLoops,repeatGhosts] = useState(true)
  const [editGhost,setEditGhost]=useState(false)
  const [reference,setReference]=useState<Pattern>()
  const [routed,showRoutes]=useState(false)
  const [controls,setControls]=useState(true)
  const [ignoreGroups,setIgnoreGroups]=useState(false)
  const editable=piano&&ghost&&editGhost
  const lastSnap=useRef<LocalSnap>('Main')
  const [automation, setAutomation] = useState(false)
  const [curveMode,curveEdit]=useState<'point'|'step'|'slide'>('point')
  const modes=['step','slide'] as const
  const curveHelp={
    step:'Step · Draw one point per snap interval · Shift for pulses',
    slide:'Slide · Move following points with the selected point · Hold Shift before dragging to lock level',
  }
  const curveOptions=modes.map(mode=>({
    text:mode==='step'?'Step editing':'Slide following points',
    checked:curveMode===mode,run:()=>{curveEdit(curveMode===mode?'point':mode);setTool('draw')},
  }))
  const [source,setSource]=useState<string>()
  const selectPattern=useCurrentCallback((id:string)=>{setSource(undefined);pickPattern(id)})
  useEffect(()=>{setSource(undefined)},[pattern.id,props.pickerPattern])
  const [lane,setLane]=useState<Target>()
  const [highlightLane,highlight]=useState<Target>()
  const focusLane=useCurrentCallback((target?:Target)=>{
    setLane(target?{insert:target.insert,target:target.target}:undefined)
    setAutomation(true)
  })
  useLayoutEffect(()=>{
    if(!piano&&props.automationFocus)focusLane(props.automationFocus)
  },[piano,props.automationFocus])
  const pickLane=useCurrentCallback((a?:Automation)=>{
    setSource(a?.id)
    if(a)focusLane(a)
  })
  const [selected, setSelected] = useState(new Set<string>())
  const background=usePianoReference(props,grid,selected)
  const [tracks,selectTracks]=useState(new Set<number>())
  const [cloneSelection,cloneTracks]=useState<Set<number>>()
  const [bounce,consolidate]=useState<BounceTarget>()
  const [fitRequest,fitAudio]=useState<FitRequest>()
  const [slicing,openSlicer]=useState<SliceSource>()
  const [audioFocus,setAudioFocus]=useState<string>()
  const lastFormat=useRef(bounceDefaults().format)
  const latestProject=useRef(project)
  useLayoutEffect(()=>{latestProject.current=project},[project])
  function startBounce(row?:number,song=false,clip?:string) {
    if(props.recording)return message('Consolidate','Finish recording first.')
    if(!props.runEditorJob)return
    const rows=row!==undefined&&!tracks.has(row)?new Set([row]):tracks
    const ids=clip&&!selected.has(clip)?new Set([clip]):row===undefined&&selected.size?selected:
      idsOf(project.clips.filter(c=>rows.size?rows.has(c.track):!!props.range))
    if(!ids.size)return message('Consolidate','Select Playlist tracks, clips or a time range first.')
    consolidate({ids,from:song?'song':props.range?'range':'track',separate:true})
  }
  function acceptBounce(plan:BouncePlan) {
    consolidate(undefined)
    lastFormat.current=plan.format
    props.stopTransport?.()
    props.runEditorJob?.(plan.patterns?'Rendering patterns…':'Consolidating Playlist…',async(signal,status)=>{
      const samples=await renderPrints(project,plan,signal,status)
      if(latestProject.current!==project)throw new Error('The project changed during rendering. Consolidate the selection again.')
      signal.throwIfAborted()
      edit(d=>placePrints(d,plan,samples))
      const first=plan.jobs[0]!
      selectChannel(first.channelId)
      selectPattern(first.patternId)
      focusOnly(false)
      if(plan.patterns)return
      setSelected(new Set(plan.jobs.map(j=>j.id)))
      selectTracks(new Set(plan.jobs.map(j=>j.track)))
      const el=grid.current
      if(el) {
        const top=layout.top(first.track),bottom=top+layout.size(first.track)
        if(top<el.scrollTop||bottom>el.scrollTop+el.clientHeight)el.scrollTop=top-24
      }
    })
  }
  function renderPatterns(ids:Set<string>,quick:boolean) {
    if(!quick)return consolidate({ids,patterns:true,from:'track',separate:true})
    const plan=planPatternPrint(project,ids,lastFormat.current)
    if(typeof plan==='string')return message('Render as audio clip',plan)
    acceptBounce(plan)
  }
  function applyMerge(result:ReturnType<typeof mergePatterns>) {
    if(typeof result==='string')return message('Playlist clips',result)
    edit(result.apply)
    if(result.pattern)selectPattern(result.pattern)
    setSelected(result.ids)
  }
  function merge(ids=selected,similar=false,automationOnly=false) {
    const patterns=project.clips.some(c=>ids.has(c.id))
    if(!patterns||automationOnly)return applyMerge(mergeAutomation(project,ids))
    const result=mergePatterns(project,ids,similar)
    if(result==='audio') {
      if(similar)return message('Merge similar clips','Select pattern clips without fades or gain adjustments.')
      if(props.recording||!props.runEditorJob)return message('Merge to audio','Audio rendering is unavailable while recording.')
      consolidate({ids,from:'track',separate:false})
      return
    }
    applyMerge(result)
  }
  function link(source:Pattern,ids=selected,clone=false) {
    applyMerge(linkPattern(project,ids,source,clone))
  }
  const anchor=useRef(-1),lastRowClick=useRef(-1)
  const [blade,setBlade]=useState<CSSProperties>()
  const [marquee, setMarquee] = useState<CSSProperties | null>(null)
  const [zoomPx, setPx] = useState(0)
  const [requestedH, setRowH] = useState<number>()
  const [mainHeight,setMainHeight] = useState(400)
  const defaultRow = piano ? 17 : clamp(Math.floor((mainHeight-44)/5),27,53)
  const rowH = requestedH ?? defaultRow
  const layout=useMemo(()=>rowLayout(project.tracks,rowH,piano),[project.tracks,rowH,piano])
  const [highlightKey, setHighlightKey] = useState(-1)
  const [holdHint,setHoldHint]=useState('')
  const buffer = useRef<Item[]>([])
  const arrangement=piano?'':activeArrangement(project).id
  const soloState=useRef<SoloState|undefined>(undefined)
  const previous=useRef(arrangement)
  const copiedFrom=useRef(arrangement)
  const curves=useRef(new Map<string,Automation>())
  const lastLength = useRef(1)
  const ghostClick=useRef<{id:string;time:number}|undefined>(undefined)
  const previousZoom=useRef<{px:number;row:number;x:number;y:number}|undefined>(undefined)
  const pendingZoom = useRef<{x:number;y:number} | null>(null)
  useLayoutEffect(()=>{
    if(piano||arrangement===previous.current)return
    previous.current=arrangement
    soloState.current=undefined
    props.onArrangementChange?.()
    props.setRange?.(undefined,'song')
    setSelected(new Set())
    selectTracks(new Set())
    anchor.current=lastRowClick.current=-1
    setMarquee(null)
    setLane(undefined)
    setAutomation(false)
    setSource(undefined)
    highlight(undefined)
    pendingZoom.current=null
    previousZoom.current=undefined
    grid.current?.scrollTo(0,0)
  },[arrangement,piano])
  useEffect(()=>{if(!processor)setTrigger(undefined)},[processor,channel.id])
  const id = piano ? pattern.id : null
  const patterns = useMemo(() => new Map(project.patterns.map(p => [p.id,p])),[project.patterns])
  const outputs=useMemo(()=>{
    if(!piano||!routed||!ghost||!mapped)return
    return layerGuide(project,rackPreview(project,pattern,12000),channel.id,20000)
  },[routed,ghost,piano,pattern,mapped,channel.id,project.signature,project.markers])
  const guide=outputs??(reference?.id!==pattern.id&&reference?(patterns.get(reference.id)??reference):undefined)
  function showGuide(source?:Pattern) {
    showRoutes(false)
    if(source)setGhost(true)
    setReference(source)
  }
  const audio=useMemo(()=>audioSources(project),[project.channels,project.patterns])
  const clipLength=(a:Pattern)=>sourceLength(a,audio.has(a.id))
  const periods=useMemo(()=>clipPeriods(project,audio),[audio,project.triggerPatterns])
  const envelopes=useMemo(()=>{
    const paths=new Map<string,string>()
    if(!piano)for(const pattern of project.patterns)if(pattern.events?.length)paths.set(pattern.id,eventPreview(pattern))
    return paths
  },[piano,project.patterns])
  const {paths,traces} = useMemo(() => {
    const paths = new Map<string,string>()
    const traces = new Map<string,ReturnType<typeof scoreOnsets>>()
    if (piano) return {paths,traces}
    const voices = new Map(project.channels.map(c => [c.id,c]))
    const loopCount=project.patterns.reduce((n,a)=>n+Number(!!a.rackLoop?.enabled),0)
    const allowance=Math.min(20000,Math.floor(200000/Math.max(1,loopCount)))
    for (const p of project.patterns) {
      const channel = p.notes[0] && voices.get(p.notes[0].channel)
      const waveform = channel && periods.get(p.id) ? wavePath(p,channel,project.bpm) : undefined
      if(waveform)paths.set(p.id,waveform)
      else {
        const trace=scoreOnsets(rackPreview(project,p,allowance))
        paths.set(p.id,trace())
        if(!periods.get(p.id)&&(project.playTruncated??project.chaseNotes)===false)traces.set(p.id,trace)
      }
    }
    return {paths,traces}
  },[piano,project.patterns,project.channels,project.bpm,periods,project.chaseNotes,project.playTruncated,project.markers,project.signature])
  const drawn:Item[] = useMemo(() => piano ? pattern.notes.filter(n => n.channel === channel.id) : playlistItems(project),
    [piano, pattern.notes, channel.id, project.clips,project.automation])
  const labels=useMemo(()=>piano?undefined:placementLabels(project),[piano,project])
  const activeSource=source&&labels?labels.get(source):undefined
  const currentKind=activeSource?'automation':audio.has(pattern.id)?'audio':'pattern'
  const kind=piano||!focusKind?'all':currentKind
  const enabled=useCallback((i:Item)=>kind==='all'||('source' in i?kind==='automation':
    'pattern' in i&&kind!=='automation'&&audio.has(i.pattern)===(kind==='audio')),[audio,kind])
  const items=useMemo(()=>kind==='all'?drawn:drawn.filter(enabled),[drawn,enabled,kind])
  const openComp=useCurrentCallback((flag:boolean)=>{
    if(flag)focusOnly(false)
    setTool(flag?'comp':'draw')
  })
  const takes=useTakes({...props,audio,showArea,visible:!piano,comping:!piano&&tool==='comp',open:openComp,selected,select:setSelected})
  const chooseTake=useCurrentCallback(takes.choose)
  const hear=useCurrentCallback(takes.hear)
  const focusAudio=audioFocus&&project.clips.find(c=>c.id===audioFocus&&audio.has(c.pattern))
  function openProperties(clip:Project['clips'][number]){
    if(props.recording)return
    if(!selected.has(clip.id))setSelected(new Set([clip.id]))
    takes.stop()
    setAudioFocus(clip.id)
  }
  const clipTools=useAudioClip({...props,selectPattern,selected,select:setSelected,audio,edge:audioEdge,
    properties:openProperties,fitAudio:(plan,detect)=>{
      takes.stop()
      props.stopTransport?.()
      fitAudio({plan,detect,copy:lastEdge.endsWith('-copy')&&plan.count>1,mode:lastEdge.startsWith('resample')?'resample':'stretch'})
    },slice:plan=>{takes.stop();props.stopTransport?.();openSlicer(plan)},visible:!piano&&!activeSource&&tool!=='comp'})
  const crossing=useZeroCrossings(audio,patterns,project.bpm,clipTools.clock,message)
  const crossMenu={text:'Zero-crossing edits',checked:crossing.enabled,run:crossing.toggle}
  const trackMode=useTrackMode({...props,selectPattern},audio,row=>{
    anchor.current=lastRowClick.current=row
    selectTracks(new Set([row]))
  })
  function selectTrack(row:number,extend=false,toggle=false) {
    if((!extend||anchor.current<0)&&!toggle)trackMode.activate(row)
    else {
      const next=toggle?new Set(tracks):new Set<number>()
      if(extend&&anchor.current>=0) {
        for(let i=Math.min(row,anchor.current);i<=Math.max(row,anchor.current);i++)next.add(i)
      } else {
        if(next.has(row))next.delete(row)
        else next.add(row)
        anchor.current=row
      }
      lastRowClick.current=row
      selectTracks(next)
    }
  }
  function arrangeRows(action:RowAction|'options',row?:number) {
    if(props.recording)return message('Playlist tracks','Finish recording before editing track positions.')
    const targets=row!==undefined&&!tracks.has(row)?new Set([row]):
      tracks.size?tracks:new Set(playlistItems(project).filter(c=>selected.has(c.id)).map(c=>c.track))
    if(action==='options'){
      if(!targets.size)return message('Clone tracks','Select track headers or clips in the Playlist first.')
      cloneTracks(targets)
      return
    }
    const plan=planRows(project,targets,action)
    if(typeof plan==='string')return message('Playlist tracks',plan)
    finishRows(plan,action)
  }
  function finishRows(plan:Exclude<ReturnType<typeof planRows>,string>,action:RowAction){
    soloState.current=undefined
    edit(plan.apply)
    selectTracks(plan.rows)
    anchor.current=lastRowClick.current=plan.rows.values().next().value!
    if(action==='clone'||action==='delete'||action==='insert')setSelected(plan.clips)
    const el=grid.current!
    const top=layout.top(anchor.current)
    if(top<el.scrollTop||top+layout.size(anchor.current)>el.scrollTop+el.clientHeight)
      el.scrollTop=Math.max(0,top-el.clientHeight*.35)
  }
  function adjacentTrack(delta:number,extend:boolean) {
    const row=lastRowClick.current<0?layout.at(view.y):layout.move(lastRowClick.current,delta)
    selectTrack(row,extend)
    const top=layout.top(row),bottom=top+layout.size(row)
    if(top<view.y)grid.current!.scrollTop=top
    else if(bottom>view.y+view.height)grid.current!.scrollTop=bottom-view.height
  }
  const all:Item[]=editable?showing:items
  const byChannel=useMemo(()=>new Map(project.channels.map(c=>[c.id,c])),[project.channels])
  const used = useMemo(() => new Set(pattern.notes.map(n => n.channel)),[pattern.notes])
  const switchChannel=(delta:number,nonempty:boolean)=>selectChannel(neighbor(pianoTools.channels,channel.id,delta,nonempty?used:undefined))
  const scrub=useRef<ReturnType<typeof scrubVoices>|undefined>(undefined)
  const scrubLine=useRef<HTMLDivElement>(null)
  const stopScrub=useCallback(()=>{
    scrub.current?.stop()
    scrub.current=undefined
    if(scrubLine.current)scrubLine.current.hidden=true
  },[])
  useEffect(()=>{
    window.addEventListener('blur',stopScrub)
    return ()=>{window.removeEventListener('blur',stopScrub);stopScrub()}
  },[channel.id,pattern.id,stopScrub])
  const previewNote=(n:Note,pitch=n.pitch,seconds?:number,signal?:AbortSignal)=>{
    if(!pianoTools.preview&&seconds===undefined)return
    const source=byChannel.get(n.channel)
    if(n.channel===channel.id)preview(pitch,n.velocity,seconds,signal,n.color)
    else if(source)props.previewChannel?.(source,pitch,n.velocity,seconds,signal,n.color)
  }
  const rows = piano ? 128 : 500
  const total = useMemo(() => piano ? pattern.length : songLength(project),[piano,pattern.length,project.clips,project.automation,project.markers,bar])
  const curveEnd=useMemo(()=>!piano&&automation?project.automation.reduce((end,lane)=>
    lane.clips?end:Math.max(end,lane.points.at(-1)?.step??0),0):0,[piano,automation,project.automation])
  const lastMarker=useMemo(()=>piano?0:project.markers?.reduce((last,m)=>m.pattern?last:Math.max(last,m.step),0)??0,[project.markers,piano])
  const contentEnd=Math.max(total,curveEnd,lastMarker,piano&&ghost&&guide?guide.length:0)
  const span = Math.max(contentEnd+(piano ? 64 : 128),piano ? 128 : 512)
  const maxPx = Math.min(96,Math.floor(32_000_000/span))
  const minPx=Math.max(.00001,Math.min(.125,(view.width-20)/span))
  // A phrase can grow during a drag. Keep its initial zoom stable until switching patterns.
  const phrase=useMemo(()=>clamp(pattern.length,16,80),[pattern.id])
  const autoPx=piano?clamp((view.width-14)/phrase,9,26):playlistZoom(view.width,bar,contentEnd)
  const px = clamp(zoomPx||autoPx,minPx,maxPx)
  const width = Math.max(view.width,span*px)
  // Keep DOM between scroll frames. The score and all clip-local
  // automation graphs share the same overscanned, score-space window.
  const pageX=Math.round(view.x/96)*96
  const from = Math.max(0,(pageX - 96) / px), to = (pageX + view.width + 96) / px
  const loops=useMemo(()=>piano?rackPeriods(project,pattern):new Map<string,number>(),
    [piano,project.markers,project.signature,pattern])
  const loopLength=loops.get(channel.id)
  const assist=piano&&contextual&&(chord==='Auto top-down'||chord==='Auto bottom-up')
  const harmony=useMemo(()=>assist?harmonicGuide(pattern.notes,channel.id,color,loopLength):undefined,
    [assist,pattern.notes,channel.id,color,loopLength])
  const stamp:StampOptions={stamp:chord,shape:savedStamp,root,scale,snap:forceScale,inversion,group:groupStamp,channel:channel.id,color,flag,beat,guide:harmony}
  const repeats=useMemo(()=>!showLoops||!loops.size?[]:ghosts(project,pattern,ghost?undefined:channel.id,from,to)
    .filter(n=>n.channel===channel.id||ghostVisible(ghostFilter,n.channel)),
    [showLoops,loops,pattern,ghost,ghostFilter,channel.id,from,to])
  const snapItems=useMemo(()=>[piano&&ghost?showing:drawn,repeats,piano&&ghost?guide?.notes:undefined],
    [piano,ghost,showing,drawn,repeats,guide])
  const snapTargets=useMemo(()=>localSnap==='Events'?eventEdges(snapItems):
    localSnap==='Markers'?(project.markers??[]).filter(m=>m.pattern===(piano?pattern.id:undefined))
      .map(m=>m.step).sort((a,b)=>a-b):[],[localSnap,snapItems,project.markers,piano,pattern.id])
  const snapper=useMemo(()=>snapGrid(baseGrid,localSnap,mainSnap,px,piano,snapTargets),[baseGrid,localSnap,mainSnap,px,piano,snapTargets])
  const {map:meter,step:snap}=snapper
  const tick=1/meter.ticksPerStep
  useLayoutEffect(()=>{
    if(piano&&active)return props.setStepGrid?.({local:localSnap,pattern:pattern.id,channel:channel.id,px})
  },[active,piano,localSnap,pattern.id,channel.id,px,props.setStepGrid])
  useEffect(()=>{if(snap)lastSnap.current=localSnap},[snap,localSnap])
  const followMap=followKeys&&piano&&!!meter.keys.length
  const colorRows=useMemo(()=>followMap&&shading&&!blackKeysOnly?highlights(meter,from,to,px,root,scale,tints):undefined,
    [meter,from,to,px,root,scale,followMap,shading,blackKeysOnly,tints])
  const firstRow = Math.max(0,layout.at(view.y)-3)
  const lastRow = Math.min(rows,layout.at(view.y+view.height)+4)
  const lines = range(firstRow,lastRow).filter(i=>layout.size(i))
  const period=periods.get(pattern.id)
  const audibleClip = piano && mode === 'song' && playing ? project.clips.find(c =>
    c.pattern === pattern.id && !c.muted && !project.mutedTracks.includes(c.track) && c.start <= step && endOf(c)>step &&
    (period||step-c.start+(c.offset??0)<pattern.length)) : undefined
  const position=audibleClip?step-audibleClip.start+(audibleClip.offset??0):0
  const head = props.hidePlayhead?null:mode === (piano ? 'pattern' : 'song') ? step : audibleClip ? period?position%period:position : null
  const headX = head === null ? -100 : head * px - view.x
  const keyAt=(time:number)=>keyContext(meter,time,root,scale,followMap)
  const currentKey=keyAt(head??0)
  useEffect(()=>{if(piano)publishScale(currentKey.root,snapMidi&&currentKey.scale!=='Chromatic'?currentKey.scale:undefined)},
    [piano,currentKey.root,snapMidi,currentKey.scale,props.setMidiScale])
  const stampAt=(time:number)=>({...stamp,...keyAt(time),beat:meter.at(time).beat})
  const ruler=useRuler({...props,snap},{meter,total,span,head,px,x:view.x,width:view.width,selecting:tool==='select'},items,{
    select:setSelected,
    reveal:pos=>{
      if (pos*px<view.x || pos*px>view.x+view.width-8)grid.current!.scrollLeft=Math.max(0,pos*px-view.width*.3)
    },
  })
  useLayoutEffect(()=>{
    if(piano||!lane)return
    const a=project.automation.find(a=>matches(a,lane))
    const clip=a?.clips?.[0]
    if(!a?.clips)return
    setSource(a.id)
    if(!clip)return
    const frame=requestAnimationFrame(()=>{
      const el=grid.current
      if(!el)return
      const top=layout.top(clip.track)
      if(top<el.scrollTop||top+layout.size(clip.track)>el.scrollTop+el.clientHeight)
        el.scrollTop=Math.max(0,top-el.clientHeight*.45)
      const start=clip.start*px
      if(start<el.scrollLeft||start>=el.scrollLeft+el.clientWidth)el.scrollLeft=Math.max(0,start-24)
    })
    return ()=>cancelAnimationFrame(frame)
  },[piano,lane])
  const chosen = () => all.filter(i => selected.has(i.id))
  const grouped=(hits:Item[])=>ignoreGroups?hits:withGroups(hits,all)
  function switchKind(next:'audio'|'automation'|'pattern') {
    if(currentKind===next){focusOnly(!focusKind);return}
    if(next==='automation') {
      const a=project.automation[0]
      if(!a)return focusLane()
      pickLane(a)
    } else {
      const sample=next==='audio'
      const a=project.patterns.find(row=>audio.has(row.id)===sample)
      if(!a)return sample?message('Audio clips','Drop audio onto a Playlist track or choose a sample from the rack.'):addPattern()
      selectPattern(a.id)
    }
    focusOnly(true)
  }
  function sourceMenu(e:MouseEvent,kind:typeof currentKind) {
    const choices=kind==='automation'?[...labels?.values()??[]].map(({lane:a,name,color})=>({
      text:name,color,checked:activeSource?.lane.id===a.id,run:()=>pickLane(a),
    })):project.patterns.filter(a=>audio.has(a.id)===(kind==='audio')).map(a=>({
      text:a.name,color:a.color,checked:!activeSource&&pattern.id===a.id,run:()=>selectPattern(a.id),
    }))
    menu(e,[
      {text:'Show clip picker',hint:'⌥P',checked:showPicker,run:()=>setShowPicker(!showPicker)},
      ...(kind==='automation'?curveOptions:[]),
      {text:'Focus this clip type',checked:focusKind&&kind===currentKind,disabled:!choices.length,run:()=>switchKind(kind)},
      null,
      ...choices,
    ])
  }
  function audioShortcut(key:string) {
    const action=key==='9'?'reverse':key==='8'?'raise':'lower'
    const result=selectedAudio(project,selected,audio,clipTools.clock,action,pattern.id)
    if(typeof result==='string')return message('Audio clip',result)
    edit(result.apply)
    if(result.id)selectPattern(result.id)
  }
  const patternLength = (i: Item) => 'pattern' in i ? (periods.get(i.pattern) ?? bar) : pattern.length
  const selectableTools = tools.filter(([name]) => piano ? name!=='slip'&&name!=='comp' : name!=='drum')
  function scaledPitch(pitch:number,time:number,force=forceScale) {
    const current=keyAt(time)
    return force?fitPitch(pitch,current.root,current.scale):pitch
  }
  const scaleItems = (next:Item[]) => piano && forceScale && (followMap||scale !== 'Chromatic')
    ? next.map(i => 'pitch' in i ? {...i,pitch:scaledPitch(i.pitch,i.start)} : i) : next
  const write = (next: Item[], group?: string, remove?: Set<string>) => edit(d => updateItems(d, id, next, remove, audio), group)
  const pianoTools=usePiano({...props,snap},{meter,items,all,selected,select:setSelected,px,row:rowH,write,
    enabled:piano&&(tool==='draw'||tool==='select'||tool==='paint'),clear:ruler.clear})
  const addPattern = () => {
    if (project.patterns.length >= 1024) return message('Pattern limit','A project can hold 1,024 patterns.')
    const p = makePattern(project.patterns.length + 1,bar)
    edit(d => {d.patterns.push(p)})
    selectPattern(p.id)
  }
  const zoom = (factor: number, vertical=false, anchor?: number) => {
    const x = !vertical && anchor != null ? anchor : view.width/2
    const y = vertical && anchor != null ? anchor : view.height/2
    const nextPx = vertical ? px : clamp(px<5?px*factor:Math.round(px*factor), minPx, maxPx)
    const nextH = vertical ? clamp(Math.round(rowH * factor), piano ? 10 : 16, piano ? 34 : 140) : rowH
    if (nextPx === px && nextH === rowH) return
    const index=layout.at(view.y+y)
    const next=vertical?rowLayout(project.tracks,nextH,piano):layout
    const top=next.top(index)+(view.y+y-layout.top(index))*next.size(index)/layout.size(index)
    pendingZoom.current = {x:(view.x+x)*nextPx/px-x, y:top-y}
    setPx(nextPx)
    setRowH(nextH)
  }

  function showArea(left:number,top:number,right:number,bottom:number) {
    const nextPx=clamp((view.width-20)/Math.max(1,right-left),minPx,maxPx)
    const nextRow=clamp(Math.floor((view.height-12)/Math.max(1,bottom-top)),piano?10:16,piano?34:140)
    const x=(left+right)*nextPx/2-view.width/2
    const next=rowLayout(project.tracks,nextRow,piano)
    const y=(next.top(Math.floor(top))+next.top(Math.ceil(bottom)))/2-view.height/2
    previousZoom.current={px,row:rowH,x:grid.current!.scrollLeft,y:grid.current!.scrollTop}
    if (px===nextPx && nextRow===rowH)grid.current!.scrollTo(x,y)
    else {
      pendingZoom.current={x,y}
      setPx(nextPx)
      setRowH(nextRow)
    }
  }
  function fitHorizontal() {
    const next=clamp((view.width-14)/contentEnd,minPx,maxPx)
    previousZoom.current={px,row:rowH,x:view.x,y:view.y}
    if(px===next)grid.current!.scrollLeft=0
    else {
      pendingZoom.current={x:0,y:view.y}
      setPx(next)
    }
  }
  function restoreZoom() {
    const old=previousZoom.current
    if (!old)return zoom(.5)
    previousZoom.current=undefined
    if(old.px===px && old.row===rowH)grid.current!.scrollTo(old.x,old.y)
    else {
      pendingZoom.current={x:old.x,y:old.y}
      setPx(old.px)
      setRowH(old.row)
    }
  }
  function zoomSelected(fit=false,target=fit?items:chosen()) {
    if (!target.length && !props.range)return fitHorizontal()
    let left=Infinity,top=Infinity,right=0,bottom=0
    for (const item of target) {
      left=Math.min(left,item.start)
      top=Math.min(top,rowOf(item))
      right=Math.max(right,endOf(item))
      bottom=Math.max(bottom,rowOf(item)+1)
    }
    if (!target.length) {
      top=layout.at(view.y)
      bottom=layout.at(view.y+view.height)+1
    }
    showArea(fit&&target.length?left:props.range?.start??left,top,fit&&target.length?right:props.range?.end??right,bottom)
  }
  function liveClips(){
    return props.projectId?performanceClips(project,props.projectId):project.clips
  }
  function zoomPerformance(){
    const clips=liveClips()
    if(clips.length)zoomSelected(true,clips)
    else zoomSelected(true)
  }
  function liveMenu():MenuItem[]{
    const ids=project.clips.filter(c=>selected.has(c.id)&&!c.muted).map(c=>c.id)
    return [
      {text:'Open performance grid',hint:'⌘P',run:()=>props.openPerformance?.()},
      {text:'Add selection as one scene',disabled:!ids.length,run:()=>props.openPerformance?.(ids,true)},
      {text:'Add a scene at each selected start',disabled:!ids.length,run:()=>props.openPerformance?.(ids,false)},
      null,
      {text:'Select performance clips',run:()=>{focusOnly(false);setSelected(idsOf(liveClips()))}},
      {text:'Zoom to performance clips',hint:'6',run:zoomPerformance},
    ]
  }

  const pitches=useRef(new Uint32Array(128))
  const noteHeight=useRef(rowH)
  useLayoutEffect(()=>{
    if(!piano)return
    pitches.current.fill(0)
    for(const n of items)if('pitch' in n)pitches.current[n.pitch]=pitches.current[n.pitch]!+1
  },[piano,items])
  useLayoutEffect(()=>{noteHeight.current=rowH},[rowH])
  useLayoutEffect(() => {
    const el = grid.current!
    let lastHeight=el.clientHeight
    const update = () => {
      if(piano&&el.clientHeight&&lastHeight!==el.clientHeight) {
        const h=noteHeight.current
        const y=el.scrollTop+(lastHeight-el.clientHeight)/2
        const canSee=(top:number,height:number)=>pitches.current.some((count,pitch)=>{
          const pos=(127-pitch+.5)*h-top
          return count>0&&pos>=0&&pos<height
        })
        el.scrollTop=!lastHeight||(canSee(el.scrollTop,lastHeight)&&!canSee(y,el.clientHeight))
          ?(127-pianoFocus(pitches.current,el.clientHeight/h)+.5)*h-el.clientHeight/2:y
      }
      lastHeight=el.clientHeight
      const {scrollLeft:x,scrollTop:y,clientWidth:width,clientHeight:height}=el
      setView(v=>v.x===x&&v.y===y&&v.width===width&&v.height===height?v:{x,y,width,height})
      setMainHeight(el.parentElement!.clientHeight)
    }
    const observer = new ResizeObserver(update)
    observer.observe(el)
    observer.observe(el.parentElement!)
    el.addEventListener('scroll', update)
    update()
    return () => {observer.disconnect(); el.removeEventListener('scroll',update)}
  },[])
  useLayoutEffect(() => {
    const el = grid.current!
    if (pendingZoom.current) {
      el.scrollTo(pendingZoom.current.x,pendingZoom.current.y)
      pendingZoom.current = null
      setView({x:el.scrollLeft,y:el.scrollTop,width:el.clientWidth,height:el.clientHeight})
    }
  },[px,rowH])
  const revealRepeat=useRef(false)
  // Menu edits and undo can remove selected items while an editor stays open.
  useLayoutEffect(() => {
    if (!selected.size) return
    const valid = all.filter(i => selected.has(i.id))
    if (valid.length !== selected.size) setSelected(idsOf(valid))
    if(revealRepeat.current){
      revealRepeat.current=false
      const area=timeSpan(valid)
      if(area&&!playing)reveal(area)
    }
  },[all,selected])
  useLayoutEffect(() => {
    setSelected(new Set())
    if (!piano) return
    const el = grid.current!
    const pitch=pianoFocus(pitches.current,el.clientHeight/rowH)
    el.scrollTop = (127 - pitch + .5)*rowH - el.clientHeight * .5
    el.scrollLeft = 0
  },[id,piano ? channel.id : null])
  useEffect(() => {
    if (playing && active && head !== null && (headX < 0 || headX >= view.width - 2)) {
      grid.current!.scrollLeft = Math.max(0,head*px - 24)
    }
  },[Math.floor(step),active,playing,mode])

  function copySelection() {
    buffer.current=chosen()
    if(piano&&props.pianoClipboard)props.pianoClipboard.current=buffer.current.filter((n):n is Note=>'pitch' in n)
    copiedFrom.current=arrangement
    if(!piano)curves.current=copiedLanes(project,buffer.current)
  }
  const clipboard=()=>piano&&props.pianoClipboard?props.pianoClipboard.current:buffer.current
  function firstBar() {
    const left=view.x/px,here=meter.at(left)
    if((left-here.start)*px<1)return here.start
    if(here.next*px<view.x+view.width)return here.next
    // When zoomed further in than a full bar, keep the paste on screen.
    return Math.min(1e6,Math.ceil(left*96)/96)
  }
  function copyMidi(){
    props.runEditorJob?.('Copying MIDI…',async(signal)=>{
      const notes=targetItems().filter((i):i is Note=>'pitch' in i)
      const bytes=copyMidiNotes(notes,channel.name,project.bpm)
      signal.throwIfAborted()
      await writeMidiClipboard(bytes)
    })
  }
  function pasteMidi() {
    const start=firstBar()
    props.runEditorJob?.('Pasting MIDI…',async(signal)=>{
      const bytes=await readMidiClipboard()
      signal.throwIfAborted()
      if(latestProject.current!==project)throw Error('The project changed. Paste the notes again.')
      const budget=250000-project.patterns.reduce((count,p)=>count+p.notes.length,0)
      const next=readMidiNotes(bytes,channel.id,start,budget)
      write(next)
      setSelected(idsOf(next))
    })
  }
  const duplicate = (source: Item[], paste=false,playhead=!piano) => {
    if (!source.length)return
    const cross=paste&&!piano&&copiedFrom.current!==arrangement
    if(!cross&&source.some(i => 'pattern' in i && !patterns.has(i.pattern)||'source' in i&&!labels?.has(i.source)))return
    const start = source.reduce((a,i) => Math.min(a,i.start), Infinity)
    const next=paste
      ?duplicateItems(source,(playhead?Math.max(0,meter.quantize(head??view.x/px,snap)):firstBar())-start,piano?channel.id:undefined)
      :repeatItems(source,props.range)
    if(next.some(item=>item.start>1e6))return message('Paste','Choose an earlier position for this selection.')
    if(cross) {
      const apply=pasteArrangement(project,next,curves.current)
      if(typeof apply==='string')return message('Paste clips',apply)
      edit(apply)
    } else write(next)
    revealRepeat.current=!paste
    setSelected(idsOf(next))
  }
  const removeSelection = () => {
    if (!selected.size) return
    write([],undefined,selected)
    setSelected(new Set())
  }
  function edgeQuantizer(selected:Item[]) {
    if(!snapper.magnetic)return (time:number)=>meter.quantize(time,snap)
    const points=localSnap==='Markers'?snapTargets:eventEdges(snapItems,idsOf(selected))
    return (time:number)=>nearEdge(points,time)??time
  }
  const align = () => {
    const target = selected.size ? chosen() : items
    const nearest=edgeQuantizer(target)
    if (target.length) write(target.map(i => ({...i, start:nearest(i.start)})))
  }
  const targetItems = () => selected.size ? chosen() : items
  function splice(action:SpliceAction,fromHead=false) {
    const area=fromHead&&head!==null?{start:head,end:head}:props.range
    if(!area)return message('Slice','Choose a time range or position the playhead inside a clip.')
    const target=!piano&&!selected.size&&tracks.size?items.filter(i=>'track' in i&&tracks.has(i.track)):targetItems()
    const result=spliceSelection(target,area,action,patternLength,crossing.align)
    if(result.next.some(n=>n.start>1_000_000))return message('Slice','The result exceeds the Playlist length limit.')
    if(result.clear.size)write(result.next,undefined,result.clear)
    setSelected(result.selected)
  }
  const sliceCommands=()=>[
    ...(!piano?[crossMenu,null]:[]),
    {text:'Slice at playhead',hint:'⌘⌥X',disabled:head===null,run:()=>splice('split',true)},
    {text:'Slice at range boundaries',disabled:!props.range,run:()=>splice('split')},
    {text:'Trim intersecting items to range',disabled:!props.range,run:()=>splice('isolate')},
    {text:'Cut range without moving later items',disabled:!props.range,run:()=>splice('remove')},
  ]
  const targets=useMemo(() => piano && (processor||scripts||music) ? (selected.size?all.filter(n=>selected.has(n.id)):items)
    .filter((n):n is Note=>'pitch' in n) : [],[scripts,processor,music,piano,items,all,selected])
  const processorStart=useMemo(()=>processor&&selected.size?timeSpan(targets)?.start:undefined,[processor,selected.size,targets])
  function inputScore(notes:Note[]) {
    return {project,pattern,notes,selected:!!selected.size,channel:channel.id,range:props.range,root,scale,color,follow:followKeys}
  }
  function acceptNotes(next:Note[],created:Pattern|undefined,remove:Set<string>,selection?:Set<string>) {
    if(created) {
      edit(d=>{d.patterns.push(created)})
      selectPattern(created.id)
    } else write(next,undefined,remove)
    const first=next[0]?.channel
    if(first&&!next.some(n=>n.channel===channel.id))selectChannel(first)
    setSelected(selection??idsOf(next))
    setProcessor(undefined)
    showScripts(false)
  }
  function repeatScript() {
    const preset=recentPiano()
    const input=inputScore(targetItems().filter((i):i is Note=>'pitch' in i))
    if(preset) {
      try{
        const result=applyPiano(input,preparePiano(input,preset),preset)
        if(result.selected)setSelected(result.selected)
        else if(result.plan)acceptNotes(result.plan.next,result.plan.created,result.plan.remove,result.selection)
      }catch(e){message('Piano roll scripts',e instanceof Error?e.message:'Could not apply the score script.')}
      return
    }
    const last=recentScript()
    if(!last)return showScripts(true)
    const result=scriptScore(input,last.script)
    if(typeof result==='string')return message('Piano roll scripts',result)
    const plan=scriptPlan(input,result,last.script,last.mode)
    if(typeof plan==='string')return message('Piano roll scripts',plan)
    acceptNotes(plan.next,plan.created,plan.remove)
  }
  const scriptCommands=[
    {text:'Piano roll scripts…',run:()=>showScripts(true)},
    {text:'Score script editor…',hint:'.pyscript',run:()=>showScripts('source')},
    {text:'Run last script again',hint:'⌘⌥Y',run:repeatScript},
  ]
  const quickQuantize=()=>{
    const source=targetItems()
    const nearest=edgeQuantizer(source)
    const next=source.map(n=>{
      if(!('pitch' in n))return n
      if(snapper.magnetic) {
        const start=nearest(n.start),end=nearest(endOf(n))
        return {...n,start,length:end>start?end-start:n.length}
      }
      const step=meter.interval(n.start,snap)||tick
      return {...quantized(n,step),start:meter.quantize(n.start,snap)}
    })
    if (next.length)write(next)
  }
  const process = (action: Process) => {
    if (!piano) return
    const protectedKeys=new Map(project.layers?.filter(r=>r.enabled).map(r=>[r.source,switches(r)]))
    const notes=targetItems().filter((i):i is Note=>'pitch' in i&&!protectedKeys.get(i.channel)?.has(i.pitch))
    if (!notes.length) return
    const next=processNotes(notes,action,snap)
    if (!next || project.patterns.reduce((n,p)=>n+p.notes.length,next.length-notes.length)>250000) {
      return message('Note limit','Use a coarser snap or a shorter selection. A project can hold 250,000 notes.')
    }
    write(next,undefined,idsOf(notes))
    if (selected.size) setSelected(idsOf(next))
  }
  const transpose = (steps:number) => {
    const notes=targetItems()
    if (notes.length) write(moved(notes,0,-steps,127))
  }
  const selectColor=(index:number)=>setSelected(idsOf(items.filter(n=>'pitch' in n&&(n.color??0)===index)))
  const applyColor=(index:number)=>{
    write(targetItems().map(n=>({...n,color:index})))
  }
  const toggleFlag=(key:Flag)=>{
    setFlag(flag===key?undefined:key)
    if(tool!=='paint'&&tool!=='drum')setTool('draw')
  }
  const showProperties=()=>{
    const notes=chosen().filter((n):n is Note=>'pitch' in n)
    if(notes.length)inspect(notes)
  }
  const groupSelection=(enable:boolean)=>{
    if(!selected.size||enable&&selected.size<2)return
    const group=enable?uid():undefined
    write(chosen().map(i=>({...i,group})))
  }
  const invert=()=>setSelected(idsOf(items.filter(i=>!selected.has(i.id))))
  const selectSimilar=()=>{
    const ids=new Set(chosen().flatMap(i=>'pattern' in i?[i.pattern]:[]))
    const lanes=new Set(chosen().flatMap(i=>'source' in i?[i.source]:[]))
    if(!ids.size&&!lanes.size) {
      if(activeSource)lanes.add(activeSource.lane.id)
      else ids.add(pattern.id)
    }
    const matches=items.filter(c=>'source' in c?lanes.has(c.source):'pattern' in c&&ids.has(c.pattern))
    setSelected(idsOf(matches))
    const first=matches.reduce<Item|undefined>((a,b)=>a&&a.start<=b.start?a:b,undefined)
    if(!first)return
    const row=rowOf(first)
    const el=grid.current!
    el.scrollTo(Math.max(0,first.start*px-32),Math.max(0,layout.top(row)-el.clientHeight*.3))
  }
  const makeUnique=()=>{
    const plan=uniqueClips(project,selected)
    if(!plan)return
    if(typeof plan==='string')return message('Make unique',plan)
    edit(plan.apply)
    if(plan.id)selectPattern(plan.id)
  }
  const boundTime=()=>{
    const area=timeSpan(targetItems())
    if(area)props.setRange?.(area,piano?'pattern':'song')
  }
  function reveal(range:TimeRange){
    const el=grid.current
    if(!el)return
    const left=range.start*px,right=range.end*px
    if(left<el.scrollLeft||right>el.scrollLeft+el.clientWidth){
      el.scrollLeft=Math.max(0,left-clamp((el.clientWidth-(right-left))*.5,0,18))
    }
  }
  function moveSelection(direction:number){
    const source=props.range??timeSpan(targetItems())
    if(!source)return
    const next=adjacentRange(source,total,direction)
    props.setRange?.(next,piano?'pattern':'song')
    setSelected(idsOf(items.filter(i=>i.start<next.end&&endOf(i)>next.start)))
    reveal(next)
  }
  function shiftItems(direction:number,rotate=false){
    const target=targetItems()
    if(!target.length)return
    const origin=target.reduce((at,i)=>Math.min(at,i.start),Infinity)
    const unit=meter.interval(Math.max(0,origin-(direction<0?1e-6:0)),snap)
    const dx=direction*(unit||tick)
    if(rotate)write(rotateItems(target,dx,props.range?.start??0,props.range?.end??total))
    else write(moved(target,dx,0,rows-1))
  }
  function shiftRows(delta:number){
    if(piano)return transpose(-delta)
    const target=targetItems()
    if(!target.length)return
    const shift=target.length===1?layout.move(rowOf(target[0]!),delta)-rowOf(target[0]!):delta
    write(moved(target,0,shift,rows-1))
  }
  const editTime=(action:TimeAction)=>{
    if(!props.range)return
    const apply=planTime(project,props.range,action,piano?{pattern:pattern.id,channel:channel.id,event:eventControl}:undefined)
    if(typeof apply==='string')return message('Edit time',apply)
    edit(apply)
    ruler.clear()
  }
  const discardLengths=()=>write(targetItems().map(i=>({...i,length:meter.interval(i.start,snap)||tick})))
  const toggleEditable=()=>{
    setGhost(true)
    setEditGhost(!editable)
  }
  const mapChoice={
    text:'Show VFX key mappings',checked:!!mapped&&mapping,disabled:!mapped,
    run:()=>{if(!mapping)showLabels(true);showMap(!mapping)},
  }
  function loopMenu(e:MouseEvent) {
    const source=pattern.notes.filter(n=>n.channel===channel.id)
    const setting=pointFor(pattern.rackLoop,channel.id,source.every(isRackHit))
    const custom=props.range?.end??head??0
    const hidden=source.filter(n=>n.start>=(loopLength??Infinity)-1e-8).length
    const choose=(point:typeof setting)=>edit(d=>setPianoLoop(d,pattern.id,channel.id,point))
    const burn=()=>{
      edit(d=>burnLoop(d,pattern.id,new Set([channel.id])))
      setSelected(new Set())
    }
    menu(e,[
      {text:'Show loop repetitions',checked:showLoops,run:()=>repeatGhosts(!showLoops)},
      null,
      {text:'No loop',checked:!pattern.rackLoop?.enabled||setting==='off',run:()=>choose('off')},
      ...(['step','beat','bar'] as const).map(point=>({
        text:'Loop after last '+point,checked:pattern.rackLoop?.enabled&&point===setting,run:()=>choose(point),
      })),
      {text:props.range?'Loop to selection end':'Loop to playhead',hint:meter.label(custom),disabled:custom<1/1024||custom>1e6,
        checked:setting===custom,run:()=>choose(custom)},
      null,
      {text:hidden?'Burn loop and drop '+hidden+' silent notes':'Burn loop to Piano roll',disabled:!loopLength,run:burn},
    ])
  }
  function ghostMenu(e:MouseEvent) {
    const anchor=e.currentTarget
    const others=project.patterns.filter(p=>p.id!==pattern.id&&p.notes.length)
    menu(e,[
    {text:'Ghost channels',checked:ghost,hint:'⌥V',run:()=>setGhost(!ghost)},
    {text:'Ghost channel list',checked:ghostChannels.expanded,hint:'⌘-click',run:toggleGhostList},
    {text:'Color ghost notes by channel',checked:tinted,run:()=>ghostChannels.tint(!tinted)},
    mapChoice,
    {text:'Live layer output ghosts',checked:routed&&!!mapped,disabled:!mapped,run:()=>{
      if(!routed){setGhost(true);setReference(undefined)}
      showRoutes(!routed)
    }},
    {text:'Show loop repetitions',checked:showLoops,run:()=>repeatGhosts(!showLoops)},
    {text:'Editable ghosts',checked:editable,hint:'⌘⌥V',run:toggleEditable},
    {text:'Reference pattern…',disabled:!others.length,run:()=>menu(
      {...e,currentTarget:anchor,preventDefault:()=>e.preventDefault()},others.map(p=>({
        text:p.name,color:p.color,checked:p.id===guide?.id,run:()=>showGuide(p),
      })))},
    {text:'Overlapping Playlist clips',run:()=>{
      const next=playlistGuide(project,pattern,mode==='song'?step:0)
      if(typeof next==='string')message('Playlist ghosts',next)
      else showGuide(next)
    }},
    {text:'Load or burn MIDI…',run:()=>setProcessor('Burn MIDI')},
    {text:'Clear reference',disabled:!reference&&!routed,run:()=>showGuide()},
    null,...background.menu(head),
    null,
    ...project.channels.filter(c=>used.has(c.id)).map(c=>({
      text:c.name,checked:channel.id===c.id,color:c.color,run:()=>selectChannel(c.id),
    })),
    ])
  }
  const pianoCommands=():MenuItem[]=>[
    ...noteTools(process,transpose,setProcessor),null,
    {text:'Scripts',children:[...scriptCommands,null,...scriptLibrary(showScripts)]},
    {text:'Instrument layers and MIDI effects…',disabled:!props.openLayers,run:()=>props.openLayers?.(channel.id)},
  ]
  function zoomPreset(n:number){
    if(!n)grid.current!.scrollLeft=(head??0)*px-view.width*.5
    else if(n===4)px===clamp((view.width-14)/contentEnd,minPx,maxPx)&&previousZoom.current?restoreZoom():fitHorizontal()
    else if(n===6&&!piano)zoomPerformance()
    else if(n===5||n===6)zoomSelected(n===6)
    else zoom((piano?[10,24,48]:[4,8,16])[n-1]!/px)
  }
  const zoomMenu=():MenuItem[]=>[
    {text:'Zoom selection',hint:'⇧Z',run:()=>zoomSelected()},
    {text:'Fit to timeline',hint:'⇧4',run:fitHorizontal},
    {text:piano?'Fit all notes':'Fit all clips',hint:piano?'⇧6':undefined,run:()=>zoomSelected(true)},
    ...piano?[]:[{text:'Fit performance clips',hint:'6',run:zoomPerformance}],
    {text:'Restore zoom',disabled:!previousZoom.current,run:restoreZoom},null,
    ...[1,2,3].map(n=>({text:'Quick zoom '+n,hint:'⇧'+n,run:()=>zoomPreset(n)})),
    {text:'Zoom to time selection',hint:'⇧5',disabled:!props.range,run:()=>zoomPreset(5)},
    {text:'Center on playhead',hint:'⇧0',run:()=>zoomPreset(0)},null,
    {text:'Zoom in',hint:'Page Up',run:()=>zoom(1.25)},
    {text:'Zoom out',hint:'Page Down',run:()=>zoom(.8)},
    {text:'Taller rows',run:()=>zoom(1.25,true)},
    {text:'Shorter rows',run:()=>zoom(.8,true)},
  ]
  function pianoView():MenuItem[]{
    const flag=(text:string,key:'incremental'|'mini'|'indicator'|'lengths'|'sticky'|'rounded'|'shadow')=>({
      text,checked:theme[key],run:()=>saveAppearance({...theme,[key]:!theme[key]}),
    })
    return [
      {text:'Grid and note colors…',run:()=>customize(true)},
      flag('Keep labels on screen','sticky'),flag('Shadow','shadow'),flag('Rounded','rounded'),null,
      flag('Incremental scrolling','incremental'),flag('Precise time indicator','indicator'),flag('Mini piano roll preview','mini'),null,
      {text:'Note grid highlights',checked:shading,hint:'⌥B',run:()=>shade(!shading)},
      flag('Note length in properties','lengths'),
      {text:'Ghost channels',checked:ghost,hint:'⌥V',run:()=>setGhost(!ghost)},
      {text:'Editable ghosts',hint:'⌘⌥V',checked:editable,run:toggleEditable},
      {text:'Flip separator',hint:'⇧Enter',checked:controls,run:()=>setControls(!controls)},
    ]
  }
  const actions = (e:MouseEvent) => {
    const anchor=e.currentTarget
    const submenu=()=>({...e,currentTarget:anchor,preventDefault:()=>e.preventDefault()})
    const editItems:MenuItem[]=[
      {text:'Cut',hint:'⌘X',disabled:!selected.size,run:()=>{copySelection();removeSelection()}},
      {text:'Copy',hint:'⌘C',disabled:!selected.size,run:copySelection},
      ...piano?[{text:'Paste at first visible bar',hint:'⌘V',disabled:!clipboard().length,run:()=>duplicate(clipboard(),true)}]:[],
      {text:'Paste at playhead',hint:piano?undefined:'⌘V',disabled:!clipboard().length,run:()=>duplicate(clipboard(),true,true)},
      {text:'Duplicate',hint:props.range?+((props.range.end-props.range.start).toFixed(3))+' steps · ⌘B':'⌘B',run:()=>duplicate(targetItems())},
      {text:'Mute or unmute selection',disabled:!selected.size,run:()=>write(chosen().map(i=>({...i,muted:!i.muted})))},
      {text:'Delete selection',hint:'⌫',disabled:!selected.size,run:removeSelection},
      null,
      {text:'Shift left',hint:'⇧←',run:()=>shiftItems(-1)},
      {text:'Shift right',hint:'⇧→',run:()=>shiftItems(1)},
      ...piano?[
        {text:'Rotate left',hint:'⌘⇧←',run:()=>shiftItems(-1,true)},
        {text:'Rotate right',hint:'⌘⇧→',run:()=>shiftItems(1,true)},
        {text:'Transpose up',hint:'⇧↑',run:()=>shiftRows(-1)},
        {text:'Transpose down',hint:'⇧↓',run:()=>shiftRows(1)},
        {text:'Transpose one octave up',hint:'⌘↑',run:()=>shiftRows(-12)},
        {text:'Transpose one octave down',hint:'⌘↓',run:()=>shiftRows(12)},
      ]:[
        {text:'Move up a track',hint:'⇧↑',run:()=>shiftRows(-1)},
        {text:'Move down a track',hint:'⇧↓',run:()=>shiftRows(1)},
      ],null,
      {text:'Quantize starts to grid',hint:piano?'⇧Q':'⌥Q',run:align},
      ...piano?[
        {text:'Quantize starts and lengths',hint:'⌘⌥Q',run:quickQuantize},
        {text:'Discard note lengths',hint:'⇧D',run:discardLengths},
        {text:'Allow resizing from left',checked:pianoTools.left,hint:'⌘⌥Home',run:toggleTrim},
        {text:'Nudge notes with Shift + wheel',checked:pianoTools.nudge,run:pianoTools.toggleNudge},
        {text:'Apply color '+(color+1),hint:'⌥C',disabled:!items.length,run:()=>applyColor(color)},
      ]:[
        {text:'Allow resizing from the left',checked:leftTrim,hint:'⌘⌥Home',run:toggleTrim},
        {text:'Make clips unique',hint:'⌘⇧V',disabled:!selected.size,run:makeUnique},
      ],
    ]
    const selection:MenuItem[]=[
      {text:'Select all',hint:'⌘A',run:()=>setSelected(idsOf(items))},
      {text:'Deselect',hint:'⌘D',run:()=>setSelected(new Set())},
      {text:'Invert selection',hint:'⇧I',run:invert},
      {text:'Select time around selection',hint:'⌘Enter',disabled:!props.setRange,run:boundTime},
      {text:'Select previous time',hint:'⌘←',disabled:!props.setRange,run:()=>moveSelection(-1)},
      {text:'Select next time',hint:'⌘→',disabled:!props.setRange,run:()=>moveSelection(1)},
      ...piano?[
        {text:'Select by color '+(color+1),hint:'⇧C',run:()=>selectColor(color)},
        {text:'Select slide notes',run:()=>setSelected(idsOf(items.filter(n=>'pitch' in n&&n.slide)))},
        {text:'Select portamento notes',run:()=>setSelected(idsOf(items.filter(n=>'pitch' in n&&n.portamento)))},
        ...pianoTools.selectItems(false),
      ]:[
        {text:'Select by source',hint:'⇧C',run:selectSimilar},
        {text:'Select muted clips',run:()=>setSelected(idsOf(items.filter(item=>item.muted)))},
        {text:'Select overlapping clips',run:()=>setSelected(collisions(items))},
        {text:'Select stacked clips',run:()=>setSelected(collisions(items,true))},
      ],
    ]
    menu(e,[
      ...piano?[{text:'File',children:[
        {text:'Open score or MIDI…',hint:'⌘M',disabled:!props.importScore,run:()=>props.importScore?.()},
        {text:'Import MusicXML…',run:()=>showSheet('import')},
        {text:'Save score as FSC…',disabled:!props.exportScore,run:()=>props.exportScore?.()},
        {text:'Export MIDI…',hint:'⌘⇧M',disabled:!props.runEditorJob,run:background.exportNotes},
        {text:'Export as score sheet…',hint:'PDF · MusicXML',run:()=>showSheet('export')},
        null,
        {text:'Copy to MIDI clipboard',disabled:!props.runEditorJob||!items.length,run:copyMidi},
        {text:'Paste from MIDI clipboard',hint:'⌘⇧V',disabled:!props.runEditorJob,run:pasteMidi},
      ]}]:[],
      {text:'Edit',children:editItems},
      ...piano?[{text:'Tools',children:pianoCommands()}]:[],
      {text:'View',children:piano?pianoView():display.menu(rowH,rowScale)},
      {text:'Select',hint:selected.size?String(selected.size):undefined,children:selection},
      {text:'Zoom',children:zoomMenu()},
      {text:'Group',children:[
        {text:'Group selection',hint:'⇧G',disabled:selected.size<2,run:()=>groupSelection(true)},
        {text:'Ungroup selection',hint:'⌥G',disabled:!selected.size,run:()=>groupSelection(false)},
        {text:'Ignore groups',checked:ignoreGroups,run:()=>setIgnoreGroups(!ignoreGroups)},
      ]},
      {text:'Time and slicing',children:[
        {text:'Insert space',hint:'⌘Ins',disabled:!props.range,run:()=>editTime('insert')},
        {text:'Slice and insert space',hint:'⌘⌥Ins',disabled:!props.range,run:()=>editTime('slice')},
        {text:'Delete space',hint:'⌘Del',disabled:!props.range,run:()=>editTime('delete')},
        ...piano?[{text:'Trim selection to start',disabled:!props.range,run:pianoTools.trim}]:[],
        null,...sliceCommands(),
      ]},null,
      ...piano?[
        {text:'Note properties…',hint:'Enter',disabled:!selected.size,run:showProperties},
        {text:'Channel cut groups…',run:()=>showCuts(true)},
        {text:'Channel loop point…',run:()=>loopMenu(submenu())},
        {text:'Edit pattern events…',disabled:!props.openEvents,run:()=>props.openEvents?.(eventControl)},
        ...eventControl?[
          {text:'Insert current controller value',hint:'⌘I',run:insertControllerValue},
          {text:'Turn into automation clip…',disabled:!props.openEvents,run:()=>props.openEvents?.(eventControl,'Automation clip')},
        ]:[],
        null,
        {text:'Piano roll options…',run:()=>pianoTools.options(submenu())},
        {text:'Custom presets',children:[
          {text:'Reference scales…',run:()=>showMusic({section:'scales'})},
          {text:'Note stamps…',run:()=>showMusic({section:'stamps'})},
          {text:'Key labels…',run:()=>showMusic({section:'labels'})},
        ]},
        {text:'Appearance and note colors…',run:()=>customize(true)},
        {text:'Editable ghosts',hint:'⌘⌥V',checked:editable,run:toggleEditable},
        {text:'Show control lane',hint:'⇧Enter',checked:controls,run:()=>setControls(!controls)},
      ]:[
        {text:'Merge and link',children:[
          {text:'Merge selected clips',hint:'⌘G',disabled:selected.size<2,run:()=>merge()},
          {text:'Merge similar pattern clips',hint:'⌘⇧G',disabled:selected.size<2,run:()=>merge(selected,true)},
          {text:'Merge automation clips',hint:'⌘⌥G',disabled:selected.size<2,run:()=>merge(selected,false,true)},
          {text:'Link selection to current pattern',disabled:!selected.size||audio.has(pattern.id)||!!activeSource,run:()=>link(pattern)},
        ]},
        {text:'Audio clips',children:[
          {text:'Pitch selected audio down',hint:'7',disabled:!selected.size,run:()=>audioShortcut('7')},
          {text:'Pitch selected audio up',hint:'8',disabled:!selected.size,run:()=>audioShortcut('8')},
          {text:'Reverse selected audio',hint:'9',disabled:!selected.size,run:()=>audioShortcut('9')},
          null,
          crossMenu,
          {text:'Stretch audio clips',hint:'⇧M',checked:edges!=='trim',run:()=>setAudioEdge(edges==='trim'?lastEdge:'trim')},
          {text:'Create variants when stretching audio clips',checked:lastEdge.endsWith('-copy'),run:toggleVariant},
          {text:'Show fade and gain handles',hint:'⇧F',checked:takes.show,run:()=>takes.toggle(!takes.show)},
        ]},
        {text:'Automation clips',children:curveOptions},
        {text:'Consolidate selection…',hint:'⌘⌥C',disabled:!props.runEditorJob||!!props.recording,run:()=>startBounce()},
        {text:'Consolidate from song start…',hint:'⌘⌥⇧C',disabled:!props.runEditorJob||!!props.recording,run:()=>startBounce(undefined,true)},
        null,
        {text:'Align selection as take lanes',disabled:!takes.batch.length,run:takes.stack},
        {text:'Take comping',hint:'W',checked:tool==='comp',run:()=>openComp(tool!=='comp')},
        ...(props.openPerformance?[{text:'Performance mode',children:liveMenu()}]:[]),
      ],
    ])
  }
  const scaleMenu = (e: MouseEvent,enable=false) => {
    const anchor=e.currentTarget
    const select=(name:Scale)=>{
      setScale(name)
      shade(true)
      if(enable||name==='Chromatic')setForceScale(name!=='Chromatic')
    }
    menu(e,[
      {text:'Root note',hint:noteName(root).slice(0,-1),children:range(0,12).map(n=>({
        text:noteName(n).slice(0,-1),checked:root===n,run:()=>setRoot(n),
      }))},
      {text:'Automatic scale highlighting',checked:automatic,run:()=>{
        if(automatic)setScale(scale)
        else {detect(true);shade(true);if(enable)setForceScale(true)}
      }},
      {text:'Custom scales',children:[
        {text:'Edit scale or import FSC…',run:()=>showMusic({section:'scales'})},
        ...library.scales.map(row=>({text:row.name,checked:scale===scaleTitle(row.name),run:()=>select(scaleTitle(row.name))})),
      ]},
      {text:'Note grid highlights',checked:shading,hint:'⌥B',run:()=>shade(!shading)},
      {text:'Piano roll shading',children:[
        {text:'No shading',checked:!shading,run:()=>shade(false)},
        {text:'Black keys',checked:shading&&blackKeysOnly,run:()=>{shadeBlack(true);shade(true)}},
        {text:'Auto · use active scale',checked:shading&&!blackKeysOnly,run:()=>{shadeBlack(false);shade(true)}},
      ]},
      {text:'Follow key signature markers',checked:followKeys,run:()=>follow(!followKeys)},
      ...mapped?[mapChoice,{
        text:'Scales matching VFX output…',disabled:!mapped.modes.length,
        run:()=>menu({...e,currentTarget:anchor,preventDefault:()=>{}},mapped.modes.map(m=>({
          text:noteName(m.root).slice(0,-1)+' '+m.scale,checked:m.scale===scale&&m.root===root,
          run:()=>{detect(false);chooseRoot(m.root);chooseScale(m.scale);shade(true);if(enable)setForceScale(true)},
        }))),
      }]:[],
      {text:'Snap edited notes to scale',checked:forceScale,disabled:!followMap&&scale==='Chromatic',run:()=>setForceScale(!forceScale)},
      {text:'Snap incoming MIDI',checked:snapMidi,disabled:!props.setMidiScale||!followMap&&scale==='Chromatic'&&!snapMidi,
        run:()=>snapIncoming(!snapMidi)},
      {text:'Fit notes to scale',disabled:!followMap&&scale==='Chromatic',run:()=>write(targetItems().map(n=>
        'pitch' in n ? {...n,pitch:scaledPitch(n.pitch,n.start,true)} : n))},
      null,
      ...Object.keys(scales).map(name=>({text:name,checked:!automatic&&name===scale,run:()=>select(name as Scale)})),
    ])
  }
  function instantHarmony() {
    const score=targetItems().filter((n):n is Note=>'pitch' in n&&n.channel===channel.id)
    const area=props.range??(selected.size?timeSpan(score):undefined)
    const start=area?.start??0
    const meterHere=meter.at(start)
    const end=area?.end??Math.min(meterHere.bar*4,pattern.length)
    const rack=project.layers?.find(r=>r.enabled&&r.source===channel.id)
    const triggers=rack?switches(rack):undefined
    const melody=score.filter(n=>!n.slide&&!n.muted&&n.velocity>0&&!triggers?.has(n.pitch)&&n.start<end&&n.start+n.length>start)
    const at=keyAt(start)
    const key=at.scale!=='Chromatic'?at:detectKey(melody,at.root)??{root:at.root,scale:'Major' as const}
    const seed=Math.floor(Math.random()*2**31)
    const harmony=defaultHarmony(key,(end-start)/4,start,melody,meterHere.beat,seed)
    if(!melody.length) {
      // With no source melody, a range requests a sequence. Otherwise stamp
      // just one chord at the pattern start, using the current note length.
      harmony.adventure=55
      if(!area)harmony.blocks=[{...harmony.blocks[0]!,length:lastLength.current}]
      harmony.blocks=generate(harmony,'Start over',[])
    }
    harmony.group=groupStamp
    const next=performanceNotes(harmony,channel.id,color,start)
    if(!next?.length||project.patterns.reduce((n,p)=>n+p.notes.length,next.length)>250000)
      return message('Chord stamp','Choose a shorter time selection or reduce the project note count.')
    write(next)
    setSelected(idsOf(next))
    for(const n of next)if(n.start===start)previewNote(n)
  }
  const stampMenu=(e:MouseEvent)=>menu(e,[
    {text:'Stamp instant harmony',run:instantHarmony},
    {text:'Generate chord progression…',hint:'⌥P',run:()=>setProcessor('Chord progression')},
    {text:'Create stamp or import FSC…',run:()=>showMusic({section:'stamps'})},
    {text:'Only one stamp',checked:onlyOne,run:()=>stampOnce(!onlyOne)},
    {text:'Group stamped notes',checked:groupStamp,run:()=>stampGroup(!groupStamp)},
    {text:'Use nearby notes for automatic chords',checked:contextual,run:()=>contextualStamps(!contextual)},
    null,...[-2,-1,0,1,2,3].map(i=>({text:i?'Inversion '+(i>0?'+':'')+i:'Root position',checked:inversion===i,run:()=>invertStamp(i)})),
    null,{text:'Return to single notes',run:()=>setChord('Note')},
  ])
  useEffect(() => {
    if (!active || sheet || processor || scripts || music || properties || bounce || cloneSelection || slicing || focusAudio || fitRequest || oscillator) return
    const handle = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || (e.target instanceof Element &&
        e.target.closest('input,textarea,select,[contenteditable=true],[role=dialog],[role=menu]'))) return
      const key = e.altKey && e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : e.key.toLowerCase()
      const mod = e.ctrlKey || e.metaKey
      const shortcut = selectableTools.find(([,letter]) => letter.toLowerCase() === key)
      const advanced = e.altKey && piano && Object.entries(processors).find(([,letter])=>letter.toLowerCase()===key)
      if(takes.shortcut(e,key)) {e.preventDefault();return}
      if(piano&&eventControl&&!mod&&!e.altKey&&!e.shiftKey&&eventTools[key]&&e.target instanceof Element&&e.target.closest('.daw-event-graph'))
        setEventTool(eventTools[key]!)
      else if (piano&&mod&&e.altKey&&key==='y'){if(!e.repeat)repeatScript()}
      else if (piano&&mod&&e.altKey&&key==='v')toggleEditable()
      else if (mod&&e.altKey&&key==='home')toggleTrim()
      else if(!mod&&!e.altKey&&key==='home'){
        if(grid.current)grid.current.scrollLeft=0
        props.seek(0,piano?'pattern':'song')
      }
      else if (piano&&!mod&&!e.altKey&&!e.shiftKey&&key==='m')pianoTools.cycleStyle()
      else if (piano&&!mod&&!e.altKey&&e.shiftKey&&key==='n')setChord('Note')
      else if (!piano&&!mod&&key==='insert') {
        if(hover.current) {
          const at=point(hover.current)
          const item=hitAt(at)
          if(item) {
            const next=slices([item],at,at,e.altKey?0:snap,false,patternLength,meter.quantize,false,e.altKey?undefined:crossing.align)
            if(next.length)write(next)
          }
        } else splice('split',true)
      }
      else if (!mod&&e.altKey&&(e.code==='NumpadDivide'||e.code==='NumpadMultiply'))ruler.cycle(e.code==='NumpadDivide'?-1:1)
      else if (piano&&mod&&key==='m')e.shiftKey?background.exportNotes():props.importScore?.()
      else if (piano&&mod&&!e.altKey&&e.shiftKey&&key==='v'&&props.runEditorJob){if(!e.repeat)pasteMidi()}
      else if (piano&&!mod&&e.altKey&&key==='n')background.toggle()
      else if (piano&&!mod&&e.altKey&&key==='b')shade(!shading)
      else if (mod&&key==='enter')boundTime()
      else if (mod&&key==='insert')editTime(e.altKey?'slice':'insert')
      else if (mod&&key==='delete'&&props.range)editTime('delete')
      else if (mod&&e.altKey&&key==='x')splice('split',true)
      else if (!piano&&mod&&e.altKey&&key==='c'&&props.runEditorJob)startBounce(undefined,e.shiftKey)
      else if (!piano&&mod&&e.shiftKey&&!e.altKey&&key==='b'){if(!e.repeat)arrangeRows('options')}
      else if (!piano&&mod&&key==='g')merge(selected,e.shiftKey,e.altKey)
      else if (!piano&&!mod&&!e.altKey&&selected.size&&['7','8','9'].includes(key))audioShortcut(key)
      else if (!piano&&mod&&(key==='arrowup'||key==='arrowdown'))adjacentTrack(key==='arrowdown'?1:-1,e.altKey)
      else if (!piano&&mod&&e.shiftKey&&key==='v')makeUnique()
      else if (!piano&&!mod&&e.altKey&&key==='p')setShowPicker(!showPicker)
      else if (!piano&&!mod&&e.altKey&&key==='o'&&automation&&highlightLane)modulate(highlightLane)
      else if (!piano&&!mod&&!e.altKey&&e.shiftKey&&key==='m'){if(!e.repeat)setAudioEdge(edges==='trim'?lastEdge:'trim')}
      else if (!piano&&!mod&&!e.altKey&&key==='m') {
        const available=(['pattern','audio','automation'] as const).filter(k=>
          k==='automation'?project.automation.length:project.patterns.some(a=>audio.has(a.id)===(k==='audio')))
        const next=available[(available.indexOf(currentKind)+1)%available.length]
        if(next)switchKind(next)
      }
      else if (!piano&&!mod&&e.shiftKey&&key==='f')takes.toggle(!takes.show)
      else if (!piano&&!mod&&key==='w')openComp(tool!=='comp')
      else if (!piano&&!mod&&e.shiftKey&&key==='c')selectSimilar()
      else if (!mod&&e.shiftKey&&key==='i')invert()
      else if (!mod&&e.shiftKey&&key==='z')zoomSelected()
      else if (!mod&&e.altKey&&key==='g')groupSelection(false)
      else if (!mod&&e.shiftKey&&key==='g')groupSelection(true)
      else if (!mod&&e.altKey&&key==='m') {
        if(selected.size)write(chosen().map(i=>({...i,muted:!e.shiftKey})))
      }
      else if (piano&&!mod&&e.shiftKey&&key==='enter')setControls(!controls)
      else if (piano&&!mod&&e.shiftKey&&key==='d')discardLengths()
      else if (piano&&!mod&&!e.altKey&&e.shiftKey&&(key==='r'||key==='m'))pianoTools.random(key==='m')
      else if (piano&&!mod&&!e.altKey&&e.shiftKey&&key==='o')setSelected(idsOf(items.filter(i=>Math.round(i.start)%2===1)))
      else if (piano&&!mod&&!e.altKey&&['g','h','j','k'].includes(key))switchChannel(
        key==='g'||key==='h'&&!e.shiftKey?-1:1,key==='h'||key==='j')
      else if (e.altKey && key==='t')e.shiftKey?ruler.signature():ruler.add()
      else if (!piano&&!mod&&e.shiftKey&&key==='t'){if(!e.repeat)ruler.loop()}
      else if (e.altKey&&selected.size&&(key==='arrowleft'||key==='arrowright'))
        write(moved(chosen(),(key==='arrowright'?1:-1)*(piano&&!e.shiftKey?pixelNudge(px,meter.ticksPerStep):1/meter.ticksPerStep),0,rows-1))
      else if (e.altKey && key==='arrowleft')ruler.cycle(-1)
      else if (e.altKey && key==='arrowright')ruler.cycle(1)
      else if (piano&&!mod&&e.altKey&&key==='c')applyColor(color)
      else if (piano&&!mod&&e.shiftKey&&key==='c')selectColor(color)
      else if (piano&&!mod&&!e.altKey&&key==='f'){setControls(true);chooseEvent(undefined);setParameter(nextProperty(parameter))}
      else if (piano&&mod&&key==='i'&&eventControl)insertControllerValue()
      else if (piano&&!mod&&!e.altKey&&key==='i'){if(!e.repeat)interpolate()}
      else if (piano&&!mod&&e.altKey&&eventControl&&props.openEvents&&(key==='x'||key==='o'))props.openEvents(eventControl,key==='o'?'LFO':'Scale levels')
      else if (piano&&!mod&&!e.altKey&&(key==='s'||key==='o'))toggleFlag(key==='s'?'slide':'portamento')
      else if (piano&&!mod&&key==='enter'&&selected.size)showProperties()
      else if (piano && key==='q' && (e.ctrlKey || (e.metaKey && e.altKey))) quickQuantize()
      else if (key==='q' && e.shiftKey && !mod) align()
      else if (advanced && !mod)setProcessor(advanced[0] as Processor)
      else if (mod && key === 'a') setSelected(idsOf(items))
      else if (mod && (key === 'b' || key === 'd') && !e.shiftKey) {
        if (key === 'd') setSelected(new Set())
        else duplicate(selected.size ? chosen() : items)
      } else if (mod && (key === 'c' || key === 'x')) {
        copySelection()
        if (key === 'x') removeSelection()
      } else if (mod && key === 'v') duplicate(clipboard(),true)
      else if (piano && mod && key === 'l') process('legato')
      else if (piano && mod && key === 'g') process('glue')
      else if (piano && mod && key === 'u') process('chop')
      else if (piano && e.altKey && key === 'v') setGhost(!ghost)
      else if (e.altKey && key === 'q') align()
      else if(key==='backspace'&&!selected.size)pickSnap(snap?0:lastSnap.current==='Main'&&!mainSnap?1:lastSnap.current)
      else if (key === 'delete' || key === 'backspace') removeSelection()
      else if (key === 'escape') {stopScrub();if(takes.playing)takes.stop();else if(props.range)ruler.clear();else setSelected(new Set())}
      else if (!mod&&!e.altKey&&(e.shiftKey?/^Digit[0-6]$/.test(e.code):!piano&&/^Digit[56]$/.test(e.code))) {
        zoomPreset(Number(e.code.at(-1)))
      }
      else if (key === 'pageup' || key === 'pagedown') {
        const anchor=hover.current&&grid.current?hover.current.clientX-grid.current.getBoundingClientRect().left:undefined
        zoom(key === 'pageup' ? 1.25 : .8,false,anchor)
      }
      else if (key.startsWith('arrow') && (selected.size||e.shiftKey||mod&&(piano||props.range))) {
        const direction=key==='arrowleft'||key==='arrowup'?-1:1
        if(key==='arrowup'||key==='arrowdown')shiftRows(direction*(piano&&mod?12:1))
        else if(mod&&e.shiftKey&&piano)shiftItems(direction,true)
        else if(mod)moveSelection(direction)
        else shiftItems(direction)
      } else if (!mod && !e.altKey && shortcut) setTool(shortcut[0])
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown',handle)
    return () => window.removeEventListener('keydown',handle)
  })

  const point = (e: { clientX:number; clientY:number }) => {
    const el = grid.current!
    const r = el.getBoundingClientRect()
    const x = clamp(e.clientX-r.left+el.scrollLeft,0,width-1)
    const y = clamp(e.clientY-r.top+el.scrollTop,0,layout.total-1)
    return { x,y, time:x/px, row:layout.at(y) }
  }
  const hitAt = ({time,row}: ReturnType<typeof point>,source:Item[]=items) => {
    for (let n=source.length-1;n>=0;n--) {
      const item = source[n]!
      if (rowOf(item) === row && item.start <= time && endOf(item) > time) return item
    }
  }

  useEffect(() => {
    const el = grid.current!
    const wheel = (e: WheelEvent) => {
      if(wheelTool.current){
        e.preventDefault()
        if(e.deltaY||e.deltaX)wheelTool.current(Math.sign(e.deltaY||e.deltaX))
        return
      }
      const hit=()=>hitAt(point(e))??(editable?hitAt(point(e),all):undefined)
      if(e.shiftKey && (e.altKey||piano&&pianoTools.nudge&&!e.ctrlKey&&!e.metaKey)) {
        const item=hit()
        if(!item)return
        e.preventDefault()
        const source=selected.has(item.id)?chosen():grouped([item])
        write(moved(source,-Math.sign(e.deltaY||e.deltaX)/meter.ticksPerStep,0,rows-1))
      } else if (e.altKey && piano) {
        const item = hit()
        if (!item || !('pitch' in item)) return
        e.preventDefault()
        const next = selected.has(item.id) ? chosen() : [item]
        write(next.map(i => 'pitch' in i ? adjustProperty(i,parameter,-Math.sign(e.deltaY),e.metaKey||e.ctrlKey) : i))
      } else if (e.metaKey || e.ctrlKey) {
        e.preventDefault()
        const r = el.getBoundingClientRect()
        zoom(e.deltaY < 0 ? 1.25 : .8,e.shiftKey,e.shiftKey ? e.clientY-r.top : e.clientX-r.left)
      }
    }
    el.addEventListener('wheel',wheel,{passive:false})
    return () => el.removeEventListener('wheel',wheel)
  })

  const touch=useEditorTouch()
  const lastTouch=useRef(-Infinity)
  const pinchZoom=useCurrentCallback((nextPx:number,nextH:number,x:number,y:number)=>{
    if(nextPx===px&&nextH===rowH)grid.current?.scrollTo(x,y)
    else {
      pendingZoom.current={x,y}
      setPx(nextPx)
      setRowH(nextH)
    }
  })
  function openAt(e:{clientX:number;clientY:number;altKey?:boolean}) {
    if(tool!=='draw'&&!(piano&&tool==='paint'))return
    const hit=hitAt(point(e))??(editable?hitAt(point(e),all):undefined)
    if(!hit)return
    if('pitch' in hit)return inspect([hit])
    if('source' in hit)return pickLane(labels?.get(hit.source)?.lane)
    const source=audio.get(hit.pattern)
    if(source&&e.altKey)return openProperties(hit)
    if(source&&props.openWave)editWave(source)
    else showPiano(hit.pattern,patterns.get(hit.pattern)?.notes[0]?.channel)
  }
  function beginGesture(e:Pointer<HTMLDivElement>) {
    if(e.pointerType!=='touch'||tool!=='draw'||e.button!==0)return startGesture(e)
    const clipMenu=(e.target as Element).closest<HTMLButtonElement>('.daw-ed-title button:first-child')
    lastTouch.current=performance.now()
    const el=grid.current!,rect=el.getBoundingClientRect()
    el.focus({preventScroll:true})
    const hit=hitAt(point(e))??(editable?hitAt(point(e),all):undefined)
    const origin={x:el.scrollLeft-rect.left,y:el.scrollTop-rect.top}
    touch(e,{
      occupied:!!hit,
      tap:(event,double)=>{
        if(clipMenu)return clipMenu.click()
        if(double)return openAt(event)
        if(!hit)return setSelected(new Set())
        if('pattern' in hit)selectPattern(hit.pattern)
        else if('source' in hit)setSource(hit.source)
        else {lastLength.current=hit.length;previewNote(hit)}
        setSelected(idsOf(grouped([hit])))
      },
      draw:startGesture,
      scroll:(dx,dy)=>el.scrollBy(dx,dy),
      fit:()=>zoomSelected(true),
      pinch:({start,center,zoom,rows})=>{
        const nextPx=clamp(px*zoom,minPx,maxPx)
        const nextH=clamp(Math.round(rowH*rows),piano?10:16,piano?34:140)
        const anchor=start.y+origin.y
        const row=layout.at(anchor)
        const next=nextH===rowH?layout:rowLayout(project.tracks,nextH,piano)
        const y=next.top(row)+(anchor-layout.top(row))*next.size(row)/layout.size(row)
        pinchZoom(nextPx,nextH,(start.x+origin.x)*nextPx/px+rect.left-center.x,y+rect.top-center.y)
      },
      box:(rect,action)=>{
        if(!rect)return setMarquee(null)
        const left=rect.x+origin.x,top=rect.y+origin.y,{width,height}=rect
        if(!action)return setMarquee({left,top,width,height})
        if(action==='zoom')return showArea(left/px,layout.at(top),(left+width)/px,layout.at(top+height)+1)
        setSelected(idsOf(grouped(all.filter(i=>endOf(i)*px>=left&&i.start*px<=left+width&&
          layout.size(rowOf(i))>0&&layout.top(rowOf(i))<=top+height&&layout.top(rowOf(i)+1)>=top))))
      },
    })
  }

  function startGesture(e: Pointer<HTMLDivElement>) {
    if(e.button===3&&piano&&ghost) {
      const {time,row}=point(e)
      const other=showing.find(n=>n.channel!==channel.id&&rowOf(n)===row&&n.start<=time&&endOf(n)>time)
      if(other) {
        e.preventDefault()
        selectChannel(other.channel)
      }
      return
    }
    if (e.button > 2) return
    e.preventDefault()
    const el = grid.current!
    el.focus({preventScroll:true})
    const mod=e.metaKey||e.ctrlKey
    const quickSlice=!mod&&e.shiftKey&&held.current.has('ShiftRight')&&(tool==='draw'||tool==='paint'||tool==='select')
    if (e.button === 1 || e.button===2&&e.shiftKey&&!mod&&!quickSlice) {
      const {scrollLeft,scrollTop} = el
      let showing=false
      return drag(e,(_dx,_dy,ev) => {
        if(showing)return
        if((ev.buttons&6)===6) {
          showing=true
          const at={...e,type:'contextmenu',clientX:ev.clientX,clientY:ev.clientY,currentTarget:el,preventDefault:()=>{}}
          menu(at,[
            {text:'Edit menu…',run:()=>actions(at)},null,
            ...selectableTools.map(([name,key])=>({
              text:name[0]!.toUpperCase()+name.slice(1),checked:tool===name,hint:key,
              run:()=>name==='comp'?openComp(true):setTool(name),
            })),null,
            {text:'Quantize to grid',hint:'⇧Q',run:align},
            {text:'Zoom to selection',hint:'⇧Z',run:()=>zoomSelected()},
          ])
        } else el.scrollTo(scrollLeft + e.clientX - ev.clientX, scrollTop + e.clientY - ev.clientY)
      })
    }
    const group = uid()
    const start = point(e)
    const primary=hitAt(start)
    const hit = primary??(editable?hitAt(start,all):undefined)
    const quantum = e.altKey ? 0 : meter.interval(start.time,snap)
    const altRight=!mod&&e.altKey&&held.current.has('AltRight')
    if(quickSlice&&e.button===0&&hit&&selected.size>1&&selected.has(hit.id)
      &&(endOf(hit)-start.time)*px<Math.min(hit.length*px*.25,6)) {
      if(piano&&pianoTools.canStretch)return pianoTools.stretch(e,endOf(hit))
      if(!piano) {
        const selected=chosen()
        const area=timeSpan(selected)!
        if(hit.start>area.start&&selected.every(i=>i.start<=hit.start)) {
          let last=hit.start
          return drag(e,(dx,_dy,ev)=>{
            const target=ev.altKey?hit.start+dx/px:meter.quantize(hit.start+dx/px,snap)
            if(last===target)return
            last=target
            write(rescaleClips(selected,area.start,hit.start,target,ev.altKey),group)
          })
        }
      }
    }
    if(!quickSlice&&altRight&&e.button===2) {
      if(selected.size)align()
      return
    }
    if(!piano&&e.button===2&&!e.altKey&&!mod&&!e.shiftKey&&tool!=='comp'&&tool!=='zoom'){
      const prev=rightClick.current
      rightClick.current={x:e.clientX,y:e.clientY,at:e.timeStamp}
      if(prev&&e.timeStamp-prev.at<410&&Math.hypot(e.clientX-prev.x,e.clientY-prev.y)<5){
        rightClick.current=undefined
        return setTool('mute')
      }
    }else rightClick.current=undefined
    const action = quickSlice?'slice':e.button === 2 ? (mod || tool==='zoom'?'zoom':'delete') : mod||tool==='delete'&&e.shiftKey ? 'select'
      : altRight&&!piano?'mute':tool
    if(!piano&&(action==='audition'||e.button===2&&e.altKey&&!mod&&!quickSlice)) {
      if(hit&&'pattern' in hit)hear(hit,e.button===2?e.pointerId:undefined,action==='audition'?start.time:undefined)
      else takes.stop()
      return
    }
    if (!piano&&tool==='comp'&&!mod) {
      if(!hit||!('pattern' in hit)||!hit.take) {
        if(e.button===0)setSelected(new Set(hit?[hit.id]:[]))
        return
      }
      if(e.button===2)return takes.preview(hit)
      if(!hit.takeLane)return takes.choose(hit)
      const at=(time:number)=>clamp(quantum?meter.quantize(time,snap):time,hit.start,endOf(hit))
      const from=at(start.time)
      let to=from
      let moved=false
      return drag(e,(dx,_dy,ev)=>{
        if(!moved&&Math.abs(dx)<3)return
        moved=true
        to=at(point(ev).time)
        setMarquee({left:Math.min(from,to)*px,top:layout.top(hit.track),
          width:Math.max(1,Math.abs(to-from)*px),height:layout.size(hit.track)})
      },()=>{
        setMarquee(null)
        if(!moved)return takes.promote(hit,props.range)
        if(Math.abs(to-from)>1e-7)takes.promote(hit,{start:Math.min(from,to),end:Math.max(from,to)})
      })
    }
    if (action==='zoom') {
      if (e.button===2 && !mod)return restoreZoom()
      if (e.button===2&&e.shiftKey&&hit)return showArea(hit.start,rowOf(hit),endOf(hit),rowOf(hit)+1)
      let end=start
      return drag(e,(_dx,_dy,ev)=>{
        end=point(ev)
        setMarquee({left:Math.min(start.x,end.x),top:Math.min(start.y,end.y),
          width:Math.abs(end.x-start.x),height:Math.abs(end.y-start.y)})
      },()=>{
        setMarquee(null)
        if(Math.abs(end.x-start.x)<5)return mod&&selected.size?zoomSelected():restoreZoom()
        showArea(Math.min(start.time,end.time),Math.min(start.row,end.row),
          Math.max(start.time,end.time),Math.max(start.row,end.row)+1)
      })
    }
    if (action==='audition'||e.altKey&&e.button===2&&piano&&!quickSlice) {
      stopScrub()
      const together=e.shiftKey&&ghost
      const at=scrubIndex(together?showing:pattern.notes,repeats,loops,together?undefined:channel.id,from,to)
      const voices=scrubVoices(at,tempoMap(project,'pattern',pattern.id),(n,seconds,signal)=>previewNote(n,n.pitch,seconds,signal))
      scrub.current=voices
      function play(time:number){
        if(scrub.current!==voices)return
        if(scrubLine.current){
          scrubLine.current.hidden=false
          scrubLine.current.style.left=time*px+'px'
        }
        voices.play(time)
      }
      play(start.time)
      let moved=false
      return drag(e,(dx,_dy,ev)=>{
        if(Math.abs(dx)>3)moved=true
        play(point(ev).time)
      },()=>{
        if(scrub.current!==voices)return
        if(moved)stopScrub()
        else {
          if(scrubLine.current)scrubLine.current.hidden=true
          window.setTimeout(()=>{if(scrub.current===voices)stopScrub()},2100)
        }
      })
    }
    if (action==='drum') {
      const unit=Math.max(tick,(snap||1)*(e.altKey ? .5 : 1))
      const painted=new Set<number>()
      let prev=Math.floor(start.time/unit)
      const draw=(time:number)=>{
        const cell=clamp(Math.floor(time/unit),prev-4096,prev+4096)
        const next:Item[]=[]
        for (let i=Math.min(prev,cell);i<=Math.max(prev,cell);i++) {
          if (painted.has(i))continue
          painted.add(i)
          const at=unit*i
          const existing=hitAt({...start,time:at+.000001})
          if (existing)next.push({...existing,muted:!existing.muted})
          else next.push({id:uid(),pitch:scaledPitch(127-start.row,at),start:at,length:unit,velocity:.8,channel:channel.id,...noteDefaults(color,flag)})
        }
        if(next.length)write(next,group)
        prev=cell
      }
      setSelected(new Set())
      draw(start.time)
      return drag(e,(_dx,_dy,ev)=>draw(point(ev).time))
    }
    if (piano && ghost && e.button===2 && !primary&&!quickSlice) {
      const hovered=(e.target as HTMLElement).dataset.ghostNote
      let hidden=hovered?showing.find(n=>n.id===hovered):undefined
      for(let i=showing.length-1;!hidden&&i>=0;i--){
        const n=showing[i]!
        if(n.channel!==channel.id&&rowOf(n)===start.row&&n.start<=start.time&&endOf(n)>start.time)hidden=n
      }
      if (hidden) {
        const last=ghostClick.current
        ghostClick.current={id:hidden.id,time:e.timeStamp}
        if(last?.id===hidden.id && e.timeStamp-last.time<430)selectChannel(hidden.channel)
        return
      }
    }
    if (action === 'select') {
      const before = e.shiftKey ? new Set(selected) : new Set<string>()
      const one = new Set(before)
      if (hit) {
        const remove=one.has(hit.id)
        for(const i of grouped([hit]))if(remove)one.delete(i.id);else one.add(i.id)
      }
      setSelected(one)
      return dragAcross(e,el,(_dx,_dy,ev) => {
        const p = point(ev)
        const left = Math.min(start.x,p.x), top = Math.min(start.y,p.y)
        const width = Math.abs(p.x-start.x), height = Math.abs(p.y-start.y)
        if (width+height < 3) return
        setMarquee({ left,top,width,height })
        const hits = all.filter(i => endOf(i)*px >= left && i.start*px <= left+width &&
          layout.size(rowOf(i))>0 && layout.top(rowOf(i)) <= top+height && layout.top(rowOf(i)+1) >= top)
        setSelected(new Set([...before,...grouped(hits).map(i => i.id)]))
      },() => setMarquee(null))
    }
    // Right Shift is a momentary knife. Its horizontal motion chooses the
    // cut, while the dedicated tool also supports diagonal cuts across rows.
    let end=start,diagonal=!quickSlice&&e.shiftKey,bladeSnap=e.altKey?0:snap
    let skipCrossing=e.altKey
    const cutPosition=()=>quickSlice?{...start,time:end.time}:start
    const showBlade=()=>{
      const target=meter.quantize(cutPosition().time,bladeSnap)
      const at=hit&&crossing.align&&!skipCrossing&&start.row===end.row?crossing.align(hit,target):target
      const x=at*px
      const dx=diagonal?meter.quantize(end.time,bladeSnap)*px-x:0
      const same=start.row===end.row
      const dy=same?layout.size(start.row):end.y-start.y
      setBlade({left:x,top:same?layout.top(start.row):start.y,width:Math.hypot(dx,dy),transform:'rotate('+Math.atan2(dy,dx)+'rad)'})
    }
    const moveBlade=(ev:PointerEvent)=>{
      end=point(ev)
      diagonal=!quickSlice&&ev.shiftKey
      bladeSnap=ev.altKey?0:snap
      skipCrossing=ev.altKey
      showBlade()
    }
    const cut=()=>{
      setBlade(undefined)
      const next=slices(all,cutPosition(),end,bladeSnap,diagonal,patternLength,meter.quantize,quickSlice&&e.button===2,skipCrossing?undefined:crossing.align)
      if(next.length)write(next,group)
    }
    if(action==='slice') {
      showBlade()
      return dragAcross(e,el,(_dx,_dy,ev)=>moveBlade(ev),cut)
    }
    if (action === 'delete' || action === 'mute') {
      const visited = new Set<string>()
      const brush = (item?: Item) => {
        if (!item || visited.has(item.id)) return
        const next=selected.has(item.id)?chosen():grouped([item])
        for(const n of next)visited.add(n.id)
        if (action === 'delete') write([],group,idsOf(next))
        else write(next.map(i=>({...i,muted:!item.muted})),group)
      }
      // A held right button also acts as a tool selector. Defer the
      // delete until release or a deliberate drag so a wheel gesture over
      // a note or clip cannot erase it or clear an existing selection.
      const canCycle=e.button===2&&e.pointerType==='mouse'
      let started=false,cycled=false,knife=false
      const timer=e.button===2&&!hit&&(tool==='draw'||tool==='paint')?
        window.setTimeout(()=>{knife=true;showBlade()},425):undefined
      const begin=()=>{
        if(started)return
        started=true
        wheelTool.current=undefined
        setSelected(new Set())
        brush(hit)
      }
      if(canCycle){
        let index=selectableTools.findIndex(([name])=>name===tool)
        wheelTool.current=direction=>{
          clearTimeout(timer)
          if(knife){setBlade(undefined);knife=false}
          cycled=true
          rightClick.current=undefined
          index=(index+direction+selectableTools.length)%selectableTools.length
          const [name,letter]=selectableTools[index]!
          setHoldHint(name[0]!.toUpperCase()+name.slice(1)+' · '+letter)
          if(name==='comp')openComp(true)
          else setTool(name)
        }
      }else begin()
      return drag(e,(dx,dy,ev) => {
        if(cycled)return
        if(knife)return moveBlade(ev)
        if((canCycle&&!started||timer!==undefined)&&Math.abs(dx)+Math.abs(dy)<4)return
        clearTimeout(timer)
        begin()
        brush(hitAt(point(ev))??(editable&&e.button!==2?hitAt(point(ev),all):undefined))
      },()=>{
        clearTimeout(timer)
        wheelTool.current=undefined
        if(cycled)return setHoldHint('')
        if(knife)cut()
        else begin()
      })
    }
    if (action==='paint'&&piano) {
      const length=Math.max(tick,lastLength.current)
      const origin=meter.quantize(start.time,e.altKey?0:snap,true)
      const mono=e.shiftKey
      const options=mono?{...stamp,stamp:'Note',shape:undefined}:stamp
      const spacing=stampSpan(options,length)
      if(!mono&&onlyOne&&chord!=='Note')setChord('Note')
      const painted=new Set<string>()
      const quota=250000-project.patterns.reduce((total,p)=>total+p.notes.length,0)
      let previous=start,prior=-1e9
      const brush=(p:typeof start)=>{
        const notes:Note[]=[]
        for(const cell of paintCells(previous,p,origin,spacing)) {
          if(!mono&&painted.size+(options.shape?.events.length??1)>quota)break
          if(cell.time<0||cell.time>1e6)continue
          for(const n of stampNotes({...options,...keyAt(cell.time),beat:meter.at(cell.time).beat},127-cell.row,cell.time,length)) {
            const key=n.pitch
            const code=n.start+':'+key
            if(!mono&&(painted.has(code)||hitAt({...p,row:127-key,time:n.start})))continue
            if(mono&&prior===cell.slot*128+key)continue
            prior=cell.slot*128+key
            painted.add(code)
            notes.push(n)
          }
        }
        previous=p
        if(!notes.length)return
        previewNote(notes.at(-1)!)
        edit(d=>{
          if(mono) {
            const a=d.patterns.find(a=>a.id===id)
            const first=notes[0]!.start,last=notes.at(-1)!.start
            if(a)a.notes=monoPaint(a.notes,channel.id,Math.min(first,last),Math.max(first,last)+length)
          }
          updateItems(d,id,notes)
        },group)
      }
      setSelected(new Set())
      brush(start)
      return drag(e,(_dx,_dy,ev)=>brush(point(ev)))
    }
    if (hit) {
      if ('pattern' in hit) selectPattern(hit.pattern)
      else if('source' in hit)setSource(hit.source)
      else {
        lastLength.current = hit.length
        previewNote(hit)
      }
      const source = selected.has(hit.id) ? chosen() : grouped([hit])
      const edge = Math.min(hit.length * px * .25,6)
      const side=(endOf(hit)-start.time)*px<edge?'right'
        :(piano?pianoTools.left:leftTrim)&&(start.time-hit.start)*px<edge?'left':undefined
      const op=side??(action==='slip'?'slip':'move')
      const rippling=!piano&&side&&(action==='slip'||e.shiftKey)
      if('pattern' in hit&&audioEdge!=='trim'&&side&&!rippling) {
        const sample=audio.get(hit.pattern)
        if(sample) {
          const plan=stretchSelection(project,hit,idsOf(source),patterns,audio,copyStretch,clipTools.clock)
          if(typeof plan==='string')return message('Stretch audio',plan)
          setSelected(plan.ids)
          let placed=false
          const left=op==='left'
          let previous=hit.length,error:string|undefined
          return dragAcross(e,el,(dx,_dy,ev)=>{
            if(Math.abs(dx)<1&&previous===hit.length)return
            const anchor=left?hit.start:endOf(hit)
            const target=Math.max(0,meter.quantize(anchor+dx/px,ev.altKey?0:snap))
            const length=Math.max(tick,left?endOf(hit)-target:target-hit.start)
            if(previous===length)return
            previous=length
            const operation=plan.resize(length,left,audioEdge)
            if(typeof operation==='string'){error=operation;return}
            error=undefined
            edit(operation,group)
            if(!placed&&plan.id)selectPattern(plan.id)
            placed=true
          },()=>{if(error)message('Audio clip',error)},false)
        }
      }
      const joint=piano&&side&&e.shiftKey&&'pitch' in hit&&(source.length===1||source.every(n=>n.start===hit.start&&n.length===hit.length))
        ?jointResize(all,hit,side,tick):undefined
      let original = e.shiftKey && op === 'move' ? duplicateItems(source) : source
      const unique=!piano&&original!==source&&held.current.has('KeyV')?
        uniqueClips(project,idsOf(source),new Map(source.map((item,i)=>[item.id,original[i]!.id]))):undefined
      if(typeof unique==='string')return message('Make clips unique',unique)
      setSelected(idsOf(source))
      let dx = 0, dy = 0
      let glued=false
      const hold=piano&&pianoTools.holdNotes&&'pitch' in hit&&tool==='draw'&&!e.shiftKey&&e.pointerType!=='touch'
        ?gripTimer(e.currentTarget,e.pointerId,()=>{
          if(side){
            const merged=neighborGlue(all,hit,side)
            if(!merged)return
            glued=true
            write([merged.note],group,merged.remove)
            setSelected(new Set([merged.note.id]))
            setHoldHint('Glued')
          }else{
            original=duplicateItems(source)
            setHoldHint('Drag copy')
          }
        }):undefined
      return dragAcross(e,el,(_dx,_dy,ev) => {
        if(glued)return
        if(hold&&Math.abs(_dx)+Math.abs(_dy)>2)hold()
        else if(hold&&dx===0&&dy===0)return
        const p = point(ev)
        const delta = op==='move'&&(ev.ctrlKey||ev.metaKey)?0:op==='slip'?baseGrid.quantize(p.time-start.time,ev.altKey?0:quantum)
          :snapper.delta(op==='right'?endOf(hit):hit.start,p.time-start.time,ev.altKey?0:quantum,op==='move'?endOf(hit):undefined)
        const row = op === 'move'&&!(ev.shiftKey&&!e.shiftKey) ? p.row-start.row : 0
        if (dx === delta && dy === row) return
        if ('pitch' in hit && row !== dy) previewNote(hit,scaledPitch(127-p.row,p.time))
        dx = delta
        dy = row
        const next = op === 'move' ? moved(original,dx,dy,rows-1) : joint ? joint(dx) :
          original.map(i => {
            if(rippling&&side)return ripple(i,dx,side,patternLength(i),tick)
            const anchor=op==='right'?endOf(i):i.start
            const shift=dx&&side&&crossing.align&&!ev.altKey?crossing.align(i,anchor+dx)-anchor:dx
            return transform(i,shift,op,patternLength(i),Math.min(i.length,tick))
          })
        if (piano && op !== 'move') lastLength.current = next[0]!.length
        if (original !== source) setSelected(idsOf(next))
        write(row ? scaleItems(next) : next,group)
      },()=>{
        hold?.()
        if(hold)setHoldHint('')
        if(unique&&(dx||dy)){
          edit(unique.apply,group)
          if(unique.id)selectPattern(unique.id)
        }
      },op==='move')
    }
    if (action === 'slip') return
    const at = meter.quantize(start.time,e.altKey?0:snap,true)
    const lock=!piano&&!activeSource&&!e.altKey?project.tracks?.[start.row]?.pattern:undefined
    const draw=lock&&patterns.has(lock)?patterns.get(lock)!:pattern
    if(lock)trackMode.activate(start.row)
    const len = piano ? lastLength.current : activeSource?clipSpan(activeSource.lane,project):clipLength(draw)
    const create = (time: number,row: number): Item[] => piano
      ? stampNotes(stampAt(time),127-row,time,len)
      : activeSource?[{id:uid(),source:activeSource.lane.id,track:row,start:time,length:len}]
        : [{id:uid(),pattern:draw.id,track:row,start:time,length:len}]
    let created = create(at,start.row)
    if (piano) {
      if(onlyOne&&chord!=='Note')setChord('Note')
      for(const i of created)if('pitch' in i&&i.start===at&&!i.slide)previewNote(i)
    }
    write(created,group)
    setSelected(new Set())
    let dx = 0, dy = 0
    const painted = new Set([0])
    const hold=piano&&pianoTools.holdNotes&&action==='draw'&&!e.shiftKey&&e.pointerType!=='touch'&&created.length===1?
      gripTimer(e.currentTarget,e.pointerId,()=>{
        created=cycleArticulation(created)
        const n=created[0] as Note
        setHoldHint(n.slide?'Slide':n.portamento?'Portamento':'Normal')
        write(created,group)
      },true):undefined
    dragAcross(e,el,(_dx,_dy,ev) => {
      if(hold&&Math.abs(_dx)+Math.abs(_dy)>2)hold()
      else if(hold&&dx===0&&dy===0)return
      const p = point(ev)
      if (piano&&action==='draw'&&e.shiftKey) {
        const length=clamp(snapper.delta(at,p.time-at,ev.altKey?0:quantum),ev.altKey||snapper.magnetic?tick:quantum||tick,1_000_000)
        if(lastLength.current===length)return
        lastLength.current=length
        const ratio=length/Math.max(savedStamp?stampSpan(stamp,len):len,1e-7)
        const pickup=created.reduce((amount,i)=>Math.max(amount,at-i.start),0)
        const offset=Math.max(0,pickup*ratio-at)
        write(created.map(i=>({...i,start:Math.max(0,offset+at+(i.start-at)*ratio),length:Math.max(1e-7,i.length*ratio)})),group)
        return
      }
      if (action === 'paint' || e.shiftKey) {
        const spacing = Math.max(len,tick)
        const target = clamp(Math.floor((p.time-at)/spacing),-4096,4096)
        const next: Item[] = []
        for (let n = Math.min(0,target);n <= Math.max(0,target);n++) {
          if (painted.has(n)) continue
          painted.add(n)
          const time = at + n*spacing
          if (time < 0 || hitAt({...start,time})) continue
          next.push(...create(time,start.row))
        }
        if (next.length) write(next,group)
        return
      }
      const shift = ev.metaKey||ev.ctrlKey?0:snapper.delta(at,p.time-start.time,ev.altKey?0:quantum,at+len)
      const row=ev.shiftKey&&!e.shiftKey?0:p.row-start.row
      if (shift === dx && row === dy) return
      if (piano && pianoTools.preview && dy !== row) preview(scaledPitch(127-start.row-row,p.time),undefined,undefined,undefined,color)
      dx = shift
      dy = row
      write(scaleItems(moved(created,dx,dy,rows-1)),group)
    },()=>{hold?.();if(hold)setHoldHint('')})
  }

  const overviewArrows=(amount:number)=>(
    <button title={amount<0?'Scroll left one bar':'Scroll right one bar'}
      onClick={()=>grid.current?.scrollBy({left:amount*meter.at(view.x/px).bar*px})}>
      {amount<0?<ChevronLeft size={13}/>:<ChevronRight size={13}/>}
    </button>)
  function rowScale(height:number){
    const y=view.height/2
    const index=layout.at(view.y+y)
    const next=rowLayout(project.tracks,height,piano)
    const top=next.top(index)+(view.y+y-layout.top(index))*next.size(index)/layout.size(index)
    pinchZoom(px,height,view.x,top-y)
  }
  const navigate = (e: Pointer<HTMLDivElement>) => {
    e.stopPropagation()
    e.preventDefault()
    if(e.button===2)return restoreZoom()
    if(e.button===1)return fitHorizontal()
    const rect = e.currentTarget.getBoundingClientRect()
    const side=(e.target as HTMLElement).dataset.edge
    if(side==='left'||side==='right') {
      const left=view.x/px,right=(view.x+view.width)/px
      previousZoom.current={px,row:rowH,x:view.x,y:view.y}
      let current=px
      return drag(e,dx=>{
        const next=resizeOverview(side,dx*span/rect.width,left,right,span,view.width,minPx,maxPx)
        if(current===next.px)grid.current!.scrollLeft=next.x
        else {
          pendingZoom.current={x:next.x,y:view.y}
          setPx(next.px)
          current=next.px
        }
      })
    }
    const start = (e.clientX-rect.left)*width/rect.width
    const inside=start>=view.x&&start<=view.x+view.width
    if(!inside&&(piano?theme.incremental:display.v.incremental)){
      const rail=e.currentTarget
      let target=start
      let timer:number|undefined
      const advance=(delay:number)=>{
        const el=grid.current
        if(!el||!rail.isConnected)return
        const left=el.scrollLeft
        const next=railPage(left,el.clientWidth,target,meter.at(left/px).beat*px)
        el.scrollLeft=next
        if(el.scrollLeft!==left)timer=window.setTimeout(()=>advance(125),delay)
      }
      advance(330)
      return drag(e,(_dx,_dy,ev)=>{
        target=(ev.clientX-rect.left)*width/rect.width
        clearTimeout(timer)
        advance(125)
      },()=>clearTimeout(timer))
    }
    const offset=inside?start-view.x:view.width/2
    const move = ({clientX}:{clientX:number}) => {
      const el = grid.current
      if (el) el.scrollLeft = (clientX-rect.left)*width/rect.width-offset
    }
    move(e)
    drag(e,(_dx,_dy,ev)=>move(ev))
  }

  const muteTrack = (row:number,solo:boolean,group=false)=>{
    const plan=planMute(project,row,solo,group,tracks,soloState.current)
    if(!plan)return
    soloState.current=plan.memory
    edit(plan.apply)
  }
  const trackAt=useCurrentCallback((clientY:number)=>point({clientX:0,clientY}).row)

  const selectedPitches=useMemo(()=>{
    const keys=new Set<number>()
    if(piano&&selected.size)for(const item of items)if('pitch' in item&&selected.has(item.id))keys.add(item.pitch)
    return keys
  },[items,piano,selected])
  const keyVoice=useRef<AbortController|undefined>(undefined)
  useEffect(()=>{
    const release=()=>{keyVoice.current?.abort();keyVoice.current=undefined;setHighlightKey(-1)}
    window.addEventListener('blur',release)
    return ()=>{window.removeEventListener('blur',release);keyVoice.current?.abort()}
  },[channel.id])
  const playKey = (e: Pointer<HTMLDivElement>) => {
    const top = e.currentTarget.getBoundingClientRect().top
    if(e.button===1){
      e.preventDefault()
      const anchor=e.clientY-top
      const {scrollTop,scrollLeft}=grid.current!
      const row=(scrollTop+anchor)/rowH
      let previous=rowH
      return drag(e,(_,dy)=>{
        const next=clamp(Math.round(rowH*Math.exp(-dy/145)),10,34)
        if(next===previous)return
        previous=next
        pendingZoom.current={x:scrollLeft,y:row*next-anchor}
        setRowH(next)
      })
    }
    if(e.button!==0)return
    if(e.ctrlKey||e.metaKey){
      e.preventDefault()
      const el=grid.current!
      el.focus({preventScroll:true})
      const row=(y:number)=>clamp(Math.floor((y-top+el.scrollTop)/rowH),0,127)
      const anchor=row(e.clientY)
      const base=e.shiftKey?selected:new Set<string>()
      let last=-1
      const choose=(y:number)=>{
        const focus=row(y)
        if(last===focus)return
        last=focus
        const low=Math.min(anchor,focus),high=Math.max(anchor,focus)
        const hits=grouped(items.filter(n=>rowOf(n)>=low&&rowOf(n)<=high))
        setSelected(new Set([...base,...hits.map(n=>n.id)]))
      }
      choose(e.clientY)
      return dragAcross(e,el,(_,__,event)=>choose(event.clientY),undefined,true,undefined,false)
    }
    if(playing&&!e.shiftKey)return
    let prev=-1,since=0
    let voice:AbortController
    const play = ({clientY}: {clientY:number}) => {
      const pitch=clamp(127-Math.floor((clientY-top+(grid.current?.scrollTop??view.y))/rowH),0,127)
      if(pitch===prev)return
      setHighlightKey(pitch)
      keyVoice.current?.abort()
      voice=new AbortController()
      keyVoice.current=voice
      since=performance.now()
      preview(pitch,undefined,90,voice.signal,color)
      prev=pitch
    }
    play(e)
    drag(e,(_dx,_dy,ev)=>{if(voice===keyVoice.current)play(ev)},()=>{
      if(voice!==keyVoice.current)return
      setHighlightKey(-1)
      keyVoice.current=undefined
      const lead=75-(performance.now()-since)
      if(lead>0)window.setTimeout(()=>voice.abort(),lead)
      else voice.abort()
    })
  }

  const placement=usePlacementMenus(props,{focus:focusLane,pick:setSource,select:setSelected,lfo:modulate})
  const placementMenu=useCurrentCallback(placement.context)
  const uniquePlacement=useCurrentCallback(placement.unique)
  const levels=useLevelMenu(props,selected,audio,clipTools.clock,latestProject,takes.partners)
  const handleMenu=useCurrentCallback(levels.show)
  const handleTargets=useCurrentCallback(levels.targets)
  const menus=usePlaylistMenus({...props,selectPattern},setSelected,muteTrack,placement.place,clipTools.context,trackMode.options,takes.menuItems,
    {selected,tracks,levels:levels.controls,unit:rowH,arrangeRows,bounce:startBounce,merge,link,audio,renderPatterns})
  const {trackMenu,renameTrack}=menus
  const patternMenu=useCurrentCallback(menus.patternMenu)
  const newPattern=useCurrentCallback(addPattern)
  const renamePattern=useCurrentCallback(menus.renamePattern)
  const editWave=useCurrentCallback((c:Channel)=>props.openWave?.(c))
  const showPiano=useCurrentCallback((id:string,channel?:string)=>{
    const score=patterns.get(id)
    if(score&&!score.notes.length&&score.events?.length&&props.openEvents) {
      selectPattern(score.id)
      props.openEvents(score.events[0])
    } else openPiano(id,channel)
  })
  const muted = useMemo(() => new Set(project.mutedTracks),[project.mutedTracks])
  const score=useMemo(()=>{
    const visible = (item: Item) => item.start <= to && endOf(item) >= from && rowOf(item) >= firstRow && rowOf(item) < lastRow && layout.size(rowOf(item))>0
    const passive=piano&&ghost?compactItems(showing.filter(n=>n.channel!==channel.id&&visible(n)),px,selected):[]
    const clipClass = (item: Item) => 'daw-ed-item ' + ('pitch' in item ? 'daw-ed-note' : 'daw-ed-clip') +
      ('track' in item&&layout.size(item.track)<24?' slim':'')+('pattern' in item&&item.take?' take':'')+(enabled(item)?'':' filtered') + (selected.has(item.id) ? ' selected' : '') + (item.muted || ('track' in item && muted.has(item.track)) ? ' muted' : '')
    const bounds = (i: Item) => ({left:i.start*px, top:layout.top(rowOf(i)), width:Math.max(2,i.length*px),height:layout.size(rowOf(i))})
    return <>
      {piano&&ghost&&guide&&(outputs&&guide.notes.length>80?
        denseGhosts(compactItems(guide.notes.filter(visible),px,selected),px,from*px,Math.max(1,Math.min(width,to*px)-from*px),
          firstRow*rowH,(lastRow-firstRow)*rowH,n=>layout.top(rowOf(n)),rowH,byChannel):
        compactItems(guide.notes.filter(visible),px,selected).map(n=>
        <div key={'guide-'+n.id} className="daw-ed-ghost reference" style={bounds(n)}
          title={guide.name+' · '+noteName(n.pitch)}>{n.length*px>37&&noteName(n.pitch)}</div>))}
      {passive.length>80&&!editable&&!passive.some(n=>selected.has(n.id))?
        denseGhosts(passive,px,from*px,Math.max(1,Math.min(width,to*px)-from*px),firstRow*rowH,
          (lastRow-firstRow)*rowH,n=>layout.top(rowOf(n)),rowH,tinted?byChannel:undefined):passive.map(n =>
        <div key={n.id} data-ghost-note={n.id} data-voice={n.length*px>=34?byChannel.get(n.channel)?.name:undefined}
          className={'daw-ed-ghost'+(editable?' editable':'')+(tinted?' tinted':'')+(selected.has(n.id)?' selected':'')+(n.muted?' muted':'')}
          style={tinted?{...bounds(n),...vars({'--voice':byChannel.get(n.channel)?.color??'#acbfcc'})}:bounds(n)}
          title={(byChannel.get(n.channel)?.name??'Ghost')+' · '+noteName(n.pitch)+' · Double right-click to switch channel'}>
          {editable&&n.length*px>35&&(byChannel.get(n.channel)?.name??noteName(n.pitch))}
        </div>)}
      {piano&&compactItems(repeats.filter(visible),px,selected).map(n=>
        <div key={'rack-'+n.id} className={'daw-ed-ghost repeat'+(n.channel===channel.id?' current':'')+(n.muted?' muted':'')}
          style={{...bounds(n),...vars({'--note-color':noteColor(n,palette)})}}>
          {n.length*px>=24&&noteName(n.pitch)}
        </div>)}
      {compactItems(drawn.filter(visible),px,selected).map(item => {
        if ('pitch' in item) return <div key={item.id} className={clipClass(item)+(item.start>=(loops.get(item.channel)??Infinity)-1e-8?' beyond-loop':'')} style={{...bounds(item),...vars({
          '--note-color':noteColor(item,palette),'--note-ink':inks[item.color??0]!,
        })}}
          title={(item.start>=(loops.get(item.channel)??Infinity)-1e-8?'Silent beyond channel loop · ':'')+(named&&names.has(item.pitch)?names.get(item.pitch)+' · ':'')+noteName(item.pitch)+' · Color '+groupNumber(item)+' · '+propertyLabels[parameter]+' '+propertyText(parameter,propertyLevel(item,parameter))+
            (item.slide?' · Slide':'')+(item.portamento?' · Portamento':'')+' · Double-click for properties'}>
          {item.length*px>36?<span className="daw-note-name">{named&&item.length*px>45?names.get(item.pitch)??noteName(item.pitch):noteName(item.pitch)}</span>:
            item.length*px >= (item.slide||item.portamento?35:19) && noteName(item.pitch)}
          {item.slide&&<Articulation type="slide"/>}{item.portamento&&<Articulation type="portamento"/>}<i/><b/>
        </div>
        if('source' in item) {
          const info=labels?.get(item.source)
          if(!info)return null
          const {lane,name,color,initial,center}=info
          return <div key={item.id} inert={!enabled(item)} className={clipClass(item)+' placement'} title={name}
            style={{...bounds(item),...vars({'--clip':color})}}>
            <AutomationClipBody beat={beat} lane={lane} item={item} name={name} color={color}
              px={px} height={layout.size(item.track)} x={from*px} width={(to-from)*px} snap={snap} baseline={initial}
              center={center} edit={edit} interactive={tool==='draw'} selected={selected.has(item.id)}
              tool={curveMode==='step'?'step':'point'} slide={curveMode==='slide'} shape="linear" context={e=>placementMenu(e,lane,item)} unique={()=>uniquePlacement(item)}
              focus={()=>{setSource(item.source);setSelected(new Set([item.id]))}}/>
          </div>
        }
        const p = patterns.get(item.pattern)
        if (!p) return null
        const clipWidth=item.length*px
        const tiny=clipWidth<34
        const compact=clipWidth<69?shortClipName(p.name,clipWidth):p.name
        const sample=audio.get(p.id)
        const image=sample&&clipTools.views.get(sample.id)
        const inset=image?Math.max(0,(from-item.start)*px):0
        const crop=image?Math.max(1,Math.min(item.length*px-2-inset,(to-item.start)*px-inset)):0
        const dynamic=sample?.peaks?.length&&(clipTools.clock.dynamic||Math.abs(clipTools.clock.bpm(0)-project.bpm)>1e-7||
          takes.showGain&&(item.gain??1)!==1||takes.showFade&&(!!item.fadeIn||!!item.fadeOut))
        if(item.length*px<9)return <div key={item.id} inert={!enabled(item)} className={clipClass(item)} title={p.name}
          style={{...bounds(item),...vars({'--clip':p.color})}}/>
        return <div key={item.id} data-take-lane={item.takeLane} inert={!enabled(item)} className={clipClass(item)}
          title={item.takeLane?'Take '+item.takeLane+' · W to comp · '+p.name:sample?p.name+' · Double-click to edit audio · Alt-double-click for properties':p.name} style={{...bounds(item),...vars({'--clip':p.color})}}>
          <div className={'daw-ed-title'+(clipWidth<20?' narrow':tiny?' tiny compact':clipWidth<69?' compact':'')}><span className="daw-ed-label"><button type="button" title={p.name+' clip menu'} aria-label={p.name+' clip menu'}
            onPointerDown={e=>{if(e.button===0)e.stopPropagation()}} onDoubleClick={e=>e.stopPropagation()}
            onClick={e=>patternMenu(e,p,item)}>
            {clipWidth<20?compact:clipWidth<69?'▾':<svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor">
              <path d={audio.has(p.id)?'M1 5v2M3 2v8M5 4v4M7 1v10M9 3v6M11 5v2':'M1 2h10v8H1ZM3.5 2v5m2.5-5v5m2.5-5v5'}/>
            </svg>}
          </button>{item.take&&<button className={'daw-take-badge'+(item.takeLane?'':' print')}
            title={item.takeLane?'Edit take '+item.takeLane:'Edit comp'} onPointerDown={e=>e.stopPropagation()}
            onDoubleClick={e=>e.stopPropagation()} onClick={()=>{chooseTake(item);openComp(true)}}>
            {item.takeLane?'T'+item.takeLane:'Comp'}
          </button>}{clipWidth>=20&&<span className="daw-ed-name">{sample&&clipTools.busy===sample.id?'Analyzing… ':''}{compact}</span>}</span></div>
          {image&&sample&&image.sample===sample.sample?
            <AudioImage a={p} c={sample} clip={item} bpm={project.bpm} clock={clipTools.clock} px={px}
              mode={image} width={crop} offset={inset} gain={takes.showGain} fades={takes.showFade}/>:
            dynamic?<TimedAudioScore a={p} c={sample!} clip={item} bpm={project.bpm} clock={clipTools.clock} px={px}
            gain={takes.showGain} fades={takes.showFade}/>:
            <Score path={traces.get(p.id)?.(item.offset)??paths.get(p.id)??''} events={envelopes.get(p.id)} repeat={!!periods.get(p.id)}
              length={periods.get(p.id)||p.length} offset={item.offset} width={item.length}/>}
          {item.length*px>=20&&<><i/><b/></>}
          {item.take&&<TakeUsage clip={item} period={p.length} group={takes.prints.get(item.take)?.get(item.pattern)}/>}
          {((tool==='draw'&&clipWidth>=(sample?28:44))||!!item.fadeIn||!!item.fadeOut||(item.gain??1)!==1)&&
            <ClipControls clock={clipTools.clock} menu={handleMenu} targets={handleTargets} audio={!!sample} partners={takes.partners?.get(item.id)} showFades={takes.show} snapFade={takes.snapFade} clip={item} name={p.name} px={px} rowHeight={layout.size(item.track)} trackAt={trackAt} snap={snap} edit={edit} select={setSelected} full={tool==='draw'}/>}
        </div>
      })}
    </>
  },[curveMode,takes.show,takes.partners,takes.showGain,takes.showFade,takes.snapFade,takes.prints,chooseTake,openComp,names,named,drawn,enabled,showing,tinted,palette,inks,channel.id,audio,clipTools.clock,clipTools.views,clipTools.busy,project.bpm,piano,ghost,repeats,loops,guide,outputs,selected,muted,patterns,paths,envelopes,periods,traces,px,rowH,from,to,firstRow,lastRow,patternMenu,tool,snap,edit,parameter,layout,trackAt,editable,byChannel,labels,placementMenu,uniquePlacement,width])
  const barPx=bar*px*2**Math.max(0,Math.ceil(Math.log2(3/(bar*px))))
  const beatPx=beat*px>=3?beat*px:barPx
  const unit=snap&&snap<beat&&Number.isInteger(beat/snap)?snap:Math.min(1,beat)
  const gridStep=unit*px>=(piano?3:5)?unit*px:beatPx
  const gridStyles = vars({'--view-start':view.x+'px','--view-end':view.x+view.width+'px','--bar':barPx+'px','--beat':beatPx+'px','--step':gridStep+'px','--line':rowH+'px','--overview':mainHeight > 200 ? !piano&&display.v.double?'38px':'19px' : '0px','--flag-height':ruler.markerCount?'17px':'0px'})
  const toolButton = (label:string, onClick:()=>void, Icon: typeof Plus, enabled?:boolean) =>
    <button type="button" title={label==='Slice (C)'?label+' · Right-click for playhead and time selection cuts':
      label==='Audition (Y)'&&piano?label+' · Drag to scrub · Hold Shift to include visible ghost channels':
      label==='Zoom (Z)'?label+' · Right-click for view and row sizes':label}
      aria-label={label} aria-pressed={enabled} onClick={onClick}><Icon size={15}/></button>
  const editorMode=piano?'pattern':'song'
  const localPlay=playing&&mode===editorMode&&!props.hidePlayhead
  const playOrigin=useRef(0)
  useLayoutEffect(()=>{
    if(localPlay)playOrigin.current=step
  },[localPlay])
  const styleClass=(theme.indicator?'':' no-indicator')+(theme.rounded?' daw-note-rounded':'')+(theme.shadow?' daw-note-shadow':'')+(theme.sticky?' daw-note-sticky':'')+
    (controls&&pianoTools.above?' daw-ed-above':'')
  return <div className={'daw-editor '+(piano ? 'is-piano keys-'+pianoTools.keyboard+styleClass+(named?' named-keys':'')+(pianoTools.left?'':' right-resize-only'):'is-playlist'+display.classes+(leftTrim?'':' right-resize-only'))}
    onPointerDown={e=>{if(e.button===3&&!e.defaultPrevented&&props.openProjectPicker){e.preventDefault();props.openProjectPicker()}}}
    onAuxClick={e=>{if(e.button===3)e.preventDefault()}}
    style={piano?{...gridStyles,...vars({'--grid-light':tints[0],'--grid-dark':tints[1]})}:{...gridStyles,...display.style}} onContextMenu={e => e.preventDefault()}>
    {background.input}
    {holdHint&&<output className="daw-hold-hint">{holdHint}</output>}
    <EditorToolbar>
      <button type="button" title="Edit menu" aria-label="Edit menu" onClick={actions}><ChevronRight size={14} fill="currentColor"/></button>
      {piano && <button type="button" title="Piano roll tools" aria-label="Piano roll tools"
        onContextMenu={()=>setProcessor('Chord progression')} onPointerDown={e=>{if(e.button===1){e.preventDefault();setProcessor('Riff machine')}}}
        onClick={e=>menu(e,pianoCommands())}><Wrench size={14}/></button>}
      {!piano && toolButton('Pattern picker',() => setShowPicker(!showPicker),PanelLeft,showPicker)}
      <SnapControl menu={menu} project={project} main={mainSnap} setMain={setSnap} local={localSnap} choose={pickSnap}
        length={piano?lastLength:undefined}/>
      {piano&&<button type="button" data-score-widget="scales" aria-label="Snap to scale"
        title={'Snap edited notes to scale · '+noteName(currentKey.root).slice(0,-1)+' '+currentKey.scale+' · Right-click to choose a scale'}
        aria-pressed={forceScale&&(followMap||scale!=='Chromatic')} onContextMenu={scaleMenu}
        onClick={e=>!followMap&&scale==='Chromatic'?scaleMenu(e,true):setForceScale(!forceScale)}><Music2 size={15}/></button>}
      {piano&&<button type="button" data-score-widget="stamps" aria-label="Chord stamp tools" title="Chord stamp tools · Drop an FSC stamp · Right-click to stamp instant harmony"
        aria-pressed={chord!=='Note'} onClick={stampMenu} onContextMenu={e=>{e.preventDefault();instantHarmony()}}><Stamp size={14}/></button>}
      {selectableTools.map(([name,key,Icon]) => <Fragment key={name}>
        {piano&&name==='slice'&&<button type="button" aria-label="Interpolate (I)"
          title="Interpolate event data (I) · Drag in the lower event lane" aria-pressed={!!eventControl&&controls&&eventTool==='Interpolate'}
          disabled={!eventControl&&!pattern.events?.length&&!props.openEvents} onClick={interpolate}><Spline size={15}/></button>}
        <span onContextMenu={name==='slice'?e=>menu(e,sliceCommands()):name==='select'&&piano?pianoTools.choose:
        name==='zoom'?e=>menu(e,zoomMenu()):
        name==='draw'?e=>{
          e.preventDefault()
          message('Draw shortcuts','Right Shift slices. Right Shift + right-click keeps the longer side. Hold the right mouse button over empty space for the knife. Right-click and scroll to change tools. Hold middle and right to choose from a menu. '+(piano?'Right Shift + drag a selected note end stretches the score. Shift-drag a chord edge or cut to resize both sides. After grabbing, Shift locks pitch and Ctrl locks time. Ctrl-drag the keyboard to select pitches. Enable Click-and-hold note tools in Piano roll options to copy, glue touching notes or cycle slide and portamento. ':'Shift + V + drag makes an independent copy. Right Shift + drag the final clip edge rescales positions. ')+'Double-tap to add. Drag an item to edit. Swipe with two fingers to scroll, pinch to zoom or rotate to resize rows. Tap with two fingers to fit. Hold opposite corners starting at bottom-left to select, or top-right to zoom.')
        }:undefined}>
        {toolButton(name[0]!.toUpperCase()+name.slice(1)+' ('+key+')',() => name==='comp'?openComp(tool!=='comp'):setTool(name),Icon,name === tool)}
      </span></Fragment>)}
      {props.playEditor&&<button type="button" aria-pressed={localPlay} aria-label={'Play or pause '+(piano?'pattern':'song')}
        title={'Play / Pause '+(piano?'pattern':'song')+' · Right-click to stop or return to start'}
        disabled={props.recording}
        onClick={()=>props.playEditor?.(editorMode)}
        onContextMenu={e=>{
          e.preventDefault()
          if(props.recording)return
          if(playing){
            props.stopTransport?.()
            if(localPlay&&props.stopTransport)props.seek(playOrigin.current,editorMode)
          } else props.seek(0,editorMode)
        }}>
        {localPlay?<Pause size={13} fill="currentColor"/>:<Play size={13} fill="currentColor"/>}
      </button>}
      {toolButton('Quantize to grid',align,Diamond)}
      <i/>
      {piano ? <>
        <button type="button" aria-label="Ghost channels" aria-pressed={ghost} title={(guide?'Reference · '+guide.name+' · ':'')+'Ghost channels (Alt+V) · Cmd/Ctrl-click to filter · Shift-click to edit · Right-click for options'}
          className={editable?'editable-ghosts':''} onContextMenu={ghostMenu}
          onClick={e=>e.ctrlKey||e.metaKey?toggleGhostList():e.shiftKey?toggleEditable():setGhost(!ghost)}><Ghost size={15}/></button>
        <button type="button" aria-label="Channel loop point" aria-pressed={!!loopLength}
          title={'Channel loop point'+(loopLength?' · '+Number(loopLength.toFixed(3))+' steps':'')+' · Burn loop to Piano roll'}
          onClick={loopMenu} onContextMenu={loopMenu}><Repeat2 size={15}/></button>
        <select aria-label="Scale root" title="Scale root" value={root} onChange={e=>{setRoot(Number(e.target.value));e.currentTarget.blur()}}>
          {range(0,12).map(n=><option key={n} value={n}>{noteName(n).slice(0,-1)}</option>)}
        </select>
        <button type="button" className="daw-ed-scale" data-score-widget="scales" title={'Scale highlighting and snap · '+currentKey.scale+' · Drop an FSC scale'} aria-label="Scale highlighting and snap"
          aria-pressed={scale!=='Chromatic'} onClick={scaleMenu}>
          {forceScale && currentKey.scale!=='Chromatic' && <Magnet size={10}/>}
          <span>{currentKey.scale==='Chromatic' ? 'Scale' : currentKey.scale.replace(/^User · /,'')}</span>
          <ChevronRight size={10}/>
        </button>
        <select data-score-widget="stamps" aria-label="Chord stamp" title="Chord stamp · Right-click for inversions and single use" value={chord} data-note={chord==='Note'}
          onContextMenu={stampMenu} onChange={e=>{
            setChord(e.target.value)
            if(tool!=='paint')setTool('draw')
            e.currentTarget.blur()
          }}>
          <option>Note</option>
          {!!library.stamps.length&&<optgroup label="My stamps">
            {library.stamps.map(row=><option key={row.name} value={stampTitle(row.name)}>{row.name}</option>)}
          </optgroup>}
          {!!library.scales.length&&<optgroup label="My scales">
            {library.scales.map(row=><option key={row.name} value={'Scale · '+scaleTitle(row.name)}>{row.name}</option>)}
          </optgroup>}
          {Object.entries(stampSets).map(([name,options])=><optgroup key={name} label={name}>
            {options.map(value=><option key={value}>{value}</option>)}
          </optgroup>)}
        </select>
        {chord!=='Note'&&<button title="Stamp options" aria-label="Stamp options" onClick={stampMenu}>
          {inversion||onlyOne?(inversion>0?'+':'')+(inversion||'1×'):<ChevronRight size={12}/>}
        </button>}
        <select aria-label="Target channel" title="Target channel · Scroll for used channels · Ctrl-scroll for all · Right-click for instrument · Shift-right-click for piano roll options" value={channel.id}
          onContextMenu={e=>{
            if(!props.openChannel||e.shiftKey)return pianoTools.options(e)
            e.preventDefault()
            props.openChannel(channel.id)
          }}
          onWheel={e=>{if(e.deltaY&&(!e.ctrlKey&&!e.metaKey?used.size:true))switchChannel(Math.sign(e.deltaY),!e.ctrlKey&&!e.metaKey)}} onChange={e => {selectChannel(e.target.value);e.currentTarget.blur()}}>
          {pianoTools.channels.map(c => <option key={c.id} value={c.id}>{used.has(c.id) ? '✓ ':''}{c.name}</option>)}
        </select>
        {ruler.controls}
      </> : <>
        {takes.fades}
        {(currentKind==='audio'||crossing.enabled)&&<button type="button" title={crossing.loading?'Analyzing audio sources…':
          'Snap slices and trim edges to nearby zero crossings · Alt bypasses'} aria-label="Zero-crossing edits"
          aria-pressed={crossing.enabled} onClick={crossing.toggle}>{crossing.loading?'…':<Crosshair size={14}/>}</button>}
        {toolButton('Mixer automation',() => setAutomation(!automation),Spline,automation)}
        {toolButton('Edit only the current clip type',()=>focusOnly(!focusKind),Filter,focusKind)}
        {currentKind==='automation'?<div className="daw-ed-modes">
          {modes.map((mode,index)=><button key={mode} type="button" aria-pressed={curveMode===mode} title={curveHelp[mode]}
            aria-label={curveOptions[index]!.text} onClick={curveOptions[index]!.run}>{mode==='step'?'Step':'Slide'}</button>)}
        </div>:<>
        <select aria-label="Audio edge editing" title="Drag edges to trim, stretch with pitch preserved or resample · Copy modes isolate linked clips · Shift+M toggles stretch"
          className={'daw-audio-edge'+(audioEdge==='trim'?'':' active')+(copyStretch?' copy':'')} value={edges}
          onChange={e=>{setAudioEdge(e.target.value as Edge);e.currentTarget.blur()}}>
          <option value="trim">Trim</option>
          <optgroup label="All linked clips">
            <option value="stretch">Stretch</option>
            <option value="resample">Resample</option>
          </optgroup>
          <optgroup label="Create a variant for linked clips">
            <option value="stretch-copy">Stretch copy</option>
            <option value="resample-copy">Resample copy</option>
          </optgroup>
        </select>
        </>}
        <ArrangementPicker project={project} edit={edit} range={props.range} cursor={head??0} selected={selected}
          recording={props.recording} merged={(ids,step)=>{
            props.setRange?.(undefined,'song')
            setSelected(ids)
            selectTracks(new Set())
            setSource(undefined)
            setLane(undefined)
            focusOnly(false)
            grid.current!.scrollLeft=Math.max(0,step*px-28)
          }}/>
        <button type="button" className="daw-ed-current" title="Current clip source · Click to choose · Right-click for Project picker (Ctrl+F8)"
          onClick={e=>sourceMenu(e,currentKind)} onContextMenu={e=>props.openProjectPicker?props.openProjectPicker():sourceMenu(e,currentKind)}>
          <ChevronRight size={12}/><span>{activeSource?.name??pattern.name}</span>
        </button>
      </>}
      <div className="daw-ed-gap"/>
      {selected.size > 0 && toolButton('Delete selection',removeSelection,Trash2)}
      {toolButton('Fit to timeline (Shift+4)',fitHorizontal,Scan)}
      {toolButton('Zoom out (Page Down)',() => zoom(.8),ZoomOut)}
      {toolButton('Zoom in (Page Up)',() => zoom(1.25),ZoomIn)}
      {toolButton('Shorter rows',() => zoom(.8,true),Minus)}
      {toolButton('Taller rows',() => zoom(1.25,true),Plus)}
    </EditorToolbar>
    {piano&&ghostChannels.expanded&&<GhostChannels {...ghostChannels} channels={project.channels} used={used}
      current={channel.id} choose={selectChannel} pin={props.pinChannel} enabled={ghost} enable={setGhost}/>}
    <SnapContext.Provider value={snapper}>
    <div className="daw-ed-body">
      {showPicker && !piano && <Picker project={project} hear={hear} playing={takes.playing} paths={paths} envelopes={envelopes} audio={audio} selected={pattern.id} select={selectPattern} open={showPiano}
        openWave={props.openWave?editWave:undefined} add={newPattern} context={patternMenu} rename={renamePattern} edit={edit}
        lane={automation?highlightLane:undefined} focus={focusLane} source={activeSource?.lane.id} pick={pickLane} menuLane={placementMenu}/>}
      <div className="daw-ed-main">
        {piano?<NoteLaunch color={color} choose={setColor} flag={flag} toggle={toggleFlag} selected={!!selected.size}
          apply={applyColor} select={selectColor} customize={()=>customize(true)}/>:<div className={'daw-ed-options'+(mainHeight<=200?' small':'')}>
          <div className="daw-ed-corner">
            {([['audio',AudioWaveform],['automation',Spline],['pattern',Piano]] as const).map(([name,Icon])=>
              <button type="button" title={'Focus '+name+' clips · Right-click to choose source · Click again to show all'} onContextMenu={e=>sourceMenu(e,name)} aria-label={'Focus '+name+' clips'}
                key={name} aria-pressed={currentKind===name} className={kind===name?'focused':''}
                onClick={()=>switchKind(name)}><Icon size={13}/></button>)}
          </div>
          {ruler.controls}
        </div>}
        <div className="daw-ed-ruler" title="Seek · Right-click for markers · Right-drag to loop · Ctrl-drag to select · Shift-drag to copy" onPointerDown={ruler.rulerPointer}>
          <div className="daw-overview-row" onPointerDown={e=>e.stopPropagation()}>
            {overviewArrows(-1)}
            <div className="daw-ed-overview" title="Drag to scroll · Drag an edge to zoom · Middle-click to fit · Right-click to restore" onPointerDown={navigate}>
              {(piano?theme.mini:display.v.mini)&&<Overview items={drawn} patterns={patterns} pixels={view.width} width={width/px}
                markers={piano||!display.v.markers?undefined:project.markers}/>}
              <span style={{left:view.x/width*100+'%',width:view.width/width*100+'%'}}>
                <i data-edge="left" title="Zoom from start"/><i data-edge="right" title="Zoom from end"/>
              </span>
              {head!==null&&<b style={{left:head*px/width*100+'%'}}/>}
            </div>
            {overviewArrows(1)}
            <button title="Vertical zoom · Drag up or down · Double-click to reset" aria-label="Vertical zoom"
              onDoubleClick={()=>rowScale(defaultRow)} onPointerDown={e=>{
                if(e.button!==0)return
                e.preventDefault()
                drag(e,(_,dy)=>rowScale(clamp(Math.round(rowH*2**(-dy/90)),piano?10:16,piano?34:140)))
              }}
              onClick={e=>{if(!e.detail)rowScale(defaultRow)}}
              onContextMenu={e=>menu(e,(piano?[10,13,17,22,28,34]:[16,23,32,44,53,66,81,100,140])
                .map(height=>({text:height+' px',checked:rowH===height,run:()=>rowScale(height)})))}>
              <ChevronsUpDown size={14}/>
            </button>
          </div>
          <div className={'daw-ed-bars'+(meter.changesMeter?' variable':'')} style={{left:-view.x,width}}>
            <RulerBars map={meter} from={from} to={to} px={px} snap={snap} piano={piano}/>
          </div>
          {ruler.strip}
          {head !== null && <div className="daw-ed-marker" style={{left:headX}}/>}
        </div>
        <div className="daw-ed-headers" onPointerDown={piano ? playKey : undefined}
          onWheel={e => {if (grid.current) grid.current.scrollTop += e.deltaY}}>
          {lines.map(row => {
            const pitch = 127-row
            const style = {top: row*rowH-view.y,height:rowH}
            const label=names.get(pitch)??(mapping?mapped?.labels.get(pitch):undefined)
            if (piano) return <div key={row} title={(label?label+' · ':'')+noteName(pitch)+' · Hold to preview · Shift while playing · Middle-drag to zoom · Ctrl-drag to select notes by pitch · Shift adds · Right-click for options'} style={style}
              onContextMenu={e=>{
                const anchor=e.currentTarget
                menu(e,[
                {text:'Insert key switches…',run:()=>{setTrigger(pitch);setProcessor('Key switches')}},
                {text:'Instrument layers and MIDI effects…',disabled:!props.openLayers,run:()=>props.openLayers?.(channel.id)},
                {text:'Name key…',run:()=>rename({title:noteName(pitch)+' key label',value:names.get(pitch)??'',save:name=>{keyLabel(pitch,name);showLabels(true)}})},
                {text:'Clear key name',disabled:!channel.keys?.[pitch],run:()=>keyLabel(pitch)},
                {text:'Edit key labels and presets…',run:()=>showMusic({section:'labels',focus:pitch})},
                {text:'Show key names',checked:showNames,run:()=>showLabels(!showNames)},
                mapChoice,
                {text:'Keyboard style and labels…',run:()=>pianoTools.options({...e,currentTarget:anchor,preventDefault:()=>e.preventDefault()})},
                {text:'Select '+noteName(pitch)+' notes',run:()=>setSelected(idsOf(items.filter(n=>rowOf(n)===row)))},
                {text:'Select this pitch in all octaves',run:()=>setSelected(idsOf(items.filter(n=>(rowOf(n)-row)%12===0)))},
                {text:'Set scale root to '+noteName(pitch).replace(/[0-9]/g,''),run:()=>setRoot(pitch%12)},
              ])}}
              className={'daw-ed-key'+(isBlack(pitch)?' black':'')+(pitch === highlightKey ? ' pressed' : '')+(selectedPitches.has(pitch)?' chosen':'')}>
              {named&&label?<><span>{label}</span>{noteName(pitch)}</>:
                pianoTools.labeled(pitch,isBlack(pitch),root,scale)&&<em>{noteName(pitch)}</em>}
            </div>
            return <TrackHeader key={row} row={row} unit={rowH} project={project} edit={edit} muted={muted.has(row)}
              top={layout.top(row)-view.y} height={layout.size(row)} rename={renameTrack} context={trackMenu} mute={muteTrack}
              selected={tracks.has(row)} select={selectTrack} move={action=>arrangeRows(action,row)} drop={trackMode.drop} open={trackMode.open}
              arm={props.armBus} armMany={props.armMany} record={props.recordTrack} armed={props.recordBuses??(props.recordBus!==undefined?[props.recordBus]:[])} recording={props.recording} mixer={props.openMixer}/>
          })}
        </div>
        <div className="daw-ed-viewport" ref={grid} tabIndex={0}
          onPointerMoveCapture={e=>{
            hover.current={clientX:e.clientX,clientY:e.clientY}
            const line=highlightEdge.current
            if(!line)return
            const at=e.altKey?undefined:snapper.edge(point(e).time)
            line.hidden=at===undefined
            if(at!==undefined)line.style.left=at*px+'px'
          }}
          onPointerLeave={()=>{hover.current=undefined;if(highlightEdge.current)highlightEdge.current.hidden=true}} aria-label={piano ? 'Piano roll notes' : 'Playlist clips'}>
          <div ref={node=>{if(node&&!piano)dropGrid.set(node,snapper)}} data-daw-timeline={piano ? 'piano' : 'playlist'} data-step-width={px} data-row-height={rowH}
            {...pianoTools.magic}
            onPointerDownCapture={e=>{
              pianoTools.magic.onPointerDownCapture?.()
              if(e.pointerType==='touch'&&tool==='draw'&&(!e.isPrimary||(e.target as Element).closest('.daw-ed-title button:first-child'))) {
                e.stopPropagation()
                beginGesture(e)
              }
            }}
            className={'daw-ed-surface tool-'+tool+(meter.changesMeter?' variable':'')} style={{width,height:layout.total}} onPointerDown={beginGesture}
            onDoubleClick={e=>{
              if(performance.now()-lastTouch.current>450)openAt(e)
            }}
            onDragOver={e => {
              if(piano&&e.dataTransfer.types.some(t=>t==='Files'||t==='application/x-orion-pattern'))e.preventDefault()
              if (!piano && (e.dataTransfer.types.includes(automationTransfer)||e.dataTransfer.types.includes('application/x-orion-pattern') ||
                (props.audioDrop && e.dataTransfer.types.includes('Files')))) e.preventDefault()
            }}
            onDrop={e => {
              if (piano) {
                const clip=audio.get(e.dataTransfer.getData('application/x-orion-pattern'))
                const file=e.dataTransfer.files[0]
                if(!clip&&(!file||!file.type.startsWith('audio/')&&!/\.(wav|wv|aiff?|flac|mp3|aac|m4a|ogg|webm|opus)$/i.test(file.name)))return
                e.preventDefault()
                e.stopPropagation()
                if(clip)background.useAudio(clip)
                else if(file)void background.load(file)
                return
              }
              const {time,row} = point(e)
              const start = Math.min(1_000_000,meter.quantize(time,snap))
              const files = Array.from(e.dataTransfer.files)
              const audioFiles = files.filter(f => f.type.startsWith('audio/') || /\.(wav|aiff?|flac|mp3|aac|m4a|ogg|webm)$/i.test(f.name))
              if (audioFiles.length && audioFiles.length === files.length && props.audioDrop) {
                e.preventDefault()
                e.stopPropagation()
                props.audioDrop(audioFiles,row,start)
                return
              }
              const info=labels?.get(e.dataTransfer.getData(automationTransfer))
              if(info) {
                e.preventDefault()
                e.stopPropagation()
                const source=info.lane.id
                const clip={id:uid(),source,track:row,start,length:clipSpan(info.lane,project)}
                write([clip])
                setSource(source)
                setSelected(new Set([clip.id]))
                return
              }
              const p = patterns.get(e.dataTransfer.getData('application/x-orion-pattern'))
              if (!p) return
              e.preventDefault()
              e.stopPropagation()
              const data=e.dataTransfer.getData(patternBatch)
              if(data&&!e.altKey) {
                let ids:unknown
                try {ids=JSON.parse(data)} catch {return}
                if(!Array.isArray(ids)||!ids.every(id=>typeof id==='string'&&patterns.has(id)))return
                if(ids.length+row>500||drawn.length+ids.length>100000)
                  return message('Stack patterns','Choose fewer patterns or start on a higher track.')
                const stack=ids.map((id,i)=>({id:uid(),track:row+i,pattern:id,start,length:clipLength(patterns.get(id)!)}))
                write(stack)
                selectPattern(p.id)
                setSelected(idsOf(stack))
                return
              }
              if(e.altKey&&!audio.has(p.id)) {
                const item=hitAt(point(e))
                if(item&&'pattern' in item)return link(p,selected.has(item.id)?selected:new Set([item.id]))
              }
              const clip = {id:uid(),track:row,pattern:p.id,start,length:clipLength(p)}
              write([clip])
              selectPattern(p.id)
              setSelected(new Set([clip.id]))
            }}>
            {lines.map(row => <div key={row} className={'daw-ed-row'+(piano ? shading&&(blackKeysOnly||scale==='Chromatic' ? isBlack(127-row) : !inScale(127-row,root,scale)) ? ' black' : '' : row%2 ? ' alternate' : '')+
              (piano && (127-row)%12===(scale==='Chromatic'?0:root) ? ' octave':'')} data-track-row={piano?undefined:row} style={{top:layout.top(row),height:layout.size(row),backgroundImage:colorRows?.[(127-row)%12]}}/>)}
            {(meter.changesMeter||colorRows)&&<MeterGrid map={meter} from={from} to={to} px={px} snap={snap} piano={piano}/>}
            <TimeBands map={meter} from={from} to={to} px={px} bars={piano?theme.segments:display.v.bands}/>
            {piano && <div className="daw-ed-end" style={{left:pattern.length*px}}/>}
            {piano&&background.visual(view,px)}
            {loopLength!==undefined&&loopLength<pattern.length&&<div className="daw-loop-source-end"
              style={{left:loopLength*px,width:(pattern.length-loopLength)*px}}/>}
            {score}
            {pianoTools.handle}
            {ruler.guides}
            {snapper.magnetic&&<div hidden ref={highlightEdge} className="daw-ed-edge-target"/>}
            {piano&&<div ref={scrubLine} hidden className="daw-ed-head audition"/>}
            {takes.cursor!==undefined&&<div className="daw-ed-head audition" style={{left:takes.cursor*px}}/>}
            {head !== null && <div className="daw-ed-head" style={{left:head*px}}/>}
            {marquee && <div className="daw-ed-marquee" style={marquee}/>}
            {blade&&<div className="daw-ed-slice-guide" style={blade}/>}
          </div>
        </div>
        {piano?controls&&<ControlLane {...props} snap={snap} showing={showing} repeats={repeats} loops={loops} mainHeight={mainHeight} selected={selected} x={view.x}
          above={pianoTools.above} reveal={reveal} eventTarget={eventControl} chooseEvent={chooseEvent} eventTool={eventTool} setEventTool={setEventTool} channelEvents={channelEvents}
          lfo={()=>setProcessor('LFO')} close={()=>setControls(false)}
          width={view.width} px={px} headX={headX} parameter={parameter} setParameter={setParameter}/>:
          automation&&<AutomationLanes {...props} snap={snap} automationFocus={lane} highlight={highlight} place={placement.place} flatten={placement.flatten} lfo={modulate} mainHeight={mainHeight} x={view.x} width={view.width} px={px}
            headX={headX} close={()=>setAutomation(false)}/>}
      </div>
    </div>
    </SnapContext.Provider>
    {takes.strip}
    {clipTools.strip}
    {oscillator&&<AutomationLfo {...props} target={oscillator} close={()=>modulate(undefined)}/>}
    {focusAudio&&<AudioProperties project={project} focus={focusAudio} audio={audio} selected={selected} clock={clipTools.clock}
      playing={takes.playing} play={takes.play} stop={takes.stop} close={()=>{takes.stop();setAudioFocus(undefined)}}
      accept={(apply,id)=>{
        takes.stop()
        edit(apply)
        if(id)selectPattern(id)
        setAudioFocus(undefined)
      }}/>}
    {fitRequest&&<FitAudio project={project} request={fitRequest} clock={clipTools.clock} range={props.range}
      playing={takes.playing} play={takes.play} stop={takes.stop} close={()=>{takes.stop();fitAudio(undefined)}}
      apply={(change,id)=>{
        takes.stop()
        edit(change)
        if(id)selectPattern(id)
        setSelected(new Set(fitRequest.plan.clip?[fitRequest.plan.clip.id]:[]))
        fitAudio(undefined)
      }}/>}
    {slicing&&<ClipSlicer project={project} plan={slicing} clock={clipTools.clock} cursor={takes.cursor}
      playing={takes.playing} play={takes.play} stop={takes.stop} close={()=>{takes.stop();openSlicer(undefined)}}
      accept={(mutation,clips)=>{
        takes.stop()
        edit(mutation)
        selectPattern(slicing.a.id)
        setSelected(idsOf(clips))
        openSlicer(undefined)
      }}/>}
    {cloneSelection&&<CloneDialog project={project} selection={cloneSelection} close={()=>cloneTracks(undefined)}
      accept={plan=>{cloneTracks(undefined);finishRows(plan,'clone')}}/>}
    {bounce&&<BounceDialog project={project} target={bounce} range={props.range} initial={lastFormat.current} accept={acceptBounce} close={()=>consolidate(undefined)}/>}
    {cutGroups&&<CutGroups channels={project.channels} source={channel} edit={edit} close={()=>showCuts(false)}/>}
    {music&&<MusicDialog initialFile={music.file} section={music.section} focus={music.focus} project={project} pattern={pattern} channel={channel}
      stamp={stamp} notes={targets} labels={keyNames(project,{...channel,keys:undefined})}
      preview={pitch=>preview(pitch,undefined,undefined,undefined,color)} stopTransport={props.stopTransport}
      close={()=>showMusic(undefined)} applyScale={s=>{setScale(s);shade(true)}}
      applyStamp={name=>{setChord(name);if(tool!=='paint')setTool('draw')}}
      applyLabels={keys=>{
        showLabels(true)
        pianoTools.list()
        edit(d=>{
          const c=d.channels.find(c=>c.id===channel.id)
          if(c)c.keys=Object.keys(keys).length?{...keys}:undefined
        })
      }}/>}
    {appearance&&<Appearance theme={theme} color={color} close={()=>customize(false)}/>}
    {properties&&<NoteProperties notes={properties} meter={meter} accept={(changes,shift)=>{
      if(Object.keys(changes).length||shift)write(properties.map(n=>({...n,start:n.start+shift,...changes})))
      inspect(undefined)
    }} close={()=>inspect(undefined)}/>}
    {sheet&&<ScoreSheet mode={sheet} project={project} channel={channel} pattern={pattern} selected={selected}
      head={head??0} range={props.range} close={()=>showSheet(undefined)} apply={plan=>{
        edit(plan.apply)
        if(plan.created)selectPattern(plan.created.id)
        setSelected(idsOf(plan.notes))
        showSheet(undefined)
      }}/>}
    {scripts&&<ScriptDialog launch={scripts} input={inputScore(targets)} apply={acceptNotes} stopTransport={props.stopTransport}
      select={setSelected} close={()=>showScripts(false)}/>}
    {processor && <NoteDialog initial={processor} notes={targets} selected={!!selected.size}
      channel={channel} pattern={pattern} {...keyAt(processorStart??props.range?.start??0)} snap={snap} color={color}
      useKey={key=>{detect(false);chooseRoot(key.root);chooseScale(key.scale);shade(true)}}
      project={project} reference={guide} showGuide={source=>{showGuide(source);setProcessor(undefined)}}
      stopTransport={props.stopTransport} range={props.range} property={parameter} trigger={trigger}
      close={()=>setProcessor(undefined)} accept={acceptNotes}/>}
  </div>
}
