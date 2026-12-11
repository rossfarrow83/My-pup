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
   Order numbers keep the old single-file order; lower runs first. New code can leave them at the default. */
export const RENDER = "__render__";

export const VIEWS = {};
export const VIEW_TABS = {};
export function registerView(name, fn, opts = {}) {
  VIEWS[name] = fn;
  if (opts.tab) VIEW_TABS[name] = opts.tab;
}

/* Stable sort, so entries with the same order keep the order they were registered in. */
const add = (list, entry) => { list.push(entry); list.sort((a, b) => a.order - b.order); };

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

const HOOKS = { boot: [], before: [], after: [] };
export function onBoot(fn, order = 500) { add(HOOKS.boot, { fn, order }); }
export function onBeforeRender(fn, order = 500) { add(HOOKS.before, { fn, order }); }
export function onAfterRender(fn, order = 500) { add(HOOKS.after, { fn, order }); }
export function runHooks(kind) { for (const h of HOOKS[kind]) h.fn(); }
