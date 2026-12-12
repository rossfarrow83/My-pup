/* Seasons and weekly challenges: the screens (seasons flag; docs/seasons.md). The "This week" card on the Road and in Me,
   the This week screen (the challenge, the seasons on now with their tips and quick checks, the streak and stickers),
   and the seasonal look: a data-season attribute on <html> while an event is on, which css/seasons.css uses for a thin
   accent and the card's icon. Decoration only: it carries no information, keeps the text colours, and the one animation
   (the fireworks icon's sparkle) runs only when the device does not ask for reduced motion. */
import { formatDate, t } from "../../core/i18n.js";
import { onAfterRender, onBeforeRender, registerClick, registerMeCard, registerView, whyLink } from "../../core/registry.js";
import { go, render, setHash } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $, esc, focusView, meHead } from "../../core/ui.js";
import { seeded } from "../../core/util.js";
import { MODULES } from "../learn/lessons.js";
import { loadSim, simLoadedOk, simPending } from "../simui/load.js";
import * as C from "./calendar.js";
import { SPECIES, activeEvents, answerQuick, challengeLesson, challengeOf, challengeStreakNow, eventOf, quickAllRight, quickAnswers, quickKey, retryQuick, ruleCount, scenarioOn, seasonsState, thisWeek, weekChallenge } from "./index.js";
registerMeCard("tw-me", "progress");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

