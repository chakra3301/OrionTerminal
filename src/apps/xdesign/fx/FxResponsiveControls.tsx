import { useEffect, useState } from "react";
import { Monitor, X } from "lucide-react";
import { ulid } from "ulid";
import { useFxStore } from "./fxStore";
import { fxRuntime } from "./fxRuntime";
import { renderFxSnapshot } from "./fxExport";
import "./fxResponsive.css";

export function FxResponsiveControls() {
  const scene=useFxStore(s=>s.scene),editId=useFxStore(s=>s.editBreakpointId),previewWidth=useFxStore(s=>s.previewWidth);
  const [compare,setCompare]=useState(false);
  return <>
    <div className="xd-fx-responsive-controls">
      <Monitor size={13}/>
      <select aria-label="Responsive editing size" title="Edit base values or breakpoint overrides" value={editId??""} onChange={e=>useFxStore.getState().setEditBreakpoint(e.target.value||null)}>
        <option value="">Desktop · base</option>{scene.breakpoints?.map(b=><option key={b.id} value={b.id}>{b.name} ≤ {b.maxWidth}px</option>)}
      </select>
      <input aria-label="Preview viewport width" title="Preview width; changing this does not change which overrides you edit" type="number" min={1} max={16384} placeholder={String(scene.width)} value={previewWidth??""} onChange={e=>useFxStore.getState().setPreviewWidth(e.target.value?Number(e.target.value):null)}/><span>px</span>
      <select aria-label="Add responsive breakpoint" value="" disabled={(scene.breakpoints?.length??0)>=12} onChange={e=>{
        const width=Number(e.target.value);if(!width)return;
        const existing=scene.breakpoints?.find(b=>b.maxWidth===width);
        if(existing){useFxStore.getState().setEditBreakpoint(existing.id);return;}
        const id=ulid();useFxStore.getState().setBreakpoints([...(scene.breakpoints??[]),{id,name:width===768?"Tablet":"Mobile",maxWidth:width,layers:{}}]);useFxStore.getState().setEditBreakpoint(id);
      }}><option value="">+ Breakpoint</option><option value="768">Tablet · 768px</option><option value="390">Mobile · 390px</option></select>
      <button type="button" onClick={()=>setCompare(true)}>Compare sizes</button>
      {editId&&<span className="xd-fx-responsive-override">Editing overrides</span>}
    </div>
    {compare&&<ResponsiveReview close={()=>setCompare(false)}/>}
  </>;
}

function ResponsiveReview({close}:{close:()=>void}) {
  const scene=useFxStore(s=>s.scene),variation=useFxStore(s=>s.activeVariationId);
  const [pictures,setPictures]=useState<{name:string;width:number;url:string|null;error?:string}[]>([]);
  useEffect(()=>{
    let cancelled=false;const urls:string[]=[];
    setPictures([]);
    const widths=[{name:"Desktop",width:Math.max(scene.width,...(scene.breakpoints??[]).map(b=>b.maxWidth+1))},...((scene.breakpoints?.length?scene.breakpoints:[{name:"Tablet",maxWidth:768},{name:"Mobile",maxWidth:390}]).map(b=>({name:b.name,width:b.maxWidth})))];
    void (async()=>{
      for(const size of widths) {
        if(cancelled)return;
        try {
          const resolved=fxRuntime.resolve(scene,size.width,variation??undefined),scale=Math.min(1,640/size.width);
          const blob=await renderFxSnapshot(resolved,1.5,Math.round(size.width*scale),Math.max(1,Math.round(scene.height*scale)),{resolved:true,warmupFrames:8});
          if(cancelled)return;
          const url=blob?URL.createObjectURL(blob):null;if(url)urls.push(url);
          setPictures(p=>[...p,{...size,url,error:blob?undefined:"WebGL preview unavailable"}]);
        } catch(e) {if(!cancelled)setPictures(p=>[...p,{...size,url:null,error:String(e)}]);}
      }
    })();
    return()=>{cancelled=true;for(const url of urls)URL.revokeObjectURL(url);};
  },[scene,variation]);
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==="Escape"){e.stopImmediatePropagation();close();}};window.addEventListener("keydown",key,true);return()=>window.removeEventListener("keydown",key,true);},[close]);
  return <div className="xd-fx-responsive-overlay" onPointerDown={e=>{if(e.target===e.currentTarget)close();}}><section className="xd-fx-responsive-review" role="dialog" aria-modal="true" aria-label="Responsive visual review">
    <header><div><strong>Responsive preview</strong><p>Same scene at 1.5s · actual breakpoint values · current variation</p></div><button aria-label="Close responsive preview" onClick={close} autoFocus><X size={16}/></button></header>
    <div className="xd-fx-responsive-pictures">{pictures.map(p=><figure key={p.width}><figcaption>{p.name}<span>{p.width}px</span></figcaption>{p.url?<img src={p.url} alt={`${p.name} effect preview at ${p.width}px`}/>:<p>{p.error}</p>}</figure>)}{pictures.length===0&&<p role="status">Rendering responsive previews…</p>}</div>
    <footer>Previews show how the effect fits each width. Add breakpoints to customize individual sizes; use playback in the editor to review motion.</footer>
  </section></div>;
}
