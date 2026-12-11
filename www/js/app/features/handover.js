/* Hand-over to another phone: the trial travels inside a link, compressed. No server involved. */
import { RENDER, registerAction, registerClick, registerView } from "../core/registry.js";
import { go, render } from "../core/router.js";
import { baseUrl } from "../core/site.js";
import { S, addXp, merge, newTrial, save } from "../core/state.js";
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
export async function unpackHand(code) {
  let bytes = unb64u(code.slice(1));
  if (code[0] === "z") bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  return JSON.parse(new TextDecoder().decode(bytes));
}
export function validHand(d) {
  const t = d && d.trial;
  return !!(d && d.v === 1 && BREEDS.some((b) => b.id === d.breed) && Array.isArray(d.people) && d.people.length >= 2 && d.people.length <= 4 && d.people.every((n) => typeof n === "string" && n.length <= 20)
    && Number.isInteger(d.to) && d.to >= 0 && d.to < d.people.length && Number.isInteger(d.from) && t && t.mode !== "live" && ["running", "done"].includes(t.status) && Number.isInteger(t.day) && t.day >= 1 && t.day <= 3 && Number.isInteger(t.hour) && t.hour >= 0 && t.hour < 24 && t.m && Array.isArray(t.ledger) && Array.isArray(t.log));
}
export async function handOver(to) {
  const t = S.trial, H = S.house; if (isLive(t)) return;
  const trial = JSON.parse(JSON.stringify(t)); trial.tr = null; trial.walk = null; trial.away = null; trial.log = trial.log.slice(0, 5);
  const code = await packHand({ v: 1, from: H.duty, to, breed: S.breed, people: H.people.map((n, i) => n.trim() || who(i)), nation: S.nation, trial });
  t.paused = true; t.away = { to, link: baseUrl() + "#take=" + code };
  logLine("Handed over to " + who(to) + "’s phone."); save(); render();
  const url = t.away.link;
  if (navigator.share) { try { await navigator.share({ title: "Trial Run: your turn with the puppy", text: who(H.duty) + " has handed you the puppy. Open this on your phone to take over.", url }); } catch (e) { /* closed the share sheet */ } }
}
export function handHtml() {
  const t = S.trial;
  if (isLive(t)) return shared() ? `<div class="card"><h3>Hand-over links</h3><p class="small">Hand-over links only work in the quick trial. A live trial runs on this phone’s clock and reminders, so it stays on this phone. Share the work with “Who covers what”, and pass the phone over when the next person’s moments come up.</p></div>` : "";
  if (t.away) return `<div class="card"><h3>The puppy is on ${esc(who(t.away.to))}’s phone</h3><p class="small">Send them this link if you have not already. When they hand the puppy back, open the link they send you.</p><input type="text" readonly id="hand-link" value="${esc(t.away.link)}" aria-label="Hand-over link"><div class="seg"><button class="btn" data-act="handcopy">Copy link</button><button class="btn ghost" data-act="handback">Take it back here</button></div><p class="small" id="hand-status"></p></div>`;
  if (!shared() || t.status !== "running") return "";
  const others = S.house.people.map((n, i) => i).filter((i) => i !== S.house.duty);
  return `<div class="card"><h3>Hand over to another phone</h3><p class="small">Pass the puppy to someone else’s phone with a link. They carry on from this hour, then hand it back the same way.</p><div class="seg">${others.map((i) => `<button class="btn ghost" data-handto="${i}">To ${esc(who(i))}</button>`).join("")}</div></div>`;
}
export function vTake() {
  const d = incoming;
  if (d === undefined) return `<h2>Opening the hand-over link…</h2>`;
  if (!d) return `<h2>Hand-over link</h2><div class="alert"><p>This hand-over link could not be read. Ask for a fresh one.</p></div><button class="btn" data-go="road">Go to the start</button>`;
  const b = BREEDS.find((x) => x.id === d.breed), mine = S.trial.status === "running";
  return `<h2>Your turn with the puppy</h2><div class="card stage"><div class="puppy" style="width:150px">${dogBody(b, "sit")}</div><p><b>${esc(d.people[d.from] || "Someone")}</b> has handed you the ${esc(b.name)} puppy. It is day ${d.trial.day}, ${hh(d.trial.hour)}.</p></div>
    <div class="card"><h3>Who are you?</h3><div class="seg">${d.people.map((n, i) => `<button class="btn opt ${i === (incoming.pick != null ? incoming.pick : d.to) ? "sel" : ""}" data-takeas="${i}">${esc(n)}</button>`).join("")}</div></div>
    ${mine ? `<p class="note">${isLive(S.trial) ? "This replaces the live trial running on this phone, and cancels its reminders." : "This replaces the trial already running on this phone."}</p>` : ""}
    <button class="btn" data-act="take">Take over the puppy</button><button class="btn ghost" data-act="takeno">Not now</button>`;
}
export function takeOver() {
  const d = incoming; if (!d) return;
  const me = d.pick != null ? d.pick : d.to;
  if (isLive(S.trial)) liveCancel();
  S.breed = d.breed; S.house.people = d.people.slice(); S.house.duty = me; if (JURIS.some((j) => j.id === d.nation)) S.nation = d.nation;
  S.trial = merge(newTrial(), d.trial); S.trial.mode = "quick"; S.trial.live = null; S.trial.paused = false; S.trial.away = null; S.trial.tr = null; S.trial.walk = null;
  logLine(d.people[me] + " took over on their own phone.");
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
  const t = S.trial;
  t.away = null; logLine("Took the puppy back on this phone."); return RENDER;
});
registerAction("handcopy", (d, b, e) => {
  const t = S.trial;
  { const v = t.away && t.away.link, st = $("#hand-status"); try { navigator.clipboard.writeText(v).then(() => { st.textContent = "Copied. Send it in a message."; }, () => { st.textContent = "Select the link above and copy it."; }); } catch (err) { st.textContent = "Select the link above and copy it."; } return; }
});
registerAction("take", (d, b, e) => {
  return takeOver();
});
registerAction("takeno", (d, b, e) => {
  incoming = null; try { history.replaceState(null, "", "#road"); } catch (err) { /* ignore */ } return go("road");
});
registerView("take", vTake, { tab: "trial" });
/* Other modules cannot assign to an imported binding, so they call these. */
export function setIncoming(v) { incoming = v; }
