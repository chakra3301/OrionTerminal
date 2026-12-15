import { useEffect, useRef, useState } from 'react'
import { AudioLines, FolderOpen, Library, Save, Trash2 } from 'lucide-react'
import { balanceText, dbText, Dialog } from './controls'
import { effects, type Edit } from './project'
import { canExportMixerPreset } from './formatsFlEffects'
import { exportMixerTrack } from './formatsMixerTrack'
import { makeMixerPreset, mixerLibrary, planMixerLoad, presetLimit, readMixerPreset, type MixerPreset, type MixerRequest } from './mixerState'
import type { Project } from './model'
import { writeExport } from './persistence'

export function MixerStates({project:p,request,edit,close}:{project:Project;request:MixerRequest;edit:Edit;close:()=>void}){
  const {index,indices}=request
  const row=p.inserts[index]!
  const [names,list]=useState<string[]>([])
  const [current]=useState(()=>makeMixerPreset(row.name||'Mixer track',row))
  const [source,setSource]=useState<MixerPreset|undefined>(request.save?current:request.source)
  const [local,select]=useState('')
  const [title,rename]=useState(source?.name??'')
  const [all,multi]=useState(false)
  const [strip,levels]=useState(true)
  const [appearance,tint]=useState(false)
  const [confirm,ask]=useState<'save'|'delete'>()
  const [busy,waiting]=useState(false)
  const [message,report]=useState('')
  const [error,fail]=useState('')
  const input=useRef<HTMLInputElement>(null)
  const ids=all?indices:[index]
  const name=title.trim()
  const preset=source?.state
  const native=preset?.effects.some(f=>f?.type==='native')
  const unsupported=preset?.effects.some(f=>f&&!canExportMixerPreset(f.type))
  const titleText=(source===current?'Save mixer track state':'Load mixer track state')+' · '+row.name
  useEffect(()=>{
    let live=true
    void mixerLibrary.names().then(rows=>{if(live)list(rows)}).catch(()=>{if(live)fail('Local library unavailable. You can still use files.')})
    return ()=>{live=false}
  },[])
  function choose(next:MixerPreset|undefined,local=''){
    setSource(next);rename(next?.name??'');select(local);ask(undefined)
  }
  async function run(action:()=>Promise<void>){
    if(busy)return
    fail('');report('');ask(undefined);waiting(true)
    try{await action()}catch(e){fail(e instanceof Error?e.message:String(e))}
    finally{waiting(false)}
  }
  function load(file:File){
    void run(async()=>{
      if(file.size>presetLimit)throw new Error('Mixer preset exceeds 128 MiB.')
      const src=readMixerPreset(new Uint8Array(await file.arrayBuffer()),file.name,p.bpm)
      if(!src)throw new Error('Choose an Orion Mix or FL mixer track state. Use the slot menu for single effects.')
      choose(src)
    })
  }
  function save(){
    if(!preset||!name)return
    if(names.includes(name)&&confirm!=='save'){ask('save');return}
    void run(async()=>{
      const data=makeMixerPreset(name,preset)
      await mixerLibrary.save(data,confirm==='save')
      list(await mixerLibrary.names())
      select(name)
      report('Saved “'+name+'” to your local mixer presets.')
    })
  }
  function remove(){
    if(confirm!=='delete'){ask('delete');return}
    void run(async()=>{
      await mixerLibrary.remove(local)
      report('Removed “'+local+'” from your local mixer presets.')
      list(await mixerLibrary.names())
      choose(undefined)
    })
  }
  function saveFile(fst:boolean){
    if(!name||!preset)return
    void run(async()=>{
      const blob=fst?new Blob([exportMixerTrack(preset,p.bpm)]):new Blob([JSON.stringify(makeMixerPreset(name,preset))],{type:'application/json'})
      if(blob.size>presetLimit)throw new Error('Mixer preset exceeds 128 MiB.')
      const ext=fst?'fst':'orionmix'
      if(await writeExport(name,ext,blob))report('Exported '+name+'.'+ext)
    })
  }
  function apply(){
    if(!source)return
    try{
      edit(planMixerLoad(p,ids,source,{strip,appearance}))
      close()
    }catch(e){fail(e instanceof Error?e.message:String(e))}
  }
  return <Dialog title={titleText} close={close}>
    <div className="dw-mixer-states">
      <div className="dw-mixer-state-row">
        <Library size={15}/>
        <select className="dw-field" aria-label="Local mixer presets" value={local} disabled={busy} onChange={e=>{
          const value=e.target.value
          if(!value)return
          void run(async()=>choose(await mixerLibrary.load(value),value))
        }}>
          <option value="" disabled>{names.length?'Local presets ('+names.length+')':'No local presets'}</option>
          {names.map(n=><option key={n} value={n}>{n}</option>)}
        </select>
        <button disabled={busy||!local} title="Remove local preset" onClick={remove}><Trash2 size={13}/></button>
        <button disabled={busy} onClick={()=>input.current?.click()}><FolderOpen size={13}/> Open…</button>
        <input ref={input} type="file" hidden accept=".orionmix,.fst" onChange={e=>{
          const file=e.target.files?.[0]
          e.target.value=''
          if(file)load(file)
        }}/>
      </div>
      {!preset&&<div className="dw-mixer-state-empty">
        <AudioLines size={27}/>
        Choose a local preset or open an Orion Mix or FL mixer track state file.
        <button disabled={busy} onClick={()=>choose(current)}>Save current track instead</button>
      </div>}
      {preset&&<>
        <div className="dw-mixer-state-row">
          <input className="dw-field" disabled={busy} aria-label="Mixer preset name" autoFocus={!!request.save}
            onFocus={e=>e.target.select()} value={title} maxLength={160} onChange={e=>{rename(e.target.value);ask(undefined)}}/>
          <button disabled={busy||!name} onClick={save}><Save size={13}/> Save locally</button>
        </div>
        <div className="dw-mixer-state-bank">
          <header>
            <i style={{background:preset.color??'#8da4af'}}/>
            <b>{preset.name}</b><span>{dbText(preset.volume)}</span><span>{balanceText(preset.pan)}</span>
          </header>
          <div>
            {preset.effects.map((fx,i)=><span key={i} className={fx?.enabled?'on':''}>
              <small>{i+1}</small><b>{fx?(fx.native?.name??effects[fx.type]):'—'}</b>
              {fx&&<em>{Math.round(100*fx.mix)}%</em>}
            </span>)}
          </div>
          <footer>
            <b>{preset.bypass?'FX bypassed':'FX enabled'}</b>
            {preset.eq?.map(({gain},i)=><span key={i}>{['Lo','Mid','Hi'][i]} {gain>0?'+':''}{+gain.toFixed(1)}</span>)}
            <span>Width {Math.round(100-(preset.separation??0)*100)}%</span>
          </footer>
        </div>
        <div className="dw-mixer-state-row">
          Export
          <button disabled={busy||!name} onClick={()=>saveFile(false)}>Orion Mix…</button>
          <button title={unsupported?'Contains effects without an FL preset format':'FL Studio mixer track preset · approximate sound'} disabled={busy||!name||unsupported}
            onClick={()=>saveFile(true)}>FL track (.fst)…</button>
        </div>
        {source!==current&&<>
          <div className="dw-mixer-state-options">
            <label><input type="checkbox" checked={strip} onChange={e=>levels(e.target.checked)}/> Fader, pan, EQ and strip controls</label>
            <label><input type="checkbox" checked={appearance} onChange={e=>tint(e.target.checked)}/> Track name, color and icon</label>
            {indices.length>1&&<label><input type="checkbox" checked={all} onChange={e=>multi(e.target.checked)}/> Apply to all {indices.length} selected tracks</label>}
          </div>
          <p>Replaces the effect chain and clears incompatible automation and links. Keeps track routing, groups and mute states.</p>
        </>}
        {native&&<p>Open each native effect to activate it. Its auxiliary I/O stays with the destination slot.</p>}
        {source?.warnings?.length?<p>{source.warnings.join(' ')}</p>:null}
      </>}
      {confirm?<div className="dw-mixer-state-row" role="alert">
        <b>{confirm==='save'?'Replace “'+name+'”?':'Remove “'+local+'”?'}</b>
        <button onClick={()=>ask(undefined)}>Cancel</button>
        <button onClick={confirm==='save'?save:remove}>{confirm==='save'?'Replace':'Remove'}</button>
      </div>:error?<p role="alert">{error}</p>:message?<p role="status">{message}</p>:null}
      <div className="dw-actions">
        <button onClick={close}>{preset&&source!==current?'Cancel':'Close'}</button>
        {preset&&source!==current&&<button disabled={busy||!!confirm} onClick={apply}>Apply to {ids.length===1?'track':ids.length+' tracks'}</button>}
      </div>
    </div>
  </Dialog>
}
