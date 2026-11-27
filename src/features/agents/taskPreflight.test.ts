import { beforeEach, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  selection: "agent:designer",
  fingerprint: vi.fn(),
  scope: "project:original",
  provider: { id: "openai", name: "OpenAI", kind: "openai", enabled: true, keyRef: "key-a", models: [{ id: "model", label: "Fixture model" }] },
  configuration: { model: "model", systemAppend: "Design guidance", allowedTools: ["read"] },
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: fixture.fingerprint }));
vi.mock("@/store/modelPrefsStore", () => ({ useModelPrefs: { getState: () => ({ modelFor: () => fixture.selection }) } }));
vi.mock("@/store/providersStore", () => ({ useProvidersStore: { getState: () => ({ providers: [fixture.provider] }) } }));
vi.mock("./resolveSend", () => ({ resolveSendFromStores: () => fixture.configuration }));
vi.mock("./dispatchSend", () => ({
  providerSessionIdentity: (provider: typeof fixture.provider) => `${provider.id}:${provider.keyRef}`,
  routeFor: () => ({ supported: true }),
  routeSupportsImages: () => false,
}));
vi.mock("./modelSelection", () => ({ owningProvider: () => fixture.provider, parseModelValue: () => ({ modelId: "model" }) }));

import { taskPreflight } from "./taskPreflight";

beforeEach(() => {
  fixture.selection = "agent:designer";
  fixture.scope = "project:original";
  fixture.provider.keyRef = "key-a";
  fixture.provider.kind = "openai";
  fixture.fingerprint.mockReset();
  fixture.configuration.allowedTools = ["read"];
});

it("keeps the pinned target and provider across resume and rejects changed grants at dispatch", async () => {
  const controller = new AbortController();
  const request = { surface: "xdesign" as const, scope: () => fixture.scope, signal: controller.signal };
  const first = await taskPreflight(request);
  expect(first.binding).toMatchObject({ label: "Fixture model", images: false });
  expect(first.binding.signature).toMatch(/^[a-f0-9]{64}$/);
  const resumed = await taskPreflight({ ...request, prior: first.binding });
  expect(resumed.check).not.toThrow();
  fixture.provider.keyRef = "key-b";
  await expect(taskPreflight({ ...request, prior: first.binding })).rejects.toThrow("model connection");
  fixture.provider.keyRef = "key-a";
  fixture.scope = "project:other";
  expect(resumed.check).toThrow("tool permissions changed");
  fixture.scope = "project:original";
  fixture.configuration.allowedTools.push("edit");
  expect(resumed.check).toThrow("tool permissions changed");
  controller.abort(new Error("Stopped"));
  expect(resumed.check).toThrow("Stopped");
});


it("pins the native subscription even when the configured provider row is unchanged", async () => {
  fixture.provider.kind = "codex_cli";
  fixture.fingerprint.mockResolvedValueOnce("original-account").mockResolvedValueOnce("other-account");
  const request = { surface: "xdesign" as const, scope: () => fixture.scope, signal: new AbortController().signal };
  const first = await taskPreflight(request);
  expect(first.binding.nativeAccount).toBe("original-account");
  expect(first.check.nativeAccount).toBe("original-account");
  await expect(taskPreflight({ ...request, prior: first.binding })).rejects.toThrow("model connection");
});
