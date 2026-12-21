/* Hand-over to another phone: the trial travels inside a link, compressed. No server involved. */
import { plainText, t } from "../core/i18n.js";
import { RENDER, registerAction, registerClick, registerView } from "../core/registry.js";
import { go, render } from "../core/router.js";
import { baseUrl } from "../core/site.js";
import { S, addXp, save } from "../core/state.js";
import { cleanTrial, safeText } from "../core/untrusted.js";
import { $, esc } from "../core/ui.js";
import { b64u, unb64u } from "../core/util.js";
import { shared, who } from "./household.js";
import { BREEDS } from "./match.js";
import { JURIS } from "./places.js";
import { dogBody } from "./puppy/drawing.js";
import { hh, isLive, logLine } from "./trial/quick.js";
import { liveCancel } from "./trial/reminders.js";

export let incoming = null;
export async function packHand(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if (window.CompressionStream) { const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer()); return "z" + b64u(z); }
  return "j" + b64u(raw);
}
/* A real link is a few kilobytes. Anything much bigger, before or after unpacking, is refused (a small link can
   unpack to gigabytes). */
const MAX_LINK = 64 * 1024, MAX_UNPACKED = 512 * 1024;
export async function unpackHand(code) {
  if (code.length > MAX_LINK) throw new Error("too_big");
  let bytes = unb64u(code.slice(1));
  if (code[0] === "z") {
    const rd = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader(), parts = [];
    let n = 0;
    for (;;) {
      const { done, value } = await rd.read(); if (done) break;
      n += value.length; if (n > MAX_UNPACKED) { rd.cancel().catch(() => {}); throw new Error("too_big"); }
      parts.push(value);
    }
    bytes = new Uint8Array(n); let at = 0; for (const p of parts) { bytes.set(p, at); at += p.length; }
  }
  if (bytes.length > MAX_UNPACKED) throw new Error("too_big");
  return JSON.parse(new TextDecoder().decode(bytes));
}
export function validHand(d) {
  const t = d && d.trial;
  return !!(d && d.v === 1 && BREEDS.some((b) => b.id === d.breed) && Array.isArray(d.people) && d.people.length >= 2 && d.people.length <= 4 && d.people.every((n) => typeof n === "string" && n.length <= 20)
    && Number.isInteger(d.to) && d.to >= 0 && d.to < d.people.length && Number.isInteger(d.from) && t && t.mode !== "live" && ["running", "done"].includes(t.status) && Number.isInteger(t.day) && t.day >= 1 && t.day <= 3 && Number.isInteger(t.hour) && t.hour >= 0 && t.hour < 24 && t.m && Array.isArray(t.ledger) && Array.isArray(t.log));
}
export async function handOver(to) {
  const tt = S.trial, H = S.house; if (isLive(tt)) return;
  const trial = JSON.parse(JSON.stringify(tt)); trial.tr = null; trial.walk = null; trial.away = null; trial.log = trial.log.slice(0, 5);
  const code = await packHand({ v: 1, from: H.duty, to, breed: S.breed, people: H.people.map((n, i) => n.trim() || who(i)), nation: S.nation, trial });
  tt.paused = true; tt.away = { to, link: baseUrl() + "#take=" + code };
  logLine(t("handover.handed_over_to_s_phone", { to: who(to) })); save(); render();
  const url = tt.away.link;
  if (navigator.share) { try { await navigator.share({ title: plainText(t("handover.your_turn_with_the_puppy")), text: plainText(t("handover.has_handed_you_the_puppy", { duty: who(H.duty) })), url }); } catch (e) { /* closed the share sheet */ } }
}
export function handHtml() {
  const tt = S.trial;
  if (isLive(tt)) return shared() ? `<div class="card"><h3>${t("handover.hand_over_links")}</h3><p class="small">${t("handover.hand_over_links_only_work")}</p></div>` : "";
  if (tt.away) return `<div class="card"><h3>${t("handover.the_puppy_is_on_s", { v1: esc(who(tt.away.to)) })}</h3><p class="small">${t("handover.send_them_this_link_if")}</p><input type="text" readonly id="hand-link" value="${esc(tt.away.link)}" aria-label="${t("handover.hand_over_link")}"><div class="seg"><button class="btn" data-act="handcopy">${t("handover.copy_link")}</button><button class="btn ghost" data-act="handback">${t("handover.take_it_back_here")}</button></div><p class="small" id="hand-status"></p></div>`;
  if (!shared() || tt.status !== "running") return "";
  const others = S.house.people.map((n, i) => i).filter((i) => i !== S.house.duty);
  return `<div class="card"><h3>${t("handover.hand_over_to_another_phone")}</h3><p class="small">${t("handover.pass_the_puppy_to_someone")}</p><div class="seg">${others.map((i) => `<button class="btn ghost" data-handto="${i}">${t("handover.to", { v1: esc(who(i)) })}</button>`).join("")}</div></div>`;
}
export function vTake() {
  const d = incoming;
  if (d === undefined) return `<h1 class="h2">${t("handover.opening_the_hand_over_link")}</h1>`;
  if (!d) return `<h1 class="h2">${t("handover.hand_over_link")}</h1><div class="alert"><p>${t("handover.this_hand_over_link_could")}</p></div><button class="btn" data-go="road">${t("handover.go_to_the_start")}</button>`;
  const b = BREEDS.find((x) => x.id === d.breed), mine = S.trial.status === "running";
  return `<h1 class="h2">${t("handover.your_turn_with_the_puppy_2")}</h1><div class="card stage"><div class="puppy" style="width:150px">${dogBody(b, "sit")}</div><p>${t("handover.someone_handed_you_the_puppy", { who: esc(d.people[d.from] || t("handover.someone")), name: esc(b.name), day: d.trial.day, hour: hh(d.trial.hour) })}</p></div>
    <div class="card"><h3>${t("handover.who_are_you")}</h3><div class="seg">${d.people.map((n, i) => `<button class="btn opt ${i === (incoming.pick != null ? incoming.pick : d.to) ? "sel" : ""}" data-takeas="${i}">${esc(n)}</button>`).join("")}</div></div>
    ${mine ? `<p class="note">${isLive(S.trial) ? t("handover.this_replaces_the_live_trial") : t("handover.this_replaces_the_trial_already")}</p>` : ""}
    <button class="btn" data-act="take">${t("handover.take_over_the_puppy")}</button><button class="btn ghost" data-act="takeno">${t("handover.not_now")}</button>`;
}
export function takeOver() {
  const d = incoming; if (!d) return;
  const me = d.pick != null ? d.pick : d.to;
  if (isLive(S.trial)) liveCancel();
  /* Everything in the link was written by whoever made it: cleaned before it is kept (core/untrusted.js). */
  S.breed = d.breed; S.house.people = d.people.map(safeText); S.house.duty = me; if (JURIS.some((j) => j.id === d.nation)) S.nation = d.nation;
  S.trial = cleanTrial(d.trial); S.trial.mode = "quick"; S.trial.live = null; S.trial.paused = false; S.trial.away = null; S.trial.tr = null; S.trial.walk = null;
  logLine(t("handover.took_over_on_their_own", { v1: S.house.people[me] }));
  incoming = null; addXp(5); save();
  try { history.replaceState(null, "", "#trial"); } catch (e) { /* ignore */ }
  go("trial");
}
registerClick((d) => d.handto != null, (d, b, e) => {
  handOver(+d.handto); return;
}, 160);
registerClick((d) => d.takeas != null, (d, b, e) => {
  if (incoming) incoming.pick = +d.takeas; return render();
}, 170);
registerAction("handback", (d, b, e) => {
  const tt = S.trial;
  tt.away = null; logLine(t("handover.took_the_puppy_back_on")); return RENDER;
});
registerAction("handcopy", (d, b, e) => {
  const tt = S.trial;
  { const v = tt.away && tt.away.link, st = $("#hand-status"); try { navigator.clipboard.writeText(plainText(v)).then(() => { st.textContent = t("handover.copied_send_it_in_a"); }, () => { st.textContent = t("handover.select_the_link_above_and"); }); } catch (err) { st.textContent = t("handover.select_the_link_above_and"); } return; }
});
registerAction("take", (d, b, e) => {
  return takeOver();
});
registerAction("takeno", (d, b, e) => {
  incoming = null; try { history.replaceState(null, "", "#road"); } catch (err) { /* ignore */ } return go("road");
});
registerView("take", vTake); /* its tab: features/screens.js */
/* Other modules cannot assign to an imported binding, so they call these. */
export function setIncoming(v) { incoming = v; }
