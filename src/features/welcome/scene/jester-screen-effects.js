import * as THREE from 'three';
import {makeJesterCrashFx} from './jester-crash-fx.js';
const clamp=x=>THREE.MathUtils.clamp(x,0,1),smooth=(a,b,t)=>{const k=clamp((t-a)/(b-a));return k*k*(3-2*k);};
const hash=i=>{const x=Math.sin(i*127.1+61.7)*43758.5453;return x-Math.floor(x);};

export function makeJesterScreenEffects(api){
 const {renderer,scene,camera,canvas,o,b,base,ch}=api;
 const crashFx=makeJesterCrashFx(api);
 const capture=document.createElement('canvas'),g=capture.getContext('2d');
 const wallpaper=document.createElement('canvas'),wg=wallpaper.getContext('2d');
 let captured=false,glass=[],lastId=null,peel=null;
 function reset(id){captured=false;glass=[];lastId=id;crashFx.reset();}
 function snap(){const {W,H}=api.view();capture.width=W;capture.height=H;g.drawImage(canvas,0,0,W,H);captured=true;}
 function fracture(x,y){const {W,H}=api.view();const angles=Array.from({length:22},(_,i)=>i/22*Math.PI*2+.03*(hash(i)-.5));for(const [cx,cy]of[[0,0],[W,0],[W,H],[0,H]])angles.push(Math.atan2(cy-y,cx-x));angles.sort((a,b)=>a-b);
  const edge=a=>{const dx=Math.cos(a),dy=Math.sin(a),r=Math.min(dx>0?(W-x)/dx:dx<0?-x/dx:Infinity,dy>0?(H-y)/dy:dy<0?-y/dy:Infinity);return[x+dx*r,y+dy*r];};
  angles.forEach((a,i)=>{const A=edge(a),B=edge(angles[(i+1)%angles.length]);for(let j=0;j<3;j++){const lo=[0,.23,.56][j],hi=[.23,.56,1][j],points=[[x+(A[0]-x)*lo,y+(A[1]-y)*lo],[x+(A[0]-x)*hi,y+(A[1]-y)*hi],[x+(B[0]-x)*hi,y+(B[1]-y)*hi],[x+(B[0]-x)*lo,y+(B[1]-y)*lo]],cx=points.reduce((v,p)=>v+p[0],0)/4,cy=points.reduce((v,p)=>v+p[1],0)/4;glass.push({points,cx,cy,dx:cx-x,dy:cy-y,spin:(hash(i*3+j)-.5)*1.5,speed:.65+hash(i*7+j)*1.1});}});
 }
 function polygon(ctx,points){ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();}
 function reveal(t,at){const {W,H,cw,chh}=api.view(),age=t-at,p=smooth(.04,.58,age);ch.P||=[W/2,H/2];
  b.setTransform(1,0,0,1,0,0);b.globalAlpha=1;b.globalCompositeOperation='source-over';api.cover(b);b.save();b.beginPath();const w=cw*4,h=chh*2;
  for(let r=0;r*h<H;r++)for(let c=0;c*w<W;c++)if(hash(c*137+r*1931)>=p)b.rect(c*w,r*h,w,h);b.clip();b.drawImage(canvas,0,0,W,H);b.restore();o.drawImage(base,0,0);api.glyphPass(t,.9*(1-smooth(.12,.65,age)),1-smooth(0,.18,age));api.impact(at+age*2.4,at);
 }
 function drawGlass(t,at){const {W,H,S}=api.view(),age=t-at;if(!captured){snap();fracture(ch.P[0],ch.P[1]);}api.cover(o);const p=smooth(.12,1.04,age);
  for(const shard of glass){o.save();const k=p*shard.speed;o.translate(shard.cx+shard.dx*k*1.9,shard.cy+shard.dy*k*1.9+k*k*H*.6);o.rotate(shard.spin*k);o.scale(1-k*.55,1-k*.38);o.translate(-shard.cx,-shard.cy);polygon(o,shard.points);o.clip();o.globalAlpha=1-smooth(.4,1,k);o.drawImage(capture,0,0);o.restore();if(p<.08){polygon(o,shard.points);o.strokeStyle=`rgba(255,210,234,${.9-p*3})`;o.lineWidth=.8*S;o.stroke();}}
  if(age<.12){o.globalAlpha=(1-age/.12)*.85;o.fillStyle='#fff1fb';o.fillRect(0,0,W,H);o.globalAlpha=1;}if(age>.67){b.clearRect(0,0,W,H);b.drawImage(o.canvas,0,0);api.glyphPass(t,(1-smooth(.7,1.2,age))*.5,.15);}
 }
 function jaws(t){const {W,H,S}=api.view(),p=smooth(3.9,4.24,t);if(!p)return;for(const top of[true,false]){o.beginPath();o.moveTo(0,top?0:H);for(let i=0;i<=24;i++){const x=i*W/24;const y=(H*.5+55*S)*p+(i%2?28:-20)*S*p;o.lineTo(x,top?y:H-y);}o.lineTo(W,top?0:H);o.closePath();o.fillStyle='#09060b';o.fill();o.lineWidth=3*S;o.strokeStyle='#ff2275';o.stroke();}}
 function draw(id,t,cfg){const{W,H}=api.view();o.setTransform(1,0,0,1,0,0);o.globalAlpha=1;o.globalCompositeOperation='source-over';o.clearRect(0,0,W,H);
  if(id==='crash'){crashFx.draw(t);return;}
  if(id==='wall'&&t>=cfg.hit){drawGlass(t,cfg.hit);return;}
  if(t>=cfg.transition){reveal(t,cfg.transition);return;}
  if(id==='vanish')jaws(t);
  if(id==='coins'&&t>=2.64&&t<2.9){o.strokeStyle='rgba(255,228,165,.6)';o.lineWidth=1;const {S}=api.view();for(let i=0;i<4;i++){const x=W*(.43+.1*(i%2)),y=H*(.37+.27*Math.floor(i/2));o.strokeRect(x,y,9*S,9*S);}}
 }
 function preparePeel(){const{W,H}=api.view(),aspect=W/H;wallpaper.width=W;wallpaper.height=H;api.cover(wg);if(!peel){const stage=new THREE.Scene(),cam=new THREE.OrthographicCamera(-aspect,aspect,1,-1,.01,20);cam.position.z=5;const geo=new THREE.PlaneGeometry(2,2,96,56),original=geo.attributes.position.array.slice(),colors=new Float32Array(original.length);geo.setAttribute('color',new THREE.BufferAttribute(colors,3));const map=new THREE.CanvasTexture(capture);map.colorSpace=THREE.SRGBColorSpace;const bgmap=new THREE.CanvasTexture(wallpaper);bgmap.colorSpace=THREE.SRGBColorSpace;const sheet=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({map,vertexColors:true,side:THREE.DoubleSide,toneMapped:false})),back=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.MeshBasicMaterial({map:bgmap,toneMapped:false}));back.position.z=-2;stage.add(back,sheet);peel={stage,cam,geo,original,sheet,back,map,bgmap,aspect};}
  peel.aspect=aspect;peel.cam.left=-aspect;peel.cam.right=aspect;peel.cam.updateProjectionMatrix();peel.back.scale.x=aspect;peel.map.needsUpdate=true;peel.bgmap.needsUpdate=true;
 }
 function render(id,t){renderer.render(scene,camera);if(id!=='steal'||t<1.55)return;if(!captured){snap();preparePeel();}const p=smooth(1.55,3.48,t),{geo,original,aspect}=peel,pos=geo.attributes.position,col=geo.attributes.color;
  for(let i=0;i<pos.count;i++){const x=original[i*3],y=original[i*3+1],u=(x+1)/2,curl=clamp((p*1.8-u)/.65),fold=Math.sin(curl*Math.PI);pos.setXYZ(i,x*aspect*(1-.32*p)+Math.pow(p,1.8)*aspect*3.15+fold*.45*aspect,y*(1-.25*p)-p*.65+fold*.13*Math.sin(y*3),fold*.55);const light=1-fold*.65;col.setXYZ(i,light,light*.97,light);}pos.needsUpdate=col.needsUpdate=true;geo.computeVertexNormals();renderer.render(peel.stage,peel.cam);
 }
 return{reset,draw,render,needsCapture:(id)=>id==='crash'?crashFx.needsCapture():!captured,captureContact:(id)=>{if(id==='crash'){crashFx.capture();return;}snap();if(id==='wall')fracture(ch.P[0],ch.P[1]);if(id==='steal')preparePeel();},inspect:()=>({concept:lastId,captured,crash:lastId==='crash'?crashFx.inspect():undefined,glassShards:glass.length,peelVertices:peel?.geo.attributes.position.count||0,peelFinite:!peel||Array.from(peel.geo.attributes.position.array).every(Number.isFinite)})};
}
