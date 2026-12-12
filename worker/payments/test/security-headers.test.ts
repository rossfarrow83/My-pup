/* Security headers on every kind of response (worker/shared/security-headers.ts, docs/security-review.md). */
import { describe, expect, it } from "vitest";
import { SECURITY_HEADERS } from "../../shared/security-headers";
import { handle, type Deps, type Env } from "../src/index";
import { NO_PARTNER_CODES } from "../src/codes";

const ORIGIN = "https://rossfarrow83.github.io";
function expectSecure(res: Response, label: string) {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (k === "Referrer-Policy") expect(res.headers.get(k), label + " " + k).toBeTruthy();
    else expect(res.headers.get(k), label + " " + k).toBe(v);
  }
  expect(res.headers.get("Content-Security-Policy"), label).toContain("frame-ancestors 'none'");
  expect(res.headers.get("Strict-Transport-Security"), label).toMatch(/max-age=\d{8}/);
}
const req = (path: string, init: RequestInit & { origin?: string } = {}) =>
  new Request("https://worker.example" + path, { ...init, headers: { ...(init.origin ? { Origin: init.origin } : {}), ...((init.headers as Record<string, string>) || {}) } });
const env = { ALLOWED_ORIGINS: ORIGIN, SITE_URL: "https://rossfarrow83.github.io/My-pup/", PRICE_TEST: "off" } as unknown as Env;
const deps = { fetch: async () => { throw new Error("no network in these tests"); }, now: () => new Date("2026-12-12T10:00:00Z"), partners: NO_PARTNER_CODES } as unknown as Deps;

describe("security headers", () => {
  it("are on every response: not found, preflight, wrong origin, wrong method, webhooks, not set up", async () => {
    const cases: [string, Request, number][] = [
      ["not found", req("/nope"), 404],
      ["preflight", req("/checkout", { method: "OPTIONS", origin: ORIGIN }), 204],
      ["other origin", req("/checkout", { method: "POST", origin: "https://evil.example", body: "{}" }), 403],
      ["wrong method", req("/checkout", { origin: ORIGIN }), 405],
      ["webhook GET", req("/webhooks/stripe"), 405],
      ["webhook not set up", req("/webhooks/stripe", { method: "POST", body: "{}" }), 503],
      ["not set up", req("/code", { method: "POST", origin: ORIGIN, body: "{}" }), 503],
    ];
    for (const [label, r, status] of cases) {
      const res = await handle(r, env, deps);
      expect(res.status, label).toBe(status);
      expectSecure(res, label);
    }
  });
});
