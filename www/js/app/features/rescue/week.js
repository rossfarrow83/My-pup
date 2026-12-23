/* First week plan: a short game for the adult rescue dog course (rescue flag). Seven steps through a new dog's first
   week, some putting things in order and some choosing what to do, each with why and a link to its lesson. It scores
   understanding (a step counts when it is right), never speed. Steps: content/<locale>/rescue-week.json.
   Only in the rescue course (features/rescue/track.js). */
import { onContent, plain } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { RENDER, onAfterRender, registerAction, registerBadge, registerClick, registerRoadItem, registerSkillSource, registerView } from "../../core/registry.js";
import { render, setHash } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { $, esc, focusView, fx } from "../../core/ui.js";
import { shuffle, track } from "../../core/util.js";
import { MODULES } from "../learn/lessons.js";
import { rescueMode } from "./track.js";

export const RESCUE_WEEK = [];
const W = () => S.rweek || (S.rweek = { i: 0, pick: null, seq: [], o: null, right: 0, best: 0, done: false, full: false });
const fresh = (r) => Object.assign(r, { i: 0, pick: null, seq: [], o: null, right: 0 });
const order = (r, st) => { const n = st.kind === "order" ? st.items.length : st.opts.length; if (!r.o || r.o.length !== n) r.o = shuffle([...Array(n).keys()]); return r.o; };
const stepRight = (st, r) => (st.kind === "order" ? r.seq.length === st.items.length && r.seq.every((x, k) => x === k) : r.pick != null && !!st.opts[r.pick].good);
const answered = (st, r) => (st.kind === "order" ? r.seq.length === st.items.length : r.pick != null);

export function rescueWeekStart() {
  fresh(W()); S.view = "rweek"; save(); render(); const v = $("#view"); if (v) v.scrollTop = 0; setHash("rweek"); focusView();
}
const lessonLink = (n) => `<button class="btn ghost" data-lesson="${n}">${t("rescue.week.read_lesson", { v1: esc(MODULES[n - 1] || "") })}</button>`;

export function vWeek() {
  const r = W(), total = RESCUE_WEEK.length;
  const close = `<button class="btn ghost" data-go="road" style="min-height:44px;padding:6px 12px">${t("rescue.week.close")}</button>`;
  if (!total) return `<p>${t("rescue.week.none")}</p>${close}`;
  if (r.i >= total) {
    const full = r.right === total;
    return `<p class="small">${t("rescue.week.title")}</p><h1 class="h2" id="rw-end" tabindex="-1">${t("rescue.week.score", { n: r.right, of: total })}</h1>
      <div class="${full ? "ok" : "alert"}" role="status"><p><b>${full ? t("rescue.week.all_right") : t("rescue.week.another_go")}</b> ${t("rescue.week.end")}</p></div>
      <button class="btn" data-act="rweekgo">${t("rescue.week.again")}</button><button class="btn ghost" data-go="road">${t("rescue.week.road")}</button><p class="note">${t("rescue.week.draft")}</p>`;
  }
  const st = RESCUE_WEEK[r.i], o = order(r, st), done = answered(st, r), ok = done && stepRight(st, r);
  const dots = `<div class="dots" aria-hidden="true">${RESCUE_WEEK.map((x, k) => `<i class="${k === r.i ? "on" : k < r.i ? "past" : ""}"></i>`).join("")}</div>`;
  let body;
  if (st.kind === "order") {
    const left = o.filter((k) => !r.seq.includes(k));
    body = `<p class="small">${t("rescue.week.tap_in_order")}</p><ol class="ordlist">${r.seq.map((k, n) => `<li class="${done ? (k === n ? "right" : "wrong") : ""}">${esc(st.items[k])}</li>`).join("")}</ol>
      ${done ? "" : `<div class="stack" role="group" aria-label="${esc(st.q)}">${left.map((k) => `<button class="btn opt" data-rword="${k}">${esc(st.items[k])}</button>`).join("")}</div>${r.seq.length ? `<button class="btn ghost" data-act="rweekundo">${t("rescue.week.start_again")}</button>` : ""}`}`;
  } else {
    body = `<div class="stack" role="group" aria-label="${esc(st.q)}">${o.map((k) => { const x = st.opts[k]; return `<button class="btn opt ${r.pick == null ? "" : x.good ? "right" : k === r.pick ? "wrong" : ""}" data-rwpick="${k}" aria-pressed="${r.pick === k}" ${r.pick == null ? "" : "disabled"}>${esc(x.label)}</button>`; }).join("")}</div>`;
  }
  const fb = done ? `<div class="${ok ? "ok" : "alert"}" role="status" id="rw-fb" tabindex="-1"><p><b>${ok ? t("rescue.week.right") : t("rescue.week.not_quite")}</b> ${st.kind === "order" ? (ok ? "" : t("rescue.week.right_order", { v1: st.items.map((x, k) => k + 1 + ". " + esc(x)).join(" ") })) : esc(st.opts[r.pick].why) + (ok ? "" : " " + t("rescue.week.better", { v1: esc(st.opts.find((x) => x.good).label) }))}</p><p class="small"><b>${t("rescue.week.why")}</b> ${esc(st.why)}</p></div>
      ${ok ? "" : lessonLink(st.lesson)}<button class="btn" data-act="rweeknext">${r.i + 1 < total ? t("rescue.week.next") : t("rescue.week.see_score")}</button>` : "";
  return `<h1 class="sr-only">${t("rescue.week.title")}</h1><div class="row"><p class="small grow">${t("rescue.week.step_of", { n: r.i + 1, of: total })}</p>${close}</div>${dots}
    ${r.i === 0 && !done && !r.seq.length ? `<p class="lede">${t("rescue.week.intro")}</p>` : ""}<h2>${esc(st.q)}</h2>${body}${fb}<p class="note">${t("rescue.week.draft")}</p>`;
}
function answer() {
  const r = W(), st = RESCUE_WEEK[r.i], ok = stepRight(st, r);
  if (ok) { r.right++; addXp(3); } fx(ok ? "good" : "bad");
  save(); render(); const f = $("#rw-fb"); if (f) f.focus();
}
function finish() {
  const r = W(), total = RESCUE_WEEK.length;
  r.best = Math.max(r.best || 0, r.right); if (!r.done) addXp(15); r.done = true; if (r.right === total) r.full = true;
  track("game_finished", { game: "rescue-week", score: r.right });
}
/* The Learn tab's card, after the decompression lesson. */
export const weekCardHtml = () => { const r = S.rweek || {}; return `<div class="card" id="rweek-card"><div class="row"><div class="step-n" style="font-size:1.25rem">★</div><div class="grow"><h3>${t("rescue.week.game_title")}</h3><p class="small">${t("rescue.week.card_text")}${r.done ? " " + t("rescue.week.best", { n: r.best || 0, of: RESCUE_WEEK.length }) : ""}</p></div>${r.done ? `<span class="chip good">${t("rescue.week.done")}</span>` : ""}</div><button class="btn ${r.done ? "ghost" : ""}" data-act="rweekgo">${r.done ? t("rescue.week.play_again") : t("rescue.week.start")}</button></div>`; };

