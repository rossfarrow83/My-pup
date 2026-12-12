/* Between and after the key days (spec 8.5, 8.9, 9.5): the end-of-day debrief, the routine planner, the
   "What happened" card after a time skip, and the trial result. Every causal line comes from the event log,
   never from guesswork, and every line that states a care fact links to its lesson. */
import { t } from "../../core/i18n.js";
import { money } from "../../core/format.js";
import { S } from "../../core/state.js";
import { esc } from "../../core/ui.js";
import { hhmm, snapshotLearning } from "../sim/index.js";
import { lessonLink } from "./play.js";
import { isLastKeyDay, sim, simS, todaysDecisions, whatIf } from "./store.js";

const clock = (m, tt) => hhmm(((m.s.startMinute + tt) % 1440 + 1440) % 1440);

/* ---------- The day's events, from the log ---------- */
function dayLog(m, from, to) { return m.s.log.filter((e) => e.t >= from && e.t <= to); }
function timelineItems(m, from, to) {
  const out = [];
  let noWee = null; /* trips out without a wee are counted on one line, not listed one by one */
  for (const e of dayLog(m, from, to)) {
    const k = e.type;
    if (k === "slept" && e.minutes >= 20) out.push({ kind: "sleep", t: e.from, len: e.minutes, text: t("sim.ui.tl.sleep", { h: Math.floor(e.minutes / 60), m: e.minutes % 60 }) });
    else if (k === "meal") out.push({ kind: "meal", t: e.t, text: t("sim.ui.tl.meal") });
    else if (k === "weeOutside" || k === "pooOutside") out.push({ kind: "out", t: e.t, text: e.poo && e.wee ? t("sim.ui.tl.both_out") : e.poo ? t("sim.ui.tl.poo_out") : t("sim.ui.tl.wee_out") });
    else if (k === "accident" || k === "accidentHidden") out.push({ kind: "accident", t: e.t, text: k === "accidentHidden" ? t("sim.ui.tl.accident_hidden") : t("sim.ui.tl.accident", { spot: spotLabel(m, e.spot) }), e, why: true });
    else if (k === "aloneEnded") out.push({ kind: "alone", t: e.t - e.minutes, len: e.minutes, text: e.cut ? t("sim.ui.tl.alone_upset", { m: e.minutes }) : t("sim.ui.tl.alone", { m: e.minutes }) });
    else if (k === "visitor") out.push({ kind: "visitor", t: e.t, text: t("sim.ui.tl.visitor") });
    else if (k === "decided" && !e.expired) { const def = m.D.cards[e.card]; out.push({ kind: "decision", t: e.t, text: t("sim.ui.tl.decided", { title: def ? def.card.title : e.card }) }); }
    else if (k === "emergent" && e.id === "tripNoWee") { if (noWee) noWee.n++; else out.push(noWee = { kind: "event", t: e.t, n: 1, e, why: true }); }
    else if (k === "emergent" && m.D.emergent[e.id] && m.D.emergent[e.id].debrief && !/^(accident|weeOutside|pooOutside)/.test(e.id)) out.push({ kind: "event", t: e.t, text: fill(m.D.emergent[e.id].text, e), e, why: true });
    else if (k === "punished") out.push({ kind: "upset", t: e.t, text: t("sim.ui.tl.punished"), e, why: true });
  }
  if (noWee) noWee.text = t("sim.ui.tl.no_wee", { n: noWee.n });
  return out.sort((a, b) => a.t - b.t);
}
const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (x, k) => (vars && vars[k] != null ? vars[k] : ""));
function spotLabel(m, id) { const sp = m.D.spots[id]; return sp ? sp.label : id || ""; }

