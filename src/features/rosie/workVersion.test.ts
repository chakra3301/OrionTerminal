import { expect, it } from "vitest";
import { archivesWorkVersion, codeWorkVersion, scheduledWorkVersion } from "./workVersion";
import type { ScheduledResearch } from "./scheduledResearch";

const schedule: ScheduledResearch = {
  id: "schedule", question: "Original brief", due_at: 0, state: "done", answer: "Result",
  kind: "archives", payload_json: null, attachment_json: null,
};
const originalHash = "a".repeat(64);
const revisedHash = "b".repeat(64);

it("binds a completed scheduled Archives report to the same version as a delegated report", async () => {
  const original = await scheduledWorkVersion(schedule);
  expect(original).toEqual(await archivesWorkVersion(schedule.id, schedule.answer));
  expect(await scheduledWorkVersion({ ...schedule, answer: "Updated report" })).not.toEqual(original);
  expect(await scheduledWorkVersion({ ...schedule, state: "paused" })).toBeUndefined();
});

it("uses saved file contents and the original schedule identity", async () => {
  const task = { id: schedule.id, files: ["index.html"], fileVersions: { "index.html": originalHash } };
  const receipt = { ...schedule, kind: "orion" as const };
  const version = await scheduledWorkVersion({ ...receipt, payload_json: JSON.stringify({ kind: "orion", task }) });
  expect(version).toEqual(await codeWorkVersion(task));
  expect(version?.scope).toBe("orion");
  expect(await codeWorkVersion({ ...task, fileVersions: { "index.html": revisedHash } })).not.toEqual(version);
  expect(await codeWorkVersion({ ...task, files: ["index.html", "style.css"] })).toBeUndefined();
  expect(await scheduledWorkVersion({ ...receipt, id: "other", payload_json: JSON.stringify({ kind: "orion", task }) })).toBeUndefined();
});

it("learns from completed FX and website artifacts with persisted version receipts", async () => {
  const fx = { ...schedule, kind: "fx" as const };
  const work = { kind: "fx", task: { id: fx.id }, revision: originalHash };
  expect(await scheduledWorkVersion({ ...fx, payload_json: JSON.stringify(work) })).toEqual({
    scope: "xdesign", artifactId: fx.id, revision: originalHash,
  });
  expect(await scheduledWorkVersion({ ...fx, payload_json: JSON.stringify({ ...work, revision: undefined }) })).toBeUndefined();
  expect(await scheduledWorkVersion({ ...fx, payload_json: "{" })).toBeUndefined();
  const website = { kind: "website", result: { artifacts: [{ kind: "site", id: "published", revision: originalHash }] } };
  expect(await scheduledWorkVersion({ ...schedule, kind: "website", payload_json: JSON.stringify(website) })).toEqual({
    artifactId: "published", revision: originalHash,
  });
});
