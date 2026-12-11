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
  /* Waits for a new email to address and returns the six-digit code in it. */
  async function waitForCode(address, before, { timeout = 30000 } = {}) {
    const end = Date.now() + timeout, to = address.toLowerCase();
    while (Date.now() < end) {
      const fresh = (await list(to)).filter((m) => !before.has(m.id) && (!m.to.length || m.to.includes(to))).sort((a, b) => b.at - a.at);
      for (const m of fresh) {
        const body = await text(m);
        /* The app's template puts the code on its own; a link's token is longer, so six digits alone are the code. */
        const code = /(?:^|[^0-9A-Za-z])(\d{6})(?![0-9A-Za-z])/.exec(body.replace(/<[^>]+>/g, " "));
        if (code) return { code: code[1], subject: m.subject };
      }
      await sleep(500);
    }
    throw new Error(`no sign-in code for ${address} within ${timeout} ms (mail catcher: ${base}, ${kind})`);
  }
  return { detect, list, seen, waitForCode };
}
