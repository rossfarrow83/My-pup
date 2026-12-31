/* Payments: the paywall, the pass card in Me, the locks on the Road, and the glue between the web checkout
   (web.js), in-app purchases (store.js) and the pass on this device (entitlements.js).

   Everything here is behind the payments flag (www/config.js). With it off, this module registers nothing,
   loads no extra content and changes nothing anywhere in the app.

   The paywall is friendly, not pushy: it opens only when someone taps something that needs a pass (or follows a
   link to it), says what stays free, shows the monthly price for where they live (web) or the store's price (apps)
   and the add-on for a second person, how the subscription renews and how to cancel, the 14-day right to cancel
   (web), Restore purchases, and on the web only, a pilot or partner code box. "Pass" is kept as the code's name for
   what someone has: "learner" is the monthly plan, "household" the plan with the add-on seat (prices.js).
   Safety content is never locked (access.js). The certificate always needs a pass. */
import { addStrings } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { t } from "../../core/i18n.js";
import { onAfterRender, onBeforeRender, onBoot, onChange, registerAction, registerClick, registerMeCard, registerView } from "../../core/registry.js";
import { go, render, setHash } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $, ICON_LOCK, esc, meHead } from "../../core/ui.js";
import { track } from "../../core/util.js";
import { PAYWALL_POINT } from "../experiments/points.js";
import { GEN_STEPS, jur } from "../places.js";
import { STOPS } from "../road.js";
import { PAY_ACCESS, gateNeedsPass, gateOfClick, gateOfView, lockedOnStop, stopOfGate } from "./access.js";
import { addWebPass, clearCloud, hasPass, payAccess, payStore, revokeWebPass, seenOnce, setCloud } from "./entitlements.js";
import { PRICES, fmtPrice, payMarket, priceFor, priceVariant, seatPrice } from "./prices.js";
import { IAP, platform, rcAppUserId, rcBuy, rcLogIn, rcRedeemSheet, rcRestore, rcStart, storeBuild } from "./store.js";
import { checkCode, claimRefs, confirmSession, openPortal, redeemCode, startCheckout, webPayOn } from "./web.js";
registerMeCard("pay-me", "account");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

const ON = flag("payments");
if (ON) addStrings("payments");
export const payOn = () => ON;
/* Another way to pay on the website (features/payments/links.js, paymentLinks flag): cards(m) draws the choices instead
   of the Worker's checkout, manage(access) the Me card's cancel line. Empty unless that module is loaded. */
export const webAlt = { cards: null, manage: null };

/* Is this gate open for this person? Always true with the flag off. */
export const unlocked = (g) => !ON || !gateNeedsPass(g) || hasPass();

/* What the paywall is showing. Kept out of the saved progress on purpose. */
export const PW = { gate: null, from: "road", view: "", pass: null, consent: false, code: "", codeOpen: false, codeInfo: null, msg: "", busy: false, cancelled: false, paid: { state: "", id: "" } };

const cloudOn = () => !!(window.TRCloud && TRCloud.enabled);
const signedIn = () => cloudOn() && !!TRCloud.user();
const channel = () => (storeBuild() ? (platform() === "ios" ? "app_store" : "play_store") : "web");

/* ---------- Opening the paywall ---------- */
function shown(gate) {
  const v = priceVariant(), m = payMarket();
  const props = { stop: stopOfGate(gate), gate, channel: channel() };
  if (!storeBuild()) props.market = m ? m.id : "none";
  if (v && !storeBuild()) { props.price_test = PRICES.priceTest.test; props.variant = v.key; if (seenOnce("pt:" + PRICES.priceTest.test)) track("price_test_assigned", { test: PRICES.priceTest.test, variant: v.key }); }
  track("paywall_shown", props);
}
export function openPaywall(gate, from) {
  Object.assign(PW, { gate, from: from && from !== "paywall" ? from : "road", pass: null, consent: false, msg: "", busy: false });
  shown(gate);
  go("paywall");
}

