import { beforeEach, describe, expect, it } from "vitest";
import { consentWording, cron, district, emailHash, FIELDS, handle, parseLead, sha256, CONSENT_VERSION, type Deps, type Env } from "../src/index";
import { apiAdapter, emailAdapter } from "../src/adapters";
import pkg from "../package.json";

/* Supabase and the insurer are fakes: no network, no keys, no real insurer. */

const ORIGIN = "https://rossfarrow83.github.io";
const ALICE = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2027-04-20T10:00:00Z");
const ENV: Env = {
  SUPABASE_URL: "https://demo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-role-secret", ALLOWED_ORIGINS: ORIGIN,
  INSURER_LEADS: "on", REQUIRE_SIGN_IN: "on", ADMIN_TOKEN: "admin-token", INSURER_KEYS: JSON.stringify({ "example-pet": "ins-key" }),
  RESEND_API_KEY: "re_key", LEADS_FROM: "Pawprentice <leads@example.org>"
};
const INSURER = { id: "example-pet", name: "Example Pet Insurance", delivery: "api", endpoint: "https://api.insurer.example/leads", leads_email: null, active: true };

interface Row { [k: string]: any }
class Fake {
  insurers: Row[] = [{ ...INSURER }];
  consents: Row[] = [];
  leads: Row[] = [];
  referrals: Row[] = [];
  insurerCalls: { url: string; headers: Record<string, string>; body: any }[] = [];
  insurerStatus = 200;
  purged = 0;
  n = 0;
  fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input), method = (init.method || "GET").toUpperCase();
    const headers = (init.headers || {}) as Record<string, string>;
    const ok = (b: unknown, s = 200) => new Response(b === null || s === 204 ? null : JSON.stringify(b), { status: s });
    const body = init.body ? JSON.parse(String(init.body)) : null;
    if (url.hostname === "api.insurer.example" || url.hostname === "api.resend.com") {
      this.insurerCalls.push({ url: input, headers, body });
      return this.insurerStatus === 200 ? ok(url.hostname === "api.resend.com" ? { id: "re_1" } : { reference: "INS-1" }) : ok({}, this.insurerStatus);
    }
    expect(url.hostname).toBe("demo.supabase.co");
    if (url.pathname === "/auth/v1/user") return (headers.Authorization || "") === "Bearer good-token" ? ok({ id: ALICE }) : ok({}, 401);
    const path = url.pathname.replace("/rest/v1/", "");
    const eq = (k: string) => { const v = url.searchParams.getAll(k).find((x) => x.startsWith("eq.")); return v ? v.slice(3) : null; };
    const table = (name: string): Row[] => (this as any)[{ partners_insurers: "insurers", insurer_consents: "consents", insurer_leads: "leads", insurer_referrals: "referrals" }[name] as string];
    if (path === "rpc/purge_old_insurer_leads") { this.purged++; return ok(0); }
    const rows = table(path);
    if (!rows) return ok({ message: "unexpected " + path }, 500);
    const filt = (r: Row) => {
      for (const [k, v] of url.searchParams) {
        if (["select", "order", "limit", "on_conflict", "and"].includes(k)) continue;
        if (v.startsWith("eq.") && String(r[k]) !== v.slice(3)) return false;
        if (v === "is.true" && r[k] !== true) return false;
        if (v === "is.null" && r[k] != null) return false;
        if (v.startsWith("lt.") && k === "attempts" && !(r[k] < +v.slice(3))) return false;
        if (v.startsWith("gt.") && k !== "attempts" && !(r[k] > v.slice(3))) return false;
        if (v.startsWith("lt.") && k !== "attempts" && !(r[k] < v.slice(3))) return false;
      }
      return true;
    };
    if (method === "GET") return ok(rows.filter(filt));
    if (method === "POST") {
      if (path === "insurer_leads" && this.leads.some((l) => l.request_id === body.request_id)) return ok({ code: "23505" }, 409);
      if (path === "insurer_referrals" && this.referrals.some((r) => r.lead_id === body.lead_id)) return ok(null, 201);
      const r = { id: body.id || `c${++this.n}`, created_at: NOW.toISOString(), ...body };
      rows.push(r);
      return ok((headers.Prefer || "").includes("representation") ? [r] : null, 201);
    }
    if (method === "PATCH") { for (const r of rows.filter(filt)) Object.assign(r, body); return ok(null, 204); }
    if (method === "DELETE") { const keep = rows.filter((r) => !filt(r)); rows.length = 0; rows.push(...keep); return ok(null, 204); }
    return ok({}, 500);
  };
}

let fake: Fake, deps: Deps;
beforeEach(() => {
  fake = new Fake();
  let u = 0;
  deps = { fetch: fake.fetch, now: () => NOW, uuid: () => `aaaaaaaa-aaaa-4aaa-8aaa-${String(++u).padStart(12, "0")}`, token: () => "withdraw-token-" + u };
});

