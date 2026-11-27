import { useInfinityFxInWebsite } from "./web";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { Infinity as InfinityIcon, Frame, Globe, Image as ImageIcon, Layers, Maximize2, Minus, Plus, ArrowUpRight, Undo2, Redo2, Trash2 } from "lucide-react";
import { useXDesign } from "../store";
import { useXDProjects } from "../projectsStore";
import { useHtmlArtifact } from "../htmlArtifactStore";
import { HTML_PREVIEW_SANDBOX, prepareHtmlPreview } from "../htmlPreviewBridge";
import { useRailIntent } from "../railIntentStore";
import { XDesignClaudeRail } from "../XDesignClaudeRail";
import { XDesignCanvasPreview } from "../Canvas";
import { capturePencilPreview, usePencilWorkspace } from "../pencil/runtime";
import { toast } from "@/store/toastStore";
import { buildEmbedHtml, renderFxSnapshot } from "../fx/fxExport";
import { prepareFxEmbed } from "../fx/fxPortable";
import type { InfinityBoard } from "./model";
import { zoomInfinity } from "./model";
import { addInfinityFx, bringFxToInfinity, checkpointInfinity, focusInfinity, infinityHistory, patchInfinityBoard, removeInfinityBoard, useInfinity } from "./runtime";
import "./infinity.css";

const icons = {design:Frame,web:Globe,image:ImageIcon,fx:Layers,artifact:Globe};
const attempt = (task:Promise<unknown>) => void task.catch(e=>toast.error("Infinity",{body:String(e)}));
const attemptSync = (task:()=>unknown) => {try{task();}catch(e){toast.error("Infinity",{body:String(e)});}};

export function WebPreview({html,w,h}:{html:string;w:number;h:number}) {
  const prepared=useMemo(()=>prepareHtmlPreview(html),[html]);
  useEffect(()=>()=>prepared.release(),[prepared]);
  return <iframe title="Website canvas preview" sandbox={HTML_PREVIEW_SANDBOX} srcDoc={prepared.srcDoc} style={{width:w,height:h}} tabIndex={-1}/>;
}

// Share one offscreen renderer job at a time across canvas tiles.
let snapshotQueue:Promise<unknown>=Promise.resolve();
export function FxPreview({board,live}:{board:InfinityBoard;live:boolean}) {
  const scene=board.fx!.scene;
  const [picture,setPicture]=useState<string|null>(null);
  const [html,setHtml]=useState<string|null>(null);
  const [error,setError]=useState<string|null>(null);
  useEffect(()=>{
    let cancelled=false,url:string|null=null;
    setError(null);
    const scale=Math.min(1,720/Math.max(scene.width,scene.height));
    const timer=window.setTimeout(()=>{
      snapshotQueue=snapshotQueue.catch(()=>{}).then(async()=>{
        if(cancelled)return;
        const blob=await renderFxSnapshot(scene,1,Math.max(1,Math.round(scene.width*scale)),Math.max(1,Math.round(scene.height*scale)));
        if(!cancelled&&blob){url=URL.createObjectURL(blob);setPicture(url);}
      }).catch(e=>{if(!cancelled)setError(String(e));});
    },150);
    return()=>{cancelled=true;window.clearTimeout(timer);if(url)URL.revokeObjectURL(url);};
  },[scene]);
  useEffect(()=>{
    let cancelled=false;
    setHtml(null);
    if(live)void prepareFxEmbed(scene).then(({sources,resources})=>{
      if(!cancelled)setHtml(buildEmbedHtml(scene,sources,board.name,resources));
    }).catch(e=>{if(!cancelled)setError(String(e));});
    return()=>{cancelled=true;};
  },[scene,live,board.name]);
  if(html)return <WebPreview html={html} w={board.w} h={board.h}/>;
  return picture?<img src={picture} alt={board.name}/>:<div className="xd-infinity-empty"><Layers size={28}/><strong>{error?"Preview unavailable":scene.layers.length?"Rendering scene…":"Your FX scene"}</strong><span>{error||"Open FX to add effects, layers and responsive layouts."}</span></div>;
}

