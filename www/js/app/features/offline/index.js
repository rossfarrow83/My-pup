/* Offline-first households (offlineHouseholds flag, with liveHouseholds; docs/offline-households.md).

   Each phone keeps working offline in a shared live trial and merges cleanly when it is back:
   - the queue (features/live/sync.js, trialrun.live.v1) is sent with the phone's clock (TRCloud.liveReplay ->
     live_replay in 0032), so the server settles conflicts on its own clock and by the rules in ./merge.js;
   - on reconnecting, the queue is sent before catching up, and moment rows a later row in the same batch replaces are
     skipped, so nobody is credited and then un-credited;
   - rota changes made offline show on this phone at once (and its reminders follow), until the server answers;
   - a banner says the phone is offline and how many actions wait; "Synced" when they have gone; and a plain note
     whenever something done here did not stand (someone else did it first, a rota change was superseded or undone,
     the server refused it, or the trial ended before it could be sent). Notes stay until "Got it".

   Kept on this device under trialrun.offline.v1 (never sent): the notes, and the last 100 actions this phone sent in
   the current shared trial (kind, moment or part of the day, who to, when), to recognise a row that undoes one. */
import { addStrings } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { onAfterRender, onBoot, registerClick } from "../../core/registry.js";
import { $, esc } from "../../core/ui.js";
import { hm } from "../../core/util.js";
import { LH, LH_ON, lhCatchUp, lhCoverApply, lhErr, lhExt, lhHost, lhMe, lhName, lhPart } from "../live/sync.js";
import * as MG from "./merge.js";
import { onOtherTab } from "../../core/tabs.js";

export const OH_KEY = "trialrun.offline.v1";
export const WAITED_MS = 5000;     // an action sent this long after it was done had been waiting (offline)
export const SYNCED_MS = 10000;    // how long "Synced" stays
const MAX_NOTES = 30, MAX_MINE = 100;

const fresh = () => ({ v: 1, trial: null, notes: [], mine: {}, synced: null, n: 0 });
function load() { try { const d = JSON.parse(localStorage.getItem(OH_KEY) || "null"); if (d && d.v === 1 && Array.isArray(d.notes)) return Object.assign(fresh(), d); } catch (e) { /* start fresh */ } return fresh(); }
export let OH = fresh();
export function ohKeep() { try { localStorage.setItem(OH_KEY, JSON.stringify(OH)); } catch (e) { /* storage full or off: keep in memory */ } }
const online = () => !(navigator && navigator.onLine === false);
let batch = 0;   // actions sent in this round that had been waiting

/* ---------- Words ---------- */
const momentKey = (id) => String(id || "").replace(/^\d{4}-\d{2}-\d{2}-/, "");
const momentLabel = (id) => { try { return lhHost().label(momentKey(id)); } catch (e) { return momentKey(id); } };
const when = (at) => (at ? hm(at) : "");
function whatOf(a) {
  const p = a.payload || {};
  if (a.kind === "moment") return momentLabel(a.moment);
  if (a.kind === "cover") return t("offline.what.cover", { part: lhPart(p.grp) });
  if (a.kind === "swap_request" || a.kind === "swap_answer" || a.kind === "swap_cancel") return t("offline.what.swap");
  if (a.kind === "end") return t("offline.what.end");
  return t("offline.what.other");
}
/* A note's words, from what was kept when it was made (names and labels as they were then). */
export function noteText(n) {
  const v = n.v || {};
  if (n.type === "dropped") return t("offline.note.dropped", { count: v.count, why: t("offline.why." + v.why) });
  return t("offline.note." + n.type, v);
}
function note(type, v) {
  OH.n = (OH.n || 0) + 1;
  OH.notes.push({ id: "n" + OH.n, type, at: Date.now(), v });
  if (OH.notes.length > MAX_NOTES) OH.notes.splice(0, OH.notes.length - MAX_NOTES);
  ohKeep();
}

/* ---------- This trial's own actions ---------- */
function sameTrial() { if (OH.trial !== LH.trial) { OH.trial = LH.trial; OH.mine = {}; ohKeep(); } }
function remember(a) {
  sameTrial();
  const p = a.payload || {};
  if (a.kind === "moment") OH.mine[a.cid] = { kind: "moment", moment: a.moment, at: a.at };
  else if (a.kind === "cover") OH.mine[a.cid] = { kind: "cover", grp: p.grp, to: p.to, at: a.at };
  else return;
  const keys = Object.keys(OH.mine); if (keys.length > MAX_MINE) keys.slice(0, keys.length - MAX_MINE).forEach((k) => delete OH.mine[k]);
}

