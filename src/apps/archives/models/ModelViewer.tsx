import { useEffect, useRef, useState } from 'react';
import { Box, RotateCcw, Pause, Play, Rotate3d, Grid2X2 } from 'lucide-react';
import type { Asset } from '@/store/assetsStore';
import { modelFormat } from './modelFormats';
import type { ModelControls, ModelInfo } from './modelScene';
import './models.css';

export default function ModelViewer({ asset, src }: { asset: Asset; src: string }) {
  const canvas = useRef<HTMLCanvasElement>(null), control = useRef<ModelControls | null>(null);
  const [info, setInfo] = useState<ModelInfo | null>(null), [error, setError] = useState<string | null>(null);
  const [wire, setWire] = useState(false), [rotate, setRotate] = useState(false), [playing, setPlaying] = useState(false), [clip, setClip] = useState(-1);
  useEffect(() => {
    let cancelled = false;
    setInfo(null); setError(null); setWire(false); setRotate(false); setPlaying(false); setClip(-1);
    const format = modelFormat(asset);
    if (!format) { setError('Unsupported model format.'); return; }
    void import('./modelScene').then(({ mountModel }) => {
      if (cancelled || !canvas.current) return;
      control.current = mountModel(canvas.current, src, format, {
        onReady: value => { if (!cancelled) setInfo(value); },
        onError: message => { if (!cancelled) setError(message); },
      });
    }).catch(() => { if (!cancelled) setError('3D preview requires WebGL. You can still open the original in another app.'); });
    return () => { cancelled = true; control.current?.dispose(); control.current = null; };
  }, [asset.id, asset.filePath, src]);
  return <section className="ar-model-viewer" aria-label={`3D preview of ${asset.title}`}>
    <div className="ar-model-stage">
      <canvas ref={canvas} aria-label="3D model. Drag to orbit, scroll to zoom, right-drag to pan." tabIndex={0} onKeyDown={e => { if (e.key === 'Home' || e.key.toLowerCase() === 'r') { e.preventDefault(); control.current?.reset(); } }} />
      {(!info || error) && <div className="ar-model-message" role={error ? 'alert' : 'status'}><Box size={28}/><strong>{error ? 'Could not preview model' : 'Loading 3D asset…'}</strong>{error && <span>{error}</span>}</div>}
      {info && !error && <div className="ar-model-instructions">Drag to orbit · Scroll to zoom · Right-drag to pan</div>}
    </div>
    <div className="ar-model-toolbar">
      <button type="button" disabled={!info || !!error} onClick={() => control.current?.reset()}><RotateCcw size={13}/> Reset view</button>
      <button type="button" disabled={!info || !!error} aria-pressed={wire} onClick={() => { control.current?.wireframe(!wire); setWire(!wire); }}><Grid2X2 size={13}/> Wireframe</button>
      <button type="button" disabled={!info || !!error} aria-pressed={rotate} onClick={() => { control.current?.rotate(!rotate); setRotate(!rotate); }}><Rotate3d size={13}/> Turntable</button>
      {info && info.clips.length > 0 && <>
        <select disabled={!!error} aria-label="Model animation" value={clip} onChange={e => { const index = Number(e.target.value); setClip(index); control.current?.animation(index); control.current?.playing(index >= 0); setPlaying(index >= 0); }}><option value={-1}>Rest pose</option>{info.clips.map((name, i) => <option key={i} value={i}>{name}</option>)}</select>
        <button type="button" disabled={clip < 0 || !!error} onClick={() => { control.current?.playing(!playing); setPlaying(!playing); }}>{playing ? <Pause size={13}/> : <Play size={13}/>} {playing ? 'Pause' : 'Play'}</button>
      </>}
      {info && <span className="ar-model-stats">{info.meshes} meshes · {info.triangles.toLocaleString()} triangles · {modelFormat(asset)?.toUpperCase()}</span>}
    </div>
    {info?.warning && <p className="ar-model-warning" role="status">{info.warning}</p>}
  </section>;
}
