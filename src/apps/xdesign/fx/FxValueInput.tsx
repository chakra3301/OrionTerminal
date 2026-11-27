import {FxNumberInput} from "./FxNumberInput";
import type { FxParamSpec, FxParamValue } from "./fxModel";
import { fxRuntime } from "./fxRuntime";
import { gradientStops } from "./fxProperties";

export function FxValueInput({ spec, value, onChange, label = spec.label }: { spec: FxParamSpec; value: FxParamValue; onChange: (value: FxParamValue) => void; label?: string }) {
  if (spec.type === "vector") {
    const vector=Array.isArray(value)?value:spec.default;
    return <span className="xd-fx-vector">{spec.default.map((_,i)=><FxNumberInput key={i} label={`${label} ${["X","Y","Z","W"][i]}`} min={spec.min} max={spec.max} step={spec.step} value={vector[i]??0} onChange={n=>onChange(vector.map((v,j)=>j===i?n:v))}/>)}</span>;
  }
  if(spec.type==="color") {
    const color=typeof value==="string"?value:spec.default,channels=fxRuntime.rgba(color)??[0,0,0,1];
    const hex=channels.slice(0,3).map(c=>Math.round(c*255).toString(16).padStart(2,"0")).join("");
    const alpha=Math.round(channels[3]!*100);
    return <span className="xd-fx-typed-color"><input aria-label={label} type="color" value={`#${hex}`} onChange={e=>onChange(`${e.target.value}${alpha<100?Math.round(channels[3]!*255).toString(16).padStart(2,"0"):""}`)}/><input aria-label={`${label} hex`} key={color} defaultValue={color} maxLength={9} onBlur={e=>{if(fxRuntime.rgba(e.target.value))onChange(e.target.value);else e.target.value=color;}} onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}/>{spec.alpha&&<input aria-label={`${label} alpha`} type="number" min={0} max={100} step={1} value={alpha} onChange={e=>{const a=Math.round(Math.min(100,Math.max(0,Number(e.target.value)))*2.55);onChange(`#${hex}${a===255?"":a.toString(16).padStart(2,"0")}`);}} title="Alpha %"/>}</span>;
  }
  if(spec.type==="gradient") {
    const stops=gradientStops(value),set=(values:typeof stops)=>onChange(JSON.stringify(values.sort((a,b)=>a.offset-b.offset)));
    return <span className="xd-fx-gradient-editor"><span className="xd-fx-gradient-swatch" style={{background:`linear-gradient(90deg,${stops.map(s=>`${s.color} ${s.offset*100}%`).join(",")})`}}/>{stops.map((s,i)=><span className="xd-fx-gradient-stop" key={i}><FxValueInput spec={{key:"stop",label:`${label} stop ${i+1} color`,type:"color",default:"#ffffff",alpha:true}} value={s.color} onChange={color=>set(stops.map((s,j)=>j===i?{...s,color:String(color)}:s))}/><input aria-label={`${label} stop ${i+1} position`} type="number" min={0} max={100} value={Math.round(s.offset*100)} onChange={e=>set(stops.map((s,j)=>j===i?{...s,offset:Math.max(0,Math.min(1,Number(e.target.value)/100))}:s))}/><button type="button" aria-label={`Delete ${label} stop ${i+1}`} disabled={stops.length<=2} onClick={()=>set(stops.filter((_,j)=>i!==j))}>×</button></span>)}<button type="button" disabled={stops.length>=8} onClick={()=>set([...stops,{offset:.5,color:"#ffffff"}])}>Add stop</button></span>;
  }
  if(spec.type==="boolean") return <input aria-label={label} type="checkbox" checked={Boolean(value)} onChange={e=>onChange(e.target.checked?1:0)}/>;
  if(spec.type==="select") return <select aria-label={label} value={String(value)} onChange={e=>onChange(Number(e.target.value))}>{spec.options.map(o=><option value={o.value} key={o.value}>{o.label}</option>)}</select>;
  if(spec.type==="number") return <FxNumberInput label={label} min={spec.min} max={spec.max} step={spec.step} value={typeof value==="number"?value:spec.default} onChange={onChange}/>;
  return <input aria-label={label} type="text" value={String(value)} onChange={e=>onChange(e.target.value)}/>;
}
