import type {FxLayer} from './fxModel';
/** Shared media clock for live preview, snapshots and the portable player. */
export function createFxMediaClock(){
 const n=(p:FxLayer['params'],key:string,d:number)=>typeof p[key]==='number'&&Number.isFinite(p[key])?p[key] as number:d;
 function sample(layer:Pick<FxLayer,'effectId'|'params'>,time:number,duration:number){
  const p=layer.params,total=Number.isFinite(duration)&&duration>0?duration:.001;
  const start=Math.min(Math.max(0,total-.001),Math.max(0,n(p,'trimStart',0))),end=Math.max(start+.001,Math.min(total,n(p,'trimEnd',total)||total)),span=end-start;
  const sequence=layer.effectId==='videoSequence';
  const modern=sequence&&n(p,'renderVersion',1)>=2;
  const mode=n(p,'mode',0);
  const fps=Math.max(modern?2:1,Math.min(modern?24:60,n(p,'frameRate',modern?15:24)));
  const rate=Math.max(modern?.07:.05,Math.min(modern?2:4,n(p,'playbackRate',modern?100:1)/(modern?100:1)));
  const loop=p.loop===undefined||!!p.loop;
  const authoredDuration=sequence?n(p,'duration',0):0;
  const period=authoredDuration>0?Math.max(.01,authoredDuration):span;
  const delay=n(p,'delay',0);
  if(modern){
   const frames=Math.max(1,Math.ceil(period*fps-1e-7));
   const progress=Math.max(0,Math.min(1,n(p,'progress',0)/100));
   const manual=mode===1||mode===2;
   const elapsed=progress+Math.max(0,time-delay)*rate/period;
   const phase=manual||time<=delay?progress:mode===5||loop?elapsed%1:Math.min(1,elapsed);
   const frame=Math.min(frames-1,Math.floor(phase*frames+1e-7));
   return {time:Math.min(end-.001,start+frame/frames*span),rate,play:false,frame,frames,fps,start,end,phase};
  }
  const elapsed=Math.max(0,time-delay)*rate*span/period;
  let offset=sequence&&mode===1?Math.max(0,Math.min(1,n(p,'progress',0)))*span:loop?elapsed%span:Math.min(span-.001,elapsed);
  if(sequence)offset=Math.floor(offset*fps+1e-7)/fps;
  return {time:Math.min(end-.001,start+offset),rate,play:!sequence&&time>=delay&&(loop||elapsed<span),frame:Math.round(offset*fps),frames:Math.max(1,Math.ceil(span*fps)),fps,start,end,phase:offset/span};
 }
 return {sample};
}
export const fxMediaClock=createFxMediaClock();
export const isFxVideoLayer=(layer:Pick<FxLayer,'effectId'>)=>layer.effectId==='srcVideo'||layer.effectId==='videoSequence';
