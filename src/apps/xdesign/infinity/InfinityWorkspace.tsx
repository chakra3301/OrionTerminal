import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Editor } from "@open-pencil/core/editor";
import { convertFileSrc } from "@tauri-apps/api/core";
import { Infinity as InfinityIcon, Globe, Layers, Image as ImageIcon, Plus, ArrowUpRight, Pencil, Maximize2, Trash2, Undo2, Redo2, FileCode2, Film, Presentation, Import } from "lucide-react";
import { useXDesign } from "../store";
import { projectKind, useXDProjects } from "../projectsStore";
import { MenuButton } from "../EditorMenus";
import { usePencilWorkspace } from "../pencil/runtime";
import { chooseDesignTool, useEditorTool } from "../pencil/designInput";
import { useHtmlArtifact } from "../htmlArtifactStore";
import { useRailIntent } from "../railIntentStore";
import { toast } from "@/store/toastStore";
import { useWindowVisible } from "@/shell/WindowOcclusionContext";
import { isDesignDialogOpen } from "../useDesignDialog";
import { BoardField } from "./BoardField";
import { useBoardGesture } from "./boardGesture";
import { FxPreview, WebPreview } from "./InfinityCanvas";
import { addInfinityFx, bringArtifactIntoInfinity, bringFxToInfinity, editInfinityHere, focusInfinity, infinityHistory, syncPhotoBoards, removeInfinityBoard, useInfinity } from "./runtime";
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

export function InfinityBar({actions,onFit}:{actions:InfinityActions;onFit:()=>void}) {
  const registry=useXDProjects(s=>s.registry);
  const activeId=useXDProjects(s=>s.activeId);
  const htmlInput=useRef<HTMLInputElement>(null);
  const editor=usePencilWorkspace(s=>s.editor);
  const [importing,setImporting]=useState(false);
  const editing=useInfinity(s=>!!s.editId);
  const readOnly=usePencilWorkspace(s=>s.readOnly);
  const disabled=editing||readOnly;
  const past=useInfinity(s=>s.past.length),future=useInfinity(s=>s.future.length);
  const bring=(source:File|string)=>{setImporting(true);infinityAttempt(bringArtifactIntoInfinity(source).then(()=>editor?.select([])).finally(()=>setImporting(false)));};
  const designProjects=registry.filter(project=>project.id!==activeId&&projectKind(project)==="design");
  return <div className="xd-infinity-bar" role="toolbar" aria-label="Infinity instances">
    <strong><InfinityIcon size={17}/>Infinity</strong><span className="xd-infinity-divider"/>
    <button disabled={disabled} onClick={()=>{if(editor)chooseDesignTool(editor,"FRAME");}} title="Draw a design frame (F)"><Plus size={13}/>Frame</button>
    <button disabled={disabled} onClick={()=>syncAttempt(()=>{editor?.select([]);addInfinityFx();})}><Layers size={14}/>FX scene</button>
    <button disabled={disabled} onClick={actions.newImage}><ImageIcon size={14}/>New image</button><button disabled={disabled} onClick={actions.openImage}>Import image</button>
    <button disabled={disabled} onClick={()=>{const b=useXDesign.getState().infinity?.boards.find(b=>b.kind==="web");if(!b)return;if(useHtmlArtifact.getState().html)infinityAttempt(editInfinityHere(b.id));else {useInfinity.setState({selectedId:b.id});useRailIntent.getState().request("webpage");}}}><Globe size={14}/>Website</button>
    <input hidden ref={htmlInput} type="file" accept=".html,.htm,text/html" onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value="";if(file)bring(file);}}/>
    <MenuButton label="Bring in" icon={Import} disabled={disabled||importing} items={[
      {label:"HTML website, slides or motion…",run:()=>htmlInput.current?.click()},
      {label:"From a design project",disabled:!designProjects.length,items:designProjects.map(project=>({label:project.name,run:()=>bring(project.id)}))},
      {label:"From an FX project",disabled:!registry.some(project=>project.kind==="fx"),items:registry.filter(project=>project.kind==="fx").map(project=>({label:project.name,run:()=>{
        setImporting(true);infinityAttempt(bringFxToInfinity(project.id).then(()=>editor?.select([])).finally(()=>setImporting(false)));
      }}))},
    ]}/>
    <span className="xd-infinity-flex"/>
    <button disabled={disabled||!past} aria-label="Undo instance layout" onClick={()=>syncAttempt(()=>infinityHistory())}><Undo2 size={14}/></button><button disabled={disabled||!future} aria-label="Redo instance layout" onClick={()=>syncAttempt(()=>infinityHistory(true))}><Redo2 size={14}/></button>
    <button disabled={editing||!editor} title="Fit all (⇧1)" onClick={onFit}><Maximize2 size={14}/>Fit all</button>
  </div>;
}

