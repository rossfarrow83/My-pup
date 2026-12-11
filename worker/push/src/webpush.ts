/* Web Push, with nothing but WebCrypto (no npm packages in the Worker):
   - VAPID (RFC 8292): an ES256 JWT for the push service's origin, signed with the VAPID private key.
   - Message encryption (RFC 8291, "aes128gcm" content coding from RFC 8188): ECDH with the browser's p256dh key,
     HKDF with its auth secret, AES-128-GCM, one record.
   Keys are base64url: the public key is the 65-byte uncompressed P-256 point, the private key the 32-byte scalar
   (the format `npx web-push generate-vapid-keys` prints). */

const enc = new TextEncoder();

export function b64u(bytes: ArrayBuffer | Uint8Array): string {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function unb64u(s: string): Uint8Array {
  const t = String(s || "").trim().replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(t + "===".slice((t.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

export interface VapidKeys { publicKey: string; privateKey: string; subject: string }

/** The VAPID signing key, from the base64url public point and private scalar. */
async function vapidKey(keys: VapidKeys): Promise<CryptoKey> {
  const pub = unb64u(keys.publicKey), d = unb64u(keys.privateKey);
  if (pub.length !== 65 || pub[0] !== 4 || d.length !== 32) throw new Error("vapid_key_format");
  const jwk = { kty: "EC", crv: "P-256", x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: b64u(d), ext: true };
  return crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}

/** "vapid t=JWT, k=PUBLIC_KEY" for one push service origin, valid for 12 hours. */
export async function vapidAuth(endpoint: string, keys: VapidKeys, now: Date): Promise<string> {
  const aud = new URL(endpoint).origin;
  const head = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(now.getTime() / 1000) + 12 * 3600, sub: keys.subject })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, await vapidKey(keys), enc.encode(head + "." + body));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${keys.publicKey}`;
}

/** Encrypts one message for one browser subscription (RFC 8291). The salt and server key are random unless given
    (tests pass them to compare with the RFC's example). */
export async function encrypt(payload: Uint8Array, p256dh: string, auth: string, fixed?: { salt: Uint8Array; serverKeys: CryptoKeyPair }): Promise<Uint8Array> {
  const uaPublic = unb64u(p256dh), authSecret = unb64u(auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error("subscription_key_format");
  const server = fixed ? fixed.serverKeys : ((await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair);
  const asPublic = new Uint8Array((await crypto.subtle.exportKey("raw", server.publicKey)) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey } as any, server.privateKey, 256));
  const ikm = await hkdf(authSecret, ecdh, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const salt = fixed ? fixed.salt : crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  /* One record: the message, then the 0x02 delimiter that marks the last record (no padding). */
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(payload, new Uint8Array([2]))));
  const rs = new Uint8Array(4); new DataView(rs.buffer).setUint32(0, 4096);
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, ct);
}

export type Outcome = "ok" | "failed" | "gone";

/** What a push service's answer means for the subscription. */
export function outcomeOf(status: number): Outcome {
  if (status >= 200 && status < 300) return "ok";
  /* 404 and 410: the subscription has expired or was removed by the browser. Never send to it again. */
  if (status === 404 || status === 410) return "gone";
  return "failed";
}
