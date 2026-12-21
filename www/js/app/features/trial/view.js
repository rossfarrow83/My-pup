/* The Trial screen: meters, ledger, room and the result. */
import { money } from "../../core/format.js";
import { midSentence, t } from "../../core/i18n.js";
import { pace, paceHtml } from "../../core/pace.js";
import { onAfterRender, registerClick, whyLink } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { announceNew, esc } from "../../core/ui.js";
import { TR_REPS } from "../games/sit.js";
import { WALK_CALLS } from "../games/walk.js";
import { handHtml } from "../handover.js";
import { houseHtml, shared, sharesHtml, who } from "../household.js";
import { breed, lifetimeHtml, monthly } from "../match.js";
import { dogBody, puppy } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";
import { dogPlace, dogX, fitX, sceneHtml, setDogX, trayHtml } from "../puppy/room.js";
import { EVENTS } from "./events.js";
import { coverHtml, daysHtml, diaryHtml, diaryInner, liveSetupHtml, remindHtml, todayInner } from "./live-view.js";
import { absHour, clockText, hh, isLive, isNapping, isNight, trialTotals } from "./quick.js";

export function metersHtml() {
  const m = S.trial.m, names = { food: t("trial.view.food"), toilet: t("trial.view.toilet"), play: t("trial.view.play"), company: t("trial.view.company"), rest: t("trial.view.rest") };
  return Object.keys(names).map((k) => { const v = m[k], s = v >= 60 ? t("trial.view.fine") : v >= 30 ? t("trial.view.soon") : t("trial.view.now"); return `<div class="meter"><span>${names[k]}</span><div class="bar"><i class="${v < 30 ? "low" : ""}" style="width:${v}%"></i></div><em>${s}</em></div>`; }).join("");
}
export function ledgerHtml(full) {
  const tt = S.trial, rows = {}, ledger = (Array.isArray(tt.ledger) ? tt.ledger : []).filter((l) => l && Number.isFinite(l.amount));
  ledger.forEach((l) => { rows[l.label] = (rows[l.label] || 0) + l.amount; });
  const keys = Object.keys(rows), total = ledger.reduce((s, l) => s + l.amount, 0);
  const shown = full ? keys : keys.slice(-4);
  return `<table>${shown.map((k) => `<tr><td>${esc(k)}</td><td class="n">${money(rows[k])}</td></tr>`).join("")}<tr class="total"><td>${t("trial.view.spent_so_far")}</td><td class="n">${money(total)}</td></tr></table>`;
}
export function liveMood() { const t = S.trial; if (isNight(t) || isNapping(t)) return "asleep"; return Object.values(t.m).some((v) => v < 30) ? "needy" : "happy"; }
export function updateLive() {
  const tt = S.trial; if (S.view !== "trial" || tt.status !== "running" || tt.pending) return;
  const el = (id, html) => { const n = document.getElementById(id); if (n) n.innerHTML = html; };
  const sc = document.getElementById("scene");
  if (sc) {
    const [x, pose] = dogPlace(), d = document.getElementById("live-dog"), mood = liveMood();
    const bubble = mood === "asleep" ? "z z" : tt.m.toilet < 30 ? t("trial.view.toilet_2") : tt.m.food < 30 ? t("trial.view.hungry") : mood === "needy" ? "!" : "";
    if (d) { d.classList.toggle("flip", x < dogX - 0.5); d.classList.toggle("wag", pose === "bow" || mood === "happy"); d.classList.toggle("right", x > 55); d.style.left = fitX(x, d.offsetWidth) + "%"; d.classList.toggle("walking", x !== dogX); d.innerHTML = (bubble ? `<span class="bubble" aria-hidden="true" data-say="${bubble}"></span>` : "") + dogBody(pupDog(), x !== dogX ? (pose === "lie" ? "lie" : "walk") : pose); if (x !== dogX) setTimeout(() => { const n = document.getElementById("live-dog"); if (n) { n.classList.remove("walking"); n.innerHTML = (bubble ? `<span class="bubble" aria-hidden="true" data-say="${bubble}"></span>` : "") + dogBody(pupDog(), pose); } }, 1100); }
    setDogX(x);
    sc.querySelectorAll(".mess").forEach((n) => n.remove());
    if (tt.mess && absHour(tt) < tt.mess.until) sc.insertAdjacentHTML("afterbegin", `<span class="mess" style="left:${tt.mess.kind === "puddle" ? 64 : 36}%">${tt.mess.kind === "puddle" ? t("trial.view.puddle") : t("trial.view.chewed", { what: esc(tt.mess.what) })}</span>`);
  }
  el("live-clock", clockText());
  el("live-state", tt.paused && !isLive(tt) ? t("trial.view.paused") : isNight(tt) ? t("trial.view.night_the_puppy_is_asleep") : isNapping(tt) ? t("trial.view.napping") : t("trial.view.awake"));
  el("live-meters", metersHtml()); el("live-log", tt.log.map((l, i) => i ? `<span>${esc(l)}</span>` : `<b>${esc(l)}</b>`).join("")); announceNew("trial-log", tt.log[0]); el("live-ledger", ledgerHtml(false));
  if (isLive(tt)) { el("today", todayInner()); const dy = document.getElementById("live-diary"); if (dy) { const open = [...dy.querySelectorAll("details")].map((n) => n.open); dy.innerHTML = diaryInner(); if (open.length) dy.querySelectorAll("details").forEach((n, i) => { if (i < open.length) n.open = open[i]; }); } }
}
export function vTrial() {
  const tt = S.trial, b = breed(), live = isLive(tt), pd = pupDog();
  /* The training and walk games can also be played outside a running trial (from the Puppy tab's games). */
  const practice = tt.status !== "running";
  if (!b && !tt.tr && !tt.walk) return `<h2>${t("trial.view.run_the_trial")}</h2><p class="lede">${t("trial.view.choose_a_breed_first_so")}</p><button class="btn" data-go="match">${t("trial.view.choose_a_breed")}</button><button class="btn ghost" data-pick="lab">${t("trial.view.or_try_it_with_a")}</button>`;
  const paused = live || practice ? "" : t("trial.view.the_clock_is_paused");
  /* A practice game opened from the Puppy tab can be left before it starts (or between sits), back to the Puppy tab. */
  const quit = practice ? `<button class="btn ghost" data-act="gamequit">${t("trial.view.not_now")}</button>` : "";
  if (tt.walk) {
    const w = tt.walk, good = w.res.filter(Boolean).length;
    const dots = w.cues.map((x, i) => `<span class="chip ${w.res[i] === true ? "good" : w.res[i] === false ? "warn" : ""}">${i + 1}</span>`).join(" ");
    if (w.phase === "ready") return `<p class="small">${clockText()}${paused}</p><div class="card stage"><h1 class="h2">${t("trial.view.walk_time")}</h1><div class="puppy" style="width:150px">${dogBody(pd, "walk")}</div><p>${t("trial.view.six_moments_on_a_short")}</p><button class="btn" data-act="walkgo">${t("trial.view.clip_on_the_lead")}</button>${quit}</div>${paceHtml(t("trial.view.slow_gives_you_more_time"))}`;
    if (w.phase === "done") return `<p class="small">${clockText()}</p><div class="card stage"><h1 class="h2">${t("trial.view.home_again")}</h1><div class="puppy" style="width:150px">${dogBody(pd, "lie")}</div><div>${dots}</div><p><b>${t("trial.view.of_calls_right", { good, count: w.cues.length })}</b> ${good >= 5 ? t("trial.view.a_calm_well_read_walk") : t("trial.view.short_calm_walks_with_plenty")}</p><button class="btn" data-act="walkdone">${t("trial.view.back_home")}</button></div>`;
    return `<h1 class="sr-only">${t("trial.view.walk_time")}</h1><p class="small" id="walk-head">${t("trial.view.moment_of", { v1: clockText(), v2: w.i + 1, length: w.cues.length })}</p>
      <div class="street" id="street"><div class="pave"></div><svg class="lead" id="walk-lead" viewBox="0 0 100 100" preserveAspectRatio="none"></svg><span class="spot" id="walk-spot" style="left:78%;display:none"></span><div class="dog walking wag" id="walk-dog">${dogBody(pd, "walk")}</div><div class="other walking" id="walk-other">${dogBody({ name: t("trial.view.another_dog"), coat: "#5B5B5B", ear: "drop" }, "walk")}</div></div>
      <p class="cap" id="walk-cap" aria-live="assertive"></p><div id="walk-dots">${dots}</div>
      <div class="calls">${WALK_CALLS.map(([k, l]) => `<button class="btn" data-call="${k}">${l}</button>`).join("")}</div><div id="walk-fb" aria-live="polite"></div>`;
  }
  if (tt.tr) {
    const tr = tt.tr, last = tr.res[tr.res.length - 1];
    const dots = Array.from({ length: TR_REPS }, (x, i) => `<span class="chip ${tr.res[i] === "hit" ? "good" : tr.res[i] ? "warn" : ""}">${i + 1}</span>`).join(" ");
    if (tr.phase === "ready" || tr.phase === "between" || tr.phase === "done") {
      const fb = tr.fb ? `<div class="${last === "hit" ? "ok" : "alert"}"><p>${esc(tr.fb)}${last === "hit" ? "" : whyLink("sit")}</p></div>` : "";
      const intro = tr.phase === "ready" ? `<p>${t("trial.view.say_yes_the_moment")}</p>` : "";
      const btn = tr.phase === "done" ? `<p><b>${t("trial.view.of_on_time", { hits: tr.hits, TR_REPS })}</b> ${tr.hits === TR_REPS ? t("trial.view.spot_on") : t("trial.view.timing_improves_with_practice_short")}</p><button class="btn" data-act="trdone">${t("trial.view.back_to_the_puppy")}</button>` : `<button class="btn" data-act="trgo">${tr.phase === "ready" ? t("trial.view.start") : t("trial.view.next_sit")}</button>${quit}`;
      return `<p class="small">${clockText()}${paused}</p><div class="card stage"><h1 class="h2">${t("trial.view.training_catch_the_sit")}</h1><div class="puppy">${puppy(pd, "happy")}</div>${intro}<div>${dots}</div>${fb}${btn}</div>${paceHtml(t("trial.view.slow_gives_you_more_time_2"))}`;
    }
    return `<h1 class="sr-only">${t("trial.view.training_catch_the_sit")}</h1><p class="small">${t("trial.view.sit_of", { v1: clockText(), v2: tr.rep + 1, TR_REPS })}</p><div class="card stage"><div class="puppy" id="tr-face">${puppy(pd, "needy")}</div><p class="cap" id="tr-cap" aria-live="assertive">${t("trial.view.sniffing_about_nose_to_the")}</p><div>${dots}</div></div><button class="btn big-yes" data-act="mark">${t("trial.view.yes_2")}</button>`;
  }
  if (tt.status === "idle") {
    const c = monthly(b), LS = S.liveSetup, lv = LS.mode === "live";
    const modes = `<div class="card"><h3>${t("trial.view.how_do_you_want_to")}</h3><div class="stack" role="group" aria-label="${t("trial.view.kind_of_trial")}">
      <button class="btn opt ${lv ? "" : "sel"}" data-mode="quick" aria-pressed="${!lv}"><b>${t("trial.view.quick_trial")}</b><span class="why">${t("trial.view.three_puppy_days_in_a")}</span></button>
      <button class="btn opt ${lv ? "sel" : ""}" data-mode="live" aria-pressed="${lv}"><b>${t("trial.view.live_trial")}</b><span class="why">${t("trial.view.the_same_puppy_on_the")}</span></button></div></div>`;
    return `<h2>${(lv && LS.days === 7 ? t("trial.view.seven_days_with_a_puppy", { name: esc(b.name) }) : t("trial.view.three_days_with_a_puppy", { name: esc(b.name) }))}</h2><div class="card"><div class="row"><div class="puppy">${puppy(pd, "happy")}</div><p class="grow">${t("trial.view.keep_its_five_needs_met")}</p></div>${lv ? "" : `<h3>${t("trial.view.speed")}</h3>${paceHtml(t("trial.view.at_speed_one_puppy_hour", { v1: midSentence(pace().label), v2: Math.round(2.6 * pace().m) }))}`}</div>
      ${modes}${lv ? liveSetupHtml() : ""}
      <div class="card"><h3>${t("trial.view.what_this_breed_should_cost")}</h3><table><tr><td>${t("trial.view.food")}</td><td class="n">${money(c.food)}</td></tr><tr><td>${t("trial.view.insurance")}</td><td class="n">${money(c.insurance)}</td></tr><tr><td>${t("trial.view.grooming")}</td><td class="n">${money(c.grooming)}</td></tr><tr><td>${t("trial.view.routine_vet_care")}</td><td class="n">${money(c.routine)}</td></tr><tr class="total"><td>${t("trial.view.about")}</td><td class="n">${money(c.total)}</td></tr></table><p class="small">${t("trial.view.illustrative_figures_for_the_prototype")}</p>${lifetimeHtml(b)}</div>
      ${houseHtml()}${lv ? coverHtml(LS.cover) : ""}
      <button class="btn" data-act="tstart">${lv ? t("trial.view.start_the_live_trial") : t("trial.view.bring_the_puppy_home")}</button>
      <p class="note">${lv ? t("trial.view.reminders_are_set_up_once") : t("trial.view.for_the_real_thing_choose")}</p>`;
  }
  if (tt.status === "done") {
    const { care, missing } = trialTotals(), s = tt.st, L = live ? tt.live : null;
    const seven = !!(L && L.days === 7);
    const ran = L ? L.moments.filter((x) => x.st !== "due") : [], met = ran.filter((x) => x.st === "done").length, nights = L ? ran.filter((x) => x.kind === "night").length : 2;
    const dec = tt.decision ? `<div class="ok"><p>${tt.decision === "yes" ? t("trial.view.you_are_going_ahead_with") : tt.decision === "other" ? t("trial.view.pick_another_breed_and_run") : t("trial.view.deciding_not_yet_is_a")}</p></div>` : "";
    return `<h2>${t("trial.view.trial_complete")}</h2><div class="card"><div class="row"><div class="puppy" style="width:84px">${puppy(pd, "happy")}</div><div class="grow"><h3>${(seven ? t("trial.view.seven_days_with_a", { name: esc(b.name) }) : t("trial.view.three_days_with_a", { name: esc(b.name) }))}</h3><p class="small">${missing ? t("trial.view.summary_unavailable") : t("trial.view.needs_met_for_of_waking", { care, v1: L ? t("trial.view.a_live_trial_on_the") : "" })}</p></div></div>
      ${missing ? "" : `<table>${L ? `<tr><td>${t("trial.view.moments_answered_on_time")}</td><td class="n">${t("trial.view.of", { met, length: ran.length })}</td></tr>` : ""}<tr><td>${t("trial.view.meals_given")}</td><td class="n">${s.feeds}</td></tr><tr><td>${t("trial.view.toilet_breaks")}</td><td class="n">${s.toilets}</td></tr><tr><td>${t("trial.view.games_and_walks")}</td><td class="n">${s.plays}</td></tr><tr><td>${t("trial.view.training_sessions")}</td><td class="n">${s.trains}</td></tr><tr><td>${t("trial.view.night_wakings_handled_well")}</td><td class="n">${t("trial.view.of_2", { nightOk: s.nightOk, nights })}</td></tr><tr><td>${t("trial.view.accidents_indoors")}</td><td class="n">${s.accidents}</td></tr><tr><td>${t("trial.view.things_chewed")}</td><td class="n">${s.chews}</td></tr><tr><td>${t("trial.view.hazards_handled_well")}</td><td class="n">${t("trial.view.of_3", { hazOk: s.hazOk, v1: s.hazOk + s.hazBad })}</td></tr></table>`}</div>
      ${sharesHtml()}
      ${L ? daysHtml() : ""}
      <div class="card"><h3>${(seven ? t("trial.view.what_seven_days_cost") : t("trial.view.what_three_days_cost"))}</h3>${Array.isArray(tt.ledger) ? ledgerHtml(true) : `<p>${t("trial.view.summary_unavailable")}</p>`}<p class="small">${t("trial.view.illustrative_figures", { v1: tt.insured ? t("trial.view.you_took_insurance") : t("trial.view.you_had_no_insurance") })}</p>${lifetimeHtml(b)}</div>
      ${L ? diaryHtml(true) : ""}
      <div class="card"><h3>${t("trial.view.do_you_still_want_this")}</h3><div class="stack"><button class="btn opt ${tt.decision === "yes" ? "sel" : ""}" data-dec="yes">${t("trial.view.yes_carry_on")}</button><button class="btn opt ${tt.decision === "other" ? "sel" : ""}" data-dec="other">${t("trial.view.try_another_breed")}</button><button class="btn opt ${tt.decision === "no" ? "sel" : ""}" data-dec="no">${t("trial.view.not_yet")}</button></div>${dec}</div>
      ${tt.decision === "yes" ? `<button class="btn" data-go="learn">${t("trial.view.go_to_the_lessons")}</button>` : tt.decision === "other" ? `<button class="btn" data-go="match">${t("trial.view.back_to_the_shortlist")}</button>` : ""}
      <button class="btn ghost" data-act="tsetup">${t("trial.view.run_the_trial_again")}</button>`;
  }
  /* The running trial has no heading on show: its h1 is for screen readers (one h1 per screen, docs/accessibility.md). */
  const today = `<h1 class="sr-only">${live ? t("trial.view.live_trial") : t("trial.view.quick_trial")}</h1>` + (live ? `<section class="card" id="today" aria-labelledby="today-h">${todayInner()}</section>` : "");
  if (tt.pending) {
    const ev = EVENTS.find((e) => e.id === tt.pending);
    const body = tt.result
      ? `<div class="${tt.result.good === false ? "alert" : "ok"}"><p><b>${tt.result.good === true ? t("trial.view.good_choice") : tt.result.good === false ? t("trial.view.that_went_badly") : t("trial.view.noted")}</b> ${esc(tt.result.text)}</p></div><button class="btn" data-act="evdone">${t("trial.view.carry_on")}</button>`
      : `<div class="stack">${ev.opts.map((o, i) => `<button class="btn opt" data-ev="${i}">${esc(o.label)}</button>`).join("")}</div>`;
    return `${today}<p class="small">${live ? t("trial.view.waiting_for_you") : t("trial.view.day", { day: tt.day, hour: hh(tt.hour) })}</p><div class="card"><div class="row"><div class="puppy" style="width:84px">${puppy(pd, "needy")}</div><h2 class="grow">${esc(ev.title)}</h2></div><p>${esc(ev.text())}</p>${body}</div>`;
  }
  const duty = shared() && !tt.away && !live ? `<div class="card"><div class="row"><h3 class="grow">${t("trial.view.on_duty")}</h3><p class="small">${t("trial.view.tap_to_hand_over")}</p></div><div class="seg">${S.house.people.map((n, i) => `<button class="btn opt ${i === S.house.duty ? "sel" : ""}" data-duty="${i}" aria-pressed="${i === S.house.duty}">${esc(who(i))}</button>`).join("")}</div></div>` : "";
  return `${today}<div class="card"><div class="scene" id="scene">${sceneHtml()}</div>${trayHtml()}<div class="row"><div class="grow"><div class="clock" id="live-clock">${clockText()}</div><p class="small" id="live-state">${t("trial.view.awake")}</p></div>
      ${live ? "" : `${pace().untimed ? "" : `<button class="btn ghost" data-act="pause">${tt.paused ? t("trial.view.resume") : t("trial.view.pause")}</button>`}${tt.paused || pace().untimed ? `<button class="btn ghost" data-act="step">${t("trial.view.next_hour")}</button>` : ""}`}</div>
      ${live ? "" : paceHtml("")}
      <div class="meters" id="live-meters">${metersHtml()}</div></div>
    ${live ? coverHtml(tt.live.cover) + remindHtml() : ""}
    ${handHtml()}
    ${duty}
    ${live ? daysHtml() + diaryHtml() : `<div class="card"><h3>${t("trial.view.what_just_happened")}</h3><div class="log" id="live-log">${tt.log.map((l, i) => i ? `<span>${esc(l)}</span>` : `<b>${esc(l)}</b>`).join("")}</div></div>`}
    <div class="card"><h3>${t("trial.view.cost_ledger")}</h3><div id="live-ledger">${ledgerHtml(false)}</div></div>
    <button class="btn ghost" data-act="tend">${live ? t("trial.view.end_the_live_trial_now") : t("trial.view.end_trial_early")}</button>`;
}
registerClick((d) => d.dec, (d, b, e) => {
  S.trial.decision = d.dec; save(); return render();
}, 210);
onAfterRender(() => { if (S.view === "trial") updateLive(); }, 20);

/* Its tick-box on the road is registered in features/screens.js (the Road is built before this module loads). */
