import * as THREE from 'three';

const clamp=x=>THREE.MathUtils.clamp(x,0,1),smooth=(a,b,t)=>{const k=clamp((t-a)/(b-a));return k*k*(3-2*k);};
const hash=i=>{const x=Math.sin(i*127.1+33.7)*43758.5453;return x-Math.floor(x);},TAU=Math.PI*2;
function coinTexture(){const c=document.createElement('canvas');c.width=c.height=256;const g=c.getContext('2d');const grad=g.createRadialGradient(100,80,1,128,128,128);grad.addColorStop(0,'#fff3b0');grad.addColorStop(.4,'#e8b95d');grad.addColorStop(1,'#7c401b');g.fillStyle=grad;g.fillRect(0,0,256,256);g.strokeStyle='#fff1bb';g.lineWidth=4;for(const r of [118,105,98]){g.beginPath();g.arc(128,128,r,0,TAU);g.stroke();}g.fillStyle='#482113';g.font='700 100px system-ui,sans-serif';g.textAlign='center';g.fillText('O.',128,162);for(let i=0;i<48;i++){const a=i/48*TAU;g.beginPath();g.moveTo(128+108*Math.cos(a),128+108*Math.sin(a));g.lineTo(128+115*Math.cos(a),128+115*Math.sin(a));g.stroke();}const map=new THREE.CanvasTexture(c);map.colorSpace=THREE.SRGBColorSpace;return map;}
function smokeTexture(){const c=document.createElement('canvas');c.width=c.height=256;const g=c.getContext('2d');for(let i=0;i<48;i++){const x=128+(hash(i)-.5)*110,y=128+(hash(i+70)-.5)*110,r=20+hash(i+110)*42;const grad=g.createRadialGradient(x,y,0,x,y,r);grad.addColorStop(0,'rgba(255,255,255,.18)');grad.addColorStop(.5,'rgba(185,185,185,.09)');grad.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=grad;g.fillRect(x-r,y-r,r*2,r*2);}return new THREE.CanvasTexture(c);}
function hatHorn(side,color){const steps=24,sides=16,positions=[],indices=[];
 for(let j=0;j<=steps;j++){const u=j/steps,center=new THREE.Vector3(side*(.17+.75*u),.16+.82*Math.sin(u*2.0)-.36*u*u,0),r=.26*Math.pow(1-u,.85)+.007;for(let i=0;i<=sides;i++){const a=i/sides*TAU;positions.push(center.x+Math.cos(a)*r*.65,center.y+Math.sin(a)*r,Math.cos(a)*r);}}
 for(let j=0;j<steps;j++)for(let i=0;i<sides;i++){const a=j*(sides+1)+i,b=a+sides+1;indices.push(a,b,a+1,b,b+1,a+1);}const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geo.setIndex(indices);geo.computeVertexNormals();return new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color,roughness:.48,metalness:.18,emissive:color,emissiveIntensity:.1}));}
