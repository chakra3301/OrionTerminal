export type FxTaskRequest = { project: string; board?: string; brief: string };

export const FX_TASK_EXAMPLE = '/fx "Project name" / "Board name": Describe the edit';
export const FX_TASK_HELP = 'For a standalone scene, use /fx "Project name": Describe the edit. For an Infinity board, use ' + FX_TASK_EXAMPLE + ".";

/** Explicit names let Rosie bind the task before the model sees it. */
export function fxTaskIntent(text: string): FxTaskRequest | "invalid" | null {
  if (/^\/fx(?:\s|$)/i.test(text)) {
    const match = text.match(/^\/fx\s+["“]([^"”]+)["”](?:\s*\/\s*["“]([^"”]+)["”])?\s*:\s*([\s\S]+)$/i);
    return request(match?.[1], match?.[2], match?.[3]);
  }
  const match = text.match(/^(?:(?:rosie,?|please|(?:can|could|would) you)\s+)*(?:edit|revise|update|refine|tune)\s+(?:the\s+)?FX\s+(?:scene|project|board)\s+("[^"]+"|“[^”]+”|[^:\n]+?)(?:\s+in\s+("[^"]+"|“[^”]+”|[^:\n]+?))?\s*:\s*([\s\S]+)$/i);
  if (!match) return null;
  const unquote = (value: string) => value.replace(/^["“]|["”]$/g, "");
  const name = unquote(match[1]!);
  return request(match[2] ? unquote(match[2]) : name, match[2] ? name : undefined, match[3]);
}

function request(project?: string, board?: string, brief?: string): FxTaskRequest | "invalid" {
  if (!project?.trim() || !brief?.trim() || (board !== undefined && !board.trim())) return "invalid";
  return { project: project.trim(), board: board?.trim(), brief: brief.trim() };
}
