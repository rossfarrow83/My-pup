/* Me in sections (meGroups flag, on as shipped; docs/me-groups.md). With many features on, Me holds 25 or more cards. This puts
   them into five sections, each a heading (h2) with a disclosure button that opens and closes it, with a short contents
   list at the top that jumps to a section and opens it. Only the first section is open at first; which are open is
   kept on this phone (trialrun.me.v1, nothing else is kept). "Start over" stays the last card, with the page's footer
   after it, outside the sections.

   Each feature says which section its card belongs to with registerMeCard(id, section) (core/registry.js); a card that
   names none goes into the first section, which is open, so it is never hidden. Cards are still drawn the way they
   always were (me.js, then each feature's onAfterRender hook); this module runs after all of them and moves the cards
   into their sections. A card added later (after content loads, or by a module that loads after the first screen) is
   moved in as it arrives (a MutationObserver on #view).

   It also shortens the tallest cards without taking anything away: every card heading becomes an h3 (and headings
   inside a card h4), Your puppy's look and accessories, the place rules and the extra sound options in Settings, the
   less used play settings and the notification quiet hours go behind "More ..." disclosures (native <details>), and
   the badges show as a compact grid of six with "See all".

   showMeCard(id) (core/registry.js) opens a card's section and scrolls to it; buttons that send someone to a particular
   card on Me carry data-me="<card id>" beside data-go="me". Nothing animates. */
import { addStrings } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { t } from "../../core/i18n.js";
import { ME_CARDS, ME_SECTIONS, onAfterRender, onBeforeRender, registerClick, registerMeGroups } from "../../core/registry.js";
import { go } from "../../core/router.js";
import { S } from "../../core/state.js";
import { esc } from "../../core/ui.js";
import { cloudOn } from "../account.js";
import { shownBadges } from "../badges.js";
import { STOPS, stopsDone } from "../road.js";
import { onOtherTab } from "../../core/tabs.js";

addStrings("megroups");

/* ---------- What is kept: which sections and "More" disclosures are open, and whether all badges show ---------- */
export const ME_GROUPS_KEY = "trialrun.me.v1";
let store = null;
function kept() {
  if (store) return store;
  store = { open: {}, folds: {}, badges: false };
  let d = null; try { d = JSON.parse(localStorage.getItem(ME_GROUPS_KEY) || "null"); } catch (e) { /* nothing kept, or not readable */ }
  if (d && typeof d === "object") {
    if (d.open && typeof d.open === "object") for (const s of ME_SECTIONS) if (typeof d.open[s] === "boolean") store.open[s] = d.open[s];
    if (d.folds && typeof d.folds === "object") for (const [k, v] of Object.entries(d.folds)) if (typeof v === "boolean" && /^[\w-]{1,40}:[\w-]{1,20}$/.test(k)) store.folds[k] = v;
    store.badges = d.badges === true;
  }
  return store;
}
/* Another tab or window saved it (core/tabs.js): read it again. */
onOtherTab(ME_GROUPS_KEY, () => { store = null; return true; });
function keep() { try { localStorage.setItem(ME_GROUPS_KEY, JSON.stringify({ v: 1, open: store.open, folds: store.folds, badges: store.badges })); } catch (e) { /* private mode: it is only for this visit */ } }
const isOpen = (sec) => (sec in kept().open ? kept().open[sec] : sec === ME_SECTIONS[0]);
const sectionOf = (card) => ME_CARDS[card.id] || ME_SECTIONS[0];

/* hidden="until-found" lets the browser's find-in-page open a closed section (beforematch); elsewhere plain hidden. */
const UNTIL_FOUND = typeof document !== "undefined" && "onbeforematch" in document.documentElement;
const hide = (el) => el.setAttribute("hidden", UNTIL_FOUND ? "until-found" : "");

const CHEVRON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const $id = (id) => document.getElementById(id);

/* ---------- The skeleton: the contents list and the five sections ---------- */
/* A section's name; with a kitten (the cats flag), "Your kitten and progress". The wording loads after the kitten
   wording is swapped in (features/cats/species.js), so it has its own kitten version. */
const secName = (s) => (s === "progress" && flag("cats") && S.species === "cat" ? t("megroups.sec.progress_kitten") : t("megroups.sec." + s));

