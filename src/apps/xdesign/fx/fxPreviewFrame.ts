import type {FxScene,FxParamValue} from "./fxModel";
/** Geometry is published separately from document history. React only receives
 * selected-overlay updates; artwork and pointer physics stay in the render loop. */
let current:{authored:FxScene;scene:FxScene;time:number}|null=null;
const listeners=new Set<()=>void>();let lastNotice=0;
export const fxPreviewFrame={
 get:(authored:FxScene)=>current?.authored===authored?current.scene:null,
 time:()=>current?.time??0,
 subscribe:(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};},
 publish:(authored:FxScene,scene:FxScene,overrides:Map<string,Record<string,FxParamValue>>,time:number)=>{
  current={authored,time,scene:{...scene,layers:scene.layers.map(l=>{const p=overrides.get(l.id);return p?{...l,params:{...l.params,...p},opacity:typeof p.$opacity==="number"?Math.max(0,Math.min(1,p.$opacity)):l.opacity}:l;})}};
  const now=performance.now();if(now-lastNotice>33){lastNotice=now;listeners.forEach(l=>l());}
 },
 clear:()=>{current=null;listeners.forEach(l=>l());},
};
