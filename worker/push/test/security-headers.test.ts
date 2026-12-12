/* Security headers on every kind of response (worker/shared/security-headers.ts, docs/security-review.md). */
import { describe, expect, it } from "vitest";
import { SECURITY_HEADERS } from "../../shared/security-headers";
import worker, { handle, type Env } from "../src/index";
import { withSecurityHeaders } from "../../shared/security-headers";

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
const env = { PUSH_SENDING: "off" } as unknown as Env;

describe("security headers", () => {
  it("are on every response: health and not found, through handle() and the Worker's fetch", async () => {
    for (const [label, path, status] of [["health", "/health", 200], ["not found", "/x", 404]] as const) {
      expectSecure(await handle(req(path), env), label);
      const res = await worker.fetch(req(path), env);
      expect(res.status, label).toBe(status);
      expectSecure(res, "fetch " + label);
    }
  });
  it("can be added to a response whose headers cannot be changed, without losing its own", async () => {
    const fixed = Response.redirect("https://example.org/next", 302);
    expect(() => fixed.headers.set("X-Test", "1")).toThrow();
    const res = withSecurityHeaders(fixed);
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("https://example.org/next");
    expectSecure(res, "redirect");
  });
  it("never replace a header the route chose", async () => {
    const res = withSecurityHeaders(new Response("{}", { headers: { "Referrer-Policy": "same-origin", "Content-Type": "application/json" } }));
    expect(res.headers.get("Referrer-Policy")).toBe("same-origin");
    expect(res.headers.get("Content-Type")).toBe("application/json");
  });
});
