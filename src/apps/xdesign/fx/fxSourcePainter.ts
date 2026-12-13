import type { FxLayer, FxParamValue } from "./fxModel";
/** Shared with the self-contained player; no module or application dependencies. */
export function createFxSourcePainter(){
 const number=(p:Record<string,FxParamValue>,k:string,d:number)=>typeof p[k]==="number"&&Number.isFinite(p[k])?p[k] as number:d;
 const fonts=["Space Grotesk","JetBrains Mono","system-ui","serif","monospace"];
 const fontFamily = (p: FxLayer["params"]) => String(p.fontFamily || fonts[Math.round(number(p, "font", 0))] || fonts[0]);
 // Serialized with the player. Compare source inputs before decoding SVG
 // or walking an embedded image string every frame. Vectors can be reused
 // by the animation engine, so keep copies of their last painted values.
 function snapshot(params: FxLayer["params"]) {
  const saved = { ...params };
  for (const key in saved) {
   const value = saved[key];
   if (Array.isArray(value)) saved[key] = value.slice();
  }
  return saved;
 }
 function matches(saved: FxLayer["params"] | undefined, current: FxLayer["params"]) {
  if (!saved) return false;
  for (const key in current) {
   const a = saved[key], b = current[key];
   if (a === b) continue;
   if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
   for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  }
  for (const key in saved) if (!(key in current)) return false;
  return true;
 }
 function mediaBox(p:FxLayer['params'],w:number,h:number,sw:number,sh:number){
  const cropX=Math.min(.999,Math.max(0,number(p,"cropX",0))),cropY=Math.min(.999,Math.max(0,number(p,"cropY",0)));
  const cropW=Math.min(1-cropX,Math.max(.001,number(p,"cropW",1))),cropH=Math.min(1-cropY,Math.max(.001,number(p,"cropH",1)));
  const fw=w*number(p,"frameWidth",1),fh=h*number(p,"frameHeight",1),mode=number(p,"fit",0),scale=number(p,"scale",1);
  const cw=sw*cropW,ch=sh*cropH;
  const fit=mode===1?Math.max(fw/cw,fh/ch):mode===3?1:Math.min(fw/cw,fh/ch);
  return {sx:sw*cropX,sy:sh*cropY,sw:cw,sh:ch,w:(mode===2?fw:cw*fit)*scale,h:(mode===2?fh:ch*fit)*scale,fw:fw*scale,fh:fh*scale,clip:mode===1};
 }
 function textBox(ctx:CanvasRenderingContext2D,p:FxLayer['params'],w:number,h:number){
  const size=number(p,"size",.14)*h,weight=number(p,"weight",600),family=fontFamily(p);
  const italic=p.italic?"italic ":"";ctx.font=`${italic}${weight} ${size}px "${family}", sans-serif`;
  const spacing=number(p,"letterSpacing",0)*size;
  if("letterSpacing" in ctx)(ctx as CanvasRenderingContext2D & {letterSpacing:string}).letterSpacing=`${spacing}px`;
  const lines=String(p.content??"").split(/\n|\\n/),lineH=size*number(p,"lineHeight",1.2);
  return {lines,size,lineH,w:Math.max(size,...lines.map(l=>ctx.measureText(l||" ").width)),h:lines.length*lineH,canvasW:w};
 }
 function bounds(ctx:CanvasRenderingContext2D,layer:FxLayer,w:number,h:number,sw=0,sh=0):[number,number,number,number]{
  const p=layer.params,n=(k:string,d:number)=>number(p,k,d);let bw=1,bh=1;
  if(layer.effectId==="srcShape"){bw=n("width",.4);bh=n("height",.4);}
  else if(layer.effectId==="srcText"){const b=textBox(ctx,p,w,h);bw=b.w/w;bh=b.h/h;}
  else if(sw&&sh){const b=mediaBox(p,w,h,sw,sh);bw=(b.clip?b.fw:b.w)/w;bh=(b.clip?b.fh:b.h)/h;}
  const sx=n("scaleX",1)*(p.flipX?-1:1),sy=n("scaleY",1)*(p.flipY?-1:1),r=n("rotation",0)*Math.PI/180,c=Math.cos(r),q=Math.sin(r),ar=w/h;
  const ox=(.5-n("anchorX",.5))*bw*sx,oy=(.5-n("anchorY",.5))*bh*sy,cx=n("x",.5)+ox*c-oy*q/ar,cy=n("y",.5)+ox*q*ar+oy*c;
  const ex=(Math.abs(bw*sx*c)+Math.abs(bh*sy*q/ar))*.5+n("strokeWidth",0),ey=(Math.abs(bw*sx*q*ar)+Math.abs(bh*sy*c))*.5+n("strokeWidth",0);
  const x=Math.max(-8,Math.floor(Math.min(0,cx-ex)*8)/8),y=Math.max(-8,Math.floor(Math.min(0,cy-ey)*8)/8),right=Math.min(9,Math.ceil(Math.max(1,cx+ex)*8)/8),bottom=Math.min(9,Math.ceil(Math.max(1,cy+ey)*8)/8);
  return [x,1-bottom,right-x,bottom-y];
 }
 function paint(ctx:CanvasRenderingContext2D,layer:FxLayer,w:number,h:number,media?:CanvasImageSource,mediaWidth=0,mediaHeight=0,view:[number,number,number,number]=[0,0,1,1]){
  const p=layer.params,n=(k:string,d:number)=>number(p,k,d),origin=(bw:number,bh:number)=>ctx.translate((.5-n("anchorX",.5))*bw,(.5-n("anchorY",.5))*bh);
  ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);ctx.save();ctx.scale(ctx.canvas.width/(w*view[2]),ctx.canvas.height/(h*view[3]));ctx.translate(-view[0]*w,-(1-view[1]-view[3])*h);ctx.translate(n("x",.5)*w,n("y",.5)*h);ctx.rotate(n("rotation",0)*Math.PI/180);ctx.scale(n("scaleX",1)*(p.flipX?-1:1),n("scaleY",1)*(p.flipY?-1:1));
  if(layer.effectId==="srcShape"){
   const bw=n("width",.4)*w,bh=n("height",.4)*h,r=n("radius",0)*Math.min(bw,bh)*.5,type=n("shape",0);
   origin(bw,bh);ctx.fillStyle=String(p.color??"#ffffff");ctx.beginPath();
   if(type===1)ctx.ellipse(0,0,bw/2,bh/2,0,0,Math.PI*2);
   else if(type===2||type===3){const count=Math.max(3,Math.round(n("sides",type===2?3:5))),points=type===3?count*2:count;for(let i=0;i<points;i++){const a=i/points*Math.PI*2-Math.PI/2,inner=type===3&&i%2===1?n("innerRadius",.45):1,x=Math.cos(a)*bw*.5*inner,y=Math.sin(a)*bh*.5*inner;if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);}ctx.closePath();}
   else ctx.roundRect(-bw/2,-bh/2,bw,bh,r);
   ctx.fill();if(n("strokeWidth",0)>0){ctx.lineWidth=n("strokeWidth",0)*Math.min(w,h);ctx.strokeStyle=String(p.stroke??"#ffffff");ctx.stroke();}
  }else if(layer.effectId==="srcText"){
   const b=textBox(ctx,p,w,h);origin(b.w,b.h);ctx.fillStyle=String(p.color??"#ffffff");ctx.textAlign=(["center","left","right"] as const)[Math.round(n("textAlign",0))]??"center";ctx.textBaseline="middle";
   const x=ctx.textAlign==="left"?-b.w/2:ctx.textAlign==="right"?b.w/2:0,y0=-(b.lines.length-1)*b.lineH/2;
   b.lines.forEach((line,i)=>{if(n("strokeWidth",0)>0){ctx.strokeStyle=String(p.stroke??"#000000");ctx.lineWidth=n("strokeWidth",0)*b.size;ctx.strokeText(line,x,y0+i*b.lineH);}ctx.fillText(line,x,y0+i*b.lineH);});
  }else if(media&&mediaWidth>0&&mediaHeight>0){
   const b=mediaBox(p,w,h,mediaWidth,mediaHeight);origin(b.clip?b.fw:b.w,b.clip?b.fh:b.h);
   if(b.clip){ctx.beginPath();ctx.rect(-b.fw/2,-b.fh/2,b.fw,b.fh);ctx.clip();}
   ctx.drawImage(media,b.sx,b.sy,b.sw,b.sh,-b.w/2,-b.h/2,b.w,b.h);
  }
  ctx.restore();
 }
 return {paint,mediaBox,textBox,bounds,fontFamily,snapshot,matches};
}
export const fxSourcePainter=createFxSourcePainter();
