import { useInfinityFxInWebsite } from "./web";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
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
import { canvasWheel, zoomInfinity } from "./model";
import { useWindowVisible } from "@/shell/WindowOcclusionContext";
import { BoardField } from "./BoardField";
import { useBoardGesture } from "./boardGesture";
import { addInfinityFx, bringFxToInfinity, syncPhotoBoards, focusInfinity, infinityHistory, removeInfinityBoard, useInfinity } from "./runtime";
import "./infinity.css";

const icons = {design:Frame,web:Globe,image:ImageIcon,fx:Layers,artifact:Globe};
const attempt = (task:Promise<unknown>) => void task.catch(e=>toast.error("Infinity",{body:String(e)}));
const attemptSync = (task:()=>unknown) => {try{task();}catch(e){toast.error("Infinity",{body:String(e)});}};

export const WebPreview = memo(function WebPreview({html,w,h}:{html:string;w:number;h:number}) {
  const prepared=useMemo(()=>prepareHtmlPreview(html),[html]);
  useEffect(()=>()=>prepared.release(),[prepared]);
  return <iframe title="Website canvas preview" sandbox={HTML_PREVIEW_SANDBOX} srcDoc={prepared.srcDoc} style={{width:w,height:h}} tabIndex={-1}/>;
});

// One offscreen render at a time. A snapshot may outlive its mounted board,
// but it must not hold the scene or any of its resources alive.
let snapshotQueue: Promise<unknown> = Promise.resolve();
const snapshots = new WeakMap<object, Blob>();

function BoardPicture({blob, title}: {blob: Blob; title: string}) {
  const image = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    const el = image.current;
    if (!el) return;
    const url = URL.createObjectURL(blob);
    el.src = url;
    return () => { el.removeAttribute("src"); URL.revokeObjectURL(url); };
  }, [blob]);
  return <img ref={image} alt={title}/>;
}

