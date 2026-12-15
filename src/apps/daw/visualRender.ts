import { patternScene } from './visualPatternScene'
import { patternGroups } from './visualPatterns'
import { stagePost, shapePeaks, timeIndicator } from './visualStageFx'
import { stageScene } from './visualStageScene'
import { stageDefaults } from './visualStage'
import { VisualFeedback, feedbackPost } from './visualFeedback'
import { canvasEffect } from './visualCanvas'
import { audioTrace } from './visualTraces'
import { meshText, texture } from './visualTexture'
import { objectScene } from './visualObjects'
import { visualGroup } from './visualMore'
import { hud } from './visualHud'
import { hudImage, cube, mesh, type Texture } from './visualGeometry'
import { visualTimeline, type VisualFrame } from './visualTimeline'
import { readVisualTemplate } from './formatsVisualizer'
import { vizClamp, vizName, vizEnable, vizParameter, visualApps } from './visualizer'
import { silence, type VisualSignal } from './visualSound'
import { spectrum, tint, tau, place, hash, type Draw } from './visualSpectrum'
import { particles, terrain, electric, backdrop } from './visualScene'
import { blendModes, copySurface, postProcess } from './visualPost'
import type { MediaSources } from './visualMedia'

const names=new Set(visualApps.map(vizName))
export function drawsVisual(app:string){return names.has(vizName(app))||vizName(app)==='Youlean Bloom'||app==='(none)'}
function textDraw(d:Draw,text:string[]){
  if(!text.length)return
  const {g,v,w,h,name,t}=d,draw=name==='TextDraw'
  const line=v(8)
  const i=draw||v(7)>.5?Math.min(text.length-1,Math.floor(line*text.length)):-1
  const lines=i<0?text.slice(0,32):[text[i]!]
  const score=draw?v(10,.5):.48
  const fontSize=Math.max(6,Math.min(w,h)*(.026+.32*v(4,.48))*(.54+score))
  const font=['system-ui','Georgia','Helvetica Neue','Menlo','Trebuchet MS','Arial Black'][Math.round(v(9)*5)]
  const track=draw?v(14,.04)*fontSize*.45:0
  place(d)
  g.rotate((draw?v(7)+v(12)*t*.09:v(10))*tau)
  if(draw)g.scale(.5+v(11,.5),1)
  if(!draw&&v(9)>.5)g.globalCompositeOperation='difference'
  g.fillStyle=tint(d)
  g.font='700 '+fontSize+'px "'+font+'", sans-serif'
  g.textBaseline='middle'
  g.textAlign='center'
  const glitch=draw?v(13)*fontSize*.32:0
  for(let j=0;j<lines.length;j++){
    const chars=Array.from(lines[j]!).slice(0,256)
    if(!chars.length)continue
    const y=(j-(lines.length-1)/2)*fontSize*1.13
    if(!track&&!glitch){g.fillText(chars.join(''),0,y,w*.92);continue}
    const widths=chars.map(c=>g.measureText(c).width)
    const length=widths.reduce((a,b)=>a+b,0)+(chars.length-1)*track
    g.save()
    const scale=Math.min(1,w*.92/Math.max(1,length))
    g.scale(scale,scale)
    let x=-length/2
    for(let k=0;k<chars.length;k++){
      const dx=widths[k]!
      g.fillText(chars[k]!,x+dx/2,y+glitch*(hash(Math.floor(t*12)+31*k)-.5))
      x+=dx+track
    }
    g.restore()
  }
}
function picture(d:Draw,node?:Texture){
  if(!node)return
  const {g,v,w,h}=d
  const sx='videoWidth'in node?node.videoWidth:node.width
  const sy='videoHeight'in node?node.videoHeight:node.height
  if(!sx||!sy)return
  place(d)
  g.rotate(v(9)*tau)
  const fit=v(11)>.5?Math.max(w/sx,h/sy):Math.min(w/sx,h/sy)
  const r=fit*v(4,1)
  const width=sx*r*(1+v(7)),height=sy*r*(1+v(8))
  if(v(13)){
    g.beginPath()
    g.roundRect(-width/2,-height/2,width,height,v(13)*Math.min(width,height)/2)
    g.clip()
  }
  if(v(10))g.globalCompositeOperation=blendModes[Math.round(v(10))]!
  if(v(12)){g.fillStyle=tint(d);g.fillRect(-width/2,-height/2,width,height)}
  g.drawImage(node,-width/2,-height/2,width,height)
  if(v(2)){
    g.globalCompositeOperation='color'
    g.globalAlpha*=v(2)
    g.fillStyle=tint(d)
    g.fillRect(-width/2,-height/2,width,height)
  }
}

