import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db",()=>{
  const data=new Map<string,unknown>();
  return {getAppState:vi.fn(async(key:string)=>data.get(key)??null),setAppState:vi.fn(async(key:string,value:unknown)=>{data.set(key,structuredClone(value));}),setXDesignStateAtomic:vi.fn(async(writes:{key:string;value:unknown}[])=>{for(const w of writes)data.set(w.key,structuredClone(w.value));})};
});
vi.mock("../projectPreview",()=>({settlePreview:vi.fn(async()=>{}),deleteProjectPreview:vi.fn(async()=>{})}));
import { useXDesign } from "../store";
import { emptyDoc, flushActive, loadDoc, useXDProjects, validateDesignDoc } from "../projectsStore";
import { useFxStore } from "../fx/fxStore";
import { useFxAssist } from "../fx/fxAssist";
import { useHtmlArtifact } from "../htmlArtifactStore";
import { emptyInfinity, zoomInfinity, nextBoardRect, dragBoardRect, validateInfinity } from "./model";
import { commitBoardLayout, removeInfinityBoard, syncPhotoBoards, addInfinityFx, applyInfinityBoardActions, bringArtifactIntoInfinity, checkpointInfinity, closeInfinityEditor, currentInfinityFx, editInfinityHere, enableInfinity, ensureInfinityFxTarget, focusInfinity, infinityHistory, patchInfinityBoard, saveInfinityArtifact, startInfinityFxTracking, useInfinity } from "./runtime";
import { composeFxIntoWebsite, useInfinityFxInWebsite } from "./web";
import { beginXDesignActivity, clearXDesignActivities } from "../runtimeActivity";

let stop:()=>void;
beforeEach(()=>{
  clearXDesignActivities();useFxAssist.getState().selectThread(null);useXDesign.getState().hydrate(emptyDoc());
  useXDProjects.setState({ready:true,transitioning:false,activeId:"infinity-test",registry:[{id:"infinity-test",name:"Infinity",createdAt:1,updatedAt:1}],openTabs:["infinity-test"]});
  useHtmlArtifact.getState().setProject("infinity-test");
  enableInfinity();stop=startInfinityFxTracking();
});
afterEach(()=>{stop();clearXDesignActivities();});

describe("Infinity board geometry", () => {
  it("reuses unoccupied grid positions and leaves room for labels around large boards", () => {
    const first = addInfinityFx();
    const second = addInfinityFx();
    removeInfinityBoard(first);
    const third = addInfinityFx();
    const boards = useXDesign.getState().infinity!.boards;
    expect(boards.find(b => b.id === second)).toMatchObject({x:800,y:580});
    expect(boards.find(b => b.id === third)).toMatchObject({x:0,y:580});
    expect(nextBoardRect([{x:0,y:-10,w:1600,h:1600}])).toMatchObject({x:0,y:1740});
    expect(nextBoardRect([{x:0,y:0,w:720,h:1e7}])).toMatchObject({x:800,y:0});
    expect(nextBoardRect(boards, {x:123,y:456,w:240,h:100})).toEqual({x:123,y:456,w:240,h:100});
  });

  it("keeps constrained moves on axis and constrained sizes in proportion within save limits", () => {
    const rect = {x:0,y:0,w:720,h:480};
    expect(dragBoardRect(rect, -19, 11, false, true)).toMatchObject({x:-19,y:0});
    expect(dragBoardRect(rect, 2, 30, false, true)).toMatchObject({x:0,y:30});
    expect(dragBoardRect(rect, 2e7, -2e7, false, false)).toMatchObject({x:1e7,y:-1e7});
    expect(dragBoardRect(rect, -800, -600, true, false)).toMatchObject({w:120,h:80});
    for (const [dx,dy] of [[-400,200], [100,100],[2e7,1e7],[-2e7,-1e7]] as const) {
      const next = dragBoardRect(rect,dx,dy,true,true);
      expect(next.w/next.h).toBeCloseTo(1.5);
      expect(()=>validateInfinity({...emptyInfinity(),boards:[{...emptyInfinity().boards[0]!,...next}]})).not.toThrow();
    }
  });

  it("writes only changed layouts, ignores stale edits and retains the camera through undo", () => {
    const before = useXDesign.getState().infinity!;
    const web = before.boards[1]!;
    commitBoardLayout(web,{x:web.x,name:web.name});
    expect(useInfinity.getState().past).toHaveLength(0);
    commitBoardLayout(web,{x:24.125});
    commitBoardLayout(web,{x:55});
    expect(useInfinity.getState().past).toHaveLength(1);
    const camera = {x:99,y:98,zoom:1.234};
    useXDesign.setState({infinity:{...useXDesign.getState().infinity!,viewport:camera}});
    infinityHistory();
    const restored = useXDesign.getState().infinity!;
    expect(restored.viewport).toEqual(camera);
    expect(restored.boards[1]?.x).toEqual(web.x);
    commitBoardLayout(restored.boards[1]!,{x:web.x});
    expect(useInfinity.getState().future).toHaveLength(1);
    infinityHistory(true);
    expect(useXDesign.getState().infinity!.boards[1]?.x).toEqual(24.125);
  });

  it("stops attaching images at the board cap without triggering a store loop", () => {
    const image = {id:"photo",version:"1",name:"Sample",width:128,height:128,previewWidth:128,
      previewHeight:128,bundlePath:"sample",previewPath:"sample.png",originalPath:null};
    const base = emptyInfinity();
    const boards = [...base.boards, ...Array.from({length:253},(_,i)=>({...base.boards[1]!,id:String(i),y:580+i*580}))];
    useXDesign.setState({infinity:{...base,boards},photoDocuments:{photo:image,second:{...image,id:"second"}}});
    syncPhotoBoards();
    const full = useXDesign.getState().infinity!;
    expect(full.boards).toHaveLength(256);
    expect(full.boards.at(-1)).toMatchObject({photoId:"photo",x:0,y:580});
    syncPhotoBoards();
    expect(useXDesign.getState().infinity).toBe(full);
  });
});

