import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useViewAids } from "./viewGuides";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ulid } from "ulid";
import { useXDesign } from "../store";
import { useXDProjects } from "../projectsStore";
import { xdesignProjectChangeReason } from "../runtimeActivity";
import { usePhotoWorkspace } from "./runtime";
import { PhotoStudio } from "./PhotoStudio";
import { IMAGE_SWATCHES_KEY } from "./PhotoSwatches";
import { PAINT_TOOL_PREFERENCES_KEY } from "./paintToolPreferences";
import { CROP_PRESETS_KEY, saveCropPreset } from "./CropPresets";
import { MOVE_ALIGN_TO_KEY } from "./moveAlign";
import { VECTOR_TOOL_PREFERENCES_KEY } from "./vectorToolPreferences";
import { polygonRect } from "./polygonShape";
import { DEFAULT_PREFERENCES, usePreferences } from "./preferences";
import type { PhotoAnalysis, PhotoDocument, PhotoSlice, PhotoState } from "./types";

const command=vi.hoisted(()=>vi.fn(async(_id:string,_params:Record<string,unknown>={}):Promise<unknown>=>undefined));
const colors=vi.hoisted(()=>vi.fn(async(_colors:Record<string,string>)=>undefined));
const sample=vi.hoisted(()=>vi.fn(async(_request:Record<string,unknown>):Promise<string|null>=>"#123456"));
const native=vi.hoisted(()=>({enabled:false,invoke:vi.fn()}));
vi.mock("@tauri-apps/api/core",()=>({isTauri:()=>native.enabled,invoke:native.invoke,convertFileSrc:(path:string)=>path}));
const exported=vi.hoisted(()=>vi.fn(async(_path:string,_quality?:number)=>[] as string[]));
const savePath=vi.hoisted(()=>vi.fn(async(_options:Record<string,unknown>):Promise<string|null>=>"/tmp/out.jpg"));
vi.mock("./runtime",async original=>({...await original<typeof import("./runtime")>(),runPhotoCommand:command,setPhotoColors:colors,exportImage:exported}));
vi.mock("@tauri-apps/plugin-dialog",()=>({save:savePath}));
vi.mock("./PhotoTiles",async original=>({...await original<typeof import("./PhotoTiles")>(),PhotoTiles:()=><div data-testid="detail-tiles"/>}));
vi.mock("./eyedropper",async original=>({...await original<typeof import("./eyedropper")>(),sampleImageColor:sample}));
let root:Root,container:HTMLDivElement;
const opening=()=>usePhotoWorkspace.getState().state!.historySources!.find(source=>source.current)!.id;
const editor=()=>container.querySelector<HTMLElement>('[aria-label="Image editor"]')!;
const canvas=()=>container.querySelector<HTMLCanvasElement>('[aria-label="Paint and select image"]')!;
const stage=()=>container.querySelector<HTMLDivElement>(".xd-photo-stage")!;
const button=(label:string)=>[...container.querySelectorAll<HTMLButtonElement>("button")].find(element=>element.getAttribute("aria-label")===label||element.textContent===label)!;
const click=async(label:string,init:MouseEventInit={})=>{await act(async()=>button(label).dispatchEvent(new MouseEvent("click",{bubbles:true,...init})));};
const menu=async(...path:string[])=>{for(const [index,label] of path.entries())await act(async()=>[...container.querySelectorAll<HTMLButtonElement>(index?"[role=menu] > button":"[role=menubar] > button")].find(element=>element.textContent===label)!.click());};
const row=(label:string)=>[...container.querySelectorAll<HTMLButtonElement>("[role=menu] > button")].find(element=>element.textContent===label)!;
const key=async(key:string,init:KeyboardEventInit={},target:Element=editor())=>{await act(async()=>target.dispatchEvent(new KeyboardEvent("keydown",{bubbles:true,key,...init})));};
const pointer=async(type:string,init:MouseEventInit={})=>{await act(async()=>canvas().dispatchEvent(new MouseEvent(type,{bubbles:true,button:0,clientX:100,clientY:50,...init})));};
const zoomLabel=()=>container.querySelector(".xd-photo-footer")!.textContent!.match(/(\d+(?:\.\d+)?)%/g)!.at(-1);
const setState=async(patch:Partial<PhotoState>)=>{await act(async()=>usePhotoWorkspace.setState(current=>({state:{...current.state!,...patch}})));};
beforeEach(async()=>{
  useViewAids.setState(state=>({flags:{...state.flags,snap:false}}));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  vi.stubGlobal("ResizeObserver",class{observe(){}disconnect(){}});
  native.enabled=false;native.invoke.mockReset();localStorage.removeItem(IMAGE_SWATCHES_KEY);localStorage.removeItem(PAINT_TOOL_PREFERENCES_KEY);localStorage.removeItem(CROP_PRESETS_KEY);localStorage.removeItem(MOVE_ALIGN_TO_KEY);localStorage.removeItem(VECTOR_TOOL_PREFERENCES_KEY);command.mockClear();colors.mockClear();sample.mockClear();useXDesign.getState().hydrate(null);
  const id=ulid(),version=ulid();
  const doc:PhotoDocument={id,version,name:"Portrait",width:800,height:600,previewWidth:800,previewHeight:600,bundlePath:`/assets/${version}.pcraft`,previewPath:`/assets/${version}.png`,originalPath:null};
  const placement=useXDesign.getState().applyPhotoDocument(doc);
  const state:PhotoState={name:"Portrait",width:800,height:600,mode:"RGB",depth:8,resolution:72,activeLayer:1,hasSelection:false,selectionBounds:null,layers:[{id:1,name:"Portrait layer",kind:"Raster",visible:true,opacity:1,fill:1,blend:"Normal",clipped:false,hasMask:false}],canUndo:true,canRedo:true,viewKey:"view",historySources:[{id:ulid(),index:0,label:"Open",current:false,available:true},{id:ulid(),index:1,label:"Brush Tool",current:true,available:true}],historyRedo:["Gaussian Blur"]};
  usePhotoWorkspace.setState({shapeId:placement,documentId:id,projectId:ulid(),source:"legacy",state,stateVersion:version,busy:false,error:null,warnings:[]});
  useXDProjects.setState({activeId:usePhotoWorkspace.getState().projectId,transitioning:false});
  container=document.createElement("div");document.body.append(container);root=createRoot(container);
  await act(async()=>root.render(<PhotoStudio/>));
  const bounds={left:0,top:0,width:800,height:600} as DOMRect;
  vi.spyOn(canvas(),"getBoundingClientRect").mockReturnValue(bounds);vi.spyOn(canvas(),"getContext").mockReturnValue(null);canvas().setPointerCapture=vi.fn();canvas().hasPointerCapture=()=>false;canvas().releasePointerCapture=vi.fn();
  vi.spyOn(stage(),"getBoundingClientRect").mockReturnValue(bounds);vi.spyOn(container.querySelector(".xd-photo-image")!,"getBoundingClientRect").mockReturnValue(bounds);
});
afterEach(()=>{act(()=>root.unmount());container.remove();usePhotoWorkspace.getState().close();vi.unstubAllGlobals();});

