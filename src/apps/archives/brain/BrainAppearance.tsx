import { Pause, Play, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { BRAIN_PALETTES, defaultBrainColours, type BrainAppearance as Appearance } from './appearancePreferences';
import type { AtlasForm, BrainColours, BrainMode, FormState } from './scene/BrainScene';
import type { BrainCanvasHandle } from './BrainCanvas';
const FORMS: AtlasForm[] = ['atlas', 'carbon', 'tidal', 'bloom', 'relay', 'silt'];
export function BrainAppearance({ appearance, setAppearance, mode, paused, setPaused, open, setOpen, controls, form }: {
  appearance: Appearance; setAppearance: Dispatch<SetStateAction<Appearance>>; mode: BrainMode;
  paused: boolean; setPaused: Dispatch<SetStateAction<boolean>>; open: boolean; setOpen: Dispatch<SetStateAction<boolean>>;
  controls: RefObject<BrainCanvasHandle | null>; form: FormState | null;
}) {
  const scope = `${appearance.style}:${mode}` as const;
  const custom = appearance.colours[scope];
  const colours = custom ?? defaultBrainColours(appearance.style, mode);
  const updateColours = (c: BrainColours | null) => setAppearance(prev => {
    const next = { ...prev.colours }; if (c) next[scope] = c; else delete next[scope]; return { ...prev, colours: next };
  });
  return <>
    <div className="ar-brain-tools">
      <button type="button" onClick={() => setPaused(p => !p)} aria-pressed={paused}>{paused ? <Play size={12} /> : <Pause size={12} />}{paused ? 'Play' : 'Pause'}</button>
      <button type="button" onClick={() => controls.current?.reset()}><RotateCcw size={12} />Reset view</button>
      <button type="button" aria-expanded={open} aria-controls="brain-appearance" onClick={() => setOpen(o => !o)}><SlidersHorizontal size={12} />Appearance</button>
    </div>
    {open && <section id="brain-appearance" className="ar-brain-appearance" aria-label="Brain appearance" onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}>
      <header><span>Brain appearance</span><button type="button" onClick={() => setOpen(false)} aria-label="Close Brain appearance">×</button></header>
      <label>Design<select value={appearance.style} onChange={e => setAppearance(p => ({ ...p, style: e.target.value as Appearance['style'] }))}><option value="atlas">Atlas</option><option value="studio">Studio original</option></select></label>
      <label>Canvas<select value={appearance.mode} onChange={e => setAppearance(p => ({ ...p, mode: e.target.value as Appearance['mode'] }))}><option value="theme">Match Studio theme</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
      <div className="ar-brain-palette" aria-label="Colour presets"><button type="button" aria-pressed={!custom} onClick={() => updateColours(null)}>Original</button>{BRAIN_PALETTES.map(p => <button type="button" key={p.name} onClick={() => updateColours({ nodes: p[mode][0], threads: p[mode][1] })}>{p.name}</button>)}</div>
      <div className="ar-brain-colours">{(['nodes', 'threads'] as const).map(part => <label key={part}>{part === 'nodes' ? 'Nodes' : 'Threads'}<input aria-label={`${part === 'nodes' ? 'Node' : 'Thread'} colour`} type="color" value={colours[part]} onChange={e => updateColours({ ...colours, [part]: e.target.value })} /></label>)}</div>
      {appearance.style === 'atlas' && <>
        <label>Form<select value={form?.target ?? 'atlas'} onChange={e => { setAppearance(p => ({ ...p, autoForms: false })); controls.current?.setForm(e.target.value as AtlasForm); }}>{FORMS.map(id => <option key={id} value={id}>{id[0]!.toUpperCase() + id.slice(1)}</option>)}</select></label>
        <label className="ar-brain-check"><input type="checkbox" checked={appearance.autoForms} onChange={e => setAppearance(p => ({ ...p, autoForms: e.target.checked }))} />Occasionally build another form</label>
        <small>{form?.morphing ? form.status : 'Forms assemble one node at a time.'}</small>
      </>}
      <label className="ar-brain-check"><input type="checkbox" checked={appearance.cameraTravel} onChange={e => setAppearance(p => ({ ...p, cameraTravel: e.target.checked }))} />Camera travel</label>
      <p>Hover for names. Drag nodes to move them. Shift-drag to pan. Double-click a node to open it.</p>
    </section>}
  </>;
}
