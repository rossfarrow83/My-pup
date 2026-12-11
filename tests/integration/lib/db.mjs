/* Straight to the local database (as postgres) to check what the app and the Workers wrote, and to Supabase Auth's
   admin API (service role) to make the admin account. Only for checks and set-up the app cannot do itself. */
import pg from "pg";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function connect(dbUrl) {
  const client = new pg.Client({ connectionString: dbUrl });
  await client.connect();
  const q = async (sql, params = []) => (await client.query(sql, params)).rows;
  return {
    q,
    one: async (sql, params) => (await q(sql, params))[0] || null,
    /* Polls until fn() returns something truthy (or the time is up: then the last value, falsy). */
    async until(fn, { timeout = 20000, every = 300 } = {}) {
      const end = Date.now() + timeout;
      let v;
      while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(every); }
      return v;
    },
    userId: async (email) => ((await q("select id from auth.users where lower(email) = lower($1)", [email]))[0] || {}).id || null,
    close: () => client.end()
  };
}

/* A confirmed account made through Auth's admin API, as the Supabase dashboard would. Returns its id. */
export async function createUser(apiUrl, serviceKey, email) {
  const res = await fetch(`${apiUrl.replace(/\/+$/, "")}/auth/v1/admin/users`, {
    method: "POST",
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email, email_confirm: true })
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.id) throw new Error(`creating ${email}: ${res.status} ${JSON.stringify(body).slice(0, 200)}`);
  return body.id;
}
