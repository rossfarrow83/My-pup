/* back.html: the Kickstarter page. English only, like join.html.
   config.js settings:
     kickstarterUrl     the campaign's address. Set: a plain "Back us on Kickstarter" link, and no sign-up.
                        Empty: "Launching on Kickstarter during our pilot" and the "Tell me when it launches" sign-up.
     kickstarterLaunch  the launch date (ISO, like "2027-03-01"). Set: the date is shown. Empty: no date.
   The sign-up is the waitlist (the email Worker's /forms/waitlist, as join.html uses it) with source "kickstarter".
   It is on only when waitlistUrl and turnstileSiteKey are both set; otherwise nothing is sent from this page and it
   offers the support email address instead. The funding goal and reward tiers come from data/backers.json. With the
   backers flag on, campaign updates and stretch goals from data/campaign-updates.json are shown too.
   Nothing is stored in the browser. */
(function () {
  "use strict";
  // The sentence next to the marketing box, sent as consent_wording: the same as join.html, so the record reads the same.
  var CONSENT = "Yes, send me occasional emails with news, tips and offers from Pawprentice. I can unsubscribe at any time.";
  var EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:.]{2,}$/;
  var $ = function (id) { return document.getElementById(id); };
  var raw = window.TR_CONFIG || {};
  var cfg = window.TRPages.config();
  var EMAILS = !!(raw.flags && raw.flags.emails === true);
  var str = function (v) { return typeof v === "string" ? v.trim() : ""; };
  var ksUrl = str(raw.kickstarterUrl);
  if (!/^https:\/\/[^\s"<>]+$/.test(ksUrl)) ksUrl = "";
  var ksLaunch = str(raw.kickstarterLaunch);
  var launchText = /^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(ksLaunch) ? window.TRPages.ukDate(ksLaunch) : "";
  var pounds = function (n) { return "£" + Number(n).toLocaleString("en-GB"); };

  /* ---------- The call to action ---------- */
  var launched = launchText && new Date(ksLaunch).getTime() <= Date.now();
  if (ksUrl) {
    $("cta-soon").hidden = true;
    $("cta-live").hidden = false;
    $("ks-link").href = ksUrl;
    if (launchText) { var l = document.querySelector("#cta-live .launch"); l.textContent = (launched ? "Launched on " : "Launching on ") + launchText + "."; l.hidden = false; }
  } else if (launchText) {
    $("cta-soon-h").textContent = "Launching on Kickstarter on " + launchText;
  }

  /* ---------- Pause the loop (WCAG 2.2.2); a still for people who asked for less motion ---------- */
  var img = $("loop"), motion = $("motion"), source = img.parentNode.querySelector("source");
  if (source) source.parentNode.removeChild(source); // from here on the script chooses, so Pause works too
  var paused = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  function showMotion() {
    img.src = paused ? img.getAttribute("data-still") : img.getAttribute("data-loop");
    motion.textContent = paused ? "Play the animation" : "Pause the animation";
  }
  motion.addEventListener("click", function () { paused = !paused; showMotion(); });
  showMotion();
  motion.hidden = false;

  /* ---------- Goal and reward tiers (data/backers.json) ---------- */
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function placeholder(parent, text) {
    // "[month year]" is the owner's placeholder: show it marked, like the legal pages do.
    if (/^\[[^[\]]+\]$/.test(text)) parent.appendChild(el("span", "ph", text)); else parent.appendChild(document.createTextNode(text));
  }
  fetch("data/backers.json", { cache: "no-cache", credentials: "same-origin" }).then(function (r) {
    return r.ok ? r.json() : Promise.reject(r.status);
  }).then(function (d) {
    if (typeof d.goal === "number" && d.goal > 0) {
      Array.prototype.forEach.call(document.querySelectorAll(".goal"), function (g) {
        g.textContent = "Our goal is " + pounds(d.goal) + ". Kickstarter is all-or-nothing: if we do not reach it, nobody is charged.";
        g.hidden = false;
      });
      Array.prototype.forEach.call(document.querySelectorAll(".goal-amount"), function (g) { g.textContent = " of " + pounds(d.goal); });
    }
    var list = $("tiers");
    (d.items || []).forEach(function (t) {
      if (!t || typeof t.name !== "string" || typeof t.price !== "number") return;
      var li = el("li", "card tier"); li.id = "tier-" + String(t.id).replace(/[^\w-]/g, "");
      li.appendChild(el("h3", "", t.name));
      var price = el("p", "price");
      price.appendChild(el("span", "amount", pounds(t.price)));
      if (typeof t.normally === "number") price.appendChild(el("span", "was", (t.normallyFrom ? "normally from " : "normally ") + pounds(t.normally)));
      li.appendChild(price);
      var gets = el("ul", "gets");
      (Array.isArray(t.gets) ? t.gets : []).forEach(function (g) { gets.appendChild(el("li", "", String(g))); });
      li.appendChild(gets);
      if (typeof t.limit === "number") li.appendChild(el("p", "limit", "Limited to " + t.limit.toLocaleString("en-GB") + " backers"));
      var del = el("p", "small delivery", "Estimated delivery: ");
      placeholder(del, typeof t.delivery === "string" && t.delivery ? t.delivery : "[month year]");
      li.appendChild(del);
      list.appendChild(li);
    });
  }).catch(function () { $("tiers-fail").hidden = false; });

  /* ---------- Campaign updates and stretch goals (the backers flag; js/pages.js) ---------- */
  window.TRPages.campaignUpdates($("updates"));

  /* ---------- "Tell me when it launches" ---------- */
  if (ksUrl) return;
  var support = EMAIL_RE.test(str(raw.supportEmail)) ? str(raw.supportEmail) : "";
  if (!cfg.waitlistUrl) {
    $("closed").hidden = false;
    if (support) {
      var a = $("support-link");
      a.href = "mailto:" + support + "?subject=" + encodeURIComponent("Tell me when the Kickstarter launches");
      a.textContent = support;
    } else { $("closed-mail").hidden = true; $("closed-later").hidden = false; }
    return;
  }

  var form = $("notify"), btn = $("submit");
  var tsToken = "", tsWidget = null;
  $("marketing-text").textContent = CONSENT;
  form.hidden = false;

  // Cloudflare Turnstile: the Worker checks the token before it saves anything ("waitlist" action, as join.html).
  $("ts-field").hidden = false;
  window.trTurnstileReady = function () {
    try {
      tsWidget = window.turnstile.render("#ts", {
        sitekey: cfg.turnstileSiteKey, action: "waitlist", theme: "auto",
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

  function showErr(name, msg) {
    var e = $(name + "-err"); if (!e) return;
    e.textContent = msg ? "Error: " + msg : ""; e.hidden = !msg;
    var target = $(name);
    if (target && name !== "ts") { if (msg) target.setAttribute("aria-invalid", "true"); else target.removeAttribute("aria-invalid"); }
  }

  function read() {
    return {
      email: $("email").value.trim().toLowerCase(),
      first_name: $("first_name").value.trim().replace(/\s+/g, " "),
      adult: $("adult").checked,
      marketing: $("marketing").checked
    };
  }

  function validate(v) {
    var errs = [];
    if (!v.email) errs.push(["email", "Enter your email address"]);
    else if (v.email.length > 254 || !EMAIL_RE.test(v.email)) errs.push(["email", "Enter an email address in the right format, like name@example.com"]);
    if (v.first_name.length > 40) errs.push(["first_name", "First name must be 40 characters or fewer"]);
    else if (/[<>{}\\/@]|https?:/i.test(v.first_name)) errs.push(["first_name", "First name must only include letters, spaces, hyphens and apostrophes"]);
    if (!v.adult) errs.push(["adult", "You must be 18 or over to sign up"]);
    if (!tsToken) errs.push(["ts", "Wait for the spam check to finish, then try again"]);
    return errs;
  }

  function showSummary(errs) {
    ["email", "first_name", "adult", "ts"].forEach(function (n) { showErr(n, ""); });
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

  function fail(msg) { var f = $("fail"); f.textContent = msg; f.hidden = false; }

  var busy = false;
  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (busy) return;
    $("fail").hidden = true;
    var v = read(), errs = validate(v);
    showSummary(errs);
    if (errs.length) return;
    var body = { email: v.email, marketing_consent: v.marketing, consent_wording: CONSENT, source: "kickstarter", turnstile_token: tsToken };
    if (v.first_name) body.first_name = v.first_name;
    busy = true; btn.disabled = true; btn.textContent = "Sending…"; form.setAttribute("aria-busy", "true");
    window.TRPages.workerPost(cfg.waitlistUrl, body).then(function (res) {
      // 409 would only come from a unique rule; treat it as success so the form does not reveal who has signed up.
      if (res.ok || res.status === 409) {
        var hi = v.first_name ? "Thanks, " + v.first_name + ". " : "Thanks. ";
        form.hidden = true; $("summary").hidden = true;
        $("done-msg").textContent = EMAILS
          ? hi + "We have sent an email to " + v.email + ". Press the button in it to confirm: we will not email you again until you do."
          : hi + "We will email " + v.email + " when the Kickstarter campaign launches" + (v.marketing ? ", and now and then with news and tips." : ".");
        $("done").hidden = false; $("done").focus();
        return;
      }
      if (res.status === 403) fail("The spam check did not work. Please wait for it to finish again, then press the button. Your details were not saved.");
      else if (res.status === 429) fail("Too many sign-ups from this connection just now. Please wait a few minutes and try again.");
      else fail("Sorry, we could not sign you up just now (error " + res.status + "). Your details were not saved. Please try again later.");
    }).catch(function () {
      fail("We could not reach our server. Check your connection and try again. Your details were not saved.");
    }).finally(function () {
      busy = false; btn.disabled = false; btn.textContent = "Tell me when it launches"; form.removeAttribute("aria-busy");
      if (tsWidget !== null && window.turnstile && !form.hidden) { try { window.turnstile.reset(tsWidget); } catch (e) { /* ignore */ } tsToken = ""; }
      if (!$("fail").hidden) $("fail").scrollIntoView({ block: "nearest" });
    });
  });
})();
