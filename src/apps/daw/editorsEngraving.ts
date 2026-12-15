import { divisions, spelled, staffPosition, type Clef, type Figure, type Notation, type SheetBar } from './editorsNotation'

export type PrintSize='A4'|'Letter'
export interface PrintOptions {paper:PrintSize;space:number;title:string;label:string}
export type Path={points:number[][];stroke:number;white?:boolean}
export type Label={text:string;size:number;x:number;y:number;bold:boolean}
export type Mark=Path|Label
type Column={at:number;width:number;pad:number}
type Strip={bar:SheetBar;width:number;columns:Column[];last:boolean;first:boolean;meter:boolean}
type Line={top:number;staff:number[];parts:Strip[];stretch:number}
export type Book={score:Notation;options:PrintOptions;pages:Line[][];width:number;height:number}
const margin=5,lead=4
const position=(n:number,clef:Clef)=>staffPosition(spelled(n,false).index,clef)/2
function extent(parts:Strip[],clefs:Clef[]){
  const tops:number[]=[]
  let y=0
  for(const [staff,clef] of clefs.entries()){
    let high=0,low=4
    for(const part of parts){
      const first=part.columns[0]!.at,last=part.columns.at(-1)!.at
      for(const figure of part.bar.staff[staff]!){
        if(figure.time<first||figure.time>last)continue
        for(const n of figure.heads){
          const row=position(n.midi,clef)
          high=Math.min(high,row);low=Math.max(low,row)
        }
      }
    }
    y+=Math.max(2.3,1.7-high)
    tops.push(y)
    y+=Math.max(6,1.4+low)
  }
  return {staff:tops,height:y}
}

function strips(score:Notation,width:number){
  const result:Strip[]=[]
  for(const [index,bar] of score.bars.entries()){
    const previous=score.bars[index-1]?.signature
    const meter=!previous||previous.numerator!==bar.signature.numerator||previous.denominator!==bar.signature.denominator
    const events=new Map<number,Column>()
    for(const row of bar.staff)for(const token of row){
      const t=token.time
      const accidental=token.heads.filter(n=>spelled(n.midi,score.flats).alter).length
      const pad=accidental?1.1+Math.min(5,accidental-1)*.7:0
      const advance=2.45+Math.min(2,Math.sqrt(token.duration/divisions))+(token.dotted?.6:0)
      const c=events.get(t)
      events.set(t,{at:t,pad:Math.max(pad,c?.pad??0),width:Math.max(advance,c?.width??0)})
    }
    let strip:Strip={bar,width:meter?4:1,columns:[],last:false,first:true,meter}
    for(const col of [...events.values()].sort((a,b)=>a.at-b.at)){
      const size=col.width+col.pad
      if(strip.width+size>width&&strip.columns.length){
        result.push(strip)
        strip={bar,width:1,columns:[],last:false,first:false,meter:false}
      }
      strip.columns.push(col)
      strip.width+=size
    }
    strip.last=true
    strip.width=Math.max(8,strip.width)
    result.push(strip)
  }
  return result
}

// All layout coordinates are in staff spaces. The SVG preview and the
// printer use the same outlines, pagination and physical point sizes.
export function engrave(score:Notation,options:PrintOptions):Book{
  const {paper,space}=options
  if(![5,6,7,8].includes(space))throw Error('Select a staff size.')
  const width=(paper==='A4'?595:612)/space,height=(paper==='A4'?842:792)/space
  const available=width-2*margin-lead
  const parts=strips(score,available)
  const pages:Line[][]=[[]]
  let top=10
  for(let cursor=0;cursor<parts.length;){
    const line:Strip[]=[]
    let size=0
    while(cursor<parts.length){
      const part=parts[cursor]!
      if(size+part.width>available&&line.length)break
      line.push(part);size+=part.width;cursor++
    }
    const geometry=extent(line,score.clefs)
    if(top+geometry.height>height-5){
      if(pages.length>=128)throw Error('Select a shorter passage for printing.')
      pages.push([])
      top=6
    }
    const stretch=Math.min(cursor===parts.length?1.55:Infinity,available/size)
    pages.at(-1)!.push({parts:line,stretch,staff:geometry.staff,top})
    top+=geometry.height+1.6
  }
  return {score,options,width,height,pages}
}