function tocHtml() {
  return `<nav class="me-toc" id="me-toc" aria-labelledby="me-toc-h"><p class="small" id="me-toc-h">${esc(t("megroups.toc_label"))}</p><ul>${ME_SECTIONS.map((s) => `<li data-me-toc-li="${s}"><a href="#me-sec-${s}" data-me-toc="${s}">${esc(secName(s))}</a></li>`).join("")}</ul></nav>`;
}
function sectionsHtml() {
  return `<div class="me-secs">${ME_SECTIONS.map((s) => {
    const o = isOpen(s);
    return `<div class="me-sec" id="me-sec-${s}"><h2 class="me-sec-h"><button type="button" class="me-sec-btn" id="me-sec-${s}-btn" data-me-sec="${s}" aria-expanded="${o}" aria-controls="me-sec-${s}-body"><span class="me-sec-t">${esc(secName(s))}</span><span class="me-sec-st" id="me-sec-${s}-st"></span>${CHEVRON}</button></h2>`
      + `<div class="me-sec-body" id="me-sec-${s}-body" data-me-body="${s}"${o ? "" : ` hidden="${UNTIL_FOUND ? "until-found" : ""}"`}></div></div>`;
  }).join("")}</div>`;
}

/* Opens or closes a section. Focus stays where it is (on the button, when it was pressed). */
function setOpen(sec, open, save = true) {
  const btn = $id(`me-sec-${sec}-btn`), body = $id(`me-sec-${sec}-body`);
  if (!btn || !body) return;
  btn.setAttribute("aria-expanded", String(open));
  if (open) body.removeAttribute("hidden"); else hide(body);
  if (save) { kept().open[sec] = open; keep(); }
}
export function meSecOpen(sec, open = true) { if (ME_SECTIONS.includes(sec)) setOpen(sec, !!open); }
/* Every section open or closed at once (the tests measure Me both ways). */
export function meSecAll(open) { for (const s of ME_SECTIONS) setOpen(s, !!open); }

/* ---------- Tidying one card: headings, "More" disclosures, the badges ---------- */
function retag(h, tag) {
  if (h.tagName.toLowerCase() === tag) return h;
  const n = document.createElement(tag);
  for (const a of h.attributes) n.setAttribute(a.name, a.value);
  while (h.firstChild) n.appendChild(h.firstChild);
  h.replaceWith(n);
  return n;
}
/* The card's own heading is h3, under its section's h2; any heading inside the card below that is h4. */
function headings(card) {
  const hs = [...card.querySelectorAll("h1, h2, h3, h4, h5, h6")];
  if (!hs.length) return;
  retag(hs[0], "h3");
  for (const h of hs.slice(1)) if (/^H[1-3]$/.test(h.tagName)) retag(h, "h4");
}
/* Puts nodes behind a native disclosure, open if it was left open. before: where it goes (else where nodes[0] was). */
function fold(card, name, nodes, label, before) {
  nodes = nodes.filter((n) => n && n.parentNode);
  if (!nodes.length || !card.id) return null;
  const key = card.id + ":" + name;
  const d = document.createElement("details");
  d.className = "me-more"; d.dataset.meFold = key;
  if (kept().folds[key]) d.open = true;
  const s = document.createElement("summary"); s.textContent = label; d.appendChild(s);
  const box = document.createElement("div"); box.className = "me-more-in"; d.appendChild(box);
  const at = before && before.parentNode ? before : nodes[0];
  at.parentNode.insertBefore(d, at);
  for (const n of nodes) box.appendChild(n);
  return d;
}
const after = (el) => { const out = []; for (let n = el && el.nextElementSibling; n; n = n.nextElementSibling) out.push(n); return out; };
const SHOW_BADGES = 6;
const TIDY = {
  /* Your puppy: the name stays; the look, coat and accessories pickers go under "Look and accessories". */
  "me-pup-card": (c) => { const name = c.querySelector("#me-pup"); if (name) fold(c, "looks", after(name), t("megroups.fold.looks")); },
  /* Settings: the place's rules, and the sound engine's volumes, captions and vibration, each behind a disclosure. */
  "me-settings": (c) => {
    const rules = c.querySelector("ul.rules"); if (rules) fold(c, "rules", [rules], t("megroups.fold.rules"));
    const snd = c.querySelector("#snd-set-me"), first = snd && snd.querySelector(":scope > .row");
    if (first) fold(c, "sound", after(first), t("megroups.fold.sound"));
  },
  /* Play settings: difficulty, hints and speed stay; the rest (indicators, motion, hold time, letter keys, the
     switches) go under "More play options", above the closing note. */
  "sim-settings-me": (c) => {
    const stay = new Set([c.querySelector(":scope > h3")]);
    for (const id of ["set-difficulty-me", "set-hints-me"]) { const h = c.querySelector(":scope > #" + id); if (h) stay.add(h).add(h.nextElementSibling); }
    const pace = c.querySelector(".pace"), box = pace && pace.closest(".card > *");
    if (box) stay.add(box).add(box.previousElementSibling);
    const last = c.lastElementChild, note = last && last.matches("p.small") ? last : null;
    if (note) stay.add(note);
    fold(c, "play", [...c.children].filter((x) => !stay.has(x)), t("megroups.fold.play"), note);
  },
  /* Notifications: what to be reminded about stays; quiet hours and the daily limit go under a disclosure. */
  "nt-me": (c) => {
    const cats = c.querySelector("fieldset.nt-cats"), msg = c.querySelector("#nt-msg");
    const rest = []; for (let n = cats && cats.nextElementSibling; n && n !== msg; n = n.nextElementSibling) rest.push(n);
    fold(c, "more", rest, t("megroups.fold.notify"));
  },
  /* Badges: a compact grid (earned first, no descriptions) of six, and "See all" for every badge with its words. */
  badges: (c) => {
    const ul = c.querySelector("ul.shelf"); if (!ul) return;
    ul.id = "me-badge-shelf";
    const items = [...ul.children], got = items.filter((li) => li.classList.contains("on"));
    for (const li of got.concat(items.filter((li) => !got.includes(li)))) ul.appendChild(li);
    if (items.length <= SHOW_BADGES) return;
    const all = kept().badges;
    c.classList.toggle("me-badges-few", !all);
    const b = document.createElement("button");
    b.type = "button"; b.className = "btn ghost me-badges-all"; b.dataset.meBadges = String(items.length);
    b.setAttribute("aria-controls", ul.id); b.setAttribute("aria-expanded", String(all));
    b.textContent = all ? t("megroups.badges.fewer") : t("megroups.badges.see_all", { count: items.length });
    ul.after(b);
  }
};
function tidy(card) {
  card.dataset.meDone = "1";
  headings(card);
  if (TIDY[card.id]) TIDY[card.id](card);
}
/* "How rewards work" (a folded note with no heading of its own) goes at the foot of the Badges card. */
function rewardsIntoBadges(view) {
  const r = view.querySelector("#rewards.card"), b = $id("badges");
  if (!r || !b) return;
  r.classList.remove("card"); r.classList.add("me-rewards");
  b.appendChild(r);
}

