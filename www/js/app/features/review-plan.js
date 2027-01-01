/* The content review plan: which review area each content item belongs to, which kinds of reviewer must approve
   it, and whether it blocks launch. Shared by the app (features/review-mode.js) and the reviewer tools
   (scripts/content-review.mjs, scripts/content-sources.mjs), so this file imports nothing and uses no browser
   globals. See docs/content-review.md.

   A review unit is every object in a content file that has an id and a status (the same rule tests/structure.js
   uses): top-level items, and nested ones such as lesson cards, place rules and trial-event options. Its ref is
   the file name, then the path of ids down to it, with the key it sits under when it is nested:
     lessons/lesson-5                     a lesson (its title)
     lessons/lesson-5/cards/l5-c2         one of its cards
     places/sco/steps/age                 a handover step for Scotland
     question-bank/blocks/law             an entry in a list beside items
   Refs are what reviewers see in the packs and sheets, and what "Comment on this" copies in the app.

   Blocking: an item blocks launch when it needs a vet, a behaviourist or a lawyer (all user-facing health, safety,
   behaviour and law content). Items that only need a native speaker (labels, titles, badge names) do not. */

export const STATUSES = ["draft", "in_review", "approved"];
export const ROLES = { vet: "Vet", behaviourist: "Behaviourist", legal: "Legal", native: "Native speaker" };
export const ROLE_IDS = Object.keys(ROLES);
export const SPECIALISTS = ["vet", "behaviourist", "legal"];
const REVIEW_FIELDS = ["status", "reviewer", "reviewedAt"];

/* Review areas, in pack order. Each becomes one review pack. */
export const AREAS = [
  { id: "toilet", title: "Toilet training" },
  { id: "feeding", title: "Feeding and food dangers" },
  { id: "sleep", title: "Sleep and the first nights" },
  { id: "play", title: "Play, training and behaviour" },
  { id: "health", title: "Health and safety" },
  { id: "law", title: "The law: buying, owning and the rules for 20 places" },
  { id: "breeds", title: "Choosing a dog: breeds and the breed matcher" },
  { id: "games", title: "Games" },
  { id: "test", title: "Test questions: theory, hazards and reading your dog" },
  { id: "local", title: "Local help and meet-ups" },
  { id: "sim", title: "The puppy simulation (sim2)" },
  { id: "app", title: "App wording: road, badges, skills and the puppy" },
  { id: "games2", title: "Training games, second set (games2 flag)" },
  { id: "cat-choose", title: "Kittens: is a cat right for you, finding one, and the law" },
  { id: "cat-care", title: "Kittens: home, food, health and safety" },
  { id: "cat-behaviour", title: "Kittens: litter, play, handling and settling in" },
  { id: "cat-app", title: "Kittens: app wording (road, badges, skills and the kitten)" },
  { id: "companion", title: "Puppy's here companion: the plan to 16 weeks and the socialisation checklist" },
  { id: "seasons", title: "Seasons and weekly challenges: fireworks, Christmas and summer heat tips, quick checks" },
  { id: "rescue-choose", title: "Adult rescue dogs: is one right for you, choosing a rescue, matching, and the law (rescue flag)" },
  { id: "rescue-care", title: "Adult rescue dogs: home, health, insurance and older dogs (rescue flag)" },
  { id: "rescue-behaviour", title: "Adult rescue dogs: decompression, trust, common issues and getting help (rescue flag)" },
  { id: "rescue-app", title: "Adult rescue dogs: app wording (road, badges, skills) (rescue flag)" },
  { id: "kitsim", title: "The realistic kitten trial (kitSim flag): the kitten's needs, behaviour, cards and hazards in the simulation" },
  { id: "lifeevents", title: "Life events in the puppy simulation (lifeEvents flag): a work day, a family party, a thunderstorm night, something it ate, a weekend away; with lifeEvents2, moving house, a toddler visiting and a first trip in the car; with lifeEvents3, a holiday and a new baby arriving" },
  { id: "seo", title: "Search pages (www/guides/): page wording and \"in <place>\" phrases (docs/seo.md)" },
  { id: "site", title: "The public website (www/site/): headings, buttons, questions and answers; advertising claims (docs/site.md)" },
  { id: "podcasts", title: "Podcasts and panels (podcasts flag): each episode's title, summary, chapters, guests and their declared interests; listen to the audio and read the transcript with it" },
  { id: "other", title: "Not yet sorted into an area" }
];
export const AREA_IDS = AREAS.map((a) => a.id);

