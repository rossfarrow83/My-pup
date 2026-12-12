/* Partner portal, second version, in the app (the partners2 flag, off by default; docs/partners2.md). Loaded only with
   the flag on, and does anything only for someone signed in who joined an organisation's group (features/partners).

   Three things, each the person's own choice:
   - Me: for each organisation, two extra choices, both off until the person turns them on and recorded with the
     exact wording shown (partner_consents, scope "name" or "certificate"):
       "Show my name": the organisation sees their progress next to a name they type (only while they share their
       progress; stopping sharing clears it);
       "Show <org> on my certificate": offered only when the organisation (verified, licensed if a breeder) has turned
       it on; then the certificate's online check shows "Issued with <org>".
   - The certificate (Pass): "Issued with <org>" and its approved logo, when the person chose it.
   - The companion ("Puppy's here"), once the dog is home: the organisation's hand-over pack, made only of fixed
     choices (no free text, so no health records). Ticks stay on this device.

   Nothing here is sent to analytics. With the flag off this module is not loaded, and nothing changes. */
import { addStrings } from "../../core/content.js";
import { plainJson, t } from "../../core/i18n.js";
import { onAfterRender, onBoot, onChange, onInput, registerAction, registerMeCard } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { $, esc, meHead, toast } from "../../core/ui.js";
import { cloudOn } from "../account.js";
registerMeCard("me-p2", "community");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

addStrings("partners2");

/* The consent wording's version: must match public.partner2_version() in 0034_partners2.sql. */
export const P2_VERSION = "2026-12-p2";
const TICKS_KEY = "trialrun.partners2.pack.v1";
const FIELD_ORDER = ["meals", "food", "toilet", "alone", "crate", "lead", "animals", "children"];
const KNOWN = ["sharing_needed", "invalid_name", "branding_off"];

/* Runtime only: this account's groups with their choices (partners2_my), loaded when needed. */
export const P2 = { mine: null, loading: false, busy: false, msg: "" };
const signedIn = () => cloudOn() && !!(window.TRCloud && TRCloud.user && TRCloud.user());

