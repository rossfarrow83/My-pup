#!/usr/bin/env node
/* npm run provision:resend: email sending for the site's domain through Resend, over HTTPS only (docs/provision.md).
   The domain is --domain, or www/brand.json's once npm run rebrand -- --domain has put it there.
   1. Adds the domain in Resend (region eu-west-1, Ireland), or finds it.
   2. Reads the DNS records Resend asks for (SPF: an MX and a TXT on send.<domain>; DKIM: a TXT on
      resend._domainkey) and makes them in Cloudflare (DNS only), plus a starter DMARC record (_dmarc, "v=DMARC1;
      p=none;") if there is none. A different record already in the way stops it unless --replace.
   3. Asks Resend to verify, and checks every 15 seconds for up to --wait-minutes (default 5).
   4. The email Worker's keys, only if not set yet: a new sending-only Resend key for the domain goes straight
      into the Worker's RESEND_API_KEY, and a Resend webhook to <email Worker>/webhooks/resend (delivered, delayed,
      bounced, complained) has its signing secret put straight into RESEND_WEBHOOK_SECRET. Neither is printed or saved.
   5. With --smtp-from ADDRESS (an address at the domain, or just the part before the @: "hello"): Supabase's sign-in emails through Resend's SMTP (smtp.resend.com, port 465, user
      "resend", a second sending-only key as the password, straight from Resend to Supabase).
   Nothing here switches sending on: the email Worker keeps SENDING and EMAIL_PROVIDER as they are (docs/emails.md).
     npm run provision:resend -- --domain trialrun.example --dry-run
     npm run provision:resend -- --domain trialrun.example --smtp-from hello
   Options: --domain DOMAIN, --replace, --replace-webhook (delete our Resend webhook and make it again, when the Worker lost its
   secret), --new-smtp-key, --smtp-name NAME (default: the brand's name), --wait-minutes N, --no-dmarc, --supabase-ref REF,
   --root DIR. Tokens: RESEND_API_KEY (a FULL ACCESS key: it makes the sending keys), CLOUDFLARE_API_TOKEN,
   SUPABASE_ACCESS_TOKEN (for --smtp-from), or none of them through the network proxy. */
import fs from "fs";
import path from "path";
import { parseArgs } from "util";
import { pathToFileURL } from "url";
import { RESEND, SUPABASE } from "./endpoints.mjs";
import { Stop, ApiError, client, defaultDeps, wait, launchBrand, senderAddress } from "./lib.mjs";
import { ensureRecords, putSecret, recordsAt, workerTarget } from "./cloudflare.mjs";
import { knownRef } from "./supabase.mjs";
import { main } from "../golive/lib.mjs";

export const REGION = "eu-west-1";
export const WEBHOOK_EVENTS = ["email.delivered", "email.delivery_delayed", "email.bounced", "email.complained"];
/* Names of the keys made in Resend (not the brand's: they stay the same after a rebrand). */
export const KEY_NAMES = { worker: "email worker (npm run provision)", smtp: "supabase smtp (npm run provision)" };
export const DMARC = "v=DMARC1; p=none;";

