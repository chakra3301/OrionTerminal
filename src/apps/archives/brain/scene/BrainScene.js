import * as THREE from 'three';
import {buildMotionNetwork, setNetworkAppearance, updateMotionNetwork, positionMotionCamera, animatedPoint, beginNetworkDrag, moveNetworkDrag, endNetworkDrag, resetNetwork} from './motion-network.js';
import {drawOriginalBrain} from './original-brain.js';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export class BrainScene {
  constructor(canvas,recipe,callbacks){
    this.canvas=canvas;this.ctx=canvas.getContext('2d');this.recipe=recipe;this.callbacks=callbacks;
    this.model=buildMotionNetwork(recipe);this.camera=new THREE.PerspectiveCamera(44,1,.04,100);
    this.cam={rx:-.24,ry:.38,zoom:1};this.time=0;this.last=0;this.points=[];this.touches=new Map();this.listeners=[];
    this.media=matchMedia('(prefers-reduced-motion: reduce)');this.config={style:'atlas',mode:'dark',colours:null,paused:false,cameraTravel:true,autoForms:true,settingsOpen:false,selectedId:null,matches:null};
    this.fallback=false;this.appearanceKey='';this.formStatus='';
    try{
      this.renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'});
      this.renderer.outputColorSpace=THREE.SRGBColorSpace;
      this.listen(this.renderer.domElement,'webglcontextlost',e=>{e.preventDefault();this.fallback=true;this.callbacks.onFallback(true);});
      this.listen(this.renderer.domElement,'webglcontextrestored',()=>{this.fallback=false;this.callbacks.onFallback(false);});
    }catch{this.fallback=true;this.callbacks.onFallback(true);}
    this.resizeObserver=new ResizeObserver(()=>this.resize());this.resizeObserver.observe(canvas.parentElement);this.resize();this.bind();
    this.frame=this.frame.bind(this);this.raf=requestAnimationFrame(this.frame);
  }
  listen(target,type,handler,options){target.addEventListener(type,handler,options);this.listeners.push(()=>target.removeEventListener(type,handler,options));}
  resize(){
    this.cancel();const r=this.canvas.getBoundingClientRect();this.w=Math.max(1,r.width);this.h=Math.max(1,r.height);this.dpr=Math.min(devicePixelRatio||1,1.6);
    this.canvas.width=Math.round(this.w*this.dpr);this.canvas.height=Math.round(this.h*this.dpr);this.ctx.setTransform(this.dpr,0,0,this.dpr,0,0);
    this.renderer?.setSize(this.canvas.width,this.canvas.height,false);this.camera.aspect=this.w/this.h;this.camera.updateProjectionMatrix();
  }
  setVisible(visible){
    if(!visible){
      cancelAnimationFrame(this.raf);this.raf=null;this.last=0;this.cancel();
    }else if(this.raf===null){
      this.raf=requestAnimationFrame(this.frame);
    }
  }
  configure(config){
    this.config=config;const m=this.model;
    const key=JSON.stringify([config.style,config.mode,config.colours]);
    if(this.appearanceKey!==key){setNetworkAppearance(m,config.style,config.mode,config.colours);this.appearanceKey=key;}
    m.selected=this.recipe.ids.indexOf(config.selectedId);m.auto=config.cameraTravel&&!this.media.matches;m.settingsOpen=config.settingsOpen;m.forms.auto=config.autoForms;
  }
  setForm(id,instant=false){const m=this.model;m.forms.auto=false;m.forms.set(id,{instant:instant||this.config.paused||this.media.matches});m.positionAttribute.needsUpdate=true;m.holdUntil=performance.now()+2000;}
  reset(){this.cancel();resetNetwork(this.model);this.cam={rx:-.24,ry:.38,zoom:1};this.callbacks.onSelect(null);}
  frame(now){
    this.raf=requestAnimationFrame(this.frame);
    if(document.hidden){this.last=0;return;}
    const dt=this.last?clamp((now-this.last)/1000,0,.05):0;this.last=now;
    if(!this.config.paused)this.time+=dt;
    const m=this.model,reduced=this.media.matches;
    m.reduced=reduced;m.auto=this.config.cameraTravel&&!reduced;
    // Reduced motion also suppresses the legacy microscopic drift, without changing paused time.
    const t=reduced?0:this.time;
    positionMotionCamera(m,this.camera,this.cam,t,this.w,this.h,false,this.config.paused||reduced);
    m.uniforms.viewportHeight.value=this.canvas.height;m.uniforms.viewportWidth.value=this.canvas.width;m.uniforms.lensScale.value=Math.max(.7,this.h/900)*this.dpr;
    updateMotionNetwork(m,t,false);
    const focus=m.hover>=0?m.hover:m.selected,emphasis=m.emphasisAttribute.array;
    emphasis.fill(focus>=0?.16:1);if(focus>=0){emphasis[focus]=1;for(const i of m.physics.neighbors[focus])emphasis[i]=1;}
    if(this.config.matches)for(let i=0;i<emphasis.length;i++)if(!this.config.matches.has(this.recipe.ids[i]))emphasis[i]*=.16;
    m.emphasisAttribute.needsUpdate=true;
    const ctx=this.ctx;ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;ctx.fillStyle=m.appearanceSettings.background;ctx.fillRect(0,0,this.w,this.h);
    const projected=this.project(t);
    if(!this.fallback&&this.config.style==='atlas'){this.renderer.render(m.scene,this.camera);ctx.drawImage(this.renderer.domElement,0,0,this.w,this.h);}
    if(this.fallback||this.config.style==='studio')drawOriginalBrain(ctx,this.w,this.h,m,projected,t,this.cam.zoom,false);
    this.drawHover();
    const f=m.forms.diagnostics(),status=f.morphing?`Building ${f.target} · ${Math.round(f.progress*100)}%`:f.current;
    if(status!==this.formStatus){this.formStatus=status;this.callbacks.onFormState({...f,status});}
  }
  project(t){
    const m=this.model,world=new THREE.Vector3(),q=new THREE.Vector3(),a=m.physics.display;
    const focal=this.h/(2*Math.tan(THREE.MathUtils.degToRad(22))),matrix=this.camera.matrixWorldInverse.elements;
    for(let i=0;i<m.points.length;i++){
      world.fromArray(a,i*3);animatedPoint(world,t,m.uniforms.ambientStrength.value,world);q.copy(world).project(this.camera);
      const depth=-(matrix[2]*world.x+matrix[6]*world.y+matrix[10]*world.z+matrix[14]);
      const p=this.points[i]||(this.points[i]={});Object.assign(p,{x:(q.x+1)*this.w/2,y:(1-q.y)*this.h/2,viewDepth:depth,visible:q.z>-1&&q.z<1,radius:Math.max(.6,m.radii[i]*focal/depth),world:world.toArray()});
    }return this.points;
  }
  drawHover(){
    const i=this.model.hover,p=this.points[i];if(!p?.visible||this.pointer)return;
    const node=this.recipe.nodes[i],ctx=this.ctx,dark=this.config.mode==='dark';
    const text=node.label.length>36?node.label.slice(0,35)+'…':node.label;ctx.font='11px "JetBrains Mono", monospace';
    const suffix=' .'+node.type,w=Math.min(this.w-16,ctx.measureText(text+suffix).width+16),x=clamp(p.x+16,8,this.w-w-8),y=clamp(p.y-16,62,this.h-36);
    ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;ctx.fillStyle=this.model.appearanceSettings.background;ctx.fillRect(x,y,w,28);
    ctx.strokeStyle=dark?'rgba(225,235,230,.6)':'rgba(30,39,36,.5)';ctx.lineWidth=.6;ctx.strokeRect(Math.round(x)+.5,Math.round(y)+.5,Math.round(w),28);
    ctx.fillStyle=dark?'#e1ebe6':'#1e2724';ctx.textBaseline='middle';ctx.textAlign='left';ctx.fillText(text,x+8,y+14);
    ctx.globalAlpha=.5;ctx.fillText(suffix,x+8+ctx.measureText(text).width,y+14);ctx.globalAlpha=1;
  }
  hit(x,y,pad=7){let best=-1,score=Infinity;this.points.forEach((p,i)=>{if(!p.visible||p.viewDepth<.1)return;const r=clamp(p.radius,2,18),d=Math.hypot(x-p.x,y-p.y),s=Math.max(0,d-r)+p.viewDepth*.012;if(d<=r+pad&&s<score){best=i;score=s;}});return best;}
  xy(e){const r=this.canvas.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top};}
  pan(dx,dy){const distance=this.camera.position.distanceTo(this.model.targetValue||new THREE.Vector3()),scale=2*distance*Math.tan(THREE.MathUtils.degToRad(22))/this.h;this.model.pan.addScaledVector(new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld,0),-dx*scale).addScaledVector(new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld,1),dy*scale);}
  touchCenter(){const a=[...this.touches.values()];return{x:(a[0].x+a[1].x)/2,y:(a[0].y+a[1].y)/2,span:Math.max(12,Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y))};}
  cancel(){
    if(!this.model)return;endNetworkDrag(this.model,false);this.model.hover=-1;this.pointer=null;
    for(const id of this.touches.keys())if(this.canvas.hasPointerCapture(id))this.canvas.releasePointerCapture(id);this.touches.clear();
  }
  bind(){
    const c=this.canvas,m=this.model;
    this.listen(c,'pointerdown',e=>{
      if(![0,1,2].includes(e.button))return;e.preventDefault();c.focus({preventScroll:true});const {x,y}=this.xy(e);this.touches.set(e.pointerId,{x,y});c.setPointerCapture(e.pointerId);this.moved=false;
      if(this.touches.size>1){endNetworkDrag(m,false);this.pointer={mode:'pinch',node:-1,...this.touchCenter()};this.moved=true;}
      else{const pan=e.shiftKey||e.button!==0,node=pan?-1:this.hit(x,y,e.pointerType==='touch'?14:7);this.pointer={mode:pan?'pan':node>=0?'node':'orbit',node,x,y,sx:x,sy:y};if(node>=0)beginNetworkDrag(m,node,x,y,this.w,this.h,this.cam);m.hover=node;}
      m.gesture=true;c.style.cursor='grabbing';
    });
    this.listen(c,'pointermove',e=>{
      const {x,y}=this.xy(e),p=this.pointer;
      if(!this.touches.has(e.pointerId)){m.hover=this.hit(x,y);c.style.cursor=m.hover<0?'grab':'pointer';return;}
      this.touches.set(e.pointerId,{x,y});if(!p)return;
      if(this.touches.size>1){const n=this.touchCenter();this.cam.zoom=clamp(this.cam.zoom*n.span/p.span,.55,12);this.pan(n.x-p.x,n.y-p.y);Object.assign(p,n);this.moved=true;}
      else{const dx=x-p.x,dy=y-p.y;this.moved ||=Math.hypot(x-p.sx,y-p.sy)>4;
        if(p.mode==='node')moveNetworkDrag(m,x,y,performance.now());else if(p.mode==='pan')this.pan(dx,dy);else{this.cam.ry+=dx*.005;this.cam.rx=clamp(this.cam.rx+dy*.005,-1.5,1.5);}p.x=x;p.y=y;}
      m.holdUntil=performance.now()+2000;
    });
    const up=(e,cancel=false)=>{
      if(!this.touches.has(e.pointerId))return;const p=this.pointer;this.touches.delete(e.pointerId);if(p?.mode==='node')endNetworkDrag(m,!cancel&&this.moved);
      if(c.hasPointerCapture(e.pointerId))c.releasePointerCapture(e.pointerId);
      if(this.touches.size){const n=[...this.touches.values()][0];this.pointer={mode:'orbit',node:-1,...n,sx:n.x,sy:n.y};this.moved=true;return;}
      if(!cancel&&!this.moved)this.callbacks.onSelect(this.recipe.ids[p?.node]??null);
      this.pointer=null;m.gesture=false;m.holdUntil=performance.now()+2000;
      m.hover=cancel||e.pointerType==='touch'?-1:this.hit(...Object.values(this.xy(e)));c.style.cursor=m.hover<0?'grab':'pointer';
    };
    this.listen(c,'pointerup',e=>up(e));this.listen(c,'pointercancel',e=>up(e,true));this.listen(c,'lostpointercapture',e=>up(e,true));
    this.listen(c,'pointerleave',()=>{if(!this.pointer)m.hover=-1;});this.listen(c,'contextmenu',e=>e.preventDefault());
    this.listen(c,'dblclick',e=>{const {x,y}=this.xy(e),i=this.hit(x,y);if(i>=0)this.callbacks.onOpen(this.recipe.ids[i]);else this.reset();});
    this.listen(c,'wheel',e=>{e.preventDefault();m.holdUntil=performance.now()+2000;this.cam.zoom=clamp(this.cam.zoom*Math.exp(-e.deltaY*.0013),.55,12);},{passive:false});
    this.listen(c,'keydown',e=>{
      if(['ArrowRight','ArrowDown','ArrowLeft','ArrowUp'].includes(e.key)&&this.recipe.ids.length){e.preventDefault();const dir=['ArrowRight','ArrowDown'].includes(e.key)?1:-1,index=(Math.max(0,m.selected)+dir+this.recipe.ids.length)%this.recipe.ids.length;this.callbacks.onSelect(this.recipe.ids[index]);m.hover=index;}
      if(e.key==='Enter'&&m.selected>=0)this.callbacks.onOpen(this.recipe.ids[m.selected]);
      if(e.key==='Escape'){this.cancel();this.callbacks.onSelect(null);}
      if(e.key==='+'||e.key==='=')this.cam.zoom=clamp(this.cam.zoom*1.15,.55,12);if(e.key==='-')this.cam.zoom=clamp(this.cam.zoom/1.15,.55,12);
      if(e.key==='Home')this.reset();
    });
    this.listen(window,'blur',()=>this.cancel());this.listen(document,'visibilitychange',()=>{if(document.hidden)this.cancel();this.last=0;});
    this.listen(this.media,'change',()=>{this.cancel();this.model.physicsT=null;this.model.lastT=null;});
  }
  diagnostics(){const m=this.model;return{nodes:m.points.length,links:m.links.length,ids:this.recipe.ids,positions:Array.from(m.physics.display),points:this.points,activity:m.activity.diagnostics(),physics:m.physics.diagnostics(),forms:m.forms.diagnostics(),time:this.time,fallback:this.fallback,drawCalls:this.renderer?.info.render.calls,config:{...this.config,matches:this.config.matches?[...this.config.matches]:null}};}
  view(){return{cam:{...this.cam},pan:this.model.pan.toArray(),clock:this.model.clock};}
  restore(view,offsets){if(view){this.cam={...view.cam};this.model.pan.fromArray(view.pan);this.model.clock=view.clock;}const p=this.model.physics;offsets.forEach((offset,i)=>{for(let k=0;k<3;k++){p.positions[i*3+k]+=offset[k];p.previous[i*3+k]+=offset[k];p.display[i*3+k]+=offset[k];}});p.wake();this.model.positionAttribute.needsUpdate=true;}
  snapshot(){return this.recipe.ids.map((id,i)=>({id,base:Array.from(this.model.forms.base.slice(i*3,i*3+3)),offset:Array.from(this.model.physics.display.slice(i*3,i*3+3)).map((v,k)=>v-this.model.physics.rest[i*3+k])}));}
  dispose(){
    cancelAnimationFrame(this.raf);this.cancel();this.resizeObserver.disconnect();this.listeners.forEach(off=>off());
    const geometries=new Set(),materials=new Set();this.model.scene.traverse(o=>{if(o.geometry)geometries.add(o.geometry);if(o.material)for(const mat of Array.isArray(o.material)?o.material:[o.material])materials.add(mat);});
    geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());this.renderer?.dispose();this.renderer?.forceContextLoss();
  }
}
