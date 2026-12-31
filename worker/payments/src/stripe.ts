/* Stripe over its REST API (no SDK, so the Worker stays small and the tests mock one fetch function).
   - stripe(): one call (GET, POST, or DELETE to cancel a subscription at once for the withdrawal function).
   - verifyStripeSignature: checks the Stripe-Signature header of a webhook (HMAC-SHA256, 5-minute tolerance). */

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const API = "https://api.stripe.com/v1/";

/** Stripe's form encoding: nested keys as a[b][c], arrays as a[0][b]. */
export function formEncode(obj: Record<string, unknown>, prefix = "", out: string[] = []): string {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((x, i) => (x && typeof x === "object" ? formEncode(x as Record<string, unknown>, `${key}[${i}]`, out) : out.push(`${encodeURIComponent(`${key}[${i}]`)}=${encodeURIComponent(String(x))}`)));
    else if (typeof v === "object") formEncode(v as Record<string, unknown>, key, out);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out.join("&");
}

export class StripeError extends Error {
  constructor(public status: number, public code: string) { super(`stripe_${status}_${code}`); }
}

export async function stripe(fetchFn: Fetch, key: string, method: "GET" | "POST" | "DELETE", path: string, params?: Record<string, unknown>, idempotencyKey?: string): Promise<Record<string, any>> {
  const headers: Record<string, string> = { Authorization: `Bearer ${key}`, "Stripe-Version": "2026-11-17" };
  let url = API + path, body: string | undefined;
  if (params && (method === "GET" || method === "DELETE")) url += (url.includes("?") ? "&" : "?") + formEncode(params);
  if (params && method === "POST") { body = formEncode(params); headers["Content-Type"] = "application/x-www-form-urlencoded"; }
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  const res = await fetchFn(url, { method, headers, body });
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  if (!res.ok) throw new StripeError(res.status, (data.error && (data.error.code || data.error.type)) || "error");
  return data;
}

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Constant-time comparison of two strings. */
export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export async function hmacHex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(payload)));
}

/** Stripe-Signature: "t=<unix seconds>,v1=<hex>[,v1=<hex>...]". Valid when one v1 matches HMAC(secret, "t.body")
    and t is within tolerance seconds of now. */
export async function verifyStripeSignature(header: string | null, body: string, secret: string, nowSeconds: number, tolerance = 300): Promise<boolean> {
  if (!header || !secret) return false;
  let t = NaN;
  const sigs: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.split("=", 2).map((s) => s.trim());
    if (k === "t") t = Number(v);
    else if (k === "v1" && v) sigs.push(v);
  }
  if (!Number.isFinite(t) || !sigs.length || Math.abs(nowSeconds - t) > tolerance) return false;
  const expected = await hmacHex(secret, `${t}.${body}`);
  return sigs.some((s) => safeEqual(s, expected));
}
