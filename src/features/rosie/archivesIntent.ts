export const ARCHIVES_HELP = "Describe what you want to find in Archives. For example, /archives Find the sources for the Observatory launch.";

export function archivesIntent(text: string): string | null {
  const explicit = /^\/archives(?:\s+|$)/i.exec(text);
  if (explicit) return text.slice(explicit[0].length).trim();
  const natural = /^(?:(?:please|rosie[, ]+|(?:can|could|would) you)\s*)*(?:(?:search|look in|check) (?:the )?archives(?:\s+(?:for|about|on))?|ask (?:the )?archives(?: specialist)?(?:\s+(?:about|for|to))?)\b[\s,:]*/i.exec(text);
  return natural ? text.slice(natural[0].length).trim() : null;
}
