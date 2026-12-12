/* The expert Q&A board's pure rules (expertQA flag; docs/expert-qa.md). No page, no network.

   The database (supabase/migrations/0036_expert_qa.sql) checks all of this again: these only let the app say what is
   wrong before anything is sent. The patterns mirror qa_contact_details, qa_personal_data and qa_self_promotion
   (PostgreSQL's \m and \M are \b here, [[:space:]] is \s); tests/expert-qa.js runs the same samples through both. */

/* The fixed lists (qa_topics() and qa_age_bands()). */
export const TOPICS = ["house_training", "sleep", "feeding", "chewing_biting", "training", "socialising", "behaviour", "health_care", "grooming", "getting_ready", "other"];
export const AGE_BANDS = ["not_home", "under_12w", "3_6m", "6_12m", "over_1y"];
export const PROFESSIONS = ["vet", "trainer", "behaviourist"];
export const REPORT_REASONS = ["harmful_advice", "unsafe", "contact_details", "harassment", "dog_welfare", "spam", "other"];
export const REJECT_CATEGORIES = ["personal_data", "urgent", "not_a_question", "duplicate", "unsuitable", "other"];
export const LIMITS = { title: [10, 120], body: [20, 2000], answer: [20, 3000], note: 500, search: [2, 60] };

/* Phone numbers, email addresses, links and bare web addresses, a street address, "Flat 3", a full UK postcode. */
const CONTACT = [
  /(\+|\b0)[0-9]([ ().-]?[0-9]){8,}/,
  /\b\(?[2-9][0-9]{2}\)?[ .-]?[0-9]{3}[ .-]?[0-9]{4}\b/,
  /[^\s@]+@[^\s@]+\.[a-z]{2,}/i,
  /(https?:\/\/|www\.)/i,
  /\b[a-z0-9][a-z0-9-]*\.(com|co\.uk|org\.uk|uk|org|net|io|info|biz|de|wales|cymru|scot|ie|eu)\b/i,
  /\b[0-9]{1,4}[a-z]?,?\s+([a-z'-]+\s+){0,2}(street|st|road|rd|avenue|ave|lane|ln|close|drive|dr|crescent|court|terrace|gardens|grove|mews|square|strasse|straße|gasse|allee|rue)\b/i,
  /(straße|strasse|gasse|allee|weg)\s*[0-9]{1,4}\b/i,
  /\b(flat|apartment|apt|unit)\s*[0-9]/i,
  /\b[a-z]{1,2}[0-9][a-z0-9]?\s*[0-9][abd-hjlnp-uw-z]{2}\b/i
];
/* Asking to be contacted, or giving away who you are. There are no private messages, so nobody should ask for one. */
const PERSONAL = [
  /\b(dm|pm|message|messages|text|call|ring|phone|email|e-mail|whatsapp|contact|inbox)\s+(me|us)\b/i,
  /\b(my|our)\s+(number|phone|mobile|email|e-mail|insta|instagram|facebook|snapchat|tiktok|whatsapp|handle|username|surname)\b/i,
  /\b(find|add|follow)\s+(me|us)\s+on\b/i,
  /\b(private|direct)\s+(message|messages|chat)\b/i,
  /\b(get|be|keep)\s+in\s+touch\b/i,
  /\bmy\s+(full\s+)?name\s+is\b/i,
  /(^|[\s(])@[a-z0-9_.]{2,}/i,
  /\b(ruf|schreib)\s+(mich|mir)\b|\bmeine\s+(nummer|handynummer|e-mail)\b|\bmein\s+name\s+ist\b/i
];
/* An expert advertising their own business in an answer. */
const PROMO = [
  /\bbook[a-z]*\s+(a\s+[a-z]+\s+)?(in\s+)?with\s+(me|us)\b/i,
  /\b(visit|see|check\s+out|try|join)\s+(my|our)\s+(website|site|page|shop|store|clinic|practice|business|company|classes|class|courses?|channel)\b/i,
  /\b(discount|promo|promotion|voucher|referral)\s+code\b/i,
  /\b(my|our)\s+(website|web\s+site|online\s+shop|youtube|channel)\b/i
];
export const PATTERNS = { contact: CONTACT, personal: PERSONAL, promo: PROMO };

const any = (list, s) => { const x = String(s || ""); return x !== "" && list.some((r) => r.test(x)); };
export const hasContact = (s) => any(CONTACT, s);
export const hasPersonal = (s) => any(PERSONAL, s);
export const hasPromo = (s) => any(PROMO, s);

/* The first problem with a piece of text, in the order the database checks: "contact_details", "personal_data",
   "self_promotion" (answers only) or "" (fine as far as the app can tell; the word filter runs in the database). */
export function textProblem(s, answer = false) {
  if (hasContact(s)) return "contact_details";
  if (hasPersonal(s)) return "personal_data";
  if (answer && hasPromo(s)) return "self_promotion";
  return "";
}

/* A question form's first problem: "invalid_title", "invalid_body", "invalid_topic", "invalid_age" or a textProblem. */
export function questionProblem(q) {
  const title = String(q.title || "").trim(), body = String(q.body || "").trim();
  if (title.length < LIMITS.title[0] || title.length > LIMITS.title[1]) return "invalid_title";
  if (body.length < LIMITS.body[0] || body.length > LIMITS.body[1]) return "invalid_body";
  if (!TOPICS.includes(q.topic)) return "invalid_topic";
  if (!AGE_BANDS.includes(q.age_band)) return "invalid_age";
  return textProblem(title) || textProblem(body);
}

/* The one link an expert may show: their approved directory listing's website, only if it is a plain https address. */
export function safeListingUrl(u) {
  try { const x = new URL(String(u || "")); return x.protocol === "https:" && !x.username && !x.password ? x.href : ""; } catch (e) { return ""; }
}
