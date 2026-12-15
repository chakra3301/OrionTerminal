import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Cable, Check, ChevronRight, Circle, Headphones, Link2, Music2, Radio, RotateCcw, SlidersVertical, Sun, Unlink, X } from 'lucide-react'
import { targets } from './automation'
import { addressText, bankTitle, behaviors, columns, controls, type Behavior, type Profile, type RemoteAction } from './midiSurface'
import { defaultGrid } from './midiSurfaceGrid'
import { canLight, indicator } from './midiSurfaceOutput'
import type { useMidiSurface } from './midiSurfaceHost'
import type { EditorSession } from './session'
import { MidiSurfaceLayouts } from './MidiSurfaceLayouts'
import './midiSurface.css'

type Props={message:string;surface:ReturnType<typeof useMidiSurface>;session:EditorSession;midi:boolean;toggle:()=>Promise<boolean>;batch:()=>void;close:()=>void}
type Clock=Props['surface']['clock']
function ClockDisplay({clock:c}:{clock:Clock}){
  const [data,show]=useState(c.monitor.read)
  useEffect(()=>{
    show(c.monitor.read())
    if(!c.connection)return
    const timer=window.setInterval(()=>show(c.monitor.read()),125)
    return ()=>window.clearInterval(timer)
  },[c.direction,c.connection,c.monitor])
  const amp=Math.max(.5,...data.values.map(v=>Math.abs(v-data.mean)))
  return <section className="dw-clock-readout" aria-label="Clock monitor">
    <div><span>{c.direction==='in'?'Received':'Scheduled'} pulses <b>{data.pulses}</b></span>
      <span>Last command <b>{data.last}</b></span>
      <span>Position <b>{data.position??'—'}</b></span></div>
    <svg viewBox="0 0 768 110" preserveAspectRatio="none" aria-label="Interval deviations">
      <path d="M0 55H768 M0 28H768 M0 82H768 M96 0V110 M192 0V110 M288 0V110 M384 0V110 M480 0V110 M576 0V110 M672 0V110"
        stroke="#41515b" fill="none" vectorEffect="non-scaling-stroke"/>
      <path d={data.values.map((v,i)=>(i?'L':'M')+(768-4*(data.values.length-i))+' '+(55-(v-data.mean)*50/amp)).join('')}
        fill="none" stroke="#a4dbb8" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>
    </svg>
    <div><span>Tempo <b>{data.bpm?data.bpm.toFixed(2):'—'} BPM</b></span>
      <span>Interval <b>{data.mean?data.mean.toFixed(2):'—'} ms</b></span>
      <span>Peak deviation <b>{data.mean?data.deviation.toFixed(2):'—'} ms</b></span></div>
    <small>Latest 192 pulse intervals · Statistics over the last quarter note</small>
  </section>
}

