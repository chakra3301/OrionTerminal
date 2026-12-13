import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { runPhotoCommand } from "./runtime";
import { textReplacement } from "./ImageDialogs";
import type { PhotoLayer } from "./types";

/** Where the caret was when a type layer's text was last edited on canvas, in characters, for Edit › Paste Special ›
 *  Paste without Formatting once the editor has closed. */
export const lastTextCaret:{current:{layer:number;range:[number,number]}|null}={current:null};

export type CanvasText={layer:PhotoLayer;point?:undefined}|{layer?:undefined;point:[number,number]};

export function findTextLayer(layers:PhotoLayer[],x:number,y:number):PhotoLayer|undefined {
  for(const layer of layers){
    const bounds=layer.bounds;
    if(layer.text&&layer.visible&&bounds&&x>=bounds[0]&&y>=bounds[1]&&x<=bounds[0]+bounds[2]&&y<=bounds[1]+bounds[3])return layer;
    const child=layer.children&&findTextLayer(layer.children,x,y);if(child)return child;
  }
}

// Point text is anchored at its baseline; existing layers open over their bounds.
export function CanvasTextEditor({target,zoom,resolution,font,size,color,create,after,control,close}:{target:CanvasText;zoom:number;resolution:number;font:string;size:number;color:string;create?:Record<string,unknown>;after?:{antialias:string;orientation:string};control?:{current:((commit:boolean)=>void)|null};close:(work?:Promise<unknown>)=>void}) {
  const original=target.layer?.text?.text??"",[text,setText]=useState(original),[committing,setCommitting]=useState(false),field=useRef<HTMLTextAreaElement>(null),done=useRef(false);
  const pointSize=target.layer?.text?.sizePt??size,pixels=pointSize*resolution/72*zoom;
  const left=(target.layer?.bounds?.[0]??target.point?.[0]??0)*zoom;
  const top=target.layer?.bounds?target.layer.bounds[1]*zoom:(target.point?.[1]??0)*zoom-pixels;
  const style=target.layer?.text?.runs?.[0]?.style??create;
  const align=!target.layer&&create?.align;
  const shift=align==="right"?"-100%":align==="center"?"-50%":"0%";
  useEffect(()=>{field.current?.focus({preventScroll:true});field.current?.select();},[]);
  // A committed edit stays in the field until the image shows it.
  const finish=(commit:boolean)=>{
    if(done.current)return;done.current=true;
    const chars=(index:number)=>Array.from(text.slice(0,index)).length;
    if(commit&&target.layer&&field.current)lastTextCaret.current={layer:target.layer.id,range:[chars(field.current.selectionStart),chars(field.current.selectionEnd)]};
    const replace=commit&&target.layer?textReplacement(original,text):null;
    const work=!commit?null:!target.layer?(text.trim()?runPhotoCommand("type.create",{text,font,size,color,x:target.point[0],y:target.point[1],...create}).then(async result=>{const layer=(result as {layer?:number}|undefined)?.layer;if(layer===undefined)return result;if(after&&after.antialias!=="smooth")await runPhotoCommand("type.edit",{layer,antialias:after.antialias});if(after&&after.orientation!=="horizontal")await runPhotoCommand(`type.orientation.${after.orientation}`,{layer});return result;}):null):replace?runPhotoCommand("type.edit",{layer:target.layer.id,replace}):null;
    if(!work){close();return;}
    void work.catch(()=>{});setCommitting(true);close(work);
  };
  const current=useRef(finish),inOptions=useRef(false);
  useLayoutEffect(()=>{
    current.current=finish;
    if(!control)return;
    control.current=finish;
    return()=>{if(control.current===finish)control.current=null;};
  });
  // While creating point text, its type options are part of the same draft.
  // WebKit can blur to body before a select or a colour input takes focus.
  useEffect(()=>{
    if(target.layer)return;
    const textarea=field.current!,page=textarea.ownerDocument,bar=textarea.closest(".xd-photo")?.querySelector(".xd-ps-options");
    if(!bar)return;
    const outside=(event:Event)=>{
      const node=event.target;
      if(!(node instanceof Node))return;
      inOptions.current=bar.contains(node);
      if(!inOptions.current&&node!==textarea)current.current(true);
    };
    const back=(event:KeyboardEvent)=>{
      if(event.isComposing||!(event.target instanceof Node)||!bar.contains(event.target))return;
      if(event.key==="Escape"||event.key==="Enter"&&event.target instanceof HTMLInputElement){
        event.preventDefault();event.stopPropagation();
        if(event.key==="Escape")current.current(false);
        else if(event.metaKey||event.ctrlKey)current.current(true);
        else textarea.focus({preventScroll:true});
      }
    };
    page.addEventListener("pointerdown",outside,true);
    page.addEventListener("focusin",outside,true);
    page.addEventListener("keydown",back,true);
    return()=>{
      page.removeEventListener("pointerdown",outside,true);
      page.removeEventListener("focusin",outside,true);
      page.removeEventListener("keydown",back,true);
    };
  },[target.layer]);
  return <div className="xd-photo-type-inline" data-new={target.layer?undefined:""} style={{
    left,top,fontFamily:target.layer?.text?.font??font,fontSize:pixels,
    fontWeight:typeof style?.weight==="number"?style.weight:undefined,fontStyle:style?.italic?"italic":"normal",
    textAlign:align==="center"||align==="right"?align:"left",transform:"translateX("+shift+")"
  }}>
    <span aria-hidden="true">{text}{"\u200b"}</span>
    <textarea ref={field} className="xd-photo-canvas-text" aria-label="Text on canvas" spellCheck={false} value={text} readOnly={committing}
    style={target.layer?undefined:{color}} wrap="off"
    onChange={event=>setText(event.target.value)} onBlur={event=>{
      const bar=event.currentTarget.closest(".xd-photo")?.querySelector(".xd-ps-options");
      if(!target.layer&&(inOptions.current||event.relatedTarget instanceof Node&&bar?.contains(event.relatedTarget)))return;
      finish(true);
    }}
    onKeyDown={event=>{event.stopPropagation();if(event.nativeEvent.isComposing)return;if(event.key==="Escape"){event.preventDefault();finish(false);}else if(event.key==="Enter"&&(event.metaKey||event.ctrlKey)){event.preventDefault();finish(true);}}}/>
  </div>;
}
