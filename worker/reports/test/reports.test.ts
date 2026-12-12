import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { blockedOf, clean, handle, MAX_BODY, placeOf, rawReports, type Env } from "../src/index";
import { SECURITY_HEADERS } from "../../shared/security-headers";

const SITE = "https://rossfarrow83.github.io";
class Limiter { n = 0; max = 1000; fail = false; keys: string[] = []; async limit(o: { key: string }) { if (this.fail) throw new Error("limiter down"); this.keys.push(o.key); return { success: ++this.n <= this.max }; } }
let lim: Limiter, logs: string[], points: { blobs?: string[]; doubles?: number[] }[];
const env = (over: Partial<Env> = {}): Env => ({ REPORTS: "on", ALLOWED_ORIGINS: SITE + ",capacitor://localhost", REPORT_LIMITER: lim, CSP_REPORTS: { writeDataPoint: (p) => points.push(p) }, ...over });
const post = (body: unknown, o: { type?: string; origin?: string | null; raw?: string } = {}) =>
  new Request("https://reports.example/csp", {
    method: "POST",
    headers: { "Content-Type": o.type || "text/plain;charset=UTF-8", "CF-Connecting-IP": "203.0.113.9", ...(o.origin === null ? {} : { Origin: o.origin || SITE }) },
    body: o.raw ?? JSON.stringify(body)
  });
const appReport = (over: Record<string, unknown> = {}) => ({ page: "/My-pup/index.html", blocked: "inline", directive: "script-src-elem", disposition: "enforce", source: "/My-pup/js/app/main.js", line: 12, column: 3, status: 200, ...over });
const logged = () => logs.filter((l) => l.includes('"csp_report"')).map((l) => JSON.parse(l));

beforeEach(() => {
  lim = new Limiter(); logs = []; points = [];
  vi.spyOn(console, "log").mockImplementation((s: string) => { logs.push(String(s)); });
  vi.spyOn(console, "error").mockImplementation((s: string) => { logs.push(String(s)); });
});
afterEach(() => vi.restoreAllMocks());

describe("cleaning", () => {
  it("keeps only the origin of a blocked address, or its keyword or scheme", () => {
    expect(blockedOf("https://evil.example/steal.js?user=ada@example.org#tok")).toBe("https://evil.example");
    expect(blockedOf("inline")).toBe("inline");
    expect(blockedOf("eval")).toBe("eval");
    expect(blockedOf("data:text/html;base64,PHNjcmlwdD4=")).toBe("data");
    expect(blockedOf("blob:https://rossfarrow83.github.io/1234")).toBe("blob");
    expect(blockedOf("chrome-extension://abcdef/inject.js")).toBe("extension");
    expect(blockedOf("not a url")).toBe("other");
  });
  it("keeps a page's path only on our own origins, never its query or #fragment", () => {
    const allowed = [SITE];
    expect(placeOf(SITE + "/My-pup/index.html?code=ABC123#invite=SECRET", allowed)).toEqual({ path: "/My-pup/index.html", ours: true });
    expect(placeOf("https://other.example/x/y?z=1", allowed)).toEqual({ path: "https://other.example", ours: false });
    expect(placeOf("/My-pup/%40ada%40example.org/x", allowed).path).toBe("/My-pup/");
  });
  it("drops reports from other sites' pages and from browser extensions", () => {
    expect(clean({ document: "https://other.example/", blocked: "inline", directive: "script-src" }, [SITE], "")).toBeNull();
    expect(clean({ document: SITE + "/My-pup/", blocked: "chrome-extension://x/y.js", directive: "script-src" }, [SITE], "")).toBeNull();
    expect(clean({ document: SITE + "/My-pup/", blocked: "inline", source: "moz-extension://x/y.js", directive: "script-src" }, [SITE], "")).toBeNull();
  });
  it("reads the three formats: the app's batch, report-uri and the Reporting API", () => {
    expect(rawReports({ v: 1, app: "0.2.0", reports: [appReport()] }, "text/plain")!.list).toHaveLength(1);
    const uri = rawReports({ "csp-report": { "document-uri": SITE + "/My-pup/", "blocked-uri": "inline", "violated-directive": "script-src-elem", "script-sample": "alert(document.cookie)" } }, "application/csp-report")!;
    expect(uri.list[0]).toMatchObject({ blocked: "inline", directive: "script-src-elem" });
    const api = rawReports([{ type: "csp-violation", url: SITE + "/My-pup/", body: { documentURL: SITE + "/My-pup/?x=1", blockedURL: "https://cdn.example/a.js", effectiveDirective: "script-src-elem", sample: "secret" } }, { type: "deprecation", body: {} }], "application/reports+json")!;
    expect(api.list).toHaveLength(1);
    expect(rawReports({ reports: [] }, "text/plain")).toBeNull();
    expect(rawReports("x", "application/csp-report")).toBeNull();
  });
});

