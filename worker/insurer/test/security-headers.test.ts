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
const env = { ALLOWED_ORIGINS: ORIGIN, INSURER_LEADS: "off", REQUIRE_SIGN_IN: "on", SUPABASE_URL: "https://demo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k", ADMIN_TOKEN: "admin-token" } as unknown as Env;
const deps: Deps = { fetch: async () => { throw new Error("no network in these tests"); }, now: () => new Date("2026-12-12T10:00:00Z") };

describe("security headers", () => {
  it("are on every response: health, not found, admin without a token, preflight, wrong origin, switched off, server error", async () => {
    const cases: [string, Request, number][] = [
      ["health", req("/health"), 200],
      ["not found", req("/nope"), 404],
      ["admin without a token", req("/admin/referrals?month=2026-11"), 401],
      ["preflight", req("/lead", { method: "OPTIONS", origin: ORIGIN }), 204],
      ["other origin", req("/lead", { method: "POST", origin: "https://evil.example", body: "{}" }), 403],
      ["leads off", req("/lead", { method: "POST", origin: ORIGIN, body: "{}" }), 503],
    ];
    for (const [label, r, status] of cases) {
      const res = await handle(r, env, deps);
      expect(res.status, label).toBe(status);
      expectSecure(res, label);
    }
    const err = await handle(req("/admin/referrals?month=2026-11", { headers: { Authorization: "Bearer admin-token" } }), env, deps);
    expect(err.status).toBeGreaterThanOrEqual(500);
    expectSecure(err, "server error");
  });
});
