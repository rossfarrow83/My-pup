/* Turns a template (www/content/<locale>/emails/<name>.json, bundled into templates.gen.json) into a subject, an
   accessible HTML body and a plain-text alternative, inside one layout with the brand from www/brand.json.

   Wording: every item is looked up by id in the person's locale, then its base language (de for de-at), then English,
   the same per-item fallback the app uses. {placeholders} are filled from vars; {brand} is always the product name.
   A missing {name} uses the layout's greeting fallback; missing {puppy}, {inviter} and {org} use theirs.

   Accessibility: lang and dir on the document, a real <h1>, text at 17px with high contrast (brand colours, checked
   in the tests), a large button that is a plain link with its address repeated below it, role="presentation" on
   layout tables, no images (so nothing is lost with images off), a dark-mode style, and a plain-text part. */
import GEN from "./templates.gen.json";

export type Category = "service" | "reminders" | "marketing" | "invite" | "staff" | "checkins" | "lifecycle" | "auth";
export const TEMPLATES = ["waitlist_confirm", "welcome", "stalled_1", "stalled_2", "stalled_3", "reengage", "pass_receipt", "certificate", "partner_invite", "household_invite", "moderator_alert", "checkin_due", "backer_code", "campaign_live", "lifecycle_first_stop", "lifecycle_test_ready", "lifecycle_week", "lifecycle_tomorrow", "lifecycle_arrival", "partner_bulk_invite", "withdrawal_ack"] as const;
export type Template = (typeof TEMPLATES)[number];
/** Must match public.email_category() in supabase/migrations/0006_email.sql (and 0010, 0024, 0028, 0031, 0034, 0056). */
export const CATEGORY: Record<Template, Category> = {
  waitlist_confirm: "service", welcome: "service", pass_receipt: "service", certificate: "service",
  stalled_1: "reminders", stalled_2: "reminders", stalled_3: "reminders",
  reengage: "marketing",
  household_invite: "invite", partner_invite: "invite",
  moderator_alert: "staff",
  checkin_due: "checkins",
  backer_code: "service", campaign_live: "marketing",   // 0028_kickops.sql: a Kickstarter reward code; "we are live on Kickstarter"
  /* 0031_lifecycle.sql: the lifecycle emails, only for people who turned them on in the app (docs/lifecycle.md) */
  lifecycle_first_stop: "lifecycle", lifecycle_test_ready: "lifecycle", lifecycle_week: "lifecycle", lifecycle_tomorrow: "lifecycle", lifecycle_arrival: "lifecycle",
  partner_bulk_invite: "service",  // 0034_partners2.sql: one invitation from a partner's bulk list, with the person's agreement
  withdrawal_ack: "service"        // 0056_withdrawal.sql: the acknowledgement of an EU withdrawal, required by law (docs/withdrawal.md)
};
/** The lifecycle emails that are marketing in kind (the plan's "type"): they also need recorded marketing consent, and
    go from the marketing sender and stream. Must match lifecycle_email_plan() in 0031_lifecycle.sql. */
export const LIFECYCLE_MARKETING: readonly Template[] = ["lifecycle_arrival"];
export const isTemplate = (v: unknown): v is Template => typeof v === "string" && (TEMPLATES as readonly string[]).includes(v);

interface Item { id: string; kind: string; text: string; url?: string }
interface FileData { category: string | null; items: Item[] }
type Gen = { brand: { name: string; tagline: string; siteUrl: string; light: Record<string, string>; dark: Record<string, string>; mark: Record<string, string> }; locales: Record<string, Record<string, FileData>> };
const G = GEN as unknown as Gen;
export const BRAND = G.brand;
export const LOCALES = Object.keys(G.locales);

function chain(locale: string): string[] {
  const l = String(locale || "en").toLowerCase(), out: string[] = [];
  if (G.locales[l]) out.push(l);
  const base = l.split("-")[0];
  if (base !== l && G.locales[base]) out.push(base);
  if (!out.includes("en")) out.push("en");
  return out;
}

/** The items of one file in English order, each worded in the best available locale. */
export function items(name: string, locale: string): Item[] {
  const en = G.locales.en[name];
  if (!en) throw new Error("unknown_template_" + name);
  const ls = chain(locale);
  return en.items.map((it) => {
    for (const l of ls) {
      const f = G.locales[l][name], t = f && f.items.find((x) => x.id === it.id);
      if (t && typeof t.text === "string" && t.text) return { ...it, text: t.text };
    }
    return it;
  });
}

