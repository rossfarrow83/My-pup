/* "Puppy's here" companion: the logs (companion flag; docs/companion.md).

   One-tap logging of toilet trips, sleep and meals, and a weight with a number; a note and an earlier time are
   optional. The Logs screen shows what was logged as plain counts ("4 of 6 toilet trips were within 20 minutes of
   waking up"), never what it might mean: health questions always lead to "Contact your vet". The weight chart has
   the same numbers in a table under it. */
import { formatDate, t } from "../../core/i18n.js";
import { onInput, registerAction, registerView } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { $, esc, toast } from "../../core/ui.js";
import { D, addEntry, clock, entries, inRange, openSleep, removeEntry, updateEntry } from "./store.js";
import { describeEntry, dur, fmtDay, kg, navHtml, nm, petName, sp, vetNoteHtml } from "./words.js";

const MIN = 60000, HOUR = 36e5, DAY = 864e5;
export const LOGUI = { msg: "", worry: false };

/* ---------- Quick logging ---------- */
const TOILET = { dog: [["wee", "outside", true], ["poo", "outside", true], ["wee", "inside", false], ["poo", "inside", false]],
  cat: [["wee", "tray", true], ["poo", "tray", true], ["wee", "elsewhere", false], ["poo", "elsewhere", false]] };
export function quickHtml() {
  const open = openSleep();
  return `<div class="card cmp-quick" id="cmp-quick"><h2 class="h3">${t("companion.quick.title")}</h2>
    <p class="small">${t("companion.quick.how")}</p>
    <div class="row cmp-extra"><div class="grow"><label for="cmp-time">${t("companion.quick.time")}</label><input type="time" id="cmp-time" class="cmp-input"></div>
      <div class="grow"><label for="cmp-note">${t("companion.quick.note")}</label><input type="text" id="cmp-note" maxlength="300" autocomplete="off"></div></div>
    <h3>${t("companion.quick.toilet")}</h3>
    <div class="cmp-grid">${TOILET[sp()].map(([w, p, ok]) => `<button class="btn ${ok ? "" : "ghost"}" data-act="cmplog" data-kind="toilet" data-what="${w}" data-place="${p}" data-ok="${ok ? 1 : 0}">${t("companion.e.toilet." + w + "_" + p)}</button>`).join("")}</div>
    <h3>${t("companion.quick.sleep")}</h3>
    <div class="cmp-grid">${open ? `<button class="btn" data-act="cmpwake">${t("companion.quick.woke", { since: clock(open.at) })}</button>` : `<button class="btn" data-act="cmpsleep">${t("companion.quick.asleep")}</button>`}
      <button class="btn ghost" data-act="cmplog" data-kind="sleep" data-type="waking">${t("companion.e.sleep_waking")}</button></div>
    <h3>${t("companion.quick.meal")}</h3>
    <div class="cmp-grid">${["all", "some", "none"].map((a) => `<button class="btn ${a === "all" ? "" : "ghost"}" data-act="cmplog" data-kind="meal" data-ate="${a}">${t("companion.e.meal." + a)}</button>`).join("")}</div>
    <h3>${t("companion.quick.weight")}</h3>
    <div class="row"><div class="grow"><label for="cmp-kg">${t("companion.quick.kg")}</label><input type="number" id="cmp-kg" class="cmp-input" inputmode="decimal" min="0.05" max="150" step="0.01"></div>
      <button class="btn ghost cmp-end" data-act="cmpweight">${t("companion.quick.save_weight")}</button></div>
    <p class="small" id="cmp-log-msg" role="status">${esc(LOGUI.msg)}</p></div>`;
}
/* The time from the optional "Earlier today at" box, or now. null (with a message) for a time still to come. */
function when() {
  const v = ($("#cmp-time") || {}).value || "", now = Date.now();
  if (!/^\d{2}:\d{2}$/.test(v)) return now;
  const d = new Date(); const [h, m] = v.split(":").map(Number); d.setHours(h, m, 0, 0);
  if (d.getTime() > now + MIN) { say(t("companion.quick.future")); return null; }
  return d.getTime();
}
const note = () => (($("#cmp-note") || {}).value || "").trim().slice(0, 300);
function say(m) { LOGUI.msg = m; const el = $("#cmp-log-msg"); if (el) el.textContent = m; }
function logged(e) { if (!e) return; LOGUI.msg = t("companion.quick.logged", { what: describeEntry(e), time: clock(e.at) }); toast(LOGUI.msg); render(); }
registerAction("cmplog", (d) => {
  const at = when(); if (at == null) return;
  const n = note(), data = d.kind === "toilet" ? { what: d.what, place: d.place, ok: d.ok === "1" } : d.kind === "sleep" ? { type: d.type } : { ate: d.ate };
  if (n) data.note = n;
  logged(addEntry(d.kind, data, at));
});
registerAction("cmpsleep", () => {
  const at = when(); if (at == null) return;
  const h = new Date(at).getHours(), data = { type: h >= 21 || h < 6 ? "night" : "nap", end: null }, n = note();
  if (n) data.note = n;
  logged(addEntry("sleep", data, at));
});
registerAction("cmpwake", () => {
  const open = openSleep(); if (!open) return render();
  const at = when(); if (at == null) return;
  if (at <= open.at) { say(t("companion.quick.before_sleep")); return; }
  const n = note(), e = updateEntry(open.id, Object.assign({ end: at }, n ? { note: n } : {}));
  if (e) { LOGUI.msg = t("companion.quick.woke_logged", { dur: dur(at - open.at) }); toast(LOGUI.msg); render(); }
});
registerAction("cmpweight", () => {
  const raw = (($("#cmp-kg") || {}).value || "").replace(",", "."), v = Number(raw);
  if (!(raw && isFinite(v) && v > 0 && v <= 150)) { say(t("companion.quick.kg_wrong")); const i = $("#cmp-kg"); if (i) i.focus(); return; }
  const at = when(); if (at == null) return;
  const n = note(); logged(addEntry("weight", Object.assign({ kg: v }, n ? { note: n } : {}), at));
});
registerAction("cmpdel", (d) => { removeEntry(d.id); LOGUI.msg = t("companion.removed"); toast(LOGUI.msg); render(); });

