/* Supabase's REST API with the service role key (a Worker secret that never leaves the Worker). */
import type { Fetch } from "./crypto";

export interface Db { url: string; key: string; fetch: Fetch }

export class DbError extends Error {
  constructor(public status: number, public what: string) { super(`db_${what}_${status}`); }
}

export async function rest(db: Db, method: string, path: string, body?: unknown, prefer?: string): Promise<any> {
  const headers: Record<string, string> = { apikey: db.key, Authorization: `Bearer ${db.key}`, "Content-Type": "application/json" };
  if (prefer) headers.Prefer = prefer;
  const res = await db.fetch(`${db.url.replace(/\/+$/, "")}/rest/v1/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!res.ok) throw new DbError(res.status, path.split("?")[0]);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

export const rpc = (db: Db, fn: string, args: Record<string, unknown> = {}) => rest(db, "POST", `rpc/${fn}`, args);

/** The signed-in person behind a Supabase access token, checked by Supabase itself: { id, email } or null. */
export async function userFromToken(db: Db, token: string): Promise<{ id: string; email: string } | null> {
  if (!token) return null;
  const res = await db.fetch(`${db.url.replace(/\/+$/, "")}/auth/v1/user`, { headers: { apikey: db.key, Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const u = (await res.json().catch(() => null)) as { id?: string; email?: string } | null;
  return u && typeof u.id === "string" && typeof u.email === "string" && u.email ? { id: u.id, email: u.email } : null;
}
