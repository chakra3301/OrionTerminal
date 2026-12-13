import {describe,it,expect} from 'vitest';
import {createFxSimulation, PATH_DRAW_RENDER_VERSION} from './fxSimulation';
import type {FxLayer} from './fxModel';
const layer=(effectId:string,params:FxLayer['params']={}):FxLayer=>({id:'simulation-test',effectId,name:'Test',opacity:1,params});
describe('fixed-step simulation',()=>{
 it.each(['particleFormation','particleEmission'])('constrains the pointer prior to %s simulation without changing saved motion',effectId=>{
  const sample=(mouseAxes:number,mouse:[number,number],renderVersion=3)=>{
   const sim=createFxSimulation();
   const l=layer(effectId,{count:15,renderVersion,trackMouse:1,mouseAxes});
   for(let i=1;i<=20;i++)sim.step(l,i/60,mouse,1/60);
   return sim.inspect(l.id)!.particles;
  };
  const both=sample(0,[.3,.9]);
  expect(both.length).toBeGreaterThan(0);
  expect(sample(1,[.3,.9])).toEqual(sample(0,[.3,.5]));
  expect(sample(2,[.3,.9])).toEqual(sample(0,[.5,.9]));
  expect(sample(2,[.3,.9])).not.toEqual(both);
  expect(sample(2,[.3,.9],2)).toEqual(both);
 });
 it('emits a bounded lifecycle and gives the same result at 30 and 120 fps',()=>{const l=layer('particleEmission',{count:200,emissionRate:.5,lifetime:.25,speed:.5}),a=createFxSimulation(),b=createFxSimulation();for(let i=1;i<=120;i++)a.step(l,i/120,[.5,.5],1/120);for(let i=1;i<=30;i++)b.step(l,i/30,[.5,.5],1/30);const aa=a.inspect(l.id)!.particles,bb=b.inspect(l.id)!.particles;expect(aa).toHaveLength(bb.length);aa.forEach((p,i)=>{expect(p.x).toBeCloseTo(bb[i]!.x,12);expect(p.y).toBeCloseTo(bb[i]!.y,12);});expect(a.inspect(l.id)!.particles.length).toBeLessThanOrEqual(200);});
 it('forms particles at rest then responds and returns with stable finite positions',()=>{const l=layer('particleFormation',{count:60,scale:.5,position:[.5,.5],returnSpeed:.7,strength:1,force:0,speed:.5,radius:.6}),sim=createFxSimulation();sim.step(l,0,[.5,.5],0);const start=sim.inspect(l.id)!.particles;for(let i=1;i<=120;i++)sim.step(l,i/120,[.5,.5],1/120);const moved=sim.inspect(l.id)!.particles;expect(moved.some((p,i)=>Math.abs(p.x-start[i]!.x)>.01)).toBe(true);for(let i=121;i<=600;i++)sim.step(l,i/120,[0,0],1/120);expect(sim.inspect(l.id)!.particles.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))).toBe(true);});
 it('pins the cloth top and allows the remaining mesh to deform',()=>{const l=layer('clothPhysics',{pinned:1,size:.6,position:[.5,.5],wind:1,deformation:1,speed:.5}),sim=createFxSimulation();sim.step(l,0,[.5,.5],0);for(let i=1;i<=120;i++)sim.step(l,i/120,[.5,.5],1/120);const q=sim.inspect(l.id)!.cloth;expect(q.slice(0,21).every(p=>p.x===p.hx&&p.y===p.hy&&p.z===0)).toBe(true);expect(q.slice(21).some(p=>Math.abs(p.z)>.0001)).toBe(true);expect(q.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.z))).toBe(true);});
 it('resizes and moves new cloth while paused without discarding its folds',()=>{
  const l=layer('clothPhysics',{renderVersion:2,size:.62,position:[.5,.5],wind:1,deformation:1,speed:.65});
  const sim=createFxSimulation();
  for(let i=1;i<=120;i++)sim.step(l,i/120,[.5,.5],1/120);
  const before=sim.inspect(l.id)!.cloth;
  expect(before[20]!.hx-before[0]!.hx).toBeCloseTo(.87);
  l.params={...l.params,size:.35,position:[.6,.4],speed:0};
  sim.step(l,1,[.5,.5],0);
  const after=sim.inspect(l.id)!.cloth;
  expect(after[20]!.hx-after[0]!.hx).toBeCloseTo(.60);
  expect(after[0]!.hx).toBeCloseTo(.30);
  expect(after[0]!.hy).toBeCloseTo(.30);
  expect(after.at(-1)!.z).toBeCloseTo(before.at(-1)!.z*.60/.87,10);
  sim.step(l,1+1/30,[.7,.7],1/30);
  expect(sim.inspect(l.id)!.cloth).toEqual(after);
 });
 it('draws separate strokes on reentry and lets a stationary pointer fade',()=>{
  const l=layer('pathDraw',{renderVersion:PATH_DRAW_RENDER_VERSION,decay:.5,momentum:0});
  const sim=createFxSimulation();
  const tick=(time:number,pointer:[number,number]|null)=>sim.step(l,time,[.5,.5],1/60,undefined,pointer).trail;
  expect(tick(0,null)).toHaveLength(0);
  expect(tick(.01,[.2,.4])[0]).toMatchObject({x:.2,y:.6,start:true});
  expect(tick(.11,[.4,.4])).toHaveLength(2);
  tick(.16,null);
  expect(tick(.21,[.8,.7]).map(point=>point.start)).toEqual([true,false,true]);
  expect(tick(1.2,[.8,.7])).toHaveLength(0);
  expect(tick(1.3,[.8,.7])).toHaveLength(0);
  expect(tick(.1,[.8,.7])).toHaveLength(1);
 });
 it('rewinds deterministically and removes disposed states',()=>{const l=layer('particleEmission',{count:60}),sim=createFxSimulation();for(let i=1;i<=120;i++)sim.step(l,i/120,[.4,.6],1/120);sim.step(l,0,[.4,.6],0);expect(sim.inspect(l.id)!.particles).toHaveLength(0);sim.prune([]);expect(sim.inspect(l.id)).toBeNull();});
});
