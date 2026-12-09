import { describe, expect, it } from "vitest";
import { archivesIntent } from "./archivesIntent";
import { codeTaskIntent } from "./codeTaskIntent";
import { empTaskIntent } from "./empTaskIntent";
import { fxTaskIntent } from "./fxTaskIntent";
import { scheduledResearchIntent } from "./scheduledResearchIntent";
import { browserCommand, matchingRosieCommands, ROSIE_COMMANDS, rosieCommandGuide } from "./slashCommands";
import { websiteBrief, websiteRevisionBrief } from "./websiteIntent";

describe("Rosie slash commands", () => {
  it("lists and filters commands only while entering the prefix", () => {
    expect(matchingRosieCommands("/")).toEqual(ROSIE_COMMANDS);
    expect(matchingRosieCommands("  /RE").map(command => command.name)).toEqual(["/research-code", "/revise"]);
    expect(matchingRosieCommands("/fx ")).toEqual([]);
    expect(matchingRosieCommands("Look in /archives")).toEqual([]);
    expect(rosieCommandGuide(" /Help ")).toBe("help");
    expect(rosieCommandGuide("/commands")).toBe("commands");
    expect(rosieCommandGuide("/help wanted")).toBeNull();
    expect(browserCommand(" /Browse Find links ")).toBe("Find links");
    expect(browserCommand("/browser")).toBeNull();
  });

  it("documents syntax accepted by each existing workflow", () => {
    const routes = new Map<string, (input: string) => unknown>([
      ["/fx", fxTaskIntent], ["/code", codeTaskIntent], ["/archives", archivesIntent],
      ["/research-code", codeTaskIntent], ["/emp", empTaskIntent], ["/website", websiteBrief],
      ["/revise", websiteRevisionBrief], ["/schedule", scheduledResearchIntent],
      ["/browse", browserCommand],
    ]);
    for (const command of ROSIE_COMMANDS) {
      if (rosieCommandGuide(command.name)) continue;
      const parse = routes.get(command.name);
      expect(parse, command.name).toBeDefined();
      expect(command.examples?.length, command.name).toBeGreaterThan(0);
      for (const example of command.examples ?? []) {
        const result = parse?.(example);
        expect(result, example).toBeTruthy();
        expect(result, example).not.toBe("invalid");
      }
    }
  });
});
