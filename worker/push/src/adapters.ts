/* One adapter per kind of device. Each says whether it is set up (ready) and sends one message to one device.
   - web:  Web Push with VAPID. Complete and tested (test/webpush.test.ts decrypts what it sends).
   - apns: the iPhone app, Apple Push Notification service with token-based auth. Written to Apple's documentation
           but NOT tested against Apple here. TODO before turning it on: see README.md, "APNs".
   - fcm:  the Android app, Firebase Cloud Messaging HTTP v1. Written to Google's documentation but NOT tested
           against Google here. TODO before turning it on: see README.md, "FCM".
   An adapter that is not set up skips its devices quietly: nothing is counted against them. */
import type { Message } from "./messages";
import type { Sub } from "./plan";
import type { Fetch } from "./supabase";
import { b64u, encrypt, outcomeOf, unb64u, vapidAuth, type Outcome, type VapidKeys } from "./webpush";

export type SendOutcome = Outcome | "skipped";

export interface PushAdapter {
  platform: Sub["platform"];
  ready(): boolean;
  send(sub: Sub, msg: Message, now: Date): Promise<SendOutcome>;
}

const enc = new TextEncoder();

/* ---------- Web Push ---------- */

/** True for an address on a browser push service (FCM for Chrome, Edge, Samsung, Opera and Brave; Mozilla for Firefox;
    Apple for Safari; WNS for older Edge), over https on the default port with no user name. Anything else is never
    fetched: the address comes from the person's browser through push_subscribe(), so it is not trusted to name a host.
    0012_security.sql checks the same when the subscription is saved. */
export function pushServiceOk(endpoint: string): boolean {
  let u: URL;
  try { u = new URL(endpoint); } catch { return false; }
  if (u.protocol !== "https:" || u.port !== "" || u.username !== "" || u.password !== "") return false;
  const h = u.hostname;
  return h === "fcm.googleapis.com" || h === "android.googleapis.com" || h === "updates.push.services.mozilla.com" ||
    h === "web.push.apple.com" || /^[a-z0-9-]+(\.[a-z0-9-]+)*\.push\.apple\.com$/.test(h) || /^[a-z0-9-]+\.notify\.windows\.com$/.test(h);
}

export function webAdapter(keys: Partial<VapidKeys>, fetch: Fetch): PushAdapter {
  const ok = !!(keys.publicKey && keys.privateKey && keys.subject && /^(mailto:|https:)/.test(keys.subject));
  return {
    platform: "web",
    ready: () => ok,
    async send(sub, msg, now) {
      if (!ok) return "skipped";
      if (!sub.p256dh || !sub.auth || !pushServiceOk(sub.endpoint)) return "gone";
      let body: Uint8Array;
      try { body = await encrypt(enc.encode(JSON.stringify({ title: msg.title, body: msg.body, tag: msg.tag, url: msg.url })), sub.p256dh, sub.auth); }
      catch (e) { return "gone"; /* keys the browser could never have made: drop the subscription */ }
      const res = await fetch(sub.endpoint, {
        method: "POST",
        headers: {
          Authorization: await vapidAuth(sub.endpoint, keys as VapidKeys, now),
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          TTL: String(Math.max(0, Math.floor(msg.ttl))),
          Urgency: "high",
          /* Replaces an earlier reminder for the same moment still waiting on the push service. */
          Topic: (await topicOf(msg.tag))
        },
        body
      });
      return outcomeOf(res.status);
    }
  };
}

/** The Topic header: at most 32 base64url characters. */
async function topicOf(tag: string): Promise<string> {
  return b64u(await crypto.subtle.digest("SHA-256", enc.encode(tag))).slice(0, 32);
}

/* ---------- APNs (iPhone app) ----------
   Token-based auth: an ES256 JWT signed with the .p8 key (APNS_KEY), its key id (APNS_KEY_ID) and the team id
   (APNS_TEAM_ID), reused for up to an hour as Apple asks. The device token is the subscription's endpoint (from
   @capacitor/push-notifications on iOS).
   TODO (not testable here):
   - Apple's API only speaks HTTP/2. Check that a Worker's fetch() reaches api.push.apple.com from your account; if
     it does not, send iPhone reminders through FCM instead (Firebase can deliver to iOS with your APNs key) or a
     small HTTP/2 relay. README.md, "APNs".
   - Test with a development build against APNS_ENV = "sandbox" first. */

export interface ApnsConfig { keyId?: string; teamId?: string; topic?: string; env?: string; key?: string }

function pemBytes(pem: string): Uint8Array {
  return unb64u(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""));
}

