/* Local help: your area, official links, how to choose, partners. */
import { onBoot, registerAction, registerView } from "../core/registry.js";
import { render } from "../core/router.js";
import { S, save } from "../core/state.js";
import { $, esc } from "../core/ui.js";
import { track } from "../core/util.js";
import { circlesHtml, comm, val } from "./circles.js";
import { jur } from "./places.js";

/* ---------- Local and community ---------- */
/* Near you: official registers and directories for where you live (www/data/local-links.json), "How to choose" cards
   built from the lessons, puppy prep circles (meet-ups, only when accounts are on) and partners (www/data/partners.json,
   hidden while empty). The area someone types stays on this phone. It only leaves it as a search term in a link they tap,
   and only for sites where data/local-links.json names a confirmed search parameter. */
export let LOCAL, PARTNERS = [], localFrom = "road";
export const LOCAL_TYPES = [
  ["vet", "Vets"], ["trainer", "Trainers and behaviourists"], ["class", "Classes and clubs"], ["test", "Dog-owner tests and courses"],
  ["rescue", "Rescue and rehoming"], ["council", "Council, licences and strays"], ["insurance", "Insurance guidance"], ["breeder", "Finding a puppy responsibly"]
];
export const PARTNER_TYPES = ["vet", "trainer", "class", "insurance", "rescue", "walker", "daycare", "groomer", "shop", "other"];
/* What we ask of every partner (shown under "Why they're here" and in README.md). */
export const PARTNER_CRITERIA = [
  "Reward-based methods only. No shock, spray or prong collars, and no punishment-based training.",
  "Registered professionals where a register exists, such as the RCVS for vets or the ABTC for trainers and behaviourists.",
  "Good welfare standards, checked by us before listing and again every year.",
  "Never breeders or puppy sellers."
];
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
export const hasContact = (t) => CONTACT_RX.some((rx) => rx.test(String(t || "")));
export const CONTACT_MSG = "Please take out phone numbers, email addresses, links and exact addresses. Use the name of a public place instead.";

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
    return { name: str(x.name, 80), type: x.type, area: str(x.area, 60) || "National", offer: str(x.offer, 300), url: x.url,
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
  return `<div class="card road-side" id="road-local"><div class="row"><h3 class="grow">Local help</h3>${L.vet ? `<span class="chip good">Vet found</span>` : ""}</div>
    <p class="small">Official registers for vets, reward-based trainers and puppy classes near you, and how to choose.</p><button class="btn ghost" data-go="local">Find help near you</button></div>`;
}
export function localMeCard() {
  return `<div class="card" id="me-local"><h3>Local help</h3><p class="small">${S.local.area ? "Your area: <b>" + esc(S.local.area) + "</b>. Saved on this phone only." : "Find vets, trainers, classes and rescues near you."}</p><button class="btn ghost" data-go="local">Open Local</button></div>`;
}