const rounded=(v:number)=>Math.round(v*100)/100
const ell=.552285
function draw(marks:Mark[]){
  const path=(stroke:number,points:number[][],white=false)=>{
    marks.push({stroke,points:points.map(p=>p.map(rounded)),white})
  }
  const line=(x:number,y:number,x2:number,y2:number,w=.09)=>path(w,[[x,y],[x2,y2]])
  const text=(value:string,x:number,y:number,size:number,bold=false)=>{
    marks.push({text:value,x:rounded(x),y:rounded(y),size,bold})
  }
  const ellipse=(x:number,y:number,w:number,h=w,slant=0,white=false)=>{
    const point=(a:number,b:number)=>[x+w*a,y+h*b-slant*a]
    path(0,[point(1,0),[...point(1,ell),...point(ell,1),...point(0,1)],
      [...point(-ell,1),...point(-1,ell),...point(-1,0)],[...point(-1,-ell),...point(-ell,-1),...point(0,-1)],
      [...point(ell,-1),...point(1,-ell),...point(1,0)]],white)
  }
  function clef(sign:Clef,x:number,y:number){
    if(sign==='G'){
      path(.16,[[x+.42,y+4.32],[x+1.67,y+3.95,x+1.16,y+2.05,x+.04,y+2.27],
        [x-.73,y+2.42,x-.72,y+3.32,x-.18,y+3.55]])
      path(0,[[x+.45,y+4.38],[x-.99,y+4.77,x-1.86,y+3.08,x-1.03,y+1.94],
        [x-.34,y+.95,x+.94,y+.35,x+.55,y-1.14],[x+1.5,y+.73,x-.39,y+1.27,x-.96,y+2.56],
        [x-1.29,y+3.35,x-.58,y+4.68,x+.45,y+4.2]])
      path(.13,[[x+.55,y-1.14],[x-.21,y-.44,x-.09,y+.54,x+.13,y+1.97],[x+.37,y+3.6],
        [x+.51,y+4.95,x+.49,y+5.58,x-.19,y+5.49],[x-.55,y+5.44,x-.64,y+5.28,x-.62,y+5.06]])
      ellipse(x-.43,y+4.96,.3)
      path(0,[[x-.15,y+3.55],[x-1.26,y+2.47,x+.42,y+1.28,x+1.03,y+2.8],
        [x+.22,y+1.8,x-.88,y+2.76,x-.15,y+3.55]])
    }else{
      ellipse(x-.74,y+1,.39)
      path(0,[[x-1.15,y+1],[x-1.14,y-.55,x+.97,y-.46,x+.86,y+1.04],
        [x+.79,y+2.18,x-.49,y+3.1,x-1.6,y+3.54],[x-.3,y+2.65,x+.27,y+1.88,x+.26,y+1.07],
        [x+.23,y-.14,x-.95,y-.23,x-1.01,y+1]])
      ellipse(x+1.22,y+.55,.16);ellipse(x+1.22,y+1.46,.16)
    }
  }
  function accidental(x:number,y:number,alter:number){
    if(alter===1){
      for(const dx of [-.19,.19])line(x+dx,y-1.15,x+dx,y+1.15,.1)
      for(const dy of [-.38,.38])line(x-.43,y+dy+.16,x+.43,y+dy-.16,.21)
    }else if(alter===-1){
      line(x-.22,y-1.52,x-.22,y+.5,.13)
      path(0,[[x-.25,y+.56],[x+.96,y-.04,x+.5,y-1.18,x-.22,y-.35],
        [x+.25,y-.75,x+.32,y-.03,x-.25,y+.35]])
    }else{
      line(x-.21,y-1.08,x-.21,y+.48,.11);line(x+.21,y-.48,x+.21,y+1.08,.11)
      for(const dy of [-.32,.32])line(x-.21,y+dy+.1,x+.21,y+dy-.1,.2)
    }
  }
  function rest(x:number,y:number,fig:Figure){
    const {flags}=fig
    if(flags<0){
      const top=y+(flags===-2?1:1.5)
      path(0,[[x-.6,top],[x+.6,top],[x+.6,top+.5],[x-.6,top+.5]])
    }else if(!flags){
      path(0,[[x-.45,y+.5],[x+.32,y+1.3],[x-.18,y+2.1],[x+.37,y+2.8],
        [x-.49,y+2.54,x-.6,y+2.99,x-.16,y+3.6],[x-1.22,y+2.83,x-.68,y+2.39,x+.03,y+2.51],
        [x-.6,y+1.81],[x-.13,y+1.26]])
    }else{
      const top=y+1.5-(flags-1)*.45
      for(let i=0;i<flags;i++){
        const t=top+i*.86
        ellipse(x-.29,t,.25)
        path(.13,[[x-.29,t+.2],[x-.12,t+.32,x+.22,t+.17,x+.44,t-.2]])
      }
      line(x+.43,top-.14,x-.26,top+1.51+(flags-1)*.85,.14)
    }
    if(fig.dotted)ellipse(x+.91,y+1.5,.13)
  }
  return {line,path,text,ellipse,clef,accidental,rest}
}

