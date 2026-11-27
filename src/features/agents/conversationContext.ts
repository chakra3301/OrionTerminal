const RECENT_LIMIT = 42_000;
const EXCERPT_LIMIT = 6_000;
const MAX_RECENT_MESSAGES = 64;

type Message = { role: "user" | "assistant"; content: string };

const terms = (text: string) => new Set(text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}_-]{4,}/gu) ?? []);

export function compactConversation(history: Message[], request = ""): Message[] {
  let start = history.length;
  let length = 0;
  while (start > 0 && history.length - start < MAX_RECENT_MESSAGES) {
    const next = history[start - 1]!;
    if (length + next.content.length > RECENT_LIMIT && start !== history.length) break;
    length += next.content.length;
    start--;
  }
  if (!start) return history;

  const query = terms(request.slice(0, 4_000));
  const candidates = history.slice(0, start).map(({ content }, index) => {
    const words = terms(content);
    const score = [...query].filter(word => words.has(word)).length;
    return { index, score };
  }).sort((a, b) => b.score - a.score || b.index - a.index);
  const chosen: { index: number; excerpt: string }[] = [];
  let remaining = EXCERPT_LIMIT;
  for (const { index, score } of candidates) {
    if (remaining <= 500) break;
    const { role, content } = history[index]!;
    let text = content;
    if (content.length > 560) {
      const match = score && [...content.matchAll(/[\p{L}\p{N}_-]{4,}/gu)]
        .find(word => query.has(word[0].normalize("NFKC").toLowerCase()));
      if (match) {
        const offset = Math.max(0, Math.min(match.index - 160, content.length - 560));
        text = `${offset ? "… " : ""}${content.slice(offset, offset + 560)}${offset + 560 < content.length ? " …" : ""}`;
      } else text = `${content.slice(0, 320)} … ${content.slice(-240)}`;
    }
    const excerpt = JSON.stringify({ role, content: text });
    if (excerpt.length + 1 > remaining) continue;
    remaining -= excerpt.length + 1;
    chosen.push({ index, excerpt });
  }
  const excerpts = chosen.sort((a, b) => a.index - b.index).map(item => item.excerpt);
  return [
    {
      role: "user",
      content: `Earlier conversation excerpts. Use as historical context. Recheck details against the current request and workspace.\n[${excerpts.join(",")}]`,
    },
    ...history.slice(start),
  ];
}
