import {describe,it,expect} from "vitest";
import {retimeEvents,eventStart,type FxEventClip} from "./fxEventClips";
const clip=(id:string,start:number,duration:number,delay=0):FxEventClip=>({layerId:"layer",eventId:id,event:{id,name:id,trigger:"time",start,duration,delay,channels:[]}});
describe("event retiming",()=>{
 it("moves a selection as a unit and keeps delays",()=>{const a=[clip("a",1,1,.5),clip("b",3,2)];const result=retimeEvents(a,9,"move",8);expect(result.map(c=>c.event.start)).toEqual([4,6]);expect(result[0]!.event.delay).toBe(.5);expect(a[0]!.event.start).toBe(1);});
 it("clamps the shared movement at zero",()=>expect(retimeEvents([clip("a",1,1),clip("b",3,1)],-4,"move",10).map(c=>c.event.start)).toEqual([0,2]));
 it("trims a start while preserving the end and delay",()=>{const e=retimeEvents([clip("a",1,2,.5)],1,"start",10)[0]!.event;expect(e.start).toBe(2);expect(e.duration).toBe(1);expect(eventStart(e)+e.duration).toBe(3.5);});
 it("scales durations, delays and spacing around the first onset",()=>{const r=retimeEvents([clip("a",1,1,.5),clip("b",3,1)],0,"scale",12,2);expect(eventStart(r[0]!.event)).toBe(1.5);expect(eventStart(r[1]!.event)).toBe(4.5);expect(r[0]!.event.delay).toBe(1);expect(r[0]!.event.duration).toBe(2);});
 it("keeps scale results inside the ruler",()=>{const r=retimeEvents([clip("a",1,2),clip("b",4,1)],0,"scale",6,5);expect(eventStart(r[1]!.event)+r[1]!.event.duration).toBeCloseTo(6);});
});
