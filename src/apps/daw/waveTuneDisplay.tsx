import { useLayoutEffect, useMemo, useRef, type PointerEvent as Pointer, type RefObject } from 'react'
import { drag } from './controls'
import { fitPitch, inScale, type Scale } from './editorsTools'
import { noteName } from './editorsTimeline'
import { clamp } from './model'
import type { Span, Wave } from './waveData'
import { targetPitch, type Analysis } from './wavePitch'
import { contourAt } from './waveContour'
import { slideMarkers, snapFrame, warpTicks } from './waveGroove'
import { addMarker, moveMarker, outputLength, warpAt, type Marker, type Tune } from './waveWarp'

export type Focus={notes:number[];marker?:number}
type Props={
  wave:Wave;analysis:Analysis;tune:Tune;change:(next:Tune,more?:boolean)=>void
  focus:Focus;select:(s:Focus)=>void
  root:number;scale:Scale;beat:number;bars:number;division:number;snap:number;view:Span;move:(next:Span)=>void
  base:number;rows:number;scroll:(pitch:number)=>void;cursor:RefObject<HTMLDivElement|null>
  cut?:(index:number,frame:number)=>void;keySnap:boolean;guide?:Wave
}
type CanvasProps=Pick<Props,'wave'|'tune'|'analysis'|'base'|'rows'> & {start:number;end:number}
export function pitchText(pitch:number) {
  const cents=Math.round((pitch-Math.round(pitch))*100)
  return noteName(clamp(Math.round(pitch),0,127))+(cents?' '+(cents>0?'+':'')+cents+' ct':'')
}
export function pitchBounds(analysis:Analysis) {
  let low=128,high=0
  for(const b of analysis.blocks) {
    low=Math.min(low,b.pitch)
    high=Math.max(high,b.pitch)
  }
  if(!analysis.blocks.length)return {base:52,rows:17}
  const rows=clamp(Math.ceil(high-low)+6,15,30)
  return {base:clamp(Math.round((low+high-rows+1)/2),0,128-rows),rows}
}
function paint(node:HTMLCanvasElement) {
  const w=node.clientWidth,h=node.clientHeight
  const ratio=Math.min(2,devicePixelRatio||1)
  node.width=w*ratio
  node.height=h*ratio
  const ctx=node.getContext('2d')!
  ctx.scale(ratio,ratio)
  return {ctx,w,h}
}
function Contour({analysis,tune,start,end,base,rows,wave}:CanvasProps) {
  const ref=useRef<HTMLCanvasElement>(null)
  useLayoutEffect(()=>{
    const node=ref.current!
    function draw() {
      const {ctx,w,h}=paint(node)
      if(!w||!h)return
      const {line,hop}=analysis
      const {markers,blocks}=tune
      const a=Math.max(0,Math.floor(warpAt(markers,start,true)/hop)-1)
      const b=Math.min(line.length,Math.ceil(warpAt(markers,end,true)/hop)+1)
      let index=0,prev=0
      ctx.lineWidth=1.45
      ctx.strokeStyle='#ffe6af'
      ctx.beginPath()
      for(let i=a;i<b;i++) {
        const frame=(i+.5)*hop
        const pitch=line[i]!
        if(!pitch){prev=0;continue}
        while(index<blocks.length&&blocks[index]!.end<=frame)index++
        const out=warpAt(markers,frame)
        const value=pitch+contourAt(tune,index,frame,wave.rate,out).shift
        const x=(out-start)*w/(end-start)
        const y=(base+rows-.5-value)*h/rows
        if(!prev||Math.abs(value-prev)>2)ctx.moveTo(x,y)
        else ctx.lineTo(x,y)
        prev=value
      }
      ctx.stroke()
    }
    const observer=new ResizeObserver(draw)
    observer.observe(node)
    draw()
    return ()=>observer.disconnect()
  },[analysis,tune,start,end,base,rows,wave.rate])
  return <canvas className="dw-tune-line" ref={ref}/>
}

