// node scripts/check-daw-imports.mjs [--sampler] [--curves] [--preserve] [--source-edits] [--media-audit] [--vfx] [--osc3] [--dx10] [--mini] [--flex] [--keys] [--ogun] [--autogun] [--gms] [--percussion] [--controllers] [--granular] [--traveller] [--transistor] [--classic] [--morphine] [--patcher] [--midiout] [--slices] [--sytrus] [--harmless] [--harmor] [--fpc] [--fx] [--sf2] /path/to/FL/data [/another/root ...]
// Walk regular files only. No project paths are resolved, printed or written.
import { build } from 'esbuild'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const sampler=process.argv.includes('--sampler')
const curves=process.argv.includes('--curves')
const samplerPath=path=>/(?:^|[\\/])(?:(?:Sampler|Audio Clip)|(?:Channel presets[\\/]Sampler|Packs[\\/]Legacy[\\/]Instruments[\\/]Strings)[\\/].+)\.fst$/i.test(path)
const curvePath=path=>/(?:^|[\\/])(?:Automation Clip|(?:Channel presets[\\/]Automation clips|Scores[\\/]Automation)[\\/].+)\.fst$/i.test(path)
const audit=process.argv.includes('--media-audit')
const sourceEdits=process.argv.includes('--source-edits')
const preserve=process.argv.includes('--preserve')
const vfx=process.argv.includes('--vfx')
const vfxPath=path=>/(?:^|[\\/])VFX (?:Key Mapper|Color Mapper|Level Scaler|Keyboard Splitter)(?:[\\/].*)?\.fst$/i.test(path)
const presets = process.argv.includes('--osc3')
const mini = process.argv.includes('--mini')
const patcher = process.argv.includes('--patcher')
const patchPath=path=>/(?:^|[\\/])Patcher(?:[\\/]|\.fst$)/i.test(path)&&/\.fst$/i.test(path)
const morphine = process.argv.includes('--morphine')
const controllers = process.argv.includes('--controllers')
const granular = process.argv.includes('--granular')
const traveller = process.argv.includes('--traveller')
const transistor = process.argv.includes('--transistor')
const classic = process.argv.includes('--classic')
const percussion = process.argv.includes('--percussion')
const gms = process.argv.includes('--gms')
const autogun = process.argv.includes('--autogun')
const ogun = process.argv.includes('--ogun')
const keys = process.argv.includes('--keys')
const flex = process.argv.includes('--flex')
const midiOut = process.argv.includes('--midiout')
const slices = process.argv.includes('--slices')
const dx10 = process.argv.includes('--dx10')
const sytrus = process.argv.includes('--sytrus')
const harmless = process.argv.includes('--harmless')
const harmor = process.argv.includes('--harmor')
const fpc = process.argv.includes('--fpc')
const fx = process.argv.includes('--fx')
const fonts = process.argv.includes('--sf2')
const roots = process.argv.slice(2).filter(v => !['--sampler','--curves','--media-audit','--source-edits','--preserve','--vfx','--osc3','--mini','--flex','--keys','--ogun','--autogun','--gms','--percussion','--controllers','--granular','--traveller','--transistor','--classic','--morphine','--patcher','--midiout','--slices','--dx10','--sytrus','--harmless','--harmor','--fpc','--fx','--sf2'].includes(v))
if (!roots.length) {
  console.error('Supply at least one directory containing FLP projects or FSC scores.')
  process.exit(2)
}
const bundle = await build({
  stdin: {
    contents: `export { importAutomationPreset, prepareAutomationPreset, exportAutomationPreset, inspectFlEdits, importSequence, openFlSource, exportFlEdits, listFlGenerators, openFlGenerator, openFlPresetSource, exportFlPreset, importVfxPreset, preparePatcher, exportFlp, exportFsc, exportFst, importMixerPreset, exportMixerPreset } from './formats'
      export { writeTraveller } from './formatsTraveller'
      export { projectAutomation } from './automationClips'
      export { clipLfo } from './automationLfo'
      export { writeTransistor } from './formatsTransistor'
      export { emptyRack,branch } from './routingLayers'
      export { emptyProject,makeChannel,stepsPerBar } from './model'
      export { flattenLayers } from './formatsFlChannel'
      export { isEffectPath } from './formatsFlEffects'
      export { isValidEffect } from './fx'
      export { parseProject, audioExt } from './persistence'
      export { drumVoices } from './drumKit'
      export { findReferences } from './library'
      export { cloneSlices, sliceCues, resolveSlices } from './formatsSlices'
      export { parseFont } from './font'`,
    resolveDir: fileURLToPath(new URL('../src/apps/daw/', import.meta.url)),
    loader: 'ts',
  },
  write: false, bundle: true, format: 'esm', platform: 'node',
})
const { projectAutomation, clipLfo, importAutomationPreset, prepareAutomationPreset, exportAutomationPreset, findReferences, audioExt, drumVoices, cloneSlices, sliceCues, resolveSlices, stepsPerBar, inspectFlEdits, writeTraveller, writeTransistor, importSequence, openFlSource, exportFlEdits, listFlGenerators, openFlGenerator, openFlPresetSource, exportFlPreset, importVfxPreset, emptyRack, branch, preparePatcher, emptyProject, makeChannel, flattenLayers, parseProject, exportFlp, exportFsc, exportFst, parseFont,
  importMixerPreset, exportMixerPreset, isEffectPath, isValidEffect } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)

