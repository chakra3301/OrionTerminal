import fs from "node:fs";
import { ALL_TOOLS } from "@open-pencil/core/tools";

const folder="docs/architecture/xdesign";
const read=file=>fs.readFileSync(file,"utf8");
const photo=JSON.parse(read(`${folder}/photocraft-commands.json`));
const pencil=JSON.parse(read(`${folder}/open-pencil-tools.json`));
const native=read("src-tauri/src/xdesign_photo.rs"),runtime=read("src/apps/xdesign/pencil/runtime.ts");
if(!read("src-tauri/Cargo.toml").includes(`rev = "${photo.revision}"`))throw new Error("Refresh the PhotoCraft catalog for this revision");
if(JSON.parse(read("node_modules/@open-pencil/core/package.json")).version!==pencil.packageVersion)throw new Error("Refresh the OpenPencil catalog for this package version");
const supported=native.slice(native.indexOf("fn command_supported(")).split(/\n(?:#\[tauri::command\]|(?:pub )?(?:async )?fn )/)[0];
const lists=[...supported.matchAll(/\[([^\[\]]+)\]\s*\.(?:contains|iter)\(/g)].map(match=>
  [...match[1].matchAll(/"([^"]+)"|(\w+)::COMMAND/g)].map(([,id,module])=>{
    if(id)return id;
    const command=read(`src-tauri/src/xdesign_photo_${module}.rs`).match(/const COMMAND:\s*&str\s*=\s*"([^"]+)"/);
    if(!command)throw new Error(`Unresolved image command in ${module}`);
    return command[1];
  }));
