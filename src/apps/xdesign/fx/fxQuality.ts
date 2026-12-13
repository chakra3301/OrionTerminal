import type {FxScene} from './fxModel';
/** Reserve a 192 MiB render-target envelope before allocating nested isolation,
 * pass outputs and history. Source uploads and browser surfaces are separate. */
export function fxWorkPixelBudget(scene:FxScene):number {
 let depth=0,extra=0;
 const byId=new Map(scene.layers.map(l=>[l.id,l]));
 const targets=new Set(scene.layers.map(layer=>layer.targetLayerId));
 for(const layer of scene.layers){
  let p:typeof layer|undefined=layer,d=0;const seen=new Set<string>();
  while(p&&!seen.has(p.id)){seen.add(p.id);if(p.effectId==='group'||p.placement||(p.effectId==='lightTrail'&&Number(p.params.renderVersion??1)>1.5)||targets.has(p.id))d++;p=byId.get(p.parentId??'');}depth=Math.max(depth,d);
  if(layer.effectId==='custom')try{const config=JSON.parse(String(layer.params.shaderConfig||'{}'));for(const pass of config.passes??[])extra+=Math.max(.0625,Math.min(1,Number(pass.resolution)||1)**2)*(pass.previousFrame?3:1);}catch{extra++;}
  if(['feedback','feedbackV2','lightTrail','motionBlur','mouseTrail'].includes(layer.effectId)||layer.params.$previousFrame)extra+=2;
 }
 // A reused target retains mip storage after Bloom is removed from the scene.
 extra+=(2+depth*2)/3;
 return Math.max(1,Math.floor(Math.min(4_194_304,192*1024*1024/(4*(2+depth*2+extra)))));
}