if (ON) {
  /* A tap on anything that needs a pass opens the paywall instead (before any other handler). */
  registerClick((d) => { const g = gateOfClick(d); return !!g && !unlocked(g); }, (d) => openPaywall(gateOfClick(d), S.view), 1);
  /* Deep links and anything else that reaches a locked screen without a tap. */
  onBeforeRender(() => {
    const g = gateOfView(); if (!g || unlocked(g)) return;
    Object.assign(PW, { gate: g, from: S.view === "learn" ? "learn" : "road", pass: null, consent: false, msg: "" });
    if (S.view === "learn") { S.learn.open = null; S.learn.tr = null; }
    S.prac.on = false; S.view = "paywall"; shown(g);
  }, 1);
}

/* ---------- The paywall ---------- */
const passName = (p) => t("payments.pass." + p);
function freeHtml() {
  return `<div class="card pay-free"><h3>${t("payments.free_heading")}</h3><ul class="pay-list"><li>${t("payments.free_course")}</li><li>${t("payments.free_safety")}</li></ul><p class="small">${t("payments.free_why")}</p></div>`;
}
/* The handover checklist for their place is safety content: on the certificate's paywall it stays usable. */
function stepsHtml() {
  const J = jur(), btn = ([k, l]) => `<button class="btn opt ${S.jsteps[k] ? "sel" : ""}" data-jstep="${k}" role="checkbox" aria-checked="${!!S.jsteps[k]}">${S.jsteps[k] ? "✓ " : ""}${esc(l)}</button>`;
  return `<div class="card"><h3>${t("payments.steps_heading")}</h3><p class="small">${t("payments.steps_free")}</p><div class="stack">${GEN_STEPS.map(([k, l]) => btn(["g:" + k, l])).join("")}</div>${J.steps ? `<h3>${esc(J.name)}</h3><div class="stack">${J.steps.map(([k, l]) => btn([J.id + ":" + k, l])).join("")}</div>` : ""}</div>`;
}
export function passCard(p, priceHtml, button, total) {
  return `<div class="card pay-pass ${PW.pass === p ? "sel" : ""}" data-pass-card="${p}"><h3>${passName(p)}</h3><p class="pay-price">${priceHtml}</p><p class="small">${p === "household" ? t("payments.household_who", { total: esc(total || "") }) : t("payments.learner_who")}</p>${button}</div>`;
}
/* How the subscription renews, how to cancel, and (web) the 14-day right to cancel. DRAFT FOR LEGAL REVIEW (P161). */
export function renewHtml(kind) {
  const right = kind === "store" ? "" : `<p class="small">${kind === "eu" ? t("payments.cancel_right_eu") : t("payments.cancel_right_uk")}</p>`;
  return `<div class="pay-once"><p><b>${t("payments.renews")}</b> ${t("payments.renews_how")}</p><p class="small">${kind === "store" ? t("payments.cancel_store") : t("payments.cancel_web")}</p>${right}<p class="small"><a class="linkrow" href="terms.html">${t("payments.terms")}</a> · <a class="linkrow" href="privacy.html">${t("payments.privacy")}</a></p></div>`;
}
/* The store's price for the add-on: the second-person level less the plan, when the store gives both as numbers. */
function storeSeat() {
  const a = IAP.products.learner, b = IAP.products.household, pa = a && a.product, pb = b && b.product;
  if (!pa || !pb || typeof pa.price !== "number" || typeof pb.price !== "number" || pb.price <= pa.price || !pa.currencyCode || pa.currencyCode !== pb.currencyCode) return "";
  return fmtPrice({ amount: Math.round((pb.price - pa.price) * 100), currency: pa.currencyCode });
}
function webCards(m) {
  const can = webPayOn();
  const cards = ["learner", "household"].map((p) => {
    const was = PW.codeInfo && PW.codeInfo.percentOff ? ` <span class="small">${t("payments.code_off", { n: PW.codeInfo.percentOff })}</span>` : "";
    const price = p === "household" ? t("payments.seat_add", { price: esc(fmtPrice(seatPrice(m))) }) : t("payments.per_month", { price: esc(fmtPrice(priceFor(p, m))) });
    return passCard(p, price + was, `<button class="btn ${PW.pass === p ? "" : "ghost"}" data-act="paypick" data-pass="${p}" ${can ? "" : "disabled"} aria-pressed="${PW.pass === p}">${PW.pass === p ? t("payments.chosen") : t("payments.choose", { name: passName(p) })}</button>`, t("payments.per_month", { price: fmtPrice(priceFor("household", m)) }));
  }).join("");
  const eu = m.withdrawal === "eu";
  const consent = PW.pass && can ? `<div class="card pay-consent"><h3>${t("payments.before_you_pay")}</h3>
    <label class="pay-tick"><input type="checkbox" id="pay-consent" ${PW.consent ? "checked" : ""}> <span>${eu ? t("payments.waiver_eu", { name: passName(PW.pass) }) : t("payments.waiver_uk", { name: passName(PW.pass) })}</span></label>
    <button class="btn" data-act="paycheckout" ${PW.consent && !PW.busy ? "" : "disabled"}>${PW.busy ? t("payments.opening_checkout") : t("payments.continue_to_payment")}</button>
    <p class="small">${t("payments.stripe_note")}</p>${eu ? `<p class="small">${t("payments.withdraw_note")} <button class="linkish" data-go="withdraw">${t("payments.withdraw_link")}</button></p>` : ""}</div>` : "";
  const code = can ? `<details class="card pay-code" ${PW.code || PW.codeOpen ? "open" : ""}><summary>${t("payments.have_a_code")}</summary><label for="pay-code-in">${t("payments.code_label")}</label><div class="row"><input type="text" id="pay-code-in" class="grow" maxlength="40" autocomplete="off" autocapitalize="characters" value="${esc(PW.code)}"><button class="btn ghost" data-act="paycode">${t("payments.apply")}</button></div><p class="small">${t("payments.code_where")}</p></details>` : "";
  return `<div class="pay-passes">${cards}</div>
    ${renewHtml(eu ? "eu" : "uk")}
    <p class="small">${t("payments.price_for", { place: esc(jur().name) })}</p>
    ${can ? "" : `<div class="alert info"><p>${t("payments.web_not_set_up")}</p></div>`}${consent}${code}`;
}
function storeCards() {
  const ready = IAP.state === "ready";
  const seat = storeSeat();
  const cards = ["learner", "household"].map((p) => {
    const it = IAP.products[p], price = it ? t("payments.per_month", { price: esc(it.priceString) }) : "";
    return passCard(p, p === "household" && seat && it ? t("payments.seat_add", { price: esc(seat) }) : price, `<button class="btn" data-act="paybuy" data-pass="${p}" ${it && !PW.busy ? "" : "disabled"}>${t("payments.buy", { name: passName(p) })}</button>`, price);
  }).join("");
  return `<div class="pay-passes">${cards}</div>${renewHtml("store")}
    ${ready ? "" : `<div class="alert${IAP.state === "loading" ? " info" : ""}"><p>${IAP.state === "loading" ? t("payments.store_loading") : t("payments.store_unavailable")}</p></div>`}
    ${platform() === "ios" && ready ? `<button class="btn ghost" data-act="payoffer">${t("payments.offer_code")}</button>` : ""}`;
}
export function vPaywall() {
  const g = PW.gate, st = g ? STOPS.find((s) => s.id === stopOfGate(g)) : null, have = payAccess();
  const head = have.pass ? `<h1 class="sr-only">${t("payments.passes")}</h1><div class="ok"><p><b>${t("payments.you_have", { name: passName(have.pass) })}</b> ${t("payments.everything_open")}</p></div>`
    : `<h1 class="h2">${g ? t("payments.needs_a_pass") : t("payments.passes")}</h1><p class="lede">${st ? t("payments.reached_stop", { n: st.id, title: esc(st.t) }) : t("payments.lede")}</p>`;
  const m = payMarket();
  const buy = have.pass ? "" : storeBuild() ? storeCards() : m ? (webAlt.cards || webCards)(m) : `<div class="alert"><p>${t("payments.not_on_sale", { place: esc(jur().name) })}</p></div>`;
  /* Where "Always free" sits: an experiment point (features/experiments/points.js), order only, read only when shown. */
  const freeFirst = !have.pass && PAYWALL_POINT.value() === "free_first";
  return `<button class="btn ghost" data-go="${esc(PW.from || "road")}" style="align-self:flex-start">${t("payments.back")}</button>
    ${head}${PW.cancelled ? `<div class="ok"><p>${t("payments.cancelled")}</p></div>` : ""}
    ${freeFirst ? freeHtml() : ""}
    ${have.pass ? "" : `<div class="card"><h3>${t("payments.included_heading")}</h3><p>${t("payments.included")}</p></div>`}
    ${buy}
    <p class="small" id="pay-msg" role="status" aria-live="polite">${esc(PW.msg)}</p>
    <div class="card"><h3>${t("payments.already_bought")}</h3><p class="small">${storeBuild() ? t("payments.restore_store") : signedIn() ? t("payments.restore_web_signed_in") : cloudOn() ? t("payments.restore_web_sign_in") : t("payments.restore_web_device")}</p><button class="btn ghost" data-act="payrestore" ${PW.busy ? "disabled" : ""}>${t("payments.restore")}</button></div>
    ${freeFirst ? "" : freeHtml()}${g === "cert" ? stepsHtml() : ""}`;
}

