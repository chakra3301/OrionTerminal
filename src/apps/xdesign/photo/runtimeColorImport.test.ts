import { beforeEach,afterEach,expect,it,vi } from "vitest";
import { ulid } from "ulid";
import { useToasts } from "@/store/toastStore";
import { useXDesign } from "../store";
import { useXDProjects } from "../projectsStore";
import { usePencilWorkspace } from "../pencil/runtime";
import { cancelColorImport,createImage,editImage,openPencilPhoto,photoColorSettings,resolveColorImport,usePhotoWorkspace } from "./runtime";
import type { PhotoColorDecision,PhotoDocument,PhotoReply } from "./types";
const invoke=vi.hoisted(()=>vi.fn<(...args:unknown[])=>Promise<unknown>>());
const commit=vi.hoisted(()=>vi.fn<(doc:PhotoDocument,nodeId?:string)=>Promise<string>>());
vi.mock("../pencil/runtime",async original=>({...await original<typeof import("../pencil/runtime")>(),commitPencilPhoto:commit}));
vi.mock("@tauri-apps/api/core",()=>({invoke,isTauri:()=>true,convertFileSrc:(path:string)=>path}));
let projectId:string,decision:PhotoColorDecision;
const ready=(id:string):PhotoReply=>{const version=ulid();return {document:{id,version,name:"Reviewed",width:8,height:6,previewWidth:8,previewHeight:6,bundlePath:`/assets/${version}.pcraft`,previewPath:`/assets/${version}.png`,originalPath:"/Deleted.psd"},state:{name:"Reviewed",width:8,height:6,mode:"RGB",depth:16,resolution:72,activeLayer:1,hasSelection:false,selectionBounds:null,layers:[],canUndo:false,canRedo:false},warnings:["Import warning"]};};
const stage=()=>invoke.mockImplementation(async(name,params)=>{if(name==="xdesign_photo_open"){const request=params as {photoId:string};decision={token:ulid(),projectId,photoId:request.photoId,report:{name:"Reviewed",mode:"Rgb",depth:16,working:"sRGB",embedded:"P3",policy:"convert",mismatch:true,ask:true},settings:{revision:"default"} as PhotoColorDecision["settings"],choices:["preserve","convert","discard"]};return {colorDecision:decision};}return null;});
const flush=async()=>{await Promise.resolve();await Promise.resolve();await Promise.resolve();};
beforeEach(()=>{commit.mockReset();commit.mockImplementation(async(doc,nodeId)=>{useXDesign.setState(s=>({photoDocuments:{...s.photoDocuments,[doc.id]:doc}}));return nodeId??"pencil-node";});invoke.mockReset();useXDesign.getState().hydrate(null);usePhotoWorkspace.setState({busy:false,colorDecision:null,colorDecisionBusy:false,colorDecisionError:null});usePhotoWorkspace.getState().close();usePencilWorkspace.setState({busy:false});projectId=ulid();useXDProjects.setState({activeId:projectId,transitioning:false});});
afterEach(() => {
  for (const { id } of useToasts.getState().visible) useToasts.getState().dismiss(id);
  useToasts.getState().clearHistory();
});
afterEach(()=>{cancelColorImport();usePhotoWorkspace.setState({busy:false});usePhotoWorkspace.getState().close();useXDProjects.setState({activeId:null});});
it("sends RAW development options through the native open request and places only after success",async()=>{const history=useXDesign.getState().past.length;invoke.mockRejectedValueOnce(new Error("RAW decode failed"));await expect(createImage("/photos/shot.dng",undefined,{exposure:1.5,orient:false})).rejects.toThrow("RAW decode failed");expect(invoke.mock.calls[0]).toEqual(["xdesign_photo_open",expect.objectContaining({projectId,sourcePath:"/photos/shot.dng",rawOptions:{exposure:1.5,orient:false}})]);expect(useXDesign.getState().shapes).toHaveLength(0);expect(useXDesign.getState().past).toHaveLength(history);const reply=ready(ulid());invoke.mockResolvedValueOnce(reply);await createImage("/photos/shot.dng",undefined,{exposure:1.5,orient:false});expect(useXDesign.getState().shapes).toHaveLength(1);expect(useXDesign.getState().past.length).toBe(history+1);});
it("discards a RAW result if its captured project changes before native import completes",async()=>{let finish!:(reply:PhotoReply)=>void;invoke.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));const work=createImage("/photos/shot.dng",undefined,{exposure:0,orient:true});await flush();expect(useXDesign.getState().shapes).toHaveLength(0);useXDProjects.setState({activeId:ulid()});finish(ready(ulid()));await expect(work).rejects.toThrow("project changed");expect(useXDesign.getState().shapes).toHaveLength(0);});
it("holds the import lease without creating a placement or document until a reviewed native result arrives",async()=>{stage();const history=useXDesign.getState().past.length,work=createImage("/Deleted.psd");await flush();expect(usePhotoWorkspace.getState().busy).toBe(true);expect(usePhotoWorkspace.getState().colorDecision?.token).toBe(decision.token);expect(useXDesign.getState().shapes).toHaveLength(0);expect(Object.keys(useXDesign.getState().photoDocuments)).toHaveLength(0);expect(useXDesign.getState().past).toHaveLength(history);const reply=ready(decision.photoId);invoke.mockResolvedValueOnce(reply);await resolveColorImport({action:"convert"});await work;expect(usePhotoWorkspace.getState().busy).toBe(false);expect(usePhotoWorkspace.getState().colorDecision).toBeNull();expect(useXDesign.getState().photoDocuments[reply.document.id]).toEqual(reply.document);expect(useXDesign.getState().shapes).toHaveLength(1);expect(usePhotoWorkspace.getState().warnings).toEqual(["Import warning"]);});
it("retains the same decision after failed publication and retries without reopening the source",async()=>{stage();const work=createImage("/Deleted.psd");await flush();const token=decision.token;invoke.mockRejectedValueOnce(new Error("Publication failed"));await resolveColorImport({action:"preserve"});expect(usePhotoWorkspace.getState().colorDecision?.token).toBe(token);expect(usePhotoWorkspace.getState().colorDecisionError).toContain("Publication failed");expect(usePhotoWorkspace.getState().busy).toBe(true);invoke.mockResolvedValueOnce(ready(decision.photoId));await resolveColorImport({action:"preserve"});await work;expect(invoke.mock.calls.filter(([name])=>name==="xdesign_photo_open")).toHaveLength(1);expect(invoke.mock.lastCall).toEqual(["xdesign_photo_import_decision",{projectId,photoId:decision.photoId,token,params:{action:"preserve"}}]);});
it("cancels the pending source without changing project history or its existing canvas",async()=>{const doc=ready(ulid()).document;const shape=useXDesign.getState().applyPhotoDocument(doc);stage();const history=useXDesign.getState().past.length,work=createImage("/Deleted.psd").catch(error=>error as Error);await flush();await resolveColorImport({action:"cancel"});expect(String(await work)).toContain("canceled");expect(useXDesign.getState().past).toHaveLength(history);expect(useXDesign.getState().shapes.map(s=>s.id)).toEqual([shape]);expect(usePhotoWorkspace.getState().busy).toBe(false);});
it("suppresses duplicate choice IPC and retains a mismatched native response for retry",async()=>{stage();const work=createImage("/Deleted.psd");await flush();let finish!:(reply:PhotoReply)=>void;invoke.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));const first=resolveColorImport({action:"discard"}),second=resolveColorImport({action:"discard"});await second;expect(invoke.mock.calls.filter(([name])=>name==="xdesign_photo_import_decision")).toHaveLength(1);finish(ready(ulid()));await first;expect(usePhotoWorkspace.getState().colorDecisionError).toContain("another image");expect(Object.keys(useXDesign.getState().photoDocuments)).toHaveLength(0);invoke.mockResolvedValueOnce(ready(decision.photoId));await resolveColorImport({action:"discard"});await work;});
it("abandons a pending decision when its project changes and refuses an invalid native decision",async()=>{stage();const work=createImage("/Deleted.psd").catch(error=>error as Error);await flush();useXDProjects.setState({activeId:ulid()});await resolveColorImport({action:"convert"});expect(String(await work)).toContain("canceled");expect(invoke.mock.lastCall?.[1]).toEqual(expect.objectContaining({params:{action:"cancel"}}));expect(useXDesign.getState().shapes).toHaveLength(0);useXDProjects.setState({activeId:projectId});invoke.mockImplementationOnce(async(_name,params)=>({colorDecision:{...decision,photoId:(params as {photoId:string}).photoId,choices:["assignWorking"]}}));await expect(createImage("/Deleted.psd")).rejects.toThrow("unavailable");expect(usePhotoWorkspace.getState().busy).toBe(false);});
it("handles imports from an existing legacy placement without replacing it before review",async()=>{const shape=useXDesign.getState().addShape({kind:"image",x:20,y:30,w:8,h:6,filePath:"/Deleted.psd",assetId:ulid(),fill:"transparent",stroke:"transparent",strokeWidth:0});stage();const work=editImage(shape);await flush();expect((useXDesign.getState().shapes[0] as import("../store").ImageShape).photoDocumentId).toBeUndefined();invoke.mockResolvedValueOnce(ready(decision.photoId));await resolveColorImport({action:"preserve"});await work;expect(useXDesign.getState().shapes).toHaveLength(1);expect(useXDesign.getState().shapes[0]!.id).toBe(shape);expect((useXDesign.getState().shapes[0] as import("../store").ImageShape).photoDocumentId).toBe(decision.photoId);});
it("reports a successful settings commit even when the active-image refresh fails",async()=>{const reply=ready(ulid());const shape=useXDesign.getState().applyPhotoDocument(reply.document);usePhotoWorkspace.setState({shapeId:shape,documentId:reply.document.id,projectId,state:reply.state,stateVersion:reply.document.version});const committed={revision:"a".repeat(64)};invoke.mockResolvedValueOnce(committed).mockRejectedValueOnce(new Error("View refresh unavailable"));await expect(photoColorSettings("update",{workingRgb:"display-p3"})).resolves.toBe(committed);expect(usePhotoWorkspace.getState().error).toContain("Color settings were saved");expect(usePhotoWorkspace.getState().stateVersion).toBe(reply.document.version);expect(useXDesign.getState().photoDocuments[reply.document.id]).toEqual(reply.document);});