const lead = (over: Record<string, unknown> = {}) => ({
  insurer: "example-pet", requestId: "req-12345678", first_name: "Alice", email: "Alice@Example.org", puppy_age_weeks: 9, breed: "Border Terrier",
  postcode_district: "eh6 4ab", locale: "en", consent: { granted: true, wording: consentWording(INSURER.name), version: CONSENT_VERSION, fields: [...FIELDS] }, ...over
});
const post = (path: string, body: unknown, headers: Record<string, string> = { Authorization: "Bearer good-token" }) =>
  handle(new Request("https://insurer.example.workers.dev" + path, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }), ENV, deps);

describe("GET /health", () => {
  it("answers {ok, version, leads} to any origin, with no secrets and no calls out", async () => {
    const res = await handle(new Request("https://insurer.example.workers.dev/health"), ENV, deps);
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const body = await res.json() as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(body.version).toBe(pkg.version);
    expect(Object.keys(body).sort()).toEqual(["leads", "ok", "version"]);
  });
});

describe("validation", () => {
  it("postcode: the district only, never a full postcode", () => {
    expect(district("EH6 4AB")).toBe("EH6");
    expect(district("sw1a1aa")).toBe("SW1A");
    expect(district("m1")).toBe("M1");
    expect(district("")).toBeNull();
    expect(district("Leeds")).toBe(false);
    expect(district("12345")).toBe(false);
  });
  it("needs explicit consent naming every field", () => {
    expect(parseLead(lead({ consent: undefined }))).toEqual({ error: "consent_required" });
    expect(parseLead(lead({ consent: { granted: false, wording: "x", version: "1", fields: [...FIELDS] } }))).toEqual({ error: "consent_required" });
    expect(parseLead(lead({ consent: { granted: true, wording: "x", version: "1", fields: ["email"] } }))).toEqual({ error: "consent_fields" });
    expect(parseLead(lead({ consent: { granted: true, wording: "x", version: "1", fields: [...FIELDS, "phone"] } }))).toEqual({ error: "consent_fields" });
  });
  it("cleans the fields", () => {
    expect(parseLead(lead())).toMatchObject({ email: "alice@example.org", postcode_district: "EH6", puppy_age_weeks: 9 });
    expect(parseLead(lead({ puppy_age_weeks: null, breed: "", postcode_district: "" }))).toMatchObject({ puppy_age_weeks: null, breed: null, postcode_district: null });
    for (const bad of [{ email: "nope" }, { first_name: "" }, { first_name: "http://x" }, { puppy_age_weeks: 9.5 }, { puppy_age_weeks: -1 }, { postcode_district: "London" }]) expect(parseLead(lead(bad))).toEqual({ error: "bad_fields" });
  });
  it("the consent wording names the insurer, the fields and the fee", () => {
    const w = consentWording("Example Pet Insurance");
    expect(w).toContain("Example Pet Insurance");
    for (const f of ["first name", "email address", "puppy's age", "breed", "postcode district", "fee", "withdraw"]) expect(w).toContain(f);
  });
});

