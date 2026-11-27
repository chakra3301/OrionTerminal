import type { FxEvent } from "./fxModel";
export type FxEventRef = { layerId:string;eventId:string };
export type FxEventClip = FxEventRef & { event:FxEvent };
export function eventStart(e:FxEvent) { return e.start+(e.delay??0); }
export function retimeEvents(clips:FxEventClip[],delta:number,mode:"move"|"start"|"end"|"scale",limit:number,scale=1):FxEventClip[] {
 const origin=Math.min(...clips.map(c=>eventStart(c.event))),end=Math.max(...clips.map(c=>eventStart(c.event)+c.event.duration));
 const minimum=Math.min(...clips.map(c=>c.event.start));
 const shift=Math.max(-minimum,Math.min(limit-end,delta));
 return clips.map(c=>{
  const e=c.event,start=eventStart(e),finish=start+e.duration;let patch:Partial<FxEvent>={};
  if(mode==="move")patch={start:Math.max(0,e.start+shift)};
  if(mode==="start"){const next=Math.min(finish-.001,Math.max(e.delay??0,start+delta));patch={start:next-(e.delay??0),duration:finish-next};}
  if(mode==="end")patch={duration:Math.max(.001,Math.min(limit-start,e.duration+delta))};
  if(mode==="scale"){const factor=Math.max(.001,Math.min(scale,(limit-origin)/Math.max(.001,end-origin)));patch={start:origin+(start-origin)*factor-(e.delay??0)*factor,delay:(e.delay??0)*factor,duration:e.duration*factor};}
  return {...c,event:{...e,...patch}};
 });
}
