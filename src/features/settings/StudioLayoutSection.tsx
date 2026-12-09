import { useStudioLayout, type StudioLayout } from "@/shell/store/studioLayout";
import "./studioLayoutSection.css";

const OPTIONS = [
  { id: "os", name: "OS", description: "Floating windows and a bottom dock." },
  { id: "windowx", name: "WindowX", description: "One full-window app with a frosted side dock." },
] satisfies { id: StudioLayout; name: string; description: string }[];

export function StudioLayoutSection() {
  const layout = useStudioLayout((s) => s.layout);
  const select = useStudioLayout((s) => s.select);
  return (
    <section className="ot-studio-layout-setting" aria-labelledby="studio-layout-heading">
      <h3 id="studio-layout-heading">Studio layout</h3>
      <div className="ot-studio-layout-options" role="group" aria-labelledby="studio-layout-heading">
        {OPTIONS.map(({ id, name, description }) => (
          <button key={id} type="button" className="ot-studio-layout-option" data-layout={id}
            aria-pressed={layout === id} aria-labelledby={`studio-layout-${id}`} aria-describedby={`studio-layout-${id}-description`}
            onClick={() => select(id)}>
            <span className="ot-studio-layout-preview" aria-hidden="true"><i /><i /></span>
            <span className="ot-studio-layout-copy">
              <strong id={`studio-layout-${id}`}>{name}</strong>
              <small id={`studio-layout-${id}-description`}>{description}</small>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
