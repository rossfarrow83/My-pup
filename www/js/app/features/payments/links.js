/* Stripe Payment Links: the website's monthly plan without the payments Worker (docs/launch-by-hand.md,
   docs/payments.md "Payment Links"). Loaded only with the payments AND paymentLinks flags on (main.js); never in a
   store build. The owner makes two links by hand in Stripe (the plan; the plan with the second-person add-on) and
   puts their public https://buy.stripe.com/... addresses in config.js (paymentLinkPlan, paymentLinkSecondPerson),
   with Stripe's customer portal login link (paymentLinkPortal) for cancelling.

   What this route cannot do: there is no webhook and no Stripe secret anywhere, so nothing confirms a payment to the
   app. The plan is added to the account BY HAND: an admin matches the payment in Stripe (its client_reference_id is
   the account's id) and grants the pass in the admin console (admin_grant_pass, 0005), and ends it there when the
   subscription ends. So buying needs an account and a sign-in first, and the paywall says the plan is not instant.
   The link gets client_reference_id (the account's id, a random id, no name or email); the email is not put in the
   address (it would sit in the browser's history), so people type it on Stripe's page. */
import { addStrings } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { onBoot, onChange, registerAction } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { save } from "../../core/state.js";
import { $, esc } from "../../core/ui.js";
import { track } from "../../core/util.js";
import { jur } from "../places.js";
import { PW, passCard, renewHtml, webAlt } from "./paywall.js";
import { fmtPrice, payMarket } from "./prices.js";
import { storeBuild } from "./store.js";

addStrings("paylinks");

/* A Payment Link (or the portal's login link) from config.js, or "" when it is not one: https, Stripe's own host,
   a plain path, no query or fragment (the app adds its own parameter). */
const BUY = /^\/[A-Za-z0-9_]{6,120}$/, PORTAL = /^\/p\/login\/[A-Za-z0-9_]{6,120}$/;
export function linkUrl(raw, host = "buy.stripe.com", path = BUY) {
  try {
    const u = new URL(String(raw || "").trim());
    return u.protocol === "https:" && u.hostname === host && !u.port && !u.username && !u.password && !u.search && !u.hash && path.test(u.pathname) ? "https://" + host + u.pathname : "";
  } catch (e) { return ""; }
}
export function links() {
  const c = window.TR_CONFIG || {};
  return { learner: linkUrl(c.paymentLinkPlan), household: linkUrl(c.paymentLinkSecondPerson), portal: linkUrl(c.paymentLinkPortal, "billing.stripe.com", PORTAL) };
}
/* The address opened for a choice: the link with client_reference_id, Stripe's documented Payment Link parameter for
   matching a payment to your own record (letters, digits, - and _, up to 200 characters). */
export function linkFor(pass, id) {
  const u = links()[pass];
  return u && /^[A-Za-z0-9_-]{1,200}$/.test(id || "") ? u + "?client_reference_id=" + encodeURIComponent(id) : "";
}

const cloudOn = () => !!(window.TRCloud && TRCloud.enabled);
const userId = () => { try { const u = cloudOn() && TRCloud.user(); return (u && u.id) || ""; } catch (e) { return ""; } };
const canBuy = (p) => !storeBuild() && /^https?:$/.test(location.protocol) && !!links()[p] && !!userId();
const LINK = { pass: null, consent: false };

/* The plan cards, as on the Worker's checkout, at the plain monthly prices (a Payment Link has one fixed price, so
   no price test and no code box: a promotion code, if the owner allows them on the link, is typed on Stripe's page). */