/* Content files that hold no review units. */
/* Not reviewed here: meta, the review log itself, and prices (business settings; the stores show their own prices,
   and docs/payments.md sends prices and the withdrawal terms to the accountant and lawyer). */
export const SKIP_FILES = ["meta", "review-log", "prices"];
export const isSkipped = (name) => SKIP_FILES.includes(name) || /^strings(-[\w-]+)?$/.test(name);

/* ---------- Units ---------- */
const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
export const isUnit = (x) => isObj(x) && "id" in x && "status" in x;

/* Every review unit in one content file, in reading order: { ref, file, id, key, item, parent, top }.
   parent is the unit it is nested in (null at the top), top the top-level content item, key the field it sits under. */
export function units(name, data) {
  const out = [], seen = new Set();
  const add = (item, ref, key, parent, top) => {
    let r = ref, n = 2; while (seen.has(r)) r = ref + "~" + n++;
    seen.add(r);
    const u = { ref: r, file: name, id: item.id, key, item, parent, top: top || item };
    out.push(u);
    inner(item, u);
  };
  const inner = (obj, u) => {
    for (const k of Object.keys(obj)) {
      if (REVIEW_FIELDS.includes(k)) continue;
      const v = obj[k];
      if (isUnit(v)) add(v, u.ref + "/" + k + "/" + v.id, k, u, u.top);
      else if (Array.isArray(v)) v.forEach((x) => { if (isUnit(x)) add(x, u.ref + "/" + k + "/" + x.id, k, u, u.top); else if (isObj(x)) inner(x, u); });
      else if (isObj(v)) inner(v, u);
    }
  };
  if (!data || typeof data !== "object") return out;
  for (const it of data.items || []) if (isUnit(it)) add(it, name + "/" + it.id, "items", null, null);
  for (const k of Object.keys(data)) {
    if (k === "items" || !Array.isArray(data[k])) continue;
    for (const x of data[k]) if (isUnit(x)) add(x, name + "/" + k + "/" + x.id, k, null, null);
  }
  return out;
}

/* The fields a reviewer approves: everything except the review fields and nested units (reviewed on their own). */
export function own(item) {
  const o = {};
  for (const k of Object.keys(item).sort()) {
    if (REVIEW_FIELDS.includes(k)) continue;
    const v = item[k];
    if (isUnit(v)) continue;
    if (Array.isArray(v) && v.length && v.every(isUnit)) continue;
    o[k] = isObj(v) ? ownInner(v) : v;
  }
  return o;
}
/* Inside a plain object (one without its own review fields), units further down are reviewed on their own too. */
function ownInner(obj) {
  const o = {};
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    if (isUnit(v)) continue;
    if (Array.isArray(v) && v.length && v.every(isUnit)) continue;
    o[k] = isObj(v) ? ownInner(v) : v;
  }
  return o;
}

/* Stable JSON (sorted keys), so the version of a unit does not depend on key order. */
export function stable(v) {
  if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
  if (isObj(v)) return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}";
  return JSON.stringify(v);
}

/* Every piece of reader-facing text in a unit's own fields (used for matching on screen and for word counts). */
const CODE_KEYS = ["sourceIds", "tag", "id", "kind", "skill", "mood", "pose", "coat", "ear", "good", "size", "nation", "f", "pic", "lesson", "block", "n", "at", "x", "y", "a", "bin", "problem", "answer", "flag", "safe", "hz", "checked", "uk", "first", "points", "patch", "url"];
export function texts(item) {
  const out = [];
  const walk = (v, k) => {
    if (CODE_KEYS.includes(k)) return;
    if (typeof v === "string") { if (v.trim() && !/^[a-z][a-z0-9-]*$/.test(v)) out.push(v); }
    else if (Array.isArray(v)) v.forEach((x) => walk(x, ""));
    else if (isObj(v)) for (const kk of Object.keys(v)) { if (!REVIEW_FIELDS.includes(kk) && !isUnit(v[kk]) && kk !== "sources") walk(v[kk], kk); }
  };
  walk(own(item), "");
  return out;
}
export const words = (item) => texts(item).join(" ").split(/\s+/).filter(Boolean).length;

