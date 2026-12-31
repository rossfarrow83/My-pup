/* Who may get which email. Decided again at the moment of sending (not only when the email was queued), so turning
   reminders off, unsubscribing, a bounce, a complaint or passing the course stops anything still waiting.

   service    waitlist confirmation, welcome, certificate, pass receipt, a Kickstarter reward code (backer_code): about
              something the person did or asked for. Also a partner's bulk invitation (partner_bulk_invite, 0034): one email,
              queued only when the partner confirmed the person agreed to it; the database reads the address at sending
              time only while the invite is still open, and its footer says why it was sent. And the acknowledgement of an
              EU withdrawal (withdrawal_ack, 0056), required by law: its address and details are read from the statement.
              Sent unless the address is suppressed (hard bounce, complaint, "never email me", manual).
   reminders  the three "carry on" emails. Need reminders on (the default for people who signed up; a lawyer is to
              confirm this under PECR, see docs/emails.md) and stop once the person has passed. With
              REMINDERS_NEED_CONSENT = "on" they also need marketing consent.
   marketing  "your puppy misses you". Only with recorded marketing consent, never after passing. The Kickstarter
              launch email (campaign_live) too: the database sets "marketing" for it only for a confirmed back.html
              "Tell me when it launches" sign-up with no unsubscribe since (0028_kickops.sql).
   invite     an email to someone who is not a user, asked for by a household owner or a partner. Sent once.
   staff      to our own moderator (MODERATOR_EMAIL), never to a user: the moderator alert. Sent when an address is set.
   checkins   "your check-in is ready" (outcome check-ins, docs/outcomes.md). Queued only for people who agreed to
              check-ins and asked for these emails; turning them off, stopping check-ins or answering cancels what is
              waiting (0024). Here: sent unless suppressed, always with its own unsubscribe link.
   lifecycle  the lifecycle nudges and the puppy day countdown (docs/lifecycle.md; 0031_lifecycle.sql). Queued only for
              people who turned them on in the app (recorded wording). The database decides again at the claim and
              says so: vars.skip is the reason it may not go (turned off, step off, done, cap, gap, ignored...),
              passed means the thing was done, reminders means it may go now. lifecycle_arrival is marketing in kind
              and also needs recorded marketing consent. Always with its own unsubscribe link. */
import { LIFECYCLE_MARKETING, type Category, type Template } from "./render";

export interface Claimed {
  id: string;
  template: Template;
  category: Category;
  locale: string;
  attempts: number;
  email: string | null;
  email_hash: string | null;
  pref_id: string | null;
  reminders: boolean;
  marketing: boolean;
  suppressed: boolean;
  passed: boolean;
  confirmed: boolean;
  first_name: string | null;
  vars: Record<string, string>;
  ref: string | null;
  confirm_token: string | null;
}

export interface PolicyEnv { REMINDERS_NEED_CONSENT?: string; PASS_RECEIPTS?: string; UNSUBSCRIBE_SECRET?: string; WORKER_URL?: string }

export type Decision = { send: true } | { send: false; reason: string };

export function decide(row: Claimed, env: PolicyEnv): Decision {
  if (!row.email) return { send: false, reason: "no_address" };
  if (row.suppressed) return { send: false, reason: "suppressed" };
  const needsUnsubscribe = row.category === "reminders" || row.category === "marketing" || row.category === "invite" || row.category === "checkins" || row.category === "lifecycle";
  if (needsUnsubscribe && (!env.UNSUBSCRIBE_SECRET || !env.WORKER_URL || !row.pref_id)) return { send: false, reason: "no_unsubscribe_link" };
  switch (row.category) {
    case "service":
      if (row.template === "waitlist_confirm" && (row.confirmed || !row.confirm_token)) return { send: false, reason: "already_confirmed" };
      if (row.template === "pass_receipt" && env.PASS_RECEIPTS !== "on") return { send: false, reason: "receipts_off" };
      if (row.template === "certificate" && !row.ref) return { send: false, reason: "no_certificate" };
      if (row.template === "backer_code" && !row.ref) return { send: false, reason: "no_code" };
      if (row.template === "partner_bulk_invite" && !row.ref) return { send: false, reason: "no_invite" };
      if (row.template === "withdrawal_ack" && !row.ref) return { send: false, reason: "no_withdrawal" };
      return { send: true };
    case "reminders":
      if (row.passed) return { send: false, reason: "completed" };
      if (!row.reminders) return { send: false, reason: "reminders_off" };
      if (env.REMINDERS_NEED_CONSENT === "on" && !row.marketing) return { send: false, reason: "no_consent" };
      return { send: true };
    case "marketing":
      if (!row.marketing) return { send: false, reason: "no_consent" };
      if (row.passed) return { send: false, reason: "completed" };
      return { send: true };
    case "invite":
      if (!row.ref) return { send: false, reason: "no_invite" };
      return { send: true };
    case "staff":
      return { send: true };
    case "checkins":
      return { send: true };
    case "lifecycle": {
      const skip = row.vars && typeof row.vars.skip === "string" ? row.vars.skip : "";
      if (row.passed) return { send: false, reason: "completed" };
      if (skip) return { send: false, reason: "lifecycle_" + skip.replace(/[^a-z_]/g, "").slice(0, 20) };
      if (!row.reminders) return { send: false, reason: "lifecycle_off" };
      if (LIFECYCLE_MARKETING.includes(row.template) && !row.marketing) return { send: false, reason: "no_consent" };
      return { send: true };
    }
    default:
      return { send: false, reason: "unknown_category" };
  }
}
