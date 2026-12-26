import { describe, expect, it } from "vitest";
import { b64u, encrypt, outcomeOf, unb64u, vapidAuth } from "../src/webpush";
import { decrypt } from "./decrypt";

const enc = new TextEncoder(), dec = new TextDecoder();

/* The worked example in RFC 8291, section 5 and appendix A. */
const RFC = {
  plaintext: "When I grow up, I want to be a watermelon",
  asPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  uaPrivate: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  message: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
};

async function ecdhPair(pub: string, priv: string): Promise<CryptoKeyPair> {
  const p = unb64u(pub);
  const jwk = { kty: "EC", crv: "P-256", x: b64u(p.slice(1, 33)), y: b64u(p.slice(33)), d: priv, ext: true };
  return {
    privateKey: await crypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]),
    publicKey: await crypto.subtle.importKey("raw", p, { name: "ECDH", namedCurve: "P-256" }, true, [])
  };
}

describe("base64url", () => {
  it("round-trips bytes and accepts standard base64 too", () => {
    const b = new Uint8Array([0, 1, 250, 251, 252, 253, 254, 255]);
    expect(unb64u(b64u(b))).toEqual(b);
    expect(b64u(b)).not.toMatch(/[+/=]/);
    expect(unb64u("+/8=")).toEqual(new Uint8Array([251, 255]));
  });
});

describe("message encryption (RFC 8291)", () => {
  it("matches the RFC's worked example byte for byte", async () => {
    const server = await ecdhPair(RFC.asPublic, RFC.asPrivate);
    const out = await encrypt(enc.encode(RFC.plaintext), RFC.uaPublic, RFC.auth, { salt: unb64u(RFC.salt), serverKeys: server });
    expect(b64u(out)).toBe(RFC.message);
  });

  it("a browser can read what it sends, with a fresh key and salt each time", async () => {
    const ua = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
    const uaPublic = b64u((await crypto.subtle.exportKey("raw", ua.publicKey)) as ArrayBuffer);
    const auth = crypto.getRandomValues(new Uint8Array(16));
    const text = JSON.stringify({ title: "Pawprentice: Breakfast", body: "Your turn. You have 15 minutes." });
    const a = await encrypt(enc.encode(text), uaPublic, b64u(auth));
    const b = await encrypt(enc.encode(text), uaPublic, b64u(auth));
    expect(b64u(a.slice(0, 16))).not.toBe(b64u(b.slice(0, 16)));
    expect(await decrypt(a, ua, auth)).toBe(text);
    expect(await decrypt(b, ua, auth)).toBe(text);
  });

  it("refuses keys a browser could not have made", async () => {
    await expect(encrypt(enc.encode("x"), "AAAA", RFC.auth)).rejects.toThrow("subscription_key_format");
    await expect(encrypt(enc.encode("x"), RFC.uaPublic, "AAAA")).rejects.toThrow("subscription_key_format");
  });
});

describe("VAPID (RFC 8292)", () => {
  it("signs a JWT for the push service's origin that the public key verifies", async () => {
    const kp = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const pub = b64u((await crypto.subtle.exportKey("raw", kp.publicKey)) as ArrayBuffer);
    const priv = ((await crypto.subtle.exportKey("jwk", kp.privateKey)) as JsonWebKey).d!;
    const now = new Date("2026-12-14T08:00:00Z");
    const h = await vapidAuth("https://fcm.googleapis.com/fcm/send/abc123", { publicKey: pub, privateKey: priv, subject: "mailto:push@example.org" }, now);
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(h)!;
    expect(m).toBeTruthy();
    expect(m[4]).toBe(pub);
    expect(JSON.parse(dec.decode(unb64u(m[1])))).toEqual({ typ: "JWT", alg: "ES256" });
    const claims = JSON.parse(dec.decode(unb64u(m[2])));
    expect(claims).toEqual({ aud: "https://fcm.googleapis.com", exp: Math.floor(now.getTime() / 1000) + 12 * 3600, sub: "mailto:push@example.org" });
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, kp.publicKey, unb64u(m[3]), enc.encode(m[1] + "." + m[2]));
    expect(ok).toBe(true);
  });

  it("rejects a malformed key pair", async () => {
    await expect(vapidAuth("https://push.example/x", { publicKey: "AAAA", privateKey: "AAAA", subject: "mailto:a@example.org" }, new Date())).rejects.toThrow("vapid_key_format");
  });
});

describe("push service answers", () => {
  it("201 is sent, 404 and 410 mean the subscription is gone, anything else failed", () => {
    expect(outcomeOf(201)).toBe("ok");
    expect(outcomeOf(202)).toBe("ok");
    expect(outcomeOf(404)).toBe("gone");
    expect(outcomeOf(410)).toBe("gone");
    expect(outcomeOf(413)).toBe("failed");
    expect(outcomeOf(429)).toBe("failed");
    expect(outcomeOf(500)).toBe("failed");
  });
});
