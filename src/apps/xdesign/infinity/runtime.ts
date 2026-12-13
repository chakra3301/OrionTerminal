import { create } from "zustand";
import { ulid } from "ulid";
import { useXDesign } from "../store";
import { emptyFxDoc, useFxStore } from "../fx/fxStore";
import type { FxDoc, FxScene } from "../fx/fxModel";
import { flushActive, loadDoc, loadFxDoc, projectKind, useXDProjects } from "../projectsStore";
import { usePhotoWorkspace } from "../photo/runtime";
import { usePencilWorkspace } from "../pencil/runtime";
import { useHtmlArtifact } from "../htmlArtifactStore";
import { xdesignProjectChangeReason } from "../runtimeActivity";
import { useAppChat } from "@/store/appChatStore";
import { useFxAssist } from "../fx/fxAssist";
import { emptyInfinity, nextBoardRect, type BoardRect, type InfinityBoard, type InfinityDocument } from "./model";
import { validateHtmlArtifact } from "../htmlArtifactData";
import { MAX_PREVIEW_HTML_BYTES } from "../htmlPreviewBridge";

type Session = Pick<ReturnType<typeof useFxStore.getState>, "past"|"future"|"selectedLayerId"|"selectedLayerIds"|"editBreakpointId"|"previewWidth"|"activeVariationId">;
const sessions = new Map<string, Session>();
let loading = false;
export const useInfinity = create<{
  projectId: string|null; focusId: string|null; editId: string|null; fxBoardId: string|null; selectedId: string|null;
  past: InfinityDocument[]; future: InfinityDocument[];
  designPreview: string|null;
}>(() => ({ projectId:null, focusId:null, editId:null, fxBoardId:null, selectedId:null, past:[], future:[], designPreview:null }));

function assertIdle(fromTool = false) {
  const p = useXDProjects.getState();
  const reason = xdesignProjectChangeReason();
  if (p.transitioning || usePhotoWorkspace.getState().busy || usePencilWorkspace.getState().busy ||
    useFxAssist.getState().busy || (!fromTool && useAppChat.getState().threads.xdesign.running) || reason) throw new Error(reason || "Finish or stop the current edit before changing focus.");
}
export function currentInfinityFx(): InfinityBoard|undefined {
  const ui = useInfinity.getState();
  return ui.projectId === useXDProjects.getState().activeId ? useXDesign.getState().infinity?.boards.find(b => b.id === ui.fxBoardId && b.kind === "fx") : undefined;
}
export function syncInfinityFx(scene: FxScene): boolean {
  if (loading || useXDProjects.getState().transitioning) return false;
  const board = currentInfinityFx();
  if (!board) return false;
  useXDesign.setState(s => ({ infinity: { ...s.infinity!, boards: s.infinity!.boards.map(b => b.id === board.id ? {...b, fx:{scene}} : b) } }));
  return true;
}
function rememberFx() {
  const b = currentInfinityFx();
  if (!b) return;
  const s = useFxStore.getState();
  syncInfinityFx(s.scene);
  sessions.set(`${useXDProjects.getState().activeId}:${b.id}`, {past:s.past,future:s.future,selectedLayerId:s.selectedLayerId,selectedLayerIds:s.selectedLayerIds,editBreakpointId:s.editBreakpointId,previewWidth:s.previewWidth,activeVariationId:s.activeVariationId});
  if(sessions.size>100)sessions.delete(sessions.keys().next().value!);
}
export function checkpointInfinity() {
  const doc = useXDesign.getState().infinity;
  if (doc) useInfinity.setState(s => ({past:[...s.past,doc].slice(-50),future:[]}));
}
export function patchInfinityBoard(id: string, patch: Partial<Pick<InfinityBoard,"x"|"y"|"w"|"h"|"name">>) {
  useXDesign.setState(s => s.infinity ? {infinity:{...s.infinity,boards:s.infinity.boards.map(b => b.id === id ? {...b,...patch} : b)}} : {});
}
/** Only publish a completed edit. A cancelled pointer or stale inspector must
 * leave both the saved document and the user's redo stack untouched. */
export function commitBoardLayout(board: InfinityBoard, patch: Partial<BoardRect & {name:string}>) {
  const doc = useXDesign.getState().infinity;
  if (!doc?.boards.includes(board) || useInfinity.getState().editId || usePencilWorkspace.getState().readOnly) return;
  const valid = layoutPatch(patch);
  if (!Object.keys(valid).some(k => board[k as keyof typeof valid] !== valid[k as keyof typeof valid])) return;
  checkpointInfinity();
  patchInfinityBoard(board.id, valid);
}