/* ---------- Icons (decorative) ---------- */
const ICON = {
  fireworks: '<svg class="tw-icon" viewBox="0 0 40 40" aria-hidden="true" focusable="false"><g stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M20 6v7M20 27v7M6 20h7M27 20h7M10 10l5 5M25 25l5 5M30 10l-5 5M15 25l-5 5"/></g><circle class="tw-spark" cx="20" cy="20" r="3" fill="currentColor"/><circle class="tw-spark tw-spark2" cx="33" cy="6" r="2" fill="currentColor"/><circle class="tw-spark tw-spark3" cx="7" cy="33" r="2" fill="currentColor"/></svg>',
  christmas: '<svg class="tw-icon" viewBox="0 0 40 40" aria-hidden="true" focusable="false"><path d="M20 4 24 15 36 15 26 22 30 34 20 27 10 34 14 22 4 15 16 15Z" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/><circle cx="20" cy="20" r="3" fill="currentColor"/></svg>',
  summer: '<svg class="tw-icon" viewBox="0 0 40 40" aria-hidden="true" focusable="false"><circle cx="20" cy="20" r="7" fill="none" stroke="currentColor" stroke-width="2.5"/><g stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M20 4v5M20 31v5M4 20h5M31 20h5M8.7 8.7l3.5 3.5M27.8 27.8l3.5 3.5M31.3 8.7l-3.5 3.5M12.2 27.8l-3.5 3.5"/></g></svg>',
  week: '<svg class="tw-icon" viewBox="0 0 40 40" aria-hidden="true" focusable="false"><rect x="6" y="9" width="28" height="25" rx="4" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="M6 16h28M13 5v7M27 5v7" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><path d="M14 25l4 4 8-8" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};
const dateOf = (ymdStr, opts) => { const [y, m, d] = ymdStr.split("-").map(Number); return formatDate(new Date(y, m - 1, d), opts || { day: "numeric", month: "long" }); };
const lessonTitle = (n) => MODULES[n - 1] || "";
const lessonBtn = (n) => (n && lessonTitle(n) ? `<button class="btn ghost" data-lesson="${n}">${t("seasons.ch.lesson", { n, title: esc(lessonTitle(n)) })}</button>` : "");

/* ---------- The card on the Road and in Me ---------- */
function cardHtml(where) {
  const x = seasonsState(), ch = challengeOf(weekChallenge()), done = !!x.done[thisWeek()], evs = activeEvents();
  const lead = evs.length ? evs[0].season : "week";
  const seasons = evs.map((w) => { const e = eventOf(w.season); return e ? `<li>${t("seasons.card.in_season", { title: esc(e.title) })}</li>` : ""; }).join("");
  const id = where === "me" ? "tw-me" : "tw-card";
  const SK = challengeStreakNow();
  const extra = where === "me" ? `<p class="small">${t("seasons.streak.count", { count: SK.n })}. ${t("seasons.streak.state." + SK.state)}</p>` : "";
  return `<section class="card tw-card tw-${lead}" id="${id}" aria-labelledby="${id}-h"><div class="row"><span class="tw-badge">${ICON[lead] || ICON.week}</span><div class="grow">
    ${where === "me" ? meHead(t("seasons.me.title"), "", `id="${id}-h"`) : `<h2 class="h3" id="${id}-h">${t("seasons.card.title")}</h2>`}
    <ul class="tw-lines small"><li>${done ? t("seasons.card.challenge_done", { title: esc(ch ? ch.title : "") }) : t("seasons.card.challenge_todo", { title: esc(ch ? ch.title : "") })}</li>${seasons}</ul>${extra}</div></div>
    <button class="btn ghost" data-go="thisweek">${where === "me" ? t("seasons.me.open") : t("seasons.card.open")}</button></section>`;
}

/* ---------- The This week screen ---------- */
function vWeek() {
  const x = seasonsState(), week = thisWeek();
  return `<button class="btn ghost" data-go="road" style="align-self:flex-start">${t("road.back_to_the_road")}</button>
    <h1 class="h2" id="tw-h" tabindex="-1">${t("seasons.view.title")}</h1><p class="lede">${t("seasons.view.lede")}</p>
    <p class="small">${t("seasons.view.week_of", { date: esc(dateOf(C.weekStart(week), { weekday: "long", day: "numeric", month: "long" })) })}</p>
    ${challengeHtml(x)}
    ${activeEvents().map((w) => seasonHtml(w)).join("")}
    ${mineHtml(x)}
    <div class="card" id="tw-how"><details><summary>${t("seasons.how.title")}</summary><ul class="small rules-list">
      <li>${t("seasons.how.same")}</li><li>${t("seasons.how.pause")}</li><li>${t("seasons.how.cosmetic")}</li><li>${t("seasons.how.dates")}</li></ul></details></div>`;
}

function challengeHtml(x) {
  const id = weekChallenge(), ch = challengeOf(id); if (!ch) return "";
  const done = !!x.done[x.wk.no], cnt = ruleCount(id, x.wk), lesson = challengeLesson(ch);
  const fw = id === "fireworks-calm", useScenario = fw && scenarioOn();
  const rule = fw && !useScenario && SPECIES === "dog" ? ch.ruleQuick || ch.rule : ch.rule;
  const goBtn = {
    "food-perfect": `<button class="btn" data-lesson="snack">${t("seasons.ch.go.food-perfect")}</button>`,
    "advert-perfect": `<button class="btn" data-lesson="ad">${t("seasons.ch.go.advert-perfect")}</button>`,
    "daily-three": `<button class="btn" data-tw-daily="1">${t("seasons.ch.go.daily-three")}</button>`,
    "try-three": `<button class="btn" data-lesson="${lesson}">${t("seasons.ch.go.try-three", { n: lesson })}</button>`,
    "fireworks-calm": useScenario ? `<button class="btn" data-tw-scenario="fireworks">${t("seasons.ch.go.fireworks-calm")}</button>` : ""
  }[id];
  /* Out of season, the fireworks quick check sits with the challenge; in season it is with the fireworks tips. */
  const quick = fw && !activeEvents().some((w) => w.season === "fireworks") ? quickHtml("fireworks", true) : fw ? `<p class="small">${t("seasons.ch.quick_below")}</p>` : "";
  return `<section class="card tw-ch" id="tw-ch" aria-labelledby="tw-ch-h"><p class="kicker">${t("seasons.ch.heading")}</p><h2 class="h3" id="tw-ch-h">${esc(ch.title)}</h2>
    <p>${esc(rule)}</p>
    <p class="${done ? "ok" : "small"}" id="tw-ch-status"><b>${done ? t("seasons.ch.done") : t("seasons.ch.todo")}</b>${cnt && !done ? " " + t("seasons.ch.count", { count: cnt.have, need: cnt.need }) : ""}</p>
    ${done ? "" : goBtn || ""}${lessonBtn(lesson)}${quick}</section>`;
}

/* Practice links for each event: the practice room's scenarios (a puppy with the simulation) and the games. */
const PRACTISE = { fireworks: [["scenario", "fireworks"]], christmas: [["snack"], ["scenario", "visitorsChildren"]], summer: [["scenario", "carTravel"]] };
function practiseHtml(event) {
  const links = (PRACTISE[event] || []).filter(([k]) => k !== "scenario" || scenarioOn());
  if (!links.length) return "";
  const btn = ([k, id]) => (k === "scenario" ? `<button class="btn ghost" data-tw-scenario="${id}">${t("seasons.go." + id)}</button>` : `<button class="btn ghost" data-lesson="snack">${t("seasons.go.snack")}</button>`);
  return `<h3>${t("seasons.season.practise")}</h3>${links.map(btn).join("")}${links.some(([k]) => k === "scenario") ? `<p class="small">${t("seasons.season.scenario_note")}</p>` : ""}`;
}

function seasonHtml(w) {
  const e = eventOf(w.season); if (!e) return "";
  const intro = w.id === "bonfire" && e.introUk ? e.introUk : e.intro;
  return `<section class="card tw-season tw-${w.season}" id="tw-${w.season}" aria-labelledby="tw-${w.season}-h"><div class="row"><span class="tw-badge">${ICON[w.season]}</span><h2 class="h3 grow" id="tw-${w.season}-h">${esc(e.title)}</h2></div>
    <p>${esc(intro)}</p><p class="small tw-draft">${t("seasons.season.draft")}</p>
    <h3>${t("seasons.season.tips")}</h3><ul class="tw-tips">${e.cards.map((c) => `<li><b>${esc(c.title)}</b> ${esc(c.text)}</li>`).join("")}</ul>
    ${practiseHtml(w.season)}${quickHtml(w.season, false)}</section>`;
}

/* The quick check: three questions, answered once each; a wrong answer links to the lesson card that explains it
   ("Why?" with adaptive learning on, else the lesson). */
function quickHtml(event, forChallenge) {
  const e = eventOf(event); if (!e || !e.questions.length) return "";
  const A = quickAnswers(event), key = quickKey(event), all = quickAllRight(event), answered = e.questions.every((q) => A[q.id] != null);
  const qs = e.questions.map((q, qi) => {
    const r = seeded(q.id + key), order = q.opts.map((o, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const pick = A[q.id], has = pick != null, right = pick === q.a, n = lessonOfCard(q.card);
    const why = has && !right ? whyLink("season:" + q.id) || lessonBtn(n) : "";
    return `<li class="tw-q"><p id="tw-q-${q.id}"><b>${esc(q.q)}</b></p><div class="stack" role="group" aria-labelledby="tw-q-${q.id}">${order.map((oi) => `<button class="btn opt ${!has ? "" : oi === q.a ? "right" : oi === pick ? "wrong" : ""}" data-tw-q="${event}:${q.id}:${oi}" ${has ? "disabled" : ""}>${esc(q.opts[oi])}</button>`).join("")}</div>
      ${has ? `<div class="${right ? "ok" : "alert"}" id="tw-fb-${q.id}" tabindex="-1"><p><b>${right ? t("seasons.quick.right") : t("seasons.quick.not_quite")}</b> ${esc(q.why)}</p>${why}</div>` : ""}</li>`;
  }).join("");
  return `<div class="tw-quick" id="tw-quick-${event}"><h3>${t("seasons.quick.title")}</h3><p class="small">${forChallenge ? t("seasons.quick.lede_challenge") : t("seasons.quick.lede")}</p><ol class="tw-qs">${qs}</ol>
    ${all ? `<p class="ok"><b>${t("seasons.quick.all_right")}</b></p>` : answered ? `<button class="btn ghost" data-tw-retry="${event}">${t("seasons.quick.again")}</button>` : ""}</div>`;
}
const lessonOfCard = (card) => { const m = /^l(\d+)-/.exec(card || ""); return m ? +m[1] : 0; };

function mineHtml(x) {
  const SK = challengeStreakNow(), names = (s) => (s.kind === "challenge" ? (challengeOf(s.ref) || { title: s.ref }).title : (eventOf(s.ref) || { title: s.ref }).title);
  const label = (s) => s.kind === "challenge"
    ? t("seasons.stickers.week", { title: esc(names(s)), date: esc(dateOf(C.weekStart(+s.key.slice(1)))) })
    : t("seasons.stickers.season", { title: esc(names(s)), year: esc(s.key.replace(/^.*-(\d{4})$/, "$1")) });
  const list = x.stickers.slice().reverse();
  return `<section class="card" id="tw-mine" aria-labelledby="tw-mine-h"><h2 class="h3" id="tw-mine-h">${t("seasons.mine.title")}</h2>
    <p><b>${t("seasons.streak.count", { count: SK.n })}</b></p><p class="small" id="tw-streak">${t("seasons.streak.state." + SK.state)}</p>
    <h3>${t("seasons.stickers.title")}</h3>${list.length ? `<ul class="tw-stickers">${list.map((s) => `<li class="tw-sticker tw-${s.kind === "season" ? s.ref : "week"}">${ICON[s.kind === "season" ? s.ref : "week"] || ICON.week}<span>${label(s)}</span></li>`).join("")}</ul>` : `<p class="small">${t("seasons.stickers.none")}</p>`}</section>`;
}

registerView("thisweek", vWeek, { tab: "road" });

/* ---------- Clicks ---------- */
registerClick((d) => d.twQ != null, (d) => {
  const [event, qid, oi] = d.twQ.split(":");
  if (!answerQuick(event, qid, +oi)) return;
  render();
  const f = document.getElementById("tw-fb-" + qid); if (f) f.focus();
}, 140);
registerClick((d) => d.twRetry != null, (d) => {
  retryQuick(d.twRetry); render();
  const b = document.querySelector(`#tw-quick-${d.twRetry} [data-tw-q]`); if (b) b.focus();
}, 140);
/* The daily question is on the Road. */
registerClick((d) => d.twDaily != null, () => {
  go("road");
  const m = $("#streak-msg"), c = m && m.closest(".card");
  if (c) { c.scrollIntoView({ block: "start" }); const b = c.querySelector("[data-daily]:not([disabled])") || c.querySelector("h3"); if (b) { if (!b.matches("button")) b.setAttribute("tabindex", "-1"); b.focus({ preventScroll: true }); } }
}, 140);
/* A scenario in the practice room (simui/scenarios.js): opened as its own "Try" button does. A scenario that has not come
   up in a trial yet stays locked there; the practice room then shows the list, with the note on how it opens. */
registerClick((d) => d.twScenario != null, (d) => { openScenario(d.twScenario); }, 140);
async function openScenario(id) {
  /* Still loading (it loads after the first screen): the Puppy tab shows the loading state meanwhile, unless they move on. */
  if (simPending()) { go("trial"); if (!(await loadSim()) || S.view !== "trial") return; }
  if (!simLoadedOk) return go("trial");
  const [sc, pr] = await Promise.all([import("../simui/scenarios.js"), import("../simui/practice.js")]);
  const sim = S.sim; if (sim && sim.mode !== "live" && sim.phase === "play") sim.paused = true;
  pr.PR.on = true; S.view = "trial";
  sc.tryScenario(id);
  save(); render(); setHash("trial");
  const h = document.getElementById(sc.SC.run ? "sc-h" : "sim-scenarios-h");
  if (h) { h.scrollIntoView({ block: "start" }); h.focus({ preventScroll: true }); } else focusView();
}

/* ---------- The Road and Me ---------- */
onAfterRender(() => {
  const view = $("#view"); if (!view || !S) return;
  if (S.view === "road" && !$("#tw-card")) { const road = $("#road"); if (road) road.insertAdjacentHTML("beforebegin", cardHtml("road")); }
  if (S.view === "me" && !$("#tw-me")) { const at = $("#badges"); if (at) at.insertAdjacentHTML("beforebegin", cardHtml("me")); }
}, 53);

/* ---------- The seasonal look ---------- */
onBeforeRender(() => {
  const evs = activeEvents(), root = document.documentElement;
  if (evs.length) root.setAttribute("data-season", evs[0].season); else root.removeAttribute("data-season");
}, 26);
