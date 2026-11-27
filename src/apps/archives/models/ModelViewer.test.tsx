import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
const m=vi.hoisted(()=>({mount:vi.fn(),reset:vi.fn(),wireframe:vi.fn(),rotate:vi.fn(),animation:vi.fn(),playing:vi.fn(),dispose:vi.fn(),callbacks:null as null|{onReady:(info:unknown)=>void;onError:(message:string)=>void}}));
vi.mock('./modelScene',()=>({mountModel:(...args:unknown[])=>m.mount(...args)}));
import ModelViewer from './ModelViewer';
import type { Asset } from '@/store/assetsStore';
const asset:Asset={id:'model',kind:'model',title:'Rosie',originalName:'rosie.glb',filePath:'/owned/rosie.glb',mimeType:'model/gltf-binary',sizeBytes:100,createdAt:1,tags:[],favorite:false};
let host:HTMLDivElement,root:Root;
beforeEach(()=>{(globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;vi.clearAllMocks();m.callbacks=null;host=document.createElement('div');document.body.append(host);root=createRoot(host);m.mount.mockImplementation((_canvas,_src,_format,callbacks)=>{m.callbacks=callbacks;return m;});});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();});
async function render(){await act(async()=>root.render(<ModelViewer asset={asset} src="asset://localhost/owned/rosie.glb"/>));await vi.waitFor(()=>expect(m.mount).toHaveBeenCalled());}
function button(text:string){return [...host.querySelectorAll('button')].find(b=>b.textContent?.includes(text))!;}
it('opens a model without autoplay, then controls the selected embedded clip',async()=>{
 await render();await act(async()=>m.callbacks!.onReady({meshes:3,triangles:1200,clips:['Happy','Wave'],warning:null}));
 expect(m.playing).not.toHaveBeenCalled();expect(host.textContent).toContain('1,200 triangles');
 const select=host.querySelector('select')!;await act(async()=>{select.value='1';select.dispatchEvent(new Event('change',{bubbles:true}));});
 expect(m.animation).toHaveBeenCalledWith(1);expect(m.playing).toHaveBeenCalledWith(true);
 await act(async()=>button('Pause').click());expect(m.playing).toHaveBeenLastCalledWith(false);
 await act(async()=>button('Wireframe').click());expect(m.wireframe).toHaveBeenCalledWith(true);
 await act(async()=>button('Reset').click());expect(m.reset).toHaveBeenCalled();
});
it('disposes graphics and ignores loading callbacks after closing',async()=>{await render();await act(async()=>root.render(null));expect(m.dispose).toHaveBeenCalledOnce();await act(async()=>m.callbacks!.onReady({meshes:1,triangles:1,clips:[],warning:null}));expect(host.textContent).toBe('');});
it('shows a useful loading error with disabled model controls',async()=>{await render();await act(async()=>m.callbacks!.onError('Missing model resource: albedo.png'));expect(host.querySelector('[role="alert"]')?.textContent).toContain('albedo.png');expect(button('Reset').disabled).toBe(true);});
