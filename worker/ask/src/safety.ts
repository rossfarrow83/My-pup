/* Safety flag handling.
   The model sets the flag on the last line of its answer ("SAFETY: ok|vet|emergency"). As a backstop that does
   not depend on the model, the question itself is also checked against a short list of emergency and symptom
   phrases. The final flag is the more serious of the two: the backstop can raise the flag, never lower it. */
import type { Safety } from "./prompt";

const RANK: Record<Safety, number> = { ok: 0, vet: 1, emergency: 2 };
export const maxSafety = (...xs: Safety[]): Safety => xs.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), "ok");

const TOXIN =
  "chocolate|cocoa|grapes?|raisins?|sultanas?|currants?|xylitol|sugar[- ]free|chewing gum|gum|onions?|garlic|macadamia|cooked bones?|ibuprofen|paracetamol|aspirin|naproxen|tablets?|pills?|medicines?|medication|rat poison|poison|slug pellets?|antifreeze|lil(?:y|ies)|batter(?:y|ies)|cannabis|vape|nicotine|cigarettes?|alcohol|wine|beer|bleach";

/* Phrases that describe something happening now. Hypothetical questions ("can dogs eat chocolate?") do not match,
   because they lack a past-tense eating verb. */
const EMERGENCY: RegExp[] = [
  new RegExp(`\\b(?:ate|eaten|swallowed|chewed|licked|got into|has had|had some)\\b[^.?!]{0,60}\\b(?:${TOXIN})\\b`, "i"),
  new RegExp(`\\b(?:${TOXIN})\\b[^.?!]{0,40}\\b(?:ate|eaten|swallowed|chewed)\\b`, "i"),
  /\bpoisoned\b/i,
  /\bcollaps(?:e|ed|ing)\b/i,
  /\bunconscious\b|\bunresponsive\b|\bwon'?t wake\b/i,
  /\b(?:not|isn'?t|stopped|struggling|trouble|difficulty|hard|can'?t|cannot)\b[^.?!]{0,15}\bbreath(?:e|ing)\b/i,
  /\bchok(?:e|es|ed|ing)\b|\bgasping\b|\bblue (?:gums|tongue)\b/i,
  /\bbloat(?:ed|ing)?\b|\b(?:swollen|hard|tight|distended)\b[^.?!]{0,12}\b(?:belly|stomach|tummy|abdomen)\b|\bretching\b|\btrying to (?:be sick|vomit)\b/i,
  /\bheat ?stroke\b|\boverheat(?:ed|ing)\b|\b(?:left|locked) in (?:a|the) (?:hot )?car\b/i,
  /\bseizures?\b|\bconvuls|\b(?:having|had|having a|had a) fits?\b|\bfitting\b/i,
  /\bhit by a (?:car|van|bike|vehicle)\b|\brun over\b|\broad (?:accident|traffic accident)\b|\bcar accident\b/i,
  /\bbleeding (?:heavily|a lot|badly)\b|\bwon'?t stop bleeding\b|\bcan'?t stand\b|\bparaly[sz]ed\b/i
];

const VET: RegExp[] = [
  /\bvomit(?:s|ed|ing)?\b|\bbeing sick\b|\bthrow(?:s|ing|n)? up\b|\bthrew up\b/i,
  /\bdiarrh?o?ea\b|\bdiarrhea\b|\bblood(?:y)? (?:in|poo|stool|urine)\b/i,
  /\blimp(?:s|ed|ing)?\b|\blame\b/i,
  /\blethargic\b|\bno energy\b|\bnot eating\b|\boff (?:his|her|its|their) food\b|\bwon'?t eat\b/i,
  /\bcough(?:s|ed|ing)?\b|\bsneez(?:e|es|ing)\b/i,
  /\bitch(?:y|ing)?\b|\bscratching (?:a lot|constantly)\b|\brash\b|\bhair loss\b|\bbald patch/i,
  /\blump\b|\bswelling\b|\bdischarge\b|\bwound\b|\bcut (?:paw|pad)\b|\binfection\b|\bsore\b/i,
  /\bworms?\b|\bfleas?\b|\b(?:a|the) ticks?\b|\bticks? (?:on|in)\b/i,
  /\bdose\b|\bdosage\b|\bhow much (?:medicine|medication)\b|\bpainkiller\b|\bantibiotic/i
];

/** The most serious flag the question alone justifies, without asking the model. */
export function keywordSafety(text: string): Safety {
  if (EMERGENCY.some((r) => r.test(text))) return "emergency";
  if (VET.some((r) => r.test(text))) return "vet";
  return "ok";
}

const FLAG_LINE = /^[ \t]*\**SAFETY\**\s*:\s*\**\s*(ok|vet|emergency)\b.*$/gim;

/** Pulls the model's flag out of its answer. Returns the answer without the flag line(s). */
export function extractFlag(answer: string): { text: string; flag: Safety | null } {
  let flag: Safety | null = null;
  for (const m of answer.matchAll(FLAG_LINE)) flag = m[1].toLowerCase() as Safety;
  const text = answer.replace(FLAG_LINE, "").replace(/\n{3,}/g, "\n\n").trim();
  return { text, flag };
}