/* ---------- After Stripe sends people back (#paid) ---------- */
export function vPaid() {
  const s = PW.paid.state;
  if (s === "ok") return `<h1 class="h2">${t("payments.paid_heading")}</h1><div class="ok"><p><b>${t("payments.you_have", { name: passName(payAccess().pass || "learner") })}</b> ${t("payments.everything_open")}</p></div><p class="small">${t("payments.receipt_by_email")}</p>${cloudOn() && !signedIn() ? `<p class="small">${t("payments.sign_in_to_keep")}</p>` : ""}<button class="btn" data-go="road">${t("payments.carry_on")}</button>`;
  if (s === "refunded") return `<h1 class="h2">${t("payments.paid_problem")}</h1><div class="alert"><p>${t("payments.was_refunded")}</p></div><button class="btn ghost" data-go="road">${t("payments.back_to_road")}</button>`;
  if (s === "failed") return `<h1 class="h2">${t("payments.paid_problem")}</h1><div class="alert"><p>${t("payments.not_confirmed")}</p></div><button class="btn" data-act="paypaid">${t("payments.try_again")}</button><button class="btn ghost" data-go="road">${t("payments.back_to_road")}</button>`;
  return `<h1 class="h2">${t("payments.checking")}</h1><p class="lede" role="status">${t("payments.checking_payment")}</p>`;
}
let paidRun = null;
function confirmPaid() {
  if (paidRun || !PW.paid.id) return paidRun;
  PW.paid.state = "checking";
  paidRun = confirmSession(PW.paid.id).then((r) => {
    if (r.ok && r.paid) { addWebPass(r.pass, PW.paid.id, r.market); PW.paid.state = "ok"; track("purchase_completed", { pass: r.pass, channel: "web", market: r.market || "" }); if (signedIn()) syncAccount(); }
    else if (r.ok && r.refunded) { revokeWebPass(PW.paid.id); PW.paid.state = "refunded"; }
    else PW.paid.state = "failed";
  }).finally(() => { paidRun = null; if (S.view === "paid") render(); });
  return paidRun;
}

