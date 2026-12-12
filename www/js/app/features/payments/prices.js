/* Prices per market (content/en/prices.json), for the website only. The iOS and Android apps always show the
   store's own price (store.js), never these.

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

export const PRICES = { markets: [], otherPlaces: "uk", priceTest: null };
if (flag("payments")) onContent("prices", (c) => {
  PRICES.markets = c.items.map((m) => ({ id: m.id, name: m.name, country: m.country, currency: m.currency, onSale: !!m.onSale, places: m.places, learner: m.learner, household: m.household, withdrawal: m.withdrawal }));
  PRICES.otherPlaces = c.otherPlaces === "none" ? "none" : "uk";
  PRICES.priceTest = c.priceTest || null;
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

/* The price to show for a pass where this person lives: { amount (minor units), currency, variant } or null. */
export function priceFor(pass, m = payMarket()) {
  if (!m) return null;
  let amount = m[pass], variant = null;
  const T = PRICES.priceTest, v = priceVariant();
  if (v && T.market === m.id && T.pass === pass) { amount = v.amount; variant = v.key; }
  return { amount, currency: m.currency, variant };
}
/* £15, €19.99, CHF 19.90: whole amounts without decimals, others with two. */
export function fmtPrice(p) {
  if (!p) return "";
  const whole = p.amount % 100 === 0;
  return new Intl.NumberFormat(LOCALE.intl, { style: "currency", currency: p.currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(p.amount / 100);
}
