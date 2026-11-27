/* World-space springs retain the approved layout as their resting volume. */
export class NetworkPhysics {
  constructor(points,links,radii) {
    this.count=points.length;
    this.rest=new Float64Array(points.flatMap(p=>[p.x,p.y,p.z]));
    this.positions=this.rest.slice();this.previous=this.rest.slice();this.display=new Float32Array(this.rest);
    this.velocity=new Float64Array(this.rest.length);this.force=new Float64Array(this.rest.length);
    this.links=links;this.neighbors=Array.from({length:this.count},()=>[]);
    this.lengths=new Float64Array(links.length);this.mass=new Float64Array(this.count);
    this.radii=radii.map(r=>.026+r*.8);
    links.forEach(([a,b],i)=>{this.neighbors[a].push(b);this.neighbors[b].push(a);this.lengths[i]=Math.hypot(...[0,1,2].map(k=>this.rest[a*3+k]-this.rest[b*3+k]));});
    this.mass.forEach((_,i)=>this.mass[i]=1/(1+this.neighbors[i].length*.1));
    this.pin=null;this.accumulator=0;this.awake=false;this.quiet=0;this.steps=0;this.peakSpeed=0;
  }
  wake(){this.awake=true;this.quiet=0;}
  grab(index){this.release(false);this.pin={index,target:Array.from(this.positions.slice(index*3,index*3+3)),velocity:[0,0,0],lastMove:0};this.wake();}
  move(target,now) {
    if(!this.pin)return;
    const p=this.pin,dt=Math.max(1/240,Math.min(.08,(now-p.lastMove)/1000));
    const length=Math.hypot(...target),bound=length>22?22/length:1;
    target=target.map(x=>x*bound);
    p.velocity=target.map((x,k)=>(x-p.target[k])/dt);const speed=Math.hypot(...p.velocity);
    if(speed>10)p.velocity=p.velocity.map(v=>v*10/speed);
    p.target=target;p.lastMove=now;
    for(let k=0;k<3;k++)this.positions[p.index*3+k]=this.previous[p.index*3+k]=this.display[p.index*3+k]=target[k];
    this.wake();
  }
  release(carry=true,now=0) {
    if(!this.pin)return;
    const p=this.pin;
    for(let k=0;k<3;k++)this.velocity[p.index*3+k]=carry&&now-p.lastMove<110?p.velocity[k]*.42:0;
    this.pin=null;this.wake();
  }
  advance(delta) {
    if(!this.awake||delta<=0)return false;
    const h=1/120;this.accumulator+=Math.min(.05,delta);let count=0;
    while(this.accumulator>=h&&count++<6){this.integrate(h);if(!this.awake){this.accumulator=0;break;}this.accumulator-=h;}
    const blend=this.accumulator/h;
    for(let i=0;i<this.positions.length;i++)this.display[i]=this.previous[i]+(this.positions[i]-this.previous[i])*blend;
    if(this.pin)for(let k=0;k<3;k++)this.display[this.pin.index*3+k]=this.pin.target[k];
    return true;
  }
  integrate(h) {
    const p=this.positions,v=this.velocity,f=this.force,home=this.rest;
    this.previous.set(p);f.fill(0);
    for(let e=0;e<this.links.length;e++){
      const [a,b]=this.links[e],ai=a*3,bi=b*3,dx=p[bi]-p[ai],dy=p[bi+1]-p[ai+1],dz=p[bi+2]-p[ai+2];
      const d=Math.max(.0001,Math.hypot(dx,dy,dz));
      const spring=(d-this.lengths[e])*38/d;
      f[ai]+=dx*spring;f[ai+1]+=dy*spring;f[ai+2]+=dz*spring;
      f[bi]-=dx*spring;f[bi+1]-=dy*spring;f[bi+2]-=dz*spring;
    }
    // Local collision separation uses the app Brain's neighboring-cell approach.
    const cells=new Map(),cell=.16,coords=new Int32Array(this.count*3),key=(x,y,z)=>x+256+(y+256)*512+(z+256)*262144;
    for(let i=0;i<this.count;i++){
      const off=i*3,x=Math.floor(p[off]/cell),y=Math.floor(p[off+1]/cell),z=Math.floor(p[off+2]/cell),k=key(x,y,z);coords[off]=x;coords[off+1]=y;coords[off+2]=z;
      const bucket=cells.get(k);if(bucket)bucket.push(i);else cells.set(k,[i]);
    }
    for(let i=0;i<this.count;i++){
      const ai=i*3,x=coords[ai],y=coords[ai+1],z=coords[ai+2];
      for(let gx=-1;gx<=1;gx++)for(let gy=-1;gy<=1;gy++)for(let gz=-1;gz<=1;gz++){
        const bucket=cells.get(key(x+gx,y+gy,z+gz));if(!bucket)continue;
        for(const j of bucket){if(j<=i)continue;const bi=j*3;let dx=p[bi]-p[ai],dy=p[bi+1]-p[ai+1],dz=p[bi+2]-p[ai+2];
          let d=Math.hypot(dx,dy,dz);const gap=this.radii[i]+this.radii[j];if(d>=gap)continue;
          if(d<.0001){dx=.0001;dy=(i%2?1:-1)*.0001;d=Math.hypot(dx,dy,dz);}
          const repel=Math.min(2,(gap-d)*18)/d;
          f[ai]-=dx*repel;f[ai+1]-=dy*repel;f[ai+2]-=dz*repel;
          f[bi]+=dx*repel;f[bi+1]+=dy*repel;f[bi+2]+=dz*repel;
        }
      }
    }
    const damping=Math.exp(-4.8*h);let peak=0;
    for(let i=0;i<this.count;i++){
      const off=i*3;
      if(this.pin?.index===i){for(let k=0;k<3;k++){p[off+k]=this.pin.target[k];v[off+k]=0;}continue;}
      for(let k=0;k<3;k++)v[off+k]=(v[off+k]+(f[off+k]*this.mass[i]+(home[off+k]-p[off+k])*1.8)*h)*damping;
      const speed=Math.hypot(v[off],v[off+1],v[off+2]);peak=Math.max(peak,speed);
      if(speed>9)for(let k=0;k<3;k++)v[off+k]*=9/speed;
      for(let k=0;k<3;k++)p[off+k]+=v[off+k]*h;
    }
    this.peakSpeed=peak;this.steps++;
    this.quiet=!this.pin&&peak<.015?this.quiet+h:0;
    if(this.quiet>.6){this.awake=false;this.velocity.fill(0);this.previous.set(p);this.display.set(p);this.accumulator=0;}
  }
  reset(){this.positions.set(this.rest);this.previous.set(this.rest);this.display.set(this.rest);this.velocity.fill(0);this.pin=null;this.awake=false;this.accumulator=0;this.quiet=0;this.peakSpeed=0;}
  diagnostics(){return{nodes:this.count,connections:this.links.length,solver:'fixed 120 Hz / local collision grid / rest-length springs',awake:this.awake,pinned:this.pin?.index??-1,steps:this.steps,peakSpeed:this.peakSpeed,finite:this.positions.every(Number.isFinite)};}
}
