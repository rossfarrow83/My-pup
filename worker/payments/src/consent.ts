/* Consent to immediate supply of digital content, and the loss of the right to cancel (UK) or withdraw (EU).
   DRAFT FOR LEGAL REVIEW. The wording follows docs/store-launch-plan.md (section 6.4):
   - UK: Consumer Contracts Regulations 2013, regulation 37. The right to cancel ends when supply starts only if
     the consumer gave express consent AND acknowledged losing the right; the confirmation must record both.
   - EU: same principle (§ 356(5) BGB in Germany); since 19 June 2026 an online withdrawal function is also needed.
   The app shows an unticked box with this wording before checkout and will not start a checkout without the tick.
   The Worker refuses a checkout without it too, repeats the wording on Stripe's page next to the Pay button, and
   stores which wording was agreed and when in the payment's metadata (so the receipt and records can repeat it). */
import type { Pass } from "./prices";

export const CONSENT_VERSION = "2026-12-draft";

const PASS_NAME: Record<Pass, string> = { learner: "Learner pass", household: "Household pass" };

export function consentText(kind: "uk" | "eu", pass: Pass): string {
  const name = PASS_NAME[pass];
  return kind === "eu"
    ? `You asked us to start your ${name} straight away. You agreed that you lose your 14-day right of withdrawal once it starts.`
    : `You asked to start using your ${name} straight away. You agreed that once it starts, you lose your 14-day right to cancel.`;
}

/** Shown on Stripe's hosted page, above the Pay button. Stripe limits this to 1,200 characters. */
export function checkoutMessage(kind: "uk" | "eu", pass: Pass): string {
  return `${consentText(kind, pass)} Pay once: no subscription, nothing renews. Your receipt comes from Stripe by email.`.slice(0, 1200);
}

/* Gifts (the referrals flag; docs/referrals.md). DRAFT FOR LEGAL REVIEW (LEGAL P81): a gift is not started by the
   buyer, so there is no waiver of the right to cancel here. What we offer instead, as our own policy: the buyer can
   ask for a refund until the code is redeemed, and the code then stops working. The app shows an unticked box with
   the same meaning (strings-referrals.json, referrals.gift_consent) and the Worker refuses a gift checkout without it. */
export const GIFT_CONSENT_VERSION = "2026-12-gift-draft";

export function giftConsentText(pass: Pass): string {
  return `A ${PASS_NAME[pass]} as a gift. The code works once. Until it is redeemed you can ask us for a refund, and the code then stops working.`;
}

export function giftCheckoutMessage(pass: Pass): string {
  return `${giftConsentText(pass)} Pay once: no subscription, nothing renews. Your receipt comes from Stripe by email.`.slice(0, 1200);
}