export function apnsAdapter(cfg: ApnsConfig, fetch: Fetch): PushAdapter {
  const ok = !!(cfg.keyId && cfg.teamId && cfg.topic && cfg.key);
  const host = cfg.env === "sandbox" ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com";
  let jwt: { token: string; at: number } | null = null;
  async function token(now: Date): Promise<string> {
    if (jwt && now.getTime() - jwt.at < 50 * 60_000) return jwt.token;
    const key = await crypto.subtle.importKey("pkcs8", pemBytes(cfg.key!), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    const head = b64u(enc.encode(JSON.stringify({ alg: "ES256", kid: cfg.keyId })));
    const body = b64u(enc.encode(JSON.stringify({ iss: cfg.teamId, iat: Math.floor(now.getTime() / 1000) })));
    const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head + "." + body));
    jwt = { token: `${head}.${body}.${b64u(sig)}`, at: now.getTime() };
    return jwt.token;
  }
  return {
    platform: "apns",
    ready: () => ok,
    async send(sub, msg, now) {
      if (!ok) return "skipped";
      if (!/^[0-9a-fA-F]{32,200}$/.test(sub.endpoint)) return "gone";
      const res = await fetch(`${host}/3/device/${sub.endpoint}`, {
        method: "POST",
        headers: {
          authorization: `bearer ${await token(now)}`,
          "apns-topic": cfg.topic!,
          "apns-push-type": "alert",
          "apns-priority": "10",
          "apns-expiration": String(Math.floor(now.getTime() / 1000) + Math.max(0, Math.floor(msg.ttl))),
          "apns-collapse-id": msg.tag.slice(0, 64),
          "content-type": "application/json"
        },
        body: JSON.stringify({ aps: { alert: { title: msg.title, body: msg.body }, sound: "default", "thread-id": "trialrun-live" }, url: msg.url, route: msg.route || "", cat: msg.cat || "" })
      });
      if (res.status === 200) return "ok";
      if (res.status === 410) return "gone";
      if (res.status === 400) {
        const r = (await res.json().catch(() => null)) as { reason?: string } | null;
        if (r && (r.reason === "BadDeviceToken" || r.reason === "DeviceTokenNotForTopic")) return "gone";
      }
      return "failed";
    }
  };
}

/* ---------- FCM (Android app) ----------
   HTTP v1 API. An OAuth access token is made from the service account (FCM_SERVICE_ACCOUNT, the JSON file from
   the Firebase console): an RS256 JWT exchanged at Google's token endpoint, reused until shortly before it expires.
   The device token is the subscription's endpoint (from @capacitor/push-notifications on Android, which needs
   google-services.json in the Android project).
   TODO (not testable here): send a test reminder to a real Android device before turning it on. README.md, "FCM". */

export interface FcmConfig { projectId?: string; serviceAccount?: string }

export function fcmAdapter(cfg: FcmConfig, fetch: Fetch): PushAdapter {
  let sa: { client_email: string; private_key: string; token_uri?: string } | null = null;
  try { sa = cfg.serviceAccount ? JSON.parse(cfg.serviceAccount) : null; } catch (e) { sa = null; }
  const ok = !!(cfg.projectId && sa && sa.client_email && sa.private_key);
  let access: { token: string; until: number } | null = null;
  async function token(now: Date): Promise<string | null> {
    if (access && now.getTime() < access.until) return access.token;
    const aud = sa!.token_uri || "https://oauth2.googleapis.com/token";
    const iat = Math.floor(now.getTime() / 1000);
    const key = await crypto.subtle.importKey("pkcs8", pemBytes(sa!.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
    const head = b64u(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
    const body = b64u(enc.encode(JSON.stringify({ iss: sa!.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud, iat, exp: iat + 3600 })));
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(head + "." + body));
    const res = await fetch(aud, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${body}.${b64u(sig)}` }).toString()
    });
    if (!res.ok) return null;
    const j = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null;
    if (!j || !j.access_token) return null;
    access = { token: j.access_token, until: now.getTime() + Math.max(60, (j.expires_in || 3600) - 300) * 1000 };
    return access.token;
  }
  return {
    platform: "fcm",
    ready: () => ok,
    async send(sub, msg, now) {
      if (!ok) return "skipped";
      if (!sub.endpoint || sub.endpoint.length > 4096) return "gone";
      const tk = await token(now);
      if (!tk) return "failed";
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId!)}/messages:send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            token: sub.endpoint,
            notification: { title: msg.title, body: msg.body },
            data: { url: msg.url, tag: msg.tag, route: msg.route || "", cat: msg.cat || "" },
            android: { priority: "HIGH", ttl: `${Math.max(0, Math.floor(msg.ttl))}s`, collapse_key: msg.tag.slice(0, 64), notification: { tag: msg.tag } }
          }
        })
      });
      if (res.ok) return "ok";
      if (res.status === 404) return "gone";
      if (res.status === 400) {
        const r = (await res.json().catch(() => null)) as { error?: { details?: { errorCode?: string }[] } } | null;
        if (r && r.error && (r.error.details || []).some((d) => d.errorCode === "UNREGISTERED")) return "gone";
      }
      return "failed";
    }
  };
}
