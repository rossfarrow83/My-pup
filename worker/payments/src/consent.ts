/* Consent to immediate supply of digital content, and the loss of the right to cancel (UK) or withdraw (EU), for the
   monthly subscription. DRAFT FOR LEGAL REVIEW (LEGAL P161 to P164). The wording follows docs/store-launch-plan.md
   (section 6.4), changed for a subscription in December 2026:
   - UK: Consumer Contracts Regulations 2013, regulation 37. The right to cancel ends when supply starts only if
     the consumer gave express consent AND acknowledged losing the right; the confirmation must record both. Whether
     the subscription rules of the Digital Markets, Competition and Consumers Act 2024 apply yet, and what they add
     (reminders, renewal cooling-off, easy exit), is for the lawyer (P162).
   - EU: same principle (§ 356(5) BGB in Germany); since 19 June 2026 an online withdrawal function is also needed.
   The app shows an unticked box with this wording before checkout and will not start a checkout without the tick.
   The Worker refuses a checkout without it too, repeats the wording and the renewal terms on Stripe's page next to
   the Pay button, and stores which wording was agreed and when in the subscription's metadata (so the receipts and
   records can repeat it). */
import type { Pass } from "./prices";

export const CONSENT_VERSION = "2026-12-sub-draft";

export const PASS_NAME: Record<Pass, string> = { learner: "Monthly plan", household: "Monthly plan + second person" };

export function consentText(kind: "uk" | "eu", pass: Pass): string {
  const name = PASS_NAME[pass];
  return kind === "eu"
    ? `You asked us to start your ${name} straight away. You agreed that you lose your 14-day right of withdrawal once it starts. You can still cancel the subscription at any time to stop future payments.`
    : `You asked for your ${name} to start straight away. You agreed that once it starts, you lose your 14-day right to cancel. You can still cancel the subscription at any time to stop future payments.`;
}

/** The renewal terms, for Stripe's page and the subscription's description. amount: "$6.99" or "$9.99". */
export function renewalText(amount: string): string {
  return `${amount} a month. It renews automatically every month until you cancel. Cancel any time in the app (Me, Your plan, Manage subscription); you keep access until the end of the month you have paid for.`;
}

/** Shown on Stripe's hosted page, above the Pay button. Stripe limits this to 1,200 characters. */
export function checkoutMessage(kind: "uk" | "eu", pass: Pass, amount: string): string {
  return `${consentText(kind, pass)} ${renewalText(amount)} Your receipts come from Stripe by email.`.slice(0, 1200);
}

/* Gifts (the referrals flag; docs/referrals.md). DRAFT FOR LEGAL REVIEW (LEGAL P81): a gift is not started by the
   buyer, so there is no waiver of the right to cancel here. What we offer instead, as our own policy: the buyer can
   ask for a refund until the code is redeemed, and the code then stops working. The app shows an unticked box with
   the same meaning (strings-referrals.json, referrals.gift_consent) and the Worker refuses a gift checkout without it.
   With the monthly plan a gift is some months of the plan paid once (not on sale yet: prices.json gifts). */
export const GIFT_CONSENT_VERSION = "2026-12-gift-draft";

export function giftConsentText(pass: Pass, months: number): string {
  return `${months} months of the ${PASS_NAME[pass]} as a gift. The code works once. Until it is redeemed you can ask us for a refund, and the code then stops working.`;
}

export function giftCheckoutMessage(pass: Pass, months: number): string {
  return `${giftConsentText(pass, months)} Paid once: a gift does not renew. Your receipt comes from Stripe by email.`.slice(0, 1200);
}