/* ---------- The hooks in features/live/sync.js ---------- */
function sent(a, r) {
  const o = MG.outcome(r), p = a.payload || {}, waited = Date.now() - a.at > WAITED_MS;
  if (o.type === "retry") return;
  if (waited) batch++;
  if (o.type === "synced") { remember(a); return; }
  if (o.type === "also") {
    /* Someone else did it first: recorded, counted once, for them. Online, the panel already says so at once. */
    if (waited) note(o.by || o.name ? "also" : "also_plain", { label: momentLabel(a.moment), name: o.name || lhName(o.by), time: when(o.at) });
    return;
  }
  if (o.type === "superseded") {
    if (o.holder && MG.GROUPS.includes(p.grp)) { LH.cover[p.grp] = o.holder; lhCoverApply(); }
    note(o.by ? "superseded" : "superseded_plain", { part: lhPart(p.grp), to: lhName(p.to), holder: lhName(o.holder), name: lhName(o.by), time: when(o.at) });
    return;
  }
  /* Refused for good: the panel's message goes when the next one comes; this note stays. */
  note("refused", { what: whatOf(a), why: lhErr({ code: o.code }) });
  if (a.kind === "cover") lhCatchUp();   // the rota shown here had this change in it: fetch the server's again
}
function flushed() {
  if (!LH.queue.length) {
    if (batch) { OH.synced = { n: batch, at: Date.now() }; ohKeep(); setTimeout(ohPaint, SYNCED_MS + 50); }
    batch = 0;
  }
  ohPaint();
}
/* A row from someone else that undoes something this phone did earlier (their answer was earlier, or their rota change
   was earlier and still stands): tell this phone plainly, once. */
function heard(row) {
  if (row.kind !== "moment" && row.kind !== "cover") return;
  sameTrial();
  const me = LH.me, at = Date.parse(row.occurred_at) || Date.now();
  for (const cid of Object.keys(OH.mine)) {
    const m = OH.mine[cid];
    if (!MG.undoes(m, row, me)) continue;
    if (m.kind === "moment") note("took_over", { label: momentLabel(m.moment), name: lhName(row.actor), time: when(at) });
    else note("overruled", { part: lhPart(m.grp), to: lhName(m.to), name: lhName(row.actor), holder: lhName((row.payload || {}).to), time: when(at) });
    delete OH.mine[cid];
  }
  ohKeep(); ohPaint();
}
/* This phone's own answer came back in the log: at that point in the log it counts for this phone. */
function mine(row, H) { const j = lhMe(); if (j >= 0 && row.moment_id) H.settle(row.moment_id, j); }
function overlay(cover) { for (const q of LH.queue) if (q.kind === "cover" && q.payload && MG.GROUPS.includes(q.payload.grp)) cover[q.payload.grp] = q.payload.to; }
function line(e) {
  const p = e.payload || {};
  if (e.kind === "moment_also") return t("offline.line.also", { name: lhName(e.actor), label: momentLabel(e.moment) });
  if (e.kind === "cover_superseded") return t("offline.line.superseded", { name: lhName(e.actor), part: lhPart(p.grp) });
  return "";
}

/* ---------- On screen ---------- */
/* What the banner says now, or "". */
export function ohStatus() {
  const n = LH.queue.length, following = !!LH.trial || n > 0;
  if (!online() && following) return t("offline.bar.offline") + (n ? " " + t("offline.bar.waiting", { count: n }) : "");
  if (n && LH.trial && LH.queue.some((q) => Date.now() - q.at > WAITED_MS)) return t("offline.bar.syncing", { count: n });
  if (OH.synced && Date.now() - OH.synced.at < SYNCED_MS) return t("offline.bar.synced", { count: OH.synced.n });
  return "";
}
function notesHtml() {
  if (!OH.notes.length) return "";
  const items = OH.notes.slice().reverse().map((n) => `<li><p id="oh-${esc(n.id)}"><time>${esc(hm(n.at))}</time> ${esc(noteText(n))}</p>
    <button class="btn ghost" data-ohok="${esc(n.id)}" aria-describedby="oh-${esc(n.id)}">${t("offline.ok")}</button></li>`).join("");
  return `<section class="card oh-notes" aria-labelledby="oh-notes-h"><div class="row"><h2 class="grow" id="oh-notes-h">${t("offline.notes.title")}</h2>
    ${OH.notes.length > 1 ? `<button class="btn ghost" data-ohok="all">${t("offline.ok_all")}</button>` : ""}</div>
    <p class="small">${t("offline.notes.text")}</p><ul class="oh-list">${items}</ul></section>`;
}
/* The banner sits between the top bar and the screen, outside #view, so a render never wipes it and its status line
   stays one live region (announced when it changes). */