export function infinityHistory(redo = false) {
  assertIdle();
  const ui=useInfinity.getState(), doc=useXDesign.getState().infinity, source=redo?ui.future:ui.past;
  if (!doc || !source.length || ui.editId) return;
  const target=source.at(-1)!;
  useXDesign.setState({infinity:{...target,viewport:doc.viewport,boards:target.boards.map(b=>{
    const current=doc.boards.find(board=>board.id===b.id);
    if (current === b) return current;
    return {...b,fx:current?.fx??b.fx,artifact:current?.artifact??b.artifact};
  }),designPreview:doc.designPreview}});
  const selectedId=target.boards.some(b=>b.id===ui.selectedId)?ui.selectedId:null;
  useInfinity.setState(redo ? {selectedId,future:source.slice(0,-1),past:[...ui.past,doc]} : {selectedId,past:source.slice(0,-1),future:[...ui.future,doc]});
}
export function enableInfinity() {
  assertIdle();
  const p=useXDProjects.getState();
  if (!p.activeId || projectKind(p.registry.find(b=>b.id===p.activeId))!=="design") throw new Error("Open a design project first.");
  if (!useXDesign.getState().infinity) useXDesign.setState({infinity:emptyInfinity()});
  usePhotoWorkspace.getState().close();useHtmlArtifact.getState().close();
  useInfinity.setState({projectId:p.activeId,focusId:null,editId:null,fxBoardId:null,selectedId:null,past:[],future:[],designPreview:null});
}
async function seedInfinityDesign() {
  const {SceneGraph}=await import("@open-pencil/scene-graph");
  const {serializeGraph}=await import("../pencil/document");
  const graph=new SceneGraph();
  graph.createNode("FRAME",graph.getPages()[0]!.id,{name:"Design",x:0,y:0,width:720,height:480,clipsContent:true});
  return {formatVersion:1 as const,graph:serializeGraph(graph),pageId:graph.getPages()[0]!.id,panX:36,panY:64,zoom:.5,photoLinks:{}};
}

export async function upgradeEmptyInfinity() {
  const projectId=useXDProjects.getState().activeId;
  const canUpgrade=()=>{
    const design=useXDesign.getState();
    const projects=useXDProjects.getState();
    return projectId && projects.activeId===projectId && !projects.transitioning && !!design.infinity && !design.pencilDocument &&
      !design.shapes.length && !design.pages.some(page=>page.shapes.length) && !design.variables.length && !Object.keys(design.photoDocuments).length;
  };
  if (!canUpgrade()) return;
  const pencilDocument=await seedInfinityDesign();
  if (canUpgrade()) useXDesign.setState({pencilDocument});
}

async function createInfinityProject(name: string) {
  const previousId = useXDProjects.getState().activeId;
  const pencilDocument=await seedInfinityDesign();
  if (previousId !== useXDProjects.getState().activeId) throw new Error("The active project changed.");
  await useXDProjects.getState().newProject(name, "design");
  useXDesign.setState({pencilDocument});
  enableInfinity();
}
export async function newInfinityProject() {
  await createInfinityProject("Infinity");
  addInfinityFx();
  await flushActive();
}
export function addInfinityFx(doc: FxDoc = emptyFxDoc(), name = "FX scene") {
  return addInstance({kind:"fx",name,fx:structuredClone(doc)});
}

function occupiedRects(boards: readonly InfinityBoard[]): BoardRect[] {
  const editor = usePencilWorkspace.getState().editor;
  if (!editor || !useXDesign.getState().pencilDocument) return [...boards];
  const nodes = editor.graph.getChildren(editor.state.currentPageId).filter(n => n.visible);
  return [...boards, ...nodes.map(n => ({x:n.x, y:n.y, w:n.width, h:n.height}))];
}

function makeBoard(instance: Pick<InfinityBoard,"kind"|"name"|"fx"|"artifact">, boards: readonly InfinityBoard[], size?: Partial<BoardRect>): InfinityBoard {
  return {...instance, id:ulid(), name:instance.name.trim().slice(0,256)||"Untitled", ...nextBoardRect(occupiedRects(boards), size)};
}

