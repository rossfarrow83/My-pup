/* Security headers for every response from every Pawprentice Worker (docs/security-review.md, "Worker headers").
   Each Worker's handle() passes its response through withSecurityHeaders(), so each route and error path gets them,
   and each Worker's tests check them (test/security-headers.test.ts).

   The Workers serve JSON, CSV and redirects, never HTML, so the Content-Security-Policy allows nothing at all: if a
   browser were ever made to render a response as a page (a wrong Content-Type, a future HTML route), no script,
   style, frame or form would load. A header the route already set (for example a stricter Cache-Control or the
   email Worker's Referrer-Policy on its redirect) is kept. */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "accelerometer=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()",
  "Cross-Origin-Opener-Policy": "same-origin",
});

export function withSecurityHeaders(res: Response): Response {
  /* A Response from fetch() has immutable headers; copy it into one that can be changed. */
  const out = new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers });
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!out.headers.has(k)) out.headers.set(k, v);
  return out;
}
