/* Every outside address the provisioning scripts use, in one place (docs/provision.md, "Endpoints").
   Each one says how sure we are of it and where that comes from, so if a service changes its API there is one file to
   fix. "checked": read in the service's own published OpenAPI description or official SDK source on 30 Dec 2026.
   "known": from long-stable public documentation, not re-read this time (the docs sites were not reachable from the
   machine these were written on). Paths are relative to the base address. */

export const BASE = {
  supabase: "https://api.supabase.com",
  cloudflare: "https://api.cloudflare.com/client/v4",
  resend: "https://api.resend.com",
  stripe: "https://api.stripe.com"
};

/* Which environment variable holds each service's token. Through the session's network proxy the real key is added
   to the request by the proxy, so these may be left unset (a stand-in "proxy" is sent and replaced). */
export const TOKEN_ENV = {
  supabase: "SUPABASE_ACCESS_TOKEN",
  cloudflare: "CLOUDFLARE_API_TOKEN",
  resend: "RESEND_API_KEY",
  stripe: "STRIPE_API_KEY"
};

const enc = encodeURIComponent;

/* Supabase Management API v1. Source: supabase/supabase apps/docs/spec/api_v1_openapi.json (checked). */
export const SUPABASE = {
  organizations: () => "/v1/organizations",                                   // GET, checked: [{ slug, name, id (deprecated) }]
  projects: () => "/v1/projects",                                             // GET list / POST create, checked
  project: (ref) => "/v1/projects/" + enc(ref),                               // GET, checked: { ref, status, region }
  health: (ref) => "/v1/projects/" + enc(ref) + "/health",                    // GET ?services=auth,db,rest, checked
  query: (ref) => "/v1/projects/" + enc(ref) + "/database/query",             // POST { query }, checked; marked beta
  apiKeys: (ref) => "/v1/projects/" + enc(ref) + "/api-keys",                 // GET ?reveal=true|false, checked
  authConfig: (ref) => "/v1/projects/" + enc(ref) + "/config/auth"            // GET / PATCH, checked
};

/* Cloudflare API v4. Source: cloudflare/api-schemas openapi.json (checked), including the token permission each needs. */
export const CLOUDFLARE = {
  zones: () => "/zones",                                                      // GET ?name=, needs Zone Read
  dnsRecords: (zone) => "/zones/" + enc(zone) + "/dns_records",               // GET / POST, needs DNS Edit
  dnsRecord: (zone, id) => "/zones/" + enc(zone) + "/dns_records/" + enc(id), // PATCH / DELETE, needs DNS Edit
  redirectEntrypoint: (zone) => "/zones/" + enc(zone) + "/rulesets/phases/http_request_dynamic_redirect/entrypoint", // GET / PUT, needs Single Redirect (Dynamic URL Redirects) Edit
  rulesetRules: (zone, rs) => "/zones/" + enc(zone) + "/rulesets/" + enc(rs) + "/rules",                // POST
  rulesetRule: (zone, rs, id) => "/zones/" + enc(zone) + "/rulesets/" + enc(rs) + "/rules/" + enc(id),  // PATCH
  workersSubdomain: (acct) => "/accounts/" + enc(acct) + "/workers/subdomain",                         // GET / PUT
  script: (acct, name) => "/accounts/" + enc(acct) + "/workers/scripts/" + enc(name),                  // PUT (multipart upload)
  scriptSubdomain: (acct, name) => "/accounts/" + enc(acct) + "/workers/scripts/" + enc(name) + "/subdomain",   // POST { enabled }
  scriptSchedules: (acct, name) => "/accounts/" + enc(acct) + "/workers/scripts/" + enc(name) + "/schedules",   // PUT [{ cron }]
  scriptSecrets: (acct, name) => "/accounts/" + enc(acct) + "/workers/scripts/" + enc(name) + "/secrets"        // GET names / PUT { name, text, type }
};

/* Resend. Source: resend/resend-node src/domains, src/api-keys, src/webhooks (checked; webhooks are the newest part). */
export const RESEND = {
  domains: () => "/domains",                                                  // GET list / POST { name, region }
  domain: (id) => "/domains/" + enc(id),                                      // GET (with records)
  verify: (id) => "/domains/" + enc(id) + "/verify",                          // POST
  apiKeys: () => "/api-keys",                                                 // GET / POST { name, permission, domain_id } -> { id, token } once
  webhooks: () => "/webhooks",                                                // GET / POST { endpoint, events } -> { id, signing_secret } once
  webhook: (id) => "/webhooks/" + enc(id)                                     // DELETE (only with --replace-webhook)
};

/* Stripe (form-encoded bodies). Known: long-stable public API. */
export const STRIPE = {
  balance: () => "/v1/balance",                                               // GET: livemode says test or live
  products: () => "/v1/products",                                             // GET (paged) / POST
  prices: () => "/v1/prices",                                                 // GET ?lookup_keys[]= / POST
  webhookEndpoints: () => "/v1/webhook_endpoints",                            // GET / POST -> secret once
  webhookEndpoint: (id) => "/v1/webhook_endpoints/" + enc(id)                 // POST (events) / DELETE (only with --replace-webhook)
};

/* For docs/provision.md and --dry-run: every endpoint with its confidence. */
export const ENDPOINT_LIST = [
  ["supabase", "GET /v1/organizations", "checked"],
  ["supabase", "GET /v1/projects, POST /v1/projects { name, organization_slug, db_pass, region_selection }", "checked"],
  ["supabase", "GET /v1/projects/{ref}, GET /v1/projects/{ref}/health?services=auth,db,rest", "checked"],
  ["supabase", "POST /v1/projects/{ref}/database/query { query }", "checked (marked beta; one transaction per call is tested at run time)"],
  ["supabase", "GET /v1/projects/{ref}/api-keys?reveal=", "checked"],
  ["supabase", "GET, PATCH /v1/projects/{ref}/config/auth", "checked"],
  ["cloudflare", "GET /zones?name=", "checked"],
  ["cloudflare", "GET, POST /zones/{id}/dns_records; PATCH, DELETE /zones/{id}/dns_records/{record}", "checked"],
  ["cloudflare", "GET, PUT /zones/{id}/rulesets/phases/http_request_dynamic_redirect/entrypoint; POST, PATCH .../rulesets/{rs}/rules", "checked"],
  ["cloudflare", "GET, PUT /accounts/{a}/workers/subdomain", "checked"],
  ["cloudflare", "PUT /accounts/{a}/workers/scripts/{name} (multipart: metadata + index.js)", "checked"],
  ["cloudflare", "POST /accounts/{a}/workers/scripts/{name}/subdomain; PUT .../schedules; GET, PUT .../secrets", "checked"],
  ["resend", "GET, POST /domains; GET /domains/{id}; POST /domains/{id}/verify", "checked"],
  ["resend", "GET, POST /api-keys", "checked"],
  ["resend", "GET, POST /webhooks; DELETE /webhooks/{id}", "checked against the SDK; the newest part of Resend's API, so least sure"],
  ["stripe", "GET /v1/balance", "known"],
  ["stripe", "GET, POST /v1/products; GET /v1/prices?lookup_keys[]=; POST /v1/prices", "known"],
  ["stripe", "GET, POST /v1/webhook_endpoints; POST, DELETE /v1/webhook_endpoints/{id}", "known"]
];