function* files(root) {
  for (const entry of readdirSync(root, {withFileTypes: true})) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) yield* files(path)
    else if (entry.isFile() && (/\.(flp|fsc)$/i.test(entry.name) || (morphine && /\.mrp$/i.test(path)) || (classic && /\.tbio$/i.test(path)) || (percussion && /\.dmpatch$/i.test(path)) || (gms && /\.gmsynth$/i.test(path)) || (sampler && samplerPath(path)) || (curves && curvePath(path)) || (vfx && vfxPath(path)) || (fx && isEffectPath(path)) || (patcher && patchPath(path)) || (fonts && /\.sf2$/i.test(entry.name)) ||
      ((presets && /(?:^|[\\/])3x Osc(?:[\\/]|\.fst$)/i.test(path) || dx10 && /(?:^|[\\/])Fruity DX10(?:[\\/]|\.fst$)/i.test(path)
        || mini && /(?:^|[\\/])MiniSynth(?:[\\/]|\.fst$)/i.test(path)
        || morphine && /(?:^|[\\/])Morphine(?:[\\/]|\.fst$)/i.test(path)
        || controllers && /(?:^|[\\/])Fruity (?:Keyboard|Envelope) Controller(?:[\\/]|\.fst$)/i.test(path)
        || granular && /(?:^|[\\/])Fruity Granulizer(?:[\\/]|\.fst$)/i.test(path)
        || traveller && /(?:^|[\\/])Wave Traveller(?:[\\/]|\.fst$)/i.test(path)
        || transistor && /(?:^|[\\/])Transistor Bass(?:[\\/]|\.fst$)/i.test(path)
        || classic && /(?:^|[\\/])(?:BooBass|Toxic Biohazard|Sakura|Kepler|Kepler Exo|SimSynth|Plucked!|BeepMap|PoiZone|Sawer)(?:[\\/]|\.fst$)/i.test(path)
        || percussion && /(?:^|[\\/])(?:Drumpad|Drumaxx|Fruity DrumSynth Live|Fruit Kick|BassDrum)(?:[\\/]|\.fst$)/i.test(path)
        || gms && /(?:^|[\\/])GMS(?:[\\/]|\.fst$)/i.test(path)
        || autogun && /(?:^|[\\/])Autogun(?:[\\/]|\.fst$)/i.test(path)
        || ogun && /(?:^|[\\/])Ogun(?:[\\/]|\.fst$)/i.test(path)
        || keys && /(?:^|[\\/])FL Keys(?:[\\/]|\.fst$)/i.test(path)
        || flex && /(?:^|[\\/])FLEX(?:[\\/]|\.fst$)/i.test(path)
        || midiOut && /(?:^|[\\/])MIDI Out(?:[\\/]|\.fst$)/i.test(path) && !/[\\/]Dashboard[\\/]/i.test(path)
        || slices && /(?:^|[\\/])(?:Fruity Slicer|Slicex)(?:[\\/]|\.fst$)/i.test(path)
        || sytrus && /(?:^|[\\/])(?:Sytrus|Vocodex[\\/]Synthesizer)(?:[\\/]|\.fst$)/i.test(path)
        || harmless && /(?:^|[\\/])Harmless(?:[\\/]|\.fst$)/i.test(path) && !/[\\/]Data[\\/]Compression[\\/]/i.test(path)
        || harmor && /(?:^|[\\/])Harmor(?:[\\/]|\.fst$)/i.test(path) && !/[\\/]System[\\/]Compression[\\/]/i.test(path)
        || fpc && /(?:^|[\\/])FPC(?:[\\/]|\.fst$)/i.test(path)) && /\.fst$/i.test(entry.name)))) {
      yield { path, name: entry.name }
    }
  }
}
// The scan never dereferences an external path. Use an explicit unit
// impulse as a placeholder for missing assets on exchange exports only.
function testImpulse(effect,result) {
  if(effect?.type!=='convolver'||!effect.impulsePath)return
  if(/^Impulses\//i.test(effect.impulsePath)){result.externalImpulseReferences++;return}
  result.externalImpulsePlaceholders++
  delete effect.impulsePath
  effect.impulse={name:'Test.wav',pcm:'/3//fw==',frames:1}
}
function noteCount(project) {
  return project.patterns.reduce((n, p) => n + p.notes.length, 0)
}
// Channel IDs are local to each import. Compare links by rack position,
// preserving the count of identical links even when FL reordered events.
function controllerLinks(project) {
  const indexes=new Map(project.channels.map((c,i)=>[c.id,i]))
  return (project.controllers??[]).map(link=>{
    const {insert,source,slot,output,channel,mapping}=link
    let target=link.target
    if(target.startsWith('ch:')){
      const split=target.lastIndexOf(':')
      target='ch:'+indexes.get(target.slice(3,split))+target.slice(split)
    }
    return JSON.stringify([insert,target,source,slot,output,channel?indexes.get(channel):-1,mapping??''])
  }).sort()
}
function matchTraveller(a,b) {
  if(!b||!Buffer.from(writeTraveller(a,'')).equals(Buffer.from(writeTraveller(b,''))))
    throw new Error('Wave Traveller spline or timing changed')
}
function matchTransistor(a,b) {
  if(!b||!Buffer.from(writeTransistor(a)).equals(Buffer.from(writeTransistor(b))))
    throw new Error('Transistor Bass controls or sequence changed')
}
function matchClassic(a,b) {
  if(a.kind!==b?.kind||a.values.length!==b.values.length||
    a.values.some((x,i)=>Math.abs(x-b.values[i])>1e-6)||
    JSON.stringify(a.spectra)!==JSON.stringify(b.spectra)||
    JSON.stringify(a.image)!==JSON.stringify(b.image)||
    JSON.stringify(a.matrix)!==JSON.stringify(b.matrix))
    throw new Error('Instrument controls mismatch')
}
function matchPercussion(a,b) {
  const values=(x,y)=>x.length===y.length&&x.every((v,j)=>Math.abs(v-y[j])<=1e-6)
  if(a.kind!==b?.kind||!values(a.values,b.values)||a.selected!==b.selected||a.noise!==b.noise||
    !!a.auto!==!!b.auto||a.pads?.length!==b.pads?.length||
    a.pads?.some((p,i)=>p.key!==b.pads[i].key||!values(p.values,b.pads[i].values)||
      ['level','pan','mute','solo','group','out'].some(k=>p[k]!==b.pads[i][k]))||
    JSON.stringify(a.patterns)!==JSON.stringify(b.patterns))throw new Error('Percussion controls mismatch')
}
function matchGms(a,b) {
  if(!b||a.waves.some((wave,j)=>wave!==b.waves[j])||a.values.some((v,j)=>Math.abs(v-b.values[j])>1e-6)||
      a.name!==b.name||!!a.syncEnv!==!!b.syncEnv||!!a.syncLfo!==!!b.syncLfo||(a.page??0)!==(b.page??0))
    throw new Error('GMS control mismatch')
}
function matchOgun(a,b) {
  if(!b||a.richness!==b.richness||a.log!==b.log||a.values.some((x,i)=>x!==b.values[i])
    ||a.maps.some((m,i)=>m.length!==b.maps[i].length||m.some((x,j)=>Math.abs(x-b.maps[i][j])>1e-8))
    ||!!a.envelope!==!!b.envelope||Object.entries(a.envelope??{}).some(([k,x])=>Math.abs(x-b.envelope[k])>1e-8))
    throw new Error('Ogun settings mismatch')
}
// Original generator preset exchange is separate from rendered substitutes.
// A no-op must be byte-exact, a one-control edit must reopen without changing
// the other decoded fields or the enclosing preset's length.
function presetCopy(source,original,name,result){
  const old=source.controls.map(c=>c.value)
  const copy=exportFlPreset(source,old)
  if(original&&!original.equals(copy))throw new Error('FST bytes changed')
  const check=openFlPresetSource(copy,name)
  if(check.plugin!==source.plugin||JSON.stringify(check.controls)!==JSON.stringify(source.controls))throw new Error('FST state mismatch')
  if(old.length) {
    old[0]=old[0]>.5?0:1
    const edited=exportFlPreset(source,old)
    if(!source.compressed&&edited.length!==copy.length)throw new Error('FST length changed')
    const next=openFlPresetSource(edited,name)
    if(!next.controls.length||next.controls.length!==old.length||next.controls.some((v,i)=>v.value!==old[i]))
      throw new Error('FST edit mismatch')
    if(source.compressed)result.recompressedPresets++
    result.editedPresets++
  }
}

// Exercise one independent edit per category in memory, never in a
// source directory. A compatible edit must survive reload. Count explicit
// preservation refusals separately so they cannot masquerade as success.
function probeEdits(source,p,name,result) {
  const report=result.sourceEdits
  const test=(kind,next,verify)=>{
    const counter=report[kind]??={passed:0,rejected:0,failed:0}
    try {
      const plan=inspectFlEdits(source,next)
      if(plan.blocked.length) {counter.rejected++;return}
      if(!plan.supported.length)throw new Error('No change detected')
      const back=parseProject(importSequence(exportFlEdits(source,next),name).project)
      if(!verify(back))throw new Error('Edit mismatch')
      counter.passed++
    } catch {
      console.error('FL source',kind,'failed at file number',result.scanned)
      result.roundTripFailures++
      counter.failed++
    }
  }
  const [channel]=p.channels
  for(const r of p.layers??[])if(r.native) {
    const sourceIndex=p.channels.findIndex(c=>c.id===r.source)
    const changed={...r,random:!r.random,branches:r.branches.slice().reverse()}
    test('layerChildren',{...p,layers:p.layers.map(a=>a===r?changed:a)},back=>{
      const out=back.layers?.find(row=>row.source===back.channels[sourceIndex]?.id)
      return out?.native&&!!out.random===changed.random&&out.branches.length===changed.branches.length&&
        out.branches.every((b,i)=>b.target===back.channels[p.channels.findIndex(c=>c.id===changed.branches[i].target)]?.id)
    })
  }
  if(channel&&p.patterns.length<1024&&p.clips.length<100_000&&noteCount(p)<250_000) {
    const length=stepsPerBar(p)
    const pattern={id:'probe-pattern',name:'Orion edit check',length,color:'#2941a8',
      notes:[{id:'probe-note',channel:channel.id,pitch:69,start:0,length:Math.min(1,length),velocity:.75}]}
    const clip={id:'probe-clip',start:16,track:1,length,pattern:pattern.id}
    test('addPattern',{...p,patterns:[...p.patterns,pattern],clips:[...p.clips,clip]},back=>
      back.patterns.some(q=>q.name===pattern.name&&q.notes[0]?.pitch===69&&
        back.clips.some(c=>c.pattern===q.id&&c.start===16&&c.track===1)))
  }
  const [a,b]=p.patterns
  if(a&&a.length>=4&&(a.events?.length??0)<1024&&!a.events?.some(e=>!e.insert&&e.target==='pan')) {
    const lane={id:'probe-events',insert:0,target:'pan',points:[{step:0,value:.25,shape:'hold'},{step:4,value:.75,shape:'hold'}]}
    const copy={...a,events:[...a.events??[],lane]}
    test('addPatternEvents',{...p,patterns:[copy,...p.patterns.slice(1)]},back=>{
      const saved=back.patterns[0]?.events?.find(e=>!e.insert&&e.target==='pan')
      return back.patterns.length===p.patterns.length&&saved?.points.length===2&&saved.points[0].value===.25&&
        saved.points[1].value===.75&&Math.abs(saved.points[1].step-4)<.001
    })
  }
  if(a?.notes.length&&b?.notes.length&&a.name!==b.name){
    const unplace=row=>row.clips.filter(c=>c.pattern!==a.id)
    if(!p.markers?.some(m=>m.pattern===a.id)&&![p,...p.alternates??[]].some(row=>
      Object.values(row.tracks??{}).some(track=>track.pattern===a.id))){
      test('removePattern',{...p,patterns:p.patterns.slice(1),clips:unplace(p),
        alternates:p.alternates?.map(row=>({...row,clips:unplace(row)}))},back=>
        back.patterns.length===p.patterns.length-1&&back.patterns[0]?.notes.length===b.notes.length&&
        back.clips.length===unplace(p).length)
    }
    test('swapPatterns',{...p,patterns:[b,a,...p.patterns.slice(2)]},back=>
      back.patterns[0]?.notes[0]?.pitch===b.notes[0].pitch&&back.patterns[1]?.notes[0]?.pitch===a.notes[0].pitch&&
      back.patterns[0]?.notes.length===b.notes.length&&back.patterns[1]?.notes.length===a.notes.length)
  }
  const index=p.inserts.findIndex(strip=>strip.effects.some(Boolean))
  if(index>=0) {
    const slot=p.inserts[index].effects.findIndex(Boolean)
    const mix=p.inserts[index].effects[slot].mix===.25?.5:.25
    const inserts=p.inserts.map((s,i)=>i===index?{...s,effects:s.effects.map((fx,j)=>j===slot?{...fx,mix}:fx)}:s)
    test('effectMix',{...p,inserts},back=>Math.abs(back.inserts[index]?.effects[slot]?.mix-mix)<.0001)
  }
  const marker=p.markers?.[0]
  if(marker) {
    const label=marker.name==='Orion cue check'?'New cue':'Orion cue check'
    test('marker',{...p,markers:[{...marker,name:label},...p.markers.slice(1)]},back=>
      back.markers?.some(m=>m.name===label))
  }
  const rack=p.channels.findIndex(c=>!c.zipped)
  if(rack>=0) {
    const channels=p.channels.map((c,i)=>i===rack?{...c,zipped:true}:c)
    test('compactRow',{...p,channels},back=>!!back.channels[rack]?.zipped)
  }
  const bus=p.inserts.findIndex(s=>s.sends?.length)
  if(bus>0){
    const send=p.inserts[bus].sends[0],amount=send.amount===.375?.625:.375
    const inserts=p.inserts.map((s,i)=>i===bus?{...s,sends:s.sends.map((v,j)=>!j?{...v,amount}:v)}:s)
    test('sendGain',{...p,inserts},back=>back.inserts[bus]?.sends?.some(s=>s.insert===send.insert&&Math.abs(s.amount-amount)<.001))
  }
  const dest=p.inserts.findIndex((_,i)=>!p.automation.some(a=>a.insert===i&&a.target==='pan'))
  if(dest>=0&&p.automation.length<1024){
    const lane={id:'probe-lane',target:'pan',insert:dest,lfo:curves?clipLfo():undefined,points:[{step:0,value:.15,shape:'double2',tension:-.375},{step:5.5,value:.65},{step:16,value:.5}],
      clips:[{id:'probe-ac',track:0,start:4,length:12}]}
    test('addAutomation',{...p,automation:[...p.automation,lane]},back=>{
      const saved=back.automation.find(a=>a.target==='pan'&&a.insert===dest)
      return back.channels.length===p.channels.length&&back.patterns.length===p.patterns.length&&
        saved?.points[1]?.step===5.5&&saved.points[1].value===.65&&saved.clips?.[0]?.start===4&&
        saved.points[0].shape==='double2'&&saved.points[0].tension===-.375&&(!curves||saved.lfo?.speed===45819)
    })
  }
  const i=p.automation.findIndex(a=>a.clips?.length&&a.points.length)
  if(i>=0){
    const lane=p.automation[i],point=lane.points[0],clip=lane.clips[0]
    const update=change=>({...p,automation:p.automation.map((a,j)=>j===i?{...a,...change}:a)})
    const value=point.value===.66?.4:.66
    test('point',update({points:[{...point,value},...lane.points.slice(1)]}),back=>
      Math.abs(back.automation[i]?.points[0]?.value-value)<.00011)
    const start=clip.start===32?64:32
    if(start+clip.length<=1_000_000)
      test('moveAutomation',update({clips:[{...clip,start},...lane.clips.slice(1)]}),back=>
        back.automation[i]?.clips?.some(c=>c.start===start&&c.track===clip.track))
  }
}

function sliceMap(channel) {
  return channel?.slices?.regions.map(r=>[r.start,r.name,r.key,r.reverse])
}

// The audit is an inventory of reference matches and note maps, not a
// decoder or playback test. Only paths discovered below the supplied root
// are eligible. Do not expose filenames from projects in the report.
function mediaInventory(root) {
  const entries=[]
  function walk(parent,depth) {
    if(depth>96)throw new Error('Media tree exceeds 96 directory levels')
    for(const item of readdirSync(join(root,parent),{withFileTypes:true})) {
      const relative=join(parent,item.name)
      if(item.isDirectory())walk(relative,depth+1)
      else if(item.isFile()&&audioExt.test(item.name)){
        if(entries.length>=200_000)throw new Error('Media inventory exceeds 200,000 files')
        entries.push({name:item.name,relative})
      }
    }
  }
  walk('',0)
  const report={
    available:entries.length,matched:0,ambiguous:0,missing:0,
    peakMatchedBytes:0, skippedCueReads:0, voices:Object.create(null), maps:Object.create(null),
  }
  function inspect(project) {
    const {missing,ambiguous,found}=findReferences(project.channels,entries)
    report.missing+=missing
    report.ambiguous+=ambiguous
    const assets=new Map(),channels=new Map()
    let bytes=0
    for(const [entry,ids] of found) {
      const size=statSync(join(root,entry.relative)).size
      report.matched+=ids.length
      bytes+=size*ids.length
      for(const id of ids)assets.set(id,entry)
    }
    report.peakMatchedBytes=Math.max(report.peakMatchedBytes,bytes)
    let cueBytes=0
    for(const c of project.channels){
      const kind=c.drum?'FPC':c.directWave?'DirectWave':c.slices?.plugin
      const family=kind??(c.audioClip?'Audio Clip':c.voice)
      const count=report.voices[family]??={channels:0,notes:0}
      count.channels++
      let match
      if(c.directWave)match=(pitch,velocity)=>c.directWave.zones.some(z=>z.low<=pitch&&pitch<=z.high&&
        z.velMin<=Math.round(velocity*127)&&Math.round(velocity*127)<=z.velMax&&z.volume>0)
      else if(c.drum)match=(pitch,velocity)=>drumVoices(c,pitch,velocity).length>0
      else if(c.slices) {
        const copy={slices:cloneSlices(c.slices)}
        const e=assets.get(c.id)
        if(e&&!copy.slices.regions.length&&/\.wav$/i.test(e.name)){
          const path=join(root,e.relative)
          const size=statSync(path).size
          if(size<=32*1024*1024&&cueBytes+size<=128*1024*1024){
            cueBytes+=size
            resolveSlices(copy,sliceCues(readFileSync(path)))
          }else report.skippedCueReads++
        }
        const keys=new Set(copy.slices.regions.map(r=>r.key))
        match=pitch=>keys.size?keys.has(pitch):undefined
      }
      const map=kind?(report.maps[kind]??={matched:0,outside:0,unresolved:0}):undefined
      channels.set(c.id,{count,match,map})
    }
    for(const pattern of project.patterns)for(const n of pattern.notes){
      if(n.muted||n.slide||n.velocity<=0)continue
      const row=channels.get(n.channel)
      if(!row)continue
      row.count.notes++
      if(row.map){
        const hit=row.match(n.pitch,n.velocity)
        row.map[hit===undefined?'unresolved':hit?'matched':'outside']++
      }
    }
  }
  return {report,inspect}
}

for (const [i, root] of roots.entries()) {
  const inventory=audit?mediaInventory(root):undefined
  const result = {
    eventPatterns: 0, eventLanes: 0, eventPoints: 0, eventLaneRoundTrips: 0, externalImpulseReferences: 0,
    originalPresets: 0, extractedPresets: 0, editedPresets: 0, recompressedPresets: 0, unrecognizedPresets: 0,
    sourceEdits:sourceEdits?{}:undefined, mediaAudit:inventory?.report,
    byteExactSources: 0, editedSources: 0, vfxPresets: 0, vfxOutputs: 0, externalImpulsePlaceholders: 0,
    directory: i+1, scanned: 0, projects: 0, scores: 0, osc3Presets: 0, fpcPresets: 0, drumKits: 0, padLayers: 0, empty: 0, editableNotes: 0,
    alternates: 0, alternateRoundTrips: 0, clips: 0, markers: 0, fadedClips: 0, gainClips: 0, automationLanes: 0, automationPoints: 0, automationClips: 0,
    samplerPresets: 0, samplerRoundTrips: 0, automationPresets: 0, curveRoundTrips: 0,
    automationLFOs:0, automationLfoDepthPoints:0, automationShapes:{}, projectedLanes:0,
    soundFonts: 0, soundFontPresets: 0, soundFontZones: 0, soundFontSamples: 0,
    mixerPresets: 0, mixerPresetsByType: {}, mixerEffects: {}, effectSlotRoundTrips: 0, restoredSlotsByType: {}, automationLaneRoundTrips: 0,
    insertEq: 0, insertSeparation: 0, insertLatency: 0, insertControlRoundTrips: 0,
    morphineChannels: 0, morphinePresets: 0, morphineNoiseReferences: 0, morphineMovingSpectra: 0, morphineDetunePlanes: 0,
    controllerChannels: 0, controllerPresets: 0, controllerRoundTrips: 0,
    controllerLinkRoundTrips: 0, extendedMixerRoundTrips: 0,
    granularChannels: 0, granularPresets: 0, granularRoundTrips: 0,
    travellerChannels: 0, travellerPresets: 0, travellerRoundTrips: 0,
    transistorChannels: 0, transistorPresets: 0, transistorRoundTrips: 0,
    classicChannels: 0, classicPresets: 0, classicRoundTrips: 0, classicVoices: {},
    percussionChannels: 0, percussionPresets: 0, percussionRoundTrips: 0, percussionVoices: {},
    gmsChannels: 0, gmsPresets: 0, gmsRoundTrips: 0,
    miniPresets: 0, miniChannels: 0, miniRoundTrips: 0,
    slicePresets: 0, slicexChannels: 0, slicerChannels: 0, embeddedSlices: 0, sliceRegions: 0, sliceRoundTrips: 0,
    dx10Presets: 0, dx10Channels: 0, sytrusPresets: 0, sytrusChannels: 0, harmlessPresets: 0, harmlessChannels: 0, harmorPresets: 0, harmorChannels: 0,
    flexChannels: 0, flexRoundTrips: 0, flexPresets: 0, flexLanes: 0, bendLanes: 0, multiplierLanes: 0,
    autogunChannels: 0, autogunPresets: 0, ogunChannels: 0, ogunPresets: 0, ogunRoundTrips: 0,
    patcherGenerators: 0, patcherEffects: 0, patcherUnsupported: 0, patcherOtherFiles: 0, patcherLayers: 0, patcherRoundTrips: 0,
    layerRoundTrips: 0, layerChildren: 0, randomLayers: 0,
    keysChannels: 0, keysPresets: 0, keysRoundTrips: 0,
    midiOutChannels: 0, midiOutPresets: 0,
    tempoLanes: 0, swingLanes: 0, masterPitchLanes: 0, macroLanes: 0, fxLanes: 0, macroPatches: 0,
    instrumentTracks: 0, audioTracks: 0, channelIcons: 0, trackLinkRoundTrips: 0,
    directWaveChannels: 0, directWaveZones: 0, directWaveEmbedded: 0, directWaveRoundTrips: 0,
    fmPresetTranslations: 0, fmChannelTranslations: 0, harmonicPresetStates: 0, harmonicChannelStates: 0,
    warnings: {}, importFailures: 0, scoreRoundTrips: 0, presetRoundTrips: 0, roundTripFailures: 0,
  }
  for (const {path,name} of files(root)) {
    result.scanned++
    const projectFile = /\.flp$/i.test(name)
    let p
    try {
      const sf2=/\.sf2$/i.test(name)
      if (statSync(path).size > (sf2 ? 256 : 128) * 1024 * 1024) throw new Error('File too large')
      if(preserve&&/\.fst$/i.test(name)){
        const original=readFileSync(path)
        let source
        try {source=openFlPresetSource(original,name)}
        catch {result.unrecognizedPresets++}
        if(source) {
          presetCopy(source,original,name,result)
          result.originalPresets++
        }
      }
      if (curves && curvePath(path)) {
        const input=importAutomationPreset(readFileSync(path),name)
        if(!input)throw new Error('No automation envelope')
        result.automationPresets++
        const doc=emptyProject()
        doc.channels.push(makeChannel('keys','Piano',1))
        const target={insert:1,target:'volume'}
        const plan=prepareAutomationPreset(doc,input,target,{kind:'new',step:0,track:1})
        plan.apply(doc)
        parseProject(doc)
        const copy=exportAutomationPreset(doc,target,plan.points,input.name,plan.lfo)
        const reloaded=importAutomationPreset(copy,'check.fst')
        const back=reloaded?.points
        if(input.lfo?.enabled&&(!reloaded?.lfo?.enabled||['speed','skew','pulse','curve','amount','additive']
          .some(k=>input.lfo[k]!==reloaded.lfo[k])))throw new Error('Automation LFO mismatch')
        if(back?.length!==input.points.length||back.some((pt,i)=>{
          const p=input.points[i]
          return Math.abs(p.value-pt.value)>1e-5||Math.abs(p.step-pt.step)>1e-5||
            p.shape!==pt.shape||Math.abs((p.tension??0)-(pt.tension??0))>1e-5
        }))throw new Error('Automation preset mismatch')
        result.curveRoundTrips++
        continue
      }
      if (vfx && vfxPath(path)) {
        const preset=importVfxPreset(readFileSync(path))
        if(!preset)throw new Error('No VFX mapping')
        const doc=emptyProject()
        doc.channels.push(makeChannel('osc3','Input',1),makeChannel('osc3','Output',2))
        const rack=emptyRack(doc.channels[0].id)
        doc.layers=[rack]
        for(const output of preset.outputs)if(output){
          rack.branches=[{...branch(doc.channels[1].id),...output}]
          parseProject(doc)
          result.vfxOutputs++
        }
        result.vfxPresets++
        continue
      }
      if (patcher && patchPath(path)) {
        const doc=emptyProject()
        doc.channels.push(makeChannel('osc3','Input',1))
        let plan
        try {
          plan=preparePatcher(readFileSync(path),name,doc,1)
        } catch (err) {
          if(!/No supported|Not enough|too many|unsupported/i.test(err.message))throw err
          result.patcherUnsupported++
          continue
        }
        if(!plan){result.patcherOtherFiles++;continue}
        plan.apply(doc)
        parseProject(doc)
        if(plan.kind==='generator')result.patcherGenerators++
        else result.patcherEffects++
        if(doc.layers?.length)result.patcherLayers++
        try {
          for(const fx of plan.effects)testImpulse(fx,result)
          const back=parseProject(importSequence(exportFlp(doc),name).project)
          if(doc.channels.length!==back.channels.length)throw new Error('Patcher channel count mismatch')
          for(const [i,strip]of doc.inserts.entries()) {
            if(strip.effects.some((effect,k)=>effect&&back.inserts[i]?.effects[k]?.type!==effect.type))
              throw new Error('Patcher effects mismatch')
          }
          result.patcherRoundTrips++
        } catch {
          console.error('Patcher round trip failed at file number', result.scanned)
          result.roundTripFailures++
        }
        continue
      }
      if (fx && isEffectPath(path)) {
        const preset=importMixerPreset(readFileSync(path))
        if (!preset || !isValidEffect(preset.effect)) throw new Error('Invalid effect preset')
        result.mixerPresets++
        const type=preset.effect.type
        result.mixerPresetsByType[type]=(result.mixerPresetsByType[type]??0)+1
        try {
          testImpulse(preset.effect,result)
          const back=importMixerPreset(exportMixerPreset(preset.effect))
          if(!back || !isValidEffect(back.effect) || back.effect.type!==preset.effect.type) throw new Error('Effect mismatch')
          result.presetRoundTrips++
        } catch {
          console.error('Mixer preset round trip failed at file number', result.scanned)
          result.roundTripFailures++
        }
        continue
      }
      if (sf2) {
        const bank=parseFont(readFileSync(path))
        for (const item of bank.presets) {
          const patch=bank.patch(item.id)
          result.soundFontPresets++
          result.soundFontSamples+=patch.samples.length
          result.soundFontZones+=patch.zones.length
        }
        result.soundFonts++
        continue
      }
      const original=readFileSync(path)
      const loaded=(preserve||sourceEdits)&&projectFile?openFlSource(original,name):importSequence(original,name)
      const {project,warnings}=loaded
      p=parseProject(project)
      if(projectFile)inventory?.inspect(project)
      if(loaded.source){
        try{
          if(!original.equals(exportFlEdits(loaded.source,p)))throw new Error('Byte mismatch')
          result.byteExactSources++
          if(sourceEdits)probeEdits(loaded.source,p,name,result)
          if(preserve)for(const generator of listFlGenerators(loaded.source)) {
            const source=openFlGenerator(loaded.source,generator.id)
            presetCopy(source,undefined,name,result)
            result.extractedPresets++
          }
          const bpm=p.bpm===114?116:114
          const edited=exportFlEdits(loaded.source,{...p,bpm})
          const back=parseProject(importSequence(edited,name).project)
          if(back.bpm!==bpm||noteCount(back)!==noteCount(p))throw new Error('Tempo edit mismatch')
          result.editedSources++
        }catch{
          console.error('Source edit failed at file number',result.scanned)
          result.roundTripFailures++
        }
      }
      for (const channel of p.channels) if(channel.drum) {
        result.drumKits++
        for (const pad of channel.drum.pads) result.padLayers+=pad.layers.length
      }
      for(const channel of p.channels)if(channel.additive&&/^Morphine$/i.test(channel.source)){
        if(channel.additive.parts.some(part=>part.image?.pixels))result.morphineMovingSpectra++
        result.morphineDetunePlanes+=channel.additive.parts.filter(part=>part.image?.pitch).length
      }
      for (const warning of warnings) result.warnings[warning] = (result.warnings[warning] ?? 0) + 1
    } catch {
      console.error('Import failed at file number', result.scanned)
      result.importFailures++
      continue
    }
    if (/\.(?:fst|gmsynth|dmpatch|tbio|mrp)$/i.test(name)) {
      const channel = p.channels[0]
      // Unmodified additive source states retain the original instrument.
      if (channel?.fm || channel?.additive) {
        if (/^Sytrus$/i.test(channel.source)) result.sytrusPresets++
        else if (/^Harmless$/i.test(channel.source)) result.harmlessPresets++
        else if (/^Harmor$/i.test(channel.source)) result.harmorPresets++
        else if (/^Morphine$/i.test(channel.source)) result.morphinePresets++
        else result.dx10Presets++
      } else if (channel?.osc3) result.osc3Presets++
      else if(sampler&&samplerPath(path)&&channel?.voice==='sample')result.samplerPresets++
      else if(morphine && channel?.voice==='sample' && /\.wav$/i.test(channel.source)) {
        result.morphineNoiseReferences++
        continue
      }
      else if (channel?.controller) result.controllerPresets++
      else if (channel?.granular) result.granularPresets++
      else if (channel?.traveller) result.travellerPresets++
      else if (channel?.transistor) result.transistorPresets++
      else if (channel?.classic) result.classicPresets++
      else if (channel?.percussion) result.percussionPresets++
      else if (channel?.gms) result.gmsPresets++
      else if (channel?.mini) result.miniPresets++
      else if (channel?.ogun&&/^Autogun$/i.test(channel.source)) result.autogunPresets++
      else if (channel?.ogun) result.ogunPresets++
      else if (channel?.piano) result.keysPresets++
      else if (channel?.flex) result.flexPresets++
      else if (channel?.midiOut) result.midiOutPresets++
      else if (channel?.slices) result.slicePresets++
      else if (channel?.drum) result.fpcPresets++
      else { result.importFailures++; continue }
      try {
        const generated = exportFst(p,channel.id)
        const back = parseProject(importSequence(generated,'check.fst').project).channels[0]
        if (channel.additive?.origin) {
          if (channel.additive.origin.state!==back?.additive?.origin?.state||back.source!==channel.source)
            throw new Error('Additive preset mismatch')
          result.harmonicPresetStates++
          continue
        } else if (channel.fm || channel.additive) {
          if (back?.source!=='Sytrus'||back.fm?.operators.length!==6) throw new Error('FM mismatch')
          result.fmPresetTranslations++
          continue
        } else if(sampler&&samplerPath(path)) {
          if(back.voice!=='sample'||back.source!==channel.source||back.audioClip!==channel.audioClip||
            back.sampler?.root!==channel.sampler?.root||JSON.stringify(back.modulation)!==JSON.stringify(channel.modulation))
            throw new Error('Sampler preset mismatch')
          result.samplerRoundTrips++
        } else if(channel.controller) {
          if(JSON.stringify(channel.controller)!==JSON.stringify(back?.controller))throw new Error('Controller preset mismatch')
        } else if(channel.granular) {
          if(JSON.stringify(channel.granular)!==JSON.stringify(back?.granular))throw new Error('Grain preset mismatch')
        } else if(channel.traveller) {
          matchTraveller(channel.traveller,back?.traveller)
        } else if(channel.transistor) {
          matchTransistor(channel.transistor,back?.transistor)
        } else if(channel.classic) {
          matchClassic(channel.classic,back?.classic)
        } else if(channel.percussion) {
          matchPercussion(channel.percussion,back?.percussion)
        } else if(channel.gms) {
          matchGms(channel.gms,back?.gms)
        } else if(channel.mini) {
          if(JSON.stringify(back.mini)!==JSON.stringify(channel.mini))throw new Error('MiniSynth control mismatch')
        } else if(channel.ogun) {
          matchOgun(channel.ogun,back.ogun)
        } else if(channel.piano) {
          if(JSON.stringify(back.piano)!==JSON.stringify(channel.piano))throw new Error('FL Keys control mismatch')
        } else if(channel.flex) {
          if(JSON.stringify(back.flex)!==JSON.stringify(channel.flex))throw new Error('FLEX control mismatch')
        } else if(channel.midiOut) {
          if(JSON.stringify(back.midiOut)!==JSON.stringify(channel.midiOut))throw new Error('MIDI Out control mismatch')
        } else if(channel.slices) {
          if(JSON.stringify(sliceMap(back))!==JSON.stringify(sliceMap(channel)))throw new Error('Slice controls mismatch')
        } else if(channel.drum) {
          const pads=kit=>kit.pads.map(p=>[p.pitch,p.layers.map(l=>[l.min,l.max,l.source])])
          if(JSON.stringify(pads(back.drum))!==JSON.stringify(pads(channel.drum)))throw new Error('Pad mismatch')
        } else if (!back.osc3 || back.osc3.oscillators.some((voice,i) =>
          voice.coarse!==channel.osc3.oscillators[i].coarse ||
          voice.fine!==channel.osc3.oscillators[i].fine)) throw new Error('Tuning mismatch')
        result.presetRoundTrips++
      } catch {
        console.error('Preset round trip failed at file number', result.scanned)
        result.roundTripFailures++
      }
      continue
    }
    if (projectFile) result.projects++
    else result.scores++
    result.dx10Channels += p.channels.filter(c=>c.fm && /^Fruity DX10$/i.test(c.source)).length
    result.sytrusChannels += p.channels.filter(c=>c.fm && /^Sytrus$/i.test(c.source)).length
    result.harmlessChannels += p.channels.filter(c=>c.additive && /^Harmless$/i.test(c.source)).length
    result.morphineChannels += p.channels.filter(c=>c.additive && /^Morphine$/i.test(c.source)).length
    result.harmorChannels += p.channels.filter(c=>c.additive && /^Harmor$/i.test(c.source)).length
    result.miniChannels += p.channels.filter(c=>c.mini).length
    for(const channel of p.channels)if(channel.slices) {
      if(channel.slices.plugin==='Slicex')result.slicexChannels++
      else result.slicerChannels++
      if(channel.sample)result.embeddedSlices++
      result.sliceRegions+=channel.slices.regions.length
    }
    result.channelIcons += p.channels.filter(c=>c.icon).length
    for(const c of p.channels)if(c.classic){
      result.classicChannels++
      result.classicVoices[c.classic.kind]=(result.classicVoices[c.classic.kind]??0)+1
    }
    for(const c of p.channels)if(c.percussion){
      result.percussionChannels++
      result.percussionVoices[c.percussion.kind]=(result.percussionVoices[c.percussion.kind]??0)+1
    }
    result.controllerChannels += p.channels.filter(c=>c.controller).length
    result.granularChannels += p.channels.filter(c=>c.granular).length
    result.travellerChannels += p.channels.filter(c=>c.traveller).length
    result.transistorChannels += p.channels.filter(c=>c.transistor).length
    result.gmsChannels += p.channels.filter(c=>c.gms).length
    result.ogunChannels += p.channels.filter(c=>c.ogun&&!/^Autogun$/i.test(c.source)).length
    result.autogunChannels += p.channels.filter(c=>c.ogun&&/^Autogun$/i.test(c.source)).length
    result.keysChannels += p.channels.filter(c=>c.piano).length
    result.flexChannels += p.channels.filter(c=>c.flex).length
    result.midiOutChannels += p.channels.filter(c=>c.midiOut).length
    result.macroPatches += p.channels.filter(c=>c.fm&&(c.fm.cutoffX||c.fm.cutoffY||
      c.fm.resonanceX||c.fm.resonanceY||c.fm.operators.some(o=>o.levelX||o.levelY||o.modX||o.modY))).length
    for(const c of p.channels)if(c.directWave) {
      result.directWaveChannels++
      result.directWaveZones+=c.directWave.zones.length
      result.directWaveEmbedded+=c.font?.samples.length??0
    }
    for(const pattern of p.patterns)if(pattern.events?.length){
      result.eventPatterns++
      result.eventLanes+=pattern.events.length
      for(const event of pattern.events)result.eventPoints+=event.points.length
    }
    const count = noteCount(p)
    if (!count) result.empty++
    result.editableNotes += count
    const timelines=[p,...p.alternates??[]]
    result.alternates+=timelines.length-1
    for (const row of timelines) {
      result.clips += row.clips.length
      result.markers += row.markers?.length ?? 0
      result.fadedClips += row.clips.filter(c=>c.fadeIn || c.fadeOut).length
      result.gainClips += row.clips.filter(c=>c.gain!==undefined).length
      result.automationLanes += row.automation.length
      for(const track of Object.values(row.tracks??{})) {
        if(track.mode==='audio')result.audioTracks++
        if(track.mode==='instrument')result.instrumentTracks++
      }
      for (const a of row.automation) {
        if (a.target.endsWith(':bend')) result.bendLanes++
        if (a.target.endsWith(':multiplier')) result.multiplierLanes++
        if (a.target==='tempo') result.tempoLanes++
        if (a.target==='swing') result.swingLanes++
        if (a.target==='masterPitch') result.masterPitchLanes++
        if (a.target.endsWith(':modX')||a.target.endsWith(':modY')) result.macroLanes++
        if (a.target.startsWith('fx:')) result.fxLanes++
        if (/^ch:.*:flex\d+$/.test(a.target)) result.flexLanes++
        if(curves){
          for(const source of [a,...a.clips??[]]){
            for(const pt of source.points??[]){
              const shape=pt.shape??'linear'
              result.automationShapes[shape]=(result.automationShapes[shape]??0)+1
            }
            if(source.lfo?.enabled){
              result.automationLFOs++
              result.automationLfoDepthPoints+=source.lfo.points.length
            }
          }
          try{
            const projected=projectAutomation({...p,...row},a,0)
            if(projected.some((v,i)=>!Number.isFinite(v.value)||!Number.isFinite(v.step)||
              v.step<(projected[i-1]?.step??0)-1e-7))throw new Error('Invalid projection')
            result.projectedLanes++
          }catch{
            console.error('Automation projection failed at file number',result.scanned)
            result.roundTripFailures++
          }
        }
        result.automationPoints += a.points.length
        for (const clip of a.clips??[]) {
          result.automationClips++
          result.automationPoints+=clip.points?.length??0
        }
      }
    }
    for (const strip of p.inserts) {
      if(strip.eq?.some(b=>b.gain))result.insertEq++
      if(strip.separation)result.insertSeparation++
      if(strip.latency)result.insertLatency++
      for(const effect of strip.effects) {
        testImpulse(effect,result)
        if (effect) result.mixerEffects[effect.type]=(result.mixerEffects[effect.type]??0)+1
      }
    }
    // Count agreement on a new score stream is distinct from FL Studio
    // loading the result. It does not assert plugin or audio fidelity.
    try {
      if (!projectFile && !count) continue
      const pat = p.patterns.find(a => a.notes.length)
      const channel = pat?.notes[0]?.channel
      const bytes = projectFile ? exportFlp(p) : exportFsc(p, pat.id, channel)
      const back = parseProject(importSequence(bytes, name).project)
      const expected = projectFile ? noteCount(flattenLayers(p,undefined,true)) : pat.notes.filter(n => n.channel === channel).length
      if (noteCount(back) !== expected || (projectFile && back.clips.length !== p.clips.length)) {
        throw new Error('Count mismatch')
      }
      if(projectFile) {
        for(const r of p.layers??[])if(r.native){
          const channel=id=>back.channels[p.channels.findIndex(c=>c.id===id)]?.id
          const row=back.layers?.find(x=>x.source===channel(r.source))
          if(!row?.native||!!row.random!==!!r.random||!!row.crossfade!==!!r.crossfade||
             row.branches.length!==r.branches.length||row.branches.some((b,i)=>b.target!==channel(r.branches[i].target)))
            throw new Error('Layer route mismatch')
          result.layerRoundTrips++
          result.layerChildren+=r.branches.length
          if(r.random)result.randomLayers++
        }
        const links=controllerLinks(p),returned=controllerLinks(back)
        if(links.length!==returned.length||links.some((k,i)=>k!==returned[i]))throw new Error('Controller link mismatch')
        result.controllerLinkRoundTrips+=links.length
        if(p.inserts.length>126)result.extendedMixerRoundTrips++
        for(const [index,pattern] of p.patterns.entries())for(const event of pattern.events??[]){
          let target=event.target
          if(target.startsWith('ch:')){
            const at=target.lastIndexOf(':')
            const n=p.channels.findIndex(c=>c.id===target.slice(3,at))
            target='ch:'+back.channels[n]?.id+target.slice(at)
          }
          const found=back.patterns[index]?.events?.find(e=>e.target===target&&e.insert===event.insert)
          if(!found||found.points.length!==event.points.length||
            event.points.some((p,i)=>Math.abs(found.points[i].step-p.step)>.0001))throw new Error('Pattern event mismatch')
          result.eventLaneRoundTrips++
        }
        for(const [index,channel] of p.channels.entries()) {
          if(channel.directWave) {
            const re=back.channels[index]
            const metadata=c=>c.directWave.zones.map(({linked,...zone})=>zone)
            if(!re?.directWave||channel.directWave.volume!==re.directWave.volume||
              JSON.stringify(metadata(channel))!==JSON.stringify(metadata(re))||
              channel.font?.samples.length!==re.font?.samples.length)throw new Error('DirectWave mismatch')
            result.directWaveRoundTrips++
          }
          if(channel.controller) {
            if(JSON.stringify(channel.controller)!==JSON.stringify(back.channels[index]?.controller))throw new Error('Controller mismatch')
            result.controllerRoundTrips++
          }
          if(channel.granular) {
            if(JSON.stringify(channel.granular)!==JSON.stringify(back.channels[index]?.granular))throw new Error('Grain settings mismatch')
            result.granularRoundTrips++
          }
          if(channel.traveller) {
            matchTraveller(channel.traveller,back.channels[index]?.traveller)
            result.travellerRoundTrips++
          }
          if(channel.transistor) {
            matchTransistor(channel.transistor,back.channels[index]?.transistor)
            result.transistorRoundTrips++
          }
          if(channel.classic) {
            matchClassic(channel.classic,back.channels[index]?.classic)
            result.classicRoundTrips++
          }
          if(channel.percussion) {
            matchPercussion(channel.percussion,back.channels[index]?.percussion)
            result.percussionRoundTrips++
          }
          if(channel.gms) {
            matchGms(channel.gms,back.channels[index]?.gms)
            result.gmsRoundTrips++
          }
          if(channel.mini) {
            if(JSON.stringify(channel.mini)!==JSON.stringify(back.channels[index]?.mini))throw new Error('MiniSynth mismatch')
            result.miniRoundTrips++
          }
          if(channel.slices) {
            if(JSON.stringify(sliceMap(channel))!==JSON.stringify(sliceMap(back.channels[index])))throw new Error('Slicer mismatch')
            result.sliceRoundTrips++
          }
          if(channel.ogun) {
            matchOgun(channel.ogun,back.channels[index]?.ogun)
            result.ogunRoundTrips++
          }
          if(channel.piano) {
            if(JSON.stringify(channel.piano)!==JSON.stringify(back.channels[index]?.piano))throw new Error('FL Keys mismatch')
            result.keysRoundTrips++
          }
          if(channel.flex) {
            if(JSON.stringify(channel.flex)!==JSON.stringify(back.channels[index]?.flex))throw new Error('FLEX mismatch')
            result.flexRoundTrips++
          }
          if(channel.additive?.origin) {
            const restored=back.channels[index]
            if(channel.additive.origin.state!==restored?.additive?.origin?.state||restored.source!==channel.source)
              throw new Error('Additive channel mismatch')
            result.harmonicChannelStates++
            continue
          }
          if(!channel.fm&&!channel.additive)continue
          const restored=back.channels[index]
          if(restored?.source!=='Sytrus'||restored.fm?.operators.length!==6)throw new Error('FM mismatch')
          result.fmChannelTranslations++
        }
        for (const [i,strip] of p.inserts.entries()) {
          if(strip.eq?.some(b=>b.gain)||strip.separation||strip.latency||strip.invert||strip.swap||
            strip.bypass||strip.color||strip.icon||strip.dock||strip.separator) {
            const restored=back.inserts[i]
            if(['separation','latency','invert','swap','bypass','color','icon','dock','separator'].some(k=>
              (strip[k]||0)!==(restored?.[k]||0))||
              strip.eq?.some((b,j)=>{
                const other=restored?.eq?.[j]
                return !other||b.gain!==other.gain||Math.abs(b.frequency-other.frequency)>.6||Math.abs(b.width-other.width)>.00001
              }))throw new Error('Insert control mismatch')
            result.insertControlRoundTrips++
          }
          for (const [slot,effect] of strip.effects.entries()) {
            if(!effect)continue
            const restored=back.inserts[i]?.effects[slot]
            if(restored?.type!==effect.type || restored.enabled!==effect.enabled)throw new Error('Slot mismatch')
            result.effectSlotRoundTrips++
            result.restoredSlotsByType[effect.type]=(result.restoredSlotsByType[effect.type]??0)+1
          }
        }
        const restored=[back,...back.alternates??[]]
        if(restored.length!==timelines.length||p.arrangement?.index!==back.arrangement?.index||
          p.arrangement?.name!==back.arrangement?.name)throw new Error('Arrangement mismatch')
        for(const [i,row] of timelines.entries()) {
          const copy=restored[i]
          for(const [index,t] of Object.entries(row.tracks??{})){
            if(!t.mode||t.insert>500)continue
            const track=copy.tracks?.[index]
            if(track?.mode!==t.mode||track?.insert!==t.insert||track?.icon!==t.icon||
              t.mode==='instrument'&&p.channels.findIndex(c=>c.id===t.channel)!==back.channels.findIndex(c=>c.id===track?.channel))
              throw new Error('Missing Playlist track link')
            result.trackLinkRoundTrips++
          }
          if(i&&row.name!==copy.name||row.clips.length!==copy.clips.length||
            (row.markers?.length??0)!==(copy.markers?.length??0)||
            row.mutedTracks.length!==copy.mutedTracks.length)throw new Error('Playlist mismatch')
          for(const lane of row.automation) {
            if(lane.insert>500 || !lane.points.length || row.mutedTracks.length===500)continue
            let target=lane.target
            if(target.startsWith('ch:')) {
              const key=target.lastIndexOf(':')
              const index=p.channels.findIndex(c=>c.id===target.slice(3,key))
              target='ch:'+back.channels[index]?.id+target.slice(key)
            }
            const found=copy.automation.find(a=>a.insert===lane.insert && a.target===target)
            if (!found || lane.clips && found.clips?.length!==lane.clips.length) throw new Error('Automation mismatch')
            result.automationLaneRoundTrips++
          }
          if(i)result.alternateRoundTrips++
        }
      }
      result.scoreRoundTrips++
    } catch {
      console.error('Score round trip failed at file number', result.scanned)
      result.roundTripFailures++
    }
  }
  if (!result.scanned || result.importFailures || result.roundTripFailures) process.exitCode = 1
  console.log(JSON.stringify(result, null, 2))
}