export function syncPhotoBoards() {
  const {infinity:doc, photoDocuments} = useXDesign.getState();
  if (!doc || doc.boards.length >= 256) return;
  const existing = new Set(doc.boards.map(b => b.photoId));
  const missing = Object.values(photoDocuments).filter(p => !existing.has(p.id)).slice(0, 256 - doc.boards.length);
  if (!missing.length) return;
  const occupied = occupiedRects(doc.boards);
  const images = missing.map(p => {
    const rect = nextBoardRect(occupied);
    occupied.push(rect);
    return {id:`image:${p.id}`, kind:"image" as const, name:p.name.slice(0,256), photoId:p.id, ...rect};
  });
  useXDesign.setState({infinity:{...doc, boards:[...doc.boards, ...images]}});
}

function addInstance(instance:Pick<InfinityBoard,"kind"|"name"|"fx"|"artifact">) {
  assertIdle();
  const s=useXDesign.getState();
  if (!s.infinity) throw new Error("Open Infinity mode first.");
  if (s.infinity.boards.length >= 256) throw new Error("This canvas has reached its board limit.");
  checkpointInfinity();
  const board=makeBoard(instance,s.infinity.boards);
  useXDesign.setState({infinity:{...s.infinity,boards:[...s.infinity.boards,board]}});
  useInfinity.setState({selectedId:board.id});
  return board.id;
}

export function isInfinityBoardAction(value: unknown): value is Record<string, unknown> & {action:"addFxBoard"|"updateBoard"|"focusBoard"} {
  if (!value || typeof value !== "object") return false;
  const action = (value as {action?: unknown}).action;
  return action === "addFxBoard" || action === "updateBoard" || action === "focusBoard";
}

function layoutPatch(op: Record<string, unknown>) {
  const patch: Partial<Pick<InfinityBoard,"name"|"x"|"y"|"w"|"h">> = {};
  if (op.name !== undefined) {
    if (typeof op.name !== "string" || !op.name.trim() || op.name.length > 256) throw new Error("Board names must be 1 to 256 characters.");
    patch.name = op.name.trim();
  }
  for (const key of ["x","y","w","h"] as const) {
    const value = op[key];
    if (value === undefined) continue;
    const minimum = key === "w" ? 120 : key === "h" ? 80 : -1e7;
    if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > 1e7) throw new Error(`Invalid board ${key}.`);
    patch[key] = value;
  }
  return patch;
}

export async function applyInfinityBoardActions(projectId: unknown, ops: unknown[], assertActive: () => void) {
  const activeProject = useXDProjects.getState().activeId;
  const doc = useXDesign.getState().infinity;
  const ui = useInfinity.getState();
  assertActive();
  if (!doc || !activeProject || projectId !== activeProject || ui.projectId !== activeProject) {
    throw new Error("Read the current Infinity project with orion_xdesign_get_canvas before editing its boards.");
  }
  assertIdle(true);
  if (!ops.length || !ops.every(isInfinityBoardAction)) throw new Error("Apply board edits separately from Design layer edits.");
  if (ops.some(op => op.action === "focusBoard")) {
    const op = ops[0]!;
    if (ops.length !== 1 || (op.id !== null && typeof op.id !== "string")) throw new Error("Call focusBoard by itself with a board ID or null.");
    if (op.id === "") throw new Error("Provide an existing board ID or null.");
    await focusInfinity(op.id, true, assertActive);
    return {applied:1,results:[{action:op.action,ok:true,id:op.id}]};
  }
  if (ui.editId || ui.focusId) throw new Error("Return to the Infinity overview before changing board layout.");

  const boards = [...doc.boards];
  let selectedId = ui.selectedId;
  let edited = false;
  const results = ops.map(op => {
    const patch = layoutPatch(op);
    if (op.action === "addFxBoard") {
      if (boards.length >= 256) throw new Error("This canvas has reached its board limit.");
      const board = {...makeBoard({kind:"fx",name:"FX scene",fx:emptyFxDoc()},boards,patch),...patch};
      boards.push(board);
      selectedId = board.id;
      edited = true;
      return {action:op.action,ok:true,id:board.id};
    }
    const index = boards.findIndex(b=>b.id===op.id && b.kind!=="design");
    if (index === -1) throw new Error("That Infinity instance does not exist. Use a Design layer command for the design canvas.");
    const board = boards[index]!;
    if ((Object.keys(patch) as (keyof typeof patch)[]).some(key=>board[key]!==patch[key])) {
      boards[index] = {...board,...patch};
      edited = true;
    }
    return {action:op.action,ok:true,id:board.id};
  });
  assertActive();
  if (edited) {
    checkpointInfinity();
    useXDesign.setState({infinity:{...doc,boards}});
    useInfinity.setState({selectedId});
  }
  return {applied:results.length,results};
}