/* ---------- Each section's one-line status ---------- */
function titles(body) {
  const names = [...body.querySelectorAll(":scope > .card h3")].filter((h) => h.closest(".card").parentElement === body && h === h.closest(".card").querySelector("h3"))
    .map((h) => h.textContent.trim().replace(/\s+/g, " ")).filter(Boolean);
  return names.length > 3 ? t("megroups.status.list_more", { list: names.slice(0, 3).join(", "), count: names.length - 3 }) : names.join(", ");
}
function statusOf(sec, body) {
  if (sec === "progress") {
    const B = shownBadges();
    return t("megroups.status.progress", { done: stopsDone(), stops: STOPS.length || 10, got: B.filter((x) => S.badges[x.id]).length, total: B.length });
  }
  if (sec === "reminders") {
    const boxes = [...body.querySelectorAll("#nt-me input[data-ntcat]")];
    if (boxes.length) { const n = boxes.filter((x) => x.checked).length; return n ? t("megroups.status.reminders", { count: n }) : t("megroups.status.reminders_none"); }
  }
  if (sec === "settings") {
    const parts = [];
    for (const sel of ["#juris", "#me-locale"]) { const el = body.querySelector(sel), o = el && el.selectedOptions && el.selectedOptions[0]; if (o) parts.push(o.textContent.trim()); }
    parts.push(S.sound ? t("megroups.status.sound_on") : t("megroups.status.sound_off"));
    return parts.join(" · ");
  }
  /* never the email address: only whether someone is signed in */
  if (sec === "account" && cloudOn() && window.TRCloud && typeof TRCloud.user === "function") return TRCloud.user() ? t("megroups.status.signed_in") : t("megroups.status.signed_out");
  return titles(body);
}
function statuses() {
  for (const sec of ME_SECTIONS) {
    const body = $id(`me-sec-${sec}-body`), st = $id(`me-sec-${sec}-st`);
    if (!body || !st) continue;
    const text = statusOf(sec, body);
    if (st.textContent !== text) st.textContent = text;
  }
}

