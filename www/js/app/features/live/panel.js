/* Live households on screen: the household panel on the Trial screen (who is online, whose duty it is now, the rota
   and swap requests, who did what) and the reminders card in Me. liveHouseholds flag only; see features/live/sync.js.
   The panels are added after each render, next to the existing household cards, so the trial screens themselves are
   unchanged. */
import { t } from "../../core/i18n.js";
import { RENDER, onAfterRender, onChange, registerAction, registerClick } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { $, esc } from "../../core/ui.js";
import { hm } from "../../core/util.js";
import { catMode } from "../cats/species.js";
import { PUSH, pushHtml } from "./push.js";
import { LH_GROUPS, LH, LH_ON, RT, lhExt, lhHost, lhAnswerSwap, lhAskSwap, lhCancelSwap, lhEligible, lhMembers, lhIsOwner, lhJoin, lhLinked, lhMe, lhName, lhPart, lhSetCover, setLhPaint, setLhShare, lhShare } from "./sync.js";

const statusChip = () => {
  const n = LH.queue.length;
  if (RT.status === "live") return `<span class="chip good">${t("live.status.live")}</span>`;
  if (RT.status === "connecting" || RT.status === "idle") return `<span class="chip">${t("live.status.connecting")}</span>`;
  return `<span class="chip warn">${n ? t("live.status.waiting", { n }) : RT.status === "offline" ? t("live.status.offline") : t("live.status.not_live")}</span>`;
};
const msgHtml = () => `<p class="small" id="lh-msg" role="status" aria-live="polite">${esc(RT.msg || "")}</p>`;

/* One line of the "who did what" timeline. */
export function lhLineText(e) {
  const p = e.payload || {}, who = lhName(e.actor);
  switch (e.kind) {
    case "start": return t("live.line.start", { name: who });
    case "moment": { const k = String(e.moment || "").replace(/^\d{4}-\d{2}-\d{2}-/, ""); return t("live.line.moment", { name: who, label: lhHost().label(k) }); }
    case "cover": return t("live.line.cover", { name: who, to: lhName(p.to), part: lhPart(p.grp).toLowerCase() });
    case "swap_request": return p.to ? t("live.line.swap_ask_one", { name: who, to: lhName(p.to), part: lhPart(p.grp).toLowerCase() }) : t("live.line.swap_ask", { name: who, part: lhPart(p.grp).toLowerCase() });
    case "swap_answer": return p.accept ? t("live.line.swap_yes", { name: who, part: lhPart(p.grp).toLowerCase() }) : t("live.line.swap_no", { name: who, part: lhPart(p.grp).toLowerCase() });
    case "swap_cancel": return t("live.line.swap_cancel", { name: who, part: lhPart(p.grp).toLowerCase() });
    case "end": return t("live.line.end", { name: who });
    default: return lhExt.line ? lhExt.line(e) : "";
  }
}

