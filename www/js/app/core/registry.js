/* Registration points for views, clicks, actions, inputs and hooks (docs/code-notes.md). */
export const RENDER = "__render__";

export const VIEWS = {};
export const VIEW_TABS = {};
const WRAPS = {};
/* registerViewTab(name, tab): the tab a view belongs to (a tab id, or a function returning one), for a view whose module
   loads after the Road, so the tabs and the loading state are right before it has loaded (features/screens.js). */
export function registerViewTab(name, tab) { VIEW_TABS[name] = tab; }
export function registerView(name, fn, opts = {}) {
  const wrap = WRAPS[name]; if (wrap) { delete WRAPS[name]; fn = wrap(fn); }
  VIEWS[name] = fn;
  if (opts.tab) VIEW_TABS[name] = opts.tab;
}
/* wrapView(name, wrap): the view becomes wrap(view), at once if it is registered, else as soon as it is (once). For a
   module that wraps another's view at boot, when that view may belong to a screen that loads after the Road. */
export function wrapView(name, wrap) {
  if (VIEWS[name]) VIEWS[name] = wrap(VIEWS[name]); else WRAPS[name] = wrap;
}
/* What a view that is not registered yet shows while it loads: the wrap's own state, if it has one (the simulation's
   loading state on the Puppy tab), else waiting(). */
export const waitingView = (name, waiting) => (WRAPS[name] ? WRAPS[name](waiting)() : waiting());

/* Stable sort, so entries with the same order keep the order they were registered in. */
let seq = 0;
const add = (list, entry) => { entry.seq = seq++; list.push(entry); list.sort((a, b) => a.order - b.order); };

export const CLICKS = [];
export function registerClick(when, fn, order = 500) {
  const test = typeof when === "function" ? when : (d) => d[when] != null;
  add(CLICKS, { when: test, fn, order });
}

export const ACTIONS = {};
export function registerAction(names, fn, opts = {}) {
  for (const n of [].concat(names)) ACTIONS[n] = Object.assign({ fn }, opts);
}

export const INPUTS = [];
export const CHANGES = [];
export function onInput(selector, fn) { INPUTS.push({ selector, fn }); }
export function onChange(selector, fn) { CHANGES.push({ selector, fn }); }

const HOOKS = { boot: [], before: [], after: [], late: [] };
let booted = false;
export function onBoot(fn, order = 500) { add(booted ? HOOKS.late : HOOKS.boot, { fn, order }); }
export function onBeforeRender(fn, order = 500) { add(HOOKS.before, { fn, order }); }
export function onAfterRender(fn, order = 500) { add(HOOKS.after, { fn, order }); }
export function runHooks(kind) { for (const h of HOOKS[kind]) h.fn(); if (kind === "boot") booted = true; }
export const hookMark = () => seq;
export function runHooksSince(kind, mark) {
  const list = kind === "boot" ? HOOKS.late : HOOKS[kind], now = list.filter((h) => h.seq >= mark);
  if (kind === "boot") for (const h of now) list.splice(list.indexOf(h), 1);
  for (const h of now) h.fn();
}

/* Road items and stops, badges and skills: the rules here, the words in content/en (docs/code-notes.md). */
export const ROAD_ITEMS = {};
export function registerRoadItem(id, item) { ROAD_ITEMS[id] = item; }
export const ROAD_STOPS = [];
export function registerRoadStop(stop) { ROAD_STOPS.push(stop); }
export const BADGE_RULES = {};
export function registerBadge(id, rule) { BADGE_RULES[id] = rule; }
export const SKILL_SOURCES = {};
export function registerSkillSource(skill, id, fn, opts) {
  (SKILL_SOURCES[skill] = SKILL_SOURCES[skill] || {})[id] = fn;
  if (opts) (SKILL_EXTRA[skill] = SKILL_EXTRA[skill] || {})[id] = opts;
}
export const SKILL_EXTRA = {};

/* Link routes: #name=value deep links, registerLinkRoute (docs/code-notes.md). */
export const LINK_ROUTES = {};
export function registerLinkRoute(name, fn) { LINK_ROUTES[name] = fn; }
export function runLinkRoute(hash) {
  const m = /^([a-z][\w-]*)=(.*)$/.exec(hash || ""), fn = m && LINK_ROUTES[m[1]];
  if (!fn) return false;
  let value = m[2]; try { value = decodeURIComponent(value); } catch (e) { /* keep it as it came */ }
  fn(value.slice(0, 200));
  return true;
}

/* Learning hooks (adaptive flag): noteLearning, whyLink, pickLearning (docs/code-notes.md). */
const LEARNING = { note: null, why: null, pick: null };
export function registerLearning(hooks) { Object.assign(LEARNING, hooks); }
export function noteLearning(ref, right) { if (LEARNING.note) LEARNING.note(ref, right); }
export function whyLink(ref, plain) { return (LEARNING.why && LEARNING.why(ref, plain)) || ""; }
export function pickLearning(kind, options) { return (LEARNING.pick && LEARNING.pick(kind, options)) || null; }

/* Sound and haptics hooks (soundEngine flag): soundCue, soundHtml (docs/code-notes.md). */
const SOUND = { cue: null, html: null };
export function registerSound(hooks) { Object.assign(SOUND, hooks); }
export function soundCue(name, data) { return !!(SOUND.cue && SOUND.cue(name, data)); }
export function soundHtml(where) { return (SOUND.html && SOUND.html(where)) || ""; }

/* ---------- Regional editions ----------
   features/langs/ (usEdition and regionalGerman flags, both off) sets these; called one line each from places.js (the
   place card: the variant in use, a reload when the place changes it, and the US edition's extra rules) and
   payments/prices.js (the market for a place: only a USD market in the US edition). Unset, they change nothing. */
const REGIONAL = {};
export function registerRegional(hooks) { Object.assign(REGIONAL, hooks); }
export function regionalPlaceHtml(J) { return (REGIONAL.placeHtml && REGIONAL.placeHtml(J)) || ""; }
/* undefined: no say, the usual market applies; null: not on sale here; or the market to use. */
export function regionalMarket(place, markets) { return REGIONAL.market ? REGIONAL.market(place, markets) : undefined; }

/* ---------- Me cards: which part of Me each card belongs to (docs/code-notes.md) ---------- */
export const ME_SECTIONS = ["progress", "reminders", "settings", "community", "account"];
export const ME_CARDS = {};
export function registerMeCard(id, section = "progress") { ME_CARDS[id] = ME_SECTIONS.includes(section) ? section : "progress"; }
const ME_GROUPS = { show: null };
export function registerMeGroups(hooks) { Object.assign(ME_GROUPS, hooks); }
export function showMeCard(id, opts) { return !!(ME_GROUPS.show && ME_GROUPS.show(id, opts || {})); }

/* ---------- The course's screens (docs/code-notes.md) ---------- */
const PARTS = {};
export function registerScreenPart(name, fn) { PARTS[name] = fn; }
export function screenPart(name, ...args) { return PARTS[name] ? PARTS[name](...args) : ""; }
