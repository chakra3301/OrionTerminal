import type {FxScene, FxLayerOverride} from './fxModel';
import {fxRuntime} from './fxRuntime';
import {affine} from './fxAffine';
import {parentPlacement, worldPlacement} from './fxComposition';

/** Structural edits preserve each authored layout, including breakpoint ×
 * variation combinations. No animation is baked into a static transform. */
export function preserveContextGeometry(before:FxScene, after:FxScene, ids:string[]):FxScene {
  const aspect=before.width/before.height;
  const placement=(old:FxScene,next:FxScene,id:string)=> {
    const layer=next.layers.find(l=>l.id===id)!;
    const own=layer.effectId==='group'?affine.group(layer.params,aspect):affine.identity();
    return affine.multiply(affine.inverse(parentPlacement(next.layers,id,aspect)),affine.multiply(worldPlacement(old.layers,id,aspect),affine.inverse(own)));
  };
  const contexts=[undefined,...(before.variations??[]).map(v=>v.id)];
  let result=after;
  for(const variation of contexts){
    const old=fxRuntime.resolve(before,Infinity,variation),next=fxRuntime.resolve(result,Infinity,variation);
    const matrices=Object.fromEntries(ids.map(id=>[id,placement(old,next,id)]));
    result=variation?{...result,variations:result.variations?.map(v=>v.id===variation?{...v,layers:{...v.layers,...Object.fromEntries(ids.map(id=>[id,{...v.layers[id],placement:matrices[id]}]))}}:v)}:
      {...result,layers:result.layers.map(l=>matrices[l.id]?{...l,placement:matrices[l.id]}:l)};
  }
  for(const breakpoint of [...before.breakpoints??[]].sort((a,b)=>b.maxWidth-a.maxWidth)){
    const patches:Record<string,FxLayerOverride>={};
    for(const variation of contexts){
      const old=fxRuntime.resolve(before,breakpoint.maxWidth,variation),next=fxRuntime.resolve(result,breakpoint.maxWidth,variation);
      for(const id of ids){
        const matrix=placement(old,next,id),patch=patches[id]??{};
        patches[id]=variation?{...patch,placementByVariation:{...patch.placementByVariation,[variation]:matrix}}:{...patch,placement:matrix};
      }
    }
    result={...result,breakpoints:result.breakpoints?.map(b=>b.id===breakpoint.id?{...b,layers:{...b.layers,...Object.fromEntries(ids.map(id=>[id,{...b.layers[id],...patches[id]}]))}}:b)};
  }
  return result;
}
