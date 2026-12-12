/* Content-Security-Policy violation reports (cspReports flag, off; config.js cspReportUrl; docs/security-review.md,
   "Policy-violation reports"). Loaded only when the flag is on (core/lazy.js), and does nothing without an https
   cspReportUrl.

   GitHub Pages cannot send HTTP headers, and a <meta> policy cannot name a report-uri or report-to endpoint, so the
   browser never sends reports itself. This listens for securitypolicyviolation events instead and sends each new
   kind of violation to the reports Worker (worker/reports), cut down here first:
     - what was blocked: a keyword ("inline", "eval"...), a scheme ("data", "blob") or an origin, never a path or query;
     - the page and the script: the path on this site (no query, no #fragment, where hand-over, invite and sign-in
       codes live), or only the origin of another site;
     - the directive, enforce or report, line, column, status and the app version.
   Never the code sample, the referrer, the policy text, anything typed on the page or any identifier. Violations
   caused by browser extensions are ignored. At most 20 reports a page load, each kind once, sent in batches of up to
   10 a few seconds apart, without cookies or a referrer. The Worker cleans everything again. */
import { APP_VERSION } from "../../core/version.js";

export const CSP_MAX_PER_PAGE = 20, CSP_MAX_BATCH = 10, CSP_WAIT_MS = 3000;
const KEYWORDS = ["inline", "eval", "wasm-eval", "trusted-types-policy", "trusted-types-sink", "self"];
const EXTENSION = /^(chrome|moz|safari|safari-web|ms-browser)-extension:/i;
const safePath = (p) => ((/^\/[A-Za-z0-9._~\/-]*/.exec(p) || ["/"])[0]).slice(0, 200);
const int = (n) => (Number.isInteger(n) && n >= 0 && n <= 1e7 ? n : 0);

/* The address reports go to: https only (or a local Worker while developing). */
export function cspEndpoint(cfg) {
  const u = cfg && typeof cfg.cspReportUrl === "string" ? cfg.cspReportUrl.trim() : "";
  return /^https:\/\/[^\s"'<>]+$/.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/[^\s"'<>]*$/.test(u) ? u : "";
}

export function cspBlockedOf(v, here) {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return "";
  if (KEYWORDS.includes(s)) return s;
  if (EXTENSION.test(s)) return "extension";
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(s);
  if (scheme && !/^(https?|wss?)$/i.test(scheme[1])) return scheme[1].toLowerCase().slice(0, 20);
  try { return new URL(s, here).origin.slice(0, 200); } catch (e) { return "other"; }
}

/* A page or script address: the path when it is on this site, else the origin only. */
export function cspPlaceOf(v, here) {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return "";
  if (EXTENSION.test(s)) return "extension";
  try {
    const u = new URL(s, here);
    if (u.origin === new URL(here).origin) return safePath(u.pathname);
    return /^(https?|wss?):$/.test(u.protocol) ? u.origin.slice(0, 200) : u.protocol.replace(":", "");
  } catch (e) { return ""; }
}

/* One securitypolicyviolation event, cut down; null for one an extension caused. */
export function cspSanitise(e, here) {
  const blocked = cspBlockedOf(e.blockedURI, here), source = cspPlaceOf(e.sourceFile, here);
  if (blocked === "extension" || source === "extension") return null;
  const d = String(e.effectiveDirective || e.violatedDirective || "").trim().split(/\s+/)[0].toLowerCase();
  return {
    page: cspPlaceOf(e.documentURI || here, here) || "/",
    blocked, source,
    directive: /^[a-z-]{1,40}$/.test(d) ? d : "unknown",
    disposition: e.disposition === "report" ? "report" : "enforce",
    line: int(e.lineNumber), column: int(e.columnNumber), status: int(e.statusCode)
  };
}

/* Listens and sends. Returns a stop function (for tests). */
export function cspInstall(win, cfg, send) {
  const url = cspEndpoint(cfg);
  if (!url || !win || !win.document) return () => {};
  const seen = new Set();
  let queue = [], timer = 0, count = 0;
  const post = send || ((body) => win.fetch(url, {
    method: "POST", body, keepalive: true, credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", mode: "cors",
    headers: { "Content-Type": "text/plain;charset=UTF-8" }   // a simple request: no preflight
  }).catch(() => { /* reports are best effort */ }));
  const flush = () => {
    timer = 0;
    while (queue.length) post(JSON.stringify({ v: 1, app: APP_VERSION, reports: queue.splice(0, CSP_MAX_BATCH) }));
  };
  const onViolation = (e) => {
    if (count >= CSP_MAX_PER_PAGE) return;
    const r = cspSanitise(e, win.location.href);
    if (!r) return;
    const key = [r.directive, r.blocked, r.source, r.line, r.column].join("|");
    if (seen.has(key)) return;
    seen.add(key); count++;
    queue.push(r);
    if (queue.length >= CSP_MAX_BATCH) flush();
    else if (!timer) timer = win.setTimeout(flush, CSP_WAIT_MS);
  };
  /* Leaving the page: send what is waiting (keepalive lets the request finish). */
  const onHide = () => { if (win.document.visibilityState === "hidden" && queue.length) { win.clearTimeout(timer); flush(); } };
  win.document.addEventListener("securitypolicyviolation", onViolation);
  win.document.addEventListener("visibilitychange", onHide);
  return () => { win.document.removeEventListener("securitypolicyviolation", onViolation); win.document.removeEventListener("visibilitychange", onHide); win.clearTimeout(timer); };
}

export const cspStop = cspInstall(typeof window !== "undefined" ? window : null, typeof window !== "undefined" ? window.TR_CONFIG || {} : {});
