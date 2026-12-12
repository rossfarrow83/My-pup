/* Verified provider directory in Near you (directory flag, off; docs/directory.md; supabase/migrations/0026_directory.sql).
   Vets, accredited trainers and behaviourists, groomers, dog walkers and sitters, boarding and day care, and rescues that
   applied on provider-apply.html and that staff checked by hand. Loaded with later(...) only when the flag is on; with
   the flag on, it shows nothing unless accounts (Supabase) are configured and the place chosen is in the UK.

   Privacy: the area someone types stays on this phone. When it is a postcode district ("EH6"), only its postcode AREA
   letters ("EH", a region of many districts) are sent, to fetch the approved listings there; for a town, every
   approved listing is fetched. Which listings serve the district or town is worked out here, on the phone. Nothing is
   kept: the list lives in memory until the app is closed.

   Each listing says when we verified it and what we checked, carries the same paid partnership and referral labels as
   partners, and links to "Report a problem with this listing" on the support page (the existing concerns flow).
   Listings are in alphabetical order: payment never changes the order or who is listed. Breeders and puppy or kitten
   sellers are never shown, whatever the server sends. */
import { addStrings } from "../core/content.js";
import { formatDate, formatNumber, plainJson, t } from "../core/i18n.js";
import { onAfterRender, onChange, registerAction } from "../core/registry.js";
import { S } from "../core/state.js";
import { $, esc } from "../core/ui.js";
import { cloudOn } from "./account.js";
import { localPreview } from "./local.js";

addStrings("directory");

export const DIR_TYPES = ["vet", "trainer", "behaviourist", "groomer", "walker", "boarding", "rescue"];
export const DIR_CHECKS = ["rcvs", "body_accepted", "membership", "insurance", "licence", "charity", "identity", "not_breeder", "methods"];
const UK = ["eng", "sco", "wal", "ni"];
const DISTRICT = /^[A-Z]{1,2}[0-9][A-Z0-9]?$/;
const BREEDER = /\b(breed(er|ers|ing)|pupp(y|ies) for sale|kittens? for sale|(puppy|kitten) sales?|stud (dogs?|cats?)|sell(s|ing)? (puppies|kittens|dogs|cats)|litters? (available|due))\b/i;

/* What is on screen. list: undefined (not asked yet), null (loading), [] or listings; err: true when it failed. */
export const DIR = { key: null, list: undefined, err: false, type: "" };

const str = (x, n) => (typeof x === "string" ? x.trim().slice(0, n) : "");
const https = (u) => typeof u === "string" && /^https:\/\/[^\s"<>']+$/.test(u) && u.length <= 300;
const config = () => {
  const c = window.TR_CONFIG || {}, url = typeof c.supabaseUrl === "string" ? c.supabaseUrl.trim().replace(/\/+$/, "") : "";
  const key = typeof c.supabaseAnonKey === "string" ? c.supabaseAnonKey.trim() : "";
  return url && key ? { url, key } : null;
};
/* Shown at all: accounts configured, not the preview or a file, and a place in the UK (the listings are UK only). */
export const dirOn = () => !!(cloudOn() && config() && !localPreview() && UK.includes(S.nation));

/* The postcode area letters of a district ("EH6" -> "EH"), or "" for a town (every listing is fetched). */
export function areaLetters(area) { const a = String(area || "").toUpperCase(); return DISTRICT.test(a) ? /^[A-Z]+/.exec(a)[0] : ""; }
/* Does a listing serve the area typed? A district must be one of its districts; a town, its town. */
export function serves(l, area) {
  const a = String(area || "").toUpperCase().trim();
  if (!a) return false;
  return DISTRICT.test(a) ? l.areas.includes(a) : l.town.toUpperCase() === a;
}
/* Only the fields we show, checked; anything that looks like a breeder or seller is dropped. */
export function listingClean(x) {
  if (!x || typeof x !== "object" || !DIR_TYPES.includes(x.type) || !str(x.name, 120) || !str(x.ref, 12) || !/^\d{4}-\d{2}-\d{2}$/.test(x.verified_on || "")) return null;
  const l = {
    ref: str(x.ref, 12), type: x.type, name: str(x.name, 120), description: str(x.description, 300), website: https(x.website) ? x.website : "",
    phone: /^\+?[0-9][0-9 ()-]{5,24}$/.test(x.phone || "") ? x.phone : "", email: /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(x.email || "") ? str(x.email, 254) : "",
    town: str(x.town, 60), areas: Array.isArray(x.areas) ? x.areas.filter((a) => typeof a === "string" && DISTRICT.test(a)) : [],
    body: str(x.body, 160), checked: Array.isArray(x.checked) ? x.checked.filter((c) => DIR_CHECKS.includes(c)) : [],
    verified: x.verified_on, paid: x.paid === true, referral: x.referral === true
  };
  if (BREEDER.test([l.name, l.description, l.website].join(" "))) return null;
  return l;
}

/* One call to directory_listings with the public key, never with the person's session: the listings are public and
   who looked is nobody's business. */
export async function fetchListings(letters) {
  const c = config();
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), 15000) : 0;
  try {
    const res = await fetch(c.url + "/rest/v1/rpc/directory_listings", {
      method: "POST", headers: { apikey: c.key, Authorization: "Bearer " + c.key, "Content-Type": "application/json" },
      body: plainJson({ p_area: letters || null }), credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", signal: ctl ? ctl.signal : undefined
    });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data) ? data.map(listingClean).filter(Boolean) : null;
  } catch (e) { return null; } finally { clearTimeout(timer); }
}
function load() {
  const key = areaLetters(S.local.area);
  /* Once per area letters: a failed call waits for Try again rather than being repeated on every screen draw. */
  if (DIR.key === key && DIR.list !== undefined) return;
  DIR.key = key; DIR.list = null; DIR.err = false;
  fetchListings(key).then((list) => {
    if (DIR.key !== key) return;
    DIR.list = list || []; DIR.err = !list;
    redraw();
  });
}

