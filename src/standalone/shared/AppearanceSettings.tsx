import { ColorWheel } from "./ColorWheel";
import type { Appearance, AppearanceState } from "./appearance";
import "./appearanceSettings.css";

function Swatch({ hex }: { hex: string }) {
  return <span className="appearance-wheel__swatch" style={{ background: hex }} aria-hidden="true" />;
}

export function AppearanceSettings({ appearance, defaults, backgroundDescription }: {
  appearance: AppearanceState;
  defaults: Appearance;
  backgroundDescription?: string;
}) {
  const { accent, background, frosted, tint, update, reset } = appearance;
  return (
    <>
      <h2 className="ot-settings-h2">Appearance</h2>
      <div className="appearance-setting">
        <div className="appearance-setting__row">
          <div>
            <div className="appearance-setting__title">Material</div>
            <div className="appearance-setting__sub">Glass frosts the panels over your desktop and tints them with the background colour. Solid makes the panels opaque.</div>
          </div>
          <div className="appearance-segmented" role="radiogroup" aria-label="Material">
            {([true, false] as const).map((on) => (
              <button
                key={String(on)}
                type="button"
                role="radio"
                aria-checked={frosted === on}
                className={frosted === on ? "on" : ""}
                onClick={() => update({ frosted: on })}
              >
                {on ? "Glass" : "Solid"}
              </button>
            ))}
          </div>
        </div>
        {frosted && (
          <label className="appearance-tint">
            <span className="appearance-wheel__caption">Tint</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(tint * 100)}
              aria-label="Glass tint"
              className="appearance-tint__range"
              style={{ background: `linear-gradient(to right, transparent, ${background})` }}
              onChange={(e) => update({ tint: Number(e.target.value) / 100 }, { persist: false })}
              onPointerUp={(e) => update({ tint: Number(e.currentTarget.value) / 100 })}
              onKeyUp={(e) => update({ tint: Number(e.currentTarget.value) / 100 })}
            />
            <span className="appearance-tint__value">{Math.round(tint * 100)}%</span>
          </label>
        )}
      </div>
      <div className="appearance-setting">
        <div className="appearance-setting__row">
          <div>
            <div className="appearance-setting__title">Highlight colour</div>
            <div className="appearance-setting__sub">Section labels, active tabs, the wordmark, links and buttons.</div>
          </div>
          <button type="button" className="ot-settings-btn" disabled={accent === defaults.accent} onClick={() => reset("accent")}>
            <Swatch hex={defaults.accent} /> Reset
          </button>
        </div>
        <ColorWheel label="Highlight colour" value={accent} onChange={(hex, final) => update({ accent: hex }, { persist: final })} />
      </div>
      <div className="appearance-setting">
        <div className="appearance-setting__row">
          <div>
            <div className="appearance-setting__title">Background</div>
            <div className="appearance-setting__sub">{backgroundDescription ?? "Panels, cards and lines are mixed from it. Light backgrounds switch the text to dark ink."}</div>
          </div>
          <button type="button" className="ot-settings-btn" disabled={background === defaults.background} onClick={() => reset("background")}>
            <Swatch hex={defaults.background} /> Reset
          </button>
        </div>
        <ColorWheel label="Background" value={background} onChange={(hex, final) => update({ background: hex }, { persist: final })} />
      </div>
    </>
  );
}
