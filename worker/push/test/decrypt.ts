/* The receiving side of RFC 8188 and 8291, as a browser does it: used by the tests to read what the Worker sends. */
import { expect } from "vitest";
import { concat, hkdf } from "../src/webpush";

const enc = new TextEncoder(), dec = new TextDecoder();

/** What a browser does with a push message: written from RFC 8188 and 8291 on the receiving side. */
export async function decrypt(msg: Uint8Array, ua: CryptoKeyPair, auth: Uint8Array): Promise<string> {
  const salt = msg.slice(0, 16), rs = new DataView(msg.buffer, msg.byteOffset + 16, 4).getUint32(0), idlen = msg[20];
  const asPublic = msg.slice(21, 21 + idlen), ct = msg.slice(21 + idlen);
  expect(rs).toBe(4096);
  const uaPublic = new Uint8Array((await crypto.subtle.exportKey("raw", ua.publicKey)) as ArrayBuffer);
  const asKey = await crypto.subtle.importKey("raw", asPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asKey } as any, ua.privateKey, 256));
  const ikm = await hkdf(auth, ecdh, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, ct));
  let end = plain.length - 1;
  while (end >= 0 && plain[end] === 0) end--;
  expect(plain[end]).toBe(2); /* last record */
  return dec.decode(plain.slice(0, end));
}

