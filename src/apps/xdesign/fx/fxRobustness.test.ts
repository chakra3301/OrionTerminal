import {describe,it,expect} from 'vitest';
import {sanitizeScene} from './fxStore';
import {emptyScene,defaultParams,type FxScene,type FxLayer} from './fxModel';
import {fxEffect} from './fxRegistry';
import {sceneViewRect} from './fxViewport';
import {fxRuntime} from './fxRuntime';
import {fxAuxiliaryKey} from './fxAuxiliarySource';
import {fxWorkPixelBudget} from './fxQuality';
const layer=(id:string,effectId='srcShape',params:FxLayer['params']={}):FxLayer=>({id,effectId,name:id,opacity:1,params:{...defaultParams(fxEffect(effectId)!),...params}});
describe('FX scene input boundaries',()=>{
 it('repairs malformed placement, duplicate IDs, nonfinite values and invalid gradients',()=>{
  const s={...emptyScene(),width:Infinity,layers:[{...layer('a'),placement:'abcdef',opacity:NaN},layer('a')],variables:[{id:'bad',name:'Bad',type:'gradient',value:'oops'}],breakpoints:[{id:'m',name:'M',maxWidth:400,layers:{a:{placement:'abcdef',params:{x:Infinity}}}}]} as unknown as FxScene;
  const out=sanitizeScene(s);expect(out.layers).toHaveLength(1);expect(out.layers[0]!.placement).toBeUndefined();expect(out.layers[0]!.opacity).toBe(1);expect(out.variables).toBeUndefined();expect(out.breakpoints![0]!.layers.a!.placement).toBeUndefined();expect(Number.isFinite(out.width)).toBe(true);
  expect(sanitizeScene(out)).toEqual(out);
 });
 it('retains off-artboard local artwork and every parent coordinate frame',()=>{
  const g=layer('g','group',{x:-1.5}),s={...emptyScene(),layers:[g,{...layer('s','srcShape',{x:1.2,width:.3,height:.3}),parentId:'g'}]};
  const r=sceneViewRect(s);expect(r[0]).toBeLessThanOrEqual(-1);expect(r[0]+r[2]).toBeGreaterThanOrEqual(1.35);expect(r.every(Number.isFinite)).toBe(true);
 });
 it('retains resolved linked source and palette values through repeated responsive resolution',()=>{
  const s:FxScene={...emptyScene(),layers:[{...layer('a','srcImage'),variableLinks:{file:'image'}}],variables:[{id:'image',name:'Image',type:'image',value:'base.png'}],breakpoints:[{id:'m',name:'Mobile',maxWidth:400,layers:{},variables:{image:'mobile.png'}}]};
  const resolved=fxRuntime.resolve(s,300);expect(resolved.layers[0]!.params.file).toBe('mobile.png');expect(fxRuntime.resolve({...resolved,breakpoints:undefined},1000).layers[0]!.params.file).toBe('mobile.png');
 });
 it('rebuilds raster resources for atlas/font/source changes without rebuilding for uniform changes',()=>{
  const a=layer('a','ascii');expect(fxAuxiliaryKey(a)).toBe(fxAuxiliaryKey({...a,params:{...a.params,phase:.8}}));expect(fxAuxiliaryKey(a)).not.toBe(fxAuxiliaryKey({...a,params:{...a.params,font:'serif'}}));expect(fxAuxiliaryKey(layer('b','shape3d',{svg:'<svg/>'}))).not.toBeNull();
 });
 it('reserves mip and isolated trail targets inside the nested render memory envelope',()=>{
  const groups=Array.from({length:8},(_,i)=>({...layer('g'+i,'group'),parentId:i?'g'+(i-1):undefined}));
  const layers=[...groups,{...layer('trail','lightTrail'),parentId:'g7'},layer('bloom','bloom')];
  const pixels=fxWorkPixelBudget({...emptyScene(),layers});
  const rgbaTargets=(2+9*2)*4/3+2;
  expect(pixels*4*rgbaTargets).toBeLessThanOrEqual(192*1024*1024);
  expect(pixels).toBeGreaterThan(100_000);
  expect(fxWorkPixelBudget({...emptyScene(),layers:layers.filter(l=>l.id!=='bloom')})).toBe(pixels);
  const legacy={...emptyScene(),layers:layers.map(l=>({...l,params:{...l.params,renderVersion:1}}))};
  expect(fxWorkPixelBudget(legacy)).toBeGreaterThan(pixels);
 });
});
