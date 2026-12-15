import type { Wave } from './waveData'

// Pack the stereo pair into one complex FFT. The sum of powers at +k and
// -k is independent of the phase relationship between the two channels.
// Real, symmetric gains preserve that relationship through resynthesis.
export function stereoFrame(size:number) {
  if(size<4||size>32768||(size&(size-1))!==0)throw Error('Invalid FFT size')
  const bits=Math.log2(size)
  const angle=Float64Array.from({length:size},(_,i)=>2*Math.PI*i/size)
  const cos=angle.map(Math.cos),sin=angle.map(Math.sin)
  const taper=cos.map(x=>.5-.5*x)
  const order=Uint16Array.from({length:size},(_,i)=>{
    let n=i,index=0
    for(let j=0;j<bits;j++){index=index*2+(n&1);n>>=1}
    return index
  })
  const real=new Float64Array(size),imag=new Float64Array(size)
  const powers=new Float64Array(size/2+1)
  function transform(sign:number) {
    for(let width=2;width<=size;width*=2) {
      const half=width/2
      for(let block=0;block<size;block+=width) {
        for(let k=0;k<half;k++) {
          const i=block+k,j=i+half,phase=k*size/width
          const c=cos[phase]!,s=sign*sin[phase]!
          const r=real[j]!*c-imag[j]!*s,m=imag[j]!*c+real[j]!*s
          real[j]=real[i]!-r
          imag[j]=imag[i]!-m
          real[i]=real[i]!+r
          imag[i]=imag[i]!+m
        }
      }
    }
  }
  function analyze(wave:Wave,center:number) {
    for(let i=0;i<size;i++) {
      const src=center+i-size/2,dst=order[i]!,gain=taper[i]!
      real[dst]=(wave.left[src]??0)*gain
      imag[dst]=(wave.right[src]??0)*gain
    }
    transform(-1)
    const scale=4/(size*size)
    for(let i=0;i<powers.length;i++) {
      const j=(size-i)%size
      powers[i]=(real[i]!**2+real[j]!**2+imag[i]!**2+imag[j]!**2)*scale
    }
    return powers
  }
  function overlap(wave:Wave,center:number,gains:Float64Array) {
    for(let i=0;i<size;i++) {
      const j=order[i]!
      if(j<i)continue
      const a=gains[Math.min(i,size-i)]!,b=gains[Math.min(j,size-j)]!
      const r=real[i]!,m=imag[i]!
      real[i]=real[j]!*b
      imag[i]=imag[j]!*b
      real[j]=r*a
      imag[j]=m*a
    }
    transform(1)
    // The sum of four overlapping periodic Hann squares is exactly 3/2.
    const scale=2/(3*size)
    const offset=center-size/2
    for(let j=Math.max(0,-offset);j<Math.min(size,wave.left.length-offset);j++) {
      const i=offset+j,w=taper[j]!*scale
      wave.left[i]=wave.left[i]!+real[j]!*w
      wave.right[i]=wave.right[i]!+imag[j]!*w
    }
  }
  // Store the packed frame for multiple masks and recover stereo correlation
  // before inverse transforms. L+iR at k and -k encode both complex channels.
  function snapshot() {
    return {real:new Float64Array(size),imag:new Float64Array(size),power:new Float64Array(powers.length)}
  }
  type Spectrum=ReturnType<typeof snapshot>
  function save(frame:Spectrum) {
    frame.real.set(real)
    frame.imag.set(imag)
    frame.power.set(powers)
  }
  function restore(frame:Spectrum) {
    real.set(frame.real)
    imag.set(frame.imag)
  }
  function correlation(frame:Spectrum,k:number) {
    const j=k?size-k:0
    const a=frame.real[k]!,b=frame.imag[k]!,c=frame.real[j]!,d=frame.imag[j]!
    return 2*(a*d+b*c)/(a*a+b*b+c*c+d*d+1e-18)
  }
  // Render one real-valued cycle from one-sided Fourier series amplitudes.
  // Inverse transform is unscaled, so a cosine coefficient of one peaks at one.
  function periodic(sine:Float64Array,cosine:Float64Array){
    real.fill(0)
    imag.fill(0)
    for(let k=1;k<Math.min(size/2,sine.length,cosine.length);k++){
      const a=order[k]!,b=order[size-k]!
      real[a]=real[b]=cosine[k]!*.5
      imag[b]=sine[k]!*.5
      imag[a]=-imag[b]!
    }
    transform(1)
    return Float32Array.from(real)
  }
  return {analyze,overlap,snapshot,save,restore,correlation,periodic}
}
