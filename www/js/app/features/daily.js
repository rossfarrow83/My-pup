/* Today's puppy minute: one question a day, streaks that pause instead of breaking, and a calendar reminder. */
import { BRAND } from "../core/brand.js";
import { plainText, t } from "../core/i18n.js";
import { pickLearning, registerAction, registerClick, whyLink } from "../core/registry.js";
import { render } from "../core/router.js";
import { HOSTED } from "../core/site.js";
import { S, addXp, save } from "../core/state.js";
import { $, esc, fx } from "../core/ui.js";
import { dnum, pad2, seeded, today, weekOf, yesterday } from "../core/util.js";
import { noteAnswer, qOf, reviewDue } from "./learn/review.js";
import { pool } from "./test/theory.js";

export function ensureDaily() {
  const D = S.daily, day = today(); if (D.day === day && qOf(D.q)) return;
  /* A question from Puppy remembers that is due today comes first; otherwise one from the bank, the same all day. */
  const qs = pool().map((q) => q.id).sort(), r = seeded(day + S.nation), due = reviewDue();
  D.day = day; D.q = pickLearning("daily", { ids: qs, due, r }) || (due.length ? due[0] : qs[Math.floor(r() * qs.length)]); D.picked = null;
  const o = qOf(D.q).opts.map((x, i) => i); for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } D.o = o;
}
export const streakNow = () => streakInfo().n;
export function dailyHtml() {
  ensureDaily();
  const D = S.daily, q = qOf(D.q), SI = streakInfo(), st = SI.n, doneToday = D.last === today();
  const chip = `<span class="chip ${st ? "good" : ""}">${st ? (SI.state === "paused" ? t("daily.day_streak_paused", { count: st }) : t("daily.day_streak", { count: st })) : t("daily.no_streak_yet")}</span>`;
  const msg = doneToday ? t("daily.done_for_today_a_new") : SI.state === "paused" ? t("daily.your_streak_is_paused_answer") : SI.state === "fresh" ? t("daily.a_fresh_start_today_one") : st ? t("daily.answer_today_to_keep_your") : t("daily.one_question_a_day_come");
  const head = `<div class="row"><div class="grow"><h3>${t("daily.todays_puppy_minute")}</h3><p class="small" id="streak-msg">${msg}</p></div>${chip}</div>`;
  const body = `${S.review[D.q] ? `<p class="small">${t("daily.from_puppy_remembers_one_you")}</p>` : ""}<p><b>${esc(q.q)}</b></p><div class="stack">${D.o.map((oi) => `<button class="btn opt ${D.picked == null ? "" : oi === q.a ? "right" : oi === D.picked ? "wrong" : ""}" data-daily="${oi}" ${D.picked == null ? "" : "disabled"}>${esc(q.opts[oi])}</button>`).join("")}</div>
    ${D.picked == null ? "" : `<div class="${D.picked === q.a ? "ok" : "alert"}"><p><b>${D.picked === q.a ? t("daily.correct") : t("daily.not_quite")}</b> ${esc(q.why)}</p>${D.picked === q.a ? "" : whyLink("q:" + D.q)}</div>`}`;
  const remind = `<button class="btn ghost" data-act="remind">${t("daily.remind_me_every_day")}</button><p class="small" id="remind-status">${t("daily.adds_a_daily_7pm_reminder", { v1: D.best > 1 ? t("daily.best_streak_days", { count: D.best }) : "" })}</p>`;
  return `<div class="card">${head}${doneToday && D.picked == null ? "" : body}${remind}</div>`;
}
export function answerDaily(oi) {
  const D = S.daily, q = qOf(D.q); if (!q || D.picked != null) return;
  D.picked = oi; fx(oi === q.a ? "good" : "bad"); noteAnswer(D.q, oi === q.a);
  if (D.last !== today()) {
    const SI = streakInfo();
    if (SI.state === "paused") D.pauses = (D.pauses || []).concat(SI.miss).slice(-12);
    D.streak = SI.state === "go" || SI.state === "paused" ? D.streak + 1 : 1; D.last = today(); D.best = Math.max(D.best, D.streak);
    addXp(2 + (oi === q.a ? 5 : 0)); /* points for the answer, not for the streak */
  }
  save(); render();
}
export function downloadReminder() {
  const d = new Date(); d.setDate(d.getDate() + 1);
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//" + BRAND.name + "//Prototype//EN", "BEGIN:VEVENT", "UID:trialrun-daily-" + Date.now() + "@trialrun", "DTSTAMP:" + stamp,
    "DTSTART:" + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + "T190000", "DURATION:PT5M", "RRULE:FREQ=DAILY", "SUMMARY:" + t("daily.ics_summary"),
    "DESCRIPTION:" + t("daily.ics_description", { HOSTED }), "URL:" + HOSTED, "BEGIN:VALARM", "TRIGGER:PT0M", "ACTION:DISPLAY", "DESCRIPTION:" + t("daily.ics_alarm"), "END:VALARM", "END:VEVENT", "END:VCALENDAR"].map(plainText).join("\r\n");
  const status = (m) => { const n = $("#remind-status"); if (n) n.textContent = m; };
  if (window.claude && typeof window.claude.use === "function") {
    /* Inside the Claude preview, files are offered through its downloads capability. */
    window.claude.use("downloads").then((dl) => {
      if (!dl) return status(t("daily.saving_files_is_not_available"));
      return dl.save({ filename: "pawprentice-daily.ics", data: ics }).then(() => status(t("daily.calendar_file_saved_open_it")),
        (e) => status(e && e.code === "declined" ? t("daily.no_file_saved") : t("daily.the_file_could_not_be")));
    });
    return;
  }
  try {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" })); a.download = "pawprentice-daily.ics"; a.hidden = true;
    document.body.appendChild(a); a.click(); a.remove();
    const n = $("#remind-status"); if (n) n.textContent = t("daily.calendar_file_downloaded_open_it");
  } catch (e) { const n = $("#remind-status"); if (n) n.textContent = t("daily.this_browser_could_not_create"); }
}
 /* weeks start on Monday */
/* One missed day a week is covered by a free pause. Miss more and the next answer simply starts a fresh streak. */
export function streakInfo() {
  const D = S.daily, td = today();
  if (!D.last || !D.streak) return { n: 0, state: "none" };
  if (D.last === td) return { n: D.streak, state: "done" };
  if (D.last === yesterday()) return { n: D.streak, state: "go" };
  const used = new Set((D.pauses || []).map(weekOf)), miss = [], wk = new Set();
  for (let k = dnum(D.last) + 1; k < dnum(td); k++) { const w = weekOf(k); if (used.has(w) || wk.has(w)) return { n: 0, state: "fresh" }; wk.add(w); miss.push(k); }
  return { n: D.streak, state: "paused", miss };
}
registerClick((d) => d.daily != null, (d, b, e) => {
  return answerDaily(+d.daily);
}, 150);
registerAction("remind", (d, b, e) => {
  return downloadReminder();
});
