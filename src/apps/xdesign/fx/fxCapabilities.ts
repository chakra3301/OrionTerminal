import { invoke, isTauri } from "@tauri-apps/api/core";
import { FX_TOOLS } from "./fxAgentTools";

export function validateFxCapabilities(value:unknown):void {
  const tools=value as {version?:unknown;tools?:unknown}|null;
  if(tools?.version!==1||!Array.isArray(tools.tools))throw new Error("The desktop FX connector needs updating. Rebuild and restart Orion Studio to enable the current FX tools.");
  const available=tools.tools;
  const missing=FX_TOOLS.filter(t=>!available.includes(`orion_${t.name}`));
  if(missing.length)throw new Error(`The running desktop connector is missing ${missing.map(t=>t.name.replace("fx_","")).join(", ")}. Rebuild and restart Orion Studio before retrying; the scene has not been changed.`);
}

export async function checkFxCapabilities():Promise<void> {
  if(!isTauri())return;
  let value:unknown;
  try {value=await invoke("xdesign_fx_capabilities");}
  catch {throw new Error("The running desktop connector predates the FX tool check. Rebuild and restart Orion Studio to enable responsive editing and visual-preview tools.");}
  validateFxCapabilities(value);
}