/* ---------- Areas and reviewers ---------- */
/* Lessons by number: the review area they belong to (mostly their skill; lessons 1 and 2 are about choosing a dog). */
const LESSON_AREA = { 1: "breeds", 2: "breeds", 3: "law", 4: "law", 5: "toilet", 6: "feeding", 7: "health", 8: "play", 9: "health", 10: "play", 11: "health", 12: "health" };
const AREA_ROLES = { toilet: ["behaviourist"], feeding: ["vet"], sleep: ["behaviourist"], play: ["behaviourist"], health: ["vet"], law: ["legal"], breeds: ["vet"], games: ["vet"], test: ["vet"], local: ["vet"], sim: ["vet", "behaviourist"], app: ["native"], games2: ["behaviourist"], other: ["vet", "behaviourist"],
  "cat-choose": ["legal"], "cat-care": ["vet"], "cat-behaviour": ["behaviourist"], "cat-app": ["native"], companion: ["vet", "behaviourist"], seasons: ["vet", "behaviourist"],
  kitsim: ["vet", "behaviourist"], lifeevents: ["vet", "behaviourist"], seo: ["native"], podcasts: ["vet", "behaviourist"] };
/* The kitten course (content/en/cat-*.json): its own areas, so feline specialists can review it on its own.
   Lessons by number: [area, reviewers]. */
const CAT_LESSON = { 1: ["cat-choose", ["vet", "behaviourist"]], 2: ["cat-choose", ["legal", "vet"]], 3: ["cat-choose", ["legal"]], 4: ["cat-care", ["vet"]], 5: ["cat-behaviour", ["behaviourist"]], 6: ["cat-care", ["vet"]], 7: ["cat-behaviour", ["behaviourist", "vet"]], 8: ["cat-behaviour", ["behaviourist"]], 9: ["cat-behaviour", ["behaviourist"]], 10: ["cat-behaviour", ["behaviourist", "vet"]], 11: ["cat-care", ["vet"]], 12: ["cat-care", ["vet"]] };
const CAT_EVENTS = { insure: "cat-care", lilies: "cat-care", window: "cat-care", vet: "cat-care", string: "cat-care", spoton: "cat-care", visitor: "cat-behaviour" };
function catPlace(u) {
  const f = u.file.slice(4), top = u.top, k = u.key;
  const lesson = (n) => CAT_LESSON[n] || ["cat-care", ["vet", "behaviourist"]];
  switch (f) {
    case "lessons": { const [area, roles] = lesson(top.n); return { area, roles: u.parent ? roles : ["native"] }; }
    case "lesson-try": case "check-questions": { const [area, roles] = lesson(u.item.lesson); return { area, roles }; }
    case "question-bank":
      if (k === "blocks") return { area: "cat-app", roles: ["native"] };
      return [{ area: "cat-choose", roles: ["legal"] }, { area: "cat-choose", roles: ["legal", "vet"] }, { area: "cat-care", roles: ["vet"] }, { area: "cat-behaviour", roles: ["behaviourist"] }][u.item.block] || { area: "cat-care", roles: ["vet", "behaviourist"] };
    case "places": return { area: "cat-choose", roles: u.parent || k === "general" || u.item.stepsNote ? ["legal"] : ["native"] };
    case "game-advert": return { area: "cat-choose", roles: ["vet", "legal"] };
    case "types": return { area: "cat-choose", roles: ["vet", "behaviourist"] };
    case "game-food": case "hazards": return { area: "cat-care", roles: ["vet"] };
    case "reading-clips": case "games": return { area: "cat-behaviour", roles: ["behaviourist"] };
    case "trial-events": { const area = k === "night" ? "cat-behaviour" : CAT_EVENTS[top.id] || "cat-behaviour"; return { area, roles: AREA_ROLES[area] }; }
    case "live-schedule": return { area: "cat-behaviour", roles: top.id === "vet" ? ["vet"] : ["behaviourist"] };
    case "lifecycle": return { area: "app", roles: ["legal"] }; /* lifecycle messages (lifecycle flag): consent, nudges and the countdown, no veterinary advice (docs/lifecycle.md) */
    case "badges": case "road": case "skills": case "kitten": return { area: "cat-app", roles: ["native"] };
    default: return { area: "other", roles: AREA_ROLES.other };
  }
}

