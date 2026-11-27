/** Persistent GPU state shared verbatim with standalone playback. Water uses
 * a fixed 120 Hz height/previous-height solver; color feedback stays per layer.
 * RGBA8 is deliberate: no float framebuffer extension is required in WebKit. */
export function createFxHistory(gl:WebGL2RenderingContext){
 type Target={tex:WebGLTexture;fbo:WebGLFramebuffer};
 type Entry={kind:string;pair:[Target,Target];index:number;time:number;accum:number;mouse:number[];motion:[number,number,number];trail:[number,number];w:number;h:number;delta:number;captured:boolean};
 const entries=new Map<string,Entry>();
 const vertex="#version 300 es\nlayout(location=0) in vec2 aPos;out vec2 vUv;void main(){vUv=aPos*.5+.5;gl_Position=vec4(aPos,0.,1.);}";
 const fragment=`#version 300 es
 precision highp float;uniform sampler2D previous;uniform vec2 resolution,mouse,oldMouse;uniform float damping,radius,strength,speed,impulse;in vec2 vUv;out vec4 result;
 float segment(vec2 p,vec2 a,vec2 b){vec2 v=b-a;return length(p-a-v*clamp(dot(p-a,v)/max(.000001,dot(v,v)),0.,1.));}
 void main(){vec2 d=1./resolution;vec2 state=texture(previous,vUv).rg;float h=state.r-.501960784,old=state.g-.501960784;
 float lap=texture(previous,vUv+vec2(d.x,0)).r+texture(previous,vUv-vec2(d.x,0)).r+texture(previous,vUv+vec2(0,d.y)).r+texture(previous,vUv-vec2(0,d.y)).r-4.*state.r;
 float next=(2.*h-old+lap*clamp(speed,.01,.48))*damping;
 float aspect=resolution.x/resolution.y,dist=segment(vUv*vec2(aspect,1.),oldMouse*vec2(aspect,1.),mouse*vec2(aspect,1.));
 next+=exp(-dist*dist/max(.00001,radius*radius))*strength*impulse;
 float edge=smoothstep(0.,.025,min(min(vUv.x,vUv.y),min(1.-vUv.x,1.-vUv.y)));result=vec4(clamp(next*edge,-.48,.48)+.501960784,state.r,0.,1.);}`;
 function shader(type:number,source:string){const s=gl.createShader(type)!;gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){const message=gl.getShaderInfoLog(s);gl.deleteShader(s);throw new Error(message||"Simulation shader failed");}return s;}
 let program:WebGLProgram|null=null;
 function waterProgram(){if(program)return program;program=gl.createProgram()!;const v=shader(gl.VERTEX_SHADER,vertex),f=shader(gl.FRAGMENT_SHADER,fragment);gl.attachShader(program,v);gl.attachShader(program,f);gl.linkProgram(program);gl.deleteShader(v);gl.deleteShader(f);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)||"Simulation link failed");return program;}
 function target(w:number,h:number,water:boolean):Target{const tex=gl.createTexture()!,fbo=gl.createFramebuffer()!;gl.bindTexture(gl.TEXTURE_2D,tex);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE){gl.deleteTexture(tex);gl.deleteFramebuffer(fbo);throw new Error("Simulation target allocation failed");}gl.clearColor(water?.5:0,water?.5:0,0,water?1:0);gl.clear(gl.COLOR_BUFFER_BIT);return {tex,fbo};}
 function drop(id:string){const e=entries.get(id);if(!e)return;for(const t of e.pair){gl.deleteTexture(t.tex);gl.deleteFramebuffer(t.fbo);}entries.delete(id);}
 function prepare(id:string,kind:string,time:number,mouse:number[],params:Record<string,unknown>,width:number,height:number,trackVelocity=false){
  const scale=kind==="water"?Math.min(1,512/Math.max(width,height)):1,w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));let e=entries.get(id);
  if(e&&(e.kind!==kind||e.w!==w||e.h!==h||time<e.time-.001)){drop(id);e=undefined;}
  if(!e){const first=target(w,h,kind==="water");let second:Target;try{second=target(w,h,kind==="water");}catch(error){gl.deleteTexture(first.tex);gl.deleteFramebuffer(first.fbo);throw error;}e={kind,pair:[first,second],index:0,time:time,accum:0,mouse:[...mouse],motion:[0,0,0],trail:[0,0],w,h,delta:0,captured:false};entries.set(id,e);}
  const dt=Math.max(0,Math.min(.1,time-e.time)),previousMouse=[...e.mouse];e.time=time;e.delta=dt;
  if(kind==="water"){
   const speedFactor=typeof params.speed==="number"?Math.max(0,Math.min(4,params.speed*2)):1;e.accum=Math.min(.1,e.accum+dt*speedFactor);const step=1/120,steps=Math.min(12,Math.floor(e.accum/step));e.accum-=steps*step;
   const p=waterProgram(),n=(key:string,fallback:number)=>typeof params[key]==="number"?params[key] as number:fallback;
   const movement=Math.min(1,Math.hypot(mouse[0]!-e.mouse[0]!,mouse[1]!-e.mouse[1]!)*40);
   for(let i=0;i<steps;i++){const input=e.pair[e.index]!,out=e.pair[1-e.index]!;gl.bindFramebuffer(gl.FRAMEBUFFER,out.fbo);gl.viewport(0,0,w,h);gl.useProgram(p);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,input.tex);gl.uniform1i(gl.getUniformLocation(p,"previous"),0);gl.uniform2f(gl.getUniformLocation(p,"resolution"),w,h);gl.uniform2fv(gl.getUniformLocation(p,"mouse"),mouse);gl.uniform2fv(gl.getUniformLocation(p,"oldMouse"),e.mouse);gl.uniform1f(gl.getUniformLocation(p,"damping"),Math.min(.9995,(.96+n("persistence",.8)*.039)*(.98+n("decay",.75)*.02/.75)));gl.uniform1f(gl.getUniformLocation(p,"speed"),Math.max(.01,Math.min(.48,n("propagation",.35)*(.75+(1.-n("viscosity",.5))*.5))));gl.uniform1f(gl.getUniformLocation(p,"radius"),n("radius",.025)*Math.pow(2,(n("scale",.6)-.6)*3));gl.uniform1f(gl.getUniformLocation(p,"strength"),n("strength",.25)*.18);gl.uniform1f(gl.getUniformLocation(p,"impulse"),movement/Math.max(1,steps));gl.drawArrays(gl.TRIANGLES,0,3);e.index=1-e.index;}
  }
  if(trackVelocity&&dt>0){
   // Smoothed velocity and elapsed time since the pointer was last moving.
   const dx=mouse[0]!-previousMouse[0]!,dy=mouse[1]!-previousMouse[1]!;
   const moving = Math.abs(dx) + Math.abs(dy) > .0001;
   const stillTime = e.motion[2];
   if (moving) {
    const aspect = w / h;
    const [vx, vy] = e.motion;
    const cross = (vy * dx - vx * dy) * aspect;
    const speedProduct = Math.hypot(vx * aspect, vy) * Math.hypot(dx * aspect, dy);
    const turn = cross / Math.max(.00005, speedProduct);
    e.trail[0] += (turn - e.trail[0]) * (1 - Math.exp(-dt * 24));
    e.trail[1] = Math.min(.3, (stillTime > .095 ? 0 : e.trail[1] + stillTime) + dt);
   }
   const blend=1-Math.exp(-dt*9);
   e.motion[0]+=(Math.max(-3,Math.min(3,dx/dt))-e.motion[0])*blend;
   e.motion[1]+=(Math.max(-3,Math.min(3,dy/dt))-e.motion[1])*blend;
   e.motion[2]=moving?0:Math.min(.2,stillTime+dt);
  }
  if(!trackVelocity||dt>0)e.mouse=[...mouse];
  return {texture:e.pair[e.index]!.tex,delta:dt,previousMouse,motion:e.motion,trail:e.trail,width:w,height:h};
 }
 function capture(id:string,output:WebGLFramebuffer){const e=entries.get(id);if(!e||e.kind==="water"||(e.captured&&e.delta===0))return;e.captured=true;gl.bindFramebuffer(gl.READ_FRAMEBUFFER,output);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,e.pair[e.index]!.fbo);gl.blitFramebuffer(0,0,e.w,e.h,0,0,e.w,e.h,gl.COLOR_BUFFER_BIT,gl.NEAREST);}
 function prune(ids:string[]){const keep=new Set(ids);for(const id of entries.keys())if(!keep.has(id))drop(id);}
 function dispose(){for(const id of entries.keys())drop(id);if(program)gl.deleteProgram(program);program=null;}
 return {prepare,capture,prune,dispose,bytes:()=>[...entries.values()].reduce((n,e)=>n+e.w*e.h*8,0)};
}
