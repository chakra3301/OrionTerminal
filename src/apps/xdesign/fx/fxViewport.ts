import type {FxScene} from './fxModel';
import {localCorners} from './fxSelection';
import {layerPlacement} from './fxComposition';
import {affine} from './fxAffine';
export type FxViewRect=[number,number,number,number];
export const FX_UNIT_RECT:FxViewRect=[0,0,1,1];
export const fxRasterRects=new WeakMap<object,FxViewRect>();
/** Include every intermediate parent frame: artwork can leave one local frame
 * and be translated back into the artboard by its ancestors. */
export function sceneViewRect(scene:FxScene):FxViewRect{
 let minX=0,minY=0,maxX=1,maxY=1;
 const parents = new Map(scene.layers.map(layer=>[layer.id,layer]));
 const include=(points:number[][])=>{for(const [x,y] of points){if(Number.isFinite(x)&&Number.isFinite(y)){minX=Math.min(minX,x!);minY=Math.min(minY,y!);maxX=Math.max(maxX,x!);maxY=Math.max(maxY,y!);}}};
 for(const l of scene.layers){if(l.hidden||l.targetLayerId||l.effectId==='group')continue;
  let points=localCorners(scene,l);include(points);let current:typeof l|undefined=l;const visited=new Set<string>();
  while(current&&!visited.has(current.id)){visited.add(current.id);const m=layerPlacement(current,scene.width/scene.height);points=points.map(p=>affine.point(m,...p));include(points);current=current.parentId?parents.get(current.parentId):undefined;}
 }
 minX=Math.max(-8,Math.floor(minX*8)/8);minY=Math.max(-8,Math.floor(minY*8)/8);maxX=Math.min(9,Math.ceil(maxX*8)/8);maxY=Math.min(9,Math.ceil(maxY*8)/8);
 return [minX,1-maxY,maxX-minX,maxY-minY];
}
