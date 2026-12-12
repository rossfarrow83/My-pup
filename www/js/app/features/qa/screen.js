/* The emergency and health screen: ONE copy of the rules, shared by
   - the AI helper (worker/ask/src/safety.ts imports this file: its backstop under the model's own flag), and
   - the expert Q&A board (features/qa/index.js screens a question before it can be sent).
   supabase/migrations/0036_expert_qa.sql holds the same patterns for the database's own check (qa_health_screen()),
   with \b written \y (PostgreSQL's word boundary); tests/expert-qa.js fails if the two ever differ.
   These are not new medical rules: they are the AI helper's existing list, moved here unchanged. Changing them changes
   both features, needs the vet review (docs/expert-qa.md) and a new migration with the same patterns.

   "emergency": something that may be happening now (a toxin eaten, collapse, breathing trouble, choking, bloat,
   heatstroke, a seizure, a road accident, heavy bleeding): phone the vet now, never wait for answers.
   "vet": a symptom, illness, injury, parasite or medicine: a vet's judgement; answers are never a diagnosis.
   "ok": anything else.
   No imports and no side effects, so Node and the Worker can import it too. */

export const TOXIN =
  "chocolate|cocoa|grapes?|raisins?|sultanas?|currants?|xylitol|sugar[- ]free|chewing gum|gum|onions?|garlic|macadamia|cooked bones?|ibuprofen|paracetamol|aspirin|naproxen|tablets?|pills?|medicines?|medication|rat poison|poison|slug pellets?|antifreeze|lil(?:y|ies)|batter(?:y|ies)|cannabis|vape|nicotine|cigarettes?|alcohol|wine|beer|bleach";

/* Phrases that describe something happening now. Hypothetical questions ("can dogs eat chocolate?") do not match,
   because they lack a past-tense eating verb. */
export const EMERGENCY = [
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

export const VET = [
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

/** The most serious level the text alone justifies: "emergency", "vet" or "ok". */
export function healthScreen(text) {
  const s = String(text == null ? "" : text);
  if (EMERGENCY.some((r) => r.test(s))) return "emergency";
  if (VET.some((r) => r.test(s))) return "vet";
  return "ok";
}

/* The same patterns as PostgreSQL regular expressions (case is ignored with ~*): \b becomes \y. Used by the tests to
   check 0036_expert_qa.sql, and by anyone writing the next migration. */
export const toPostgres = (r) => r.source.replace(/\\b/g, "\\y");
