import type { FxLayer, FxParamSpec } from "./fxModel";

export const SOURCE_TRANSFORM_PARAMS: FxParamSpec[] = [
  { key: "scaleX", label: "Scale X", type: "number", min: 0.05, max: 4, step: 0.01, default: 1, section: "Transform" },
  { key: "scaleY", label: "Scale Y", type: "number", min: 0.05, max: 4, step: 0.01, default: 1, section: "Transform" },
  { key: "anchorX", label: "Origin X", type: "number", min: 0, max: 1, step: 0.01, default: 0.5, section: "Transform" },
  { key: "anchorY", label: "Origin Y", type: "number", min: 0, max: 1, step: 0.01, default: 0.5, section: "Transform" },
  { key: "flipX", label: "Flip horizontal", type: "boolean", default: 0, section: "Transform" },
  { key: "flipY", label: "Flip vertical", type: "boolean", default: 0, section: "Transform" },
];

export function sourceNumber(p: FxLayer["params"], key: string, fallback: number): number {
  const v = p[key];
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

export function sourceScale(p: FxLayer["params"]): [number, number] {
  return [sourceNumber(p, "scaleX", 1) * (p.flipX ? -1 : 1), sourceNumber(p, "scaleY", 1) * (p.flipY ? -1 : 1)];
}

export function placeSource(ctx: CanvasRenderingContext2D, p: FxLayer["params"], canvasW: number, canvasH: number): void {
  ctx.translate(sourceNumber(p, "x", 0.5) * canvasW, sourceNumber(p, "y", 0.5) * canvasH);
  ctx.rotate(sourceNumber(p, "rotation", 0) * Math.PI / 180);
  ctx.scale(...sourceScale(p));
}

export function sourceOrigin(p: FxLayer["params"], width: number, height: number): [number, number] {
  return [(0.5-sourceNumber(p, "anchorX", 0.5))*width, (0.5-sourceNumber(p, "anchorY", 0.5))*height];
}

export const MEDIA_FIT_PARAMS:FxParamSpec[]=[
 {key:"fit",label:"Fit",type:"select",default:0,options:[{value:0,label:"Contain"},{value:1,label:"Cover"},{value:2,label:"Stretch"},{value:3,label:"Natural size"}],section:"Frame"},
 {key:"frameWidth",label:"Frame width",type:"number",min:.01,max:3,step:.01,default:1,section:"Frame"},
 {key:"frameHeight",label:"Frame height",type:"number",min:.01,max:3,step:.01,default:1,section:"Frame"},
 ...(["X","Y","W","H"] as const).map(k=>({key:`crop${k}`,label:`Crop ${k}`,type:"number" as const,min:k==="W"||k==="H"?.001:0,max:1,step:.005,default:k==="W"||k==="H"?1:0,section:"Crop"})),
];
