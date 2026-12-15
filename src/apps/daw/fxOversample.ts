// A streaming polyphase pair for the studio filters and distortion rack.
// Each independent history uses 13 doubles per stage. Share the working
// array within one effect and allocate histories once, off the hot path.
export function makeHalfBand(){
  // Complementary half-band sections track the same passband phase as the EQ.
  // Persist both phases per side and stage, including the odd return.
  const poles=[.08672,.23588,.37840,.57892,.79854,.94890]
  const work=new Float64Array(16),previous=new Float64Array(8)
  function phaseFilter(z:Float64Array,offset:number,p:number,x:number){
    for(let j=p;j<6;j+=2){
      const y=z[offset+j]!+poles[j]!*x
      z[offset+j]=x-poles[j]!*y
      x=y
    }
    return x
  }
  function up(z:Float64Array,steps:number,x:number){
    work[0]=x
    for(let n=1,k=0;n<steps;n*=2,k+=13){
      for(let i=0;i<n;i++)previous[i]=work[i]!
      for(let i=0;i<n;i++){
        const v=previous[i]!
        work[2*i]=phaseFilter(z,k,0,v)
        work[2*i+1]=phaseFilter(z,k,1,v)
      }
    }
  }
  function down(z:Float64Array,steps:number,stages:number){
    for(let n=steps,k=13*(stages-1);n>1;n/=2,k-=13){
      for(let i=0;i<n/2;i++){
        const a=phaseFilter(z,k+6,0,work[2*i]!)
        const b=phaseFilter(z,k+6,1,work[2*i+1]!)
        work[i]=.5*(a+z[k+12]!)
        z[k+12]=b
      }
    }
    return work[0]!
  }
  return {up,down,work}
}
