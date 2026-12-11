import { describe, expect, it } from "vitest";
import { AUTH_TEMPLATES, authTemplate } from "../src/auth";
import { readText, updating, writeText } from "./fsutil.mjs";

/* The files in auth-templates/ are pasted into Supabase by hand, so they must match the wording in
   www/content/en/emails. npm run auth-templates rewrites them. */
describe("Supabase auth email templates", () => {
  const names = Object.keys(AUTH_TEMPLATES) as (keyof typeof AUTH_TEMPLATES)[];
  const subjects = names.map((n) => `${n}: ${authTemplate(n).subject}`).join("\n") + "\n";
  if (updating()) {
    for (const n of names) writeText(`auth-templates/${n}.html`, authTemplate(n).html);
    writeText("auth-templates/subjects.txt", subjects);
  }
  for (const n of names) {
    it(`${n}.html uses Supabase's fields and is up to date (npm run auth-templates)`, () => {
      const out = authTemplate(n);
      expect(out.html).toContain('href="{{ .ConfirmationURL }}"');
      expect(out.html).toContain("{{ .Token }}");
      expect(out.html).not.toMatch(/\{(link|code|brand|name)\}/);
      expect(out.html).not.toMatch(/unsubscribe/i);
      expect(readText(`auth-templates/${n}.html`)).toBe(out.html);
    });
  }
  it("subjects.txt is up to date", () => expect(readText("auth-templates/subjects.txt")).toBe(subjects));
});
