/* Local help: your area, official links, how to choose, partners. */
import { onContent } from "../core/content.js";
import { inEnglish, langEn, t, whenStrings } from "../core/i18n.js";
import { onBoot, registerAction, registerMeCard, registerView } from "../core/registry.js";
import { render } from "../core/router.js";
import { S, save } from "../core/state.js";
import { $, esc, meHead } from "../core/ui.js";
import { track } from "../core/util.js";
import { circlesCard, comm } from "./circles-state.js";
import { jur } from "./places.js";
registerMeCard("me-local", "community");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

/* ---------- Local and community ---------- */
/* Near you: official registers and directories for where you live (www/data/local-links.json), "How to choose" cards
   built from the lessons, puppy prep circles (meet-ups, only when accounts are on) and partners (www/data/partners.json,
   hidden while empty). The area someone types stays on this phone. It only leaves it as a search term in a link they tap,
   and only for sites where data/local-links.json names a confirmed search parameter. */
export let LOCAL, PARTNERS = [], localFrom = "road";
export const LOCAL_TYPES = [];
export const PARTNER_TYPES = ["vet", "trainer", "class", "insurance", "rescue", "walker", "daycare", "groomer", "shop", "other"];
/* What we ask of every partner (shown under "Why they're here" and in README.md). */
export const PARTNER_CRITERIA = [];
/* "EH6 4AB" -> "EH6". Mirrors area_key() in supabase/migrations/0002_community.sql, so the exact place is never kept. */
export function areaKey(raw) {
  const v = String(raw == null ? "" : raw).slice(0, 60).toUpperCase().replace(/[^A-Z0-9ÄÖÜÉÈÊÀÂÎÔÛÇ' -]/g, " ").replace(/\s+/g, " ").trim();
  const m = /^([A-Z]{1,2}[0-9][A-Z0-9]?) ?[0-9][A-Z]{2}$/.exec(v);
  return (m ? m[1] : v).slice(0, 40);
}
/* Phone numbers, emails, links and exact addresses. The same checks as has_contact_details() in the database. */
export const CONTACT_RX = [
  /(\+|\b0)[0-9]([ ().-]?[0-9]){8,}/, /\b\(?[2-9][0-9]{2}\)?[ .-]?[0-9]{3}[ .-]?[0-9]{4}\b/, /[^\s@]+@[^\s@]+\.[a-z]{2,}/i, /(https?:\/\/|www\.)/i,
  /\b[0-9]{1,4}[a-z]?,?\s+([a-z'-]+\s+){0,2}(street|st|road|rd|avenue|ave|lane|ln|close|drive|dr|crescent|court|terrace|gardens|grove|mews|square|strasse|straße|gasse|allee|rue)(?![a-zß])/i,
  /(straße|strasse|gasse|allee|weg)\s*[0-9]{1,4}\b/i, /\b(flat|apartment|apt|unit)\s*[0-9]/i, /\b[a-z]{1,2}[0-9][a-z0-9]?\s*[0-9][abd-hjlnp-uw-z]{2}\b/i,
  /\bmy\s+(house|home|flat|place|garden|address)\b/i
];
export const val = (id) => (($("#" + id) || {}).value || "").trim();
export const hasContact = (t) => CONTACT_RX.some((rx) => rx.test(String(t || "")));
export let CONTACT_MSG = "";
whenStrings(() => { CONTACT_MSG = t("local.please_take_out_phone_numbers"); });

export function localPreview() { return !!(window.claude || /claude/i.test(location.hostname) || !/^https?:$/.test(location.protocol) && !window.Capacitor); }
export function loadLocal() {
  /* Like the media manifest: not in the Claude preview (external files are blocked there) or when opened as a file. */
  if (localPreview()) { LOCAL = null; return; }
  const get = (f) => fetch(f, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  Promise.all([get("data/local-links.json"), get("data/partners.json")]).then(([l, p]) => {
    LOCAL = localClean(l); PARTNERS = partnersClean(p);
    if (S.view === "local") { const y = $("#view").scrollTop; render(); $("#view").scrollTop = y; }
  });
}
export const httpsUrl = (u) => typeof u === "string" && /^https:\/\/[^\s"<>]+$/.test(u) && u.length < 400;
export const str = (x, n) => (typeof x === "string" ? x.trim().slice(0, n) : "");
export function linkClean(x) {
  if (!x || !httpsUrl(x.url) || !LOCAL_TYPES.some((t) => t[0] === x.type) || !str(x.name, 120)) return null;
  const q = x.query && typeof x.query.param === "string" && /^[A-Za-z0-9_.-]{1,40}$/.test(x.query.param) ? { param: x.query.param } : null;
  return { type: x.type, name: str(x.name, 120), by: str(x.by, 160), url: x.url, note: str(x.note, 300), query: q, search: x.search === true || !!q };
}
export function localClean(d) {
  if (!d || typeof d !== "object" || !d.places || typeof d.places !== "object") return null;
  const sets = d.sets && typeof d.sets === "object" ? d.sets : {}, places = {};
  for (const id in d.places) {
    const p = d.places[id] || {}, from = Array.isArray(p.sets) ? p.sets.filter((s) => Array.isArray(sets[s])).flatMap((s) => sets[s]) : [];
    places[id] = from.concat(Array.isArray(p.links) ? p.links : []).map(linkClean).filter(Boolean);
  }
  return { checked: str(d.checked, 10), how: str(d.how_checked, 400), places };
}
export function partnersClean(d) {
  const list = d && Array.isArray(d.partners) ? d.partners : [];
  return list.map((x) => {
    if (!x || !httpsUrl(x.url) || !str(x.name, 80) || !str(x.offer, 300)) return null;
    /* Never breeders or puppy sellers, whatever the file says. */
    if (!PARTNER_TYPES.includes(x.type) || /\b(breeders?|breeding|puppies for sale|puppy sales?|stud dogs?|sell(s|ing)? (puppies|dogs))\b/i.test([x.name, x.offer, x.type].join(" "))) return null;
    if (x.until && !(new Date(x.until) > new Date())) return null;
    return { name: str(x.name, 80), type: x.type, area: str(x.area, 60) || t("local.national"), offer: str(x.offer, 300), url: x.url,
      paid: x.paid === true, referral: x.referral === true, why: Array.isArray(x.why) ? x.why.map((w) => str(w, 200)).filter(Boolean).slice(0, 6) : [],
      places: Array.isArray(x.places) ? x.places.filter((p) => typeof p === "string") : null };
  }).filter(Boolean);
}
export function localUrl(l) {
  const a = S.local.area;
  if (!l.query || !a) return l.url;
  return l.url + (l.url.includes("?") ? "&" : "?") + encodeURIComponent(l.query.param) + "=" + encodeURIComponent(a);
}

export function localRoadCard() {
  const L = S.local;
  return `<div class="card road-side" id="road-local"><div class="row"><h3 class="grow">${t("local.local_help")}</h3>${L.vet ? `<span class="chip good">${t("local.vet_found")}</span>` : ""}</div>
    <p class="small">${t("local.official_registers_for_vets_reward")}</p><button class="btn ghost" data-go="local">${t("local.find_help_near_you")}</button></div>`;
}
export function localMeCard() {
  return `<div class="card" id="me-local">${meHead(t("local.local_help"))}<p class="small">${S.local.area ? t("local.your_area_saved", { area: esc(S.local.area) }) : t("local.find_vets_trainers_classes_and")}</p><button class="btn ghost" data-go="local">${t("local.open_local")}</button></div>`;
}

export function vLocal() {
  const J = jur();
  return `<button class="btn ghost" data-go="${localFrom}" style="align-self:flex-start">${t("local.back")}</button>
    <div><h1>${t("local.local_help")}</h1><p class="lede">${t("local.find_trustworthy_help_near_you")}</p></div>
    ${localAreaHtml(J)}${localFindHtml(J)}${localChooseHtml()}${circlesCard()}${partnersHtml()}
    <p class="note">${t("local.we_do_not_run_or")}</p>`;
}
export function localAreaHtml(J) {
  const a = S.local.area;
  return `<div class="card" id="local-area"><label for="local-area-in"><h3>${t("local.your_area_2")}</h3></label>
    <p class="small">${t("local.a_postcode_district_like_eh6")}</p>
    <div class="pair"><input type="text" id="local-area-in" maxlength="40" autocomplete="off" placeholder="${t("local.postcode_district_or_town")}" value="${esc(a)}"><button class="btn" data-act="localarea">${t("local.save")}</button></div>
    <p class="small" id="local-area-msg" role="status" aria-live="polite">${a ? `${t("local.saved_area", { area: esc(a) })} <button class="linkbtn" data-act="localclear">${t("local.clear_it")}</button>` : ""}</p>
    <p class="small">${t("local.links_are_for", { place: esc(J.name), settings: `<button class="linkbtn" data-go="me" data-me="me-settings">${t("local.me_settings")}</button>` })}</p></div>`;
}
export function localFindHtml(J) {
  const L = S.local;
  let body;
  if (LOCAL === undefined) body = `<p class="small">${t("local.loading_the_list")}</p>`;
  else if (LOCAL === null) body = `<p class="small">${t("local.the_list_of_official_links")}</p>`;
  else {
    const links = LOCAL.places[J.id] || [];
    if (!links.length) body = `<p class="small">${t("local.we_have_not_checked_official", { name: esc(J.name) })}</p>`;
    else body = LOCAL_TYPES.filter(([t]) => links.some((l) => l.type === t)).map(([tt, label]) => `<div class="lgroup" data-type="${tt}"><h4>${esc(label)}</h4><ul class="links">${links.filter((l) => l.type === tt).map((l) => {
      const q = l.query && L.area;
      return `<li><a href="${esc(localUrl(l))}" target="_blank" rel="noopener noreferrer" data-ltype="${l.type}"${langEn()}>${esc(l.name)}</a><span class="small">${inEnglish(esc(l.by) + (l.note ? ". " + esc(l.note) : ""))}${L.area && l.search && !q ? ` ${t("local.search_there_for_area", { area: esc(L.area) })}` : ""}${q ? ` ${t("local.opens_with_area", { area: esc(L.area) })}` : ""}</span></li>`;
    }).join("")}</ul>${tt === "vet" ? localVetHtml() : ""}</div>`).join("") + (LOCAL.checked ? `<p class="small">${t("local.links_checked", { checked: esc(LOCAL.checked), how: inEnglish(esc(LOCAL.how)) })}</p>` : "");
  }
  return `<div class="card" id="local-find"><h3>${t("local.find_help_near_you")}</h3><p class="small">${t("local.official_and_recognised_registers_and")}</p>${body}</div>`;
}
export function localVetHtml() {
  const L = S.local;
  if (L.vet) return `<p class="ok small" id="local-vet"><b>${t("local.youve_found_a_vet_youd")}</b> ${t("local.register_before_your_puppy_comes")}</p>`;
  return `<div id="local-vet" class="stack" style="gap:6px"><button class="btn ghost" data-act="localvet" ${L.vetOpened ? "" : "disabled"}>${t("local.ive_found_a_vet_id")}</button><p class="small">${L.vetOpened ? t("local.found_one_mark_it_here") : t("local.open_a_vet_finder_above")}</p></div>`;
}
export const CHOOSE = [];
onContent("local", (c) => {
  LOCAL_TYPES.push(...c.linkTypes.map((x) => [x.id, x.label]));
  PARTNER_CRITERIA.push(...c.partnerCriteria.map((x) => x.text));
  CHOOSE.push(...c.choose.map((x) => [x.id, x.title, x.tips]));
});
export function localChooseHtml() {
  return `<div class="card" id="local-choose"><h3>${t("local.how_to_choose")}</h3><p class="small">${t("local.from_the_lessons_in_the")}</p>
    ${CHOOSE.map(([id, t, tips]) => `<details data-choose="${id}"><summary>${esc(t)}</summary><ul class="small rules-list">${tips.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></details>`).join("")}</div>`;
}
export function localDo(kind) {
  const L = S.local;
  if (kind === "localarea") {
    const a = areaKey(val("local-area-in"));
    if (a.length < 2) { const m = $("#local-area-msg"); if (m) m.textContent = t("local.type_a_postcode_district_like"); return; }
    if (a !== L.area) { L.area = a; comm.list = null; comm.listArea = ""; track("local_area_set"); }
  } else if (kind === "localclear") { L.area = ""; comm.list = null; comm.listArea = ""; }
  else if (kind === "localvet") { if (!L.vetOpened) return; L.vet = true; }
  save(); const y = $("#view").scrollTop; render(); $("#view").scrollTop = y;
  const f = $(kind === "localvet" ? "#local-vet" : "#local-area-in"); if (f) { if (kind === "localvet") f.setAttribute("tabindex", "-1"); f.focus(); }
}

export function partnersHtml() {
  const list = PARTNERS.filter((p) => !p.places || p.places.includes(S.nation));
  if (!list.length) return "";
  return `<div class="card" id="partners"><h3>${t("local.partners_and_perks")}</h3><p class="small">${t("local.businesses_we_have_checked_some")}</p>
    <ul class="partners">${list.map((p) => `<li><div class="row"><b class="grow"${langEn()}>${esc(p.name)}</b>${p.paid ? `<span class="chip warn">${t("local.paid_partnership")}</span>` : ""}${p.referral ? `<span class="chip warn">${t("local.referral_link_we_may_earn")}</span>` : ""}</div>
      <p class="small">${esc(p.type)} · ${esc(p.area)}</p><p${langEn()}>${esc(p.offer)}</p><a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer${p.paid || p.referral ? " sponsored" : ""}" data-ltype="partner">${t("local.visit", { name: inEnglish(esc(p.name)) })}</a>
      <details><summary>${t("local.why_theyre_here")}</summary><ul class="small rules-list">${(p.why.length ? p.why : []).map((w) => `<li${langEn()}>${esc(w)}</li>`).concat(PARTNER_CRITERIA.map((w) => `<li>${esc(w)}</li>`)).join("")}</ul></details></li>`).join("")}</ul></div>`;
}
onBoot(() => document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest("a[data-ltype]"); if (!a) return;
  const type = a.dataset.ltype;
  track("local_link_opened", { type });
  if (type === "vet" && !S.local.vetOpened) { S.local.vetOpened = true; save(); const v = $("#local-vet"); if (v) v.outerHTML = localVetHtml(); }
}));
onBoot(() => document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target && e.target.id === "local-area-in") { e.preventDefault(); localDo("localarea"); } }));
registerAction(["localarea", "localclear", "localvet"], (d, b, e) => {
  return localDo(d.act);
});
registerView("local", vLocal, { tab: () => (localFrom === "me" ? "me" : "road") });
/* Other modules cannot assign to an imported binding, so they call these. */
export function setLocalFrom(v) { localFrom = v; }
