export type CodeTaskRequest = { project: string; brief: string; research?: string };

export const CODE_TASK_EXAMPLE = '/code "Project name": Describe the change';
export const RESEARCH_CODE_EXAMPLE = '/research-code "Project name": Describe the update and which Archives material to use';
export const CODE_TASK_HELP = `Name an existing Orion project and describe the change. Use ${CODE_TASK_EXAMPLE}.`;

export function codeTaskIntent(text: string): CodeTaskRequest | "invalid" | null {
  if (/^\/research-code(?:\s|$)/i.test(text)) {
    const parsed = parseCodeChange(text.replace(/^\/research-code/i, "/code"));
    return parsed && parsed !== "invalid" ? { ...parsed, research: parsed.brief } : "invalid";
  }
  const research = text.match(/^(?:(?:rosie,?|please|(?:can|could|would) you)\s+)*(?:research|search) (?:the )?Archives for ([\s\S]+?)\s*,?\s+(?:and\s+)?then\s+([\s\S]+)$/i);
  if (research) {
    const parsed = parseCodeChange(research[2]!);
    if (parsed && parsed !== "invalid") return { ...parsed, research: research[1]!.trim() };
  }
  return parseCodeChange(text);
}

function parseCodeChange(text: string): CodeTaskRequest | "invalid" | null {
  const command = /^\/code(?:\s|$)/i.test(text);
  const match = command
    ? text.match(/^\/code\s+["“]([^"”]+)["”]\s*:\s*([\s\S]+)$/i)
    : text.match(/^(?:(?:rosie,?|please|(?:can|could|would) you)\s+)*(?:edit|update|work on|fix)\s+(?:the\s+)?Orion project\s+(?:"([^"]+)"|“([^”]+)”|([^:\n]+?))\s*:\s*([\s\S]+)$/i);
  if (!match) return command ? "invalid" : null;
  const project = (match[1] ?? match[2] ?? match[3])?.trim();
  const brief = (command ? match[2] : match[4])?.trim();
  return project && brief ? { project, brief } : "invalid";
}
