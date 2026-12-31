import { describe, expect, it } from "vitest";
import { BRAND, CATEGORY, LOCALES, TEMPLATES, esc, fill, items, render, type Category } from "../src/render";
import { templatesUpToDate } from "./fsutil.mjs";
import GEN from "../src/templates.gen.json";

const ALL_VARS = {
  name: "Rosie", puppy: "Biscuit", inviter: "Sam", org: "Happy Paws Rescue", siteUrl: "https://example.org/",
  confirmUrl: "https://example.org/join.html?confirm=abc", checkUrl: "https://example.org/verify.html?code=TR-1",
  inviteUrl: "https://example.org/#invite=XYZ", code: "TR-1", pass: "Learner pass", amount: "£9", date: "1 May 2027", ref: "R1",
  adminUrl: "https://example.org/admin/", count: "3", meetup: "1", person: "0", concern: "1", ai_answer: "1", wave: "6",
  redeemUrl: "https://example.org/#redeem=AAAA-BBBB-CCCC-DDDD", campaignUrl: "https://www.kickstarter.com/projects/example/test",
  reference: "W-AAAAAAAA", when: "20 April 2027 at 10:05 UTC", email: "rosie@example.test", fullName: "Rosie", planName: "Monthly plan",
  outcomeText: "Ended.", refundText: ""
};
const links = { unsubscribe: "https://w.example.org/u/tok?c=reminders", preferences: "https://example.org/email-preferences.html?t=tok", privacy: "https://example.org/privacy.html" };
const company = { name: "Pawprentice Ltd", address: "1 High Street, Leeds" };

/* WCAG contrast ratio of two #RRGGBB colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

describe("templates", () => {
  it("src/templates.gen.json is up to date with www/content/*/emails (npm run templates)", () => expect(templatesUpToDate()).toBe(true));
  it("has English for every template and the layout", () => {
    expect(LOCALES).toContain("en");
    for (const t of [...TEMPLATES, "layout", "auth_magic_link", "auth_confirm_signup"]) expect(items(t, "en").length).toBeGreaterThan(0);
  });

  for (const t of TEMPLATES) {
    it(`${t} renders with no unfilled placeholders, a subject, a heading and a plain-text twin`, () => {
      const out = render({ template: t, locale: "en", vars: ALL_VARS, category: CATEGORY[t], links, company });
      expect(out.subject.length).toBeGreaterThan(5);
      expect(out.subject).not.toMatch(/[{}]/);
      expect(out.html).not.toMatch(/\{\w+\}/);
      expect(out.text).not.toMatch(/\{\w+\}/);
      expect(out.html).toMatch(/<html lang="en"/);
      expect(out.html).toContain("<h1");
      expect(out.html).toContain('role="article"');
      expect(out.text).toContain("Pawprentice Ltd, 1 High Street, Leeds");
      expect(out.html).not.toMatch(/<img/);   // no tracking pixels, no images that carry meaning
    });
  }

  it("every button link appears in the plain text too", () => {
    const out = render({ template: "waitlist_confirm", locale: "en", vars: ALL_VARS, category: "service", links, company });
    expect(out.html).toContain('href="https://example.org/join.html?confirm=abc"');
    expect(out.text).toContain("https://example.org/join.html?confirm=abc");
  });

  it("escapes names, so a name cannot add HTML", () => {
    const out = render({ template: "welcome", locale: "en", vars: { ...ALL_VARS, name: '<b>Eve</b>"' }, category: "service", links, company });
    expect(out.html).not.toContain("<b>Eve</b>");
    expect(out.html).toContain("&lt;b&gt;Eve&lt;/b&gt;&quot;");
    expect(esc("<a href='x'>&")).toBe("&lt;a href=&#39;x&#39;&gt;&amp;");
  });

  it("uses the greeting fallback when there is no first name", () => {
    const out = render({ template: "welcome", locale: "en", vars: { ...ALL_VARS, name: "  " }, category: "service", links, company });
    expect(out.text.split("\n")[2]).not.toContain("  ,");
    expect(out.text).toContain(items("layout", "en").find((x) => x.id === "greeting_fallback")!.text);
  });

  it("refuses a button link that is not https", () => {
    expect(() => render({ template: "waitlist_confirm", locale: "en", vars: { ...ALL_VARS, confirmUrl: "javascript:alert(1)" }, category: "service", links, company })).toThrow(/bad_url/);
  });

  it("falls back to English for a locale with no emails, saying so in lang", () => {
    const fr = render({ template: "welcome", locale: "fr", vars: ALL_VARS, category: "service", links, company });
    const en = render({ template: "welcome", locale: "en", vars: ALL_VARS, category: "service", links, company });
    expect(fr.subject).toBe(en.subject);
    expect(fr.lang).toBe("en");                       // the email says it is English, because it is
    expect(render({ template: "welcome", locale: "de-AT", vars: ALL_VARS, category: "service", links, company }).lang).toBe("de");
    expect(items("welcome", "en-GB").map((x) => x.text)).toEqual(items("welcome", "en").map((x) => x.text));
  });

  it("fill() leaves unknown placeholders alone and always knows the brand", () => {
    expect(fill("{brand} {x} {name}", { name: "Al" })).toBe(`${BRAND.name} {x} Al`);
  });
});