/* ---------- Drawing ---------- */
const dateOf = (iso) => formatDate(Date.parse(iso + "T12:00:00Z"), { day: "numeric", month: "long", year: "numeric" });
function reportUrl(l) {
  return "support.html?category=other&about=" + encodeURIComponent(t("directory.report_about", { ref: l.ref, name: l.name }).slice(0, 200));
}
function itemHtml(l) {
  const checked = l.checked.map((c) => `<li>${esc(c === "membership" && l.body ? t("directory.check.membership_of", { body: l.body }) : t("directory.check." + c))}</li>`).join("");
  const contact = [l.website ? `<a href="${esc(l.website)}" target="_blank" rel="noopener noreferrer${l.paid || l.referral ? " sponsored" : ""}">${t("directory.website", { name: esc(l.name) })}</a>` : "",
    l.phone ? `<span>${t("directory.phone", { phone: esc(l.phone) })}</span>` : "", l.email ? `<span>${t("directory.email", { email: esc(l.email) })}</span>` : ""].filter(Boolean).join("");
  return `<li class="sub" data-ref="${esc(l.ref)}" data-dtype="${l.type}"><div class="row"><b class="grow">${esc(l.name)}</b>${l.paid ? `<span class="chip warn">${t("local.paid_partnership")}</span>` : ""}${l.referral ? `<span class="chip warn">${t("local.referral_link_we_may_earn")}</span>` : ""}</div>
    <p class="small">${esc(t("directory.type." + l.type))} · ${esc(l.town)}</p>${l.description ? `<p>${esc(l.description)}</p>` : ""}
    ${contact ? `<div class="stack" style="gap:2px">${contact}</div>` : ""}
    <details class="dir-checked"><summary>${t("directory.verified_on", { date: esc(dateOf(l.verified)) })}</summary><ul class="small rules-list">${checked}</ul>
      <p class="small">${t("directory.not_checked")}</p></details>
    <a class="small dir-report" href="${esc(reportUrl(l))}">${t("directory.report")}</a></li>`;
}
export function shown() {
  const area = S.local.area;
  return (DIR.list || []).filter((l) => serves(l, area) && (!DIR.type || l.type === DIR.type));
}
function listHtml() {
  if (DIR.err) return `<p class="small" id="dir-error">${t("directory.could_not_load")} <button class="linkbtn" data-act="dirretry">${t("directory.try_again")}</button></p>`;
  if (DIR.list === null || DIR.list === undefined) return `<p class="small" id="dir-loading">${t("directory.loading")}</p>`;
  const list = shown();
  if (!list.length) return `<p class="small" id="dir-none">${DIR.type ? t("directory.none_of_type", { area: esc(S.local.area) }) : t("directory.none", { area: esc(S.local.area) })}</p>`;
  return `<ul class="partners" id="dir-items">${list.map(itemHtml).join("")}</ul>`;
}
function countText() {
  if (DIR.err || !Array.isArray(DIR.list)) return "";
  return t("directory.count", { count: shown().length, n: formatNumber(shown().length), area: S.local.area });
}
export function directoryHtml() {
  const area = S.local.area;
  const body = !area ? `<p class="small" id="dir-noarea">${t("directory.add_area")}</p>`
    : `<label for="dir-type">${t("directory.show")}</label><select id="dir-type" class="sel"><option value="">${t("directory.all_types")}</option>${DIR_TYPES.map((x) => `<option value="${x}" ${DIR.type === x ? "selected" : ""}>${esc(t("directory.types." + x))}</option>`).join("")}</select>
      <p class="small" id="dir-count" role="status" aria-live="polite">${esc(countText())}</p><div id="dir-list">${listHtml()}</div>`;
  return `<div class="card" id="directory"><h3>${t("directory.title")}</h3><p class="small">${t("directory.intro")}</p>${body}
    <details><summary>${t("directory.how_we_check")}</summary><ul class="small rules-list">${[t("directory.how_1"), t("directory.how_2"), t("directory.how_3"), t("directory.how_4"), t("directory.how_5")].map((x) => `<li>${x}</li>`).join("")}</ul></details>
    <p class="small">${t("directory.apply", { link: `<a href="provider-apply.html">${t("directory.apply_link")}</a>` })}</p></div>`;
}
/* Only the list and its count change, so keyboard focus stays where it is (on the type filter). */
function redraw() {
  const card = $("#directory"); if (!card || S.view !== "local") return;
  const list = $("#dir-list"), count = $("#dir-count");
  if (list) list.innerHTML = listHtml();
  if (count) count.textContent = countText();
}

onAfterRender(() => {
  if (S.view !== "local" || !dirOn() || $("#directory")) return;
  const after = $("#local-choose"); if (!after) return;
  after.insertAdjacentHTML("afterend", directoryHtml());
  if (S.local.area) load();
}, 58);
onChange("#dir-type", (el) => { DIR.type = DIR_TYPES.includes(el.value) ? el.value : ""; redraw(); });
registerAction("dirretry", () => { DIR.err = false; DIR.list = undefined; load(); redraw(); });