if(lists.length!==4||lists.some(ids=>!ids.length))throw new Error("Update the command-dispatch audit parser for the new native guard");
const [blocked,prefixes,...allowed]=lists,extra=allowed.flat();
const workspaceChannels=new Set(["channel.split","channel.merge"]);
const clipboardSource=read("src-tauri/src/xdesign_photo_clipboard.rs");
const clipboardCommands=[...clipboardSource.match(/const COMMANDS: [^=]+ = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)].map(match=>match[1]);
const clipboardAdapters=new Set(clipboardCommands);
const dispatch=id=>workspaceChannels.has(id)||clipboardAdapters.has(id)||!blocked.includes(id)&&(prefixes.some(prefix=>id.startsWith(prefix))||extra.includes(id));
const explicitExcluded=runtime.match(/!\[(.*?)\]\.includes\(t\.name\)/);
if(!runtime.includes("export const designTools=ALL_TOOLS.filter(t=>!t.capabilities.some("))throw new Error("Update the design tool audit parser for the new access policy");
const exclusions=explicitExcluded?[...explicitExcluded[1].matchAll(/"([^"]+)"/g)].map(m=>m[1]):[];
const forbiddenCaps=["filesystem:read","filesystem:write","network:access","code:execute"];
const scriptAdapters=new Set(runtime.includes('export const ISOLATED_SCRIPT_TOOLS=["eval"]')?["eval"]:[]);
const assetDeclaration=runtime.match(/export const REMOTE_ASSET_TOOLS=\[(.*?)\]/);
const assetAdapters=new Set(assetDeclaration?[...assetDeclaration[1].matchAll(/"([^"]+)"/g)].map(match=>match[1]):[]);
const hostAdapters=new Set([...scriptAdapters,...assetAdapters]);
const testedTools=new Set(["create_shape","create_collection","create_variable","set_variable","import_svg","query_nodes","render","list_libraries","insert_library_component","eval","fetch_icons","insert_icon","search_icons","stock_photo"]);
const nativeModules=["styles","smart","tools","preview","view","cache","content","tiles","stroke","adjust","channels","channel_bands","channel_workspace","display","storage","history","prepared","selection_preview","selection_brush","profiles","color_views","color_settings","color_import","clipboard","clipboard_planes","color_conversion","straighten","perspective_crop","magnetic"].map(name=>read(`src-tauri/src/xdesign_photo_${name}.rs`));
const nativeTests=[native,...nativeModules].map(source=>source.slice(source.indexOf("#[cfg(test)]"))).join("\n");
const testedPhoto=new Set([...nativeTests.matchAll(/\.execute\s*\(\s*"([^"]+)"/g)].map(m=>m[1]));
for(const match of nativeTests.matchAll(/\bcolor_command\s*\(\s*[^,]+,\s*[^,]+,\s*"([^"]+)"/g))testedPhoto.add(match[1]);
for(const match of nativeTests.matchAll(/\bselection_workspace_reopen\s*\(\s*"([^"]+)"/g))testedPhoto.add(match[1]);
const profileSource=read("src-tauri/src/xdesign_photo_profiles.rs"),profileTests=profileSource.slice(profileSource.indexOf("#[cfg(test)]"));
for(const match of profileTests.matchAll(/\bexecute\s*\(\s*&mut\s+\w+\s*,\s*"([^"]+)"/g))if(["edit.assignProfile","edit.convertToProfile","edit.profileInfo"].includes(match[1]))testedPhoto.add(match[1]);
const colorViewSource=read("src-tauri/src/xdesign_photo_color_views.rs"),colorViewTests=colorViewSource.slice(colorViewSource.indexOf("#[cfg(test)]"));
const colorViewCommands=[...colorViewSource.match(/const COMMANDS: [^=]+ = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)].map(match=>match[1]);
for(const match of colorViewTests.matchAll(/\bcommand\s*\(\s*&mut\s+\w+\s*,\s*"([^"]+)"/g))if(colorViewCommands.includes(match[1]))testedPhoto.add(match[1]);
if(colorViewTests.includes('COMMANDS.iter().filter(|id|id.starts_with("view.proofSetup."))'))for(const id of colorViewCommands.filter(id=>id.startsWith("view.proofSetup.")))testedPhoto.add(id);
const clipboardTests=clipboardSource.slice(clipboardSource.indexOf("#[cfg(test)]"),clipboardSource.indexOf("fn clipboard_invalid_parameters"));
for(const match of clipboardTests.matchAll(/\b(?:copy|paste)\s*\(\s*&mut\s+\w+\s*,(?:\s*&\w+\s*,)?\s*"([^"]+)"/g))if(clipboardAdapters.has(match[1]))testedPhoto.add(match[1]);
for(const match of clipboardTests.matchAll(/for (?:command|\(command,\s*choice\)) in \[([\s\S]*?)\]/g))for(const id of match[1].matchAll(/"([^"]+)"/g))if(clipboardAdapters.has(id[1]))testedPhoto.add(id[1]);
for(const name of ["brightnessContrast","levels","curves","exposure","vibrance","hueSaturation","blackWhite","colorBalance","photoFilter","channelMixer","gradientMap","selectiveColor","colorLookup","invert","posterize","threshold"]){testedPhoto.add(`layer.newAdjustmentLayer.${name}`);testedPhoto.add(`image.adjustments.${name}`);}
for(const name of ["filter.cameraRaw","filter.liquify","edit.puppetWarp","edit.perspectiveWarp","edit.transform.warp","type.warpText","filter.blur.gaussianBlur","filter.blur.motionBlur","filter.sharpen.unsharpMask","filter.noise.addNoise","filter.pixelate.mosaic","filter.distort.twirl","paint.mixerBrush","paint.colorReplacement","paint.cloneStamp","paint.healingBrush","paint.spotHealing","paint.dodge","paint.burn","paint.sponge","paint.blur","paint.sharpen","paint.smudge"])testedPhoto.add(name);
for(const name of ["image.applyImage","image.calculations","select.loadSelection","channel.split","channel.merge"])testedPhoto.add(name);
const photoDir="src/apps/xdesign/photo",controls=read(`${photoDir}/controls.ts`);
const studio=fs.readdirSync(photoDir).filter(file=>/\.tsx?$/.test(file)&&!/\.(test|spec)\./.test(file))
  .map(file=>read(`${photoDir}/${file}`)).join("\n");
const directPhoto=new Set([...studio.matchAll(/(?<!name=)"((?:paint|select|layer|image|edit|type|channel|view|filter|brush|tools|gradient|style|pattern|shape|tool)\.[A-Za-z0-9.]+)"/g)].map(m=>m[1]));
for(const orientation of ["horizontal","vertical"])directPhoto.add(`type.orientation.${orientation}`);
for(const kind of ["gradient","style","shape","pattern"])directPhoto.add(`${kind}.presets.edit`);
for(const match of controls.matchAll(/id:"([^"]+)"/g)){directPhoto.add(match[1].startsWith("filter.")?match[1]:`layer.newAdjustmentLayer.${match[1]}`);if(!match[1].startsWith("filter."))directPhoto.add(`image.adjustments.${match[1]}`);}
const newImageSource=read(`${photoDir}/runtime.ts`).match(/const NEW_IMAGE_COMMANDS\s*=\s*\[([^\]]+)\]/);
if(!newImageSource||!native.includes("documents::run("))throw new Error("Update the new-document audit parser");
const newImageCommands=JSON.parse(`[${newImageSource[1]}]`);
const adapted={...Object.fromEntries(newImageCommands.map(id=>[id,"new-image-documents"])),...Object.fromEntries(clipboardCommands.map(id=>[id,"shared-image-clipboard"])),"edit.colorSettings":"app-color-settings","color.profileMismatch":"import-color-choice","file.new":"new-image-dialog","file.open":"asset-import","file.save":"immutable-project-autosave","file.saveAs":"image-export-dialog","edit.undo":"shared-project-undo","edit.redo":"shared-project-redo","layer.smartObjects.editContents":"isolated-smart-contents","layer.smartObjects.saveContents":"commit-smart-contents","channel.split":"workspace-channel-images","channel.merge":"workspace-channel-images"};
photo.commands=photo.commands.map(command=>({...command,engineRegistered:true,hostDispatch:dispatch(command.id),integration:adapted[command.id]?"workspace-adapter":dispatch(command.id)?"host-command":"pending",surface:adapted[command.id]??(directPhoto.has(command.id)?"dedicated-controls":dispatch(command.id)?"image-actions-browser":null),verification:testedPhoto.has(command.id)?"native-engine-smoke":"not-run"}));
const styleIds=nativeModules[0].match(/HOST_ADAPTER_IDS: [^=]+ = \[([\s\S]*?)\];/);
if(!styleIds)throw new Error("Update the indexed-style host adapter audit parser");
const layers=read("src-tauri/src/xdesign_photo_layers.rs").split("#[cfg(test)]")[0];
const layerIds=[...layers.matchAll(/json!\(\{\s*"id":\s*"([^"]+)"/g)].map(match=>match[1]);
if(!layerIds.length||!native.includes("commands.extend(layers::catalog())"))throw new Error("Update the layers host adapter audit parser");
const adapterIds=[...styleIds[1].matchAll(/"([^"]+)"/g)].map(match=>match[1]).concat(layerIds);
photo.hostAdapters=adapterIds.map(id=>({id,engineRegistered:false,hostDispatch:true,integration:"orion-host-adapter",surface:"dedicated-controls-and-image-actions",verification:"native-host-adapter-smoke"}));
const knownPhoto=new Set([...photo.commands,...photo.hostAdapters].map(command=>command.id));
for(const id of newImageCommands)if(!knownPhoto.has(id))throw new Error(`Missing document command ${id}`);
// The shape palette chooses a drawing mode. Only the completed geometry becomes a command.
const palette=read("src/apps/xdesign/editorTools.ts").split("export const IMAGE_TOOL_GROUPS")[1];
for(const [,id] of palette.matchAll(/id:\s*"(shape\.\w+)"/g))directPhoto.delete(id);
// Native controls can have dedicated handlers without appearing in the actions browser.
const controlsByModule={
  red_eye:["paint.redEye"],pattern_stamp:["paint.patternStamp"],selection_paint:["select.brush"],
  shape_geometry:["shape.path"],layer_colors:["layer.setColor"],layer_code:["layer.copyCSS","layer.copySVG"],
  magnetic:["select.xdesignMagneticLasso"],perspective_crop:["image.xdesignPerspectiveCrop"],
  mixer_reservoir:["paint.mixerBrush.load","paint.mixerBrush.clean"],brush_library:["brush.presets.newGroup"],symmetry:["paint.symmetrySet"],
};
for(const [module,ids] of Object.entries(controlsByModule)){
  const source=read(`src-tauri/src/xdesign_photo_${module}.rs`).split("#[cfg(test)]")[0];
  if(!native.includes(`${module}::execute(`)&&!native.includes(`${module}::query(`))throw new Error(`Missing native dispatch for ${module}`);
  for(const id of ids){
    if(!dispatch(id)||!source.includes(`"${id}"`))throw new Error(`Missing native image handler for ${id}`);
    knownPhoto.add(id);
  }
}
if(native.includes('command == "image.cropRotated"')&&dispatch("image.cropRotated"))knownPhoto.add("image.cropRotated");
const unknownControls=[...directPhoto].filter(id=>!knownPhoto.has(id)&&!id.endsWith("."));
if(unknownControls.length)throw new Error(`Dedicated image controls refer to unregistered commands: ${unknownControls.join(", ")}`);
pencil.tools=ALL_TOOLS.map(tool=>({name:tool.name,description:tool.description,execution:tool.execution,capabilities:tool.capabilities,availability:tool.availability,integration:hostAdapters.has(tool.name)?"host-tool":tool.capabilities.some(cap=>forbiddenCaps.includes(cap))||exclusions.includes(tool.name)?"pending":"host-tool",surface:scriptAdapters.has(tool.name)?"isolated-script-dialog-and-orion-agent":assetAdapters.has(tool.name)?"resources-dialog-and-orion-agent":tool.capabilities.some(cap=>forbiddenCaps.includes(cap))||exclusions.includes(tool.name)?null:"design-actions-and-orion-agent",verification:testedTools.has(tool.name)?"orion-integration-smoke":"not-run",...(scriptAdapters.has(tool.name)?{limits:"Published figma API on a separate draft in an opaque worker; checked graph and one-step history. Local admission/timeout limits; live browser/native isolation and renderer-dependent APIs remain unverified."}:{}),...(assetAdapters.has(tool.name)?{limits:"Typed bounded native service requests, keychain-only provider credentials, source attribution and atomic document publication. Mocked connected-workflow checks; actual provider/desktop/renderer/export fidelity and aggregate resource acceptance remain unverified."}:{}),...(tool.name==="render"?{limits:"Declarative JSX, data constants and design helpers; no executable JavaScript or implicit remote Icon elements."}:{} )}));
photo.auditNote=pencil.auditNote="Integration records reachability. Smoke tests cover only their stated cases, not full upstream feature parity or visual fidelity. Dedicated control detection is a static inventory, not an end-to-end UI test.";
for(const [name,value] of [["photocraft-commands",photo],["open-pencil-tools",pencil]]){
  const path=`${folder}/${name}.json`,content=JSON.stringify(value,null,2)+"\n";
  if(read(path)===content)continue;
  if(process.argv.includes("--check"))throw new Error(`Refresh ${path} with node scripts/audit-xdesign-coverage.mjs`);
  fs.writeFileSync(path,content);
}
console.log(JSON.stringify({photocraft:{registered:photo.commands.length,orionHostAdapters:photo.hostAdapters.length,hostDispatch:photo.commands.filter(c=>c.hostDispatch).length,workspaceAdapters:photo.commands.filter(c=>c.integration==="workspace-adapter").length,dedicatedControls:photo.commands.filter(c=>c.surface==="dedicated-controls").length,engineSmoke:photo.commands.filter(c=>c.verification==="native-engine-smoke").length},openPencil:{registered:pencil.tools.length,hostTools:pencil.tools.filter(t=>t.integration==="host-tool").length,integrationSmoke:pencil.tools.filter(t=>t.verification==="orion-integration-smoke").length,pending:pencil.tools.filter(t=>t.integration==="pending").map(t=>t.name)}},null,2));
