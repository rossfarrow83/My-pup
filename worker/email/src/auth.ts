/* Supabase's own auth emails (magic link, confirm sign-up) are sent by Supabase through custom SMTP, not by this
   Worker. This renders them in the same layout so they can be pasted into Supabase (Authentication, Emails):
   npm run auth-templates writes auth-templates/*.html and auth-templates/subjects.txt. {link} and {code} become
   Supabase's Go template fields. */
import { BRAND, render } from "./render";

export const AUTH_TEMPLATES = { magic_link: "auth_magic_link", confirm_signup: "auth_confirm_signup" } as const;

export function authTemplate(name: keyof typeof AUTH_TEMPLATES, locale = "en") {
  return render({
    template: AUTH_TEMPLATES[name], locale, category: "auth",
    vars: { link: "{{ .ConfirmationURL }}", code: "{{ .Token }}" },
    links: { privacy: BRAND.siteUrl.replace(/\/*$/, "/") + "privacy.html" },
    company: { name: "", address: "" }
  });
}