export function makeConceptProps(scene){
 const group=new THREE.Group();group.name='Jester five concepts / props';scene.add(group);group.visible=false;
 const map=coinTexture(),gold=new THREE.MeshStandardMaterial({color:0xe9b75b,metalness:.85,roughness:.23,emissive:0xc88224,emissiveIntensity:.13}),face=new THREE.MeshStandardMaterial({map,metalness:.55,roughness:.38,emissive:0xffffff,emissiveMap:map,emissiveIntensity:.23});
 const coins=new THREE.InstancedMesh(new THREE.CylinderGeometry(.12,.12,.025,32,1),[gold,face,face],121);coins.instanceMatrix.setUsage(THREE.DynamicDrawUsage);coins.frustumCulled=false;group.add(coins);
 const sparks=new THREE.InstancedMesh(new THREE.OctahedronGeometry(.012,0),new THREE.MeshBasicMaterial({color:0xffd581,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false}),220);sparks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);sparks.frustumCulled=false;group.add(sparks);
 const smoke=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({map:smokeTexture(),transparent:true,color:0xff297d,depthWrite:false,side:THREE.DoubleSide,opacity:.35}),100);smoke.frustumCulled=false;smoke.instanceMatrix.setUsage(THREE.DynamicDrawUsage);group.add(smoke);
 const hat=new THREE.Group();hat.name='Floating Jester hat';const brim=new THREE.Mesh(new THREE.TorusGeometry(.36,.10,12,64),new THREE.MeshStandardMaterial({color:0x171019,roughness:.5,metalness:.28}));brim.rotation.x=Math.PI/2;hat.add(brim);
 for(const [side,color] of [[-1,0xff236d],[1,0xf3e8d3]]){hat.add(hatHorn(side,color));const bell=new THREE.Mesh(new THREE.SphereGeometry(.065,16,12),gold);bell.position.set(side*.92,.16+.82*Math.sin(2)-.36,0);hat.add(bell);}group.add(hat);
 const dummy=new THREE.Object3D(),p=new THREE.Vector3(),handLocal=new THREE.Vector3(),cameraLocal=new THREE.Vector3();
 let current=null;
 function update(id,t,anchor,hand,cameraQ,cameraPosition){
  current=id;group.visible=true;group.position.copy(anchor);handLocal.copy(hand).sub(anchor);cameraLocal.copy(cameraPosition).sub(anchor);coins.visible=id==='coins';hat.visible=id==='vanish'&&t>=3.10;
  const cloud=id==='vanish'?Math.exp(-Math.pow((t-1.86)/.27,2))+Math.exp(-Math.pow((t-2.35)/.20,2))+Math.exp(-Math.pow((t-3.0)/.22,2)):0;
  smoke.visible=cloud>.002;sparks.visible=id==='coins'||cloud>.002;
  for(let i=0;i<100;i++){const a=hash(i)*TAU,r=(.13+hash(i+50)*.55)*cloud;const height=hash(i+80)*1.8;dummy.position.set(Math.cos(a)*r,height+.3,Math.sin(a)*r+(t>2.15?2.25:0));dummy.position.y+=Math.sin(t*4+i)*.09;dummy.quaternion.copy(cameraQ);const s=(.35+hash(i+29)*.85)*cloud;dummy.scale.set(s,s,s);dummy.updateMatrix();smoke.setMatrixAt(i,dummy.matrix);}smoke.instanceMatrix.needsUpdate=true;
  const spawn=smooth(1.15,2.50,t),rush=smooth(2.92,3.55,t),clock=Math.min(t,2.64)+(Math.max(0,t-2.90));
  for(let i=0;i<121;i++){
   const a=i*2.39996+clock*.45,r=i?(.35+hash(i)*1.5)*spawn:0;
   if(!i){p.copy(handLocal);p.y+=smooth(.55,1.14,t)*1.05-smooth(1.15,2.10,t)*.35;p.z-=smooth(.55,1.14,t)*.15;}
   else p.set(Math.cos(a)*r,1.65+Math.sin(a)*r*.82+hash(i+60)*.35,Math.sin(a*1.3)*r*.45+.15);
   const fly=clamp(rush*(1.05+hash(i+170)*.20));p.lerp(cameraLocal,fly);p.z+=Math.pow(fly,4)*(1+hash(i+15)*3);dummy.position.copy(p);dummy.rotation.set(Math.PI/2+clock*(2+hash(i+8)*3),i*.3,clock*(i%2?2:-2));
   const appear=i?smooth(1.2+hash(i+50)*.9,1.5+hash(i+50)*.9,t):smooth(.47,.62,t);dummy.scale.setScalar(appear*(i? .65+hash(i+21)*1.5:1));dummy.updateMatrix();coins.setMatrixAt(i,dummy.matrix);
  }coins.instanceMatrix.needsUpdate=true;
  for(let i=0;i<220;i++){const a=hash(i)*TAU,r=.4+hash(i+11)*1.8;dummy.position.set(Math.cos(a)*r,.3+((hash(i+50)+clock*.3)%1)*3.2,Math.sin(a)*r*.5);const alive=id==='coins'?smooth(.4,1,t)*(1-smooth(3.4,3.8,t)):cloud;const s=(.1+hash(i+70))*.8*alive;dummy.scale.set(s,s*(2+hash(i+130)*3),s);dummy.rotation.set(a,i,clock);dummy.updateMatrix();sparks.setMatrixAt(i,dummy.matrix);}sparks.instanceMatrix.needsUpdate=true;
  if(hat.visible){const approach=smooth(3.65,4.10,t);hat.position.set(0,1.05+.05*Math.sin(t*4),2.25+approach*1.15);hat.rotation.set(.1,-.35+Math.sin(t*2)*.25,Math.sin(t*3)*.08);hat.scale.setScalar(.48+approach*.9);}
  group.updateWorldMatrix(true,true);
 }
 return{update,hide:()=>{group.visible=false;},inspect:()=>({visible:group.visible,concept:current,coins:coins.visible?121:0,smoke:smoke.visible?100:0,hatVisible:hat.visible})};
}
