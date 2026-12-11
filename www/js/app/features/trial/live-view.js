/* Live trial screens: setup, Today panel, schedule, diary and summaries. */
import { money } from "../../core/format.js";
import { t } from "../../core/i18n.js";
import { RENDER, onChange, registerAction, registerClick } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $, esc } from "../../core/ui.js";
import { hm, left, longDate, pad2 } from "../../core/util.js";
import { shared, who } from "../household.js";
import { nightOpts } from "./events.js";
import { COVER, MOMENTS, QUIET_FROM, QUIET_TO, coverOf, dayDate, liveDay, liveOpen, mdef, turnOf, winEnd } from "./live.js";
import { isLive, logLine } from "./quick.js";
import { liveSchedule, lnPlugin, webNote } from "./reminders.js";

export function sumHtml(s) {
  const sleep = s.night == null ? "" : s.night ? (s.nightBad ? t("trial.live-view.sleep_up_at_to_play", { night: hm(s.night) }) : t("trial.live-view.sleep_up_at_for_the", { night: hm(s.night) })) : "Sleep: unbroken, but the puppy cried and nobody came.";
  const missed = s.missed.length ? `<p class="small">${t("trial.live-view.missed", { v1: s.missed.map((k) => esc(mdef({ k }).label.toLowerCase())).join(", ") })}</p>` : "";
  const by = shared() ? `<p class="small">${Object.keys(s.by).map((i) => t("trial.live-view.of_on_time", { v1: esc(who(+i)), v2: s.by[i][0], v3: s.by[i][1] })).join(" · ")}</p>` : "";
  return `<p><b>${t("trial.live-view.of_moments_on_time", { met: s.met, total: s.total })}</b> ${t("trial.live-view.spent", { sleep, v1: s.acc ? s.acc + (s.acc === 1 ? t("trial.live-view.accident") : t("trial.live-view.accidents")) : t("trial.live-view.no_accidents"), v2: s.chews ? t("trial.live-view.chewed", { chews: s.chews, v1: s.chews === 1 ? "thing" : "things" }) : t("trial.live-view.nothing_chewed"), spent: money(s.spent) })}</p>${missed}${by}`;
}

