import { useEffect, useRef, useState } from "react";
import { useFxStore } from "./fxStore";
import type { FxScene } from "./fxModel";
import { affine } from "./fxAffine";
import { layerLocked, selectionRoots, descendants } from "./fxComposition";
import { layerCorners, selectionBounds, snapTranslation, type FxBounds } from "./fxSelection";
import {fxPreviewFrame} from "./fxPreviewFrame";
import {fxRuntime} from "./fxRuntime";

type Drag = {
  mode: "move" | "resize" | "rotate" | "marquee";
  start: [number,number]; scene: FxScene; ids: string[]; box: FxBounds | null;
  corner: number; additive: boolean;
};
const CORNERS=[[-1,-1],[1,-1],[1,1],[-1,1]] as const;

export function FxCanvasOverlay({fitW,fitH}:{fitW:number;fitH:number}) {
  const authored=useFxStore(s=>s.scene), ids=useFxStore(s=>s.selectedLayerIds),width=useFxStore(s=>s.previewWidth),variation=useFxStore(s=>s.activeVariationId);
  const root=useRef<HTMLDivElement>(null), drag=useRef<Drag|null>(null);
  const [,refresh]=useState(0);
  useEffect(()=>fxPreviewFrame.subscribe(()=>{if(!drag.current&&ids.length)refresh(n=>n+1);}),[ids.length]);
  const scene=fxPreviewFrame.get(authored)??fxRuntime.resolve(authored,width??authored.width,variation??undefined);
  const [guides,setGuides]=useState<{axis:"x"|"y";value:number}[]>([]);
  const [marquee,setMarquee]=useState<FxBounds|null>(null);
  const editable=ids.filter(id=>!layerLocked(scene.layers,id));
  const box=selectionBounds(scene,editable);
  useEffect(()=>()=>useFxStore.getState().endGesture(),[]);
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(!root.current?.closest(".xd-fx-shell")?.contains(document.activeElement) || (e.target as Element)?.closest("input,textarea,select,[contenteditable],.monaco-editor"))return;
      const s=useFxStore.getState();
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="g") {e.preventDefault();if(e.shiftKey&&s.selectedLayerId)s.ungroupLayer(s.selectedLayerId);else s.groupSelection();return;}
      if(e.key==="Escape"){s.selectLayer(null);return;}
      if((e.metaKey||e.ctrlKey||e.altKey)||!s.selectedLayerIds.length)return;
      const vector=({ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]} as Record<string,number[]>)[e.key];
      if(vector){e.preventDefault();s.transformLayers(s.selectedLayerIds,affine.translate(vector[0]!*(e.shiftKey?10:1)/s.scene.width,vector[1]!*(e.shiftKey?10:1)/s.scene.height));}
    };
    window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);
  },[]);
  const point=(e:React.PointerEvent):[number,number]=>{const r=root.current!.getBoundingClientRect();return[(e.clientX-r.left)/fitW,(e.clientY-r.top)/fitH];};
  const begin=(e:React.PointerEvent)=>{
    if(e.button!==0)return;
    const p=point(e),target=e.target as HTMLElement,mode=target.dataset.mode as Drag["mode"]|undefined;
    const s=useFxStore.getState();let chosen=[...s.selectedLayerIds];
    let actual=mode;
    if(!actual){
      const candidates=scene.layers.filter(l=>!l.parentId && !l.hidden && !layerLocked(scene.layers,l.id) && (l.effectId==="group"||l.effectId.startsWith("src"))).reverse();
      const hit=candidates.find(l=>{
        const corners=layerCorners(scene,l);let inside=false;
        for(let i=0,j=corners.length-1;i<corners.length;j=i++){
          const a=corners[i]!,b=corners[j]!;
          if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;
        }return inside;
      });
      if(hit){
        if(e.shiftKey){s.toggleLayerSelection(hit.id);chosen=useFxStore.getState().selectedLayerIds;}
        else if(!chosen.includes(hit.id)){chosen=[hit.id];s.selectLayers(chosen);}
        actual="move";
      }else {actual="marquee";if(!e.shiftKey){chosen=[];s.selectLayers([]);}}
    }
    e.stopPropagation();e.preventDefault();root.current!.focus();root.current!.setPointerCapture(e.pointerId);
    s.beginGesture();drag.current={mode:actual,start:p,scene,ids:chosen,box:selectionBounds(scene,chosen),corner:Number(target.dataset.corner ?? 0),additive:e.shiftKey};
  };
  const move=(e:React.PointerEvent)=>{
    const d=drag.current;if(!d)return;
    const p=point(e),dx=p[0]-d.start[0],dy=p[1]-d.start[1],s=useFxStore.getState();
    if(d.mode==="marquee") {setMarquee({x:Math.min(p[0],d.start[0]),y:Math.min(p[1],d.start[1]),w:Math.abs(dx),h:Math.abs(dy)});return;}
    if(!d.box)return;
    const b=d.box,cx=b.x+b.w/2,cy=b.y+b.h/2;
    if(d.mode==="move"){
      let x=dx,y=dy;
      const horizontal=Math.abs(dx*fitW)>Math.abs(dy*fitH);
      if(e.shiftKey){if(horizontal)y=0;else x=0;}
      if(!e.altKey){
        const omitted=[...descendants(d.scene.layers,d.ids)];
        const snapped=snapTranslation(d.scene,omitted,b,x,y,6/fitW,6/fitH);
        if(!e.shiftKey||horizontal)x=snapped.dx;
        if(!e.shiftKey||!horizontal)y=snapped.dy;
        setGuides(snapped.guides.filter(g=>!e.shiftKey||g.axis===(horizontal?"x":"y")));
      }else setGuides([]);
      s.transformLayers(d.ids,affine.translate(x,y),d.scene);return;
    }
    if(d.mode==="rotate"){
      const angle=(v:[number,number])=>Math.atan2((v[1]-cy)*fitH,(v[0]-cx)*fitW);
      let degrees=(angle(p)-angle(d.start))*180/Math.PI;
      if(e.shiftKey)degrees=Math.round(degrees/15)*15;
      s.transformLayers(d.ids,affine.around(cx,cy,1,1,degrees,scene.width/scene.height),d.scene);return;
    }
    const [sx,sy]=CORNERS[d.corner]!;
    const ox=e.altKey?cx:cx-sx*b.w/2,oy=e.altKey?cy:cy-sy*b.h/2;
    let x=Math.max(.01,(p[0]-ox)/(d.start[0]-ox||.001)),y=Math.max(.01,(p[1]-oy)/(d.start[1]-oy||.001));
    if(e.shiftKey){const scale=Math.abs(x-1)>Math.abs(y-1)?x:y;x=scale;y=scale;}
    s.transformLayers(d.ids,affine.around(ox,oy,x,y,0,scene.width/scene.height),d.scene);
  };
  const end=(e:React.PointerEvent)=>{
    const d=drag.current;if(!d)return;
    const p=point(e),area={x:Math.min(p[0],d.start[0]),y:Math.min(p[1],d.start[1]),w:Math.abs(p[0]-d.start[0]),h:Math.abs(p[1]-d.start[1])};
    if(d.mode==="marquee" && e.type!=="pointercancel" && area.w*fitW>2 && area.h*fitH>2){
      const chosen=d.scene.layers.filter(l=>!l.parentId&&!l.hidden&&!l.locked&&(l.effectId==="group"||l.effectId.startsWith("src"))).filter(l=>{
        const b=selectionBounds(d.scene,[l.id]);return b&&b.x<area.x+area.w&&b.x+b.w>area.x&&b.y<area.y+area.h&&b.y+b.h>area.y;
      }).map(l=>l.id);
      useFxStore.getState().selectLayers(d.additive?[...d.ids,...chosen]:chosen);
    }
    root.current?.releasePointerCapture(e.pointerId);drag.current=null;setGuides([]);setMarquee(null);useFxStore.getState().endGesture();
  };
  if(fitW<=0)return null;
  return <div ref={root} tabIndex={0} aria-label="Canvas selection" className="xd-fx-gizmo-root xd-fx-selection-root" onPointerDown={begin} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
    <svg className="xd-fx-selection-lines" width={fitW} height={fitH}>
      {selectionRoots(scene.layers,editable).map(l=><polygon key={l.id} points={layerCorners(scene,l).map(p=>`${p[0]*fitW},${p[1]*fitH}`).join(" ")} />)}
      {guides.map(g=><line className="xd-fx-snap-guide" key={g.axis} x1={g.axis==="x"?g.value*fitW:0} x2={g.axis==="x"?g.value*fitW:fitW} y1={g.axis==="y"?g.value*fitH:0} y2={g.axis==="y"?g.value*fitH:fitH} />)}
    </svg>
    {box&&<div className="xd-fx-gizmo" data-mode="move" style={{left:box.x*fitW,top:box.y*fitH,width:box.w*fitW,height:box.h*fitH}}>
      <div className="xd-fx-gizmo-rot" data-mode="rotate" title="Rotate · Shift snaps to 15°" />
      {CORNERS.map(([x,y],i)=><div key={i} className="xd-fx-gizmo-handle" data-mode="resize" data-corner={i} title="Resize · Shift locks ratio · Option scales from center" style={{left:`${(x+1)*50}%`,top:`${(y+1)*50}%`}} />)}
    </div>}
    {marquee&&<div className="xd-fx-marquee" style={{left:marquee.x*fitW,top:marquee.y*fitH,width:marquee.w*fitW,height:marquee.h*fitH}} />}
  </div>;
}
