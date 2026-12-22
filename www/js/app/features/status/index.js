/* Service status banner (statusBanner flag, off by default; docs/status.md). Loaded only when the flag is on AND
   www/config.js statusText holds a message (main.js), after the first screen, so with either missing nothing here is
   fetched and the app is exactly as before.

   The owner posts an incident message by editing config.js (statusText: "..." in plain English, or one per language:
   { en: "...", de: "...", cy: "..." }) and deploying; www/status.html shows the same message to anyone. The banner:
   - sits between the top bar and the screen, outside #view, so a render never wipes it;
   - is a labelled region (not a live region: it is there from the start, not an alert), with the message, a link to
     the status page and a Dismiss button; plain text only (the message is escaped, no markup from config.js);
   - shows the message in the page's language when config.js has one for it, else in English, marked lang="en";
   - once dismissed stays hidden on this device for that message only (a hash of its text in localStorage,
     trialrun.status.v1): a new or changed message shows again. Focus then goes to the screen. */
import { addStrings } from "../../core/content.js";
import { LOCALE, t } from "../../core/i18n.js";
import { onAfterRender, onBoot, registerAction } from "../../core/registry.js";
import { $, esc } from "../../core/ui.js";

addStrings("status");

export const KEY = "trialrun.status.v1";
const LANGS = ["en", "de", "cy"];

/* The message for this page: { text, lang } or null. */
export function message(raw = window.TR_CONFIG && window.TR_CONFIG.statusText, want = LOCALE.id) {
  const clean = (s) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, 600) : "");
  if (typeof raw === "string") return clean(raw) ? { text: clean(raw), lang: "en" } : null;
  if (!raw || typeof raw !== "object") return null;
  for (const l of [want, "en"].concat(LANGS)) if (LANGS.includes(l) && clean(raw[l])) return { text: clean(raw[l]), lang: l };
  return null;
}
/* A short, stable fingerprint of a message (FNV-1a), so a dismissal is kept for that message only. */
export function sig(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
const dismissed = () => { try { return (JSON.parse(localStorage.getItem(KEY) || "{}") || {}).dismissed || ""; } catch (e) { return ""; } };

const CSS = `
.st-bar { margin: 8px 12px 0; padding: 10px 12px; border: 2px solid var(--ink); border-left-width: 8px; border-left-color: var(--sun); border-radius: 10px; background: var(--surface); color: var(--ink); }
.st-bar p { margin: 0; overflow-wrap: anywhere; }
.st-bar .st-head { font-weight: 700; }
.st-bar .st-text { margin-top: 4px; }
.st-bar .st-row { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; margin-top: 6px; }
.st-bar .st-row a { display: inline-flex; align-items: center; min-height: 44px; color: var(--ink); font-weight: 700; }
.st-bar .st-row .btn { margin: 0; min-height: 44px; }
.st-bar a:focus-visible, .st-bar .btn:focus-visible { outline: 3px solid var(--sun); outline-offset: 2px; }
`;

export function paint() {
  const m = message(), view = $("#view");
  let bar = $("#st-bar");
  if (!m || !view || dismissed() === sig(m.text)) { if (bar) bar.remove(); return; }
  const other = m.lang !== LOCALE.id ? ` lang="${esc(m.lang)}"` : "";
  const html = `<p class="st-head" id="st-bar-h">${esc(t("status.banner.title"))}</p>
    <p class="st-text"${other}>${esc(m.text)}</p>
    <p class="st-row"><a href="status.html">${esc(t("status.banner.more"))}</a>
    <button type="button" class="btn ghost" data-act="stdismiss" aria-describedby="st-bar-h">${esc(t("status.banner.dismiss"))}</button></p>`;
  if (!bar) {
    view.insertAdjacentHTML("beforebegin", `<section id="st-bar" class="st-bar" role="region" aria-labelledby="st-bar-h"></section>`);
    bar = $("#st-bar");
  }
  if (bar.dataset.sig !== html) { bar.innerHTML = html; bar.dataset.sig = html; }
}

registerAction("stdismiss", () => {
  const m = message();
  if (m) { try { localStorage.setItem(KEY, JSON.stringify({ dismissed: sig(m.text) })); } catch (e) { /* private mode: hidden until the next load */ } }
  const bar = $("#st-bar"); if (bar) bar.remove();
  const v = $("#view"); if (v) v.focus({ preventScroll: true });
});

onBoot(() => {
  if (!document.getElementById("st-style")) { const st = document.createElement("style"); st.id = "st-style"; st.textContent = CSS; document.head.appendChild(st); }
  paint();
});
onAfterRender(paint, 520);
