/* Security headers on every kind of response (worker/shared/security-headers.ts, docs/security-review.md). */
import { describe, expect, it } from "vitest";
import { SECURITY_HEADERS } from "../../shared/security-headers";
import { handle, type Env } from "../src/index";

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
const env = { ALLOWED_ORIGINS: ORIGIN, RATE_LIMIT_PER_HOUR: "20" } as unknown as Env;
const noClient = () => { throw new Error("the AI is never called in these tests"); };

describe("security headers", () => {
  it("are on every response: not found, preflight, wrong method, wrong origin, bad JSON, not set up", async () => {
    const cases: [string, Request, number][] = [
      ["not found", req("/nope"), 404],
      ["preflight", req("/ask", { method: "OPTIONS", origin: ORIGIN }), 204],
      ["preflight from elsewhere", req("/ask", { method: "OPTIONS", origin: "https://evil.example" }), 403],
      ["GET", req("/ask", { origin: ORIGIN }), 405],
      ["other origin", req("/ask", { method: "POST", origin: "https://evil.example", body: "{}" }), 403],
      ["bad JSON", req("/ask", { method: "POST", origin: ORIGIN, body: "{" }), 400],
      ["not set up", req("/ask", { method: "POST", origin: ORIGIN, body: JSON.stringify({ question: "How often should a puppy eat?" }) }), 503],
    ];
    for (const [label, r, status] of cases) {
      const res = await handle(r, env, noClient as never);
      expect(res.status, label).toBe(status);
      expectSecure(res, label);
    }
  });
  it("keep the CORS headers the route set", async () => {
    const res = await handle(req("/ask", { method: "OPTIONS", origin: ORIGIN }), env, noClient as never);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
  });
});
