/* support.html: the published contact address and the "Report a concern" form.
   The form calls submit_concern (supabase/migrations/0005_admin.sql), which anyone may call and which is rate limited
   on the server. When config.js has both concernUrl and turnstileSiteKey, the form shows a Cloudflare Turnstile check
   and posts to concernUrl instead (a Worker or Edge Function that checks the token, then calls submit_concern).
   The concerns appear in the admin console (www/admin/, Concerns). Nothing is stored in the browser. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var raw = window.TR_CONFIG || {};
  var cfg = window.TRPages.config();
  var EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:.]{2,}$/;
  var CATS = { meetup: 1, person: 1, safeguarding: 1, animal_welfare: 1, content: 1, account: 1, privacy: 1, other: 1 };

  // The published support address (Apple guideline 1.2). Placeholder until the inbox is live.
  var support = typeof raw.supportEmail === "string" && EMAIL_RE.test(raw.supportEmail.trim()) ? raw.supportEmail.trim() : "";
  Array.prototype.forEach.call(document.querySelectorAll(".support-email"), function (a) {
    if (support) { a.href = "mailto:" + support; a.textContent = support; } else { a.removeAttribute("href"); a.textContent = "our support address (coming soon)"; }
  });

  var concernUrl = typeof raw.concernUrl === "string" && /^https:\/\/[^\s]+$/.test(raw.concernUrl.trim()) ? raw.concernUrl.trim() : "";
  var useTurnstile = !!(concernUrl && cfg.turnstileSiteKey);
  var form = $("concern"), btn = $("submit");
  if (!cfg.ready && !concernUrl) { $("closed").hidden = false; return; }
  form.hidden = false;

  // A link may fill in what the report is about: "Report a problem with this listing" in the app's verified provider
  // directory (features/directory.js) opens support.html?category=other&about=Directory listing D1234567: Name.
  // Only a known category and plain text up to 200 characters are taken; nothing is sent until the person sends it.
  try {
    var q = new URLSearchParams(location.search), qc = q.get("category"), qa = (q.get("about") || "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
    if (qc && CATS[qc]) $("category").value = qc;
    if (qa) $("about").value = qa;
  } catch (e) { /* an old browser: the form starts empty */ }

  var tsToken = "", tsWidget = null;
  if (useTurnstile) {
    $("ts-field").hidden = false;
    window.trTurnstileReady = function () {
      try {
        tsWidget = window.turnstile.render("#ts", {
          sitekey: cfg.turnstileSiteKey, action: "concern", theme: "auto",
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

  function showErr(name, msg) {
    var el = $(name + "-err"); if (!el) return;
    el.textContent = msg ? "Error: " + msg : ""; el.hidden = !msg;
    var target = $(name);
    if (target && name !== "ts") { if (msg) target.setAttribute("aria-invalid", "true"); else target.removeAttribute("aria-invalid"); }
  }
  function read() {
    return { category: $("category").value, about: $("about").value.trim().replace(/\s+/g, " "), details: $("details").value.trim(), email: $("email").value.trim().toLowerCase() };
  }
  function validate(v) {
    var errs = [];
    if (!CATS[v.category]) errs.push(["category", "Choose what it is about"]);
    if (v.details.length < 10) errs.push(["details", "Tell us what happened (at least 10 characters)"]);
    else if (v.details.length > 2000) errs.push(["details", "Please keep it to 2,000 characters or fewer"]);
    if (v.email && (v.email.length > 254 || !EMAIL_RE.test(v.email))) errs.push(["email", "Enter an email address in the right format, like name@example.com, or leave it empty"]);
    if (useTurnstile && !tsToken) errs.push(["ts", "Wait for the spam check to finish, then try again"]);
    return errs;
  }
  function showSummary(errs) {
    ["category", "details", "email", "ts"].forEach(function (n) { showErr(n, ""); });
    var list = $("summary-list"); list.textContent = "";
    if (!errs.length) { $("summary").hidden = true; return; }
    errs.forEach(function (e) {
      showErr(e[0], e[1]);
      var li = document.createElement("li"), a = document.createElement("a");
      a.href = "#" + e[0]; a.textContent = e[1];
      a.addEventListener("click", function (ev) { ev.preventDefault(); var t = $(e[0]); if (t) t.focus(); });
      li.appendChild(a); list.appendChild(li);
    });
    $("summary").hidden = false; $("summary").focus();
  }
  function fail(msg) { var f = $("fail"); f.textContent = msg; f.hidden = false; f.scrollIntoView({ block: "nearest" }); }

  // A gentle limit in this tab (the real limits are on the server): one report every 30 seconds, five per visit.
  var sent = [];
  function throttled() {
    var now = Date.now();
    if (sent.length >= 5) return "You have sent several reports already. If you need to add something, please email us.";
    if (sent.length && now - sent[sent.length - 1] < 30000) return "Please wait a few seconds before sending another report.";
    return "";
  }

  function post(v) {
    var body = { p_category: v.category, p_about: v.about || null, p_details: v.details, p_email: v.email || null };
    if (useTurnstile) {
      body.turnstile_token = tsToken;
      return fetch(concernUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "omit", cache: "no-store" });
    }
    return window.TRPages.supabasePost(cfg, "/rest/v1/rpc/submit_concern", body);
  }

  var busy = false;
  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (busy) return;
    $("fail").hidden = true;
    var v = read(), errs = validate(v);
    showSummary(errs);
    if (errs.length) return;
    var wait = throttled();
    if (wait) return fail(wait);
    busy = true; btn.disabled = true; btn.textContent = "Sending…"; form.setAttribute("aria-busy", "true");
    post(v).then(function (res) {
      return res.text().then(function (text) {
        var data = null; try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (res.ok) {
          var ref = typeof data === "string" ? data : data && typeof data.reference === "string" ? data.reference : "";
          sent.push(Date.now());
          form.reset(); form.hidden = true; $("summary").hidden = true;
          $("done-ref").textContent = ref || "(none)";
          $("done-msg").textContent = v.email ? "We will reply to " + v.email + ", usually within 24 hours." : "You did not give an email address, so we cannot reply, but we will still look into it.";
          $("done").hidden = false; $("done").focus();
          return;
        }
        var code = data && typeof data.message === "string" ? data.message : "";
        if (res.status === 429 || code === "too_many_reports" || code === "too_many_requests") fail("We have had a lot of reports from you or this connection just now. Please wait a while, or email us.");
        else if (code === "invalid_email") showSummary([["email", "Enter an email address in the right format, like name@example.com, or leave it empty"]]);
        else if (code === "turnstile_failed") fail("The spam check did not work. Please try again.");
        else fail("Sorry, we could not send your report just now (error " + res.status + "). Please try again, or email us.");
      });
    }).catch(function () {
      fail("We could not reach our server. Check your connection and try again, or email us. Your report was not sent.");
    }).finally(function () {
      busy = false; btn.disabled = false; btn.textContent = "Send report"; form.removeAttribute("aria-busy");
      if (tsWidget !== null && window.turnstile) { try { window.turnstile.reset(tsWidget); } catch (e) { /* ignore */ } tsToken = ""; }
    });
  });
  $("again").addEventListener("click", function () { $("done").hidden = true; form.hidden = false; $("category").focus(); });
})();