/* The adult rescue dog course (content/en/rescue-*.json, rescue flag; docs/rescue-track.md): its own areas, so it can be
   reviewed on its own by a vet, a behaviourist and a legal reviewer. Lessons by number: [area, reviewers]. */
Object.assign(AREA_ROLES, { "rescue-choose": ["legal"], "rescue-care": ["vet"], "rescue-behaviour": ["behaviourist"], "rescue-app": ["native"] });
const RESCUE_LESSON = { 1: ["rescue-choose", ["vet", "behaviourist"]], 2: ["rescue-choose", ["behaviourist"]], 3: ["rescue-choose", ["legal"]], 4: ["rescue-choose", ["legal"]], 5: ["rescue-care", ["vet", "behaviourist"]], 6: ["rescue-behaviour", ["behaviourist"]], 7: ["rescue-behaviour", ["behaviourist"]], 8: ["rescue-behaviour", ["behaviourist", "vet"]], 9: ["rescue-behaviour", ["behaviourist"]], 10: ["rescue-behaviour", ["behaviourist", "vet", "legal"]], 11: ["rescue-care", ["vet", "legal"]], 12: ["rescue-care", ["vet"]] };
const RESCUE_EVENTS = { insure: ["rescue-care", ["vet", "legal"]], choc: ["rescue-care", ["vet"]], vet: ["rescue-care", ["vet"]], stomach: ["rescue-care", ["vet"]], groom: ["rescue-care", ["vet", "behaviourist"]], alone: ["rescue-behaviour", ["behaviourist"]] };
function rescuePlace(u) {
  const f = u.file.slice(7), top = u.top, k = u.key;
  const lesson = (n) => RESCUE_LESSON[n] || ["rescue-behaviour", ["vet", "behaviourist"]];
  switch (f) {
    case "lessons": { const [area, roles] = lesson(top.n); return { area, roles: u.parent ? roles : ["native"] }; }
    case "lesson-try": case "check-questions": { const [area, roles] = lesson(u.item.lesson); return { area, roles }; }
    case "question-bank":
      if (k === "blocks") return { area: "rescue-app", roles: ["native"] };
      return [{ area: "rescue-choose", roles: ["legal"] }, { area: "rescue-choose", roles: ["vet", "behaviourist", "legal"] }, { area: "rescue-care", roles: ["vet", "behaviourist"] }, { area: "rescue-behaviour", roles: ["behaviourist"] }][u.item.block] || { area: "rescue-behaviour", roles: ["vet", "behaviourist"] };
    case "places": return { area: "rescue-choose", roles: ["legal"] };
    case "game-advert": return { area: "rescue-choose", roles: ["legal", "behaviourist"] };
    case "week": return { area: "rescue-behaviour", roles: ["behaviourist"] };
    case "trial-events": { const [area, roles] = k === "night" ? ["rescue-behaviour", ["behaviourist"]] : RESCUE_EVENTS[top.id] || ["rescue-behaviour", ["behaviourist"]]; return { area, roles }; }
    case "badges": case "road": case "skills": return { area: "rescue-app", roles: ["native"] };
    default: return { area: "other", roles: AREA_ROLES.other };
  }
}

/* Items placed by hand, by ref (or ref prefix ending in "/"), where the defaults would put them in the wrong pack
   or miss a reviewer. Keyword rules below add reviewers on top of these. */
