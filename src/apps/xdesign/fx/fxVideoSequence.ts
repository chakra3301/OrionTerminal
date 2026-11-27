import type {FxLayer} from './fxModel';
import type {createFxRuntime} from './fxRuntime';

/** Serialized into the HTML player as well as used by the editor. History is
 * observed decoded frames, bounded independently of video length. */
export function createFxVideoSequence(pointer:ReturnType<typeof createFxRuntime>['pointer'] extends ()=>infer T?T:never){
 type Frame={canvas:HTMLCanvasElement;time:number;bytes:number};
 type Entry={frames:Frame[];canvas:HTMLCanvasElement;file:unknown;last:number;touch:number};
 const entries=new Map<string,Entry>();let bytes=0,serial=0;
 const maxBytes=48*1024*1024;
 const n=(p:FxLayer['params'],k:string,d:number)=>typeof p[k]==='number'&&Number.isFinite(p[k])?p[k] as number:d;
 function removeFrame(e:Entry){const f=e.frames.shift();if(f){bytes-=f.bytes;f.canvas.width=f.canvas.height=1;}}
 function drop(id:string){const e=entries.get(id);if(e){while(e.frames.length)removeFrame(e);e.canvas.width=e.canvas.height=1;entries.delete(id);}pointer.prune([...entries.keys()]);}
 function positionFor(layer: FxLayer, mouse: number[], dt: number) {
  return pointer.tick(layer.id, mouse, dt, n(layer.params, 'momentum', 0), n(layer.params, 'spring', 0));
 }
 function placement(layer: FxLayer, position: number[]) {
  const p = layer.params;
  const track=n(p,'trackMouse',0),axes=n(p,'mouseAxes',0);
  return track?{...layer,params:{...p,x:n(p,'x',.5)+(axes>1.5?0:position[0]!-.5)*track,y:n(p,'y',.5)+(axes>.5&&axes<1.5?0:position[1]!-.5)*track}}:layer;
 }
 function render(layer:FxLayer,source:CanvasImageSource,width:number,height:number,time:number,mouse:number[]=[.5,.5],dt=0,decoded=true){
  const p = layer.params, position = positionFor(layer, mouse, dt), placed = placement(layer, position);
  if(layer.effectId!=='videoSequence'||n(p,'mode',0)<2){if(entries.has(layer.id))drop(layer.id);return{source,width,height,layer:placed};}
  const mode=n(p,'mode',0),window=Math.max(.05,Math.min(4,n(p,'historyTime',1))),ratio=Math.min(1,Math.min(1024,n(p,'quality',1024))/Math.max(width,height));
  const w=Math.max(1,Math.round(width*ratio)),h=Math.max(1,Math.round(height*ratio));
  let e=entries.get(layer.id);
  if(e&&(e.file!==p.file||e.canvas.width!==w||e.canvas.height!==h||time<e.last-.001)){drop(layer.id);e=undefined;}
  if(!e){e={frames:[],canvas:document.createElement('canvas'),file:p.file,last:time,touch:++serial};e.canvas.width=w;e.canvas.height=h;entries.set(layer.id,e);}
  e.last=time;e.touch=++serial;
  const fps=Math.min(30,Math.max(1,n(p,'frameRate',24))),last=e.frames[e.frames.length-1];
  if(decoded&&(!last||time-last.time>=1/fps-1e-6)){
   const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;canvas.getContext('2d')!.drawImage(source,0,0,w,h);
   const f={canvas,time,bytes:w*h*4};e.frames.push(f);bytes+=f.bytes;
   while(e.frames.length>32||e.frames.length>2&&((e.frames.length*w*h*4)>24*1024*1024||e.frames[1]!.time<time-window))removeFrame(e);
   while(bytes>maxBytes){const oldest=[...entries.values()].filter(v=>v.frames.length>0).sort((a,b)=>a.touch-b.touch)[0];if(!oldest)break;removeFrame(oldest);}
  }
  const frames=e.frames,ctx=e.canvas.getContext('2d')!;ctx.clearRect(0,0,w,h);
  if(!frames.length){ctx.drawImage(source,0,0,w,h);return{source:e.canvas,width:w,height:h,layer:placed};}
  const cols=mode===3||mode===4?64:24,rows=mode===3||mode===4?1:14;
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
   const u=(x+.5)/cols,v=(y+.5)/rows;
   let age=mode===2?Math.min(1,Math.hypot(u-position[0]!,v-(1-position[1]!))*1.5):mode===3?u:mode===4?(Math.floor(u*12)%4)/3:((Math.sin(x*127.1+y*311.7)*43758.5453)%1+1)%1;
   age*=window;const target=time-age;let frame=frames[0]!;
   for(const f of frames){if(Math.abs(f.time-target)<Math.abs(frame.time-target))frame=f;}
   const x0=Math.floor(x*w/cols),y0=Math.floor(y*h/rows),x1=Math.floor((x+1)*w/cols),y1=Math.floor((y+1)*h/rows);
   ctx.drawImage(frame.canvas,x0,y0,x1-x0,y1-y0,x0,y0,x1-x0,y1-y0);
  }
  return{source:e.canvas,width:w,height:h,layer:placed};
 }
 function dispose(){for(const id of [...entries.keys()])drop(id);pointer.reset();}
 return{render,place:(layer:FxLayer,mouse:number[],dt:number)=>placement(layer,positionFor(layer,mouse,dt)),drop,dispose,stats:()=>({bytes,entries:entries.size,frames:[...entries.values()].reduce((sum,e)=>sum+e.frames.length,0)})};
}
