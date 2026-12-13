/**
 * Effect browser — the Unicorn-style picker: search, category rail, and a
 * scrollable grid of cards with live-rendered previews of every effect.
 * Replaces the old cramped dropdown (which clipped at the panel edge).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { useFxStore } from "./fxStore";
import { FX_LIBRARY_EFFECTS, fxEffect, fxLibraryEffect } from "./fxRegistry";
import { demoSceneFor } from "./fxThumbs";
import { useLibraryThumbs, moveLibraryFocus } from "./useLibraryThumbs";
import { FX_PRESETS, buildPreset } from "./fxPresets";
import type { FxEffectSpec } from "./fxModel";

import { FX_LIBRARY_GROUPS, libraryMatches, libraryRank, type FxLibraryGroup } from "./fxWorkbench";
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
  const grid = useRef<HTMLDivElement>(null);
  const shown = useMemo(() => {
    const matches = FX_LIBRARY_EFFECTS.filter(spec => libraryMatches(spec, cat, query));
    return query.trim() ? matches.sort((a, b) => libraryRank(a, query) - libraryRank(b, query)) : matches;
  }, [cat, query]);
  const presets = useMemo(() => cat === "presets" ? FX_PRESETS.filter(p =>
    (p.name+" "+p.description).toLowerCase().includes(query.trim().toLowerCase())) : [], [cat, query]);
  const { thumbs, failed } = useLibraryThumbs(grid, cat, shown, presets);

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
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "ArrowDown") {
                const first = grid.current?.querySelector<HTMLButtonElement>(".xd-fx-card");
                if (first) { event.preventDefault(); first.focus(); }
              } else if (event.key === "Enter" && shown[0] && cat !== "presets" && cat !== "templates" &&
                         (shown.length === 1 || (query.trim() && libraryRank(shown[0], query) === 0))) {
                event.preventDefault();
                add(shown[0]);
              }
            }}
            onChange={(e) => { setQuery(e.target.value); setPreviewId(null); setTemplate(null); if (cat === "featured" && e.target.value) setCat("all"); }}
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
          <div ref={grid} className="xd-fx-browser-grid-wrap" onKeyDown={moveLibraryFocus} onScroll={() => setPreviewId(null)} onPointerLeave={() => setPreviewId(null)}><div className="xd-fx-library-caption"><span>{FX_LIBRARY_GROUPS.find(([id]) => id === cat)?.[1]}</span><span>{cat === "presets" ? presets.length : shown.length} available · hover to preview</span></div>
            {cat === "presets" ? (
              <div className="xd-fx-browser-grid">
                {!presets.length && <div className="xd-fx-browser-empty">No scene starters match “{query}”.</div>}
                {presets.map((p) => (
                  <button
                    key={p.id}
                    data-thumb-id={p.id}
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
                      {thumbs[p.id] ? (
                        <img src={thumbs[p.id]} alt="" draggable={false} />
                      ) : (
                        failed.has(p.id) ? <span className="xd-fx-card-fallback">Preview unavailable</span> : <span className="xd-fx-card-loading" />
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
                Nothing matches “{query}” in this category.
                {cat !== "all" && <button type="button" onClick={() => setCat("all")}>Search all effects</button>}
              </div>
            ) : (
              <div className="xd-fx-browser-grid">
                {shown.map((spec) => (
                  <button
                    key={spec.id}
                    data-thumb-id={spec.id}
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
                      ) : failed.has(spec.id) ? (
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
