// node scripts/check-daw-mappings.mjs [--details] /directory/with/FLPs
// The normal importer reports which controls produced actual lanes. Counts
// reflect distinct bindings in each project, not event samples or DSP parity.
// Project basenames, target slots and source labels are opt-in diagnostics.
import { build } from 'esbuild'
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const details=process.argv.includes('--details')
const roots=process.argv.slice(2).filter(arg=>arg!=='--details')
if(!roots.length){
  console.error('Supply one or more FLP files or folders.')
  process.exit(2)
}

const bundle=await build({
  stdin:{
    contents:"export { FlLayout } from './formatsFlLayout';export { importFL } from './formatsFlReader';export { mixerAddress } from './formatsFlAutomation';export { parseProject } from './persistence'",
    loader:'ts',resolveDir:fileURLToPath(new URL('../src/apps/daw/',import.meta.url)),
  },
  write:false,bundle:true,format:'esm',platform:'node',
})
const {FlLayout,importFL,mixerAddress,parseProject}=await import(
  'data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
function *projects(path){
  const stat=lstatSync(path)
  if(stat.isFile()&&/\.flp$/i.test(path))yield path
  else if(stat.isDirectory())for(const file of readdirSync(path,{withFileTypes:true})){
    if(file.isDirectory())yield*projects(join(path,file.name))
    else if(file.isFile()&&/\.flp$/i.test(file.name))yield join(path,file.name)
  }
}
const clean=name=>String(name??'').replace(/[\u0000-\u001f]/g,'').split(/[\\/]/).at(-1).slice(0,128)
const count=(map,key,n=1)=>map.set(key,(map.get(key)??0)+n)
const summary=map=>Object.fromEntries([...map].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])))
const inventory=(list,name)=>{
  if(!list.has(name))list.set(name,new Map())
  return list.get(name)
}
const sorted=list=>Object.fromEntries([...list].map(([key,values])=>[key,summary(values)]).sort())
const rackTypes=['Sampler','TS404','Generator','Layer','Audio Clip','Automation Clip']

// Keep references separate from fallback tones. Resolving a DirectWave
// or piano library or auditioning the result requires a separate check.
function generatorEngine(g,layout){
  const {ch,name,media,kind}=g
  if(kind===5)return 'automation'
  if(kind===3)return 'layer'
  if(layout.expandedGenerators.has(ch.id))return 'Patcher routing'
  if(!name)return ch.sample?'embedded audio':media?'sample reference':'empty'
  if(/^(Fruity Dance|Fruity Voltage Controller|Control Surface)$/i.test(name))return 'non-audio'
  if(ch.controller)return 'controller'
  if(ch.midiOut)return 'external MIDI'
  if(ch.flex)return 'substitute: FLEX preset reference'
  if(ch.piano)return 'local piano library or synth fallback'
  if(ch.directWave)return ch.font?'embedded zones':'external zones or synth fallback'
  if(ch.drum)return 'sample kit'
  if(ch.granular||ch.traveller||ch.slices)return ch.sample?'embedded audio':'sample reference'
  if(/^Wasp/i.test(name))return 'substitute: 3 oscillators'
  if(name==='TS404')return 'substitute: transistor'
  if(/^Morphine$/i.test(name))return ch.additive?'converted additive':'noise sample'
  if(ch.osc3||ch.fm||ch.additive||ch.mini||ch.ogun||ch.transistor||ch.gms||ch.classic||ch.percussion)return 'Orion '+ch.voice
  return 'substitute: '+ch.voice
}

const utility=/^(?:ZGameEditor Visualizer|Fruity (?:NoteBook(?: 2)?|HTML NoteBook|X-Y(?:Z)? Controller|Formula Controller|Peak Controller|dB Meter)|Edison|Control Surface)$/i
function effectEngine(slot,patch,current){
  if(current)return 'current insert'
  if(patch)return 'Patcher '+patch
  if(!slot.type)return 'unmapped'
  if(utility.test(slot.name))return 'utility '+slot.type
  if(slot.name==='Fruity Wrapper')return 'converted '+slot.type
  return 'Orion '+slot.type
}

function survey(path,result){
  if(lstatSync(path).size>128*1024*1024)throw new Error('File exceeds 128 MiB.')
  const bytes=readFileSync(path),rack=new Map(),slots=new Map(),patches=new Map(),links=new Map()
  const audit={
    generator:(id,plugin,kind,media,ch)=>rack.set(id,{name:clean(plugin),kind,media,ch}),
    effect:(insert,slot,name,type)=>slots.set(insert*64+slot,{name:clean(name),type}),
    patch:(id,reason)=>patches.set(id,reason),
    link:(kind,source,target,mapped)=>{
      const key=kind+'/'+source+'/'+target
      if(mapped||!links.has(key))links.set(key,{kind,source,target,mapped})
      if(links.size>65536)throw new Error('Mapping survey entry limit reached.')
    },
  }
  const layout=new FlLayout(bytes,audit)
  const {project}=importFL(bytes,'survey.flp',new Map(),layout)
  parseProject(project)
  const label=id=>rack.get(id)?.name||rackTypes[rack.get(id)?.kind]||'Unknown channel'
  const misses=[]
  for(const [id,g] of rack){
    const engine=generatorEngine(g,layout)
    count(inventory(result.generators,label(id)),engine)
  }
  for(const [id,slot] of slots){
    const engine=effectEngine(slot,patches.get(id),(id>>6)===layout.insertCount-1)
    count(inventory(result.effects,slot.name),engine)
    if(engine==='unmapped'||engine==='Patcher skipped')misses.push({kind:'effect',target:slot.name,insert:id>>6,slot:id&63})
  }
  for(const {kind,source,target,mapped} of links.values()){
    const address=target>>>16,param=target&65535
    const key=inventory(result.links,kind)
    const unplaced=kind==='clip'&&!layout.playlistRefs.get(source)
    count(key,'total')
    if(mapped){
      count(key,'mapped')
      continue
    }
    count(key,unplaced?'missingUnplaced':'missing')
    const insert=mixerAddress(address&0xffc0),slot=address&63
    const fx=insert>=0?slots.get(insert*64+slot):undefined
    const owner=address===0x4000?'Global':address<0x2000?label(address):fx?.name??'Mixer or empty slot'
    const parameter=param>=0x8000?'plugin '+(param-0x8000):'raw '+param
    count(inventory(result.gaps,kind+(unplaced?' unplaced':'')),owner+' / '+parameter)
    if(details)misses.push({
      kind,target:owner,parameter,
      ...(address<0x2000?{channel:address}:insert>=0?{insert,slot}:{}),
      ...(kind==='clip'?{source,label:clean(rack.get(source)?.ch.name),placements:layout.playlistRefs.get(source)??0}:{}),
    })
  }
  if(details&&misses.length)result.projects.push({file:basename(path),misses})
  result.parsed++
}

for(const [index,root] of roots.entries()){
  const r={parsed:0,failures:[],effects:new Map(),generators:new Map(),links:new Map(),gaps:new Map(),projects:[]}
  for(const path of projects(root)){
    try{survey(path,r)}
    catch(err){
      process.exitCode=1
      r.failures.push(details?{file:basename(path),error:clean(err.message)}:'Import or validation failed.')
    }
  }
  console.log(JSON.stringify({
    root:index+1,parsed:r.parsed,failures:r.failures,
    links:sorted(r.links),gaps:sorted(r.gaps),generators:sorted(r.generators),effects:sorted(r.effects),
    ...(details?{projects:r.projects}:{}),
  },null,2))
}
