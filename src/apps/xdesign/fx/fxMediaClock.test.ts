import {describe,it,expect} from 'vitest';
import {createFxMediaClock,fxMediaClock} from './fxMediaClock';
const video=(params:Record<string,number|string|number[]>={})=>({effectId:'srcVideo',params});
describe('portable media timing',()=>{
 it('honors trim, delay, rate, looping and the last playable frame',()=>{
  const l=video({trimStart:2,trimEnd:4,delay:1,playbackRate:2,loop:0});
  expect(fxMediaClock.sample(l,0,8)).toMatchObject({time:2,play:false});
  expect(fxMediaClock.sample(l,1.5,8)).toMatchObject({time:3,play:true});
  expect(fxMediaClock.sample(l,4,8)).toMatchObject({time:3.999,play:false});
  expect(fxMediaClock.sample(video({...l.params,loop:1}),2.25,8).time).toBe(2.5);
 });
 it('quantizes sequences and supports scrubbing by normalized progress',()=>{
  const l={effectId:'videoSequence',params:{trimStart:1,trimEnd:3,frameRate:10,mode:1,progress:.26}};
  expect(fxMediaClock.sample(l,100,8)).toMatchObject({time:1.5,frame:5,play:false});
  expect(fxMediaClock.sample({...l,params:{...l.params,progress:1}},0,8).time).toBeLessThan(3);
 });
 it('keeps unknown duration and invalid authored rate finite and serializes identically',()=>{
  const embedded=Function(`return (${createFxMediaClock.toString()})()`)() as typeof fxMediaClock;
  for(const duration of [0,NaN,Infinity,8]){const l=video({trimStart:10,trimEnd:2,playbackRate:NaN});const a=fxMediaClock.sample(l,20,duration);expect(Number.isFinite(a.time)).toBe(true);expect(a).toEqual(embedded.sample(l,20,duration));}
 });
 it('maps an independent sequence duration onto the trimmed range in temporal modes',()=>{
  const l={effectId:'videoSequence',params:{trimStart:1,trimEnd:3,duration:4,mode:3,frameRate:10,loop:1}};
  expect(fxMediaClock.sample(l,2,8).time).toBe(2);
  expect(fxMediaClock.sample(l,5,8).time).toBe(1.5);
  expect(fxMediaClock.sample({...l,params:{...l.params,loop:0}},10,8).time).toBeLessThan(3);
 });
 it('uses percentage controls and a common quantized frame bank in modern sequences',()=>{
  const l={effectId:'videoSequence',params:{renderVersion:2,mode:3,trimStart:1,trimEnd:3,duration:4,frameRate:10,playbackRate:50,delay:.5,progress:25,loop:0}};
  expect(fxMediaClock.sample(l,2.5,8)).toMatchObject({time:2,phase:.5,frame:20,frames:40,play:false});
  expect(fxMediaClock.sample(l,12,8)).toMatchObject({time:2.95,phase:1,frame:39});
  const manual={...l,params:{...l.params,mode:1,progress:100}};
  expect(fxMediaClock.sample(manual,0,8)).toEqual(fxMediaClock.sample(manual,20,8));
 });
});