export async function bringArtifactIntoInfinity(source:File|string) {
  assertIdle();
  const owner=useXDProjects.getState().activeId;
  const target=useXDesign.getState().infinity;
  if (!owner || !target) throw new Error("Open Infinity mode first.");
  if (typeof source!=="string"&&source.size>MAX_PREVIEW_HTML_BYTES) throw new Error("Choose an HTML file under 25 MB.");
  const artifact=typeof source==="string"
    ? (await loadDoc(source))?.htmlArtifact
    : validateHtmlArtifact({version:1,html:await source.text(),title:source.name.replace(/\.html?$/i,""),open:false});
  if (!artifact) throw new Error("That project has no saved website, slide deck or motion preview.");
  if (owner!==useXDProjects.getState().activeId || target!==useXDesign.getState().infinity) throw new Error("The canvas changed while importing. Try again.");
  return addInstance({kind:"artifact",name:artifact.title,artifact:{...artifact,open:false}});
}

export function saveInfinityArtifact(owner:string|null,id:string,html:string) {
  if (owner!==useXDProjects.getState().activeId || useXDProjects.getState().transitioning) return false;
  const doc=useXDesign.getState().infinity;
  const board=doc?.boards.find(b=>b.id===id);
  if (!doc || !board?.artifact) return false;
  if (board.artifact.html===html) return true;
  const artifact=validateHtmlArtifact({...board.artifact,html});
  useXDesign.setState({infinity:{...doc,boards:doc.boards.map(b=>b.id===id?{...b,artifact}:b)}});
  return true;
}
export async function bringFxToInfinity(projectId?:string) {
  assertIdle();
  const p=useXDProjects.getState();
  const sourceId=projectId??p.activeId;
  if (!sourceId) throw new Error("Choose an FX project.");
  const meta=p.registry.find(m=>m.id===sourceId);
  if (!meta || projectKind(meta)!=="fx") throw new Error("Choose an FX project.");
  const doc=sourceId===p.activeId ? {scene:structuredClone(useFxStore.getState().scene)} : await loadFxDoc(sourceId);
  if (!doc) throw new Error("That FX project could not be loaded.");
  if (useXDProjects.getState().activeId !== p.activeId) throw new Error("The active project changed.");
  if (!useXDesign.getState().infinity || projectKind(p.registry.find(m=>m.id===p.activeId))==="fx") {
    await createInfinityProject(`${meta.name} · Infinity`);
  }
  addInfinityFx(doc,meta.name);
  await flushActive();
}
export async function focusInfinity(id:string|null, fromTool = false, assertActive: () => void = () => {}) {
  assertIdle(fromTool);
  assertActive();
  const projectId=useXDProjects.getState().activeId;
  const board=id ? useXDesign.getState().infinity?.boards.find(b=>b.id===id) : null;
  if (id && !board) throw new Error("That board no longer exists.");
  rememberFx();
  if (!id && !useXDesign.getState().pencilDocument && !currentInfinityFx() && !usePhotoWorkspace.getState().shapeId) {
    const {captureProjectPicture}=await import("../previewCapture");
    const bytes=projectId ? await captureProjectPicture(projectId,1200) : null;
    assertActive();
    if (projectId!==useXDProjects.getState().activeId) throw new Error("The project changed before focus could be opened.");
    if (bytes && bytes!=="clear") {
      let binary="";for(const b of bytes)binary+=String.fromCharCode(b);
      const designPreview=`data:image/png;base64,${btoa(binary)}`;
      useInfinity.setState({designPreview});
      if(designPreview.length<=8_000_000)useXDesign.setState(s=>({infinity:{...s.infinity!,designPreview}}));
    }
  }
  if (projectId!==useXDProjects.getState().activeId) throw new Error("The project changed before focus could be opened.");
  if(board?.kind!=="image")usePhotoWorkspace.getState().close();
  useHtmlArtifact.getState().close();
  if(board?.kind==="image"&&usePhotoWorkspace.getState().documentId!==board.photoId)await openBoardImage(board);
  assertActive();
  if (projectId!==useXDProjects.getState().activeId) throw new Error("The project changed while opening the editor.");
  if (board?.kind==="fx") loadFxBoard(board);
  else if(id){useInfinity.setState({fxBoardId:null});useFxAssist.getState().selectThread(null);}
  if (!id) {usePhotoWorkspace.getState().close();useHtmlArtifact.getState().close();}
  useInfinity.setState({projectId,focusId:id,editId:null,selectedId:id??useInfinity.getState().selectedId});
  if(board?.kind==="web" && useHtmlArtifact.getState().html) useHtmlArtifact.setState({open:true});
}

