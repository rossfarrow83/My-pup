/* Spot the dodgy advert. */
import { onContent, plain } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { RENDER, noteLearning, registerAction, registerClick, registerRoadItem, whyLink } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { esc } from "../../core/ui.js";

export const AD = [];
onContent("game-advert", (c) => { AD.push(...c.items.map((x) => { const o = plain(x); delete o.id; return o; })); });
export function vAd() {
  const A = S.ad, flags = AD.filter((l) => l.flag).length;
  let res = "";
  if (A.checked) {
    const hit = AD.filter((l, i) => l.flag && A.picked.includes(i)).length, wrong = AD.filter((l, i) => !l.flag && A.picked.includes(i)).length;
    res = `<div class="${hit === flags && !wrong ? "ok" : "alert"}"><p><b>${t("games.advert.of_warning_signs_found", { hit, flags, v1: wrong ? t("games.advert.and_harmless_flagged", { count: wrong }) : "" })}</b></p></div>`;
  }
  return `<p class="small">${t("games.advert.exercise_getting_your_pet_safely")}</p><h1 class="h2">${t("games.advert.spot_the_dodgy_advert")}</h1><p class="lede">${A.checked ? t("games.advert.here_is_what_each_line") : t("games.advert.tap_every_line_that_should")}</p>${res}
    <div class="card"><p class="small">${t("games.advert.sample_advert_written_for_this")}</p><div class="stack">${AD.map((l, i) => { const on = A.picked.includes(i), cls = A.checked ? (l.flag ? "wrong" : "right") : on ? "sel" : ""; return `<button class="btn opt ${cls}" data-adline="${i}" aria-pressed="${on}" ${A.checked ? "disabled" : ""}>${esc(l.t)}${A.checked ? `<span class="why"><b>${on === l.flag ? (l.flag ? t("games.advert.warning_sign") : t("games.advert.fine")) : l.flag ? t("games.advert.warning_sign_missed") : t("games.advert.fine_flagged_by_mistake")}.</b> ${esc(l.why)}</span>` : ""}</button>`; }).join("")}</div>${A.checked ? [...new Set(AD.map((l, i) => (l.flag === A.picked.includes(i) ? "" : whyLink("advert:" + i))))].join("") : ""}</div>
    ${A.checked ? `<button class="btn ghost" data-act="adretry">${t("games.advert.try_again")}</button>` : `<button class="btn" data-act="adcheck">${t("games.advert.check_my_answers")}</button>`}<button class="btn ghost" data-act="lclose">${t("games.advert.back_to_lessons")}</button>`;
}
registerClick((d) => d.adline != null, (d, b, e) => {
  const A = S.ad, i = +d.adline; if (A.checked) return; A.picked = A.picked.includes(i) ? A.picked.filter((x) => x !== i) : A.picked.concat(i); save(); return render();
}, 260);
registerAction("adcheck", (d, b, e) => {
  const A = S.ad;
  A.checked = true; AD.forEach((l, i) => noteLearning("advert:" + i, l.flag === A.picked.includes(i))); if (AD.every((l, i) => l.flag === A.picked.includes(i))) A.best = true; if (!A.done) { A.done = true; addXp(4 * AD.filter((l, i) => l.flag && A.picked.includes(i)).length); } return RENDER;
});
registerAction("adretry", (d, b, e) => {
  const A = S.ad;
  A.checked = false; A.picked = []; return RENDER;
});

/* Its tick-box on the road (title: content/en/road.json roadItems). */
registerRoadItem("ad", { done: () => !!S.ad.done, attrs: 'data-lesson="ad"' });