/* ---------- The EU withdrawal function (placeholder) ---------- */
export function vWithdraw() {
  return `<button class="btn ghost" data-go="me" data-me="pay-me" style="align-self:flex-start">${t("payments.back")}</button><h1 class="h2">${t("payments.withdraw_heading")}</h1><div class="card"><p>${t("payments.withdraw_placeholder")}</p></div>`;
}

/* ---------- Pass card in Me, locks on the Road and on buttons ---------- */
/* Cancelling: Stripe's billing page (web, a subscription started on this device), the store's own page (apps), or
   where they subscribed. Never a call to buy on the web in a store build. */
function manageHtml(a) {
  if (a.source === "household") return "";
  if (storeBuild()) return IAP.manageUrl && a.source === "store" ? `<button class="btn ghost" data-act="paymanage">${t("payments.manage")}</button>` : `<p class="small">${t("payments.cancel_store")}</p>`;
  const alt = webAlt.manage && webAlt.manage(a);
  if (alt) return alt;
  if (a.source === "web" && webPayOn()) return `<p class="small">${t("payments.manage_web")}</p><button class="btn ghost" data-act="paymanage">${t("payments.manage")}</button>`;
  return `<p class="small">${t("payments.manage_elsewhere")}</p>`;
}
export function meCardHtml() {
  const a = payAccess(), web = payStore().web.filter((w) => !w.revoked), eu = web.some((w) => { const m = PRICES.markets.find((x) => x.id === w.market); return m && m.withdrawal === "eu"; });
  const body = a.pass ? `<p><b>${passName(a.pass)}</b> · ${t("payments.source." + a.source)}</p>${a.pass === "household" ? `<p class="small">${cloudOn() ? t("payments.household_accounts") : t("payments.household_device")}</p>` : ""}${manageHtml(a)}`
    : `<p class="small">${t("payments.me_free")}</p><button class="btn" data-act="paysee">${t("payments.see_passes")}</button>`;
  return `<div class="card" id="pay-me">${meHead(t("payments.me_heading"))}${body}<button class="btn ghost" data-act="payrestore">${t("payments.restore")}</button><p class="small" id="pay-me-msg" role="status" aria-live="polite">${esc(PW.view === "me" ? PW.msg : "")}</p>${eu ? `<p class="small"><button class="linkish" data-go="withdraw">${t("payments.withdraw_link")}</button></p>` : ""}</div>`;
}
function decorate() {
  const view = $("#view"); if (!view) return;
  if (S.view === "me" && !$("#pay-me")) { const cards = view.querySelectorAll(":scope > .card"); (cards[1] || cards[0] || view.lastElementChild).insertAdjacentHTML("afterend", meCardHtml()); }
  if (hasPass()) return;
  for (const b of view.querySelectorAll("button")) {
    if (b.classList.contains("pay-locked") || b.disabled) continue;
    const g = gateOfClick(b.dataset); if (!g || !gateNeedsPass(g)) continue;
    b.classList.add("pay-locked"); b.insertAdjacentHTML("afterbegin", `<span class="pay-lock" aria-hidden="true">${ICON_LOCK}</span>`);
    b.insertAdjacentHTML("beforeend", `<span class="pay-vh">${t("payments.needs_pass_label")}</span>`);
  }
  if (S.view === "road") for (const b of view.querySelectorAll("button.stop-btn[data-stop]")) {
    const st = STOPS.find((s) => s.id === +b.dataset.stop); if (!st || lockedOnStop(st).length !== st.items.length) continue;
    const lab = b.querySelector(".stop-lab span"); if (lab && !b.querySelector(".pay-lock")) lab.insertAdjacentHTML("beforeend", ` <span class="pay-lock" aria-hidden="true">${ICON_LOCK}</span>`);
    b.setAttribute("aria-label", b.getAttribute("aria-label") + " " + t("payments.needs_pass_label"));
  }
  if (S.view === "stop") { const st = STOPS.find((s) => s.id === S.stop), lede = view.querySelector(".lede"); if (st && lockedOnStop(st).length && lede && !$("#pay-stop")) lede.insertAdjacentHTML("afterend", `<div class="card pay-teaser" id="pay-stop"><p class="small">${lockedOnStop(st).length === st.items.length ? t("payments.stop_needs_pass") : t("payments.stop_partly")}</p><button class="btn ghost" data-act="paysee" data-gate="${esc(lockedOnStop(st)[0])}">${t("payments.see_passes")}</button></div>`); }
}

