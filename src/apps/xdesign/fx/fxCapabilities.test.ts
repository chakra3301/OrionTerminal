import { describe, expect, it } from "vitest";
import { FX_TOOLS } from "./fxAgentTools";
import { validateFxCapabilities } from "./fxCapabilities";

describe("FX connector capabilities",()=>{
  it("accepts the current native toolbox",()=>expect(()=>validateFxCapabilities({version:1,tools:FX_TOOLS.map(t=>`orion_${t.name}`)})).not.toThrow());
  it("identifies an outdated native connector before dispatching a request",()=>{
    expect(()=>validateFxCapabilities({version:1,tools:FX_TOOLS.filter(t=>!["fx_preview","fx_breakpoint"].includes(t.name)).map(t=>`orion_${t.name}`)})).toThrow("missing breakpoint, preview");
    expect(()=>validateFxCapabilities(null)).toThrow("Rebuild and restart");
  });
});
