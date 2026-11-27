/* Continuous XYZ deformations keep every Atlas node and real connection. */
export const ATLAS_FORMS=[
  {id:'atlas',name:'Atlas',description:'The original clustered volume.'},
  {id:'carbon',name:'Carbon',description:'A faceted, crystalline volume.'},
  {id:'tidal',name:'Tidal',description:'Long, twisting spatial currents.'},
  {id:'bloom',name:'Bloom',description:'An open, curled rosette.'},
  {id:'relay',name:'Relay',description:'An architectural grid in depth.'},
  {id:'silt',name:'Silt',description:'Folded, suspended sediment layers.'}
];
const TAU=Math.PI*2, clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const smooth=x=>x*x*x*(x*(x*6-15)+10);
const snap=(n,step)=>Math.round(n/step)*step+(n/step-Math.round(n/step))*step*.18;
export function formTarget(base,id){
  if(id==='atlas')return base.slice();
  if(!ATLAS_FORMS.some(s=>s.id===id))throw new Error('Unknown Atlas form');
  const out=new Float64Array(base.length);
  for(let i=0;i<base.length;i+=3){
    const x=base[i],y=base[i+1],z=base[i+2],u=Math.tanh(x/3.4),v=Math.tanh(y/2.5),w=Math.tanh(z/2.8);
    let a,b,c;
    if(id==='carbon'){
      const r=Math.hypot(u,v,w)||1,l=Math.abs(u)+Math.abs(v)+Math.abs(w)||1,k=(3.8+.6*r)/l;
      a=u*k;b=v*k;c=w*k;
    }else if(id==='tidal'){
      const angle=u*TAU*.85+v*.65,r=1.55+w*.65;
      a=u*5.2;b=Math.sin(angle)*r+v*.38;c=Math.cos(angle)*r;
    }else if(id==='bloom'){
      const angle=u*Math.PI,petals=.5+.5*Math.cos(angle*6),r=1.35+(v+1)*1.15+petals*.65;
      a=Math.cos(angle)*r;b=w*1.15+v*.8+Math.sin(v*2.1)*.6+petals*.5;c=Math.sin(angle)*r;
    }else if(id==='relay'){
      a=snap(u*4.3,1.05);b=snap(v*3,1);c=snap(w*3.5,1.05)+Math.round(v*3)%2*.18;
    }else{
      a=u*5;b=snap(v*2.1,.65)+Math.sin(u*3.8+w*1.8)*.8;c=w*3+Math.sin(u*4.3)*.9;
    }
    out[i]=a;out[i+1]=b;out[i+2]=c;
  }
  return out;
}
function assemblyStarts(target,id,span){
  const nodes=Array.from({length:target.length/3},(_,i)=>{
    const x=target[i*3],y=target[i*3+1],z=target[i*3+2];
    const score=id==='tidal'?x:id==='bloom'?Math.hypot(x,z)+y*.03:id==='atlas'?Math.hypot(x,y,z):y+z*.04+x*.01;
    return{i,score};
  });
  nodes.sort((a,b)=>a.score-b.score||a.i-b.i);
  const starts=new Float64Array(nodes.length);
  nodes.forEach(({i},rank)=>starts[i]=rank/Math.max(1,nodes.length-1)*span);
  return starts;
}
export class AtlasForms{
  constructor(physics){
    this.physics=physics;this.base=physics.rest.slice();this.targets=new Map([['atlas',this.base]]);
    this.current='atlas';this.target='atlas';this.progress=1;this.elapsed=0;this.duration=9;this.nodeDuration=.9;this.idle=0;this.auto=true;this.transition=null;
  }
  set(id,{instant=false}={}){
    if(!ATLAS_FORMS.some(s=>s.id===id))throw new Error('Unknown Atlas form');
    if(!this.targets.has(id))this.targets.set(id,formTarget(this.base,id));
    this.target=id;this.idle=0;this.elapsed=0;this.progress=0;
    const to=this.targets.get(id);
    this.transition={from:this.physics.rest.slice(),to,starts:assemblyStarts(to,id,this.duration-this.nodeDuration)};
    if(instant){this.apply(1);this.complete();}
  }
  apply(progress){
    const p=this.physics,{from,to,starts}=this.transition,time=progress*this.duration;
    // Advect the resting volume and solver history equally; drag displacement and momentum survive.
    for(let node=0;node<starts.length;node++){
      const local=progress===1?1:clamp((time-starts[node])/this.nodeDuration,0,1);
      if(local===0)continue;
      const blend=smooth(local),offset=node*3;
      for(let k=0;k<3;k++){
        const i=offset+k,next=local===1?to[i]:from[i]+(to[i]-from[i])*blend,delta=next-p.rest[i];p.rest[i]=next;
        p.positions[i]+=delta;p.previous[i]+=delta;p.display[i]+=delta;
      }
    }
    for(let i=0;i<p.links.length;i++){
      const [a,b]=p.links[i],ai=a*3,bi=b*3;
      p.lengths[i]=Math.max(.0001,Math.hypot(p.rest[ai]-p.rest[bi],p.rest[ai+1]-p.rest[bi+1],p.rest[ai+2]-p.rest[bi+2]));
    }
  }
  complete(){this.current=this.target;this.progress=1;this.transition=null;this.idle=0;}
  advance(dt,{held=false,autoHeld=false,reduced=false}={}){
    if(dt<=0||held||this.physics.pin)return false;
    if(reduced){if(this.transition){this.apply(1);this.complete();return true;}return false;}
    if(this.transition){
      this.elapsed+=dt;this.progress=clamp(this.elapsed/this.duration,0,1);this.apply(this.progress);
      if(this.progress===1)this.complete();return true;
    }
    if(this.auto&&!autoHeld){this.idle+=dt;if(this.idle>=28){const i=ATLAS_FORMS.findIndex(s=>s.id===this.current);this.set(ATLAS_FORMS[(i+1)%ATLAS_FORMS.length].id);}}
    return false;
  }
  diagnostics(){return{current:this.current,target:this.target,progress:this.progress,morphing:!!this.transition,auto:this.auto,idle:this.idle,duration:this.duration};}
}