export function InfinityInstances({editor,reveal}:{editor:Editor;reveal:(id:string)=>void}) {
  const readOnly=usePencilWorkspace(s=>s.readOnly);
  const boards=useXDesign(s=>s.infinity?.boards??noBoards).filter(board=>board.kind!=="design");
  const selected=useInfinity(s=>s.selectedId);
  return <section className="xd-infinity-instances" aria-label="XDesign instances">
    <header><span>Instances</span><small>{boards.length}</small></header>
    {boards.map(board=>{
      const Icon=instanceIcon(board),type=instanceType(board);
      return <button className={board.id===selected?"selected":""} aria-pressed={board.id===selected} key={board.id} onClick={()=>{editor.select([]);useInfinity.setState({selectedId:board.id});reveal(board.id);}} onDoubleClick={readOnly ? undefined : ()=>infinityAttempt(editInfinityHere(board.id))}>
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
  const websites=board.kind==='fx'?boards.filter(b=>b.kind==='web'||(b.artifact&&artifactKind(b.artifact.html)==='Website')):[];
  const insert=(websiteId:string)=>{
    setPackaging(true);
    infinityAttempt(useInfinityFxInWebsite(board.id,websiteId).then(()=>useInfinity.setState({selectedId:websiteId})).finally(()=>setPackaging(false)));
  };
  return <section className="xd-infinity-properties" aria-label="Instance properties" key={board.id}>
    <header>{board.kind==='fx'?'FX scene':instanceType(board)} instance</header>
    <label>Name<BoardField board={board} field="name" label="Instance name"/></label>
    <div className="xd-infinity-fields">
      {(["x","y","w","h"] as const).map(field => <label key={field}>
        {({x:"X",y:"Y",w:"Width",h:"Height"})[field]}
        <BoardField board={board} field={field} label={`Instance ${field}`}/>
      </label>)}
    </div>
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
  const root=useRef<HTMLDivElement>(null);
  const visible = useWindowVisible();
  const readOnly = usePencilWorkspace(s => s.readOnly);
  const [interactive,setInteractive]=useState<string|null>(null);
  const [space,setSpace]=useState(false);
  const [size,setSize]=useState({w:0,h:0});
  const zoom=editor.state.zoom,x=editor.state.panX,y=editor.state.panY;
  const gesture = useBoardGesture(zoom, !!editId || !visible);
  const selectTool = useEditorTool(editor) === "SELECT";
  useEffect(()=>{
    const el=root.current;if(!el)return;
    const ro=new ResizeObserver(()=>setSize({w:el.clientWidth,h:el.clientHeight}));ro.observe(el);return()=>ro.disconnect();
  },[]);
  useEffect(() => {
    const surface = root.current;
    if (!surface || editId) return;
    // Use the actual Design canvas wheel scheduler so gestures keep their
    // speed, anchor and frame batching as the cursor crosses an instance.
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const canvas = surface.parentElement?.querySelector(".xd-pencil-canvas canvas");
      if (canvas && !gesture.active()) canvas.dispatchEvent(new WheelEvent("wheel", event));
    };
    surface.addEventListener("wheel",onWheel,{passive:false});
    return () => surface.removeEventListener("wheel",onWheel);
  }, [editor,editId]);
  useEffect(()=>editor.onEditorEvent("selection:changed",()=>{
    if(editor.state.selectedIds.size) useInfinity.setState({selectedId:null});
  }),[editor]);
  useEffect(syncPhotoBoards, [photos, doc.boards]);
  useEffect(() => {
    if (!visible || editId || !selectTool || selected !== interactive) setInteractive(null);
  }, [visible, editId, selectTool, selected, interactive]);
  useEffect(() => {
    if (editId || !visible) { setSpace(false); return; }
    const key = (e: KeyboardEvent) => {
      if (isDesignDialogOpen() || e.isComposing || (e.target as HTMLElement)?.closest?.("input,textarea,select,[contenteditable=true]")) return;
      if (e.code === "Space" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (!(e.target as HTMLElement)?.closest?.("button")) e.preventDefault();
        setSpace(true);
      }
      if (e.key === "Escape" && interactive) {
        e.stopImmediatePropagation();
        e.preventDefault();
        setInteractive(null);
        root.current?.focus({preventScroll:true});
      }
    };
    const release = () => setSpace(false);
    const up = (e: KeyboardEvent) => { if (e.code === "Space") release(); };
    window.addEventListener("keydown",key,true);
    window.addEventListener("keyup",up,true);
    window.addEventListener("blur",release);
    return () => {
      window.removeEventListener("keydown",key,true);
      window.removeEventListener("keyup",up,true);
      window.removeEventListener("blur",release);
    };
  }, [editId, visible, interactive]);
  const begin=(e:PointerEvent<HTMLDivElement>,board:InfinityBoard,resize=false)=>{
    if (editId || gesture.active() || e.button > 1) return;
    if (space || e.button === 1 || editor.state.activeTool === "HAND") {
      gesture.begin(e, { pan: (dx,dy) => editor.pan(dx,dy) });
      return;
    }
    editor.select([]);
    useInfinity.setState({selectedId:board.id});
    if (!readOnly) gesture.begin(e, { board, resize });
  };
  return <div className="xd-infinity-surface" ref={root} aria-label="Live XDesign instances" tabIndex={-1}
    data-panning={space} inert={!!editId}>
    {doc.boards.filter(b=>b.kind!=="design").map(board=>{
      const draft = gesture.preview?.board === board ? gesture.preview.rect : null;
      const rect = draft ?? board;
      const left=rect.x*zoom+x,top=rect.y*zoom+y,w=rect.w*zoom,h=rect.h*zoom;
      if(!draft && (left+w< -160||top+h< -160||left>size.w+160||top>size.h+160))return null;
      const onscreen = visible && left+w>0 && top+h>0 && left<size.w && top<size.h;
      const Icon=instanceIcon(board),active=selected===board.id;
      const previewHtml=board.artifact?.html??(board.kind==="web"?html:null);
      const interacting = active && interactive === board.id && !editId && !space;
      const canInteract = !!previewHtml || (board.kind === "fx" && !!board.fx?.scene.layers.length);
      return <div key={board.id} className={`xd-infinity-live-board${active?" selected":""}`}
        style={{transform:`translate(${left}px,${top}px)`,width:w,height:h}}>
        <div className="xd-infinity-live-label" onPointerDown={e=>begin(e,board)} style={{height:Math.min(32, Math.max(16, zoom*96))}}>
          <Icon size={13}/><span title={board.name}>{board.name}</span><small>{Math.round(rect.w)} × {Math.round(rect.h)}</small>
          <button disabled={readOnly} aria-label={`Edit ${board.name} here`} title="Edit on this canvas" onPointerDown={e=>e.stopPropagation()} onClick={()=>infinityAttempt(editInfinityHere(board.id))}><Pencil size={13}/></button>
          <button disabled={readOnly} aria-label={`Focus ${board.name}`} title="Focus editor" onPointerDown={e=>e.stopPropagation()} onClick={()=>infinityAttempt(focusInfinity(board.id))}><ArrowUpRight size={13}/></button>
        </div>
        <div className="xd-infinity-live-content" style={{pointerEvents:selectTool||space?"auto":"none"}} onPointerDown={e=>{if(!interacting || e.button===1)begin(e,board);}} onDoubleClick={readOnly ? undefined : ()=>infinityAttempt(editInfinityHere(board.id))}>
          <div className="xd-infinity-live-media" style={{width:board.w,height:board.h,transform:`scale(${w/board.w},${h/board.h})`,pointerEvents:interacting?"auto":"none"}}>
            {previewHtml ? <WebPreview html={previewHtml} w={board.w} h={board.h}/>
              : board.kind==="web" ? <div className="xd-infinity-empty"><Globe size={28}/><strong>Website</strong><span>Generate a page here, then insert scenes from your FX instances.</span></div>
              : board.kind==="fx" ? <FxPreview board={board} live={active&&onscreen&&!editId} suspended={!onscreen || editId===board.id}/>
              : photos[board.photoId!] ? <img alt={board.name} src={convertFileSrc(photos[board.photoId!]!.previewPath)}/>
              : <span>Image unavailable</span>}
          </div>
        </div>
        {active && canInteract && selectTool && <button className="xd-infinity-interact" aria-pressed={interacting} onClick={()=>setInteractive(interacting?null:board.id)}>{interacting?"Stop preview":"Interact"}</button>}
        {active && !readOnly && <div className="xd-infinity-live-resize" aria-label={`Resize ${board.name}`} onPointerDown={e=>begin(e,board,true)}/>}
      </div>;
    })}
  </div>;
}