type Template={plan:ReturnType<typeof visualTimeline>;canvas:HTMLCanvasElement;renderer:VisualRender}
export class VisualRender{
  private children=new Map<number,Template>()
  private templateKey=''
  constructor(private readonly nested=false){}
  private releaseChildren(){
    for(const {canvas,renderer} of this.children.values()){
      renderer.destroy()
      canvas.width=canvas.height=0
    }
    this.children.clear()
    this.templateKey=''
  }
  private renderTemplates(parent:HTMLCanvasElement,frame:VisualFrame,signals:Map<number,VisualSignal>,sources?:MediaSources){
    if(this.nested)return
    const {media,text}=frame.patch
    if(media.some(m=>m.embedded)){
      const key=JSON.stringify([media.map(m=>m.embedded),text.slice(0,3)])
      if(key!==this.templateKey){
        this.releaseChildren()
        this.templateKey=key
        for(let i=0;i<media.length;i++){
          const p=readVisualTemplate(media[i]!,text)
          if(!p)continue
          const plan=visualTimeline({type:'visualizer',mix:1,enabled:true,amount:.5,visual:p},0,0)
          this.children.set(i,{plan,canvas:document.createElement('canvas'),renderer:new VisualRender(true)})
        }
      }
    }else if(this.templateKey)this.releaseChildren()
    const scale=Math.min(1,Math.sqrt(4000000/Math.max(1,parent.width*parent.height*this.children.size)))
    const width=Math.max(1,Math.round(parent.width*scale)),height=Math.max(1,Math.round(parent.height*scale))
    for(const [i,{canvas,plan,renderer}] of this.children){
      if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
      renderer.draw(canvas,plan.sample(frame.time,undefined,signals,frame),signals,sources?.children?.get(i))
    }
  }
  private scratch=document.createElement('canvas')
  private buffers:HTMLCanvasElement[]=[]
  private used=0
  private feedback=new VisualFeedback()
  private surface(target:HTMLCanvasElement){
    // Bound temporary GPU memory. Buffers are shared by all layers of
    // one frame, reset before reuse and released when the panel closes.
    const limit=Math.min(16,Math.floor((this.nested?2e6:16e6)/(target.width*target.height)))
    if(this.used>=limit)return
    const canvas=this.buffers[this.used]??document.createElement('canvas')
    this.buffers[this.used++]=canvas
    if(canvas.width!==target.width||canvas.height!==target.height){
      canvas.width=target.width
      canvas.height=target.height
    }else canvas.getContext('2d')!.clearRect(0,0,canvas.width,canvas.height)
    return canvas
  }
  private blend(d:Draw){
    const {g,w,h,raw,v}=d
    const input=(i:number)=>{
      const n=Math.round(raw(i))
      return n<this.used?this.buffers[n]:undefined
    }
    const bottom=input(0),top=input(1)
    if(bottom&&bottom!==g.canvas)g.drawImage(bottom,0,0,w,h)
    if(top&&top!==g.canvas){
      g.globalCompositeOperation=blendModes[Math.round(raw(2))]??'source-over'
      g.globalAlpha*=1-v(3)
      g.translate(w*v(8,.5),h*v(9,.5))
      g.rotate(v(6)*tau)
      const size=.2+v(10,.5)*1.6
      g.scale(v(11)>.5?-size:size,size)
      g.drawImage(top,-w/2,-h/2,w,h)
    }
  }
  draw(canvas:HTMLCanvasElement,frame:VisualFrame,signals:Map<number,VisualSignal>,media?:MediaSources){
    if(canvas.width<1||canvas.height<1)return
    const output=canvas.getContext('2d')!
    output.clearRect(0,0,canvas.width,canvas.height)
    this.used=0
    const {patch,params,time:t}=frame
    if(!frame.mix)return
    this.renderTemplates(canvas,frame,signals,media)
    const w=960,h=w*canvas.height/canvas.width
    const zoom=2**((params[0]!-.5)*4)
    const angle=(params[1]!-.5)*tau
    for(const l of patch.layers){
      const name=vizName(l.app),group=visualGroup.get(name)
      const g=output
      const index=l.image-patch.media.length
      const source:Texture|undefined=this.children.get(l.image)?.canvas??media?.get(l.image)??(index>=0&&index<this.used?this.buffers[index]:undefined)
      const signal=signals.get(l.input>0?l.input:0)??silence
      const raw=(i:number,reset=0)=>i<l.values.length?params[vizParameter(l.id,i)]!:reset
      const v=(i:number,reset=0)=>vizClamp(raw(i,reset))
      const d:Draw={g,w,h,t,name,signal,raw,v}
      g.save()
      try{
        if(params[vizEnable(l.id)]!<.5||['Automator','ParameterShake','ParamLink','ParamLinkCache','ParamMorphTarget','(none)'].includes(name)||!drawsVisual(l.app))continue
        g.scale(canvas.width/w,canvas.width/w)
        if(patternGroups.has(name)){
          g.globalAlpha=1-v(0)
          if(g.globalAlpha)patternScene(d)
          continue
        }
        if(Object.hasOwn(stageDefaults,name)){
          if(['Blur','Watercolor','Raindrops','Youlean Audio Shake','Youlean Kaleidoscope','Youlean Image Rotation',
            'Youlean From Buffer','Youlean Mask','Youlean Drop Shadow'].includes(name)){
            stagePost(d,this.scratch,source)
            continue
          }
          g.globalAlpha=1-v(0)
          if(!g.globalAlpha)continue
          if(name==='Youlean Time Bar'||name==='Youlean Time Stamp')timeIndicator(d,frame.duration)
          else if(name==='Youlean Peak Shapes'||name==='Youlean Waveform')shapePeaks(d)
          else if(name==='FeedMeFract')this.feedback.draw(l.id,d)
          else stageScene(d,source)
          continue
        }
        if(group==='Postprocess'){
          if(name.startsWith('Point Cloud'))g.globalAlpha=1-v(0)
          feedbackPost(d,this.scratch)
          continue
        }
        if(['Blooming','FrameBlur','Ascii','AudioShake','RGB Shift','ScanLines','ColorCyclePalette','Youlean Bloom','Youlean Blur','Youlean Motion Blur','Youlean Color Correction','Vignette'].includes(name)){
          if(name==='Blooming'||name==='FrameBlur'||name==='Vignette')g.globalAlpha=1-v(0)
          postProcess(d,this.scratch)
          continue
        }
        if(name==='BufferBlender'){this.blend(d);continue}
        g.globalAlpha=name==='Mandelbulb'?1:1-v(name==='FourCornerGradient'||name==='HUD Prefab'?1:name==='ImageTileSprite'?2:0)
        if(group==='Feedback'){this.feedback.draw(l.id,d);continue}
        if(!g.globalAlpha)continue
        if(name==='FourCornerGradient'||name==='SolidColor'){backdrop(d);continue}
        g.translate(w/2,h/2)
        g.rotate(angle)
        g.scale(zoom,zoom)
        g.translate(-w/2,-h/2)
        if(group==='Image effects'||name==='MatCap')texture(d,source,Array.from(media?.values()??[]))
        else if(group==='Peak Effects'||name==='Stack Trace')audioTrace(d)
        else if(group==='Canvas effects'||name==='CoreDump'||name==='Grid'||name==='Cloud Ten')canvasEffect(d,patch.text)
        else if(name==='MeshText')meshText(d,patch.text)
        else if(name==='Postcard'){
          backdrop({...d,name:'ItsFullOfStars'})
          g.resetTransform()
          g.scale(canvas.width/w,canvas.width/w)
          textDraw({...d,name:'TextDraw'},patch.text)
        }
        else if(name==='Heightfield')terrain({...d,name:'GoopFlow'})
        else if(name==='CrystalCube')cube(d,source)
        else if(group==='Object Arrays'||group==='Scenes'||name==='FruityDanceLine'||name==='Ragdoll')objectScene(d)
        else if(name==='StrangeAcid')particles({...d,name:'ReactiveMob'})
        else if(name==='TextDraw'||name==='TextTrueType')textDraw(d,patch.text)
        else if(name==='Image')picture(d,source)
        else if(name==='ImageBox')cube(d,source)
        else if(name==='HUD Image'||name==='HUD 3D'){
          if(name==='HUD 3D'&&!source){
            copySurface(this.scratch,canvas)
            g.save();g.resetTransform();g.clearRect(0,0,canvas.width,canvas.height);g.restore()
            hudImage(d,this.scratch)
          }else hudImage(d,source)
        }
        else if(name==='HUD Mesh')mesh(d)
        else if(name.startsWith('HUD '))hud(d,patch.text)
        else if(['ItsFullOfStars','FogMachine','ColorBlobs'].includes(name))backdrop(d)
        else if(name==='CubesAndSpheres'||name==='GoopFlow'||name==='Lantern')terrain(d)
        else if(['Rings','Reactive Sphere','ReactiveFlow','ReactiveMob','ShimeringCage','fLuids'].includes(name))particles(d)
        else if(name==='Electric'||name==='Digital Brain')electric(d)
        else spectrum(d)
      }finally{
        g.restore()
        // A buffer captures the composite since the last divider, then
        // the following layer starts with a clear surface.
        if(l.buffer){
          const buffer=this.surface(canvas)
          if(buffer)buffer.getContext('2d')!.drawImage(canvas,0,0)
          g.clearRect(0,0,canvas.width,canvas.height)
        }
      }
    }
    if(this.nested)return
    output.save()
    output.globalCompositeOperation='destination-over'
    output.fillStyle='#020407'
    output.fillRect(0,0,canvas.width,canvas.height)
    output.restore()
    if(frame.mix<1){
      output.fillStyle='rgba(0,0,0,'+(1-frame.mix)+')'
      output.fillRect(0,0,canvas.width,canvas.height)
    }
  }
  destroy(){
    this.releaseChildren()
    for(const canvas of [this.scratch,...this.buffers])canvas.width=canvas.height=0
    this.buffers.length=0
    this.feedback.destroy()
    this.used=0
  }
}
