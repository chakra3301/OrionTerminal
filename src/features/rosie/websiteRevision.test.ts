// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { emptyScene } from "@/apps/xdesign/fx/fxModel";
import { emptyDoc } from "@/apps/xdesign/projectsStore";
import { sha256 } from "@/features/repoAnalysis/sourceText";
import { hasSpeedOverride, readPhoneCss, recordWebsiteRevision } from "./websiteRevision";
import type { WebsiteResult } from "./websiteWorkflow";

describe("Rosie website revision", () => {
  it("links the new site to its immediate predecessor and preserves the exact artwork input", async () => {
    const target = { title: "Rosie site", siteId: "site", designId: "design" };
    const image = { kind: "image", id: "a.png", author: "xdesign", revision: "a".repeat(64) } satisfies NonNullable<WebsiteResult["artifacts"]>[number];
    const base = { html: "<h1>Before</h1>", doc: emptyDoc() };
    const current = { ...base, html: "<h1>After</h1>" };
    const result = await recordWebsiteRevision({ ...target, artifacts: [image] }, base, current);
    const site = result.artifacts?.find(artifact => artifact.kind === "site");
    expect(site).toMatchObject({ id: "site", revision: await sha256(JSON.stringify(current.html)), previousRevision: await sha256(JSON.stringify(base.html)) });
    expect(site?.inputs).toContain(`a.png@${image.revision}`);
    expect(result.artifacts).toContainEqual(image);

    const next = await recordWebsiteRevision({ ...target, ...result, siteId: "site", designId: "design" }, current, { ...current, html: "<h1>Next</h1>" });
    expect(next.artifacts?.find(artifact => artifact.kind === "site")?.previousRevision).toBe(site?.revision);
  });

  it("edits base speed when a breakpoint changes opacity only, and leaves separately authored speeds alone", () => {
    const scene = emptyScene();
    scene.breakpoints = [{ id: "phone", name: "Phone", maxWidth: 480, layers: { aurora: { opacity: 0.78 } } }];
    expect(hasSpeedOverride(scene, "aurora")).toBe(false);
    scene.variations = [{ id: "slow", name: "Slow", layers: { aurora: { params: { speed: 0.15 } } } }];
    expect(hasSpeedOverride(scene, "aurora")).toBe(true);
    expect(hasSpeedOverride(scene, "another-layer")).toBe(false);
  });

  it("accepts matching layout properties and rejects missing targets, resources and markup", () => {
    const page = new DOMParser().parseFromString('<main><h1>Title</h1></main>', "text/html");
    const validate = (selector: string, declarations: Record<string, string>) =>
      readPhoneCss({ rules: [{ selector, declarations }] }, page);
    expect(validate("main h1", { "font-size": "28px" })).toHaveLength(1);
    expect(() => validate(".missing", { "font-size": "28px" })).toThrow();
    expect(() => validate("h1", { "background-image": "url(https://example.test/a)" })).toThrow();
    expect(() => validate("h1", { "width": "1px}</style>" })).toThrow();
  });
});
