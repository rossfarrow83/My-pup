/* How a lead reaches an insurer. One small interface, so a real insurer's API can be added without touching the
   consent and record-keeping code. There is no real insurer here: partners_insurers ships empty.

   "api"    POST JSON to the insurer's endpoint, with the per-insurer key from the INSURER_KEYS secret and the
            lead id as the idempotency key. The insurer replies 2xx, optionally with {"reference": "..."}.
            Withdrawal: POST {"type": "withdraw", "lead_id"} to the same endpoint.
   "email"  a plain-text email to the insurer's leads address, through Resend (RESEND_API_KEY, LEADS_FROM).

   Each insurer's real format will differ: map it here, in a new adapter, once there is a signed agreement. */
export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface Insurer {
  id: string;
  name: string;
  delivery: "api" | "email";
  endpoint: string | null;
  leads_email: string | null;
}

export interface Lead {
  id: string;
  first_name: string;
  email: string;
  puppy_age_weeks: number | null;
  breed: string | null;
  postcode_district: string | null;
  consent: { wording: string; version: string; at: string };
}

export type Forwarded = { ok: true; reference: string | null } | { ok: false; retry: boolean; error: string };

export interface Adapter {
  forward(ins: Insurer, lead: Lead): Promise<Forwarded>;
  withdraw(ins: Insurer, leadId: string): Promise<Forwarded>;
}

export interface AdapterEnv { INSURER_KEYS?: string; RESEND_API_KEY?: string; LEADS_FROM?: string }

const retryable = (s: number) => s === 429 || s >= 500;
const cut = (s: unknown) => String(s ?? "").slice(0, 120);

function keyFor(env: AdapterEnv, id: string): string {
  try { const k = JSON.parse(env.INSURER_KEYS || "{}"); return typeof k[id] === "string" ? k[id] : ""; } catch { return ""; }
}

export function apiAdapter(fetchFn: Fetch, env: AdapterEnv): Pick<Adapter, "forward" | "withdraw"> {
  const post = async (ins: Insurer, idem: string, body: unknown): Promise<Forwarded> => {
    const key = keyFor(env, ins.id);
    if (!ins.endpoint || !key) return { ok: false, retry: false, error: "not_configured" };
    let res: Response;
    try {
      res = await fetchFn(ins.endpoint, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": idem }, body: JSON.stringify(body) });
    } catch { return { ok: false, retry: true, error: "network" }; }
    if (!res.ok) return { ok: false, retry: retryable(res.status), error: `insurer_${res.status}` };
    const b = (await res.json().catch(() => ({}))) as { reference?: unknown };
    return { ok: true, reference: typeof b.reference === "string" ? b.reference.slice(0, 120) : null };
  };
  return {
    forward: (ins, lead) => post(ins, lead.id, { type: "lead", source: "trial-run", lead_id: lead.id, first_name: lead.first_name, email: lead.email, puppy_age_weeks: lead.puppy_age_weeks, breed: lead.breed, postcode_district: lead.postcode_district, consent: lead.consent }),
    withdraw: (ins, leadId) => post(ins, "withdraw-" + leadId, { type: "withdraw", source: "trial-run", lead_id: leadId })
  };
}

export function emailAdapter(fetchFn: Fetch, env: AdapterEnv): Pick<Adapter, "forward" | "withdraw"> {
  const send = async (ins: Insurer, idem: string, subject: string, text: string): Promise<Forwarded> => {
    if (!ins.leads_email || !env.RESEND_API_KEY || !env.LEADS_FROM) return { ok: false, retry: false, error: "not_configured" };
    let res: Response;
    try {
      res = await fetchFn("https://api.resend.com/emails", {
        method: "POST", headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": idem },
        body: JSON.stringify({ from: env.LEADS_FROM, to: [ins.leads_email], subject, text })
      });
    } catch { return { ok: false, retry: true, error: "network" }; }
    const b = (await res.json().catch(() => ({}))) as { id?: string; name?: string };
    if (res.ok && b.id) return { ok: true, reference: null };
    return { ok: false, retry: retryable(res.status), error: `resend_${res.status}_${cut(b.name)}` };
  };
  return {
    forward: (ins, l) => send(ins, l.id, `Pawprentice referral ${l.id}`, [
      `A Pawprentice user asked us to pass these details to ${ins.name} so you can contact them about pet insurance.`,
      "",
      `Lead id: ${l.id}`,
      `First name: ${l.first_name}`,
      `Email: ${l.email}`,
      `Puppy's age (weeks): ${l.puppy_age_weeks ?? "not home yet"}`,
      `Breed: ${l.breed ?? "not given"}`,
      `Postcode district: ${l.postcode_district ?? "not given"}`,
      "",
      `Consent (version ${l.consent.version}, ${l.consent.at}): "${l.consent.wording}"`,
      "",
      "Use these details only to contact this person about pet insurance, as our agreement sets out. If they withdraw, we will email you to delete them."
    ].join("\n")),
    withdraw: (ins, id) => send(ins, "withdraw-" + id, `Pawprentice referral ${id}: consent withdrawn`, [
      `The person behind Pawprentice referral ${id} has withdrawn their consent to share their details with ${ins.name}.`,
      "Please stop contacting them on the basis of this referral and delete the details as our agreement sets out."
    ].join("\n"))
  };
}

export function adapterFor(ins: Insurer, fetchFn: Fetch, env: AdapterEnv): Pick<Adapter, "forward" | "withdraw"> {
  return ins.delivery === "email" ? emailAdapter(fetchFn, env) : apiAdapter(fetchFn, env);
}
