/* Supabase's REST API with the service role key (a Worker secret that never leaves the Worker). Same shape as
   worker/email/src/supabase.ts. */
export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;
export interface Db { url: string; key: string; fetch: Fetch }

export class DbError extends Error {
  constructor(public status: number, public what: string) { super(`db_${what}_${status}`); }
}

export async function rpc(db: Db, fn: string, args: Record<string, unknown> = {}): Promise<any> {
  const res = await db.fetch(`${db.url.replace(/\/+$/, "")}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: db.key, Authorization: `Bearer ${db.key}`, "Content-Type": "application/json" },
    body: JSON.stringify(args)
  });
  if (!res.ok) throw new DbError(res.status, fn);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
