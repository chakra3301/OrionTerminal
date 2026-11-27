import { archivesIntent } from "./archivesIntent";
import { codeTaskIntent } from "./codeTaskIntent";
import { fxTaskIntent } from "./fxTaskIntent";
import { websiteBrief } from "./websiteIntent";
import type { ScheduledWorkRequest } from "./scheduledTaskWork";

export const SCHEDULE_RESEARCH_EXAMPLE = "/schedule 15m ";
export const SCHEDULE_RESEARCH_HELP = 'Try “In 15 minutes, search Archives for launch notes”, /schedule 1h /code "Project": Update the header, /schedule 30m /fx "Scene": Slow Aurora, or /schedule 1h /website Your brief.';

const durationMs: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000 };

export function scheduledResearchIntent(text: string, now = Date.now()): { question: string; dueAt: number; work?: ScheduledWorkRequest } | "invalid" | null {
  const explicit = /^\/schedule(?:\s|$)/i.test(text);
  const match = explicit
    ? /^\/schedule\s+(\d+)\s*(m|h|d)\s+([\s\S]+)$/i.exec(text)
    : /^in\s+(\d+)\s+(minutes?|hours?|days?)(?:\s*,\s*|\s+)([\s\S]+)$/i.exec(text);
  if (!match) return explicit ? "invalid" : null;
  const [, amount, unit, request] = match;
  if (!amount || !unit || !request) return "invalid";
  const input = request.trim();
  const question = archivesIntent(input);
  const code = codeTaskIntent(input);
  if (code && code !== "invalid" && code.research) return "invalid";
  const fx = fxTaskIntent(input);
  const site = websiteBrief(input);
  if ([question, code, fx, site].every(value => value === null)) return explicit ? "invalid" : null;
  const delay = Number(amount) * (durationMs[unit.charAt(0).toLowerCase()] ?? 0);
  const dueAt = now + delay;
  if (delay <= 0 || !Number.isSafeInteger(dueAt) || Number.isNaN(new Date(dueAt).getTime())) return "invalid";
  if (question) return { question, dueAt };
  if (code && code !== "invalid") return { question: code.project + " · " + code.brief, dueAt, work: { kind: "orion", request: code } };
  if (fx && fx !== "invalid") return { question: [fx.project, fx.board, fx.brief].filter(Boolean).join(" · "), dueAt, work: { kind: "fx", request: fx } };
  if (site) return { question: site, dueAt, work: { kind: "website", brief: site } };
  return "invalid";
}