describe("POST /lead", () => {
  it("stores consent with the exact wording and time, then the lead, forwards it and records the referral", async () => {
    const res = await post("/lead", lead());
    expect(res.status).toBe(200);
    const b = (await res.json()) as any;
    expect(b).toMatchObject({ ok: true, forwarded: true, lead_id: "aaaaaaaa-aaaa-4aaa-8aaa-000000000001" });
    expect(typeof b.withdraw_token).toBe("string");
    expect(fake.consents).toHaveLength(1);
    expect(fake.consents[0]).toMatchObject({ insurer_id: "example-pet", user_id: ALICE, granted: true, wording: consentWording(INSURER.name), version: "1", lead_id: b.lead_id, email_hash: await emailHash("alice@example.org") });
    expect(fake.consents[0].fields.sort()).toEqual([...FIELDS].sort());
    expect(JSON.stringify(fake.consents)).not.toContain("example.org");
    expect(fake.leads[0]).toMatchObject({ status: "forwarded", postcode_district: "EH6", withdraw_token_hash: await sha256(b.withdraw_token) });
    expect(fake.referrals).toEqual([expect.objectContaining({ lead_id: b.lead_id, insurer_id: "example-pet", insurer_ref: "INS-1" })]);
    const call = fake.insurerCalls[0];
    expect(call.headers).toMatchObject({ Authorization: "Bearer ins-key", "Idempotency-Key": b.lead_id });
    expect(call.body).toMatchObject({ type: "lead", first_name: "Alice", email: "alice@example.org", puppy_age_weeks: 9, breed: "Border Terrier", postcode_district: "EH6", consent: { version: "1", at: NOW.toISOString() } });
    expect(Object.keys(call.body).sort()).toEqual(["breed", "consent", "email", "first_name", "lead_id", "postcode_district", "puppy_age_weeks", "source", "type"]);
  });

  it("never shares without consent, or with different wording, or with an old version", async () => {
    for (const body of [lead({ consent: { granted: false } }), lead({ consent: { granted: true, wording: consentWording("Someone Else"), version: "1", fields: [...FIELDS] } }), lead({ consent: { granted: true, wording: consentWording(INSURER.name), version: "0", fields: [...FIELDS] } })]) {
      expect((await post("/lead", body)).status).toBe(400);
    }
    expect(fake.consents).toEqual([]);
    expect(fake.leads).toEqual([]);
    expect(fake.insurerCalls).toEqual([]);
  });

  it("refuses an insurer that is not in partners_insurers or not active", async () => {
    fake.insurers[0].active = false;
    const res = await post("/lead", lead());
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "no_partner" });
    fake.insurers = [];
    expect((await post("/lead", lead())).status).toBe(404);
    expect(fake.insurerCalls).toEqual([]);
  });

  it("is off unless INSURER_LEADS is on, and needs sign-in by default", async () => {
    const off = await handle(new Request("https://x/lead", { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify(lead()) }), { ...ENV, INSURER_LEADS: "off" }, deps);
    expect(off.status).toBe(503);
    expect((await post("/lead", lead(), {})).status).toBe(401);
    expect(fake.consents).toEqual([]);
  });

  it("a double tap makes one lead", async () => {
    await post("/lead", lead());
    const again = (await (await post("/lead", lead())).json()) as any;
    expect(again).toMatchObject({ ok: true, duplicate: true, forwarded: true });
    expect(again.withdraw_token).toBeUndefined();
    expect(fake.leads).toHaveLength(1);
    expect(fake.insurerCalls).toHaveLength(1);
  });

  it("keeps a lead the insurer could not take, and the cron retries it while consent stands", async () => {
    fake.insurerStatus = 503;
    const b = (await (await post("/lead", lead())).json()) as any;
    expect(b.forwarded).toBe(false);
    expect(fake.leads[0]).toMatchObject({ status: "pending", attempts: 1 });
    expect(fake.referrals).toEqual([]);
    fake.insurerStatus = 200;
    fake.leads[0].created_at = new Date(NOW.getTime() - 10 * 60000).toISOString();
    expect(await cron(ENV, deps)).toMatchObject({ retried: 1 });
    expect(fake.leads[0].status).toBe("forwarded");
    expect(fake.referrals).toHaveLength(1);
    expect(fake.purged).toBe(1);
  });

  it("the cron never forwards a lead whose consent was withdrawn", async () => {
    fake.insurerStatus = 503;
    await post("/lead", lead());
    fake.leads[0].created_at = new Date(NOW.getTime() - 10 * 60000).toISOString();
    fake.consents.push({ lead_id: fake.leads[0].id, granted: false });
    fake.insurerStatus = 200;
    expect(await cron(ENV, deps)).toMatchObject({ retried: 0 });
    expect(fake.insurerCalls).toHaveLength(1);
  });

  it("at most 3 leads a day per account, so one account cannot pass on other people's addresses in bulk", async () => {
    for (let i = 1; i <= 3; i++) {
      const res = await post("/lead", lead({ requestId: `req-bulk-000${i}`, email: `person${i}@example.org` }));
      expect(res.status).toBe(200);
    }
    const res = await post("/lead", lead({ requestId: "req-bulk-0004", email: "person4@example.org" }));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "too_many_requests" });
    expect(fake.leads.length).toBe(3);
    expect(fake.insurerCalls.length).toBe(3);
    expect((await post("/lead", lead({ requestId: "req-bulk-0002", email: "person2@example.org" }))).status).toBe(200);   // a double tap still answers
  });
  it("and at most 3 a day per address, signed in or not", async () => {
    const env = { ...ENV, REQUIRE_SIGN_IN: "off" };
    const anon = (id: string) => handle(new Request("https://insurer.example.workers.dev/lead", { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify(lead({ requestId: id })) }), env, deps);
    for (const id of ["req-addr-0001", "req-addr-0002", "req-addr-0003"]) expect((await anon(id)).status).toBe(200);
    expect((await anon("req-addr-0004")).status).toBe(429);
    expect(fake.leads.length).toBe(3);
  });
  it("checks origins", async () => {
    const res = await post("/lead", lead(), { Origin: "https://evil.example", Authorization: "Bearer good-token" });
    expect(res.status).toBe(403);
  });
});

