import { stageControls } from './visualStage'
// Integers in the older ParamValues list are either raw enum/flag
// values or thousandths. FParamValues stores both directly. Keep the
// original units in the layer and convert to normalized mixer controls.
const integerControls:Record<string,Record<number,number>>={
  ...stageControls,
  'HUD Prefab':{0:495,10:8,11:3,13:1,17:1},
  'HUD 3D':{1:1,23:1,24:1,29:1},
  'HUD Grid':{9:8,21:1},
  'HUD Image':{1:1,7:8,13:1,14:1},
  'HUD Free Line':{8:10,10:10,12:1,14:3},
  'HUD Callout Line':{8:10,10:10,15:1},
  'HUD Mesh':{7:7,15:1},
  'HUD Text':{8:1,11:127,14:2,15:3,23:2,24:1},
  'HUD Graph Linear':{9:8,11:1,19:3,21:1},
  'HUD Graph Polar':{7:8,10:1,19:3,21:1},
  'HUD Meter Radial':{12:127,14:1,19:1},
  'HUD Meter Bar':{9:1},'HUD Meter Linear':{12:8,13:4,14:4,15:127,17:1,22:1},
  BufferBlender:{0:15,1:15,2:17,4:3,5:15,7:2,11:1},
  Image:{10:1,11:1,12:1},AudioShake:{2:2},Linear:{13:1,14:1,15:1,16:1},
  Polar:{14:1,19:1,22:1,23:1},
  Automator:Object.fromEntries(Array.from({length:4},(_,i)=>[1,99,35,6].map((n,j)=>[i*7+j,n])).flat()),
  ParamMorphTarget:{1:1},
  ParamLink:{0:1,1:99,2:35,3:3,4:99,5:35,14:1,15:1},
  ParameterShake:{2:99,3:35,6:99,7:35,8:8,9:8,10:1,11:1,12:9,13:9,14:1,15:1,22:1,23:1,24:1,25:1},
  'Youlean Bloom':{5:12,6:1,7:1},'Youlean Blur':{1:1,3:1,4:1,5:1},
  'Youlean Motion Blur':{1:1,4:1,5:1,6:1},
}
export function visualSteps(name:string,i:number):number|undefined{
  return Object.hasOwn(integerControls,name)?integerControls[name]![i]:undefined
}
export function visualRaw(name:string,i:number,n:number){
  const limit=visualSteps(name,i)
  return limit?Math.round(n*limit):n
}
export function visualFromLegacy(name:string,i:number,n:number){
  const limit=visualSteps(name,i)
  return limit&&Math.abs(n)<=limit?n:n/1000
}
export function visualToLegacy(name:string,i:number,n:number){
  const limit=visualSteps(name,i)
  return limit&&Number.isInteger(n)?n:Math.round(n*1000)
}

