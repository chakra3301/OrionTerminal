export type GenerationMode = "generate" | "variations" | "webpage" | "deck" | "motion" | "illustrate" | "image";
export type PartnerContext = "design" | "fx" | "website" | "slides" | "motion" | "image" | "photo" | "imageBoard";
export type PartnerRoute = GenerationMode | "chat" | "photo" | "fx" | "refine" | "preview"
  | "critique" | "applyBrand" | "extractBrand" | "infer";

const outputs: [GenerationMode | "fx", RegExp][] = [
  ["variations", /\b(?:variations?|(?:different|distinct|several|[2-4]|two|three|four) (?:design )?(?:directions|versions|options|concepts|alternatives))\b/i],
  ["webpage", /\b(?:web\s?page|web\s?site|landing page|home\s?page|microsite|html page|site)s?\b/i],
  ["deck", /\b(?:decks?|slide ?show|presentation|slides)\b/i],
  ["motion", /\b(?:motion(?: graphics?)?|animated (?:loop|graphic|logo)|looping (?:animation|video)|motion study|animation)\b/i],
  ["fx", /\b(?:fx(?: (?:scene|layer|effect)s?)?|shaders?|glsl|webgl effects?)\b/i],
  ["illustrate", /\b(?:svg|vector(?: art| graphic| illustration)?|illustration)\b/i],
  ["image", /\b(?:image|picture|photo(?:graph)?|portrait|raster|rendered still)\b/i],
  ["generate", /\b(?:editable (?:canvas|design|layout|frame|mockup|screen)|full design|design (?:concept|mockup)|mockup|poster|flyer|brochure|wireframe|layout)\b/i],
];