/* ---------- Lists ---------- */
export function entryRow(e, { remove = true } = {}) {
  const by = e.mine === false ? ` <span class="chip">${t("companion.by_household")}</span>` : "";
  return `<li class="cmp-entry"><span class="grow"><b>${clock(e.at)}</b> ${esc(describeEntry(e))}${by}${e.data.note ? `<br><span class="small">${esc(e.data.note)}</span>` : ""}</span>${remove ? `<button class="btn ghost cmp-small" data-act="cmpdel" data-id="${e.id}" aria-label="${esc(t("companion.remove_entry", { what: describeEntry(e), time: clock(e.at) }))}">${t("companion.remove")}</button>` : ""}</li>`;
}
/* Entries of the logs (not ticks or dates), newest first, grouped by day. */
export function recentHtml(n = 6, since = 0) {
  const list = entries().filter((e) => ["toilet", "sleep", "meal", "weight"].includes(e.kind) && e.at >= since).reverse().slice(0, n);
  if (!list.length) return `<p class="small">${t("companion.nothing_yet")}</p>`;
  let day = "", out = "";
  for (const e of list) {
    const d = fmtDay(e.at);
    if (d !== day) { if (day) out += "</ul>"; out += `<h3 class="cmp-day">${esc(d)}</h3><ul class="cmp-list">`; day = d; }
    out += entryRow(e);
  }
  return out + "</ul>";
}

