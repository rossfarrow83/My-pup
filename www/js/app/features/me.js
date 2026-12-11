/* The Me tab: puppy, plate, settings, start over. */
import { onContent } from "../core/content.js";
import { flipHtml } from "../core/mark.js";
import { RENDER, onInput, registerAction, registerView } from "../core/registry.js";
import { updateTop } from "../core/router.js";
import { DEF, KEY, S, save, setS } from "../core/state.js";
import { esc, fx } from "../core/ui.js";
import { acctCard, cloudOn } from "./account.js";
import { badgeShelfHtml, rewardsNoteHtml } from "./badges.js";
import { certReady } from "./certificate.js";
import { houseHtml } from "./household.js";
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
    const rows = COHORT.concat([[S.name || "You", S.xp, true]]).sort((a, b) => b[1] - a[1]);
    rank = `<table>${rows.map((r, i) => `<tr><td>${i + 1}. ${r[2] ? "<b>" + esc(r[0]) + " (you)</b>" : esc(r[0])}</td><td class="n">${r[1]} pts</td></tr>`).join("")}</table><p class="small">Sample cohort for the prototype. Points come from effort, not test scores.</p>`;
  }
  return `<h1>Me</h1>
    <div class="card"><h3>Your puppy</h3><label for="me-pup">Name</label><input type="text" id="me-pup" value="${esc(S.pup.name)}" maxlength="20" placeholder="No name yet" autocomplete="off">
      <p class="small" style="margin-top:4px"><b>Look</b></p><div class="looks" role="group" aria-label="Puppy looks">${LOOKS.map((lk, i) => `<button class="look" data-look="${i}" aria-pressed="${S.pup.look === i}">${dogBody(Object.assign({}, BREEDS[0], lk, { label: lk.name }), "sit")}<span>${esc(lk.name)}</span></button>`).join("")}</div>
      ${S.pup.look >= 0 ? `<button class="btn ghost" data-look="-1">Use the breed’s own coat</button>` : ""}${meExtrasPup()}</div>
    <div class="card"><div class="row">${flipHtml(passed)}<div class="grow"><h3>Your plate</h3><p class="small">${done} of 10 road stops done. ${passed ? "Passed: your L-plate is a P-plate." : "Finish the trial and pass all three parts of the test to turn your L-plate into a P-plate."}</p></div></div>
      <div class="progress" role="img" aria-label="${done} of 10 stops done"><i style="width:${done * 10}%"></i></div><button class="btn ghost" data-go="pass">See your record</button></div>
    ${meExtras()}
    ${localMeCard()}
    ${houseHtml()}
    ${acctCard()}
    <div class="card"><h3>Settings</h3>${placeHtml().replace(/^<div class="card">|<\/div>$/g, "")}
      <div class="row"><div class="grow"><h3>Sound and vibration</h3><p class="small">Little sounds when you care for the puppy, and a buzz on your phone when something happens.</p></div><button class="btn ghost" data-act="sound" aria-pressed="${S.sound}">${S.sound ? "On" : "Off"}</button></div>
      <div class="row"><div class="grow"><h3>Weekly ranking</h3><p class="small">Optional. Compare effort with a small group.</p></div><button class="btn ghost" data-act="rank">${S.ranking ? "Leave" : "Join"}</button></div>${rank}</div>
    <div class="card"><h3>Start over</h3><button class="btn ghost" data-act="intro">Replay the intro</button><button class="btn ghost" data-act="reset">Start again from scratch</button><p class="small">Replaying the intro keeps your progress. Starting again clears everything on this phone.</p></div>
    <p class="note">Prototype. Lesson and test content is a draft and has not been reviewed by a vet. Costs are illustrative. Progress is kept in this browser only${cloudOn() ? ", unless you sign in" : ""}.</p>
    <p class="small sitelinks"><a href="join.html">Join the waitlist</a> · <a href="verify.html">Check a certificate</a> · <a href="privacy.html">Privacy</a> · <a href="terms.html">Terms</a></p>`;
}
export function meExtras() { return skillBoardHtml() + badgeShelfHtml() + shareHtml() + rewardsNoteHtml(); }
registerAction("rank", (d, b, e) => {
  S.ranking = !S.ranking; return RENDER;
});
registerAction("reset", (d, b, e) => {
  if (typeof window.confirm === "function" && !window.confirm("Start again from scratch? This clears your puppy and all progress on this phone.")) return; if (isLive(S.trial)) liveCancel(); try { localStorage.removeItem(KEY); } catch (err) { /* nothing stored */ } setS(DEF()); S.view = "intro"; S.road.seeded = true; return RENDER;
});
registerAction("sound", (d, b, e) => {
  S.sound = !S.sound; fx("good"); return RENDER;
});
registerView("me", vMe, { tab: "me" });
onInput("#me-pup", (el) => { S.pup.name = el.value.trim().slice(0, 20); updateTop(); save(); });
