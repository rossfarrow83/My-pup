/* The thing to try on each lesson: sort, spot, order or feel. */
import { onContent } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { RENDER, registerAction, registerClick } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { $, esc, fx } from "../../core/ui.js";
import { puppy } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";
import { openLesson } from "./cards.js";
import { LESSONS } from "./lessons.js";

/* Things to try. sort: put each item in one of two groups. spot: tap every item that is a problem (pic = laid out as a room).
   order: tap the steps in order (items are listed in the right order here and shuffled on screen). feel: say what the puppy is feeling. */
export const TRY = {};
onContent("lesson-try", (c) => {
  for (const x of c.items) {
    const T = { kind: x.kind };
    if (x.pic) T.pic = true;
    T.q = x.q; if (x.bins) T.bins = x.bins; if (x.opts) T.opts = x.opts;
    T.items = x.kind === "sort" ? x.items.map((i) => [i.text, i.bin])
      : x.kind === "spot" ? x.items.map((i) => ("x" in i ? [i.text, i.problem, i.why, i.x, i.y] : [i.text, i.problem, i.why]))
      : x.kind === "feel" ? x.items.map((i) => [i.mood, i.text, i.answer]) : x.items.slice();
    T.why = x.why; TRY[x.lesson] = T;
  }
});
export function tryDone(T, tr) {
  if (T.kind === "sort") return T.items.every((x, i) => tr.a[i] != null);
  if (T.kind === "feel") return T.items.every((x, i) => tr.a[i] != null);
  if (T.kind === "order") return tr.seq.length === T.items.length;
  return tr.sel.length > 0;
}
export function tryScore(T, tr) {
  if (T.kind === "sort") return T.items.filter((x, i) => tr.a[i] === x[1]).length;
  if (T.kind === "feel") return T.items.filter((x, i) => tr.a[i] === x[2]).length;
  if (T.kind === "order") return tr.seq.filter((x, i) => x === i).length;
  return T.items.filter((x, i) => !!x[1] === tr.sel.includes(i)).length;
}
export function tryHtml(n) {
  const T = TRY[n], tr = S.learn.tr, ck = tr.checked, total = T.items.length, sc = ck ? tryScore(T, tr) : 0;
  let body = "";
  if (T.kind === "sort") {
    body = `<p class="small">${t("learn.try.tap_a_group_for_each")}</p><div class="bins" aria-hidden="true">${T.bins.map((bn, k) => `<div class="bin" data-bin="${k}">${esc(bn)}<span>${T.items.filter((x, i) => tr.a[i] === k).length}</span></div>`).join("")}</div>
      <div class="stack">${T.items.map((x, i) => { const st = ck ? (tr.a[i] === x[1] ? "right" : "wrong") : ""; return `<div class="sortrow ${st}" data-row="${i}"><span class="chiptext" data-drag="${i}">${esc(x[0])}</span>
        <div class="seg" role="group" aria-label="${esc(x[0])}">${T.bins.map((bn, k) => `<button class="btn opt ${tr.a[i] === k ? "sel" : ""}" data-sort="${i}:${k}" aria-pressed="${tr.a[i] === k}" ${ck ? "disabled" : ""}>${esc(bn)}</button>`).join("")}</div>
        ${ck && tr.a[i] !== x[1] ? `<span class="why">${t("learn.try.belongs_in", { v1: esc(T.bins[x[1]]) })}</span>` : ""}</div>`; }).join("")}</div>`;
  } else if (T.kind === "spot") {
    const cell = (x, i) => { const on = tr.sel.includes(i), cls = ck ? (!!x[1] === on ? (on ? "right" : "") : "wrong") : on ? (T.pic ? "found" : "sel") : ""; return `<button class="${T.pic && !ck ? "obj" : "btn opt"} ${cls}" ${T.pic && !ck ? `style="left:${x[3]}%;top:${x[4]}%"` : ""} data-spot="${i}" aria-pressed="${on}" ${ck ? "disabled" : ""}>${esc(x[0])}${ck ? `<span class="why"><b>${x[1] ? (on ? t("learn.try.spotted") : t("learn.try.missed")) : on ? t("learn.try.fine_in_fact") : t("learn.try.fine")}</b> ${esc(x[2])}</span>` : ""}</button>`; };
    body = T.pic && !ck ? `<div class="room kitchen">${T.items.map(cell).join("")}</div>` : `<div class="stack">${T.items.map(cell).join("")}</div>`;
  } else if (T.kind === "order") {
    const left = tr.ord.filter((i) => !tr.seq.includes(i));
    body = `<ol class="ordlist">${tr.seq.map((i, k) => `<li class="${ck ? (i === k ? "right" : "wrong") : ""}">${esc(T.items[i])}</li>`).join("")}</ol>
      ${ck ? "" : `<div class="stack">${left.map((i) => `<button class="btn opt" data-ord="${i}">${esc(T.items[i])}</button>`).join("")}</div>${tr.seq.length ? `<button class="btn ghost" data-act="tryagain">${t("learn.try.start_again")}</button>` : ""}`}
      ${ck && sc < total ? `<p class="small"><b>${t("learn.try.the_right_order")}</b> ${T.items.map((x, k) => k + 1 + ". " + esc(x)).join(" ")}</p>` : ""}`;
  } else if (T.kind === "feel") {
    body = `<div class="stack">${T.items.map((x, i) => `<div class="feelrow ${ck ? (tr.a[i] === x[2] ? "right" : "wrong") : ""}"><div class="puppy">${puppy(pupDog(), x[0])}</div><div class="stack" style="gap:6px"><p class="small"><b>${esc(x[1])}</b></p>
      <div class="seg" role="group" aria-label="${esc(x[1])}">${T.opts.map((o, k) => `<button class="btn opt ${tr.a[i] === k ? "sel" : ""}" data-feel="${i}:${k}" aria-pressed="${tr.a[i] === k}" ${ck ? "disabled" : ""}>${esc(o)}</button>`).join("")}</div></div></div>`).join("")}</div>`;
  }
  /* Check stays off until every row has an answer: say so, and how many are answered, so it does not look broken. */
  const all = T.kind === "sort" || T.kind === "feel", answered = all ? T.items.filter((x, i) => tr.a[i] != null).length : 0;
  const left = !ck && all && answered < total ? `<p class="small" id="try-left">${t("learn.try.answer_every_one", { done: answered, total })}</p>` : "";
  const res = ck ? `<div class="${sc === total ? "ok" : "alert"}" role="status"><p><b>${sc === total ? t("learn.try.all_right") : t("learn.try.of_right", { sc, total })}</b> ${esc(T.why || t("learn.try.each_one_is_explained_above"))}</p></div>${sc < total ? `<button class="btn ghost" data-act="tryagain">${t("learn.try.try_again")}</button>` : ""}`
    : T.kind === "order" ? "" : `${left}<button class="btn" data-act="trycheck" ${tryDone(T, tr) ? "" : `disabled aria-describedby="try-left"`}>${t("learn.try.check")}</button>`;
  return `<p class="kicker">${t("learn.try.try_it")}</p><h2>${esc(T.q)}</h2>${body}${res}`;
}
export function tryAct(d) {
  const L = S.learn, T = TRY[L.open], tr = L.tr; if (!T || tr.checked) return false;
  if (d.sort) { const [i, k] = d.sort.split(":").map(Number); tr.a[i] = k; }
  else if (d.spot != null) { const i = +d.spot; tr.sel = tr.sel.includes(i) ? tr.sel.filter((x) => x !== i) : tr.sel.concat(i); }
  else if (d.ord != null) { const i = +d.ord; if (!tr.seq.includes(i)) tr.seq.push(i); if (tr.seq.length === T.items.length) tryCheck(); }
  else if (d.feel) { const [i, k] = d.feel.split(":").map(Number); tr.a[i] = k; }
  else return false;
  save(); render();
  const f = d.sort ? $(`[data-sort="${d.sort}"]`) : d.feel ? $(`[data-feel="${d.feel}"]`) : d.spot != null ? $(`[data-spot="${d.spot}"]`) : null; if (f) f.focus();
  return true;
}
export function tryCheck() {
  const L = S.learn, T = TRY[L.open], tr = L.tr; if (!T || tr.checked || !tryDone(T, tr)) return;
  tr.checked = true; const all = tryScore(T, tr) === T.items.length;
  if (all && !L.tryOk[L.open]) { L.tryOk[L.open] = true; addXp(3); }
  fx(all ? "good" : "bad");
}
registerClick((d) => d.sort || d.spot != null || d.ord != null || d.feel, (d, b, e) => {
  if (S.view === "learn" && LESSONS[S.learn.open]) tryAct(d); return;
}, 290);
registerAction("trycheck", (d, b, e) => {
  tryCheck(); save(); render(); { const f = $("#dcard [role=status]"); if (f) { f.setAttribute("tabindex", "-1"); f.focus(); } } return;
});
registerAction("tryagain", (d, b, e) => {
  openLesson(); return RENDER;
});
