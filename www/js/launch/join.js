/* The launch kit on join.html (launchKit flag in config.js, off by default; docs/launch-kit.md). js/pages.js adds this
   module only when the flag is on; with it off, join.html is exactly as before.

   - A status line (config.js launchStatus) at the top, for incidents.
   - launchAt (config.js): before it, a countdown under the introduction; from it, "Start now" instead of "Join the
     waitlist" (the form is put away; a confirmation link from an email still works).
   - At least N people have joined (launch_public_count(): confirmed people, rounded down to 5; nothing under 5).
   - A friend's invite link (join.html?invite=CODE): said plainly above the form, with "Join without the invite".
   - Campaign tags from the link (utm_*): sent with the sign-up only with consent: the app's usage statistics consent on
     this device, or the optional unticked box this module adds to the form when there are tags and no such consent.
   - After joining and after confirming: "Your place in the queue" (launch_status() with this phone's status key), the
     person's invite link with Copy, and "Share my place": a picture made here (js/launch/card.js), with its alt text,
     shared through the phone's share sheet where there is one, otherwise downloaded, and the link copied.
   The inline script in join.html calls window.TRLaunchJoin (send, confirm, confirmed, joined) when it is there.
   Wording: content/<lang>/strings-launch.json (the page is English, like the rest of join.html). */
import { BRAND, setBrand } from "../app/core/brand.js";
import { setStrings, t } from "../app/core/i18n.js";
import { analyticsConsent, capture, inviteUrl, launchPhase, readStore, strippedUrl, timeLeft, writeStore } from "../app/features/launch/campaign.js";
import { placeCanvas, toPng } from "./card.js";