// The waveform and pitch lane share output coordinates while each sample
// envelope stays attached to its original input frames during a marker drag.
function WarpedWave({wave,markers,start,end}:{wave:Wave;markers?:Marker[];start:number;end:number}) {
  const ref=useRef<HTMLCanvasElement>(null)
  const peaks=useMemo(()=>{
    const n=Math.ceil(wave.left.length/128)
    const summary=new Float32Array(n)
    for(let k=0;k<n;k++) {
      let max=0
      for(let i=k*128;i<Math.min(wave.left.length,(k+1)*128);i++)max=Math.max(max,Math.abs(wave.left[i]!),Math.abs(wave.right[i]!))
      summary[k]=max
    }
    return summary
  },[wave])
  useLayoutEffect(()=>{
    const node=ref.current!
    function draw() {
      const {ctx,w,h}=paint(node)
      if(!w||!h)return
      ctx.strokeStyle=markers?'#92c4d4':'#d4af83'
      ctx.beginPath()
      const frame=(x:number)=>markers?warpAt(markers,x,true):x
      let i=Math.floor(frame(start))
      for(let x=0;x<w;x++) {
        if(i>=wave.left.length)break
        const limit=Math.min(wave.left.length,Math.ceil(frame(start+(end-start)*(x+1)/w)))
        let amp=0
        i=Math.max(0,Math.min(i,limit-1))
        while(i<limit) {
          if(i%128===0&&i+128<=limit) {
            amp=Math.max(amp,peaks[i/128]!)
            i+=128
          } else {
            amp=Math.max(amp,Math.abs(wave.left[i]!),Math.abs(wave.right[i]!))
            i++
          }
        }
        const delta=Math.min(1,amp)*h*.49+.5
        ctx.moveTo(x+.5,h/2-delta)
        ctx.lineTo(x+.5,h/2+delta)
      }
      ctx.stroke()
    }
    const observer=new ResizeObserver(draw)
    observer.observe(node)
    draw()
    return ()=>observer.disconnect()
  },[wave,peaks,markers,start,end])
  return <canvas ref={ref}/>
}

export function zoomTime([a,b]:Span,factor:number,x=.5):Span {
  const width=clamp((b-a)/factor,1/2048,1)
  const start=clamp(a+x*(b-a-width),0,1-width)
  return [start,start+width]
}

