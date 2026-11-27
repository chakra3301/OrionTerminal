const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=(a,b,t)=>{const k=clamp((t-a)/(b-a));return k*k*(3-2*k);};
const hash=i=>{const x=Math.sin(i*127.1+61.7)*43758.5453;return x-Math.floor(x);};
const INK={o:'#03060a',d:'#324036',g:'#5a706a',s:'#9ab0a8',w:'#e6f4ec',p:'#ff3ea5',c:'#00e0ff',y:'#e6ff3a',v:'#b14cff',n:'#39ff88'};
const ART={
 dog:[
  '......................oooo..',
  '....ooo..............ogwwo..',
  '...ogwoooo..........ogwswo..',
  '..ogwwoggggooo.....ogwsswo..',
  '..ogswggggggggo....ogwsgwo..',
  '.ogsgggggggggggo...ogwsgwo..',
  '.oggggggggggggggo...ogwgo...',
  '.oggggssggggggggo....ogo....',
  '.ogggswwsggggggggo...ogo....',
  '..ogswwwwggggggggo..oggo....',
  '..ogwwowwwgggowwgo.ogggo....',
  '..ogwwowwwggwowwgo.ggggo....',
  '...ogwwwwwwwowwgoooggggo....',
  '...ogwwwowwwwwwoggggggo....',
  '....ogwwwowwwwogggggggo....',
  '....ogsswwwwwoggggggggo....',
  '...ogggsssssggggggggggo....',
  '..ogggggwwggggggggggggo....',
  '..oggggwwwgggggggggggo.....',
  '..ogggwwwwgggggggggggo.....',
  '..ogggwwwwggggoooggggo.....',
  '..ogggwwwgggggo..oggggo....',
  '..ogswwwoggggo...ogswwo....',
  '..ogwwwo.ogwwo...ogwwwo....',
  '...oooo...oooo....oooo.....'
 ],
 cat:[
  '...oo.......oo......',
  '..oggo.....oggo.....',
  '..ogpgooooogpgo.....',
  '..ogggggggggggo.....',
  '.ogggssggssggggo....',
  '.oggswwggwwsgggo....',
  '.ogwwowwwowwgggo....',
  '.ogwwowwwowwgggo....',
  '..owwwwpwwwwwgo.....',
  '...owwwowwwwgo......',
  '...ogwwwwwgggo......',
  '...ogsswssgggo......',
  '...oggwwwggggo...oo.',
  '..ogggwwwgggggo.oggo',
  '..ogggwwwgggggo.oggo',
  '..ogggwwwgggggo.oggo',
  '..ogggwwwggggggoogo.',
  '..ogswwooogswwoogo..',
  '...oooo...oooooo....'
 ],
 heart:['..ooo...ooo..','.opppo.opppo.','opwwppppppppo','opwpppppppppo','opppppppppppo','.opppppppppo.','..opppppppo..','...opppppo...','....opppo....','.....opo.....','......o......'],
 star:['......o......','.....oyo.....','.....ywy.....','....oywyo....','oooooywyooooo','oywwwwwwwwyyo','.oyyyyyyyyyo.','..oyyyyyyyo..','...oyyyyyo...','..oyyyoyyyo..','..oyyo.oyyo..','.oyyo...oyyo.','.ooo.....ooo.'],
 ghost:['....oooooo....','..oovvvvvvoo..','.ovvwwvvvvvvo.','ovwwwwvvvvvvvo','ovwwowvwwovvvo','ovwwowvwwovvvo','ovvvvwwvvvvvvo','ovvvvovovvvvvo','ovvvvvvvvvvvvo','ovvvvvvvvvvvvo','ovvovvvvovvvvo','ovo.ovvo.ovvvo','oo...oo...oooo'],
 skull:['....ooooooo....','..oowwwwwwwoo..','.owwsswwwwwwwo.','owwsswwwwwwwwwo','owwwoowwwwoowwo','owwwooowwooowwo','owwwooowwooowwo','.owwwwwwwwwwwo.','..owwwwowwwwo..','...owwoowwwo...','...owwwwwwwo...','...owowowowo...','....ooooooo....'],
 potion:['....oooooo....','....owwwwo....','....oggggo....','....owwwwo....','...owwsswwo...','..owwssssswo..','.owwsscccsswo.','owwsscccccsswo','owwsscccccsswo','owwccccccccswo','owwccccccccswo','owsccccccccswo','owsccccccccswo','.oscccccccsso.','..oosssssoo...','....ooooo.....'],
 sword:['............ooo','...........owwo','..........owwso','.........owwso.','........owwso..','.......owwso...','......owwso....','.....owwso.....','..ooowwso......','..oyowsso......','...oyoso.......','....oyo........','...ogoyo.......','..oggooyo......','.oggo..oo......','oyyo...........','.oo............'],
 cherry:['.........oono...','.......oonno....','.....oonno......','....onno........','...onno.no......','...ono..no......','..opppo.opppo...','.opwwppo.oppppo.','opwwppppo.oppppo','opppppppo.oppppo','.opppppo..opppo.','..ooooo....ooo..'],
 floppy:['.oooooooooooo.','occcowwwwoccco','occcowwowoccco','occcowwowoccco','occcowwwwoccco','occcooooooccco','occcccccccccco','occcccccccccco','ocooooooooocco','ocowwwwwwwwoco','ocowggggwwwoco','ocowwwwwwwwoco','ocowggggwwwoco','ocowwwwwwwwoco','ocowwwwwwwwoco','.oooooooooooo.'],
 invader:['..o.......o..','...o.....o...','..onnnnnnno..','.onoonnnoono.','onnnnnnnnnnno','ononnnnnnnono','ono.......ono','...oo...oo...'],
 mushroom:['.....ooooo.....','...ooppwwpoo...','..oppwwwwpppo..','.opppwwwpppppo.','opwwppppppwwppo','opwwppppppwwppo','opppppppppppppo','ooooooooooooooo','...owwwwwwwo...','...owwowowwo...','...owwwwwwwo...','....owwwwwo....','.....ooooo.....']
};
const CAST=[
 {name:'dog',x:.79,y:.59,unit:6,at:.94},
 {name:'cat',x:.30,y:.56,unit:6,at:1.10},
 {name:'heart',x:.39,y:.19,unit:5,at:.82},
 {name:'heart',x:.87,y:.32,unit:4,at:1.26},
 {name:'ghost',x:.87,y:.50,unit:5,at:1.40},
 {name:'skull',x:.72,y:.30,unit:4,at:1.60},
 {name:'star',x:.88,y:.17,unit:5,at:1.02},
 {name:'potion',x:.31,y:.31,unit:4,at:1.32},
 {name:'sword',x:.69,y:.14,unit:4,at:1.72},
 {name:'cherry',x:.38,y:.72,unit:4,at:1.54},
 {name:'floppy',x:.21,y:.43,unit:4,at:1.86},
 {name:'invader',x:.79,y:.79,unit:5,at:1.18},
 {name:'mushroom',x:.65,y:.75,unit:4,at:1.96},
 {name:'heart',x:.76,y:.47,unit:3,at:2.22},
 {name:'star',x:.27,y:.19,unit:3,at:2.10},
 {name:'invader',x:.91,y:.69,unit:3,at:2.02}
];