describe("POST /csp", () => {
  it("logs each report cleaned again on the server: no query, fragment, sample, IP or user data", async () => {
    const hostile = appReport({ page: "/My-pup/index.html?email=ada@example.org#take=SECRET", blocked: "https://evil.example/x.png?u=ada", source: SITE + "/My-pup/js/ask.js?k=1", directive: "img-src 'self' https:", line: "40", sample: "alert(1)", ip: "203.0.113.9" });
    const res = await handle(post({ v: 1, app: "0.2.0", reports: [hostile] }), env());
    expect(res.status).toBe(204);
    const out = logged();
    expect(out).toEqual([{ event: "csp_report", directive: "img-src", disposition: "enforce", blocked: "https://evil.example", page: "/My-pup/index.html", source: "/My-pup/js/ask.js", line: 40, column: 3, status: 200, app: "0.2.0" }]);
    const all = logs.join("\n") + JSON.stringify(points);
    for (const bad of ["ada", "SECRET", "203.0.113.9", "alert", "k=1", "u="]) expect(all).not.toContain(bad);
    expect(points).toHaveLength(1);
    expect(lim.keys).toEqual(["203.0.113.9"]);
  });
  it("takes the browsers' own formats without an Origin header, judged by the page address", async () => {
    const ok = await handle(post({ "csp-report": { "document-uri": SITE + "/My-pup/", "blocked-uri": "eval", "effective-directive": "script-src" } }, { type: "application/csp-report", origin: null }), env());
    expect(ok.status).toBe(204);
    const other = await handle(post({ "csp-report": { "document-uri": "https://phish.example/", "blocked-uri": "eval", "effective-directive": "script-src" } }, { type: "application/csp-report", origin: null }), env());
    expect(other.status).toBe(204);
    expect(logged().map((x) => x.blocked)).toEqual(["eval"]);
    expect(logs.some((l) => l.includes('"csp_dropped"'))).toBe(true);
  });
  it("keeps at most 10 reports from one batch", async () => {
    const res = await handle(post({ v: 1, reports: Array.from({ length: 25 }, (_, i) => appReport({ line: i })) }), env());
    expect(res.status).toBe(204);
    expect(logged()).toHaveLength(10);
  });
  it("refuses other origins, wrong methods, bad bodies and big bodies", async () => {
    expect((await handle(post({ v: 1, reports: [appReport()] }, { origin: "https://evil.example" }), env())).status).toBe(403);
    expect((await handle(new Request("https://reports.example/csp"), env())).status).toBe(405);
    expect((await handle(post(null, { raw: "{" }), env())).status).toBe(400);
    expect((await handle(post({ hello: 1 }), env())).status).toBe(400);
    expect((await handle(post(null, { raw: JSON.stringify({ v: 1, reports: [appReport({ page: "/" + "a".repeat(MAX_BODY) })] }) }), env())).status).toBe(413);
    const chunked = new Request("https://reports.example/csp", { method: "POST", headers: { Origin: SITE, "Content-Type": "text/plain" }, body: new ReadableStream({ start(c) { for (let i = 0; i < 40; i++) c.enqueue(new TextEncoder().encode("x".repeat(1024))); c.close(); } }), duplex: "half" } as RequestInit);
    expect((await handle(chunked, env())).status).toBe(413);
    expect(logged()).toHaveLength(0);
  });
  it("is rate limited per IP, and a limiter error drops the batch", async () => {
    lim.max = 2;
    const codes = [];
    for (let i = 0; i < 3; i++) codes.push((await handle(post({ v: 1, reports: [appReport()] }), env())).status);
    expect(codes).toEqual([204, 204, 429]);
    lim.fail = true;
    expect((await handle(post({ v: 1, reports: [appReport()] }), env())).status).toBe(429);
  });
  it("keeps nothing while off, or without the rate limiter", async () => {
    expect((await handle(post({ v: 1, reports: [appReport()] }), env({ REPORTS: "off" }))).status).toBe(503);
    expect((await handle(post({ v: 1, reports: [appReport()] }), env({ REPORT_LIMITER: undefined }))).status).toBe(503);
    expect(logged()).toHaveLength(0);
  });
  it("answers the preflight only for allowed origins", async () => {
    const pre = (o: string) => handle(new Request("https://reports.example/csp", { method: "OPTIONS", headers: { Origin: o } }), env());
    const ok = await pre(SITE);
    expect(ok.status).toBe(204);
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    expect((await pre("https://evil.example")).status).toBe(403);
  });
});

describe("security headers", () => {
  it("are on every response", async () => {
    const reqs = [
      new Request("https://reports.example/health"), new Request("https://reports.example/nope"),
      new Request("https://reports.example/csp", { method: "OPTIONS", headers: { Origin: SITE } }), post({ v: 1, reports: [appReport()] }), post(null, { raw: "{" })
    ];
    for (const r of reqs) {
      const res = await worker.fetch(r, env());
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) expect(res.headers.get(k), r.method + " " + r.url + " " + k).toBe(v);
    }
  });
});