function sharedHtml() {
  const H = lhHost(), running = H.running(), me = LH.me;
  const seen = new Set(), on = RT.online.filter((p) => !seen.has(p.uid) && seen.add(p.uid)).map((p) => (p.uid === me ? t("live.you") : lhName(p.uid)));
  const now = running ? H.dutyNow() : -1, nowName = now >= 0 ? (now === lhMe() ? t("live.you") : esc(S.house.people[now] || t("live.someone"))) : "";
  const rota = LH_GROUPS.map((g) => {
    const uid = LH.cover[g], mine = uid === me, sw = LH.swaps.find((s) => s.grp === g);
    let act = "";
    if (sw && sw.from === me) act = `<span class="small">${sw.to ? t("live.rota.asked_one", { name: esc(lhName(sw.to)) }) : t("live.rota.asked")}</span> <button class="btn ghost" data-lhcancel="${esc(sw.id)}">${t("live.rota.take_back")}</button>`;
    else if (sw && (!sw.to || sw.to === me)) act = `<span class="small">${t("live.rota.can_you", { name: esc(lhName(sw.from)) })}</span> <button class="btn ghost" data-lhans="${esc(sw.id)}" data-yes="1">${t("live.rota.yes")}</button><button class="btn ghost" data-lhans="${esc(sw.id)}" data-yes="0">${t("live.rota.no")}</button>`;
    else if (sw) act = `<span class="small">${t("live.rota.asked_other", { name: esc(lhName(sw.from)), to: esc(lhName(sw.to)) })}</span>`;
    else if (mine && running && LH.members.length > 1) act = `<button class="btn ghost" data-lhswap="${g}">${t("live.rota.ask_swap")}</button>`;
    /* a swap's note and its buttons go on their own line under the label (.rota .acts in trial.css) */
    return `<li><span class="lb"><b>${esc(lhPart(g))}</b> · ${mine ? t("live.you") : esc(lhName(uid))}</span>${act ? `<span${sw ? ' class="acts"' : ""}>${act}</span>` : ""}</li>`;
  }).join("");
  const lines = LH.timeline.slice(0, 8).map((e) => { const s = lhLineText(e); return s ? `<li><time>${hm(e.at)}</time><span>${esc(s)}</span></li>` : ""; }).join("");
  return `<div class="card" id="lh-panel"><div class="row"><h3 class="grow">${t("live.panel.title")}</h3>${statusChip()}</div>
    <p class="small">${on.length ? t("live.panel.online", { names: on.map(esc).join(", ") }) : t("live.panel.nobody_online")}</p>
    ${running && nowName ? `<p><b>${t("live.panel.on_duty_now", { name: nowName })}</b></p>` : ""}
    <h3>${t("live.rota.title")}</h3><ul class="mlist rota">${rota}</ul>
    ${LH.queue.length ? `<p class="small">${t("live.panel.queued", { n: LH.queue.length })}</p>` : ""}
    <h3>${t("live.panel.who_did_what")}</h3>${lines ? `<ul class="diary">${lines}</ul>` : `<p class="small">${t("live.panel.nothing_yet")}</p>`}
    <p class="small">${t("live.panel.privacy")}</p>
    ${RT.status !== "live" ? `<p class="small">${t("live.panel.sync_later")}</p>` : ""}${msgHtml()}</div>`;
}

/* The household panel for the Trial screen, or "" when there is nothing to say. */
export function lhTrialPanel() {
  if (!lhEligible()) return "";
  const H = lhHost(), srv = RT.server && RT.server.trial;
  if (lhLinked()) return sharedHtml();
  /* The household's trial is a kitten's and this phone has a puppy, or the other way round: say how to join. */
  const cat = !!(srv && srv.config && srv.config.species === "cat");
  if (srv && srv.status === "running" && cat !== catMode) {
    return `<div class="card" id="lh-panel"><h3>${t("live.join.title")}</h3><p class="small">${cat ? t("live.join.other_kitten", { name: esc(lhName(srv.started_by)) }) : t("live.join.other_puppy", { name: esc(lhName(srv.started_by)) })}</p>${msgHtml()}</div>`;
  }
  if (srv && srv.status === "running") {
    const mine = H.running();
    return `<div class="card" id="lh-panel"><h3>${t("live.join.title")}</h3><p class="small">${t("live.join.text", { name: esc(lhName(srv.started_by)) })}</p>
      ${mine ? `<p class="note">${t("live.join.replaces")}</p>` : ""}<button class="btn" data-act="lhjoin">${t("live.join.button")}</button>${msgHtml()}</div>`;
  }
  if (RT.status === "fallback" || RT.status === "offline") {
    return `<div class="card" id="lh-panel"><div class="row"><h3 class="grow">${t("live.fallback.title")}</h3>${statusChip()}</div><p class="small">${H.kind === "trial" ? t("live.fallback.text_handover") : t("live.fallback.text")}</p>${msgHtml()}</div>`;
  }
  const names = lhMembers().map((m) => m.name || t("live.someone"));
  if (H.running() && RT.status === "live") {
    return `<div class="card" id="lh-panel"><h3>${t("live.share.title")}</h3><p class="small">${t("live.share.text", { names: esc(names.join(", ")) })}</p><button class="btn ghost" data-act="lhshare">${t("live.share.button")}</button>${msgHtml()}</div>`;
  }
  if (H.setupLive()) {
    const same = names.length === S.house.people.length && names.every((n, i) => n.toLowerCase() === String(S.house.people[i] || "").trim().toLowerCase());
    return `<div class="card" id="lh-panel"><h3>${t("live.share.title")}</h3>
      <div class="seg" role="group" aria-label="${t("live.share.title")}"><button class="btn opt ${LH.share ? "sel" : ""}" data-act="lhshareon" aria-pressed="${LH.share}">${t("live.share.on")}</button><button class="btn opt ${LH.share ? "" : "sel"}" data-act="lhshareoff" aria-pressed="${!LH.share}">${t("live.share.off")}</button></div>
      <p class="small">${LH.share ? t("live.share.setup_on", { names: esc(names.join(", ")) }) : t("live.share.setup_off")}</p>
      ${LH.share && !same ? `<button class="btn ghost" data-act="lhnames">${t("live.share.use_names")}</button>` : ""}${msgHtml()}</div>`;
  }
  return "";
}

