import type {FxLayer} from './fxModel';
/** Identifies raster-only shader resources independently of animated uniforms. */
export function fxAuxiliaryKey(layer:Pick<FxLayer,'effectId'|'params'>):string|null{
 const p=layer.params;
 if(layer.effectId==='ascii')return JSON.stringify(['ascii',p.renderVersion,p.ramp,p.preset,p.font,p.sprite,p.spriteColumns,p.spriteRows]);
 if(layer.effectId==='fluidParallaxGlitch')return JSON.stringify([layer.effectId,p.file||'']);
 if(['beam','aurora','shape3d','strip3d','sdf2d'].includes(layer.effectId))return p.svg?JSON.stringify([layer.effectId,p.svg]):null;
 return null;
}