/* ---------- Account sync, store start-up, return from Stripe ---------- */
let syncing = null;
export function syncAccount() {
  if (syncing || !signedIn()) return syncing;
  syncing = (async () => {
    const uid = TRCloud.user().id;
    let anon = "";
    if (storeBuild()) { anon = await rcAppUserId(); if (!/^\$RCAnonymousID:/.test(anon)) anon = ""; await rcLogIn(uid); }
    await claimRefs(anon);
    const [a, h] = await Promise.all([TRCloud.listEntitlements(), TRCloud.householdPass()]);
    if (a.ok) setCloud(a.passes, h.ok && h.covered);
  })().catch(() => {}).finally(() => { syncing = null; if (["paywall", "me", "road", "stop", "learn", "paid"].includes(S.view)) render(); });
  return syncing;
}
/* Anonymous web passes on this device: check again (at most once a day) that none was refunded. */
async function recheckWeb() {
  const p = payStore(); if (!webPayOn() || !p.web.some((w) => !w.revoked) || Date.now() - (p.seen.webCheck || 0) < 864e5) return;
  p.seen.webCheck = Date.now();
  for (const w of p.web.filter((x) => !x.revoked)) { const r = await confirmSession(w.ref); if (r.ok && r.refunded) revokeWebPass(w.ref); }
}

