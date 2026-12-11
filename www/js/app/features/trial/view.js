/* The Trial screen: meters, ledger, room and the result. */
import { money } from "../../core/format.js";
import { pace, paceHtml } from "../../core/pace.js";
import { onAfterRender, registerClick, registerRoadItem } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { esc } from "../../core/ui.js";
import { TR_REPS } from "../games/sit.js";
import { WALK_CALLS } from "../games/walk.js";
import { handHtml } from "../handover.js";
import { houseHtml, shared, sharesHtml, who } from "../household.js";
import { breed, lifetimeHtml, monthly } from "../match.js";
import { dogBody, puppy } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";
import { dogPlace, dogX, sceneHtml, setDogX, trayHtml } from "../puppy/room.js";
import { EVENTS } from "./events.js";
import { coverHtml, daysHtml, diaryHtml, diaryInner, liveSetupHtml, remindHtml, todayInner } from "./live-view.js";
import { absHour, clockText, hh, isLive, isNapping, isNight, trialTotals } from "./quick.js";

export function metersHtml() {
  const m = S.trial.m, names = { food: "Food", toilet: "Toilet", play: "Play", company: "Company", rest: "Rest" };
  return Object.keys(names).map((k) => { const v = m[k], s = v >= 60 ? "Fine" : v >= 30 ? "Soon" : "Now"; return `<div class="meter"><span>${names[k]}</span><div class="bar"><i class="${v < 30 ? "low" : ""}" style="width:${v}%"></i></div><em>${s}</em></div>`; }).join("");
}
export function ledgerHtml(full) {
  const t = S.trial, rows = {}; t.ledger.forEach((l) => { rows[l.label] = (rows[l.label] || 0) + l.amount; });
  const keys = Object.keys(rows), total = t.ledger.reduce((s, l) => s + l.amount, 0);
  const shown = full ? keys : keys.slice(-4);
  return `<table>${shown.map((k) => `<tr><td>${esc(k)}</td><td class="n">${money(rows[k])}</td></tr>`).join("")}<tr class="total"><td>Spent so far</td><td class="n">${money(total)}</td></tr></table>`;
}
export function liveMood() { const t = S.trial; if (isNight(t) || isNapping(t)) return "asleep"; return Object.values(t.m).some((v) => v < 30) ? "needy" : "happy"; }
export function updateLive() {
  const t = S.trial; if (S.view !== "trial" || t.status !== "running" || t.pending) return;
  const el = (id, html) => { const n = document.getElementById(id); if (n) n.innerHTML = html; };
  const sc = document.getElementById("scene");
  if (sc) {
    const [x, pose] = dogPlace(), d = document.getElementById("live-dog"), mood = liveMood();
    const bubble = mood === "asleep" ? "z z" : t.m.toilet < 30 ? "Toilet!" : t.m.food < 30 ? "Hungry" : mood === "needy" ? "!" : "";
    if (d) { d.classList.toggle("flip", x < dogX - 0.5); d.classList.toggle("wag", pose === "bow" || mood === "happy"); d.style.left = x + "%"; d.classList.toggle("walking", x !== dogX); d.innerHTML = (bubble ? `<span class="bubble">${bubble}</span>` : "") + dogBody(pupDog(), x !== dogX ? (pose === "lie" ? "lie" : "walk") : pose); if (x !== dogX) setTimeout(() => { const n = document.getElementById("live-dog"); if (n) { n.classList.remove("walking"); n.innerHTML = (bubble ? `<span class="bubble">${bubble}</span>` : "") + dogBody(pupDog(), pose); } }, 1100); }
    setDogX(x);
    sc.querySelectorAll(".mess").forEach((n) => n.remove());
    if (t.mess && absHour(t) < t.mess.until) sc.insertAdjacentHTML("afterbegin", `<span class="mess" style="left:${t.mess.kind === "puddle" ? 64 : 36}%">${t.mess.kind === "puddle" ? "Puddle" : "Chewed " + esc(t.mess.what)}</span>`);
  }
  el("live-clock", clockText());
  el("live-state", t.paused && !isLive(t) ? "Paused." : isNight(t) ? "Night. The puppy is asleep." : isNapping(t) ? "Napping." : "Awake.");
  el("live-meters", metersHtml()); el("live-log", t.log.map((l, i) => i ? `<span>${esc(l)}</span>` : `<b>${esc(l)}</b>`).join("")); el("live-ledger", ledgerHtml(false));
  if (isLive(t)) { el("today", todayInner()); const dy = document.getElementById("live-diary"); if (dy) { const open = [...dy.querySelectorAll("details")].map((n) => n.open); dy.innerHTML = diaryInner(); if (open.length) dy.querySelectorAll("details").forEach((n, i) => { if (i < open.length) n.open = open[i]; }); } }
}
export function vTrial() {
  const t = S.trial, b = breed(), live = isLive(t), pd = pupDog();
  /* The training and walk games can also be played outside a running trial (from the Puppy tab's games). */
  const practice = t.status !== "running";
  if (!b && !t.tr && !t.walk) return `<h2>Run the trial</h2><p class="lede">Choose a breed first, so the puppy’s needs and costs match it.</p><button class="btn" data-go="match">Choose a breed</button><button class="btn ghost" data-pick="lab">Or try it with a Labrador</button>`;
  const paused = live || practice ? "" : " · the clock is paused";
  if (t.walk) {
    const w = t.walk, good = w.res.filter(Boolean).length;
    const dots = w.cues.map((x, i) => `<span class="chip ${w.res[i] === true ? "good" : w.res[i] === false ? "warn" : ""}">${i + 1}</span>`).join(" ");
    if (w.phase === "ready") return `<p class="small">${clockText()}${paused}</p><div class="card stage"><h2>Walk time</h2><div class="puppy" style="width:150px">${dogBody(pd, "walk")}</div><p>Six moments on a short walk. Pick the right call each time, before the moment passes. Doing nothing counts as “Keep walking”.</p><button class="btn" data-act="walkgo">Clip on the lead</button></div>${paceHtml("Slow gives you more time for each call.")}`;
    if (w.phase === "done") return `<p class="small">${clockText()}</p><div class="card stage"><h2>Home again</h2><div class="puppy" style="width:150px">${dogBody(pd, "lie")}</div><div>${dots}</div><p><b>${good} of ${w.cues.length} calls right.</b> ${good >= 5 ? "A calm, well-read walk." : "Short, calm walks with plenty of sniffing beat long marches for a young puppy."}</p><button class="btn" data-act="walkdone">Back home</button></div>`;
    return `<p class="small" id="walk-head">${clockText()} · moment ${w.i + 1} of ${w.cues.length}</p>
      <div class="street" id="street"><div class="pave"></div><svg class="lead" id="walk-lead" viewBox="0 0 100 100" preserveAspectRatio="none"></svg><span class="spot" id="walk-spot" style="left:78%;display:none"></span><div class="dog walking wag" id="walk-dog">${dogBody(pd, "walk")}</div><div class="other walking" id="walk-other">${dogBody({ name: "Another dog", coat: "#5B5B5B", ear: "drop" }, "walk")}</div></div>
      <p class="cap" id="walk-cap" aria-live="assertive"></p><div id="walk-dots">${dots}</div>
      <div class="calls">${WALK_CALLS.map(([k, l]) => `<button class="btn" data-call="${k}">${l}</button>`).join("")}</div><div id="walk-fb" aria-live="polite"></div>`;
  }
  if (t.tr) {
    const tr = t.tr, last = tr.res[tr.res.length - 1];
    const dots = Array.from({ length: TR_REPS }, (x, i) => `<span class="chip ${tr.res[i] === "hit" ? "good" : tr.res[i] ? "warn" : ""}">${i + 1}</span>`).join(" ");
    if (tr.phase === "ready" || tr.phase === "between" || tr.phase === "done") {
      const fb = tr.fb ? `<div class="${last === "hit" ? "ok" : "alert"}"><p>${esc(tr.fb)}</p></div>` : "";
      const intro = tr.phase === "ready" ? `<p>Say <b>“Yes!”</b> the moment its bottom touches the floor, then give the treat. A late “Yes!” rewards whatever the puppy is doing by then.</p>` : "";
      const btn = tr.phase === "done" ? `<p><b>${tr.hits} of ${TR_REPS} on time.</b> ${tr.hits === TR_REPS ? "Spot on." : "Timing improves with practice. Short sessions of five minutes work best for puppies."}</p><button class="btn" data-act="trdone">Back to the puppy</button>` : `<button class="btn" data-act="trgo">${tr.phase === "ready" ? "Start" : "Next sit"}</button>`;
      return `<p class="small">${clockText()}${paused}</p><div class="card stage"><h2>Training: catch the sit</h2><div class="puppy">${puppy(pd, "happy")}</div>${intro}<div>${dots}</div>${fb}${btn}</div>${paceHtml("Slow gives you more time to react.")}`;
    }
    return `<p class="small">${clockText()} · sit ${tr.rep + 1} of ${TR_REPS}</p><div class="card stage"><div class="puppy" id="tr-face">${puppy(pd, "needy")}</div><p class="cap" id="tr-cap" aria-live="assertive">Sniffing about, nose to the floor…</p><div>${dots}</div></div><button class="btn big-yes" data-act="mark">Yes!</button>`;
  }
  if (t.status === "idle") {
    const c = monthly(b), LS = S.liveSetup, lv = LS.mode === "live";
    const modes = `<div class="card"><h3>How do you want to run it?</h3><div class="stack" role="group" aria-label="Kind of trial">
      <button class="btn opt ${lv ? "" : "sel"}" data-mode="quick" aria-pressed="${!lv}"><b>Quick trial</b><span class="why">Three puppy days in a few minutes. Pause or change the speed at any time.</span></button>
      <button class="btn opt ${lv ? "sel" : ""}" data-mode="live" aria-pressed="${lv}"><b>Live trial</b><span class="why">The same puppy on the real clock, for 3 or 7 days and nights, with reminders.</span></button></div></div>`;
    return `<h2>${lv && LS.days === 7 ? "Seven" : "Three"} days with a ${esc(b.name)} puppy</h2><div class="card"><div class="row"><div class="puppy">${puppy(pd, "happy")}</div><p class="grow">Keep its five needs met by dragging the bowl, lead, ball and the rest onto the puppy. Deal with what comes up, and watch the cost ledger. Tap the puppy to stroke it.</p></div>${lv ? "" : `<h3>Speed</h3>${paceHtml("At " + pace().label.toLowerCase() + " speed, one puppy hour takes about " + Math.round(2.6 * pace().m) + " seconds. You can change it or pause at any time.")}`}</div>
      ${modes}${lv ? liveSetupHtml() : ""}
      <div class="card"><h3>What this breed should cost each month</h3><table><tr><td>Food</td><td class="n">${money(c.food)}</td></tr><tr><td>Insurance</td><td class="n">${money(c.insurance)}</td></tr><tr><td>Grooming</td><td class="n">${money(c.grooming)}</td></tr><tr><td>Routine vet care</td><td class="n">${money(c.routine)}</td></tr><tr class="total"><td>About</td><td class="n">${money(c.total)}</td></tr></table><p class="small">Illustrative figures for the prototype.</p>${lifetimeHtml(b)}</div>
      ${houseHtml()}${lv ? coverHtml(LS.cover) : ""}
      <button class="btn" data-act="tstart">${lv ? "Start the live trial" : "Bring the puppy home"}</button>
      <p class="note">${lv ? "Reminders are set up once the trial starts. You can end it early at any time." : "For the real thing, choose the live trial: real days and nights, with reminders."}</p>`;
  }
  if (t.status === "done") {
    const { spent, care } = trialTotals(), s = t.st, L = live ? t.live : null;
    const span = L && L.days === 7 ? "Seven" : "Three";
    const ran = L ? L.moments.filter((x) => x.st !== "due") : [], met = ran.filter((x) => x.st === "done").length, nights = L ? ran.filter((x) => x.kind === "night").length : 2;
    const dec = t.decision ? `<div class="ok"><p>${t.decision === "yes" ? "You are going ahead with this breed. Next: the lessons and the test." : t.decision === "other" ? "Pick another breed and run the trial again." : "Deciding not yet is a good result. It is the decision this trial exists to inform."}</p></div>` : "";
    return `<h2>Trial complete</h2><div class="card"><div class="row"><div class="puppy" style="width:84px">${puppy(pd, "happy")}</div><div class="grow"><h3>${span} days with a ${esc(b.name)}</h3><p class="small">Needs met for ${care}% of waking hours${L ? ". A live trial on the real clock." : ""}</p></div></div>
      <table>${L ? `<tr><td>Moments answered on time</td><td class="n">${met} of ${ran.length}</td></tr>` : ""}<tr><td>Meals given</td><td class="n">${s.feeds}</td></tr><tr><td>Toilet breaks</td><td class="n">${s.toilets}</td></tr><tr><td>Games and walks</td><td class="n">${s.plays}</td></tr><tr><td>Training sessions</td><td class="n">${s.trains}</td></tr><tr><td>Night wakings handled well</td><td class="n">${s.nightOk} of ${nights}</td></tr><tr><td>Accidents indoors</td><td class="n">${s.accidents}</td></tr><tr><td>Things chewed</td><td class="n">${s.chews}</td></tr><tr><td>Hazards handled well</td><td class="n">${s.hazOk} of ${s.hazOk + s.hazBad}</td></tr></table></div>
      ${sharesHtml()}
      ${L ? daysHtml() : ""}
      <div class="card"><h3>What ${span.toLowerCase()} days cost</h3>${ledgerHtml(true)}<p class="small">Illustrative figures. ${t.insured ? "You took insurance." : "You had no insurance."}</p>${lifetimeHtml(b)}</div>
      ${L ? diaryHtml(true) : ""}
      <div class="card"><h3>Do you still want this breed?</h3><div class="stack"><button class="btn opt ${t.decision === "yes" ? "sel" : ""}" data-dec="yes">Yes, carry on</button><button class="btn opt ${t.decision === "other" ? "sel" : ""}" data-dec="other">Try another breed</button><button class="btn opt ${t.decision === "no" ? "sel" : ""}" data-dec="no">Not yet</button></div>${dec}</div>
      ${t.decision === "yes" ? `<button class="btn" data-go="learn">Go to the lessons</button>` : t.decision === "other" ? `<button class="btn" data-go="match">Back to the shortlist</button>` : ""}
      <button class="btn ghost" data-act="tsetup">Run the trial again</button>`;
  }
  const today = live ? `<section class="card" id="today" aria-labelledby="today-h">${todayInner()}</section>` : "";
  if (t.pending) {
    const ev = EVENTS.find((e) => e.id === t.pending);
    const body = t.result
      ? `<div class="${t.result.good === false ? "alert" : "ok"}"><p><b>${t.result.good === true ? "Good choice." : t.result.good === false ? "That went badly." : "Noted."}</b> ${esc(t.result.text)}</p></div><button class="btn" data-act="evdone">Carry on</button>`
      : `<div class="stack">${ev.opts.map((o, i) => `<button class="btn opt" data-ev="${i}">${esc(o.label)}</button>`).join("")}</div>`;
    return `${today}<p class="small">${live ? "Waiting for you" : "Day " + t.day + " · " + hh(t.hour)}</p><div class="card"><div class="row"><div class="puppy" style="width:84px">${puppy(pd, "needy")}</div><h2 class="grow">${esc(ev.title)}</h2></div><p>${esc(ev.text())}</p>${body}</div>`;
  }
  const duty = shared() && !t.away && !live ? `<div class="card"><div class="row"><h3 class="grow">On duty</h3><p class="small">Tap to hand over</p></div><div class="seg">${S.house.people.map((n, i) => `<button class="btn opt ${i === S.house.duty ? "sel" : ""}" data-duty="${i}" aria-pressed="${i === S.house.duty}">${esc(who(i))}</button>`).join("")}</div></div>` : "";
  return `${today}<div class="card"><div class="scene" id="scene">${sceneHtml()}</div>${trayHtml()}<div class="row"><div class="grow"><div class="clock" id="live-clock">${clockText()}</div><p class="small" id="live-state">Awake.</p></div>
      ${live ? "" : `<button class="btn ghost" data-act="pause">${t.paused ? "Resume" : "Pause"}</button>${t.paused ? `<button class="btn ghost" data-act="step">Next hour</button>` : ""}`}</div>
      ${live ? "" : paceHtml("")}
      <div class="meters" id="live-meters">${metersHtml()}</div></div>
    ${live ? coverHtml(t.live.cover) + remindHtml() : ""}
    ${handHtml()}
    ${duty}
    ${live ? daysHtml() + diaryHtml() : `<div class="card"><h3>What just happened</h3><div class="log" id="live-log" aria-live="polite">${t.log.map((l, i) => i ? `<span>${esc(l)}</span>` : `<b>${esc(l)}</b>`).join("")}</div></div>`}
    <div class="card"><h3>Cost ledger</h3><div id="live-ledger">${ledgerHtml(false)}</div></div>
    <button class="btn ghost" data-act="tend">${live ? "End the live trial now" : "End trial early"}</button>`;
}
registerClick((d) => d.dec, (d, b, e) => {
  S.trial.decision = d.dec; save(); return render();
}, 210);
onAfterRender(() => { if (S.view === "trial") updateLive(); }, 20);

/* Its tick-box on the road (title: content/en/road.json roadItems). */
registerRoadItem("trial", { done: () => !!S.road.trialDone, attrs: 'data-go="trial"' });
