/* provider-apply.html: a business applies to the verified provider directory (docs/directory.md).
   Open only when config.js has flags.directory on and accounts (Supabase) set up; otherwise "not open yet" and nothing
   is sent. The form calls directory_apply (supabase/migrations/0026_directory.sql), which anyone may call, checks every
   field again, refuses breeders and sellers, is rate limited and saves the application as pending: staff check it by
   hand and nothing is ever approved by itself. When config.js has both directoryApplyUrl and turnstileSiteKey, the page
   shows a Cloudflare Turnstile check and posts to directoryApplyUrl instead (the email Worker's /forms/directory),
   which checks the token, then calls directory_apply. Nothing is stored in the browser. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var raw = window.TR_CONFIG || {};
  var cfg = window.TRPages.config();
  var EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:.]{2,}$/;
  var PHONE_RE = /^\+?[0-9][0-9 ()-]{5,24}$/;
  var NUM_RE = /^[A-Za-z0-9][A-Za-z0-9 /.-]{0,39}$/;
  var DISTRICT_RE = /^[A-Z]{1,2}[0-9][A-Z0-9]?$/;
  var BREEDER_RE = /\b(breed(er|ers|ing)|pupp(y|ies) for sale|kittens? for sale|(puppy|kitten) sales?|stud (dogs?|cats?)|sell(s|ing)? (puppies|kittens|dogs|cats)|litters? (available|due))\b/i;
  var TYPES = { vet: 1, trainer: 1, behaviourist: 1, groomer: 1, walker: 1, boarding: 1, rescue: 1 };
  var METHODS = { trainer: 1, behaviourist: 1, walker: 1, boarding: 1 };
  var INSURED = { trainer: 1, behaviourist: 1, groomer: 1, walker: 1, boarding: 1 };
  var TERMS_VERSION = "directory-draft-1";

  var flagOn = !!(raw.flags && raw.flags.directory === true);
  var applyUrl = typeof raw.directoryApplyUrl === "string" && /^https:\/\/[^\s"<>]+$/.test(raw.directoryApplyUrl.trim()) ? raw.directoryApplyUrl.trim() : "";
  var useTurnstile = !!(applyUrl && cfg.turnstileSiteKey);
  var form = $("apply"), btn = $("submit");
  if (!flagOn || (!cfg.ready && !useTurnstile)) { $("closed").hidden = false; return; }
  form.hidden = false;

  var tsToken = "", tsWidget = null;
  if (useTurnstile) {
    $("ts-field").hidden = false;
    window.trTurnstileReady = function () {
      try {
        tsWidget = window.turnstile.render("#ts", {
          sitekey: cfg.turnstileSiteKey, action: "directory", theme: "auto",
          callback: function (t) { tsToken = t; showErr("ts", ""); },
          "expired-callback": function () { tsToken = ""; },
          "error-callback": function () { tsToken = ""; }
        });
      } catch (e) { tsToken = ""; }
    };
    var s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=trTurnstileReady";
    s.async = true; s.defer = true;
    document.head.appendChild(s);
  }

  /* The questions for the type chosen (and the licence questions when a groomer or walker needs a licence). */
  var radio = function (name) { var el = form.querySelector('input[name="' + name + '"]:checked'); return el ? el.value : ""; };
  function needsLicence(type) { return type === "boarding" || ((type === "groomer" || type === "walker") && radio("licence_needed") === "yes"); }
  function showTypes() {
    var type = $("type").value;
    Array.prototype.forEach.call(form.querySelectorAll(".ev"), function (el) {
      var types = el.getAttribute("data-types").split(" ");
      el.hidden = types[0] === "licence" ? !needsLicence(type) : types.indexOf(type) < 0;
    });
    $("ev-none").hidden = !!TYPES[type];
  }
  $("type").addEventListener("change", showTypes);
  Array.prototype.forEach.call(form.querySelectorAll('input[name="licence_needed"]'), function (el) { el.addEventListener("change", showTypes); });
  showTypes();

  var FIELDS = ["type", "business_name", "description", "website", "public_phone", "public_email", "town", "nation", "areas", "rcvs_kind", "rcvs_number", "body_name",
    "membership_number", "licence_needed", "licence_council", "licence_number", "licence_expiry", "insurer", "charity_number", "contact_name", "contact_email",
    "contact_phone", "d_accurate", "d_not_breeder", "d_methods", "d_insurance", "d_notice", "d_terms", "ts"];
  function showErr(name, msg) {
    var el = $(name + "-err"); if (!el) return;
    el.textContent = msg ? "Error: " + msg : ""; el.hidden = !msg;
    var target = $(name);
    if (target && name !== "ts") { if (msg) target.setAttribute("aria-invalid", "true"); else target.removeAttribute("aria-invalid"); }
  }
  var val = function (id) { return ($(id).value || "").trim().replace(/\s+/g, " "); };
  var checked = function (id) { return $(id).checked === true; };
  /* "eh6, EH7 ;eh8" -> ["EH6", "EH7", "EH8"], and the entries that are not districts. */
  function districts(text) {
    var all = text.toUpperCase().split(/[\s,;]+/).filter(Boolean), out = [], bad = [];
    all.forEach(function (a) { if (!DISTRICT_RE.test(a)) bad.push(a); else if (out.indexOf(a) < 0) out.push(a); });
    return { list: out, bad: bad };
  }
  function read() {
    var type = $("type").value, v = {
      type: type, business_name: val("business_name"), description: ($("description").value || "").trim(), website: val("website"),
      public_phone: val("public_phone"), public_email: val("public_email").toLowerCase(), town: val("town"), nation: $("nation").value,
      areas: districts($("areas").value), contact_name: val("contact_name"), contact_email: val("contact_email").toLowerCase(), contact_phone: val("contact_phone")
    };
    var ev = {};
    if (type === "vet") { ev.rcvs_kind = radio("rcvs_kind"); ev.rcvs_number = val("rcvs_number"); }
    if (type === "trainer" || type === "behaviourist") { ev.body_name = val("body_name"); ev.membership_number = val("membership_number"); }
    if (type === "groomer" || type === "walker") ev.licence_needed = radio("licence_needed") === "yes" ? true : radio("licence_needed") === "no" ? false : null;
    if (needsLicence(type)) { ev.licence_council = val("licence_council"); ev.licence_number = val("licence_number"); }
    if (type === "boarding") ev.licence_expiry = $("licence_expiry").value;
    if (INSURED[type]) ev.insurer = val("insurer");
    if (type === "rescue") { ev.charity_number = val("charity_number"); ev.regulator = $("regulator").value; }
    v.evidence = ev;
    v.declarations = { accurate: checked("d_accurate"), not_breeder: checked("d_not_breeder"), notice: checked("d_notice"), terms: checked("d_terms") };
    if (METHODS[type]) v.declarations.methods = checked("d_methods");
    if (INSURED[type]) v.declarations.insurance = checked("d_insurance");
    return v;
  }
  function validate(v) {
    var errs = [], ev = v.evidence, add = function (f, m) { errs.push([f, m]); };
    var len = function (s, a, b) { return s.length >= a && s.length <= b; };
    if (!TYPES[v.type]) add("type", "Choose what you do");
    if (!len(v.business_name, 2, 120)) add("business_name", "Enter your business name");
    if (v.description.length > 300) add("description", "Keep what you offer to 300 characters or fewer");
    if (v.website && (!/^https:\/\/[^\s"<>']+$/.test(v.website) || v.website.length > 300)) add("website", "Enter a website address starting with https://, or leave it empty");
    if (v.public_phone && !PHONE_RE.test(v.public_phone)) add("public_phone", "Enter a phone number with digits only, like 0131 496 0000, or leave it empty");
    if (v.public_email && !EMAIL_RE.test(v.public_email)) add("public_email", "Enter an email address in the right format, like name@example.com, or leave it empty");
    if (BREEDER_RE.test([v.business_name, v.description, v.website].join(" "))) add("business_name", "We never list breeders or anyone who sells puppies or kittens");
    if (!len(v.town, 2, 60)) add("town", "Enter your town or city");
    if (!v.nation) add("nation", "Choose where in the UK you are");
    if (v.areas.bad.length) add("areas", "These are not postcode districts: " + v.areas.bad.slice(0, 5).join(", ") + ". Type only the first part of a postcode, like EH6");
    else if (!v.areas.list.length) add("areas", "Enter at least one postcode district you cover, like EH6");
    else if (v.areas.list.length > 40) add("areas", "Enter 40 postcode districts or fewer");
    if (v.type === "vet") {
      if (!ev.rcvs_kind) add("rcvs_kind", "Choose whether your RCVS registration is for the practice or for you");
      if (!NUM_RE.test(ev.rcvs_number)) add("rcvs_number", "Enter your RCVS number (letters, numbers, spaces, / . or -)");
    }
    if (v.type === "trainer" || v.type === "behaviourist") {
      if (!len(ev.body_name, 2, 160)) add("body_name", "Enter the name of your membership body");
      if (!NUM_RE.test(ev.membership_number)) add("membership_number", "Enter your membership number");
    }
    if ((v.type === "groomer" || v.type === "walker") && ev.licence_needed === null) add("licence_needed", "Say whether your services need a council licence");
    if (needsLicence(v.type)) {
      if (!len(ev.licence_council, 2, 80)) add("licence_council", "Enter the council that issued your licence");
      if (!NUM_RE.test(ev.licence_number)) add("licence_number", "Enter your licence number");
    }
    if (v.type === "boarding") {
      var today = new Date().toISOString().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ev.licence_expiry)) add("licence_expiry", "Enter your licence's expiry date");
      else if (ev.licence_expiry < today) add("licence_expiry", "Your licence has expired. Apply once it has been renewed");
    }
    if (INSURED[v.type] && !len(ev.insurer, 2, 80)) add("insurer", "Enter the name of your insurer");
    if (v.type === "rescue" && !NUM_RE.test(ev.charity_number)) add("charity_number", "Enter your charity or company number");
    if (!len(v.contact_name, 2, 80)) add("contact_name", "Enter your name");
    if (!EMAIL_RE.test(v.contact_email) || v.contact_email.length > 254) add("contact_email", "Enter your email address in the right format, like name@example.com");
    if (v.contact_phone && !PHONE_RE.test(v.contact_phone)) add("contact_phone", "Enter a phone number with digits only, or leave it empty");
    if (!v.declarations.accurate) add("d_accurate", "Confirm the details are true");
    if (!v.declarations.not_breeder) add("d_not_breeder", "Confirm you do not breed or sell puppies or kittens");
    if (METHODS[v.type] && !v.declarations.methods) add("d_methods", "Confirm you use reward-based methods only");
    if (INSURED[v.type] && !v.declarations.insurance) add("d_insurance", "Confirm you have public liability insurance");
    if (!v.declarations.notice) add("d_notice", "Confirm you have read how we use these details");
    if (!v.declarations.terms) add("d_terms", "Accept the directory terms");
    if (useTurnstile && !tsToken) add("ts", "Wait for the spam check to finish, then try again");
    return errs;
  }
  function showSummary(errs) {
    FIELDS.forEach(function (n) { showErr(n, ""); });
    var list = $("summary-list"); list.textContent = "";
    if (!errs.length) { $("summary").hidden = true; return; }
    var seen = {};
    errs.forEach(function (e) {
      if (seen[e[0]]) return; seen[e[0]] = 1;
      showErr(e[0], e[1]);
      var li = document.createElement("li"), a = document.createElement("a");
      a.href = "#" + e[0]; a.textContent = e[1];
      a.addEventListener("click", function (ev) {
        ev.preventDefault(); var t = $(e[0]); if (!t) return;
        var first = t.tagName === "FIELDSET" ? t.querySelector("input") : t; if (first) first.focus();
      });
      li.appendChild(a); list.appendChild(li);
    });
    $("summary").hidden = false; $("summary").focus();
  }
  function fail(msg) { var f = $("fail"); f.textContent = msg; f.hidden = false; f.scrollIntoView({ block: "nearest" }); }

  /* What the person agreed to, word for word: the notice and terms, and the boxes they ticked. */
  function consentWording() {
    var parts = [($("notice").innerText || $("notice").textContent || "").replace(/\s+/g, " ").trim()];
    Array.prototype.forEach.call(form.querySelectorAll('input[type="checkbox"]'), function (c) {
      if (c.checked && c.parentNode) parts.push("[x] " + (c.parentNode.textContent || "").replace(/\s+/g, " ").trim());
    });
    return parts.join(" | ").slice(0, 3000);
  }
  function payload(v) {
    return { type: v.type, business_name: v.business_name, description: v.description || null, website: v.website || null, public_phone: v.public_phone || null,
      public_email: v.public_email || null, town: v.town, nation: v.nation, areas: v.areas.list, contact_name: v.contact_name, contact_email: v.contact_email,
      contact_phone: v.contact_phone || null, evidence: v.evidence, declarations: v.declarations, consent_wording: consentWording(), terms_version: TERMS_VERSION };
  }

  // A gentle limit in this tab (the real limits are on the server).
  var sent = [];
  function throttled() {
    var now = Date.now();
    if (sent.length >= 3) return "You have sent several applications already. If you need to change something, please email us and quote your reference.";
    if (sent.length && now - sent[sent.length - 1] < 30000) return "Please wait a few seconds before sending another application.";
    return "";
  }
  function post(p) {
    if (useTurnstile) return window.TRPages.workerPost(applyUrl, { p: p, turnstile_token: tsToken });
    return window.TRPages.supabasePost(cfg, "/rest/v1/rpc/directory_apply", { p: p });
  }

  var busy = false;
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (busy) return;
    $("fail").hidden = true;
    var v = read(), errs = validate(v);
    showSummary(errs);
    if (errs.length) return;
    var wait = throttled();
    if (wait) return fail(wait);
    busy = true; btn.disabled = true; btn.textContent = "Sending…"; form.setAttribute("aria-busy", "true");
    post(payload(v)).then(function (res) {
      return res.text().then(function (text) {
        var data = null; try { data = text ? JSON.parse(text) : null; } catch (err) { data = null; }
        if (res.ok) {
          var ref = typeof data === "string" ? data : "";
          sent.push(Date.now());
          form.reset(); showTypes(); form.hidden = true; $("summary").hidden = true;
          $("done-ref").textContent = ref || "(none)";
          $("done-msg").textContent = "We will email " + v.contact_email + " when we have checked it, or if we need anything else.";
          $("done").hidden = false; $("done").focus();
          return;
        }
        var code = data && typeof data.message === "string" ? data.message : "";
        if (res.status === 429 || code === "too_many_requests") fail("We have had a lot of applications from you or this connection just now. Please try again tomorrow, or email us.");
        else if (code === "already_applied") fail("We already have an application for this business from this email address. We will be in touch; please email us if something has changed.");
        else if (code === "no_breeders") showSummary([["business_name", "We never list breeders or anyone who sells puppies or kittens"]]);
        else if (code === "invalid_email") showSummary([["contact_email", "Enter email addresses in the right format, like name@example.com"]]);
        else if (code === "invalid_input") fail("Something in the form is not right. Check each answer (for example the postcode districts and the numbers) and try again.");
        else if (code === "turnstile_failed") fail("The spam check did not work. Please try again.");
        else fail("Sorry, we could not send your application just now (error " + res.status + "). Please try again later.");
      });
    }).catch(function () {
      fail("We could not reach our server. Check your connection and try again. Your application was not sent.");
    }).finally(function () {
      busy = false; btn.disabled = false; btn.textContent = "Send application"; form.removeAttribute("aria-busy");
      if (tsWidget !== null && window.turnstile) { try { window.turnstile.reset(tsWidget); } catch (err) { /* ignore */ } tsToken = ""; }
    });
  });
})();
