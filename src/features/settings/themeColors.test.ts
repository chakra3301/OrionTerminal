import { expect, it } from "vitest";
import { contrast } from "./themeDesign";
import { normalizeThemeColors, themeColorVariables } from "./themeColors";
it("keeps primary labels and hover states readable even at extreme accent colours", () => {
  for (const theme of ["liquid", "minimal", "bmw-m", "ivory-keep"]) for (const accent of ["#000000", "#ffffff", "#777777", "#888888", "#ffff00", "#0000ff", "#ff0000", "#00ff00"]) {
    const vars = themeColorVariables(theme, { accent });
    for (const bg of ["--ui-accent", "--ui-accent-hover", "--ui-accent-pressed"]) expect(contrast(vars["--ui-on-accent"]!, vars[bg]!), `${theme}/${accent}/${bg}`).toBeGreaterThanOrEqual(4.5);
  }
});
it("preserves light/dark reading contrast for arbitrary background tints", () => {
  for (const theme of ["liquid", "minimal", "bmw-m", "ivory-keep"]) for (const background of ["#000000", "#ffffff", "#777777", "#ff0000", "#0000ff", "#00ff00"]) {
    const vars = themeColorVariables(theme, { background, accent: "#777777" });
    for (let i = 0; i < 4; i++) {
      expect(vars[`--bg-${i}-solid`]).toBe(vars[`--bg-${i}`]);
      for (const ink of ["--t-primary", "--t-secondary", "--t-tertiary", "--ui-accent-ink"]) expect(contrast(vars[ink]!, vars[`--bg-${i}`]!), `${theme}/${background}/${ink}/${i}`).toBeGreaterThanOrEqual(4.5);
    }
  }
});
it("accepts only bounded colour data and never compiles arbitrary CSS", () => {
  expect(normalizeThemeColors({ accent: "red;display:none", background: "url(x)", glassOpacity: Infinity, stripeBlue: "#AABBCC", css: "body{}" })).toEqual({ stripeBlue: "#aabbcc" });
  expect(normalizeThemeColors({ glassOpacity: -2 })).toEqual({ glassOpacity: .08 });
  expect(normalizeThemeColors({ glassOpacity: 20 })).toEqual({ glassOpacity: 1 });
  expect(normalizeThemeColors(null)).toEqual({});
});
