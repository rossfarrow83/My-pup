/* Today's puppy minute: one question a day, streaks that pause instead of breaking, and a calendar reminder. */
import { registerAction, registerClick } from "../core/registry.js";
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
  D.day = day; D.q = due.length ? due[0] : qs[Math.floor(r() * qs.length)]; D.picked = null;
  const o = qOf(D.q).opts.map((x, i) => i); for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } D.o = o;
}
export const streakNow = () => streakInfo().n;
export function dailyHtml() {
  ensureDaily();
  const D = S.daily, q = qOf(D.q), SI = streakInfo(), st = SI.n, doneToday = D.last === today();
  const chip = `<span class="chip ${st ? "good" : ""}">${st ? st + "-day streak" + (SI.state === "paused" ? ", paused" : "") : "No streak yet"}</span>`;
  const msg = doneToday ? "Done for today. A new question tomorrow." : SI.state === "paused" ? "Your streak is paused. Answer today to carry on." : SI.state === "fresh" ? "A fresh start today. One question, about a minute." : st ? "Answer today to keep your streak going." : "One question a day. Come back tomorrow to start a streak.";
  const head = `<div class="row"><div class="grow"><h3>Today’s puppy minute</h3><p class="small" id="streak-msg">${msg}</p></div>${chip}</div>`;
  const body = `${S.review[D.q] ? `<p class="small">From Puppy remembers: one you found hard before.</p>` : ""}<p><b>${esc(q.q)}</b></p><div class="stack">${D.o.map((oi) => `<button class="btn opt ${D.picked == null ? "" : oi === q.a ? "right" : oi === D.picked ? "wrong" : ""}" data-daily="${oi}" ${D.picked == null ? "" : "disabled"}>${esc(q.opts[oi])}</button>`).join("")}</div>
    ${D.picked == null ? "" : `<div class="${D.picked === q.a ? "ok" : "alert"}"><p><b>${D.picked === q.a ? "Correct." : "Not quite."}</b> ${esc(q.why)}</p></div>`}`;
  const remind = `<button class="btn ghost" data-act="remind">Remind me every day</button><p class="small" id="remind-status">Adds a daily 7pm reminder to your calendar.${D.best > 1 ? " Best streak: " + D.best + " days." : ""}</p>`;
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
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Trial Run//Prototype//EN", "BEGIN:VEVENT", "UID:trialrun-daily-" + Date.now() + "@trialrun", "DTSTAMP:" + stamp,
    "DTSTART:" + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + "T190000", "DURATION:PT5M", "RRULE:FREQ=DAILY", "SUMMARY:Trial Run: today’s puppy minute",
    "DESCRIPTION:One question a day keeps your streak going. " + HOSTED, "URL:" + HOSTED, "BEGIN:VALARM", "TRIGGER:PT0M", "ACTION:DISPLAY", "DESCRIPTION:Today’s puppy minute", "END:VALARM", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const status = (m) => { const n = $("#remind-status"); if (n) n.textContent = m; };
  if (window.claude && typeof window.claude.use === "function") {
    /* Inside the Claude preview, files are offered through its downloads capability. */
    window.claude.use("downloads").then((dl) => {
      if (!dl) return status("Saving files is not available here. Open the website version to add the reminder.");
      return dl.save({ filename: "trial-run-daily.ics", data: ics }).then(() => status("Calendar file saved. Open it to add the daily reminder."),
        (e) => status(e && e.code === "declined" ? "No file saved." : "The file could not be saved here. Try the website version."));
    });
    return;
  }
  try {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" })); a.download = "trial-run-daily.ics";
    document.body.appendChild(a); a.click(); a.remove();
    const n = $("#remind-status"); if (n) n.textContent = "Calendar file downloaded. Open it to add the daily reminder.";
  } catch (e) { const n = $("#remind-status"); if (n) n.textContent = "This browser could not create the file."; }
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
