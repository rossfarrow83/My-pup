/* The examiner hand-off (the councilPortal flag, off by default; docs/council-portal.md). Loaded only with the flag on.

   After someone passes, in a place whose rules (places.json) mention an official knowledge test (examiners.json: Lower
   Saxony, Bremen, North Rhine-Westphalia, Berlin), the Pass screen says plainly that this certificate is NOT that test,
   shows those rules with their own Checked or To check mark, and offers a hand-off: the person picks one examiner
   organisation from the list Trial Run's admins keep (empty until an admin lists one; nothing here names one), ticks
   exactly what to share (first name, email address, course completion date, practice scores; nothing ticked to start),
   and agrees to wording that names the organisation, the fields and the deletion date. The values come from the
   person's own certificate and account on the server; nothing is typed in. The examiner sees only that copy, and only
   until it expires (a placeholder retention period, 0035_council.sql). Withdrawing, here or in Me, deletes it at once.

   Nothing here is sent to analytics, and nothing is kept on the device. */
import { onContent } from "../../core/content.js";
import { LOCALE, fill, formatDate, formatNumber, t } from "../../core/i18n.js";
import { onAfterRender, onBoot, onChange, registerAction, registerMeCard, registerView } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { $, esc, meHead, toast } from "../../core/ui.js";
import { certReady } from "../certificate.js";
import { catMode } from "../cats/species.js";
import { COUNCIL_VERSION, cRpc, signedIn } from "./index.js";
registerMeCard("me-handoffs", "community");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

const FIELDS = ["first_name", "email", "completed_on", "scores"];
const ERRS = ["examiner_not_listed", "already_sent", "too_many_handoffs", "no_email", "certificate_needed", "consent_required"];

/* What the content files say: examiners.json (which places, which rules, the "not the official test" wording) and
   places.json (the rules' own text and Checked mark, and the place's name). */
const EX = { general: {}, items: {} };
const RULES = {}, PLACE = {};
onContent("examiners", (c) => {
  for (const g of c.general) EX.general[g.id] = g.text;
  for (const x of c.items) EX.items[x.id] = { kind: x.kind, rules: x.rules.slice(), note: x.note };
});
onContent("places", (c) => {
  for (const p of c.items) { PLACE[p.id] = p.name; for (const r of p.rules) if (r.id) RULES[r.id] = [r.text, r.checked]; }
});
const gen = (k) => esc(fill(EX.general[k] || ""));   /* {brand} is the product name */
export const handoffPlace = () => (!catMode && EX.items[S.nation] ? S.nation : "");

/* Runtime only. */
export const HO = { list: null, preview: null, mine: null, loading: false, busy: false, msg: "", org: "", fields: [], agreed: false };
const errText = (code) => (ERRS.includes(code) ? t("council.ho.error." + code) : ["not_signed_in", "network", "offline"].includes(code) ? t("council.error." + code) : t("council.error.other"));
const clip = (s, n) => String(s == null ? "" : s).slice(0, n);
const day = (ms) => formatDate(ms, { day: "numeric", month: "long", year: "numeric" });

/* ---------- The card on the Pass screen ---------- */
function rulesHtml(place) {
  const it = EX.items[place];
  const rows = it.rules.filter((id) => RULES[id]).map((id) => `<li>${esc(RULES[id][0])} <span class="chip${RULES[id][1] ? " good" : ""}">${RULES[id][1] ? t("council.ho.checked") : t("council.ho.to_check")}</span></li>`).join("");
  return `<p>${t("council.ho.rules_for", { place: esc(PLACE[place] || place) })}</p><ul>${rows}</ul><p class="small">${esc(fill(it.note))}</p>`;
}
const canHandOff = () => signedIn() && !!(S.certOnline && S.certOnline.code);
export function passCard() {
  const place = handoffPlace();
  if (!place || !certReady()) return "";
  return `<div class="card" id="cx-pass"><h3>${t("council.ho.card_title")}</h3><p>${gen("not_official")}</p><p>${gen("only_examiners")}</p>
    ${rulesHtml(place)}<p>${gen("handoff")}</p>
    ${canHandOff() ? `<button class="btn ghost" data-go="handoff">${t("council.ho.open")}</button>` : `<p class="small">${t("council.ho.need_account")}</p>`}</div>`;
}

/* ---------- Loading ---------- */
export async function loadMine() {
  if (!signedIn()) { HO.mine = null; return; }
  const r = await cRpc("handoff_mine", {});
  HO.mine = r.ok && Array.isArray(r.data) ? r.data : [];
}
async function loadAll() {
  const place = handoffPlace();
  if (HO.loading || !place || !canHandOff()) return;
  HO.loading = true; HO.msg = "";
  const [l, p] = await Promise.all([cRpc("examiner_list", { p_place: place }), cRpc("handoff_preview", {}), loadMine()]);
  HO.loading = false;
  HO.list = l.ok && Array.isArray(l.data) ? l.data : [];
  HO.preview = p.ok && p.data && typeof p.data === "object" ? p.data : {};
  if (!l.ok || !p.ok) HO.msg = errText(!l.ok ? l.code : p.code);
  if (S.view === "handoff") render();
}