/* German and Welsh: drafts of every email (docs/i18n/translation-gaps.md), each with the English's items and
   placeholders, rendered whole in the person's language. */
describe("German and Welsh emails", () => {
  const G = GEN as unknown as { locales: Record<string, Record<string, { items: { id: string; text: string; url?: string }[] }>> };
  const holes = (s: string) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
  for (const loc of ["de", "cy"]) {
    it(`${loc}: every English email and the layout has a ${loc} file with every item and the same placeholders and links`, () => {
      expect(LOCALES).toContain(loc);
      for (const [name, en] of Object.entries(G.locales.en)) {
        const f = G.locales[loc][name];
        expect(f, `${loc}/emails/${name}.json`).toBeTruthy();
        for (const it of en.items) {
          const t = f.items.find((x) => x.id === it.id);
          expect(t, `${loc} ${name} ${it.id}`).toBeTruthy();
          expect(t!.text.trim().length, `${loc} ${name} ${it.id}`).toBeGreaterThan(0);
          expect(holes(t!.text), `${loc} ${name} ${it.id}`).toBe(holes(it.text));
          expect(t!.url || "", `${loc} ${name} ${it.id} url`).toBe(it.url || "");
        }
        expect(f.items.map((x) => x.id).sort()).toEqual(en.items.map((x) => x.id).sort());
      }
    });
    for (const t of TEMPLATES) {
      it(`${loc}: ${t} renders in ${loc}, with nothing unfilled and the footer in ${loc}`, () => {
        const out = render({ template: t, locale: loc, vars: ALL_VARS, category: CATEGORY[t], links, company });
        const en = render({ template: t, locale: "en", vars: ALL_VARS, category: CATEGORY[t], links, company });
        expect(out.lang).toBe(loc);
        expect(out.html).toMatch(new RegExp(`<html lang="${loc}"`));
        expect(out.subject).not.toMatch(/[{}]/);
        expect(out.html).not.toMatch(/\{\w+\}/);
        expect(out.text).not.toMatch(/\{\w+\}/);
        expect(out.subject).not.toBe(en.subject);
        expect(out.text).toContain("Pawprentice Ltd");
        expect(out.text).toContain("1 High Street, Leeds");
        /* every link of the English is in the translation too */
        for (const u of en.html.match(/href="[^"]+"/g) || []) expect(out.html).toContain(u);
        /* no English sentence of the body or footer is left (the brand and the addresses aside) */
        const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter((x) => x && !/^https?:|^--$/.test(x));
        const enLines = new Set(lines(en.text));
        expect(lines(out.text).filter((x) => enLines.has(x) && /[a-z]{3,} [a-z]{3,}/i.test(x.replace(/Pawprentice( Ltd)?|1 High Street, Leeds/g, "")))).toEqual([]);
      });
    }
    it(`${loc}: the sign-in emails (sent by Supabase) are drafted too`, () => {
      for (const t of ["auth_magic_link", "auth_confirm_signup"]) expect(items(t, loc).map((x) => x.text)).not.toEqual(items(t, "en").map((x) => x.text));
    });
  }
});

describe("footers by category", () => {
  const foot = (category: Category, template: (typeof TEMPLATES)[number]) => render({ template, locale: "en", vars: ALL_VARS, category, links, company });
  it("service emails have no unsubscribe link but do link to preferences", () => {
    const out = foot("service", "welcome");
    expect(out.html).not.toContain(links.unsubscribe);
    expect(out.html).toContain(links.preferences);
  });
  it("reminders and marketing have an unsubscribe link in both versions", () => {
    for (const [c, t] of [["reminders", "stalled_1"], ["marketing", "reengage"]] as const) {
      const out = foot(c, t);
      expect(out.html).toContain(links.unsubscribe);
      expect(out.text).toContain(links.unsubscribe);
    }
  });
  it("invites have an unsubscribe link and no preferences link (the person has no account)", () => {
    const out = foot("invite", "household_invite");
    expect(out.html).toContain(links.unsubscribe);
    expect(out.html).not.toContain(links.preferences);
  });
});

describe("accessibility of the brand colours used in emails", () => {
  it("body text, muted text and the button meet WCAG AA (4.5:1) in light and dark", () => {
    for (const C of [BRAND.light, BRAND.dark]) {
      expect(contrast(C.ink, C.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(C.muted, C.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(C["on-green"], C.green)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(C.green, C.surface)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