const PLACE = {
  "lessons/lesson-5/cards/l5-c2": { area: "sleep" },
  "lessons/lesson-5/cards/l5-c4": { area: "sleep" },
  "lessons/lesson-5/eyes/l5-eyes": { area: "sleep" },
  "lesson-try/l5-try": { area: "sleep" },
  "lessons/lesson-1/cards/l1-c2": { roles: ["vet"] },
  "lessons/lesson-1/cards/l1-c1": { roles: ["vet", "behaviourist"] },
  "lessons/lesson-9/": { roles: ["behaviourist"] },
  "lessons/lesson-10/cards/l10-c1": { roles: ["vet", "behaviourist"] },
  "lessons/lesson-12/cards/l12-c4": { roles: ["vet", "behaviourist"] },
  "check-questions/L9.": { roles: ["behaviourist"] },
  "lesson-try/l9-try": { roles: ["behaviourist"] },
  "trial-events/insure": { area: "health" },
  "trial-events/vet": { area: "health" },
  "trial-events/stomach": { area: "health" },
  "trial-events/groom": { area: "health", roles: ["vet"] },
  "trial-events/child": { area: "health", roles: ["behaviourist"] },
  "trial-events/choc": { area: "feeding", roles: ["vet"] },
  "trial-events/alone": { area: "play" },
  "trial-events/cable": { area: "play" },
  "trial-events/night": { area: "sleep" },
  "trial-events/night1": { area: "sleep" },
  "trial-events/night2": { area: "sleep" },
  "live-schedule/wake": { area: "toilet" },
  "live-schedule/afterbreakfast": { area: "toilet" },
  "live-schedule/afterlunch": { area: "toilet" },
  "live-schedule/afterdinner": { area: "toilet" },
  "live-schedule/breakfast": { area: "feeding", roles: ["vet"] },
  "live-schedule/lunch": { area: "feeding", roles: ["vet"] },
  "live-schedule/dinner": { area: "feeding", roles: ["vet"] },
  "live-schedule/train1": { area: "play" },
  "live-schedule/train2": { area: "play" },
  "live-schedule/walk": { area: "play", roles: ["vet", "behaviourist"] },
  "live-schedule/bed": { area: "sleep" },
  "live-schedule/night": { area: "sleep" },
  "live-schedule/cover/": { area: "sleep", roles: ["native"] },
  "local/choose/vet": { roles: ["vet"] },
  "local/choose/trainer": { roles: ["behaviourist"] },
  "local/choose/class": { roles: ["vet", "behaviourist"] },
  "local/choose/rescue": { roles: ["behaviourist"] },
  "local/choose/breeder": { roles: ["vet", "legal"] },
  "local/partnerCriteria/": { roles: ["legal"] },
  "local/conduct/": { roles: ["legal"] },
  "games2/handle": { roles: ["vet", "behaviourist"] },   /* handling for the vet: paws, ears and teeth */
  "games2/leave/steps/choc": { roles: ["vet", "behaviourist"] },
  "games2/leave/steps/sock": { roles: ["vet", "behaviourist"] },   /* swallowed objects */
  "seo/disclaimer": { roles: ["legal"] },   /* search pages: "not veterinary or legal advice" (docs/seo.md, P91) */
  "seo/checked-key": { roles: ["legal"] }   /* what Checked and To check mean on the public rules card */
};
function placed(ref) {
  const out = {};
  for (const [k, v] of Object.entries(PLACE)) if (ref === k || (k.endsWith("/") || k.endsWith(".") ? ref.startsWith(k) : ref.startsWith(k + "/"))) Object.assign(out, v);
  return out;
}

/* Keyword rules: text that touches the law, health or behaviour also goes to that reviewer. They only ever add
   a reviewer, never take one away, so a false match costs a few minutes and a miss cannot happen through them. */
const KEYWORDS = {
  legal: /\b(law|laws|legal|legally|illegal|offen[cs]es?|fines|fined|penalt(y|ies)|licen[cs]e[ds]?|banned|bans?|prison|regulations?|certificate|landlord|tenan(t|ts|cy)|act \d{4}|lucy|exemption|compulsory|fraud|contract)\b/i,
  vet: /\b(toxic|poison\w*|vaccin\w*|disease|diagnos\w*|medicines?|painkillers?|ibuprofen|paracetamol|neuter\w*|parasites?|lifespan|life expectancy|breathing|sick|illness|ill|vomit\w*|symptoms?|meals?|diet|rabies|injur\w*|pain|kidney|liver|blood|xylitol|theobromine)\b/i,
  behaviourist: /\b(behaviou?r\w*|growl\w*|bit(e|es|ing)|nip\w*|socialis\w*|training|reward\w*|fear\w*|frighten\w*|anxi\w*|stress\w*|alone|punish\w*)\b/i
};

/* The simulation's data files (content/<locale>/sim/, docs/SIMULATION-ENGINE.md): who checks each one. Numbers
   about bodies and health go to a vet, behaviour and learning to a behaviourist; settings and labels to a native
   speaker (keyword rules still add a specialist where the text needs one). */
