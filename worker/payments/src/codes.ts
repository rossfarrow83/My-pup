/* Pilot and partner codes, web only (the iOS and Android apps never show a code box: Apple 3.1.1, Google Payments).

   Two kinds:
   - Pilot codes are Stripe promotion codes (made in the Stripe dashboard, for example PILOT50 for 50% off). The
     app checks a code with POST /code, then passes it to /checkout, which applies it to the Checkout session.
   - Partner codes will come from the partner portal (another workstream). Until it exists, PartnerCodes is an
     interface with a provider that knows no codes. A partner code is either a discount (applied like a pilot
     code, through a Stripe coupon id) or a free pass, granted with POST /redeem to a signed-in account (so the pass
     reaches the app through the account, Apple 3.1.3(b); see the store plan's note to check this with the lawyer). */
import type { Pass } from "./prices";
import { stripe, type Fetch } from "./stripe";
import { rpc, type Db } from "./supabase";

export interface PartnerCode {
  code: string;
  partnerId: string;
  kind: "discount" | "free_pass";
  /** For kind discount: a Stripe coupon id to apply at checkout. */
  stripeCoupon?: string;
  percentOff?: number;
  /** For kind free_pass. */
  pass?: Pass;
  /** ISO date; the code stops working after it. */
  expiresAt?: string;
}

export interface PartnerCodes {
  /** The code, if it exists, is still valid and has uses left. Codes are compared in upper case. */
  find(code: string): Promise<PartnerCode | null>;
  /** Uses the code up once (for free passes). Returns false if it can no longer be used. */
  redeem(code: string, userId: string): Promise<boolean>;
  /** True when redeem() also writes the pass itself (the database provider), so POST /redeem must not grant again. */
  grantsPass?: boolean;
}

/** Until the partner portal exists: no partner codes. */
export const NO_PARTNER_CODES: PartnerCodes = {
  async find() { return null; },
  async redeem() { return false; }
};

export const normaliseCode = (raw: unknown): string => (typeof raw === "string" ? raw.trim().toUpperCase().replace(/\s+/g, "") : "");
export const validCode = (c: string) => /^[A-Z0-9_-]{3,40}$/.test(c);

export interface FoundCode {
  kind: "discount" | "free_pass";
  /** For Stripe promotion codes. */
  promotionCode?: string;
  /** For partner discounts. */
  coupon?: string;
  percentOff?: number;
  amountOff?: number;
  currency?: string;
  pass?: Pass;
  partner?: boolean;
}

/** Looks a code up: Stripe promotion codes first, then the partner provider. */
export async function findCode(fetchFn: Fetch, stripeKey: string, partners: PartnerCodes, code: string, now: Date): Promise<FoundCode | null> {
  if (!validCode(code)) return null;
  const list = await stripe(fetchFn, stripeKey, "GET", "promotion_codes", { code, active: true, limit: 1, expand: ["data.coupon"] });
  const p = Array.isArray(list.data) ? list.data[0] : null;
  if (p && p.active && (!p.expires_at || p.expires_at * 1000 > now.getTime())) {
    const c = p.coupon || (p.promotion && p.promotion.coupon) || {};
    return { kind: "discount", promotionCode: p.id, percentOff: c.percent_off ?? undefined, amountOff: c.amount_off ?? undefined, currency: c.currency ?? undefined };
  }
  const pc = await partners.find(code);
  if (!pc || (pc.expiresAt && Date.parse(pc.expiresAt) < now.getTime())) return null;
  if (pc.kind === "free_pass" && pc.pass) return { kind: "free_pass", pass: pc.pass, partner: true };
  if (pc.kind === "discount" && pc.stripeCoupon) return { kind: "discount", coupon: pc.stripeCoupon, percentOff: pc.percentOff, partner: true };
  return null;
}

/** Partner codes issued in the admin console (supabase/migrations/0033_referrals.sql, the referrals flag). Only the
    code's hash is stored; the database checks the limit, the expiry and once per account, and writes the pass (the
    same rules as the app's redeem box). Used when the Worker's PARTNER_CODES setting is "on". */
export function databasePartnerCodes(db: Db): PartnerCodes {
  const shape = (c: string) => /^[A-Z0-9]{16}$/.test(c.replace(/-/g, ""));
  return {
    grantsPass: true,
    async find(code) {
      if (!shape(code)) return null;
      const r = await rpc<{ id: string; pass: Pass; expires_at: string } | null>(db, "partner_code_lookup", { p_code: code });
      return r && r.id ? { code, partnerId: r.id, kind: "free_pass", pass: r.pass, expiresAt: r.expires_at } : null;
    },
    async redeem(code, userId) {
      if (!shape(code)) return false;
      const r = await rpc<{ ok?: boolean; already?: boolean } | null>(db, "partner_code_redeem_for", { p_code: code, p_user: userId });
      return !!(r && r.ok && !r.already);
    }
  };
}
