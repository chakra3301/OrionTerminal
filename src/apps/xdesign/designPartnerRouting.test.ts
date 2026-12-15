import { describe, expect, it } from "vitest";
import { routeDesignPrompt, variationCount, type PartnerContext } from "./designPartnerRouting";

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

describe("natural requests without tool selection", () => {
  it.each([
    ["Critique & refine", "critique"],
    ["Generate a design", "generate"],
    ["Generate motion", "motion"],
    ["Illustrate a little fox", "illustrate"],
    ["I want to build a deck for the team", "deck"],
    ["I want to edit the image", "chat"],
    ["Review my design and fix the contrast", "critique"],
    ["Could you apply our brand to the selected frame?", "applyBrand"],
    ["Make this match the active design system", "applyBrand"],
    ["Extract brand", "extractBrand"],
    ["Please extract a design system from this canvas", "extractBrand"],
    ["Capture this brand kit", "extractBrand"],
    ["Reopen the preview", "preview"],
    ["Can you show me the website preview?", "preview"],
    ["Preview this", "preview"],
    ["Can you show me two different directions for the poster?", "variations"],
    ["I'd like four versions of the logo", "variations"],
    ["Turn this into a slide deck", "deck"],
    ["I need you to build a homepage for a bakery", "webpage"],
    ["A poster for a Tokyo exhibition", "generate"],
    ["I need something investors can click through in a meeting", "infer"],
    ["Apply a blur to the selected layer", "chat"],
    ["Create a red rectangle", "chat"],
    ["Draw a circle on this canvas", "chat"],
    ["Make a text layer in the middle", "chat"],
    ["Make a new layout, but don't change anything.", "chat"],
    ["Give me feedback only, don't change the brand", "chat"],
    ["Just review the layout without changing anything", "chat"],
    ["Can you critique my poster?", "chat"],
    ["How can I build a new website?", "chat"],
    ["Explain how to extract a brand", "chat"],
    ["Can you tell me how to create a picture?", "chat"],
  ])("understands %s", (prompt, expected) => {
    expect(routeDesignPrompt(prompt, "design", true)).toBe(expected);
  });

  it.each([
    "Generate an image of a sunrise",
    "I want you to create a new photo of the sea on another layer",
    "Can you please make me a cinematic portrait of an astronaut?",
    "Add a generated image layer of a blue moon",
    "I'd like a new picture showing a valley",
    "Generate an image layer",
  ])("only uses the image provider for an explicit new picture – %s", text => {
    expect(routeDesignPrompt(text, "photo")).toBe("image");
  });

  it.each([
    "Blend the red one into the negative like a reflection and export a PNG",
    "Separate these two people into layers",
    "Create a layer with the photo of the swimmer already on this canvas",
    "I want to change the lighting in the image",
    "Generate an image from the current selection",
    "Generate an image out of these layers",
    "Can you make the portrait of my dog darker?",
    "I want a copy of the image with more contrast",
    "Give me a new layer with the portrait of the dog",
    "Generate a mask for the image of the house",
    "Make a photo of this selection",
    "What would a new image of the lake look like?",
    "How do I generate an image of a sunrise?",
    "Apply my brand to the current image",
    "Make a poster using this image",
    "Give me a picture of this layer without the background",
    "Make a new image from these layers",
    "Make a new image from the existing layers",
    "Generate a new photo from my selection",
    "Create a layer mask for the picture",
    "Make this image with the moon a little brighter",
  ])("keeps the open image as the target – %s", text => {
    expect(routeDesignPrompt(text, "photo")).toBe("photo");
  });

  it("targets an Infinity image unless the request concerns the board itself", () => {
    expect(routeDesignPrompt("Blend the two layers", "imageBoard", false, true)).toBe("photo");
    expect(routeDesignPrompt("Move this board to the left", "imageBoard", false, true)).toBe("chat");
    expect(routeDesignPrompt("Generate a photo of a forest", "imageBoard", false, true)).toBe("image");
  });

  it("honors the requested number of options within the composer range", () => {
    expect(variationCount("Show me two distinct options")).toBe(2);
    expect(variationCount("4 directions please")).toBe(4);
    expect(variationCount("Different variations of 4 products")).toBe(3);
  });

  it.each<[PartnerContext, string, string]>([
    ["website", "Make me a slide deck for launch day", "deck"],
    ["motion", "Generate an image of a skyline", "image"],
    ["slides", "How many slides do I need?", "chat"],
    ["image", "Make this image smaller", "chat"],
    ["image", "Design a site for my new restaurant", "webpage"],
    ["image", "An otter swimming at sunrise", "image"],
    ["website", "Keep it simple with one contact form", "webpage"],
  ])("treats the %s starter as context for %s", (context, prompt, route) => {
    expect(routeDesignPrompt(prompt, context)).toBe(route);
  });
});