/* ---------- Patterns: plain counts, never what they mean ---------- */
const part = (ms) => { const h = new Date(ms).getHours(); return h >= 6 && h < 12 ? "morning" : h >= 12 && h < 18 ? "afternoon" : h >= 18 && h < 22 ? "evening" : "night"; };
export function patterns(from, to) {
  const T = inRange(entries("toilet"), from, to), Sl = entries("sleep"), M = entries("meal");
  const woke = Sl.filter((s) => s.data.type !== "waking" && s.data.end != null).map((s) => s.data.end).concat(Sl.filter((s) => s.data.type === "waking").map((s) => s.at));
  const afterWake = T.filter((x) => woke.some((w) => x.at >= w && x.at - w <= 20 * MIN)).length;
  const afterMeal = T.filter((x) => M.some((m) => x.at >= m.at && x.at - m.at <= 30 * MIN)).length;
  const acc = T.filter((x) => !x.data.ok), parts = { morning: 0, afternoon: 0, evening: 0, night: 0 };
  acc.forEach((x) => { parts[part(x.at)]++; });
  const sleeps = inRange(Sl, from, to), naps = sleeps.filter((s) => s.data.type === "nap"), nights = sleeps.filter((s) => s.data.type === "night"), wakings = sleeps.filter((s) => s.data.type === "waking");
  const closed = sleeps.filter((s) => s.data.type !== "waking" && s.data.end != null), longest = closed.reduce((m, s) => Math.max(m, s.data.end - s.at), 0);
  const meals = inRange(M, from, to), ate = { all: 0, some: 0, none: 0 }; meals.forEach((m) => { ate[m.data.ate]++; });
  return { toilet: T.length, ok: T.length - acc.length, acc: acc.length, afterWake, afterMeal, parts, naps: naps.length, nights: nights.length, wakings: wakings.length, longest, sleepTime: closed.reduce((s, x) => s + (x.data.end - x.at), 0), meals: meals.length, ate };
}
export function patternsHtml(p) {
  const out = [];
  if (p.toilet) {
    out.push(t("companion.pat.toilet", { total: p.toilet, ok: p.ok, acc: p.acc }));
    out.push(t("companion.pat.after_waking", { n: p.afterWake, total: p.toilet }));
    out.push(t("companion.pat.after_meal", { n: p.afterMeal, total: p.toilet }));
    if (p.afterWake * 2 > p.toilet && p.toilet >= 4) out.push(t("companion.pat.mostly_after_waking"));
    else if (p.afterMeal * 2 > p.toilet && p.toilet >= 4) out.push(t("companion.pat.mostly_after_meal"));
    if (p.acc) out.push(t("companion.pat.accidents_by_time", p.parts));
  }
  if (p.naps || p.nights || p.wakings) {
    out.push(t("companion.pat.sleep", { naps: p.naps, nights: p.nights, wakings: p.wakings }));
    if (p.longest) out.push(t("companion.pat.longest", { dur: dur(p.longest) }));
  }
  if (p.meals) out.push(t("companion.pat.meals", { total: p.meals, all: p.ate.all, some: p.ate.some, none: p.ate.none }));
  if (!out.length) return `<p class="small">${t("companion.pat.none")}</p>`;
  return `<ul class="cmp-facts">${out.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>`;
}