/* "Why did that happen?": the chain of logged events before an accident or upset (spec 8.9). */
export function whyChain(m, item) {
  const e = item.e, lines = [], before = m.s.log.filter((x) => x.t >= e.t - 120 && x.t < e.t);
  for (const x of before) {
    if (x.type === "meal") lines.push(clock(m, x.t) + " " + t("sim.ui.why.meal"));
    else if (x.type === "activity" && x.kind === "play") lines.push(clock(m, x.t) + " " + t("sim.ui.why.play"));
    else if (x.type === "slept") lines.push(clock(m, x.t) + " " + t("sim.ui.why.woke"));
    else if (x.type === "weeOutside") lines.push(clock(m, x.t) + " " + t("sim.ui.why.wee_out"));
    else if (x.type === "punished") lines.push(clock(m, x.t) + " " + t("sim.ui.why.punished"));
  }
  let lesson = null, debrief = "";
  if (e.type === "accident" || e.type === "accidentHidden") {
    if (e.signalled) lines.push(t("sim.ui.why.signalled"));
    lines.push(e.minutesSinceTrip == null ? t("sim.ui.why.no_trip") : t("sim.ui.why.since_trip", { m: e.minutesSinceTrip }));
    lines.push(clock(m, e.t) + " " + (e.type === "accidentHidden" ? t("sim.ui.tl.accident_hidden") : t("sim.ui.tl.accident", { spot: spotLabel(m, e.spot) })));
    const def = m.D.emergent[e.type];
    debrief = t("sim.ui.why.cause." + (["afterMeal", "afterPlay", "afterWake", "night", "alone", "diarrhoea", "gap"].includes(e.cause) ? e.cause : "gap"));
    lesson = def ? def.lesson : "L5-toilet";
  } else if (e.type === "punished") { debrief = t("sim.ui.why.punish_effect"); lesson = "L8-rewards"; }
  else { const def = m.D.emergent[e.id]; if (def) { debrief = fill(def.debrief, e); lesson = def.lesson; } lines.push(clock(m, e.t) + " " + item.text); }
  return { lines, debrief, lesson };
}

/* ---------- Three things that went well, one to try (spec 8.9) ---------- */
function wellAndTry(m, from, to) {
  const log = dayLog(m, from, to), d = m.s.days.length && m.s.days[m.s.days.length - 1].endT >= from + 1 ? m.s.days[m.s.days.length - 1] : m.s.day;
  const count = (type) => log.filter((e) => e.type === type).length;
  const acc = count("accident") + count("accidentHidden"), out = count("weeOutside"), pun = count("punished");
  const late = log.filter((e) => e.type === "reward" && e.delaySec >= m.D.T.lateRewardSec).length;
  const sig = log.filter((e) => (e.type === "accident") && e.signalled).length;
  const dec = m.s.decisions.filter((x) => x.t >= from && x.t <= to && !x.auto);
  const goodDec = dec.filter((x) => x.grade === "best" || x.grade === "good").length;
  const alone = log.filter((e) => e.type === "aloneEnded"), grew = alone.filter((e) => e.grew).length, cut = alone.filter((e) => e.cut).length;
  const welfare = d.awakeMinutes ? d.welfareOkAwake / d.awakeMinutes : 1;
  const well = [];
  if (out > 0 && acc === 0) well.push(["no_accidents", "L5-toilet"]);
  else if (out > acc) well.push(["mostly_outside", "L5-toilet"]);
  if (d.meals >= 3) well.push(["meals", "L6-feeding"]);
  if (d.nightWakings > 0 && d.nightCalm >= d.nightWakings) well.push(["nights", "L4-sleep"]);
  if (dec.length && goodDec === dec.length) well.push(["decisions", null]);
  if (grew > 0 && cut === 0) well.push(["alone", "L11-alone"]);
  if (pun === 0 && acc > 0) well.push(["no_punish", "L8-rewards"]);
  if (welfare >= 0.8) well.push(["comfortable", null]);
  if (d.naps >= 3) well.push(["naps", "L4-sleep"]);
  let tryOne = null;
  if (pun > 0) tryOne = ["no_punish", "L8-rewards"];
  else if (sig > 0) tryOne = ["signals", "L5-toilet"];
  else if (acc > 1) tryOne = ["more_trips", "L5-toilet"];
  else if (late > 0) tryOne = ["timing", "L8-rewards"];
  else if (cut > 0) tryOne = ["alone", "L11-alone"];
  else if (d.mouthOvertired > 2) tryOne = ["naps", "L9-mouthing"];
  else if (dec.length > goodDec) tryOne = ["decisions", null];
  else tryOne = ["same", null];
  return { well: well.slice(0, 3), tryOne, quiet: log.filter((e) => /accident|emergent|visitor|decided/.test(e.type)).length === 0 };
}

