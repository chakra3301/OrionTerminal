// Common controls on the scene wizard's buffer, post, scope and time layers.
const ink='Alpha|Hue|Saturation|Lightness|',pos=ink+'Size|Position X|Position Y|'
const center='Origin X|Origin Y|Show origin|Angle|Size|'
const definitions:Record<string,[string,string,number[]]>={
  'Youlean Drop Shadow':['Postprocess','Opacity|Size|Multiply size|Spread|Distance|Angle|Color',[.64,.18,0,.5,.026,.82,0]],
  'Youlean Time Bar':['Time indicators','Alpha|Line hue|Line saturation|Line lightness|Marker hue|Marker saturation|Marker lightness|Base hue|Base saturation|Base lightness|Size|Position X|Position Y|Line width|Marker size|Angle|Hide base|Hide line|Line cap|Circle mode|Aspect',[0,.105,.6,0,.1,.2,0,.56,.23,.54,.62,.5,.921,.082,.045,0,0,0,1,0,.1]],
  'Youlean Time Stamp':['Time indicators',ink+'Position X|Position Y|Rotation|Display|Font|Size|Minutes|Hours|Seconds|Separator|Scale X|Scale Y|Start|End|Character gap|Line spacing|Format',[0,.53,.1,0,.5,.89,.5,0,0,.25,0,0,1,1,.5,.5,0,1,0,0,0]],
  'Youlean Waveform':['Peak Effects',pos+'Angle|Bands|Circle origin|Polarity|Power|Line size|Line cap|Base size|Circle mode|Draw mode|Overwrite|Update|Free update|Smoothing|Bass hue shift|Hue smooth|Attack|Release|Image|Image size|Image X|Image Y|Image stroke|Image morph|Wave curve',[0,.51,.65,.04,.72,.5,.5,.5,.67,.25,.5,.36,.32,1,.024,0,1,1,12,.12,0,.5,.1,.1,0,0,.28,.5,.5,1,0,1]],
  'Youlean Peak Shapes':['Peak Effects',pos+'Rotation|Frequency range|Bands|Threshold|Origin size|Base|Power|Polarity|Polarity mode|Peak mode|Smooth|Attack|Decay|Thickness|Offset|Scale|Shape|Angle|Rounded ends|Draw mode|Skew X|Skew Y|Cog|Exponent|Mode',[0,.08,.78,.01,.7,.5,.5,.5,.89,.32,.04,.25,.06,.46,.5,0,0,.2,.2,.36,.48,0,.52,1,0,1,0,.5,.5,0,0,0]],
  'Youlean Background MDL':['Background',ink+'Rows|Columns|Movement|Speed|Smoothness|Dot size|Lines|Line width|Reactive width|Reactive opacity|Rounded lines|Scale|Angle|Path|Source|Rotation',[.15,.52,.46,.19,.46,.6,.6,.34,.5,.5,1,.24,1,1,0,.5,.5,0,0,.5]],
  'Youlean Retro Road':['Background',ink+'Grid hue|Grid saturation|Grid lightness|Size|Rotation X|Rotation Y|Rotation Z|Speed|Road width|Sun light|Height|Line width|Adaptive width|Shadows|Sun reach|Rows|Columns',[0,.92,.83,.07,.57,.68,.05,.5,.32,.5,.5,.54,.82,.46,.41,.43,.38,.3,.48,.57,.6]],
  'Youlean Gradient Maker':['Background','Global alpha|Hue|Saturation|Lightness|Alpha|Color|Radial|Size|Background|Edit',[0,.64,.69,.39,0,1,1,.5,0,0]],
  'Youlean Tunnel':['Tunnel',pos+'Width|Height|Angle|Pre-multiply|Speed|Elements|Min size|Max size|Rotation|Master rotation|Start X|Start Y|Fade|Source|Thickness|Ortho|End X|End Y',[0,.63,.48,.06,.74,.5,.5,.26,.37,0,0,.24,.56,.19,.65,.51,.5,.5,.5,.05,0,.23,0,.5,.5]],
  'Youlean Kaleidoscope':['Postprocess',center+'Type|Rotate|Move X|Move Y|Zoom|Speed',[.5,.5,0,.5,.65,0,.55,.5,.5,0,0]],
  'Youlean Audio Shake':['Postprocess','Type|Amount|Gate|Low|High|Bass boost|Attack|Release|Origin X|Origin Y|Move angle|Size|Invert path|Show origin',[0,.31,.12,.12,.68,.08,.1,.2,.5,.5,.5,.34,0,0]],
  'Youlean Image Rotation':['Postprocess',center+'Rotate|Source|Fill',[.5,.5,0,.5,.5,.6,0,1]],
  'Youlean From Buffer':['Blend','Ignore black|Amount|Deviation|Flip X|Flip Y',[0,1,0,0,0]],
  'Youlean Mask':['Blend','Preview mask',[0]],
  'FeedMeFract':['Feedback',ink+'Feedback|Fractal size',[0,.61,.78,.04,.6,.51]],
  'Blur':['Postprocess','Amount',[.061]],'Watercolor':['Postprocess','Alpha|Contour|Color intensity|Color spread',[.12,.61,.57,.34]],
  'Raindrops':['Postprocess','Amount|Blur',[.4,.3]],
  'Alien Thorns':['Scenes',ink+'Blend|Speed|Camera Y|Rotation',[0,.68,.61,.39,0,.28,.5,.47]],
  'Spherical Polyhedra':['Scenes',ink+'HSV|Background|Shape|Zoom|Rotation X|Rotation Y|Speed|Blend',[0,.47,.68,.19,1,0,2,.51,.5,.5,.19,0]],
}
export const stageApps=Object.entries(definitions).map(([type,[folder]])=>folder+'\\'+type)
export const stageLabels=Object.fromEntries(Object.entries(definitions).map(([type,[,labels]])=>[type,labels.split('|')]))
export const stageDefaults=Object.fromEntries(Object.entries(definitions).map(([type,[,,base]])=>[type,base]))
export const stageControls:Record<string,Record<number,number>>={
  'Youlean Drop Shadow':{2:1},'Youlean Time Bar':{16:1,17:1,18:1,19:1},'Youlean Time Stamp':{8:127,10:1,11:1,12:1,13:1},
  'Youlean Waveform':{13:1,15:1,16:3,17:1,18:24,25:1,29:1,31:1},
  'Youlean Peak Shapes':{15:2,16:2,23:12,25:1,26:3,29:1,31:1},
  'Youlean Image Rotation':{2:1,6:1,7:2},'Youlean Kaleidoscope':{2:1,5:4},
  'Youlean From Buffer':{0:1,3:1,4:1},'Youlean Mask':{0:1},'Youlean Audio Shake':{0:5,12:1,13:1},
  'Youlean Background MDL':{10:1,12:1,13:1,14:1,17:4,18:2},'Youlean Tunnel':{10:1,20:4,22:1},
  'Alien Thorns':{4:12},'Spherical Polyhedra':{4:1,5:1,6:8,11:12},
}