/* ---------- Grouping: runs after every render of Me, and again whenever a card arrives ---------- */
let busy = false, queued = false, obs = null, pending = null;
const usable = (n) => n && document.contains(n) && !n.disabled && (typeof n.checkVisibility === "function" ? n.checkVisibility() : n.getClientRects().length > 0);
export function regroupMe() {
  queued = false;
  const view = $id("view");
  if (!view || S.view !== "me" || busy) return;
  busy = true;
  const active = document.activeElement;
  try {
    const start = view.querySelector(":scope > #me-start");
    let root = view.querySelector(":scope > .me-secs");
    if (!root) {
      const h1 = view.querySelector(":scope > h1");
      if (h1) h1.insertAdjacentHTML("afterend", tocHtml()); else view.insertAdjacentHTML("afterbegin", tocHtml());
      const anchor = start || view.querySelector(":scope > p.note");
      if (anchor) anchor.insertAdjacentHTML("beforebegin", sectionsHtml()); else view.insertAdjacentHTML("beforeend", sectionsHtml());
      root = view.querySelector(":scope > .me-secs");
    }
    rewardsIntoBadges(view);
    for (const c of view.querySelectorAll(":scope > .card, .me-sec-body > .card")) {
      if (c === start) continue;
      const body = $id(`me-sec-${sectionOf(c)}-body`);
      if (body && c.parentElement !== body) body.appendChild(c);
      if (!c.dataset.meDone) tidy(c);
    }
    /* "Start over" right after the sections, and the footer after it */
    if (start && root.nextElementSibling !== start) root.after(start);
    for (const sec of ME_SECTIONS) {
      const body = $id(`me-sec-${sec}-body`), box = $id(`me-sec-${sec}`), li = view.querySelector(`[data-me-toc-li="${sec}"]`);
      const empty = !body || !body.querySelector(":scope > .card");
      if (box && box.hidden !== empty) box.hidden = empty;
      if (li && li.hidden !== empty) li.hidden = empty;
    }
    statuses();
  } finally { busy = false; }
  /* moving a node takes focus off it: put it back */
  if (active && active !== document.activeElement && usable(active)) try { active.focus({ preventScroll: true }); } catch (e) { /* old browser */ }
  if (obs) obs.takeRecords();
  if (pending) { const p = pending; if (Date.now() > p.until) pending = null; else if ($id(p.id)) { pending = null; show(p.id, p.opts); } }
}
function queue() { if (!queued && !busy && S && S.view === "me") { queued = true; queueMicrotask(regroupMe); } }

/* Opens the section holding a card and scrolls to it (and, with opts.focus, moves focus to its heading). A card that
   is not drawn yet (one that waits for an answer from the server) is shown when it arrives, within 5 seconds. */
function show(id, opts = {}) {
  if (S.view !== "me" || typeof id !== "string") return false;
  regroupMe();
  const c = $id(id);
  if (!c) { pending = { id, opts, until: Date.now() + 5000 }; return false; }
  const body = c.closest(".me-sec-body"); if (body) setOpen(body.dataset.meBody, true);
  c.scrollIntoView({ block: "start" });
  if (opts.focus) {
    const h = c.querySelector("h3, h2") || c;
    if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
    try { h.focus({ preventScroll: true }); } catch (e) { /* old browser */ }
  }
  return true;
}
registerMeGroups({ show });

/* ---------- Wiring ---------- */
/* Before Me is drawn again, note which "More" disclosures are open (the toggle event that also notes it comes a moment
   after the click, which a render straight after it would beat). */
onBeforeRender(() => {
  const st = kept(); let changed = false;
  for (const d of document.querySelectorAll("#view details[data-me-fold]")) if (!!st.folds[d.dataset.meFold] !== d.open) { st.folds[d.dataset.meFold] = d.open; changed = true; }
  if (changed) keep();
});
onAfterRender(regroupMe, 9000);
/* a section's button */
registerClick((d) => d.meSec != null, (d) => { if (ME_SECTIONS.includes(d.meSec)) setOpen(d.meSec, !isOpenNow(d.meSec)); }, 5);
const isOpenNow = (sec) => { const b = $id(`me-sec-${sec}-btn`); return !!b && b.getAttribute("aria-expanded") === "true"; };
/* "See all" badges */
registerClick((d) => d.meBadges != null, (d, b) => {
  const st = kept(); st.badges = !st.badges; keep();
  const card = $id("badges"); if (card) card.classList.toggle("me-badges-few", !st.badges);
  b.setAttribute("aria-expanded", String(st.badges));
  b.textContent = st.badges ? t("megroups.badges.fewer") : t("megroups.badges.see_all", { count: +d.meBadges });
}, 5);
/* a button that goes to Me for a particular card: data-go="me" data-me="<card id>" */
registerClick((d) => d.go === "me" && d.me != null, (d) => { go("me"); show(d.me, { focus: true }); }, 10);