const pages=['Transport','Navigation','Selected targets','Mixer bank','Performance','Project links','Feedback','Clock','Layouts'] as const
export function MidiSurfacePanel({message,surface:h,session,midi,toggle,batch,close}:Props) {
  const [page,show]=useState<typeof pages[number]>('Transport')
  const [row,setRow]=useState<typeof columns[number]>('volume')
  const [previous,remember]=useState<Profile>()
  const [name,rename]=useState(false)
  const {profile,monitor,issue,state,capture}=h
  const p=session.project
  const bank=state.bank
  const links=p.links??[]
  const guarded=(channel:number,cc:number)=>links.some(b=>b.cc===cc&&b.channel===channel)
  const labels=useMemo(()=>{
    const names=new Map<number,Map<string,string>>()
    if(page==='Project links')for(const b of p.links??[])if(!names.has(b.insert))
      names.set(b.insert,new Map(targets(p,b.insert).map(t=>[t.target,t.name])))
    return names
  },[page,p])
  const available=profile.links.filter(canLight)
  const overridden=(b:Profile['links'][number])=>b.kind==='cc'&&guarded(b.channel,b.number)
  const lit=available.filter(b=>b.feedback&&!overridden(b))
  function save(next:Profile){remember(profile);h.save(next)}
  function learn(a:RemoteAction,all=false){
    if(capture?.action===a&&capture.row===all)h.listen()
    else {remember(profile);h.listen(a,all)}
  }
  const actions=controls.filter(a=>a.group===page&&(a.column===undefined||a.column===row))
  function action(a:RemoteAction) {
    const b=profile.links.find(b=>b.action===a.id)
    const shadow=b?.kind==='cc'&&guarded(b.channel,b.number)
    const busy=capture?.action===a||capture?.row&&capture.action.column===a.column
    const bus=a.row===undefined?undefined:p.inserts[bank+a.row]
    const level=b?indicator(b,state):undefined
    const describe=a.row===undefined?a.title:bankTitle[a.column!]+' '+(a.row+1)
    return <div key={a.id} className={'dw-remote-row'+(busy?' scanning':'')}>
      <span title={bus?.name??a.title} style={{'--track':bus?.color} as CSSProperties}>
        <i>{a.row!==undefined?bank+a.row:<ChevronRight size={11}/>}</i>
        <b>{bus?bus.name:describe}</b>
      </span>
      <span title={shadow?'A project link has priority':b?.source?'Input '+b.source:'Any MIDI input'} className={shadow?'shadow':''}>
        {b?addressText(b)+(shadow?' · Overridden':b.source?'':' · Any'):'—'}
      </span>
      {a.analog&&b?<select aria-label={describe+' response'} value={b.behavior}
        onChange={e=>save({...profile,links:profile.links.map(x=>x===b?{...x,behavior:e.target.value as Behavior}:x)})}>
        {Object.entries(behaviors).filter(([mode])=>mode!=='press').map(([mode,title])=><option key={mode} value={mode}>{title}</option>)}
      </select>:<small>{a.analog?'CC':b?'Button':'Note or CC'}</small>}
      <div className="dw-remote-level" aria-hidden="true"><i style={{width:Number(level??0)*100+'%'}}/></div>
      <button disabled={!midi} aria-pressed={!!busy} aria-label={'Learn '+describe} onClick={()=>learn(a)}>
        <Link2 size={12}/>{busy?'Wait…':'Learn'}
      </button>
      <button disabled={!b} aria-label={'Unlink '+describe} onClick={()=>save({...profile,links:profile.links.filter(x=>x!==b)})}>
        <Unlink size={12}/>
      </button>
    </div>
  }
  function project(){
    return <>
      <div className="dw-remote-section">
        <button onClick={batch}><Link2 size={13}/>Multilink · Ctrl+J</button>
        <label title="Applies while this global layout is enabled"><input type="checkbox" checked={profile.pickup} onChange={()=>save({...profile,pickup:!profile.pickup})}/>Pickup on project links</label>
      </div>
      <p>Touch controls in order, then move one MIDI knob per control. All links are saved together. Project links take priority over hardware layouts.</p>
      {links.map(b=>{
        const label=(p.inserts[b.insert]?.name??'')+' · '+(labels.get(b.insert)?.get(b.target)??b.target)
        return <div key={b.channel+':'+b.cc} className="dw-remote-project">
          <span title={label}>{label}</span><span>Ch {b.channel+1} · CC {b.cc}</span>
          <button title={'Unlink '+label} onClick={()=>session.edit(d=>{d.links=d.links?.filter(x=>x.channel!==b.channel||x.cc!==b.cc)})}><Unlink size={13}/></button>
        </div>
      })}
    </>
  }
  const pads=profile.pads
  function grid(){
    return <>
      <div className="dw-remote-section">
        <button aria-pressed={!!pads} onClick={()=>save({...profile,pads:pads?undefined:defaultGrid})}>Custom pad grid</button>
        {pads&&<>
          <label>Channel <select aria-label="Pad channel" value={pads.channel} onChange={e=>save({...profile,pads:{...pads,channel:+e.target.value}})}>
            {Array.from({length:16},(_,i)=><option key={i} value={i}>{i+1}</option>)}
          </select></label>
          <label>First note <select aria-label="First pad note" value={pads.first} onChange={e=>save({...profile,pads:{...pads,first:+e.target.value}})}>
            {Array.from({length:57},(_,i)=><option key={i} value={i}>{i}</option>)}
          </select></label>
          <label><input type="checkbox" checked={pads.flip} onChange={()=>save({...profile,pads:{...pads,flip:!pads.flip}})}/>Bottom row first</label>
        </>}
      </div>
      <p>In Performance, notes {pads?.first??36}–{(pads?.first??36)+63} launch pads, {(pads?.first??36)+64}–{(pads?.first??36)+71} launch scenes. Learned buttons take priority. Enable grid lights under Feedback.</p>
    </>
  }
  function clock(){
    const c=h.clock,send=c.direction==='out'
    const busy=c.pending||!!c.connection
    return <>
      <div className="dw-remote-section">
        <button disabled={busy} aria-pressed={send} onClick={()=>c.change('out')}>Send master sync</button>
        <button disabled={busy} aria-pressed={!send} onClick={()=>c.change('in')}>External clock sync</button>
        <b>MIDI clock · 24 PPQN</b>
      </div>
      <p>{send?'Play, pause and stop drive the selected sequencer. Playback sends timing pulses and song position. Connecting during playback can start external equipment immediately. Choose a dedicated clock output.':
        'Follow Start, Continue, Stop, song position and tempo on one input. This temporarily overrides tempo envelopes during playback. Audio recording uses the project tempo and disconnects clock input. Close settings before pressing Start on the sequencer.'}</p>
      <div className="dw-remote-section">
        <button disabled={busy} onClick={()=>void c.scan()}><Radio size={13}/>Scan {send?'clock outputs':'clock inputs'}</button>
        <select aria-label="Clock device" value={c.port} disabled={busy} onChange={e=>c.choose(e.target.value)}>
          <option value="">Choose a device…</option>
          {c.devices.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        {c.connection?<button onClick={c.disconnect}><Unlink size={13}/>Disconnect clock</button>:
          <button disabled={!c.port||busy} onClick={()=>void c.connect()}><Cable size={13}/>Connect clock</button>}
      </div>
      {!send&&<div className="dw-remote-section">
        <label>External sync offset <input type="range" min="-200" max="200" value={c.offset} onChange={e=>c.setOffset(+e.target.value)}/>
          <output>{c.offset>0?'+':''}{c.offset} ms</output></label>
        <small>Positive plays earlier</small>
        <button onClick={()=>c.setOffset(0)}>Reset</button>
      </div>}
      <p role="status">{c.issue||(c.connection?c.connection+' · '+c.status:c.pending?'Opening MIDI…':'Clock disconnected')}</p>
      <ClockDisplay clock={c}/>
      <p>Sync follows the main Song or Pattern transport. The Performance grid runs independently. Switching apps disconnects clock devices. Connections last for this session only.</p>
    </>
  }
  function output(){
    return <>
      <p>Choose which controls receive LED or fader positions. Connect a dedicated controller port only. MIDI notes can play sounds on an instrument, and fader feedback may move motors. Disconnecting releases notes on used channels.</p>
      <div className="dw-remote-section">
        <button disabled={!midi||h.pending||!!h.output} onClick={()=>void h.scan()}><Radio size={13}/>Scan outputs</button>
        <select aria-label="Feedback output" disabled={!!h.output||h.pending} value={h.port} onChange={e=>h.showPort(e.target.value)}>
          <option value="">Select a controller…</option>
          {h.devices.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        {h.output?<button onClick={h.disconnect}><Unlink size={13}/>Disconnect</button>:
          <button disabled={!lit.length&&!pads?.feedback||!h.port||!h.active||h.pending} onClick={()=>void h.connect()}><Cable size={13}/>Connect feedback</button>}
      </div>
      {pads&&<label className="dw-remote-project">
        <span>Performance · 8 × 8 pads and scenes</span>
        <span>Ch {pads.channel+1} · Notes {pads.first}–{pads.first+71}</span>
        <input aria-label="Pad feedback" type="checkbox" checked={pads.feedback} onChange={()=>save({...profile,pads:{...pads,feedback:!pads.feedback}})}/>
      </label>}
      <p>{!available.length&&!pads?'Learn transport, lamp or fader assignments first.':h.output?'Sending to '+h.output:
        !h.active?'Enable this layout before connecting.':pads?'Pad velocity · 16 ready, 64 queued, 127 playing. Use an LED controller that accepts note feedback.':'Output disconnects when the window loses focus or assignments change.'}</p>
      {available.map(b=><label key={b.action} className="dw-remote-project">
        <span>{controls.find(a=>a.id===b.action)?.title}</span><span>{overridden(b)?'Project link active':addressText(b)}</span>
        <input type="checkbox" disabled={overridden(b)} checked={!!b.feedback&&!overridden(b)} onChange={()=>save({...profile,links:profile.links.map(x=>x===b?{...b,feedback:!b.feedback}:x)})}/>
      </label>)}
    </>
  }
  return <div className="dw-shade" onPointerDown={e=>{if(e.target===e.currentTarget)close()}}>
    <section className="dw-remote" role="dialog" aria-label="MIDI controller settings">
      <div className="dw-cap"><SlidersVertical size={14}/><b>MIDI controller settings</b><button title="Close" onClick={close}><X size={15}/></button></div>
      <div className="dw-remote-head">
        <button aria-pressed={midi} onClick={()=>void toggle()}><Music2 size={14}/>{midi?'Input on':'Enable input'}</button>
        {name?<form onSubmit={e=>{
          e.preventDefault()
          const title=String(new FormData(e.currentTarget).get('title')??'').trim()
          if(title)save({...profile,name:title})
          rename(false)
        }}><input autoFocus name="title" aria-label="Layout name" maxLength={48} defaultValue={profile.name}/>
          <button title="Save layout name"><Check size={13}/></button></form>:
          <><select aria-label="Controller layout" value={h.slot} onChange={e=>{remember(undefined);h.choose(+e.target.value)}}>
            {h.layouts.map((layout,i)=><option key={i} value={i}>{layout.name}</option>)}
          </select><button onClick={()=>rename(true)}>Rename</button></>}
        <button disabled={!midi} aria-pressed={h.active} onClick={()=>h.enable(!h.active)}>
          <Circle size={8} fill="currentColor"/>{h.active?'Layout on':'Enable layout'}
        </button>
        <button disabled={!previous} title="Undo layout change" onClick={()=>{if(previous)h.save(previous);remember(undefined)}}><RotateCcw size={14}/></button>
      </div>
      <nav>{pages.map(title=><button key={title} aria-pressed={title===page} onClick={()=>{h.listen();show(title)}}>
        {title==='Feedback'&&<Sun size={12}/>}{title}{title==='Project links'?' · '+links.length:''}
      </button>)}</nav>
      <main key={page}>
        {page==='Layouts'?<MidiSurfaceLayouts key={h.slot} profile={profile} guarded={guarded} apply={next=>{h.enable(false);save(next)}}/>:
          page==='Clock'?clock():page==='Project links'?project():page==='Feedback'?output():<>
          {page==='Mixer bank'&&<div className="dw-remote-section">
            {columns.map(k=><button key={k} aria-pressed={row===k} onClick={()=>{h.listen();setRow(k)}}>{bankTitle[k]}</button>)}
            <button disabled={!midi} onClick={()=>learn(actions[0]!,true)} title="Assign eight consecutive MIDI addresses, starting at the one you touch">
              <Link2 size={13}/>{capture?.row?'Cancel':'Learn row ×8'}
            </button>
          </div>}
          {page==='Performance'?grid():<p>{page==='Mixer bank'?'The bank follows the selected insert. Learn row starts at the first address and assigns eight consecutive controls.':
            page==='Selected targets'?'Follow the active channel, selected insert or last control touched with the mouse. Pickup waits until hardware crosses the current value.':
            'Click Learn, then press a pad or move a knob. Reusing a MIDI address replaces its previous assignment in this layout.'}</p>}
          {actions.map(action)}
        </>}
      </main>
      <footer>
        <div className="dw-remote-section">
          <output><Headphones size={12}/>{midi?(monitor?addressText(monitor)+' · '+monitor.value:'Listening for input'):'Input off'}</output>
          <label><input type="checkbox" checked={h.anySource} onChange={()=>h.setAny(!h.anySource)}/>Learn from any port</label>
          <button aria-label="Done" onClick={close}>Done</button>
        </div>
        <small role="status">{issue||(capture?'Waiting for '+capture.action.title+' · touch a MIDI control':h.output?'Feedback active · '+h.output:
          h.clock.connection?'MIDI clock · '+h.clock.connection+' · '+h.clock.status:message||'Layouts are saved locally. Close settings to control the workspace. Feedback requires a new connection each session.')}</small>
      </footer>
    </section>
  </div>
}
