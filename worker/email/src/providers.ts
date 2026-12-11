/* Sending, behind one small interface so the rest of the Worker does not care who delivers the email.
   Resend first, Postmark second, and "log" (the default) which sends nothing and only logs that it would have.
   Pick one with EMAIL_PROVIDER in wrangler.toml; its key is a Worker secret. */
import type { Fetch } from "./crypto";
import type { Category } from "./render";

export interface OutMessage {
  to: string;
  from: string;
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  /** Extra headers, e.g. List-Unsubscribe and List-Unsubscribe-Post. */
  headers: Record<string, string>;
  /** Short labels the provider keeps with the message (template, category). Never personal data. */
  tags: Record<string, string>;
  /** The outbox row id: the same email is never delivered twice for one id (Resend honours it for 24 hours). */
  idempotencyKey: string;
  category: Category;
}

export type SendResult =
  | { ok: true; id: string }
  | { ok: false; retry: boolean; error: string; suppress?: "hard_bounce" | "complaint" };

export interface EmailProvider {
  name: "resend" | "postmark" | "log";
  send(m: OutMessage): Promise<SendResult>;
}

const cut = (s: unknown) => String(s ?? "").slice(0, 120);
/* 429 and 5xx are worth trying again; other 4xx are a problem with this message that a retry will not fix. */
const retryable = (status: number) => status === 429 || status >= 500;

export function resend(fetchFn: Fetch, apiKey: string): EmailProvider {
  return {
    name: "resend",
    async send(m) {
      if (!apiKey) return { ok: false, retry: false, error: "not_configured" };
      let res: Response;
      try {
        res = await fetchFn("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": m.idempotencyKey },
          body: JSON.stringify({
            from: m.from, to: [m.to], subject: m.subject, html: m.html, text: m.text,
            reply_to: m.replyTo || undefined, headers: Object.keys(m.headers).length ? m.headers : undefined,
            tags: Object.entries(m.tags).map(([name, value]) => ({ name, value: value.replace(/[^A-Za-z0-9_-]/g, "_") }))
          })
        });
      } catch { return { ok: false, retry: true, error: "network" }; }
      const body = (await res.json().catch(() => ({}))) as { id?: string; name?: string; message?: string };
      if (res.ok && body.id) return { ok: true, id: body.id };
      return { ok: false, retry: retryable(res.status), error: `resend_${res.status}_${cut(body.name)}` };
    }
  };
}

/* Postmark keeps marketing on a separate "broadcast" message stream (its rule), with its own unsubscribe handling;
   service emails go on the default transactional stream. */
export function postmark(fetchFn: Fetch, serverToken: string, streams: { transactional: string; broadcast: string }): EmailProvider {
  return {
    name: "postmark",
    async send(m) {
      if (!serverToken) return { ok: false, retry: false, error: "not_configured" };
      let res: Response;
      try {
        res = await fetchFn("https://api.postmarkapp.com/email", {
          method: "POST",
          headers: { "X-Postmark-Server-Token": serverToken, "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            From: m.from, To: m.to, Subject: m.subject, HtmlBody: m.html, TextBody: m.text, ReplyTo: m.replyTo || undefined,
            Headers: Object.entries(m.headers).map(([Name, Value]) => ({ Name, Value })),
            Tag: m.tags.template, Metadata: { send_id: m.idempotencyKey, category: m.category },
            MessageStream: m.category === "marketing" ? streams.broadcast : streams.transactional,
            TrackOpens: false, TrackLinks: "None"
          })
        });
      } catch { return { ok: false, retry: true, error: "network" }; }
      const body = (await res.json().catch(() => ({}))) as { MessageID?: string; ErrorCode?: number; Message?: string };
      if (res.ok && body.ErrorCode === 0 && body.MessageID) return { ok: true, id: body.MessageID };
      /* 406: the address is on Postmark's own suppression list (an earlier hard bounce or spam complaint). */
      if (body.ErrorCode === 406) return { ok: false, retry: false, error: "postmark_inactive_recipient", suppress: "hard_bounce" };
      return { ok: false, retry: retryable(res.status), error: `postmark_${res.status}_${body.ErrorCode ?? ""}` };
    }
  };
}

/* Sends nothing. The default, so a Worker deployed without keys can never email anyone. */
export function logOnly(): EmailProvider & { sent: OutMessage[] } {
  const sent: OutMessage[] = [];
  return {
    name: "log",
    sent,
    async send(m) {
      sent.push(m);
      console.log(JSON.stringify({ event: "email_not_sent_log_provider", template: m.tags.template, category: m.category }));
      return { ok: true, id: "log-" + m.idempotencyKey };
    }
  };
}

export function pickProvider(env: { EMAIL_PROVIDER?: string; RESEND_API_KEY?: string; POSTMARK_SERVER_TOKEN?: string; POSTMARK_STREAM?: string; POSTMARK_BROADCAST_STREAM?: string }, fetchFn: Fetch): EmailProvider {
  if (env.EMAIL_PROVIDER === "resend") return resend(fetchFn, env.RESEND_API_KEY || "");
  if (env.EMAIL_PROVIDER === "postmark") return postmark(fetchFn, env.POSTMARK_SERVER_TOKEN || "", { transactional: env.POSTMARK_STREAM || "outbound", broadcast: env.POSTMARK_BROADCAST_STREAM || "broadcast" });
  return logOnly();
}