const SIM_ROLES = {
  ages: ["vet", "behaviourist"], needs: ["vet", "behaviourist"], learning: ["behaviourist"], behaviours: ["behaviourist"],
  bodylang: ["behaviourist"], social: ["behaviourist"], schedule: ["behaviourist"], events: ["vet", "behaviourist"],
  hazards: ["vet"], traits: ["vet", "behaviourist"], "breeds-traits": ["vet"], tuning: ["vet", "behaviourist"],
  rooms: ["native"], world: ["native"], difficulty: ["native"], scoring: ["native"], sources: ["native"],
  scenarios: ["behaviourist", "vet"]
};

/* Labels and names: wording only, so a native speaker checks them (unless keywords say otherwise). */
function defaultPlace(u) {
  const f = u.file, top = u.top, k = u.key;
  if (f.startsWith("cat-")) return catPlace(u);
  if (f.startsWith("rescue-")) return rescuePlace(u);
  const lessonArea = (n) => LESSON_AREA[n] || "other";
  if (f.startsWith("sim/")) return { area: "sim", roles: SIM_ROLES[f.slice(4)] || AREA_ROLES.sim };
  /* the realistic kitten trial's data (content/<locale>/kitsim/, docs/kitten-sim.md): the same split as the puppy's,
     and its species file (the kitten's own numbers: tray, scratching, play, hiding) for the vet and the behaviourist */
  if (f.startsWith("kitsim/")) return { area: "kitsim", roles: SIM_ROLES[f.slice(7)] || AREA_ROLES.kitsim };
  /* the life events in the puppy simulation (content/<locale>/lifeevents/, docs/life-events.md): welfare, health and
     behaviour advice, so the vet and the behaviourist */
  if (f.startsWith("lifeevents/")) return { area: "lifeevents", roles: AREA_ROLES.lifeevents };
  switch (f) {
    case "lessons": { const area = lessonArea(top.n); return { area, roles: u.parent ? AREA_ROLES[area] : ["native"] }; }
    case "lesson-try": case "check-questions": { const area = lessonArea(u.item.lesson); return { area, roles: AREA_ROLES[area] }; }
    case "question-bank": {
      if (k === "blocks") return { area: "test", roles: ["native"] };
      return { area: "test", roles: [["legal"], ["legal", "vet"], ["vet"], ["behaviourist"]][u.item.block] || ["vet"] };
    }
    case "places": return { area: "law", roles: u.parent || k === "general" || u.item.stepsNote ? ["legal"] : ["native"] };
    case "breeds": return { area: "breeds", roles: ["vet"] };
    case "matcher": return { area: "breeds", roles: ["native"] };
    case "game-food": return { area: "games", roles: ["vet"] };
    case "game-advert": return { area: "games", roles: ["vet", "legal"] };
    case "game-walk": return { area: "games", roles: k === "calls" ? ["native"] : ["behaviourist"] };
    case "games2": return { area: "games2", roles: AREA_ROLES.games2 }; /* training games, second set: behaviour first; keywords add the vet */
    case "hazards": return { area: "test", roles: ["vet"] };
    case "reading-clips": return { area: "test", roles: ["behaviourist"] };
    case "trial-events": return { area: "play", roles: ["behaviourist"] };
    case "live-schedule": return { area: "sleep", roles: ["behaviourist"] };
    case "local": return { area: "local", roles: ["linkTypes", "formats", "reasons"].includes(k) ? ["native"] : ["vet"] };
    case "insurer": return { area: "law", roles: ["legal"] }; /* pet insurance guidance (insurer flag): FCA and ASA wording */
    case "store-captions": return { area: "app", roles: ["legal"] }; /* store screenshot captions (docs/store-polish.md): advertising claims, CAP Code and store rules */
    case "companion": return { area: "companion", roles: ["vet", "behaviourist"] }; /* "Puppy's here" companion (companion flag): plan and checklist, puppy and kitten */
    case "seasons": return { area: "seasons", roles: k === "challenges" ? ["native"] : ["vet", "behaviourist"] }; /* seasons flag: seasonal tips and quick checks (vet, behaviourist); challenge wording (keywords add specialists) */
    case "lifecycle": return { area: "app", roles: ["native"] }; /* lifecycle flag: message cards, countdown and step wording (keywords add specialists; consent wording is LEGAL P70 to P74) */
    case "podcasts": return { area: "podcasts", roles: AREA_ROLES.podcasts }; /* podcasts flag: what is said about health and behaviour (keywords add legal) */
    case "badges": case "road": case "skills": case "puppy": case "cohort": case "access": return { area: "app", roles: ["native"] };
    case "us-edition": return k === "items" ? { area: "law", roles: ["legal"] } : { area: "app", roles: ["native"] }; /* usEdition flag: the US place's extra rules (a US lawyer); the spelling, kept names and units (a US English reader) */
    case "regional-german": return { area: "app", roles: ["native"] }; /* regionalGerman flag: Austrian and Swiss conventions, each for a native speaker */
    case "seo": return { area: "seo", roles: AREA_ROLES.seo }; /* search pages (docs/seo.md): wording only; keywords add legal for the disclaimer */
    case "site": return { area: "site", roles: ["legal"] }; /* the public website (docs/site.md): marketing copy, checked against the CAP Code; keywords add the vet and behaviourist */
    case "widgets": return { area: "app", roles: top.id === "note" ? ["legal"] : ["native"] }; /* widgets flag: home-screen and Lock Screen wording (docs/widgets.md); the "not advice, phone your vet" note to legal */
    case "examiners": return { area: "law", roles: ["legal"] }; /* councilPortal flag: "not the official test" wording and which places' rules mention one (LEGAL P123 to P128) */
    default: return { area: "other", roles: AREA_ROLES.other };
  }
}

