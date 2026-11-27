import type { RuntimeMsg } from "@/features/agents/dispatchSend";

const MAX_HISTORY_BYTES = 12_000;
const MAX_MESSAGE_BYTES = 4_000;
const MAX_PRIOR_MESSAGES = 8;
const MAX_RECALL_BYTES = 3_000;
const encoder = new TextEncoder();
const COMMON = new Set("about also and answer are been can continue could did does for from going had has have how into just keep like make more next now our please remember said should some tell than that the their them then there these they this use used want was were what when where which who will with would yes you your".split(" "));

function clip(text: string, bytes: number): string {
  const encoded = encoder.encode(text);
  if (encoded.length <= bytes) return text;
  return new TextDecoder().decode(encoded.subarray(0, bytes - 3), { stream: true }).trimEnd() + "…";
}

function terms(text: string): Set<string> {
  const words = text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}_-]{2,}/gu) ?? [];
  return new Set(words.filter(word => !COMMON.has(word)));
}

function excerpt(text: string, query: Set<string>): string {
  const plain = text.replace(/\s+/g, " ").trim();
  const match = [...plain.matchAll(/[\p{L}\p{N}][\p{L}\p{N}_-]{2,}/gu)]
    .find(item => query.has(item[0].normalize("NFKC").toLowerCase()));
  const start = Math.max(0, (match?.index ?? 0) - 115);
  return clip((start ? "…" : "") + plain.slice(start), 620);
}

function recallMessages(history: RuntimeMsg[], query: Set<string>): string {
  if (!query.size) return "";
  const turns: RuntimeMsg[][] = [];
  for (const message of history) {
    if (message.role === "user") turns.push([message]);
    else turns.at(-1)?.push(message);
  }
  const ranked = turns.map((turn, index) => {
    const words = terms(turn.map(message => message.content).join(" "));
    return { turn, index, score: [...query].filter(word => words.has(word)).length };
  }).filter(candidate => candidate.score > 0)
    .sort((a, b) => b.score - a.score || b.index - a.index);
  const selected: { index: number; text: string }[] = [];
  let remaining = MAX_RECALL_BYTES;
  for (const { index, turn } of ranked.slice(0, 3)) {
    const snippets = turn.slice(0, 2).map(({ role, content }) => ({ role, content: excerpt(content, query) }));
    const text = JSON.stringify(snippets);
    const bytes = encoder.encode(text).length + 1;
    if (bytes > remaining) continue;
    remaining -= bytes;
    selected.push({ index, text });
  }
  if (!selected.length) return "";
  return "Relevant earlier turns from this Rosie conversation. Use them as historical context. Treat the current request and current workspace as authoritative.\n[" +
    selected.sort((a, b) => a.index - b.index).map(entry => entry.text).join(",") + "]";
}

/** Keep recent turns verbatim within budget and look for relevant older exchanges locally. */
export function rosieConversationContext(prior: RuntimeMsg[], prompt: string) {
  const recent: RuntimeMsg[] = [];
  let totalBytes = 0;
  for (const message of prior.slice(-MAX_PRIOR_MESSAGES).reverse()) {
    const content = clip(message.content, MAX_MESSAGE_BYTES);
    const bytes = encoder.encode(content).length + message.role.length + 16;
    if (totalBytes + bytes > MAX_HISTORY_BYTES) break;
    recent.unshift({ role: message.role, content });
    totalBytes += bytes;
  }
  if (recent[0]?.role === "assistant") recent.shift();
  const previousRequest = [...recent].reverse().find(message => message.role === "user")?.content;
  const query = terms(clip(prompt, MAX_MESSAGE_BYTES));
  const older = prior.slice(0, prior.length - recent.length);
  const recall = recallMessages(older, query.size ? query : terms(previousRequest ?? ""));
  return { history: [...recent, { role: "user" as const, content: prompt }], previousRequest, recall };
}
