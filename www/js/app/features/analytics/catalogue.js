/* The analytics event catalogue: every event the app may send, and the only properties each may carry.
   docs/analytics.md lists the same events in words, and supabase/migrations/0014_analytics.sql (with later migrations'
   additions, such as 0018's pilot events) holds the same list for the first-party store (the server refuses anything
   else). tests/analytics.js checks that the three agree and that every event the code sends is here.

   Property types:
     int   a whole number (counts, seconds, scores, a lesson or stop number), between -1,000,000 and 1,000,000
     num   a number, rounded to 2 decimal places, in the same range
     bool  true or false
     id    a short code from the app itself: letters, digits and _ . : - only, at most 40 characters, no spaces
           (so a name, an email address or a typed sentence cannot get through), or empty
     id|num  either of those
   The privacy rule: no names, emails, free text, exact locations or clock times, and no account id. Durations in
   whole seconds are allowed; dates and times of day are not. A random install id (made when someone agrees, deleted
   when they withdraw) is the only identifier, and it is added by the sender, never by an event.

   Adding an event: add it here, to docs/analytics.md and, for the first-party store, to analytics_catalogue in a new
   migration (as 0019_backers.sql does). Events that are not listed are dropped on the device without a sound. */
const I = "int", N = "num", B = "bool", D = "id", DN = "id|num";

export const ANALYTICS_EVENTS = {
  /* First run and coming back */
  onboarding_start: {},
  onboarding_first_action: { seconds: I },
  onboarding_done: { replay: B, saved: B, skipped: B },
  app_opened: { days: I },
  /* The road, lessons and skills */
  stop_completed: { stop: I },
  skill_level: { skill: D, level: D },
  lesson_card_completed: { lesson: I, card: I, kind: D },
  lesson_completed: { lesson: I },
  review_done: { count: I, right: I },
  game_finished: { game: D, score: I },
  /* The test */
  test_theory_done: { passed: B, score: I },
  test_hazard_done: { passed: B, score: I },
  test_reading_done: { passed: B, score: I },
  test_passed: {},
  /* The trial */
  trial_started: { mode: D, days: I, species: D },
  trial_finished: { day: I, household: I, mode: D, species: D },
  /* The certificate */
  certificate_earned: {},
  certificate_issued: {},
  /* Accounts, sharing, local help */
  signed_in: {},
  share_card: { method: D, stops: I, name: B, picture: B },
  local_area_set: {},
  local_link_opened: { type: D },
  meetup_created: { format: D },
  meetup_joined: {},
  report_sent: { kind: D },
  /* Payments */
  paywall_shown: { stop: I, gate: D, channel: D, market: D, price_test: D, variant: D },
  price_test_assigned: { test: D, variant: D },
  purchase_started: { pass: D, channel: D, market: D, variant: D },
  purchase_completed: { pass: D, channel: D, market: D },
  purchase_restored: { pass: D, channel: D },
  /* Partner invites */
  partner_invite_opened: {},
  partner_joined: {},
  partner_sharing: { on: B },
  /* Kickstarter backer rewards (the backers flag) */
  backer_code_redeemed: { tier: D },
  backer_vote_cast: {},
  /* The AI helper */
  ai_consent: { granted: B, version: D },
  ai_consent_later: {},
  ai_question: { result: D, safety: D, turn: I },
  ai_answer_reported: { reason: D },
  /* Insurer hand-off */
  insurer_guide_opened: { from: D },
  insurer_shared: { insurer: D },
  insurer_withdrawn: { insurer: D },
  /* The realistic simulation (sim2; simulated time only) */
  sim_session_start: { mode: D, difficulty: D, keyDay: I, ageWeeks: N, session: I, indicators: D, input: D },
  sim_session_end: { simMinutes: I, realSeconds: I, reason: D },
  sim_scene_summary: { accidents: I, hiddenAccidents: I, trips: I, tripsInWindow: I, meals: I, naps: I, aloneSessions: I, maxAloneMinutes: I, nightWakings: I, nightCalm: I, minutes: I },
  sim_scene_extra: { hints: I, undos: I },
  sim_accident: { ageWeeks: N, minutesSinceTrip: I, signalled: B, cause: D, punished: B, hidden: B },
  sim_decision: { id: D, grade: D, expired: B, seconds: I },
  sim_vet_call: { situation: D, needed: B },
  sim_mark: { result: D, timingAssist: B },
  sim_hint: { trigger: D, level: I, resolved: B },
  sim_setting: { name: D, value: DN },
  sim_debrief: { opened: B, whyTaps: I, whatIf: B },
  sim_perf: { device: D, fpsMedian: N, fpsP5: N, catchUpMs: I },
  /* The closed pilot (pilot flag; supabase/migrations/0018_pilot.sql). Never the feedback's text, picture or code. */
  pilot_feedback_opened: { from: D },
  pilot_feedback_sent: { rating: I, picture: B, queued: B },
  pilot_joined: { via: D },
  pilot_left: {},
  /* Experiments (experiments flag; docs/experiments.md): the first time a point in a running experiment is shown */
  experiment_exposure: { experiment: D, variant: D },
  /* Lifecycle messages (lifecycle flag; docs/lifecycle.md): a message card shown, opened or dismissed. The step only. */
  lifecycle_message: { step: D, action: D },
  /* The expert Q&A board (expertQA flag; docs/expert-qa.md). Never the question, the answer or who asked. */
  qa_question_sent: { topic: D, health: B },
  qa_screen_shown: { level: D },
  /* Draft lesson clips (lessonClips flag; docs/lesson-clips.md; 0041): the course and the lesson number only */
  lesson_clip_play: { course: D, lesson: I },
  lesson_clip_complete: { course: D, lesson: I },
  /* The launch kit (launchKit flag; docs/launch-kit.md; 0042): campaign tags on arrival (short codes, never the address)
     and a share of the waitlist invite link (how, never the link or the code) */
  campaign_arrived: { source: D, medium: D, campaign: D, content: D, invite: B },
  launch_invite_shared: { method: D },
  /* The pilot surveys (pilotSurveys flag; docs/pilot-surveys.md; 0043): which survey and how many questions it has.
     Never an answer, a choice or any free text. */
  survey_shown: { survey: D, questions: I },
  survey_started: { survey: D, questions: I },
  survey_completed: { survey: D, questions: I }
};

