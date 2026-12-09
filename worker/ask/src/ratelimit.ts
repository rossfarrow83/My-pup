/* Per-visitor rate limit: a fixed one-hour window counted in Workers KV.

   Why KV and not the Workers rate-limiting binding: that binding only supports 10- or 60-second periods,
   which cannot express "20 questions an hour". KV can, at the cost of being approximate: KV is eventually
   consistent, so a burst of requests to different Cloudflare locations can briefly get a few more than the
   limit. That is fine for cost control at this scale; a hard guarantee would need a Durable Object.

   Privacy: the IP address is never stored or logged. The KV key is an HMAC of the IP and the current hour,
   keyed with a secret, so it cannot be reversed by trying every IPv4 address, and it changes every hour.
   Entries expire on their own shortly after their hour ends. */

export interface RateLimitResult { allowed: boolean; remaining: number; retryAfter: number }

const HOUR = 3600;

async function visitorKey(ip: string, window: number, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`${ip}|${window}`)));
  let hex = "";
  for (const b of sig.subarray(0, 16)) hex += b.toString(16).padStart(2, "0");
  return `rl:${window}:${hex}`;
}

export async function checkRateLimit(
  kv: KVNamespace,
  ip: string,
  limit: number,
  secret: string,
  nowMs: number = Date.now()
): Promise<RateLimitResult> {
  const now = Math.floor(nowMs / 1000);
  const window = Math.floor(now / HOUR);
  const retryAfter = (window + 1) * HOUR - now;
  const key = await visitorKey(ip, window, secret);
  const used = parseInt((await kv.get(key)) ?? "0", 10) || 0;
  if (used >= limit) return { allowed: false, remaining: 0, retryAfter };
  // KV needs at least 60 seconds of TTL; keep the entry a minute past the end of its window.
  await kv.put(key, String(used + 1), { expirationTtl: Math.max(60, retryAfter + 60) });
  return { allowed: true, remaining: limit - used - 1, retryAfter };
}