/* Puts the panel in place after a render: under the Today panel in a running live trial, otherwise above the start
   button, otherwise at the end of the screen. Also routes the rota selectors through the server when shared. */
function place() {
  const old = $("#lh-panel"); if (old) old.remove();
  if (S.view === "me") { placeMe(); return; }
  if (S.view !== "trial") return;
  const html = lhTrialPanel(); if (!html) return;
  const today = $("#today") || $("#view .sim-today"), start = $('#view [data-act="tstart"]') || $('#view [data-sim="start"]'), hand = $("#view .card #hand-link"), view = $("#view");
  if (today) today.insertAdjacentHTML("afterend", html);
  else if (start) start.insertAdjacentHTML("beforebegin", html);
  else if (hand) hand.closest(".card").insertAdjacentHTML("beforebegin", html);
  else if (view && !lhHost().busy()) view.insertAdjacentHTML("beforeend", html);
  if (lhLinked()) {
    document.querySelectorAll("#view select[data-cover], #view select[data-kcover]").forEach((sel) => {
      const g = sel.dataset.cover || sel.dataset.kcover, may = lhIsOwner() || LH.cover[g] === LH.me;
      sel.removeAttribute("data-cover"); sel.removeAttribute("data-kcover"); sel.setAttribute("data-lhcover", g); sel.disabled = !may || (RT.status !== "live" && !lhExt.offline);
    });
  }
}
function placeMe() {
  const old = $("#lh-push"); if (old) old.remove();
  if (!lhEligible()) return;
  const anchor = $("#acct"); if (!anchor) return;
  anchor.insertAdjacentHTML("afterend", pushHtml());
}
/* Redraws just the panel (presence and the queue change often). */
function lhPaint() {
  if (S.view === "trial") { const p = $("#lh-panel"), html = lhTrialPanel(); if (p && html) p.outerHTML = html; else if (!p && html) place(); }
  if (S.view === "me" && PUSH.loaded) placeMe();
}

if (LH_ON) {
  setLhPaint(lhPaint);
  onAfterRender(place, 510);
  registerAction("lhjoin", () => {
    if (lhHost().running() && typeof window.confirm === "function" && !window.confirm(t("live.join.confirm"))) return;
    lhJoin().then((ok) => { if (ok) render(); });
  });
  registerAction("lhshare", () => { lhShare(); });
  registerAction("lhshareon", () => { setLhShare(true); return RENDER; });
  registerAction("lhshareoff", () => { setLhShare(false); return RENDER; });
  registerAction("lhnames", () => {
    const m = lhMembers(); if (!m.length) return;
    S.house.people = m.map((x) => x.name || t("live.someone")); S.house.duty = Math.max(0, m.findIndex((x) => x.is_me));
    for (const g in S.liveSetup.cover) if (S.house.people[S.liveSetup.cover[g]] == null) S.liveSetup.cover[g] = 0;
    return RENDER;
  });
  registerClick((d) => d.lhswap != null, (d) => { if (LH_GROUPS.includes(d.lhswap)) lhAskSwap(d.lhswap, null); });
  registerClick((d) => d.lhans != null, (d) => { lhAnswerSwap(d.lhans, d.yes === "1"); });
  registerClick((d) => d.lhcancel != null, (d) => { lhCancelSwap(d.lhcancel); });
  onChange("[data-lhcover]", (el) => {
    const g = el.dataset.lhcover, i = +el.value, m = LH.members[i];
    if (!LH_GROUPS.includes(g) || !m || m.id === LH.cover[g]) return;
    lhSetCover(g, m.id); RT.msg = t("live.msg.rota_sent"); lhPaint();
  });
}