export function makePixelArcade(api){
 const cache=new Map();let transforms=[],lastTime=0;
 for(const[name,rows]of Object.entries(ART))for(let frame=0;frame<4;frame++){
  const canvas=document.createElement('canvas');canvas.width=Math.max(...rows.map(r=>r.length));canvas.height=rows.length;const ctx=canvas.getContext('2d');
  rows.forEach((row,y)=>[...row].forEach((key,x)=>{if(INK[key]){ctx.fillStyle=INK[key];ctx.fillRect(x,y,1,1);}}));
  if(name==='cat'||name==='dog'){
   if(frame===2){const y=name==='cat'?6:10,x=name==='cat'?[5,9]:[6,13];ctx.fillStyle=INK.w;for(const eye of x)ctx.fillRect(eye,y,1,2);ctx.fillStyle=INK.o;for(const eye of x)ctx.fillRect(eye,y+1,2,1);}
  }
  if(name==='invader'&&frame%2){ctx.clearRect(0,6,canvas.width,2);ctx.fillStyle=INK.n;ctx.fillRect(0,6,2,2);ctx.fillRect(11,6,2,2);ctx.fillStyle=INK.o;ctx.fillRect(2,7,2,1);ctx.fillRect(9,7,2,1);}
  if(name==='ghost'&&frame%2){ctx.fillStyle=INK.v;ctx.fillRect(2,11,2,1);ctx.fillRect(9,11,2,1);}
  cache.set(`${name}:${frame}`,canvas);
 }
 function stamp(ctx,name,x,y,unit,frame=0,alpha=1){const sprite=cache.get(`${name}:${frame%4}`);if(!sprite)return;const u=Math.max(1,Math.round(unit));ctx.save();ctx.imageSmoothingEnabled=false;ctx.globalAlpha*=clamp(alpha);ctx.drawImage(sprite,Math.round(x-sprite.width*u/2),Math.round(y-sprite.height*u/2),sprite.width*u,sprite.height*u);ctx.restore();}
 function draw(t){lastTime=t;transforms=[];const{W,H,S}=api.view(),ctx=api.o,burst=smooth(3.48,4.65,t),fade=1-smooth(4.05,4.8,t);if(t<.78||fade<=0)return;
  for(let i=0;i<CAST.length;i++){const actor=CAST[i],age=t-actor.at;if(age<0)continue;const tick=Math.floor(age*8),u=Math.max(1,Math.round(actor.unit*S)),hop=Math.round(Math.abs(Math.sin(tick*.6+i))*4)*u,entrance=1-Math.pow(1-clamp(age/.2),3),side=actor.x<.5?-1:1;
   let x=actor.x*W+Math.round(Math.sin(tick*.32+i)*4)*u+side*(1-entrance)*70*S,y=actor.y*H-hop-(1-entrance)*40*S;
   x+=(actor.x*W-W*.5)*burst*(.5+hash(i)*1.2);y+=(actor.y*H-H*.45)*burst*1.7+H*burst*burst*.14;
   transforms.push(x,y,u,entrance,fade);ctx.save();ctx.globalAlpha=entrance*fade;const turn=t>=3.60?Math.floor(burst*(2+hash(i)*4))*Math.PI*.5*side:0;ctx.translate(Math.round(x),Math.round(y));ctx.rotate(turn);stamp(ctx,actor.name,0,0,u,(i<2?Math.floor(age*1.7):tick)%4);ctx.restore();
   if(i<2&&t>2.03&&t<3.35){ctx.save();ctx.globalAlpha=fade;ctx.font=`500 ${10*S}px "JetBrains Mono",monospace`;ctx.textAlign='center';ctx.fillStyle=INK.n;ctx.fillText(i?'CAT.EXE / ONLINE':'DOG.EXE / GOOD BOY',x,y+(ART[actor.name].length/2+3)*u);ctx.restore();}
  }
  if(t>2.12&&t<3.38){const a=smooth(2.12,2.25,t)*(1-smooth(3.15,3.38,t));ctx.save();ctx.globalAlpha=a;ctx.font=`500 ${11*S}px "JetBrains Mono",monospace`;ctx.textAlign='right';ctx.fillStyle=INK.w;ctx.fillText('PLAYER 02  /  J.E.S.T.E.R',W-40*S,57*S);for(let i=0;i<3;i++)stamp(ctx,'heart',W-(56+i*48)*S,92*S,2.7*S,Math.floor(t*6)%4);ctx.restore();}
 }
 return{stamp,draw,reset:()=>{transforms=[];lastTime=0;},inspect:()=>({kinds:Object.keys(ART),instances:CAST.length,cachedFrames:cache.size,visible:transforms.length/5,time:lastTime,finite:transforms.every(Number.isFinite),checksum:transforms.reduce((a,v,i)=>a+v*(i%7+1),0)})};
}
