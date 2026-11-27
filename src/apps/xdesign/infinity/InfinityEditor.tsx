import { useCallback, useEffect, useRef, useState } from "react";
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
  const [offset,setOffset]=useState({x:0,y:0});
  const imageOpened=useRef(false);
  const drag=useRef<{pointer:number;x:number;y:number;ox:number;oy:number}|null>(null);
  useEffect(()=>{setOffset({x:0,y:0});imageOpened.current=false;},[id]);
  useEffect(()=>{if(photoId)imageOpened.current=true;if(board?.kind==='web'&&!webOpen||board?.kind==='image'&&imageOpened.current&&!photoId&&!photoBusy)useInfinity.setState({editId:null});},[board?.kind,webOpen,photoId,photoBusy]);
  if(!board)return null;
  const busy=photoBusy||pencilBusy;
  const kind = board.artifact ? artifactKind(board.artifact.html) : board.kind === "fx" ? "FX scene" : board.kind === "web" ? "Website" : "Image";
  return <section className="xd-infinity-editor" role="region" aria-label={`${board.name} inline editor`} style={{transform:`translate(${offset.x}px,${offset.y}px)`}}>
    <header onPointerDown={e=>{if(e.button!==0||(e.target as HTMLElement).closest('button'))return;e.currentTarget.setPointerCapture(e.pointerId);drag.current={pointer:e.pointerId,x:e.clientX,y:e.clientY,ox:offset.x,oy:offset.y};}} onPointerMove={e=>{const d=drag.current;if(!d||e.pointerId!==d.pointer)return;const parent=e.currentTarget.parentElement!.parentElement!.getBoundingClientRect();setOffset({x:Math.max(-parent.width*.05,Math.min(parent.width*.05,d.ox+e.clientX-d.x)),y:Math.max(-16,Math.min(parent.height*.2,d.oy+e.clientY-d.y))});}} onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}>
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
