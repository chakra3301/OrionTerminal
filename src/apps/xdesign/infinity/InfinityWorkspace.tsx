import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Editor } from "@open-pencil/core/editor";
import { convertFileSrc } from "@tauri-apps/api/core";
import { Infinity as InfinityIcon, Globe, Layers, Image as ImageIcon, Plus, ArrowUpRight, Pencil, Maximize2, Trash2, Undo2, Redo2, FileCode2, Film, Presentation, Import } from "lucide-react";
import { useXDesign } from "../store";
import { projectKind, useXDProjects } from "../projectsStore";
import { MenuButton } from "../EditorMenus";
import { usePencilWorkspace } from "../pencil/runtime";
import { fitBounds } from "../pencil/viewportZoom";
import { useHtmlArtifact } from "../htmlArtifactStore";
import { useRailIntent } from "../railIntentStore";
import { toast } from "@/store/toastStore";
import { FxPreview, WebPreview } from "./InfinityCanvas";
import { addInfinityFx, bringArtifactIntoInfinity, bringFxToInfinity, checkpointInfinity, editInfinityHere, focusInfinity, infinityHistory, patchInfinityBoard, removeInfinityBoard, useInfinity } from "./runtime";
import { useInfinityFxInWebsite } from "./web";
import { artifactKind, type InfinityBoard } from "./model";
import "./infinityWorkspace.css";

export type InfinityActions = {newImage:()=>void;openImage:()=>void};
const icons={web:Globe,fx:Layers,image:ImageIcon,design:InfinityIcon,artifact:FileCode2,Slides:Presentation,Motion:Film,Website:Globe};
const instanceType=(board:InfinityBoard)=>board.artifact?artifactKind(board.artifact.html):board.kind==='web'?'Website':board.kind==='fx'?'FX':'Image';
const instanceIcon=(board:InfinityBoard)=>board.artifact?icons[artifactKind(board.artifact.html)]:icons[board.kind];
const noBoards: InfinityBoard[] = [];
export const infinityAttempt=(task:Promise<unknown>)=>void task.catch(error=>toast.error("Infinity",{body:String(error)}));
const syncAttempt=(task:()=>unknown)=>{try{task();}catch(error){toast.error("Infinity",{body:String(error)});}};

export function fitInfinity(editor:Editor, element:HTMLElement) {
  const boards=useXDesign.getState().infinity?.boards.filter(b=>b.kind!=="design")??[];
  const nodes=editor.graph.getChildren(editor.state.currentPageId).filter(n=>n.visible);
  const bounds=[...boards.map(b=>({x:b.x,y:b.y-40,w:b.w,h:b.h+40})),...nodes.map(n=>({x:n.x,y:n.y,w:n.width,h:n.height}))];
  if(!bounds.length)return;
  const x=Math.min(...bounds.map(b=>b.x)),y=Math.min(...bounds.map(b=>b.y));
  fitBounds(editor,{x,y,width:Math.max(...bounds.map(b=>b.x+b.w))-x,height:Math.max(...bounds.map(b=>b.y+b.h))-y},{width:element.clientWidth,height:element.clientHeight});
}

