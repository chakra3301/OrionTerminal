/* Captured Studio artwork, projected through the shared real 3D camera. */
import {drawVeins,ensureNetwork,stepNetwork,fireCell,seeded} from '../veins';
export function drawOriginalBrain(ctx,w,h,m,projected,t,zoom,preview){
  const dark=m.appearance.mode==='dark';
  let seed=0;m.originalNet??=ensureNetwork(null,m.points.length,m.links,()=>seeded(seed++,31));
  const dt=m.originalTime==null?0:Math.max(0,Math.min(.05,t-m.originalTime));m.originalTime=t;
  m.originalClock=(m.originalClock||0)+dt;
  if(!preview)stepNetwork(m.originalNet,m.originalClock,dt,{spontaneous:!m.reduced,rnd:()=>seeded(seed++,Math.floor(m.originalClock*23))});
  if(!m.reduced&&m.hover>=0&&m.hover!==m.originalHover)fireCell(m.originalNet,m.hover,{force:true});m.originalHover=m.hover;
  const proj=new Float32Array(projected.length*3),nodes=[],veins=[];
  for(let i=0;i<projected.length;i++){
    const p=projected[i],depth=Math.max(.35,Math.min(1.5,15.5/p.viewDepth));proj.set([p.x,p.y,depth],i*3);
    if(!p.visible)continue;
    const emphasis=m.emphasisAttribute.array[i];
    nodes.push({i,root:Math.min(4.5,.9+Math.sqrt(m.physics.neighbors[i].length)*.75)*Math.sqrt(zoom)*(.75+Math.min(1,depth)*.5),alpha:emphasis*(.6+Math.min(1,depth)*.4),focus:i===m.hover?.7:i===m.selected?1:0});
  }
  m.links.forEach(([a,b],e)=>{if(projected[a].visible&&projected[b].visible)veins.push({e,alpha:(.6+Math.min(1,(proj[a*3+2]+proj[b*3+2])/2)*.6)*Math.min(m.emphasisAttribute.array[a],m.emphasisAttribute.array[b])});});
  const rgb=hex=>[1,3,5].map(k=>parseInt(hex.slice(k,k+2),16)).join(', '),custom=m.customColours;
  drawVeins({ctx,t,proj,net:m.originalNet,nodes,veins,ink:custom?rgb(custom.threads):dark?'230, 244, 236':'39, 52, 48',nodeInk:custom?rgb(custom.nodes):undefined,cool:custom?rgb(custom.threads):dark?'111, 142, 150':'90, 112, 119',accent:custom?rgb(custom.nodes):dark?'156, 203, 230':'63, 97, 109',paper:dark?'3, 6, 10':'244, 244, 241',zoom,additive:dark,fieldRadius:0,cx:w/2,cy:h/2,sway:m.reduced?0:1});
}
