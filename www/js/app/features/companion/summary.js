/* "Puppy's here" companion: the vet summary (companion flag; docs/companion.md).

   A clean page of the records for a period the person chooses: the animal's details, the dates they entered, weights
   (chart and table), the logs week by week, notes and the checklist. Print it, save it as a PDF from the print
   dialog, copy it as text, or share it with the system share sheet where there is one. It says, at the top and at the
   bottom, that the records were entered by the owner and are not medical advice. */
import { BRAND } from "../../core/brand.js";
import { formatDate, plainText, t } from "../../core/i18n.js";
import { onChange, registerAction, registerView } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { $, esc } from "../../core/ui.js";
import { ymd } from "../../core/util.js";
import { dateAt } from "./dates.js";
import { patterns, weightHtml } from "./logs.js";
import { D, petWeeks, clock, entries, inRange, msOf } from "./store.js";
import { PLAN, describeEntry, fmtDate, kg, navHtml, nm, petName, sp, ts } from "./words.js";

const DAY = 864e5;
export const SUM = { from: "", to: "", msg: "" };
function period() {
  const today = ymd(new Date()), from = /^\d{4}-\d{2}-\d{2}$/.test(SUM.from) ? SUM.from : D.pet.arrived, to = /^\d{4}-\d{2}-\d{2}$/.test(SUM.to) ? SUM.to : today;
  const a = msOf(from <= to ? from : to), b = msOf(from <= to ? to : from) + DAY;
  return { from: from <= to ? from : to, to: from <= to ? to : from, a, b };
}
/* Monday-to-Sunday weeks of the period, with the logs' counts in each. */
function weeks(a, b) {
  const out = []; const s = new Date(a); s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
  for (let w = s.getTime(); w < b; ) { const n = new Date(w); n.setDate(n.getDate() + 7); const end = n.getTime();
    const p = patterns(Math.max(w, a), Math.min(end, b)); out.push(Object.assign({ start: Math.max(w, a) }, p)); w = end; }
  return out;
}
function details() {
  const p = D.pet, age = petWeeks();
  const rows = [[t("companion.sum.species"), ts("animal")], [t("companion.sum.name"), p.name]];
  if (p.born) rows.push([t("companion.sum.born"), fmtDate(msOf(p.born))]);
  else if (p.ageWeeks != null) rows.push([t("companion.sum.age_on_arrival"), t("companion.sum.weeks_estimated", { count: p.ageWeeks })]);
  rows.push([t("companion.sum.arrived"), fmtDate(msOf(p.arrived))]);
  if (age != null) rows.push([t("companion.sum.age_today"), t("companion.age_weeks", { count: age })]);
  return rows;
}
export function summaryData() {
  const { a, b, from, to } = period();
  const dates = entries("date").filter((e) => dateAt(e) >= a);   // in the period, and everything still to come
  const weights = inRange(entries("weight"), a, b);
  const notes = inRange(entries(), a, b).filter((e) => e.data.note && e.kind !== "date");
  const ticks = entries("social"), total = PLAN[sp()].groups.reduce((s, g) => s + g.items.length, 0);
  return { from, to, a, b, dates, weights, notes, ticks, total, weeks: weeks(a, b) };
}
function vSummary() {
  if (!D.pet) return `<h1>${t("companion.logs.title_none")}</h1><button class="btn" data-go="companion">${t("companion.open")}</button>`;
  const s = summaryData(), noteLine = `<p class="cmp-owner-note"><b>${t("companion.sum.owner_note")}</b></p>`;
  return `${navHtml()}<h1 class="h2 cmp-noprint">${t("companion.sum.title", { name: nm() })}</h1>
    <div class="card cmp-noprint"><p class="small">${t("companion.sum.how")}</p>
      <div class="row cmp-extra"><div class="grow"><label for="cmp-sfrom">${t("companion.sum.from")}</label><input type="date" id="cmp-sfrom" class="cmp-input" value="${s.from}"></div>
        <div class="grow"><label for="cmp-sto">${t("companion.sum.to")}</label><input type="date" id="cmp-sto" class="cmp-input" value="${s.to}"></div></div>
      <div class="cmp-grid"><button class="btn" data-act="cmpprint">${t("companion.sum.print")}</button><button class="btn ghost" data-act="cmpcopy">${t("companion.sum.copy")}</button>${typeof navigator.share === "function" ? `<button class="btn ghost" data-act="cmpshare">${t("companion.sum.share")}</button>` : ""}</div>
      <p class="small" id="cmp-sum-msg" role="status">${esc(SUM.msg)}</p></div>
    <article class="cmp-summary" id="cmp-summary" aria-labelledby="cmp-sum-h">
      <h2 id="cmp-sum-h">${t("companion.sum.heading", { name: nm(), from: esc(fmtDate(s.a)), to: esc(fmtDate(s.b - DAY)) })}</h2>
      ${noteLine}
      <dl class="cmp-dl">${details().map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
      <h3>${t("companion.sum.dates")}</h3>
      ${s.dates.length ? `<table class="cmp-table"><thead><tr><th scope="col">${t("companion.sum.date")}</th><th scope="col">${t("companion.sum.what")}</th><th scope="col">${t("companion.sum.note")}</th></tr></thead><tbody>${s.dates.map((e) => `<tr><td>${esc(fmtDate(dateAt(e)))}${e.data.time ? " " + esc(e.data.time) : ""}</td><td>${esc(describeEntry(e))}</td><td>${esc(e.data.note || "")}</td></tr>`).join("")}</tbody></table>` : `<p class="small">${t("companion.sum.no_dates")}</p>`}
      <h3>${t("companion.weight.title")}</h3>${weightHtml(s.weights)}
      <h3>${t("companion.sum.week_by_week")}</h3>
      <table class="cmp-table"><thead><tr><th scope="col">${t("companion.sum.week_from")}</th><th scope="col" class="n">${t("companion.sum.toilet")}</th><th scope="col" class="n">${t("companion.sum.accidents")}</th><th scope="col" class="n">${t("companion.sum.naps")}</th><th scope="col" class="n">${t("companion.sum.wakings")}</th><th scope="col" class="n">${t("companion.sum.meals")}</th></tr></thead>
        <tbody>${s.weeks.map((w) => `<tr><td>${esc(formatDate(w.start, { day: "numeric", month: "short" }))}</td><td class="n">${w.toilet}</td><td class="n">${w.acc}</td><td class="n">${w.naps}</td><td class="n">${w.wakings}</td><td class="n">${t("companion.sum.meals_cell", { all: w.ate.all, some: w.ate.some, none: w.ate.none })}</td></tr>`).join("")}</tbody></table>
      <p class="small">${t("companion.sum.meals_key")}</p>
      <h3>${t("companion.sum.notes")}</h3>
      ${s.notes.length ? `<ul class="cmp-list">${s.notes.map((e) => `<li>${esc(formatDate(e.at, { day: "numeric", month: "short" }))} ${clock(e.at)}: ${esc(describeEntry(e))}. ${esc(e.data.note)}</li>`).join("")}</ul>` : `<p class="small">${t("companion.sum.no_notes")}</p>`}
      <h3>${t("companion.sum.checklist")}</h3>
      <p>${t("companion.sum.ticked", { n: s.ticks.length, total: s.total })}</p>
      ${noteLine}
      <p class="small">${t("companion.sum.made", { brand: esc(BRAND.name), date: esc(fmtDate(Date.now())) })}</p>
    </article>`;
}
/* The same, as plain text (Copy, Share). */
export function summaryText() {
  const s = summaryData(), L = [];
  L.push(t("companion.sum.heading", { name: petName(), from: fmtDate(s.a), to: fmtDate(s.b - DAY) }), t("companion.sum.owner_note"), "");
  for (const [k, v] of details()) L.push(k + ": " + v);
  L.push("", t("companion.sum.dates"));
  if (!s.dates.length) L.push(t("companion.sum.no_dates"));
  for (const e of s.dates) L.push("- " + fmtDate(dateAt(e)) + (e.data.time ? " " + e.data.time : "") + ": " + describeEntry(e) + (e.data.note ? " (" + e.data.note + ")" : ""));
  L.push("", t("companion.weight.title"));
  if (!s.weights.length) L.push(t("companion.weight.none"));
  for (const e of s.weights) L.push("- " + fmtDate(e.at) + ": " + kg(e.data.kg) + " kg" + (e.data.note ? " (" + e.data.note + ")" : ""));
  L.push("", t("companion.sum.week_by_week"));
  for (const w of s.weeks) L.push("- " + t("companion.sum.week_line", { week: formatDate(w.start, { day: "numeric", month: "short" }), toilet: w.toilet, acc: w.acc, naps: w.naps, wakings: w.wakings, all: w.ate.all, some: w.ate.some, none: w.ate.none }));
  if (s.notes.length) { L.push("", t("companion.sum.notes")); for (const e of s.notes) L.push("- " + formatDate(e.at, { day: "numeric", month: "short" }) + " " + clock(e.at) + ": " + describeEntry(e) + ". " + e.data.note); }
  L.push("", t("companion.sum.checklist") + ": " + t("companion.sum.ticked", { n: s.ticks.length, total: s.total }), "", t("companion.sum.owner_note"));
  return L.join("\n");
}
const say = (m) => { SUM.msg = m; const el = $("#cmp-sum-msg"); if (el) el.textContent = m; };
registerView("companion-summary", vSummary, { tab: "me" });
onChange("#cmp-sfrom", (el) => { SUM.from = el.value; SUM.msg = ""; render(); });
onChange("#cmp-sto", (el) => { SUM.to = el.value; SUM.msg = ""; render(); });
registerAction("cmpprint", () => { try { window.print(); } catch (e) { say(t("companion.sum.print_failed")); } });
registerAction("cmpcopy", () => {
  const text = plainText(summaryText());
  try { navigator.clipboard.writeText(text).then(() => say(t("companion.sum.copied")), () => say(t("companion.sum.copy_failed"))); } catch (e) { say(t("companion.sum.copy_failed")); }
});
registerAction("cmpshare", () => {
  try { navigator.share({ title: plainText(t("companion.sum.title", { name: petName() })), text: plainText(summaryText()) }).then(() => say(t("companion.sum.shared")), () => {}); } catch (e) { say(t("companion.sum.copy_failed")); }
});