export function InfinityBar({actions}:{actions:InfinityActions}) {
  const registry=useXDProjects(s=>s.registry);
  const activeId=useXDProjects(s=>s.activeId);
  const htmlInput=useRef<HTMLInputElement>(null);
  const editor=usePencilWorkspace(s=>s.editor);
  const [importing,setImporting]=useState(false);
  const editing=useInfinity(s=>!!s.editId);
  const past=useInfinity(s=>s.past.length),future=useInfinity(s=>s.future.length);
  const bring=(source:File|string)=>{setImporting(true);infinityAttempt(bringArtifactIntoInfinity(source).then(()=>editor?.select([])).finally(()=>setImporting(false)));};
  const designProjects=registry.filter(project=>project.id!==activeId&&projectKind(project)==="design");
  return <div className="xd-infinity-bar" role="toolbar" aria-label="Infinity instances">
    <strong><InfinityIcon size={17}/>Infinity</strong><span className="xd-infinity-divider"/>
    <button disabled={editing} onClick={()=>editor?.setTool("FRAME")} title="Draw a design frame (F)"><Plus size={13}/>Frame</button>
    <button disabled={editing} onClick={()=>syncAttempt(()=>{editor?.select([]);addInfinityFx();})}><Layers size={14}/>FX scene</button>
    <button disabled={editing} onClick={actions.newImage}><ImageIcon size={14}/>New image</button><button disabled={editing} onClick={actions.openImage}>Import image</button>
    <button onClick={()=>{const b=useXDesign.getState().infinity?.boards.find(b=>b.kind==="web");if(!b)return;if(useHtmlArtifact.getState().html)infinityAttempt(editInfinityHere(b.id));else {useInfinity.setState({selectedId:b.id});useRailIntent.getState().request("webpage");}}}><Globe size={14}/>Website</button>
    <input hidden ref={htmlInput} type="file" accept=".html,.htm,text/html" onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value="";if(file)bring(file);}}/>
    <MenuButton label="Bring in" icon={Import} disabled={editing||importing} items={[
      {label:"HTML website, slides or motion…",run:()=>htmlInput.current?.click()},
      {label:"From a design project",disabled:!designProjects.length,items:designProjects.map(project=>({label:project.name,run:()=>bring(project.id)}))},
      {label:"From an FX project",disabled:!registry.some(project=>project.kind==="fx"),items:registry.filter(project=>project.kind==="fx").map(project=>({label:project.name,run:()=>{
        setImporting(true);infinityAttempt(bringFxToInfinity(project.id).then(()=>editor?.select([])).finally(()=>setImporting(false)));
      }}))},
    ]}/>
    <span className="xd-infinity-flex"/>
    <button disabled={editing||!past} aria-label="Undo instance layout" onClick={()=>syncAttempt(()=>infinityHistory())}><Undo2 size={14}/></button><button disabled={editing||!future} aria-label="Redo instance layout" onClick={()=>syncAttempt(()=>infinityHistory(true))}><Redo2 size={14}/></button>
    <button onClick={()=>{const canvas=document.querySelector<HTMLElement>('.xd-pencil:not([aria-hidden=true]) .xd-figma-canvas');if(editor&&canvas)fitInfinity(editor,canvas);}}><Maximize2 size={14}/>Fit all</button>
  </div>;
}

export function InfinityInstances({editor}:{editor:Editor}) {
  const boards=useXDesign(s=>s.infinity?.boards??noBoards).filter(board=>board.kind!=="design");
  const selected=useInfinity(s=>s.selectedId);
  return <section className="xd-infinity-instances" aria-label="XDesign instances">
    <header><span>Instances</span><small>{boards.length}</small></header>
    {boards.map(board=>{
      const Icon=instanceIcon(board),type=instanceType(board);
      return <button className={board.id===selected?"selected":""} key={board.id} onClick={()=>{editor.select([]);useInfinity.setState({selectedId:board.id});}} onDoubleClick={()=>infinityAttempt(editInfinityHere(board.id))}>
        <Icon size={14}/><span>{board.name}</span>{board.name!==type&&<small>{type}</small>}
      </button>;
    })}
  </section>;
}

