import * as THREE from 'three';
import {driftGLSL} from './ambient-motion.js';
import {NetworkActivity} from './network-activity.js';
export function buildActivityLights(m){
  let seed=41;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)|0;return(seed>>>0)/4294967296;};
  m.activity=new NetworkActivity(m.points.length,m.links,m.radii,rnd);
  m.fireAttribute=new THREE.BufferAttribute(m.activity.fire,1).setUsage(THREE.DynamicDrawUsage);
  const g=new THREE.BufferGeometry();g.setAttribute('position',m.positionAttribute);g.setAttribute('fire',m.fireAttribute);g.setAttribute('emphasis',m.emphasisAttribute);
  const common=`uniform float time,focus,viewportHeight,lensScale;uniform vec3 signalInk;varying float power,depth;${driftGLSL}`;
  const fragment=`precision highp float;uniform vec3 signalInk;varying float power,depth;
    void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;
      float halo=exp(-r*r*5.),core=exp(-r*r*65.);float alpha=(halo*.25+core*.85)*power*(1.-smoothstep(23.,37.,depth));
      if(alpha<.002)discard;gl_FragColor=vec4(mix(signalInk,vec3(1.),core*.88),alpha);}`;
  const glow=new THREE.Points(g,new THREE.ShaderMaterial({uniforms:m.uniforms,transparent:true,depthWrite:false,depthTest:false,toneMapped:false,
    vertexShader:common+`attribute float fire,emphasis;
      void main(){vec4 mv=modelViewMatrix*vec4(drift(position),1.);depth=-mv.z;power=fire*emphasis*.85;
        gl_PointSize=fire<.005?1.:(14.+fire*10.)*lensScale*clamp(focus/max(depth,.1),.6,1.8);gl_Position=projectionMatrix*mv;}`,
    fragmentShader:fragment}));
  const capacity=m.activity.limit*8,pg=new THREE.BufferGeometry();
  for(const name of ['position','start','end'])pg.setAttribute(name,new THREE.BufferAttribute(new Float32Array(capacity*3),3).setUsage(THREE.DynamicDrawUsage));
  for(const name of ['along','gain'])pg.setAttribute(name,new THREE.BufferAttribute(new Float32Array(capacity),1).setUsage(THREE.DynamicDrawUsage));
  pg.setDrawRange(0,0);
  const packets=new THREE.Points(pg,new THREE.ShaderMaterial({uniforms:m.uniforms,transparent:true,depthWrite:false,depthTest:false,toneMapped:false,
    vertexShader:common+`attribute vec3 start,end;attribute float along,gain;
      void main(){vec3 p=mix(drift(start),drift(end),along);vec4 mv=modelViewMatrix*vec4(p,1.);depth=-mv.z;power=gain;
        gl_PointSize=(7.+gain*6.)*lensScale*clamp(focus/max(depth,.1),.6,1.8);gl_Position=projectionMatrix*mv;}`,
    fragmentShader:fragment}));
  glow.renderOrder=2;packets.renderOrder=3;
  for(const mesh of [glow,packets]){mesh.frustumCulled=false;m.root.add(mesh);m.meshes.push(mesh);}
  m.activityGlow=glow;m.activityPackets=packets;
}
export function updateActivityLights(m,dt,reduced=false){
  if(!m.activity)return;
  m.activity.advance(dt,{hover:m.hover,reduced});m.fireAttribute.needsUpdate=true;
  m.activityGlow.visible=m.activityPackets.visible=!reduced;
  const g=m.activityPackets.geometry,a=m.physics.display,emphasis=m.emphasisAttribute.array;let count=0;
  for(const p of m.activity.pulses){
    const [aId,bId]=m.links[p.e];
    for(let j=0;j<8;j++){
      const u=p.u-j*.018;if(u<0)break;
      const i=count++,off=i*3;
      for(let k=0;k<3;k++){g.attributes.start.array[off+k]=a[aId*3+k];g.attributes.end.array[off+k]=a[bId*3+k];}
      g.attributes.along.array[i]=p.dir===1?u:1-u;
      g.attributes.gain.array[i]=Math.pow(1-j/8,1.7)*Math.max(.25,Math.min(emphasis[aId],emphasis[bId]));
    }
  }
  for(const name of ['start','end','along','gain'])g.attributes[name].needsUpdate=true;
  g.setDrawRange(0,count);
}
