import { defaultWaveCurve, settings } from './fx'
import { clamp, type Effect } from './model'

// Four documented WaveShaper state revisions. The curve is a native
// articulator map, with the shape attached to each destination point.
// See fileformats.org/audio/music-project/flp/plugin/fruity-waveshaper/.
const tails=new Map([[1,20],[4,20],[0x20003,24],[0x40003,26]])

export function readWaveShaper(view:DataView):Effect|undefined{
  const word=(offset:number)=>view.getUint32(offset,true)
  if(view.byteLength<34||word(22)!==3)return
  const suffix=tails.get(word(0))
  const stride=[12,16,24,24][word(26)]
  const count=word(30)
  if(!suffix||!stride||count<2||count>2048)return
  const end=34+count*stride
  if(view.byteLength!==end+suffix)return
  const pre=word(4),blend=word(8),post=word(12)
  const bipolar=view.getUint8(16),dc=view.getUint8(17),oversample=word(18)
  const hq=suffix===26?view.getUint8(end+24):0
  const smooth=suffix===26?view.getUint8(end+25):0
  if(pre<64||pre>192||blend>128||post>128||oversample>4||Math.max(dc,bipolar,hq,smooth)>1)return
  const curve=[]
  let x=0
  for(let at=34;at<end;at+=stride){
    const delta=stride===24?view.getFloat64(at,true):view.getFloat32(at,true)
    const y=stride===24?view.getFloat64(at+8,true):view.getFloat32(at+4,true)
    const tension=view.getFloat32(at+(stride===24?16:8),true)
    const shape=stride===12?0:view.getUint8(at+stride-4)
    x+=delta
    // A series of float deltas may end a few ulps beyond the graph.
    if(![x,y,tension].every(Number.isFinite)||delta<0||x>1.00001||y<0||y>1||Math.abs(tension)>1||shape>12)return
    curve.push({x:clamp(x,0,1),y,tension,shape})
  }
  return {type:'waveshaper',enabled:true,mix:1,amount:.5,curve,params:{pre,blend,post,bipolar,dc,oversample,hq,smooth}}
}

export function writeWaveShaper(effect:Effect) {
  const p=settings(effect)
  const curve=effect.curve??defaultWaveCurve()
  if(curve.length<2||curve.length>2048)throw new Error('Choose a WaveShaper curve with 2–2,048 nodes.')
  const bytes=new Uint8Array(60+curve.length*24)
  const view=new DataView(bytes.buffer)
  const put=(offset:number,n:number)=>view.setInt32(offset,Math.round(n),true)
  put(0,0x40003)
  put(4,p('pre'))
  put(8,p('blend'))
  put(12,p('post'))
  bytes[16]=p('bipolar')
  bytes[17]=p('dc')
  put(18,p('oversample'))
  put(22,3)
  put(26,3)
  put(30,curve.length)
  let previous=0,at=34
  for(const {x,y,tension,shape} of curve){
    view.setFloat64(at,x-previous,true)
    view.setFloat64(at+8,y,true)
    view.setFloat32(at+16,tension,true)
    bytes[at+20]=shape
    at+=24
    previous=x
  }
  for(let i=1;i<=4;i++)put(at+4*i,-1)
  bytes[at+24]=p('hq')
  bytes[at+25]=p('smooth')
  return bytes
}