/* ---------- The server (the signed-in session; as features/checkins/model.js) ---------- */
export async function p2Rpc(name, args) {
  const c = window.TR_CONFIG || {}, url = typeof c.supabaseUrl === "string" ? c.supabaseUrl.trim().replace(/\/+$/, "") : "";
  if (!url || !c.supabaseAnonKey || !window.TRCloud) return { ok: false, code: "disabled" };
  if (navigator.onLine === false) return { ok: false, code: "offline" };
  let tok = null; try { tok = await TRCloud.accessToken(); } catch (e) { tok = null; }
  if (!tok || !tok.ok) return { ok: false, code: "not_signed_in" };
  let res;
  try {
    res = await fetch(url + "/rest/v1/rpc/" + name, { method: "POST", credentials: "omit", cache: "no-store",
      headers: { apikey: c.supabaseAnonKey, Authorization: "Bearer " + tok.token, Accept: "application/json", "Content-Type": "application/json" }, body: plainJson(args || {}) });
  } catch (e) { return { ok: false, code: "network" }; }
  let data = null; try { const text = await res.text(); data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  if (!res.ok) return { ok: false, code: data && typeof data.message === "string" ? data.message : "http_" + res.status };
  return { ok: true, data };
}
const errText = (code) => t("partners2.error." + (KNOWN.includes(code) ? code : "other"));

export async function loadMine() {
  if (!signedIn()) { P2.mine = null; return; }
  if (P2.loading) return;
  P2.loading = true;
  const r = await p2Rpc("partners2_my", {});
  P2.loading = false;
  P2.mine = r.ok && Array.isArray(r.data) ? r.data : [];
}
const VIEWS = ["me", "pass", "companion"];
function ensure() {
  if (P2.mine !== null || P2.loading || !signedIn()) return;
  loadMine().then(() => { if (VIEWS.includes(S.view)) render(); });
}

/* ---------- Me: name and certificate choices ---------- */
const orgName = (m) => String(m.org_name || "").slice(0, 80);
const firstName = () => String(S.name || "").trim().split(/\s+/)[0].slice(0, 40);
function orgBlock(m, i) {
  const org = esc(orgName(m)), id = esc(m.org_id);
  let name;
  if (m.share_name) name = `<p>${t("partners2.name.on", { org, name: esc(m.display_name || "") })}</p><button class="btn ghost" data-act="p2nameoff" data-org="${id}">${t("partners2.name.stop")}</button>`;
  else if (!m.sharing) name = `<p class="small">${t("partners2.name.needs_sharing", { org })}</p>`;
  else name = `<p class="small">${t("partners2.name.off_note", { org })}</p>
      <label for="p2-name-${i}">${t("partners2.name.label", { org })}</label><p class="small" id="p2-name-hint-${i}">${t("partners2.name.hint")}</p>
      <input type="text" id="p2-name-${i}" maxlength="40" autocomplete="given-name" value="${esc(firstName())}" aria-describedby="p2-name-hint-${i} p2-name-what-${i}">
      <p class="small" id="p2-name-what-${i}" data-org="${id}">${esc(t("partners2.name.wording", { org: orgName(m), name: firstName() || "…" }))}</p>
      <button class="btn ghost" data-act="p2nameon" data-org="${id}" data-i="${i}" ${P2.busy ? "disabled" : ""}>${t("partners2.name.share", { org })}</button>`;
  let cert = "";
  if (m.cert_brand) cert = `<p>${t("partners2.cert.on", { org })}</p><button class="btn ghost" data-act="p2certoff" data-org="${id}">${t("partners2.cert.stop", { org })}</button>`;
  else if (m.can_brand) cert = `<p class="small">${t("partners2.cert.what", { org })}</p><button class="btn ghost" data-act="p2certon" data-org="${id}" ${P2.busy ? "disabled" : ""}>${t("partners2.cert.show", { org })}</button>`;
  return `<li><h4>${org}</h4><h5>${t("partners2.name.title")}</h5>${name}${cert ? `<h5>${t("partners2.cert.title")}</h5>${cert}` : ""}</li>`;
}
export function meCard() {
  if (!signedIn()) return "";
  if (P2.mine === null) return `<div class="card" id="me-p2">${meHead(t("partners2.me.title"))}<p class="small" role="status">${t("partners2.me.loading")}</p></div>`;
  if (!P2.mine.length) return "";
  return `<div class="card" id="me-p2">${meHead(t("partners2.me.title"))}<p class="small">${t("partners2.me.intro")}</p>
    <ul class="pgroups">${P2.mine.map(orgBlock).join("")}</ul><p class="small" id="p2-msg" role="status">${esc(P2.msg)}</p></div>`;
}
const find = (org) => (P2.mine || []).find((m) => m.org_id === org) || null;
async function choose(name, args, done) {
  if (P2.busy || !signedIn()) return;
  P2.busy = true; P2.msg = "";
  let r;
  try {
    r = await p2Rpc(name, args);
    if (r.ok) await loadMine();
  } finally { P2.busy = false; }
  if (!r || !r.ok) P2.msg = errText(r && r.code); else toast(done);
  render();
}
registerAction("p2nameon", (d) => {
  const m = find(d.org); if (!m) return;
  const name = (($("#p2-name-" + d.i) || {}).value || "").trim();
  if (!/^\p{L}[\p{L} '.-]{0,39}$/u.test(name)) { P2.msg = errText("invalid_name"); const el = $("#p2-msg"); if (el) el.textContent = P2.msg; return; }
  return choose("partners2_share_name", { p_org: m.org_id, p_granted: true, p_name: name, p_wording: t("partners2.name.wording", { org: orgName(m), name }), p_version: P2_VERSION },
    t("partners2.name.started", { org: orgName(m) }));
});
/* The wording under the box always shows the name as typed: it is exactly what is recorded. */
onInput("input[id^='p2-name-']", (el) => {
  const i = el.id.slice(8), what = $("#p2-name-what-" + i), m = what && find(what.dataset.org);
  if (m) what.textContent = t("partners2.name.wording", { org: orgName(m), name: el.value.trim() || "…" });
});
registerAction("p2nameoff", (d) => {
  const m = find(d.org); if (!m) return;
  return choose("partners2_share_name", { p_org: m.org_id, p_granted: false, p_name: null, p_wording: t("partners2.name.stop_wording", { org: orgName(m) }), p_version: P2_VERSION },
    t("partners2.name.stopped", { org: orgName(m) }));
});
registerAction("p2certon", (d) => {
  const m = find(d.org); if (!m) return;
  return choose("partners2_cert_brand", { p_org: m.org_id, p_on: true, p_wording: t("partners2.cert.wording", { org: orgName(m) }), p_version: P2_VERSION },
    t("partners2.cert.started", { org: orgName(m) }));
});
registerAction("p2certoff", (d) => {
  const m = find(d.org); if (!m) return;
  return choose("partners2_cert_brand", { p_org: m.org_id, p_on: false, p_wording: t("partners2.cert.stop_wording", { org: orgName(m) }), p_version: P2_VERSION },
    t("partners2.cert.stopped", { org: orgName(m) }));
});

/* ---------- The certificate: "Issued with <org>" ---------- */
const LOGO_RX = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
export function issuedHtml() {
  const m = (P2.mine || []).find((x) => x.cert_brand && x.can_brand);
  if (!m) return "";
  const logo = typeof m.logo === "string" && LOGO_RX.test(m.logo) ? `<img class="plogo" src="${esc(m.logo)}" alt="" width="32" height="32">` : "";
  return `<div class="pband small" id="p2-issued">${logo}<p><b>${t("partners2.cert.issued_with", { org: esc(orgName(m)) })}</b></p></div>${m.org_type === "breeder" ? `<p class="small">${t("partners2.cert.breeder_note")}</p>` : ""}`;
}

/* ---------- The companion: the hand-over pack, once the dog is home ---------- */
function arrived() {
  try {
    const d = JSON.parse(localStorage.getItem("trialrun.companion.v1") || "null"), a = d && d.pet && d.pet.arrived;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a || "")) return false;
    const n = new Date(), today = n.getFullYear() + "-" + String(n.getMonth() + 1).padStart(2, "0") + "-" + String(n.getDate()).padStart(2, "0");
    return a <= today;
  } catch (e) { return false; }
}
function readTicks() { try { const v = JSON.parse(localStorage.getItem(TICKS_KEY) || "{}"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; } }
function saveTicks(v) { try { localStorage.setItem(TICKS_KEY, JSON.stringify(v)); } catch (e) { /* private mode: this visit only */ } }
export function packHtml() {
  if (!arrived()) return "";
  const m = (P2.mine || []).find((x) => x.pack && typeof x.pack === "object");
  if (!m) return "";
  const v = (m.pack.values && typeof m.pack.values === "object") ? m.pack.values : {}, list = Array.isArray(m.pack.checklist) ? m.pack.checklist : [];
  const ticked = readTicks()[m.org_id] || [], org = esc(orgName(m));
  const notes = FIELD_ORDER.filter((f) => typeof v[f] === "string" && /^[a-z_]{1,30}$/.test(v[f]));
  const ticks = list.filter((c) => typeof c === "string" && /^[a-z_]{1,30}$/.test(c));
  return `<div class="card" id="p2-pack"><h2 class="h3">${t("partners2.pack.title", { org })}</h2><p class="small">${t("partners2.pack.intro", { org })}</p>
    ${notes.length ? `<h3 class="h4">${t("partners2.pack.notes")}</h3><dl class="p2pack">${notes.map((f) => `<dt>${t("partners2.pack.f." + f)}</dt><dd>${t("partners2.pack.v." + f + "." + v[f])}</dd>`).join("")}</dl>` : ""}
    ${ticks.length ? `<fieldset class="p2ticks"><legend class="h4">${t("partners2.pack.checklist")}</legend>${ticks.map((c) => `<label class="row"><input type="checkbox" class="p2tick" data-org="${esc(m.org_id)}" value="${esc(c)}" ${ticked.includes(c) ? "checked" : ""}> <span>${t("partners2.pack.c." + c)}</span></label>`).join("")}</fieldset><p class="small">${t("partners2.pack.ticks_here")}</p>` : ""}
    <p class="small">${t("partners2.pack.not_advice")}</p></div>`;
}
onChange(".p2tick", (el) => {
  const all = readTicks(), org = el.dataset.org, cur = new Set(all[org] || []);
  if (el.checked) cur.add(el.value); else cur.delete(el.value);
  all[org] = [...cur]; saveTicks(all);
});

/* ---------- Placing the cards after each render ---------- */
onAfterRender(() => {
  if (!VIEWS.includes(S.view)) return;
  ensure();
  const v = $("#view"); if (!v) return;
  if (S.view === "me" && !$("#me-p2")) {
    const html = meCard(); if (!html) return;
    const after = $("#me-partners");
    if (after) after.insertAdjacentHTML("afterend", html);
    else { const before = $("#acct") || v.querySelector(".note"); if (before) before.insertAdjacentHTML("beforebegin", html); else v.insertAdjacentHTML("beforeend", html); }
  } else if (S.view === "pass" && !$("#p2-issued")) {
    const cert = v.querySelector(".cert"); if (!cert || cert.querySelector(".sample")) return;
    const html = issuedHtml(); if (!html) return;
    const stamp = cert.querySelector("dl"); if (stamp) stamp.insertAdjacentHTML("afterend", html); else cert.insertAdjacentHTML("beforeend", html);
  } else if (S.view === "companion" && !$("#p2-pack")) {
    const html = packHtml(); if (!html) return;
    const before = $("#cmp-record"); if (before) before.insertAdjacentHTML("beforebegin", html); else v.insertAdjacentHTML("beforeend", html);
  }
}, 600);

onBoot(() => {
  if (!cloudOn() || !window.TRCloud || !TRCloud.onChange) return;
  TRCloud.onChange((u) => {
    P2.mine = null; P2.msg = "";
    if (u) loadMine().then(() => { if (VIEWS.includes(S.view)) render(); });
  });
});
