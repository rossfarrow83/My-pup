/* Security headers on every kind of response (worker/shared/security-headers.ts, docs/security-review.md). */
import { describe, expect, it } from "vitest";
import { SECURITY_HEADERS } from "../../shared/security-headers";
import { handle, type Deps, type Env } from "../src/index";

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
const env = { ALLOWED_ORIGINS: ORIGIN, SITE_URL: "https://rossfarrow83.github.io/My-pup/", SENDING: "off", EMAIL_PROVIDER: "log" } as unknown as Env;
const deps: Deps = { fetch: async () => { throw new Error("no network in these tests"); }, now: () => new Date("2026-12-12T10:00:00Z") };

describe("security headers", () => {
  it("are on every response: health, not found, redirect, preflight, wrong origin, wrong method, not set up", async () => {
    const cases: [string, Request, number][] = [
      ["health", req("/health"), 200],
      ["not found", req("/nope"), 404],
      ["unsubscribe link (GET redirects to the page)", req("/u/abcdefghijklmnop"), 303],
      ["preflight", req("/prefs", { method: "OPTIONS", origin: ORIGIN }), 204],
      ["other origin", req("/prefs", { method: "POST", origin: "https://evil.example", body: "{}" }), 403],
      ["webhook GET", req("/webhooks/resend"), 405],
      ["webhook not set up", req("/webhooks/resend", { method: "POST", body: "{}" }), 503],
      ["prefs not set up", req("/prefs?t=x", { origin: ORIGIN }), 503],
    ];
    for (const [label, r, status] of cases) {
      const res = await handle(r, env, deps);
      expect(res.status, label).toBe(status);
      expectSecure(res, label);
    }
  });
  it("keep what a route set itself: the redirect's Location and no-referrer", async () => {
    const res = await handle(req("/u/abcdefghijklmnop?c=marketing"), env, deps);
    expect(res.headers.get("Location")).toMatch(/^https:\/\/rossfarrow83\.github\.io\/My-pup\/email-preferences\.html\?t=/);
    expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
});
