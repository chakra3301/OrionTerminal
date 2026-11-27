import {describe,it,expect} from 'vitest';
import {emptyScene,defaultParams,type FxLayer,type FxScene} from './fxModel';
import {fxEffect} from './fxRegistry';
import {useFxStore} from './fxStore';
import {fxRuntime,createFxRuntime} from './fxRuntime';
import {worldPlacement} from './fxComposition';
import {sceneFromJson,sceneToJson} from './fxExport';
import {fxWorkPixelBudget} from './fxQuality';

const layer=(id:string,effectId:string,parentId?:string):FxLayer=>({id,effectId,name:id,opacity:1,parentId,params:defaultParams(fxEffect(effectId)!)});
function fixture(){
 const a=layer('a','group'),b=layer('b','group'),object=layer('object','srcShape','a');
 a.params={...a.params,x:.2,rotation:25,scaleX:1.2};b.params={...b.params,x:.8,rotation:-20,scaleY:1.5};
 return {...emptyScene(),layers:[a,b,object],variations:[{id:'v',name:'Other',layers:{a:{params:{rotation:70,x:.6}},object:{placement:[1,0,0,1,.1,.2] as [number,number,number,number,number,number]}}}],breakpoints:[{id:'mobile',name:'Mobile',maxWidth:600,layers:{b:{params:{rotation:40,scaleX:.8}},a:{params:{scaleY:.7}},object:{placement:[.8,0,0,.9,.2,.3] as [number,number,number,number,number,number]}}}]};
}
function matrices(scene:ReturnType<typeof fixture>){return [Infinity,600].flatMap(width=>[undefined,'v'].map(v=>worldPlacement(fxRuntime.resolve(scene,width,v).layers,'object',scene.width/scene.height)));}
const near=(a:number[][],b:number[][])=>a.forEach((matrix,i)=>matrix.forEach((n,j)=>expect(b[i]![j]).toBeCloseTo(n,7)));
describe('structural edits across authored layouts',()=>{
 it('reparents, groups and ungroups without moving any breakpoint × variation layout, with JSON and player parity',()=>{
  const before=fixture(),expected=matrices(before),store=useFxStore.getState();
  store.hydrateFx({scene:before});store.reparentLayer('object','b');
  near(expected,matrices(useFxStore.getState().scene as typeof before));
  store.selectLayers(['object']);store.groupSelection();const group=useFxStore.getState().selectedLayerId!;
  near(expected,matrices(useFxStore.getState().scene as typeof before));
  store.ungroupLayer(group);
  near(expected,matrices(useFxStore.getState().scene as typeof before));
  const restored=sceneFromJson(sceneToJson(useFxStore.getState().scene))!;
  near(expected,matrices(restored as typeof before));
  const player=Function(`return (${createFxRuntime.toString()})()`)() as ReturnType<typeof createFxRuntime>;
  expect(player.resolve(restored,600,'v')).toEqual(fxRuntime.resolve(restored,600,'v'));
  store.undo();near(expected,matrices(useFxStore.getState().scene as typeof before));
 });
 it('refuses to flatten a group whose mobile layout has clipping',()=>{
  const scene=fixture();(scene as FxScene).breakpoints![0]!.layers.a={params:{clip:1}};
  const store=useFxStore.getState();store.hydrateFx({scene});store.ungroupLayer('a');
  expect(useFxStore.getState().scene.layers.some(l=>l.id==='a')).toBe(true);
 });
 it('reduces target allocation before rendering deep multipass scenes',()=>{
  const scene=fixture(),simple=fxWorkPixelBudget(scene);
  for(let i=0;i<12;i++)scene.layers.push({...layer(`custom${i}`,'custom'),params:{shaderConfig:JSON.stringify({passes:Array.from({length:8},()=>({resolution:1,previousFrame:true}))})}});
  expect(fxWorkPixelBudget(scene)).toBeLessThan(simple);
  expect(fxWorkPixelBudget(scene)*4*(2+2+12*8*3)).toBeLessThanOrEqual(192*1024*1024);
 });
});
