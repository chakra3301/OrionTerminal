/**
 * Effect browser — the Unicorn-style picker: search, category rail, and a
 * scrollable grid of cards with live-rendered previews of every effect.
 * Replaces the old cramped dropdown (which clipped at the panel edge).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { useFxStore } from "./fxStore";
import { FX_LIBRARY_EFFECTS, fxEffect, fxLibraryEffect } from "./fxRegistry";
import { demoSceneFor, getEffectThumbs, getPresetThumbs } from "./fxThumbs";
import { FX_PRESETS, buildPreset } from "./fxPresets";
import type { FxEffectSpec } from "./fxModel";

import { FX_LIBRARY_GROUPS, libraryMatches, type FxLibraryGroup } from "./fxWorkbench";
import { FxLivePreview } from "./FxLivePreview";
import { FxTemplateGallery } from "./FxTemplateGallery";
import type { FxTemplate } from "./fxTemplates";

export function FxEffectBrowser({ onClose, initialGroup = "featured" }: { onClose: () => void; initialGroup?: FxLibraryGroup }) {
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<FxLibraryGroup>(initialGroup);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [template, setTemplate] = useState<FxTemplate | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const previousFocus = useRef(document.activeElement as HTMLElement | null);
  const previewScene = useMemo(() => {
    const preset = cat === "presets" ? FX_PRESETS.find(p => p.id === previewId) : undefined;
    const effect = previewId ? fxLibraryEffect(previewId) : undefined;
    return preset ? buildPreset(preset) : effect ? demoSceneFor(effect) : null;
  }, [cat, previewId]);
  useEffect(() => {
    modalRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    return () => previousFocus.current?.focus();
  }, []);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [presetThumbs, setPresetThumbs] = useState<Record<string, string>>({});
  const [thumbsReady, setThumbsReady] = useState(false);
  const [presetsReady, setPresetsReady] = useState(false);

  useEffect(() => {
    if (cat === "templates") return;
    let cancelled = false;
    void getEffectThumbs(t => { if (!cancelled) setThumbs(t); })
      .catch(() => {}).finally(() => { if (!cancelled) setThumbsReady(true); });
    void getPresetThumbs(
      FX_PRESETS.map((p) => ({ id: p.id, scene: buildPreset(p) })),
      t => { if (!cancelled) setPresetThumbs(t); },
    ).catch(() => {}).finally(() => { if (!cancelled) setPresetsReady(true); });
    return () => {
      cancelled = true;
    };
  }, [cat === "templates"]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); if (template) setTemplate(null); else onClose(); }
      if (e.key === "Tab") {
        const items = [...modalRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input, [tabindex="0"]') ?? []];
        const first = items[0], last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, template]);

  const shown = useMemo(
    () =>
      FX_LIBRARY_EFFECTS.filter(
        (s) => libraryMatches(s, cat, query),
      ),
    [cat, query],
  );

  const add = (spec: FxEffectSpec) => {
    const s = useFxStore.getState();
    const selected = s.scene.layers.find(l => l.id === s.selectedLayerId);
    const target = selected?.targetLayerId ?? (selected && fxEffect(selected.effectId)?.category !== "effect" ? selected.id : undefined);
    s.beginGesture();
    s.addLayer(spec.id);
    const id = useFxStore.getState().selectedLayerId;
    if (id && target && spec.category === "effect") s.patchLayer(id, { targetLayerId: target });
    s.endGesture();
    onClose();
  };

  return (
    <div className="xd-fx-modal-scrim" onClick={onClose}>
      <div ref={modalRef} className={`xd-fx-browser${cat === "templates" ? " xd-fx-browser-templates" : ""}`} role="dialog" aria-modal="true" aria-label="FX library" onClick={(e) => e.stopPropagation()}>
        <div className="xd-fx-browser-top"><strong>FX library</strong>
          <input
            type="text"
            className="xd-fx-browser-search"
            placeholder={cat === "templates" ? "Search templates…" : "Search effects, materials, motion…"}
            aria-label={cat === "templates" ? "Search templates" : "Search effects"}
            value={query}
            onChange={(e) => { setQuery(e.target.value); setTemplate(null); if (cat === "featured" && e.target.value) setCat("all"); }}
          />
          <button
            type="button"
            className="xd-fx-browser-close"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={15} />
          </button>
        </div>
        <div className="xd-fx-browser-body">
          <nav className="xd-fx-browser-rail" aria-label="FX library categories">
            {FX_LIBRARY_GROUPS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={cat === id ? "active" : ""}
                aria-current={cat === id ? "true" : undefined}
                onClick={() => { if ((cat === "templates") !== (id === "templates")) setQuery(""); setCat(id); setPreviewId(null); setTemplate(null); }}
              >
                {label}
              </button>
            ))}
          </nav>
          {cat === "templates" ? (
            <div className="xd-fx-browser-grid-wrap">
              <FxTemplateGallery query={query} template={template} onSelect={setTemplate}
                onUse={scene => { useFxStore.getState().replaceScene(scene); onClose(); }} />
            </div>
          ) : (
          <div className="xd-fx-browser-grid-wrap" onScroll={() => setPreviewId(null)} onPointerLeave={() => setPreviewId(null)}><div className="xd-fx-library-caption"><span>{FX_LIBRARY_GROUPS.find(([id]) => id === cat)?.[1]}</span><span>{cat === "presets" ? FX_PRESETS.length : shown.length} available · hover to preview</span></div>
            {cat === "presets" ? (
              <div className="xd-fx-browser-grid">
                {FX_PRESETS.filter(
                  (p) =>
                    !query ||
                    `${p.name} ${p.description}`
                      .toLowerCase()
                      .includes(query.toLowerCase()),
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="xd-fx-card"
                    onPointerEnter={() => setPreviewId(p.id)}
                    onFocus={() => setPreviewId(p.id)}
                    onBlur={() => setPreviewId(null)}
                    onClick={() => {
                      useFxStore.getState().replaceScene(buildPreset(p));
                      onClose();
                    }}
                    title={`${p.description} — replaces the current scene`}
                  >
                    <span className="xd-fx-card-thumb">
                      {previewId === p.id && previewScene && <FxLivePreview scene={previewScene} />}
                      {presetThumbs[p.id] ? (
                        <img src={presetThumbs[p.id]} alt="" draggable={false} />
                      ) : (
                        presetsReady ? <span className="xd-fx-card-fallback">Preview unavailable</span> : <span className="xd-fx-card-loading" />
                      )}
                    </span>
                    <span className="xd-fx-card-meta">
                      <span className="xd-fx-card-name">{p.name}</span>
                      <span className="xd-fx-card-desc">{p.description}</span>
                    </span>
                  </button>
                ))}
              </div>
            ) : shown.length === 0 ? (
              <div className="xd-fx-browser-empty">
                Nothing matches “{query}”.
              </div>
            ) : (
              <div className="xd-fx-browser-grid">
                {shown.map((spec) => (
                  <button
                    key={spec.id}
                    type="button"
                    className="xd-fx-card"
                    onPointerEnter={() => setPreviewId(spec.id)}
                    onFocus={() => setPreviewId(spec.id)}
                    onBlur={() => setPreviewId(null)}
                    onClick={() => add(spec)}
                    title={spec.description}
                  >
                    <span className="xd-fx-card-thumb">
                      {previewId === spec.id && previewScene && <FxLivePreview scene={previewScene} />}
                      {thumbs[spec.id] ? (
                        <img src={thumbs[spec.id]} alt="" draggable={false} />
                      ) : thumbsReady ? (
                        <span className="xd-fx-card-fallback">Preview unavailable</span>
                      ) : (
                        <span className="xd-fx-card-loading" />
                      )}
                    </span>
                    <span className="xd-fx-card-meta">
                      <span className="xd-fx-card-name">{spec.label}</span>
                      <span className="xd-fx-card-desc">{spec.description}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          )}
        </div>
        {cat !== "templates" && <footer className="xd-fx-library-footer">Previews use sample artwork and demo settings. Click to add an effect. Scene starters replace the canvas. Undo restores it.</footer>}
      </div>
    </div>
  );
}
