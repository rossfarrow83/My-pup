/* Live trial screens: setup, Today panel, schedule, diary and summaries. */
import { money } from "../../core/format.js";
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
  const sleep = s.night == null ? "" : s.night ? (s.nightBad ? "Sleep: up at " + hm(s.night) + " to play, so expect more wakings." : "Sleep: up at " + hm(s.night) + " for the night trip.") : "Sleep: unbroken, but the puppy cried and nobody came.";
  const missed = s.missed.length ? `<p class="small">Missed: ${s.missed.map((k) => esc(mdef({ k }).label.toLowerCase())).join(", ")}.</p>` : "";
  const by = shared() ? `<p class="small">${Object.keys(s.by).map((i) => esc(who(+i)) + ": " + s.by[i][0] + " of " + s.by[i][1] + " on time").join(" · ")}</p>` : "";
  return `<p><b>${s.met} of ${s.total} moments on time.</b> ${sleep} ${s.acc ? s.acc + (s.acc === 1 ? " accident" : " accidents") : "No accidents"}, ${s.chews ? s.chews + " " + (s.chews === 1 ? "thing" : "things") + " chewed" : "nothing chewed"}. ${money(s.spent)} spent.</p>${missed}${by}`;
}

/* ---------- Live trial views ---------- */
export function scheduleHtml(Q) {
  const rows = MOMENTS.filter((M) => M.at).map((M) => { const a = M.at(Q); return [a[0] % 24 * 60 + a[1], pad2(a[0] % 24) + ":" + pad2(a[1]), M.label, M.win]; }).sort((a, b) => a[0] - b[0]);
  return `<ul class="sched">${rows.map((r) => `<li><span class="tm">${r[1]}</span><span class="lb">${esc(r[2])}</span><span class="small">${r[3]} min</span></li>`).join("")}<li><span class="tm">02:00</span><span class="lb">Night toilet trip, some time before 03:00</span><span class="small">20 min</span></li></ul>`;
}
export function liveSetupHtml() {
  const LS = S.liveSetup, opt = (v, lab, cur) => `<option value="${v}" ${v === cur ? "selected" : ""}>${lab}</option>`;
  return `<div class="card"><h3>Live trial</h3>
    <p class="small">The puppy’s needs keep changing while the app is closed. Each meal, toilet trip, training session and walk opens at a real time, with 20 to 30 minutes to respond. Miss one and the puppy pays for it, as a real one would. Anything that goes wrong while you are away is written in the diary, with the time.</p>
    <h3>How long?</h3><div class="seg" role="group" aria-label="Length of the live trial">${[3, 7].map((n) => `<button class="btn opt ${LS.days === n ? "sel" : ""}" data-days="${n}" aria-pressed="${LS.days === n}">${n} days</button>`).join("")}</div>
    <h3>Quiet hours</h3><div class="pair"><div><label for="q-from">From</label><select id="q-from" class="sel">${QUIET_FROM.map((h) => opt(h, pad2(h) + ":00", LS.from)).join("")}</select></div><div><label for="q-to">To</label><select id="q-to" class="sel">${QUIET_TO.map((h) => opt(h, pad2(h) + ":00", LS.to)).join("")}</select></div></div>
    <p class="small">Nothing is scheduled in your quiet hours except one toilet trip in the night, between 2am and 3am. A young puppy cannot hold on all night, so a real one would wake you. Finding out how that feels is the point of the trial.</p>
    <h3>Each day</h3>${scheduleHtml({ from: LS.from, to: LS.to })}
    <p class="note">Draft routine for a young puppy, to be checked by a vet. Your breeder or vet will give you a feeding plan for your own puppy.</p></div>`;
}
export function coverHtml(cover) {
  if (!shared()) return "";
  return `<div class="card"><h3>Who covers what</h3><p class="small">Pick who answers each part of the day. Their name goes on the reminders, in the diary and in each day’s summary.</p>
    ${COVER.map(([g, name, what]) => `<div class="stack" style="gap:4px"><label for="cv-${g}">${name}</label><select id="cv-${g}" class="sel" data-cover="${g}">${S.house.people.map((n, i) => `<option value="${i}" ${cover[g] === i ? "selected" : ""}>${esc(who(i))}</option>`).join("")}</select><p class="small">${what}.</p></div>`).join("")}</div>`;
}
export function nowHtml(x) {
  const d = mdef(x), i = coverOf(x), end = winEnd(x), now = Date.now();
  const btns = x.kind === "night" ? `<div class="stack">${nightOpts().map((o, k) => `<button class="btn opt" data-moment="${x.id}" data-night="${k}">${esc(o.label)}</button>`).join("")}</div>` : `<button class="btn" data-moment="${x.id}">${esc(d.btn)}</button>`;
  return `<div class="now ${x.kind === "night" ? "night" : ""}"><p class="small">Now${shared() ? ", " + esc(turnOf(i)) : ""}</p><h3>${esc(d.label)}</h3><p>${esc(d.what)}</p>
    <p class="small">Respond by ${hm(end)}. <span class="cd" data-until="${end}" aria-hidden="true">${left(end - now)}</span><span aria-hidden="true"> left</span></p>${btns}</div>`;
}
export function todayInner() {
  const t = S.trial, L = t.live, now = Date.now(), d = t.day;
  const mine = L.moments.filter((x) => liveDay(L, x.at) === d), open = liveOpen(), next = L.moments.find((x) => x.st === "due" && x.at > now);
  const last = L.sums[L.sums.length - 1], sum = last && last.d > (L.seenSum || 0) ? last : null;
  const missed = mine.filter((x) => x.st === "missed");
  const chip = (x) => x.st === "done" ? `<span class="chip good">Done ${hm(x.doneAt)}</span>` : x.st === "missed" ? `<span class="chip warn">Missed</span>` : now >= x.at ? `<span class="chip good">Now</span>` : "";
  const rows = mine.map((x) => `<li><span class="tm">${hm(x.at)}</span><span class="lb">${esc(mdef(x).label)}${shared() ? `<span class="small"> · ${esc(who(x.who != null ? x.who : coverOf(x)))}</span>` : ""}</span>${chip(x)}</li>`).join("");
  return `<div class="row"><h2 class="grow" id="today-h" tabindex="-1">Today</h2><span class="chip">Day ${d} of ${L.days}</span></div>
    <p class="small">${esc(longDate(now))}. The live trial ends on ${esc(longDate(L.end))} at ${hm(L.end)}.</p>
    ${sum ? `<div class="ok"><h3>How day ${sum.d} went</h3>${sumHtml(sum)}<button class="btn ghost" data-act="sumok">Got it</button></div>` : ""}
    ${open ? nowHtml(open) : ""}
    ${next ? `<div><p class="small">Next</p><p><b>${esc(mdef(next).label)} at ${hm(next.at)}</b>${shared() ? " · " + esc(who(coverOf(next))) : ""}</p><p class="small">${liveDay(L, next.at) !== d ? "Day " + liveDay(L, next.at) + ". " : ""}<span aria-hidden="true">Opens in <span class="cd" data-until="${next.at}">${left(next.at - now)}</span>.</span></p></div>` : `<p class="small">Nothing more before the trial ends.</p>`}
    ${missed.length ? `<div class="alert"><p><b>Missed today: ${missed.length}.</b> ${missed.length > 3 ? "The latest: " : ""}${missed.slice(-3).map((x) => esc(mdef(x).label.toLowerCase()) + " (" + hm(x.at) + ")").join(", ")}.</p></div>` : ""}
    ${rows ? `<h3>Day ${d}</h3><ul class="mlist">${rows}</ul>` : ""}`;
}
export function remindHtml() {
  const L = S.trial.live, R = L.rem, ln = lnPlugin();
  let body = "";
  if (ln) {
    body = R.native === "on" ? `<p class="small">On. Your phone will remind you at each moment until the trial ends.${R.inexact ? " Your phone may deliver them a few minutes late." : ""}</p>${R.inexact && typeof ln.changeExactNotificationSetting === "function" ? `<button class="btn ghost" data-act="remexact">Allow reminders on time</button>` : ""}<button class="btn ghost" data-act="remindoff">Turn off reminders</button>`
      : R.native === "denied" ? `<p class="small">Reminders are off because your phone said no. To change that, allow notifications for Trial Run in your phone’s settings, then try again. The Today panel still shows every moment.</p><button class="btn ghost" data-act="remindon">Try again</button>`
      : `<p class="small">A real puppy does not wait for you to open an app. Reminders reach you the same way: one at each moment, including the night trip. Your phone will ask whether Trial Run may send notifications. Nothing is sent anywhere else.</p><button class="btn" data-act="remindon">Turn on reminders</button>`;
  } else {
    if (webNote()) body += R.web === "on" ? `<p class="small">Browser notifications are on, while Trial Run is open in a tab.</p>`
      : R.web === "denied" ? `<p class="small">Your browser blocked notifications for this site. You can change that in the site settings.</p>`
      : `<p class="small">Your browser can show a notification at each moment, but only while Trial Run is open in a tab.</p><button class="btn ghost" data-act="remindweb">Notify me while this page is open</button>`;
    body += `<p class="small">To be reminded when this page is closed, add every moment to your calendar, with an alert at the start of each. The calendar copy does not change if you finish early.</p><button class="btn ghost" data-act="ics">Add the schedule to my calendar</button><p class="small" id="ics-status" role="status"></p>`;
  }
  return `<div class="card"><h3>Reminders</h3>${body}</div>`;
}
export function daysHtml() {
  const L = S.trial.live; if (!L.sums.length) return "";
  return `<div class="card"><h3>Day by day</h3>${L.sums.map((s) => `<div class="stack" style="gap:4px"><h3>Day ${s.d}, ${esc(longDate(dayDate(L, s.d)))}</h3>${sumHtml(s)}</div>`).join("")}</div>`;
}
export function diaryInner(allClosed) {
  const L = S.trial.live, days = {};
  L.diary.slice().sort((a, b) => b.at - a.at).forEach((e) => { const d = liveDay(L, e.at); (days[d] = days[d] || []).push(e); });
  const keys = Object.keys(days).map(Number).sort((a, b) => b - a);
  if (!keys.length) return `<p class="small">Nothing yet.</p>`;
  return keys.map((d, k) => `<details ${k === 0 && !allClosed ? "open" : ""}><summary>Day ${d}, ${esc(longDate(dayDate(L, d)))}</summary><ul class="diary">${days[d].map((e) => `<li><time>${hm(e.at)}</time><span>${esc(e.text)}</span></li>`).join("")}</ul></details>`).join("");
}
export const diaryHtml = (allClosed) => `<div class="card"><h3>Diary</h3><p class="small">Everything that happened, with the real time, including while the app was closed.</p><div id="live-diary">${diaryInner(allClosed)}</div></div>`;
export function liveHomeHtml() {
  const t = S.trial; if (!isLive(t) || t.status !== "running") return "";
  const L = t.live, open = liveOpen(), next = L.moments.find((x) => x.st === "due" && x.at > Date.now());
  return `<div class="card"><div class="row"><h3 class="grow">Live trial</h3><span class="chip">Day ${t.day} of ${L.days}</span></div><p>${open ? `<b>Now: ${esc(mdef(open).label)}</b>, until ${hm(winEnd(open))}.` : next ? `Next: ${esc(mdef(next).label)} at ${hm(next.at)}.` : "Nothing more before the trial ends."}</p><button class="btn" data-go="trial">Open the trial</button></div>`;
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
  const g = tg.dataset.cover, i = +tg.value, t = S.trial; if (!COVER.some((c) => c[0] === g) || S.house.people[i] == null) return;
  S.liveSetup.cover[g] = i;
  if (isLive(t) && t.status === "running") { t.live.cover[g] = i; logLine(who(i) + " " + (who(i) === "You" ? "now cover" : "now covers") + " " + COVER.find((c) => c[0] === g)[1].toLowerCase() + " moments."); liveSchedule(); }
  save(); render(); const f = $("#" + tg.id); if (f) f.focus();
});
