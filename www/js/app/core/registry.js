/* Registration points. Features add themselves here instead of editing shared switch statements, so a new
   feature is a new file plus one import line in main.js. This module imports nothing, so it is always ready
   before any feature module runs.

   Views      registerView(name, fn, { tab })   fn() returns the view's HTML; tab is the tab it sits under
                                                (a tab id, or a function returning one). Default tab: "road".
   Clicks     registerClick(when, fn, order)     buttons only. when is a data-* attribute name (matches when
                                                present) or a function (dataset, button, event) -> boolean.
                                                The first match (lowest order) handles the click.
   Actions    registerAction(names, fn, opts)    data-act="name". fn(dataset, button, event) may return RENDER
                                                to save and re-render afterwards; opts.top scrolls the view to the
                                                top after that re-render.
   Inputs     onInput(selector, fn) / onChange(selector, fn)   delegated input and change events.
   Hooks      onBoot(fn, order)                  once, after content has loaded and before the first render.
              onBeforeRender(fn, order)          at the start of every render, after the view name is settled.
              onAfterRender(fn, order)           after the view's HTML is on the page (wire up timers, drag, etc.).
   Order numbers keep the old single-file order; lower runs first. New code can leave them at the default.
   A module loaded after the first render (the simulation, features/simui/load.js) registers in the same way. It has
   missed boot, so its loader takes hookMark() before importing it and then runs runHooksSince("boot", mark): the boot
   hooks it added, in order. runHooksSince("after", mark) runs its after-render hooks once on the screen as it is.
   The course's screens load after the Road too (main.js, core/lazy.js): see "The course's screens" below. */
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

/* Road, badges and skills. Each is keyed by an id that also appears in content/en (road.json, badges.json,
   skills.json), which holds the words; the code here holds only the rule.

   Road items  registerRoadItem(id, { done, attrs, title })   one tick-box on a stop. done() -> boolean; attrs are
                                                the button's data-* attributes that open it. title overrides
                                                road.json's roadItems title (lessons use their lesson title).
   Road stops  registerRoadStop({ n, title, description, items })   an extra stop; stops are shown in n order.
   Badges      registerBadge(id, { ok, shown })  ok() -> earned; shown() -> whether it is on the shelf at all.
               title() and description() give the words of a badge that is not in content/en/badges.json.
   Skills      registerSkillSource(skill, id, fn, opts)   one piece of evidence for a skill; fn() -> boolean. Evidence
               not in content/en/skills.json gives opts.label() for its words; opts.replaces lists content
               evidence ids it stands in for (the simulation's evidence replaces the old trial's, spec 9.2). */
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

/* Link routes: deep links that carry a value, such as #partner=CODE.
   registerLinkRoute(name, fn)   when the app opens, or the address changes, with #name=value, fn(value) runs
                                 instead of the usual routing. fn sets S.view (and may tidy the address); the
                                 app then renders. The older #invite= and #take= links are handled in main.js. */
export const LINK_ROUTES = {};
export function registerLinkRoute(name, fn) { LINK_ROUTES[name] = fn; }
export function runLinkRoute(hash) {
  const m = /^([a-z][\w-]*)=(.*)$/.exec(hash || ""), fn = m && LINK_ROUTES[m[1]];
  if (!fn) return false;
  let value = m[2]; try { value = decodeURIComponent(value); } catch (e) { /* keep it as it came */ }
  fn(value.slice(0, 200));
  return true;
}

/* Learning (the adaptive flag, features/adaptive/; docs/adaptive-learning.md). Every answer, game call and
   simulation choice is reported with noteLearning(ref, right), and a wrong one can show whyLink(ref): a "Why?" button
   to the lesson card that explains it. ref names the item: "q:<question id>", "food:<n>", "advert:<n>",
   "walk:<moment>", "sit", "hz:<object>", "rd:<n>", "catgame:<game>:<n>", "sim:<lesson tag>". pickLearning(kind,
   options) lets the adaptive module choose the next practice or daily question. With nothing registered (the flag
   off) noteLearning does nothing, whyLink returns "" and pickLearning returns null, so every screen is as before. */
const LEARNING = { note: null, why: null, pick: null };
export function registerLearning(hooks) { Object.assign(LEARNING, hooks); }
export function noteLearning(ref, right) { if (LEARNING.note) LEARNING.note(ref, right); }
export function whyLink(ref, plain) { return (LEARNING.why && LEARNING.why(ref, plain)) || ""; }
export function pickLearning(kind, options) { return (LEARNING.pick && LEARNING.pick(kind, options)) || null; }

/* Sound and haptics (the soundEngine flag, features/sound/; docs/sound.md). soundCue(name, data) hands a moment to the
   sound engine: "fx" (core/ui.js fx(kind)), "vibrate" (a one-off buzz, such as the first-run celebration), "haptic"
   (the simulation's haptic(kind)), "sim" (the simulation's view after each minute and action) and "owns" (does the
   engine take over a simulation setting, "captions" or "haptics"?). It returns true when the engine dealt with it.
   soundHtml(where) is the engine's settings section for Me or the game's settings panel. With nothing registered (the
   flag off) soundCue returns false and soundHtml returns "", so every caller does exactly what it did before. */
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

/* ---------- Me cards ----------
   Every card a feature adds to Me says which part of Me it belongs to, so that with the meGroups flag (features/me-groups/,
   docs/me-groups.md) Me can be shown as a few sections that open and close:
     registerMeCard(id, section)   id: the card's element id. section: "progress" (your puppy and progress; the default,
                                   and the section that is open at first, so a card that names none is never hidden),
                                   "reminders", "settings", "community" or "account".
   The card is still added the way it always was (an onAfterRender hook, before the "Start over" card); this only labels
   it. showMeCard(id, opts) opens the section holding that card and scrolls it into view (opts.focus: and moves focus to
   its heading); call it after go("me") from code that sends someone to a particular card. With the flag off nothing
   reads the labels and showMeCard does nothing, so Me is exactly as before. */
export const ME_SECTIONS = ["progress", "reminders", "settings", "community", "account"];
export const ME_CARDS = {};
export function registerMeCard(id, section = "progress") { ME_CARDS[id] = ME_SECTIONS.includes(section) ? section : "progress"; }
const ME_GROUPS = { show: null };
export function registerMeGroups(hooks) { Object.assign(ME_GROUPS, hooks); }
export function showMeCard(id, opts) { return !!(ME_GROUPS.show && ME_GROUPS.show(id, opts || {})); }

/* ---------- The course's screens ----------
   The Puppy tab and the hour-by-hour trial, the lessons, the Test, the certificate, the games, Me and the rest load
   after the Road (main.js, the later(...) lines marked { screen: true }; core/lazy.js). What the always-loaded modules
   need from them is in features/screens.js, or, when it is drawn or done by a screen's own code, goes through here:
   registerScreenPart(name, fn) in the screen's module; screenPart(name, ...args) runs it and returns what it returns,
   or "" while that module has not loaded. Each one can only matter once the screens are in (a live trial under way
   loads them before the first screen: main.js):
     liveHome    the live trial's card on the Road and at its eighth stop (features/trial/live-view.js liveHomeHtml)
     liveCancel  cancels the reminders of a running live trial that is being replaced (features/trial/reminders.js)
     roomArt     the game room's background, redrawn (art2 flag: features/art2/room.js; simui/scene.js roomBg) */
const PARTS = {};
export function registerScreenPart(name, fn) { PARTS[name] = fn; }
export function screenPart(name, ...args) { return PARTS[name] ? PARTS[name](...args) : ""; }
