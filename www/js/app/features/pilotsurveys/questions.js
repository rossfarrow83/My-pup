/* The closed pilot's entry and exit surveys (pilotSurveys flag; docs/pilot-surveys.md): which questions, in which order,
   and the answers each may take. The wording is in content/<locale>/strings-pilotsurveys.json, word for word from the
   pilot's research plan (trial-run-business/pilot/research-plan.md, "Entry survey" S1 to S6 and "Exit survey" E1 to
   E14). Plain data and pure functions, no imports: the admin console's Surveys section (js/admin/pilot-surveys.js) uses
   the same lists, and supabase/migrations/0043_pilot_surveys.sql checks the same rules (pilot_survey_valid()).

   Kinds:
     choice  one of options (a radio group). extra: an optional field under it (a number, or a short free text).
     grid    one choice per row, each row from scale (a radio group per row, all on one page).
     text    free text, optional, at most TEXT_MAX characters.
   Every question can be skipped. Free text (FREE) never goes into usage statistics, and is exported for quoting only
   when the person answered yes to E14 (QUOTE). */
export const TEXT_MAX = 1000;
export const COURSES = ["puppy", "kitten", "rescue"];
export const TOPICS = ["toilet", "nights", "alone", "body", "vet", "safe"];
export const PARTS = ["lessons", "sim", "test", "plate", "clips"];
export const LIKELY = ["definitely", "probably", "not_sure", "probably_not", "definitely_not"];
export const CONFIDENCE = [1, 2, 3, 4, 5];
export const ENJOY = [1, 2, 3, 4, 5, "not_tried"];
export const QUOTE = "E14";

export const SURVEYS = {
  entry: [
    { id: "S1", kind: "choice", options: COURSES, labels: "course" },
    { id: "S2", kind: "choice", options: ["no", "yes"], labels: "yesno", extra: { id: "S2_days", kind: "number", min: 0, max: 3650 } },
    { id: "S3", kind: "choice", options: ["no", "yes"], labels: "yesno", extra: { id: "S3_which", kind: "text" } },
    { id: "S4", kind: "text" },
    { id: "S5", kind: "text" },
    { id: "S6", kind: "grid", rows: TOPICS, rowLabels: "topic", scale: CONFIDENCE, scaleLabels: "confidence" }
  ],
  exit: [
    { id: "E1", kind: "choice", options: COURSES, labels: "course" },
    { id: "E2", kind: "choice", options: ["all", "most", "half", "little", "hardly"], labels: "amount" },
    { id: "E3", kind: "choice", options: ["time", "interest", "broken", "pet_home", "expected", "other"], labels: "reason", extra: { id: "E3_other", kind: "text" } },
    { id: "E4", kind: "grid", rows: PARTS, rowLabels: "part", scale: ENJOY, scaleLabels: "enjoy" },
    { id: "E5", kind: "choice", options: LIKELY, labels: "likely" },
    { id: "E6", kind: "grid", rows: TOPICS, rowLabels: "topic", scale: CONFIDENCE, scaleLabels: "confidence" },
    { id: "E7", kind: "text" },
    { id: "E8", kind: "choice", options: LIKELY, labels: "likely", price: true },
    { id: "E9", kind: "choice", options: LIKELY.concat(["only_one"]), labels: "likely", price: true },
    { id: "E10", kind: "choice", options: ["learner", "household", "neither"], labels: "pick", price: true },
    { id: "E11", kind: "text" },
    { id: "E12", kind: "text" },
    { id: "E13", kind: "text" },
    { id: QUOTE, kind: "choice", options: ["yes", "no"], labels: "yesno" }
  ]
};
export const SURVEY_IDS = Object.keys(SURVEYS);
export const questionCount = (survey) => (SURVEYS[survey] || []).length;

/* The free-text fields of a survey: its text questions and its text extras. */
export const FREE = {};
for (const s of SURVEY_IDS) FREE[s] = SURVEYS[s].flatMap((q) => (q.kind === "text" ? [q.id] : q.extra && q.extra.kind === "text" ? [q.extra.id] : []));

/* A survey's answers as they may be kept or sent: { answers, free, quote }. answers holds the choices only (grids as
   { row: value }, and S2_days as a whole number); free holds the free text (trimmed, at most TEXT_MAX characters); quote
   is E14's "yes" or "no", or null (its own field, never among the answers). Anything else is dropped, so a skipped
   question is simply absent. */
export function cleanAnswers(survey, raw) {
  const qs = SURVEYS[survey] || [], a = raw && typeof raw === "object" ? raw : {};
  const answers = {}, free = {};
  let quote = null;
  const text = (v) => (typeof v === "string" ? v.trim().slice(0, TEXT_MAX) : "");
  for (const q of qs) {
    const v = a[q.id];
    if (q.kind === "text") { const s = text(v); if (s) free[q.id] = s; continue; }
    if (q.kind === "choice") {
      if (q.options.includes(v)) { if (q.id === QUOTE) quote = v; else answers[q.id] = v; }
      if (q.extra) {
        const x = a[q.extra.id];
        if (q.extra.kind === "text") { const s = text(x); if (s) free[q.extra.id] = s; }
        else if (x !== "" && x != null && Number.isInteger(Number(x)) && Number(x) >= q.extra.min && Number(x) <= q.extra.max) answers[q.extra.id] = Number(x);
      }
      continue;
    }
    if (q.kind === "grid" && v && typeof v === "object") {
      const g = {};
      for (const r of q.rows) {
        const x = v[r], n = Number(x);
        if (q.scale.includes(x)) g[r] = x;
        else if (x !== "" && x != null && q.scale.includes(n)) g[r] = n;
      }
      if (Object.keys(g).length) answers[q.id] = g;
    }
  }
  return { answers, free, quote };
}