export function ohPaint() {
  const view = $("#view"); if (!view) return;
  let bar = $("#oh-bar");
  if (!bar) {
    view.insertAdjacentHTML("beforebegin", `<div id="oh-bar" class="oh-bar"><p id="oh-status" role="status" aria-live="polite"></p><div id="oh-notes"></div></div>`);
    bar = $("#oh-bar");
  }
  const s = ohStatus(), st = $("#oh-status");
  if (st.textContent !== s) st.textContent = s;
  st.className = s ? (online() ? "oh-on" : "oh-off") : "";
  const html = notesHtml(), box = $("#oh-notes");
  if (box.dataset.sig !== html) { box.innerHTML = html; box.dataset.sig = html; }
  bar.classList.toggle("oh-empty", !s && !html);
}

const CSS = `
.oh-bar { margin: 0 auto; max-width: 720px; padding: 0 12px; }
.oh-bar.oh-empty { padding: 0; }
#oh-status { margin: 8px 0 0; }
#oh-status:empty { margin: 0; }
#oh-status.oh-off, #oh-status.oh-on { padding: 10px 12px; border-radius: 10px; border: 2px solid var(--ink); background: var(--surface); color: var(--ink); font-weight: 700; }
#oh-status.oh-off { border-style: dashed; }
#oh-status.oh-off::before { content: ""; display: inline-block; width: 10px; height: 10px; margin-right: 8px; border: 2px solid var(--ink); border-radius: 50%; vertical-align: 0; }
.oh-notes { margin: 8px 0 0; }
.oh-notes h2 { font-size: 1.125rem; margin: 0; }
.oh-list { list-style: none; margin: 8px 0 0; padding: 0; }
.oh-list li { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; padding: 8px 0; border-top: 1px solid var(--line); }
.oh-list li p { margin: 0; flex: 1 1 220px; overflow-wrap: anywhere; }
.oh-list time { font-weight: 700; margin-right: 4px; }
`;

if (LH_ON) {
  addStrings("offline");
  OH = load();
  /* Another tab or window saved the notes (core/tabs.js): take them over. */
  onOtherTab(OH_KEY, () => { OH = load(); return true; });
  Object.assign(lhExt, {
    send: (C, trial, req) => (typeof C.liveReplay === "function" ? C.liveReplay(trial, req) : C.liveAct(trial, req)),
    sent, flushed, heard, mine, overlay, line,
    queued: (item) => { if (item.kind === "cover") lhCoverApply(); ohPaint(); },
    dropped: (items, why) => { note("dropped", { count: items.length, why: ["ended", "replaced", "household"].includes(why) ? why : "ended" }); ohPaint(); },
    batch: (rows) => MG.skipInBatch(rows),
    offline: true, flushFirst: true
  });
  onBoot(() => {
    const st = document.createElement("style"); st.id = "oh-style"; st.textContent = CSS; document.head.appendChild(st);
    window.addEventListener("online", ohPaint);
    window.addEventListener("offline", ohPaint);
  });
  onAfterRender(ohPaint, 515);
  registerClick((d) => d.ohok != null, (d) => {
    OH.notes = d.ohok === "all" ? [] : OH.notes.filter((n) => n.id !== d.ohok);
    ohKeep(); ohPaint();
    /* Focus goes to the next note's button, or back to the screen. */
    const next = $("#oh-notes .oh-list [data-ohok]");
    if (next) next.focus(); else { const v = $("#view"); if (v) v.focus(); }
  });
}
