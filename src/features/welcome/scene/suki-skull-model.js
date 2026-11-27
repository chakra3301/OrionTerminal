import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { makeSkullSmoke } from './suki-skull-smoke.js';

// Geometry-only copy retains the supplied mesh and its CC-BY attribution.
const source = await new GLTFLoader().loadAsync('/welcome/suki-salazar-skull.glb');
source.scene.updateMatrixWorld(true);
const bounds = new THREE.Box3().setFromObject(source.scene);
const center = bounds.getCenter(new THREE.Vector3()), size = bounds.getSize(new THREE.Vector3());
const scale = 1.9 / Math.max(size.x, size.y);

export function makeSukiSkull() {
  const group = new THREE.Group(); group.name = 'SukiSpectralSkull';
  const model = source.scene.clone(true); model.name = 'SukiSalazarSkull';
  model.scale.multiplyScalar(scale); model.position.addScaledVector(center, -scale);
  const uniforms = { uTime: { value: 0 }, uFade: { value: 0 } };
  const aura = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.NormalBlending, toneMapped: false, fog: false,
    vertexShader: `uniform float uTime;varying vec3 vPosition,vNormal,vEye;
      void main(){vPosition=position;vec3 drift=normal*.012*sin(position.y*11.+position.z*7.-uTime*3.);
        vec4 p=modelViewMatrix*vec4(position+drift,1.);
        vNormal=normalize(normalMatrix*normal);vEye=-p.xyz;gl_Position=projectionMatrix*p;}`,
    fragmentShader: `uniform float uTime,uFade;varying vec3 vPosition,vNormal,vEye;
      float hash(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,91.3)))*43758.5453);}
      float noise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
          mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
      float fbm(vec3 p){return noise(p)*.57+noise(p*2.08+vec3(7.,13.,3.))*.29+noise(p*4.23)*.14;}
      void main(){float facing=abs(dot(normalize(vNormal),normalize(vEye)));
        vec3 p=vPosition*7.5,flow=vec3(uTime*.22,-uTime*1.2,uTime*.35);
        vec3 warp=vec3(noise(p*.55+flow),noise(p*.55+flow+13.),noise(p*.55+flow+29.));
        float cloud=fbm(p+warp*2.+flow),fine=fbm(p*2.7+flow*1.6);
        float density=smoothstep(.27,.70,cloud)*(.5+fine*.5);
        float gaps=smoothstep(.27,.56,fine+cloud*.15);
        float rim=pow(1.-facing,.8);
        vec3 color=mix(vec3(.075,.007,.014),vec3(1.1,.045,.065),cloud*.5+rim*.5);
        float alpha=(.16+rim*.60)*density*gaps*uFade;
        gl_FragColor=vec4(color,alpha);}`,
  });
  const meshes=[];
  model.traverse(m=>{
    if(!m.isMesh)return;
    m.material=aura;m.frustumCulled=false;m.castShadow=m.receiveShadow=false;meshes.push(m);
  });
  group.add(model);
  const smoke = makeSkullSmoke(model); group.add(smoke.points);
  function update(t,fade){
    uniforms.uTime.value=t;uniforms.uFade.value=fade;
    smoke.update(t,fade);
    group.rotation.set(Math.PI/9,0,0);
  }
  return {group,update,inspect:()=>({form:'supplied Skull Salazar',asset:'files/suki-salazar-skull.glb',
    material:'turbulent red smoke',smoke:smoke.inspect(),meshes:meshes.length,
    vertices:meshes.reduce((n,m)=>n+m.geometry.attributes.position.count,0),
    triangles:meshes.reduce((n,m)=>n+(m.geometry.index?.count??m.geometry.attributes.position.count)/3,0),
    finite:smoke.inspect().finite && meshes.every(m=>Object.values(m.geometry.attributes).every(a=>a.array.every(Number.isFinite)))})};
}
