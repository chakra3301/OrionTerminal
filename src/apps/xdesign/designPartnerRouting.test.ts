import { describe, expect, it } from "vitest";
import { routeDesignPrompt, type PartnerContext } from "./designPartnerRouting";

describe("Design Partner routing", () => {
  it.each([
    ["Could you please build a landing page with an image and an FX scene?", "webpage"],
    ["Generate a photo for my landing page", "image"],
    ["Draft a pitch deck including charts and photos", "deck"],
    ["Create a looping animation of the logo", "motion"],
    ["Draw an SVG illustration for the cover", "illustrate"],
    ["Let's create a shader effect using grain", "fx"],
    ["Give me three directions for my landing page", "variations"],
    ["Create an editable design for a coffee brand", "generate"],
  ])("routes %s to %s", (prompt, route) => {
    expect(routeDesignPrompt(prompt, "design")).toBe(route);
  });

  it.each<[PartnerContext, string, boolean, string]>([
    ["fx", "Make the gradient follow the pointer", false, "fx"],
    ["fx", "Build a website with this scene", false, "webpage"],
    ["website", "Make the landing page work better on mobile", true, "refine"],
    ["website", "A portfolio with a dark gallery", false, "webpage"],
    ["slides", "Rewrite the opening slide", true, "refine"],
    ["motion", "Make the animation slower", true, "refine"],
    ["image", "An editorial portrait with soft window light", false, "image"],
    ["design", "Make this image smaller", false, "chat"],
    ["design", "Make selected image smaller", false, "chat"],
    ["website", "What size are my headings?", true, "chat"],
    ["design", "Put a chrome rectangle in the center", false, "chat"],
  ])("uses the %s workspace for %s", (context, prompt, hasArtifact, route) => {
    expect(routeDesignPrompt(prompt, context, hasArtifact)).toBe(route);
  });

  it.each<[PartnerContext, string, string]>([
    ["website", "Arrange the website and FX boards side by side", "chat"],
    ["fx", "Go back to the Infinity canvas", "chat"],
    ["fx", "Create an FX board called Hero", "chat"],
    ["fx", "Make a photo for this board", "image"],
    ["website", "Move the headline in this website board", "refine"],
    ["design", "Make an FX scene with soft grain", "fx"],
  ])("distinguishes board layout from content in %s: %s", (context, prompt, route) => {
    expect(routeDesignPrompt(prompt, context, true, true)).toBe(route);
  });
});