if (ON) {
  registerView("paywall", vPaywall, { tab: () => (PW.from === "learn" || PW.from === "me" || PW.from === "trial" ? PW.from : "road") });
  registerView("paid", vPaid, { tab: "road" });
  registerView("withdraw", vWithdraw, { tab: "me" });
  onBoot(() => {
    /* Back from Stripe Checkout: ?checkout=<session id>#paid or ?checkout=cancelled#paywall. */
    try {
      const u = new URL(location.href), c = u.searchParams.get("checkout");
      if (c) {
        if (c === "cancelled") PW.cancelled = true; else if (/^cs_(test|live)_[A-Za-z0-9]{10,250}$/.test(c)) PW.paid = { state: "checking", id: c };
        u.searchParams.delete("checkout"); history.replaceState(null, "", u.pathname + (u.search || "") + u.hash);
      }
    } catch (e) { /* not a normal page address */ }
    if (storeBuild()) rcStart(signedIn() ? TRCloud.user().id : null).then(() => { if (["paywall", "me"].includes(S.view)) render(); });
    if (cloudOn()) { TRCloud.onChange((u) => { if (u) syncAccount(); else clearCloud(); }); TRCloud.init().then((r) => { if (r && r.ok && r.user) syncAccount(); }); }
    recheckWeb().then(() => { if (!hasPass() && ["me", "paywall"].includes(S.view)) render(); });
  });
  onAfterRender(() => { if (S.view === "paid" && PW.paid.state === "checking") confirmPaid(); if (S.view === "paywall") setHash("paywall"); decorate(); });

  registerAction("paysee", (d) => openPaywall(d.gate || null, S.view));
  registerAction("paypick", (d) => { if (d.pass === "learner" || d.pass === "household") { PW.pass = d.pass; PW.consent = false; PW.msg = ""; render(); const c = $("#pay-consent"); if (c) c.focus(); } });
  onChange("#pay-consent", (el) => { PW.consent = el.checked; const b = $('[data-act="paycheckout"]'); if (b) b.disabled = !PW.consent || PW.busy; });
  registerAction("paycheckout", async () => {
    const m = payMarket(), pass = PW.pass, box = $("#pay-consent");
    if (!m || !pass || !box || !box.checked || PW.busy || storeBuild()) return;
    const pr = priceFor(pass, m);
    PW.busy = true; PW.msg = ""; render();
    track("purchase_started", Object.assign({ pass, channel: "web", market: m.id }, pr.variant ? { variant: pr.variant } : {}));
    const r = await startCheckout({ pass, market: m.id, variant: pr.variant, code: PW.code });
    if (r.ok && /^https:\/\//.test(r.url || "")) { save(); location.assign(r.url); return; }
    PW.busy = false; PW.msg = r.error === "unknown_code" ? t("payments.code_unknown") : r.error === "offline" ? t("payments.offline") : t("payments.checkout_failed"); render();
  });
  registerAction("paycode", async () => {
    const el = $("#pay-code-in"), code = el ? el.value.trim().toUpperCase() : "";
    if (!code || storeBuild()) return;
    PW.codeOpen = true;
    PW.busy = true; const r = await checkCode(code); PW.busy = false;
    if (r.ok && r.kind === "discount") { PW.code = code; PW.codeInfo = { percentOff: r.percentOff || null, amountOff: r.amountOff || null }; PW.msg = t("payments.code_applied"); }
    else if (r.ok && r.kind === "free_pass") {
      if (!signedIn()) { PW.code = code; PW.msg = cloudOn() ? t("payments.code_sign_in") : t("payments.code_needs_accounts"); }
      else { const x = await redeemCode(code); if (x.ok) { await syncAccount(); PW.code = ""; PW.msg = t("payments.code_free_pass"); track("purchase_completed", { pass: x.pass, channel: "partner_code" }); } else PW.msg = t("payments.code_unknown"); }
    } else { PW.code = ""; PW.codeInfo = null; PW.msg = r.error === "offline" ? t("payments.offline") : t("payments.code_unknown"); }
    render();
  });
  registerAction("paybuy", async (d) => {
    if (!storeBuild() || PW.busy || !(d.pass === "learner" || d.pass === "household")) return;
    PW.busy = true; PW.msg = ""; render();
    track("purchase_started", { pass: d.pass, channel: channel() });
    const r = await rcBuy(d.pass);
    PW.busy = false;
    if (r.ok) { track("purchase_completed", { pass: r.pass, channel: channel() }); PW.msg = ""; if (signedIn()) syncAccount(); }
    else PW.msg = r.cancelled ? t("payments.store_cancelled") : t("payments.store_failed");
    render();
  });
  registerAction("payrestore", async () => {
    if (PW.busy) return;
    PW.busy = true; PW.view = S.view; PW.msg = t("payments.restoring"); render();
    let pass = null;
    if (storeBuild()) { const r = await rcRestore(); pass = r.ok ? r.pass : null; if (!r.ok) PW.msg = t("payments.store_failed"); }
    else {
      payStore().seen.webCheck = 0;
      for (const w of payStore().web) { const r = await confirmSession(w.ref); if (r.ok && r.paid) addWebPass(r.pass, w.ref, r.market); else if (r.ok && r.refunded) revokeWebPass(w.ref); }
    }
    if (signedIn()) await syncAccount();
    PW.busy = false;
    pass = payAccess().pass;
    if (pass) { PW.msg = t("payments.restored", { name: passName(pass) }); track("purchase_restored", { pass, channel: channel() }); }
    else if (PW.msg === t("payments.restoring")) PW.msg = storeBuild() ? t("payments.nothing_to_restore_store") : signedIn() ? t("payments.nothing_to_restore_account") : cloudOn() ? t("payments.restore_web_sign_in") : t("payments.restore_web_device");
    render();
  });
  registerAction("paypaid", () => { PW.paid.state = "checking"; render(); });
  /* Manage subscription: the store's page in the apps; Stripe's billing page (through the Worker) on the web. */
  registerAction("paymanage", async () => {
    if (PW.busy) return;
    if (storeBuild()) { if (IAP.manageUrl) window.open(IAP.manageUrl, "_blank", "noopener"); return; }
    const ref = payStore().web.filter((w) => !w.revoked).map((w) => w.ref).pop();
    if (!ref) return;
    PW.busy = true; PW.view = S.view; PW.msg = ""; render();
    const r = await openPortal(ref);
    PW.busy = false;
    if (r.ok && /^https:\/\//.test(r.url || "")) { save(); location.assign(r.url); return; }
    PW.msg = r.error === "offline" ? t("payments.offline") : t("payments.manage_failed"); render();
  });
  registerAction("payoffer", () => { rcRedeemSheet().then(() => rcRestore()).then(() => render()); });
}
