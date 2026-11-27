import type { FxScene, FxLayer } from "./fxModel";
import { affine, type FxAffine } from "./fxAffine";
import { unitBox } from "./fxGizmo";
import { layerPlacement, worldPlacement, parentPlacement, selectionRoots } from "./fxComposition";

export type FxBounds = { x: number; y: number; w: number; h: number };
export type FxPoint = [number, number];
export function pointsBounds(points: FxPoint[]): FxBounds | null {
  if (!points.length) return null;
  const xs=points.map(p=>p[0]), ys=points.map(p=>p[1]);
  const x=Math.min(...xs), y=Math.min(...ys);
  return { x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y };
}
export function boundsCorners(b: FxBounds): FxPoint[] { return [[b.x,b.y],[b.x+b.w,b.y],[b.x+b.w,b.y+b.h],[b.x,b.y+b.h]]; }

export function localCorners(scene: FxScene, layer: FxLayer): FxPoint[] {
  if (layer.effectId === "group") {
    if (layer.params.clip) {
      const w=Number(layer.params.width ?? 1),h=Number(layer.params.height ?? 1);
      return boundsCorners({x:Number(layer.params.originX ?? .5)-w/2,y:Number(layer.params.originY ?? .5)-h/2,w,h});
    }
    const points=scene.layers.filter(l=>l.parentId===layer.id && !l.targetLayerId && !l.hidden).flatMap(l=>localCorners(scene,l).map(p=>affine.point(layerPlacement(l,scene.width/scene.height),...p)));
    return boundsCorners(pointsBounds(points) ?? {x:0,y:0,w:1,h:1});
  }
  const box=unitBox(layer,scene.width,scene.height);
  if (!box) return boundsCorners({x:0,y:0,w:1,h:1});
  return boundsCorners({x:box.x-box.w/2,y:box.y-box.h/2,w:box.w,h:box.h}).map(p=>affine.point(affine.around(box.x,box.y,1,1,box.rot,scene.width/scene.height),...p));
}
export function layerCorners(scene: FxScene, layer: FxLayer): FxPoint[] {
  return localCorners(scene,layer).map(p=>affine.point(worldPlacement(scene.layers,layer.id,scene.width/scene.height),...p));
}
export function selectionBounds(scene: FxScene, ids: string[]): FxBounds | null {
  return pointsBounds(selectionRoots(scene.layers,ids).flatMap(l=>layerCorners(scene,l)));
}

/** Conjugate a scene-space edit into each selected root's parent space. */
export function transformSelection(scene: FxScene, ids: string[], delta: FxAffine): FxScene {
  const roots=new Set(selectionRoots(scene.layers,ids).map(l=>l.id));
  if (!roots.size) return scene;
  const aspect=scene.width/scene.height;
  return {...scene,layers:scene.layers.map(l=> {
    if (!roots.has(l.id)) return l;
    const p=parentPlacement(scene.layers,l.id,aspect);
    return {...l,placement:affine.multiply(affine.inverse(p),affine.multiply(delta,affine.multiply(p,l.placement ?? affine.identity())))};
  })};
}

export function alignSelection(scene: FxScene, ids: string[], mode: number): FxScene {
  const roots=selectionRoots(scene.layers,ids), union=selectionBounds(scene,ids);
  if (!union || !roots.length) return scene;
  const axis=mode<3?"x":"y", size=axis==="x"?"w":"h", edge=mode%3;
  const target=roots.length>1?union:{x:0,y:0,w:1,h:1};
  let result=scene;
  for(const l of roots) {
    const b=selectionBounds(scene,[l.id]); if(!b)continue;
    const d=target[axis]+target[size]*edge/2-b[axis]-b[size]*edge/2;
    result=transformSelection(result,[l.id],affine.translate(axis==="x"?d:0,axis==="y"?d:0));
  }
  return result;
}

export function distributeSelection(scene: FxScene, ids: string[], axis: "x" | "y"): FxScene {
  const size=axis==="x"?"w":"h";
  const items=selectionRoots(scene.layers,ids).map(l=>({id:l.id,b:selectionBounds(scene,[l.id])!})).sort((a,b)=>a.b[axis]-b.b[axis]);
  if(items.length<3)return scene;
  const first=items[0]!.b,last=items[items.length-1]!.b;
  const gap=(last[axis]+last[size]-first[axis]-items.reduce((sum,i)=>sum+i.b[size],0))/(items.length-1);
  let pos=first[axis], result=scene;
  for(const item of items) {
    const delta=pos-item.b[axis];
    result=transformSelection(result,[item.id],affine.translate(axis==="x"?delta:0,axis==="y"?delta:0));
    pos+=item.b[size]+gap;
  }
  return result;
}

export function snapTranslation(scene: FxScene, ids: string[], b: FxBounds, dx: number, dy: number, thresholdX: number, thresholdY: number): { dx: number; dy: number; guides: {axis:"x"|"y";value:number}[] } {
  const omitted=new Set(ids), targets={x:[0,.5,1],y:[0,.5,1]}, guides: {axis:"x"|"y";value:number}[]=[];
  for(const l of scene.layers) if(!omitted.has(l.id) && !l.hidden && !l.targetLayerId && !ids.some(id=>l.parentId===id)) {
    const box=selectionBounds(scene,[l.id]); if(!box)continue;
    targets.x.push(box.x,box.x+box.w/2,box.x+box.w);
    targets.y.push(box.y,box.y+box.h/2,box.y+box.h);
  }
  const snap=(axis:"x"|"y",d:number,threshold:number) => {
    const extent=axis==="x"?b.w:b.h, from=[b[axis]+d,b[axis]+extent/2+d,b[axis]+extent+d];
    let best=threshold,offset=0,value:number|undefined;
    for(const a of from)for(const target of targets[axis])if(Math.abs(target-a)<best){best=Math.abs(target-a);offset=target-a;value=target;}
    if(value!==undefined)guides.push({axis,value});
    return d+offset;
  };
  return {dx:snap("x",dx,thresholdX),dy:snap("y",dy,thresholdY),guides};
}
