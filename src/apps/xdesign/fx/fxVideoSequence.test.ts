import {afterEach,describe,it,expect,vi} from 'vitest';
import {createFxVideoSequence} from './fxVideoSequence';
import {fxRuntime} from './fxRuntime';
import type {FxLayer} from './fxModel';

type FakeCanvas={width:number;height:number;epoch:number;draws:number[];getContext:()=>unknown};
function canvas(){
 const c:FakeCanvas={width:256,height:144,epoch:0,draws:[],getContext:()=>({clearRect:()=>{c.draws=[];},drawImage:(source:FakeCanvas)=>{c.epoch=source.epoch;c.draws.push(source.epoch);}})};
 return c;
}
function layer(params:FxLayer['params']={},id='video'):FxLayer{return{id,effectId:'videoSequence',name:id,opacity:1,params:{mode:3,frameRate:24,historyTime:1,...params}};}
afterEach(()=>vi.unstubAllGlobals());
describe('bounded video sequence history',()=>{
 function setup(){vi.stubGlobal('document',{createElement:canvas});return createFxVideoSequence(fxRuntime.pointer());}
 it('selects older decoded frames spatially and survives serialization into HTML',()=>{
  const live=setup(),embedded=Function(`return (${createFxVideoSequence.toString()})` )()(fxRuntime.pointer()) as typeof live;
  const src=canvas();
  for(let i=0;i<24;i++){src.epoch=i;for(const runtime of [live,embedded])runtime.render(layer(),src as unknown as CanvasImageSource,256,144,i/24,[.8,.2],1/24);}
  const a=live.render(layer(),src as unknown as CanvasImageSource,256,144,1,[.8,.2],1/24,false).source as unknown as FakeCanvas;
  const b=embedded.render(layer(),src as unknown as CanvasImageSource,256,144,1,[.8,.2],1/24,false).source as unknown as FakeCanvas;
  expect(new Set(a.draws).size).toBeGreaterThan(10);expect(a.draws).toEqual(b.draws);
  live.dispose();embedded.dispose();expect(live.stats()).toEqual({bytes:0,entries:0,frames:0});
 });
 it('caps frame memory across layers, clears on reverse seek, and releases deleted video history',()=>{
  const runtime=setup(),src=canvas();
  for(let i=0;i<100;i++)for(let id=0;id<4;id++)runtime.render(layer({quality:2048},String(id)),src as unknown as CanvasImageSource,2048,2048,i/30,[.5,.5],1/30);
  expect(runtime.stats().bytes).toBeLessThanOrEqual(48*1024*1024);expect(runtime.stats().frames).toBeLessThanOrEqual(4*32);
  runtime.render(layer({},'3'),src as unknown as CanvasImageSource,2048,2048,0);
  runtime.drop('3');expect(runtime.stats().entries).toBe(3);runtime.dispose();expect(runtime.stats().bytes).toBe(0);
 });
 it('applies pointer momentum and axis constraints without changing stored placement',()=>{
  const runtime=setup(),src=canvas(),l=layer({x:.4,y:.6,mode:0,trackMouse:1,mouseAxes:1,momentum:.8,spring:.3});
  runtime.render(l,src as unknown as CanvasImageSource,256,144,0,[.5,.5],0);
  const sampled=runtime.render(l,src as unknown as CanvasImageSource,256,144,.016,[.9,.1],.016);
  expect(sampled.layer.params.x).toBeGreaterThan(.4);expect(sampled.layer.params.x).toBeLessThan(.8);expect(sampled.layer.params.y).toBe(.6);expect(l.params.x).toBe(.4);
 });
});