const create = /^(?:make|build|generate|create|design|draw|compose|draft|render|give me|i (?:want|need|would like)|i['’]d like)\s+(?:me\s+)?/i;
const question = /^(?:how|why|what|when|where|which|is|are|do|does|should|can|could|would|tell me|explain|show me how|help me understand|thanks|thank you)\b/i;
const existing = /^(?:this|that|these|those|it|the|my|our|existing|selected|current)\b/i;
const feedbackOnly = /\b(?:without (?:making (?:any )?(?:changes|edits)|(?:changing|editing) anything)|no (?:edits|changes)|don['’]?t (?:edit|change|apply|fix)(?: anything)?(?=[.!?]*$)|feedback only|just (?:review|critique|explain))\b/i;

export function variationCount(brief: string) {
  const count = brief.match(/\b(two|three|four|[2-4]) (?:different |distinct )?(?:design )?(?:variations|directions|versions|options|concepts|alternatives)\b/i)?.[1]?.toLowerCase();
  return count === "four" || count === "4" ? 4 : count === "two" || count === "2" ? 2 : 3;
}

// Image generation starts a separate provider request. Editing the open Photo document
// (including duplicating, separating or compositing its pixels) stays with its native planner.
function newPhoto(brief: string): boolean {
  if (question.test(brief) || feedbackOnly.test(brief)) return false;
  const subject = brief.replace(create, "");
  if (existing.test(subject) || /\b(?:of|from|using|based on|out of) (?:this|these|that|those|(?:the )?(?:selected|current|original|existing)|(?:the |my |our )?(?:layers?|selection|canvas)|my (?:image|photo))\b/i.test(subject)) return false;
  if (/^(?:(?:add|insert|place) )?(?:an? )?(?:new )?(?:ai[- ]?)?generated (?:image|picture|photo|portrait|background)\b/i.test(subject)) return true;
  if (subject === brief || /^(?:to|you|it)\b/i.test(subject)) return false;
  const output = subject.split(/\b(?:of|showing|featuring|depicting|with|from|using|for|in|on|as)\b|[;.!?]/i, 1)[0]!.trim();
  return /\b(?:image|picture|photo(?:graph)?|portrait)(?: layer)?$/i.test(output) &&
    !/\b(?:copy|duplicate|version|mask|selection|background|existing|selected|current)\b/i.test(output);
}

function outputFor(subject: string) {
  // A landing page with a photo and a photo for a landing page have different destinations.
  const firstClause = subject.split(/\b(?:with|using|showing|featuring|including|for|on|in|of)\b|[;.!?]/i, 1)[0] ?? "";
  if (existing.test(firstClause)) return;
  if (/^(?:an? )?(?:new )?design\s*$/i.test(firstClause)) return "generate";
  let first = Infinity;
  let output: GenerationMode | "fx" | undefined;
  for (const [mode, pattern] of outputs) {
    const position = firstClause.search(pattern);
    if (position >= 0 && position < first) { first = position; output = mode; }
  }
  return output;
}

export function routeDesignPrompt(text: string, context: PartnerContext, hasArtifact = false, hasInfinity = false): PartnerRoute {
  const brief = text.trim().replace(/\s+/g, " ")
    .replace(/^(?:(?:please|(?:can|could|would) you|i (?:want|need) (?:you )?to|i['’]d like (?:you )?to|let['’]s|help me),?\s+)+/i, "");
  if (context === "photo") return newPhoto(brief) ? "image" : "photo";
  if (hasInfinity) {
    const subject = brief.match(/^(?:add|create|make|arrange|organize|lay out|align|stack|space|distribute|move|resize|rename|position|reposition|focus|open)\s+(.+)/i)?.[1];
    const object = subject?.split(/\b(?:with|using|for|on|inside|in|of|featuring)\b|[;.!?]/i, 1)[0];
    if (/^(?:return|go back|back) to (?:the )?(?:infinity|overview)\b/i.test(brief) ||
      (object && /\b(?:boards?|instances?)\b/i.test(object))) return "chat";
  }
  if (/^(?:(?:open|show|reopen|view|launch)(?: me)? (?:the |my |this |our )?(?:(?:page|site|website|deck|motion|live) )?preview|preview(?: (?:the |my |this |our )?(?:site|page|website|deck|presentation|animation|it|this))?)(?: please)?[.!?]*$/i.test(brief)) return "preview";
  if (context === "imageBoard") return newPhoto(brief) ? "image" : "photo";
  if (question.test(brief) || feedbackOnly.test(brief)) return context === "fx" ? "fx" : "chat";

  if (/^illustrate\s/i.test(brief)) return "illustrate";
  if (/^animate\s/i.test(brief) && context === "design") return "motion";
  const requested = brief.match(create);
  if (requested) {
    const output = outputFor(brief.slice(requested[0].length));
    if (output) return output;
  }
  if (/^(?:turn|convert|transform|make)\b.+?\binto /i.test(brief)) {
    const output = outputFor(brief.split(/\binto /i)[1]!);
    if (output && output !== "image") return output;
  }
  if (context === "fx") return "fx";
  if (context === "website" || context === "slides" || context === "motion") {
    if (hasArtifact) return "refine";
    return context === "website" ? "webpage" : context === "slides" ? "deck" : "motion";
  }
  if (/^(?:extract|capture|save|derive|pull|identify|build|create)\b.*\b(?:brand(?:ing| kit)?|design system|style guide)\b/i.test(brief)
    && /^(?:extract|capture|save|derive|pull|identify)\b|\bfrom (?:this|the|our|my)\b/i.test(brief)) return "extractBrand";
  if (/^(?:apply|use|match|restyle|align|make|bring|update)\b.*\b(?:brand(?:ing| kit)?|design system|style guide|on[- ]brand)\b/i.test(brief)) return "applyBrand";
  if (/^(?:critique|review|audit|evaluate)\b.*\b(?:refine|improve|fix|polish|correct|adjust)\b/i.test(brief)) return "critique";
  if (/^(?:critique|review|audit|evaluate|suggest|describe)\b/i.test(brief)) return "chat";

  if (/^(?:give me |show me )?(?:[2-4]|two|three|four|different|several) (?:different |distinct )?(?:design )?(?:variations|versions|directions|options|concepts|alternatives)\b/i.test(brief)) return "variations";
  if (/^(?:an? |some |new |(?:\d+)[- ]slide )/i.test(brief)) {
    const output = outputFor(brief);
    if (output) return output;
  }
  if (/^(?:make|give|set) (?:this|that|it|these|those|the|my|our|existing|selected|current)\b/i.test(brief) ||
    /^(?:add|put|move|delete|remove|select|group|ungroup|duplicate|rotate|resize|change|edit|align|update|fix|replace|rename|recolor|scale|crop|hide|show|undo|redo)\b/i.test(brief)) return "chat";

  if (requested && /\b(?:rectangle|square|ellipse|circle|line|text (?:box|layer)|shape|layer|frame|group)s?\b/i.test(brief)) return "chat";

  if (context === "image" && !existing.test(brief) && !existing.test(brief.replace(create, ""))) return "image";

  // Indirect creative briefs can imply an output without naming it. Ordinary canvas
  // commands, questions, and Photo plans never need an extra model turn.
  if (requested || /^(?:an? |some |new |imagine |sketch |we need |i['’]m |we['’]re |i am |i have |i['’]ve |i want |i need |looking for )/i.test(brief)) return "infer";
  return "chat";
}