if (typeof document !== "undefined") {
  /* the contents list: open the section, scroll to it and put focus on its button (the address stays as it is) */
  document.addEventListener("click", (e) => {
    const a = e.target && e.target.closest && e.target.closest("a[data-me-toc]");
    if (!a || S.view !== "me") return;
    e.preventDefault();
    const sec = a.dataset.meToc; setOpen(sec, true);
    const box = $id("me-sec-" + sec); if (box) box.scrollIntoView({ block: "start" });
    const b = $id(`me-sec-${sec}-btn`); if (b) try { b.focus({ preventScroll: true }); } catch (err) { /* old browser */ }
  });
  /* find in page opened a closed section */
  document.addEventListener("beforematch", (e) => { const body = e.target && e.target.closest && e.target.closest(".me-sec-body"); if (body) setOpen(body.dataset.meBody, true); });
  /* a "More" disclosure opened or closed */
  document.addEventListener("toggle", (e) => {
    const d = e.target;
    if (d && d.matches && d.matches("details[data-me-fold]")) { const st = kept(); if (!!st.folds[d.dataset.meFold] !== d.open) { st.folds[d.dataset.meFold] = d.open; keep(); } }
  }, true);
  /* a setting changed without a new render (a notification category): the statuses follow */
  document.addEventListener("change", () => { if (S && S.view === "me") queueMicrotask(statuses); });
  const view = $id("view");
  if (view && typeof MutationObserver === "function") { obs = new MutationObserver(queue); obs.observe(view, { childList: true, subtree: true }); }
}

/* ---------- Looks (injected here, so nothing loads with the flag off) ---------- */
if (typeof document !== "undefined" && !$id("me-groups-style")) {
  const s = document.createElement("style");
  s.id = "me-groups-style";
  s.textContent = [
    ".me-toc{margin:2px 0 0}.me-toc p{margin:0 0 4px}.me-toc ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:6px}",
    ".me-toc a{display:inline-flex;align-items:center;min-height:44px;padding:4px 12px;border:1px solid var(--line);border-radius:999px;background:var(--surface);color:var(--ink);font-size:0.875rem;line-height:1.25;text-decoration:underline;text-underline-offset:3px}",
    ".me-secs{display:flex;flex-direction:column;gap:12px}",
    ".me-sec-h{margin:0;font-size:inherit;font-weight:inherit;line-height:inherit}",
    ".me-sec-btn{width:100%;display:grid;grid-template-columns:1fr auto;column-gap:12px;row-gap:2px;align-items:center;text-align:left;font:inherit;color:var(--ink);background:var(--surface);border:2px solid var(--line);border-radius:14px;padding:12px 14px;min-height:56px;cursor:pointer}",
    ".me-sec-btn[aria-expanded=true]{border-color:var(--green)}",
    ".me-sec-t{grid-column:1;font-family:var(--display);font-weight:700;font-size:1.25rem;line-height:1.2}",
    ".me-sec-st{grid-column:1;font-size:0.875rem;line-height:1.35;color:var(--muted)}.me-sec-st:empty{display:none}",
    ".me-sec-btn svg{grid-column:2;grid-row:1/span 2;width:24px;height:24px}.me-sec-btn[aria-expanded=true] svg{transform:rotate(180deg)}",
    ".me-sec-body{display:flex;flex-direction:column;gap:10px;padding-top:10px}",
    ".me-sec-body[hidden]:not([hidden=until-found]){display:none}.me-sec-body[hidden=until-found]{padding:0}",
    ".me-sec-body .card h4{font-family:var(--display);font-size:1rem;font-weight:700;margin:2px 0 0}",
    ".me-sec-body .card.sim-settings h4{font-size:0.875rem;margin:6px 0 2px}",
    ".me-more{border-top:1px solid var(--line);padding-top:4px}",
    ".me-more>summary{min-height:44px;padding:10px 0 6px;font-weight:700;cursor:pointer}",
    ".me-more-in{display:flex;flex-direction:column;gap:10px;padding-top:4px}",
    "#badges.me-badges-few .shelf>li:nth-child(n+7),#badges.me-badges-few .shelf>li>.small{display:none}",
    ".me-badges-all{align-self:flex-start}",
    ".me-sec-body .row.wrap{flex-wrap:wrap}",
    ".me-rewards{border-top:1px solid var(--line);padding-top:6px}.me-rewards summary{min-height:44px;padding-top:8px;cursor:pointer}",
    ".me-toc a:focus-visible,.me-sec-btn:focus-visible,.me-more>summary:focus-visible,.me-rewards summary:focus-visible{outline:3px solid var(--sun);outline-offset:2px}"
  ].join("");
  document.head.appendChild(s);
}
