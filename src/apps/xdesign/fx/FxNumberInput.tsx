import {useRef,useState} from 'react';

/** Keep incomplete decimals/signs in the input; clamp only when committed. */
export function FxNumberInput({value,onChange,label,min,max,step=1,className,title}:{value:number;onChange:(value:number)=>void;label:string;min:number;max:number;step?:number;className?:string;title?:string}){
 const [draft,setDraft]=useState(String(value)),focused=useRef(false),cancel=useRef(false);
 return <input type="number" aria-label={label} className={className} title={title} min={min} max={max} step={step}
  value={focused.current?draft:value}
  onFocus={()=>{focused.current=true;cancel.current=false;setDraft(String(value));}}
  onChange={e=>{const text=e.target.value;setDraft(text);const n=Number(text);if(text!==''&&Number.isFinite(n)&&n>=min&&n<=max)onChange(n);}}
  onBlur={()=>{focused.current=false;if(!cancel.current&&draft.trim()!==''&&Number.isFinite(Number(draft)))onChange(Math.max(min,Math.min(max,Number(draft))));setDraft(String(value));}}
  onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape'){cancel.current=true;setDraft(String(value));e.currentTarget.blur();}}}/>;
}