/* ---------- The hand-off screen ---------- */
function shown(f) {
  const v = HO.preview || {};
  if (f === "completed_on") return v.completed_on ? day(Date.parse(v.completed_on + "T12:00:00Z")) : "";
  if (f === "scores") {
    const s = v.scores || {}, n = (x) => (typeof x === "number" ? formatNumber(x) : "–");
    return t("council.ho.scores", { theory: typeof s.theory_total === "number" ? n(s.theory) + "/" + n(s.theory_total) : n(s.theory), hazards: n(s.hazards), reading: n(s.reading) });
  }
  return clip(v[f], 120);
}
const orgName = () => { const o = (HO.list || []).find((x) => x.org_id === HO.org); return o ? clip(o.name, 80) : ""; };
const until = () => Date.now() + (Number((HO.preview || {}).retention_days) > 0 ? Number(HO.preview.retention_days) : 0) * 864e5;
function listOf(names) {
  try { return new Intl.ListFormat(LOCALE.intl, { style: "long", type: "conjunction" }).format(names); } catch (e) { return names.join(", "); }
}
export function wording() {
  const chosen = FIELDS.filter((f) => HO.fields.includes(f));
  return t("council.ho.wording", { org: orgName() || "…", fields: chosen.length ? listOf(chosen.map((f) => t("council.ho.n." + f))) : t("council.ho.nothing_yet"), date: day(until()) });
}
function mineHtml(withHeading) {
  const now = Date.now();
  if (!HO.mine || !HO.mine.length) return "";
  return `${withHeading ? `<h2 class="h3">${t("council.ho.yours")}</h2>` : ""}<ul class="pgroups">${HO.mine.map((h) => {
    const exp = Date.parse(h.expires_at), st = exp <= now ? "expired" : ["sent", "booked", "attended", "withdrawn"].includes(h.status) ? h.status : "sent";
    const org = esc(clip(h.org_name, 80));
    return `<li><p>${t("council.ho.item", { org, status: t("council.ho.status." + st), fields: esc(listOf((h.fields || []).filter((f) => FIELDS.includes(f)).map((f) => t("council.ho.n." + f)))) })}</p>
      <p class="small">${t("council.ho.until", { date: esc(day(exp)) })}</p>
      <button class="btn ghost" data-act="howithdraw" data-id="${esc(h.id)}" ${HO.busy ? "disabled" : ""}>${t("council.ho.withdraw")}</button></li>`;
  }).join("")}</ul>`;
}
function vHandoff() {
  const place = handoffPlace(), back = `<button class="btn ghost" data-go="pass">${t("council.ho.back")}</button>`;
  if (!place || !certReady()) { return `<h1>${t("council.ho.title")}</h1>${back}`; }
  if (!canHandOff()) return `<h1>${t("council.ho.title")}</h1><p>${t("council.ho.need_account")}</p>${back}`;
  if (HO.list === null || HO.preview === null) { if (!HO.loading) Promise.resolve().then(loadAll); return `<h1>${t("council.ho.title")}</h1><p role="status">${t("council.ho.loading")}</p>`; }
  const name = esc(PLACE[place] || place);
  const orgs = HO.list.length ? `<fieldset class="p2ticks"><legend><b>${t("council.ho.pick")}</b></legend>${HO.list.map((o) => `<label class="row"><input type="radio" name="ho-org" value="${esc(o.org_id)}" ${HO.org === o.org_id ? "checked" : ""}> <span>${esc(clip(o.name, 80))}${o.area ? ` (${esc(clip(o.area, 60))})` : ""}</span></label>${o.website && /^https:\/\//.test(o.website) ? `<p class="small"><a href="${esc(o.website)}" rel="noopener noreferrer" target="_blank">${esc(clip(o.website.replace(/^https:\/\//, ""), 60))}</a></p>` : ""}`).join("")}</fieldset>`
    : `<p id="ho-none">${t("council.ho.none", { place: name })}</p>`;
  const fields = `<fieldset class="p2ticks"><legend><b>${t("council.ho.fields")}</b></legend><p class="small" id="ho-fields-hint">${t("council.ho.fields_hint")}</p>${FIELDS.map((f) => `<label class="row"><input type="checkbox" name="ho-field" value="${f}" ${HO.fields.includes(f) ? "checked" : ""} aria-describedby="ho-fields-hint"> <span>${t("council.ho.f." + f, { value: esc(shown(f)) })}</span></label>`).join("")}</fieldset>`;
  return `<h1>${t("council.ho.title")}</h1><div class="card"><p>${gen("not_official")}</p>${rulesHtml(place)}</div>
    <div class="card" id="ho-form">${orgs}${HO.list.length ? `${fields}<p id="ho-wording">${esc(wording())}</p>
      <label class="row"><input type="checkbox" id="ho-agree" ${HO.agreed ? "checked" : ""} aria-describedby="ho-wording"> <span>${t("council.ho.agree")}</span></label>
      <button class="btn" data-act="hosend" ${HO.busy ? "disabled" : ""}>${t("council.ho.send")}</button>` : ""}
      <p class="small" id="ho-msg" role="status">${esc(HO.msg)}</p></div>
    ${mineHtml(true)}${back}`;
}
registerView("handoff", vHandoff);

const syncWording = () => { const w = $("#ho-wording"); if (w) w.textContent = wording(); };
onChange("input[name=ho-org]", (el) => { HO.org = el.value; HO.agreed = false; const a = $("#ho-agree"); if (a) a.checked = false; syncWording(); });
onChange("input[name=ho-field]", (el) => {
  HO.fields = FIELDS.filter((f) => (f === el.value ? el.checked : HO.fields.includes(f)));
  HO.agreed = false; const a = $("#ho-agree"); if (a) a.checked = false; syncWording();
});
onChange("#ho-agree", (el) => { HO.agreed = el.checked; });

const say = (msg, focus) => { HO.msg = msg; const m = $("#ho-msg"); if (m) m.textContent = msg; const f = focus && $(focus); if (f) f.focus(); };
registerAction("hosend", async () => {
  if (HO.busy) return;
  if (!orgName()) return say(t("council.ho.pick_one"), "input[name=ho-org]");
  const chosen = FIELDS.filter((f) => HO.fields.includes(f));
  if (!chosen.length) return say(t("council.ho.pick_field"), "input[name=ho-field]");
  const box = $("#ho-agree"); HO.agreed = !!(box && box.checked);
  if (!HO.agreed) return say(t("council.ho.agree_needed"), "#ho-agree");
  const org = orgName();
  HO.busy = true; say("");
  const r = await cRpc("handoff_create", { p_org: HO.org, p_place: handoffPlace(), p_fields: chosen, p_wording: wording(), p_version: COUNCIL_VERSION });
  HO.busy = false;
  if (!r.ok) { HO.msg = errText(r.code); render(); const m = $("#ho-msg"); if (m) { m.setAttribute("tabindex", "-1"); m.focus(); } return; }
  HO.org = ""; HO.fields = []; HO.agreed = false; HO.msg = "";
  await loadMine();
  toast(t("council.ho.sent", { org }));
  render();
});
registerAction("howithdraw", async (d) => {
  const h = (HO.mine || []).find((x) => x.id === d.id); if (!h || HO.busy) return;
  const org = clip(h.org_name, 80);
  HO.busy = true;
  const r = await cRpc("handoff_withdraw", { p_id: h.id, p_wording: t("council.ho.withdraw_wording", { org }) });
  HO.busy = false;
  if (!r.ok) { HO.msg = errText(r.code); toast(HO.msg); render(); return; }
  await loadMine();
  toast(t("council.ho.withdrawn", { org }));
  render();
  const hd = $("#me-handoffs h3") || $("#view h1"); if (hd) { hd.setAttribute("tabindex", "-1"); hd.focus(); }
});

/* A different account (or none): forget what was loaded. */
let mineBusy = false;
onBoot(() => {
  if (!window.TRCloud || !TRCloud.onChange) return;
  TRCloud.onChange(() => { Object.assign(HO, { list: null, preview: null, mine: null, msg: "", org: "", fields: [], agreed: false }); });
});

/* ---------- Placing: the Pass card after the certificate, and the hand-offs card in Me ---------- */
onAfterRender(() => {
  if (S.view === "pass" && !$("#cx-pass")) {
    const html = passCard(), c = $("#view .cert");
    if (html && c) c.insertAdjacentHTML("afterend", html);
  }
  if (S.view !== "me" || $("#me-handoffs") || !signedIn()) return;
  if (HO.mine === null) { if (!mineBusy) { mineBusy = true; loadMine().then(() => { mineBusy = false; if (S.view === "me") render(); }); } return; }
  if (!HO.mine.length) return;
  const v = $("#view"); if (!v) return;
  const html = `<div class="card" id="me-handoffs">${meHead(t("council.ho.yours"))}${mineHtml(false)}</div>`;
  const after = $("#me-council") || $("#me-p2") || $("#me-partners");
  if (after) after.insertAdjacentHTML("afterend", html);
  else { const before = $("#acct") || v.querySelector(".note"); if (before) before.insertAdjacentHTML("beforebegin", html); else v.insertAdjacentHTML("beforeend", html); }
}, 620);