const ID_RX = /^([A-Za-z0-9][A-Za-z0-9_.:-]{0,39})?$/;
const LIMIT = 1e6;
const num = (v) => typeof v === "number" && isFinite(v) && Math.abs(v) <= LIMIT;

/* One value against its type: the cleaned value, or undefined to leave it out. */
export function cleanValue(type, v) {
  for (const ty of String(type).split("|")) {
    if (ty === "int" && num(v)) return Math.round(v);
    if (ty === "num" && num(v)) return Math.round(v * 100) / 100;
    if (ty === "bool" && typeof v === "boolean") return v;
    if (ty === "id" && typeof v === "string" && ID_RX.test(v)) return v;
  }
  return undefined;
}

/* An event as it may leave the device: { name, props } with only the listed properties, or null for an event that
   is not in the catalogue. A property that is not listed, or has the wrong type, is left out. */
export function cleanEvent(name, props) {
  const spec = Object.prototype.hasOwnProperty.call(ANALYTICS_EVENTS, name) ? ANALYTICS_EVENTS[name] : null;
  if (!spec) return null;
  const out = {};
  for (const k of Object.keys(props || {})) {
    if (!Object.prototype.hasOwnProperty.call(spec, k)) continue;
    const v = cleanValue(spec[k], props[k]);
    if (v !== undefined) out[k] = v;
  }
  return { name, props: out };
}

/* The context added to every event: species, place (one of the app's 20 places, never anything finer) and language. */
export const ANALYTICS_SPECIES = ["dog", "cat"];
export const ANALYTICS_PLACES = ["eng", "sco", "wal", "ni", "ie", "fr", "nl", "es", "at", "de-ni", "de-hb", "de-be", "de-nw", "ch-zh", "ch-fr", "ch-ne", "ch-bs", "us", "nz", "other"];
export function cleanContext(c) {
  const out = {};
  if (c && ANALYTICS_SPECIES.includes(c.species)) out.species = c.species;
  if (c && ANALYTICS_PLACES.includes(c.place)) out.place = c.place;
  if (c && typeof c.locale === "string" && /^[a-z]{2}$/.test(c.locale)) out.locale = c.locale;
  return out;
}
