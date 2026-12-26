/* Reads the sign-in codes Supabase Auth emails, from the local mail catcher the Supabase CLI runs: Mailpit (current
   CLI) or Inbucket (older CLI), whichever answers. Nothing leaves the machine. */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, init) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${init && init.method || "GET"} ${url}: ${res.status}`);
  return res.json();
}

/* One mailbox API, whichever server is there. Each message: { id, to: [addresses], subject, at (ms) }. */
export function mailbox(baseUrl) {
  const base = baseUrl.replace(/\/+$/, "");
  let kind = null;
  async function detect() {
    if (kind) return kind;
    try { await getJson(`${base}/api/v1/messages?limit=1`); kind = "mailpit"; } catch (e) { kind = "inbucket"; }
    return kind;
  }
  async function list(address) {
    if ((await detect()) === "mailpit") {
      const d = await getJson(`${base}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}&limit=50`);
      return (d.messages || []).map((m) => ({ id: m.ID, to: (m.To || []).map((t) => t.Address.toLowerCase()), subject: m.Subject, at: Date.parse(m.Created) }));
    }
    const name = address.split("@")[0];
    const d = await getJson(`${base}/api/v1/mailbox/${encodeURIComponent(name)}`);
    return (d || []).map((m) => ({ id: m.id, to: (m.to || []).map((t) => String(t).replace(/.*</, "").replace(/>.*/, "").toLowerCase()), subject: m.subject, at: Date.parse(m.date), mailbox: name }));
  }
  async function text(m) {
    if ((await detect()) === "mailpit") {
      const d = await getJson(`${base}/api/v1/message/${m.id}`);
      return `${d.Subject || ""}\n${d.Text || ""}\n${d.HTML || ""}`;
    }
    const d = await getJson(`${base}/api/v1/mailbox/${encodeURIComponent(m.mailbox)}/${m.id}`);
    return `${d.subject || ""}\n${(d.body && d.body.text) || ""}\n${(d.body && d.body.html) || ""}`;
  }
  /* The ids already there for an address, so waitForCode() only accepts a newer email. */
  async function seen(address) { return new Set((await list(address.toLowerCase())).map((m) => m.id)); }
  /* The six-digit code in an email. The app's template puts the code on its own; a link's token is longer, so six
     digits alone are the code. */
  const codeIn = (body) => (/(?:^|[^0-9A-Za-z])(\d{6})(?![0-9A-Za-z])/.exec(body.replace(/<[^>]+>/g, " ")) || [])[1] || null;
  /* Waits for a new email to address and returns the six-digit code in it. An email that arrives without a code is
     named in the error: that is Supabase Auth's own default template, not the app's (see waitForTemplates). */
  async function waitForCode(address, before, { timeout = 30000 } = {}) {
    const end = Date.now() + timeout, to = address.toLowerCase(), noCode = new Map();
    while (Date.now() < end) {
      const fresh = (await list(to)).filter((m) => !before.has(m.id) && !noCode.has(m.id) && (!m.to.length || m.to.includes(to))).sort((a, b) => b.at - a.at);
      for (const m of fresh) {
        const code = codeIn(await text(m));
        if (code) return { code, subject: m.subject };
        noCode.set(m.id, m.subject);
      }
      await sleep(500);
    }
    const got = noCode.size ? `; ${noCode.size} email(s) came without a code, subject ${[...noCode.values()].map((s) => JSON.stringify(s)).join(", ")} (probably Supabase Auth's default template, not the app's)` : "; no email came";
    throw new Error(`no sign-in code for ${address} within ${timeout} ms (mail catcher: ${base}, ${kind})${got}`);
  }
  /* Waits until Supabase Auth sends the app's own sign-in email (worker/email/auth-templates), by asking for a code
     for a probe address, as the app does, until the email that comes has the app's subject and a six-digit code.
     Why: the Supabase CLI has Auth fetch the templates over HTTP from the API gateway (Kong, port 8088), and Auth
     loads them once when it starts. Auth usually starts before Kong answers, so that load fails and Auth sends its
     built-in default templates (subject "Your sign-in link", a link but no code) until it tries again, 10 seconds
     later. "supabase start" returns before that, so the first sign-in of a run could get an email with no code. */
  async function waitForTemplates({ api, anonKey, address, subject = /Pawprentice/, timeout = 90000 }) {
    const end = Date.now() + timeout, to = address.toLowerCase(), tries = [];
    while (Date.now() < end) {
      const before = await seen(to);
      const res = await fetch(`${api.replace(/\/+$/, "")}/auth/v1/otp`, {
        method: "POST",
        headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ email: address, create_user: true })
      }).catch((e) => ({ ok: false, status: String(e && e.message || e) }));
      if (res.ok) {
        const wait = Math.min(end, Date.now() + 10000);
        let m = null;
        while (!m && Date.now() < wait) {
          m = (await list(to)).filter((x) => !before.has(x.id)).sort((a, b) => b.at - a.at)[0] || null;
          if (!m) await sleep(300);
        }
        if (m) {
          const code = codeIn(await text(m));
          if (code && subject.test(m.subject || "")) return { tries: tries.length + 1, subject: m.subject };
          tries.push(`${JSON.stringify(m.subject)}${code ? "" : " (no code)"}`);
        } else tries.push("no email");
      } else tries.push(`Auth answered ${res.status}`);
      await sleep(2000);
    }
    throw new Error(`Supabase Auth did not send the app's sign-in email template within ${timeout} ms (${tries.length} tries: ${tries.slice(-3).join("; ")})`);
  }
  return { detect, list, seen, waitForCode, waitForTemplates };
}
