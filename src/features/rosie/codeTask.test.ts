import { describe, expect, it } from "vitest";
import { matchCodeProject } from "./codeTask";
import { codeTaskIntent } from "./codeTaskIntent";

describe("Orion coding delegation", () => {
  it("extracts an explicit saved project and its full brief", () => {
    const expected = { project: "Studio Site", brief: "Update the heading.\nRun the tests." };
    expect(codeTaskIntent('/code "Studio Site": Update the heading.\nRun the tests.')).toEqual(expected);
    expect(codeTaskIntent("Edit the Orion project Studio Site: Update the heading.\nRun the tests.")).toEqual(expected);
    expect(codeTaskIntent("/code Update the heading")).toBe("invalid");
    expect(codeTaskIntent("How do I use the Orion coding agent?")).toBeNull();
  });

  it("rejects ambiguous names and selects a specific ID without the active project", () => {
    const projects = [
      { id: "one", root_path: "/work/one", name: "Studio Site", last_opened_at: 1 },
      { id: "two", root_path: "/work/two", name: "Studio Site", last_opened_at: 2 },
    ];
    expect(() => matchCodeProject(projects, "studio site")).toThrow(expect.objectContaining({ choices: [
      { project: "one", label: "/work/one" }, { project: "two", label: "/work/two" },
    ] }));
    expect(() => matchCodeProject(projects, "Missing")).toThrow("isn’t in Orion’s recent projects");
    expect(matchCodeProject(projects, "one")).toEqual({
      projectId: "one", projectName: "Studio Site", rootPath: "/work/one",
    });
  });

  it("keeps the Archives search and Orion edit in one brief", () => {
    expect(codeTaskIntent('Search Archives for the Observatory launch, then edit Orion project "Studio Site": Update the heading and run tests.')).toEqual({
      project: "Studio Site", brief: "Update the heading and run tests.", research: "the Observatory launch",
    });
    expect(codeTaskIntent('/research-code "Studio Site": Use Observatory notes to update the heading.')).toEqual({
      project: "Studio Site", brief: "Use Observatory notes to update the heading.", research: "Use Observatory notes to update the heading.",
    });
    expect(codeTaskIntent("Search Archives for the Observatory launch")).toBeNull();
  });
});
