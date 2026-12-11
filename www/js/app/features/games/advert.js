/* Spot the dodgy advert. */
import { onContent, plain } from "../../core/content.js";
import { RENDER, registerAction, registerClick, registerRoadItem } from "../../core/registry.js";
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
    res = `<div class="${hit === flags && !wrong ? "ok" : "alert"}"><p><b>${hit} of ${flags} warning signs found${wrong ? ", and " + wrong + " harmless " + (wrong === 1 ? "line" : "lines") + " flagged" : ""}.</b></p></div>`;
  }
  return `<p class="small">Exercise · Getting your pet safely and legally</p><h2>Spot the dodgy advert</h2><p class="lede">${A.checked ? "Here is what each line tells you." : "Tap every line that should worry you, then check your answers."}</p>${res}
    <div class="card"><p class="small">Sample advert, written for this exercise</p><div class="stack">${AD.map((l, i) => { const on = A.picked.includes(i), cls = A.checked ? (l.flag ? "wrong" : "right") : on ? "sel" : ""; return `<button class="btn opt ${cls}" data-adline="${i}" aria-pressed="${on}" ${A.checked ? "disabled" : ""}>${esc(l.t)}${A.checked ? `<span class="why"><b>${l.flag ? "Warning sign" : "Fine"}${on === l.flag ? "" : l.flag ? ", missed" : ", flagged by mistake"}.</b> ${esc(l.why)}</span>` : ""}</button>`; }).join("")}</div></div>
    ${A.checked ? `<button class="btn ghost" data-act="adretry">Try again</button>` : `<button class="btn" data-act="adcheck">Check my answers</button>`}<button class="btn ghost" data-act="lclose">Back to lessons</button>`;
}
registerClick((d) => d.adline != null, (d, b, e) => {
  const A = S.ad, i = +d.adline; if (A.checked) return; A.picked = A.picked.includes(i) ? A.picked.filter((x) => x !== i) : A.picked.concat(i); save(); return render();
}, 260);
registerAction("adcheck", (d, b, e) => {
  const A = S.ad;
  A.checked = true; if (AD.every((l, i) => l.flag === A.picked.includes(i))) A.best = true; if (!A.done) { A.done = true; addXp(4 * AD.filter((l, i) => l.flag && A.picked.includes(i)).length); } return RENDER;
});
registerAction("adretry", (d, b, e) => {
  const A = S.ad;
  A.checked = false; A.picked = []; return RENDER;
});

/* Its tick-box on the road (title: content/en/road.json roadItems). */
registerRoadItem("ad", { done: () => !!S.ad.done, attrs: 'data-lesson="ad"' });
