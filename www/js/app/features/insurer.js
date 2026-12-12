/* "Thinking about pet insurance?" Behind the insurer flag, which stays OFF until the legal review in
   docs/insurer-handoff.md (introducing people to an insurer may be a regulated activity).

   Order matters, and is tested: the neutral guide always comes first (whether cover is a legal requirement where
   you live, the four types of cover, what to check, independent links from data/local-links.json). Only after it,
   and only when www/data/insurers.json lists a partner insurer for where the person lives (it ships EMPTY) and the
   insurer Worker is set up, comes an offer card that is clearly labelled as a paid partnership. Nothing is shared
   unless the person ticks an unticked box whose exact wording names the insurer and the fields; the Worker stores
   that wording with the time. People can withdraw in Me.

   Never say or imply that insurance is required for the course or the certificate, or that the certificate changes
   what insurance costs. An insurer's own statement about the certificate is shown only if its entry in
   insurers.json has certificate_wording, which is added only after the insurer has confirmed it in writing.

   Where it appears: a card on stop 10 of the Road, one button on the Pass screen once passed (certificate.js),
   and the shared-details card in Me. With the flag off this module registers nothing and loads nothing. */
import { addStrings, onContent } from "../core/content.js";
import { flag } from "../core/flags.js";
import { formatDate, plainJson, t } from "../core/i18n.js";
import { onAfterRender, onChange, registerAction, registerMeCard, registerView } from "../core/registry.js";
import { go, render } from "../core/router.js";
import { S } from "../core/state.js";
import { $, esc, meHead } from "../core/ui.js";
import { track } from "../core/util.js";
import { LOCAL, areaKey } from "./local.js";
import { breed } from "./match.js";
import { jur } from "./places.js";
registerMeCard("ins-me", "account");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

const ON = flag("insurer");
/* Must match CONSENT_VERSION and FIELDS in worker/insurer/src/index.ts. Change the wording, change the version. */
export const CONSENT_VERSION = "1";
export const FIELDS = ["first_name", "email", "puppy_age", "breed", "postcode_district"];
export const STORE_KEY = "trialrun.insurer.v1";

let GUIDE = [];
/* Partner insurers from data/insurers.json: null until loaded, then a (normally empty) list. */
export let INSURERS = null;
export const IN = { from: "road", busy: false, msg: "", rid: "" };

const cfg = () => window.TR_CONFIG || {};
const workerUrl = () => (typeof cfg().insurerUrl === "string" ? cfg().insurerUrl.replace(/\/+$/, "") : "");
const signedIn = () => !!(window.TRCloud && TRCloud.enabled && TRCloud.user());

/* ---------- What stays on this device: whether the card was dismissed, and leads shared (with withdraw tokens) ---------- */
export function loadStore() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    if (!d || typeof d !== "object") return { dismissed: false, leads: [] };
    const leads = Array.isArray(d.leads) ? d.leads.filter((l) => l && typeof l.lead_id === "string" && typeof l.insurer === "string") : [];
    return { dismissed: d.dismissed === true, leads };
  } catch (e) { return { dismissed: false, leads: [] }; }
}
function saveStore(st) { try { localStorage.setItem(STORE_KEY, JSON.stringify(st)); } catch (e) { /* storage unavailable */ } }

/* ---------- Partner insurers ---------- */
const str = (x, n) => (typeof x === "string" ? x.trim().slice(0, n) : "");
export function insurersClean(d) {
  const list = d && Array.isArray(d.insurers) ? d.insurers : [];
  return list.map((x) => {
    if (!x || typeof x.id !== "string" || !/^[a-z0-9-]{2,40}$/.test(x.id) || str(x.name, 80).length < 2) return null;
    return {
      id: x.id, name: str(x.name, 80),
      frn: typeof x.fca_frn === "string" && /^[0-9]{6,7}$/.test(x.fca_frn) ? x.fca_frn : "",
      places: Array.isArray(x.places) ? x.places.filter((p) => typeof p === "string") : [],
      certificate: str(x.certificate_wording, 300)
    };
  }).filter(Boolean);
}
function loadInsurers() {
  fetch("data/insurers.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => {
    INSURERS = insurersClean(d);
    if (S && S.view === "insurer") render();
  });
}
/* Offers only where an insurer covers this place and the Worker is set up to pass details on. */
export const offers = () => (INSURERS && workerUrl() ? INSURERS.filter((p) => p.places.includes(S.nation)) : []);