export function TuneDisplay(props:Props) {
  const {wave,tune,change,select,focus,view,move,scale,root,beat,snap,base,rows,scroll,cursor}=props
  const {blocks,markers,transpose}=tune
  const viewport=useRef<HTMLDivElement>(null)
  const total=outputLength(markers)
  const start=view[0]*total,end=view[1]*total,span=end-start
  const position=(frame:number)=>(frame-start)*100/span+'%'
  const xAt=(frame:number)=>warpAt(markers,frame)
  const selected=new Set(focus.notes)
  const snapTarget=(target:number)=>{
    const value=clamp(Math.round(target+transpose),0,127)
    return (props.keySnap?fitPitch(value,root,scale):value)-transpose
  }
  const pan=(dx:number)=>{
    const delta=clamp(dx,-view[0],1-view[1])
    move([view[0]+delta,view[1]+delta])
  }
  useLayoutEffect(()=>{
    const node=viewport.current!
    function wheel(e:WheelEvent) {
      e.preventDefault()
      if(e.altKey)return scroll(base-Math.sign(e.deltaY)*2)
      if(e.deltaX||e.shiftKey)return pan((e.deltaX||e.deltaY)*span/total/node.clientWidth)
      const x=clamp((e.clientX-node.getBoundingClientRect().left)/node.clientWidth,0,1)
      move(zoomTime(view,e.deltaY<0?1.25:.8,x))
    }
    node.addEventListener('wheel',wheel,{passive:false})
    return ()=>node.removeEventListener('wheel',wheel)
  })
  const gap=Math.max(1,Math.round(wave.rate*.008))
  const orient=(e:Pointer<HTMLElement>)=>{
    if(e.button!==1)return false
    const width=viewport.current!.clientWidth
    drag(e,dx=>pan(-dx*span/total/width))
    return true
  }
  function blockDown(e:Pointer<HTMLDivElement>) {
    if(orient(e))return
    const hit=(e.target as HTMLElement).closest<HTMLElement>('[data-block]')
    if(!hit)return select({notes:[]})
    const i=Number(hit.dataset.block)
    const block=blocks[i]!
    const rect=hit.getBoundingClientRect()
    const {left,width,height}=e.currentTarget.getBoundingClientRect()
    if(e.button===2) {
      change({...tune,blocks:blocks.map((b,k)=>k===i?{...b,target:b.pitch}:b)})
      return select({notes:[i]})
    }
    if(props.cut) {
      const out=start+clamp((e.clientX-left)/width,0,1)*span
      return props.cut(i,warpAt(markers,snap&&!e.altKey?snapFrame(markers,out,snap):out,true))
    }
    const toggle=e.ctrlKey||e.metaKey||e.shiftKey
    const notes=toggle?(selected.has(i)?focus.notes.filter(k=>k!==i):[...focus.notes,i]):selected.has(i)?focus.notes:[i]
    select({notes})
    if(!notes.includes(i))return
    const edge=rect.width>25&&(e.clientX<rect.left+5?'start':e.clientX>rect.right-5?'end':undefined)
    const mask=new Set(notes)
    let more=false
    drag(e,(dx,dy,event)=>{
      if(!more&&Math.abs(dx)+Math.abs(dy)<2)return
      const target=block.target-dy*rows/height
      const delta=(event.altKey?Math.round(target*100)/100:snapTarget(target))-block.target
      const next=blocks.map((b,k)=>{
        if(edge) {
          if(k!==i)return b
          const frame=Math.round(warpAt(markers,xAt(b[edge])+dx/width*span,true))
          return edge==='start'?{...b,start:clamp(frame,blocks[k-1]?.end??0,b.end-gap)}
            :{...b,end:clamp(frame,b.start+gap,blocks[k+1]?.start??wave.left.length)}
        }
        if(!mask.has(k))return b
        const shifted=b.target+delta
        return targetPitch(b,props.keySnap&&!event.altKey?snapTarget(shifted):shifted)
      })
      change({...tune,blocks:next},more)
      more=true
    })
  }
  function addAt(e:Pointer<HTMLDivElement>|React.MouseEvent<HTMLDivElement>) {
    const rect=e.currentTarget.getBoundingClientRect()
    const pos=start+(e.clientX-rect.left)/rect.width*span
    const out=Math.round(snap&&!e.altKey?snapFrame(markers,pos,snap):pos)
    const next=addMarker(markers,out)
    if(next===markers||next.length>8194)return
    change({...tune,markers:next})
    select({notes:[],marker:next.findIndex(m=>m.out===out)})
  }
  function markerDown(e:Pointer<HTMLDivElement>) {
    if(orient(e))return
    const hit=(e.target as HTMLElement).closest<HTMLElement>('[data-warp]')
    if(!hit) {
      if(e.shiftKey&&e.button===0)return addAt(e)
      select({notes:[]})
      if(e.button!==0)return
      const rect=e.currentTarget.getBoundingClientRect()
      const pos=start+(e.clientX-rect.left)/rect.width*span
      const i=markers.findIndex(m=>m.out>pos)
      if(i<=1||i>=markers.length-1)return
      const group=new Set([i-1,i])
      let more=false
      return drag(e,(dx,_dy,ev)=>{
        if(!more&&Math.abs(dx)<3)return
        const at=markers[i-1]!.out
        const next=at+dx/rect.width*span
        const shift=(snap&&!ev.altKey?snapFrame(markers,next,snap,markers[i-1]):next)-at
        change({...tune,markers:slideMarkers(markers,group,shift,gap)},more)
        more=true
      })
    }
    const i=Number(hit.dataset.warp)
    if(e.button===0&&e.altKey||e.button===2&&e.shiftKey) {
      const kind=e.button===0?'shift':'downbeat'
      const role=markers[i]!.role===kind?undefined:kind
      change({...tune,markers:markers.map((m,k)=>i===k?{...m,role}:m)})
      return select({notes:[],marker:i})
    }
    if(e.button===2) {
      change({...tune,markers:markers.filter((_,k)=>k!==i)})
      return select({notes:[]})
    }
    select({notes:[],marker:i})
    const width=e.currentTarget.clientWidth
    let more=false
    drag(e,(dx,_dy,event)=>{
      const frame=markers[i]!.out+dx/width*span
      const out=snap&&!event.altKey?snapFrame(markers,frame,snap,markers[i]):frame
      change({...tune,markers:moveMarker(markers,i,out,gap)},more)
      more=true
    })
  }
  const flags=useMemo(()=>{
    const result:number[]=[]
    let previous=-Infinity
    for(let i=1;i<markers.length-1;i++) {
      const out=markers[i]!.out
      if(out<start||out>end)continue
      if(out-previous<span/65&&i!==focus.marker)continue
      result.push(i)
      previous=out
    }
    return result
  },[markers,start,end,span,focus.marker])
  const ticks=warpTicks(markers,start,end,beat,props.bars,props.division).map(tick=>
    <span className={tick.downbeat?'bar downbeat':tick.bar?'bar':''} style={{left:position(tick.out)}} key={tick.out}>
      {tick.label}
    </span>)
  return <div className="dw-tune-main">
    <div className="dw-tune-rail">
      <span>BEAT</span>
      <div className="dw-tune-keys" title="Drag the keyboard up or down" onPointerDown={e=>{
        const h=e.currentTarget.clientHeight
        drag(e,(_,dy)=>scroll(base+Math.round(dy*rows/h)))
      }}>
        {Array.from({length:rows},(_,i)=>{
          const key=base+rows-i-1
          return <i key={key} className={[1,3,6,8,10].includes(key%12)?'black':''}>{noteName(key)}</i>
        })}
      </div>
      <span>WARP</span>
    </div>
    <div className="dw-tune-viewport" ref={viewport}>
      <div className="dw-tune-beats">{ticks}</div>
      <div className={'dw-tune-pitch'+(props.cut?' cutting':'')} onPointerDown={blockDown}>
        {Array.from({length:rows},(_,i)=>{
          const key=base+rows-i-1
          const style={top:i/rows*100+'%',height:100/rows+'%'}
          return <div key={i} style={style} className={'dw-tune-row'+(key%12===root?' root':inScale(key,root,scale)?'':' dim')}/>
        })}
        {blocks.map((b,i)=>{
          const x=xAt(b.start),right=xAt(b.end)
          const center=base+rows-.5-b.target-transpose
          if(right<start||x>end||center<-.5||center>rows+.5)return null
          const label=pitchText(b.target+transpose)
          return <button type="button" key={i} className="dw-tune-block" data-block={i} aria-pressed={selected.has(i)}
            aria-label={'Note '+(i+1)+' · '+label} onClick={e=>{if(!e.detail)select({notes:[i]})}}
            onDoubleClick={()=>{
              if(props.cut||blocks[i]!.end-blocks[i]!.start<gap*2)return
              select({notes:[i]})
              change({...tune,blocks:blocks.map((n,k)=>k===i?targetPitch(n,snapTarget(n.target)):n)})
            }}
            title={pitchText(b.pitch)+' → '+label+' · Drag to transpose · Alt for cents · Right-click to reset'}
            style={{left:position(x),width:(right-x)*100/span+'%',top:(center-.44)*100/rows+'%',height:88/rows+'%'}}>
            <span>{noteName(clamp(Math.round(b.target+transpose),0,127))}</span>
          </button>
        })}
        <Contour {...props} start={start} end={end}/>
        {!blocks.length&&<span className="dw-tune-empty">No clear notes found. Use global transpose or warp the waveform below.</span>}
      </div>
      <div className="dw-tune-warp" title="Shift-click or double-click to add a marker · Drag between markers to move a region"
        onPointerDown={markerDown} onDoubleClick={e=>{
          const target=(e.target as HTMLElement).closest<HTMLElement>('[data-warp]')
          if(!target)return addAt(e)
          const i=Number(target.dataset.warp)
          change({...tune,markers:markers.filter((_,k)=>k!==i)})
          select({notes:[]})
        }}>
        <div className="dw-tune-waves">
          <WarpedWave wave={wave} markers={markers} start={start} end={end}/>
          {props.guide&&<WarpedWave wave={props.guide} start={start} end={end}/>}
        </div>
        {flags.map(i=>{
          const m=markers[i]!
          return (
          <button type="button" key={i} data-warp={i} data-kind={m.role} className="dw-tune-anchor" aria-pressed={focus.marker===i}
            aria-label={'Warp marker '+i} style={{left:position(m.out)}} onClick={e=>{if(!e.detail)select({notes:[],marker:i})}}
            title={'Marker '+i+' · '+(m.source/wave.rate).toFixed(3)+' → '+(m.out/wave.rate).toFixed(3)+' s · Alt-click for shift · Shift-right-click for downbeat · Right-click removes'}>
            {m.role==='shift'?'S':m.role==='downbeat'?'D':m.role==='groove'?'G':i}</button>)
        })}
      </div>
      <div className="dw-wav-cursor" ref={cursor} hidden/>
    </div>
  </div>
}
