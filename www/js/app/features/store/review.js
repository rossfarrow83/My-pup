/* The App Review demo account (reviewerDemo flag, off by default; docs/store-review.md).

   App Review cannot open a magic link, so one demo address may sign in with a fixed code. The reviewer uses the
   normal account card: types the demo address, taps "Email me a sign-in link", then types the fixed code where the
   emailed code would go. If Supabase does not accept the code, it is sent once to the email Worker's
   /review/sign-in (config.js reviewUrl), which checks the address and the code on the server (both are Worker
   secrets), resets the demo account's progress and returns a one-time token for TRCloud.signInWithTokenHash.
   Everyone else's codes behave exactly as before: a real code is accepted by Supabase first, and the Worker refuses
   anything but the demo address with the demo code. With the flag off, or no reviewUrl, nothing here runs. */
import { flag } from "../../core/flags.js";
import { plainJson } from "../../core/i18n.js";
import { onBoot } from "../../core/registry.js";

export const ON = flag("reviewerDemo");
export function reviewUrl() {
  const c = window.TR_CONFIG || {}, u = typeof c.reviewUrl === "string" ? c.reviewUrl.trim() : "";
  return /^https:\/\/[^\s"<>]+$/.test(u) ? u : "";
}

/* Resolves to TRCloud's usual { ok, user } on success, or null when the Worker says no. */
export async function demoSignIn(email, code) {
  const res = await fetch(reviewUrl(), { method: "POST", credentials: "omit", cache: "no-store", headers: { "Content-Type": "application/json" },
    body: plainJson({ email: String(email || "").trim(), code: String(code || "").replace(/\s/g, "") }) });
  const out = await res.json().catch(() => null);
  if (!res.ok || !out || typeof out.token_hash !== "string") return null;
  return window.TRCloud.signInWithTokenHash(out.token_hash, out.type === "signup" ? "signup" : "magiclink");
}

if (ON) {
  onBoot(() => {
    const C = window.TRCloud;
    if (!C || !C.enabled || !reviewUrl() || typeof C.signInWithTokenHash !== "function" || C.reviewDemoWrapped) return;
    const verify = C.verifyCode;
    C.verifyCode = async (email, code) => {
      const r = await verify(email, code);
      if (r && (r.ok || !r.error || r.error.code !== "invalid_code")) return r;
      if (!/^\d{8,10}$/.test(String(code || "").replace(/\s/g, ""))) return r;
      try { const d = await demoSignIn(email, code); if (d && d.ok) return d; } catch (e) { /* the usual "invalid code" message */ }
      return r;
    };
    C.reviewDemoWrapped = true;
  });
}