describe("Image workspace Photoshop tools",()=>{
  it("undoes and redoes through native history and jumps to any History panel state",async()=>{
    await click("Undo");expect(command).toHaveBeenLastCalledWith("edit.undo");
    await click("Redo");expect(command).toHaveBeenLastCalledWith("edit.redo");
    await click("History");
    const step=[...container.querySelectorAll<HTMLButtonElement>('[aria-label="Image history"] button')].find(element=>element.textContent==="Brush Tool")!;expect(step.disabled).toBe(true);expect(step.getAttribute("aria-current")).toBe("step");
    await click("Open");expect(command).toHaveBeenLastCalledWith("history.select",{index:0});
    await click("Gaussian Blur");expect(command).toHaveBeenLastCalledWith("history.select",{index:2});
    expect(button("Gaussian Blur").closest(".xd-photo-history-redo")).not.toBeNull();
  });
  it("selects tools with Photoshop letters, cycles groups with Shift and ignores letters typed in fields",async()=>{
    for(const [letter,label] of [["v","Move Tool"],["i","Eyedropper Tool"],["h","Hand Tool"],["z","Zoom Tool"],["c","Crop Tool"],["t","Horizontal Type Tool"],["b","Brush Tool"]] as const){await key(letter);expect(button(label).getAttribute("aria-pressed")).toBe("true");}
    await key("B",{shiftKey:true});expect(button("Pencil Tool").getAttribute("aria-pressed")).toBe("true");
    await key("e");await key("b");expect(button("Pencil Tool").getAttribute("aria-pressed")).toBe("true");
    await click("Brush preset picker");await key("v",{},container.querySelector('[aria-label="Brush size"]')!);expect(button("Pencil Tool").getAttribute("aria-pressed")).toBe("true");
  });
  it("keeps keyboard focus in the editor when a field blurs to the page, so shortcuts still reach it",async()=>{
    expect(editor().tabIndex).toBe(-1);vi.spyOn(document,"hasFocus").mockReturnValue(true);
    const field=editor().querySelector<HTMLInputElement>(".xd-photo-options input")!;
    await act(async()=>{field.focus();field.blur();await new Promise(resolve=>requestAnimationFrame(resolve));});
    expect(document.activeElement).toBe(editor());
    await act(async()=>{field.focus();editor().closest("div")!.classList.add("ot-window","unfocused");field.blur();await new Promise(resolve=>requestAnimationFrame(resolve));});
    expect(document.activeElement).toBe(document.body);
  });
  it("takes focus back when a click on its window's header drops it to the page, so ⌘L reaches Levels instead of R.O.S.I.E.",async()=>{
    vi.spyOn(document,"hasFocus").mockReturnValue(true);
    const frame=document.createElement("div"),header=document.createElement("header"),shell=document.createElement("div");frame.className="ot-window";container.before(frame);frame.append(header,container);document.body.append(shell);
    const press=(target:Element)=>act(async()=>{editor().focus();editor().blur();target.dispatchEvent(new MouseEvent("mousedown",{bubbles:true}));await new Promise(resolve=>requestAnimationFrame(resolve));});
    await press(header);expect(document.activeElement).toBe(editor());
    await press(shell);expect(document.activeElement).toBe(document.body);
    frame.classList.add("unfocused");await press(header);expect(document.activeElement).toBe(document.body);
    document.body.append(container);frame.remove();shell.remove();
  });
  it("takes focus from the design canvas that opening the image hid, so ⌘2 reaches Channels instead of the shell",async()=>{
    vi.spyOn(document,"hasFocus").mockReturnValue(true);
    const shell=document.createElement("div"),design=document.createElement("canvas");shell.setAttribute("aria-hidden","true");design.tabIndex=0;shell.append(design);document.body.append(shell);
    await act(async()=>root.unmount());root=createRoot(container);design.focus();
    await act(async()=>root.render(<PhotoStudio/>));
    expect(document.activeElement).toBe(editor());shell.remove();
  });
  it("takes focus from the studio File menu that opened the image, so ⇧⌘N reaches New Layer instead of Quick Capture",async()=>{
    vi.spyOn(document,"hasFocus").mockReturnValue(true);
    const file=document.createElement("button");document.body.append(file);
    await act(async()=>root.unmount());root=createRoot(container);file.focus();
    await act(async()=>root.render(<PhotoStudio/>));
    expect(document.activeElement).toBe(editor());file.remove();
  });
  it("leaves a text field outside the editor focused when an image opens",async()=>{
    vi.spyOn(document,"hasFocus").mockReturnValue(true);
    const field=document.createElement("textarea");document.body.append(field);
    await act(async()=>root.unmount());root=createRoot(container);field.focus();
    await act(async()=>root.render(<PhotoStudio/>));
    expect(document.activeElement).toBe(field);field.remove();
  });
  it("shows empty brush groups in the picker and creates one with Create new group, as Photoshop does",async()=>{
    await setState({brush:{revision:1,settings:{size:30},sampledTip:false,sampledTexture:false,groups:["General Brushes","Mine"],presets:[{name:"Hard Round",group:"General Brushes",builtin:true,size:30,hardness:1}]}});
    await key("b");await click("Brush preset picker");
    expect(container.querySelector('[role=group][aria-label="Mine"]')).toBeTruthy();
    await click("Create new group");const name=container.querySelector<HTMLInputElement>('input[aria-label="Group Name"]')!;expect(name.value).toBe("Group 3");
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(name,"Inks");name.dispatchEvent(new Event("input",{bubbles:true}));});
    await act(async()=>name.form!.requestSubmit());
    expect(command).toHaveBeenLastCalledWith("brush.presets.newGroup",{group:"Inks"});expect(container.querySelector('input[aria-label="Group Name"]')).toBeNull();
  });
  it("steps brush size and hardness with brackets, sets opacity and flow with number keys and hides panels with Tab",async()=>{
    await key("b");const size=()=>button("Brush preset picker").textContent;
    for(const [bracket,expected] of [["]","30"],["]","40"],["[","30"],["[","20"],["[","10"],["[","9"]] as const){await key(bracket);expect(size()).toBe(expected);}
    await click("Brush preset picker");const hardness=()=>container.querySelector<HTMLInputElement>('[aria-label="Brush hardness"]')!.value;
    await key("}",{shiftKey:true});expect(hardness()).toBe("100");await key("{",{shiftKey:true});await key("{",{shiftKey:true});expect(hardness()).toBe("50");
    const digit=async(value:string,time:number,shiftKey=false)=>{await act(async()=>{const event=new KeyboardEvent("keydown",{bubbles:true,key:value,code:`Digit${value}`,shiftKey});Object.defineProperty(event,"timeStamp",{value:time});editor().dispatchEvent(event);});};
    const opacity=()=>container.querySelector<HTMLInputElement>('[aria-label="Brush opacity"]')!.value;
    await digit("5",1000);expect(opacity()).toBe("50");await digit("4",5000);await digit("5",5100);expect(opacity()).toBe("45");await digit("0",9000);expect(opacity()).toBe("100");
    await digit("7",13000,true);expect(container.querySelector<HTMLInputElement>('[aria-label="Tool Flow (%)"]')!.value).toBe("70");expect(opacity()).toBe("100");
    await key("Tab");expect(button("Show layers panel")).toBeTruthy();expect(button("Show properties panel")).toBeTruthy();
    await key("Tab");expect(button("Hide layers panel")).toBeTruthy();expect(button("Hide properties panel")).toBeTruthy();
  });
  it("drags the Move tool's layer pixels instead of an outline and keeps them until the moved image shows",async()=>{
    vi.stubGlobal("URL",class extends URL{static override createObjectURL(){return "blob:moved";}static override revokeObjectURL(){}});
    native.invoke.mockResolvedValue({width:800,height:600,png:"AA=="});
    vi.spyOn(canvas(),"getContext").mockReturnValue(new Proxy({},{get:()=>()=>{}}) as never);
    await key("v");const moved=()=>container.querySelector('img[alt="Moved layer preview"]');
    await pointer("pointerdown",{clientX:100,clientY:50});await pointer("pointermove",{clientX:130,clientY:70});
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,150));});
    expect(native.invoke).toHaveBeenCalledWith("xdesign_photo_command_preview",expect.objectContaining({command:"edit.transform",params:{layer:1,matrix:[1,0,0,1,30,20],interpolation:"nearest"}}));
    expect(moved()?.getAttribute("src")).toBe("blob:moved");
    let land!:()=>void;command.mockImplementationOnce(()=>new Promise(resolve=>land=()=>resolve(undefined)));
    await pointer("pointerup",{clientX:130,clientY:70});
    expect(command).toHaveBeenLastCalledWith("layer.translate",{dx:30,dy:20});expect(moved()?.getAttribute("src")).toBe("blob:moved");
    await act(async()=>land());expect(moved()).toBeNull();
  });
  it("auto-selects the layer under the Move tool, skips empty moves and aligns from the options bar",async()=>{
    await key("v");
    const field=(label:string)=>container.querySelector<HTMLInputElement&HTMLSelectElement>(`[aria-label="${label}"]`)!;
    expect(field("Auto-Select").checked).toBe(false);expect(field("Auto-Select target").disabled).toBe(true);expect(field("Show Transform Controls").checked).toBe(true);
    await pointer("pointerdown",{clientX:100,clientY:50});await pointer("pointerup",{clientX:100,clientY:50});expect(command).not.toHaveBeenCalled();
    await act(async()=>field("Auto-Select").click());
    await act(async()=>{const select=field("Auto-Select target");select.value="group";select.dispatchEvent(new Event("change",{bubbles:true}));});
    await pointer("pointerdown",{clientX:100,clientY:50});await pointer("pointermove",{clientX:130,clientY:70});await pointer("pointerup",{clientX:130,clientY:70});
    expect(command.mock.calls).toEqual([["layer.pickAt",{x:100,y:50,target:"group"}],["layer.translate",{dx:30,dy:20}]]);
    await click("Align top edges");expect(command).toHaveBeenLastCalledWith("layer.align.topEdges",{});
    await click("Align right edges");expect(command).toHaveBeenLastCalledWith("layer.align.rightEdges",{});
  });
  it("aligns to the pixel selection or the canvas from the Move bar's ... popover and keeps the choice after a relaunch",async()=>{
    await key("v");await setState({hasSelection:true,selectionBounds:[10,10,50,50]});
    await click("Align top edges");expect(command).toHaveBeenLastCalledWith("layer.align.topEdges",{to:"selection"});
    await click("More alignment and distribute options");
    await act(async()=>{const select=container.querySelector<HTMLSelectElement>('[aria-label="Align layers to"]')!;select.value="canvas";select.dispatchEvent(new Event("change",{bubbles:true}));});
    await click("Align left edges");expect(command).toHaveBeenLastCalledWith("layer.align.leftEdges",{to:"canvas"});
    await act(async()=>root.unmount());root=createRoot(container);await act(async()=>root.render(<PhotoStudio/>));await key("v");
    await click("Align bottom edges");expect(command).toHaveBeenLastCalledWith("layer.align.bottomEdges",{to:"canvas"});
    await act(async()=>usePhotoWorkspace.setState({busy:true}));expect(button("Align bottom edges").disabled).toBe(true);expect(button("More alignment and distribute options").disabled).toBe(true);
  });
  it("runs selection and layer shortcuts, clears selected pixels on Delete and keeps the editor open on Escape",async()=>{
    await key("a",{metaKey:true});expect(command).toHaveBeenLastCalledWith("select.all",{});
    await key("d",{metaKey:true});await key("i",{metaKey:true,shiftKey:true});expect(command).toHaveBeenCalledTimes(1);
    await key("j",{metaKey:true});expect(command).toHaveBeenLastCalledWith("layer.new.layerViaCopy",{});
    await key("e",{metaKey:true});expect(command).toHaveBeenLastCalledWith("layer.mergeLayers",{});
    await key("g",{metaKey:true,shiftKey:true});expect(command).toHaveBeenLastCalledWith("layer.mergeLayers",{});
    await setState({layers:[{...usePhotoWorkspace.getState().state!.layers[0]!,kind:"Group"}]});
    await key("g",{metaKey:true,shiftKey:true});expect(command).toHaveBeenLastCalledWith("layer.ungroupLayers",{});
    await key("Delete");expect(command).toHaveBeenLastCalledWith("layer.delete",{});
    await setState({hasSelection:true,selectionBounds:[10,10,40,40]});
    await key("i",{metaKey:true,shiftKey:true});expect(command).toHaveBeenLastCalledWith("select.inverse",{});
    await key("Backspace");expect(command).toHaveBeenLastCalledWith("edit.clear",{});
    await key("d",{metaKey:true});expect(command).toHaveBeenLastCalledWith("select.deselect",{});
    await key("Escape");expect(usePhotoWorkspace.getState().shapeId).not.toBeNull();expect(editor().isConnected).toBe(true);
  });
  it("scrubs continuously, cancels without a click, and honours immediate click mode",async()=>{
    await key("1",{metaKey:true});await key("z");
    const scrub=container.querySelector<HTMLInputElement>('[aria-label="Scrubby Zoom"]')!;
    expect(scrub.checked).toBe(true);
    await pointer("pointerdown");await pointer("pointermove",{clientX:120});expect(zoomLabel()).toBe("122.02%");
    await pointer("pointerup",{clientX:120});expect(zoomLabel()).toBe("122.02%");
    await pointer("pointerdown");await pointer("pointercancel");await pointer("pointerup");expect(zoomLabel()).toBe("122.02%");
    await act(async()=>scrub.click());
    await pointer("pointerdown");expect(zoomLabel()).toBe("152.52%");
  });
  it("accepts decimal zoom, reverts escaped edits and clamps the display range",async()=>{
    const edit=async(text:string,action:string)=>{
      await click("Edit zoom percentage");
      const field=container.querySelector<HTMLInputElement>('[aria-label="Zoom percentage"]')!;
      await act(async()=>{
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(field,text);
        field.dispatchEvent(new Event("input",{bubbles:true}));
      });
      await key(action,{},field);
    };
    await edit("125,5%","Enter");expect(zoomLabel()).toBe("125.5%");
    expect(container.querySelector(".xd-ps-doctab span")!.textContent).toContain("@ 125.5%");
    await edit("40","Escape");expect(zoomLabel()).toBe("125.5%");
    await edit("5000","Enter");expect(zoomLabel()).toBe("1600%");
    await edit("bad","Enter");expect(zoomLabel()).toBe("1600%");
  });
  it("borrows a shortcut tool while held and gives a drag time to finish",async()=>{
    const current=()=>container.querySelector(".xd-editor-tool-button[aria-pressed=true]")!.getAttribute("aria-label");
    const press=async(type:string,key:string,at:number)=>{
      const event=new KeyboardEvent(type,{bubbles:true,key});
      Object.defineProperty(event,"timeStamp",{value:at});await act(async()=>{editor().dispatchEvent(event);});
    };
    const brush=current();
    await press("keydown","v",100);await press("keyup","v",199);const move=current();expect(move).not.toBe(brush);
    await press("keydown","b",300);expect(current()).toBe(brush);await press("keyup","b",501);expect(current()).toBe(move);
    await press("keydown","h",600);await pointer("pointerdown");await press("keyup","h",890);expect(current()).not.toBe(move);
    await pointer("pointerup");expect(current()).toBe(move);
    await key("b",{isComposing:true});expect(current()).toBe(move);
  });
  it("pans from the pasteboard with the middle button and releases on cancellation",async()=>{
    stage().setPointerCapture=vi.fn();stage().scrollLeft=0;
    const send=async(type:string,x:number)=>act(async()=>{stage().dispatchEvent(new MouseEvent(type,{bubbles:true,button:1,clientX:x}));});
    await send("pointerdown",120);await send("pointermove",80);expect(stage().scrollLeft).toBe(40);
    await send("pointercancel",80);await send("pointermove",60);expect(stage().scrollLeft).toBe(40);
  });
  it("zooms with shortcuts, the Zoom tool and ⌘-scroll, and pans with the Hand tool or Space",async()=>{
    await key("1",{metaKey:true});expect(zoomLabel()).toBe("100%");
    await key("=",{metaKey:true});expect(zoomLabel()).toBe("125%");
    await key("-",{metaKey:true});await key("-",{metaKey:true});expect(zoomLabel()).toBe("80%");
    const zoomClick=async(altKey=false)=>{await pointer("pointerdown",{altKey});await pointer("pointerup",{altKey});};
    await key("z");await zoomClick();expect(zoomLabel()).toBe("100%");
    await zoomClick(true);expect(zoomLabel()).toBe("80%");
    await click("Zoom out mode");await zoomClick();expect(zoomLabel()).toBe("64%");await zoomClick(true);expect(zoomLabel()).toBe("80%");await click("Zoom in mode");
    await click("100%");expect(zoomLabel()).toBe("100%");await click("Fit Screen");await click("Fill Screen");
    await key("1",{metaKey:true});await key("-",{metaKey:true});
    await act(async()=>stage().dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,ctrlKey:true,deltaY:-200,clientX:100,clientY:50})));expect(zoomLabel()).toBe("217.46%");
    await key("h");stage().scrollLeft=300;stage().scrollTop=200;
    await pointer("pointerdown",{clientX:100,clientY:100});await pointer("pointermove",{clientX:60,clientY:70});await pointer("pointerup",{clientX:60,clientY:70});
    expect([stage().scrollLeft,stage().scrollTop]).toEqual([340,230]);
    await key("b");await key(" ");await pointer("pointerdown",{clientX:100,clientY:100});await pointer("pointermove",{clientX:90,clientY:100});await pointer("pointerup",{clientX:90,clientY:100});
    await act(async()=>editor().dispatchEvent(new KeyboardEvent("keyup",{bubbles:true,key:" "})));
    expect(stage().scrollLeft).toBe(350);expect(command).not.toHaveBeenCalled();
  });
  it("samples colors with the Eyedropper and Alt-click while painting",async()=>{
    await key("i");await pointer("pointerdown",{clientX:100,clientY:50});
    expect(sample).toHaveBeenLastCalledWith(expect.objectContaining({x:100,y:50,viewKey:"view"}));expect(colors).toHaveBeenLastCalledWith({foreground:"#123456"});
    await pointer("pointerdown",{altKey:true});expect(colors).toHaveBeenLastCalledWith({background:"#123456"});
    await key("b");await pointer("pointerdown",{altKey:true});expect(colors).toHaveBeenCalledTimes(3);expect(usePhotoWorkspace.getState().busy).toBe(false);expect(command).not.toHaveBeenCalled();
    sample.mockResolvedValueOnce(null);await key("i");await pointer("pointerdown");expect(colors).toHaveBeenCalledTimes(3);expect(container.textContent).toContain("There is no color at that point.");
    await act(async()=>{const select=container.querySelector<HTMLSelectElement>('[aria-label="Sample size"]')!;select.value="5";select.dispatchEvent(new Event("change",{bubbles:true}));});
    await pointer("pointerdown",{clientX:100,clientY:50});expect(sample).toHaveBeenLastCalledWith(expect.objectContaining({x:98,y:48,width:5,height:5}));
    await pointer("pointerdown",{clientX:1,clientY:599});expect(sample).toHaveBeenLastCalledWith(expect.objectContaining({x:0,y:597,width:4,height:3}));
    await key("b");await pointer("pointerdown",{altKey:true,clientX:100,clientY:50});expect(sample).toHaveBeenLastCalledWith(expect.objectContaining({x:98,y:48,width:5,height:5}));
  });
  it("runs Layer, Select, Edit and Image menu commands and their parameter dialogs",async()=>{
    await menu("Layer","Flatten Image");expect(command).toHaveBeenLastCalledWith("layer.flattenImage",{});
    await menu("Layer","Lock Layers");expect(command).toHaveBeenLastCalledWith("layer.lockLayers",{all:true});
    await menu("Select");expect(row("Modify").disabled).toBe(true);await menu("Select");
    await setState({hasSelection:true,selectionBounds:[10,10,40,40]});
    await menu("Select","Modify","Expand…");expect(container.querySelector('[role="dialog"][aria-label="Expand Selection"]')).not.toBeNull();
    await act(async()=>{const input=container.querySelector<HTMLInputElement>('[role="dialog"] input[type="number"]')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,"6");input.dispatchEvent(new Event("input",{bubbles:true}));});
    await click("OK");expect(command).toHaveBeenLastCalledWith("select.modify.expand",{radius:6});expect(container.querySelector('[role="dialog"]')).toBeNull();
    await menu("Edit","Fill…");
    await act(async()=>{const select=container.querySelector<HTMLSelectElement>('[role="dialog"] select')!;select.value="contentAware";select.dispatchEvent(new Event("change",{bubbles:true}));});
    await click("OK");expect(command).toHaveBeenLastCalledWith("edit.fill",{contents:"contentAware",colorAdaptation:true,mode:"Normal",opacity:100,preserveTransparency:false});
    await menu("Image","Mode");expect(row("RGB Color").disabled).toBe(true);await act(async()=>row("Grayscale").click());expect(command).toHaveBeenLastCalledWith("image.mode.grayscale",{});
    await menu("Image","Image Rotation","180°");expect(command).toHaveBeenLastCalledWith("image.imageRotation.180",{});
    await key("Backspace",{altKey:true});expect(command).toHaveBeenLastCalledWith("edit.fill",{contents:"foreground"});
    await key("Backspace",{metaKey:true});expect(command).toHaveBeenLastCalledWith("edit.fill",{contents:"background"});
  });
  it("toggles the last state like Photoshop: ⌥⌘Z reverses the last undo or redo instead of walking the history",async()=>{
    const at=(index:number,canUndo:boolean,canRedo:boolean)=>setState({canUndo,canRedo,historySources:[{id:`h${index}`,index,label:"Brush Tool",current:true,available:true}]});
    const toggle=()=>key("Ω",{code:"KeyZ",altKey:true,metaKey:true});
    await at(5,true,false);await toggle();expect(command).toHaveBeenLastCalledWith("edit.undo");
    await at(4,true,true);await key("z",{code:"KeyZ",metaKey:true});expect(command).toHaveBeenLastCalledWith("edit.undo");
    await at(3,true,true);await toggle();expect(command).toHaveBeenLastCalledWith("edit.redo");
    await at(4,true,true);await toggle();expect(command).toHaveBeenLastCalledWith("edit.undo");
    await at(3,true,true);await toggle();expect(command).toHaveBeenLastCalledWith("edit.redo");
    await menu("Edit");expect(row("Toggle Last State")).toBeDefined();await menu("Edit");
  });
  it("runs Photoshop's hidden layer keys: stamp, step through and add to the layer selection",async()=>{
    const keys:[string,string,KeyboardEventInit,string][]=[
      ["„","KeyE",{altKey:true,shiftKey:true,metaKey:true},"layer.stampVisible"],["´","KeyE",{altKey:true,metaKey:true},"layer.stampDown"],
      ["‘","BracketRight",{altKey:true},"layer.selectAbove"],["“","BracketLeft",{altKey:true},"layer.selectBelow"],
      ["≥","Period",{altKey:true},"layer.selectTop"],["≤","Comma",{altKey:true},"layer.selectBottom"],
      ["’","BracketRight",{altKey:true,shiftKey:true},"layer.addAboveToSelection"],["”","BracketLeft",{altKey:true,shiftKey:true},"layer.addBelowToSelection"],
    ];
    for(const [typed,code,init,id] of keys){await key(typed,{code,...init});expect(command).toHaveBeenLastCalledWith(id,{});}
    await key("e",{code:"KeyE",shiftKey:true,metaKey:true});expect(command).toHaveBeenLastCalledWith("layer.mergeVisible",{});
  });
  it("adds Photoshop's Layer menu mask toggles, Combine Shapes, Frame from Layers and New Layer Based Slice",async()=>{
    const labels=()=>[...[...container.querySelectorAll("[role=menu]")].at(-1)!.querySelectorAll<HTMLElement>(":scope > button, :scope > [role=separator]")].map(element=>element.getAttribute("role")==="separator"?"-":element.textContent);
    await menu("Layer","Layer Mask");expect(labels().slice(-3)).toEqual(["-","Enable","Unlink"]);expect(row("Enable").disabled).toBe(true);await menu("Layer");
    await setState({layers:[{id:1,name:"Portrait layer",kind:"Shape",visible:true,opacity:1,fill:1,blend:"Normal",clipped:false,bounds:[40,40,80,80],hasMask:true,mask:{enabled:true,linked:true},hasVectorMask:true,vectorMask:{enabled:false,linked:false}}]});
    await menu("Layer","Layer Mask","Disable");expect(command).toHaveBeenLastCalledWith("layer.layerMask.enabled",{enabled:false});
    await menu("Layer","Layer Mask","Unlink");expect(command).toHaveBeenLastCalledWith("layer.layerMask.linked",{linked:false});
    await menu("Layer","Vector Mask");expect(labels()).toEqual(["Reveal All","Hide All","Current Path","-","Delete","-","Enable","Link"]);expect(row("Current Path").disabled).toBe(true);
    await act(async()=>row("Enable").click());expect(command).toHaveBeenLastCalledWith("layer.vectorMask.enabled",{enabled:true});
    await menu("Layer","Vector Mask","Link");expect(command).toHaveBeenLastCalledWith("layer.vectorMask.linked",{linked:true});
    await menu("Layer","Combine Shapes");expect(labels()).toEqual(["Unite Shapes","Subtract Front Shape","Unite Shapes at Overlap","Subtract Shapes at Overlap"]);await menu("Layer");
    for(const [label,id] of [["Unite Shapes","unite"],["Subtract Front Shape","subtractFrontShape"],["Unite Shapes at Overlap","intersectShapeAreas"],["Subtract Shapes at Overlap","excludeOverlappingShapes"]]){await menu("Layer","Combine Shapes",label!);expect(command).toHaveBeenLastCalledWith(`layer.combineShapes.${id}`,{});}
    await menu("Layer","New Layer Based Slice");expect(command).toHaveBeenLastCalledWith("layer.newLayerBasedSlice",{});
    await key("u");await act(async()=>{const select=container.querySelector<HTMLSelectElement>('[aria-label="Path operation"]')!;select.value="merge";select.dispatchEvent(new Event("change",{bubbles:true}));});
    expect(command).toHaveBeenLastCalledWith("layer.combineShapes.mergeShapeComponents",{});
    await menu("Layer");const top=labels();expect(top.slice(top.indexOf("Rasterize"),top.indexOf("Rasterize")+4)).toEqual(["Rasterize","-","New Layer Based Slice","-"]);expect(top[top.indexOf("Arrange")+1]).toBe("Combine Shapes");await menu("Layer");
    await setState({layers:[{id:1,name:"Portrait layer",kind:"Pixel",visible:true,opacity:1,fill:1,blend:"Normal",clipped:false,bounds:[40,40,80,80],hasMask:false},{id:2,name:"Frame 1",kind:"Group",visible:true,opacity:1,fill:1,blend:"Normal",clipped:false,hasMask:true,children:[]}],paths:{saved:[],work:true}});
    await menu("Layer");expect(row("Combine Shapes").disabled).toBe(true);await menu("Layer");
    await menu("Layer","Vector Mask","Current Path");expect(command).toHaveBeenLastCalledWith("layer.vectorMask.currentPath",{name:"work"});
    await menu("Layer","New","Frame from Layers…");
    const dialog=container.querySelector<HTMLElement>('[role="dialog"][aria-label="Add Frame to Layer"]')!;expect(dialog).not.toBeNull();
    expect([...dialog.querySelectorAll<HTMLInputElement>("input")].map(input=>input.value)).toEqual(["Frame 2","80","80"]);
    await click("OK");expect(command).toHaveBeenLastCalledWith("layer.new.frameFromLayers",{name:"Frame 2",width:80,height:80});
  });
  it("adds Photoshop's Edit menu spelling, find and replace, Define, Purge and Preset Manager items",async()=>{
    const labels=()=>[...[...container.querySelectorAll("[role=menu]")].at(-1)!.querySelectorAll<HTMLElement>(":scope > button, :scope > [role=separator]")].map(element=>element.getAttribute("role")==="separator"?"-":element.textContent);
    const dialog=(label:string)=>container.querySelector<HTMLElement>(`[role="dialog"][aria-label="${label}"]`);
    await menu("Edit");const top=labels();
    expect(top.slice(top.indexOf("Search"),top.indexOf("Search")+4)).toEqual(["Search","Check Spelling…","Find and Replace Text…","-"]);
    expect(top.slice(top.indexOf("Transform")+1,top.indexOf("Color Settings…"))).toEqual(["Auto-Align Layers…","Auto-Blend Layers…","-","Define Brush Preset…","Define Pattern…","Define Custom Shape…","-","Purge","-","Presets","-"]);
    expect(["Check Spelling…","Find and Replace Text…","Define Brush Preset…","Define Pattern…","Define Custom Shape…"].map(label=>row(label).disabled)).toEqual([true,true,true,false,true]);
    await menu("Edit");
    await menu("Edit","Purge");expect(labels()).toEqual(["Clipboard","Histories","All"]);
    await act(async()=>row("Histories").click());
    expect(dialog("Purge")!.textContent).toContain("This cannot be undone. Continue?");
    await click("OK");expect(command).toHaveBeenLastCalledWith("edit.purge.histories",{});expect(dialog("Purge")).toBeNull();
    await menu("Edit","Define Pattern…");expect(dialog("Pattern Name")!.querySelector("input")!.value).toBe("Portrait");
    await click("OK");expect(command).toHaveBeenLastCalledWith("edit.definePattern",{name:"Portrait"});
    await setState({hasSelection:true,selectionBounds:[0,0,10,10],paths:{saved:[],work:true},layers:[{id:1,name:"Portrait layer",kind:"Raster",visible:true,opacity:1,fill:1,blend:"Normal",clipped:false,hasMask:false},{id:2,name:"Caption",kind:"Type",visible:true,opacity:1,fill:1,blend:"Normal",clipped:false,hasMask:false}]});
    await menu("Edit","Define Brush Preset…");expect(dialog("Brush Name")!.querySelector("input")!.value).toBe("Portrait");
    await click("OK");expect(command).toHaveBeenLastCalledWith("edit.defineBrushPreset",{name:"Portrait"});
    await menu("Edit","Define Custom Shape…");expect(dialog("Shape Name")!.querySelector("input")!.value).toBe("Shape 1");
    await click("OK");expect(command).toHaveBeenLastCalledWith("edit.defineCustomShape",{name:"Shape 1",path:"work"});
    await menu("Edit","Check Spelling…");expect(command).toHaveBeenLastCalledWith("edit.checkSpelling",{allLayers:true,ignore:[]});
    expect(dialog("Check Spelling")!.textContent).toContain("Spell check complete.");await click("Done");expect(dialog("Check Spelling")).toBeNull();
    await menu("Edit","Find and Replace Text…");expect(dialog("Find and Replace Text")).not.toBeNull();await click("Done");
    await menu("Edit","Presets","Preset Manager…");expect(command).toHaveBeenLastCalledWith("edit.presets.presetManager",{kind:"brushes"});
    expect(dialog("Preset Manager")).not.toBeNull();await click("Done");expect(dialog("Preset Manager")).toBeNull();
  });
  it("adds Photoshop's Content-Aware Fill and Auto-Align and Auto-Blend Layers to the Edit menu",async()=>{
    const labels=()=>[...[...container.querySelectorAll("[role=menu]")].at(-1)!.querySelectorAll<HTMLElement>(":scope > button, :scope > [role=separator]")].map(element=>element.getAttribute("role")==="separator"?"-":element.textContent);
    const dialog=(label:string)=>container.querySelector<HTMLElement>(`[role="dialog"][aria-label="${label}"]`);
    await menu("Edit");const top=labels();
    expect(top.slice(top.indexOf("Fill…"),top.indexOf("Fill…")+4)).toEqual(["Fill…","Stroke…","Content-Aware Fill…","-"]);
    expect(["Content-Aware Fill…","Auto-Align Layers…","Auto-Blend Layers…"].map(label=>row(label).disabled)).toEqual([true,true,true]);
    await menu("Edit");
    const layer={id:1,name:"Portrait layer",kind:"Raster",visible:true,opacity:1,fill:1,blend:"Normal",clipped:false,hasMask:false};
    await setState({hasSelection:true,selectionBounds:[10,10,40,40],selectedLayers:[1,2],layers:[layer,{...layer,id:2,name:"Layer 1"}]});
    await menu("Edit","Content-Aware Fill…");expect(dialog("Content-Aware Fill")).not.toBeNull();
    await click("OK");expect(command).toHaveBeenLastCalledWith("edit.contentAwareFill",{sampling:"auto",colorAdaptation:"default",rotationAdaptation:"none",scale:false,mirror:false,output:"new"});
    await menu("Edit","Auto-Align Layers…");expect(dialog("Auto-Align Layers")).not.toBeNull();
    await click("OK");expect(command).toHaveBeenLastCalledWith("edit.autoAlignLayers",{projection:"auto",geometricCorrection:false});expect(dialog("Auto-Align Layers")).toBeNull();
    await menu("Edit","Auto-Blend Layers…");await click("OK");expect(command).toHaveBeenLastCalledWith("edit.autoBlendLayers",{method:"panorama",seamlessTones:true});
    await setState({selectedLayers:[1,2],layers:[layer,{...layer,id:2,name:"Caption",kind:"Type"}]});
    await menu("Edit");expect(["Auto-Align Layers…","Auto-Blend Layers…"].map(label=>row(label).disabled)).toEqual([true,true]);
  });
  it("Close, the house button and the tab's close forget the open image",async()=>{
    const {shapeId,documentId,projectId,state,stateVersion}=usePhotoWorkspace.getState();
    const remembered={source:"legacy" as const,placementId:shapeId!,documentId:documentId!};
    const reopen=async()=>{await act(async()=>{usePhotoWorkspace.setState({shapeId,documentId,projectId,state,stateVersion});useXDesign.setState({photoResume:remembered});});};
    await reopen();await menu("File","Close");
    expect(usePhotoWorkspace.getState().documentId).toBeNull();expect(useXDesign.getState().photoResume).toBeNull();
    await reopen();await click("Back to design");
    expect(usePhotoWorkspace.getState().documentId).toBeNull();expect(useXDesign.getState().photoResume).toBeNull();
    await reopen();await click("Close image");
    expect(usePhotoWorkspace.getState().documentId).toBeNull();expect(useXDesign.getState().photoResume).toBeNull();
  });
  it("saves back to an opened PSD, remembers where Save As put one and exports other formats with JPEG quality",async()=>{
    await key("s",{metaKey:true});expect(exported).not.toHaveBeenCalled();expect(container.querySelector('[role="dialog"][aria-label="Save As"]')).not.toBeNull();
    await click("Cancel");
    const id=usePhotoWorkspace.getState().documentId!;
    await act(async()=>useXDesign.setState(s=>({photoDocuments:{...s.photoDocuments,[id]:{...s.photoDocuments[id]!,originalPath:"/Users/me/Portrait.psd"}}})));
    await key("s",{metaKey:true});expect(exported).toHaveBeenLastCalledWith("/Users/me/Portrait.psd");
    savePath.mockResolvedValueOnce("/tmp/Renamed.psd");await key("s",{metaKey:true,shiftKey:true});
    await act(async()=>[...container.querySelectorAll<HTMLButtonElement>('[role="dialog"][aria-label="Save As"] button')].find(element=>element.textContent==="Save")!.click());expect(exported).toHaveBeenLastCalledWith("/tmp/Renamed.psd",undefined,true);
    await act(async()=>useXDesign.setState({photoSavePaths:{[id]:"/tmp/Renamed.psd"}}));await key("s",{metaKey:true});expect(container.querySelector('[role="dialog"]')).toBeNull();expect(exported).toHaveBeenLastCalledWith("/tmp/Renamed.psd");
    await key("w",{metaKey:true,shiftKey:true,altKey:true,code:"KeyW"});
    await act(async()=>{const select=container.querySelector<HTMLSelectElement>('[role="dialog"] select')!;select.value="jpg";select.dispatchEvent(new Event("change",{bubbles:true}));});
    await click("Export");expect(savePath).toHaveBeenLastCalledWith({defaultPath:"Portrait.jpg",filters:[{name:"JPEG",extensions:["jpg","jpeg"]}]});expect(exported).toHaveBeenLastCalledWith("/tmp/out.jpg",90,false);
    await menu("File","Export","Export As…");
    await act(async()=>{const select=container.querySelector<HTMLSelectElement>('[role="dialog"] select')!;select.value="avif";select.dispatchEvent(new Event("change",{bubbles:true}));});
    await act(async()=>{const input=container.querySelector<HTMLInputElement>('[role="dialog"] input[type="number"]')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,"60");input.dispatchEvent(new Event("input",{bubbles:true}));});
    await click("Export");expect(savePath).toHaveBeenLastCalledWith({defaultPath:"Portrait.avif",filters:[{name:"AVIF",extensions:["avif"]}]});expect(exported).toHaveBeenLastCalledWith("/tmp/out.jpg",60,false);
  });
  it("draws rectangle, ellipse, triangle, polygon, star and line shape layers in the foreground color",async()=>{
    const drawShape=async()=>{await pointer("pointerdown",{clientX:100,clientY:50});await pointer("pointermove",{clientX:200,clientY:150});await pointer("pointerup",{clientX:200,clientY:150});};
    const field=(label:string)=>editor().querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!,box={x:100,y:50,width:100,height:100};
    const type=(label:string,value:string)=>act(async()=>{const input=field(label);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,value);input.dispatchEvent(new Event("input",{bubbles:true}));});
    await key("u");expect(button("Rectangle Tool").getAttribute("aria-pressed")).toBe("true");await drawShape();
    expect(command).toHaveBeenLastCalledWith("shape.create",{kind:"rect",rect:[100,50,100,100],fill:"#ff3ea5"});
    await key("U",{shiftKey:true});await drawShape();expect(command).toHaveBeenLastCalledWith("shape.create",{kind:"ellipse",rect:[100,50,100,100],fill:"#ff3ea5"});
    await key("U",{shiftKey:true});expect(button("Triangle Tool").getAttribute("aria-pressed")).toBe("true");expect(field("Number of sides")).toBeNull();
    await drawShape();expect(command).toHaveBeenLastCalledWith("shape.create",{kind:"polygon",rect:polygonRect(box,3),sides:3,fill:"#ff3ea5"});
    await key("U",{shiftKey:true});expect(button("Polygon Tool").getAttribute("aria-pressed")).toBe("true");expect(field("Number of sides").value).toBe("5");expect(field("Star ratio").value).toBe("100");
    await drawShape();expect(command).toHaveBeenLastCalledWith("shape.create",{kind:"polygon",rect:polygonRect(box,5),sides:5,fill:"#ff3ea5"});
    await type("Number of sides","6");await type("Star ratio","50");await drawShape();
    expect(command).toHaveBeenLastCalledWith("shape.create",{kind:"polygon",rect:polygonRect(box,6,.5),sides:6,starRatio:.5,fill:"#ff3ea5"});
    await type("Number of sides","200");expect(field("Number of sides").value).toBe("100");
    await key("U",{shiftKey:true});await drawShape();expect(command).toHaveBeenLastCalledWith("shape.create",{kind:"line",from:[100,50],to:[200,150],weight:4,fill:"#ff3ea5"});
    await pointer("pointerdown");await pointer("pointerup");expect(command).toHaveBeenCalledTimes(6);expect(container.textContent).toContain("at least one image pixel");
  });
  it("draws pen shapes and work paths with corner and smooth anchors",async()=>{
    const click=async(x:number,y:number,to?:[number,number])=>{await pointer("pointerdown",{clientX:x,clientY:y});if(to)await pointer("pointermove",{clientX:to[0],clientY:to[1]});await pointer("pointerup",{clientX:to?.[0]??x,clientY:to?.[1]??y});};
    const penMode=async(mode:string)=>act(async()=>{const select=container.querySelector<HTMLSelectElement>('[aria-label="Pen mode"]')!;select.value=mode;select.dispatchEvent(new Event("change",{bubbles:true}));});
    await key("p");await penMode("shape");await click(100,100);await click(200,100);await click(300,100,[340,140]);
    expect(container.textContent).toContain("3 anchor points");expect(command).not.toHaveBeenCalled();
    await key("Enter");
    expect(command).toHaveBeenLastCalledWith("shape.create",{kind:"path",path:{subpaths:[{closed:false,knots:[[100,100],[200,100],{anchor:[300,100],in:[260,60],out:[340,140],smooth:true}]}]},fill:"#ff3ea5"});
    await act(async()=>{const select=container.querySelector<HTMLSelectElement>('[aria-label="Pen mode"]')!;select.value="path";select.dispatchEvent(new Event("change",{bubbles:true}));});
    await click(100,100);await click(200,100);await click(200,200);await key("Backspace");expect(container.textContent).toContain("2 anchor points");
    await click(150,200);await click(102,102);
    expect(command).toHaveBeenLastCalledWith("path.set",{name:"work",path:{subpaths:[{closed:true,knots:[[100,100],[200,100],[150,200]]}]}});
    expect(usePhotoWorkspace.getState().busy).toBe(false);
  });
  it("draws smooth paths with the Curvature and Freeform pens",async()=>{
    const tap=async(x:number,y:number)=>{await pointer("pointerdown",{clientX:x,clientY:y});await pointer("pointerup",{clientX:x,clientY:y});};
    await key("1",{metaKey:true});await key("p");await key("P",{shiftKey:true});await key("P",{shiftKey:true});await act(async()=>{const select=container.querySelector<HTMLSelectElement>('[aria-label="Pen mode"]')!;select.value="shape";select.dispatchEvent(new Event("change",{bubbles:true}));});expect(button("Curvature Pen Tool").getAttribute("aria-pressed")).toBe("true");
    await tap(60,60);await tap(120,0);await tap(180,60);await key("Enter");
    expect(command).toHaveBeenLastCalledWith("shape.create",{kind:"path",fill:"#ff3ea5",path:{subpaths:[{closed:false,knots:[{anchor:[60,60],in:[50,70],out:[70,50],smooth:true},{anchor:[120,0],in:[100,0],out:[140,0],smooth:true},{anchor:[180,60],in:[170,50],out:[190,70],smooth:true}]}]}});
    await key("P",{shiftKey:true});expect(button("Pen Tool").getAttribute("aria-pressed")).toBe("true");await key("P",{shiftKey:true});
    await pointer("pointerdown",{clientX:60,clientY:60});for(const [x,y] of [[120,60],[180,60],[180,120]])await pointer("pointermove",{clientX:x,clientY:y});await pointer("pointerup",{clientX:180,clientY:120});
    expect(command).toHaveBeenLastCalledWith("shape.create",{kind:"path",fill:"#ff3ea5",path:{subpaths:[{closed:false,knots:[{anchor:[60,60],in:[40,60],out:[80,60],smooth:true},{anchor:[180,60],in:[160,50],out:[200,70],smooth:true},{anchor:[180,120],in:[180,110],out:[180,130],smooth:true}]}]}});
    expect(usePhotoWorkspace.getState().busy).toBe(false);
  });
  it("makes selections from, fills, strokes, saves and deletes paths",async()=>{
    await setState({paths:{saved:["Path 1"],work:true}});await click("Paths");
    await click("Load path as a selection");expect(command).toHaveBeenLastCalledWith("path.toSelection",{name:"work"});
    await click("Stroke path with brush");expect(command).toHaveBeenLastCalledWith("path.stroke",{name:"work"});
    await click("Create new path");expect(command).toHaveBeenLastCalledWith("path.set",{name:"Path 2",path:{subpaths:[]}});
    await click("Paths panel options");await act(async()=>row("Save Path…").click());expect(command).toHaveBeenLastCalledWith("path.rename",{name:"work",to:"Path 2"});
    await click("Path 1");await click("Delete current path");expect(command).toHaveBeenLastCalledWith("path.delete",{name:"Path 1"});
  });
  it("names a new layer and sets its options in Photoshop's New Layer dialog first, recorded as one step",async()=>{
    const dialog=(label="New Layer")=>container.querySelector<HTMLFormElement>(`[role="dialog"][aria-label="${label}"]`);
    const field=(label:string,form="New Layer")=>dialog(form)!.querySelector<HTMLInputElement&HTMLSelectElement>(`[aria-label="${label}"]`)!;
    const type=(label:string,value:string)=>act(async()=>{const input=field(label);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,value);input.dispatchEvent(new Event("input",{bubbles:true}));});
    const choose=(label:string,value:string,form?:string)=>act(async()=>{const select=field(label,form);select.value=value;select.dispatchEvent(new Event("change",{bubbles:true}));});
    await menu("Layer","New","Layer…");expect(command).not.toHaveBeenCalled();
    expect(field("Name").value).toBe("Layer 1");expect(field("Mode").value).toBe("Normal");expect([...field("Mode").querySelectorAll("hr")].map(hr=>hr.nextElementSibling!.textContent)).toEqual(["Darken","Lighten","Overlay","Difference","Hue"]);expect(field("Opacity").value).toBe("100");expect(field("Fill with neutral color").disabled).toBe(true);expect(field("Color").value).toBe("none");
    await type("Name","Sky");await choose("Color","red");await choose("Mode","Multiply");await type("Opacity","50");await act(async()=>field("Use previous layer to create clipping mask").click());
    await click("OK");expect(dialog()).toBeNull();
    expect(command.mock.calls).toEqual([["layer.new.layer",{name:"Sky"}],["layer.setProps",{clipped:true,blend:"Multiply",opacity:.5}],["layer.setColor",{color:"red"}],["history.fold",{fromId:opening(),label:"New Layer"}]]);
    command.mockClear();await key("n",{metaKey:true,shiftKey:true});expect(field("Name").value).toBe("Layer 1");await click("OK");
    expect(command.mock.calls).toEqual([["layer.new.layer",{name:"Layer 1"}]]);
    // Overlay's neutral colour is 50% gray, and Photoshop fills the whole layer with it whatever is selected.
    command.mockClear();await setState({hasSelection:true,selectionBounds:[10,10,40,40]});await menu("Layer","New","Layer…");await choose("Mode","Overlay");await act(async()=>field("Fill with neutral color").click());await click("OK");
    expect(command.mock.calls).toEqual([["layer.newFillLayer.solidColor",{color:"#808080"}],["layer.rasterize.fillContent",{}],["layer.setProps",{name:"Layer 1",blend:"Overlay"}],["history.fold",{fromId:opening(),label:"New Layer"}]]);
    command.mockClear();await click("Create a new layer");expect(dialog()).toBeNull();
    await click("Create a new layer",{altKey:true});expect(field("Name").value).toBe("Layer 1");await click("Cancel");expect(command.mock.calls).toEqual([["layer.new.layer",{}]]);
    command.mockClear();await menu("Layer","New","Group…");
    expect(field("Name","New Group").value).toBe("Group 1");expect(field("Mode","New Group").value).toBe("Pass Through");expect([...field("Mode","New Group").querySelectorAll("hr")].map(hr=>hr.nextElementSibling!.textContent)).toEqual(["Darken","Lighten","Overlay","Difference","Hue"]);expect(dialog("New Group")!.querySelector('input[type="checkbox"]')).toBeNull();
    await choose("Mode","Normal","New Group");await click("OK");
    expect(command.mock.calls).toEqual([["layer.new.group",{name:"Group 1"}],["layer.setProps",{blend:"Normal"}],["history.fold",{fromId:opening(),label:"New Group"}]]);
    command.mockClear();await menu("Layer","New Adjustment Layer","Curves…");expect(field("Name").value).toBe("Curves 1");expect(dialog()!.querySelector('[aria-label="Fill with neutral color"]')).toBeNull();
    await type("Name","Tone");await click("OK");
    expect(command.mock.calls).toEqual([["layer.newAdjustmentLayer.curves",{}],["layer.setProps",{name:"Tone"}],["history.fold",{fromId:opening(),label:"New Curves Layer"}]]);
    expect(button("Properties").getAttribute("aria-selected")).toBe("true");
    command.mockClear();await menu("Layer","New Fill Layer","Solid Color…");expect(field("Name").value).toBe("Color Fill 1");await type("Name","Tint");await click("OK");
    expect(command).not.toHaveBeenCalled();await click("OK");
    expect(command.mock.calls).toEqual([["layer.newFillLayer.solidColor",{color:expect.any(String)}],["layer.setProps",{name:"Tint"}],["history.fold",{fromId:opening(),label:"New Color Fill Layer"}]]);
  });
  it("duplicates through Photoshop's Duplicate Layer dialog and names the copy as Photoshop does",async()=>{
    const dialog=(label="Duplicate Layer")=>container.querySelector<HTMLFormElement>(`[role="dialog"][aria-label="${label}"]`);
    const field=(label:string,form?:string)=>dialog(form)!.querySelector<HTMLInputElement&HTMLSelectElement>(`[aria-label="${label}"]`)!;
    const type=(label:string,value:string)=>act(async()=>{const input=field(label);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,value);input.dispatchEvent(new Event("input",{bubbles:true}));});
    const layer=usePhotoWorkspace.getState().state!.layers[0]!;
    await menu("Layer","Duplicate Layer…");expect(command).not.toHaveBeenCalled();
    expect(dialog()!.textContent).toContain("Duplicate:Portrait layer");expect(field("As").value).toBe("Portrait layer copy");
    expect(field("Document").value).toBe("Portrait");expect(field("Artboard").value).toBe("Canvas");expect(field("Artboard").disabled).toBe(true);expect(field("Name").disabled).toBe(true);
    await click("OK");expect(dialog()).toBeNull();expect(command.mock.calls).toEqual([["layer.duplicate",{}]]);
    command.mockClear();await menu("Layer","Duplicate Layer…");await type("As","Sky");await click("OK");
    expect(command.mock.calls).toEqual([["layer.duplicate",{}],["layer.setProps",{name:"Sky"}],["history.fold",{fromId:opening(),label:"Duplicate Layer"}]]);
    command.mockClear();await setState({layers:[{...layer,id:2,name:"Portrait layer copy"},layer]});
    await menu("Layer","Duplicate Layer…");expect(field("As").value).toBe("Portrait layer copy 2");await click("Cancel");
    await setState({activeLayer:2});await menu("Layer","Duplicate Layer…");expect(field("As").value).toBe("Portrait layer copy 2");await click("OK");
    expect(command.mock.calls).toEqual([["layer.duplicate",{}],["layer.setProps",{name:"Portrait layer copy 2"}],["history.fold",{fromId:opening(),label:"Duplicate Layer"}]]);
    command.mockClear();await setState({selectedLayers:[1,2]});await menu("Layer","Duplicate Layers…");
    expect(dialog("Duplicate Layers")!.textContent).toContain("Duplicate:As:");expect(field("As","Duplicate Layers").value).toBe("");expect(field("As","Duplicate Layers").disabled).toBe(true);
    await click("OK");expect(command.mock.calls).toEqual([["layer.duplicate",{}]]);
    command.mockClear();await setState({selectedLayers:[3],activeLayer:3,layers:[{...layer,id:3,name:"Group 1",kind:"Group",children:[layer]}]});
    await menu("Layer","Duplicate Group…");expect(field("As","Duplicate Group").value).toBe("Group 1 copy");await click("Cancel");expect(command).not.toHaveBeenCalled();
  });
  it("opens Photoshop's panel menus and right-click menus",async()=>{
    const items=()=>[...container.querySelectorAll("[role=menu] > *")].map(element=>element.getAttribute("role")==="separator"?"-":element.textContent);
    const rightClick=async(target:Element,init:MouseEventInit={})=>{await act(async()=>target.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,button:2,clientX:100,clientY:50,...init})));};
    await click("Layers panel options");
    expect(items()).toEqual(["New Layer…","Duplicate Layer…","Delete Layer","Delete Hidden Layers","-","New Group…","New Group from Layers…","Collapse All Groups","-","Rename Layer…","Hide Layers","Lock Layers","-","Convert to Smart Object","Edit Contents","-","Blending Options…","-","Create Clipping Mask","-","Link Layers","Select Linked Layers","-","Merge Down","Merge Visible","Flatten Image","-","Collapse Panel Group"]);
    expect(row("New Layer…").dataset.shortcut).toBeTruthy();
    await act(async()=>row("New Layer…").click());await click("OK");expect(command).toHaveBeenLastCalledWith("layer.new.layer",{name:"Layer 1"});
    await rightClick(button("Portrait layer").closest(".xd-photo-layer")!);
    expect(items()).toEqual(["Blending Options…","-","Duplicate Layer…","Delete Layer","Group from Layers…","Collapse All Groups","-","Convert to Smart Object","-","Add Layer Mask","Create Clipping Mask","-","Link Layers","Select Linked Layers","-","Copy Layer Style","Paste Layer Style","Clear Layer Style","-","Merge Down","Merge Visible","Flatten Image","-","No Color","Red","Orange","Yellow","Green","Blue","Violet","Gray"]);
    expect(row("Merge Down").dataset.shortcut).toBeUndefined();
    await act(async()=>row("Add Layer Mask").click());expect(command).toHaveBeenLastCalledWith("layer.layerMask.revealAll",{});
    await key("m");await rightClick(canvas());
    expect(items()).toEqual(["Select All","Reselect","-","Color Range…","Load Selection…","Select Subject","-","Fill…","Stroke…","-","Last Filter"]);
    await act(async()=>row("Reselect").click());expect(command).toHaveBeenLastCalledWith("select.reselect",{});
    await setState({hasSelection:true,selectionBounds:[0,0,10,10]});await rightClick(canvas());
    expect(items().slice(0,4)).toEqual(["Deselect","Select Inverse","Feather…","Select and Mask…"]);
    await act(async()=>row("Make Work Path").click());expect(command).toHaveBeenLastCalledWith("select.toWorkPath",{tolerance:2});
    command.mockImplementation(async(id:string)=>id==="layer.pickAt"?{layers:[{layer:2,name:"Top"},{layer:1,name:"Portrait layer"}]}:undefined);
    await key("v");await rightClick(canvas(),{clientX:120,clientY:60});
    expect(command).toHaveBeenCalledWith("layer.pickAt",{x:120,y:60,list:true});expect(items()).toEqual(["Top","Portrait layer"]);
    await act(async()=>row("Top").click());expect(command).toHaveBeenLastCalledWith("layer.select",{layer:2,target:"pixels",mode:"replace"});
    command.mockImplementation(async()=>undefined);
    await setState({paths:{saved:[],work:true}});await key("p");await rightClick(canvas());
    expect(items()).toEqual(["Delete Path","-","Make Selection…","Fill Path…","Stroke Path…"]);
    await act(async()=>row("Make Selection…").click());expect(command).toHaveBeenLastCalledWith("path.toSelection",{name:"work"});
    const picker=()=>container.querySelector('[role=dialog][aria-label="Brush preset picker"]');
    await key("b");await rightClick(canvas());expect(picker()).toBeTruthy();expect(items()).toEqual([]);
    await act(async()=>document.activeElement!.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})));expect(picker()).toBeNull();
    await rightClick(canvas());expect(picker()).toBeTruthy();await key("e");expect(picker()).toBeNull();
    await setState({channels:{composite:"RGB",compositeVisible:true,colors:[],alpha:[{index:0,name:"Ink",spot:{color:[1,0,0],solidity:.5},visible:true}],target:{kind:"alpha",index:0}}});
    await click("Channels");await click("Channels panel options");
    expect(items()).toEqual(["New Channel…","Duplicate Channel…","Delete Channel","-","New Spot Channel…","Merge Spot Channel","-","Channel Options…","-","Split Channels","Merge Channels…","-","Panel Options…","-","Collapse Panel Group"]);
    await act(async()=>row("Merge Spot Channel").click());expect(command).toHaveBeenLastCalledWith("channel.mergeSpot",{channel:0});
    await click("History");await click("History panel options");expect(items()).toEqual(["Step Forward","Step Backward","-","New Snapshot…","Delete","Clear History","-","New Document","-","History Options…","-","Close"]);
    expect(["New Snapshot…","Delete","Clear History","New Document","History Options…"].map(label=>row(label).disabled)).toEqual([false,false,true,false,true]);
    await act(async()=>row("Delete").click());expect(command).toHaveBeenLastCalledWith("history.select",{index:0,discardRedo:true});
    await click("History panel options");await act(async()=>row("New Snapshot…").click());
    expect(container.querySelector<HTMLInputElement>('[role="dialog"][aria-label="New Snapshot"] input[aria-label="Name"]')!.value).toBe("Snapshot 1");
    await act(async()=>container.querySelector('[role="dialog"][aria-label="New Snapshot"]')!.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})));
    await click("History panel options");
    await act(async()=>row("Close").click());expect(container.querySelector('[aria-label="History panel"]')).toBeNull();
  });
  it("edits layer opacity and fill through Photoshop's popup sliders, once per change",async()=>{
    const field=(label:string)=>container.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
    const type=async(label:string,value:string)=>{await act(async()=>{const input=field(label);input.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,value);input.dispatchEvent(new Event("input",{bubbles:true}));});await act(async()=>field(label).blur());};
    await type("Layer opacity","40");expect(command).toHaveBeenLastCalledWith("layer.setProps",{opacity:.4});
    await type("Layer fill","25");expect(command).toHaveBeenLastCalledWith("layer.setProps",{fill:.25});
    command.mockClear();await type("Layer fill","100");expect(command).not.toHaveBeenCalled();
    await click("Show fill slider");expect(field("Layer fill slider")).toBeTruthy();
  });
  it("shows the pointer position and color in the Info panel",async()=>{
    await click("Info");expect(container.querySelector('[role=group][aria-label="Info"]')).toBeTruthy();
    await pointer("pointermove",{clientX:10,clientY:20});
    await vi.waitFor(()=>expect(sample).toHaveBeenCalledWith(expect.objectContaining({x:10,y:20})));
  });
  it("reads a CMYK image's inks in the Info panel from the host's CMYK sample",async()=>{
    native.invoke.mockImplementation(async(id:string)=>id==="xdesign_photo_sample"?[12,34,56,78]:null);
    await setState({mode:"Cmyk"});await click("Info");await pointer("pointermove",{clientX:10,clientY:20});
    await vi.waitFor(()=>expect(native.invoke).toHaveBeenCalledWith("xdesign_photo_sample",expect.objectContaining({layer:null,below:false,x:10,y:20,space:"cmyk"})));
    await vi.waitFor(()=>expect(container.querySelector('[aria-label="Info C"] output')!.textContent).toBe("12%"));
    expect(container.querySelector('[aria-label="Info R"]')).toBeNull();
  });
  it("keeps an adjustable crop box until it is applied or cancelled",async()=>{
    await key("c");await pointer("pointerdown",{clientX:100,clientY:50});await pointer("pointermove",{clientX:300,clientY:250});await pointer("pointerup",{clientX:300,clientY:250});
    expect(command).not.toHaveBeenCalled();expect(container.textContent).toContain("200 × 200 px");
    const guides=()=>[...container.querySelectorAll('.xd-photo-crop-guide line')].map(line=>[line.getAttribute("x1"),line.getAttribute("y1"),line.getAttribute("x2"),line.getAttribute("y2")].map(Number).map(Math.round).join(" "));
    expect(guides()).toEqual(["167 50 167 250","233 50 233 250","100 117 300 117","100 183 300 183"]);
    const overlay=async(label:string)=>{await click("Crop overlay");await act(async()=>row(label).click());};
    const chosen=async()=>{await click("Crop overlay");const on=[...container.querySelectorAll("[role=menu] > [aria-checked=true]")].map(item=>item.textContent);await click("Crop overlay");return on;};
    expect(await chosen()).toEqual(["Rule of Thirds","Always Show Overlay"]);
    await click("Crop overlay");expect([...container.querySelectorAll("[role=menu] > *")].map(item=>item.textContent||"-")).toEqual(["Rule of Thirds","Grid","Diagonal","Triangle","Golden Ratio","Golden Spiral","-","Auto Show Overlay","Always Show Overlay","Never Show Overlay","-","Cycle Overlay","Cycle Orientation"]);
    expect(row("Cycle Orientation").disabled).toBe(true);expect(row("Golden Spiral").querySelector("svg")).not.toBeNull();await click("Crop overlay");
    await overlay("Diagonal");expect(guides()).toEqual(["100 50 300 250","300 50 100 250"]);
    await overlay("Never Show Overlay");expect(container.querySelector(".xd-photo-crop-guide")).toBeNull();await overlay("Always Show Overlay");await overlay("Rule of Thirds");
    await overlay("Triangle");expect(guides()).toEqual(["100 50 300 250","300 50 200 150","100 250 200 150"]);
    await key("O",{shiftKey:true});expect(guides()).toEqual(["300 50 100 250","100 50 200 150","300 250 200 150"]);
    await overlay("Golden Spiral");expect(guides()).toHaveLength(10);expect(guides()[0]).toBe("176 50 176 250");
    expect(container.querySelector(".xd-photo-crop-guide path")!.getAttribute("d")!.match(/ A/g)).toHaveLength(10);
    await overlay("Cycle Orientation");expect(guides()[0]).toBe("224 250 224 50");
    await key("o");expect(await chosen()).toEqual(["Rule of Thirds","Always Show Overlay"]);expect(container.querySelector('svg[aria-label="Crop box"]')).not.toBeNull();
    await overlay("Cycle Overlay");expect(await chosen()).toEqual(["Grid","Always Show Overlay"]);await overlay("Rule of Thirds");
    const straighten=button("Straighten crop");expect(straighten.textContent).toBe("Straighten");expect(straighten.querySelector("svg")).not.toBeNull();
    expect(straighten.compareDocumentPosition(button("Crop overlay"))&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();expect(button("Crop overlay").compareDocumentPosition(button("Crop options"))&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();expect(button("Crop options").compareDocumentPosition(container.querySelector('[aria-label="Tool Delete Cropped Pixels"]')!)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const box=container.querySelector<SVGSVGElement>('svg[aria-label="Crop box"]')!;box.getBoundingClientRect=()=>({left:0,top:0,width:800,height:600}) as DOMRect;box.setPointerCapture=vi.fn();box.hasPointerCapture=()=>false;
    const handle=async(label:string,from:[number,number],to:[number,number])=>{await act(async()=>container.querySelector(`[aria-label="${label}"]`)!.dispatchEvent(new MouseEvent("pointerdown",{bubbles:true,button:0,clientX:from[0],clientY:from[1]})));await act(async()=>box.dispatchEvent(new MouseEvent("pointermove",{bubbles:true,clientX:to[0],clientY:to[1]})));await act(async()=>box.dispatchEvent(new MouseEvent("pointerup",{bubbles:true,clientX:to[0],clientY:to[1]})));};
    await handle("Crop handle right",[300,150],[350,150]);await handle("Move crop box",[200,150],[190,140]);
    expect(container.textContent).toContain("250 × 200 px");
    await overlay("Auto Show Overlay");expect(container.querySelector(".xd-photo-crop-guide")).toBeNull();
    await act(async()=>container.querySelector('[aria-label="Move crop box"]')!.dispatchEvent(new MouseEvent("pointerdown",{bubbles:true,button:0,clientX:200,clientY:150})));expect(container.querySelector(".xd-photo-crop-guide")).not.toBeNull();
    await act(async()=>box.dispatchEvent(new MouseEvent("pointerup",{bubbles:true,clientX:200,clientY:150})));expect(container.querySelector(".xd-photo-crop-guide")).toBeNull();await overlay("Always Show Overlay");
    const showCropped=async()=>{await click("Crop options");await act(async()=>[...container.querySelectorAll<HTMLButtonElement>("[role=menu] > button")].find(element=>element.textContent?.startsWith("Show Cropped Area"))!.click());};
    const shade=()=>container.querySelector<SVGPathElement>(".xd-photo-crop-shade")!;
    expect(shade().hasAttribute("data-hidden")).toBe(false);await showCropped();expect(shade().hasAttribute("data-hidden")).toBe(true);await showCropped();expect(shade().hasAttribute("data-hidden")).toBe(false);
    await key("h");expect(shade().hasAttribute("data-hidden")).toBe(true);expect(container.querySelector('[aria-label="Hand"][aria-pressed="true"]')).toBeNull();await key("h");
    const gear=container.querySelector('[aria-label="Crop options"]')!;expect(document.activeElement).toBe(gear);
    await key("h",{},gear);expect(shade().hasAttribute("data-hidden")).toBe(true);await key("h",{},gear);expect(shade().hasAttribute("data-hidden")).toBe(false);
    await key("/");expect(container.querySelector(".xd-photo-crop-shade")).toBeNull();await key("/");expect(shade()).toBeTruthy();
    await key("x");expect(container.textContent).toContain("200 × 250 px");await key("x");expect(container.textContent).toContain("250 × 200 px");
    await key("Enter");expect(command).toHaveBeenLastCalledWith("image.crop",{x:110,y:60,width:250,height:200,deleteCroppedPixels:false});
    expect(container.querySelector('svg[aria-label="Crop box"]')).toBeNull();
    await pointer("pointerdown",{clientX:100,clientY:50});await pointer("pointermove",{clientX:300,clientY:250});await pointer("pointerup",{clientX:300,clientY:250});
    await key("Escape",{},container.querySelector('[aria-label="Crop options"]')!);expect(container.querySelector('svg[aria-label="Crop box"]')).not.toBeNull();expect(container.textContent).toContain("800 × 600 px");expect(command).toHaveBeenCalledTimes(1);expect(usePhotoWorkspace.getState().shapeId).not.toBeNull();
    const trigger=container.querySelector<HTMLButtonElement>('[aria-label="Crop options"]')!;trigger.focus();vi.spyOn(document,"hasFocus").mockReturnValue(true);
    await key("v",{},trigger);expect(container.querySelector('[aria-label="Crop options"]')).toBeNull();expect(document.activeElement).toBe(editor());
  });
  it("puts the crop box on the canvas edges as soon as the Crop tool is picked, like Photoshop",async()=>{
    const box=()=>container.querySelector('svg[aria-label="Crop box"]'),mover=()=>container.querySelector('[aria-label="Move crop box"]');
    const drag=async(from:[number,number],to:[number,number])=>{await pointer("pointerdown",{clientX:from[0],clientY:from[1]});await pointer("pointermove",{clientX:to[0],clientY:to[1]});await pointer("pointerup",{clientX:to[0],clientY:to[1]});};
    await key("c");expect(box()).not.toBeNull();expect(container.textContent).toContain("800 × 600 px");expect(mover()).toBeNull();
    await key("Enter");expect(command).not.toHaveBeenCalled();expect(box()).not.toBeNull();
    await drag([100,50],[300,250]);expect(container.textContent).toContain("200 × 200 px");expect(mover()).not.toBeNull();
    await key("Escape");expect(container.textContent).toContain("800 × 600 px");expect(command).not.toHaveBeenCalled();
    await drag([100,50],[300,250]);await key("Enter");expect(command).toHaveBeenLastCalledWith("image.crop",{x:100,y:50,width:200,height:200,deleteCroppedPixels:false});expect(box()).toBeNull();
    await drag([400,300],[400,300]);expect(box()).not.toBeNull();expect(container.textContent).toContain("800 × 600 px");
    await key("b");expect(box()).toBeNull();await key("c");expect(box()).not.toBeNull();
    await click("Straighten crop");await drag([100,100],[400,130]);expect(container.textContent).toContain("709 × 532 px");
  });
  it("takes any Crop Shield Opacity from 0 to 100 in a field instead of four menu steps",async()=>{
    const field=()=>container.querySelector<HTMLInputElement>('[aria-label="Crop shield opacity"]')!,shade=()=>container.querySelector<SVGPathElement>(".xd-photo-crop-shade")!;
    const type=async(value:string)=>{await act(async()=>{const input=field();input.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,value);input.dispatchEvent(new Event("input",{bubbles:true}));});await act(async()=>field().blur());};
    await key("c");expect(field().value).toBe("75");expect(shade().style.fill).toBe("rgba(0,0,0,0.75)");
    await click("Crop options");expect([...container.querySelectorAll("[role=menu] > button")].map(element=>element.textContent).join("|")).not.toContain("Shield Opacity");await key("Escape",{},button("Crop options"));
    await type("33");expect(field().value).toBe("33");expect(shade().style.fill).toBe("rgba(0,0,0,0.33)");
    await type("0");expect(shade().style.fill).toBe("rgba(0,0,0,0)");await type("150");expect(field().value).toBe("100");
    await key("/");expect(field().disabled).toBe(true);await key("/");expect(field().disabled).toBe(false);
    expect(button("Crop options").compareDocumentPosition(field())&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();expect(command).not.toHaveBeenCalled();
  });
  it("transforms the selection with a box, navigates the view and opens Content-Aware Scale",async()=>{
    await setState({hasSelection:true,selectionBounds:[10,10,40,40]});
    await click("Select");await click("Transform Selection");
    const box=container.querySelector<SVGSVGElement>('svg[aria-label="Selection box"]')!;box.getBoundingClientRect=()=>({left:0,top:0,width:800,height:600}) as DOMRect;box.setPointerCapture=vi.fn();box.hasPointerCapture=()=>false;
    await act(async()=>container.querySelector('[aria-label="Selection handle bottom right"]')!.dispatchEvent(new MouseEvent("pointerdown",{bubbles:true,button:0,clientX:50,clientY:50})));
    await act(async()=>box.dispatchEvent(new MouseEvent("pointermove",{bubbles:true,clientX:90,clientY:70})));await act(async()=>box.dispatchEvent(new MouseEvent("pointerup",{bubbles:true,clientX:90,clientY:70})));
    await key("Enter");expect(command).toHaveBeenLastCalledWith("select.transformSelection",{rect:[10,10,50,50],quad:[[10,10],[90,10],[90,70],[10,70]]});
    expect(container.querySelector('svg[aria-label="Selection box"]')).toBeNull();
    await key("1",{metaKey:true});await click("Navigator");
    Object.defineProperties(stage(),{clientWidth:{value:200},clientHeight:{value:100},scrollLeft:{value:0,writable:true},scrollTop:{value:0,writable:true}});
    const navigator=container.querySelector<HTMLDivElement>('[aria-label="Navigator"]')!;navigator.getBoundingClientRect=()=>({left:0,top:0,width:200,height:150}) as DOMRect;navigator.setPointerCapture=vi.fn();
    await act(async()=>navigator.dispatchEvent(new MouseEvent("pointerdown",{bubbles:true,button:0,clientX:100,clientY:75})));
    expect([stage().scrollLeft,stage().scrollTop]).toEqual([300,250]);
    await act(async()=>{const slider=container.querySelector<HTMLInputElement>('[aria-label="Navigator zoom"]')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(slider,String(Math.log(2)));slider.dispatchEvent(new Event("input",{bubbles:true}));});
    expect(zoomLabel()).toBe("200%");
    await click("Navigator zoom in");expect(zoomLabel()).toBe("250%");await click("Navigator zoom out");expect(zoomLabel()).toBe("200%");
    await act(async()=>{const field=container.querySelector<HTMLInputElement>('[aria-label="Navigator zoom percent"]')!;expect(field.value).toBe("200");field.focus();field.value="50";field.blur();});expect(zoomLabel()).toBe("50%");
    await click("Edit");await click("Content-Aware Scale…");await click("OK");
    expect(command).toHaveBeenLastCalledWith("edit.contentAwareScale",{scaleX:100,scaleY:100,amount:100,protectSkinTones:false});
  });
  it("rotates the crop box and applies a rotated crop",async()=>{
    await key("c");await pointer("pointerdown",{clientX:100,clientY:50});await pointer("pointermove",{clientX:300,clientY:250});await pointer("pointerup",{clientX:300,clientY:250});
    const box=container.querySelector<SVGSVGElement>('svg[aria-label="Crop box"]')!;box.getBoundingClientRect=()=>({left:0,top:0,width:800,height:600}) as DOMRect;box.setPointerCapture=vi.fn();box.hasPointerCapture=()=>false;
    await act(async()=>container.querySelector('[aria-label="Rotate crop box"]')!.dispatchEvent(new MouseEvent("pointerdown",{bubbles:true,button:0,clientX:200,clientY:26})));
    await act(async()=>box.dispatchEvent(new MouseEvent("pointermove",{bubbles:true,clientX:300,clientY:150})));
    await act(async()=>box.dispatchEvent(new MouseEvent("pointermove",{bubbles:true,clientX:300,clientY:160,shiftKey:true})));
    await act(async()=>box.dispatchEvent(new MouseEvent("pointerup",{bubbles:true,clientX:300,clientY:160})));
    expect(container.textContent).toContain("90.0°");
    await click("Apply crop");expect(command).toHaveBeenLastCalledWith("image.cropRotated",{x:100,y:50,width:200,height:200,angle:90,deleteCroppedPixels:false});
  });
  it("offers Photoshop's crop context menu: ratios refit the box, Rotate Crop Box swaps it and Enter applies",async()=>{
    const items=()=>[...container.querySelectorAll("[role=menu] > *")].map(element=>element.getAttribute("role")==="separator"?"-":element.textContent);
    const rightClick=async(target:Element)=>{await act(async()=>target.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,button:2,clientX:100,clientY:50})));};
    await key("c");await rightClick(canvas());
    expect(items()).toEqual(["Clear Ratio","Reset Crop","Rotate Crop Box","-","Use Front Image Aspect Ratio","Use Crop Box Aspect Ratio","-","Use Front Image Size & Resolution","Use Crop Box Size & Resolution","-",
      "Original Ratio","1 : 1 (Square)","4 : 5 (8 : 10)","5 : 7","2 : 3 (4 : 6)","16 : 9","-","Front Image","4 x 5 in 300 ppi","8.5 x 11 in 300 ppi","1024 x 768 px 92 ppi","1280 x 800 px 113 ppi","1366 x 768 px 135 ppi"]);
    expect([row("Clear Ratio").disabled,row("Rotate Crop Box").disabled,row("Use Crop Box Size & Resolution").disabled,row("Front Image").disabled]).toEqual([true,false,false,false]);
    await act(async()=>row("1 : 1 (Square)").click());expect(container.textContent).toContain("600 × 600 px");
    await rightClick(container.querySelector('svg[aria-label="Crop box"]')!);expect(row("1 : 1 (Square)").getAttribute("aria-checked")).toBe("true");
    await act(async()=>row("4 : 5 (8 : 10)").click());expect(container.textContent).toContain("480 × 600 px");
    await rightClick(canvas());await act(async()=>row("Rotate Crop Box").click());
    expect(container.textContent).toContain("600 × 480 px");expect([container.querySelector<HTMLInputElement>('[aria-label="Crop ratio width"]')!.value,container.querySelector<HTMLInputElement>('[aria-label="Crop ratio height"]')!.value]).toEqual(["5","4"]);
    await rightClick(canvas());expect(row("4 : 5 (8 : 10)").getAttribute("aria-checked")).toBe("false");
    await act(async()=>row("Use Crop Box Aspect Ratio").click());expect([container.querySelector<HTMLInputElement>('[aria-label="Crop ratio width"]')!.value,container.querySelector<HTMLInputElement>('[aria-label="Crop ratio height"]')!.value]).toEqual(["600","480"]);
    await rightClick(canvas());await act(async()=>row("Clear Ratio").click());expect(container.querySelector<HTMLInputElement>('[aria-label="Crop ratio width"]')!.value).toBe("");expect(container.textContent).toContain("600 × 480 px");
    await key("Enter");expect(command).toHaveBeenLastCalledWith("image.crop",{x:100,y:60,width:600,height:480,deleteCroppedPixels:false});
    await rightClick(canvas());await act(async()=>row("Reset Crop").click());expect(container.textContent).toContain("800 × 600 px");
    expect(command).toHaveBeenCalledTimes(1);
  });
  it("lists saved crop presets at the end of the crop context menu and applies them",async()=>{
    act(()=>saveCropPreset("Square-ish",{style:"fixedRatio",ratioWidth:1,ratioHeight:1}));
    const items=()=>[...container.querySelectorAll("[role=menu] > *")].map(element=>element.getAttribute("role")==="separator"?"-":element.textContent);
    const rightClick=async()=>{await act(async()=>canvas().dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,button:2,clientX:100,clientY:50})));};
    await key("c");await rightClick();
    expect(items().slice(-3)).toEqual(["1366 x 768 px 135 ppi","-","Square-ish"]);
    await act(async()=>row("Square-ish").click());expect(container.textContent).toContain("600 × 600 px");
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Crop ratio"]')!.selectedOptions[0]!.textContent).toBe("Square-ish");
    await rightClick();expect([row("Square-ish").getAttribute("aria-checked"),row("1 : 1 (Square)").getAttribute("aria-checked")]).toEqual(["true","false"]);
  });
  it("crops to Photoshop's W x H x Resolution sizes: Enter crops, resamples and records one Crop step",async()=>{
    const rightClick=async()=>{await act(async()=>canvas().dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,button:2,clientX:100,clientY:50})));};
    const fields=()=>["Crop width","Crop height","Crop resolution"].map(label=>container.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!.value);
    await key("c");await rightClick();await act(async()=>row("1024 x 768 px 92 ppi").click());
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Crop ratio"]')!.value).toBe("1024 x 768 px 92 ppi");expect(fields()).toEqual(["1024 px","768 px","92"]);
    expect(container.textContent).toContain("800 × 600 px");await rightClick();expect(row("Clear W x H x Resolution").disabled).toBe(false);expect(row("1024 x 768 px 92 ppi").getAttribute("aria-checked")).toBe("true");await act(async()=>row("Reset Crop").click());
    await key("Enter");await act(async()=>{});
    expect(command.mock.calls).toEqual([["image.crop",{x:0,y:0,width:800,height:600,deleteCroppedPixels:false}],["image.imageSize",{width:1024,height:768,resolution:92,resample:"preserveDetails"}],["history.fold",{fromId:opening(),label:"Crop"}]]);
    command.mockClear();await rightClick();await act(async()=>row("4 x 5 in 300 ppi").click());expect(container.textContent).toContain("480 × 600 px");expect(fields()).toEqual(["4 in","5 in","300"]);
    await key("Enter");await act(async()=>{});
    expect(command.mock.calls).toEqual([["image.crop",{x:160,y:0,width:480,height:600,deleteCroppedPixels:false}],["image.imageSize",{width:1200,height:1500,resolution:300,resample:"preserveDetails"}],["history.fold",{fromId:opening(),label:"Crop"}]]);
    command.mockClear();await rightClick();await act(async()=>row("Use Front Image Size & Resolution").click());
    expect(fields()).toEqual(["800 px","600 px","72"]);expect(container.querySelector<HTMLSelectElement>('[aria-label="Crop ratio"]')!.selectedOptions[0]!.textContent).toBe("W x H x Resolution");
    await key("Enter");expect(command).not.toHaveBeenCalled();
    await rightClick();await act(async()=>row("Clear W x H x Resolution").click());expect(fields()).toEqual(["","",""]);
  });
  it("holds the chosen ratio or size while a crop handle is dragged or a new box is drawn",async()=>{
    await key("c");
    const choose=async(value:string)=>{await act(async()=>{const select=container.querySelector<HTMLSelectElement>('[aria-label="Crop ratio"]')!;select.value=value;select.dispatchEvent(new Event("change",{bubbles:true}));});};
    const svg=()=>{const box=container.querySelector<SVGSVGElement>('svg[aria-label="Crop box"]')!;box.getBoundingClientRect=()=>({left:0,top:0,width:800,height:600}) as DOMRect;box.setPointerCapture=vi.fn();box.hasPointerCapture=()=>false;return box;};
    const handle=async(from:[number,number],to:[number,number])=>{const box=svg();await act(async()=>container.querySelector('[aria-label="Crop handle bottom right"]')!.dispatchEvent(new MouseEvent("pointerdown",{bubbles:true,button:0,clientX:from[0],clientY:from[1]})));
      await act(async()=>box.dispatchEvent(new MouseEvent("pointermove",{bubbles:true,clientX:to[0],clientY:to[1]})));await act(async()=>box.dispatchEvent(new MouseEvent("pointerup",{bubbles:true,clientX:to[0],clientY:to[1]})));};
    await choose("16 : 9");expect(container.textContent).toContain("800 × 450 px");await handle([800,525],[640,400]);expect(container.textContent).toContain("640 × 360 px");
    await choose("1280 x 800 px 113 ppi");expect(container.textContent).toContain("800 × 500 px");await handle([800,550],[640,420]);expect(container.textContent).toContain("640 × 400 px");
    await key("Escape");for(const [type,x,y] of [["pointerdown",100,50],["pointermove",300,250],["pointerup",300,250]] as const)await pointer(type,{clientX:x,clientY:y});
    expect(container.textContent).toContain("320 × 200 px");
  });
  it("shows Photoshop's crop taskbar, which adds Cancel and Done once the box is edited",async()=>{
    await key("c");
    const bar=container.querySelector('[aria-label="Contextual Task Bar"]')!,labels=()=>[...bar.querySelectorAll("button,select")].map(element=>element.getAttribute("aria-label")??element.textContent);
    expect(labels()).toEqual(["Crop ratio","Straighten crop","More options"]);
    await act(async()=>{const select=bar.querySelector<HTMLSelectElement>("select")!;select.value="1 : 1 (Square)";select.dispatchEvent(new Event("change",{bubbles:true}));});
    expect(container.textContent).toContain("600 × 600 px");expect(labels()).toEqual(["Crop ratio","Straighten crop","More options","Cancel","Done"]);
    await act(async()=>[...bar.querySelectorAll("button")].find(element=>element.textContent==="Done")!.click());
    expect(command).toHaveBeenLastCalledWith("image.crop",{x:100,y:0,width:600,height:600,deleteCroppedPixels:false});
  });
  it("keeps the crop taskbar centred just under the crop box until it is dragged, as Photoshop does",async()=>{
    const rect=(left:number,top:number,width:number,height:number)=>({left,top,width,height,right:left+width,bottom:top+height,x:left,y:top,toJSON(){}}) as DOMRect;
    let area=rect(100,50,800,500);
    const measure=vi.spyOn(Element.prototype,"getBoundingClientRect").mockImplementation(function(this:Element){
      if(this.classList.contains("xd-ps-canvas"))return rect(0,0,1000,800);
      if(this.classList.contains("xd-photo-crop-area"))return area;
      if(this.classList.contains("xd-ps-taskbar")){const style=(this as HTMLElement).style;return rect((parseFloat(style.left)||500)-150,parseFloat(style.top)||752,300,34);}
      return rect(0,0,0,0);
    });
    try{
      await key("c");
      const bar=()=>container.querySelector<HTMLElement>('[aria-label="Contextual Task Bar"]')!,at=()=>[bar().style.left,bar().style.top];
      const choose=async(value:string)=>{await act(async()=>{const select=bar().querySelector("select")!;select.value=value;select.dispatchEvent(new Event("change",{bubbles:true}));});};
      expect(at()).toEqual(["500px","558px"]);
      area=rect(300,100,400,400);await choose("1 : 1 (Square)");expect(at()).toEqual(["500px","508px"]);
      area=rect(0,100,600,690);await choose("16 : 9");expect(at()).toEqual(["300px","752px"]);
      area=rect(-300,100,600,300);await choose("4 : 5 (8 : 10)");expect(at()).toEqual(["162px","408px"]);
      for(const [type,x,y] of [["pointerdown",200,500],["pointermove",240,470],["pointerup",240,470]] as const)await act(async()=>bar().querySelector(".xd-ps-taskbar-grip")!.dispatchEvent(new MouseEvent(type,{bubbles:true,clientX:x,clientY:y})));
      expect(at()).toEqual(["202px","378px"]);
      area=rect(300,100,400,400);await choose("1 : 1 (Square)");expect(at()).toEqual(["202px","378px"]);
      await click("More options");await act(async()=>row("Reset bar position").click());expect(at()).toEqual(["500px","508px"]);
    }finally{measure.mockRestore();}
  });
  it("drags, resets, pins and hides the contextual task bar from Photoshop's More options menu",async()=>{
    await key("c");
    const bar=()=>container.querySelector<HTMLElement>('[aria-label="Contextual Task Bar"]'),at=()=>[bar()!.style.left,bar()!.style.top],moved=["40px","-30px"];
    const drag=async()=>{for(const [type,x,y] of [["pointerdown",200,500],["pointermove",240,470],["pointerup",240,470]] as const)await act(async()=>bar()!.querySelector(".xd-ps-taskbar-grip")!.dispatchEvent(new MouseEvent(type,{bubbles:true,clientX:x,clientY:y})));};
    const more=async(label:string)=>{await click("More options");expect([...container.querySelectorAll("[role=menu] > button")].map(item=>item.textContent)).toEqual(["Hide bar","Reset bar position","Pin bar position"]);await act(async()=>row(label).click());};
    await drag();expect(at()).toEqual(moved);
    await more("Reset bar position");expect(at()).not.toEqual(moved);
    await drag();await key("v");expect(at()).toEqual(["",""]);
    await drag();await more("Pin bar position");await key("c");expect(at()).toEqual(moved);
    await more("Hide bar");expect(bar()).toBeNull();await key("v");expect(bar()).toBeNull();
    await menu("Window");expect(row("Contextual Task Bar").getAttribute("aria-checked")).toBe("false");await act(async()=>row("Contextual Task Bar").click());expect(bar()).not.toBeNull();
  });
  it("hides the options bar and toolbar from Window › Options and Tools, and Reset Essentials brings them back",async()=>{
    const options=()=>container.querySelector<HTMLElement>(".xd-ps-options")!,tools=()=>container.querySelector('[role=toolbar][aria-label="Image tools"]'),current=()=>container.querySelector('[aria-label^="Current tool:"]')!.getAttribute("aria-label");
    const checked=()=>[row("Options").getAttribute("aria-checked"),row("Tools").getAttribute("aria-checked")];
    await menu("Window");
    const labels=[...container.querySelectorAll("[role=menu] > button")].map(item=>item.textContent),at=labels.indexOf("Options");
    expect(labels.slice(at,at+3)).toEqual(["Options","Tools","Contextual Task Bar"]);expect(checked()).toEqual(["true","true"]);
    await act(async()=>row("Options").click());await menu("Window","Tools");
    expect([options().hidden,tools()]).toEqual([true,null]);
    const before=current();await key("c");expect(current()).not.toBe(before);
    await menu("Window");expect(checked()).toEqual(["false","false"]);await act(async()=>row("Workspace").click());await act(async()=>row("Reset Essentials").click());
    expect([options().hidden,!!tools()]).toEqual([false,true]);
  });
  it("hands Escape and tool keys to the document after a menu bar choice, as Photoshop does",async()=>{
    await key("c");
    await act(async()=>{const select=container.querySelector<HTMLSelectElement>('[aria-label="Contextual Task Bar"] select')!;select.value="1 : 1 (Square)";select.dispatchEvent(new Event("change",{bubbles:true}));});
    expect(container.textContent).toContain("600 × 600 px");
    await menu("Window","Contextual Task Bar");await menu("Window","Contextual Task Bar");
    const trigger=[...container.querySelectorAll("[role=menubar] > button")].find(element=>element.textContent==="Window")!;
    await key("Escape",{},trigger);expect(container.textContent).toContain("800 × 600 px");
    await key("v",{},trigger);expect(container.querySelector('svg[aria-label="Crop box"]')).toBeNull();
    expect(container.querySelector('[aria-label="Actions panel"]')).toBeNull();
    await key("F9",{altKey:true},trigger);expect(container.querySelector('[aria-label="Actions panel"]')).not.toBeNull();
  });
  it("ends the crop options bar with Photoshop's reset, cancel and commit icons",async()=>{
    await key("c");
    const options=container.querySelector(".xd-ps-options")!,icons=()=>["Reset crop","Cancel crop","Apply crop"].map(label=>options.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`));
    expect(icons()[0]!.querySelector("svg")).not.toBeNull();expect(icons().slice(1)).toEqual([null,null]);
    await act(async()=>{const select=container.querySelector<HTMLSelectElement>('[aria-label="Contextual Task Bar"] select')!;select.value="1 : 1 (Square)";select.dispatchEvent(new Event("change",{bubbles:true}));});
    expect(icons().map(button=>[button!.textContent,!!button!.querySelector("svg")])).toEqual([["",true],["",true],["",true]]);
    await act(async()=>icons()[0]!.click());expect(container.textContent).toContain("800 × 600 px");expect(icons().slice(1)).toEqual([null,null]);
    expect(command).not.toHaveBeenCalledWith("image.crop",expect.anything());
  });
  it("snaps the image edge to the crop box while dragging the image, keeping the box still on screen",async()=>{
    useViewAids.setState(state=>({flags:{...state.flags,snap:true}}));
    await key("1",{metaKey:true});await key("c");
    await act(async()=>{const select=container.querySelector<HTMLSelectElement>('[aria-label="Contextual Task Bar"] select')!;select.value="1 : 1 (Square)";select.dispatchEvent(new Event("change",{bubbles:true}));});
    const box=container.querySelector<SVGSVGElement>('svg[aria-label="Crop box"]')!;box.getBoundingClientRect=()=>({left:0,top:0,width:800,height:600}) as DOMRect;box.setPointerCapture=vi.fn();box.hasPointerCapture=()=>false;
    const area=container.querySelector('[aria-label="Move crop box"]')!;
    await act(async()=>area.dispatchEvent(new MouseEvent("pointerdown",{bubbles:true,button:0,clientX:400,clientY:300})));await act(async()=>box.dispatchEvent(new MouseEvent("pointermove",{bubbles:true,clientX:495,clientY:300})));
    expect(area.getAttribute("x")).toBe("0");expect(container.querySelector<HTMLElement>(".xd-photo-image")!.style.transform).toBe("translate(100px, 0px)");
  });
  it("keeps the crop box and the old canvas size until the cropped image is shown",async()=>{
    const box=()=>container.querySelector('svg[aria-label="Crop box"]'),image=()=>container.querySelector<HTMLElement>(".xd-photo-image")!,source=image().querySelector<HTMLImageElement>("img.xd-photo-preview-source")!;
    const contexts=vi.spyOn(HTMLCanvasElement.prototype,"getContext").mockReturnValue(null);
    try {
      Object.defineProperty(source,"decode",{configurable:true,value:async()=>{}});
      await act(async()=>source.dispatchEvent(new Event("load")));
      const before=[image().style.width,image().style.height],doc=useXDesign.getState().photoDocuments[usePhotoWorkspace.getState().documentId!]!;
      command.mockImplementationOnce(async()=>{const version=ulid();useXDesign.getState().applyPhotoDocument({...doc,version,width:200,height:200,previewWidth:200,previewHeight:200,previewPath:`/assets/${version}.png`});});
      await key("c");await pointer("pointerdown",{clientX:100,clientY:50});await pointer("pointermove",{clientX:300,clientY:250});await pointer("pointerup",{clientX:300,clientY:250});await key("Enter");
      expect(command).toHaveBeenLastCalledWith("image.crop",{x:100,y:50,width:200,height:200,deleteCroppedPixels:false});
      expect(source.getAttribute("src")).not.toBe(doc.previewPath);expect([image().style.width,image().style.height]).toEqual(before);expect(box()).not.toBeNull();
      await act(async()=>source.dispatchEvent(new Event("load")));
      expect([image().style.width,image().style.height]).not.toEqual(before);expect(image().style.width).toBe(image().style.height);expect(box()).toBeNull();
    } finally { contexts.mockRestore(); }
  });
  it("drags the image under an edited crop box like Photoshop, past the canvas edge, until Escape puts it back",async()=>{
    await key("c");
    await act(async()=>{const select=container.querySelector<HTMLSelectElement>('[aria-label="Contextual Task Bar"] select')!;select.value="1 : 1 (Square)";select.dispatchEvent(new Event("change",{bubbles:true}));});
    const box=container.querySelector<SVGSVGElement>('svg[aria-label="Crop box"]')!;box.getBoundingClientRect=()=>({left:0,top:0,width:800,height:600}) as DOMRect;box.setPointerCapture=vi.fn();box.hasPointerCapture=()=>false;
    const area=()=>container.querySelector('[aria-label="Move crop box"]')!,image=()=>container.querySelector<HTMLElement>(".xd-photo-image")!;
    const drag=async(from:[number,number],to:[number,number])=>{await act(async()=>area().dispatchEvent(new MouseEvent("pointerdown",{bubbles:true,button:0,clientX:from[0],clientY:from[1]})));await act(async()=>box.dispatchEvent(new MouseEvent("pointermove",{bubbles:true,clientX:to[0],clientY:to[1]})));await act(async()=>box.dispatchEvent(new MouseEvent("pointerup",{bubbles:true,clientX:to[0],clientY:to[1]})));};
    await drag([400,300],[450,320]);
    expect([area().getAttribute("x"),area().getAttribute("y")]).toEqual(["50","-20"]);expect(image().style.transform).toMatch(/^translate\(\d/);expect(container.textContent).toContain("600 × 600 px");
    expect(container.querySelector<HTMLElement>(".xd-photo-scroll-space")!.style.overflow).toBe("clip");
    await drag([400,300],[400,300]);expect([area().getAttribute("x"),area().getAttribute("y")]).toEqual(["50","-20"]);
    await key("Escape");expect(image().style.transform).toBe("");expect(container.querySelector<HTMLElement>(".xd-photo-scroll-space")!.style.overflow).toBe("");expect(container.textContent).toContain("800 × 600 px");
    await act(async()=>{const select=container.querySelector<HTMLSelectElement>('[aria-label="Contextual Task Bar"] select')!;select.value="1 : 1 (Square)";select.dispatchEvent(new Event("change",{bubbles:true}));});
    await drag([400,300],[450,320]);await key("Enter");
    expect(command).toHaveBeenLastCalledWith("image.crop",{x:50,y:-20,width:600,height:600,deleteCroppedPixels:false});expect(image().style.transform).toBe("");
  });
  it("offers Photoshop's crop Fill menu after Delete Cropped Pixels, with its Fill options note",async()=>{
    await key("c");
    const fill=()=>container.querySelector<HTMLSelectElement>('[aria-label="Crop fill"]')!,deleting=()=>container.querySelector<HTMLInputElement>('[aria-label="Tool Delete Cropped Pixels"]')!;
    expect([...fill().options].map(option=>[option.textContent,option.disabled])).toEqual([["Transparent (default)",false],["Generative Expand",true],["Content-Aware Fill",false]]);
    expect(fill().closest("label")!.textContent).toMatch(/^Fill:/);expect(deleting().compareDocumentPosition(fill())&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await act(async()=>deleting().click());expect(fill().selectedOptions[0]!.textContent).toBe("Background (default)");
    const note=()=>container.querySelector('[role=dialog][aria-label="Fill options"]');
    await click("Fill options");expect(note()!.querySelector("h4")!.textContent).toBe("Fill options");
    expect([...note()!.querySelectorAll("p")].map(line=>line.textContent)).toEqual(["Background (default): Fill the expanded area with your background color or transparent pixels","Generative expand: Generate high-quality new content to fill expanded space, with or without a text prompt","Content-aware fill: Sample content from part of the image and use it to fill a small area"]);
    await click("OK");expect(note()).toBeNull();
  });
  it("fills the canvas a crop adds with Content-Aware Fill, or the background color on a Background layer, in one Crop step",async()=>{
    const choose=async(select:HTMLSelectElement,value:string)=>{await act(async()=>{select.value=value;select.dispatchEvent(new Event("change",{bubbles:true}));});};
    const settle=async()=>{for(let turn=0;turn<8;turn++)await act(async()=>{});};
    const expand=async()=>{
      await key("b");await key("c");await choose(container.querySelector<HTMLSelectElement>('[aria-label="Contextual Task Bar"] select')!,"1 : 1 (Square)");
      const box=container.querySelector<SVGSVGElement>('svg[aria-label="Crop box"]')!;box.getBoundingClientRect=()=>({left:0,top:0,width:800,height:600}) as DOMRect;box.setPointerCapture=vi.fn();box.hasPointerCapture=()=>false;
      await act(async()=>container.querySelector('[aria-label="Move crop box"]')!.dispatchEvent(new MouseEvent("pointerdown",{bubbles:true,button:0,clientX:400,clientY:300})));
      await act(async()=>box.dispatchEvent(new MouseEvent("pointermove",{bubbles:true,clientX:450,clientY:320})));await act(async()=>box.dispatchEvent(new MouseEvent("pointerup",{bubbles:true,clientX:450,clientY:320})));
      await key("Enter");await settle();
    };
    const image=[["select.lasso",{points:[[-50,20],[750,20],[750,620],[-50,620]]}],["select.inverse",{}]];
    await key("c");await choose(container.querySelector<HTMLSelectElement>('[aria-label="Crop fill"]')!,"contentAware");
    await expand();expect(command.mock.calls).toEqual([["image.crop",{x:50,y:-20,width:600,height:600,deleteCroppedPixels:false}],...image,["edit.fill",{contents:"contentAware"}],["select.deselect",{}],["history.fold",{fromId:opening(),label:"Crop"}]]);
    command.mockClear();await key("b");await key("c");
    await pointer("pointerdown",{clientX:100,clientY:50});await pointer("pointermove",{clientX:300,clientY:250});await pointer("pointerup",{clientX:300,clientY:250});await key("Enter");await settle();
    expect(command.mock.calls).toEqual([["image.crop",{x:100,y:50,width:200,height:200,deleteCroppedPixels:false}]]);
    await setState({layers:[{id:1,name:"Background",kind:"Raster",visible:true,opacity:1,fill:1,blend:"Normal",clipped:false,hasMask:false,locks:{transparency:true,pixels:false,position:true,all:false}}]});
    command.mockClear();await choose(container.querySelector<HTMLSelectElement>('[aria-label="Crop fill"]')!,"background");await expand();
    expect(command.mock.calls).toEqual([["image.crop",{x:50,y:-20,width:600,height:600,deleteCroppedPixels:false}]]);
    command.mockClear();await act(async()=>container.querySelector<HTMLInputElement>('[aria-label="Tool Delete Cropped Pixels"]')!.click());await expand();
    expect(command.mock.calls).toEqual([["image.crop",{x:50,y:-20,width:600,height:600,deleteCroppedPixels:true}],...image,["edit.fill",{contents:"background",layer:1}],["select.deselect",{}],["history.fold",{fromId:opening(),label:"Crop"}]]);
    command.mockClear();await choose(container.querySelector<HTMLSelectElement>('[aria-label="Crop fill"]')!,"contentAware");
    command.mockImplementation(async id=>{if(id==="edit.fill")throw new Error("Content-Aware fill needs a pixel layer");});
    try{await expand();}finally{command.mockImplementation(async()=>undefined);}
    expect(command.mock.calls.at(-1)).toEqual(["history.select",{id:opening(),discardRedo:true}]);expect(command.mock.calls.some(([id])=>id==="history.fold")).toBe(false);
  });
  it("paints Shift-click lines from the last stroke, locks Shift-drags to 45° steps and snaps Shift gradients",async()=>{
    const points=()=>(command.mock.lastCall![1]!.points as number[][]).map(([x,y])=>[Math.round(x!),Math.round(y!)]);
    await key("1",{metaKey:true});await key("b");
    await pointer("pointerdown",{clientX:100,clientY:50});await pointer("pointermove",{clientX:150,clientY:60});await pointer("pointerup",{clientX:200,clientY:50});
    expect(points()).toEqual([[100,50],[150,60],[200,50]]);
    await pointer("pointerdown",{clientX:300,clientY:150,shiftKey:true});await pointer("pointerup",{clientX:300,clientY:150,shiftKey:true});
    expect(command).toHaveBeenCalledTimes(2);expect(command.mock.lastCall![0]).toBe("paint.stroke");expect(points()).toEqual([[200,50],[300,150]]);
    await pointer("pointerdown",{clientX:400,clientY:300});
    for(const [clientX,clientY] of [[401,301],[450,310],[500,340]])await pointer("pointermove",{clientX,clientY,shiftKey:true});
    await pointer("pointerup",{clientX:520,clientY:290,shiftKey:true});
    expect(points()).toEqual([[400,300],[450,300],[500,300],[520,300]]);
    await key("g");await pointer("pointerdown",{clientX:100,clientY:100});await pointer("pointermove",{clientX:300,clientY:130,shiftKey:true});await pointer("pointerup",{clientX:300,clientY:130,shiftKey:true});
    expect(command.mock.lastCall![1]).toMatchObject({from:[100,100],to:[300,100]});
  });
  it("shows Photoshop's tool cursors and swaps them for the precise crosshair while Caps Lock is on",async()=>{
    await key("1",{metaKey:true});
    await key("l");await key("L",{shiftKey:true});expect(canvas().className).toBe("xd-photo-polygon-lasso");
    await key("c");expect(canvas().className).toBe("xd-photo-crop-cursor");
    await key("p");expect(canvas().className).toBe("xd-photo-pen-new");
    await pointer("pointerdown",{clientX:100,clientY:100});await pointer("pointerup",{clientX:100,clientY:100});expect(canvas().className).toBe("xd-photo-pen");
    await pointer("pointerdown",{clientX:200,clientY:100});await pointer("pointerup",{clientX:200,clientY:100});
    await pointer("pointermove",{clientX:102,clientY:101});expect(canvas().className).toBe("xd-photo-pen-close");
    await pointer("pointermove",{clientX:150,clientY:150});expect(canvas().className).toBe("xd-photo-pen");
    await key("Escape");expect(canvas().className).toBe("xd-photo-pen-new");
    await key("b");expect(canvas().className).toBe("xd-photo-brush");
    await key("CapsLock",{modifierCapsLock:true});expect(canvas().className).toBe("xd-photo-precise");expect(container.querySelector(".xd-photo-brush-tip")).toBeNull();
    await key("v",{modifierCapsLock:true});expect(canvas().className).toBe("xd-photo-arrow");
    await key("CapsLock");await key("b");expect(canvas().className).toBe("xd-photo-brush");
  });
  it("keeps a stroke begun while the previous edit still commits and paints it once that lands",async()=>{
    const points=()=>(command.mock.lastCall![1]!.points as number[][]).map(([x,y])=>[Math.round(x!),Math.round(y!)]);
    const frame=()=>act(async()=>{await new Promise(resolve=>requestAnimationFrame(resolve));});
    await key("1",{metaKey:true});await key("b");
    await act(async()=>usePhotoWorkspace.setState({busy:true,quiet:true}));
    await pointer("pointerdown",{clientX:100,clientY:50});await pointer("pointermove",{clientX:150,clientY:60});await pointer("pointerup",{clientX:200,clientY:50});
    await frame();expect(command).not.toHaveBeenCalled();
    await act(async()=>usePhotoWorkspace.setState({busy:false,quiet:false}));await frame();
    expect(command).toHaveBeenCalledTimes(1);expect(command.mock.lastCall![0]).toBe("paint.stroke");expect(points()).toEqual([[100,50],[150,60],[200,50]]);
    await act(async()=>usePhotoWorkspace.setState({busy:true,quiet:false}));
    await pointer("pointerdown",{clientX:100,clientY:50});await pointer("pointerup",{clientX:200,clientY:50});
    await act(async()=>usePhotoWorkspace.setState({busy:false}));await frame();expect(command).toHaveBeenCalledTimes(1);
  });
  it("keeps each rapid stroke independent, excludes hover and refuses a changed target",async()=>{
    let land!:()=>void;
    await key("1",{metaKey:true});await key("b");
    command.mockImplementationOnce(()=>new Promise(resolve=>{land=()=>resolve(undefined);}));
    await pointer("pointerdown",{clientX:40});await pointer("pointerup",{clientX:60});
    await act(async()=>usePhotoWorkspace.setState({busy:true,quiet:true}));
    for(const x of [140,220,300]){
      await pointer("pointerdown",{clientX:x});
      await pointer("pointermove",{clientX:x+5});
      await pointer("pointerup",{clientX:x+10});
      await pointer("pointermove",{clientX:785});
    }
    expect(command.mock.calls.map(([id,params])=>[id,(params!.points as number[][]).map(([x])=>Math.round(x!))])).toEqual([
      ["paint.stroke",[40,60]],["paint.stroke",[140,145,150]],["paint.stroke",[220,225,230]],["paint.stroke",[300,305,310]],
    ]);
    const guard=(command.mock.lastCall as unknown[])[2] as ()=>void;
    expect(guard).not.toThrow();
    await setState({activeLayer:2});expect(guard).toThrow(/paint target/i);
    await act(async()=>{land();usePhotoWorkspace.setState({busy:false,quiet:false});});
    expect(xdesignProjectChangeReason()).toBeNull();
  });
  it("discards an unfinished queued brush path on Escape, cancel or lost capture",async()=>{
    let land!:()=>void;
    await key("1",{metaKey:true});await key("b");
    command.mockImplementationOnce(()=>new Promise(resolve=>{land=()=>resolve(undefined);}));
    await pointer("pointerdown");await pointer("pointerup");
    await act(async()=>usePhotoWorkspace.setState({busy:true,quiet:true}));
    for(const cancel of ["Escape","pointercancel","lostpointercapture"]){
      await pointer("pointerdown");await pointer("pointermove",{clientX:180});
      expect(xdesignProjectChangeReason()).toMatch(/brush stroke/);
      if(cancel==="Escape")await key(cancel);else await pointer(cancel);
      await pointer("pointerup",{clientX:220});
      expect(xdesignProjectChangeReason()).toBeNull();
    }
    await act(async()=>{land();usePhotoWorkspace.setState({busy:false,quiet:false});});
    expect(command).toHaveBeenCalledTimes(1);
  });
  it("resizes the brush with Control+Option-drag like Photoshop, without painting or opening the brush picker",async()=>{
    const readout=()=>container.querySelector('[role="status"].xd-photo-brush-readout')?.textContent??null;
    await key("1",{metaKey:true});await key("b");
    await pointer("pointerdown",{clientX:100,clientY:100,ctrlKey:true,altKey:true});
    const [,size,hardness]=readout()!.match(/Diameter:(\d+) pxHardness:(\d+)%/)!.map(Number) as [number,number,number];
    await act(async()=>canvas().dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:100,clientY:100,ctrlKey:true,altKey:true})));
    await pointer("pointermove",{clientX:130,clientY:100,ctrlKey:true,altKey:true});
    expect(readout()).toBe(`Diameter:${size+60} pxHardness:${hardness}%`);
    await pointer("pointermove",{clientX:120,clientY:80,ctrlKey:true,altKey:true});
    expect(readout()).toBe(`Diameter:${size+40} pxHardness:${hardness-10}%`);
    expect(container.querySelector<HTMLElement>(".xd-photo-brush-tip.resizing")!.style.getPropertyValue("--hardness")).toBe(`${hardness-10}%`);
    await pointer("pointerup",{clientX:90,clientY:80});
    expect(readout()).toBeNull();expect(command).not.toHaveBeenCalled();expect(container.querySelector('[role="dialog"],[role="menu"]')).toBeNull();
    await pointer("pointerdown",{clientX:200,clientY:200});await pointer("pointerup",{clientX:250,clientY:200});
    expect(command).toHaveBeenLastCalledWith("paint.stroke",expect.objectContaining({size:size-20}));
  });
  it("springs to the Move tool while Command is held, and Command-click toggles Move's Auto-Select",async()=>{
    const drag=async(init:MouseEventInit={})=>{await pointer("pointerdown",{clientX:100,clientY:50,...init});await pointer("pointermove",{clientX:140,clientY:80,...init});await pointer("pointerup",{clientX:160,clientY:90,...init});};
    await key("1",{metaKey:true});await key("b");expect(canvas().className).toBe("xd-photo-brush");
    await key("Meta",{metaKey:true});expect(canvas().className).toBe("xd-photo-arrow");expect(container.querySelector(".xd-photo-brush-tip")).toBeNull();
    await drag({metaKey:true});
    expect(command.mock.calls).toEqual([["layer.pickAt",{x:100,y:50,target:"layer"}],["layer.translate",{dx:60,dy:40}]]);
    await act(async()=>editor().dispatchEvent(new KeyboardEvent("keyup",{bubbles:true,key:"Meta"})));expect(canvas().className).toBe("xd-photo-brush");
    command.mockClear();await drag();expect(command).toHaveBeenCalledTimes(1);expect(command.mock.lastCall![0]).toBe("paint.stroke");
    command.mockClear();await key("m");await drag({metaKey:true});expect(command.mock.calls.map(([id])=>id)).toEqual(["layer.pickAt","layer.translate"]);
    command.mockClear();await key("v");await drag({metaKey:true});expect(command.mock.calls.map(([id])=>id)).toEqual(["layer.pickAt","layer.translate"]);
    command.mockClear();await drag();expect(command.mock.calls.map(([id])=>id)).toEqual(["layer.translate"]);
  });
  it("cycles Photoshop's screen modes with F, Shift+F and View > Screen Mode, with Tab and Esc in Full Screen Mode",async()=>{
    const mode=()=>editor().dataset.screenMode??"standard",modes=["Standard Screen Mode","Full Screen Mode With Menu Bar","Full Screen Mode"];
    const checked=async()=>{await menu("View","Screen Mode");const rows=modes.map(label=>row(label));expect(rows.map(item=>item.getAttribute("role"))).toEqual(["menuitemradio","menuitemradio","menuitemradio"]);const on=modes.filter((_,index)=>rows[index]!.getAttribute("aria-checked")==="true");await key("Escape",{},container.querySelector("[role=menu]")!);return on;};
    expect(await checked()).toEqual(["Standard Screen Mode"]);
    await key("f");expect(mode()).toBe("menu");expect(await checked()).toEqual(["Full Screen Mode With Menu Bar"]);
    await key("f");expect(mode()).toBe("full");expect(editor().dataset.fullPanels).toBeUndefined();
    await key("Tab");expect(editor().dataset.fullPanels).toBe("true");await key("Tab");expect(editor().dataset.fullPanels).toBeUndefined();
    await key("Escape");expect(mode()).toBe("standard");
    await key("F",{shiftKey:true});expect(mode()).toBe("full");await key("f");expect(mode()).toBe("standard");
    await menu("View","Screen Mode");await act(async()=>row("Full Screen Mode With Menu Bar").click());expect(mode()).toBe("menu");
  });
  it("labels menu rows from the layer selection and keeps Shift+Cmd+X for Liquify",async()=>{
    await menu("Layer");expect(row("Merge Down").dataset.shortcut).toBe("⌘E");await menu("Layer");
    await setState({selectedLayers:[1,2]});await menu("Layer");expect(row("Merge Layers").dataset.shortcut).toBe("⌘E");await menu("Layer");
    await key("x",{metaKey:true,shiftKey:true});expect(command).not.toHaveBeenCalled();expect(container.querySelector('[aria-label="Liquify tool"]')).not.toBeNull();
  });
  it("shows the Color panel in its tab and folds document tools into Properties",async()=>{
    expect(container.querySelector('[aria-label="Swap foreground and background colors"]')).not.toBeNull();expect(button("Document")).toBeUndefined();
    await setState({activeLayer:null});expect(button("Profile information…")).toBeDefined();
  });
  it("matches color to another image in the project, or to this one",async()=>{
    const id=ulid(),version=ulid(),sent={luminance:100,intensity:100,fade:0,neutralize:false,useSelectionInSource:false,useSelectionInTarget:false};
    await act(async()=>{useXDesign.getState().applyPhotoDocument({id,version,name:"Sunset",width:400,height:300,previewWidth:400,previewHeight:300,bundlePath:"",previewPath:"",originalPath:null});});
    const choose=async(name:string)=>{await menu("Image","Adjustments","Match Color…");let chosen="";await act(async()=>{const select=container.querySelector<HTMLSelectElement>('[role="dialog"] select')!;expect([...select.options].map(option=>option.text)).toEqual(["None","Portrait","Sunset"]);chosen=[...select.options].find(option=>option.text===name)!.value;select.value=chosen;select.dispatchEvent(new Event("change",{bubbles:true}));});await click("OK");return chosen;};
    await choose("Sunset");expect(command).toHaveBeenLastCalledWith("image.adjustments.matchColor",{...sent,sourcePhoto:{id,version}});
    const self=await choose("Portrait");expect(command).toHaveBeenLastCalledWith("image.adjustments.matchColor",{...sent,sourcePhoto:{id:self,version:expect.any(String)}});expect(self).not.toBe(id);
  });
  it("keeps the command dialogs' layer-pixel options off while Quick Mask is the target",async()=>{
    const ignore=()=>container.querySelector<HTMLInputElement>('[aria-label="Ignore Selection when Applying Adjustment"]')!;
    await setState({hasSelection:true});await menu("Image","Adjustments","Match Color…");expect(ignore().disabled).toBe(false);await click("Cancel");
    await setState({hasSelection:true,quickMask:true});await menu("Image","Adjustments","Match Color…");expect(ignore().disabled).toBe(true);
  });
  it("waits for edits to settle before requesting layer thumbnails and reuses the same version",async()=>{
    native.enabled=true;native.invoke.mockResolvedValue([]);
    const requests=()=>native.invoke.mock.calls.filter(([id])=>id==="xdesign_photo_layer_thumbnails");
    const settle=()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,200));});
    await click("Channels");
    await act(async()=>usePhotoWorkspace.setState({busy:true,quiet:true}));
    await click("Layers");await settle();
    expect(requests()).toHaveLength(0);
    await act(async()=>usePhotoWorkspace.setState({busy:false,quiet:false}));await settle();
    expect(requests()).toHaveLength(1);
    await click("Channels");await click("Layers");await settle();
    expect(requests()).toHaveLength(1);
  });
  it("shows native layer thumbnails while the Layers panel is open",async()=>{
    native.enabled=true;native.invoke.mockImplementation(async(name:string)=>name==="xdesign_photo_layer_thumbnails"?[{layer:1,png:"AAAA"}]:[]);
    await click("Channels");await click("Layers");
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,200));});
    expect(native.invoke).toHaveBeenCalledWith("xdesign_photo_layer_thumbnails",expect.objectContaining({size:56}));
    expect(container.querySelector<HTMLImageElement>(".xd-photo-layer-thumb")?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
  });
  it("shows a T as a type layer's thumbnail, as Photoshop does, instead of its mostly transparent pixels",async()=>{
    native.enabled=true;native.invoke.mockImplementation(async(name:string)=>name==="xdesign_photo_layer_thumbnails"?[{layer:1,png:"AAAA"},{layer:2,png:"BBBB"}]:[]);
    const layer={id:1,name:"Background",kind:"Raster",visible:true,opacity:1,fill:1,blend:"Normal",clipped:false,hasMask:false};
    await setState({layers:[{...layer,id:2,name:"Caption",kind:"Type",text:{text:"Caption",font:"Arial",sizePt:24}},layer]});
    await click("Channels");await click("Layers");
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,200));});
    const thumb=(id:number)=>container.querySelector(`.xd-photo-layer[data-layer="${id}"] .xd-photo-layer-thumb-button`)!;
    expect(thumb(1).querySelector("img")?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(thumb(2).querySelector("img")).toBeNull();expect(thumb(2).querySelector(".xd-photo-layer-type-thumb svg")).not.toBeNull();
  });
  it("defaults the Pen to Path mode and applies the Type bar style to new text",async()=>{
    await key("p");expect(container.querySelector<HTMLSelectElement>('[aria-label="Pen mode"]')!.value).toBe("path");
    const field=()=>container.querySelector<HTMLTextAreaElement>('[aria-label="Text on canvas"]');
    await key("t");await act(async()=>{const select=container.querySelector<HTMLSelectElement>('[aria-label="Text font style"]')!;select.value="Bold Italic";select.dispatchEvent(new Event("change",{bubbles:true}));});
    await act(async()=>container.querySelector<HTMLButtonElement>('[aria-label="Center text"]')!.click());
    await pointer("pointerdown",{clientX:100,clientY:200});
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(field(),"Hi");field()!.dispatchEvent(new Event("input",{bubbles:true}));});
    await act(async()=>field()!.dispatchEvent(new KeyboardEvent("keydown",{bubbles:true,key:"Enter",metaKey:true})));
    expect(command).toHaveBeenLastCalledWith("type.create",{text:"Hi",font:"Arial",size:48,color:"#ff3ea5",x:100,y:200,weight:700,italic:true,align:"center"});
  });
  it("lists the family's own faces on the Type bar, commits or cancels canvas text from it and toggles the Character and Paragraph panels",async()=>{
    command.mockImplementation(async(id:string)=>id==="type.fonts"?{faces:[300,400,900].map(weight=>({family:"Arial",weight,italic:weight===900,axes:[]}))}:undefined);
    const field=()=>container.querySelector<HTMLTextAreaElement>('[aria-label="Text on canvas"]'),style=()=>container.querySelector<HTMLSelectElement>('[aria-label="Text font style"]')!;
    const type=async(value:string)=>{await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(field(),value);field()!.dispatchEvent(new Event("input",{bubbles:true}));});};
    await key("t");expect(command).toHaveBeenCalledWith("type.fonts",{family:"Arial"});
    expect([...style().options].map(option=>option.value)).toEqual(["Light","Regular","Black Italic"]);
    await act(async()=>{style().value="Black Italic";style().dispatchEvent(new Event("change",{bubbles:true}));});
    expect(button("Commit any current edits")).toBeUndefined();
    await pointer("pointerdown",{clientX:100,clientY:200});await type("Hi");
    expect(button("Commit any current edits").dispatchEvent(new MouseEvent("mousedown",{bubbles:true,cancelable:true}))).toBe(false);
    await click("Commit any current edits");expect(field()).toBeNull();
    expect(command).toHaveBeenLastCalledWith("type.create",{text:"Hi",font:"Arial",size:48,color:"#ff3ea5",x:100,y:200,weight:900,italic:true});
    command.mockClear();await pointer("pointerdown",{clientX:300,clientY:300});await type("No");await click("Cancel any current edits");
    expect(field()).toBeNull();expect(command).not.toHaveBeenCalledWith("type.create",expect.anything());
    const panel=()=>container.querySelector('.xd-type-panel[aria-label="Character"]');
    await click("Toggle the Character and Paragraph panels");expect(panel()).not.toBeNull();expect(button("Toggle the Character and Paragraph panels").getAttribute("aria-pressed")).toBe("true");
    await click("Toggle the Character and Paragraph panels");expect(panel()).toBeNull();
  });
  it("keeps formatting a new text draft separate from the previous type layer", async () => {
    const previous = {id:2,name:"Title",kind:"Text",visible:true,opacity:1,fill:1,blend:"Normal",clipped:false,hasMask:false,
      bounds:[300,300,100,40],text:{text:"Old",font:"Inter",sizePt:24}} as const;
    await setState({activeLayer:2,layers:[{...previous,bounds:[300,300,100,40]}]});
    await key("t");
    await pointer("pointerdown",{clientX:100,clientY:200});
    const text = container.querySelector<HTMLTextAreaElement>('[aria-label="Text on canvas"]')!;
    const size = container.querySelector<HTMLInputElement>('[aria-label="Text size"]')!;
    command.mockClear();
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(text,"New");
      text.dispatchEvent(new Event("input",{bubbles:true}));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(size,"36");
      size.dispatchEvent(new Event("input",{bubbles:true}));
    });
    expect(command).not.toHaveBeenCalledWith("type.setStyle",expect.anything());
    await click("Commit any current edits");
    expect(command).toHaveBeenCalledWith("type.create",expect.objectContaining({text:"New",size:36}));
  });
  it("types new text and edits existing text directly on the canvas",async()=>{
    const field=()=>container.querySelector<HTMLTextAreaElement>('[aria-label="Text on canvas"]');
    const type=async(value:string)=>{await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(field(),value);field()!.dispatchEvent(new Event("input",{bubbles:true}));});};
    await key("t");
    const down=new MouseEvent("pointerdown",{bubbles:true,cancelable:true,button:0,clientX:100,clientY:200});
    await act(async()=>canvas().dispatchEvent(down));
    expect(down.defaultPrevented).toBe(true);expect(document.activeElement).toBe(field());
    await act(async()=>field()!.dispatchEvent(new KeyboardEvent("keydown",{bubbles:true,key:"Enter",metaKey:true,isComposing:true})));
    expect(document.activeElement).toBe(field());
    await type("Hello");await act(async()=>field()!.dispatchEvent(new KeyboardEvent("keydown",{bubbles:true,key:"Enter",metaKey:true})));
    expect(command).toHaveBeenLastCalledWith("type.create",{text:"Hello",font:"Arial",size:48,color:"#ff3ea5",x:100,y:200});expect(field()).toBeNull();
    await setState({layers:[...usePhotoWorkspace.getState().state!.layers,{id:2,name:"Title",kind:"Text",visible:true,opacity:1,fill:1,blend:"Normal",clipped:false,hasMask:false,bounds:[300,300,100,40],text:{text:"Old",font:"Inter",sizePt:24}}]});
    await pointer("pointerdown",{clientX:320,clientY:310});expect(field()!.value).toBe("Old");
    await type("Gone");await act(async()=>field()!.dispatchEvent(new KeyboardEvent("keydown",{bubbles:true,key:"Escape"})));expect(field()).toBeNull();expect(command.mock.calls.filter(([id])=>id!=="type.fonts")).toHaveLength(1);
    expect(usePhotoWorkspace.getState().shapeId).not.toBeNull();
    await pointer("pointerdown",{clientX:320,clientY:310});await type("Olde");await act(async()=>field()!.blur());
    expect(command).toHaveBeenLastCalledWith("type.edit",{layer:2,replace:{start:3,end:3,text:"e"}});
  });
  it("moves paths and edits anchors and handles with the path selection tools",async()=>{
    const corner={anchor:[100,100],in:[100,100],out:[100,100],smooth:false},smooth={anchor:[200,100],in:[180,80],out:[220,120],smooth:true};
    command.mockImplementation(async(id:string)=>id==="path.info"?{path:{subpaths:[{closed:false,knots:[corner,smooth]}]}}:undefined);
    await setState({paths:{saved:[],work:true}});await key("a");
    expect(command).toHaveBeenCalledWith("path.info",{name:"work"});
    const svg=container.querySelector<SVGSVGElement>('svg[aria-label="Path editor"]')!;svg.getBoundingClientRect=()=>({left:0,top:0,width:800,height:600}) as DOMRect;svg.setPointerCapture=vi.fn();svg.hasPointerCapture=()=>false;
    const drag=async(label:string,from:[number,number],to:[number,number],init:MouseEventInit={})=>{await act(async()=>container.querySelector(`[aria-label="${label}"]`)!.dispatchEvent(new MouseEvent("pointerdown",{bubbles:true,button:0,clientX:from[0],clientY:from[1],...init})));await act(async()=>svg.dispatchEvent(new MouseEvent("pointermove",{bubbles:true,clientX:to[0],clientY:to[1]})));await act(async()=>svg.dispatchEvent(new MouseEvent("pointerup",{bubbles:true,clientX:to[0],clientY:to[1]})));};
    await drag("Move path",[150,100],[160,110]);expect(command).toHaveBeenLastCalledWith("path.transform",{name:"work",translateX:10,translateY:10});
    await key("A",{shiftKey:true});const direct=container.querySelector<SVGSVGElement>('svg[aria-label="Path editor"]')!;expect(direct).toBe(svg);
    await drag("Path 1 point 1",[100,100],[110,90]);
    expect(command).toHaveBeenLastCalledWith("path.set",{name:"work",path:{subpaths:[{closed:false,knots:[{anchor:[110,90],in:[110,90],out:[110,90],smooth:false},smooth]}]}});
    await drag("Path 1 point 2 out handle",[220,120],[240,120],{altKey:true});
    expect(command).toHaveBeenLastCalledWith("path.set",{name:"work",path:{subpaths:[{closed:false,knots:[corner,{anchor:[200,100],in:[180,80],out:[240,120],smooth:false}]}]}});
  });
  it("keeps the target path on the canvas whatever tool is active, hidden with Shift+Mod+H or Extras, like Photoshop",async()=>{
    const corner=(x:number,y:number)=>({anchor:[x,y],in:[x,y],out:[x,y],smooth:false});
    command.mockImplementation(async(id:string)=>id==="path.info"?{path:{subpaths:[{closed:true,knots:[corner(100,100),corner(400,100),corner(400,300)]}]}}:undefined);
    await setState({paths:{saved:[],work:true}});await key("b");
    const target=()=>container.querySelector('svg[aria-label="Target path"]');
    expect(target()?.querySelector("path")?.getAttribute("d")).toBe("M100 100C100 100 400 100 400 100C400 100 400 300 400 300C400 300 100 100 100 100Z");
    expect(target()!.querySelectorAll("rect")).toHaveLength(3);expect(container.querySelector('[aria-label="Move path"]')).toBeNull();
    await key("H",{metaKey:true,shiftKey:true});expect(target()).toBeNull();
    await key("H",{metaKey:true,shiftKey:true});expect(target()).not.toBeNull();
    await key("h",{metaKey:true});expect(target()).toBeNull();
    await key("h",{metaKey:true});expect(target()).not.toBeNull();
    await key("a");expect(target()).toBeNull();expect(container.querySelector('svg[aria-label="Path editor"]')).not.toBeNull();
  });
  it("hides the target path when the Paths panel's empty space is clicked, until a new pen path targets it again",async()=>{
    const corner=(x:number,y:number)=>({anchor:[x,y],in:[x,y],out:[x,y],smooth:false});
    command.mockImplementation(async(id:string)=>id==="path.info"?{path:{subpaths:[{closed:true,knots:[corner(100,100),corner(400,100),corner(400,300)]}]}}:undefined);
    await setState({paths:{saved:[],work:true}});await click("Paths");
    const target=()=>container.querySelector('svg[aria-label="Target path"]');
    expect(target()).not.toBeNull();
    await act(async()=>container.querySelector<HTMLElement>(".xd-photo-layer-list")!.click());expect(target()).toBeNull();
    const tap=async(x:number,y:number)=>{await pointer("pointerdown",{clientX:x,clientY:y});await pointer("pointerup",{clientX:x,clientY:y});};
    await key("p");await tap(100,100);await tap(200,100);await tap(102,102);
    expect(command).toHaveBeenCalledWith("path.set",{name:"work",path:{subpaths:[{closed:true,knots:[[100,100],[200,100]]}]}});
    await key("b");expect(target()).not.toBeNull();
  });
  it("keeps a deselected target path hidden when the image is reopened, as Photoshop saves the path target",async()=>{
    const corner=(x:number,y:number)=>({anchor:[x,y],in:[x,y],out:[x,y],smooth:false});
    command.mockImplementation(async(id:string)=>id==="path.info"?{path:{subpaths:[{closed:true,knots:[corner(100,100),corner(400,100),corner(400,300)]}]}}:undefined);
    await setState({paths:{saved:[],work:true}});await click("Paths");
    const target=()=>container.querySelector('svg[aria-label="Target path"]');
    await act(async()=>container.querySelector<HTMLElement>(".xd-photo-layer-list")!.click());expect(target()).toBeNull();
    await act(async()=>root.unmount());root=createRoot(container);await act(async()=>root.render(<PhotoStudio/>));
    expect(target()).toBeNull();
  });
  it.each(["Paths panel button","Paths panel menu","selection context menu"])("targets the new Work Path after Make Work Path from the %s, like Photoshop",async where=>{
    const corner=(x:number,y:number)=>({anchor:[x,y],in:[x,y],out:[x,y],smooth:false});
    command.mockImplementation(async(id:string)=>id==="path.info"?{path:{subpaths:[{closed:true,knots:[corner(100,100),corner(400,100),corner(400,300)]}]}}:undefined);
    await setState({paths:{saved:[],work:true},hasSelection:true,selectionBounds:[100,100,400,300]});await click("Paths");
    const target=()=>container.querySelector('svg[aria-label="Target path"]');
    await act(async()=>container.querySelector<HTMLElement>(".xd-photo-layer-list")!.click());expect(target()).toBeNull();
    if(where==="Paths panel button")await click("Make work path from selection");
    else if(where==="Paths panel menu"){await click("Paths panel options");await act(async()=>row("Make Work Path…").click());}
    else{await key("m");await act(async()=>canvas().dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,button:2,clientX:100,clientY:50})));await act(async()=>row("Make Work Path").click());}
    expect(command).toHaveBeenCalledWith("select.toWorkPath",{tolerance:2});expect(target()).not.toBeNull();
  });
  it("shows layer locks and links and toggles individual locks",async()=>{
    await setState({layers:[{id:1,name:"Portrait layer",kind:"Raster",visible:true,opacity:1,fill:1,blend:"Normal",clipped:false,hasMask:false,locks:{transparency:false,pixels:true,position:false,all:false},linkGroup:3}]});
    expect(container.querySelector('[aria-label="Portrait layer is locked"]')).not.toBeNull();expect(container.querySelector('[aria-label="Portrait layer is linked"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Lock image pixels"]')!.getAttribute("aria-pressed")).toBe("true");
    await act(async()=>container.querySelector<HTMLButtonElement>('[aria-label="Lock position"]')!.click());expect(command).toHaveBeenLastCalledWith("layer.lockLayers",{position:true});
  });
  it("marks clipped layers and their base, and draws solid locks only for lock-all",async()=>{
    const layer=(id:number,name:string,extra={})=>({id,name,kind:"Raster",visible:true,opacity:1,fill:1,blend:"Normal",clipped:false,hasMask:false,...extra});
    await setState({layers:[layer(3,"Top",{clipped:true,locks:{transparency:false,pixels:false,position:false,all:true}}),layer(2,"Middle",{clipped:true,locks:{transparency:true,pixels:false,position:false,all:false}}),layer(1,"Base")],activeLayer:3,selectedLayers:[3]});
    const rows=[...container.querySelectorAll<HTMLElement>(".xd-photo-layer")];
    expect(rows.map(row=>!!row.querySelector(".xd-photo-layer-clip"))).toEqual([true,true,false]);
    expect(rows.map(row=>row.querySelector(".xd-photo-layer-name")!.classList.contains("clip-base"))).toEqual([false,false,true]);
    expect(rows[0]!.querySelector(".xd-photo-layer-badge svg")!.getAttribute("fill")).toBe("currentColor");expect(rows[1]!.querySelector(".xd-photo-layer-badge svg")!.getAttribute("fill")).toBe("none");
  });
  it("opens a Photoshop-style fill and adjustment menu from the layers footer",async()=>{
    await click("Create new fill or adjustment layer");
    const labels=[...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map(item=>item.textContent);
    expect(labels.slice(0,5)).toEqual(["Solid Color…","Gradient…","Pattern…","Brightness/Contrast…","Levels…"]);
    expect(container.querySelector('[aria-label="Add a mask"]')).not.toBeNull();expect(container.querySelector('[aria-label="Select filter type"]')).not.toBeNull();
  });
  it("previews a new Solid Color fill layer on the canvas while its colour is picked and adds it only on OK",async()=>{
    vi.stubGlobal("URL",class extends URL{static override createObjectURL(){return "blob:fill";}static override revokeObjectURL(){}});
    native.invoke.mockResolvedValue({width:800,height:600,png:"AA=="});
    const fills=()=>native.invoke.mock.calls.filter(([name,args])=>name==="xdesign_photo_command_preview"&&args.command==="layer.newFillLayer.solidColor").map(([,args])=>args.params.color);
    const shown=()=>container.querySelector(".xd-photo-canvas-preview")?.getAttribute("src");
    const settle=()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,150));});
    const open=async()=>{await click("Create new fill or adjustment layer");await act(async()=>[...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')].find(item=>item.textContent==="Solid Color…")!.click());await settle();};
    const hex=(value:string)=>act(async()=>{const field=container.querySelector<HTMLInputElement>('[aria-label="Hex color"]')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(field,value);field.dispatchEvent(new Event("input",{bubbles:true}));field.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true}));});
    await open();expect(fills()).toHaveLength(1);expect(shown()).toBe("blob:fill");
    await hex("FF0000");await settle();expect(fills().at(-1)).toBe("#ff0000");expect(command).not.toHaveBeenCalledWith("layer.newFillLayer.solidColor",expect.anything());
    await click("Cancel");expect(shown()).toBeUndefined();expect(command).not.toHaveBeenCalledWith("layer.newFillLayer.solidColor",expect.anything());
    await open();await hex("00FF00");await settle();await click("OK");
    expect(command).toHaveBeenLastCalledWith("layer.newFillLayer.solidColor",{color:"#00ff00"});
    expect(native.invoke.mock.calls.at(-1)![1].params).toEqual({color:expect.any(String)});
    // Options taken in the New Layer dialog first show in the preview too.
    await menu("Layer","New Fill Layer","Solid Color…");
    await act(async()=>{const mode=container.querySelector<HTMLSelectElement>('[role="dialog"][aria-label="New Layer"] [aria-label="Mode"]')!;mode.value="Difference";mode.dispatchEvent(new Event("change",{bubbles:true}));});
    await click("OK");await settle();expect(native.invoke.mock.calls.at(-1)![1]).toMatchObject({command:"layer.newFillLayer.solidColor",params:{color:expect.any(String),props:{blend:"Difference"}}});
  });
  it("sets the layer opacity and fill with number keys when a non-painting tool is active",async()=>{
    const layer=(name:string)=>({id:1,name,kind:"Raster",visible:true,opacity:1,fill:1,blend:"Normal",clipped:false,hasMask:false});
    const digit=async(value:string,time:number,shiftKey=false)=>{await act(async()=>{const event=new KeyboardEvent("keydown",{bubbles:true,key:value,code:`Digit${value}`,shiftKey});Object.defineProperty(event,"timeStamp",{value:time});editor().dispatchEvent(event);});};
    await setState({layers:[layer("Photo")],activeLayer:1,selectedLayers:[1]});await key("v");command.mockClear();
    await digit("3",1000);expect(command).toHaveBeenLastCalledWith("layer.setProps",{opacity:0.3});
    await digit("4",5000);await digit("2",5100);expect(command).toHaveBeenLastCalledWith("layer.setProps",{opacity:0.42});
    await digit("0",9000);expect(command).toHaveBeenLastCalledWith("layer.setProps",{opacity:1});
    await digit("6",13000,true);expect(command).toHaveBeenLastCalledWith("layer.setProps",{fill:0.6});
    command.mockClear();await setState({layers:[{...layer("Background"),locks:{transparency:true,pixels:false,position:false,all:false}}]});await digit("5",20000);expect(command).not.toHaveBeenCalled();
  });
  it("sets colors from swatches and keeps added swatches",async()=>{
    await click("Swatches");
    await click("Swatch #ff0000");expect(colors).toHaveBeenLastCalledWith({foreground:"#ff0000"});
    await click("Swatch #0000ff",{metaKey:true});expect(colors).toHaveBeenLastCalledWith({background:"#0000ff"});
    await click("Add foreground to swatches");expect(JSON.parse(localStorage.getItem(IMAGE_SWATCHES_KEY)!)).toEqual(["#ff0000"]);
    expect(container.querySelectorAll('[aria-label="Swatch #ff0000"]')).toHaveLength(2);
    await act(async()=>container.querySelectorAll<HTMLButtonElement>('[aria-label="Swatch #ff0000"]')[1]!.dispatchEvent(new MouseEvent("click",{bubbles:true,altKey:true})));
    expect(JSON.parse(localStorage.getItem(IMAGE_SWATCHES_KEY)!)).toEqual([]);
    await click("Paint color");await click("Add to Swatches");
    expect(JSON.parse(localStorage.getItem(IMAGE_SWATCHES_KEY)!)).toEqual(["#ff0000"]);expect(container.querySelectorAll('[aria-label="Swatch #ff0000"]')).toHaveLength(2);
  });
});

describe("Image workspace analysis tools",()=>{
  const overlay=()=>{const svg=container.querySelector<SVGSVGElement>('svg[aria-label="Analysis overlay"]')!;svg.getBoundingClientRect=()=>({left:0,top:0,width:800,height:600}) as DOMRect;svg.setPointerCapture=vi.fn();svg.hasPointerCapture=()=>false;svg.releasePointerCapture=vi.fn();return svg;};
  const on=async(target:Element,type:string,init:MouseEventInit={})=>{await act(async()=>target.dispatchEvent(new MouseEvent(type,{bubbles:true,button:0,...init})));};
  const drag=async(from:[number,number],to:[number,number],init:MouseEventInit={},start?:Element)=>{const svg=overlay();await on(start??svg,"pointerdown",{clientX:from[0],clientY:from[1],...init});await on(overlay(),"pointermove",{clientX:to[0],clientY:to[1],...init});await on(overlay(),"pointerup",{clientX:to[0],clientY:to[1],...init});};
  const field=<T extends Element=HTMLInputElement>(label:string)=>container.querySelector<T & Element>(`[aria-label="${label}"]`)!;
  const type=async(label:string,value:string)=>{await act(async()=>{const input=field<HTMLInputElement|HTMLTextAreaElement>(label);input.focus();Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),"value")!.set!.call(input,value);input.dispatchEvent(new Event("input",{bubbles:true}));});await act(async()=>field<HTMLInputElement>(label).blur());};
  const choose=async(label:string,value:string)=>{await act(async()=>{const select=field<HTMLSelectElement>(label);Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value")!.set!.call(select,value);select.dispatchEvent(new Event("change",{bubbles:true}));});};
  const analysis=(patch:Partial<PhotoAnalysis>={}):PhotoAnalysis=>({ruler:null,count:{total:0,activeGroup:0,groups:[]},notes:[],slices:[],slicesLocked:false,...patch});
  const slice=(number:number,id:number|null,rect:[number,number,number,number]):PhotoSlice=>({number,id,origin:id===null?"auto":"user",name:`Portrait_${String(number).padStart(2,"0")}`,rect,kind:"image",layer:null,url:"",target:"",message:"",alt:"",cellText:"",background:null});
  const pressed=(label:string)=>button(label).getAttribute("aria-pressed");

  it("measures with the Ruler tool live in the options bar and Info panel, then moves, extends, straightens or clears the line",async()=>{
    await key("1",{metaKey:true});await key("i");await key("I",{shiftKey:true});expect(pressed("Color Sampler Tool")).toBe("true");await key("I",{shiftKey:true});expect(pressed("Ruler Tool")).toBe("true");
    await click("Info");
    await on(overlay(),"pointerdown",{clientX:100,clientY:100});await on(overlay(),"pointermove",{clientX:130,clientY:140});
    expect(["X","Y","W","H","A","L1","L2"].map(label=>field(`Ruler ${label}`).textContent)).toEqual(["100","100","30","40","-53.1°","50.00",""]);
    expect(field("Info A").textContent).toBe("A:-53.1°");expect(field("Info L").textContent).toBe("L:50");expect(field("Info W").textContent).toBe("W:30");
    await on(overlay(),"pointerup",{clientX:130,clientY:140});
    expect(command).toHaveBeenLastCalledWith("image.analysis.rulerTool",{start:[100,100],end:[130,140],protractor:null});
    await drag([300,300],[350,310],{shiftKey:true});
    expect(command).toHaveBeenLastCalledWith("image.analysis.rulerTool",{start:[300,300],end:[350,300],protractor:null});
    await setState({analysis:analysis({ruler:{start:[100,100],end:[130,140],protractor:null,info:{x:100,y:100,w:30,h:40,angle:-53.1301,l1:50,l2:null,length:50,units:"pixels",protractor:false}}})});
    await drag([130,140],[140,150],{},field("Ruler end point"));
    expect(command).toHaveBeenLastCalledWith("image.analysis.rulerTool",{start:[100,100],end:[140,150],protractor:null});
    await drag([130,140],[180,140],{altKey:true},field("Ruler end point"));
    expect(command).toHaveBeenLastCalledWith("image.analysis.rulerTool",{start:[130,140],end:[100,100],protractor:[180,140]});
    await click("Straighten Layer");expect(command).toHaveBeenLastCalledWith("image.analysis.straightenLayer",{});
    await click("Straighten Layer",{altKey:true});expect(command).toHaveBeenLastCalledWith("image.analysis.straightenLayer",{crop:false});
    await click("Clear ruler");expect(command).toHaveBeenLastCalledWith("image.analysis.rulerTool",{clear:true});
    await key("v");expect(container.querySelector('[aria-label="Ruler line"]')).toBeNull();
  });

  it("counts with the Count tool: click adds, Alt-click removes, a dragged marker moves, and the bar edits the groups",async()=>{
    await key("1",{metaKey:true});await key("i");for(let i=0;i<4;i++)await key("I",{shiftKey:true});expect(pressed("Count Tool")).toBe("true");
    await on(overlay(),"pointerdown",{clientX:200,clientY:150});
    expect(command).toHaveBeenLastCalledWith("count.add",{x:200,y:150});
    await setState({analysis:analysis({count:{total:1,activeGroup:0,groups:[{name:"Count Group 1",color:[1,0,0],markerSize:3,labelSize:10,visible:true,points:[[200,150]]}]}})});
    expect(field("Count total").textContent).toBe("Count: 1");
    await on(overlay(),"pointerdown",{clientX:203,clientY:152,altKey:true});
    expect(command).toHaveBeenLastCalledWith("count.remove",{x:203,y:152,radius:6});
    await drag([200,150],[220,160],{},field("Count Group 1 marker 1"));
    expect(command).toHaveBeenLastCalledWith("count.move",{group:0,index:0,to:[220,160]});
    await click("Toggle count group visibility");expect(command).toHaveBeenLastCalledWith("count.setGroup",{group:0,visible:false});
    await click("New count group");expect(command).toHaveBeenLastCalledWith("count.newGroup",{});
    await click("Delete count group");expect(command).toHaveBeenLastCalledWith("count.deleteGroup",{group:0});
    await click("Clear count");expect(command).toHaveBeenLastCalledWith("count.clear",{});
    await type("Marker size","5");expect(command).toHaveBeenLastCalledWith("count.setGroup",{group:0,markerSize:5});
    await type("Label size","200");expect(command).toHaveBeenLastCalledWith("count.setGroup",{group:0,labelSize:72});
  });

  it("adds notes with the Note tool and edits, moves and deletes them through the Notes panel",async()=>{
    await key("i");for(let i=0;i<3;i++)await key("I",{shiftKey:true});expect(pressed("Note Tool")).toBe("true");
    await type("Note author","QA");
    command.mockResolvedValueOnce({index:0});
    await on(overlay(),"pointerdown",{clientX:300,clientY:200});
    expect(command).toHaveBeenLastCalledWith("notes.add",{x:300,y:200,author:"QA",color:"#ffff82"});
    await setState({analysis:analysis({notes:[{index:0,author:"QA",text:"",color:[1,1,.51],position:[300,200],open:true,modified:""}]})});
    expect(field("Notes position").textContent).toBe("1 of 1");
    await type("Note text","Fix the sky");expect(command).toHaveBeenLastCalledWith("notes.set",{index:0,text:"Fix the sky"});
    await drag([302,202],[352,222],{},field("Note 1"));
    expect(command).toHaveBeenLastCalledWith("notes.set",{index:0,x:350,y:220});
    await click("Delete note");expect(command).toHaveBeenLastCalledWith("notes.delete",{index:0});
    await click("Clear all notes");expect(command).toHaveBeenLastCalledWith("notes.delete",{all:true});
  });

  it("draws slices in each Slice tool style and edits them with Slice Select",async()=>{
    await key("1",{metaKey:true});await key("c");await key("C",{shiftKey:true});await key("C",{shiftKey:true});expect(pressed("Slice Tool")).toBe("true");
    await drag([10,10],[110,60]);expect(command).toHaveBeenLastCalledWith("slice.new",{rect:[10,10,100,50]});
    await choose("Slice style","ratio");await type("Slice width","2");await type("Slice height","1");
    await drag([100,100],[200,130]);expect(command).toHaveBeenLastCalledWith("slice.new",{rect:[100,100,100,50]});
    await choose("Slice style","size");expect(field("Slice width").value).toBe("64");
    await type("Slice height","32");
    await drag([20,20],[20,20]);expect(command).toHaveBeenLastCalledWith("slice.new",{rect:[20,20,64,32]});
    await setState({analysis:analysis({slices:[slice(1,null,[0,0,800,10]),slice(2,3,[10,10,100,50]),slice(3,null,[0,60,800,540])]})});
    expect(field("Slice 01")).not.toBeNull();
    await key("C",{shiftKey:true});expect(pressed("Slice Select Tool")).toBe("true");
    await drag([50,30],[60,45]);expect(command).toHaveBeenLastCalledWith("slice.set",{slice:3,rect:[20,25,100,50]});
    await drag([110,60],[130,80],{},field("Slice handle se"));expect(command).toHaveBeenLastCalledWith("slice.set",{slice:3,rect:[10,10,120,70]});
    await on(overlay(),"dblclick",{clientX:50,clientY:30});
    await type("Slice name","hero");await type("Slice URL","https://example.test");
    await click("OK");
    expect(command).toHaveBeenLastCalledWith("slice.set",{slice:3,name:"hero",kind:"image",url:"https://example.test",target:"",message:"",alt:"",cellText:"",background:"none"});
    await click("Divide…");expect(container.querySelector('[aria-label="Divide preview"]')).not.toBeNull();
    await click("OK");expect(command).toHaveBeenLastCalledWith("slice.divide",{slice:3,horizontal:2,vertical:1});
    await key("Delete");expect(command).toHaveBeenLastCalledWith("slice.delete",{slice:3});
    await drag([400,5],[400,5]);await click("Promote");expect(command).toHaveBeenLastCalledWith("slice.promote",{number:1});
    await click("Hide Auto Slices");expect(container.querySelector('[aria-label="Slice 01"]')).toBeNull();expect(field("Slice 02")).not.toBeNull();
    await key("v");expect(field("Slice 02")).not.toBeNull();expect(container.querySelector('[aria-label="Slice 03"]')).toBeNull();
  });

  it("draws slices in the Slices line colour and hides their numbers when the preference is off",async()=>{
    await setState({analysis:analysis({slices:[slice(1,null,[0,0,800,10]),slice(2,3,[10,10,100,50])]})});
    const overlay=container.querySelector<SVGSVGElement>(".xd-photo-analysis")!;
    expect(overlay.style.getPropertyValue("--xd-photo-slice")).toBe("#4a9cff");expect(container.querySelectorAll(".xd-photo-slice-badge")).toHaveLength(1);
    await act(async()=>usePreferences.setState({slices:{color:"#ff6b6b",numbers:false}}));
    expect(overlay.style.getPropertyValue("--xd-photo-slice")).toBe("#ff6b6b");expect(container.querySelector(".xd-photo-slice-badge")).toBeNull();
    expect(container.querySelector('[aria-label="Slice 02"] text')).toBeNull();
    usePreferences.setState({slices:DEFAULT_PREFERENCES.slices});
  });

  it("keeps locked slices from being drawn, moved, resized, edited or deleted, while Slice Select still picks one",async()=>{
    await key("1",{metaKey:true});await key("c");await key("C",{shiftKey:true});await key("C",{shiftKey:true});expect(pressed("Slice Tool")).toBe("true");
    await setState({analysis:analysis({slicesLocked:true,slices:[slice(1,null,[0,0,800,10]),slice(2,3,[10,10,100,50]),slice(3,null,[0,60,800,540])]})});
    command.mockClear();
    await drag([200,200],[300,260]);
    expect(container.querySelector(".xd-photo-slice-draft")).toBeNull();
    await key("C",{shiftKey:true});expect(pressed("Slice Select Tool")).toBe("true");
    await drag([50,30],[60,45]);
    expect(field("Slice 02").getAttribute("class")).toContain("selected");
    expect(container.querySelector('[aria-label="Slice handle se"]')).toBeNull();
    await on(overlay(),"dblclick",{clientX:50,clientY:30});expect(container.querySelector('[role="dialog"][aria-label="Slice Options"]')).toBeNull();
    expect(["Divide…","Slice Options"].map(label=>button(label).disabled)).toEqual([true,true]);
    await key("Delete");
    await drag([400,5],[400,5]);expect(button("Promote").disabled).toBe(true);
    expect(command.mock.calls.filter(([id])=>String(id).startsWith("slice."))).toEqual([]);
  });
});
