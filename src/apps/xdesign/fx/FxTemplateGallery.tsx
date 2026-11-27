import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowDownToLine, ArrowLeft, ArrowUpRight, MousePointer2 } from "lucide-react";
import { FxLivePreview } from "./FxLivePreview";
import type { FxScene } from "./fxModel";
import { buildTemplate, FX_TEMPLATE_CATEGORIES, FX_TEMPLATES, templatePoster, type FxTemplate } from "./fxTemplates";
import { usesFxScroll } from "./fxBindings";

type Category = (typeof FX_TEMPLATE_CATEGORIES)[number];
type LoadState = { id: string; scene?: FxScene; failed?: boolean };

export function FxTemplateGallery({ query, template, onSelect, onUse }: {
  query: string;
  template: FxTemplate | null;
  onSelect: (template: FxTemplate | null) => void;
  onUse: (scene: FxScene) => void;
}) {
  const [category, setCategory] = useState<Category | "All">("All");
  const [load, setLoad] = useState<LoadState>();
  const [attempt, setAttempt] = useState(0);
  const back = useRef<HTMLButtonElement>(null);
  const cards = useRef<HTMLDivElement>(null);
  const lastCard = useRef<string | null>(null);
  useEffect(() => {
    if (!template) {
      if (lastCard.current) cards.current?.querySelector<HTMLButtonElement>(`[data-template-id="${lastCard.current}"]`)?.focus();
      return;
    }
    back.current?.focus();
  }, [template]);
  useEffect(() => {
    if (!template) return;
    let active = true;
    setLoad({ id: template.id });
    void buildTemplate(template).then(scene => {
      if (active) setLoad({ id: template.id, scene });
    }).catch(() => {
      if (active) setLoad({ id: template.id, failed: true });
    });
    return () => { active = false; };
  }, [template, attempt]);

  if (template) {
    const state = load?.id === template.id ? load : undefined;
    const aspect = template.size ? template.size[0] / template.size[1] : undefined;
    return <div className="xd-fx-template-detail" style={{ "--fx-template-aspect": aspect } as CSSProperties}>
      <button ref={back} type="button" className="xd-fx-template-back" onClick={() => onSelect(null)}>
        <ArrowLeft size={14} /> All templates
      </button>
      <div className="xd-fx-template-preview">
        <img src={templatePoster(template)} alt="" draggable={false} />
        {state?.scene && <FxLivePreview key={template.id} scene={state.scene} renderWidth={800} startTime={template.previewStart} />}
      </div>
      <div className="xd-fx-template-detail-info">
        <div className="xd-fx-template-description">
          <div className="xd-fx-template-type">{template.categories.join(" / ")}</div>
          <h2>{template.name}</h2>
          <p>{template.description}</p>
          {template.categories.includes("Interactive") && state?.scene &&
            <p className="xd-fx-template-pointer"><MousePointer2 size={13} /> {usesFxScroll(state.scene) ? "Move and scroll over the scene" : "Move your pointer over the scene"}</p>}
        </div>
        <div className="xd-fx-template-apply">
          {state?.failed ? <>
            <button type="button" onClick={() => setAttempt(a => a + 1)}>Retry</button>
            <small role="alert">Couldn’t load the template.</small>
          </> : <>
            <button type="button" disabled={!state?.scene} onClick={() => { if (state?.scene) onUse(state.scene); }}>
              <ArrowDownToLine size={14} /> {state?.scene ? "Use template" : "Loading scene…"}
            </button>
            <small>Replaces the scene. Undo restores it.</small>
          </>}
        </div>
      </div>
    </div>;
  }

  const search = query.trim().toLowerCase();
  const visible = FX_TEMPLATES.filter(item =>
    (category === "All" || item.categories.includes(category)) &&
    search.split(/\s+/).every(term => `${item.name} ${item.description} ${item.categories.join(" ")}`.toLowerCase().includes(term)),
  );
  return <section className="xd-fx-template-gallery">
    <div className="xd-fx-template-heading">
      <h2>FX templates</h2>
      <p>Preview an animated scene, then make it your own.</p>
    </div>
    <div className="xd-fx-template-filters" role="group" aria-label="Filter templates">
      {(["All", ...FX_TEMPLATE_CATEGORIES] as const).map(filter =>
        <button key={filter} type="button" aria-pressed={category === filter} onClick={() => setCategory(filter)}>{filter}</button>,
      )}
    </div>
    <div className="xd-fx-template-grid" ref={cards}>
      {visible.map(item => (
        <button key={item.id} type="button" className="xd-fx-template-card" data-template-id={item.id}
          onClick={() => { lastCard.current = item.id; onSelect(item); }}>
          <img src={templatePoster(item)} alt="" draggable={false} />
          <span className="xd-fx-template-card-meta">
            <span><strong>{item.name}</strong><small>{item.categories.join(" / ")}</small></span>
            <ArrowUpRight size={14} aria-hidden />
          </span>
        </button>
      ))}
    </div>
    {visible.length === 0 && <p className="xd-fx-browser-empty">No templates match these filters.</p>}
  </section>;
}
