import { CODE_TASK_EXAMPLE, RESEARCH_CODE_EXAMPLE } from "./codeTaskIntent";
import { EMP_TASK_EXAMPLE } from "./empTaskIntent";
import { FX_TASK_EXAMPLE } from "./fxTaskIntent";

type RosieCommand = {
  name: `/${string}`;
  description: string;
  examples?: string[];
};

export const ROSIE_COMMANDS: RosieCommand[] = [
  { name: "/help", description: "Explain how to use Rosie’s commands" },
  { name: "/commands", description: "List every command" },
  { name: "/fx", description: "Edit an FX scene or an FX board in Infinity",
    examples: ['/fx "Project name": Describe the edit', FX_TASK_EXAMPLE] },
  { name: "/code", description: "Delegate a change to an existing Orion project", examples: [CODE_TASK_EXAMPLE] },
  { name: "/archives", description: "Find and summarize material in Archives",
    examples: ["/archives Find the notes about the Observatory launch"] },
  { name: "/research-code", description: "Research in Archives, then apply the findings in Orion",
    examples: [RESEARCH_CODE_EXAMPLE] },
  { name: "/emp", description: "Delegate a task to an existing EMP agent and project", examples: [EMP_TASK_EXAMPLE] },
  { name: "/browse", description: "Share a tab in Orion Browser with Rosie",
    examples: ["/browse Summarize this page", "/browse --visual Describe the layout", "/browse https://tauri.app/ Find the macOS installation guide"] },
  { name: "/website", description: "Build a website from a brief",
    examples: ["/website Build a portfolio with a motion hero and a contact page"] },
  { name: "/revise", description: "Revise a website Rosie built in this conversation",
    examples: ["/revise Simplify the typography and reduce the hero motion"] },
  { name: "/schedule", description: "Schedule Archives research, an Orion edit, an FX edit or a website build",
    examples: [
      '/schedule 15m /archives Find the launch notes',
      '/schedule 1h /code "Project": Update the header',
      '/schedule 1h /fx "Scene": Slow Aurora',
      '/schedule 1d /website Build a portfolio for a photographer',
    ] },
];

export function matchingRosieCommands(draft: string) {
  const prefix = draft.trimStart().toLowerCase();
  if (!/^\/[a-z-]*$/.test(prefix)) return [];
  return ROSIE_COMMANDS.filter(command => command.name.startsWith(prefix));
}

export function rosieCommandGuide(draft: string) {
  const command = draft.trim().toLowerCase();
  return command === "/help" ? "help" : command === "/commands" ? "commands" : null;
}

export function browserCommand(draft: string): string | null {
  const match = /^\/browse(?:\s+(.*))?$/is.exec(draft.trim());
  return match ? match[1]?.trim() ?? "" : null;
}
