import {describe,it,expect} from "vitest";
import {createFxSourcePainter,fxSourcePainter} from "./fxSourcePainter";
describe("portable source geometry",()=>{
 it("keeps old contain dimensions",()=>expect(fxSourcePainter.mediaBox({},1000,1000,2000,1000)).toMatchObject({w:1000,h:500,clip:false}));
 it("crops before fitting and clamps the crop to the image",()=>expect(fxSourcePainter.mediaBox({cropX:.5,cropW:1},1000,1000,2000,1000)).toMatchObject({sx:1000,sw:1000,w:1000,h:1000}));
 it("covers the frame without distorting media",()=>expect(fxSourcePainter.mediaBox({fit:1,frameWidth:.5,frameHeight:.8},1000,1000,2000,1000)).toMatchObject({w:1600,h:800,fw:500,fh:800,clip:true}));
 it("stretches only when explicitly requested",()=>expect(fxSourcePainter.mediaBox({fit:2,scale:.5},1000,800,2000,1000)).toMatchObject({w:500,h:400}));
 it("uses native dimensions for natural fit",()=>expect(fxSourcePainter.mediaBox({fit:3,scale:.5},1000,800,2000,1000)).toMatchObject({w:1000,h:500}));
 it("serializes without dependencies for the player",()=>{const player=Function(`return (${createFxSourcePainter.toString()})()` )() as ReturnType<typeof createFxSourcePainter>;expect(player.mediaBox({cropY:.2,cropH:.7,fit:1},800,600,640,480)).toEqual(fxSourcePainter.mediaBox({cropY:.2,cropH:.7,fit:1},800,600,640,480));});
});

it("skips unchanged media but detects added, removed and mutated source properties", () => {
  const p = { file: "data:image/png;base64,AAAA", point: [1, 2] };
  const saved = fxSourcePainter.snapshot(p);
  expect(fxSourcePainter.matches(undefined, p)).toBe(false);
  expect(fxSourcePainter.matches(saved, { point: [1, 2], file: p.file })).toBe(true);
  expect(fxSourcePainter.matches(saved, { ...p, opacity: .5 })).toBe(false);
  expect(fxSourcePainter.matches(saved, { file: p.file })).toBe(false);
  expect(fxSourcePainter.matches(saved, { ...p, file: "another image" })).toBe(false);
  p.point[1] = 3;
  expect(fxSourcePainter.matches(saved, p)).toBe(false);
});