/* ---------- Habit bars ---------- */
const HABITS = ["garden", "goToDoor|bladder", "settle|mat", "sit|cue", "mouth", "jumpUp"];
const HABIT_KEY = { garden: "garden", "goToDoor|bladder": "door", "settle|mat": "mat", "sit|cue": "sit", mouth: "mouth", jumpUp: "jump" };
function habitsHtml(from, to) {
  if (!from) return "";
  const rows = HABITS.map((k) => [k, from.habits[k] || 0, to.habits[k] || 0]).filter((r) => Math.abs(r[2] - r[1]) >= 0.01);
  const pct = (x) => Math.round(Math.max(0, Math.min(1, x)) * 100);
  const bar = (label, a, b, text) => `<div class="sim-habit"><span>${esc(label)}</span><div class="bar two" aria-hidden="true"><i style="width:${a}%"></i><b style="width:${b}%"></b></div><em>${esc(text)}</em></div>`;
  const list = rows.map(([k, a, b]) => bar(t("sim.ui.habit." + HABIT_KEY[k]), pct(a), pct(b), t("sim.ui.from_to", { a: pct(a), b: pct(b) })));
  if (Math.abs(to.aloneT - from.aloneT) >= 0.5) list.push(bar(t("sim.ui.habit.alone"), Math.min(100, from.aloneT), Math.min(100, to.aloneT), t("sim.ui.from_to_min", { a: Math.round(from.aloneT), b: Math.round(to.aloneT) })));
  if (Math.abs(to.socialConfidence - from.socialConfidence) >= 0.01) list.push(bar(t("sim.ui.habit.social"), pct(from.socialConfidence), pct(to.socialConfidence), t("sim.ui.from_to", { a: pct(from.socialConfidence), b: pct(to.socialConfidence) })));
  return list.length ? `<div class="card"><h3>${t("sim.ui.habits_title")}</h3><p class="small">${t("sim.ui.habits_note")}</p>${list.join("")}</div>` : "";
}