/* ---------- Weight: a chart, and the same numbers in a table ---------- */
export function weightChartSvg(list) {
  if (!list.length) return "";
  const W = 320, H = 170, L = 40, R = 12, T = 12, B = 30;
  const xs = list.map((e) => e.at), ys = list.map((e) => e.data.kg);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), span = x1 - x0 || DAY;
  let y0 = Math.min(...ys), y1 = Math.max(...ys); const pad = Math.max(0.2, (y1 - y0) * 0.15); y0 = Math.max(0, y0 - pad); y1 = y1 + pad;
  const X = (v) => L + (list.length === 1 ? (W - L - R) / 2 : ((v - x0) / span) * (W - L - R)), Y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const ticks = [y0, (y0 + y1) / 2, y1];
  const first = list[0], last = list[list.length - 1];
  const title = t("companion.weight.chart_label", { name: petName(), n: list.length, from: fmtDay(first.at), to: fmtDay(last.at), first: kg(first.data.kg), last: kg(last.data.kg) });
  return `<svg class="cmp-chart" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="cmp-chart-title"><title id="cmp-chart-title">${esc(title)}</title>
    ${ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="grid"/><text x="${L - 6}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${esc(kg(v))}</text>`).join("")}
    <text x="${L}" y="${H - 8}" text-anchor="start">${esc(fmtDay(first.at))}</text>${list.length > 1 ? `<text x="${W - R}" y="${H - 8}" text-anchor="end">${esc(fmtDay(last.at))}</text>` : ""}
    ${list.length > 1 ? `<polyline class="line" points="${list.map((e) => X(e.at).toFixed(1) + "," + Y(e.data.kg).toFixed(1)).join(" ")}"/>` : ""}
    ${list.map((e) => `<circle class="dot" cx="${X(e.at).toFixed(1)}" cy="${Y(e.data.kg).toFixed(1)}" r="4.5"><title>${esc(fmtDay(e.at) + ": " + t("companion.e.weight", { kg: kg(e.data.kg) }))}</title></circle>`).join("")}</svg>`;
}
export function weightTableHtml(list, { remove = false } = {}) {
  return `<table class="cmp-table" id="cmp-weights"><caption>${t("companion.weight.table_caption", { name: nm() })}</caption>
    <thead><tr><th scope="col">${t("companion.weight.date")}</th><th scope="col" class="n">${t("companion.weight.kg")}</th><th scope="col">${t("companion.weight.note")}</th>${remove ? `<th scope="col"><span class="sr-only">${t("companion.remove")}</span></th>` : ""}</tr></thead>
    <tbody>${list.map((e) => `<tr><td>${esc(formatDate(e.at, { day: "numeric", month: "short", year: "numeric" }))}</td><td class="n">${esc(kg(e.data.kg))}</td><td>${esc(e.data.note || "")}</td>${remove ? `<td class="n"><button class="btn ghost cmp-small" data-act="cmpdel" data-id="${e.id}" aria-label="${esc(t("companion.remove_entry", { what: describeEntry(e), time: fmtDay(e.at) }))}">${t("companion.remove")}</button></td>` : ""}</tr>`).join("")}</tbody></table>`;
}
export function weightHtml(list, opts) {
  if (!list.length) return `<p class="small">${t("companion.weight.none")}</p>`;
  return `<figure class="cmp-fig">${weightChartSvg(list)}<figcaption class="small">${t("companion.weight.see_table")}</figcaption></figure>${weightTableHtml(list, opts)}`;
}

/* ---------- The Logs screen ---------- */
const RANGES = [1, 7, 28];
let range = 7;
function vLogs() {
  if (!D.pet) return `<h1>${t("companion.logs.title_none")}</h1><button class="btn" data-go="companion">${t("companion.open")}</button>`;
  const now = Date.now(), from = now - range * DAY;
  return `${navHtml()}<h1 class="h2">${t("companion.logs.title", { name: nm() })}</h1>
    ${quickHtml()}
    <div class="card"><h2 class="h3">${t("companion.logs.patterns")}</h2>
      <div class="seg cmp-seg" role="group" aria-label="${t("companion.logs.range")}">${RANGES.map((r) => `<button class="btn ghost" data-act="cmprange" data-r="${r}" aria-pressed="${r === range}">${t("companion.logs.range." + r)}</button>`).join("")}</div>
      ${patternsHtml(patterns(from, now))}${vetNoteHtml()}
      <button class="btn ghost" data-act="cmpworry">${t("companion.worry.button", { name: nm() })}</button>${LOGUI.worry ? worryHtml() : ""}</div>
    <div class="card"><h2 class="h3">${t("companion.weight.title")}</h2>${weightHtml(entries("weight"), { remove: true })}</div>
    <div class="card"><h2 class="h3">${t("companion.logs.entries")}</h2>${recentHtml(200, from)}</div>`;
}
/* "I'm worried about ...": never an answer, always the vet. */
export function worryHtml() {
  return `<div class="alert cmp-worry" id="cmp-worry" role="region" aria-label="${t("companion.worry.title")}"><h3>${t("companion.worry.title")}</h3><p>${t("companion.worry.text", { name: nm() })}</p><p>${t("companion.worry.emergency")}</p>
    <button class="btn ghost" data-go="local">${t("companion.worry.find_vet")}</button></div>`;
}
registerAction("cmpworry", () => { LOGUI.worry = !LOGUI.worry; render(); const w = $("#cmp-worry"); if (w) { w.setAttribute("tabindex", "-1"); w.focus(); } });
registerAction("cmprange", (d) => { range = RANGES.includes(+d.r) ? +d.r : 7; render(); });
registerView("companion-logs", vLogs, { tab: "me" });
onInput("#cmp-note", () => { LOGUI.msg = ""; });
