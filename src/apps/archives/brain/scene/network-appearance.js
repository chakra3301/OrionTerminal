import {rgb} from './brain-colours.js';
/* Artwork presets, independent of the graph, camera and spring solver. */
export const NETWORK_STYLES=[
  {id:'studio',name:'Studio original',family:'Original · upgraded',desc:'Soft junction lights and translucent threads. A familiar, organic view of your connections, with names appearing on hover.',traits:['Original Studio material','Soft junction lights','Upgraded physics'],saved:true},
  {id:'atlas',saved:true,name:'Atlas',family:'Monochrome atlas',desc:'The approved spatial network. Fine threads and a shifting plane of focus give the volume its depth. Keep the original shape or let it slowly reform.',traits:['Fine threads','Selective focus','Living forms']},

];
export const NETWORK_MODES=['light','dark'];
const palettes={
  light:[[.29,.46,.43],[.60,.36,.33],[.31,.43,.60],[.48,.37,.55],[.55,.46,.28],[.36,.51,.38],[.36,.48,.52],[.59,.40,.47]],
  dark:[[.55,.75,.68],[.81,.57,.51],[.55,.70,.84],[.72,.62,.78],[.80,.72,.51],[.61,.76,.57],[.57,.75,.78],[.80,.62,.70]]
};
export function appearanceSettings(style,mode,colours=null){
  const dark=mode==='dark';
  const base={background:dark?'#03060a':'#f4f4f1',ring:dark?'rgba(215,228,220,.85)':'rgba(30,38,37,.8)',
    nodeRim:dark?[.48,.55,.54]:[.22,.22,.22],nodeCenter:dark?[.86,.90,.87]:[.045,.045,.045],
    edgeInk:dark?[.60,.67,.65]:[.10,.12,.12],edgeAlpha:dark?[.025,.24]:[.018,.19],
    nodeOpacity:.82,radiusScale:1,radiusFloor:0,defocus:1,colourMix:0,edgeColourMix:0,satin:0,palette:palettes[mode],
    fibreInk:dark?[.72,.81,.85]:[.30,.39,.43],fibreBody:dark?[.18,.28,.32]:[.55,.65,.68],fibreWidth:1.25};
  if(colours){
    const node=rgb(colours.nodes),thread=rgb(colours.threads);
    Object.assign(base,{nodeCenter:node,nodeRim:node.map(v=>dark?v*.62:Math.min(1,v*.8+.08)),edgeInk:thread,fibreInk:thread,fibreBody:thread.map(v=>dark?v*.5:Math.min(1,v*.65+.24))});
  }
  return base;
}
