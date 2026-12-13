import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUpRight, GripHorizontal, X } from "lucide-react";
import { useXDesign } from "../store";
import { useHtmlArtifact } from "../htmlArtifactStore";
import { HtmlArtifactPreview } from "../HtmlArtifactPreview";
import { FxEditor } from "../fx/FxEditor";
import { PhotoStudio } from "../photo/PhotoStudio";
import { usePhotoWorkspace } from "../photo/runtime";
import { usePencilWorkspace } from "../pencil/runtime";
import { closeInfinityEditor, focusInfinity, saveInfinityArtifact, useInfinity } from "./runtime";
import { infinityAttempt } from "./InfinityWorkspace";
import { artifactKind, type InfinityBoard } from "./model";
import { useXDProjects } from "../projectsStore";

export function InfinityArtifactEditor({board,embedded=false}:{board:InfinityBoard;embedded?:boolean}) {
  const owner=useXDProjects(s=>s.activeId);
  const save=useCallback((html:string)=>saveInfinityArtifact(owner,board.id,html),[owner,board.id]);
  if (!board.artifact) return null;
  return <HtmlArtifactPreview key={board.id} embedded={embedded} source={{html:board.artifact.html,title:board.name,save}} showClose={false}/>;
}

export function InfinityEditor() {
  const id=useInfinity(s=>s.editId),board=useXDesign(s=>s.infinity?.boards.find(b=>b.id===id));
  const photoId=usePhotoWorkspace(s=>s.shapeId),webOpen=useHtmlArtifact(s=>s.open);
  const photoBusy=usePhotoWorkspace(s=>s.busy),pencilBusy=usePencilWorkspace(s=>s.busy);
  const win = useRef<HTMLElement>(null);
  const [offset,setOffset]=useState({x:0,y:0});
  const constrain = useCallback((position: {x:number; y:number}) => {
    const el=win.current, host=el?.offsetParent;
    if (!el || !host) return position;
    const x=Math.max(4-el.offsetLeft, Math.min(host.clientWidth-4-el.offsetLeft-el.offsetWidth, position.x));
    const y=Math.max(4-el.offsetTop, Math.min(host.clientHeight-4-el.offsetTop-el.offsetHeight, position.y));
    return x===position.x&&y===position.y ? position : {x,y};
  }, []);
  useLayoutEffect(() => {
    const el=win.current;
    if(!el?.offsetParent)return;
    const resize=new ResizeObserver(()=>setOffset(constrain));
    resize.observe(el);
    resize.observe(el.offsetParent);
    return ()=>resize.disconnect();
  }, [constrain, id]);
  const imageOpened=useRef(false);
  const drag=useRef<{pointer:number;x:number;y:number;ox:number;oy:number}|null>(null);
  useEffect(()=>{setOffset({x:0,y:0});imageOpened.current=false;},[id]);
  useEffect(()=>{if(photoId)imageOpened.current=true;if(board?.kind==='web'&&!webOpen||board?.kind==='image'&&imageOpened.current&&!photoId&&!photoBusy)useInfinity.setState({editId:null});},[board?.kind,webOpen,photoId,photoBusy]);
  if(!board)return null;
  const busy=photoBusy||pencilBusy;
  const kind = board.artifact ? artifactKind(board.artifact.html) : board.kind === "fx" ? "FX scene" : board.kind === "web" ? "Website" : "Image";
  return <section ref={win} className="xd-infinity-editor" role="region" aria-label={`${board.name} inline editor`} style={{transform:`translate(${offset.x}px,${offset.y}px)`}}>
    <header onPointerDown={e=>{
      if(e.button!==0||(e.target as HTMLElement).closest("button"))return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current={pointer:e.pointerId,x:e.clientX,y:e.clientY,ox:offset.x,oy:offset.y};
    }} onPointerMove={e=>{
      const d=drag.current;
      if(d?.pointer===e.pointerId)setOffset(constrain({x:d.ox+e.clientX-d.x,y:d.oy+e.clientY-d.y}));
    }} onPointerUp={()=>{drag.current=null;}} onLostPointerCapture={()=>{drag.current=null;}}
    onPointerCancel={()=>{
      const d=drag.current;
      if(d)setOffset(constrain({x:d.ox,y:d.oy}));
      drag.current=null;
    }} onDoubleClick={e=>{
      if((e.target as HTMLElement).closest("button"))return;
      win.current?.style.removeProperty("width");
      win.current?.style.removeProperty("height");
      setOffset({x:0,y:0});
    }}>
      <GripHorizontal size={15} aria-hidden="true" />
      <strong title={board.name}>{board.name}</strong>
      {kind.toLowerCase() !== board.name.trim().toLowerCase() && <span className="xd-infinity-editor-kind">{kind}</span>}
      <div className="xd-infinity-window-actions">
        <button type="button" className="ui-button" disabled={busy} title="Open in focused editor" onClick={() => infinityAttempt(focusInfinity(board.id))}><ArrowUpRight size={14} />Focus</button>
        <button type="button" className="ui-button" disabled={busy} aria-label="Close inline editor" title="Close inline editor" onClick={() => { try { closeInfinityEditor(); } catch (error) { infinityAttempt(Promise.reject(error)); } }}><X size={15} /></button>
      </div>
    </header>
    <div className="xd-infinity-editor-content">{board.kind==='fx'?<FxEditor key={board.id} embedded/>:board.kind==='image'?photoId?<PhotoStudio/>:<div role="status">Opening image…</div>:board.kind==='artifact'?<InfinityArtifactEditor board={board} embedded/>:<HtmlArtifactPreview embedded showClose={false}/>}</div>
  </section>;
}