export async function editInfinityHere(id:string) {
  assertIdle();
  const board=useXDesign.getState().infinity?.boards.find(b=>b.id===id);
  if(!board)throw new Error("That instance no longer exists.");
  const projectId=useXDProjects.getState().activeId;
  rememberFx();
  usePhotoWorkspace.getState().close();
  useHtmlArtifact.getState().close();
  useInfinity.setState({projectId,editId:id,selectedId:id});
  try {
    if(board.kind==="fx")loadFxBoard(board);
    if(board.kind==="web")useHtmlArtifact.getState().openPreview();
    if(board.kind==="image")await openBoardImage(board);
    if(projectId!==useXDProjects.getState().activeId)throw new Error("The project changed while opening the editor.");
  } catch(error){if(useInfinity.getState().editId===id)useInfinity.setState({editId:null});throw error;}
}

async function openBoardImage(board:InfinityBoard) {
  const state=useXDesign.getState();
  const node=Object.entries(state.pencilDocument?.photoLinks??{}).find(([,photoId])=>photoId===board.photoId)?.[0];
  const shape=state.pages.flatMap(p=>p.id===state.activePageId?state.shapes:p.shapes).find(s=>s.kind==="image"&&s.photoDocumentId===board.photoId);
  if(node)await (await import("../pencil/runtime")).editPencilImage(node);
  else if(shape)await (await import("../photo/runtime")).editImage(shape.id);
  else throw new Error("This image no longer has a placement in Design.");
}

export function closeInfinityEditor() {
  assertIdle();rememberFx();
  usePhotoWorkspace.getState().close();useHtmlArtifact.getState().close();
  useInfinity.setState({editId:null});
}

export function removeInfinityBoard(id:string) {
  assertIdle();
  if (useInfinity.getState().editId === id) closeInfinityEditor();
  checkpointInfinity();
  useXDesign.setState(s=>s.infinity?{infinity:{...s.infinity,boards:s.infinity.boards.filter(b=>b.id!==id)}}:{});
  useInfinity.setState({selectedId:null});
}

export async function ensureInfinityFxTarget(): Promise<void> {
  const doc=useXDesign.getState().infinity;
  if(!doc)throw new Error("Open Infinity mode first.");
  const {editId,focusId,selectedId}=useInfinity.getState();
  const current=currentInfinityFx();
  const target=doc.boards.find(b=>b.id===(editId??focusId)&&b.kind==="fx")??doc.boards.find(b=>b.id===selectedId&&b.kind==="fx")??current??doc.boards.find(b=>b.kind==="fx");
  if(!target)throw new Error("Add an FX scene to this Infinity canvas before asking the FX agent to edit it.");
  if(current?.id===target.id)return;
  if(usePhotoWorkspace.getState().busy||usePencilWorkspace.getState().busy||useFxAssist.getState().busy)throw new Error("Finish the current editor operation before changing the FX target.");
  rememberFx();
  loadFxBoard(target);
  useInfinity.setState({projectId:useXDProjects.getState().activeId,selectedId:target.id});
}

/** Update the active canvas after saving a board by identity. */
export function installInfinityFxRevision(projectId: string, boardId: string, previous: FxDoc, fx: FxDoc, active: boolean) {
  if (active) {
    useXDesign.setState(state => {
      const infinity = state.infinity;
      if (!infinity) return {};
      return { infinity: { ...infinity, boards: infinity.boards.map(board =>
        board.id === boardId && board.kind === "fx" ? { ...board, fx } : board) } };
    });
    if (currentInfinityFx()?.id === boardId) {
      useFxStore.getState().replaceScene(fx.scene);
      return;
    }
  }
  const key = `${projectId}:${boardId}`;
  const session = sessions.get(key);
  if (session) {
    sessions.set(key, { ...session, past: [...session.past.slice(-99), previous.scene], future: [] });
  }
}

function loadFxBoard(board:InfinityBoard) {
  loading=true;
  try {
    const projectId=useXDProjects.getState().activeId;
    useFxStore.getState().hydrateFx(board.fx!);
    const session=sessions.get(`${projectId}:${board.id}`);
    if(session)useFxStore.setState(session);
    useFxAssist.getState().selectThread(projectId,board.id);
    useInfinity.setState({projectId,fxBoardId:board.id});
  } finally {loading=false;}
}
export function startInfinityFxTracking() {
  return useFxStore.subscribe((state,previous)=>{if(state.scene!==previous.scene)syncInfinityFx(state.scene);});
}
