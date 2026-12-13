import type {FxLayer} from './fxModel';

export const PATH_DRAW_RENDER_VERSION = 4;

/** Shared by the editor and standalone player. Simulations use scene seconds. */
export function createFxSimulation(pathDrawVersion = PATH_DRAW_RENDER_VERSION){
 type Particle={x:number;y:number;z:number;vx:number;vy:number;vz:number;age:number;life:number;size:number;homeX:number;homeY:number;seed:number};
 type Cloth={x:number;y:number;z:number;px:number;py:number;pz:number;hx:number;hy:number};
 type Blob={id:number;x:number;y:number;w:number;h:number;age:number;missing:number};
 type Point=[number,number];
 type TrailPoint={x:number;y:number;time:number;start?:boolean};
 type State={kind:string;time:number;acc:number;seed:number;cursor:Point;particles:Particle[];cloth:Cloth[];blobs:Blob[];trail:TrailPoint[];pathHead?:Point;canvas?:HTMLCanvasElement;asset?:TexImageSource;mask?:ImageData;emitted:number;nextBlob:number;formationKey?:string;sprite?:{key:string;canvas:HTMLCanvasElement}};
 const states=new Map<string,State>(),fixed=1/120,grid=20;
 const n=(p:FxLayer['params'],k:string,d:number)=>typeof p[k]==='number'&&Number.isFinite(p[k])?p[k] as number:d;
 const clamp=(v:number,a=0,b=1)=>Math.max(a,Math.min(b,v));
 const pathLifetime=(p:FxLayer['params'])=>.08+clamp(n(p,'decay',.5))*1.52;
 function random(s:State){s.seed=(Math.imul(s.seed,1664525)+1013904223)>>>0;return s.seed/4294967296;}
 function init(l:FxLayer):State{let seed=2166136261;for(const c of l.id)seed=Math.imul(seed^c.charCodeAt(0),16777619);return{kind:l.effectId,time:0,acc:0,seed:seed>>>0,cursor:[.5,.5],particles:[],cloth:[],blobs:[],trail:[],emitted:0,nextBlob:1};}
 function home(s:State,l:FxLayer){const p=l.params,pos=Array.isArray(p.position)?p.position:[.5,.5],scale=n(p,'scale',.5),shape=n(p,'formationShape',0);let x=0,y=0;
  if(s.mask){for(let tries=0;tries<128;tries++){x=random(s);y=random(s);const i=(Math.floor(y*(s.mask.height-1))*s.mask.width+Math.floor(x*(s.mask.width-1)))*4;if(s.mask.data[i+3]!>30)break;}x=(x-.5)*scale;y=(y-.5)*scale;}
  else if(shape<.5){const a=random(s)*Math.PI*2,r=Math.sqrt(random(s))*scale*.5;x=Math.cos(a)*r;y=Math.sin(a)*r;}else{x=(random(s)-.5)*scale;y=(random(s)-.5)*scale;}
  return [Number(pos[0])+x,1-Number(pos[1])+y];
 }
 function spawn(s:State,l:FxLayer,mouse:[number,number],formation:boolean){const p=l.params,pos=Array.isArray(p.position)?p.position:[.5,.5],follow=n(p,'trackMouse',0),x=Number(pos[0])+(mouse[0]-.5)*follow,y=1-Number(pos[1])-(mouse[1]-.5)*follow,a=random(s)*Math.PI*2,spread=n(p,'spread',.5),velocity=.03+spread*.45,life=.2+n(p,'lifetime',.5)*9.8,h=formation?home(s,l):[x,y];
  const mode=n(p,'dynamics',0);s.particles.push({x:h[0]!,y:h[1]!,z:(random(s)-.5)*.5,vx:Math.cos(a)*velocity*(mode===1?.2:1),vy:Math.sin(a)*velocity*(mode===1?.2:1),vz:(random(s)-.5)*velocity,age:formation?0:random(s)*.03,life,size:.6+random(s)*.8,homeX:h[0]!,homeY:h[1]!,seed:random(s)});
 }
 function particles(s:State,l:FxLayer,mouse:[number,number],dt:number){const p=l.params,formation=l.effectId==='particleFormation',count=Math.round(clamp(n(p,'count',1000),1,6000)),pos=Array.isArray(p.position)?p.position:[.5,.5];
  if(s.particles.length>count)s.particles.length=count;
  if(formation){while(s.particles.length<count)spawn(s,l,mouse,true);}else{
   const movement=Math.hypot(mouse[0]-s.cursor[0],mouse[1]-s.cursor[1]);const rate=n(p,'emission',0)>.5?movement*200:n(p,'emissionRate',.5)*1500*dt;
   s.cursor=[...mouse];s.emitted+=rate;while(s.emitted>=1&&s.particles.length<count){spawn(s,l,mouse,false);s.emitted--;}
   s.emitted=Math.min(s.emitted,count);
  }
  const speed=n(p,'speed',.5)*2,t=dt*speed,turb=n(p,'turbulence',.15),gravity=n(p,'gravity',.1),attraction=n(p,'attraction',0),radius=Math.max(.005,n(p,'radius',.3)),strength=n(p,'strength',.5),force=n(p,'force',0),returnSpeed=n(p,'returnSpeed',.25),steering=n(p,'steering',.5),bounce=n(p,'bounce',.5);
  for(let i=s.particles.length-1;i>=0;i--){const q=s.particles[i]!;q.age+=t;if(!formation&&q.age>q.life){s.particles.splice(i,1);continue;}
   const mx=mouse[0]-q.x,my=1-mouse[1]-q.y,d=Math.hypot(mx,my),fall=Math.max(0,1-d/radius),fx=mx/Math.max(.001,d),fy=my/Math.max(.001,d);
   q.vx+=Math.sin(s.time*2+q.seed*70+q.y*11)*turb*t*.6;q.vy+=Math.cos(s.time*1.7+q.seed*90+q.x*13)*turb*t*.6;
   if(formation){const homeX=q.homeX+(mouse[0]-.5)*Math.max(n(p,'positionFollow',0),n(p,'trackMouse',0)),homeY=q.homeY-(mouse[1]-.5)*Math.max(n(p,'positionFollow',0),n(p,'trackMouse',0));q.vx+=(homeX-q.x)*returnSpeed*32*t;q.vy+=(homeY-q.y)*returnSpeed*32*t;if(force<1.5){q.vx+=fx*fall*strength*t*(force>.5?1:-1)*4;q.vy+=fy*fall*strength*t*(force>.5?1:-1)*4;}q.vx*=Math.exp(-(1+steering*12)*t);q.vy*=Math.exp(-(1+steering*12)*t);}
   else{const tx=Number(pos[0])-q.x,ty=1-Number(pos[1])-q.y;if(n(p,'gravityType',0)>.5){q.vx+=tx*gravity*t*2;q.vy+=ty*gravity*t*2;}else q.vy+=gravity*t*.7;
    q.vx+=tx*attraction*t*3;q.vy+=ty*attraction*t*3;if(n(p,'dynamics',0)>1.5){q.vx-=ty*t*1.5;q.vy+=tx*t*1.5;}q.vx*=Math.exp(-.25*t);q.vy*=Math.exp(-.25*t);
   }
   q.x+=q.vx*t;q.y+=q.vy*t;q.z+=q.vz*t;
   if(n(p,'keepInBounds',1)>.5){if(q.x<0||q.x>1){q.x=clamp(q.x);q.vx=-q.vx*bounce;}if(q.y<0||q.y>1){q.y=clamp(q.y);q.vy=-q.vy*bounce;}}
  }
 }
 function clothLayout(s:State,l:FxLayer){
  const p=l.params,modern=n(p,'renderVersion',1)>1.5;
  const size=modern?n(p,'size',.62)+.25:n(p,'size',.65);
  const pos=Array.isArray(p.position)?p.position:[.5,.5],x0=Number(pos[0]),y0=1-Number(pos[1]);
  const first=s.cloth[0];
  if(!first){
   for(let y=0;y<=grid;y++)for(let x=0;x<=grid;x++){
    const hx=x0+(x/grid-.5)*size,hy=y0+(y/grid-.5)*size;
    s.cloth.push({x:hx,y:hy,z:0,px:hx,py:hy,pz:0,hx,hy});
   }
  }else if(modern){
   const priorSize=s.cloth[grid]!.hx-first.hx;
   const dx=x0-size/2-first.hx,dy=y0-size/2-first.hy;
   if(Math.abs(size-priorSize)>1e-9||Math.abs(dx)>1e-9||Math.abs(dy)>1e-9){
    const scale=size/Math.max(.001,priorSize);
    for(let i=0;i<s.cloth.length;i++){
     const q=s.cloth[i]!,hx=x0+(i%(grid+1)/grid-.5)*size,hy=y0+(Math.floor(i/(grid+1))/grid-.5)*size;
     q.x=hx+(q.x-q.hx)*scale;q.px=hx+(q.px-q.hx)*scale;
     q.y=hy+(q.y-q.hy)*scale;q.py=hy+(q.py-q.hy)*scale;
     q.z*=scale;q.pz*=scale;q.hx=hx;q.hy=hy;
    }
   }
  }
  return {size,x0,y0,modern};
 }
 function cloth(s:State,l:FxLayer,mouse:[number,number],dt:number){
  const p=l.params,{size,x0,y0,modern}=clothLayout(s,l);
  if(modern&&dt===0)return;
  const wind=n(p,'wind',.4),weight=n(p,'weight',.5),damping=Math.exp(-n(p,'damping',.6)*dt*6),deformation=n(p,'deformation',.5),radius=Math.max(.01,n(p,'radius',.25)),strength=n(p,'strength',.5)*n(p,'trackMouse',0),pinned=n(p,'pinned',1)>.5;
  const axes=modern?n(p,'mouseAxes',0):0, smoothFolds=n(p,'renderVersion',1)>=3;
  const mx=axes===2?.5:mouse[0],my=axes===1?.5:1-mouse[1];
  const gravity=weight*(modern?.22:.4),windScale=modern?.55:1;
  const pointerScale=modern?.3:1;
  for(let i=0;i<s.cloth.length;i++){const q=s.cloth[i]!;
   if(!modern){q.hx=x0+(i%(grid+1)/grid-.5)*size;q.hy=y0+(Math.floor(i/(grid+1))/grid-.5)*size;}
   if(pinned&&i<=grid){q.x=q.px=q.hx;q.y=q.py=q.hy;q.z=q.pz=0;continue;}
   const vx=(q.x-q.px)*damping,vy=(q.y-q.py)*damping,vz=(q.z-q.pz)*damping;q.px=q.x;q.py=q.y;q.pz=q.z;
   const dx=q.x-mx,dy=q.y-my,d=Math.hypot(dx,dy);
   let falloff=Math.max(0,1-d/radius);
   if(smoothFolds)falloff*=falloff*(3-2*falloff);
   const f=falloff*strength*(n(p,'force',0)>.5?-1:1)*pointerScale;
   q.x+=vx+(dx/Math.max(d,.01)*f*3+(q.hx-q.x)*(pinned?.02:2))*dt*dt;
   q.y+=vy+(gravity+(q.hy-q.y)*(pinned?.02:2)+dy/Math.max(d,.01)*f*3)*dt*dt;
   q.z+=vz+(Math.sin(s.time*2.3+q.hx*8+q.hy*5)*wind*deformation*windScale+f*4-q.z*.2)*dt*dt;
  }
  const tension=.12+n(p,'tension',.5)*.8,rest=size/grid;
  const constrain=(a:number,b:number,target:number,stiffness=tension)=>{const A=s.cloth[a]!,B=s.cloth[b]!,dx=B.x-A.x,dy=B.y-A.y,dz=B.z-A.z,d=Math.max(1e-6,Math.hypot(dx,dy,dz)),f=(d-target)/d*.5*stiffness;if(!(pinned&&a<=grid)){A.x+=dx*f;A.y+=dy*f;A.z+=dz*f;}if(!(pinned&&b<=grid)){B.x-=dx*f;B.y-=dy*f;B.z-=dz*f;}};
  for(let iter=0;iter<6;iter++)for(let y=0;y<=grid;y++)for(let x=0;x<=grid;x++){const i=y*(grid+1)+x;if(x<grid)constrain(i,i+1,rest);if(y<grid)constrain(i,i+grid+1,rest);if(x<grid&&y<grid){constrain(i,i+grid+2,rest*Math.SQRT2);constrain(i+1,i+grid+1,rest*Math.SQRT2);}
   if(smoothFolds&&iter%2===0){
    const bend=tension*(.40-.28*deformation);
    if(x+2<=grid)constrain(i,i+2,2*rest,bend);
    if(y+2<=grid)constrain(i,i+2*(grid+1),2*rest,bend);
   }
  }
 }
 function stepPath(s:State,p:FxLayer['params'],time:number,target:Point|null,delta:number){
  const cutoff=time-pathLifetime(p),trail=s.trail;
  if(trail.length && trail.at(-1)!.time<=cutoff)trail.length=0;
  else {
   let first=0;
   while(first+1<trail.length && trail[first+1]!.time<=cutoff)first++;
   if(first)trail.splice(0,first);
  }
  if(!target){s.pathHead=undefined;return;}
  const previous=s.pathHead,momentum=clamp(n(p,'momentum',0));
  const follow=previous && momentum>0 ? 1-Math.exp(-clamp(delta,0,.1)/(.018+.22*momentum)) : 1;
  const x=previous ? previous[0]+(target[0]-previous[0])*follow : target[0];
  const y=previous ? previous[1]+(1-target[1]-previous[1])*follow : 1-target[1];
  if(previous && Math.hypot(x-previous[0],y-previous[1])<.00045)return;
  trail.push({x,y,time,start:!previous || !trail.length});
  if(trail.length>512)trail.shift();
  s.pathHead=[x,y];
 }
 type BrushPoint={x:number;y:number;radius:number;ink:number};
 function brushSegment(path:Path2D,a:BrushPoint,b:BrushPoint){
  const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);
  // Common tangents keep the stroke edges smooth even as the radius changes.
  if(length<=Math.abs(a.radius-b.radius)){
   const larger=a.radius>=b.radius?a:b;
   path.moveTo(larger.x+larger.radius,larger.y);
   path.arc(larger.x,larger.y,larger.radius,0,2*Math.PI);
  }else{
   const heading=Math.atan2(dy,dx),offset=Math.acos((a.radius-b.radius)/length);
   const left=heading-offset,right=heading+offset;
   path.moveTo(a.x+Math.cos(right)*a.radius,a.y+Math.sin(right)*a.radius);
   path.arc(a.x,a.y,a.radius,right,left+2*Math.PI);
   path.lineTo(b.x+Math.cos(left)*b.radius,b.y+Math.sin(left)*b.radius);
   path.arc(b.x,b.y,b.radius,left,right);
  }
  path.closePath();
 }
 function drawPath(ctx:CanvasRenderingContext2D,trail:TrailPoint[],time:number,w:number,h:number,p:FxLayer['params']){
  const radius=Math.min(w,h)*.085*clamp(n(p,'thickness',.5));
  if(trail.length<2 || radius===0)return;
  const lifetime=pathLifetime(p),cutoff=time-lifetime,taper=1-(1-clamp(n(p,'taper',.25)))**4;
  const fade=clamp(n(p,'trailFade',.25))*.65;
  const at=(q:TrailPoint):BrushPoint=>{
   const age=clamp((time-q.time)/lifetime);
   const remaining=fade>0 ? clamp((1-age)/fade) : 1;
   return {x:q.x*w,y:q.y*h,radius:radius*(1-taper*age),ink:Math.round(255*remaining*remaining*(3-2*remaining))};
  };
  const mix=(a:TrailPoint,b:TrailPoint,f:number):TrailPoint=>({
   x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f,time:a.time+(b.time-a.time)*f,
  });
  const shade=(value:number)=>`rgb(${value},${value},${value})`;
  const solid=new Path2D();
  let fadePath=new Path2D(),fadeStart:BrushPoint|undefined,fadeEnd:BrushPoint|undefined;
  const fillFade=()=>{
   if(!fadeStart || !fadeEnd)return;
   const dx=fadeEnd.x-fadeStart.x,dy=fadeEnd.y-fadeStart.y,length=Math.hypot(dx,dy);
   if(length===0 || fadeStart.ink===fadeEnd.ink)ctx.fillStyle=shade(fadeEnd.ink);
   else {
    // End the ramp before the solid section's rounded join so it blends into the faded ink.
    const end=fadeEnd.ink===255?Math.max(.5,1-fadeEnd.radius/length):1;
    const gradient=ctx.createLinearGradient(fadeStart.x,fadeStart.y,fadeStart.x+dx*end,fadeStart.y+dy*end);
    gradient.addColorStop(0,shade(fadeStart.ink));gradient.addColorStop(1,shade(fadeEnd.ink));
    ctx.fillStyle=gradient;
   }
   ctx.fill(fadePath);
   fadePath=new Path2D();fadeStart=undefined;fadeEnd=undefined;
  };
  const connect=(a:BrushPoint,b:BrushPoint)=>{
   if(b.ink===0)return;
   if(a.ink===255 && b.ink===255){brushSegment(solid,a,b);return;}
   fadeStart??=a;fadeEnd=b;
   brushSegment(fadePath,a,b);
  };
  ctx.save();
  // Use an opaque coverage mask so folds in the stroke keep the same opacity.
  ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);
  ctx.globalCompositeOperation='lighten';
  let edge:BrushPoint|undefined;
  const append=(point:TrailPoint)=>{
   const next=at(point);
   if(edge)connect(edge,next);
   edge=next;
  };
  for(let i=0;i<trail.length;i++){
   const point=trail[i]!,before=trail[i-1],after=trail[i+1];
   if(point.start){fillFade();edge=undefined;}
   if(point.time<=cutoff)continue;
   const previous=point.start?undefined:before;
   const next=after?.start?undefined:after;
   if(previous && !edge)append(mix(previous,point,(cutoff-previous.time)/(point.time-previous.time)));
   if(previous && next){
    const entry=mix(point,previous,.25),exit=mix(point,next,.25);
    const samples=clamp(Math.ceil(Math.hypot((exit.x-entry.x)*w,(exit.y-entry.y)*h)/6),2,8);
    if(entry.time>cutoff)append(entry);
    for(let j=1;j<=samples;j++){
     const f=j/samples;
     const curve=mix(mix(entry,point,f),mix(point,exit,f),f);
     if(curve.time>cutoff)append(curve);
    }
   }else append(point);
  }
  fillFade();
  ctx.fillStyle='#fff';ctx.fill(solid);
  ctx.restore();
 }
 function step(layer:FxLayer,time:number,mouse:Point,delta:number,asset?:TexImageSource,pathPointer:Point|null=mouse){let s=states.get(layer.id);if(!s||s.kind!==layer.effectId||time<s.time-.001){s=init(layer);states.set(layer.id,s);}
  if(layer.effectId==='pathDraw' && n(layer.params,'renderVersion',1)>=pathDrawVersion){
   stepPath(s,layer.params,time,pathPointer,delta);
   s.time=time;
   return s;
  }
  const formation=layer.effectId==='particleFormation';
  const modern=layer.effectId.startsWith('particle')&&n(layer.params,'renderVersion',1)>=3;
  if(modern){
   const axes=n(layer.params,'mouseAxes',0);
   if(axes===1)mouse=[mouse[0],.5];
   if(axes===2)mouse=[.5,mouse[1]];
   if(formation&&!asset&&s.asset){s.asset=undefined;s.mask=undefined;s.particles=[];}
  }
  if((formation||(!modern&&layer.effectId==='particleEmission'))&&asset&&s.asset!==asset){s.asset=asset;const c=document.createElement('canvas');c.width=c.height=128;const ctx=c.getContext('2d',{willReadFrequently:true});try{ctx?.drawImage(asset as CanvasImageSource,0,0,128,128);s.mask=ctx?.getImageData(0,0,128,128);s.particles=[];}catch{s.mask=undefined;}}
  if(layer.effectId==='particleFormation'){const key=JSON.stringify([layer.params.position,layer.params.scale,layer.params.formationShape]);if(s.formationKey!==key){s.particles=[];s.formationKey=key;}if(!s.particles.length)particles(s,layer,mouse,0);}
  if(layer.effectId==='clothPhysics'&&(!s.cloth.length||n(layer.params,'renderVersion',1)>1.5))cloth(s,layer,mouse,0);
  const gap=Math.max(0,time-s.time);let elapsed=delta>0?Math.min(.1,delta):0;if(gap>.2)elapsed=Math.min(8,gap);s.acc+=elapsed;let steps=0;
  const origin=[...s.cursor],countSteps=Math.max(1,Math.floor(s.acc/fixed));while(s.acc>=fixed&&steps<960){const cursor:[number,number]=[origin[0]!+(mouse[0]-origin[0]!)*(steps+1)/countSteps,origin[1]!+(mouse[1]-origin[1]!)*(steps+1)/countSteps];s.time+=fixed;if(layer.effectId==='clothPhysics')cloth(s,layer,cursor,fixed*n(layer.params,'speed',.5)*2);else if(layer.effectId==='particleEmission'||layer.effectId==='particleFormation')particles(s,layer,cursor,fixed);s.acc-=fixed;steps++;}
  if(layer.effectId==='pathDraw'&&time>s.time-.01){const last=s.trail.at(-1);if(!last||Math.hypot(last.x-mouse[0],last.y-(1-mouse[1]))>.001)s.trail.push({x:mouse[0],y:1-mouse[1],time});const life=.1+n(layer.params,'decay',.5)*6;s.trail=s.trail.filter(q=>time-q.time<life).slice(-1024);}
  s.time=time;s.cursor=[...mouse];return s;
 }
 // The tracker runs synchronously, so all layers can share one work queue.
 let marks=new Uint8Array(0),queue=new Int32Array(0);
 function track(s:State,l:FxLayer,input:ImageData,dt:number){
  const {width:w,height:h,data}=input,p=l.params,threshold=n(p,'threshold',.5)*255;
  const boxes:Omit<Blob,'id'|'age'|'missing'>[]=[],max=Math.round(n(p,'maxBlobs',8));
  if(marks.length<w*h){marks=new Uint8Array(w*h);queue=new Int32Array(w*h);}
  for(let i=0,b=0;i<w*h;i++,b+=4){
   marks[i]=(.2126*data[b]!+.7152*data[b+1]!+.0722*data[b+2]!)*data[b+3]!/255>=threshold?1:0;
  }
  for(let start=0;start<w*h;start++){
   if(!marks[start])continue;
   marks[start]=0;
   let head=0,tail=1,minX=start%w,maxX=minX,minY=Math.floor(start/w),maxY=minY;
   queue[0]=start;
   while(head<tail){
    const i=queue[head++]!,x=i%w,y=Math.floor(i/w);
    minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
    if(x>0&&marks[i-1]){marks[i-1]=0;queue[tail++]=i-1;}
    if(x<w-1&&marks[i+1]){marks[i+1]=0;queue[tail++]=i+1;}
    if(y>0&&marks[i-w]){marks[i-w]=0;queue[tail++]=i-w;}
    if(y<h-1&&marks[i+w]){marks[i+w]=0;queue[tail++]=i+w;}
   }
   if(tail>=4)boxes.push({x:minX/w,y:1-(maxY+1)/h,w:(maxX-minX+1)/w,h:(maxY-minY+1)/h});
  }
  boxes.sort((a,b)=>b.w*b.h-a.w*a.h);const fresh=boxes.slice(0,max),used=new Set<number>(),smooth=1-Math.exp(-Math.max(.001,dt)/(n(p,'smoothing',.5)*.4+.001));
  const next:Blob[]=fresh.map(b=>{let old:Blob|undefined,best=.25;for(const c of s.blobs){const d=Math.hypot(c.x+c.w/2-b.x-b.w/2,c.y+c.h/2-b.y-b.h/2);if(!used.has(c.id)&&d<best){old=c;best=d;}}if(old){used.add(old.id);return{...old,x:old.x+(b.x-old.x)*smooth,y:old.y+(b.y-old.y)*smooth,w:old.w+(b.w-old.w)*smooth,h:old.h+(b.h-old.h)*smooth,age:old.age+dt,missing:0};}return{...b,id:s.nextBlob++,age:0,missing:0};});
  for(const b of s.blobs)if(!used.has(b.id)&&b.missing+dt<n(p,'persistence',.25)*2)next.push({...b,missing:b.missing+dt});s.blobs=next.slice(0,max);
 }
 // A single lit sprite replaces a gradient or three shaded faces for every particle.
 function litSprite(s:State,shape:number,color:string,light:number){
  const key=shape+':'+color+':'+light;
  if(s.sprite?.key===key)return s.sprite.canvas;
  const canvas=s.sprite?.canvas??document.createElement('canvas');
  canvas.width=canvas.height=96;
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  ctx.fillStyle=color;
  if(shape===1){
   ctx.beginPath();
   ctx.moveTo(48,0);ctx.lineTo(96,23);ctx.lineTo(96,73);
   ctx.lineTo(48,96);ctx.lineTo(0,73);ctx.lineTo(0,23);ctx.closePath();ctx.fill();
   ctx.globalCompositeOperation='source-atop';
   ctx.fillStyle='#fff';ctx.globalAlpha=.72*light;
   ctx.beginPath();ctx.moveTo(0,23);ctx.lineTo(48,46);ctx.lineTo(96,23);ctx.lineTo(96,0);ctx.lineTo(0,0);ctx.fill();
   ctx.fillStyle='#000';ctx.globalAlpha=.53*light;
   ctx.beginPath();ctx.moveTo(48,46);ctx.lineTo(96,23);ctx.lineTo(96,96);ctx.lineTo(48,96);ctx.fill();
  }else{
   ctx.beginPath();ctx.arc(48,48,48,0,2*Math.PI);ctx.fill();
   ctx.globalCompositeOperation='source-atop';
   const shade=ctx.createRadialGradient(31,26,0,48,48,48);
   shade.addColorStop(0,'#fff');shade.addColorStop(.24,'rgba(255,255,255,.35)');
   shade.addColorStop(.48,'rgba(255,255,255,0)');shade.addColorStop(.9,'rgba(0,0,0,.58)');
   shade.addColorStop(1,'rgba(0,0,0,.34)');
   ctx.fillStyle=shade;ctx.globalAlpha=light;ctx.fillRect(0,0,96,96);
  }
  s.sprite={key,canvas};
  return canvas;
 }
 function render(l:FxLayer,time:number,mouse:Point,delta:number,w:number,h:number,asset?:TexImageSource,input?:ImageData,pathPointer?:Point|null){const s=step(l,time,mouse,delta,asset,pathPointer),p=l.params;if(input)track(s,l,input,delta);const canvas=s.canvas??(s.canvas=document.createElement('canvas'));if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;const ctx=canvas.getContext('2d');if(!ctx)return canvas;ctx.clearRect(0,0,w,h);const color=String(p.color??'#dbe7ee');ctx.fillStyle=ctx.strokeStyle=color;
  if(l.effectId.startsWith('particle')){const shape=n(p,'shape',0),size=n(p,'size',.025)*Math.min(w,h),blur=n(p,'motionBlur',0),lighting=n(p,'lighting',.5);ctx.globalAlpha=n(p,'alpha',1);
   const sprite=(shape===1||shape===2)&&n(p,'renderVersion',1)>=3?litSprite(s,shape,color,clamp(lighting)):undefined;
   for(const q of [...s.particles].sort((a,b)=>a.z-b.z)){const perspective=1/Math.max(.45,1-q.z*.5),x=(.5+(q.x-.5)*perspective)*w,y=(.5+(q.y-.5)*perspective)*h,r=Math.max(.4,size*q.size*.5*perspective),fade=l.effectId==='particleFormation'?1:Math.sin(Math.PI*clamp(q.age/q.life))**.5;ctx.globalAlpha=fade*n(p,'alpha',1);ctx.fillStyle=color;ctx.beginPath();if(sprite)ctx.drawImage(sprite,x-r,y-r,r*2,r*2);else if(shape===0)ctx.rect(x-r,y-r,r*2,r*2);else if(shape===1){ctx.moveTo(x,y-r);ctx.lineTo(x+r,y-r*.4);ctx.lineTo(x+r,y+r*.6);ctx.lineTo(x,y+r);ctx.lineTo(x-r,y+r*.4);ctx.lineTo(x-r,y-r*.6);ctx.closePath();}else if(shape===2||shape===3){const grad=ctx.createRadialGradient(x-r*.3,y-r*.4,0,x,y,r*(shape===3?2:1));grad.addColorStop(0,shape===2&&lighting>.1?'#fff':color);grad.addColorStop(.4,color);grad.addColorStop(1,shape===3?'transparent':color);ctx.fillStyle=grad;ctx.arc(x,y,r*(shape===3?2:1),0,Math.PI*2);}else if(shape===4){ctx.moveTo(x,y);ctx.lineTo(x-q.vx*w*.08-r,y-q.vy*h*.08-r);ctx.lineWidth=Math.max(1,r);ctx.stroke();}else if(shape===5){ctx.font=`${Math.max(5,r*2)}px monospace`;ctx.fillText('01+#*'[Math.floor(q.seed*5)]!,x,y);}else if(shape===7&&asset){ctx.drawImage(asset as CanvasImageSource,x-r,y-r,r*2,r*2);}else{ctx.moveTo(x,y-r);ctx.lineTo(x+r,y+r);ctx.lineTo(x-r,y+r);ctx.closePath();}ctx.fill();if(blur>0){ctx.strokeStyle=color;ctx.lineWidth=Math.max(.5,r);ctx.globalAlpha*=blur*.4;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-q.vx*w*blur*.2,y-q.vy*h*blur*.2);ctx.stroke();}}
  }else if(l.effectId==='clothPhysics'){
   const modern=n(p,'renderVersion',1)>1.5;
   const mode=n(p,'mode',1),light=Array.isArray(p.lightPosition)?p.lightPosition:[.25,.75],lighting=n(p,'lighting',.5),rough=n(p,'roughness',.5);
   const lx=Number(light[0])-.5,ly=modern?Number(light[1])-.5:.5-Number(light[1]),lz=modern?.85:1;
   const lightLength=modern?Math.hypot(lx,ly,lz):1;
   const left=s.cloth[0]!.hx,right=s.cloth[grid]!.hx;
   const centerY=(s.cloth[0]!.hy+s.cloth.at(-1)!.hy)/2;
   const project=(q:Cloth)=>{
    const across=(q.hx-left)/Math.max(.001,right-left);
    const hang=modern?(.02+(q.hy-centerY)*.03+across*(1-across)*.072):0;
    return [(q.x+(q.x-.5)*q.z*.3)*w,(q.y+(q.y-.5)*q.z*.3+hang)*h];
   };
   for(let y=grid-1;y>=0;y--)for(let x=0;x<grid;x++){const i=y*(grid+1)+x;for(const ids of [[i,i+1,i+grid+1],[i+1,i+grid+2,i+grid+1]]){const a=s.cloth[ids[0]!]!,b=s.cloth[ids[1]!]!,c=s.cloth[ids[2]!]!,A=project(a),B=project(b),C=project(c);ctx.beginPath();ctx.moveTo(A[0]!,A[1]!);ctx.lineTo(B[0]!,B[1]!);ctx.lineTo(C[0]!,C[1]!);ctx.closePath();
    if(mode===2){ctx.lineWidth=.5;ctx.globalAlpha=.7;ctx.stroke();continue;}
    const ux=b.x-a.x,uy=b.y-a.y,uz=b.z-a.z,vx=c.x-a.x,vy=c.y-a.y,vz=c.z-a.z,nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx,len=Math.max(.00001,Math.hypot(nx,ny,nz));
    const lit=clamp((nx*lx+ny*ly+nz*lz)/(len*lightLength)),shade=modern?lit:.3+.7*lit;
    if(mode===0&&asset){ctx.save();ctx.clip();const pts=ids.map(j=>[(j%(grid+1))/grid,Math.floor(j/(grid+1))/grid]);const u0=pts[0]![0]!,v0=pts[0]![1]!,u1=pts[1]![0]!,v1=pts[1]![1]!,u2=pts[2]![0]!,v2=pts[2]![1]!,den=(u1-u0)*(v2-v0)-(v1-v0)*(u2-u0);const aa=((B[0]!-A[0]!)*(v2-v0)-(C[0]!-A[0]!)*(v1-v0))/den,bb=((B[1]!-A[1]!)*(v2-v0)-(C[1]!-A[1]!)*(v1-v0))/den,cc=((C[0]!-A[0]!)*(u1-u0)-(B[0]!-A[0]!)*(u2-u0))/den,dd=((C[1]!-A[1]!)*(u1-u0)-(B[1]!-A[1]!)*(u2-u0))/den;ctx.transform(aa,bb,cc,dd,A[0]!-aa*u0-cc*v0,A[1]!-bb*u0-dd*v0);ctx.drawImage(asset as CanvasImageSource,0,0,1,1);ctx.restore();}
    else {ctx.globalAlpha=1;ctx.fillStyle=mode===3?`rgb(${Math.round((nx/len*.5+.5)*255)},${Math.round((ny/len*.5+.5)*255)},${Math.round((nz/len*.5+.5)*255)})`:color;ctx.fill();}if(mode===3)continue;ctx.save();ctx.globalAlpha=lighting*(1-shade)*(modern?.88:.7);ctx.fillStyle='#000';ctx.fill();ctx.globalAlpha=lighting*Math.pow(lit,(modern?8:2)+(1-rough)*30)*(modern?.24:.35);ctx.fillStyle='#fff';ctx.fill();ctx.restore();
   }}
  }else if(l.effectId==='pathDraw' && n(p,'renderVersion',1)>=pathDrawVersion){
   drawPath(ctx,s.trail,time,w,h,p);
  }else if(l.effectId==='pathDraw'){if(n(p,'renderVersion',1)>1.5&&s.trail.length===1){const q=s.trail[0]!;ctx.globalAlpha=n(p,'alpha',1);ctx.beginPath();ctx.arc(q.x*w,q.y*h,n(p,'thickness',.1)*Math.min(w,h)*.05,0,Math.PI*2);ctx.fill();}const life=.1+n(p,'decay',.5)*6;ctx.lineCap=ctx.lineJoin='round';for(let i=1;i<s.trail.length;i++){const a=s.trail[i-1]!,b=s.trail[i]!,f=clamp(1-(time-b.time)/life);ctx.globalAlpha=f**(.1+n(p,'trailFade',.5)*4)*n(p,'alpha',1);ctx.lineWidth=Math.max(.1,n(p,'thickness',.1)*Math.min(w,h)*.1*(1-n(p,'taper',.5)+f*n(p,'taper',.5)));ctx.beginPath();ctx.moveTo(a.x*w,a.y*h);ctx.lineTo(b.x*w,b.y*h);ctx.stroke();}}
  else if(l.effectId==='blobTracking'){const style=n(p,'style',0),fill=n(p,'fill',0),line=Math.max(.5,n(p,'lineWidth',.02)*10),size=n(p,'size',1),label=n(p,'label',1),connect=n(p,'connectors',0),maxDistance=n(p,'maxDistance',.5),stroke=n(p,'stroke',0);ctx.lineWidth=line;ctx.font=`${Math.max(8,n(p,'labelScale',.25)*32)}px monospace`;ctx.setLineDash(stroke===1?[6,4]:stroke===2?[1,3]:[]);
   for(const [index,b] of s.blobs.entries()){const x=(b.x+b.w/2)*w,y=(b.y+b.h/2)*h,bw=b.w*w*size,bh=b.h*h*size;ctx.globalAlpha=b.missing?Math.max(.1,1-b.missing/(n(p,'persistence',.25)*2)):1;ctx.save();if(style===3)ctx.setLineDash([6,4]);else if(style===4)ctx.setLineDash([1,3]);ctx.beginPath();if(style===1)ctx.ellipse(x,y,bw/2,bh/2,0,0,Math.PI*2);else if(style===2){ctx.moveTo(x-bw/2,y);ctx.lineTo(x+bw/2,y);ctx.moveTo(x,y-bh/2);ctx.lineTo(x,y+bh/2);}else if(style===6){const left=x-bw/2,top=y-bh/2,rx=bw*.2,ry=bh*.2;for(const [sx,sy]of [[0,0],[1,0],[0,1],[1,1]]){const ax=left+sx!*bw,ay=top+sy!*bh;ctx.moveTo(ax+(sx?-rx:rx),ay);ctx.lineTo(ax,ay);ctx.lineTo(ax,ay+(sy?-ry:ry));}}else if(style===7)ctx.arc(x,y,Math.max(1,Math.min(bw,bh)*.07),0,Math.PI*2);else if(style===8){const r=Math.max(2,Math.min(bw,bh)*.14);ctx.rect(x-r/2,y-r/2,r,r);}else if(style===9&&asset)ctx.drawImage(asset as CanvasImageSource,x-bw/2,y-bh/2,bw,bh);else{ctx.rect(x-bw/2,y-bh/2,bw,bh);if(style===5){ctx.moveTo(x-bw/2,y-bh/2);ctx.lineTo(x+bw/2,y+bh/2);ctx.moveTo(x+bw/2,y-bh/2);ctx.lineTo(x-bw/2,y+bh/2);}}ctx.stroke();if(style===7||style===8)ctx.fill();ctx.restore();if(fill){ctx.save();ctx.globalAlpha*=fill;ctx.fill();ctx.restore();}if(label)ctx.fillText(label===1?`${Math.round(b.w*w)}×${Math.round(b.h*h)}`:label===2?`#${b.id}`:`${Math.round(x)},${Math.round(y)}`,x-bw/2,y-bh/2-4);
    if(connect)for(const c of s.blobs){if((connect>=4?c!==s.blobs[(index+1)%s.blobs.length]:c.id<=b.id)||c.id===b.id||Math.hypot(c.x-b.x,c.y-b.y)>maxDistance)continue;const cx=(c.x+c.w/2)*w,cy=(c.y+c.h/2)*h;ctx.beginPath();ctx.moveTo(x,y);if(connect===2||connect===5)ctx.bezierCurveTo(x,cy,cx,y,cx,cy);else if(connect===3){ctx.lineTo(cx,y);ctx.lineTo(cx,cy);}else ctx.lineTo(cx,cy);ctx.stroke();}}
  }
  ctx.globalAlpha=1;ctx.setLineDash([]);return canvas;
 }
 return{grid,step,render,prune(ids:string[]){const keep=new Set(ids);for(const id of states.keys())if(!keep.has(id))states.delete(id);},dispose(){states.clear();},inspect(id:string){const s=states.get(id);return s?{particles:s.particles.map(q=>({...q})),cloth:s.cloth.map(q=>({...q})),blobs:s.blobs.map(q=>({...q})),time:s.time}:null;}};
}
