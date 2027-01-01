/* The Kitten tab: the kitten in its room, growing from 8 to 16 weeks as stops are done; what its body language
   means; care by drag and drop (litter tray, scratching post, wand toy, food, water, hiding box); tricks; the kitten
   trial; and the kitten games. Only with the cats flag and a kitten (it replaces the Puppy tab's view). */
import { onContent } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { onAfterRender, onBeforeRender, registerAction, registerClick, registerView } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $, ICON_LOCK, esc, fx } from "../../core/ui.js";
import { pupAgeChip, pupDog, pupWeeks } from "../puppy/growth.js";
import { lockedTricksLink } from "../puppy/room.js";
import { trickNeed } from "../puppy/tricks.js";
import { TRICKS_LOCKED, skillLevel } from "../skills.js";
import { kittenBody, kittenFace } from "./drawing.js";
import { catMode, catName } from "./species.js";
import { blockedHtml, gameBlocked, otherTabPlays } from "../tablock.js";
import { catDragging, catLive, catLiveAdvance, catTrayHtml, catTrayDrag, fixturesHtml, kW, vCatTrial } from "./trial.js";

/* Tricks a kitten can really learn with rewards, and when each unlocks (a skill level). Names: cat-kitten.json. */
const TRICK_RULES = { name: { pose: "tailup", sk: "play", lv: 1 }, touch: { pose: "sniff", sk: "play", lv: 2 }, carrier: { pose: "hide", sk: "health", lv: 1 }, sit: { pose: "sit", sk: "play", lv: 3 }, check: { pose: "loaf", sk: "health", lv: 2 } };
export const CAT_TRICKS = [];
/* Body language to learn: the pose and face drawn, and what it means (cats.room.sig_*). */
export const SIGNALS = [["slowblink", "loaf", "slowblink"], ["tailup", "tailup", "happy"], ["earsflat", "crouch", "earsflat"], ["puffed", "puffed", "hiss"], ["crouch", "crouch", "dilated"], ["lash", "lash", "stiff"]];
if (catMode) onContent("cat-kitten", (c) => { for (const x of c.tricks) if (TRICK_RULES[x.id]) CAT_TRICKS.push(Object.assign({ id: x.id, t: x.name, say: x.say }, TRICK_RULES[x.id])); });
const trickOn = (tk) => skillLevel(tk.sk) >= tk.lv;
if (catMode) TRICKS_LOCKED.list = () => CAT_TRICKS.filter((tk) => !trickOn(tk)).map((tk) => tk.t + ": " + trickNeed(tk));   /* on the Skill board */

/* Younger kittens race about and pounce; older ones sit and loaf. */
export const homePose = () => { const w = pupWeeks(); return w < 11 ? "pounce" : w < 14 ? "tailup" : "loaf"; };
const homeCls = () => (pupWeeks() < 11 ? "zoomies" : "");
let show = null, showT = null;
function homeHtml() {
  const on = CAT_TRICKS.filter(trickOn), sig = show && show.sig ? SIGNALS.find((s) => s[0] === show.sig) : null;
  const pose = show ? show.pose : homePose();
  return `<div class="card"><div class="row"><h1 class="h3 grow">${esc(catName())}</h1>${pupAgeChip()}</div>
    <div class="scene k-room" id="home-scene" style="--k-w:${kW()}px">${fixturesHtml()}<button class="dog cat ${show ? "" : homeCls()}" id="home-dog" data-act="kpet" style="left:46%;width:${kW()}px" aria-label="${t("cats.room.tap", { name: esc(catName()) })}">${kittenBody(pupDog(), pose)}</button></div>
    <p class="small" id="k-home-status" role="status" aria-live="polite">${show ? esc(show.text) : on.length ? t("cats.room.tap_for_trick", { name: esc(catName()) }) : t("cats.room.tricks_unlock")}</p>
    <div class="tricks" role="group" aria-label="${t("cats.room.tricks")}">${CAT_TRICKS.map((tk) => (trickOn(tk) ? `<button class="btn ghost" data-ktrick="${tk.id}">${esc(tk.t)}</button>` : `<button class="btn ghost" disabled aria-label="${t("cats.room.locked", { t: esc(tk.t), need: esc(trickNeed(tk)) })}">${ICON_LOCK}${esc(tk.t)}</button>`)).join("")}</div>
    ${lockedTricksLink(on.length < CAT_TRICKS.length)}
    <h3>${t("cats.room.care_title")}</h3>${catTrayHtml("khome-tray")}
    <h3>${t("cats.room.body_title")}</h3><p class="small">${t("cats.room.body_intro")}</p>
    <div class="signals" role="group" aria-label="${t("cats.room.body_title")}">${SIGNALS.map(([id, p, mood]) => `<button class="look sig ${sig && sig[0] === id ? "on" : ""}" data-ksig="${id}" aria-pressed="${!!(sig && sig[0] === id)}"><span class="sigpic">${kittenFace(pupDog(), mood)}</span><span>${t("cats.room.sig." + id)}</span></button>`).join("")}</div>
    ${sig ? `<div class="ok" id="k-sig-mean" role="status"><p><b>${t("cats.room.sig." + sig[0])}.</b> ${t("cats.room.mean." + sig[0])}</p></div>` : ""}</div>`;
}
function gamesHtml() {
  const G = S.cat.games, row = (title, d, attrs, chip) => `<li><span class="grow"><b>${title}</b><span class="small" style="display:block">${d}</span></span>${chip ? `<span class="chip good">${chip}</span>` : ""}<button class="btn ghost" ${attrs}>${t("cats.room.play")}</button></li>`;
  const best = (id) => (G[id] && G[id].done ? t("cats.room.best", { n: G[id].best, of: G[id].of }) : "");
  return `<div class="card" id="k-games"><h3>${t("cats.room.games")}</h3><ul class="items">
    ${row(t("cats.room.g_litter"), t("cats.room.g_litter_d"), 'data-lesson="cat-litter"', best("litter"))}
    ${row(t("cats.room.g_scratch"), t("cats.room.g_scratch_d"), 'data-lesson="cat-scratch"', best("scratch"))}
    ${row(t("cats.room.g_wand"), t("cats.room.g_wand_d"), 'data-lesson="cat-wand"', best("wand"))}
    ${row(t("cats.room.g_read"), t("cats.room.g_read_d"), 'data-lesson="cat-read"', best("read"))}
    ${row(t("cats.room.g_safe"), t("cats.room.g_safe_d"), 'data-lesson="snack"', S.snack.done ? t("cats.room.best_plain", { n: S.snack.best }) : "")}
    ${row(t("cats.room.g_ad"), t("cats.room.g_ad_d"), 'data-lesson="ad"', S.ad.done ? t("cats.room.done") : "")}</ul></div>`;
}
/* Another trial may take the trial's place (features/kitsim, the kitSim flag): full() for its own screens, body() for
   its set-up between the room and the games. Each returns "" to leave the kitten trial below as it is. */
