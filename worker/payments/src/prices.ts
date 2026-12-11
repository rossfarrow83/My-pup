/* Prices come from the app's own content file, so the paywall and the checkout always agree.
   Amounts are minor units (pence, cents, rappen), VAT included. The browser only says which market and which
   price test variant it saw; the amount charged is always worked out here. */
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
  learner: number;
  household: number;
  withdrawal: "uk" | "eu";
}

export const MARKETS: Market[] = (PRICES.items as unknown as Market[]).map((m) => ({ ...m }));
export const PRICE_TEST = PRICES.priceTest as { test: string; market: string; pass: Pass; variants: { key: string; amount: number }[] };

export function market(id: unknown): Market | null {
  const m = MARKETS.find((x) => x.id === id);
  return m && m.onSale && m.learner > 0 && m.household > 0 ? m : null;
}

export interface Priced { market: Market; pass: Pass; amount: number; currency: string; variant: string | null }

/** The price to charge. A price test variant only counts when the test is switched on here (PRICE_TEST=on) and
    the variant exists for that market and pass; otherwise the market's normal price applies. */
export function priceFor(marketId: unknown, pass: unknown, variant: unknown, priceTestOn: boolean): Priced | null {
  const m = market(marketId);
  if (!m || !isPass(pass)) return null;
  let amount = m[pass], used: string | null = null;
  if (priceTestOn && typeof variant === "string" && PRICE_TEST && PRICE_TEST.market === m.id && PRICE_TEST.pass === pass) {
    const v = PRICE_TEST.variants.find((x) => x.key === variant);
    if (v && Number.isInteger(v.amount) && v.amount > 0) { amount = v.amount; used = v.key; }
  }
  return { market: m, pass, amount, currency: m.currency.toLowerCase(), variant: used };
}