function cards(m) {
  const id = userId();
  const price = (p) => p === "household" ? t("payments.seat_add", { price: esc(fmtPrice({ amount: m.seat, currency: m.currency })) }) : t("payments.per_month", { price: esc(fmtPrice({ amount: m.plan, currency: m.currency })) });
  const html = ["learner", "household"].map((p) => passCard(p, price(p), `<button class="btn ${PW.pass === p ? "" : "ghost"}" data-act="paypick" data-pass="${p}" ${canBuy(p) ? "" : "disabled"} aria-pressed="${PW.pass === p}">${PW.pass === p ? t("payments.chosen") : t("payments.choose", { name: t("payments.pass." + p) })}</button>`, t("payments.per_month", { price: fmtPrice({ amount: m.plan + m.seat, currency: m.currency }) }))).join("");
  const eu = m.withdrawal === "eu";
  if (LINK.pass !== PW.pass) { LINK.pass = PW.pass; LINK.consent = false; }
  const note = !cloudOn() ? `<div class="alert info"><p>${t("paylinks.needs_accounts")}</p></div>`
    : !id ? `<div class="alert info" id="paylink-signin"><p>${t("paylinks.sign_in_first")}</p><button class="btn ghost" data-go="me" data-me="acct">${t("paylinks.sign_in")}</button></div>`
    : !links().learner && !links().household ? `<div class="alert info"><p>${t("payments.web_not_set_up")}</p></div>` : "";
  const consent = PW.pass && canBuy(PW.pass) ? `<div class="card pay-consent"><h3>${t("payments.before_you_pay")}</h3>
    <label class="pay-tick"><input type="checkbox" id="pay-link-consent" ${LINK.consent ? "checked" : ""}> <span>${eu ? t("payments.waiver_eu", { name: t("payments.pass." + PW.pass) }) : t("payments.waiver_uk", { name: t("payments.pass." + PW.pass) })}</span></label>
    <button class="btn" data-act="paylinkgo" ${LINK.consent ? "" : "disabled"}>${t("payments.continue_to_payment")}</button>
    <p class="small">${t("payments.stripe_note")}</p><p class="small"><b>${t("paylinks.by_hand")}</b></p>${eu ? `<p class="small">${t("payments.withdraw_note")} <button class="linkish" data-go="withdraw">${t("payments.withdraw_link")}</button></p>` : ""}</div>` : "";
  return `<div class="pay-passes">${html}</div>${renewHtml(eu ? "eu" : "uk")}<p class="small">${t("payments.price_for", { place: esc(jur().name) })}</p>${note}${consent}`;
}
/* Me: a plan on the account (granted by hand) is cancelled on Stripe's billing page, through the portal login link. */
function manage(a) {
  const portal = links().portal;
  if (storeBuild() || !portal || !a.pass || a.source === "store" || a.source === "household") return "";
  return `<p class="small">${t("paylinks.manage")}</p><a class="btn ghost" href="${esc(portal)}" target="_blank" rel="noopener">${t("payments.manage")}</a>`;
}

if (!storeBuild()) {
  webAlt.cards = cards;
  webAlt.manage = manage;
  /* Choosing a plan: as the Worker's paywall does, then focus moves to this tick box. */
  registerAction("paypick", (d) => { if (d.pass === "learner" || d.pass === "household") { PW.pass = d.pass; LINK.pass = d.pass; LINK.consent = false; PW.msg = ""; render(); const c = $("#pay-link-consent"); if (c) c.focus(); } });
  onChange("#pay-link-consent", (el) => { LINK.consent = el.checked; const b = $('[data-act="paylinkgo"]'); if (b) b.disabled = !LINK.consent; });
  registerAction("paylinkgo", () => {
    const m = payMarket(), pass = PW.pass, box = $("#pay-link-consent");
    if (!m || !pass || !box || !box.checked || !canBuy(pass)) return;
    const url = linkFor(pass, userId());
    if (!url) return;
    track("purchase_started", { pass, channel: "web", market: m.id });
    save();
    location.assign(url);
  });
  /* Back from Stripe, if the owner set the link's "after payment" address to the site with ?paylink=done#paywall. */
  onBoot(() => {
    try {
      const u = new URL(location.href);
      if (u.searchParams.get("paylink") === "done") {
        PW.msg = t("paylinks.thanks");
        u.searchParams.delete("paylink"); history.replaceState(null, "", u.pathname + (u.search || "") + u.hash);
        render();
      }
    } catch (e) { /* not a normal page address */ }
  });
}