describe("Infinity project integration",()=>{
  it("lets Design Partner arrange and open boards with one layout Undo", async () => {
    const existing = addInfinityFx(undefined, "Original");
    const owner = "infinity-test";
    const active = () => {};
    const { results } = await applyInfinityBoardActions(owner, [
      { action: "updateBoard", id: existing, name: "Moved", x: 140, w: 480 },
      { action: "addFxBoard", name: "Hero", x: 900, h: 360 },
    ], active);
    const hero = results[1]!.id!;
    expect(useXDesign.getState().infinity?.boards.find(board => board.id === existing)).toMatchObject({ name: "Moved", x: 140, w: 480 });
    expect(useInfinity.getState().selectedId).toBe(hero);
    await applyInfinityBoardActions(owner, [{ action: "focusBoard", id: hero }], active);
    expect(currentInfinityFx()?.fx?.scene.layers[0]?.effectId).toBe("gradient");
    await applyInfinityBoardActions(owner, [{ action: "focusBoard", id: null }], active);
    expect(useInfinity.getState().focusId).toBeNull();
    infinityHistory();
    await flushActive();
    const boards = (await loadDoc(owner))?.infinity?.boards;
    expect(boards?.some(board => board.id === hero)).toBe(false);
    expect(boards?.find(board => board.id === existing)).toMatchObject({ name: "Original", w: 720 });
    expect(useInfinity.getState().selectedId).toBeNull();
  });

  it("rejects stale, mixed and invalid edits before updating any board", async () => {
    const id = addInfinityFx();
    const old = useXDesign.getState().infinity;
    const move = { action: "updateBoard", id, x: 500 };
    await expect(applyInfinityBoardActions("old-project", [move], () => {})).rejects.toThrow("current Infinity project");
    await expect(applyInfinityBoardActions("infinity-test", [move, { action: "rename" }], () => {})).rejects.toThrow("separately");
    await expect(applyInfinityBoardActions("infinity-test", [move, { action: "updateBoard", id, w: 1 }], () => {})).rejects.toThrow("Invalid board w");
    await expect(applyInfinityBoardActions("infinity-test", [move], () => { throw new Error("Stopped"); })).rejects.toThrow("Stopped");
    expect(useXDesign.getState().infinity).toBe(old);
  });

  it("keeps independent FX histories and scenes in one persisted project",async()=>{
    const a=addInfinityFx(),b=addInfinityFx(undefined,"Second scene");
    await focusInfinity(a);useFxStore.getState().addLayer("nebula");
    await focusInfinity(b);useFxStore.getState().addLayer("gradient");
    await focusInfinity(a);
    expect(useFxStore.getState().scene.layers.at(-1)?.effectId).toBe("nebula");
    expect(useFxStore.getState().past).toHaveLength(1);
    useFxStore.getState().undo();expect(currentInfinityFx()?.fx?.scene.layers).toHaveLength(1);
    useFxStore.getState().redo();
    await flushActive();const saved=await loadDoc("infinity-test");
    expect(saved?.infinity?.boards.filter(b=>b.kind==="fx").map(b=>b.fx?.scene.layers.at(-1)?.effectId)).toEqual(["nebula","gradient"]);
    useXDesign.getState().hydrate(saved);
    expect(useXDesign.getState().infinity).toEqual(saved?.infinity);
  });
  it("targets the selected FX board without opening a new project or leaving the overview",async()=>{
    addInfinityFx();const second=addInfinityFx(undefined,"Selected");
    await ensureInfinityFxTarget();useFxStore.getState().addLayer("gradient");
    expect(currentInfinityFx()?.id).toBe(second);
    expect(useInfinity.getState().focusId).toBeNull();
    expect(useXDProjects.getState().activeId).toBe("infinity-test");
    expect(useXDProjects.getState().registry).toHaveLength(1);
    expect(currentInfinityFx()?.fx?.scene.layers).toHaveLength(2);
  });
  it("does not send scene edits to another project during a project switch",async()=>{
    const id=addInfinityFx();await focusInfinity(id);
    const before=useXDesign.getState().infinity;
    useXDProjects.setState({activeId:"different-project"});useFxStore.getState().addLayer("gradient");
    expect(useXDesign.getState().infinity).toBe(before);
  });
  it("retargets subsequent AI edits when another FX board is selected",async()=>{
    const first=addInfinityFx(),second=addInfinityFx();
    useInfinity.setState({selectedId:first});await ensureInfinityFxTarget();
    useFxStore.getState().addLayer("nebula");
    useInfinity.setState({selectedId:second});await ensureInfinityFxTarget();
    useFxStore.getState().addLayer("gradient");
    expect(currentInfinityFx()?.id).toBe(second);
    useInfinity.setState({selectedId:first});await ensureInfinityFxTarget();
    expect(useFxStore.getState().scene.layers.at(-1)?.effectId).toBe("nebula");
    expect(useFxStore.getState().past).toHaveLength(1);
  });
  it("keeps the FX agent on the open inline scene when another board is selected",async()=>{
    const first=addInfinityFx(),second=addInfinityFx();
    await editInfinityHere(first);
    useInfinity.setState({selectedId:second});
    await ensureInfinityFxTarget();
    expect(currentInfinityFx()?.id).toBe(first);
    closeInfinityEditor();
    await ensureInfinityFxTarget();
    expect(currentInfinityFx()?.id).toBe(second);
  });
  it("saves imported HTML instances separately from the composition website",async()=>{
    const owner="infinity-test";
    useHtmlArtifact.getState().setArtifact("<main>My website</main>","My website",owner);
    const id=await bringArtifactIntoInfinity({name:"Deck.html",size:40,text:async()=>'<section class="slide">First slide</section>'} as File);
    checkpointInfinity();patchInfinityBoard(id,{x:999});
    expect(saveInfinityArtifact("another-project",id,"<h1>Wrong project</h1>")).toBe(false);
    expect(saveInfinityArtifact(owner,id,'<section class="slide">Edited slide</section>')).toBe(true);
    infinityHistory();
    await flushActive();
    const saved=await loadDoc(owner);
    expect(saved?.infinity?.boards.find(b=>b.id===id)).toMatchObject({kind:"artifact",name:"Deck",x:0,artifact:{html:'<section class="slide">Edited slide</section>'}});
    expect(saved?.htmlArtifact?.html).toBe("<main>My website</main>");
  });
  it("undoes board layout without undoing later focused FX edits",async()=>{
    const id=addInfinityFx();checkpointInfinity();patchInfinityBoard(id,{x:999});
    await focusInfinity(id);useFxStore.getState().addLayer("gradient");
    infinityHistory();
    const board=useXDesign.getState().infinity!.boards.find(b=>b.id===id)!;
    expect(board.x).not.toBe(999);expect(board.fx?.scene.layers).toHaveLength(2);
  });
  it("blocks focus changes during active image or AI operations",async()=>{
    const id=addInfinityFx();const end=beginXDesignActivity("photo-operation","Wait for the image operation before disabling the plugin");
    await expect(focusInfinity(id)).rejects.toThrow("image operation");end();
    expect(useInfinity.getState().focusId).toBeNull();
  });
  it("rejects future or corrupt canvas data and missing image references",()=>{
    const doc={...emptyDoc(),infinity:emptyInfinity()};
    expect(()=>validateDesignDoc({...doc,infinity:{...doc.infinity,version:2} as never})).toThrow("Infinity");
    expect(()=>validateDesignDoc({...doc,infinity:{...doc.infinity,boards:[...doc.infinity.boards,doc.infinity.boards[0]!]}})).toThrow("Infinity");
    expect(()=>validateDesignDoc({...doc,infinity:{...doc.infinity,boards:[{id:"bad",kind:"image",name:"Photo",x:0,y:0,w:500,h:500,photoId:"missing"}]}})).toThrow("image document is missing");
  });
  it("keeps the cursor point stationary when zooming",()=>{
    const vp={x:80,y:100,zoom:.5},point={x:500,y:300},next=zoomInfinity(vp,2,point);
    expect((point.x-next.x)/next.zoom).toBe((point.x-vp.x)/vp.zoom);
    expect((point.y-next.y)/next.zoom).toBe((point.y-vp.y)/vp.zoom);
  });
  it("inserts and updates one actual FX embed while preserving the website and other scenes",()=>{
    const scene=useFxStore.getState().scene;
    const embed='<html><body><canvas id="fx"></canvas><script>window.__FX_DATA__={};</script><script>const canvas=document.getElementById("fx");const D=window.__FX_DATA__;</script></body></html>';
    const original='<html><body><h1>Keep my website</h1><section data-orion-fx-board="other">Other scene</section></body></html>';
    const first=composeFxIntoWebsite(original,embed,"one","Hero",scene);
    const second=composeFxIntoWebsite(first,embed,"one","Updated hero",scene);
    const parsed=new DOMParser().parseFromString(second,"text/html");
    expect(parsed.querySelector("h1")?.textContent).toBe("Keep my website");
    expect(parsed.querySelectorAll('[data-orion-fx-board="one"]')).toHaveLength(1);
    expect(parsed.querySelector('[data-orion-fx-board="other"]')?.textContent).toBe("Other scene");
    expect(second).toContain('document.getElementById("orion-fx-one").__FX_DATA__');
    expect(second).not.toContain('getElementById("fx")');
  });
  it("replaces embedded fonts with the board and leaves page styles alone", () => {
    const scene = useFxStore.getState().scene;
    const player = (font: string) => `<style data-orion-fx-fonts>@font-face { font-family: ${font} }</style>
      <style>body { display: grid }</style><canvas id="fx"></canvas>`;
    const first = composeFxIntoWebsite("<h1>Existing</h1>", player("Tektur"), "one", "Hero", scene);
    expect(first).toContain("Tektur");
    const next = composeFxIntoWebsite(first, player("Marcellus"), "one", "Update", scene);
    expect(next).toContain("Marcellus");
    expect(next).not.toContain("Tektur");
    expect(next).not.toContain("display: grid");
    expect(next.match(/data-orion-fx-fonts/g)).toHaveLength(1);
  });
  it("inserts FX into the chosen website instance and leaves the main website untouched",async()=>{
    const main="<main>Main site</main>";
    useHtmlArtifact.getState().setArtifact(main,"Main","infinity-test");
    const site=await bringArtifactIntoInfinity({name:"Second site.html",size:22,text:async()=>"<h1>Second site</h1>"} as File);
    const deck=await bringArtifactIntoInfinity({name:"Deck.html",size:37,text:async()=>'<section class="slide">Deck</section>'} as File);
    const fx=addInfinityFx();
    await expect(useInfinityFxInWebsite(fx,deck)).rejects.toThrow("Choose a website");
    await useInfinityFxInWebsite(fx,site);
    await useInfinityFxInWebsite(fx,site);
    const html=useXDesign.getState().infinity?.boards.find(b=>b.id===site)?.artifact?.html??"";
    const document=new DOMParser().parseFromString(html,"text/html");
    expect(document.querySelectorAll("[data-orion-fx-board]")).toHaveLength(1);
    expect(document.querySelector("h1")?.textContent).toBe("Second site");
    expect(useHtmlArtifact.getState().html).toBe(main);
  });
});
