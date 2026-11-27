import {fxAuxiliaryKey} from "./fxAuxiliarySource";
import {fxRuntime} from "./fxRuntime";
import { ipc } from "@/lib/ipc";
import type { FxScene } from "./fxModel";
import { imageMimeForPath } from "./fxFiles";
import { rasterizeSource } from "./fxRaster";

export type FxPortableResources = { media:Record<string,string>; fonts:string;atlases?:Record<string,string> };
const fontUrls=import.meta.glob<string>("/node_modules/@fontsource/{space-grotesk,jetbrains-mono}/files/*-latin-{400,500,600,700}-normal.woff2",{eager:true,query:"?url",import:"default"});
async function dataUrl(url:string,bundled=false):Promise<string>{
 if(url.startsWith("data:"))return url;
 if(!bundled&&!/^(https?:|blob:|\/assets\/|\/@fs\/|\/node_modules\/|\/\/)/.test(url)){
  const ext=url.split(/[?#]/)[0]!.split('.').pop()?.toLowerCase();
  const mime=ext==="mp4"||ext==="m4v"?"video/mp4":ext==="webm"?"video/webm":ext==="mov"?"video/quicktime":ext==="svg"?"image/svg+xml":imageMimeForPath(url);
  return `data:${mime};base64,${await ipc.readFileBase64(url)}`;
 }
 const response=await fetch(url);if(!response.ok)throw new Error(`Could not package media (${response.status}): ${url}`);
 const blob=await response.blob();return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error(`Could not package ${url}`));reader.readAsDataURL(blob);});
}
/** Package base, responsive and variation media. Missing resources fail explicitly. */
export async function prepareFxEmbed(scene:FxScene):Promise<{sources:Record<string,string>;resources:FxPortableResources}>{
 const paths=new Set<string>(),sources:Record<string,string>={},media:Record<string,string>={},atlases:Record<string,string>={};
 const inspect=(value:unknown)=>{if(value&&typeof value==="object")for(const [key,v] of Object.entries(value)){if((key==="file"||key==="sprite")&&typeof v==="string"&&v)paths.add(v);else inspect(v);}};inspect(scene);for(const variable of scene.variables??[])if((variable.type==="image"||variable.type==="video")&&typeof variable.value==="string"&&variable.value)paths.add(variable.value);
 for(const scope of [...scene.breakpoints??[],...scene.variations??[]])for(const [id,value]of Object.entries(scope.variables??{}))if(scene.variables?.some(v=>v.id===id&&(v.type==="image"||v.type==="video"))&&typeof value==="string"&&value)paths.add(value);
 for(const path of paths)media[path]=await dataUrl(path);
 const samples=[scene,...(scene.variations??[]).map(v=>fxRuntime.resolve(scene,scene.width,v.id)),...(scene.breakpoints??[]).flatMap(b=>[fxRuntime.resolve(scene,b.maxWidth),...(scene.variations??[]).map(v=>fxRuntime.resolve(scene,b.maxWidth,v.id))])];
 const variants=samples.flatMap(s=>s.layers.flatMap(l=>[l,...(l.events??[]).flatMap(e=>["from","to"].map(at=>({...l,params:{...l.params,...Object.fromEntries(e.channels.map(c=>[c.key,c[at as "from"|"to"]]))}})))]));
 for(const layer of variants){const key=fxAuxiliaryKey(layer);if(!key||atlases[key])continue;if(Object.keys(atlases).length>=256)throw new Error("This scene has more than 256 distinct shader source variants. Reduce variants before exporting HTML.");const atlas=await rasterizeSource(layer,scene.width,scene.height);if(atlas){atlases[key]=atlas.toDataURL("image/png");if(scene.layers.includes(layer))sources[layer.id]=atlases[key]!;}}
 let fonts="";
 if(scene.layers.some(l=>l.effectId==="srcText"))for(const [path,url] of Object.entries(fontUrls)){
  const family=path.includes("space-grotesk")?"Space Grotesk":"JetBrains Mono",weight=path.match(/-(\d+)-normal/)?.[1]??"400";
  fonts+=`@font-face{font-family:"${family}";font-style:normal;font-weight:${weight};src:url("${await dataUrl(url)}") format("woff2");font-display:block;}`;
 }
 const bundledFonts=[
  { family:"Tektur", path:"welcome/tektur.ttf", weight:"400 900" },
  { family:"Marcellus", path:"fx-templates/marcellus.ttf", weight:"400", license:"fx-templates/Marcellus-OFL.txt" },
 ];
 for(const {family,path,weight,license} of bundledFonts){
  if(!variants.some(l=>l.effectId==="srcText"&&l.params.fontFamily===family))continue;
  const font=await dataUrl(`${import.meta.env.BASE_URL}${path}`,true);
  if(license){
   const notice=await fetch(`${import.meta.env.BASE_URL}${license}`);
   if(!notice.ok)throw new Error(`Could not package the ${family} font license (${notice.status})`);
   fonts+=`/*\n${(await notice.text()).replaceAll("*/","* /")}\n*/\n`;
  }
  fonts+=`@font-face{font-family:"${family}";font-weight:${weight};src:url("${font}") format("truetype");font-display:block;}`;
 }
 return {sources,resources:{media,fonts,atlases}};
}
