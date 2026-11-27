import { RotateCcw } from "lucide-react";
import { allThemes, customThemeFor, useThemeStore } from "@/store/themeStore";
import { useThemeColors } from "@/store/themeColorsStore";
import { themeColorDefaults, type ThemeColors } from "./themeColors";
import { SettingsColorField } from "./SettingsColorField";
import "./themeColors.css";

export function ThemeColorsSection() {
  const theme = useThemeStore(s => s.theme), custom = customThemeFor(theme);
  const patch = useThemeColors(s => s.themes[theme]);
  const update = useThemeColors(s => s.update), reset = useThemeColors(s => s.reset), error = useThemeColors(s => s.saveError);
  const colors = { ...themeColorDefaults(theme, custom), ...patch };
  const name = allThemes().find(t => t.id === theme)?.label ?? custom?.name ?? theme;
  const preview = useThemeStore(s => !!s.previewTheme);
  const glass = theme === "liquid" || theme === "ivory-keep" || custom?.finish === "glass";
  const field = (key: keyof Pick<ThemeColors, "accent" | "background" | "stripeBlue" | "stripeRed">, label: string) => <SettingsColorField key={`${theme}:${key}`} label={label} value={colors[key]} onChange={(value, final) => update(theme, { [key]: value }, final)} />;
  return <section className="ot-theme-colors" aria-labelledby="theme-colors-title">
    <div className="cp-setting-heading"><h3 id="theme-colors-title">Colours</h3><button type="button" className="ui-button ot-colors-reset" onClick={() => reset(theme)} disabled={!patch || preview}><RotateCcw size={12} />Reset colours</button></div>
    <p className="ot-colors-description">Personalize {name}. Colours are saved for this theme.</p>
    <fieldset disabled={preview}>
      <div className="ot-colors-fields">{field("accent", theme === "bmw-m" ? "M light blue / accent" : "Accent")}{field("background", "Surface tint")}
        {theme === "bmw-m" && <>{field("stripeBlue", "M deep blue")}{field("stripeRed", "M red")}</>}
      </div>
      {glass && <label className="ot-color-opacity">Glass tint <output>{Math.round(colors.glassOpacity * 100)}%</output>
        <input type="range" min="8" max="100" step="1" aria-label="Glass tint opacity" value={Math.round(colors.glassOpacity * 100)} onChange={e => update(theme, { glassOpacity: Number(e.target.value) / 100 }, false)}
          onPointerUp={e => update(theme, { glassOpacity: Number(e.currentTarget.value) / 100 })} onKeyUp={e => update(theme, { glassOpacity: Number(e.currentTarget.value) / 100 })} onBlur={e => update(theme, { glassOpacity: Number(e.currentTarget.value) / 100 })} />
      </label>}
    </fieldset>
    <div className="ot-color-preview" aria-label="Control preview">
      <span className="ot-color-preview-caption">Control preview</span>
      <button type="button" className="ui-button primary">Primary</button><button type="button" className="ui-button">Secondary</button><button type="button" className="ui-button" disabled>Disabled</button>
    </div>
    {theme === "bmw-m" && <div className="ot-color-stripes" aria-label="M tricolour preview"><i /><i /><i /></div>}
    <p className="ot-colors-help">Surface tints keep this theme {theme === "ivory-keep" || custom?.mode === "light" ? "light" : "dark"} for readable text.{glass && " Glass tint is inactive when transparency is reduced."}</p>
    {preview && <p className="ot-colors-help">Save this custom theme to personalize its colours.</p>}
    {error && <p className="ot-settings-msg" role="alert">{error}</p>}
  </section>;
}
