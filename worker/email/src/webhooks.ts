/* Bounce, complaint and delivery webhooks from Resend (signed with Svix) and Postmark (HTTP basic auth on the
   webhook URL), turned into one shape. A hard bounce or a spam complaint puts the address on the suppression list;
   Postmark's own unsubscribe (on its broadcast stream) turns marketing off. */
import { fromB64, hmac, b64u, safeEqual } from "./crypto";

export type HookKind = "delivered" | "delayed" | "bounced" | "complained" | "unsubscribed" | "ignored";
export interface HookEvent { provider: "resend" | "postmark"; eventId: string; kind: HookKind; hard: boolean; email: string | null; messageId: string | null }

/** Svix (Resend): signature over "<svix-id>.<svix-timestamp>.<body>" with the base64 key after "whsec_", any of the
    space-separated "v1,<base64>" values may match, and the timestamp must be within 5 minutes. */
export async function verifySvix(secret: string, h: { id: string | null; timestamp: string | null; signature: string | null }, body: string, nowSeconds: number, tolerance = 300): Promise<boolean> {
  if (!secret || !h.id || !h.timestamp || !h.signature) return false;
  const ts = Number(h.timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > tolerance) return false;
  let key: Uint8Array;
  try { key = fromB64(secret.startsWith("whsec_") ? secret.slice(6) : secret); } catch { return false; }
  const want = b64u(await hmac(key, `${h.id}.${h.timestamp}.${body}`));
  return h.signature.split(" ").some((part) => {
    const [v, sig] = part.split(",", 2);
    return v === "v1" && !!sig && safeEqual(sig.replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_"), want);
  });
}

export function basicAuthOk(header: string | null, expected: string | undefined): boolean {
  if (!expected || !header || !header.startsWith("Basic ")) return false;
  return safeEqual(header.slice(6).trim(), btoa(expected));
}

const first = (x: unknown): string | null => (Array.isArray(x) ? (typeof x[0] === "string" ? x[0] : null) : typeof x === "string" ? x : null);

export function resendEvent(svixId: string, body: Record<string, any>): HookEvent {
  const d = (body && body.data) || {};
  const base = { provider: "resend" as const, eventId: svixId, email: first(d.to), messageId: typeof d.email_id === "string" ? d.email_id : null, hard: false };
  switch (body && body.type) {
    case "email.delivered": return { ...base, kind: "delivered" };
    case "email.delivery_delayed": return { ...base, kind: "delayed" };
    case "email.bounced": return { ...base, kind: "bounced", hard: !(d.bounce && d.bounce.type === "Transient") };
    case "email.complained": return { ...base, kind: "complained", hard: true };
    default: return { ...base, kind: "ignored" };
  }
}

export function postmarkEvent(body: Record<string, any>): HookEvent {
  const b = body || {};
  const id = `${b.RecordType || "unknown"}:${b.ID ?? b.MessageID ?? ""}:${b.ChangedAt || b.BouncedAt || b.DeliveredAt || b.ReceivedAt || ""}`;
  const base = { provider: "postmark" as const, eventId: id.slice(0, 200), messageId: typeof b.MessageID === "string" ? b.MessageID : null, hard: false };
  switch (b.RecordType) {
    case "Delivery": return { ...base, kind: "delivered", email: first(b.Recipient) };
    case "Bounce": return { ...base, kind: "bounced", email: first(b.Email), hard: b.Inactive === true || b.Type === "HardBounce" || b.Type === "BadEmailAddress" };
    case "SpamComplaint": return { ...base, kind: "complained", email: first(b.Email), hard: true };
    case "SubscriptionChange":
      if (b.SuppressSending !== true) return { ...base, kind: "ignored", email: first(b.Recipient) };
      if (b.SuppressionReason === "HardBounce") return { ...base, kind: "bounced", email: first(b.Recipient), hard: true };
      if (b.SuppressionReason === "SpamComplaint") return { ...base, kind: "complained", email: first(b.Recipient), hard: true };
      return { ...base, kind: "unsubscribed", email: first(b.Recipient) };
    default: return { ...base, kind: "ignored", email: null };
  }
}
