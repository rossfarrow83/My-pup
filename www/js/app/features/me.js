/* The Me tab: puppy, plate, settings, start over. */
import { onContent } from "../core/content.js";
import { t } from "../core/i18n.js";
import { flipHtml } from "../core/mark.js";
import { RENDER, onInput, registerAction, registerMeCard, registerView, soundHtml } from "../core/registry.js";
import { updateTop } from "../core/router.js";
import { DEF, KEY, S, save, setS } from "../core/state.js";
import { APP_VERSION } from "../core/version.js";
import { esc, fx, meHead, meSubHead } from "../core/ui.js";
import { acctCard, cloudOn } from "./account.js";
import { badgeShelfHtml, rewardsNoteHtml } from "./badges.js";
import { certReady } from "./certificate.js";
import { houseHtml } from "./household.js";
import { languageHtml } from "./language.js";
import { localMeCard } from "./local.js";
import { BREEDS } from "./match.js";
import { placeHtml } from "./places.js";
import { meExtrasPup } from "./puppy/accessories.js";
import { dogBody } from "./puppy/drawing.js";
import { LOOKS } from "./puppy/growth.js";
import { stopsDone } from "./road.js";
import { shareHtml } from "./share.js";
import { skillBoardHtml } from "./skills.js";
import { isLive } from "./trial/quick.js";
import { liveCancel } from "./trial/reminders.js";

export const COHORT = [];
onContent("cohort", (c) => { COHORT.push(...c.items.map((x) => [x.name, x.points])); });

/* ---------- Me ---------- */
export function vMe() {
  const done = stopsDone(), passed = certReady();
  let rank = "";
  if (S.ranking) {
    const rows = COHORT.concat([[S.name || t("me.you"), S.xp, true]]).sort((a, b) => b[1] - a[1]);
    rank = `<table>${rows.map((r, i) => `<tr><td>${i + 1}. ${r[2] ? "<b>" + esc(r[0]) + ` ${t("me.you_2")}</b>` : esc(r[0])}</td><td class="n">${t("me.pts", { count: r[1] })}</td></tr>`).join("")}</table><p class="small">${t("me.sample_cohort_for_the_prototype")}</p>`;
  }
  return `<h1>${t("me.me")}</h1>
    <div class="card" id="me-pup-card">${meHead(t("me.your_puppy"))}<label for="me-pup">${t("me.name")}</label><input type="text" id="me-pup" value="${esc(S.pup.name)}" maxlength="20" placeholder="${t("me.no_name_yet")}" autocomplete="off">
      <p class="small" style="margin-top:4px"><b>${t("me.look")}</b></p><div class="looks" role="group" aria-label="${t("me.puppy_looks")}">${LOOKS.map((lk, i) => `<button class="look" data-look="${i}" aria-pressed="${S.pup.look === i}">${dogBody(Object.assign({}, BREEDS[0], lk, { label: lk.name }), "sit")}<span>${esc(lk.name)}</span></button>`).join("")}</div>
      ${S.pup.look >= 0 ? `<button class="btn ghost" data-look="-1">${t("me.use_the_breeds_own_coat")}</button>` : ""}${meExtrasPup()}</div>
    <div class="card" id="me-plate"><div class="row">${flipHtml(passed)}<div class="grow">${meHead(t("me.your_plate"))}<p class="small">${t("me.of_10_road_stops_done", { done, v1: passed ? t("me.passed_your_lplate_is_a_pplate") : t("me.finish_the_trial_and_pass") })}</p></div></div>
      <div class="progress" role="img" aria-label="${t("me.of_10_stops_done", { done })}"><i style="width:${done * 10}%"></i></div><button class="btn ghost" data-go="pass">${t("me.see_your_record")}</button></div>
    ${meExtras()}
    ${localMeCard()}
    ${houseHtml("me")}
    ${acctCard()}
    <div class="card" id="me-settings">${meHead(t("me.settings"))}${placeHtml().replace(/^<div class="card">|<\/div>$/g, "")}
      ${soundHtml("me") || `<div class="row"><div class="grow">${meSubHead(t("me.sound_and_vibration"))}<p class="small">${t("me.little_sounds_when_you_care")}</p></div><button class="btn ghost" data-act="sound" aria-pressed="${S.sound}">${S.sound ? t("me.on") : t("me.off")}</button></div>`}${languageHtml()}
      <div class="row"><div class="grow">${meSubHead(t("me.weekly_ranking"))}<p class="small">${t("me.optional_compare_effort_with_a")}</p></div><button class="btn ghost" data-act="rank">${S.ranking ? t("me.leave") : t("me.join")}</button></div>${rank}</div>
    <div class="card" id="me-start">${meHead(t("me.start_over"))}<button class="btn ghost" data-act="intro">${t("me.replay_the_intro")}</button><button class="btn ghost" data-act="reset">${t("me.start_again_from_scratch")}</button><p class="small">${t("me.replaying_the_intro_keeps_your")}</p></div>
    <p class="note">${(cloudOn() ? t("me.prototype_lesson_and_test_content_cloud") : t("me.prototype_lesson_and_test_content"))}</p>
    <p class="small sitelinks"><a href="join.html">${t("me.join_the_waitlist")}</a> · <a href="verify.html">${t("me.check_a_certificate")}</a> · <a href="privacy.html">${t("me.privacy")}</a> · <a href="terms.html">${t("me.terms")}</a> · <a href="support.html">${t("a11y.support")}</a></p>
    <p class="small" id="app-version">${t("me.version", { version: esc(APP_VERSION) })}</p>`;
}
export function meExtras() { return skillBoardHtml() + badgeShelfHtml() + shareHtml() + rewardsNoteHtml(); }
registerAction("rank", (d, b, e) => {
  S.ranking = !S.ranking; return RENDER;
});
registerAction("reset", (d, b, e) => {
  if (typeof window.confirm === "function" && !window.confirm(t("me.start_again_from_scratch_this"))) return; if (isLive(S.trial)) liveCancel(); try { localStorage.removeItem(KEY); } catch (err) { /* nothing stored */ } setS(DEF()); S.view = "intro"; S.road.seeded = true; return RENDER;
});
registerAction("sound", (d, b, e) => {
  S.sound = !S.sound; fx("good"); return RENDER;
});
registerView("me", vMe); /* its tab: features/screens.js */
/* Which part of Me each card belongs to (core/registry.js registerMeCard; used with the meGroups flag). "Start over"
   (#me-start) belongs to none: it stays last, outside the sections. */
registerMeCard("me-pup-card", "progress");
registerMeCard("me-plate", "progress");
registerMeCard("me-settings", "settings");
onInput("#me-pup", (el) => { S.pup.name = el.value.trim().slice(0, 20); updateTop(); save(); });
