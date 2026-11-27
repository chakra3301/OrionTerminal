import * as THREE from 'three';

const clamp=(x)=>THREE.MathUtils.clamp(x,0,1);
const smooth=(a,b,t)=>{const k=clamp((t-a)/(b-a));return k*k*(3-2*k);};
export function makeConceptMotion(actor,original,stages){
 const bones=original.map(p=>p.bone),buffer=()=>original.map(p=>({position:p.position.clone(),quaternion:p.quaternion.clone()}));
 const a=buffer(),b=buffer(),v=new THREE.Vector3(),foot=new THREE.Vector3();
 const hip=actor.model.getObjectByName('hips');
 const restore=()=>original.forEach(p=>{p.bone.position.copy(p.position);p.bone.quaternion.copy(p.quaternion);});
 const clips={};
 for(const {clip:name} of stages){if(clips[name])continue;const clip=actor.actions[name].getClip();clips[name]={duration:clip.duration,tracks:clip.tracks.map(track=>{const binding=THREE.PropertyBinding.parseTrackName(track.name);return{bone:actor.model.getObjectByName(binding.nodeName),property:binding.propertyName,sample:track.createInterpolant()};})};}
 function raw(name,time){restore();const clip=clips[name];for(const track of clip.tracks)track.bone[track.property].fromArray(track.sample.evaluate(Math.max(0,Math.min(time,clip.duration))));actor.model.updateWorldMatrix(true,true);}
 for(const stage of stages){raw(stage.clip,stage.input||0);stage.origin=actor.pivot.worldToLocal(hip.getWorldPosition(v)).clone();stage.floor=.095-Math.min(...['toeL','toeR'].map(name=>actor.pivot.worldToLocal(actor.model.getObjectByName(name).getWorldPosition(foot)).y));}
 function sample(stage,time,out){raw(stage.clip,time);actor.pivot.worldToLocal(hip.getWorldPosition(v));v.x-=stage.origin.x;v.z-=stage.origin.z;v.y+=stage.floor;actor.pivot.localToWorld(v);hip.parent.worldToLocal(v);hip.position.copy(v);bones.forEach((bone,i)=>{out[i].position.copy(bone.position);out[i].quaternion.copy(bone.quaternion);});}
 function time(stage,t){return Math.min(stage.output??clips[stage.clip].duration,(stage.input||0)+Math.max(0,t-stage.start));}
 function apply(t){let index=stages.findLastIndex(s=>t>=s.start);if(index<0)index=0;const s=stages[index];sample(s,time(s,t),b);const blend=smooth(s.start,s.start+(s.blend??.22),t);
 if(!index)bones.forEach((bone,i)=>{bone.position.lerpVectors(original[i].position,b[i].position,blend);bone.quaternion.slerpQuaternions(original[i].quaternion,b[i].quaternion,blend);});
 else if(blend<1){const p=stages[index-1];sample(p,time(p,t),a);bones.forEach((bone,i)=>{bone.position.lerpVectors(a[i].position,b[i].position,blend);bone.quaternion.slerpQuaternions(a[i].quaternion,b[i].quaternion,blend);});}
 else bones.forEach((bone,i)=>{bone.position.copy(b[i].position);bone.quaternion.copy(b[i].quaternion);});
 actor.model.updateWorldMatrix(true,true);return{source:s.clip,sourceTime:time(s,t)};}
 restore();return{apply,inspect:()=>stages.map(({clip,start,input=0,output,blend=.22})=>({clip,start,input,output:output??clips[clip].duration,blend,playbackRate:1}))};
}
