import { PresetPreview } from "./PresetPreview";
import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { runPhotoCommand, usePhotoWorkspace, controlsLocked } from "./runtime";
import type { GradientPreset, PhotoLayer, PhotoState, PhotoColor } from "./types";
import { PresetGroups } from "./PresetManager";
import { addedMidpoints, movedMidpoints, removedMidpoints } from "./gradientStops";
import { bakeRemembered, GRADIENT_METHODS, type GradientStop } from "./gradientMethod";
import { paintColorHex } from "./imageColors";

// The paint, create and preset commands accept hex or named colours. Native RGBA
// belongs to strokes and stop edits. Keep the native references for HDR and Classic.
export function gradientPaintParams(gradient: GradientPreset | undefined, foreground: PhotoColor, background: PhotoColor = "#ffffff", method?: unknown) {
  const source: GradientStop[] = gradient?.stops ?? [[0, "foreground"], [1, "background"]];
  const native = (name: string) => name === "foreground" ? foreground : name === "background" ? background : name;
  const stops = source.map<GradientStop>(([at, name]) => {
    const value = native(name);
    return [at, typeof value === "string" ? value : name];
  });
  const opacity = gradient ? { transparency: gradient.transparency } : {};
  const blend = GRADIENT_METHODS.find(([id]) => id === method)?.[0];
  if (blend && blend !== "classic") {
    const colors = stops.map<GradientStop>(([at, name]) => {
      const value = native(name);
      return [at, typeof value === "string" || value.slice(0, 3).some(c => c < 0 || c > 1) ? name : paintColorHex(value, name)];
    });
    if (colors.every(([, color]) => /^#[\da-f]{6}$/i.test(color))) {
      const baked = bakeRemembered(colors, blend, gradient?.midpoints);
      if (baked) return { stops: baked, ...opacity };
    }
  }
  return { stops, ...opacity, ...(method !== undefined && gradient?.midpoints?.length ? { midpoints: gradient.midpoints } : {}) };
}
const attempt=(work:Promise<unknown>)=>{void work.catch(()=>{});};
export function importPreset(extension:string,command:string) {
  return (async()=>{const path=await open({multiple:false,filters:[{name:`Photoshop .${extension} presets`,extensions:[extension]}]});if(typeof path==="string")await runPhotoCommand(command,{path});})();
}
export function GradientPresetsPanel({state,foreground,background="#ffffff",foregroundValue,backgroundValue}:{state:PhotoState;foreground:string;background?:string;foregroundValue?:PhotoColor;backgroundValue?:PhotoColor}) {
  const busy=usePhotoWorkspace(controlsLocked),[search,setSearch]=useState(""),[name,setName]=useState("Custom gradient");
  const presets=state.presets;if(!presets)return null;
  const current=presets.gradient;
  const run=(command:string,params:Record<string,unknown>)=>attempt(runPhotoCommand(command,params));
  const change=(patch:Partial<GradientPreset>)=>run("gradient.presets.select",{...current,...patch});
  // The engine pairs each midpoint with the colour stop before its segment, so stop edits carry them along.
  const locations=current.stops.map(([position])=>position),carried=(midpoints:(mids:number[])=>number[])=>current.midpoints&&{midpoints:midpoints(current.midpoints)};
  return <div><input className="xd-photo-brush-search" aria-label="Search gradient presets" placeholder="Search gradients" value={search} onChange={event=>setSearch(event.target.value)}/><PresetGroups kind="gradient" groups={presets.gradients} search={search} layout="grid">{(preset,group)=><button disabled={busy} title={`${group} / ${preset.name}`} aria-label={`Use gradient ${preset.name}`} onClick={()=>run("gradient.presets.select",{preset:preset.name,group})}><span style={{background:`linear-gradient(90deg,${preset.stops.map(([position,color])=>`${color==="foreground"?foreground:color==="background"?background:color} ${position*100}%`).join(",")})`}}/><small>{preset.name}</small></button>}</PresetGroups>
    <details className="xd-photo-effect-card"><summary>Current gradient · {current.name}</summary>{current.stops.map(([position,color],index)=><div className="xd-photo-gradient-preset-stop" key={index}><label>Position (%)<input aria-label={`Gradient stop ${index+1} position`} type="number" key={position} min="0" max="100" disabled={busy} defaultValue={position*100} onBlur={event=>{const next=event.target.valueAsNumber/100;if(Number.isFinite(next)&&next>=0&&next<=1)change({stops:current.stops.map((stop,i)=>i===index?[next,color] as [number,string]:stop).sort((a,b)=>a[0]-b[0]),...carried(mids=>movedMidpoints(locations,mids,index,next))});}}/></label><label>Color source<select aria-label={`Gradient stop ${index+1} source`} value={["foreground","background"].includes(color)?color:"color"} disabled={busy} onChange={event=>change({stops:current.stops.map((stop,i)=>i===index?[position,event.target.value==="color"?foreground:event.target.value]:stop)})}><option value="color">Color</option><option value="foreground">Foreground</option><option value="background">Background</option></select></label>{color.startsWith("#")&&<input aria-label={`Gradient stop ${index+1} color`} type="color" key={color} disabled={busy} defaultValue={color} onBlur={event=>change({stops:current.stops.map((stop,i)=>i===index?[position,event.target.value]:stop)})}/>}<button disabled={busy||current.stops.length<=2} onClick={()=>change({stops:current.stops.filter((_,i)=>i!==index),...carried(mids=>removedMidpoints(locations.length,mids,index))})}>Remove color stop</button></div>)}<button disabled={busy||current.stops.length>=256} onClick={()=>change({stops:[...current.stops,[.5,foreground] as [number,string]].sort((a,b)=>a[0]-b[0]),...carried(mids=>addedMidpoints(locations,mids,.5))})}>Add color stop</button>
    <h4>Transparency</h4>{current.transparency.map(([position,opacity],index)=><div className="xd-photo-gradient-preset-stop" key={index}>{([ ["position",position*100],["opacity",opacity] ] as const).map(([field,value])=><label key={field}>{field} (%)<input aria-label={`Gradient transparency ${index+1} ${field}`} type="number" key={value} min="0" max="100" disabled={busy} defaultValue={value} onBlur={event=>{const next=event.target.valueAsNumber;if(Number.isFinite(next)&&next>=0&&next<=100)change({transparency:current.transparency.map((stop,i)=>i===index?(field==="position"?[next/100,opacity]:[position,next]) as [number,number]:stop).sort((a,b)=>a[0]-b[0])});}}/></label>)}<button disabled={busy} onClick={()=>change({transparency:current.transparency.filter((_,i)=>i!==index)})}>Remove transparency stop</button></div>)}<button disabled={busy||current.transparency.length>=256} onClick={()=>change({transparency:[...current.transparency,[.5,100] as [number,number]].sort((a,b)=>a[0]-b[0])})}>Add transparency stop</button></details>
    <div className="xd-photo-brush-save"><input aria-label="Gradient preset name" value={name} maxLength={255} onChange={event=>setName(event.target.value)}/><button disabled={busy||!name.trim()} onClick={()=>run("gradient.presets.new",{name:name.trim()})}>Save gradient</button></div><div className="xd-photo-action-list"><button disabled={busy} onClick={()=>attempt(importPreset("grd","gradient.presets.importGrd"))}>Import .grd</button><button disabled={busy} onClick={()=>run("gradient.presets.apply",gradientPaintParams(current,foregroundValue??foreground,backgroundValue??background))}>New gradient fill</button></div>
  </div>;
}
export function StylePresetsPanel({state,layer}:{state:PhotoState;layer:PhotoLayer}) {
  const busy=usePhotoWorkspace(controlsLocked),[search,setSearch]=useState(""),[name,setName]=useState("Custom style");
  if(!state.presets)return null;
  const run=(command:string,params:Record<string,unknown>)=>attempt(runPhotoCommand(command,params));
  return <details className="xd-photo-effect-card"><summary>Style library</summary><input className="xd-photo-brush-search" aria-label="Search style presets" placeholder="Search styles" value={search} onChange={event=>setSearch(event.target.value)}/><PresetGroups kind="style" groups={state.presets.styles} search={search} layout="list">{(preset,group)=><button className="xd-photo-preset-button" disabled={busy} aria-label={`Use style ${preset.name}`} title="Shift-click to add to current effects" onClick={event=>run("style.presets.apply",{preset:preset.name,group,layer:layer.id,add:event.shiftKey})}><PresetPreview kind="style" preset={preset.name} group={group} revision={state.presets?.revision}/><span>{preset.name}</span><small>{preset.effects.join(", ")||"No effects"}</small></button>}</PresetGroups><div className="xd-photo-brush-save"><input aria-label="Style preset name" maxLength={255} value={name} onChange={event=>setName(event.target.value)}/><button disabled={busy||!name.trim()} onClick={()=>run("style.presets.new",{name:name.trim(),layer:layer.id,includeBlending:true,includeEffects:true})}>Save style</button></div></details>;
}
