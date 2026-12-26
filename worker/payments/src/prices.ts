/* Prices come from the app's own content file, so the paywall and the checkout always agree.
   The monthly plan (December 2026): plan is the price a month for one person, seat the add-on a month for a second
   person, in minor units (cents), VAT included. The pass ids stay: "learner" is the plan alone, "household" the plan
   with the add-on seat. The browser only says which market and which price test variant it saw; the amount charged
   is always worked out here. */
import PRICES from "../../../www/content/en/prices.json";

export type Pass = "learner" | "household";
export const PASSES: readonly Pass[] = ["learner", "household"];
export const isPass = (v: unknown): v is Pass => v === "learner" || v === "household";

export interface Market {
  id: string;
  name: string;
  country: string;
  currency: string;
  onSale: boolean;
  places: string[];
  plan: number;
  seat: number;
  withdrawal: "uk" | "eu";
}

export const MARKETS: Market[] = (PRICES.items as unknown as Market[]).map((m) => ({ ...m }));
export const PRICE_TEST = PRICES.priceTest as { test: string; market: string; pass: Pass; variants: { key: string; amount: number }[] };
/** Product ids: Stripe lookup keys on the website, store subscription ids in the apps. */
export const PRODUCTS = PRICES.products as { plan: string; planWithSeat: string; seat: string };
export const INTERVAL = (PRICES.billing && PRICES.billing.interval) || "month";
/** Gifts (referrals): months of the plan paid up front. Not on sale until gift passes end after those months. Mutable
    only so the tests can switch it on. */
export const GIFTS: { onSale: boolean; months: number } = { onSale: PRICES.gifts.onSale === true, months: PRICES.gifts.months };

const ok = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0;

export function market(id: unknown): Market | null {
  const m = MARKETS.find((x) => x.id === id);
  return m && m.onSale && ok(m.plan) && ok(m.seat) ? m : null;
}

/** What one month costs: plan (the plan line, after any price test) and seat (0 for "learner"). */
export interface Priced { market: Market; pass: Pass; plan: number; seat: number; amount: number; currency: string; variant: string | null }

/** The monthly price to charge. A price test variant only counts when the test is switched on here (PRICE_TEST=on)
    and the variant exists for that market; it replaces the plan's price, never the seat's. Otherwise the market's
    normal price applies. */
export function priceFor(marketId: unknown, pass: unknown, variant: unknown, priceTestOn: boolean): Priced | null {
  const m = market(marketId);
  if (!m || !isPass(pass)) return null;
  let plan = m.plan, used: string | null = null;
  if (priceTestOn && typeof variant === "string" && PRICE_TEST && PRICE_TEST.market === m.id && PRICE_TEST.pass === "learner") {
    const v = (PRICE_TEST.variants || []).find((x) => x.key === variant);
    if (v && ok(v.amount)) { plan = v.amount; used = v.key; }
  }
  const seat = pass === "household" ? m.seat : 0;
  return { market: m, pass, plan, seat, amount: plan + seat, currency: m.currency.toLowerCase(), variant: used };
}

/** A gift: GIFTS.months of the normal monthly price, paid once. Null when gifts are not on sale. */
export function giftPrice(marketId: unknown, pass: unknown): (Priced & { months: number }) | null {
  if (!GIFTS.onSale || !ok(GIFTS.months)) return null;
  const p = priceFor(marketId, pass, undefined, false);
  return p ? { ...p, amount: p.amount * GIFTS.months, months: GIFTS.months } : null;
}