export function pageMarks(book:Book,page:number):Mark[]{
  const marks:Mark[]=[]
  const {score,options,width,height}=book
  const pen=draw(marks)
  const {line,text,path,ellipse}=pen
  const first=!page
  text(options.title.slice(0,Math.floor(width/(first?1.66:1.05))),margin,first?5.6:4.4,first?2.65:1.56,true)
  if(first)text(options.label.slice(0,56)+'   /   '+Number(score.bpm.toFixed(2))+' bpm',margin,8,1.47)
  text('Orion Studio',margin,height-3.1,1.26)
  text((page+1)+' / '+book.pages.length,width-margin-6,height-3.1,1.26)
  for(const system of book.pages[page]??[]){
    const y=system.top
    const lastSystem=page===book.pages.length-1&&system===book.pages[page]!.at(-1)
    let left=margin+lead
    const end=left+system.parts.reduce((n,b)=>n+b.width*system.stretch,0)
    const from=y+system.staff[0]!,to=y+system.staff.at(-1)!+4
    line(margin,from,margin,to,.15)
    if(system.staff.length===2){
      const x=margin-.5,v=(from+to)/2
      path(0,[[x,from],[x-1.88,from+1,x+.27,v-.86,x-1.24,v],[x+.27,v+.87,x-1.88,to-1,x,to],
        [x-1.36,to-.41,x+1.21,v+1,x-.94,v],[x+1.21,v-1,x-1.36,from+.41,x,from]])
    }
    for(const [s,clef] of score.clefs.entries()){
      const sy=y+system.staff[s]!
      for(let i=0;i<5;i++)line(margin,sy+i,end,sy+i,.083)
      pen.clef(clef,margin+1.84,sy)
    }
    for(const part of system.parts){
      const bar=part.bar,right=left+part.width*system.stretch
      const colX=new Map<number,number>()
      let x=left+(part.meter?4:1)
      for(const col of part.columns){
        x+=col.pad*system.stretch
        colX.set(col.at,x)
        x+=col.width*system.stretch
      }
      if(part.first)text(String(bar.number),left-.6,y+.35,1.16)
      if(part.last){
        const ending=lastSystem&&system.parts.at(-1)===part
        line(right,from,right,to,ending?.42:.12)
        if(ending)line(right-.72,from,right-.72,to,.12)
      }
      for(const [s,clef] of score.clefs.entries()){
        const sy=y+system.staff[s]!
        if(part.meter){
          for(const [i,num] of [bar.signature.numerator,bar.signature.denominator].entries())
            text(String(num),left+(num>=10?.2:.72),sy+1.88+2*i,num>=10?2.15:2.38,true)
        }
        const tokens=bar.staff[s]!.filter(t=>colX.has(t.time))
        const sounds=tokens.map(token=>({token,x:colX.get(token.time)!,heads:token.heads.map(n=>{
          const p=spelled(n.midi,score.flats)
          return {...p,...n,y:sy+staffPosition(p.index,clef)/2}
        })}))
        const accidentals=new Map<number,number>()
        const sig=bar.signature
        const pulse=divisions*4/sig.denominator*(sig.denominator>=8&&sig.numerator%3===0&&sig.numerator>3?3:1)
        let lastBeam=-1,direction=1,beam=0,beamX=0,priorFlags=0
        for(const [i,row] of sounds.entries()){
          const {token,x,heads}=row
          if(token.triplet){
            const prev=sounds[i-1]?.token
            if(!prev?.triplet||Math.floor(prev.time/pulse)!==Math.floor(token.time/pulse))
              text('3',x-.4,sy-.82,1.27,true)
          }
          if(!heads.length){pen.rest(x,sy,token);continue}
          if(i>lastBeam){
            const beat=Math.floor(token.time/pulse)
            lastBeam=i
            if(token.flags>0)while(lastBeam+1<sounds.length){
              const next=sounds[lastBeam+1]!
              if(!next.heads.length||next.token.flags<=0||Math.floor(next.token.time/pulse)!==beat)break
              lastBeam++
            }
            const ys=sounds.slice(i,lastBeam+1).flatMap(group=>group.heads.map(h=>h.y))
            const high=Math.min(...ys),low=Math.max(...ys)
            direction=(high+low)/2<sy+2?1:-1
            beam=lastBeam===i?0:direction>0?Math.max(low+3,sy+3.8):Math.min(high-3,sy+.2)
            beamX=0;priorFlags=0
          }
          let displaced=false,priorY=Infinity
          const ordered=direction<0?heads:[...heads].reverse()
          const alters:number[]=[]
          const ledger=new Set<number>()
          for(const head of ordered){
            const {index,alter,y:ny}=head
            displaced=Math.abs(priorY-ny)<.65&&!displaced
            priorY=ny
            const nx=x+(displaced?-direction*1.08:0)
            for(let j=sy-1;j>=ny-.01;j--)ledger.add(j)
            for(let j=sy+5;j<=ny+.01;j++)ledger.add(j)
            if(!head.tieIn&&(accidentals.get(index)??0)!==alter){
              let lane=0
              while(lane<6&&Math.abs((alters[lane]??Infinity)-ny)<2.4)lane++
              pen.accidental(x-1.17-.87*lane-(displaced&&direction>0?.95:0),ny,alter)
              alters[lane]=ny
            }
            accidentals.set(index,alter)
            if(head.tieOut){
              const next=sounds[i+1]?.x??right-.02
              const start=nx+.25,stop=next-.36
              if(stop>start+.05){
                const h=-direction*.82
                path(.105,[[start,ny+h*.58],[start+.24,ny+h*1.35,stop-.24,ny+h*1.35,stop,ny+h*.58]])
              }
            }
            if(head.tieIn&&i===0)path(.1,[[left,ny-direction*.5],[left+.16,ny-direction*.76,nx-.7,ny-direction*.76,nx-.23,ny-direction*.5]])
          }
          for(const row of ledger)line(x-.94,row,x+.94,row,.14)
          if(token.flags>=-1){
            const sx=x-.55*direction
            const firstHead=direction<0?heads[0]!:heads.at(-1)!
            const lastHead=direction>0?heads[0]!:heads.at(-1)!
            const edge=beam||lastHead.y+3.15*direction
            line(sx,firstHead.y+.08*direction,sx,edge,.13)
            if(beam){
              if(beamX){
                for(let n=0;n<Math.min(priorFlags,token.flags);n++)
                  line(beamX,beam-.7*n*direction,sx,beam-.7*n*direction,.43)
              }
              const nextFlags=i<lastBeam?sounds[i+1]!.token.flags:0
              for(let n=Math.max(priorFlags,nextFlags);n<token.flags;n++)
                line(sx,beam-.7*n*direction,sx+(nextFlags?1:-1)*.86,beam-.7*n*direction,.43)
              beamX=sx;priorFlags=token.flags
            }else{
              for(let n=0;n<token.flags;n++){
                const e=edge-n*.61*direction
                path(0,[[sx,e],[sx+.05,e-.69*direction,sx+1.59,e-1.26*direction,sx+.68,e-2.16*direction],
                  [sx+1.02,e-1.04*direction,sx-.04,e-.99*direction,sx,e-.64*direction]])
              }
            }
          }
          priorY=Infinity;displaced=false
          for(const head of ordered){
            const ny=head.y
            displaced=Math.abs(priorY-ny)<.65&&!displaced
            priorY=ny
            const nx=x+(displaced?-direction*1.08:0)
            ellipse(nx,ny,token.flags===-2?.76:.6,.44,.16)
            if(token.flags<0)ellipse(nx,ny,token.flags===-2?.37:.45,.226,token.flags===-2?-.13:.15,true)
            if(token.dotted)ellipse(nx+1.01,Math.abs(ny-sy-Math.round(ny-sy))<.01?ny-.43:ny,.133)
          }
        }
      }
      left=right
    }
  }
  return marks
}
