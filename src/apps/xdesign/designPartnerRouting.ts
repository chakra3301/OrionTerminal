export type GenerationMode = "generate" | "variations" | "webpage" | "deck" | "motion" | "illustrate" | "image";
export type PartnerContext = "design" | "fx" | "website" | "slides" | "motion" | "image";
type PartnerRoute = GenerationMode | "chat" | "fx" | "refine";

const outputs: [GenerationMode | "fx", RegExp][] = [
  ["variations", /\b(?:variations?|(?:different|distinct|[2-9]|two|three) (?:directions|versions|concepts))\b/i],
  ["webpage", /\b(?:web\s?page|website|landing page|home\s?page|microsite|html page)s?\b/i],
  ["deck", /\b(?:(?:slide|pitch) deck|slide ?show|presentation|slides)\b/i],
  ["motion", /\b(?:motion graphics?|animated (?:loop|graphic)|looping (?:animation|video)|motion study|animation)\b/i],
  ["fx", /\b(?:fx(?: (?:scene|layer|effect)s?)?|shaders?|glsl|webgl effects?)\b/i],
  ["illustrate", /\b(?:svg|vector(?: art| graphic| illustration)?|illustration)\b/i],
  ["image", /\b(?:image|photo(?:graph)?|portrait|raster|rendered still)\b/i],
  ["generate", /\b(?:editable (?:canvas|design|layout|frame|mockup|screen)|full design|design (?:concept|mockup)|mockup|poster|layout)\b/i],
];

export function routeDesignPrompt(text: string, context: PartnerContext, hasArtifact = false, hasInfinity = false): PartnerRoute {
  const brief = text.trim().replace(/^(?:(?:please,?|(?:can|could|would) you|i want you to|i need you to|let['’]s)\s+)+/i, "");
  if (hasInfinity) {
    const subject = brief.match(/^(?:add|create|make|arrange|organize|lay out|align|stack|space|distribute|move|resize|rename|position|reposition|focus|open)\s+(.+)/i)?.[1];
    const object = subject?.split(/\b(?:with|using|for|on|inside|in|of|featuring)\b|[;.!?]/i, 1)[0];
    if (/^(?:return|go back|back) to (?:the )?(?:infinity|overview)\b/i.test(brief) ||
      (object && /\b(?:boards?|instances?)\b/i.test(object))) return "chat";
  }
  const create = /^(?:make|build|generate|create|design|draw|compose|draft|render|give me|i (?:want|need|would like))\s+/i;
  const requested = brief.match(create);
  if (requested) {
    const subject = brief.slice(requested[0].length);
    // A requested output comes before its ingredients, e.g. a landing page with an image.
    const firstClause = subject.split(/\b(?:with|using|showing|featuring|including|for|on|in|of)\b|[;.!?]/i, 1)[0] ?? "";
    if (!/^(?:this|that|it|the|my|our|existing|selected|current)\b/i.test(firstClause)) {
      let first = Infinity;
      let output: GenerationMode | "fx" | undefined;
      for (const [mode, pattern] of outputs) {
        const position = firstClause.search(pattern);
        if (position >= 0 && position < first) { first = position; output = mode; }
      }
      if (output) return output;
    }
  }
  if (context === "fx") return "fx";
  if (/^(?:how|why|what|when|where|which|is|does|should|can|could|would|thanks|thank you)\b/i.test(brief)) return "chat";
  if (context === "image" && /^(?:an?|some)\b/i.test(brief)) return "image";
  if (context === "website" || context === "slides" || context === "motion") {
    if (hasArtifact) return "refine";
    return context === "website" ? "webpage" : context === "slides" ? "deck" : "motion";
  }
  return "chat";
}
