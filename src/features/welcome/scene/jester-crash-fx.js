import {makeCrashDamage} from './jester-crash-damage.js';
import {makePixelArcade} from './jester-pixel-arcade.js';
import {makeCrashWindows} from './jester-crash-windows.js';
const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=(a,b,t)=>{const k=clamp((t-a)/(b-a));return k*k*(3-2*k);};
const hash=i=>{const x=Math.sin(i*127.1+61.7)*43758.5453;return x-Math.floor(x);};
export const CRASH={fault:.72,cascade:1.02,override:2.04,kick:2.8,hit:3.48,hitStop:.12,end:5.0};
export const CRASH_BEATS=[{name:'The greeting',time:.35},{name:'System failure',time:1.45},{name:'Jester takes over',time:2.38},{name:'The kick',time:3.47},{name:'Screen breach',time:3.92}];

export function makeJesterCrashFx(api){
 const {canvas,o,b,base,ch}=api;
 const arcade=makePixelArcade(api),windows=makeCrashWindows(api,arcade),damage=makeCrashDamage(api);
 const image=document.createElement('canvas'),g=image.getContext('2d'),faultFrame=document.createElement('canvas'),fg=faultFrame.getContext('2d');
 let captured=false,faultCaptured=false,pieces=[],point=[0,0],lastTime=0,lastTransforms=[];
 function reset(){captured=faultCaptured=false;pieces=[];lastTransforms=[];arcade.reset();damage.reset();}
 function capture(){const{W,H}=api.view();image.width=W;image.height=H;g.drawImage(canvas,0,0,W,H);point=[...ch.P];captured=true;pieces=[];
  const cols=14,rows=8,w=W/cols,h=H/rows;
  for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
   const id=r*cols+c,x=c*w,y=r*h;
   const points=[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
   for(let k=0;k<2;k++){const triangle=k?[points[0],points[2],points[3]]:[points[0],points[1],points[2]],cx=triangle.reduce((a,p)=>a+p[0],0)/3,cy=triangle.reduce((a,p)=>a+p[1],0)/3;pieces.push({points:triangle,cx,cy,seed:id*2+k,spin:(hash(id*2+k)-.5)*2.4,depth:.2+hash(id+47)*1.8});}
  }
 }
 function path(ctx,points){ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();}
 function font(size,weight=400){const{S}=api.view();o.font=`${weight} ${size*S}px "JetBrains Mono",monospace`;}
 function interference(t,strength){const{W,H,S}=api.view(),tick=Math.floor(t*20);if(strength<.001)return;
  o.save();o.globalCompositeOperation='screen';o.globalAlpha=strength*.34;o.filter='sepia(1) saturate(8) hue-rotate(275deg)';o.drawImage(canvas,-12*S*strength,0,W,H);o.filter='sepia(1) saturate(6) hue-rotate(135deg)';o.drawImage(canvas,15*S*strength,0,W,H);o.restore();
  for(let i=0;i<24;i++){const y=hash(i+tick*193)*H,h=(2+hash(i+92)*30)*S,shift=(hash(i+tick*317)-.5)*180*S*strength;o.globalAlpha=.16+strength*.55;o.drawImage(canvas,0,y,W,Math.min(h,H-y),shift,y,W,Math.min(h,H-y));}o.globalAlpha=1;
  o.fillStyle=`rgba(255,62,165,${strength*.075})`;for(let y=0;y<H;y+=4*S)o.fillRect(0,y,W,S*.7);
  o.strokeStyle=`rgba(0,224,255,${strength*.25})`;o.lineWidth=S;for(let i=0;i<8;i++){const x=hash(i+tick*37)*W;o.beginPath();o.moveTo(x,0);o.lineTo(x+(hash(i+8)-.5)*130*S,H);o.stroke();}
 }
 function errorCascade(t){const{W,H,S}=api.view(),build=smooth(.72,1.8,t),sweep=smooth(2.15,2.66,t);if(build<=0||sweep>=1)return;
  o.fillStyle=`rgba(3,6,10,${build*.60})`;o.fillRect(0,0,W,H);
  const tick=Math.floor(t*14),count=Math.min(16,Math.floor((t-.84)*17)+1);
  for(let i=0;i<count;i++){const side=i%2?1:-1,w=(360+hash(i)*40)*S,h=156*S;let x=W*.5+side*(195+hash(i+12)*190)*S-(side<0?w:0),y=H*(.10+hash(i+21)*.50);x+=side*sweep*W*(.7+hash(i+27));y-=sweep*sweep*H*.35;windows.error(x+(hash(i+tick)-.5)*5*S,y,w,h,i,clamp((t-.85-i*.05)*10)*(1-sweep),t);}
  windows.recovery(t);
 }
 function codeRain(t,strength){const{W,H,S}=api.view();if(strength<.001)return;o.save();font(9);for(let i=0;i<48;i++){const x=hash(i+971)*W,y=(hash(i+63)*H+t*(45+hash(i)*130)*S)%(H+120*S)-60*S;o.fillStyle=i%4?'rgba(255,62,165,.35)':'rgba(0,224,255,.55)';o.globalAlpha=strength*(.3+hash(i+16)*.7);for(let j=0;j<4;j++)o.fillText((Math.floor(hash(i*13+j)*65535)).toString(16).padStart(4,'0'),x,y+j*13*S);}o.restore();}
 function preImpact(t){const{W,H,S}=api.view(),charge=smooth(2.95,CRASH.hit,t);if(charge<=0)return;const [px,py]=ch.P;o.save();o.globalAlpha=charge*.9;o.strokeStyle='#ff3ea5';o.lineWidth=1.2*S;for(let i=0;i<32;i++){const a=i/32*Math.PI*2,r=(.42+hash(i)*.42)*Math.hypot(W,H),x=px+Math.cos(a)*r,y=py+Math.sin(a)*r;o.beginPath();o.moveTo(x,y);o.lineTo(px+(x-px)*(1-charge*.27),py+(y-py)*(1-charge*.27));o.stroke();}o.restore();}
 function breach(t){const{W,H,S,cw,chh}=api.view(),age=t-CRASH.hit;if(!captured)capture();api.cover(o);lastTransforms=[];
  const p=smooth(.10,1.13,age),energy=1-smooth(.5,1.4,age),[px,py]=point;
  for(const piece of pieces){const k=p*(.65+piece.depth*.65),dx=piece.cx-px,dy=piece.cy-py,scale=1+Math.pow(k,2)*piece.depth*3,tx=piece.cx+dx*k*.75,ty=piece.cy+dy*k*.75+H*k*k*.15,rotation=piece.spin*k;lastTransforms.push(tx,ty,scale,rotation);o.save();o.translate(tx,ty);o.rotate(rotation);o.scale(scale,scale);o.translate(-piece.cx,-piece.cy);path(o,piece.points);o.clip();o.globalAlpha=1-smooth(.33,1.25,age+piece.depth*.13);o.drawImage(image,0,0);if(piece.seed%5===0){o.globalCompositeOperation='screen';o.fillStyle='rgba(255,62,165,.17)';o.fillRect(0,0,W,H);}o.restore();if(age<.38){o.save();o.globalAlpha=(1-smooth(.08,.4,age))*.75;o.translate(tx,ty);o.rotate(rotation);o.scale(scale,scale);o.translate(-piece.cx,-piece.cy);path(o,piece.points);o.strokeStyle=piece.seed%4?'#ff3ea5':'#00e0ff';o.lineWidth=.7*S;o.stroke();o.restore();}}
  o.save();for(let i=0;i<180;i++){const a=hash(i)*Math.PI*2,speed=.2+hash(i+5)*1.4,travel=Math.pow(clamp(age/1.1),.65)*Math.hypot(W,H)*speed,x=px+Math.cos(a)*travel,y=py+Math.sin(a)*travel,sz=(2+hash(i+49)*8)*S*(1+age*2);o.globalAlpha=energy*(.4+hash(i+82)*.6);o.fillStyle='#06070a';o.strokeStyle=i%4?'#ff3ea5':'#00e0ff';o.lineWidth=S;o.fillRect(x,y,sz,sz*.6);o.strokeRect(x,y,sz,sz*.6);if(i%5===0){font(8);o.fillStyle='#eceef0';o.fillText('×',x,y-3*S);}}o.restore();
  if(age<.034){o.fillStyle='#eceef0';o.fillRect(0,0,W,H);}else if(age<.098){o.save();o.filter='invert(1)';o.drawImage(image,0,0);o.restore();o.fillStyle='#ff3ea5';o.fillRect(0,py-2*S,W,4*S);}
  if(age>.10&&age<.74){b.setTransform(1,0,0,1,0,0);b.globalAlpha=1;b.globalCompositeOperation='source-over';b.clearRect(0,0,W,H);b.drawImage(o.canvas,0,0);api.glyphPass(t,(1-smooth(.18,.74,age))*.8,.25);}
  if(age>.76){const a=smooth(.76,.90,age)*(1-smooth(1.18,1.45,age));o.save();o.globalAlpha=a;const y=H*.46;o.textAlign='center';o.font=`700 ${40*S}px system-ui,sans-serif`;o.fillStyle='#eceef0';o.fillText('YOUR TURN.',W/2,y);font(9);o.fillStyle='#b8bcc2';o.fillText('CONNECTION RESTORED',W/2,y+26*S);o.restore();}
  if(age>.2&&age<1.15){o.save();o.globalAlpha=energy*.25;o.fillStyle='#00e0ff';for(let i=0;i<12;i++){const y=hash(i+Math.floor(t*12)*71)*H;o.fillRect(0,y,W,(1+hash(i)*3)*S);}o.restore();}
 }
 function draw(t){lastTime=t;const{W,H}=api.view();o.setTransform(1,0,0,1,0,0);o.globalAlpha=1;o.globalCompositeOperation='source-over';o.clearRect(0,0,W,H);if(t>=CRASH.hit){breach(t);arcade.draw(t);damage.draw(t);return;}
  const failure=smooth(.64,.95,t)*(1-smooth(2.2,2.82,t));if(t>=.92&&!faultCaptured){faultFrame.width=W;faultFrame.height=H;fg.drawImage(canvas,0,0,W,H);faultCaptured=true;}
  if(faultCaptured&&t>=.92&&t<1.9){o.globalAlpha=.40;o.drawImage(faultFrame,0,0);o.globalAlpha=1;}
  interference(t,failure);codeRain(t,failure);errorCascade(t);windows.takeover(t);arcade.draw(t);preImpact(t);damage.draw(t);
 }
 return{reset,capture,draw,needsCapture:()=>!captured,inspect:()=>({captured,faultCaptured,phase:lastTime<CRASH.fault?'greeting':lastTime<CRASH.override?'failure':lastTime<CRASH.kick?'takeover':lastTime<CRASH.hit?'kick':'breach',fragments:pieces.length,particles:180,errorWindows:16,arcade:arcade.inspect(),damage:damage.inspect(),finite:lastTransforms.every(Number.isFinite),transformChecksum:lastTransforms.reduce((a,v,i)=>a+v*(i%7+1),0)})};
}
