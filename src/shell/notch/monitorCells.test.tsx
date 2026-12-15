import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Provider } from "@/features/agents/agentTypes";
import type { UsageRecord } from "@/features/agents/providerUsage";
import { providerCells } from "./monitorCells";

const now = Date.now();
const provider: Provider = { id: "a", kind: "custom", name: "Local", enabled: true, builtin: false, keyRef: "", baseUrl: "", models: [] };
const run: UsageRecord = { id: "x", providerId: "a", kind: provider.kind, model: "local", startedAt: now, updatedAt: now, endedAt: now, tokens: null };
const row = { round: 1, total: 100, instructions: 10, schemas: 15, messages: 40, toolResults: 35, images: 30, framing: 5, snapshot: null, snapshotLimit: 4194304 };
function detail(...records: UsageRecord[]) {
  return renderToStaticMarkup(<>{providerCells([provider], records, {}, now, null, 0)[0]!.detail}</>);
}

describe("last native run", () => {
  it("shows wire sizes without counting tool results twice or claiming token usage", () => {
    const html = detail({ ...run, contextBytes: [row, { ...row, round: 2, snapshot: 4194305 }] });
    for (const label of ["Not reported", "2 measured requests", "200 B", "Round 2", "100 B", "40 B incl. 35 B results", "Images / framing", "Recovery snapshot", "cannot be resumed"]) expect(html).toContain(label);
  });
  it("keeps missing readings unavailable even after a measured run with the same model", () => {
    expect(detail({ ...run, providerId: "b", contextBytes: [row] }, run, { ...run, contextBytes: [row] })).toContain("Request size unavailable");
    expect(detail({ ...run, contextBytes: [row] })).toContain("Unavailable");
    expect(detail({ ...run, kind: "codex_cli" })).not.toContain("Request size");
  });
});
