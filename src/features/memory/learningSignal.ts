export type LearningSignal = {
  label: string;
  text: string;
  kind: "preference" | "feedback";
  studioWide: boolean;
  outcome?: "accepted" | "rejected";
};

const standingPreference = /^(?:please\s+)?(?:from now on[, ]+|going forward[, ]+|for future (?:requests|tasks)[, ]+|remember (?:that\s+)?(?:i\s+)?|i\s+(?:usually\s+)?prefer\s+)/i;
const outcome = /^(?:that worked|this worked|that looks (?:good|better)|much better|that's (?:better|perfect)|that didn['’]t work|that missed the mark)[.!]\s+(?:please\s+)?(?:next time[, ]+|going forward[, ]+|keep using\s+|stick with\s+)/i;
// Only plain, bounded preferences are eligible. Tool authority always stays with the current request.
const privateOrOperational = /https?:\/\/|\S@\S|[<>`{}\[\]]|\b(?:secrets?|credentials?|passwords?|api[- ]?keys?|access tokens?|private key|system prompts?|permissions?|ssh|sudo|shell commands?|rm -rf|phone number|home address|credit card|card number|medical records?|diagnosis)\b|\b(?:send|upload|publish|deploy|purchase|transfer|delete|share|forward|install|execute|run)\b/i;
const temporary = /\b(?:this (?:one|time|scene|shot|document|file|project|task|example|round|card)|just once|for now|until tomorrow)\b/i;
const unresolved = /^(?:use\s+)?(?:it|that|those|these|the same|my last)\b/i;
const acrossStudio = /(?:,?\s+(?:across|in)\s+(?:all (?:Studio )?apps|Orion Studio|Studio))$/i;
const categories: Array<{ label: string; pattern: RegExp }> = [
  { label: "Response length", pattern: /\b(?:(?:short|brief|concise|detailed|longer|terse|succinct) (?:answers|responses|replies|explanations)|(?:answers|responses|replies|explanations) (?:short|brief|concise|detailed))\b/i },
  { label: "Response format", pattern: /\b(?:bullet points?|numbered lists?|plain english|plain language|step.by.step explanations)\b/i },
];

export function learningSignal(message: string, hasPriorReply: boolean): LearningSignal | undefined {
  const line = message.trim().replaceAll("’", "'");
  if (!line || line.length > 450 || /[\r\n?"“”]/.test(line)) return;
  const feedback = hasPriorReply ? line.match(outcome) : null;
  const preference = line.match(standingPreference);
  const intro = feedback ?? preference;
  if (!intro) return;

  const body = line.slice(intro[0].length).trim().replace(/[.!]+$/, "").trim();
  const studioWide = acrossStudio.test(body);
  const text = body.replace(acrossStudio, "");
  if (text.length < 8 || text.length > 260 || /[.!][ ]/.test(text) || unresolved.test(text) ||
      privateOrOperational.test(text) || temporary.test(text)) return;
  // A named target lets a later correction update the same topic.
  const named = text.match(/\s+for\s+([\p{L}\p{N}][\p{L}\p{N}' /-]{2,59})$/iu);
  const when = text.match(/^when\s+(.{3,60}?),\s+\S/i);
  let label = named?.[1] ?? when?.[1] ?? categories.find(({ pattern }) => pattern.test(text))?.label;
  if (!label || /^(?:it|them|this|that|me|my|all|everything|every time|our|a|the same|future tasks)\b/i.test(label)) return;
  label = label[0]!.toUpperCase() + label.slice(1);
  return { label, text, kind: feedback ? "feedback" : "preference", studioWide,
    outcome: feedback ? /(?:didn't work|missed the mark)/i.test(feedback[0]) ? "rejected" : "accepted" : undefined };
}
