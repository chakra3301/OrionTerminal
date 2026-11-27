import * as THREE from 'three';
import {sampleCrashSignal} from './jester-crash-signal.js';
import {makeConceptMotion} from './jester-concept-motion.js';
import {makeConceptProps} from './jester-concept-props.js';
import {makeJesterScreenEffects} from './jester-screen-effects.js';
const clamp=x=>THREE.MathUtils.clamp(x,0,1),smooth=(a,b,t)=>{const k=clamp((t-a)/(b-a));return k*k*(3-2*k);};
export const JESTER_CONCEPTS=[
 {id:'wall',name:'Break the fourth wall',short:'Screen break',description:'She steps up to you and punches through the screen. Glass hangs for a beat, then scatters into the Studio.',hit:1.72,transition:1.72,endAt:3.12,stages:[{clip:'Greeting',start:0,input:.5,output:1.9},{clip:'MixamoScreenStrike',start:1.4,input:0,blend:.18}]},
 {id:'crash',name:'Fake crash — Jester takes over',short:'Fake crash',description:'A cascade of failures. Jester seizes control, kicks through the screen and tears the broken interface into the Studio.',hit:3.48,transition:3.48,endAt:5.0,stages:[{clip:'Greeting',start:0,input:.5,output:2.4},{clip:'MixamoCardConjure',start:1.9,input:.8,output:1.6,blend:.2},{clip:'MixamoScreenKick',start:2.8,input:0,blend:.2}]},
 {id:'coins',name:'Rigged coin toss',short:'Coin storm',description:'One coin becomes a whole storm. Everything freezes. A final flick sends the coins straight at you.',hit:3.55,transition:3.55,endAt:4.35,stages:[{clip:'MixamoCardConjure',start:0,input:0,output:2.64},{clip:'MixamoScreenStrike',start:2.9,input:.1,blend:.15}]},
 {id:'steal',name:'Steals the screen',short:'Screen peel',description:'She grabs the room itself and pulls. The whole scene curls away like a sheet, with Jester carried off inside it.',hit:3.48,transition:3.48,endAt:4.2,stages:[{clip:'MixamoScreenPull',start:0,input:2,output:5.48,blend:.25}]},
 {id:'vanish',name:'Disappearing act',short:'Disappearing act',description:'A bow, a puff of smoke, then she is suddenly right in front of you. She vanishes again; her floating hat closes over the view.',hit:4.24,transition:4.24,endAt:5.05,stages:[{clip:'MixamoBow',start:0,input:0,output:1.86,blend:.25},{clip:'Greeting',start:2.18,input:.5,output:1.35,blend:.18}]},
];
export function makeJesterConceptsMoment(api){
 const{cam,ch,fx,view}=api,point=new THREE.Vector3(),hand=new THREE.Vector3(),target=new THREE.Vector3(),look=new THREE.Vector3(),anchor=new THREE.Vector3(),basis=new THREE.Matrix4(),q=new THREE.Quaternion(),up=new THREE.Vector3(0,1,0),axis=new THREE.Vector3(0,0,1);
 let actor=null,saved=null,motion=null,pose=null,cfg=JESTER_CONCEPTS[1],clockStart=0,wasHeld=false,props=null,screens=null,signal=null;
 function start(s){cfg=JESTER_CONCEPTS.find(c=>c.id===document.body.dataset.jesterConcept)||JESTER_CONCEPTS[1];if(cfg.stages.some(({clip})=>!s.actions[clip]))return false;
  const original=[];s.model.traverse(bone=>{if(bone.isBone)original.push({bone,position:bone.position.clone(),quaternion:bone.quaternion.clone()});});
  saved={original,position:s.pivot.position.clone(),quaternion:s.pivot.quaternion.clone(),modelVisible:s.model.visible,action:s.current,time:s.current?.time,loop:s.current?.loop,repetitions:s.current?.repetitions,clamp:s.current?.clampWhenFinished,after:s.after,paused:s.current?.paused,others:api.slots.filter(slot=>slot!==s).map(slot=>[slot.slot,slot.slot.visible]),baseVisible:s.base.visible,shadow:s.slot.children.find(n=>n.isMesh&&n!==s.base)};saved.shadowPosition=saved.shadow?.position.clone();saved.shadowVisible=saved.shadow?.visible;
  for(const[slot]of saved.others)slot.visible=false;s.base.visible=false;actor=s;s.selectionDriven=true;s.fx=s.fy=0;s.mixer.stopAllAction();s.current=null;s.after=null;
  clockStart=performance.now()/1000;wasHeld=false;Object.assign(ch,{t:0,hold:null,s,tok:api.token(),P:[view().W/2,view().H/2],u:null});ch.fired.clear();ch.cam0[0].copy(cam.pos);ch.cam0[1].copy(cam.look);
  motion=makeConceptMotion(s,original,cfg.stages.map(stage=>({...stage})));props||=makeConceptProps(api.scene);screens||=makeJesterScreenEffects(api);screens.reset(cfg.id);api.sizeFx();fx.classList.remove('impact');fx.classList.add('on');update(0);return true;
 }
 function update(){const now=performance.now()/1000;if(ch.hold!==null){ch.t=ch.hold;wasHeld=true;}else{if(wasHeld)clockStart=now-ch.t;ch.t=now-clockStart;wasHeld=false;}if(ch.t>=cfg.endAt){api.endChoose(true);return;}const t=ch.t;
  actor.pivot.position.copy(saved.position);actor.pivot.quaternion.copy(saved.quaternion);actor.model.visible=saved.modelVisible;signal=cfg.id==='crash'?sampleCrashSignal(t):null;pose=motion.apply(signal?.poseTime??t);actor.model.getObjectByName('hips').getWorldPosition(point);anchor.set(point.x,0,point.z);
  let approach=0;if(cfg.id==='wall')approach=.85*smooth(.2,1.4,t);if(cfg.id==='crash')approach=1.15*smooth(2.84,3.46,signal.poseTime);if(cfg.id==='vanish')approach=2.05*smooth(2.16,2.23,t);
  target.set(signal?.x||0,signal?.y||0,approach+(signal?.z||0));actor.pivot.parent.getWorldQuaternion(q);target.applyQuaternion(q.clone().invert());actor.pivot.position.add(target);if(signal)actor.pivot.rotateY(signal.yaw);
  if(cfg.id==='vanish'){actor.model.visible=(t<1.89||t>=2.27&&t<3.0)&&saved.modelVisible;const head=actor.model.getObjectByName('head');if(t>2.24)head.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(axis,.22*smooth(2.25,2.52,t)));}
  actor.model.updateWorldMatrix(true,true);actor.model.getObjectByName('hips').getWorldPosition(point);actor.model.getObjectByName('handR').getWorldPosition(hand);
  if(saved.shadow){target.copy(point);target.y=.002;saved.shadow.position.copy(actor.slot.worldToLocal(target));saved.shadow.visible=actor.model.visible;}
  look.set(anchor.x,1.02,anchor.z+.1);target.set(anchor.x+.07,1.22,anchor.z+4.7);if(cfg.id==='coins')target.z+=.5*smooth(.4,2.3,t);if(cfg.id==='vanish'){target.z=anchor.z+4.9;look.y+=.35*smooth(2.16,2.35,t)*(1-smooth(3.0,3.2,t));}
  const enter=smooth(0,.32,t);cam.pos.lerpVectors(ch.cam0[0],target,enter);cam.look.lerpVectors(ch.cam0[1],look,enter);
  const crashNoise=cfg.id==='crash'?(.025+.055*(signal?.strength||0))*smooth(.55,.85,t)*(1-smooth(3.13,3.24,t)):0;cam.pos.x+=Math.sin(Math.floor(t*18)*19)*crashNoise;cam.pos.y+=Math.cos(Math.floor(t*18)*13)*crashNoise*.45;
  const hit=t>=cfg.hit?Math.exp(-(t-cfg.hit)/.13)*(cfg.id==='crash'?.15:.075):0;cam.pos.x+=Math.sin(t*137)*hit;cam.pos.y+=Math.sin(t*113)*hit*.5;
  q.setFromRotationMatrix(basis.lookAt(cam.pos,cam.look,up));if(cfg.id==='crash')props.hide();else props.update(cfg.id,t,anchor,hand,q,cam.pos);api.glow.position.copy(hand);api.glow.color.set(cfg.id==='coins'?'#ffcc72':'#ff3c89');api.glow.intensity=cfg.id==='coins'?.5*smooth(.3,.8,t):cfg.id==='crash'?.15+.55*smooth(2.8,3.48,t):.13;
  ch.P=[view().W/2,view().H*.48];fx.classList.toggle('impact',t>=cfg.transition);
 }
 function end(){if(actor&&saved){actor.mixer.stopAllAction();actor.current=null;actor.after=null;actor.pivot.position.copy(saved.position);actor.pivot.quaternion.copy(saved.quaternion);actor.model.visible=saved.modelVisible;for(const[slot,visible]of saved.others)slot.visible=visible;actor.base.visible=saved.baseVisible;if(saved.shadow){saved.shadow.position.copy(saved.shadowPosition);saved.shadow.visible=saved.shadowVisible;}for(const p of saved.original){p.bone.position.copy(p.position);p.bone.quaternion.copy(p.quaternion);}if(saved.action){saved.action.reset().setLoop(saved.loop,saved.repetitions);saved.action.clampWhenFinished=saved.clamp;saved.action.time=saved.time;saved.action.play();saved.action.paused=saved.paused;actor.current=saved.action;actor.after=saved.after;actor.mixer.update(0);}for(const[bone,q]of actor.posed)q.copy(bone.quaternion);actor.selectionDriven=false;actor.jiggle?.reset?.();actor.model.updateWorldMatrix(true,true);}props?.hide();api.glow.intensity=0;actor=saved=motion=pose=signal=null;}
 function render(){
  const t=ch.t,at=['wall','crash'].includes(cfg.id)?cfg.hit:cfg.id==='steal'?1.55:Infinity;
  if(t>=at&&screens.needsCapture(cfg.id)){
   motion.apply(at);actor.model.updateWorldMatrix(true,true);
   const cameraPosition=api.camera.position.clone(),cameraQ=api.camera.quaternion.clone();
   api.camera.position.set(anchor.x+.07,1.22,anchor.z+4.7);api.camera.lookAt(anchor.x,1.02,anchor.z+.1);api.camera.updateMatrixWorld(true);
   actor.model.getObjectByName(cfg.id==='crash'?'toeR':'handL').getWorldPosition(target);ch.P=api.toPx(target);
   api.renderer.render(api.scene,api.camera);screens.captureContact(cfg.id);
   api.camera.position.copy(cameraPosition);api.camera.quaternion.copy(cameraQ);api.camera.updateMatrixWorld(true);motion.apply(signal?.poseTime??t);actor.model.updateWorldMatrix(true,true);
  }
  screens.render(cfg.id,t);
 }
 return{start,update,draw:t=>{if(cfg.id==='wall'){actor.model.getObjectByName('handL').getWorldPosition(target);ch.P=api.toPx(target);}screens.draw(cfg.id,t,cfg);},render,end,inspect:()=>({kind:'jester',concept:cfg.id,name:cfg.name,active:!!actor,time:ch.t,endAt:cfg.endAt,transitionAt:cfg.transition,...pose,signal,motion:motion?.inspect(),props:props?.inspect(),screen:screens?.inspect()})};
}