export function vLocal() {
  const J = jur();
  return `<button class="btn ghost" data-go="${localFrom}" style="align-self:flex-start">Back</button>
    <div><h1>Local help</h1><p class="lede">Find trustworthy help near you, and meet other new owners safely.</p></div>
    ${localAreaHtml(J)}${localFindHtml(J)}${localChooseHtml()}${circlesHtml()}${partnersHtml()}
    <p class="note">We do not run or check the businesses listed in these directories. Links open each organisation's own website.</p>`;
}
export function localAreaHtml(J) {
  const a = S.local.area;
  return `<div class="card" id="local-area"><label for="local-area-in"><h3>Your area</h3></label>
    <p class="small">A postcode district, like EH6, or a town. It stays on this phone. If you type a full postcode we keep only the first part.</p>
    <div class="pair"><input type="text" id="local-area-in" maxlength="40" autocomplete="off" placeholder="Postcode district or town" value="${esc(a)}"><button class="btn" data-act="localarea">Save</button></div>
    <p class="small" id="local-area-msg" role="status" aria-live="polite">${a ? `Saved: <b>${esc(a)}</b>. <button class="linkbtn" data-act="localclear">Clear it</button>` : ""}</p>
    <p class="small">Links below are for <b>${esc(J.name)}</b>. You can change where you live in <button class="linkbtn" data-go="me">Me, Settings</button>.</p></div>`;
}
export function localFindHtml(J) {
  const L = S.local;
  let body;
  if (LOCAL === undefined) body = `<p class="small">Loading the list...</p>`;
  else if (LOCAL === null) body = `<p class="small">The list of official links cannot load here. In the app it shows registers and directories for vets, trainers, classes and rescues where you live. For now, the How to choose cards below still apply.</p>`;
  else {
    const links = LOCAL.places[J.id] || [];
    if (!links.length) body = `<p class="small">We have not checked official links for ${esc(J.name)} yet. A good place to start is the official register of vets where you live, and your local council's website.</p>`;
    else body = LOCAL_TYPES.filter(([t]) => links.some((l) => l.type === t)).map(([t, label]) => `<div class="lgroup" data-type="${t}"><h4>${esc(label)}</h4><ul class="links">${links.filter((l) => l.type === t).map((l) => {
      const q = l.query && L.area;
      return `<li><a href="${esc(localUrl(l))}" target="_blank" rel="noopener noreferrer" data-ltype="${l.type}">${esc(l.name)}</a><span class="small">${esc(l.by)}${l.note ? ". " + esc(l.note) : ""}${L.area && l.search && !q ? ` Search there for <b>${esc(L.area)}</b>.` : ""}${q ? ` Opens with <b>${esc(L.area)}</b> filled in.` : ""}</span></li>`;
    }).join("")}</ul>${t === "vet" ? localVetHtml() : ""}</div>`).join("") + (LOCAL.checked ? `<p class="small">Links checked ${esc(LOCAL.checked)}. ${esc(LOCAL.how)}</p>` : "");
  }
  return `<div class="card" id="local-find"><h3>Find help near you</h3><p class="small">Official and recognised registers and directories. None of them pay to be here.</p>${body}</div>`;
}
export function localVetHtml() {
  const L = S.local;
  if (L.vet) return `<p class="ok small" id="local-vet"><b>You've found a vet you'd use.</b> Register before your puppy comes home, and save the practice's out-of-hours number.</p>`;
  return `<div id="local-vet" class="stack" style="gap:6px"><button class="btn ghost" data-act="localvet" ${L.vetOpened ? "" : "disabled"}>I've found a vet I'd use</button><p class="small">${L.vetOpened ? "Found one? Mark it here." : "Open a vet finder above first."}</p></div>`;
}
export const CHOOSE = [
  ["vet", "A vet", ["Register before the puppy comes home, and book a health check for the first week.", "Check the practice is on the official register (the finder above).", "Ask what happens out of hours, and save that number today.", "There is no NHS for pets. Ask about costs, and decide on insurance before the puppy comes home.", "Only a vet can diagnose and treat your dog."]],
  ["trainer", "A trainer or behaviourist", ["Choose reward-based training. The British Veterinary Association recommends it.", "Walk away from shock collars, shouting or \"showing the dog who is boss\".", "For behaviour problems, look for someone registered with the Animal Behaviour and Training Council (in the UK).", "A sudden change in behaviour can be a sign of pain. See the vet first."]],
  ["class", "A puppy class", ["Classes can start at seven to eight weeks, at least seven days after a first vaccine (American Veterinary Society of Animal Behavior). Ask your vet what is safe where you live.", "Look for small, calm classes that reward what the puppy gets right.", "Ask to watch a class before you book."]],
  ["rescue", "A rescue", ["A good rescue asks about your home and your life. Checking you is a good sign.", "Ask what they know about the dog's health, history and behaviour.", "If it ever does not work out, go back to the rescue. Never pass a dog on through an advert."]],
  ["breeder", "Breeder checks", ["See the puppy with its mother, where it was bred.", "The puppy should be at least eight weeks old and microchipped.", "Never pay before you have seen the puppy. Action Fraud gives this advice.", "Ask what health tests both parents have had.", "Use The Puppy Contract questions, and a contract.", "Warning signs: several breeds for sale, no mother to see, or a handover in a car park or at motorway services."]]
];
export function localChooseHtml() {
  return `<div class="card" id="local-choose"><h3>How to choose</h3><p class="small">From the lessons in the app.</p>
    ${CHOOSE.map(([id, t, tips]) => `<details data-choose="${id}"><summary>${esc(t)}</summary><ul class="small rules-list">${tips.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></details>`).join("")}</div>`;
}
export function localDo(kind) {
  const L = S.local;
  if (kind === "localarea") {
    const a = areaKey(val("local-area-in"));
    if (a.length < 2) { const m = $("#local-area-msg"); if (m) m.textContent = "Type a postcode district, like EH6, or a town."; return; }
    if (a !== L.area) { L.area = a; comm.list = null; comm.listArea = ""; track("local_area_set"); }
  } else if (kind === "localclear") { L.area = ""; comm.list = null; comm.listArea = ""; }
  else if (kind === "localvet") { if (!L.vetOpened) return; L.vet = true; }
  save(); const y = $("#view").scrollTop; render(); $("#view").scrollTop = y;
  const f = $(kind === "localvet" ? "#local-vet" : "#local-area-in"); if (f) { if (kind === "localvet") f.setAttribute("tabindex", "-1"); f.focus(); }
}

export function partnersHtml() {
  const list = PARTNERS.filter((p) => !p.places || p.places.includes(S.nation));
  if (!list.length) return "";
  return `<div class="card" id="partners"><h3>Partners and perks</h3><p class="small">Businesses we have checked. Some pay us or pay us a fee when you use their link; each one says so.</p>
    <ul class="partners">${list.map((p) => `<li><div class="row"><b class="grow">${esc(p.name)}</b>${p.paid ? `<span class="chip warn">Paid partnership</span>` : ""}${p.referral ? `<span class="chip warn">Referral link — we may earn a fee</span>` : ""}</div>
      <p class="small">${esc(p.type)} · ${esc(p.area)}</p><p>${esc(p.offer)}</p><a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer${p.paid || p.referral ? " sponsored" : ""}" data-ltype="partner">Visit ${esc(p.name)}</a>
      <details><summary>Why they're here</summary><ul class="small rules-list">${(p.why.length ? p.why : []).concat(PARTNER_CRITERIA).map((w) => `<li>${esc(w)}</li>`).join("")}</ul></details></li>`).join("")}</ul></div>`;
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
