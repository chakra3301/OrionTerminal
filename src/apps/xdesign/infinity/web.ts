import type { FxScene } from "../fx/fxModel";
import { buildEmbedHtml } from "../fx/fxExport";
import { prepareFxEmbed } from "../fx/fxPortable";
import { useHtmlArtifact } from "../htmlArtifactStore";
import { useXDesign } from "../store";
import { useXDProjects } from "../projectsStore";
import { trackXDesignActivity } from "../runtimeActivity";
import { artifactKind } from "./model";
import { saveInfinityArtifact } from "./runtime";

export function composeFxIntoWebsite(html:string|null, embed:string, id:string, name:string, scene:FxScene):string {
  const document=new DOMParser().parseFromString(html??"<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'><title>Infinity website</title></head><body style='margin:0'></body></html>","text/html");
  const source=new DOMParser().parseFromString(embed,"text/html");
  const canvas=source.querySelector("canvas");
  if(!canvas)throw new Error("The FX embed has no canvas.");
  const canvasId=`orion-fx-${id.replace(/[^a-z0-9_-]/gi,"")}`;
  canvas.id=canvasId;canvas.style.cssText="display:block;width:100%;height:100%;touch-action:pan-y";
  const section=document.createElement("section");section.dataset.orionFxBoard=id;section.setAttribute("aria-label",name);
  section.style.cssText=`position:relative;width:100%;aspect-ratio:${scene.width}/${scene.height};overflow:hidden`;
  // Keep this board’s portable fonts with the board so that replacing it
  // removes outdated faces without copying the player’s page-level styles.
  const fonts = source.querySelector("style[data-orion-fx-fonts]");
  if (fonts) section.append(document.importNode(fonts, true));
  section.append(document.importNode(canvas,true));
  for(const original of source.querySelectorAll("script")) {
    const script=document.createElement("script");
    script.textContent=(original.textContent??"").replaceAll('document.getElementById("fx")',`document.getElementById(${JSON.stringify(canvasId)})`).replaceAll("window.__FX_DATA__",`document.getElementById(${JSON.stringify(canvasId)}).__FX_DATA__`);
    section.append(script);
  }
  const existing=Array.from(document.querySelectorAll("[data-orion-fx-board]")).find(el=>el.getAttribute("data-orion-fx-board")===id);
  if(existing)existing.replaceWith(section);else document.body.prepend(section);
  return `<!doctype html>\n${document.documentElement.outerHTML}`;
}

export async function useInfinityFxInWebsite(id:string, websiteId="web"):Promise<void> {
  await trackXDesignActivity("canvas-export","Wait for the FX scene to finish packaging before changing projects.",async()=>{
    const projectId=useXDProjects.getState().activeId;
    const currentBoard=(boardId:string)=>useXDesign.getState().infinity?.boards.find(board=>board.id===boardId);
    const board=currentBoard(id),website=currentBoard(websiteId),primary=website?.kind==="web";
    const artifact=useHtmlArtifact.getState();
    const original=primary?artifact.html:website?.artifact?.html;
    if(!board?.fx||!projectId)throw new Error("Choose an FX board in the current project.");
    if(primary?artifact.projectId!==projectId:!original||artifactKind(original)!=="Website")throw new Error("Choose a website in the current project.");
    const scene=board.fx.scene;
    const {sources,resources}=await prepareFxEmbed(scene);
    const latestHtml=primary?useHtmlArtifact.getState().html:currentBoard(websiteId)?.artifact?.html;
    if(useXDProjects.getState().activeId!==projectId||!currentBoard(websiteId)||latestHtml!==original||currentBoard(id)?.fx?.scene!==scene)throw new Error("The project changed while packaging. Try again with the current scene.");
    const html=composeFxIntoWebsite(original??null,buildEmbedHtml(scene,sources,board.name,resources),id,board.name,scene);
    const saved=primary
      ? useHtmlArtifact.getState().setArtifact(html,original?artifact.title:"Infinity website",projectId)
      : saveInfinityArtifact(projectId,websiteId,html);
    if(!saved)throw new Error("The FX scene could not be added to the website.");
    if(primary)useHtmlArtifact.getState().close();
  });
}
