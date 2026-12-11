/* Small crypto helpers on Web Crypto (Workers and Node 22 both have it). */
const enc = new TextEncoder();

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export function b64u(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Constant-time comparison, so a wrong signature takes as long to refuse as a nearly right one. */
export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** SHA-256 of the trimmed, lower-cased address, in hex: the same as public.email_hash() in 0006_email.sql. */
export async function emailHash(addr: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(String(addr || "").trim().toLowerCase())));
}

export async function hmac(key: Uint8Array | string, payload: string): Promise<Uint8Array> {
  const raw = typeof key === "string" ? enc.encode(key) : key;
  const k = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(payload)));
}

/* Preference tokens: "<preferences row id>.<signature>". They go in every unsubscribe and preferences link, never
   expire (an unsubscribe link must keep working), and reveal nothing but a random row id. The signature is an
   HMAC with UNSUBSCRIBE_SECRET, so nobody can make a token for someone else's row. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

export async function signPref(secret: string, prefId: string): Promise<string> {
  return `${prefId}.${b64u(await hmac(secret, "prefs:" + prefId)).slice(0, 32)}`;
}

/** The preferences row id inside a token, or null when the token is malformed or its signature is wrong. */
export async function verifyPref(secret: string, token: unknown): Promise<string | null> {
  if (!secret || typeof token !== "string" || token.length > 100) return null;
  const [id, sig] = token.split(".");
  if (!isUuid(id) || !sig) return null;
  const want = (await signPref(secret, id)).split(".")[1];
  return safeEqual(sig, want) ? id : null;
}
