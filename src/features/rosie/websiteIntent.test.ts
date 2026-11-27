import { describe, expect, it } from "vitest";
import { websiteBrief, websiteRevisionBrief } from "./websiteIntent";

describe("Rosie website routing", () => {
  it.each([
    "Build me a responsive landing page for Undercurrent",
    "Rosie, could you make a new website for the exhibition?",
    "Please create a one-page website in cream and black",
  ])("routes affirmative requests to the website workflow: %s", prompt => {
    expect(websiteBrief(prompt)).toBe(prompt);
  });

  it.each([
    "Can you explain how to build a website?",
    "Don't build a website yet",
    "Make a design for my website",
    "Edit the existing website",
  ])("leaves other requests in chat: %s", prompt => {
    expect(websiteBrief(prompt)).toBeNull();
  });

  it("accepts an explicit brief and detects a missing brief", () => {
    expect(websiteBrief("/website  An editorial exhibition")).toBe("An editorial exhibition");
    expect(websiteBrief("/website")).toBe("");
  });
});


describe("Rosie website revision routing", () => {
  it("recognizes a revision request and an explicit command", () => {
    const request = "Rosie, can you improve the phone layout on the Undercurrent site?";
    expect(websiteRevisionBrief(request)).toBe(request);
    expect(websiteRevisionBrief("/revise Slow down Aurora")).toBe("Slow down Aurora");
  });

  it("leaves creation, unrelated edits, and informational questions alone", () => {
    for (const request of ["Build a website", "Update this note", "How do I revise this website?"]) {
      expect(websiteRevisionBrief(request)).toBeNull();
    }
  });
});
