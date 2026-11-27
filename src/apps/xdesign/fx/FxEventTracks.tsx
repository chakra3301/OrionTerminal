import { useEffect, useRef, useState } from "react";
import { Copy, ClipboardPaste, Trash2 } from "lucide-react";
import { ulid } from "ulid";
import { useFxStore } from "./fxStore";
import { fxRuntime } from "./fxRuntime";
import { FX_EVENT_EASES, type FxEvent } from "./fxModel";
import { FX_EVENT_TRIGGERS } from "./FxEventsPanel";
import { eventStart, retimeEvents, type FxEventClip, type FxEventRef } from "./fxEventClips";
type Drag={clips:FxEventClip[];x:number;width:number;mode:"move"|"start"|"end";limit:number};
const same=(a:FxEventRef,b:FxEventRef)=>a.layerId===b.layerId&&a.eventId===b.eventId;
export function FxEventTimeline({time,seek}:{time:number;seek:(time:number)=>void}) {
 const raw=useFxStore(s=>s.scene),breakpoint=useFxStore(s=>s.editBreakpointId),variation=useFxStore(s=>s.activeVariationId),width=useFxStore(s=>s.previewWidth);
 const scene=fxRuntime.resolve(raw,width??raw.width,variation??undefined);
 const [domain,setDomain]=useState("time"),[selection,setSelection]=useState<FxEventRef[]>([]),[clipboard,setClipboard]=useState<FxEventClip[]>([]),[scale,setScale]=useState(1);
 const drag=useRef<Drag|null>(null);
 useEffect(()=>()=>useFxStore.getState().endGesture(),[]);
 useEffect(()=>setSelection([]),[breakpoint,variation]);
 const normalized=domain==="scroll"||domain==="mouse",limit=normalized?1:scene.duration;
 const clips=scene.layers.flatMap(l=>(l.events??[]).filter(e=>domain==="time"?["time","appear","click"].includes(e.trigger):domain==="mouse"?["mouseX","mouseY"].includes(e.trigger):e.trigger===domain).map(event=>({layerId:l.id,eventId:event.id,event})));
 const selected=clips.filter(c=>selection.some(s=>same(c,s)));
 const write=(updated:FxEventClip[])=>{
  const state=useFxStore.getState(),resolved=fxRuntime.resolve(state.scene,state.previewWidth??state.scene.width,state.activeVariationId??undefined);
  for(const layer of resolved.layers){const changes=updated.filter(c=>c.layerId===layer.id);if(changes.length)state.setEvents(layer.id,(layer.events??[]).map(e=>changes.find(c=>c.eventId===e.id)?.event??e));}
 };
 const patch=(value:Partial<FxEvent>)=>{useFxStore.getState().beginGesture();write(selected.map(c=>({...c,event:{...c.event,...value}})));useFxStore.getState().endGesture();};
 const remove=()=>{useFxStore.getState().beginGesture();for(const l of scene.layers)if(selected.some(c=>c.layerId===l.id))useFxStore.getState().setEvents(l.id,(l.events??[]).filter(e=>!selected.some(c=>c.layerId===l.id&&c.eventId===e.id)));useFxStore.getState().endGesture();setSelection([]);};
 const copy=()=>setClipboard(structuredClone(selected));
 const paste=()=>{
  if(!clipboard.length)return;const targets=new Set(scene.layers.map(l=>l.id)),origin=Math.min(...clipboard.map(c=>c.event.start)),start=normalized?0:time;
  useFxStore.getState().beginGesture();const next:FxEventRef[]=[];
  for(const l of scene.layers){const additions=clipboard.filter(c=>c.layerId===l.id&&targets.has(c.layerId)).map(c=>{const id=ulid();next.push({layerId:l.id,eventId:id});return {...c.event,id,name:`${c.event.name} copy`,start:Math.min(limit-.001,Math.max(0,c.event.start-origin+start))};});if(additions.length)useFxStore.getState().setEvents(l.id,[...l.events??[],...additions]);}
  useFxStore.getState().endGesture();setSelection(next);
 };
 return <div className="xd-fx-event-timeline" tabIndex={0} aria-label="Event clips" onKeyDown={e=>{
  if((e.target as HTMLElement).matches("input,select,textarea"))return;
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="c"){e.preventDefault();e.stopPropagation();copy();}
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="v"){e.preventDefault();e.stopPropagation();paste();}
  if(e.key==="Delete"||e.key==="Backspace"){e.preventDefault();e.stopPropagation();remove();}
 }}>
  <div className="xd-fx-track-group-head xd-fx-event-timeline-tools">
   <h3>Events</h3>
   <select aria-label="Event ruler" value={domain} onChange={e=>{setDomain(e.target.value);setSelection([]);}}><option value="time">Time (s)</option><option value="scroll">Scroll (%)</option><option value="mouse">Pointer (%)</option><option value="hover">Hover (s)</option></select>
   <div className="xd-fx-event-actions" role="group" aria-label="Event clip actions">
    <button type="button" disabled={!selected.length} onClick={copy} aria-label="Copy selected events" title="Copy selected events"><Copy size={12}/></button>
    <button type="button" disabled={!clipboard.length} onClick={paste} aria-label="Paste events" title="Paste events"><ClipboardPaste size={12}/></button>
    <button type="button" disabled={!selected.length} onClick={remove} aria-label="Delete selected events" title="Delete selected events"><Trash2 size={12}/></button>
   </div>
   {clips.length > 0 && <span className="xd-fx-track-count">{selected.length ? `${selected.length} selected` : `${clips.length} ${clips.length === 1 ? "clip" : "clips"}`}</span>}
  </div>
  <div className="xd-fx-tracks xd-fx-event-tracks">
  {clips.length > 0 && <div className="xd-fx-track xd-fx-ruler"><span>Layer / event</span><div>{Array.from({length:9},(_,i)=><span key={i} style={{left:`${i*12.5}%`}}>{normalized?`${Math.round(i*12.5)}%`:(limit*i/8).toFixed(1)}</span>)}</div></div>}
  {!clips.length&&<p className="xd-fx-track-hint">Add {domain === "mouse" ? "pointer" : domain} events in the inspector.</p>}
  {clips.map(c=>{
   const layer=scene.layers.find(l=>l.id===c.layerId)!,e=c.event,isSelected=selection.some(s=>same(c,s));
   const start=(mode:Drag["mode"],event:React.PointerEvent<HTMLButtonElement>)=>{
    event.preventDefault();const picked=event.shiftKey?(isSelected?selection.filter(s=>!same(s,c)):[...selection,c]):isSelected?selection:[c];setSelection(picked);
    if(!picked.some(s=>same(s,c)))return;
    drag.current={clips:structuredClone(clips.filter(c=>picked.some(s=>same(c,s)))),x:event.clientX,width:event.currentTarget.closest(".xd-fx-track-lane")!.getBoundingClientRect().width,mode,limit};
    event.currentTarget.setPointerCapture(event.pointerId);useFxStore.getState().beginGesture();
   };
   const move=(event:React.PointerEvent<HTMLButtonElement>)=>{const d=drag.current;if(!d||!event.currentTarget.hasPointerCapture(event.pointerId))return;let delta=(event.clientX-d.x)/d.width*d.limit;if(event.shiftKey)delta=Math.round(delta/(normalized?.01:.1))*(normalized?.01:.1);write(retimeEvents(d.clips,delta,d.mode,d.limit));};
   const finish=()=>{drag.current=null;useFxStore.getState().endGesture();};
   const handlers=(mode:Drag["mode"])=>({onPointerDown:(e:React.PointerEvent<HTMLButtonElement>)=>start(mode,e),onPointerMove:move,onPointerUp:finish,onLostPointerCapture:finish});
   return <div className="xd-fx-track" key={`${c.layerId}:${c.eventId}`}><button type="button" className="xd-fx-track-label" title={`${layer.name} · ${e.name} · ${FX_EVENT_TRIGGERS[e.trigger]}`} onClick={()=>useFxStore.getState().selectLayer(layer.id)}><span>{layer.name}</span><small>{e.name} · {FX_EVENT_TRIGGERS[e.trigger]}</small></button><div className="xd-fx-track-lane" onPointerDown={ev=>{if(ev.target===ev.currentTarget&&!normalized){const r=ev.currentTarget.getBoundingClientRect();seek((ev.clientX-r.left)/r.width*limit);}}}>
    {!normalized&&<i className="xd-fx-playhead" style={{left:`${time/limit*100}%`}}/>}
    {(e.delay??0)>0&&<i className="xd-fx-event-delay" style={{left:`${e.start/limit*100}%`,width:`${(e.delay??0)/limit*100}%`}}/>}
    <div className={`xd-fx-event-bar${isSelected?' selected':''}${e.disabled?' disabled':''}`} style={{left:`${Math.min(1,eventStart(e)/limit)*100}%`,width:`${Math.max(0,Math.min(limit-eventStart(e),e.duration))/limit*100}%`}}>
     <button type="button" aria-label={`Trim start of ${e.name}`} className="xd-fx-event-trim" {...handlers("start")}/><button type="button" className="xd-fx-event-move" aria-pressed={isSelected} aria-label={`Move ${layer.name} ${e.name}`} {...handlers("move")} onKeyDown={ev=>{if(ev.key==="ArrowLeft"||ev.key==="ArrowRight"){ev.preventDefault();write(retimeEvents([c],(ev.key==="ArrowLeft"?-1:1)*(normalized?.01:.1),"move",limit));}}}>{e.channels.map(c=>c.key.replace('$','')).join(' · ')}{e.repeat?` ↻${e.repeat===-1?'∞':e.repeat}`:''}</button><button type="button" aria-label={`Trim end of ${e.name}`} className="xd-fx-event-trim" {...handlers("end")}/>
    </div>
   </div></div>;
  })}
  </div>
  {!!selected.length&&<div className="xd-fx-key-editor"><span>{selected.length} event{selected.length===1?'':'s'}</span><select aria-label="Selected event easing" value={selected[0]!.event.ease??"linear"} onChange={e=>patch({ease:e.target.value as FxEvent['ease']})}>{FX_EVENT_EASES.map(e=><option key={e}>{e}</option>)}</select><label>Scale <input aria-label="Selected event time scale" type="number" min={.01} max={100} step={.1} value={scale} onChange={e=>setScale(Number(e.target.value))}/></label><button type="button" onClick={()=>{useFxStore.getState().beginGesture();write(retimeEvents(selected,0,"scale",limit,scale));useFxStore.getState().endGesture();}}>Apply</button><label><input type="checkbox" checked={Boolean(selected[0]!.event.reverse)} onChange={e=>patch({reverse:e.target.checked})}/>Reverse</label></div>}
 </div>;
}