if (rescueMode) {
  onContent("rescue-week", (c) => { RESCUE_WEEK.push(...c.items.map(plain)); });
  registerView("rweek", vWeek, { tab: "learn" });
  registerAction("rweekgo", () => { rescueWeekStart(); });
  registerClick((d) => d.rwpick != null, (d) => { const r = W(); if (r.pick != null || r.i >= RESCUE_WEEK.length) return; r.pick = +d.rwpick; answer(); }, 153);
  registerClick((d) => d.rword != null, (d) => {
    const r = W(), st = RESCUE_WEEK[r.i]; if (!st || st.kind !== "order" || answered(st, r)) return;
    const k = +d.rword; if (!r.seq.includes(k)) r.seq.push(k);
    if (answered(st, r)) { answer(); return; }
    save(); render(); const f = $("[data-rword]"); if (f) f.focus();
  }, 154);
  registerAction("rweekundo", () => { W().seq = []; return RENDER; });
  registerAction("rweeknext", () => { const r = W(); r.i++; r.pick = null; r.seq = []; r.o = null; if (r.i >= RESCUE_WEEK.length) finish(); save(); render(); const f = r.i >= RESCUE_WEEK.length ? $("#rw-end") : $("#view h2"); if (f) { f.setAttribute("tabindex", "-1"); f.focus(); } });

  registerRoadItem("rescue-week", { done: () => !!(S.rweek && S.rweek.done), attrs: 'data-act="rweekgo"' });
  registerSkillSource("sleep", "r-week-played", () => !!(S.rweek && S.rweek.done));
  registerSkillSource("sleep", "r-week-all", () => !!(S.rweek && S.rweek.full));
  registerBadge("firstweek", { ok: () => !!(S.rweek && S.rweek.full) });
  onAfterRender(() => {
    if (S.view !== "learn" || S.learn.open || document.getElementById("rweek-card")) return;
    const b = document.querySelector('#view [data-lesson="6"]'), c = b && b.closest(".card");
    if (c) c.insertAdjacentHTML("afterend", weekCardHtml());
  }, 63);
}