export const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

export function fill(text: string, vars: Record<string, string>): string {
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (k === "brand" ? BRAND.name : k in vars && vars[k] != null ? String(vars[k]) : m));
}
const cap = (s: string) => (s ? s[0].toLocaleUpperCase() + s.slice(1) : s);

export interface RenderInput {
  template: string;
  locale: string;
  vars: Record<string, string | undefined | null>;
  category: Category;
  /** Footer links. unsubscribe is shown for reminders, marketing, invites, check-ins and lifecycle; preferences for everything but auth. */
  links: { unsubscribe?: string; preferences?: string; privacy?: string };
  company: { name: string; address: string };
}
export interface Rendered { subject: string; preheader: string; html: string; text: string; lang: string }

const okUrl = (u: string) => /^https:\/\/[^\s"<>]+$/.test(u) || /^\{\{ ?\.\w+ ?\}\}$/.test(u) || /^http:\/\/localhost(:\d+)?\//.test(u);

export function render(input: RenderInput): Rendered {
  /* The first locale in the chain that has this email: a locale with only some emails translated (de) still sends the
     others wholly in English, saying so in lang. */
  const loc = chain(input.locale).find((l) => !!G.locales[l][input.template]) || "en";
  const L = Object.fromEntries(items("layout", loc).map((x) => [x.id, x.text]));
  const raw = input.vars || {};
  const v: Record<string, string> = {};
  for (const [k, x] of Object.entries(raw)) if (x != null && String(x).trim()) v[k] = String(x).trim();
  v.puppy = v.puppy || L.puppy_fallback;
  v.inviter = v.inviter || L.inviter_fallback;
  v.org = v.org || L.org_fallback;
  const f = (t: string) => { const s = fill(t, v); return /^\{\w+\}/.test(t) ? cap(s) : s; };

  const its = items(input.template, loc);
  const get = (kind: string) => its.find((x) => x.kind === kind);
  const subject = f(get("subject")?.text || BRAND.name);
  const preheader = f(get("preheader")?.text || "");
  const C = BRAND.light, D = BRAND.dark;
  const bodyFont = "'Atkinson Hyperlegible', Verdana, Arial, sans-serif";

  const html: string[] = [], text: string[] = [];
  for (const it of its) {
    /* "label" items are wording the Worker picks from (index.ts compose), never shown on their own. */
    if (it.kind === "subject" || it.kind === "preheader" || it.kind === "footer" || it.kind === "label") continue;
    /* An item that is only a placeholder with nothing to fill it (a refund line when there is none) is left out. */
    const only = /^\{(\w+)\}$/.exec(it.text.trim());
    if (only && only[1] !== "brand" && !v[only[1]]) continue;
    if (it.kind === "greeting") {
      const g = v.name ? f(it.text) : L.greeting_fallback;
      html.push(`<p style="margin:0 0 16px">${esc(g)}</p>`); text.push(g); continue;
    }
    const s = f(it.text);
    if (it.kind === "heading") { html.push(`<h1 class="h" style="margin:0 0 16px;font-size:26px;line-height:1.25;font-weight:700;color:${C.ink}">${esc(s)}</h1>`); text.push(s.toUpperCase()); continue; }
    if (it.kind === "button") {
      const url = fill(it.url || "", v);
      if (!okUrl(url)) throw new Error("bad_url_" + it.id);
      html.push(`<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:8px 0 20px"><tr><td style="border-radius:10px;background:${C.green}" class="btn">`
        + `<a href="${esc(url)}" style="display:inline-block;padding:14px 24px;font-family:${bodyFont};font-size:18px;font-weight:700;line-height:1.2;color:${C["on-green"]};text-decoration:none;border-radius:10px" class="btnl">${esc(s)}</a></td></tr></table>`
        + `<p style="margin:0 0 20px;font-size:15px;color:${C.muted}" class="m">${esc(L.button_fallback)}<br><a href="${esc(url)}" style="color:${C.green};word-break:break-all" class="a">${esc(url)}</a></p>`);
      text.push(`${s}: ${url}`); continue;
    }
    if (it.kind === "small") { html.push(`<p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:${C.muted}" class="m">${esc(s)}</p>`); text.push(s); continue; }
    html.push(`<p style="margin:0 0 16px">${esc(s)}</p>`); text.push(s);
  }

  /* Footer: why they got it, the right unsubscribe link, preferences, who we are (PECR regulation 23). An email whose
     reason differs from its category's usual one (a Kickstarter reward, the launch email) says so in its own "footer" item. */
  const foot: string[] = [], footText: string[] = [];
  const reason = input.category === "auth" ? "" : f(get("footer")?.text || L["footer_" + input.category] || "");
  if (reason) { foot.push(esc(reason)); footText.push(reason); }
  const links: string[] = [], linksText: string[] = [];
  const unsubLabel = L["unsubscribe_" + (input.category === "invite" ? "invite" : input.category)];
  if (input.links.unsubscribe && unsubLabel && ["reminders", "marketing", "invite", "checkins", "lifecycle"].includes(input.category)) {
    links.push(`<a href="${esc(input.links.unsubscribe)}" style="color:${C.green}" class="a">${esc(unsubLabel)}</a>`); linksText.push(`${unsubLabel}: ${input.links.unsubscribe}`);
  }
  if (input.links.preferences && input.category !== "auth" && input.category !== "invite") {
    links.push(`<a href="${esc(input.links.preferences)}" style="color:${C.green}" class="a">${esc(L.preferences)}</a>`); linksText.push(`${L.preferences}: ${input.links.preferences}`);
  }
  if (input.links.privacy) { links.push(`<a href="${esc(input.links.privacy)}" style="color:${C.green}" class="a">${esc(L.privacy)}</a>`); linksText.push(`${L.privacy}: ${input.links.privacy}`); }
  if (links.length) foot.push(links.join(" &nbsp;·&nbsp; "));
  if (input.company.name) { const s = fill(L.sender, { company: input.company.name, address: input.company.address || "" }).replace(/,\s*\.$/, "."); foot.push(esc(s)); footText.push(s); }

  const lang = loc;
  const doc = `<!DOCTYPE html>
<html lang="${esc(lang)}" dir="ltr" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${esc(subject)}</title>
<style>
  body { margin: 0; padding: 0; }
  a { text-decoration-thickness: 1px; }
  @media (prefers-color-scheme: dark) {
    .bg { background: ${D.paper} !important; }
    .card { background: ${D.surface} !important; color: ${D.ink} !important; }
    .h { color: ${D.ink} !important; }
    .m { color: ${D.muted} !important; }
    .a { color: ${D.green} !important; }
    .btn { background: ${D.green} !important; }
    .btnl { color: ${D["on-green"]} !important; }
  }
</style>
</head>
<body class="bg" style="margin:0;padding:0;background:${C.paper}">
<div role="article" aria-roledescription="email" aria-label="${esc(subject)}" lang="${esc(lang)}" dir="ltr" class="bg" style="background:${C.paper};padding:24px 12px">
${preheader ? `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all" aria-hidden="true">${esc(preheader)}&#847; &#847; &#847; &#847; &#847; &#847;</div>\n` : ""}<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="card" style="max-width:560px;margin:0 auto;background:${C.surface};border-radius:14px;border:1px solid ${C.line}">
<tr><td style="padding:24px 28px 8px;font-family:${bodyFont};font-size:18px;font-weight:700;color:${C.ink}" class="h"><span aria-hidden="true" style="display:inline-block;width:26px;height:26px;margin-right:8px;border:2px solid ${BRAND.mark.outline};border-radius:6px;background:${BRAND.mark.plate};color:${BRAND.mark.learner};font-family:Verdana,Arial,sans-serif;font-size:18px;line-height:26px;text-align:center;vertical-align:middle">L</span>${esc(BRAND.name)}</td></tr>
<tr><td style="padding:8px 28px 12px;font-family:${bodyFont};font-size:17px;line-height:1.6;color:${C.ink}" class="card">
${html.join("\n")}
</td></tr>
${foot.length ? `<tr><td style="padding:16px 28px 24px;border-top:1px solid ${C.line};font-family:${bodyFont};font-size:14px;line-height:1.55;color:${C.muted}" class="m">${foot.map((x) => `<p style="margin:0 0 8px">${x}</p>`).join("")}</td></tr>\n` : ""}</table>
</div>
</body>
</html>
`;
  const tail = [...footText, ...linksText];
  const plain = text.join("\n\n") + (tail.length ? "\n\n--\n" + tail.join("\n") : "") + "\n";
  return { subject, preheader, html: doc, text: plain, lang };
}
