/* Stand-ins for the third parties the Workers call: Stripe, Anthropic (Claude), Resend and Postmark (email),
   Cloudflare Turnstile, and the push services (Apple's APNs, Google's FCM and its token endpoint, a browser's Web Push
   service). Every request a Worker makes goes through outbound() (Miniflare's outboundService):
   - Supabase (the local stack) is passed through to the real local server;
   - the third parties above are answered here, from memory, and recorded;
   - anything else is refused and recorded, so a test run can never reach a real provider.
   The test keys below are made up. A real key never appears in this suite. */
import crypto from "node:crypto";

export const TEST_KEYS = Object.freeze({
  STRIPE_SECRET_KEY: "sk_test_integration_not_a_real_key",
  STRIPE_WEBHOOK_SECRET: "whsec_integration_not_a_real_secret",
  REVENUECAT_WEBHOOK_AUTH: "Bearer rc_integration_not_a_real_secret",
  ANTHROPIC_API_KEY: "sk-ant-integration-not-a-real-key",
  RESEND_API_KEY: "re_integration_not_a_real_key",
  UNSUBSCRIBE_SECRET: "integration-unsubscribe-secret-not-real",
  TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA"
});

/* The push Worker's keys, made fresh for each run (Web Push's VAPID pair, an APNs .p8-style EC key, an FCM service
   account with an RSA key): real key shapes, so the Worker signs and encrypts as it would in production, but nobody
   else has them and no real push service ever sees them. */
export function pushTestKeys() {
  const ec = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = ec.privateKey.export({ format: "jwk" });
  const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
  const apns = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const rsa = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  return {
    VAPID_PUBLIC_KEY: pub.toString("base64url"), VAPID_PRIVATE_KEY: jwk.d,
    APNS_KEY: apns.privateKey.export({ format: "pem", type: "pkcs8" }), apnsPublic: apns.publicKey,
    FCM_SERVICE_ACCOUNT: JSON.stringify({ type: "service_account", project_id: "pawprentice-integration", client_email: "push@pawprentice-integration.example.test",
      private_key: rsa.privateKey.export({ format: "pem", type: "pkcs8" }), token_uri: "https://oauth2.googleapis.com/token" }),
    fcmPublic: rsa.publicKey
  };
}

/* A browser's push subscription, as PushManager.subscribe() gives it: its own P-256 pair and 16-byte secret, at an
   address on Google's push service (a stub here). decrypt() reads a message sent to it, as the browser would
   (RFC 8188 and 8291), so a test can read what the Worker sent. */
export function browserSubscription(tag) {
  const ua = crypto.createECDH("prime256v1"); ua.generateKeys();
  const auth = crypto.randomBytes(16);
  const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/it-" + tag, p256dh: ua.getPublicKey().toString("base64url"), auth: auth.toString("base64url") };
  const hkdf = (salt, ikm, info, len) => Buffer.from(crypto.hkdfSync("sha256", ikm, salt, info, len));
  sub.decrypt = (msg) => {
    const salt = msg.subarray(0, 16), idlen = msg[20], asPublic = msg.subarray(21, 21 + idlen), ct = msg.subarray(21 + idlen);
    const ecdh = ua.computeSecret(asPublic);
    const ikm = hkdf(auth, ecdh, Buffer.concat([Buffer.from("WebPush: info\0"), ua.getPublicKey(), asPublic]), 32);
    const cek = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
    const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12);
    const d = crypto.createDecipheriv("aes-128-gcm", cek, nonce);
    d.setAuthTag(ct.subarray(ct.length - 16));
    const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
    let end = plain.length - 1;
    while (end >= 0 && plain[end] === 0) end--;
    return plain.subarray(0, end).toString("utf8");
  };
  return sub;
}

/* A JWT's parts, and whether its ES256 or RS256 signature checks out with the public key. */
export function readJwt(token, publicKey) {
  const [h, p, s] = String(token || "").split(".");
  if (!s) return null;
  const header = JSON.parse(Buffer.from(h, "base64url").toString()), payload = JSON.parse(Buffer.from(p, "base64url").toString());
  const valid = !!publicKey && crypto.verify("sha256", Buffer.from(h + "." + p), header.alg === "ES256" ? { key: publicKey, dsaEncoding: "ieee-p1363" } : publicKey, Buffer.from(s, "base64url"));
  return { header, payload, valid };
}

const id = (prefix, n = 24) => prefix + crypto.randomBytes(n).toString("base64url").replace(/[^A-Za-z0-9]/g, "").slice(0, n);

