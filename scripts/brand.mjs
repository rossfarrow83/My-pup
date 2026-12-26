#!/usr/bin/env node
/* Writes the static copies of the brand from www/brand.json, so a rebrand of the web app is a one-file change.
     node scripts/brand.mjs          write them
     node scripts/brand.mjs --check  exit 1 if any copy is out of date (run in CI)
   Written from brand.json:
     www/css/brand.css            the colour and font variables (light, dark, and the forced themes), and the plate
     www/pages.css                its colour variables and the plate (between its "brand.mjs" markers)
     www/index.html               <title>, the home-screen title and the theme-color meta tags
     www/manifest.webmanifest     name, short_name (shortName, else name), description, background and theme colours
     capacitor.config.json        appId, appName, backgroundColor, the notification icon colour
   The app itself reads brand.json at start-up (name in wording via {brand}, the plate mark, the site address).
   Not covered (see docs/ARCHITECTURE.md, Rebrand): icons, the native projects in ios/ and android/ (bundle ids,
   display names, splash screens), the static pages (join, verify, privacy, terms) and store listings: a change of name
   does all of those with npm run rebrand (scripts/rebrand.mjs, docs/rebrand.md), which then runs this.
   The public website (www/site/) and the search pages (www/guides/) read brand.json themselves when they are written
   (npm run site, npm run seo; rebrand runs both); their --check in CI fails until they are rewritten after a change. */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHECK = process.argv.includes("--check");
const B = JSON.parse(fs.readFileSync(path.join(ROOT, "www/brand.json"), "utf8"));
/* The name under the home-screen icon: shortName when the full name is too long for it (iOS cuts at about 12). */
const SHORT = B.shortName || B.name;
const stale = [];

function put(rel, text) {
  const file = path.join(ROOT, rel);
  const old = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  if (old === text) return;
  if (CHECK) { stale.push(rel); return; }
  fs.writeFileSync(file, text);
  console.log("wrote " + rel);
}
const edit = (rel, fn) => { const file = path.join(ROOT, rel); if (fs.existsSync(file)) put(rel, fn(fs.readFileSync(file, "utf8"))); };
const attr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/* The plate (the paw L-plate, the P-plate once passed, and the Welsh learner plate D) for the static pages, the partner
   portal, the admin console and the certificate: any element with class "plate" draws the mark from brand.json as a
   picture (no typed letter; a letter inside is hidden). The same drawing as core/mark.js plateSvg(). */
const M = B.mark;
const markUrl = (d, fill) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='3 5 60 60'><path d='${M.paths.box}' fill='${M.plate}' stroke='${M.outline}' stroke-width='4'/><path d='${d}' fill='${fill}' fill-rule='evenodd'/></svg>`)}")`;
const PLATE_CSS = `/* The plate: the brand's mark from brand.json (written by scripts/brand.mjs). Learner plate, P-plate once passed (.p), D in Welsh. */
.plate { width: 44px; height: 44px; flex: none; display: block; background: ${markUrl(M.paths.learner, M.learner)} center / contain no-repeat; color: transparent; font-size: 0; line-height: 0; overflow: hidden; }
.plate:lang(cy) { background-image: ${markUrl(M.paths.learnerD || M.paths.learner, M.learner)}; }
.plate.p { background-image: ${markUrl(M.paths.passed, M.passed)}; }
.plate.big { width: 84px; height: 84px; }`;

/* css/brand.css */
const vars = (set, indent) => Object.entries(set).map(([k, v]) => `${indent}--${k}: ${v};`).join("\n");
const darkLine = (set) => Object.entries(set).map(([k, v]) => `--${k}: ${v};`).join(" ");
put("www/css/brand.css", `/* Brand colours and fonts. Written by scripts/brand.mjs from www/brand.json: edit that file, then run npm run brand. */
:root {
  /* Layout: one phone-width column with a bottom tab bar. The red L-plate (green P-plate once passed) is the single loud element; everything else is soft cards on warm cream paper. */
${vars(B.colours.light, "  ")}
  --display: ${B.fonts.display};
  --body: ${B.fonts.body};
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    ${darkLine(B.colours.dark)}
  }
}
:root[data-theme="dark"] {
  color-scheme: dark;
  ${darkLine(B.colours.dark)}
}
${PLATE_CSS}
`);

/* pages.css: the colour variables and the plate, between its markers */
const pagesVars = (set, ind) => `${ind}--paper: ${set.paper}; --surface: ${set.surface}; --ink: ${set.ink}; --muted: ${set.muted}; --line: ${set.line};
${ind}--green: ${set.green}; --on-green: ${set["on-green"]}; --green-soft: ${set["green-soft"]}; --red: ${set.red}; --red-soft: ${set["red-soft"]}; --sun: ${set.sun};`;
edit("www/pages.css", (s) => s.replace(/\/\* brand\.mjs: start \*\/[\s\S]*?\/\* brand\.mjs: end \*\//, () => `/* brand.mjs: start */
:root {
${pagesVars(B.colours.light, "  ")}
  --display: ${B.fonts.display};
  --body: ${B.fonts.body};
}
@media (prefers-color-scheme: dark) {
  :root {
    color-scheme: dark;
${pagesVars(B.colours.dark, "    ")}
  }
}
${PLATE_CSS}
/* brand.mjs: end */`));

/* index.html */
edit("www/index.html", (s) => s
  .replace(/<meta name="theme-color" content="[^"]*" media="\(prefers-color-scheme: light\)">/, `<meta name="theme-color" content="${B.colours.light.paper}" media="(prefers-color-scheme: light)">`)
  .replace(/<meta name="theme-color" content="[^"]*" media="\(prefers-color-scheme: dark\)">/, `<meta name="theme-color" content="${B.colours.dark.paper}" media="(prefers-color-scheme: dark)">`)
  .replace(/<meta name="apple-mobile-web-app-title" content="[^"]*">/, `<meta name="apple-mobile-web-app-title" content="${attr(SHORT)}">`)
  .replace(/<title>[^<]*<\/title>/, `<title>${attr(B.title)}</title>`));

/* manifest.webmanifest */
edit("www/manifest.webmanifest", (s) => {
  const m = JSON.parse(s);
  Object.assign(m, { name: B.name, short_name: SHORT, description: B.description, background_color: B.colours.light.paper, theme_color: B.colours.light.paper });
  return JSON.stringify(m, null, 2).replace(/\{\n\s+"src": ("[^"]+"),\n\s+"sizes": ("[^"]+"),\n\s+"type": ("[^"]+")(,\n\s+"purpose": ("[^"]+"))?\n\s+\}/g,
    (x, src, sizes, type, p, purpose) => `{ "src": ${src}, "sizes": ${sizes}, "type": ${type}${purpose ? `, "purpose": ${purpose}` : ""} }`) + "\n";
});

/* capacitor.config.json */
edit("capacitor.config.json", (s) => {
  const c = JSON.parse(s);
  c.appId = B.appId; c.appName = B.name; c.backgroundColor = B.colours.light.paper;
  if (c.plugins && c.plugins.LocalNotifications) c.plugins.LocalNotifications.iconColor = B.notificationColour;
  return JSON.stringify(c, null, 2) + "\n";
});

if (CHECK) {
  if (stale.length) { console.error("Out of date with www/brand.json: " + stale.join(", ") + ". Run: npm run brand"); process.exit(1); }
  console.log("Brand copies match www/brand.json.");
}