/* classify(unit, locale) -> { area, roles, blocking }. Non-English content also needs a native speaker. */
export function classify(u, locale = "en") {
  const d = defaultPlace(u), p = placed(u.ref);
  const area = AREA_IDS.includes(p.area) ? p.area : d.area;
  /* Trial events and the live schedule are placed by topic: unless roles are given, the area's reviewer checks them. */
  const byArea = p.area && (u.file === "trial-events" || u.file === "live-schedule") ? AREA_ROLES[area] : null;
  const roles = new Set(p.roles || byArea || d.roles);
  const label = roles.size === 1 && roles.has("native");
  if (!label) {
    const txt = texts(u.item).join(" ");
    for (const [role, rx] of Object.entries(KEYWORDS)) if (rx.test(txt)) roles.add(role);
    if (roles.size > 1) roles.delete("native");
  }
  if (locale !== "en") roles.add("native");
  const list = ROLE_IDS.filter((r) => roles.has(r));
  return { area, roles: list, blocking: list.some((r) => SPECIALISTS.includes(r)) && !SHOWN_ONLY_APPROVED.includes(u.file) };
}

/* Content the app never shows until it is approved (podcast episodes: features/podcasts/model.js shown()), so a draft
   there does not hold back launch: it simply is not published yet. */
export const SHOWN_ONLY_APPROVED = ["podcasts"];

/* Why an item cannot be approved yet, or "" when it can. The import refuses an approval and the CI check fails an
   approved item while this says why. A podcast episode needs its audio file and a transcript (captions): one without
   them cannot be approved (docs/podcasts.md). */
export function notReady(u) {
  if (u.file !== "podcasts" || u.parent) return "";
  const it = u.item || {}, given = (s) => typeof s === "string" && s.trim() !== "";
  if (!/\.(vtt|txt)([?#].*)?$/i.test(String(it.transcript || "").trim())) return "an episode needs a transcript file (.vtt or .txt) before it can be approved";
  if (!it.audio || !given(it.audio.src)) return "an episode needs its audio file (audio.src) before it can be approved";
  return "";
}

/* Every unit of every loaded content file, classified. content is { name: data }. */
export function plan(content, locale = "en") {
  const out = [];
  for (const name of Object.keys(content).sort()) {
    if (isSkipped(name) || !content[name]) continue;
    for (const u of units(name, content[name])) out.push(Object.assign(u, classify(u, locale)));
  }
  return out;
}

/* Lowest status of a list ("draft" < "in_review" < "approved"). */
export const lowest = (list) => STATUSES[Math.min(...list.map((s) => Math.max(0, STATUSES.indexOf(s))), 2)];
