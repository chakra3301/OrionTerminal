import {FX_VERTEX_SRC,type FxEffectSpec,type FxLayer,type FxParamSpec} from './fxModel';
export type FxCustomPass={id:string;name:string;code:string;vertex:string;resolution:number;previousFrame:boolean};
export type FxCustomConfig={controls:FxParamSpec[];passes:FxCustomPass[]};
const reserved=new Set(['code','shaderConfig','position','a','b','c','d','colorA','colorB','gl_Position','texture','uniform','float','int','vec2','vec3','vec4','mat2','mat3','mat4','main','fxMain']);
export function customConfig(layer:Pick<FxLayer,'params'>):FxCustomConfig{
 let raw:Partial<FxCustomConfig>={};try{raw=JSON.parse(String(layer.params.shaderConfig||'{}'));}catch{/* Invalid drafts leave the last valid shader available. */}
 const keys=new Set<string>();const controls=(Array.isArray(raw?.controls)?raw.controls:[]).slice(0,24).flatMap(p=>{
  if(!p||!/^[_a-zA-Z][_a-zA-Z0-9]{0,39}$/.test(p.key)||reserved.has(p.key)||keys.has(p.key)||!['number','vector','color','boolean','select','gradient'].includes(p.type))return[];
  keys.add(p.key);const base={key:p.key,label:String(p.label||p.key).slice(0,64),section:'Custom controls'};
  if(p.type==='color')return[{...base,type:'color',default:/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(p.default)?p.default:'#ffffff',alpha:true} as FxParamSpec];
  if(p.type==='boolean')return[{...base,type:'boolean',default:p.default?1:0} as FxParamSpec];
  if(p.type==='gradient')return[{...base,type:'gradient',default:typeof p.default==='string'?p.default:'[{"offset":0,"color":"#000000"},{"offset":1,"color":"#ffffff"}]'} as FxParamSpec];
  if(p.type==='select'){const options=Array.isArray(p.options)?p.options.slice(0,32).filter(o=>Number.isFinite(o?.value)).map(o=>({value:o.value,label:String(o.label).slice(0,64)})):[];return options.length?[{...base,type:'select',options,default:options.some(o=>o.value===p.default)?p.default:options[0]!.value} as FxParamSpec]:[];}
  if(p.type!=="number"&&p.type!=="vector")return[];
  const min=Number.isFinite(p.min)?Math.max(-1e6,Math.min(999999,p.min)):-1,max=Number.isFinite(p.max)?Math.max(min+.001,Math.min(1e6,p.max)):1,step=Number.isFinite(p.step)&&p.step>0?p.step:.01;
  if(p.type==='vector')return[{...base,type:'vector',min,max,step,default:Array.isArray(p.default)&&p.default.length>=2&&p.default.length<=4?p.default.map(n=>Number.isFinite(n)?Math.max(min,Math.min(max,n)):0):[0,0]} as FxParamSpec];
  return[{...base,type:'number',min,max,step,default:typeof p.default==='number'&&Number.isFinite(p.default)?Math.max(min,Math.min(max,p.default)):min} as FxParamSpec];
 });
 const passes=(Array.isArray(raw?.passes)?raw.passes:[]).slice(0,8).flatMap((p,i)=>p&&typeof p.code==='string'?[{id:`pass${i}`,name:String(p.name||`Pass ${i+1}`).slice(0,64),code:p.code.slice(0,100000),vertex:typeof p.vertex==='string'&&p.vertex.trim()?p.vertex.slice(0,100000):FX_VERTEX_SRC,resolution:[.25,.5,.75,1].includes(p.resolution)?p.resolution:1,previousFrame:Boolean(p.previousFrame)}]:[]);
 return{controls,passes};
}
export function customSpec(base:FxEffectSpec,layer:Pick<FxLayer,'params'>):FxEffectSpec{
 if(base.id!=='custom')return base;return{...base,source:true,temporal:layer.params.$previousFrame?"feedback":undefined,params:[...base.params,...customConfig(layer).controls]};
}
export const FX_CUSTOM_LIBRARY_KEY='orion-fx-custom-effects-v1';
export type FxCustomSaved={id:string;name:string;params:FxLayer['params']};
export function readCustomLibrary():FxCustomSaved[]{try{const items=JSON.parse(localStorage.getItem(FX_CUSTOM_LIBRARY_KEY)||'[]');return Array.isArray(items)?items.filter(i=>i&&typeof i.id==='string'&&typeof i.name==='string'&&i.params&&typeof i.params==='object').slice(0,32):[];}catch{return[];}}
export function writeCustomLibrary(items:FxCustomSaved[]){try{localStorage.setItem(FX_CUSTOM_LIBRARY_KEY,JSON.stringify(items.slice(0,32)));return true;}catch{return false;}}

export function saveCustomEffect(name: string, params: FxLayer["params"]) {
  const library = readCustomLibrary();
  if (library.length >= 32) throw new Error("The effect library is full. Remove an unused effect before saving.");
  const effect: FxCustomSaved = { id: crypto.randomUUID(), name, params };
  const next = [effect, ...library];
  if (!writeCustomLibrary(next)) throw new Error("The effect library could not be saved. Free browser storage and retry.");
  return { effect, library: next };
}
