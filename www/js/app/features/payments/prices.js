/* Prices per market (content/en/prices.json), for the website only. The iOS and Android apps always show the
   store's own price (store.js), never these.

   The monthly plan (December 2026): plan is the price a month for one person, seat the add-on a month for a second
   person. The two pass ids stay as they were so the rest of the app (households, codes, the account) is unchanged:
   "learner" is the plan alone, "household" the plan with the add-on seat (plan + seat a month).

   One price per country, because the stores allow one price per country: every German place pays the German
   price, every Swiss canton the Swiss price. Places in no market use otherPlaces ("uk": the UK price; "none":
   not on sale yet). The payments Worker reads the same file and works out the amount itself. */
import { onContent } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { LOCALE } from "../../core/i18n.js";
import { regionalMarket } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { installId } from "./entitlements.js";
import { storeBuild } from "./store.js";

export const PRICES = { markets: [], otherPlaces: "uk", priceTest: null, interval: "month", gifts: { onSale: false, months: 0 } };
const amt = (n) => (Number.isInteger(n) && n > 0 ? n : 0);
if (flag("payments")) onContent("prices", (c) => {
  PRICES.markets = c.items.map((m) => {
    const plan = amt(m.plan), seat = amt(m.seat);
    /* learner and household: what each choice costs a month (the gifts screen and older code read these) */
    return { id: m.id, name: m.name, country: m.country, currency: m.currency, onSale: !!m.onSale, places: m.places, plan, seat, learner: plan, household: plan && seat ? plan + seat : 0, withdrawal: m.withdrawal };
  });
  PRICES.otherPlaces = c.otherPlaces === "none" ? "none" : "uk";
  PRICES.priceTest = c.priceTest || null;
  PRICES.interval = (c.billing && c.billing.interval) || "month";
  const g = c.gifts || {};
  PRICES.gifts = { onSale: g.onSale === true && Number.isInteger(g.months) && g.months > 0, months: Number.isInteger(g.months) ? g.months : 0 };
});

/* The market for a place id, or null when passes are not on sale there yet. */
export function marketFor(place) {
  /* the US edition (usEdition flag) shows a price in the United States only from a USD market (features/langs/) */
  const r = regionalMarket(place, PRICES.markets);
  if (r !== undefined) return r && r.onSale && r.learner > 0 && r.household > 0 ? r : null;
  const m = PRICES.markets.find((x) => x.places.includes(place)) || (PRICES.otherPlaces === "uk" ? PRICES.markets.find((x) => x.id === "uk") : null);
  return m && m.onSale && m.learner > 0 && m.household > 0 ? m : null;
}
export const payMarket = () => marketFor(S.nation);

/* ---------- Price test (web only, behind the priceTest flag) ----------
   Each install gets one variant, picked from a hash of its install id and the test name, so it never changes
   for that install and needs no server. The variant is sent to analytics with the paywall and purchase events
   and to the Worker, which charges it only when its own PRICE_TEST is on. */
export function hashPick(seed, n) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % n;
}
export function priceTestOn() { const T = PRICES.priceTest; return !!(flag("priceTest") && !storeBuild() && T && Array.isArray(T.variants) && T.variants.length); }
export function priceVariant() {
  if (!priceTestOn()) return null;
  const T = PRICES.priceTest;
  return T.variants[hashPick(installId() + ":" + T.test, T.variants.length)];
}

/* The price a month to show for a pass where this person lives: { amount (minor units), currency, variant } or
   null. A price test variant replaces the plan's price (the add-on seat is never tested). */
export function priceFor(pass, m = payMarket()) {
  if (!m) return null;
  let plan = m.plan, variant = null;
  const T = PRICES.priceTest, v = priceVariant();
  if (v && T.market === m.id && T.pass === "learner") { plan = v.amount; variant = v.key; }
  return { amount: pass === "household" ? plan + m.seat : plan, currency: m.currency, variant };
}
/* The add-on seat alone, a month: { amount, currency }. */
export const seatPrice = (m = payMarket()) => (m && m.seat ? { amount: m.seat, currency: m.currency } : null);
/* $6.99, $3, £15, €19.99, CHF 19.90: whole amounts without decimals, others with two. The narrow sign ($, not
   US$) because the owner's prices are written "$6.99". */
export function fmtPrice(p) {
  if (!p) return "";
  const whole = p.amount % 100 === 0, o = { style: "currency", currency: p.currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 };
  try { return new Intl.NumberFormat(LOCALE.intl, Object.assign({ currencyDisplay: "narrowSymbol" }, o)).format(p.amount / 100); }
  catch (e) { return new Intl.NumberFormat(LOCALE.intl, o).format(p.amount / 100); }
}