/* A record name from Resend ("send", "resend._domainkey", "@") as a full name in the zone. */
export function fullName(name, DOMAIN) {
  const n = String(name || "").trim().replace(/\.$/, "");
  if (!n || n === "@" || n === DOMAIN) return DOMAIN;
  return n.endsWith("." + DOMAIN) ? n : n + "." + DOMAIN;
}
/* The records to make: sending (SPF, DKIM) only; receiving and click tracking are not used. */
export function wantedRecords(records, domain) {
  return (records || []).filter((r) => r.record === "SPF" || r.record === "DKIM").map((r) => ({
    record: r.record, name: fullName(r.name, domain), type: r.type, content: r.value, priority: r.type === "MX" ? Number(r.priority || 10) : undefined,
    proxied: r.type === "CNAME" ? false : undefined
  }));
}
const inTheWayFor = (w) => (r) => {
  if (w.type === "MX") return r.type === "MX";
  if (w.type === "TXT" && /^"?v=spf1/i.test(String(w.content))) return r.type === "TXT" && /^"?v=spf1/i.test(String(r.content));
  if (w.type === "TXT") return r.type === "TXT" || r.type === "CNAME";
  return ["A", "AAAA", "CNAME", "TXT"].includes(r.type);
};

export const NEEDS = {
  token: "RESEND_API_KEY (Resend, API Keys, Full access) and the Cloudflare token; SUPABASE_ACCESS_TOKEN for --smtp-from - or nothing, through the network proxy",
  makes: ["the domain in Resend (" + REGION + ")", "its DNS records in Cloudflare", "the email Worker's Resend key and webhook secret", "Supabase SMTP (with --smtp-from)"]
};

export async function provisionResend(opts = {}, depsIn = {}) {
  const deps = defaultDeps(depsIn);
  const { out, root, secrets } = deps;
  const dry = !!opts.dry;
  const L = launchBrand(root, opts, deps);
  const DOMAIN = L.domain;
  opts = Object.assign({}, opts, { smtpFrom: senderAddress(opts.smtpFrom, L) });
  if (opts.smtpFrom && !new RegExp("^[A-Za-z0-9._%+-]+@" + DOMAIN.replace(/\./g, "\\.") + "$").test(opts.smtpFrom)) throw new Stop("--smtp-from must be an address at " + DOMAIN + " (the domain Resend sends for), for example hello@" + DOMAIN + ".");
  out(L.name + ": Resend (email sending for " + DOMAIN + ")" + (dry ? " - DRY RUN: nothing is contacted or changed" : ""));
  if (dry) {
    out.step("1. The domain");
    out.plan("find " + DOMAIN + " in Resend, or add it in " + REGION + " (Ireland)");
    out.step("2. DNS in Cloudflare (from what Resend asks for)");
    out.plan("SPF: MX send." + DOMAIN + " -> feedback-smtp." + REGION + ".amazonses.com (priority 10) and TXT send." + DOMAIN + " \"v=spf1 include:amazonses.com ~all\" (typical values; the real ones come from Resend)");
    out.plan("DKIM: TXT resend._domainkey." + DOMAIN + " (the public key Resend gives)");
    if (!opts.noDmarc) out.plan("DMARC: TXT _dmarc." + DOMAIN + " \"" + DMARC + "\" if there is no DMARC record yet (tighten later: docs/emails.md)");
    out.step("3. Verify");
    out.plan("ask Resend to verify, then check every 15 seconds for up to " + (opts.waitMinutes || 5) + " minutes");
    out.step("4. The email Worker's keys (only those not set yet)");
    out.plan("RESEND_API_KEY: a new sending-only key for " + DOMAIN + " (\"" + KEY_NAMES.worker + "\"), straight into the Worker");
    out.plan("RESEND_WEBHOOK_SECRET: a webhook to <email Worker>/webhooks/resend for " + WEBHOOK_EVENTS.join(", ") + "; its signing secret straight into the Worker");
    out.step("5. Supabase sign-in emails through Resend");
    if (opts.smtpFrom) out.plan("SMTP smtp.resend.com:465, user resend, password a second sending-only key (\"" + KEY_NAMES.smtp + "\"), sender " + (opts.smtpName || L.name) + " <" + opts.smtpFrom + ">");
    else out.skip("no --smtp-from: Supabase keeps its built-in sender (a few emails an hour)");
    out("\nNeeds: " + NEEDS.token);
    return { dry: true };
  }

  const rs = client("resend", deps);
  const cf = client("cloudflare", deps);
  const target = await workerTarget(cf, root, "email", out, { domain: DOMAIN });
  const { zone, acct, script, url } = target;

  /* 1. The domain. */
  out.step("1. The domain");
  const list = await rs.get(RESEND.domains());
  let domain = ((list && list.data) || []).find((d) => d.name === DOMAIN);
  if (domain) out.ok(DOMAIN + " is in Resend (" + domain.status + ", " + domain.region + ")");
  else {
    domain = await rs.post(RESEND.domains(), { json: { name: DOMAIN, region: REGION } });
    out.made(DOMAIN + " in Resend, region " + (domain.region || REGION));
  }
  if (domain.region && domain.region !== REGION) out.warn("the domain is in " + domain.region + ", not " + REGION + ". A domain's region cannot change: to move it, delete it in Resend (Domains) and run this again.");
  const full = await rs.get(RESEND.domain(domain.id));

  /* 2. DNS. */
  out.step("2. DNS in Cloudflare");
  const want = wantedRecords(full.records, DOMAIN);
  if (!want.length) throw new Stop("Resend did not list any SPF or DKIM records for " + DOMAIN + ". Look at the domain in Resend's dashboard.");
  const byName = {};
  for (const w of want) (byName[w.name] = byName[w.name] || []).push(w);
  for (const [name, ws] of Object.entries(byName)) {
    await ensureRecords(cf, zone, name, ws, { inTheWay: (r) => ws.some((w) => inTheWayFor(w)(r)), replace: opts.replace, out });
  }
  if (!opts.noDmarc) {
    const d = "_dmarc." + DOMAIN;
    const have = await recordsAt(cf, zone.id, d);
    if (have.some((r) => r.type === "TXT" && /v=DMARC1/i.test(r.content))) out.ok("DMARC record already there (left as it is)");
    else await ensureRecords(cf, zone, d, [{ type: "TXT", content: DMARC }], { inTheWay: () => false, replace: false, out });
  }

  /* 3. Verify. */
  out.step("3. Verify");
  let status = full.status;
  if (status !== "verified") {
    await rs.post(RESEND.verify(domain.id), { json: {} });
    const polls = Math.max(1, Math.round((Number(opts.waitMinutes) || 5) * 4));
    for (let i = 0; i < polls; i++) {
      await wait(deps, 15000);
      status = (await rs.get(RESEND.domain(domain.id))).status;
      if (status === "verified" || status === "failed") break;
      if (i === 0) out("  waiting for Resend to see the records (" + status + ")...");
    }
  }
  if (status === "verified") out.ok(DOMAIN + " is verified");
  else out.warn(DOMAIN + " is " + status + " so far. DNS on Cloudflare usually shows within minutes but can take up to an hour (longer if the nameservers only just moved). Run this again later: it only checks then." + (status === "failed" ? " \"failed\": Resend gave up this time; running again asks it to verify again." : ""));

  /* 4. The email Worker's keys. */
  out.step("4. The email Worker's keys");
  const made = [];
  if (target.secrets.includes("RESEND_API_KEY")) out.ok("RESEND_API_KEY is set on " + script);
  else {
    const k = await rs.post(RESEND.apiKeys(), { json: { name: KEY_NAMES.worker, permission: "sending_access", domain_id: domain.id } });
    if (!k || !k.token) throw new Stop("Resend made the key but did not return it. Delete \"" + KEY_NAMES.worker + "\" in Resend (API Keys) and run again.");
    secrets.add(k.token);
    await putSecret(cf, acct, script, "RESEND_API_KEY", k.token);
    made.push(KEY_NAMES.worker);
    out.made("a sending-only Resend key, put straight into " + script + " as RESEND_API_KEY (not shown or saved)");
  }
  const endpoint = url + "/webhooks/resend";
  if (target.secrets.includes("RESEND_WEBHOOK_SECRET") && !opts.replaceWebhook) out.ok("RESEND_WEBHOOK_SECRET is set on " + script);
  else {
    try {
      const hooks = (await rs.get(RESEND.webhooks())) || {};
      const ours = (hooks.data || []).filter((h) => h.endpoint === endpoint);
      if (ours.length && !opts.replaceWebhook) {
        out.warn("Resend already has a webhook to " + endpoint + ", but the Worker has no RESEND_WEBHOOK_SECRET and Resend shows a signing secret only when a webhook is made. Run again with --replace-webhook (it deletes that webhook and makes a new one).");
      } else {
        for (const h of ours) { await rs.del(RESEND.webhook(h.id)); out.change("deleted the old webhook " + h.id + " (--replace-webhook)"); }
        const hook = await rs.post(RESEND.webhooks(), { json: { endpoint, events: WEBHOOK_EVENTS } });
        if (!hook || !hook.signing_secret) throw new Stop("Resend made the webhook but returned no signing secret. Delete it in Resend (Webhooks) and run again with --replace-webhook.");
        secrets.add(hook.signing_secret);
        try { await putSecret(cf, acct, script, "RESEND_WEBHOOK_SECRET", hook.signing_secret); }
        catch (e) { await rs.del(RESEND.webhook(hook.id)).catch(() => {}); throw e; }
        out.made("webhook " + endpoint + " (" + WEBHOOK_EVENTS.join(", ") + "); its signing secret put straight into " + script + " (not shown or saved)");
      }
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      out.warn("Resend's webhook API said: " + e.detail + ". Make it by hand: Resend, Webhooks, Add endpoint " + endpoint + ", events " + WEBHOOK_EVENTS.join(", ") + "; then put its signing secret into the Worker (Cloudflare dashboard, " + script + ", Settings, Variables and Secrets, RESEND_WEBHOOK_SECRET).");
    }
  }

  /* 5. Supabase SMTP. */
  out.step("5. Supabase sign-in emails");
  if (!opts.smtpFrom) out.skip("no --smtp-from: Supabase keeps its built-in sender (a few emails an hour; fine for testing, not for launch)");
  else {
    const ref = knownRef(opts, deps);
    if (!ref) throw new Stop("--smtp-from needs the Supabase project: run provision:supabase first (it writes the address into www/config.js), or give --supabase-ref.");
    const sb = client("supabase", deps);
    const cur = (await sb.get(SUPABASE.authConfig(ref))) || {};
    const name = opts.smtpName || L.name;
    const sender = { smtp_admin_email: opts.smtpFrom, smtp_sender_name: name };
    if (cur.smtp_host === "smtp.resend.com" && cur.smtp_user === "resend" && !opts.newSmtpKey) {
      const patch = {};
      for (const [k, v] of Object.entries(sender)) if (cur[k] !== v) patch[k] = v;
      if (Object.keys(patch).length) { await sb.patch(SUPABASE.authConfig(ref), { json: patch }); out.change("Supabase SMTP sender: " + name + " <" + opts.smtpFrom + ">"); }
      else out.ok("Supabase already sends through Resend as " + name + " <" + opts.smtpFrom + ">");
    } else {
      const k = await rs.post(RESEND.apiKeys(), { json: { name: KEY_NAMES.smtp, permission: "sending_access", domain_id: domain.id } });
      if (!k || !k.token) throw new Stop("Resend made the SMTP key but did not return it. Delete \"" + KEY_NAMES.smtp + "\" in Resend and run again.");
      secrets.add(k.token);
      await sb.patch(SUPABASE.authConfig(ref), { json: Object.assign({ smtp_host: "smtp.resend.com", smtp_port: "465", smtp_user: "resend", smtp_pass: k.token }, sender) });
      made.push(KEY_NAMES.smtp);
      out.made("Supabase SMTP: smtp.resend.com:465, user resend, a sending-only key as the password (not shown or saved), sender " + name + " <" + opts.smtpFrom + ">");
      if (status !== "verified") out.warn("until " + DOMAIN + " is verified, Resend refuses these emails, so sign-in emails fail. Run this again until it says verified.");
    }
  }
  if (made.length) {
    try {
      const keys = ((await rs.get(RESEND.apiKeys())) || {}).data || [];
      for (const n of made) { const c = keys.filter((x) => x.name === n).length; if (c > 1) out.todo("Resend has " + c + " keys called \"" + n + "\": the newest is in use; delete the older ones in Resend (API Keys)."); }
    } catch (e) { /* only a tidy-up hint */ }
  }
  out("\nResend done. The email Worker still sends nothing (SENDING and EMAIL_PROVIDER unchanged): switching on is in docs/emails.md.");
  return { domainId: domain.id, status, webhook: endpoint };
}

export const OPTIONS = {
  domain: { type: "string" }, replace: { type: "boolean" }, "replace-webhook": { type: "boolean" }, "smtp-from": { type: "string" }, "smtp-name": { type: "string" }, "new-smtp-key": { type: "boolean" },
  "wait-minutes": { type: "string" }, "no-dmarc": { type: "boolean" }, "supabase-ref": { type: "string" },
  "dry-run": { type: "boolean" }, root: { type: "string" }, help: { type: "boolean", short: "h" }
};
export function optsFrom(v) {
  return { dry: !!v["dry-run"], domain: v.domain, replace: !!v.replace, replaceWebhook: !!v["replace-webhook"], smtpFrom: v["smtp-from"], smtpName: v["smtp-name"], newSmtpKey: !!v["new-smtp-key"],
    waitMinutes: v["wait-minutes"], noDmarc: !!v["no-dmarc"], supabaseRef: v["supabase-ref"] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(async () => {
    let v;
    try { v = parseArgs({ options: OPTIONS }).values; } catch (e) { console.error(e.message + "\nSee: npm run provision:resend -- --help"); return 2; }
    if (v.help) { console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\* ?/, "")); return 0; }
    await provisionResend(optsFrom(v), v.root ? { root: path.resolve(v.root) } : {});
    return 0;
  });
}