export const TRIAL_SLOT = { full: () => "", body: () => "" };
export function vKitten() {
  const tt = S.cat.trial;
  /* a trial being played in another tab or window: say so, with "Play here instead" (features/tablock.js) */
  if (gameBlocked()) return blockedHtml();
  if (tt.status === "running") return vCatTrial();
  const full = TRIAL_SLOT.full();
  if (full) return full;
  return homeHtml() + (TRIAL_SLOT.body() || vCatTrial()) + gamesHtml();
}
/* Care outside a trial: the kitten shows what each thing is for. */
const CARE = { food: "eat", water: "sit", litter: "sit", post: "scratch", wand: "pounce", box: "hide" };
function careDemo(kind) {
  if (!CARE[kind]) return;
  clearTimeout(showT); show = { pose: CARE[kind], text: t("cats.room.care." + kind) }; fx("good");
  rerenderHome();
  showT = setTimeout(() => { show = null; rerenderHome(); }, 3500);
}
function rerenderHome() {
  if (S.view !== "trial" || S.cat.trial.status === "running") return;
  const d = $("#home-dog"), st = $("#k-home-status"); if (!d) return;
  d.className = "dog cat" + (show ? "" : " " + homeCls()); d.innerHTML = kittenBody(pupDog(), show ? show.pose : homePose());
  if (st) st.textContent = show ? show.text : "";
}
let trickI = 0;
function doTrick(tk) { clearTimeout(showT); show = { pose: tk.pose, text: t("cats.room.trick_done", { name: catName(), say: tk.say }) }; fx("good"); rerenderHome(); showT = setTimeout(() => { show = null; rerenderHome(); }, 2500); }

if (catMode) {
  /* S.cat is put right just before this (cats/state.js, the same order) */
  onBeforeRender(() => { if (S.cat.trial.status === "running" && catLive(S.cat.trial) && !otherTabPlays()) catLiveAdvance(Date.now()); }, 2);
  registerView("trial", vKitten, { tab: "trial" });
  registerAction("kpet", () => { const on = CAT_TRICKS.filter(trickOn); if (on.length) return doTrick(on[trickI++ % on.length]); const n = $("#home-dog"); if (n) { n.classList.remove("wiggle"); void n.offsetWidth; n.classList.add("wiggle"); } fx("tap"); });
  registerClick((d) => d.ktrick, (d) => { const tk = CAT_TRICKS.find((x) => x.id === d.ktrick); if (tk && trickOn(tk)) doTrick(tk); }, 40);
  registerClick((d) => d.ksig, (d) => { clearTimeout(showT); const s = SIGNALS.find((x) => x[0] === d.ksig); if (!s) return; show = { sig: s[0], pose: s[1], text: t("cats.room.sig." + s[0]) }; save(); const y = $("#view").scrollTop; render(); $("#view").scrollTop = y; const f = $(`[data-ksig="${s[0]}"]`); if (f) f.focus(); }, 41);
  registerClick((d) => d.kdo && S.cat && S.cat.trial.status !== "running", (d) => { if (!catDragging()) careDemo(d.kdo); }, 120);
  onAfterRender(() => { if (S.view === "trial" && S.cat && S.cat.trial.status !== "running") catTrayDrag("khome-tray", careDemo); }, 36);
}
