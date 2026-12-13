import type { FxLayer } from "./fxModel";
import { fxEffect } from "./fxRegistry";
import { affine, type FxAffine } from "./fxAffine";

export type FxCompositionNode = { layer: FxLayer; effects: FxLayer[]; children: FxCompositionNode[] };

export function layerPlacement(layer: FxLayer, aspect: number): FxAffine {
  return affine.multiply(layer.placement ?? affine.identity(), layer.effectId === "group" ? affine.group(layer.params, aspect) : affine.identity());
}

export function parentPlacement(layers: FxLayer[], id: string, aspect: number): FxAffine {
  const layer=layers.find(l=>l.id===id);
  if (!layer?.parentId) return affine.identity();
  const parent=layers.find(l=>l.id===layer.parentId);
  return parent ? affine.multiply(parentPlacement(layers,parent.id,aspect),layerPlacement(parent,aspect)) : affine.identity();
}

export function worldPlacement(layers: FxLayer[], id: string, aspect: number): FxAffine {
  const layer=layers.find(l=>l.id===id);
  return layer ? affine.multiply(parentPlacement(layers,id,aspect),layerPlacement(layer,aspect)) : affine.identity();
}

export function descendants(layers: FxLayer[], ids: string[]): Set<string> {
  const found=new Set(ids);
  let changed=true;
  while(changed) {
    changed=false;
    for(const l of layers) if (!found.has(l.id) && (found.has(l.parentId ?? "") || found.has(l.targetLayerId ?? ""))) { found.add(l.id); changed=true; }
  }
  return found;
}

export function selectionRoots(layers: FxLayer[], ids: string[]): FxLayer[] {
  const chosen=new Set(ids);
  return layers.filter(l=>chosen.has(l.id) && !layerLocked(layers,l.id) && !l.targetLayerId && fxEffect(l.effectId)?.category !== "effect" && !layers.some(p=>p.id!==l.id && chosen.has(p.id) && descendants(layers,[p.id]).has(l.id)));
}

export function canReparent(layers: FxLayer[], id: string, parentId?: string): boolean {
  const layer=layers.find(l=>l.id===id);
  if(!layer || layer.targetLayerId)return false;
  if(parentId && (!layers.some(l=>l.id===parentId && l.effectId==="group") || descendants(layers,[id]).has(parentId)))return false;
  const seen=new Set<string>();let p:string|undefined=parentId;
  while(p){if(seen.has(p)||seen.size>=12)return false;seen.add(p);p=layers.find(l=>l.id===p)?.parentId;}
  const pending=[{id,depth:seen.size}],visited=new Set<string>();
  while(pending.length){
    const node=pending.pop()!;
    if(node.depth>12 || visited.has(node.id))return false;
    visited.add(node.id);
    for(const child of layers)if(child.parentId===node.id && !child.targetLayerId)pending.push({id:child.id,depth:node.depth+1});
  }
  return true;
}

export function layerLocked(layers: FxLayer[], id: string): boolean {
  const l=layers.find(n=>n.id===id);
  return Boolean(l && (l.locked || (l.parentId && layerLocked(layers,l.parentId))));
}

export function canTarget(layers: FxLayer[], effectId: string, targetId: string): boolean {
  const effect = layers.find(l => l.id === effectId);
  const target = layers.find(l => l.id === targetId);
  return Boolean(effect && target && effect.id !== target.id &&
    fxEffect(effect.effectId)?.category === "effect" &&
    fxEffect(target.effectId)?.category !== "effect");
}

export function compositionPlan(layers: FxLayer[], parentId?: string): FxCompositionNode[] {
  // Index once. Nested groups used to rescan every layer and validate every
  // attachment again at each level, even for a static scene.
  const byId = new Map(layers.map(layer => [layer.id, layer]));
  const effects = new Map<string, FxLayer[]>(), children = new Map<string | undefined, FxLayer[]>();
  for (const layer of layers) {
    const target = layer.targetLayerId && byId.get(layer.targetLayerId);
    if (target && target.id !== layer.id && fxEffect(layer.effectId)?.category === "effect" &&
        fxEffect(target.effectId)?.category !== "effect") {
      let list = effects.get(target.id);
      if (!list) effects.set(target.id, list = []);
      list.push(layer);
    } else {
      let list = children.get(layer.parentId);
      if (!list) children.set(layer.parentId, list = []);
      list.push(layer);
    }
  }
  const visit = (parent?: string): FxCompositionNode[] => (children.get(parent) ?? []).map(layer => ({
    layer, effects: effects.get(layer.id) ?? [], children: layer.effectId === "group" ? visit(layer.id) : [],
  }));
  return visit(parentId);
}
