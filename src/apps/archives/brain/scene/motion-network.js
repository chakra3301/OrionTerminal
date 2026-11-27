/* Approved spatial renderer; callers supply the real archive graph. */
import * as THREE from 'three';
import {AtlasForms} from './atlas-forms.js';
import {driftGLSL,driftInto} from './ambient-motion.js';
import {buildActivityLights,updateActivityLights} from './activity-lights.js';
import { NetworkPhysics } from './network-physics.js';
import { NETWORK_STYLES, NETWORK_MODES, appearanceSettings } from './network-appearance.js';
const reducedMotion=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const smooth=x=>x*x*x*(x*(x*6-15)+10);
export function buildMotionNetwork(recipe){
  const scene=new THREE.Scene(),root=new THREE.Group();scene.background=new THREE.Color('#f4f4f1');scene.add(root);
  const m={index:4,scene,root,controls:[],meshes:[],instances:[],paths:[],signals:[],baseDistance:16.8,deformKey:'',stats:{},clock:0,lastT:null,holdUntil:0,auto:true};
  const {points,radii,links,centers}=recipe;
  m.baseDistance=recipe.baseDistance||16.8;
  const uniforms={time:{value:0},focus:{value:16.8},viewportHeight:{value:900},lensScale:{value:1},focalLength:{value:1/Math.tan(THREE.MathUtils.degToRad(22))},
    nodeRim:{value:V()},nodeCenter:{value:V()},edgeInk:{value:V()},edgeAlpha:{value:new THREE.Vector2()},
    nodeOpacity:{value:.82},radiusScale:{value:1},radiusFloor:{value:0},defocus:{value:1},colourMix:{value:0},edgeColourMix:{value:0},satin:{value:0},
    palette:{value:Array.from({length:8},()=>V())},fibreInk:{value:V()},fibreBody:{value:V()},fibreWidth:{value:1.25},viewportWidth:{value:900},ambientStrength:{value:1},signalInk:{value:V()}};
  const vertexBase=`uniform float time,focus,viewportHeight,focalLength,lensScale; uniform vec3 palette[8]; attribute float emphasis,category; varying float depth,vEmphasis; varying vec3 groupInk; ${driftGLSL}`;
  const pointMat=new THREE.ShaderMaterial({uniforms,transparent:true,depthWrite:false,depthTest:false,toneMapped:false,
    vertexShader:vertexBase+`
    uniform float radiusScale,radiusFloor,defocus; attribute float radius; varying float core,blur,total;
    void main(){vEmphasis=emphasis;groupInk=palette[int(category)];vec4 mv=modelViewMatrix*vec4(drift(position),1.);depth=-mv.z;
      core=max(.85,2.*(radius*radiusScale+radiusFloor)*viewportHeight*focalLength/depth);
      blur=min(25.*lensScale,abs(depth-focus)/max(depth,.1)*18.*lensScale)*defocus;
      total=core+blur*4.;gl_PointSize=total;gl_Position=projectionMatrix*mv;}
    `,
    fragmentShader:`precision highp float;varying float depth,core,blur,total,vEmphasis;varying vec3 groupInk;
    uniform vec3 nodeRim,nodeCenter;uniform float nodeOpacity,colourMix,satin;
    void main(){float r=length(gl_PointCoord-.5)*total;float radius=core*.5;
      float sigma=max(.32,blur*.82);float edge=1.-smoothstep(radius-sigma,radius+sigma,r);
      float area=pow(core/(core+blur*1.35),.68);float alpha=edge*area*nodeOpacity;
      float sphere=sqrt(max(0.,1.-pow(r/max(radius,.01),2.)));
      vec3 ink=mix(nodeRim,nodeCenter,sphere);
      vec2 xy=(gl_PointCoord-.5)*total/max(radius,.01);vec3 normal=normalize(vec3(xy,sphere));
      float diffuse=max(0.,dot(normal,normalize(vec3(-.45,.55,1.))));
      float spec=pow(max(0.,dot(normal,normalize(vec3(-.32,.42,1.)))),28.);
      vec3 bead=groupInk*(.43+.57*diffuse)+vec3(spec*.27);
      ink=mix(ink,bead,colourMix);ink+=vec3(spec*.12*satin*(1.-colourMix));float fog=smoothstep(23.,37.,depth);
      alpha*=(1.-fog*.93)*vEmphasis;if(alpha<.003)discard;gl_FragColor=vec4(ink,alpha);}
    `});
  const edgeMat=new THREE.ShaderMaterial({uniforms,transparent:true,depthWrite:false,depthTest:false,toneMapped:false,
    vertexShader:vertexBase+`void main(){vEmphasis=emphasis;groupInk=palette[int(category)];vec4 mv=modelViewMatrix*vec4(drift(position),1.);depth=-mv.z;gl_Position=projectionMatrix*mv;}`,
    fragmentShader:`precision highp float;uniform float focus,edgeColourMix;uniform vec3 edgeInk;uniform vec2 edgeAlpha;varying float depth,vEmphasis;varying vec3 groupInk;
    void main(){float coc=abs(depth-focus)/max(depth,.1);float sharp=exp(-coc*coc*100.);
      float alpha=mix(edgeAlpha.x,edgeAlpha.y,sharp)*(1.-smoothstep(23.,37.,depth));gl_FragColor=vec4(mix(edgeInk,groupInk,edgeColourMix),alpha*vEmphasis);}`});
  m.physics=new NetworkPhysics(points,links,radii);
  m.forms=new AtlasForms(m.physics);
  const position=new THREE.BufferAttribute(m.physics.display,3).setUsage(THREE.DynamicDrawUsage);
  const emphasis=new THREE.BufferAttribute(new Float32Array(points.length).fill(1),1).setUsage(THREE.DynamicDrawUsage);
  const category=new THREE.Float32BufferAttribute(points.map((_,i)=>recipe?.groups?.[i]??i%8),1);
  const pointG=new THREE.BufferGeometry();pointG.setAttribute('position',position);pointG.setAttribute('emphasis',emphasis);pointG.setAttribute('radius',new THREE.Float32BufferAttribute(radii,1));
  const lineG=new THREE.BufferGeometry();lineG.setAttribute('position',position);lineG.setAttribute('emphasis',emphasis);lineG.setIndex(links.flat());
  pointG.setAttribute('category',category);lineG.setAttribute('category',category);
  const cloud=new THREE.Points(pointG,pointMat),lines=new THREE.LineSegments(lineG,edgeMat);lines.renderOrder=0;cloud.renderOrder=1;
  for(const mesh of [lines,cloud]){root.add(mesh);mesh.frustumCulled=false;m.meshes.push(mesh);}
  m.controls=points;m.uniforms=uniforms;m.points=points;m.radii=radii;m.links=links;m.positionAttribute=position;m.emphasisAttribute=emphasis;m.lines=lines;
  buildActivityLights(m);
  setNetworkAppearance(m,'atlas','light');
  m.hover=-1;m.selected=-1;m.focusId=-1;m.focusKey=-2;m.physicsT=null;m.gesture=false;m.pan=V();m.targetValue=null;
  m.stats={nodes:points.length,interactiveNodes:points.length,connections:links.length,clusters:centers.length,singleLinePerConnection:true,selectiveFocus:true,cameraOrbitRadiansPerSecond:.04,realPhysics:true};
  m.route=recipe?.route||[V(.5,.2,0),V(2,1.2,-1.3),V(1.8,-1.8,1.6),V(-2,-1,-1.2)];
  return m;
}
export function setNetworkAppearance(m,style,mode,colours=null){
  if(!NETWORK_STYLES.some(s=>s.id===style)||!NETWORK_MODES.includes(mode))throw new Error('Unknown Brain appearance');
  const s=appearanceSettings(style,mode,colours);m.appearance={style,mode};m.customColours=colours;m.appearanceSettings=s;m.scene.background.set(s.background);
  m.uniforms.ambientStrength.value=style==='atlas'&&!reducedMotion?.matches?1:0;
  m.uniforms.signalInk.value.fromArray(colours?s.nodeCenter:mode==='dark'?[.61,.80,.90]:[.25,.38,.43]);
  for(const name of ['nodeRim','nodeCenter','edgeInk','fibreInk','fibreBody'])m.uniforms[name].value.fromArray(s[name]);
  m.uniforms.edgeAlpha.value.fromArray(s.edgeAlpha);s.palette.forEach((p,i)=>m.uniforms.palette.value[i].fromArray(p));
  for(const name of ['nodeOpacity','radiusScale','radiusFloor','defocus','colourMix','edgeColourMix','satin','fibreWidth'])m.uniforms[name].value=s[name];
  m.lines.visible=style==='atlas';m.meshes[1].visible=style==='atlas';
}
// Exact critically damped response preserves velocity when a gesture interrupts travel.
function spring(value,target,velocity,omega,dt){const d=value-target,e=Math.exp(-omega*dt),a=(velocity+omega*d)*dt;return[target+(d+a)*e,(velocity-omega*a)*e];}
export function updateMotionNetwork(m,t,preview){
  if(preview)return;
  const dt=m.physicsT===null?0:Math.max(0,Math.min(.05,t-m.physicsT));m.physicsT=t;
  m.uniforms.ambientStrength.value=m.appearance.style==='atlas'&&!reducedMotion?.matches?1:0;
  if(m.drag&&dt>0)holdNetworkDrag(m);
  const formed=m.appearance.style==='atlas'&&m.forms?.advance(dt,{held:m.gesture||m.hover>=0||m.focusId>=0||(!m.forms?.transition&&performance.now()<m.holdUntil),autoHeld:!!m.settingsOpen,reduced:reducedMotion?.matches||false});
  if(m.physics.advance(dt)||formed)m.positionAttribute.needsUpdate=true;
  const focus=m.hover>=0?m.hover:m.selected;
  if(focus!==m.focusKey){
    m.emphasisAttribute.array.fill(focus>=0?.16:1);
    if(focus>=0){m.emphasisAttribute.array[focus]=1;for(const i of m.physics.neighbors[focus])m.emphasisAttribute.array[i]=1;}
    m.emphasisAttribute.needsUpdate=true;m.focusKey=focus;
  }
  updateActivityLights(m,dt,reducedMotion?.matches||m.appearance.style!=='atlas');
}
export function positionMotionCamera(m,camera,cam,t,w,h,preview,paused=false){
  let delta=0;
  if(preview)m.sampleTime=t;
  else{const dt=m.lastT===null?0:Math.max(0,Math.min(.05,t-m.lastT));m.lastT=t;delta=dt;if(m.auto&&!m.gesture&&m.hover<0&&m.focusId<0&&performance.now()>m.holdUntil)m.clock+=dt;m.sampleTime=m.clock;}
  if(!m.nav)m.nav={rx:cam.rx,ry:cam.ry,lz:Math.log(cam.zoom),vx:0,vy:0,vz:0};
  const nav=preview?{rx:cam.rx,ry:cam.ry,lz:Math.log(cam.zoom)}:m.nav;
  if(paused&&!preview&&!m.drag){nav.rx=cam.rx;nav.ry=cam.ry;nav.lz=Math.log(cam.zoom);nav.vx=nav.vy=nav.vz=0;}
  else if(!preview&&!m.drag){
    // While paused, direct controls still work without introducing ambient motion.
    const dt=delta||1/60;
    [nav.rx,nav.vx]=spring(nav.rx,cam.rx,nav.vx,14,dt);
    [nav.ry,nav.vy]=spring(nav.ry,cam.ry,nav.vy,14,dt);
    [nav.lz,nav.vz]=spring(nav.lz,Math.log(cam.zoom),nav.vz,12,dt);
  }
  const time=m.sampleTime,segment=time/8,idx=Math.floor(segment)%m.route.length,phase=segment%1;
  const desired=m.route[idx].clone().lerp(m.route[(idx+1)%m.route.length],smooth(THREE.MathUtils.clamp((phase-.3)/.7,0,1)));
  if(m.focusId>=0)desired.fromArray(m.physics.display,m.focusId*3);
  desired.add(m.pan);
  if(!m.targetValue)m.targetValue=desired.clone();
  if(paused&&!preview&&!m.drag)m.targetValue.copy(desired);
  else if(!preview&&!m.drag)m.targetValue.lerp(desired,1-Math.exp(-delta*7));
  const target=preview?desired:m.targetValue;
  const fit=Math.max(1,Math.pow(1/Math.max(.35,w/h),(m.recipe?.spec ? .8 : .55))),distance=m.baseDistance*fit/Math.exp(nav.lz)*(1+Math.sin(time*.085)*.025);
  const pitch=THREE.MathUtils.clamp(.12+Math.sin(time*.06)*.04+nav.rx+.24,-1.4,1.4),yaw=.93+time*.04+nav.ry-.38;
  camera.position.copy(target).add(V(Math.sin(yaw)*Math.cos(pitch)*distance,Math.sin(pitch)*distance,Math.cos(yaw)*Math.cos(pitch)*distance));
  camera.lookAt(target);camera.updateMatrixWorld();
  m.uniforms.time.value=t;m.uniforms.focus.value=distance;m.uniforms.viewportHeight.value=h;
  m.uniforms.lensScale.value=Math.max(.7,h/900);
  m.uniforms.viewportWidth.value=w;
  if(!preview)m.lastCamera=camera.clone();
  m.cameraState={time,position:camera.position.toArray(),target:target.toArray(),focus:distance,yaw,pitch,auto:m.auto,held:m.gesture||m.hover>=0||m.focusId>=0||performance.now()<m.holdUntil};
}
export function animatedPoint(p,t,strength=0,out=p.clone()){return driftInto(out,p.x,p.y,p.z,t,strength);}
export function resetNetwork(m){m.physics.reset();m.positionAttribute.needsUpdate=true;m.physicsT=null;m.clock=0;m.lastT=null;m.holdUntil=0;m.nav=null;m.drag=null;m.gesture=false;m.pan.set(0,0,0);m.targetValue=null;m.hover=-1;m.selected=-1;m.focusId=-1;}
export function beginNetworkDrag(m,index,x,y,w,h,cam){
  if(!m.lastCamera)return;
  if(m.nav){cam.rx=m.nav.rx;cam.ry=m.nav.ry;cam.zoom=Math.exp(m.nav.lz);m.nav.vx=m.nav.vy=m.nav.vz=0;}
  const camera=m.lastCamera.clone(),p=animatedPoint(V().fromArray(m.physics.display,index*3),m.uniforms.time.value,m.uniforms.ambientStrength.value);
  const ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2(x/w*2-1,1-y/h*2),camera);
  const plane=new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(V()),p),hit=ray.ray.intersectPlane(plane,V());
  if(!hit)return;
  m.drag={index,camera,plane,shown:p.clone(),offset:p.sub(hit),w,h};m.physics.grab(index);m.gesture=true;
}
export function moveNetworkDrag(m,x,y,now){
  if(!m.drag)return;const d=m.drag,ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2(x/d.w*2-1,1-y/d.h*2),d.camera);
  const hit=ray.ray.intersectPlane(d.plane,V());if(!hit)return;
  d.shown=hit.add(d.offset);const rest=invertDrift(m,d.shown);
  m.physics.move(rest.toArray(),now);m.positionAttribute.needsUpdate=true;
}
function invertDrift(m,shown){
  const rest=shown.clone(),sample=V();
  for(let i=0;i<6;i++)rest.add(sample.copy(shown).sub(animatedPoint(rest,m.uniforms.time.value,m.uniforms.ambientStrength.value)));
  return rest;
}
function holdNetworkDrag(m){
  if(!m.physics.pin)return;
  const rest=invertDrift(m,m.drag.shown);m.physics.pin.target=rest.toArray();
  const off=m.drag.index*3;
  for(let k=0;k<3;k++)m.physics.positions[off+k]=m.physics.previous[off+k]=m.physics.display[off+k]=m.physics.pin.target[k];
}
export function endNetworkDrag(m,carry=true){m.physics.release(carry,performance.now());m.drag=null;m.gesture=false;m.holdUntil=performance.now()+2000;}
