import { createRoot } from 'react-dom/client';
import { useState, useEffect } from 'react';
import { mockIPC } from '@tauri-apps/api/mocks';
import { isTauri } from '@tauri-apps/api/core';
import { FxEditor } from '@/apps/xdesign/fx/FxEditor';
import { FX_PRESETS, buildPreset } from '@/apps/xdesign/fx/fxPresets';
import { snapshotFxDoc, useFxStore } from '@/apps/xdesign/fx/fxStore';
import { defaultParams, emptyScene } from '@/apps/xdesign/fx/fxModel';
import { fxEffect } from '@/apps/xdesign/fx/fxRegistry';
import { FX_DEMO_IMAGE } from '@/apps/xdesign/fx/fxDemoScene';
import { useThemeStore } from '@/store/themeStore';
import { useThemeColors } from '@/store/themeColorsStore';
import '@fontsource/space-grotesk/400.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/jetbrains-mono/400.css';
import '@/styles/tokens.css';
import '@/styles/themes.css';
import '@/styles/lightThemes.css';
import '@/styles/sharpChrome.css';
import '@/styles.css';
if (!import.meta.env.DEV) throw new Error('FX review is development-only.');
// Review storage and renderer checks must start with one current store after HMR.
if(import.meta.hot)import.meta.hot.accept(()=>window.location.reload());
if (!isTauri()) mockIPC(command => {
  if(command==='plugin:sql|load')return 'fx-in-memory-review';
  if(command==='plugin:sql|select')return [];
  if(command==='plugin:sql|execute')return [0,0];
  throw new Error(`Native action unavailable in this review: ${command}`);
}, {shouldMockEvents:true});
useThemeStore.getState().hydrate('liquid');
useThemeColors.getState().update('liquid', {accent:'#fffc41'}, false);
const requested=fxEffect(new URLSearchParams(location.search).get('effect')??'');
const showNebulaAlone=requested?.id==='nebula3';
const scene=requested?{...emptyScene(),...(showNebulaAlone?{background:'#06080b'}:{}),width:1440,height:900,layers:[
  {id:'review-source',effectId:'srcImage',name:'Orion calibration',opacity:1,hidden:showNebulaAlone,params:{...defaultParams(fxEffect('srcImage')!),file:FX_DEMO_IMAGE}},
  {id:'review-effect',effectId:requested.id,name:requested.label,opacity:1,blend:requested.defaultBlend,params:defaultParams(requested)},
]}:buildPreset(FX_PRESETS.find(p=>p.id==='pearl-study')!);
if(!requested)scene.layers[0]!.keyframes={shape:[{t:0,v:1,ease:'inOut'},{t:.5,v:2,ease:'inOut'},{t:.99,v:1,ease:'inOut'}]};
useFxStore.getState().hydrateFx({scene});
if(requested && ['fluidSimulation','pathDraw','aurora','nebula3','strip3d','noiseFill','interference'].includes(requested.id))useFxStore.getState().selectLayer('review-effect');
Object.assign(window, {__fxReview: {store:useFxStore}});
const reviewErrors:string[]=[];
window.addEventListener('error',e=>reviewErrors.push(e.message));
window.addEventListener('unhandledrejection',e=>reviewErrors.push(String(e.reason)));
const reviewWarn=console.warn;console.warn=(...args)=>{reviewErrors.push(args.map(String).join(' '));reviewWarn(...args);};
function Review(){
  const [diagnostic,setDiagnostic]=useState('');
  useEffect(()=>{const timer=setInterval(()=>{const canvas=document.querySelector('canvas');setDiagnostic(`${document.hidden?'Hidden':'Visible'} · canvas ${canvas?.width}×${canvas?.height}${reviewErrors.length?' · '+reviewErrors.slice(-2).join(' | '):''}`);},1500);return()=>clearInterval(timer);},[]);
  const [status,setStatus]=useState('');
  const [busy,setBusy]=useState(false);
  async function validateCatalogue(){
    setBusy(true);setStatus('Checking native effect rendering…');
    try{
      const [{FX_EFFECTS},{defaultParams,emptyScene},{createCompositor},{rasterizeSource}]=await Promise.all([import('@/apps/xdesign/fx/fxRegistry'),import('@/apps/xdesign/fx/fxModel'),import('@/apps/xdesign/fx/compositor'),import('@/apps/xdesign/fx/fxRaster')]);
      const canvas=document.createElement('canvas'),comp=createCompositor(canvas,{preserveDrawingBuffer:true});if(!comp)throw new Error('WebGL2 unavailable');
      const source=document.createElement('canvas');source.width=160;source.height=90;const ctx=source.getContext('2d')!;const g=ctx.createLinearGradient(0,0,160,90);g.addColorStop(0,'#09051f');g.addColorStop(1,'#ffd199');ctx.fillStyle=g;ctx.fillRect(0,0,160,90);ctx.fillStyle='#ffffff';ctx.fillRect(55,25,25,30);
      const errors:string[]=[],gl=canvas.getContext('webgl2')!;let count=0;
      try{for(const spec of FX_EFFECTS.filter(s=>s.id!=='group')){
        const l={id:'native-check',effectId:spec.id,name:spec.label,opacity:1,params:defaultParams(spec)},base={id:'native-source',effectId:'srcImage',name:'Source',opacity:1,params:{file:source.toDataURL()}};
        setStatus(`Checking native effect rendering… ${count+1}/${FX_EFFECTS.length-1} · ${spec.label}`);
        if(l.effectId==='srcImage')l.params.file=source.toDataURL();
        if(l.effectId==='srcSVG')l.params.svg='<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><circle cx="80" cy="45" r="30" fill="white"/></svg>';
        comp.updateSource(base.id,source);const aux=await Promise.race([rasterizeSource(l,160,90),new Promise<null>(resolve=>setTimeout(()=>resolve(null),5000))]);if(aux)comp.updateSource(l.id,aux);
        const warnings=reviewErrors.length;for(let i=0;i<3;i++)comp.render({...emptyScene(),width:160,height:90,dpi:1,layers:[base,l]},{time:i/60,mouse:[.5,.5],delta:1/60},160,90);
        const error=gl.getError();if(error||reviewErrors.length>warnings)errors.push(`${spec.id}:${error||'compile'}`);count++;
        await new Promise<void>(resolve=>setTimeout(resolve,0));
      }}finally{comp.dispose();gl.getExtension('WEBGL_lose_context')?.loseContext();}
      setStatus(`Native catalogue: ${count} checked · ${errors.length?errors.join(', '):'no GL or shader errors'}`);
    }catch(e){setStatus(String(e));}finally{setBusy(false);}
  }
  async function reviewStorage(save:boolean){
    setBusy(true);
    try {
      const {saveFxDoc,loadFxDoc}=await import('@/apps/xdesign/projectsStore');
      if(save){await saveFxDoc('fidelity-review',snapshotFxDoc());setStatus('QA scene saved to native project storage');}
      else {const doc=await loadFxDoc('fidelity-review');if(!doc)throw new Error('Save a QA scene first');useFxStore.getState().hydrateFx(doc);setStatus('QA scene reopened from native project storage');}
    }catch(error){setStatus(String(error));}
    finally{setBusy(false);}
  }
  const buttonStyle={border:'1px solid var(--work-line)',borderRadius:'var(--r-md)',padding:'4px 10px',background:'var(--bg-2)',color:'var(--t-primary)'};
  return <main className="xd-root" style={{height:'100%',display:'flex',flexDirection:'column'}}><header style={{minHeight:42,flexShrink:0,display:'flex',gap:12,alignItems:'center',padding:'0 16px',borderBottom:'1px solid var(--work-line)',fontSize:11,color:'var(--t-secondary)',background:'var(--bg-1)'}}><strong style={{color:'var(--t-primary)',fontWeight:500}}>Orion Studio / XDesign</strong><span>{status||'FX builder · isolated review'}</span><div style={{flex:1}}/><button style={buttonStyle} onClick={()=>location.assign('/')}>Open Studio</button>{isTauri()&&<><button style={buttonStyle} disabled={busy} onClick={()=>void validateCatalogue()}>Validate catalogue</button><button style={buttonStyle} disabled={busy} onClick={()=>void reviewStorage(true)}>Save QA scene</button><button style={buttonStyle} disabled={busy} onClick={()=>void reviewStorage(false)}>Reopen QA scene</button></>}<button style={buttonStyle} onClick={()=>useThemeStore.getState().hydrate(document.documentElement.dataset.colorMode==='light'?'liquid':'ivory-keep')}>Light / dark</button></header><FxEditor/>{diagnostic&&<output style={{fontSize:10,whiteSpace:'pre-wrap',flexShrink:0,padding:'3px 16px'}}>{diagnostic}</output>}</main>
}
createRoot(document.getElementById('root')!).render(<Review/>);
