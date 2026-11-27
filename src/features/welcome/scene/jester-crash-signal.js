const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=(a,b,t)=>{const k=clamp((t-a)/(b-a));return k*k*(3-2*k);};
const hash=i=>{const x=Math.sin(i*127.1+61.7)*43758.5453;return x-Math.floor(x);};
const PACKETS=[
 [.58,.76,.58,.58,'hold',1],
 [.76,.90,.44,.70,'replay',1],
 [.90,1.08,.70,.70,'hold',1],
 [1.08,1.22,.49,.82,'replay',1],
 [1.22,1.42,.98,1.12,'dropped frames',.9],
 [1.42,1.60,1.12,1.12,'hold',1],
 [1.60,1.78,1.12,.81,'rewind',1],
 [1.78,1.93,1.42,1.42,'hold',1],
 [1.93,2.10,1.90,2.12,'dropped frames',.9],
 [2.10,2.29,2.12,2.12,'hold',.9],
 [2.29,2.43,1.98,2.13,'replay',1],
 [2.43,2.56,2.13,2.13,'hold',.8],
 [2.56,2.80,2.13,2.80,'catch-up',.55],
 [2.80,2.95,2.80,2.80,'hold',.8],
 [2.95,3.02,2.84,2.95,'replay',.85],
 [3.02,3.13,2.88,2.88,'hold',.9],
 [3.13,3.24,2.88,3.24,'catch-up',.5]
];

export function sampleCrashSignal(t){
 const index=PACKETS.findIndex(([start,end])=>t>=start&&t<end);
 if(index<0)return{poseTime:t>3.48?Math.max(3.48,t-.12):t,mode:t>=3.48&&t<3.60?'impact hold':'live',packet:-1,strength:0,x:0,y:0,z:0,yaw:0};
 const[start,end,from,to,mode,power]=PACKETS[index],u=(t-start)/(end-start),progress=mode==='dropped frames'?Math.floor(u*4)/4:u;
 const strength=power*smooth(.55,.66,t)*(1-smooth(3.13,3.24,t)),tick=mode==='hold'?0:Math.floor((t-start)*14);
 return{poseTime:from+(to-from)*progress,mode,packet:index,strength,x:(hash(index*11+tick)-.5)*.48*strength,y:(hash(index+23)-.5)*.035*strength,z:(hash(index+74)-.5)*.09*strength,yaw:(hash(index+91)-.5)*.10*strength};
}