export function InfinityCanvas({newImage,openImage}:{newImage:()=>void;openImage:()=>void}) {
  const root=useRef<HTMLDivElement>(null);
  const doc=useXDesign(s=>s.infinity)!;
  const photos=useXDesign(s=>s.photoDocuments);
  const hasShapes=useXDesign(s=>s.shapes.some(shape=>!shape.hidden));
  const pencilDocument=useXDesign(s=>s.pencilDocument);
  const pencilReady=usePencilWorkspace(s=>!!s.editor);
  const preview=useInfinity(s=>s.designPreview);
  const selected=useInfinity(s=>s.selectedId);
  const canUndo=useInfinity(s=>s.past.length>0),canRedo=useInfinity(s=>s.future.length>0);
  const html=useHtmlArtifact(s=>s.html);
  const registry=useXDProjects(s=>s.registry);
  const [hand,setHand]=useState(false);
  const [space,setSpace]=useState(false);
  const [interactive,setInteractive]=useState(false);
  const [importing,setImporting]=useState(false);
  const [packaging,setPackaging]=useState(false);
  const [canvasSize,setCanvasSize]=useState({w:0,h:0});
  const drag=useRef<{type:"pan"|"move"|"size";id?:string;px:number;py:number;x:number;y:number;w:number;h:number;changed?:boolean}|null>(null);
  const vp=doc.viewport;
  useEffect(()=>{
    if(!pencilDocument||!pencilReady)return;
    let cancelled=false;
    const projectId=useXDProjects.getState().activeId;
    const timer=window.setTimeout(()=>{
      void capturePencilPreview(1200).then(bytes=>{
        if(cancelled||!bytes||useXDProjects.getState().activeId!==projectId||useXDesign.getState().pencilDocument?.graph!==pencilDocument.graph)return;
        let designPreview:string|undefined;
        if(bytes!=="empty"){
          let binary="";for(const byte of bytes)binary+=String.fromCharCode(byte);
          designPreview=`data:image/png;base64,${btoa(binary)}`;
          if(designPreview.length>8_000_000)return;
        }
        useInfinity.setState({designPreview:designPreview??null});
        useXDesign.setState(s=>s.infinity&&s.infinity.designPreview!==designPreview?{infinity:{...s.infinity,designPreview}}:{});
      }).catch(()=>{/* Keep the last successful preview while resources load. */});
    },500);
    return()=>{cancelled=true;window.clearTimeout(timer);};
  },[pencilDocument,pencilReady]);
  useEffect(()=>{
    const el=root.current;if(!el)return;
    const observer=new ResizeObserver(([entry])=>{if(entry)setCanvasSize({w:entry.contentRect.width,h:entry.contentRect.height});});
    observer.observe(el);return()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    const missing=Object.values(photos).filter(p=>!doc.boards.some(b=>b.photoId===p.id));
    if(!missing.length)return;
    useXDesign.setState({infinity:{...doc,boards:[...doc.boards,...missing.slice(0,256-doc.boards.length).map((p,i)=>({id:`image:${p.id}`,kind:"image" as const,name:p.name,photoId:p.id,x:((doc.boards.length+i)%2)*800,y:Math.floor((doc.boards.length+i)/2)*580,w:720,h:480}))]}});
  },[photos,doc]);
  useEffect(()=>{
    const el=root.current;if(!el)return;
    const wheel=(e:WheelEvent)=>{
      if(interactive)return;
      e.preventDefault();
      const current=useXDesign.getState().infinity!;
      const rect=el.getBoundingClientRect();
      const viewport=e.ctrlKey||e.metaKey?zoomInfinity(current.viewport,Math.exp(-e.deltaY*.008),{x:e.clientX-rect.left,y:e.clientY-rect.top}):{...current.viewport,x:current.viewport.x-e.deltaX,y:current.viewport.y-e.deltaY};
      useXDesign.setState({infinity:{...current,viewport}});
    };
    el.addEventListener("wheel",wheel,{passive:false});return()=>el.removeEventListener("wheel",wheel);
  },[interactive]);
  const setViewport=(viewport:typeof vp)=>useXDesign.setState(s=>({infinity:{...s.infinity!,viewport}}));
  const zoom=(factor:number)=>{const r=root.current!.getBoundingClientRect();setViewport(zoomInfinity(vp,factor,{x:r.width/2,y:r.height/2}));};
  const fit=()=>{
    if(!doc.boards.length)return;
    const r=root.current!.getBoundingClientRect(),left=Math.min(...doc.boards.map(b=>b.x)),top=Math.min(...doc.boards.map(b=>b.y))-44;
    const width=Math.max(...doc.boards.map(b=>b.x+b.w))-left,height=Math.max(...doc.boards.map(b=>b.y+b.h))-top;
    const zoom=Math.max(.05,Math.min(1,(r.width-96)/width,(r.height-120)/height));
    setViewport({zoom,x:(r.width-width*zoom)/2-left*zoom,y:(r.height-height*zoom)/2-top*zoom});
  };
  const begin=(e:PointerEvent<HTMLDivElement>,b?:InfinityBoard,size=false)=>{
    if(e.button!==0&&e.button!==1)return;
    e.preventDefault();e.stopPropagation();root.current?.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pan=!b||hand||space||e.button===1;
    drag.current={type:pan?"pan":size?"size":"move",id:b?.id,px:e.clientX,py:e.clientY,x:pan?vp.x:b!.x,y:pan?vp.y:b!.y,w:b?.w??0,h:b?.h??0};
    if(b)useInfinity.setState({selectedId:b.id});else useInfinity.setState({selectedId:null});
  };
  const move=(e:PointerEvent)=>{
    const d=drag.current;if(!d)return;
    const dx=e.clientX-d.px,dy=e.clientY-d.py;
    if(d.type!=="pan"&&!d.changed){if(Math.hypot(dx,dy)<3)return;checkpointInfinity();d.changed=true;}
    if(d.type==="pan")setViewport({...vp,x:d.x+dx,y:d.y+dy});
    else if(d.type==="move")patchInfinityBoard(d.id!,{x:d.x+dx/vp.zoom,y:d.y+dy/vp.zoom});
    else patchInfinityBoard(d.id!,{w:Math.max(240,d.w+dx/vp.zoom),h:Math.max(160,d.h+dy/vp.zoom)});
  };
  const focus=(b:InfinityBoard)=>attempt((async()=>{
    await focusInfinity(b.id);
    if(b.kind==="web"&&!html)useRailIntent.getState().request("webpage");
    if(b.kind==="image") {
      const state=useXDesign.getState();
      const node=Object.entries(state.pencilDocument?.photoLinks??{}).find(([,id])=>id===b.photoId)?.[0];
      const shape=state.pages.flatMap(p=>p.id===state.activePageId?state.shapes:p.shapes).find(s=>s.kind==="image"&&s.photoDocumentId===b.photoId);
      if(node)await (await import("../pencil/runtime")).editPencilImage(node);
      else if(shape)await (await import("../photo/runtime")).editImage(shape.id);
      else throw new Error("This image no longer has a placement. Restore it in Design first.");
    }
  })());
  return <div className="xd-infinity-shell">
    <div className="xd-infinity-main">
      <div className="xd-infinity-toolbar">
        <strong><InfinityIcon size={18}/> Infinity</strong>
        <span className="xd-infinity-divider"/>
        <button onClick={()=>{const b=doc.boards.find(b=>b.kind==="design");if(b)focus(b);}}><Frame size={14}/>Design</button>
        <button onClick={()=>{const b=doc.boards.find(b=>b.kind==="web");if(b)focus(b);}}><Globe size={14}/>Website</button>
        <button onClick={()=>{try{addInfinityFx();}catch(e){toast.error(String(e));}}}><Plus size={14}/>FX scene</button>
        <button onClick={newImage}><ImageIcon size={14}/>New image</button>
        <button onClick={openImage}>Import image</button>
        <select aria-label="Bring an existing FX project into this canvas" value="" disabled={importing} onChange={e=>{if(!e.target.value)return;setImporting(true);attempt(bringFxToInfinity(e.target.value).finally(()=>setImporting(false)));}}><option value="">Bring in FX…</option>{registry.filter(p=>p.kind==="fx").map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <button className="xd-infinity-ai" onClick={()=>useRailIntent.getState().request("open")}>Design partner</button>
      </div>
      <div ref={root} className={`xd-infinity-canvas${hand||space?" is-hand":""}`} tabIndex={0} aria-label="Infinity canvas" onPointerDown={e=>{if(interactive&&(e.target as HTMLElement).closest(".xd-infinity-board"))return;begin(e);}} onPointerMove={move} onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}} onBlur={()=>setSpace(false)}
        onKeyDown={e=>{
          if((e.target as HTMLElement).closest("input,textarea,select,button"))return;
          if(e.code==="Space"){e.preventDefault();setSpace(true);}
          if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="z"){e.preventDefault();attemptSync(()=>infinityHistory(e.shiftKey));}
          if(e.key==="Enter"){const b=doc.boards.find(b=>b.id===selected);if(b)focus(b);}
          if(e.key==="Escape")setInteractive(false);
        }} onKeyUp={e=>{if(e.code==="Space")setSpace(false);}} style={{backgroundSize:`${24*vp.zoom}px ${24*vp.zoom}px`,backgroundPosition:`${vp.x}px ${vp.y}px`}}>
        <div className="xd-infinity-world" style={{transform:`translate(${vp.x}px,${vp.y}px) scale(${vp.zoom})`}}>
          {doc.boards.map(b=>{const Icon=icons[b.kind];const visible=(b.x+b.w)*vp.zoom+vp.x>-160&&b.x*vp.zoom+vp.x<canvasSize.w+160&&(b.y+b.h)*vp.zoom+vp.y>-160&&b.y*vp.zoom+vp.y<canvasSize.h+160;return <div key={b.id} className={`xd-infinity-board${selected===b.id?" selected":""}`} style={{left:b.x,top:b.y,width:b.w,height:b.h}} onPointerDown={e=>{if(!interactive)begin(e,b);}} onDoubleClick={()=>focus(b)}>
            <div className="xd-infinity-board-label" onPointerDown={e=>begin(e,b)}><Icon size={15}/><input aria-label={`Board name: ${b.name}`} value={b.name} onPointerDown={e=>e.stopPropagation()} onFocus={checkpointInfinity} onChange={e=>patchInfinityBoard(b.id,{name:e.target.value.slice(0,256)})}/><span>{Math.round(b.w)} × {Math.round(b.h)}</span><button title={`Focus ${b.name}`} aria-label={`Focus ${b.name}`} onPointerDown={e=>e.stopPropagation()} onClick={()=>focus(b)}><ArrowUpRight size={16}/></button></div>
            <div className="xd-infinity-board-content" style={{pointerEvents:interactive&&selected===b.id?"auto":"none"}}>
              {visible&&(b.artifact?<WebPreview html={b.artifact.html} w={b.w} h={b.h}/>:b.kind==="fx"?<FxPreview board={b} live={selected===b.id}/>:b.kind==="web"?html?<WebPreview html={html} w={b.w} h={b.h}/>:<div className="xd-infinity-empty"><Globe size={28}/><strong>Your website, beside your work</strong><span>Open Website to generate, refine and preview a page in this project.</span></div>:b.kind==="image"?photos[b.photoId!]?<img src={convertFileSrc(photos[b.photoId!]!.previewPath)} alt={b.name}/>:<span>Image missing</span>:!pencilDocument&&hasShapes?<XDesignCanvasPreview/>:(preview||doc.designPreview)?<img src={preview||doc.designPreview!} alt="Design canvas"/>:<div className="xd-infinity-empty"><Frame size={28}/><strong>Your design workspace</strong><span>Double-click to draw, arrange frames and work with your project’s assets.</span></div>)}
            </div>
            <div className="xd-infinity-resize" aria-label={`Resize ${b.name}`} onPointerDown={e=>begin(e,b,true)}/>
          </div>;})}
        </div>
        <div className="xd-infinity-hint">Double-click to focus · Space + drag to pan · ⌘ / Ctrl + scroll to zoom</div>
      </div>
      <div className="xd-infinity-status"><span>One project · {doc.boards.length} boards</span><button disabled={!canUndo} onClick={()=>attemptSync(()=>infinityHistory())} aria-label="Undo canvas layout"><Undo2 size={14}/></button><button disabled={!canRedo} onClick={()=>attemptSync(()=>infinityHistory(true))} aria-label="Redo canvas layout"><Redo2 size={14}/></button>{selected&&<>{doc.boards.find(b=>b.id===selected)?.kind==="fx"&&<button disabled={packaging} onClick={()=>{setPackaging(true);attempt(useInfinityFxInWebsite(selected).finally(()=>setPackaging(false)));}}>{packaging?"Adding FX…":"Use FX in website"}</button>}<button onClick={()=>setInteractive(!interactive)} aria-pressed={interactive}>{interactive?"Stop interacting":"Interact"}</button><button aria-label="Remove selected FX board" disabled={doc.boards.find(b=>b.id===selected)?.kind!=="fx"} onClick={()=>attemptSync(()=>removeInfinityBoard(selected))}><Trash2 size={14}/></button></>}<span className="xd-infinity-status-spacer"/><button onClick={()=>setHand(!hand)} aria-pressed={hand}>Pan</button><button aria-label="Zoom out" onClick={()=>zoom(1/1.2)}><Minus size={14}/></button><span>{Math.round(vp.zoom*100)}%</span><button aria-label="Zoom in" onClick={()=>zoom(1.2)}><Plus size={14}/></button><button onClick={fit} title="Fit all boards"><Maximize2 size={14}/>Fit</button></div>
    </div>
    <XDesignClaudeRail launcher="hidden"/>
  </div>;
}
