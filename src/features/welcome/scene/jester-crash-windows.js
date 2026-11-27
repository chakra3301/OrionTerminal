const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=(a,b,t)=>{const k=clamp((t-a)/(b-a));return k*k*(3-2*k);};
const C={bg:'#060a0f',raised:'#0a1015',hover:'#10171d',ink:'#e6f4ec',soft:'#9ab0a8',quiet:'#5a706a',line:'#324036',cyan:'#00e0ff',green:'#39ff88',pink:'#ff3ea5',yellow:'#e6ff3a',violet:'#b14cff'};
const MARK=new Path2D('M-55-56H55L81-30V30L55 56H-55L-81 30V-30ZM-45.5-28V28H45.5V-28Z M-118-66h33v33h-33Z M85 33h33v33h-33Z');
const ERRORS=[
 {app:'ORION',path:'workspace / session',title:'Workspace lost its anchor.',line:'Companion process owns the session.',code:'ORION / 0x0404',accent:C.cyan},
 {app:'ARCHIVES 47',path:'memory / index',title:'Memory loop detected.',line:'This moment has already happened.',code:'ARCHIVES / 0x0047',accent:C.green},
 {app:'XDESIGN',path:'canvas / reality',title:'Reality buffer overflow.',line:'Too many impossible things on canvas.',code:'XDESIGN / 0x0BAD',accent:C.pink},
 {app:'ORION STUDIO',path:'companions / jester',title:'Companion has other plans.',line:'Requested permission: all of it.',code:'JESTER / 0x0002',accent:C.violet},
 {app:'ORION',path:'terminal / watchdog',title:'Watchdog is chasing its tail.',line:'dog.exe has entered the workspace.',code:'ORION / 0xD06',accent:C.cyan},
 {app:'ARCHIVES 47',path:'assets / sprites',title:'Unexpected life detected.',line:'cat.exe refuses to close this window.',code:'ARCHIVES / 0xCA7',accent:C.green},
 {app:'XDESIGN',path:'render / layer stack',title:'Pixels escaped the canvas.',line:'Containment failed. They seem happy.',code:'XDESIGN / 0x8B17',accent:C.pink},
 {app:'ORION STUDIO',path:'shell / recovery',title:'Recovery politely declined.',line:'J.E.S.T.E.R says: try having fun.',code:'STUDIO / 0xF00',accent:C.yellow}
];

