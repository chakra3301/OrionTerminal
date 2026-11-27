import { useEffect, useRef, useState } from 'react';
import { Box } from 'lucide-react';
import type { Asset } from '@/store/assetsStore';
import { modelFormat } from './modelFormats';
import './models.css';

export function ModelThumbnail({ asset }: { asset: Asset }) {
  const host = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true, visible = false, unsubscribe: (() => void) | undefined;
    setReady(false);
    const observer = new IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting);
      if (!visible) { unsubscribe?.(); unsubscribe = undefined; return; }
      void import('./modelThumbnails').then(({ modelThumbnails }) => {
        if (active && visible && !unsubscribe && canvas.current) {
          unsubscribe = modelThumbnails.subscribe(asset, canvas.current, () => setReady(true));
        }
      }).catch(() => {});
    });
    if (host.current) observer.observe(host.current);
    return () => { active = false; observer.disconnect(); unsubscribe?.(); };
  }, [asset.filePath, asset.sizeBytes, asset.createdAt]);
  return <div ref={host} className="ar-model-thumb" aria-label={`3D asset: ${asset.title}`}>
    <canvas ref={canvas} className={ready ? 'is-ready' : ''} aria-hidden="true"/>
    {!ready && <Box size={28}/>}
    <span className="ar-model-format">{modelFormat(asset)?.toUpperCase()} · 3D</span>
  </div>;
}
