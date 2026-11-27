export type EmpTaskRequest = { agent: string; project: string; brief: string };

export const EMP_TASK_EXAMPLE = '/emp "Agent name" in "Project name": Describe the task';
export const EMP_TASK_HELP = `Choose an existing EMP agent and project. Use ${EMP_TASK_EXAMPLE}.`;

export function empTaskIntent(text: string): EmpTaskRequest | "invalid" | null {
  const command = /^\/emp(?:\s|$)/i.test(text);
  const match = text.match(/^(?:\/emp\s+|(?:(?:rosie,?|please|(?:can|could|would) you)\s+)*(?:delegate|send|assign)\s+to\s+EMP\s+)["“]([^"”]+)["”]\s+in\s+["“]([^"”]+)["”]\s*:\s*([\s\S]+)$/i);
  if (!match) return command ? "invalid" : null;
  const [agent, project, brief] = match.slice(1).map(part => part.trim());
  return agent && project && brief ? { agent, project, brief } : "invalid";
}
