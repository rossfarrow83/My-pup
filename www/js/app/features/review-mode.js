/* Content review in the app. See docs/content-review.md.

   Review mode (for reviewers and the team): a banner, a status badge next to each content item on screen, a
   "Comment on this" button that copies the item's id and text to the clipboard (there is no backend: reviewers
   paste it into an email or their sheet), and "Show unreviewed only" in Learn. It is available only when the
   reviewMode flag is on (www/config.js), and then switched on for a browser tab by opening the app with
   ?review=1 (and off with ?review=0). With the flag off, nothing here changes the app.

   Launch mode (launchMode: true in www/config.js): every item that blocks launch (it needs a vet, behaviourist
   or lawyer, see review-plan.js) and is not approved is shown as a "being checked" placeholder instead of its
   text. CI (scripts/content-review.mjs check) refuses to deploy in launch mode while any such item is left, so
   the placeholder is a safety net, for example for a native app build made without CI. */
import { CONTENT, addContentFilter, addStrings } from "../core/content.js";
import { FLAGS } from "../core/flags.js";
import { plainText, t } from "../core/i18n.js";
import { onAfterRender, onBoot, onChange, registerClick } from "../core/registry.js";
import { render } from "../core/router.js";
import { S } from "../core/state.js";
import { esc, toast } from "../core/ui.js";
import { ROLES, classify, isSkipped, lowest, plan, texts, units } from "./review-plan.js";

addStrings("review");

const KEY = "trialrun.review", FILTER_KEY = "trialrun.review.unreviewed";
const store = { get: (k) => { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) { /* private mode */ } } };

/* Launch mode comes from config.js (not a flag: it is a deployment decision). */
export const launchModeOn = !!(window.TR_CONFIG && window.TR_CONFIG.launchMode === true);

/* Review mode: the flag allows it, the address switches it on or off for this tab. */
function wanted() {
  if (!FLAGS.reviewMode) return false;
  let q = null;
  try { q = new URLSearchParams(location.search).get("review"); } catch (e) { /* no URL API */ }
  if (q === "1" || q === "0") store.set(KEY, q);
  return store.get(KEY) === "1";
}
export const reviewModeOn = wanted();
export let reviewCopied = "";
let filterOn = store.get(FILTER_KEY) === "1";
const locale = () => (CONTENT.meta && CONTENT.meta.id) || "en";

/* ---------- Launch mode: placeholders ---------- */
const TEXT_KEYS = ["text", "t", "q", "why", "note", "cap", "result", "what", "after", "description", "resultInsured", "resultUninsured", "stepsNote"];
function placeholder(item, file) {
  const P = t("review.launch.being_checked"), Q = t("review.launch.question"), GO = t("review.launch.carry_on");
  if (file === "lesson-try") {
    Object.assign(item, { kind: "order", q: Q, items: [GO], why: P });
    delete item.bins; delete item.opts; delete item.pic;
    return;
  }
  if (Array.isArray(item.opts) && typeof item.a === "number") { Object.assign(item, { q: Q, opts: [GO], a: 0, why: P }); return; }
  for (const k of TEXT_KEYS) if (typeof item[k] === "string" && item[k]) item[k] = P;
  if ("checked" in item) item.checked = 0;
  if (Array.isArray(item.tips)) item.tips = [P];
  if (item.fb && typeof item.fb === "object") for (const k of Object.keys(item.fb)) item.fb[k] = P;
  if (Array.isArray(item.frames)) item.frames.forEach((f) => { if (f && typeof f.c === "string") f.c = P; });
}
export let launchHidden = [];
addContentFilter((name, data) => {
  if (!launchModeOn || isSkipped(name) || !data || typeof data !== "object") return undefined;
  const copy = JSON.parse(JSON.stringify(data));
  for (const u of units(name, copy)) {
    if (u.item.status === "approved" || !classify(u, locale()).blocking) continue;
    placeholder(u.item, name); launchHidden.push(u.ref);
  }
  return copy;
}, 10);

/* ---------- Review mode ---------- */
let ALL = [], BY_TEXT = new Map();
const norm = (s) => String(s).replace(/\s+/g, " ").trim();
const MIN = 12;
export function reviewUnits() { return ALL; }
onBoot(() => {
  if (!reviewModeOn) return;
  ALL = plan(CONTENT, locale());
  const placeholders = ["review.launch.being_checked", "review.launch.question", "review.launch.carry_on"].map((k) => t(k));
  for (const u of ALL) for (const s of texts(u.item)) {
    const k = norm(s);
    if (k.length < MIN || k.includes("{") || placeholders.includes(k)) continue;
    if (!BY_TEXT.has(k)) BY_TEXT.set(k, []);
    if (!BY_TEXT.get(k).includes(u)) BY_TEXT.get(k).push(u);
  }
});

