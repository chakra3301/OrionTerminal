import { describe, expect, it } from "vitest";
import { compactConversation } from "./conversationContext";

describe("agent request history", () => {
  it("sends short chats intact", () => {
    const history = [{ role: "user", content: "Use this project." }] as const;
    const input = [...history];
    expect(compactConversation(input)).toBe(input);
  });

  it("keeps recent messages and bounds even heavily escaped historical excerpts", () => {
    const history = Array.from({ length: 90 }, (_, index) => ({
      role: index % 2 ? "assistant" as const : "user" as const,
      content: `${index}: ${"\\\n".repeat(700)}`,
    }));
    const result = compactConversation(history);
    expect(result[0]?.content).toContain("Earlier conversation excerpts.");
    expect(result[0]?.content.length).toBeLessThan(6200);
    expect(result.slice(1).map(message => message.content).join("").length).toBeLessThanOrEqual(42_000);
    expect(result.at(-1)).toBe(history.at(-1));
    expect(history).toHaveLength(90);
  });

  it("recalls a matching early decision even after a long unrelated exchange", () => {
    const history = [
      { role: "assistant" as const, content: `${"Details. ".repeat(125)}\nThe Observatory publication date is December 12.\n${"Details. ".repeat(125)}` },
      ...Array.from({ length: 500 }, () => ({ role: "assistant" as const, content: "Unrelated migration details. ".repeat(40) })),
    ];
    expect(compactConversation(history, "Recall the Observatory publication date")[0]?.content)
      .toContain("December 12");
  });
});