export const FxPreview = memo(function FxPreview({board, live, suspended = false}: {
  board: InfinityBoard; live: boolean; suspended?: boolean;
}) {
  const scene = board.fx!.scene;
  const [picture,setPicture] = useState<Blob | null>(null);
  const [html,setHtml] = useState<string | null>(null);
  const [error,setError] = useState<string | null>(null);
  const edge = Math.max(1, Math.round(Math.min(1440, Math.max(board.w, board.h) * (window.devicePixelRatio || 1))));
  useEffect(() => {
    let cancelled = false, timer = 0;
    setError(null);
    setPicture(null);
    setHtml(null);
    if (!scene.layers.length || suspended) return;
    const show = (blob: Blob) => {
      if (!cancelled) setPicture(blob);
    };
    const cached = snapshots.get(scene);
    if (cached) show(cached);
    const fail = (e: unknown) => { if (!cancelled) setError(String(e)); };
    if (live) {
      void prepareFxEmbed(scene).then(({sources,resources}) => {
        if (!cancelled) setHtml(buildEmbedHtml(scene, sources, board.name, resources, edge));
      }).catch(fail);
    } else if (!cached) {
      const scale = Math.min(1, 720 / Math.max(scene.width,scene.height));
      timer = window.setTimeout(() => {
        snapshotQueue = snapshotQueue.then(async () => {
          if (cancelled) return;
          const blob = snapshots.get(scene) ?? await renderFxSnapshot(scene, 1,
            Math.max(1, Math.round(scene.width*scale)), Math.max(1, Math.round(scene.height*scale)));
          if (!blob) throw new Error("Could not render the FX preview.");
          snapshots.set(scene, blob);
          show(blob);
        }).catch(fail);
      }, 100);
    }
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [scene,live,suspended,board.name,edge]);
  if (html && live && !suspended) return <WebPreview html={html} w={board.w} h={board.h}/>;
  if (picture) return <BoardPicture blob={picture} title={board.name}/>;
  return <div className="xd-infinity-empty"><Layers size={28}/>
    <strong>{error?"Preview unavailable":scene.layers.length?"Rendering scene…":"Your FX scene"}</strong>
    <span>{error||"Open FX to add effects, layers and responsive layouts."}</span></div>;
});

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
  const windowVisible = useWindowVisible();
  const gesture = useBoardGesture(doc.viewport.zoom, !windowVisible);
  useEffect(() => { setInteractive(false); }, [selected, windowVisible]);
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
  useEffect(syncPhotoBoards, [photos, doc.boards]);
  useEffect(()=>{
    const el=root.current;if(!el)return;
    const wheel=(e:WheelEvent)=>{
      e.preventDefault();
      if(gesture.active())return;
      const {dx,dy}=canvasWheel(e,el.clientHeight);
      const current=useXDesign.getState().infinity!;
      const rect=el.getBoundingClientRect();
      const viewport=e.ctrlKey||e.metaKey?zoomInfinity(current.viewport,Math.exp(-dy*.008),{x:e.clientX-rect.left,y:e.clientY-rect.top}):{...current.viewport,x:current.viewport.x-dx,y:current.viewport.y-dy};
      useXDesign.setState({infinity:{...current,viewport}});
    };
    el.addEventListener("wheel",wheel,{passive:false});return()=>el.removeEventListener("wheel",wheel);
  },[]);
  const setViewport=(viewport:typeof vp)=>useXDesign.setState(s=>({infinity:{...s.infinity!,viewport}}));
  const zoom=(factor:number)=>{const r=root.current!.getBoundingClientRect();setViewport(zoomInfinity(vp,factor,{x:r.width/2,y:r.height/2}));};
  const fit=()=>{
    if(!doc.boards.length)return;
    const r=root.current!.getBoundingClientRect(),left=Math.min(...doc.boards.map(b=>b.x)),top=Math.min(...doc.boards.map(b=>b.y))-44;
    const width=Math.max(...doc.boards.map(b=>b.x+b.w))-left,height=Math.max(...doc.boards.map(b=>b.y+b.h))-top;
    const zoom=Math.max(.05,Math.min(1,(r.width-96)/width,(r.height-120)/height));
    setViewport({zoom,x:(r.width-width*zoom)/2-left*zoom,y:(r.height-height*zoom)/2-top*zoom});
  };
  const begin=(e:PointerEvent<HTMLDivElement>,b?:InfinityBoard,resize=false)=>{
    if (gesture.active() || e.button > 1) return;
    if (!b || hand || space || e.button === 1) {
      if (!b && !space && !hand && e.button === 0) useInfinity.setState({selectedId:null});
      gesture.begin(e,{pan:(dx,dy)=>{
        const current=useXDesign.getState().infinity;
        if(current)setViewport({...current.viewport,x:current.viewport.x+dx,y:current.viewport.y+dy});
      }});
    } else {
      useInfinity.setState({selectedId:b.id});
      gesture.begin(e,{board:b,resize});
    }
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
      <div ref={root} className={`xd-infinity-canvas${hand||space?" is-hand":""}`} tabIndex={0} aria-label="Infinity canvas" onPointerDown={e=>{if(interactive&&(e.target as HTMLElement).closest(".xd-infinity-board"))return;begin(e);}} onBlur={()=>setSpace(false)}
        onKeyDown={e=>{
          if((e.target as HTMLElement).closest("input,textarea,select,button"))return;
          if(e.code==="Space"){e.preventDefault();setSpace(true);}
          if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="z"){e.preventDefault();attemptSync(()=>infinityHistory(e.shiftKey));}
          if(e.key==="Enter"){const b=doc.boards.find(b=>b.id===selected);if(b)focus(b);}
          if(e.key==="Escape")setInteractive(false);
        }} onKeyUp={e=>{if(e.code==="Space")setSpace(false);}} style={{backgroundSize:`${24*vp.zoom}px ${24*vp.zoom}px`,backgroundPosition:`${vp.x}px ${vp.y}px`}}>
        <div className="xd-infinity-world" style={{transform:`translate(${vp.x}px,${vp.y}px) scale(${vp.zoom})`}}>
          {doc.boards.map(b=>{const rect=gesture.preview?.board===b?gesture.preview.rect:b;const Icon=icons[b.kind];const visible=(b.x+b.w)*vp.zoom+vp.x>-160&&b.x*vp.zoom+vp.x<canvasSize.w+160&&(b.y+b.h)*vp.zoom+vp.y>-160&&b.y*vp.zoom+vp.y<canvasSize.h+160;return <div key={b.id} className={`xd-infinity-board${selected===b.id?" selected":""}`} style={{left:rect.x,top:rect.y,width:rect.w,height:rect.h}} onPointerDown={e=>{if(!interactive||selected!==b.id||space||hand||e.button===1)begin(e,b);}} onDoubleClick={()=>focus(b)}>
            <div className="xd-infinity-board-label" onPointerDown={e=>begin(e,b)}><Icon size={15}/><BoardField board={b} field="name" label={`Board name: ${b.name}`}/><span>{Math.round(rect.w)} × {Math.round(rect.h)}</span><button title={`Focus ${b.name}`} aria-label={`Focus ${b.name}`} onPointerDown={e=>e.stopPropagation()} onClick={()=>focus(b)}><ArrowUpRight size={16}/></button></div>
            <div className="xd-infinity-board-content" style={{pointerEvents:interactive&&selected===b.id&&!space&&!hand?"auto":"none"}}>
              {visible&&(b.artifact?<WebPreview html={b.artifact.html} w={b.w} h={b.h}/>:b.kind==="fx"?<FxPreview board={b} live={selected===b.id&&windowVisible} suspended={!windowVisible}/>:b.kind==="web"?html?<WebPreview html={html} w={b.w} h={b.h}/>:<div className="xd-infinity-empty"><Globe size={28}/><strong>Your website, beside your work</strong><span>Open Website to generate, refine and preview a page in this project.</span></div>:b.kind==="image"?photos[b.photoId!]?<img src={convertFileSrc(photos[b.photoId!]!.previewPath)} alt={b.name}/>:<span>Image missing</span>:!pencilDocument&&hasShapes?<XDesignCanvasPreview/>:(preview||doc.designPreview)?<img src={preview||doc.designPreview!} alt="Design canvas"/>:<div className="xd-infinity-empty"><Frame size={28}/><strong>Your design workspace</strong><span>Double-click to draw, arrange frames and work with your project’s assets.</span></div>)}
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