const pigment=['Alpha','Hue','Saturation','Lightness']
const xy=['Position X','Position Y']
const sized=['Width','Height','Scale','Anchor','Rotation']
const at=[...pigment,...xy]
const graph=['Frequency','Start','End','Base','Minimum','Velocity','Line width','Points','Fill type','Fill alpha','Selectable']
const double=[...pigment,'Alpha 2','Hue 2','Saturation 2','Lightness 2',...xy]
const value=['Font','Font size','Show value','Text line','Value','Maximum','Decimals','Selectable']
const line=[...pigment,'Start X','Start Y']
export const extraLabels:Record<string,string[]>={
  'HUD Prefab':['Shape',...at,'Scale','Width','Height','Anchor','Flip','Rotation','Scale stroke','Line width','Build from','Build to','Selectable'],
  'HUD Graph Linear':[...at,...sized,...graph],
  'HUD Graph Polar':[...at,'Radius','Anchor','Rotation','Arc',...graph.slice(0,8),'Beam width',...graph.slice(8)],
  'HUD Grid':[...at,...sized,'Density X','Density Y','Velocity','Noise','Granularity','Links','Line width','Fill','Dot size','Roundness','Selectable'],
  'HUD Meter Bar':[...at,'Rotation','Width','Height','Selectable'],
  'HUD Meter Linear':[...double,'Length','Width','Anchor','Style','Marker',...value],
  'HUD Meter Radial':[...double,'Radius','Width',...value],
  'HUD Callout Line':[...line,'End X','End Y','Start cap','Size','End cap','Size','Line width','Caption','Caption width','Selectable'],
  'HUD Free Line':[...line,'Line width','Bold width','Start cap','Size','End cap','Size','Selectable','Segment','Type','Length','Angle'],
  'HUD Text':[...at,'Rotation','Text line','Add number','Number','Decimals','Font','Font size','Blur','Align X','Align Y','Row width','Line height','Tracking','Build from','Build to','Jitter','Jitter rate','Style','Selectable'],
  'HUD Image':['Alpha','Premultiply',...xy,...sized,'Content X','Content Y','Content W','Content H','Source','Selectable'],
  'HUD Mesh':[...pigment,'Size',...xy,'Material','Line width','Light hue','Light sat','Light level','Rotate X','Rotate Y','Spin','Selectable'],
  'HUD 3D':['Alpha','Premultiply',...xy,'Z','Offset X','Offset Y','Offset Z','Rotation X','Rotation Y','Rotation Z','Width','Height','Scale','Layers','Step X','Step Y','Step Z','Twist X','Twist Y','Twist Z','Scale X','Scale Y','Z buffer','Perspective','Content X','Content Y','Content W','Content H','Source'],
  ParameterShake:['Depth A','Base A','Layer A','Control A','Depth B','Base B','Layer B','Control B','Map A','Map B','Stop A','Stop B','Tempo A','Tempo B','Wrap A','Wrap B','Start A','End A','Start B','End B','Initial A','Initial B','Set A','Set B','Hold A','Hold B'],
  ParamLink:['Enabled','Source','Control','Mode','Destination','Control','Level','Amount','Offset','Spread','Slew','Scale','Influence','Minimum','Active','Clamp','Low','High','Center'],
  'Youlean Bloom':['Amount','Threshold','Radius','Gamma','Opacity','Blend','10× radius','Uniform'],
  'Youlean Blur':['Amount','10× amount','Roundness','Use mask','Show mask','Uniform'],
  'Youlean Motion Blur':['Amount','10× amount','Roundness','Rotation','Use mask','Show mask','Uniform'],
  'Youlean Color Correction':['Brightness','Gamma','Contrast','Hue','Saturation','Value'],
  Vignette:[...pigment,'Outer radius','Inner radius'],
  ImageBox:[...pigment,'Size',...xy,'Speed X','Speed Y','Speed Z','Map size','Map angle','Wrap','Rotation X','Rotation Y','Rotation Z','Scale X','Scale Y','Scale Z'],
  fLuids:[...pigment,'Size',...xy,'Rotation','Drift X','Drift Y','Nozzle X','Nozzle Y','Spread','Visible','Ring','Angle','Speed','Drag','Pressure','Rate','Warp X','Warp Y','Mode','Count','Pulse','Gravity','Viscosity','Spin','Zoom','Chroma','Hue offset','Audio','Seed','Length','Fade'],
}
const pos=[0,.51,.75,.75,.5,.5]
const lineColor=[0,.52,.7,.79,0,.1,.83,.73,.5,.5]
const scaled=[.82,.66,.73,4,.5]
export const extraDefaults:Record<string,number[]>={
  'HUD Prefab':[18,0,.51,.7,.7,.5,.5,.52,1,1,4,0,.5,1,.4,0,1,1],
  'HUD Grid':[...pos,...scaled,.43,.48,.4,.16,.5,.8,.28,0,.24,1,1],
  'HUD Graph Linear':[...pos,...scaled,1,0,1,.1,.01,.6,.44,.16,2,.45,1],
  'HUD Graph Polar':[...pos,.44,4,.5,0,1,0,1,.25,0,.5,.4,.33,.28,1,.5,1],
  'HUD Meter Radial':[...lineColor,.46,.34,0,.37,1,0,0,1,.3,1],
  'HUD Meter Linear':[...lineColor,.66,.4,4,1,1,0,.34,1,0,0,1,.35,1],
  'HUD Meter Bar':[...pos,.5,.75,.6,1],
  'HUD Mesh':[0,.49,.68,.73,.52,.5,.5,2,.64,.35,.66,.89,.5,.5,.32,1],
  'HUD Image':[0,0,.5,.5,1,1,.5,4,.5,0,0,1,1,0,1],
  'HUD 3D':[0,0,.5,.5,.5,.5,.5,.5,.58,.46,.5,.5,.5,.57,.12,.52,.5,.5,.5,.5,.51,.48,.48,1,1,0,0,1,1,0],
  'HUD Free Line':[...pos,.4,.2,2,.17,2,.17,1,0,0,.32,.5],
  'HUD Callout Line':[...pos,.64,.33,1,.2,1,.24,.29,.22,.3,1],
  'HUD Text':[...pos,.5,0,0,.3,.3,0,.38,0,1,1,1,.5,.08,0,1,0,0,0,1],
  ParameterShake:[.45,.5,0,1,0,.55,0,2,1,1,0,0,5,4,0,0,0,1,0,1,.5,.5,0,0,0,0],
  ParamLink:[1,0,1,0,1,1,.5,.5,.5,.5,0,1,1,0,1,1,0,1,.5],
  'Youlean Color Correction':[.5,.5,.5,.5,.5,.5],
  'Youlean Bloom':[.35,.5,.5,.5,.55,1,0,1],
  'Youlean Blur':[.3,0,0,0,0,1],
  'Youlean Motion Blur':[.34,0,.5,0,0,0,1],
  Vignette:[0,0,0,.04,.7,.27],
  ImageBox:[0,0,0,.5,.64,.5,.5,.5,.62,.5,0,0,0,.52,.44,.5,.5,.5,.5],
}
export const extraApps=Object.keys(extraLabels).map(name=>(name.startsWith('HUD ')?'HUD':
  name==='ParamLink'?'Misc':name==='ImageBox'?'Image effects':name==='fLuids'?'Particles':'Postprocess')+'\\'+name)