it("reviews embedded Pencil image imports before attaching native document data to their existing node",async()=>{stage();const nodeId=ulid(),work=openPencilPhoto(nodeId,null,"AA==","Imported.psd");await flush();expect(invoke.mock.calls[0]).toEqual(["xdesign_photo_open",expect.objectContaining({sourceData:"AA==",sourceName:"Imported.psd"})]);expect(commit).not.toHaveBeenCalled();expect(useXDesign.getState().shapes).toHaveLength(0);const reply=ready(decision.photoId);invoke.mockResolvedValueOnce(reply);await resolveColorImport({action:"preserve"});await work;expect(commit).toHaveBeenCalledWith(reply.document,nodeId);expect(usePhotoWorkspace.getState().source).toBe("pencil");expect(usePhotoWorkspace.getState().shapeId).toBe(nodeId);expect(usePhotoWorkspace.getState().busy).toBe(false);expect(useXDesign.getState().photoDocuments[reply.document.id]).toEqual(reply.document);});

it("shows a Photoshop notice after the profile choice, once per source import", async () => {
  stage();
  const work = createImage("/art/Layered.PSB");
  await flush();
  expect(useToasts.getState().visible).toHaveLength(0);
  const reply = ready(decision.photoId);
  invoke.mockResolvedValueOnce(reply);
  await resolveColorImport({ action: "preserve" });
  await work;
  expect(useToasts.getState().visible).toMatchObject([
    { kind: "warning", title: "Review Photoshop layers", body: "Import warning" },
  ]);
  invoke.mockResolvedValueOnce(reply);
  await editImage(usePhotoWorkspace.getState().shapeId!);
  expect(useToasts.getState().history).toHaveLength(1);
});

it("shows an embedded PSD warning without opening a dialog or warning for other formats", async () => {
  const reply = ready(ulid());
  invoke.mockResolvedValueOnce(reply);
  await createImage("/art/Photo.tiff");
  invoke.mockResolvedValueOnce({ ...ready(ulid()), warnings: [] });
  await createImage("/art/Exact.psd");
  expect(useToasts.getState().visible).toHaveLength(0);
  invoke.mockResolvedValueOnce(ready(ulid()));
  await openPencilPhoto(ulid(), null, "AA==", "Imported.psd");
  expect(commit).toHaveBeenCalledOnce();
  expect(usePhotoWorkspace.getState().colorDecision).toBeNull();
  expect(useToasts.getState().visible).toMatchObject([{ body: "Import warning" }]);
});