describe("POST /withdraw", () => {
  it("with the device's token: records the withdrawal, deletes the details, marks the referral and tells the insurer", async () => {
    const b = (await (await post("/lead", lead())).json()) as any;
    const res = await post("/withdraw", { lead_id: b.lead_id, token: b.withdraw_token }, {});
    expect(await res.json()).toEqual({ ok: true, insurer_told: true });
    expect(fake.leads).toEqual([]);
    expect(fake.consents.map((c) => c.granted)).toEqual([true, false]);
    expect(fake.consents[1]).toMatchObject({ wording: "I withdraw my consent for Pawprentice to share my details with Example Pet Insurance.", fields: [] });
    expect(fake.referrals[0]).toMatchObject({ withdrawn_at: NOW.toISOString(), withdrawal_sent_at: NOW.toISOString() });
    expect(fake.insurerCalls[1].body).toEqual({ type: "withdraw", source: "trial-run", lead_id: b.lead_id });
    expect((await (await post("/withdraw", { lead_id: b.lead_id }, {})).json())).toEqual({ ok: true, already: true });
  });

  it("refuses a wrong token while the details are held, but the signed-in owner can withdraw", async () => {
    const b = (await (await post("/lead", lead())).json()) as any;
    expect((await post("/withdraw", { lead_id: b.lead_id, token: "wrong" }, {})).status).toBe(403);
    expect(fake.leads).toHaveLength(1);
    expect((await post("/withdraw", { lead_id: b.lead_id })).status).toBe(200);
    expect(fake.leads).toEqual([]);
  });

  it("works with the feature off, and retries the insurer notice from the cron", async () => {
    const b = (await (await post("/lead", lead())).json()) as any;
    fake.insurerStatus = 500;
    const off = { ...ENV, INSURER_LEADS: "off" };
    const res = await handle(new Request("https://x/withdraw", { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ lead_id: b.lead_id, token: b.withdraw_token }) }), off, deps);
    expect(await res.json()).toEqual({ ok: true, insurer_told: false });
    expect(fake.referrals[0].withdrawal_sent_at).toBeUndefined();
    fake.insurerStatus = 200;
    fake.referrals[0].withdrawal_sent_at = null;
    expect(await cron(off, deps)).toMatchObject({ notices: 1 });
    expect(fake.referrals[0].withdrawal_sent_at).toBe(NOW.toISOString());
  });

  it("unknown lead ids are not found", async () => {
    expect((await post("/withdraw", { lead_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", token: "x" }, {})).status).toBe(404);
    expect((await post("/withdraw", { lead_id: "nope" }, {})).status).toBe(400);
  });
});

describe("referrals CSV", () => {
  it("needs the admin token and has no personal data", async () => {
    await post("/lead", lead());
    const get = (auth: string) => handle(new Request("https://x/admin/referrals?month=2027-04", { headers: { Authorization: auth } }), ENV, deps);
    expect((await get("Bearer nope")).status).toBe(401);
    const res = await get("Bearer admin-token");
    expect(res.headers.get("Content-Type")).toContain("text/csv");
    const csv = await res.text();
    expect(csv.split("\n")[0]).toBe("lead_id,insurer_id,forwarded_at,insurer_ref,withdrawn_at,fee_status,fee_pence");
    expect(csv).toContain("example-pet");
    expect(csv).not.toMatch(/alice|example\.org|EH6/i);
  });
});

describe("adapters", () => {
  const L = { id: "l1", first_name: "A", email: "a@example.org", puppy_age_weeks: null, breed: null, postcode_district: null, consent: { wording: "w", version: "1", at: "t" } };
  it("api: refuses without a key; 4xx is permanent, 5xx retries", async () => {
    const ins = { ...INSURER, delivery: "api" as const };
    expect(await apiAdapter(async () => new Response("{}"), {}).forward(ins, L)).toMatchObject({ ok: false, error: "not_configured" });
    expect(await apiAdapter(async () => new Response("{}", { status: 422 }), ENV).forward(ins, L)).toMatchObject({ ok: false, retry: false });
    expect(await apiAdapter(async () => new Response("{}", { status: 502 }), ENV).forward(ins, L)).toMatchObject({ ok: false, retry: true });
  });
  it("email: plain text to the insurer's leads address, with the consent wording", async () => {
    let sent: any;
    const ins = { ...INSURER, delivery: "email" as const, endpoint: null, leads_email: "leads@insurer.example" };
    const r = await emailAdapter(async (_u, init) => { sent = JSON.parse(String(init!.body)); return new Response(JSON.stringify({ id: "re_1" })); }, ENV).forward(ins, L);
    expect(r).toEqual({ ok: true, reference: null });
    expect(sent.to).toEqual(["leads@insurer.example"]);
    expect(sent.text).toContain('Consent (version 1, t): "w"');
    expect(sent.html).toBeUndefined();
  });
});