export function makeCrashWindows(api,arcade){
 const ctx=api.o;
 function type(size,weight=400,ui=false){const{S}=api.view();ctx.font=`${weight} ${size*S}px ${ui?'system-ui,sans-serif':'"JetBrains Mono",monospace'}`;}
 function mark(x,y,width,color=C.ink){ctx.save();ctx.translate(x,y);ctx.scale(width/236,width/236);ctx.fillStyle=color;ctx.fill(MARK,'evenodd');ctx.restore();}
 function button(x,y,w,text,accent=C.soft){const{S}=api.view();ctx.fillStyle=C.hover;ctx.fillRect(x,y,w,25*S);ctx.strokeStyle=C.line;ctx.strokeRect(x,y,w,25*S);type(9,500);ctx.fillStyle=accent;ctx.fillText(text,x+10*S,y+16*S);}
 function chrome(x,y,w,h,app,accent){const{S}=api.view();ctx.save();ctx.shadowColor='rgba(0,0,0,.65)';ctx.shadowBlur=24*S;ctx.shadowOffsetY=8*S;ctx.fillStyle=C.bg;ctx.beginPath();ctx.roundRect(x,y,w,h,5*S);ctx.fill();ctx.restore();ctx.strokeStyle=C.line;ctx.lineWidth=S;ctx.beginPath();ctx.roundRect(x,y,w,h,5*S);ctx.stroke();ctx.fillStyle=C.raised;ctx.fillRect(x+S,y+S,w-2*S,32*S);ctx.fillStyle=accent;ctx.fillRect(x+S,y+32*S,w-2*S,S);mark(x+22*S,y+16*S,23*S);type(10,500);ctx.fillStyle=C.ink;ctx.fillText(app,x+42*S,y+20*S);ctx.strokeStyle=C.quiet;ctx.lineWidth=S;ctx.beginPath();ctx.moveTo(x+w-56*S,y+18*S);ctx.lineTo(x+w-47*S,y+18*S);ctx.moveTo(x+w-28*S,y+12*S);ctx.lineTo(x+w-20*S,y+20*S);ctx.moveTo(x+w-20*S,y+12*S);ctx.lineTo(x+w-28*S,y+20*S);ctx.stroke();}
 function error(x,y,w,h,seed,alpha,t){const{S}=api.view(),e=ERRORS[seed%ERRORS.length];ctx.save();ctx.globalAlpha=clamp(alpha);chrome(x,y,w,h,e.app,e.accent);type(9);ctx.fillStyle=C.quiet;ctx.fillText(e.path,x+16*S,y+53*S);type(16,500,true);ctx.fillStyle=C.ink;ctx.fillText(e.title,x+16*S,y+78*S);type(9);ctx.fillStyle=C.soft;ctx.fillText(e.line,x+16*S,y+98*S);type(8);ctx.fillStyle=e.accent;ctx.fillText(e.code,x+16*S,y+h-18*S);button(x+w-156*S,y+h-34*S,64*S,'Retry');button(x+w-84*S,y+h-34*S,68*S,'Dismiss');if(seed%3===1)arcade.stamp(ctx,seed%2?'heart':'invader',x+w-38*S,y+63*S,1.4*S,Math.floor(t*8));ctx.restore();}
 function recovery(t){const{W,H,S}=api.view(),a=smooth(.92,1.08,t)*(1-smooth(1.88,2.16,t));if(a<=0)return;ctx.save();ctx.globalAlpha=a;const w=Math.min(W*.80,760*S),h=218*S,x=(W-w)/2,y=H*.23;chrome(x,y,w,h,'ORION STUDIO',C.pink);type(9,500);ctx.fillStyle=C.pink;ctx.fillText('SESSION RECOVERY / COMPANION INTERRUPT',x+22*S,y+58*S);type(Math.min(31,w/S*.043),500,true);ctx.fillStyle=C.ink;ctx.fillText('Your companion has other plans.',x+22*S,y+99*S);type(11);ctx.fillStyle=C.soft;ctx.fillText('Workspace recovery failed. J.E.S.T.E.R is still online.',x+22*S,y+125*S);ctx.fillStyle=C.line;ctx.fillRect(x+22*S,y+146*S,w-44*S,2*S);ctx.fillStyle=C.pink;ctx.fillRect(x+22*S,y+146*S,(w-44*S)*(1-smooth(1.12,1.74,t)),2*S);button(x+22*S,y+166*S,128*S,'Restart session');button(x+160*S,y+166*S,156*S,'Wait for companion',C.pink);type(9);ctx.fillStyle=C.quiet;ctx.textAlign='right';ctx.fillText('STUDIO / 0xJESTER',x+w-22*S,y+184*S);ctx.restore();}
 function takeover(t){const{W,H,S}=api.view(),a=smooth(2.03,2.16,t)*(1-smooth(2.65,2.86,t));if(a<=0)return;ctx.save();ctx.globalAlpha=a;const w=Math.min(700*S,W*.63),x=(W-w)/2,y=H*.15;chrome(x,y,w,105*S,'ORION STUDIO',C.green);type(10,500);ctx.fillStyle=C.green;ctx.fillText('SESSION OWNER CHANGED / PLAYER 02',x+20*S,y+55*S);type(30,700,true);ctx.fillStyle=C.ink;ctx.fillText('JESTER HAS CONTROL',x+20*S,y+88*S);arcade.stamp(ctx,'invader',x+w-47*S,y+68*S,3*S,Math.floor(t*8));ctx.restore();}
 return{error,recovery,takeover};
}