const statusWord = (s) => t("review.status." + s);
function badge(list) {
  const u = list[0], st = lowest(list.map((x) => x.item.status));
  const who = [...new Set(list.flatMap((x) => x.roles))].map((r) => ROLES[r]).join(", ");
  return `<span class="rv rv-${st}" data-rv="${esc(list.map((x) => x.ref).join(" "))}"><span class="rv-st">${esc(statusWord(st))}</span><span class="rv-who">${esc(who)}</span>${list.some((x) => x.blocking) && st !== "approved" ? `<span class="rv-block">${esc(t("review.blocks_launch"))}</span>` : ""}<button type="button" class="rv-copy" data-rv-copy="${esc(list.map((x) => x.ref).join(" "))}" aria-label="${esc(t("review.comment_on_this") + ": " + t("review.comment_on_item", { id: u.ref }))}">${esc(t("review.comment_on_this"))}</button></span>`;
}
function banner(view) {
  const total = ALL.length, ok = ALL.filter((u) => u.item.status === "approved").length;
  const block = ALL.filter((u) => u.blocking), blockOk = block.filter((u) => u.item.status === "approved").length;
  const off = location.pathname + "?review=0" + location.hash;
  view.insertAdjacentHTML("afterbegin", `<div class="rv-banner" role="note"><b>${esc(t("review.banner_title"))}</b> ${esc(t("review.banner_counts", { ok, total, blockOk, block: block.length }))}${launchModeOn ? " " + esc(t("review.banner_launch", { n: launchHidden.length })) : ""} <a href="${esc(off)}">${esc(t("review.exit"))}</a></div>`);
}
function lessonUnits(n) { return ALL.filter((u) => (u.file === "lessons" && u.top.n === n) || ((u.file === "lesson-try" || u.file === "check-questions") && u.item.lesson === n)); }
function cardUnits(id) {
  if (id === "ad") return ALL.filter((u) => u.file === "game-advert");
  if (id === "snack") return ALL.filter((u) => u.file === "game-food");
  return /^\d+$/.test(id) ? lessonUnits(+id) : [];
}
function decorate(view) {
  const hits = [];
  const walker = document.createTreeWalker(view, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const n = walker.currentNode, list = BY_TEXT.get(norm(n.nodeValue));
    if (!list) continue;
    const el = n.parentElement;
    if (!el || el.closest("button, select, option, textarea, label, .kicker, .rv, .rv-banner") || el.dataset.rvDone) continue;
    if (learnList() && el.closest(".card") && el.closest(".card").querySelector("button[data-lesson]")) continue; // a whole-lesson badge goes there
    el.dataset.rvDone = "1"; hits.push([el, list]);
  }
  for (const [el, list] of hits) {
    if (el.tagName === "LI") { el.insertAdjacentHTML("beforeend", " " + badge(list)); if (filterOn && learnList() && list.every((u) => u.item.status === "approved")) el.hidden = true; }
    else el.insertAdjacentHTML("afterend", `<div class="rv-row">${badge(list)}</div>`);
  }
}
const learnList = () => S.view === "learn" && !(S.learn && S.learn.open);
function learnFilter(view) {
  const cards = [...view.querySelectorAll("button[data-lesson]")].map((b) => [b.closest(".card"), cardUnits(b.dataset.lesson)]).filter(([c, l]) => c && l.length);
  let open = 0;
  for (const [card, list] of cards) {
    const done = list.every((u) => u.item.status === "approved");
    if (!done) open++;
    const slot = card.querySelector(".grow") || card;
    slot.insertAdjacentHTML("beforeend", `<div class="rv-row">${badge(list)}</div>`);
    if (filterOn && done) card.hidden = true;
  }
  const h = view.querySelector("h1, h2");
  const box = `<div class="rv-filter"><label><input type="checkbox" id="rv-unreviewed" ${filterOn ? "checked" : ""}> ${esc(t("review.show_unreviewed_only"))}</label><p class="small">${esc(t("review.unreviewed_count", { open, total: cards.length }))}</p></div>`;
  if (h) h.insertAdjacentHTML("afterend", box); else view.insertAdjacentHTML("afterbegin", box);
}
onAfterRender(() => {
  if (!reviewModeOn) return;
  const view = document.getElementById("view"); if (!view) return;
  decorate(view);
  if (learnList()) learnFilter(view);
  banner(view);
}, 900);
onChange("#rv-unreviewed", (el) => { filterOn = el.checked; store.set(FILTER_KEY, filterOn ? "1" : "0"); render(); const box = document.getElementById("rv-unreviewed"); if (box) box.focus(); });

/* "Comment on this": the item's id, status, reviewers and text, ready to paste into an email or the sheet. */
function copyText(refs) {
  const list = refs.split(" ").map((r) => ALL.find((u) => u.ref === r)).filter(Boolean);
  return list.map((u) => [t("review.copy_item", { id: u.ref }), t("review.copy_status", { status: statusWord(u.item.status), who: u.roles.map((r) => ROLES[r]).join(", ") }), t("review.copy_text", { text: texts(u.item).join(" / ") })].join("\n")).join("\n\n") + "\n" + t("review.copy_comment") + " ";
}
function fallbackCopy(text) {
  const a = document.createElement("textarea"); a.value = plainText(text); a.setAttribute("readonly", ""); a.style.position = "fixed"; a.style.opacity = "0";
  document.body.appendChild(a); a.select(); let ok = false; try { ok = document.execCommand("copy"); } catch (e) { /* not allowed */ } a.remove(); return ok;
}
registerClick("rvCopy", (d) => {
  const text = plainText(copyText(d.rvCopy)), id = d.rvCopy.split(" ")[0];
  reviewCopied = text;
  const done = () => toast(t("review.copied", { id }));
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => { fallbackCopy(text); done(); });
  else { fallbackCopy(text); done(); }
}, 5);
