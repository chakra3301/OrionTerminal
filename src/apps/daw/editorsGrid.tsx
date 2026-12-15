import { memo, type CSSProperties } from 'react'
import type { MeterMap } from './editorsMeter'
import { inScale, type Scale } from './editorsTools'

const chromatic=[0,2,4,5,7,9,11]
export function keyContext(map:MeterMap,step:number,root:number,scale:Scale,follow:boolean):{root:number;scale:Scale} {
  const key=follow&&map.keyAt(step)
  return key?{root:key.root,scale:key.minor?'Natural minor':'Major'}:{root,scale}
}
// Build twelve reusable color strips rather than a DOM node per visible
// piano key and signature. The strip is painted only over the visible range.
export function highlights(map:MeterMap,from:number,to:number,px:number,root:number,scale:Scale,palette:readonly string[]=['#385561','#304b56']) {
  const changes=map.keys.filter(k=>k.start>from&&k.start<to)
  const times=[from,...changes.map(k=>k.start),to]
  const colors=times.slice(0,-1).map((start,i)=>({
    ...keyContext(map,start,root,scale,true),start:start*px,end:times[i+1]!*px,
  }))
  return Array.from({length:12},(_,i)=>{
    const stops=colors.map(c=>{
      const white=c.scale==='Chromatic'?chromatic.includes(i):inScale(i,c.root,c.scale)
      return palette[white?0:1]+' '+c.start+'px '+c.end+'px'
    })
    return 'linear-gradient(to right,'+stops.join(',')+')'
  })
}

type Props={map:MeterMap;from:number;to:number;px:number;snap:number;piano:boolean}
function stripes(props:Props,header:boolean) {
  const {map,from,to,px,snap,piano}=props
  if(header&&!map.changesMeter)return null
  return map.sections(from,to).map(({start,end,bar,beat})=>{
    const size=map.interval(start,snap)
    const barPx=bar*px*2**Math.max(0,Math.ceil(Math.log2(3/(bar*px))))
    const beatPx=beat*px>=3?beat*px:barPx
    const unit=size&&size<beat&&Number.isInteger(beat/size)?size:Math.min(1,beat)
    const gridStep=unit*px>=(piano?3:5)?unit*px:beatPx
    const left=start*px
    return <i key={start} className={header?'daw-meter-ticks':'daw-meter-grid'} style={{
      left,width:Math.max(0,end*px-left),'--bar':barPx+'px','--beat':beatPx+'px','--step':gridStep+'px',
    } as CSSProperties}/>
  })
}
export const MeterGrid=memo(function MeterGrid(props:Props) {return stripes(props,false)})
export const TimeBands=memo(function TimeBands({map,from,to,px,bars}:Pick<Props,'map'|'from'|'to'|'px'>&{bars:number}) {
  if(!bars)return null
  return map.sections(from,to).map(({start,end,bar,index})=>{
    const period=bar*bars*px
    if(period<3)return null
    return <i key={start} aria-hidden="true" style={{
      position:'absolute',top:0,bottom:0,pointerEvents:'none',left:start*px,width:(end-start)*px,
      backgroundImage:'repeating-linear-gradient(90deg, transparent 0 '+period+'px, #0c202f28 '+period+'px '+period*2+'px)',
      backgroundPositionX:-((index%(bars*2))*bar*px),
    }}/>
  })
})
export const RulerBars=memo(function RulerBars(props:Props) {
  const {map,from,to,px}=props
  return <>
    {stripes(props,true)}
    {map.labels(from,to,px).map(({step,index})=><span key={index} style={{left:step*px}}>{index+1}</span>)}
  </>
})
