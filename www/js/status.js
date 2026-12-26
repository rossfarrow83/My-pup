/* The public status page (status.html; docs/status.md). Shows config.js statusText, the owner's notice, if there is
   one, and the page's wording in English, German or Welsh. The language: ?lang=en|de|cy, else the language chosen in
   the app on this device, else the browser's. The wording comes from content/<lang>/strings-status.json (the same file
   the app's banner uses); English is in the page itself, so it reads without this script. Text only: the notice is
   set with textContent, so nothing in config.js can add markup. Nothing is stored or sent. */
(function () {
  "use strict";
  var LANGS = ["en", "de", "cy"], HTML_LANG = { en: "en-GB", de: "de-DE", cy: "cy-GB" };
  function pick() {
    var q = (new URLSearchParams(location.search).get("lang") || "").toLowerCase();
    if (LANGS.indexOf(q) >= 0) return q;
    try { var s = JSON.parse(localStorage.getItem("trialrun.v1") || "null"); if (s && LANGS.indexOf(s.locale) >= 0) return s.locale; } catch (e) { /* no saved progress */ }
    var nav = navigator.languages || [navigator.language || ""];
    for (var i = 0; i < nav.length; i++) { var l = String(nav[i] || "").slice(0, 2).toLowerCase(); if (LANGS.indexOf(l) >= 0) return l; }
    return "en";
  }
  function clean(s) { return typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, 600) : ""; }
  /* The notice for this language: { text, lang } or null (as features/status/index.js message()). */
  function notice(raw, want) {
    if (typeof raw === "string") return clean(raw) ? { text: clean(raw), lang: "en" } : null;
    if (!raw || typeof raw !== "object") return null;
    var order = [want, "en"].concat(LANGS);
    for (var i = 0; i < order.length; i++) if (clean(raw[order[i]])) return { text: clean(raw[order[i]]), lang: order[i] };
    return null;
  }
  var lang = pick(), cfg = window.TR_CONFIG || {};
  var n = notice(cfg.statusText, lang);
  if (n) {
    var p = document.getElementById("st-text");
    p.textContent = n.text;
    if (n.lang !== lang) p.setAttribute("lang", HTML_LANG[n.lang]);
    document.getElementById("st-notice").hidden = false;
    document.getElementById("st-ok").hidden = true;
  }
  var links = document.querySelectorAll("[data-lang]");
  for (var k = 0; k < links.length; k++) { if (links[k].getAttribute("data-lang") === lang) links[k].setAttribute("aria-current", "true"); }
  if (lang === "en") return;
  fetch("content/" + lang + "/strings-status.json", { cache: "no-cache", credentials: "same-origin" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (words) {
    if (!words) return;
    document.documentElement.lang = HTML_LANG[lang];
    if (n && n.lang === "en") document.getElementById("st-text").setAttribute("lang", "en-GB");
    var els = document.querySelectorAll("[data-s]");
    for (var j = 0; j < els.length; j++) { var w = words[els[j].getAttribute("data-s")]; if (typeof w === "string" && w) els[j].textContent = w; }
    if (words["status.page.title"]) document.title = words["status.page.title"] + " – Pawprentice";
  }).catch(function () { /* offline: the page stays in English */ });
})();