/* Stripe's form encoding back into an object: a[b][c]=x and a[0][b]=y. */
export function formDecode(text) {
  const out = {};
  for (const [rawKey, value] of new URLSearchParams(text)) {
    const parts = rawKey.replace(/\]/g, "").split("[");
    let o = out;
    parts.forEach((p, i) => {
      const last = i === parts.length - 1, nextIsIndex = !last && /^\d+$/.test(parts[i + 1]);
      if (last) o[p] = value;
      else o = o[p] = o[p] || (nextIsIndex ? [] : {});
    });
  }
  return out;
}

/* The Stripe-Signature header for a webhook body: t=<unix>,v1=hex(HMAC-SHA256(secret, "t.body")). */
export function stripeSignature(body, secret = TEST_KEYS.STRIPE_WEBHOOK_SECRET, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${crypto.createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export function createStubs({ passThrough }) {
  const log = { stripe: [], anthropic: [], email: [], turnstile: [], push: [], refused: [] };
  const sessions = new Map();

  /* ---------- Stripe (https://api.stripe.com/v1/...) ---------- */
  async function stripe(req, url) {
    const auth = req.headers.get("Authorization") || "";
    const body = req.method === "POST" ? formDecode(await req.text()) : null;
    log.stripe.push({ method: req.method, path: url.pathname, body, auth });
    if (auth !== `Bearer ${TEST_KEYS.STRIPE_SECRET_KEY}`) return json(401, { error: { type: "invalid_request_error", code: "api_key_invalid" } });
    const path = url.pathname.replace(/^\/v1\//, "");
    if (req.method === "POST" && path === "checkout/sessions") {
      const lines = body.line_items || [];
      const pd = (lines[0] && lines[0].price_data) || {};
      const s = {
        id: id("cs_test_", 40), object: "checkout.session", mode: body.mode, status: "open", payment_status: "unpaid",
        url: "", success_url: body.success_url, cancel_url: body.cancel_url, client_reference_id: body.client_reference_id || null,
        metadata: body.metadata || {}, currency: pd.currency, amount_total: lines.reduce((n, l) => n + Number((l.price_data || {}).unit_amount || 0) * Number(l.quantity || 1), 0), payment_intent: null, subscription: null, customer: null, livemode: false
      };
      s.url = `https://checkout.stripe.com/c/pay/${s.id}`;
      sessions.set(s.id, s);
      return json(200, s);
    }
    const m = /^checkout\/sessions\/(cs_test_[A-Za-z0-9]+)$/.exec(path);
    if (req.method === "GET" && m) {
      const s = sessions.get(m[1]);
      if (!s) return json(404, { error: { type: "invalid_request_error", code: "resource_missing" } });
      const expand = (what) => [...url.searchParams.entries()].some(([k, v]) => k.startsWith("expand") && v === what);
      const pi = s.payment_intent && expand("payment_intent.latest_charge") ? { id: s.payment_intent, object: "payment_intent", latest_charge: { id: s.charge, refunded: !!s.refunded, disputed: false } } : s.payment_intent;
      /* A subscription Checkout (the monthly plan): the subscription is active once paid, canceled if ended in a test. */
      const sub = s.subscription && expand("subscription") ? { id: s.subscription, object: "subscription", status: s.ended ? "canceled" : "active", cancel_at_period_end: false } : s.subscription;
      return json(200, { ...s, payment_intent: pi, subscription: sub });
    }
    // Promotion codes and coupons: none exist in this test account.
    if (req.method === "GET" && /^(promotion_codes|coupons)/.test(path)) return json(200, { object: "list", data: [], has_more: false });
    return json(404, { error: { type: "invalid_request_error", code: "resource_missing" } });
  }

  /* Pays a session, as the hosted Checkout page would: returns the webhook event Stripe would send. */
  function pay(sessionId) {
    const s = sessions.get(sessionId);
    if (!s) throw new Error("stripe stub: no session " + sessionId);
    if (s.mode === "subscription") Object.assign(s, { status: "complete", payment_status: "paid", subscription: id("sub_test_"), customer: id("cus_test_") });
    else Object.assign(s, { status: "complete", payment_status: "paid", payment_intent: id("pi_test_"), charge: id("ch_test_") });
    return {
      id: id("evt_test_"), object: "event", type: "checkout.session.completed", livemode: false, created: Math.floor(Date.now() / 1000),
      data: { object: { ...s } }
    };
  }

  /* ---------- Anthropic (https://api.anthropic.com/v1/messages) ---------- */
  async function anthropic(req, url) {
    const body = await req.json().catch(() => null);
    /* The SDK sends the key as x-api-key or as Authorization: Bearer, depending on its version. */
    const key = req.headers.get("x-api-key") || (req.headers.get("Authorization") || "").replace(/^Bearer /, "") || null;
    log.anthropic.push({ path: url.pathname, model: body && body.model, key, question: body && JSON.stringify(body.messages || []).slice(-400) });
    if (key !== TEST_KEYS.ANTHROPIC_API_KEY) return json(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } });
    if (req.method !== "POST" || !/^\/v1\/messages$/.test(url.pathname)) return json(404, { type: "error", error: { type: "not_found_error", message: "Not found" } });
    return json(200, {
      id: id("msg_"), type: "message", role: "assistant", model: (body && body.model) || "claude-test",
      content: [{ type: "text", text: "Integration stub answer: keep training sessions short, about five minutes, and end on a win.\n\nSAFETY: ok" }],
      stop_reason: "end_turn", stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, server_tool_use: { web_search_requests: 0 } }
    });
  }

  /* ---------- Email providers ---------- */
  async function resend(req) {
    const body = await req.json().catch(() => null);
    log.email.push({ provider: "resend", auth: req.headers.get("Authorization"), body });
    if (req.headers.get("Authorization") !== `Bearer ${TEST_KEYS.RESEND_API_KEY}`) return json(401, { name: "validation_error", message: "API key is invalid" });
    return json(200, { id: id("re_") });
  }
  async function postmark(req) {
    const body = await req.json().catch(() => null);
    log.email.push({ provider: "postmark", body });
    return json(200, { MessageID: id("pm-"), ErrorCode: 0, Message: "OK" });
  }

  /* ---------- Cloudflare Turnstile ---------- */
  async function turnstile(req) {
    log.turnstile.push({ at: Date.now() });
    return json(200, { success: true, hostname: "127.0.0.1", "error-codes": [] });
  }

  /* Miniflare's outboundService: every fetch a Worker makes arrives here. */
  /* ---------- Push services: APNs (HTTP/2 in reality), FCM's HTTP v1 API and Google's OAuth token endpoint, and a
     browser's Web Push endpoint on fcm.googleapis.com/fcm/send/. Each answers as the real one does on success. ---------- */
  async function push(req, url) {
    const headers = Object.fromEntries(req.headers);
    if (url.hostname === "oauth2.googleapis.com" && url.pathname === "/token") {
      const form = new URLSearchParams(await req.text());
      log.push.push({ service: "google_oauth", grant: form.get("grant_type"), assertion: form.get("assertion") });
      return json(200, { access_token: "ya29.integration-not-real", expires_in: 3599, token_type: "Bearer" });
    }
    if (url.hostname === "fcm.googleapis.com" && url.pathname.startsWith("/fcm/send/")) {
      log.push.push({ service: "webpush", endpoint: url.origin + url.pathname, headers, body: Buffer.from(await req.arrayBuffer()) });
      return new Response(null, { status: 201 });
    }
    if (url.hostname === "fcm.googleapis.com") {
      const body = await req.json().catch(() => null);
      log.push.push({ service: "fcm", path: url.pathname, headers, body });
      return json(200, { name: "projects/x/messages/it-" + log.push.length });
    }
    const body = await req.json().catch(() => null);
    log.push.push({ service: "apns", host: url.hostname, path: url.pathname, headers, body });
    return new Response(null, { status: 200, headers: { "apns-id": crypto.randomUUID() } });
  }

  async function outbound(req) {
    const url = new URL(req.url);
    if (passThrough(url)) {
      const method = req.method, headers = new Headers(req.headers);
      headers.delete("host"); headers.delete("content-length");
      const body = method === "GET" || method === "HEAD" ? undefined : await req.arrayBuffer();
      return fetch(url, { method, headers, body, redirect: "manual" });
    }
    if (url.hostname === "api.stripe.com") return stripe(req, url);
    if (url.hostname === "api.anthropic.com") return anthropic(req, url);
    if (url.hostname === "api.resend.com") return resend(req);
    if (url.hostname === "api.postmarkapp.com") return postmark(req);
    if (url.hostname === "challenges.cloudflare.com") return turnstile(req);
    if (["api.sandbox.push.apple.com", "api.push.apple.com", "fcm.googleapis.com", "oauth2.googleapis.com"].includes(url.hostname)) return push(req, url);
    log.refused.push(req.method + " " + url.origin + url.pathname);
    return json(599, { error: "integration_stub_refused", host: url.hostname });
  }

  return { outbound, pay, sessions, log };
}
