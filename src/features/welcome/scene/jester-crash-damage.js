import {sampleCrashSignal} from './jester-crash-signal.js';
const hash=i=>{const x=Math.sin(i*127.1+61.7)*43758.5453;return x-Math.floor(x);};

export function makeCrashDamage(api){
 const copy=document.createElement('canvas'),g=copy.getContext('2d'),ctx=api.o;let values=[],last=null;
 function reset(){values=[];last=null;}
 function draw(t){const signal=sampleCrashSignal(t);last=signal;values=[];const strength=signal.strength;if(strength<.01)return;
  const{W,H,S}=api.view(),tick=Math.floor(t*11),jump=(40+70*strength)*S;
  if(copy.width!==W||copy.height!==H){copy.width=W;copy.height=H;}g.clearRect(0,0,W,H);g.drawImage(ctx.canvas,0,0);
  ctx.save();ctx.globalCompositeOperation='screen';ctx.globalAlpha=.46*strength;ctx.filter='sepia(1) saturate(9) hue-rotate(275deg)';ctx.drawImage(api.canvas,-jump,0,W,H);ctx.filter='sepia(1) saturate(9) hue-rotate(135deg)';ctx.drawImage(api.canvas,jump*.65,0,W,H);ctx.restore();
  ctx.save();
  for(let i=0;i<9;i++){
   const seed=tick*131+i,y=Math.floor(H*(.13+hash(seed)*.71)),h=Math.min(H-y,Math.max(1,Math.round((9+hash(seed+19)*33)*S))),shift=Math.round((hash(seed+51)-.5)*590*S*strength);
   values.push(y,h,shift);ctx.globalAlpha=.92*strength;ctx.fillStyle='#03060a';ctx.fillRect(0,y,W,h);ctx.drawImage(api.canvas,0,y,W,h,shift,y,W,h);ctx.drawImage(copy,0,y,W,h,shift,y,W,h);
   ctx.globalAlpha=strength*.8;ctx.fillStyle=i%2?'#00e0ff':'#ff3ea5';ctx.fillRect(0,y,W,Math.max(1,S));
  }
  for(let i=0;i<36;i++){
   const seed=tick*71+i;if(hash(seed)<.38)continue;const x=Math.round(W*(.33+hash(seed+7)*.34)),y=Math.round(H*(.22+hash(seed+13)*.60)),w=Math.round((8+hash(seed+18)*58)*S),h=Math.round((4+hash(seed+33)*15)*S);
   values.push(x,y,w,h);ctx.globalAlpha=strength*(.35+hash(seed+41)*.5);ctx.fillStyle=i%5?'#03060a':'#ff3ea5';ctx.fillRect(x,y,w,h);ctx.globalAlpha=strength*.6;ctx.strokeStyle=i%2?'#00e0ff':'#ff3ea5';ctx.lineWidth=S;ctx.strokeRect(x,y,w,h);
  }
  ctx.globalAlpha=strength;ctx.font=`500 ${11*S}px "JetBrains Mono",monospace`;ctx.fillStyle='#00e0ff';ctx.fillText(`STUDIO / FRAME SYNC LOST / ${signal.mode.toUpperCase()}`,W*.34,H*.085);ctx.restore();
 }
 return{reset,draw,inspect:()=>({mode:last?.mode||'live',packet:last?.packet??-1,strength:last?.strength||0,bands:values.length?9:0,finite:values.every(Number.isFinite),checksum:values.reduce((a,v,i)=>a+v*(i%7+1),0)})};
}