const raw = window.TR_CONFIG || {};
const cfg = window.TRPages.config();
const $ = (id) => document.getElementById(id);
const el = (tag, attrs, text) => { const e = document.createElement(tag); for (const k in attrs || {}) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; };
const storage = (() => { try { localStorage.getItem("x"); return localStorage; } catch (e) { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; } })();
const getJson = (u) => fetch(u, { cache: "no-cache", credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const LANGS = ["en", "de", "cy"];
const lang = LANGS.includes((document.documentElement.lang || "en").slice(0, 2)) ? (document.documentElement.lang || "en").slice(0, 2) : "en";

/* What this page load brought, read when js/pages.js added this module (before the inline script tidies the address). */
const arrival = typeof window.TRLaunchArrival === "string" ? window.TRLaunchArrival : location.search;
const consented = analyticsConsent(storage);
const got = capture(storage, arrival, consented);
const S = { tags: got.tags, boxShown: false, status: null, timer: 0, phase: launchPhase(raw).phase };
{ const clean = strippedUrl(location.href); if (clean) { try { history.replaceState(history.state, "", clean); } catch (e) { /* keeps them */ } } }

const site = () => { const s = cfg.siteUrl || BRAND.siteUrl || ""; return /^https?:\/\//.test(s) ? s : new URL("./", location.href).href; };
const rec = () => readStore(storage);

/* ---------- Status line, countdown and "Start now" ---------- */
function statusLine() {
  const text = typeof raw.launchStatus === "string" ? raw.launchStatus.trim().slice(0, 300) : "";
  if (!text || $("lk-status")) return;
  const p = el("p", { id: "lk-status", class: "lk-status", role: "status" });
  p.appendChild(el("b", {}, t("launch.status_label") + ": "));
  p.appendChild(document.createTextNode(text));
  document.querySelector("main h1").before(p);
}
function whenText(at) {
  let time = "";
  try { time = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" }).format(new Date(at)); } catch (e) { time = ""; }
  return window.TRPages.ukDate(new Date(at).toISOString()) + (time ? ", " + time : "");
}
function countdownText(ms) {
  const l = timeLeft(ms);
  if (ms <= 60000) return t("launch.opens_soon");
  const parts = l.days ? [t("launch.days", { count: l.days }), t("launch.hours", { count: l.hours })]
    : l.hours ? [t("launch.hours", { count: l.hours }), t("launch.minutes", { count: l.minutes })] : [t("launch.minutes", { count: l.minutes })];
  const time = parts.length === 2 && !/^0\b/.test(parts[1]) ? t("launch.and", { a: parts[0], b: parts[1] }) : parts[0];
  return t("launch.opens_in", { time });
}
function countdown() {
  const ph = launchPhase(raw);
  if (ph.phase !== "before") return;
  let box = $("lk-countdown");
  if (!box) {
    box = el("div", { id: "lk-countdown", class: "lk-countdown" });
    box.appendChild(el("p", { id: "lk-when" }, t("launch.opens_on", { date: whenText(ph.at) })));
    box.appendChild(el("p", { id: "lk-left", role: "timer", class: "lk-left" }));
    document.querySelector("main .lede").after(box);
  }
  const tick = () => {
    const now = launchPhase(raw);
    if (now.phase === "open") { clearInterval(S.timer); box.remove(); open(); return; }
    $("lk-left").textContent = countdownText(now.at - Date.now());
  };
  tick();
  S.timer = setInterval(tick, 15000);
}
function open() {
  S.phase = "open";
  document.querySelector("main h1").textContent = t("launch.start_title");
  document.title = t("launch.start_doc_title");
  document.querySelector("main .lede").textContent = t("launch.start_lede");
  for (const id of ["join", "closed", "summary", "fail", "lk-invited", "lk-count"]) { const e = $(id); if (e) e.hidden = true; }
  if (!$("lk-start")) {
    const a = el("a", { id: "lk-start", class: "btn lk-startbtn", href: "./" }, t("launch.start_button"));
    document.querySelector("main .lede").after(a);
  }
  const q = $("lk-queue"); if (q) q.hidden = true;
}

/* ---------- The public count ---------- */
async function publicCount() {
  if (!cfg.ready || S.phase === "open") return;
  try {
    const res = await window.TRPages.supabasePost(cfg, "/rest/v1/rpc/launch_public_count", {});
    const n = res.ok ? await res.json() : null;
    if (typeof n !== "number" || !(n >= 5) || $("lk-count") || S.phase === "open") return;
    const p = el("p", { id: "lk-count", class: "lk-count" }, t("launch.public_count", { count: n.toLocaleString("en-GB") }));
    ($("lk-countdown") || document.querySelector("main .lede")).after(p);
  } catch (e) { /* no count: nothing shown */ }
}

/* ---------- The friend's invite and the campaign box on the form ---------- */
function inviteNote() {
  const r = rec(), form = $("join");
  if (!form || !r.invite || $("lk-invited") || S.phase === "open") return;
  const box = el("div", { id: "lk-invited", class: "note lk-invited" });
  box.appendChild(el("p", {}, t("launch.invited")));
  const b = el("button", { type: "button", class: "linkbtn", id: "lk-invite-remove" }, t("launch.invite_remove"));
  b.addEventListener("click", () => {
    const x = rec(); delete x.invite; delete x.inviteAt; writeStore(storage, x);
    box.textContent = ""; const p = el("p", { role: "status", tabindex: "-1", id: "lk-invite-gone" }, t("launch.invite_removed")); box.appendChild(p); p.focus();
  });
  box.appendChild(b);
  form.before(box);
}
function campaignBox() {
  const form = $("join");
  if (!form || !S.tags || consented || $("lk-campaign")) return;
  const tag = [S.tags.source, S.tags.campaign].filter(Boolean).join(" / ") || S.tags.medium || S.tags.content || "";
  const field = el("div", { class: "field" });
  const label = el("label", { class: "choice", for: "lk-campaign" });
  const box = el("input", { type: "checkbox", id: "lk-campaign", name: "lk-campaign" });
  label.appendChild(box); label.appendChild(document.createTextNode(" " + t("launch.campaign_box", { tag })));
  field.appendChild(label);
  const small = form.querySelector("p.small"); (small || $("submit")).before(field);
  S.boxShown = true;
}

/* ---------- Joining and confirming (called by the inline script) ---------- */
function campaignFor() {
  const r = rec();
  if (consented && (S.tags || r.tags)) return { campaign: S.tags || r.tags, campaign_consent: "analytics" };
  const box = $("lk-campaign");
  if (box && box.checked && S.tags) return { campaign: S.tags, campaign_consent: "form" };
  return {};
}
function keep(out) {
  if (!out || typeof out.code !== "string" || typeof out.key !== "string") return false;
  const r = rec(); r.own = { code: out.code, key: out.key, at: Date.now() }; delete r.invite; delete r.inviteAt; writeStore(storage, r);
  return true;
}
const as429 = () => new Response(null, { status: 429 });
function send(c, body, tsToken) {
  const r = rec(), extra = Object.assign({ launch: true }, r.invite ? { invite: r.invite } : {}, campaignFor());
  const req = c.waitlistUrl
    ? window.TRPages.workerPost(c.waitlistUrl, Object.assign({ turnstile_token: tsToken }, body, extra))
    : window.TRPages.supabasePost(c, "/rest/v1/rpc/launch_join", { p: Object.assign({}, body, extra) });
  return req.then(async (res) => {
    const out = await res.clone().json().catch(() => null);
    if (res.ok) { keep(out); return res; }
    if (out && (out.message === "too_many_requests" || out.error === "too_many_requests")) return as429();
    return res;
  });
}
function confirm(c, token) { return window.TRPages.supabasePost(c, "/rest/v1/rpc/launch_confirm", { p_token: token }); }
/* The answer of launch_confirm: true when confirmed (as confirm_waitlist answered before), keeping the code and key. */
function confirmed(out) {
  if (out === true) return true;
  if (!out || out.ok !== true) return false;
  keep(out);
  setTimeout(() => queueCard($("confirm")), 0);
  return true;
}
function joined() { queueCard($("done")); }

/* ---------- Your place in the queue, your link, Share my place ---------- */
async function status() {
  const r = rec(); if (!r.own || !cfg.ready) return null;
  try {
    const res = await window.TRPages.supabasePost(cfg, "/rest/v1/rpc/launch_status", { p_key: r.own.key });
    return res.ok ? await res.json() : null;
  } catch (e) { return null; }
}
function placeText(s) {
  if (!s) return t("launch.queue_error");
  if (s.state !== "confirmed") return t("launch.queue_pending");
  if (typeof s.position !== "number") return t("launch.queue_small");
  return t("launch.queue_place", { position: s.position.toLocaleString("en-GB"), total: Number(s.total).toLocaleString("en-GB") });
}
async function fillStatus(card) {
  const out = card.querySelector("#lk-place"), extra = card.querySelector("#lk-extra");
  out.textContent = t("launch.queue_checking");
  const s = await status(); S.status = s;
  out.textContent = placeText(s);
  extra.textContent = "";
  if (s && s.state === "confirmed" && s.referrals > 0) extra.appendChild(el("p", { id: "lk-friends" }, t("launch.queue_friends", { count: s.referrals })));
  if (s && typeof s.bonus === "number" && s.bonus > 0 && s.cap > 0) {
    extra.appendChild(el("p", { id: "lk-rule", class: "small" }, t("launch.queue_rule", { bonus: s.bonus, cap: s.cap })));
    if (s.placeholder) extra.appendChild(el("p", { id: "lk-draft", class: "small lk-draft" }, t("launch.queue_rule_draft")));
  }
}
function queueCard(after) {
  const r = rec();
  if (!r.own || S.phase === "open" || $("lk-queue")) return;
  const link = inviteUrl(site(), r.own.code);
  const card = el("section", { id: "lk-queue", class: "card lk-queue", "aria-labelledby": "lk-queue-h" });
  card.appendChild(el("h2", { id: "lk-queue-h" }, t("launch.queue_title")));
  card.appendChild(el("p", { id: "lk-place", role: "status" }));
  card.appendChild(el("div", { id: "lk-extra", class: "lk-extra" }));
  const again = el("button", { type: "button", class: "btn ghost", id: "lk-refresh" }, t("launch.queue_refresh"));
  again.addEventListener("click", () => fillStatus(card));
  card.appendChild(again);
  /* the link */
  const f = el("div", { class: "field" });
  f.appendChild(el("label", { for: "lk-link" }, t("launch.link_label")));
  f.appendChild(el("span", { class: "hint", id: "lk-link-hint" }, t("launch.link_hint")));
  const inp = el("input", { type: "text", id: "lk-link", readonly: "", "aria-describedby": "lk-link-hint", spellcheck: "false", autocomplete: "off" });
  inp.value = link; f.appendChild(inp);
  card.appendChild(f);
  const copy = el("button", { type: "button", class: "btn ghost", id: "lk-copy" }, t("launch.copy"));
  const said = el("p", { id: "lk-copy-st", class: "small", role: "status" });
  copy.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(link); said.textContent = t("launch.copied"); } catch (e) { inp.select(); said.textContent = t("launch.copy_failed"); }
  });
  card.appendChild(copy); card.appendChild(said);
  /* Share my place */
  const sh = el("div", { id: "lk-share", class: "lk-share" });
  sh.appendChild(el("h3", { id: "lk-share-h" }, t("launch.share_title")));
  const nf = el("div", { class: "field" });
  nf.appendChild(el("label", { for: "lk-name" }, t("launch.share_name_label")));
  nf.appendChild(el("span", { class: "hint", id: "lk-name-hint" }, t("launch.share_name_hint")));
  nf.appendChild(el("input", { type: "text", id: "lk-name", maxlength: "20", autocomplete: "off", "aria-describedby": "lk-name-hint" }));
  sh.appendChild(nf);
  const make = el("button", { type: "button", class: "btn", id: "lk-make" }, t("launch.make_card"));
  make.addEventListener("click", () => makeCard(sh, link));
  sh.appendChild(make);
  sh.appendChild(el("div", { id: "lk-card-out", class: "lk-card-out", "aria-live": "polite" }));
  card.appendChild(sh);
  (after && !after.hidden ? after : $("join") || document.querySelector("main h1")).after(card);
  fillStatus(card);
}
function cardLine(name) {
  const s = S.status, pos = s && s.state === "confirmed" && typeof s.position === "number" ? s.position.toLocaleString("en-GB") : "";
  if (pos) return name ? t("launch.card_place_named", { name, position: pos }) : t("launch.card_place", { position: pos });
  return name ? t("launch.card_joined_named", { name }) : t("launch.card_joined");
}
async function makeCard(sh, link) {
  const out = sh.querySelector("#lk-card-out");
  out.textContent = ""; out.appendChild(el("p", { class: "small" }, t("launch.making_card")));
  /* A first name only: the first word, letters only, at most 20 characters. */
  const name = (sh.querySelector("#lk-name").value || "").trim().split(/\s+/)[0].replace(/[^\p{L}'’-]/gu, "").slice(0, 20);
  const line = cardLine(name), cta = t("launch.card_cta");
  const c = await placeCanvas({ line, tagline: BRAND.tagline || "", cta, link, brand: BRAND.name || "", mark: BRAND.mark, colours: BRAND.colours && BRAND.colours.light, welsh: lang === "cy" });
  const png = await toPng(c);
  const file = png.blob && typeof File === "function" ? new File([png.blob], "pawprentice-place.png", { type: "image/png" }) : null;
  const canFiles = !!(file && navigator.canShare && navigator.share && navigator.canShare({ files: [file] }));
  out.textContent = "";
  const img = el("img", { id: "lk-card-img", class: "lk-card-img", src: png.url, alt: t("launch.card_alt", { text: line, cta, link }), width: "1080", height: "1080" });
  out.appendChild(img);
  const st = el("p", { id: "lk-card-st", class: "small", role: "status" });
  if (canFiles) {
    const go = el("button", { type: "button", class: "btn", id: "lk-card-share" }, t("launch.share"));
    go.addEventListener("click", async () => {
      try { await navigator.share({ files: [file], text: line + ". " + cta, url: link }); st.textContent = t("launch.shared"); }
      catch (e) { st.textContent = e && e.name === "AbortError" ? t("launch.not_shared") : t("launch.share_failed"); }
    });
    out.appendChild(go);
  } else {
    out.appendChild(el("a", { class: "btn", id: "lk-card-dl", href: png.url, download: "pawprentice-place.png" }, t("launch.download")));
    if (navigator.share) {
      const go = el("button", { type: "button", class: "btn ghost", id: "lk-card-share" }, t("launch.share"));
      go.addEventListener("click", async () => {
        try { await navigator.share({ text: line + ". " + cta, url: link }); st.textContent = t("launch.shared"); }
        catch (e) { st.textContent = e && e.name === "AbortError" ? t("launch.not_shared") : t("launch.share_failed"); }
      });
      out.appendChild(go);
    }
  }
  out.appendChild(st);
}

/* A returning visitor who joined on this phone: their place first, the form behind "Join with a different email". */
function returning() {
  const form = $("join");
  if (!rec().own || !form || form.hidden || S.phase === "open" || $("confirm") && !$("confirm").hidden) return;
  form.hidden = true;
  queueCard(null);
  const other = el("button", { type: "button", class: "btn ghost", id: "lk-other" }, t("launch.other_email"));
  other.addEventListener("click", () => { form.hidden = false; other.remove(); const e = $("email"); if (e) e.focus(); });
  $("lk-queue").after(other);
}

window.TRLaunchJoin = { send, confirm, confirmed, joined, ready: false };
(async () => {
  const [s, en, b] = await Promise.all([getJson(`content/${lang}/strings-launch.json`), lang === "en" ? null : getJson("content/en/strings-launch.json"), getJson("brand.json")]);
  setBrand(b || { name: "Pawprentice" });
  setStrings(s || en || {}, en || s || {}, { id: document.documentElement.lang || "en" });
  statusLine();
  if (S.phase === "open") open(); else countdown();
  if (S.phase !== "open") { inviteNote(); campaignBox(); returning(); publicCount(); }
  window.TRLaunchJoin.ready = true;
  document.documentElement.setAttribute("data-launch", "ready");
})();
