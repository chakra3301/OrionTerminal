import { expect,it } from "vitest";
import { nativePaintColor,paintColorHex } from "./imageColors";
import { unbaked } from "./gradientMethod";
import { gradientPaintParams } from "./PresetPanels";
import { strokeParameters } from "./PaintToolOptions";

it("preserves native RGBA in strokes and refers to high-precision swatches by name for gradients",()=>{
  const foreground:[number,number,number,number]=[.123456,1.2,-.1,.75],background:[number,number,number,number]=[.2,.3,.4,.5];
  expect(paintColorHex(foreground,"#000000")).toBe("#1fff00");expect(nativePaintColor(foreground)).toEqual(foreground);
  expect(strokeParameters("paint.stroke",[[4,5]],12,.65,.42,foreground,1,85,{},false,null,null).color).toEqual(foreground);
  expect(gradientPaintParams({name:"Dynamic",stops:[[0,"foreground"],[1,"background"]],transparency:[]},foreground,background)).toEqual({stops:[[0,"foreground"],[1,"background"]],transparency:[]});
  expect(paintColorHex([NaN,0,0,1],"#123456")).toBe("#123456");expect(nativePaintColor([1,0,0])).toBeNull();
});

it("sends engine-compatible stops for live and pixel gradients, including the default perceptual blend",()=>{
  const foreground:[number,number,number,number]=[.2,.4,.6,1],background:[number,number,number,number]=[1,1,1,1];
  const gradient={name:"Dynamic",stops:[[0,"foreground"],[1,"background"]] as [number,string][],transparency:[[0,10],[1,95]] as [number,number][],midpoints:[.3]};
  const params=gradientPaintParams(gradient,foreground,background,"perceptual");
  expect(params.stops.every(([,color])=>/^#[\da-f]{6}$/i.test(color))).toBe(true);
  expect(params).not.toHaveProperty("midpoints");
  expect(params.transparency).toEqual(gradient.transparency);
  expect(unbaked(params.stops,true)).toEqual({method:"perceptual",midpoints:[.3],stops:[[0,"#336699"],[1,"#ffffff"]]});
  expect(gradientPaintParams(gradient,foreground,background,"classic")).toMatchObject({stops:gradient.stops,midpoints:[.3]});
  expect(gradientPaintParams(undefined,foreground,background,"classic")).toEqual({stops:gradient.stops});
  expect(gradientPaintParams(gradient,[2,.2,0,1],background,"linear")).toMatchObject({stops:gradient.stops});
});
