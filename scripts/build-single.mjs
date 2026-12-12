#!/usr/bin/env node
/* Builds dist/single/index.html: the whole web app in one self-contained HTML file, for places that cannot load
   other files (the Claude artifact preview). npm run build:single
   Inlined: the stylesheets (with the fonts as base64; the flag-gated features' too, in their places), the classic scripts (config, accounts, QR, telemetry, the
   question box), every app module bundled by esbuild into one script, the English content (window.TR_CONTENT)
   and the brand (window.TR_BRAND). Left out: vendor/supabase.js (accounts need the network anyway) and the
   files the app only fetches when online (data/*.json lists, media). Those parts show their offline states. */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import * as esbuild from "esbuild";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www");
const OUT = path.join(ROOT, "dist/single/index.html");
const read = (rel) => fs.readFileSync(path.join(WWW, rel), "utf8");
const safeScript = (js) => js.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");

/* Styles: fonts become data: URLs; the online fallback copies are dropped. */
function css(rel) {
  return read(rel)
    .replace(/,\s*url\(https:\/\/[^)]+\)\s*format\('woff2'\)/g, "")
    .replace(/url\(\.\.\/fonts\/([\w.-]+\.woff2)\)/g, (m, f) => `url(data:font/woff2;base64,${fs.readFileSync(path.join(WWW, "fonts", f)).toString("base64")})`);
}

/* Content: every file in content/en, by name. */
const content = { en: {} };
for (const f of fs.readdirSync(path.join(WWW, "content/en")).sort()) if (f.endsWith(".json")) content.en[f.slice(0, -5)] = JSON.parse(read("content/en/" + f));
const brand = JSON.parse(read("brand.json"));

/* The single file never fetches remote switches (core/flags.js): the background refresh becomes a promise that does
   nothing. Stops the build if that line ever changes shape. */
const noRemoteFlags = { name: "no-remote-flags", setup(b) {
  b.onLoad({ filter: /[\\/]core[\\/]flags\.js$/ }, (a) => {
    const src = fs.readFileSync(a.path, "utf8"), out = src.replace(/^export const REMOTE_REFRESH = refreshRemoteFlags\(.*$/m, 'export const REMOTE_REFRESH = Promise.resolve({ ok: false, why: "single_file" });');
    if (out === src) throw new Error("core/flags.js: the remote switches refresh line was not found");
    return { contents: out, loader: "js" };
  });
} };
const bundle = await esbuild.build({
  entryPoints: [path.join(WWW, "js/app/main.js")], bundle: true, format: "iife", target: "es2020", write: false,
  legalComments: "none", charset: "utf8", plugins: [noRemoteFlags]
});
const appJs = bundle.outputFiles[0].text;

let html = read("index.html");
html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (m, href) => `<style>/* ${href} */\n${css(href)}</style>`);
/* The flag-gated features' stylesheets, which the app loads only with their feature (core/lazy.js loadCss): inline here
   too, in their place, as before (data-css tells loadCss they are there, so it fetches nothing). */
html = html.replace(/<meta name="lazy-css" content="([\w-]+)">/g, (m, name) => `<style data-css="${name}">/* css/${name}.css */\n${css("css/" + name + ".css")}</style>`);
/* Fetch hints for the scripts (index.html): here the scripts are inline, so there is nothing to fetch. */
html = html.replace(/<!-- Fetch hints[\s\S]*?-->\n/, "").replace(/<link rel="(?:module)?preload" [^>]*>\n/g, "");
html = html.replace(/<script>if \(window\.TR_CONFIG && TR_CONFIG\.supabaseUrl\)[^\n]*<\/script>\n/, "");
/* The flag-gated modules' fetch hints (js/app/hints.js): bundled here, so nothing to fetch. */
html = html.replace(/<!-- js\/app\/hints\.js[\s\S]*?-->\n/, "").replace('<script type="module" src="js/app/hints.js" async></script>\n', "");
/* The page's Content-Security-Policy allows only its own files and one hashed inline script; here everything is inline. */
html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n/, "");
/* The QR code scripts, which the app fetches only when it draws a certificate's check code (features/account.js,
   loadQr()): inline here, after the account script, as nothing can be fetched. */
html = html.replace('<script src="js/cloud.js" defer></script>\n', (m) => m + '<script src="vendor/qrcode-generator.js"></script>\n<script src="js/qr.js"></script>\n');
html = html.replace(/<script src="([^"]+)"(?: defer)?><\/script>/g, (m, src) => `<script>/* ${src} */\n${safeScript(read(src))}</script>`);
html = html.replace('<script type="module" src="js/app/main.js"></script>', () =>
  `<script>window.TR_BRAND = ${safeScript(JSON.stringify(brand))};\nwindow.TR_CONTENT = ${safeScript(JSON.stringify(content))};</script>\n<script>/* js/app (bundled) */\n${safeScript(appJs)}</script>`);
/* Check the page itself (not the inlined code) has no file references left. */
{ const tags = html.replace(/<(script|style)>[\s\S]*?<\/\1>/g, ""); const left = tags.match(/<(link|script)\b[^>]*\s(href|src)="(?!data:|https?:)[^"]*"/); if (left) throw new Error("build-single: a local file reference is left in the page: " + left[0]); }

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, html);
console.log(`dist/single/index.html: ${(html.length / 1024).toFixed(0)} KB`);