export function InfinityBoardProperties() {
  const selected=useInfinity(s=>s.selectedId);
  const boards=useXDesign(s=>s.infinity?.boards??noBoards);
  const board=boards.find(b=>b.id===selected);
  const [packaging,setPackaging]=useState(false);
  if(!board||board.kind==="design")return null;
  const change=(patch:Parameters<typeof patchInfinityBoard>[1])=>{checkpointInfinity();patchInfinityBoard(board.id,patch);};
  const websites=board.kind==='fx'?boards.filter(b=>b.kind==='web'||(b.artifact&&artifactKind(b.artifact.html)==='Website')):[];
  const insert=(websiteId:string)=>{
    setPackaging(true);
    infinityAttempt(useInfinityFxInWebsite(board.id,websiteId).then(()=>useInfinity.setState({selectedId:websiteId})).finally(()=>setPackaging(false)));
  };
  return <section className="xd-infinity-properties" aria-label="Instance properties" key={board.id}>
    <header>{board.kind==='fx'?'FX scene':instanceType(board)} instance</header>
    <label>Name<input aria-label="Instance name" key={`${board.id}:${board.name}`} defaultValue={board.name} onBlur={e=>{const name=e.target.value.trim().slice(0,256);if(name&&name!==board.name)change({name});}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>
    <div className="xd-infinity-fields">{(['x','y','w','h'] as const).map(k=><label key={`${board.id}:${k}:${board[k]}`}>{({x:'X',y:'Y',w:'Width',h:'Height'})[k]}<input type="number" aria-label={`Instance ${k}`} defaultValue={Math.round(board[k])} onBlur={e=>{const value=Number(e.target.value);if(Number.isFinite(value)&&Math.abs(value)<1e7&&(k==='w'?value>=120:k==='h'?value>=80:true)&&value!==board[k])change({[k]:value});else e.target.value=String(Math.round(board[k]));}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>)}</div>
    <div className="xd-infinity-property-actions"><button className="xd-primary-action" onClick={()=>infinityAttempt(editInfinityHere(board.id))}><Pencil size={14}/>Edit here</button><button onClick={()=>infinityAttempt(focusInfinity(board.id))}><ArrowUpRight size={14}/>Focus</button></div>
    {websites.length>0&&<><p>Insert this scene into a website. Insert it again after editing to update it.</p>{websites.length===1
      ? <button disabled={packaging} onClick={()=>insert(websites[0]!.id)}>{packaging?'Inserting…':'Insert into website'}</button>
      : <MenuButton label={packaging?'Inserting…':'Insert into website'} disabled={packaging} items={websites.map(site=>({label:site.name,run:()=>insert(site.id)}))}/>}</>}
    {board.kind==='web'&&<button onClick={()=>useRailIntent.getState().request(useHtmlArtifact.getState().html?'open':'webpage')}>Design partner</button>}
    {(board.kind==='fx'||board.kind==='artifact')&&<button className="xd-infinity-remove" onClick={()=>syncAttempt(()=>removeInfinityBoard(board.id))}><Trash2 size={13}/>Remove instance</button>}
  </section>;
}

export function InfinitySurface({editor}:{editor:Editor}) {
  const doc=useXDesign(s=>s.infinity)!;
  const photos=useXDesign(s=>s.photoDocuments),html=useHtmlArtifact(s=>s.html);
  const selected=useInfinity(s=>s.selectedId),editId=useInfinity(s=>s.editId);
  usePencilWorkspace(s=>s.version);
  const root=useRef<HTMLDivElement>(null);
  const drag=useRef<{id:string;pointer:number;px:number;py:number;x:number;y:number;w:number;h:number;size:boolean;changed:boolean}|null>(null);
  const [interactive,setInteractive]=useState<string|null>(null);
  const [size,setSize]=useState({w:0,h:0});
  const zoom=editor.state.zoom,x=editor.state.panX,y=editor.state.panY;
  useEffect(()=>{
    const el=root.current;if(!el)return;
    const ro=new ResizeObserver(()=>setSize({w:el.clientWidth,h:el.clientHeight}));ro.observe(el);return()=>ro.disconnect();
  },[]);
  useEffect(() => {
    const surface = root.current;
    if (!surface || editId) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const rect = surface.getBoundingClientRect();
      if (event.metaKey || event.ctrlKey) editor.applyZoom(event.deltaY, event.clientX - rect.left, event.clientY - rect.top);
      else editor.pan(-event.deltaX, -event.deltaY);
    };
    surface.addEventListener("wheel",onWheel,{passive:false});
    return () => surface.removeEventListener("wheel",onWheel);
  }, [editor,editId]);
  useEffect(()=>editor.onEditorEvent('selection:changed',()=>{if(editor.state.selectedIds.size)useInfinity.setState({selectedId:null});}),[editor]);
  useEffect(()=>{
    const missing=Object.values(photos).filter(p=>!doc.boards.some(b=>b.photoId===p.id));
    if(missing.length)useXDesign.setState({infinity:{...doc,boards:[...doc.boards,...missing.slice(0,256-doc.boards.length).map((p,i)=>({id:`image:${p.id}`,kind:'image' as const,name:p.name,photoId:p.id,x:((doc.boards.length+i)%2)*800,y:Math.floor((doc.boards.length+i)/2)*580,w:720,h:480}))]}});
  },[photos,doc]);
  const begin=(e:PointerEvent<HTMLDivElement>,board:InfinityBoard,resize=false)=>{
    if(e.button!==0||editId)return;
    e.preventDefault();e.stopPropagation();editor.select([]);useInfinity.setState({selectedId:board.id});
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current={id:board.id,pointer:e.pointerId,px:e.clientX,py:e.clientY,x:board.x,y:board.y,w:board.w,h:board.h,size:resize,changed:false};
  };
  const move=(e:PointerEvent)=>{const d=drag.current;if(!d||d.pointer!==e.pointerId)return;const dx=(e.clientX-d.px)/zoom,dy=(e.clientY-d.py)/zoom;if(!d.changed){if(Math.hypot(e.clientX-d.px,e.clientY-d.py)<3)return;checkpointInfinity();d.changed=true;}patchInfinityBoard(d.id,d.size?{w:Math.max(120,d.w+dx),h:Math.max(80,d.h+dy)}:{x:d.x+dx,y:d.y+dy});};
  const stop=(cancel=false)=>{const d=drag.current;if(cancel&&d?.changed){patchInfinityBoard(d.id,{x:d.x,y:d.y,w:d.w,h:d.h});useInfinity.setState(s=>({past:s.past.slice(0,-1)}));}drag.current=null;};
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){stop(true);setInteractive(null);}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[]);
  return <div className="xd-infinity-surface" ref={root} aria-label="Live XDesign instances" onPointerMove={move} onPointerUp={()=>stop()} onPointerCancel={()=>stop(true)}>
    {doc.boards.filter(b=>b.kind!=="design").map(board=>{
      const left=board.x*zoom+x,top=board.y*zoom+y,w=board.w*zoom,h=board.h*zoom;
      if(left+w< -160||top+h< -160||left>size.w+160||top>size.h+160)return null;
      const Icon=instanceIcon(board),active=selected===board.id;
      const previewHtml=board.artifact?.html??(board.kind==='web'?html:null);
      return <div key={board.id} className={`xd-infinity-live-board${active?' selected':''}`} style={{left,top,width:w,height:h}}>
        <div className="xd-infinity-live-label" onPointerDown={e=>begin(e,board)}><Icon size={13}/><span>{board.name}</span><small>{Math.round(board.w)} × {Math.round(board.h)}</small><button aria-label={`Edit ${board.name} here`} title="Edit on this canvas" onPointerDown={e=>e.stopPropagation()} onClick={()=>infinityAttempt(editInfinityHere(board.id))}><Pencil size={13}/></button><button aria-label={`Focus ${board.name}`} title="Focus editor" onPointerDown={e=>e.stopPropagation()} onClick={()=>infinityAttempt(focusInfinity(board.id))}><ArrowUpRight size={13}/></button></div>
        <div className="xd-infinity-live-content" style={{pointerEvents:editor.state.activeTool==='SELECT'?'auto':'none'}} onPointerDown={e=>{if(interactive!==board.id)begin(e,board);}} onDoubleClick={()=>infinityAttempt(editInfinityHere(board.id))}>
          <div className="xd-infinity-live-media" style={{width:board.w,height:board.h,transform:`scale(${zoom})`,pointerEvents:interactive===board.id?'auto':'none'}}>{previewHtml?<WebPreview html={previewHtml} w={board.w} h={board.h}/>:board.kind==='web'?<div className="xd-infinity-empty"><Globe size={28}/><strong>Website</strong><span>Generate a page here, then insert scenes from your FX instances.</span></div>:board.kind==='fx'?<FxPreview board={board} live={active&&!editId}/>:photos[board.photoId!]?<img alt={board.name} src={convertFileSrc(photos[board.photoId!]!.previewPath)}/>:<span>Image unavailable</span>}</div>
        </div>
        {active&&<><button className="xd-infinity-interact" onClick={()=>setInteractive(interactive===board.id?null:board.id)}>{interactive===board.id?'Stop preview':'Interact'}</button><div className="xd-infinity-live-resize" aria-label={`Resize ${board.name}`} onPointerDown={e=>begin(e,board,true)}/></>}
      </div>;
    })}
  </div>;
}