/* ---------- Live trial views ---------- */
export function scheduleHtml(Q) {
  const rows = MOMENTS.filter((M) => M.at).map((M) => { const a = M.at(Q); return [a[0] % 24 * 60 + a[1], pad2(a[0] % 24) + ":" + pad2(a[1]), M.label, M.win]; }).sort((a, b) => a[0] - b[0]);
  return `<ul class="sched">${rows.map((r) => `<li><span class="tm">${r[1]}</span><span class="lb">${esc(r[2])}</span><span class="small">${t("trial.live-view.min", { v1: r[3] })}</span></li>`).join("")}<li><span class="tm">02:00</span><span class="lb">${t("trial.live-view.night_toilet_trip_some_time")}</span><span class="small">${t("trial.live-view.20_min")}</span></li></ul>`;
}
export function liveSetupHtml() {
  const LS = S.liveSetup, opt = (v, lab, cur) => `<option value="${v}" ${v === cur ? "selected" : ""}>${lab}</option>`;
  return `<div class="card"><h3>${t("trial.live-view.live_trial")}</h3>
    <p class="small">${t("trial.live-view.the_puppys_needs_keep_changing")}</p>
    <h3>${t("trial.live-view.how_long")}</h3><div class="seg" role="group" aria-label="${t("trial.live-view.length_of_the_live_trial")}">${[3, 7].map((n) => `<button class="btn opt ${LS.days === n ? "sel" : ""}" data-days="${n}" aria-pressed="${LS.days === n}">${t("trial.live-view.days", { n })}</button>`).join("")}</div>
    <h3>${t("trial.live-view.quiet_hours")}</h3><div class="pair"><div><label for="q-from">${t("trial.live-view.from")}</label><select id="q-from" class="sel">${QUIET_FROM.map((h) => opt(h, pad2(h) + ":00", LS.from)).join("")}</select></div><div><label for="q-to">${t("trial.live-view.to")}</label><select id="q-to" class="sel">${QUIET_TO.map((h) => opt(h, pad2(h) + ":00", LS.to)).join("")}</select></div></div>
    <p class="small">${t("trial.live-view.nothing_is_scheduled_in_your")}</p>
    <h3>${t("trial.live-view.each_day")}</h3>${scheduleHtml({ from: LS.from, to: LS.to })}
    <p class="note">${t("trial.live-view.draft_routine_for_a_young")}</p></div>`;
}
export function coverHtml(cover) {
  if (!shared()) return "";
  return `<div class="card"><h3>${t("trial.live-view.who_covers_what")}</h3><p class="small">${t("trial.live-view.pick_who_answers_each_part")}</p>
    ${COVER.map(([g, name, what]) => `<div class="stack" style="gap:4px"><label for="cv-${g}">${name}</label><select id="cv-${g}" class="sel" data-cover="${g}">${S.house.people.map((n, i) => `<option value="${i}" ${cover[g] === i ? "selected" : ""}>${esc(who(i))}</option>`).join("")}</select><p class="small">${what}.</p></div>`).join("")}</div>`;
}
export function nowHtml(x) {
  const d = mdef(x), i = coverOf(x), end = winEnd(x), now = Date.now();
  const btns = x.kind === "night" ? `<div class="stack">${nightOpts().map((o, k) => `<button class="btn opt" data-moment="${x.id}" data-night="${k}">${esc(o.label)}</button>`).join("")}</div>` : `<button class="btn" data-moment="${x.id}">${esc(d.btn)}</button>`;
  return `<div class="now ${x.kind === "night" ? "night" : ""}"><p class="small">${t("trial.live-view.now", { v1: shared() ? ", " + esc(turnOf(i)) : "" })}</p><h3>${esc(d.label)}</h3><p>${esc(d.what)}</p>
    <p class="small">${t("trial.live-view.respond_by", { end: hm(end) })} <span class="cd" data-until="${end}" aria-hidden="true">${left(end - now)}</span><span aria-hidden="true"> ${t("trial.live-view.left")}</span></p>${btns}</div>`;
}
export function todayInner() {
  const tt = S.trial, L = tt.live, now = Date.now(), d = tt.day;
  const mine = L.moments.filter((x) => liveDay(L, x.at) === d), open = liveOpen(), next = L.moments.find((x) => x.st === "due" && x.at > now);
  const last = L.sums[L.sums.length - 1], sum = last && last.d > (L.seenSum || 0) ? last : null;
  const missed = mine.filter((x) => x.st === "missed");
  const chip = (x) => x.st === "done" ? `<span class="chip good">${t("trial.live-view.done", { doneAt: hm(x.doneAt) })}</span>` : x.st === "missed" ? `<span class="chip warn">${t("trial.live-view.missed_2")}</span>` : now >= x.at ? `<span class="chip good">${t("trial.live-view.now_2")}</span>` : "";
  const rows = mine.map((x) => `<li><span class="tm">${hm(x.at)}</span><span class="lb">${esc(mdef(x).label)}${shared() ? `<span class="small"> · ${esc(who(x.who != null ? x.who : coverOf(x)))}</span>` : ""}</span>${chip(x)}</li>`).join("");
  return `<div class="row"><h2 class="grow" id="today-h" tabindex="-1">${t("trial.live-view.today")}</h2><span class="chip">${t("trial.live-view.day_of", { d, days: L.days })}</span></div>
    <p class="small">${t("trial.live-view.the_live_trial_ends_on", { v1: esc(longDate(now)), v2: esc(longDate(L.end)), end: hm(L.end) })}</p>
    ${sum ? `<div class="ok"><h3>${t("trial.live-view.how_day_went", { d: sum.d })}</h3>${sumHtml(sum)}<button class="btn ghost" data-act="sumok">${t("trial.live-view.got_it")}</button></div>` : ""}
    ${open ? nowHtml(open) : ""}
    ${next ? `<div><p class="small">${t("trial.live-view.next")}</p><p><b>${t("trial.live-view.at", { label: esc(mdef(next).label), at: hm(next.at) })}</b>${shared() ? " · " + esc(who(coverOf(next))) : ""}</p><p class="small">${liveDay(L, next.at) !== d ? t("trial.live-view.day", { v1: liveDay(L, next.at) }) : ""}<span aria-hidden="true">${t("trial.live-view.opens_in")} <span class="cd" data-until="${next.at}">${left(next.at - now)}</span>.</span></p></div>` : `<p class="small">${t("trial.live-view.nothing_more_before_the_trial")}</p>`}
    ${missed.length ? `<div class="alert"><p><b>${t("trial.live-view.missed_today", { length: missed.length })}</b> ${missed.length > 3 ? t("trial.live-view.the_latest") : ""}${missed.slice(-3).map((x) => esc(mdef(x).label.toLowerCase()) + " (" + hm(x.at) + ")").join(", ")}.</p></div>` : ""}
    ${rows ? `<h3>${t("trial.live-view.day_2", { d })}</h3><ul class="mlist">${rows}</ul>` : ""}`;
}
export function remindHtml() {
  const L = S.trial.live, R = L.rem, ln = lnPlugin();
  let body = "";
  if (ln) {
    body = R.native === "on" ? `<p class="small">${t("trial.live-view.on_your_phone_will_remind", { v1: R.inexact ? t("trial.live-view.your_phone_may_deliver_them") : "" })}</p>${R.inexact && typeof ln.changeExactNotificationSetting === "function" ? `<button class="btn ghost" data-act="remexact">${t("trial.live-view.allow_reminders_on_time")}</button>` : ""}<button class="btn ghost" data-act="remindoff">${t("trial.live-view.turn_off_reminders")}</button>`
      : R.native === "denied" ? `<p class="small">${t("trial.live-view.reminders_are_off_because_your")}</p><button class="btn ghost" data-act="remindon">${t("trial.live-view.try_again")}</button>`
      : `<p class="small">${t("trial.live-view.a_real_puppy_does_not")}</p><button class="btn" data-act="remindon">${t("trial.live-view.turn_on_reminders")}</button>`;
  } else {
    if (webNote()) body += R.web === "on" ? `<p class="small">${t("trial.live-view.browser_notifications_are_on_while")}</p>`
      : R.web === "denied" ? `<p class="small">${t("trial.live-view.your_browser_blocked_notifications_for")}</p>`
      : `<p class="small">${t("trial.live-view.your_browser_can_show_a")}</p><button class="btn ghost" data-act="remindweb">${t("trial.live-view.notify_me_while_this_page")}</button>`;
    body += `<p class="small">${t("trial.live-view.to_be_reminded_when_this")}</p><button class="btn ghost" data-act="ics">${t("trial.live-view.add_the_schedule_to_my")}</button><p class="small" id="ics-status" role="status"></p>`;
  }
  return `<div class="card"><h3>${t("trial.live-view.reminders")}</h3>${body}</div>`;
}
export function daysHtml() {
  const L = S.trial.live; if (!L.sums.length) return "";
  return `<div class="card"><h3>${t("trial.live-view.day_by_day")}</h3>${L.sums.map((s) => `<div class="stack" style="gap:4px"><h3>${t("trial.live-view.day_3", { d: s.d, v1: esc(longDate(dayDate(L, s.d))) })}</h3>${sumHtml(s)}</div>`).join("")}</div>`;
}
export function diaryInner(allClosed) {
  const L = S.trial.live, days = {};
  L.diary.slice().sort((a, b) => b.at - a.at).forEach((e) => { const d = liveDay(L, e.at); (days[d] = days[d] || []).push(e); });
  const keys = Object.keys(days).map(Number).sort((a, b) => b - a);
  if (!keys.length) return `<p class="small">${t("trial.live-view.nothing_yet")}</p>`;
  return keys.map((d, k) => `<details ${k === 0 && !allClosed ? "open" : ""}><summary>${t("trial.live-view.day_3", { d, v1: esc(longDate(dayDate(L, d))) })}</summary><ul class="diary">${days[d].map((e) => `<li><time>${hm(e.at)}</time><span>${esc(e.text)}</span></li>`).join("")}</ul></details>`).join("");
}
export const diaryHtml = (allClosed) => `<div class="card"><h3>${t("trial.live-view.diary")}</h3><p class="small">${t("trial.live-view.everything_that_happened_with_the")}</p><div id="live-diary">${diaryInner(allClosed)}</div></div>`;
export function liveHomeHtml() {
  const tt = S.trial; if (!isLive(tt) || tt.status !== "running") return "";
  const L = tt.live, open = liveOpen(), next = L.moments.find((x) => x.st === "due" && x.at > Date.now());
  return `<div class="card"><div class="row"><h3 class="grow">${t("trial.live-view.live_trial")}</h3><span class="chip">${t("trial.live-view.day_of_2", { day: tt.day, days: L.days })}</span></div><p>${open ? `<b>${t("trial.live-view.now_3", { label: esc(mdef(open).label) })}</b>${t("trial.live-view.until", { v1: hm(winEnd(open)) })}` : next ? `Next: ${esc(mdef(next).label)} at ${hm(next.at)}.` : t("trial.live-view.nothing_more_before_the_trial")}</p><button class="btn" data-go="trial">${t("trial.live-view.open_the_trial")}</button></div>`;
}
registerClick((d) => d.mode, (d, b, e) => {
  if (S.liveSetup.mode !== d.mode && ["quick", "live"].includes(d.mode)) { S.liveSetup.mode = d.mode; save(); render(); } const n = $(`[data-mode="${d.mode}"]`); if (n) n.focus(); return;
}, 90);
registerClick((d) => d.days, (d, b, e) => {
  const n = +d.days; if ([3, 7].includes(n)) { S.liveSetup.days = n; save(); render(); const f = $(`[data-days="${n}"]`); if (f) f.focus(); } return;
}, 100);
registerAction("sumok", (d, b, e) => {
  const t = S.trial;
  if (isLive(t)) { const last = t.live.sums[t.live.sums.length - 1]; t.live.seenSum = last ? last.d : 0; } return RENDER;
});
onChange("#q-from, #q-to", (tg) => { const v = +tg.value; if ((tg.id === "q-from" ? QUIET_FROM : QUIET_TO).includes(v)) S.liveSetup[tg.id === "q-from" ? "from" : "to"] = v; save(); render(); const f = $("#" + tg.id); if (f) f.focus(); });
onChange("[data-cover]", (tg) => {
  const g = tg.dataset.cover, i = +tg.value, tt = S.trial; if (!COVER.some((c) => c[0] === g) || S.house.people[i] == null) return;
  S.liveSetup.cover[g] = i;
  if (isLive(tt) && tt.status === "running") { tt.live.cover[g] = i; logLine(t("trial.live-view.moments", { i: who(i), v1: who(i) === "You" ? t("trial.live-view.now_cover") : t("trial.live-view.now_covers"), v2: COVER.find((c) => c[0] === g)[1].toLowerCase() })); liveSchedule(); }
  save(); render(); const f = $("#" + tg.id); if (f) f.focus();
});
