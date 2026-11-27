/* The original Brain's firing/arrival rules, paced for the denser Atlas graph. */
export class NetworkActivity{
  constructor(count,links,radii,rnd=Math.random){
    this.links=links;this.rnd=rnd;this.fire=new Float32Array(count);this.rest=new Float32Array(count);
    this.adj=Array.from({length:count},()=>[]);links.forEach(([a,b],e)=>{this.adj[a].push(e);this.adj[b].push(e);});
    this.sources=radii.map((r,i)=>({r,i})).filter(({r,i})=>r>.012&&this.adj[i].length).map(({i})=>i);
    if(!this.sources.length)this.sources=this.adj.flatMap((edges,i)=>edges.length?[i]:[]);
    this.pulses=[];this.clock=0;this.next=.2;this.limit=32;this.lastHover=-1;this.firings=0;this.arrivals=0;this.relays=0;
  }
  fireCell(i,{from=-1,force=false}={}){
    if(i<0||i>=this.fire.length||(!force&&this.rest[i]>0))return false;
    this.fire[i]=1;this.rest[i]=1.4;this.firings++;
    const edges=this.adj[i],offset=Math.floor(this.rnd()*edges.length);
    for(let k=0;k<edges.length&&this.pulses.length<this.limit;k++){
      const e=edges[(k+offset)%edges.length];if(e===from||this.rnd()>.4)continue;
      this.pulses.push({e,dir:this.links[e][0]===i?1:-1,u:0,speed:.22+this.rnd()*.18});
    }
    return true;
  }
  advance(dt,{hover=-1,reduced=false}={}){
    if(dt<=0||reduced)return;
    this.clock+=dt;
    const decay=Math.exp(-dt*1.6);
    for(let i=0;i<this.fire.length;i++){this.fire[i]*=decay;this.rest[i]=Math.max(0,this.rest[i]-dt);}
    if(hover>=0&&hover!==this.lastHover)this.fireCell(hover,{force:true});this.lastHover=hover;
    const live=[],arrived=[];
    for(const p of this.pulses){p.u+=p.speed*dt;(p.u>=1?arrived:live).push(p);}
    this.pulses=live;
    for(const p of arrived){
      const target=this.links[p.e][p.dir===1?1:0];this.arrivals++;this.fire[target]=Math.max(this.fire[target],.35);
      if(this.rnd()<.25&&this.fireCell(target,{from:p.e}))this.relays++;
    }
    if(this.clock>=this.next&&this.sources.length){
      this.next=this.clock+.4+this.rnd()*.4;
      this.fireCell(this.sources[Math.floor(this.rnd()*this.sources.length)]);
    }
  }
  diagnostics(){return{pulses:this.pulses.length,litNodes:this.fire.filter(v=>v>.05).length,firings:this.firings,arrivals:this.arrivals,relays:this.relays};}
}