/* ---------- The guide ---------- */
function neutralHtml() {
  const J = jur();
  const covers = GUIDE.filter((x) => x.kind === "cover"), checks = GUIDE.filter((x) => x.kind === "check");
  const links = LOCAL && LOCAL.places && Array.isArray(LOCAL.places[S.nation]) ? LOCAL.places[S.nation].filter((l) => l.type === "insurance") : [];
  return `<div class="card ins" id="ins-neutral"><p>${J.uk ? t("insurer.required_uk") : t("insurer.required_other")}</p><p class="small">${t("insurer.certificate_note")}</p></div>
    <div class="card ins" id="ins-types"><h2>${t("insurer.types_heading")}</h2><dl class="ins-dl">${covers.map((c) => `<dt>${esc(c.title)}</dt><dd>${esc(c.text)}</dd>`).join("")}</dl></div>
    <div class="card ins" id="ins-checks"><h2>${t("insurer.checks_heading")}</h2><ul class="ins-list">${checks.map((c) => `<li><b>${esc(c.title)}.</b> ${esc(c.text)}</li>`).join("")}</ul></div>
    <div class="card ins" id="ins-independent"><h2>${t("insurer.independent_heading")}</h2>${links.length
      ? `<ul class="ins-list">${links.map((l) => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.name)}</a>${l.by ? ` <span class="small">(${esc(l.by)})</span>` : ""}${l.note ? `<br><span class="small">${esc(l.note)}</span>` : ""}</li>`).join("")}</ul>`
      : `<p class="small">${t("insurer.independent_none")}</p><button class="btn ghost" data-go="local">${t("insurer.open_local")}</button>`}</div>`;
}

function profile() {
  const b = breed(), area = areaKey(S.local && S.local.area);
  return { first: String(S.name || "").trim().split(/\s+/)[0] || "", breed: b ? b.name : "", district: /^[A-Z]{1,2}[0-9][A-Z0-9]?$/.test(area) ? area : "" };
}
function offerHtml(p) {
  const name = esc(p.name), mine = loadStore().leads.find((l) => l.insurer === p.id && !l.withdrawn_at);
  const head = `<p class="ins-paid">${t("insurer.offer_label")}</p><h2 id="ins-offer-h-${p.id}">${t("insurer.offer_title", { insurer: name })}</h2>
    <p>${t("insurer.offer_intro", { insurer: name })}</p><p class="small">${t("insurer.offer_fee", { insurer: name })}</p>
    ${p.frn ? `<p class="small">${t("insurer.offer_fca", { insurer: name, frn: esc(p.frn) })}</p>` : ""}
    ${p.certificate ? `<p class="small">${t("insurer.offer_certificate", { insurer: name, wording: esc(p.certificate) })}</p>` : ""}`;
  if (mine) return `<section class="card ins ins-offer" id="ins-offer-${p.id}" aria-labelledby="ins-offer-h-${p.id}">${head}<div class="ok"><p>${t("insurer.shared", { insurer: name })}</p></div></section>`;
  const v = profile();
  const field = (id, label, value, attrs) => `<div class="ins-field"><label for="${id}">${label}</label><input id="${id}" value="${esc(value)}" ${attrs}></div>`;
  return `<section class="card ins ins-offer" id="ins-offer-${p.id}" aria-labelledby="ins-offer-h-${p.id}">${head}
    <h3>${t("insurer.fields_heading", { insurer: name })}</h3>
    ${field("ins-first", t("insurer.first_name_label"), v.first, 'type="text" maxlength="40" autocomplete="given-name"')}
    ${field("ins-email", t("insurer.email_label"), (window.TRCloud && TRCloud.user && TRCloud.user() && TRCloud.user().email) || "", 'type="email" maxlength="254" autocomplete="email" inputmode="email" spellcheck="false"')}
    ${field("ins-age", t("insurer.age_label"), "", 'type="number" min="0" max="520" step="1" inputmode="numeric"')}
    <dl class="ins-dl"><dt>${t("insurer.field.breed")}</dt><dd id="ins-breed">${v.breed ? esc(v.breed) : t("insurer.not_given")}</dd></dl>
    ${field("ins-district", t("insurer.district_label"), v.district, 'type="text" maxlength="8" autocomplete="off" autocapitalize="characters"')}
    <label class="eng-tick"><input type="checkbox" id="ins-consent" data-insurer="${p.id}"> <span id="ins-consent-text">${esc(t("insurer.consent_wording", { insurer: p.name }))}</span></label>
    <button class="btn" data-act="inshare" data-insurer="${p.id}" id="ins-share" disabled>${t("insurer.share", { insurer: name })}</button>
    <p class="small" id="ins-msg" role="status" aria-live="polite">${esc(IN.msg)}</p></section>`;
}

export function vInsurer() {
  return `<button class="btn ghost" data-go="${esc(IN.from || "road")}" style="align-self:flex-start">${t("insurer.back")}</button>
    <div><h1>${t("insurer.title")}</h1><p class="lede">${t("insurer.lede")}</p></div>
    ${neutralHtml()}${offers().map(offerHtml).join("")}`;
}

/* ---------- Sharing (only from a ticked box) ---------- */
function say(m) { IN.msg = m; const el = $("#ins-msg"); if (el) el.textContent = m; }
function newRid() { try { return crypto.randomUUID(); } catch (e) { return "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 12); } }
async function authHeader() {
  if (!signedIn() || typeof TRCloud.accessToken !== "function") return {};
  const r = await TRCloud.accessToken();
  return r && r.ok ? { Authorization: "Bearer " + r.token } : {};
}
function errorText(code) {
  if (code === "sign_in") return t("insurer.err.sign_in");
  if (code === "bad_fields") return t("insurer.err.fields");
  if (code === "consent_required" || code === "consent_fields") return t("insurer.err.consent");
  return t("insurer.err.unavailable");
}

async function share(d) {
  const p = (INSURERS || []).find((x) => x.id === d.insurer), box = $("#ins-consent");
  if (!p || IN.busy) return;
  /* The one rule that matters most: no ticked box, nothing leaves the device. */
  if (!box || !box.checked) return say(t("insurer.err.consent"));
  const first = ($("#ins-first").value || "").trim(), email = ($("#ins-email").value || "").trim().toLowerCase();
  const ageRaw = ($("#ins-age").value || "").trim(), age = ageRaw === "" ? null : Number(ageRaw);
  const district = areaKey($("#ins-district").value || "");
  const okDistrict = district === "" || /^[A-Z]{1,2}[0-9][A-Z0-9]?$/.test(district);
  if (!first || first.length > 40 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || (age !== null && !(Number.isInteger(age) && age >= 0 && age <= 520)) || !okDistrict) return say(t("insurer.err.fields"));
  const b = breed();
  IN.busy = true; IN.rid = IN.rid || newRid();
  const btn = $("#ins-share"); if (btn) { btn.disabled = true; btn.textContent = t("insurer.sharing"); }
  say("");
  const body = { insurer: p.id, requestId: IN.rid, first_name: first, email, puppy_age_weeks: age, breed: b ? b.name : null, postcode_district: district || null, locale: S.locale || "en",
    consent: { granted: true, wording: t("insurer.consent_wording", { insurer: p.name }), version: CONSENT_VERSION, fields: FIELDS.slice() } };
  let res = null, out = null;
  try {
    res = await fetch(workerUrl() + "/lead", { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, await authHeader()), body: plainJson(body) });
    out = await res.json().catch(() => null);
  } catch (e) { res = null; }
  IN.busy = false;
  if (res && res.ok && out && out.ok) {
    const st = loadStore();
    if (out.lead_id && !st.leads.some((l) => l.lead_id === out.lead_id)) st.leads.push({ lead_id: out.lead_id, token: out.withdraw_token || "", insurer: p.id, name: p.name, at: Date.now() });
    saveStore(st); IN.rid = ""; IN.msg = "";
    track("insurer_shared", { insurer: p.id });
    return render();
  }
  if (btn) { btn.disabled = !box.checked; btn.textContent = t("insurer.share", { insurer: p.name }); }
  const code = out && out.error;
  say(!res ? t("insurer.err.network") : errorText(code));
}

async function withdraw(d) {
  const st = loadStore(), l = st.leads.find((x) => x.lead_id === d.lead);
  if (!l || l.withdrawn_at || IN.busy) return;
  IN.busy = true;
  const msg = $("#ins-me-msg"); if (msg) msg.textContent = t("insurer.withdrawing");
  let ok = false;
  try {
    const res = await fetch(workerUrl() + "/withdraw", { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, await authHeader()), body: plainJson({ lead_id: l.lead_id, token: l.token }) });
    const out = await res.json().catch(() => null);
    ok = res.ok && out && out.ok;
  } catch (e) { ok = false; }
  IN.busy = false;
  if (!ok) { const m = $("#ins-me-msg"); if (m) m.textContent = t("insurer.withdraw_failed"); return; }
  l.withdrawn_at = Date.now(); l.token = "";
  saveStore(st);
  track("insurer_withdrawn", { insurer: l.insurer });
  render();
}

/* ---------- Cards on stop 10 and in Me ---------- */
function stopCardHtml() {
  return `<div class="card" id="ins-stop"><h3>${t("insurer.card_title")}</h3><p class="small">${t("insurer.card_lede")}</p>
    <div class="row"><button class="btn ghost" data-act="insopen">${t("insurer.read_guide")}</button><button class="btn ghost" data-act="insdismiss">${t("insurer.not_now")}</button></div></div>`;
}
function meCardHtml(leads) {
  return `<div class="card" id="ins-me">${meHead(t("insurer.me_title"))}<ul class="ins-list">${leads.map((l) => {
    const name = esc(l.name || l.insurer), date = formatDate(l.at || Date.now(), { day: "numeric", month: "long", year: "numeric" });
    return l.withdrawn_at ? `<li>${t("insurer.withdrawn", { insurer: name, date: formatDate(l.withdrawn_at, { day: "numeric", month: "long", year: "numeric" }) })}</li>`
      : `<li>${t("insurer.me_item", { insurer: name, date })} <button class="btn ghost" data-act="inswithdraw" data-lead="${esc(l.lead_id)}">${t("insurer.withdraw")}</button></li>`;
  }).join("")}</ul><p class="small" id="ins-me-msg" role="status" aria-live="polite"></p></div>`;
}

if (ON) {
  addStrings("insurer");
  onContent("insurer", (d) => { GUIDE = d && Array.isArray(d.items) ? d.items : []; });
  loadInsurers();
  registerView("insurer", vInsurer);
  registerAction("insopen", () => { IN.from = S.view === "stop" ? "stop" : S.view || "road"; IN.msg = ""; track("insurer_guide_opened", { from: IN.from }); go("insurer"); });
  registerAction("insdismiss", () => { const st = loadStore(); st.dismissed = true; saveStore(st); const c = $("#ins-stop"); if (c) c.remove(); });
  registerAction("inshare", (d) => { share(d); });
  registerAction("inswithdraw", (d) => { withdraw(d); });
  onChange("#ins-consent", (el) => { const b = $("#ins-share"); if (b) b.disabled = !el.checked || IN.busy; if (el.checked) say(""); });
  onAfterRender(() => {
    const view = $("#view"); if (!view) return;
    if (S.view === "stop" && S.stop === 10 && !$("#ins-stop") && !loadStore().dismissed) {
      const stage = view.querySelector(".card.stage");
      (stage || view.lastElementChild || view).insertAdjacentHTML(stage ? "afterend" : "beforeend", stopCardHtml());
    }
    if (S.view === "me" && !$("#ins-me")) {
      const leads = loadStore().leads;
      if (leads.length) { const local = $("#me-local"); if (local) local.insertAdjacentHTML("beforebegin", meCardHtml(leads)); else view.insertAdjacentHTML("beforeend", meCardHtml(leads)); }
    }
  });
}