/* ---------- The debrief ---------- */
export const DB = { open: null, whatIf: null };
export function debriefHtml(live) {
  const st = simS(), m = sim(); if (!m) return "";
  const from = live ? Math.max(0, m.s.t - 1440) : st.dayStartT, to = m.s.t;
  const items = timelineItems(m, from, to);
  const wt = wellAndTry(m, from, to);
  const strip = items.map((it, i) => {
    const left = Math.max(0, Math.min(100, ((it.t - from) / 1440) * 100)), w = it.len ? Math.max(1, (it.len / 1440) * 100) : 0;
    return `<button class="tl ${it.kind}" style="left:${left.toFixed(1)}%;${w ? `width:${w.toFixed(1)}%` : ""}" data-sim-tl="${i}" tabindex="-1" aria-hidden="true" title="${esc(clock(m, it.t) + " " + it.text)}"></button>`;
  }).join("");
  const open = DB.open != null && items[DB.open] ? items[DB.open] : null;
  let detail = "";
  if (open) {
    const w = open.why ? whyChain(m, open) : null;
    detail = `<div class="sim-why" id="sim-why" tabindex="-1"><p><b>${esc(clock(m, open.t))}</b> ${esc(open.text)}</p>${w ? `<h4>${t("sim.ui.why_title")}</h4><ol>${w.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ol><p>${esc(w.debrief)}${w.lesson ? lessonLink(w.lesson) : ""}</p>` : ""}</div>`;
  }
  /* The list keeps what stood out; the routine (meals, trips that worked, sleep) is counted on one line and stays on the strip. */
  const ROUTINE = { out: 1, meal: 1, sleep: 1 };
  const count = (k) => items.filter((it) => it.kind === k).length, sleptMin = items.filter((it) => it.kind === "sleep").reduce((a, it) => a + it.len, 0);
  const summary = t("sim.ui.tl.summary", { meals: count("meal"), out: count("out"), h: Math.floor(sleptMin / 60), m: sleptMin % 60 });
  const list = items.filter((it) => !ROUTINE[it.kind]).map((it) => `<li><button class="linkish" data-sim-tl="${items.indexOf(it)}" aria-expanded="${open === it}"><span>${esc(clock(m, it.t))} ${esc(it.text)}</span>${it.why ? ` <span class="chip">${t("sim.ui.why_chip")}</span>` : ""}</button></li>`).join("");
  const line = ([id, lesson], kind) => `<li><span class="grow">${esc(kind === "try" ? t("sim.ui.try." + id) : t("sim.ui.well." + id))}</span>${lesson ? lessonLink(lesson, kind !== "try") : ""}</li>`;
  const now = snapshotLearning(m);
  const ledger = m.s.ledger.filter((l) => l.t >= from && l.t <= to), spent = ledger.reduce((a, l) => a + l.amount, 0);
  const st0 = st.dayCost || { playerMinutes: 0, sleepLost: 0 };
  const yourTime = Math.max(0, Math.round(m.s.playerMinutes - (st0.playerMinutes || 0))), sleepLost = Math.max(0, Math.round((m.s.playerSleepLostMinutes || 0) - (st0.sleepLost || 0)));
  const decisions = live ? [] : todaysDecisions();
  const wi = DB.whatIf;
  const whatIfCard = decisions.length ? `<div class="card"><h3>${t("sim.ui.whatif_title")}</h3><p class="small">${t("sim.ui.whatif_note")}</p>${decisions.map((d) => `<div class="sim-wi"><p><b>${esc(d.title)}</b></p><div class="stack">${d.options.filter((o) => o.id !== d.option).map((o) => `<button class="btn opt" data-sim-whatif="${d.t}|${esc(d.card)}|${esc(o.id)}">${t("sim.ui.whatif_try", { option: o.label })}</button>`).join("")}</div></div>`).join("")}
    ${wi ? `<div class="sim-wires" id="sim-wires" tabindex="-1"><table><tr><th></th><th>${t("sim.ui.whatif_actual")}</th><th>${t("sim.ui.whatif_alt")}</th></tr>${["accidents", "weesOutside", "welfare", "calm", "money"].map((k) => `<tr><td>${t("sim.ui.wi." + k)}</td><td class="n">${k === "money" ? money(wi.actual[k]) : wi.actual[k]}${k === "welfare" || k === "calm" ? "%" : ""}</td><td class="n">${k === "money" ? money(wi.alt[k]) : wi.alt[k]}${k === "welfare" || k === "calm" ? "%" : ""}</td></tr>`).join("")}</table><p>${esc(wi.why || "")}${wi.lesson ? lessonLink(wi.lesson) : ""}</p><p class="small">${t("sim.ui.whatif_same_seed")}</p></div>` : ""}</div>` : "";
  return `<h1 class="h2" tabindex="-1">${live ? t("sim.ui.debrief_live_title") : t("sim.ui.debrief_title", { n: m.s.keyDay || st.skip && st.skip.keyDay || 1 })}</h1>
    <div class="card"><h3>${t("sim.ui.timeline_title")}</h3><div class="sim-tl"><div class="tl-axis" aria-hidden="true"><span>07:00</span><span>13:00</span><span>19:00</span><span>01:00</span></div>${strip}</div><p class="small">${esc(summary)}</p>${detail}<ul class="sim-tl-list">${list || `<li>${t("sim.ui.quiet_day")}</li>`}</ul></div>
    <div class="card"><h3>${t("sim.ui.went_well")}</h3><ul class="sim-well">${wt.well.length ? wt.well.map((x) => line(x, "well")).join("") : `<li>${t("sim.ui.quiet_day")}</li>`}</ul><h3>${t("sim.ui.try_tomorrow")}</h3><ul class="sim-well">${line(wt.tryOne, "try")}</ul></div>
    ${habitsHtml(st.dayLearn, now)}
    <div class="card"><h3>${t("sim.ui.cost_title")}</h3><table><tr><td>${t("sim.ui.cost_spent")}</td><td class="n">${money(spent)}</td></tr><tr><td>${t("sim.ui.cost_time_row")}</td><td class="n">${t("sim.ui.log_hm", { h: Math.floor(yourTime / 60), m: yourTime % 60 })}</td></tr><tr><td>${t("sim.ui.cost_sleep")}</td><td class="n">${t("sim.ui.log_hm", { h: Math.floor(sleepLost / 60), m: sleepLost % 60 })}</td></tr></table></div>
    ${whatIfCard}
    ${live ? `<button class="btn" data-sim="liveDebriefDone">${t("sim.ui.carry_on")}</button>` : isLastKeyDay() ? `<button class="btn" data-sim="toResult">${t("sim.ui.see_result")}</button>` : `<button class="btn" data-sim="toPlanner">${t("sim.ui.plan_next")}</button>`}`;
}
export function runWhatIf(spec) {
  const [tt, card, opt] = spec.split("|");
  DB.whatIf = whatIf(+tt, card, opt);
  return DB.whatIf;
}

/* ---------- The routine planner (spec 8.5) ---------- */
const PLAN_KEYS = ["toilet", "alone", "newThings", "night", "training", "foodChange"];
export function plannerHtml() {
  const st = simS(), m = sim(), opts = m.D.schedule.planOptions, next = m.D.keyDays.find((k) => k.index === (m.s.keyDay || 1) + 1);
  const weeks = next ? Math.round((next.ageDays - m.s.keyDayAges[m.s.keyDayAges.length - 1]) / 7) : 2;
  return `<h1 class="h2" tabindex="-1">${t("sim.ui.planner_title", { weeks })}</h1><p class="lede">${t("sim.ui.planner_lede")}</p>
    ${PLAN_KEYS.map((k) => `<div class="card"><h3 id="plan-${k}">${t("sim.ui.plan." + k)}</h3><div class="stack" role="radiogroup" aria-labelledby="plan-${k}">${opts[k].map((o) => `<button class="btn opt ${st.plan[k] === o.id ? "sel" : ""}" role="radio" aria-checked="${st.plan[k] === o.id}" data-sim-plan="${k}:${esc(o.id)}">${esc(o.label)}</button>`).join("")}</div></div>`).join("")}
    <p class="note">${t("sim.ui.planner_note")}</p><button class="btn" data-sim="runSkip">${t("sim.ui.run_weeks", { weeks })}</button>`;
}

/* ---------- "What happened" after a skip ---------- */
export function skipHtml() {
  const st = simS(), sk = st.skip; if (!sk) return "";
  const s = sk.summary, r1 = (x) => Math.round(x), pct = (x) => Math.round(x * 100);
  const changes = s.habitChanges.map((c) => `<li>${esc(t("sim.ui.habit." + (HABIT_KEY[c.id] || "garden")))}: ${t("sim.ui.from_to", { a: pct(c.from), b: pct(c.to) })}</li>`).join("");
  return `<h1 class="h2" tabindex="-1">${t("sim.ui.skip_title", { days: Math.round(s.days) })}</h1><div class="card"><table>
    <tr><td>${t("sim.ui.skip.accidents")}</td><td class="n">${s.accidents}${s.hiddenAccidents ? " " + t("sim.ui.skip.hidden", { n: s.hiddenAccidents }) : ""}</td></tr>
    <tr><td>${t("sim.ui.skip.outside")}</td><td class="n">${s.weesOutside}</td></tr>
    <tr><td>${t("sim.ui.skip.nights")}</td><td class="n">${s.nightWakings}</td></tr>
    <tr><td>${t("sim.ui.skip.alone")}</td><td class="n">${t("sim.ui.from_to_min", { a: r1(s.aloneMinutes.from), b: r1(s.aloneMinutes.to) })}</td></tr>
    <tr><td>${t("sim.ui.skip.social")}</td><td class="n">${t("sim.ui.from_to", { a: pct(s.socialConfidence.from), b: pct(s.socialConfidence.to) })}</td></tr>
    <tr><td>${t("sim.ui.skip.hold")}</td><td class="n">${t("sim.ui.from_to", { a: pct(s.holdSkill.from), b: pct(s.holdSkill.to) })}</td></tr></table>
    ${changes ? `<h3>${t("sim.ui.skip.habits")}</h3><ul>${changes}</ul>` : ""}<p class="small">${t("sim.ui.skip_note")}</p></div>
    <button class="btn" data-sim="startDay">${t("sim.ui.start_key_day", { n: sk.keyDay, weeks: Math.floor(sk.ageDays / 7) })}</button>`;
}

/* ---------- The result (spec 9.5): plain lines, no single number ---------- */
/* A result saved without its lines or totals (an old or partial save) says the summary is not available rather than
   show "undefined" or invent figures. */
const RES_TOTALS = ["meals", "weesOutside", "accidents", "nightCalm", "nightWakings"];
export function resultHtml() {
  const st = simS(), r = st.result; if (!r) return "";
  const lines = (Array.isArray(r.lines) ? r.lines : []).filter((l) => typeof l === "string" && l), tot = r.totals, has = !!tot && RES_TOTALS.every((k) => Number.isFinite(tot[k]));
  return `<h1 class="h2" tabindex="-1">${t("sim.ui.result_title")}</h1><div class="card"><h3>${st.mode === "live" ? t("sim.ui.result_live") : t("sim.ui.result_quick", { mode: t("sim.ui.diff." + (st.difficulty === "gentle" ? "gentle" : "realistic")) })}</h3>${lines.length ? `<ul class="sim-result">${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
    <p class="small">${t("sim.ui.result_note")}</p>` : `<p>${t("trial.view.summary_unavailable")}</p>`}</div>
    ${has ? `<div class="card"><table><tr><td>${t("sim.ui.res.meals")}</td><td class="n">${tot.meals}</td></tr><tr><td>${t("sim.ui.res.outside")}</td><td class="n">${tot.weesOutside}</td></tr><tr><td>${t("sim.ui.res.accidents")}</td><td class="n">${tot.accidents}</td></tr><tr><td>${t("sim.ui.res.nights")}</td><td class="n">${t("sim.ui.of", { a: tot.nightCalm, b: tot.nightWakings })}</td></tr></table></div>` : ""}
    ${goAheadHtml()}
    ${S.trial.decision === "other" ? `<button class="btn" data-go="match">${t("trial.view.back_to_the_shortlist")}</button>` : `<button class="btn" data-go="learn">${t("sim.ui.go_lessons")}</button>`}<button class="btn ghost" data-sim="again">${t("sim.ui.run_again")}</button>`;
}
/* The go-ahead question, as at the end of the hour-by-hour trial: "Do you still want this breed?" The answer is kept
   where that trial keeps it (S.trial.decision: yes, other or no), so whatever reads it treats both trials alike. */
export const SIM_DECISIONS = ["yes", "other", "no"];
function goAheadHtml() {
  const d = S.trial.decision, label = { yes: "trial.view.yes_carry_on", other: "trial.view.try_another_breed", no: "trial.view.not_yet" };
  const note = d === "yes" ? t("trial.view.you_are_going_ahead_with") : d === "other" ? t("trial.view.pick_another_breed_and_run") : d === "no" ? t("trial.view.deciding_not_yet_is_a") : "";
  return `<div class="card" id="sim-goahead"><h3 id="sim-goahead-h">${t("trial.view.do_you_still_want_this")}</h3><div class="stack" role="group" aria-labelledby="sim-goahead-h">${SIM_DECISIONS.map((k) => `<button class="btn opt ${d === k ? "sel" : ""}" data-sim-dec="${k}" aria-pressed="${d === k}">${t(label[k])}</button>`).join("")}</div>${note ? `<div class="ok" role="status"><p>${note}</p></div>` : ""}</div>`;
}
