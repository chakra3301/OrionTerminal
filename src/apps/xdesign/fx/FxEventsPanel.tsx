import { useState } from "react";
import { ulid } from "ulid";
import { Copy, Plus, Trash2 } from "lucide-react";
import { FX_EVENT_EASES, type FxEvent, type FxLayer, type FxParamSpec } from "./fxModel";
import { fxLayerEffect } from "./fxRegistry";
import { useFxStore } from "./fxStore";
import { FxValueInput } from "./FxValueInput";
import { fxRuntime } from "./fxRuntime";

export const FX_EVENT_TRIGGERS = {appear:"Appear",time:"Timeline",hover:"Hover",scroll:"Scroll",mouseX:"Mousemove X",mouseY:"Mousemove Y",click:"Click"} as const;
export function eventProperties(layer: FxLayer): FxParamSpec[] {
  return [{key:"$opacity",label:"Opacity",type:"number",min:0,max:1,step:.01,default:layer.opacity},...fxLayerEffect(layer)!.params.filter(p=>!p.hidden&&["number","color","vector","text","boolean","select"].includes(p.type))];
}
export function FxEventsPanel({layer}:{layer:FxLayer}) {
  const [trigger,setTrigger]=useState<FxEvent["trigger"]>("appear");
  const events=layer.events??[],properties=eventProperties(layer);
  const update=(id:string,patch:Partial<FxEvent>)=>useFxStore.getState().setEvents(layer.id,events.map(e=>e.id===id?{...e,...patch}:e));
  const add=()=>{
    const spec=properties.find(p=>p.key==="x")??properties[0]!,value=layer.params[spec.key]??spec.default;
    useFxStore.getState().setEvents(layer.id,[...events,{id:ulid(),name:FX_EVENT_TRIGGERS[trigger],trigger,start:0,duration:1,ease:"out",channels:[{key:spec.key,from:spec.key==="$opacity"?0:value,to:value}]}]);
  };
  return <section className="xd-fx-events" aria-label="Layer events">
    <p>Events apply in list order after keys and input bindings. Smaller breakpoints inherit larger settings.</p>
    <div className="xd-fx-event-add"><select aria-label="New event trigger" value={trigger} onChange={e=>setTrigger(e.target.value as FxEvent["trigger"])}>{Object.entries(FX_EVENT_TRIGGERS).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select><button type="button" onClick={add}><Plus size={12}/> Add event</button></div>
    {events.map(event=>{
      const normalized=["scroll","mouseX","mouseY"].includes(event.trigger);
      return <details className="xd-fx-event" key={event.id} open><summary>{event.name}<small>{FX_EVENT_TRIGGERS[event.trigger]}</small></summary>
        <div className="xd-fx-inspector-actions"><button type="button" aria-label={`Duplicate ${event.name}`} onClick={()=>useFxStore.getState().setEvents(layer.id,[...events,{...structuredClone(event),id:ulid(),name:`${event.name} copy`}])}><Copy size={12}/></button><button type="button" aria-label={`Delete ${event.name}`} onClick={()=>useFxStore.getState().setEvents(layer.id,events.filter(e=>e.id!==event.id))}><Trash2 size={12}/></button><label><input type="checkbox" aria-label={`${event.name} enabled`} checked={!event.disabled} onChange={e=>update(event.id,{disabled:!e.target.checked})}/> Enabled</label></div>
        <label className="xd-fx-field"><span>Name</span><input aria-label="Event name" value={event.name} onChange={e=>update(event.id,{name:e.target.value})}/></label>
        <label className="xd-fx-field"><span>Trigger</span><select aria-label="Event trigger" value={event.trigger} onChange={e=>update(event.id,{trigger:e.target.value as FxEvent["trigger"]})}>{Object.entries(FX_EVENT_TRIGGERS).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>
        <div className="xd-fx-event-timing">{([['start','Start'],['duration','Duration'],['delay','Delay']] as const).filter(([key])=>event.trigger!=="hover"||key!=="start").map(([key,label])=><label key={key}>{label} {normalized?'%':'s'}<input aria-label={`Event ${label.toLowerCase()}`} type="number" min={key==='duration'?.001:0} max={normalized?100:600} step={normalized?1:.05} value={Number(((event[key]??0)*(normalized?100:1)).toFixed(3))} onChange={e=>update(event.id,{[key]:Number(e.target.value)/(normalized?100:1)})}/></label>)}</div>
        <label className="xd-fx-field"><span>Easing</span><select aria-label="Event easing" value={event.ease??"inOut"} onChange={e=>update(event.id,{ease:e.target.value as FxEvent["ease"]})}>{FX_EVENT_EASES.map(e=><option value={e} key={e}>{e}</option>)}</select></label>
        <svg className="xd-fx-ease-curve" viewBox="0 -15 100 130" role="img" aria-label="Easing curve"><path d={Array.from({length:61},(_,i)=>`${i?'L':'M'}${i/60*100},${100-fxRuntime.ease(event.ease,i/60)*100}`).join(' ')} fill="none" stroke="currentColor" strokeWidth="1.5"/></svg>
        {normalized&&<label className="xd-fx-field"><span>Response s</span><input aria-label="Input response time" type="number" min={0} max={5} step={.05} value={event.smoothing??0} onChange={e=>update(event.id,{smoothing:Number(e.target.value)})}/></label>}
        {event.trigger!=="hover"&&<label className="xd-fx-field"><span>Repeats (−1 forever)</span><input aria-label="Event repeats" type="number" min={-1} max={1000} step={1} value={event.repeat??0} onChange={e=>update(event.id,{repeat:Number(e.target.value)})}/></label>}
        <div className="xd-fx-event-flags">{event.trigger!=="hover"&&<label><input type="checkbox" checked={Boolean(event.alternate)} onChange={e=>update(event.id,{alternate:e.target.checked})}/> Alternate</label>}<label><input type="checkbox" checked={Boolean(event.reverse)} onChange={e=>update(event.id,{reverse:e.target.checked})}/> Reverse</label></div>
        {event.channels.map((channel,index)=>{
          const spec=properties.find(p=>p.key===channel.key);if(!spec)return null;
          const patch=(p:Partial<typeof channel>)=>update(event.id,{channels:event.channels.map((c,i)=>i===index?{...c,...p}:c)});
          return <div className="xd-fx-event-channel" key={index}><div className="xd-fx-event-add"><select aria-label={`Animated property ${index+1}`} value={channel.key} onChange={e=>{const p=properties.find(p=>p.key===e.target.value)!;patch({key:p.key,from:layer.params[p.key]??p.default,to:layer.params[p.key]??p.default});}}>{properties.map(p=><option value={p.key} key={p.key}>{p.label}</option>)}</select><button type="button" aria-label={`Remove animated property ${index+1}`} disabled={event.channels.length<2} onClick={()=>update(event.id,{channels:event.channels.filter((_,i)=>i!==index)})}>×</button></div><label className="xd-fx-field"><span>From</span><FxValueInput spec={channel.mode==="add"&&(spec.type==="number"||spec.type==="vector")?{...spec,min:-1e6,max:1e6}:spec} value={channel.from} label={`${spec.label} from`} onChange={from=>patch({from})}/></label><label className="xd-fx-field"><span>To</span><FxValueInput spec={channel.mode==="add"&&(spec.type==="number"||spec.type==="vector")?{...spec,min:-1e6,max:1e6}:spec} value={channel.to} label={`${spec.label} to`} onChange={to=>patch({to})}/></label>{(spec.type==="number"||spec.type==="vector")&&<label className="xd-fx-field"><span>Combine</span><select aria-label={`${spec.label} combination`} value={channel.mode??"replace"} onChange={e=>patch({mode:e.target.value as "replace"|"add"})}><option value="replace">Replace</option><option value="add">Add offset</option></select></label>}</div>;
        })}
        <button type="button" onClick={()=>{const spec=properties.find(p=>!event.channels.some(c=>c.key===p.key));if(spec)update(event.id,{channels:[...event.channels,{key:spec.key,from:layer.params[spec.key]??spec.default,to:layer.params[spec.key]??spec.default}]});}} disabled={event.channels.length>=properties.length}>Add property</button>
      </details>;
    })}
    {!events.length&&<p>Add an event, choose its properties and set both endpoints. Hover reverses from its current value.</p>}
  </section>;
}
