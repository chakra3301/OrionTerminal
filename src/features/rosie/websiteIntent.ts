export function websiteBrief(input: string): string | null {
  const text = input.trim();
  const explicit = /^\/website\b\s*/i.exec(text);
  if (explicit) return text.slice(explicit[0].length).trim();
  return /^(?:(?:please|rosie[, ]+)\s*|(?:can|could|would) you\s+)*(?:build|create|make|design|generate)\s+(?:(?:me|us)\s+)?(?:(?:a|an|the|new|responsive|one-page|single-page|marketing|static)\s+)*(?:website|web site|landing page)\b/i.test(text)
    ? text
    : null;
}

export function websiteRevisionBrief(input: string): string | null {
  const text = input.trim();
  const explicit = /^\/revise\b\s*/i.exec(text);
  if (explicit) return text.slice(explicit[0].length).trim();
  return /^(?:(?:please|rosie[, ]+)\s*|(?:can|could|would) you\s+)*(?:revise|update|improve|edit|refine|polish)\b[^.!?\n]{0,90}\b(?:website|site|landing page)\b/i.test(text)
    ? text
    : null;
}
