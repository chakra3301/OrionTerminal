import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Diamond, Pause, Play, Trash2 } from "lucide-react";
import { useWindowVisible } from "@/shell/WindowOcclusionContext";
import { useFxStore } from "./fxStore";
import { fxLayerEffect } from "./fxRegistry";
import { FxEventTimeline } from "./FxEventTracks";
import type { FxKeyframe } from "./fxModel";

type SelectedKey = { id: string; key: string; t: number };
export function FxTimelineEditor({ clock, defaultExpanded = true }: { clock: { time: number }; defaultExpanded?: boolean }) {
  const scene = useFxStore(s => s.scene);
  const playing = useFxStore(s => s.playing);
  const scrub = useFxStore(s => s.scrubTime);
  const panel = useRef<HTMLElement>(null);
  const [expansion, setExpanded] = useState<boolean | null>(null);
  const [short, setShort] = useState(false);
  const expanded = expansion ?? (defaultExpanded && !short);
  useLayoutEffect(() => {
    const stage = panel.current?.parentElement;
    if (!stage || expansion !== null || !defaultExpanded || typeof ResizeObserver === "undefined") return;
    const measure = () => { if (stage.clientHeight) setShort(stage.clientHeight < 650); };
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(stage);
    return () => observer.disconnect();
  }, [defaultExpanded, expansion]);
  const [now, setNow] = useState(0);
  const [selected, setSelected] = useState<SelectedKey | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<SelectedKey | null>(null);
  const visible = useWindowVisible();
  useEffect(() => {
    if (!visible || scrub !== null) return;
    const tick = () => setNow(clock.time % scene.duration);
    tick();
    if (!playing) return;
    const id = setInterval(tick, 80);
    return () => clearInterval(id);
  }, [clock, scene.duration, visible, scrub, playing]);
  useEffect(() => () => useFxStore.getState().endGesture(), []);
  const time = scrub ?? now;
  const percent = Math.min(100, Math.max(0, time / scene.duration * 100));
  const tracks = useMemo(() => scene.layers.flatMap(layer => Object.entries(layer.keyframes ?? {}).map(([key, keys]) => ({
    layer, key, keys, spec: fxLayerEffect(layer)?.params.find(p => p.key === key),
  }))), [scene.layers]);
  const selectedTrack = tracks.find(track => track.layer.id === selected?.id && track.key === selected.key);
  const keyIndex = selectedTrack?.keys.findIndex(k => Math.abs(k.t - selected!.t) < 0.00001) ?? -1;
  const keyframe = selectedTrack?.keys[keyIndex];
  const seek = (t: number) => {
    useFxStore.getState().setPlaying(false);
    useFxStore.getState().setScrub(Math.min(scene.duration, Math.max(0, t)));
  };
  const edit = (patch: Partial<FxKeyframe>) => {
    if (!selected || keyIndex < 0) return;
    useFxStore.getState().editKeyframe(selected.id, selected.key, keyIndex, patch);
    if (patch.t !== undefined) setSelected({ ...selected, t: Math.min(1, Math.max(0, patch.t)) });
  };
  const remove = () => {
    if (selected && keyIndex >= 0) useFxStore.getState().removeKeyframe(selected.id, selected.key, keyIndex);
    setSelected(null);
  };
  return <section ref={panel} className="xd-fx-sequencer" aria-label="Animation timeline">
    <header className="xd-fx-sequencer-head">
      <button type="button" className="xd-fx-timeline-toggle" aria-label={expanded ? "Collapse timeline" : "Expand timeline"} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />} Timeline</button>
      <button type="button" className="xd-fx-timeline-play" aria-label={playing ? "Pause animation" : "Play animation"} title={playing ? "Pause animation" : "Play animation"} onClick={() => useFxStore.getState().setPlaying(!playing)}>{playing ? <Pause size={13} /> : <Play size={13} />}</button>
      <output className="xd-fx-time">{time.toFixed(2)} <span>/ {scene.duration.toFixed(2)} s</span></output>
      <input aria-label="Timeline scrubber" type="range" min={0} max={scene.duration} step={0.01} value={time} onChange={e => seek(Number(e.target.value))} />
      <label className="xd-fx-dur">Loop <input aria-label="Loop duration" className="xd-fx-dim" type="number" min={0.5} max={120} step={0.5} value={scene.duration} onChange={e => { const n = Number(e.target.value); if (n >= 0.5 && n <= 120) { useFxStore.getState().patchScene({ duration: n }); if (scrub !== null) useFxStore.getState().setScrub(Math.min(n, scrub)); } }} /><span>s</span></label>
    </header>
    {expanded && <>
      <FxEventTimeline time={time} seek={seek}/>
      <div className="xd-fx-track-group">
        <div className="xd-fx-track-group-head"><h3>Keyframes</h3>{tracks.length > 0 && <span className="xd-fx-track-count">{tracks.length} {tracks.length === 1 ? "property" : "properties"}</span>}</div>
        <div className="xd-fx-tracks">
        {tracks.length > 0 && <div className="xd-fx-track xd-fx-ruler"><span>Layer / property</span><div>{Array.from({ length: 9 }, (_, i) => <span key={i} style={{ left: `${i * 12.5}%` }}>{(scene.duration * i / 8).toFixed(1)}</span>)}</div></div>}
        {tracks.length === 0 && <p className="xd-fx-track-hint"><Diamond size={12} /> Use a property’s diamond to add keyframes.</p>}
        {tracks.map(({ layer, key, keys, spec }) => <div key={`${layer.id}:${key}`} className="xd-fx-track">
          <button type="button" className="xd-fx-track-label" onClick={() => useFxStore.getState().selectLayer(layer.id)} title={`${layer.name} · ${spec?.label ?? key}`}><span>{layer.name}</span><small>{spec?.label ?? key}</small></button>
          <div className="xd-fx-track-lane" onPointerDown={e => {
            if (e.target !== e.currentTarget) return;
            const r = e.currentTarget.getBoundingClientRect(); seek((e.clientX - r.left) / r.width * scene.duration);
          }} onPointerMove={e => {
            const drag = dragRef.current;
            if (!drag || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const r = e.currentTarget.getBoundingClientRect();
            const t = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
            const current = useFxStore.getState().scene.layers.find(l => l.id === drag.id)?.keyframes?.[drag.key];
            const idx = current?.findIndex(k => Math.abs(k.t - drag.t) < 0.00001) ?? -1;
            if (idx < 0) return;
            useFxStore.getState().editKeyframe(drag.id, drag.key, idx, { t });
            dragRef.current = { ...drag, t }; setSelected(dragRef.current); seek(t * scene.duration);
          }} onPointerUp={e => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
          }} onLostPointerCapture={() => { dragRef.current = null; setDragging(false); useFxStore.getState().endGesture(); }}>
            <i className="xd-fx-playhead" style={{ left: `${percent}%` }} />
            {keys.map((kf, index) => <button type="button" key={index} className={`xd-fx-key-dot${selected?.id === layer.id && selected.key === key && Math.abs(selected.t - kf.t) < 0.00001 ? " selected" : ""}`}
              style={{ left: `${kf.t * 100}%` }} aria-label={`${layer.name} ${spec?.label ?? key} keyframe at ${(kf.t * scene.duration).toFixed(2)} seconds`} title={`${(kf.t * scene.duration).toFixed(2)}s · ${kf.v} · ${kf.ease ?? "inOut"}`}
              onFocus={() => { if (!dragging) setSelected({ id: layer.id, key, t: kf.t }); }}
              onPointerDown={e => {
                e.stopPropagation(); e.currentTarget.parentElement!.setPointerCapture(e.pointerId);
                dragRef.current = { id: layer.id, key, t: kf.t };
                setDragging(true); setSelected(dragRef.current); seek(kf.t * scene.duration); useFxStore.getState().beginGesture();
              }}
              onKeyDown={e => {
                if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); e.stopPropagation(); useFxStore.getState().removeKeyframe(layer.id, key, index); setSelected(null); }
                if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); const t = Math.min(1, Math.max(0, kf.t + (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? .05 : .005))); useFxStore.getState().editKeyframe(layer.id, key, index, { t }); setSelected({ id: layer.id, key, t }); seek(t * scene.duration); }
              }}><Diamond size={11} fill="currentColor" /></button>)}
          </div>
        </div>)}
        </div>
      </div>
      {keyframe && selectedTrack && <div className="xd-fx-key-editor">
        <span>{selectedTrack.spec?.label ?? selectedTrack.key}</span>
        <label>Time <input aria-label="Keyframe time" type="number" min={0} max={scene.duration} step={0.01} value={Number((keyframe.t * scene.duration).toFixed(3))} onChange={e => edit({ t: Number(e.target.value) / scene.duration })} /> s</label>
        <label>Value <input aria-label="Keyframe value" type="number" step={selectedTrack.spec?.type === "number" ? selectedTrack.spec.step : 0.01} value={keyframe.v} onChange={e => edit({ v: Number(e.target.value) })} /></label>
        <select aria-label="Keyframe easing" value={keyframe.ease ?? "inOut"} onChange={e => edit({ ease: e.target.value as FxKeyframe["ease"] })}><option value="inOut">Ease in / out</option><option value="linear">Linear</option><option value="hold">Hold</option></select>
        <button type="button" aria-label="Delete keyframe" onClick={remove}><Trash2 size={12} /></button>
      </div>}
    </>}
  </section>;
}
