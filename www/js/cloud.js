/* Pawprentice accounts and sync (Supabase).

   What this file does
   - Adds optional accounts (email magic link), saves progress online, shares households and issues
     certificates that anyone can check.
   - It is OFF until supabaseUrl and supabaseAnonKey are filled in www/config.js. While off, every
     function below does nothing and the app keeps working offline exactly as before.

   How to use it (for the developer wiring it in)
   - Load order: config.js, then js/cloud.js, then the app. vendor/supabase.js is fetched by init() when a page has
     not loaded it already (the app's index.html does not, so the first screen does not wait for it).
   - Everything hangs off window.TRCloud. Every function returns a Promise that never rejects:
       success  -> { ok: true, ...data }
       problem  -> { ok: false, error: { code: "offline", message: "A sentence you can show people." } }
     So the app can always do:  const r = await TRCloud.x(); if (!r.ok) showMessage(r.error.message);
   - user() and onChange() are ordinary (not async) and never throw either.

   Privacy
   - Nothing here writes to the console. Error objects carry a short code and a friendly sentence,
     never an email address, name or the server's raw message.
   - Progress is sent with hand-over links removed (any field called "away", and any text that is a
     "#take=" link), because those links contain a copy of the puppy trial meant for one other phone.

   Puppy prep circles (meet-ups) use supabase/migrations/0002_community.sql. Attendees appear by first
   name only, and only to people who have joined the same meet-up.

   Database side: supabase/migrations/0001_init.sql. Set-up steps: supabase/README.md. */
(function () {
  "use strict";

  var cfg = window.TR_CONFIG || {};
  var enabled = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);

  // localStorage keys. The app itself saves under "trialrun.v1"; this file never overwrites that.
  var BACKUP_KEY = "trialrun.v1.backup";      // the copy that lost a merge, kept so nothing is ever lost
  var CHANGED_KEY = "trialrun.v1.changedAt";  // when progress last changed on this device
  var AUTH_KEY = "trialrun.auth";             // where supabase-js keeps the sign-in session

  var PUSH_DELAY = 3000;   // wait for 3 quiet seconds before uploading progress...
  var PUSH_MAX_WAIT = 15000; // ...but never hold changes back for more than 15 seconds
  var TIMEOUT = 15000;     // give up on a request after 15 seconds

  // The wording for each error code. In the app these come from content/<locale>/strings.json (cloud.error.<code>)
  // through window.TRI18n; the English here is the fallback (and what the Node tests see).
  function message(code) {
    var i = window.TRI18n, k = "cloud.error." + code;
    return i && i.has(k) ? i.t(k) : MESSAGES[code];
  }

  var MESSAGES = {
    disabled: "Accounts are not switched on in this version.",
    library_missing: "Sign-in did not load. Check your connection and reload the page.",
    offline: "You seem to be offline. Your progress is still saved on this device.",
    network: "We could not reach the server. Your progress is still saved on this device.",
    server: "The server had a problem. Please try again in a few minutes. Your progress is still saved on this device.",
    signed_out: "Please sign in first.",
    session_expired: "Your sign-in has expired. Please sign in again.",
    invalid_email: "That email address does not look right.",
    too_many_requests: "Too many tries. Please wait a minute and try again.",
    link_expired: "That sign-in link has expired or was already used. Ask for a new one.",
    link_other_browser: "Open the sign-in link in the same browser you asked for it from, or ask for a new link here.",
    invalid_code: "That code is not right, or it has expired. Ask for a new one.",
    invite_invalid: "That invite code was not found. Check it and try again.",
    invite_expired: "That invite has expired. Ask for a new one.",
    invite_used: "That invite has already been used. Ask for a new one.",
    household_full: "That household is already full.",
    too_many_households: "You are already in as many households as allowed.",
    not_household_owner: "Only the person who set up the household can invite people.",
    name_required: "Add your first name first.",
    too_many_certificates: "You have issued as many certificates as allowed.",
    not_signed_in: "Please sign in first.",
    invalid_input: "Something in that form is not right. Check it and try again.",
    storage_full: "This device's storage is full, so we kept the progress on this device and did not download your account's copy.",
    not_allowed: "That is not allowed.",
    adult_required: "Puppy prep circles are for adults. Confirm you are 18 or over first.",
    area_required: "Add your area first: a postcode district, like EH6, or a town.",
    conduct_required: "Please read and accept the organiser code of conduct first.",
    contact_details: "Please take out phone numbers, email addresses, links and exact addresses. Use the name of a public place instead.",
    bad_time: "Pick a time at least an hour from now and within the next 60 days.",
    too_many_meetups: "You can set up 3 meet-ups a week. Please try again in a few days.",
    meetup_not_found: "That meet-up was not found. It may have been removed.",
    meetup_closed: "That meet-up has been cancelled.",
    meetup_full: "That meet-up is full.",
    too_many_joins: "You have joined 10 upcoming meet-ups, which is the most allowed.",
    organiser_cannot_leave: "You are the organiser. Cancel the meet-up instead.",
    too_many_reports: "You have sent a lot of reports today. Please try again tomorrow.",
    objectionable: "Please take out the offensive or unsuitable words and try again.",
    name_not_allowed: "Please use your real first name for meet-ups.",
    meetups_suspended: "Your use of meet-ups is paused after a report. We have emailed you about it. To appeal, use the contact page.",
    org_pending: "This organisation is still being checked by Pawprentice, so its invite links do not open yet.",
    org_rejected: "This organisation could not be verified, so it cannot invite people. Contact Pawprentice if you think this is wrong.",
    invite_revoked: "That invite was cancelled by the organisation that sent it.",
    too_many_invites: "That is a lot of invites in a short time. Please wait an hour and try again.",
    plan_limit: "Your plan's invites for this year are used up. See Plan to change it.",
    plan_lapsed: "Your plan has ended, so new invites are paused. See Plan to renew it.",
    seat_limit: "Your plan has no free staff seats. Remove a colleague or change your plan first.",
    not_partner_member: "You are not a member of that organisation.",
    not_partner_owner: "Only an owner of the organisation can do that.",
    last_owner: "You are the only owner. Invite another owner before you leave.",
    too_many_orgs: "You can own up to 3 organisations.",
    too_many_cohorts: "You have joined as many organisations' groups as allowed.",
    consent_required: "Please read what would be shared and choose again.",
    email_consent: "Only add an email address if the person has agreed to give it. Tick the box to confirm, or leave the email out.",
    colour_contrast: "That colour is too light for white text. Pick a darker one.",
    too_many_attempts: "That is a lot of tries at the test in a short time. Please wait an hour and try again.",
    attempt_expired: "The time for that test ran out, so it was not marked. Start it again.",
    attempt_closed: "Those answers have already been marked.",
    attempt_not_found: "That test was not found. Start it again.",
    invalid_answers: "Something in those answers is not right. Start the test again.",
    marking_unavailable: "The test cannot be marked online at the moment. You can still practise.",
    server_marking_required: "Take the theory questions online first, signed in. Your certificate needs a result marked by the server.",
    pilot_code_invalid: "That pilot code did not work. Check it, or ask the person who gave it to you for a new one.",
    pilot_already_joined: "You are already in another pilot group. Leave it in Me first, then try the code again.",
    pilot_too_many_tries: "That is a lot of codes in a short time. Please wait an hour and try again.",
    // Meet-ups, second version (0030_meetups2.sql)
    venue_address: "That looks like a home or street address. Use the name of a public place, like a café, library, community hall or park entrance.",
    venue_type_required: "Choose what kind of public place it is.",
    town_required: "Add the town, so people can find the place on a map.",
    too_long: "That is longer than meet-ups can be. Make it shorter.",
    outside_daylight: "Meet-ups are in daylight hours. Pick a time that starts and ends within them.",
    organiser_not_verified: "Before your first meet-up, complete the organiser step.",
    too_many_upcoming: "You already have as many upcoming meet-ups as allowed. Set up another after one has happened.",
    too_many_cancellations: "You have cancelled several meet-ups recently, so you cannot set up a new one for now.",
    waitlist_full: "That meet-up's waiting list is full.",
    account_too_new: "Your account is too new to organise meet-ups yet. Try again in a few days.",
    road_stops_required: "Finish the first stops on your Road first.",
    checkin_too_early: "You can answer once the meet-up has finished.",
    checkin_closed: "It is too late to answer for that meet-up. You can still report a problem from the meet-up or the contact page.",
    already_checked_in: "You have already answered for that meet-up. Thank you.",
    unknown:"Something went wrong. Your progress is still saved on this device."
  };

  var client = null;          // the Supabase client, once init() has run
  var currentUser = null;     // the raw Supabase user, or null
  var listeners = [];         // onChange callbacks
  var initPromise = null;
  /* The Supabase library (vendor/supabase.js, next to this file's folder), loaded once on the first init(). */
  var libUrl = (function () { try { return new URL("../vendor/supabase.js", document.currentScript.src).href; } catch (e) { return "vendor/supabase.js"; } })();
  var libLoading = null;
  function loadLib() {
    if (window.supabase) return Promise.resolve(window.supabase);
    if (!libLoading) libLoading = new Promise(function (resolve) {
      try {
        var s = document.createElement("script");
        s.src = libUrl; s.async = true;
        s.onload = function () { resolve(window.supabase || null); };
        s.onerror = function () { libLoading = null; resolve(null); };   // tried again on the next init()
        document.head.appendChild(s);
      } catch (e) { libLoading = null; resolve(null); }   // no page to add it to
    });
    return libLoading;
  }

  var pending = null;         // progress waiting to upload: { state, waiters: [resolve, ...] }
  var pushTimer = null;
  var firstQueuedAt = null;  // when the oldest waiting change was queued
  var uploading = Promise.resolve();

  /* ---------- Small helpers ---------- */

  function fail(code) {
    if (!MESSAGES[code]) code = "unknown";
    return { ok: false, error: { code: code, message: message(code) } };
  }

  function isOffline() {
    return !!(window.navigator && window.navigator.onLine === false);
  }

  // Turns any error from Supabase, the network or the database into one of the codes above.
  // httpStatus: the response's status where the error itself does not carry one (the database's answers: { error,
  // status }). "server" is the service answering with a 5xx (it was reached, but had a problem); "network" is not
  // reaching it at all (no connection, a timeout, the request failing on the way).
  function classify(err, httpStatus) {
    if (!err) return "unknown";
    if (isOffline()) return "offline";
    var msg = String(err.message || err.error_description || err.msg || "").trim();
    var code = String(err.code || err.error_code || "");
    var status = Number(err.status || err.statusCode || httpStatus || 0);
    if (Object.prototype.hasOwnProperty.call(MESSAGES, msg)) return msg;   // our own database errors, e.g. "invite_used"
    if (status >= 500 && status <= 599) return "server";
    if (err.name === "AbortError" || err.name === "AuthRetryableFetchError" ||
        /failed to fetch|networkerror|load failed|fetch failed|network request failed|timed? ?out/i.test(msg)) return "network";
    if (status === 429 || /rate limit|security purposes|too many/i.test(msg) || /rate_limit/.test(code)) return "too_many_requests";
    if (code === "otp_expired" || /token has expired|otp.*(expired|invalid)|invalid.*otp/i.test(msg)) return "invalid_code";
    if (/code verifier|pkce/i.test(msg)) return "link_other_browser";
    if (code === "email_address_invalid" || /invalid.*email|email.*invalid|unable to validate email/i.test(msg)) return "invalid_email";
    if (status === 401 || code === "PGRST301" || code === "PGRST303" || /jwt/i.test(msg)) return "session_expired";
    if (code === "42501" || status === 403) return "not_allowed";
    if (code === "23514" || code === "22001" || code === "22P02" || code === "23502") return "invalid_input";
    return "unknown";
  }

  // Short text, trimmed, or null when empty.
  function clip(value, max) {
    if (value == null) return null;
    var s = String(value).trim().slice(0, max);
    return s || null;
  }

  function validEmail(email) {
    return typeof email === "string" && email.trim().length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  }

  function normaliseCode(code) {
    return String(code == null ? "" : code).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 32);
  }

  function store(key, value) {
    try { window.localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }
  function read(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }
  function forget(key) {
    try { window.localStorage.removeItem(key); } catch (e) { /* nothing stored */ }
  }

  // The public address used in invite and certificate links: siteUrl from config.js, or this page.
  function siteBase() {
    var loc = window.location || {};
    return cfg.siteUrl || ((loc.origin || "") + (loc.pathname || "/"));
  }
  // The folder the site lives in, e.g. "https://example.github.io/My-pup/", for links to verify.html.
  function siteFolder() {
    return siteBase().replace(/[?#].*$/, "").replace(/[^/]*$/, "");
  }

  // Where the magic link should bring people back to. On the website: the page they are on, so the link
  // works on localhost, previews and every domain (each must be in Supabase's Redirect URLs list).
  // In the native app the page address is not a web address, so use the public site instead.
  function redirectUrl() {
    var loc = window.location || {};
    var web = /^https?:$/.test(loc.protocol || "") && !window.Capacitor;
    return web ? loc.origin + loc.pathname : (cfg.siteUrl || ((loc.origin || "") + (loc.pathname || "/")));
  }

  function summary(u) {
    return u ? { id: u.id, email: u.email || null } : null;
  }

  // A copy of the progress object that is safe to upload: plain JSON, with hand-over links removed.
  var HANDOVER_LINK = /[#?&]take=/;
  var DROP = {};
  function scrub(value, depth) {
    if (depth > 60) throw new Error("too deep");
    if (typeof value === "string") return HANDOVER_LINK.test(value) ? DROP : value;
    if (Array.isArray(value)) {
      var arr = [];
      for (var i = 0; i < value.length; i++) { var x = scrub(value[i], depth + 1); if (x !== DROP) arr.push(x); }
      return arr;
    }
    if (value && typeof value === "object") {
      var out = {};
      for (var k in value) {
        if (!Object.prototype.hasOwnProperty.call(value, k) || k === "away") continue;
        var y = scrub(value[k], depth + 1);
        if (y !== DROP) out[k] = y;
      }
      return out;
    }
    return value;
  }
  function cleanState(state) {
    // The JSON round trip drops functions and undefined, and fails on loops (caught by the caller).
    var out = scrub(JSON.parse(JSON.stringify(state)), 0);
    // The local-help area is promised to stay on this phone ("Saved on this phone only"), so it is never uploaded.
    if (out && out.local && typeof out.local === "object" && "area" in out.local) delete out.local.area;
    return out;
  }

  // Same content? Compares with keys sorted, because the database may store keys in another order.
  function stable(value) {
    if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
    if (value && typeof value === "object") {
      return "{" + Object.keys(value).sort().map(function (k) { return JSON.stringify(k) + ":" + stable(value[k]); }).join(",") + "}";
    }
    return JSON.stringify(value);
  }

  // A fetch that gives up after TIMEOUT, so a bad connection never leaves a button spinning forever. Every Supabase
  // request goes through it, so this is where the app's text leaves for the database: the word joiner and no-break
  // space the content loader adds for the screen are taken out of the body (window.TRPlainText, core/i18n.js).
  function timedFetch(input, init) {
    var f = window.fetch.bind(window);
    if (init && typeof init.body === "string" && typeof window.TRPlainText === "function") init = Object.assign({}, init, { body: window.TRPlainText(init.body) });
    if (typeof AbortController === "undefined") return f(input, init);
    var ctl = new AbortController();
    var opts = Object.assign({}, init || {});
    if (opts.signal) {
      if (opts.signal.aborted) ctl.abort();
      else opts.signal.addEventListener("abort", function () { ctl.abort(); });
    }
    opts.signal = ctl.signal;
    var timer = setTimeout(function () { ctl.abort(); }, TIMEOUT);
    return f(input, opts).then(function (res) { clearTimeout(timer); return res; },
      function (err) { clearTimeout(timer); throw err; });
  }

  function notify(event) {
    var u = summary(currentUser);
    listeners.slice().forEach(function (cb) {
      // Run outside Supabase's own callback: calling Supabase from inside it can stall sign-in.
      setTimeout(function () { try { cb(u, event); } catch (e) { /* a broken listener must not break sign-in */ } }, 0);
    });
  }

  function setUser(u, event) {
    var before = currentUser ? currentUser.id : null;
    currentUser = u || null;
    var after = currentUser ? currentUser.id : null;
    if (before && before !== after) dropPending();   // never upload one person's progress into another's account
    if (before !== after) notify(event || (after ? "SIGNED_IN" : "SIGNED_OUT"));
    if (after && before !== after && event === "SIGNED_IN") queueEmail("welcome");   // emails flag only; once per account
  }

  function dropPending() {
    clearTimeout(pushTimer); pushTimer = null; firstQueuedAt = null;
    var dropped = pending; pending = null;
    if (dropped) dropped.waiters.forEach(function (resolve) { resolve(fail("signed_out")); });
  }

  // Removes sign-in leftovers from the address bar (keeping the app's own #route), and reports why a
  // magic link did not work:
  // - Supabase adds ?error=...&error_description=... when a link has expired or was already used;
  // - a ?code=... that is still there after start-up means the link was opened in a different browser
  //   from the one that asked for it, so it cannot be used here (PKCE sign-in).
  function tidyAddress(checkCode) {
    var loc = window.location;
    if (!loc || typeof URL === "undefined") return null;
    var found = null;
    try {
      var url = new URL(loc.href);
      var hash = new URLSearchParams((url.hash || "").replace(/^#/, ""));
      var keys = ["error", "error_code", "error_description"];
      var inQuery = keys.some(function (k) { return url.searchParams.has(k); });
      var inHash = keys.some(function (k) { return hash.has(k); });
      if (inQuery || inHash) {
        found = "link_expired";
        keys.forEach(function (k) { url.searchParams.delete(k); });
        if (inHash) url.hash = "";
      }
      if (checkCode && url.searchParams.has("code")) {
        found = found || "link_other_browser";
        url.searchParams.delete("code");
        url.searchParams.delete("sb_flow_id");
      }
      if (url.toString() !== loc.href && window.history && window.history.replaceState) {
        window.history.replaceState(window.history.state, "", url.toString());
      }
    } catch (e) { /* old browser: leave the address alone */ }
    return found;
  }

  /* ---------- Start-up ---------- */

  // Creates the Supabase client, restores a saved sign-in, and finishes a magic-link sign-in if the page
  // was opened from one. Safe to call more than once. Resolves to { ok, user, linkError?, signedInFromLink? }.
  function init() {
    if (!enabled) return Promise.resolve(fail("disabled"));
    if (initPromise) return initPromise;
    initPromise = (async function () {
      var lib = await loadLib();   // vendor/supabase.js
      if (!lib || typeof lib.createClient !== "function") { initPromise = null; return fail("library_missing"); }
      var linkError = null;
      var fromLink = false;
      if (!client) {   // create the client only once, even if a later step fails and init() is retried
        linkError = tidyAddress(false);
        fromLink = /[?&]code=/.test((window.location && window.location.search) || "");
        client = lib.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
          auth: {
            flowType: "pkce",            // the magic link comes back as ?code=..., which leaves the app's #routes alone
            detectSessionInUrl: true,    // finish the sign-in automatically when the page opens from the link
            persistSession: true,
            autoRefreshToken: true,
            storageKey: AUTH_KEY
          },
          global: { fetch: timedFetch }
        });
        client.auth.onAuthStateChange(function (event, session) { setUser(session && session.user, event); });
      }
      if (typeof client.auth.initialize === "function") {
        var started = await client.auth.initialize();
        // A failure here only matters when the page was opened from a sign-in link.
        if (fromLink && started && started.error && !linkError) {
          var c = classify(started.error);
          linkError = c === "link_other_browser" || c === "network" || c === "server" || c === "offline" ? c : "link_expired";
        }
      }
      var got = await client.auth.getSession();
      setUser(got && got.data && got.data.session ? got.data.session.user : null, "INITIAL_SESSION");
      var leftover = tidyAddress(true);   // after Supabase has used (and removed) any valid ?code=
      linkError = linkError || leftover;
      var result = { ok: true, user: summary(currentUser) };
      if (linkError) result.linkError = fail(linkError).error;
      if (fromLink && currentUser && !linkError) result.signedInFromLink = true;   // a new sign-in, not one kept from before
      if (currentUser && pending && !pushTimer) schedulePush();
      return result;
    })().catch(function (e) {
      initPromise = null;   // let a later call try again, e.g. once back online
      return fail(classify(e));
    });
    return initPromise;
  }

  // Wraps every public function: off when disabled, waits for init(), checks sign-in and connection,
  // and turns anything unexpected into a friendly error instead of throwing.
  function guarded(body, needs) {
    needs = needs || {};
    return function () {
      var args = arguments;
      if (!enabled) return Promise.resolve(fail("disabled"));
      return init().then(function (started) {
        if (!client) return started && !started.ok ? started : fail("library_missing");
        if (needs.user && !currentUser) return fail("signed_out");
        if (needs.network !== false && isOffline()) return fail("offline");
        return body.apply(null, args);
      }).catch(function (e) { return fail(classify(e)); });
    };
  }

  /* ---------- Sign-in ---------- */

  // Emails a magic link (and, if the email template includes it, a six-digit code).
  var signIn = guarded(async function (email) {
    if (!validEmail(email)) return fail("invalid_email");
    var res = await client.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: redirectUrl(), shouldCreateUser: true }
    });
    if (res && res.error) return fail(classify(res.error, res.status));
    return { ok: true };
  });

  // For the native app, where the link opens in Safari: sign in with the code from the same email.
  var verifyCode = guarded(async function (email, code) {
    if (!validEmail(email)) return fail("invalid_email");
    var token = String(code == null ? "" : code).replace(/\s/g, "");
    if (!/^\d{6,10}$/.test(token)) return fail("invalid_code");
    var res = await client.auth.verifyOtp({ email: email.trim(), token: token, type: "email" });
    if (res && res.error) { var c = classify(res.error, res.status); return fail(c === "unknown" || c === "not_allowed" ? "invalid_code" : c); }
    if (res && res.data && res.data.user) setUser(res.data.user, "SIGNED_IN");
    return { ok: true, user: summary(currentUser) };
  });

  // Signs in with a one-time token hash from our own server instead of an email: used only for the App Review demo
  // account (features/store/review.js, reviewerDemo flag; worker/email /review/sign-in). type: "magiclink" or "signup".
  var signInWithTokenHash = guarded(async function (tokenHash, type) {
    var th = String(tokenHash == null ? "" : tokenHash);
    if (!/^[A-Za-z0-9_-]{10,200}$/.test(th) || (type !== "magiclink" && type !== "signup")) return fail("invalid_code");
    var res = await client.auth.verifyOtp({ token_hash: th, type: type });
    if (res && res.error) { var c = classify(res.error, res.status); return fail(c === "unknown" || c === "not_allowed" ? "invalid_code" : c); }
    if (res && res.data && res.data.user) setUser(res.data.user, "SIGNED_IN");
    return { ok: true, user: summary(currentUser) };
  });

  // Signs out on this device only. Uploads any waiting progress first. Progress on the device is kept.
  var signOut = guarded(async function () {
    if (pending) await flushPush();
    var res = await client.auth.signOut({ scope: "local" });
    if (res && res.error) return fail(classify(res.error, res.status));
    setUser(null, "SIGNED_OUT");
    return { ok: true };
  }, { network: false });

  function user() {
    try { return summary(currentUser); } catch (e) { return null; }
  }

  // Calls cb(user, event) whenever someone signs in or out. Returns a function that stops it.
  function onChange(cb) {
    if (typeof cb !== "function") return function () {};
    listeners.push(cb);
    return function () { listeners = listeners.filter(function (x) { return x !== cb; }); };
  }

  /* ---------- Profile and consent ---------- */

  var saveProfile = guarded(async function (p) {
    p = p || {};
    if (typeof p.adult_confirmed !== "boolean") return fail("invalid_input");
    var row = {
      id: currentUser.id,
      first_name: clip(p.first_name, 40),
      nation: clip(p.nation, 20),
      plans_when: clip(p.plans_when, 40),
      adult_confirmed: p.adult_confirmed
    };
    var res = await client.from("profiles").upsert(row, { onConflict: "id" });
    if (res && res.error) return fail(classify(res.error, res.status));
    return { ok: true };
  }, { user: true });

  // kind: "marketing", "terms" or "privacy". wording: the exact sentence the person agreed to.
  // To withdraw consent, record the same kind again with granted = false.
  var recordConsent = guarded(async function (kind, granted, wording) {
    if (["marketing", "terms", "privacy", "ai_helper"].indexOf(kind) < 0 || typeof granted !== "boolean") return fail("invalid_input");
    var text = clip(wording, 2000);
    if (!text) return fail("invalid_input");
    var res = await client.from("consents").insert({ user_id: currentUser.id, kind: kind, granted: granted, wording: text });
    if (res && res.error) return fail(classify(res.error, res.status));
    return { ok: true };
  }, { user: true });

  /* ---------- Progress sync ---------- */

  function markLocalChange() { store(CHANGED_KEY, new Date().toISOString()); }

  function schedulePush() {
    if (firstQueuedAt === null) firstQueuedAt = Date.now();
    var wait = Math.max(0, Math.min(PUSH_DELAY, firstQueuedAt + PUSH_MAX_WAIT - Date.now()));
    clearTimeout(pushTimer);
    pushTimer = setTimeout(flushPush, wait);
  }

  async function uploadNow(state) {
    try {
      var started = await init();
      if (!client) return started && !started.ok ? started : fail("library_missing");
      if (!currentUser) return fail("signed_out");
      if (isOffline()) return fail("offline");
      var res = await client.from("progress")
        .upsert({ user_id: currentUser.id, state: state, client_version: typeof state.v === "number" ? state.v : null }, { onConflict: "user_id" })
        .select("updated_at")
        .single();
      if (res && res.error) return fail(classify(res.error, res.status));
      return { ok: true, updated_at: res && res.data ? res.data.updated_at : null };
    } catch (e) {
      return fail(classify(e));
    }
  }

  // Sends whatever is waiting now, instead of after the 3-second pause.
  async function flushPush() {
    clearTimeout(pushTimer); pushTimer = null; firstQueuedAt = null;
    var job = pending; pending = null;
    if (!job) return { ok: true };
    // One upload at a time, in order, so an older copy can never land after a newer one.
    var run = uploading.then(function () { return uploadNow(job.state); });
    uploading = run.catch(function () {});
    var result = await run;
    // No connection, or the server had a problem: keep the latest copy and try again when the device is back online.
    if (!result.ok && (result.error.code === "offline" || result.error.code === "network" || result.error.code === "server") && !pending) {
      pending = { state: job.state, waiters: [] };
    }
    job.waiters.forEach(function (resolve) { resolve(result); });
    return result;
  }

  // Call this every time the app saves (from save()). Uploads after 3 quiet seconds. Resolves when the
  // upload has happened (or failed), with { ok, updated_at } or a friendly error.
  function pushProgress(stateObj) {
    if (!enabled) return Promise.resolve(fail("disabled"));
    var state;
    try { state = cleanState(stateObj); } catch (e) { return Promise.resolve(fail("invalid_input")); }
    if (!state || typeof state !== "object" || Array.isArray(state)) return Promise.resolve(fail("invalid_input"));
    markLocalChange();
    return new Promise(function (resolve) {
      if (!pending) pending = { state: null, waiters: [] };
      pending.state = state;
      pending.waiters.push(resolve);
      schedulePush();
    });
  }

  // The copy saved in the account: { ok: true, state, updated_at }. state is null if there is none yet.
  var pullProgress = guarded(async function () {
    var res = await client.from("progress").select("state, updated_at").eq("user_id", currentUser.id).maybeSingle();
    if (res && res.error) return fail(classify(res.error, res.status));
    var row = res && res.data;
    return { ok: true, state: row ? row.state : null, updated_at: row ? row.updated_at : null };
  }, { user: true });

  function keepBackup(state, from) {
    return store(BACKUP_KEY, JSON.stringify({
      saved_at: new Date().toISOString(),
      from: from,   // "this device" or "account"
      note: "This copy lost a merge when signing in. It is kept so nothing is lost.",
      state: state
    }));
  }

  // Run after someone signs in (and at start-up while signed in). Decides which copy to use:
  // - nothing in the account yet: upload this device's copy;
  // - the account copy is newer: use it, and keep this device's copy under "trialrun.v1.backup";
  // - this device's copy is newer: upload it, and keep the account copy under "trialrun.v1.backup".
  // Resolves to { ok: true, source: "local" | "server" | "same" | "none", state, backup }.
  // When source is "server", the app should replace its state with result.state and save it.
  // On any error the app should simply carry on with its own copy.
  // options.localUpdatedAt can override when this device's copy last changed (ISO date).
  var mergeOnFirstSignIn = guarded(async function (localState, options) {
    var remote = await pullProgress();
    if (!remote.ok) return remote;
    var local = null;
    if (localState) { try { local = cleanState(localState); } catch (e) { return fail("invalid_input"); } }

    if (!remote.state) {
      if (!local) return { ok: true, source: "none", state: null, backup: false };
      pending = { state: local, waiters: pending ? pending.waiters : [] };
      var up = await flushPush();
      if (!up.ok) return up;
      return { ok: true, source: "local", state: localState, backup: false };
    }
    if (!local) return { ok: true, source: "server", state: remote.state, updated_at: remote.updated_at, backup: false };
    if (stable(local) === stable(cleanState(remote.state))) return { ok: true, source: "same", state: localState, backup: false };

    var localAt = (options && options.localUpdatedAt) || read(CHANGED_KEY);
    var serverAt = Date.parse(remote.updated_at);
    var serverNewer = !localAt || isNaN(Date.parse(localAt)) || (!isNaN(serverAt) && serverAt > Date.parse(localAt));

    if (serverNewer) {
      // Keep the device copy (including anything not uploaded, such as hand-over links) before replacing it.
      if (!keepBackup(localState, "this device")) return fail("storage_full");
      return { ok: true, source: "server", state: remote.state, updated_at: remote.updated_at, backup: true };
    }
    if (!keepBackup(remote.state, "account")) return fail("storage_full");
    pending = { state: local, waiters: pending ? pending.waiters : [] };
    var pushed = await flushPush();
    if (!pushed.ok) return pushed;
    return { ok: true, source: "local", state: localState, backup: true };
  }, { user: true });

  /* ---------- Households ---------- */

  // Creates a household with the caller as its owner. Resolves to { ok, household_id }.
  var createHousehold = guarded(async function (name, displayName) {
    var res = await client.rpc("create_household", { p_name: clip(name, 60) || "Our household", p_display_name: clip(displayName, 40) });
    if (res && res.error) return fail(classify(res.error, res.status));
    return { ok: true, household_id: res.data };
  }, { user: true });

  // Makes a single-use invite code (valid 7 days) for the household the caller owns.
  // Resolves to { ok, code, expires_at, link }. The link opens the app with #invite=CODE.
  var createInvite = guarded(async function (householdId) {
    var hid = householdId;
    if (!hid) {
      var mine = await client.from("household_members").select("household_id")
        .eq("user_id", currentUser.id).eq("role", "owner").order("joined_at", { ascending: true }).limit(1);
      if (mine && mine.error) return fail(classify(mine.error, mine.status));
      hid = mine && mine.data && mine.data[0] ? mine.data[0].household_id : null;
      if (!hid) return fail("not_household_owner");
    }
    var res = await client.from("household_invites").insert({ household_id: hid }).select("code, expires_at").single();
    if (res && res.error) {
      var c = classify(res.error, res.status);
      return fail(c === "not_allowed" ? "not_household_owner" : c);
    }
    return { ok: true, code: res.data.code, expires_at: res.data.expires_at, link: siteBase() + "#invite=" + res.data.code };
  }, { user: true });

  // Joins a household with an invite code. Resolves to { ok, household_id, name }.
  var acceptInvite = guarded(async function (code, displayName) {
    var c = normaliseCode(code);
    if (c.length < 6) return fail("invite_invalid");
    var res = await client.rpc("accept_invite", { code: c, p_display_name: clip(displayName, 40) });
    if (res && res.error) return fail(classify(res.error, res.status));
    var row = Array.isArray(res.data) ? res.data[0] : res.data;
    if (!row) return fail("invite_invalid");
    return { ok: true, household_id: row.household_id, name: row.household_name };
  }, { user: true });

  // Lists the caller's households and their members.
  // Resolves to { ok, household, households }: household is the first one (or null), and each is
  // { id, name, my_role, members: [{ user_id, display_name, role, joined_at, is_me }] }.
  var listHousehold = guarded(async function () {
    var res = await client.from("household_members")
      .select("household_id, user_id, role, display_name, joined_at, households(name)")
      .order("joined_at", { ascending: true });
    if (res && res.error) return fail(classify(res.error, res.status));
    var byId = {}, order = [];
    (res.data || []).forEach(function (m) {
      var h = byId[m.household_id];
      if (!h) {
        h = byId[m.household_id] = { id: m.household_id, name: m.households ? m.households.name : null, my_role: null, members: [] };
        order.push(h);
      }
      var me = m.user_id === currentUser.id;
      if (me) h.my_role = m.role;
      h.members.push({ user_id: m.user_id, display_name: m.display_name, role: m.role, joined_at: m.joined_at, is_me: me });
    });
    var mineOnly = order.filter(function (h) { return h.my_role; });
    return { ok: true, household: mineOnly[0] || null, households: mineOnly };
  }, { user: true });

  /* ---------- Certificates ---------- */

  // Records a pass certificate. parts: small summary, e.g. { mc: 42, hz: 31, rd: 9 }.
  // Resolves to { ok, code, link }. Print the code (and a QR code of the link) on the certificate.
  // The link opens the public check page, verify.html?code=CODE.
  var issueCertificate = guarded(async function (details) {
    details = details || {};
    var first = clip(details.first_name, 40);
    if (!first) return fail("name_required");
    var res = await client.rpc("issue_certificate", { p_first_name: first, p_nation: clip(details.nation, 20), p_parts: details.parts || {} });
    if (res && res.error) return fail(classify(res.error, res.status));
    queueEmail("certificate", res.data);   // emails flag only: "your certificate", with the check link
    return { ok: true, code: res.data, link: siteFolder() + "verify.html?code=" + encodeURIComponent(res.data) };
  }, { user: true });

  // Checks a certificate code. Works without signing in.
  // Resolves to { ok, valid, first_initial, nation, issued_at, server_marked }. server_marked: the theory answers were
  // marked by the server (0017_server_marking.sql), not on the person's phone.
  var verifyCertificate = guarded(async function (code) {
    var c = normaliseCode(code);
    if (!c) return { ok: true, valid: false, first_initial: null, nation: null, issued_at: null, server_marked: false };
    var res = await client.rpc("verify_certificate", { code: c });
    if (res && res.error) return fail(classify(res.error, res.status));
    var row = (Array.isArray(res.data) ? res.data[0] : res.data) || {};
    return { ok: true, valid: row.valid === true, first_initial: row.first_initial || null, nation: row.nation || null, issued_at: row.issued_at || null,
      server_marked: row.server_marked === true };
  });

  /* ---------- Server-side marking of the theory questions (serverMarking flag; 0017_server_marking.sql) ---------- */

  var ATTEMPT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var QUESTION_ID = /^[A-Za-z0-9_-]{1,40}$/;

  // Starts a theory attempt drawn by the server, or gives back the one still open.
  // details: { bank: "dog" or "cat", nation }. Resolves to { ok, attempt_id, question_ids, expires_at, resumed }.
  var startTestAttempt = guarded(async function (details) {
    details = details || {};
    var bank = details.bank === "cat" ? "cat" : "dog";
    var res = await client.rpc("start_test_attempt", { p_bank: bank, p_nation: clip(details.nation, 20) });
    if (res && res.error) return fail(classify(res.error, res.status));
    var d = res.data || {};
    var ids = Array.isArray(d.question_ids) ? d.question_ids.filter(function (x) { return typeof x === "string" && QUESTION_ID.test(x); }) : [];
    if (!ATTEMPT_ID.test(String(d.attempt_id || "")) || !ids.length) return fail("unknown");
    return { ok: true, attempt_id: d.attempt_id, question_ids: ids, expires_at: d.expires_at || null, resumed: d.resumed === true };
  }, { user: true });

  // Sends the answers of an attempt for marking. answers: { "<question id>": <option index in the content file> or null }.
  // Resolves to { ok, score, total, blocks (right answers per topic), passed }.
  var submitTestAttempt = guarded(async function (attemptId, answers) {
    if (!ATTEMPT_ID.test(String(attemptId || ""))) return fail("attempt_not_found");
    var clean = {};
    Object.keys(answers || {}).forEach(function (k) {
      var v = answers[k];
      if (QUESTION_ID.test(k)) clean[k] = Number.isInteger(v) && v >= 0 ? v : null;
    });
    var res = await client.rpc("submit_test_attempt", { p_attempt: attemptId, p_answers: clean });
    if (res && res.error) return fail(classify(res.error, res.status));
    var d = res.data || {};
    if (!Number.isInteger(d.score) || !Array.isArray(d.blocks)) return fail("unknown");
    return { ok: true, score: d.score, total: Number.isInteger(d.total) ? d.total : null, blocks: d.blocks.map(Number), passed: d.passed === true };
  }, { user: true });

  /* ---------- Puppy prep circles (meet-ups) ---------- */

  // The organiser code of conduct the app shows. Must match conduct_version() in 0002_community.sql.
  var CONDUCT_VERSION = "2026-12";
  var FORMATS = ["before", "walk"];
  var REASONS = ["unsafe", "home_address", "contact_details", "under_18", "harassment", "dog_welfare", "spam", "other"];
  // The kinds of public place a meet-up can be at (0030_meetups2.sql).
  var VENUE_TYPES = ["cafe", "community_hall", "park_entrance", "library"];

  // The same checks as venue_looks_like_address() in 0030_meetups2.sql: a venue name never needs a house number or
  // someone's home. The database runs them again.
  var ADDRESS_PATTERNS = [
    /^\s*[0-9]/,                                                                   // starts with a number
    /\b[0-9]{1,4}[a-z]?,?\s+[a-zà-öø-ÿŵŷ]{2,}/i,                                    // a house number and a name
    /\b(no\.?|number|nr\.?|nummer|rhif)\s*[0-9]/i,                                // "No. 12"
    /\b(my|our|his|her|their|your|unser[a-z]*|mein[a-z]*|fy|ein)\s+(house|home|flat|place|garden|address|drive|driveway|haus|wohnung|garten|tŷ|ty|cartref|fflat|gardd)(?![a-zà-ÿ])/i,
    /[a-z]['’]s\s+(house|home|flat|place|garden|driveway)(?![a-z])/i,               // "Sam's house"
    /\b(back|front)\s+garden\b/i
  ];
  function looksLikeAddress(text) {
    var t = String(text == null ? "" : text);
    if (!t) return false;
    for (var i = 0; i < ADDRESS_PATTERNS.length; i++) if (ADDRESS_PATTERNS[i].test(t)) return true;
    return false;
  }

  // The same checks as has_contact_details() in 0002_community.sql, so people get a clear message before
  // anything is sent. The database runs them again.
  var CONTACT_PATTERNS = [
    /(\+|\b0)[0-9]([ ().-]?[0-9]){8,}/,                                         // phone numbers: 07700 900123, +44 ...
    /\b\(?[2-9][0-9]{2}\)?[ .-]?[0-9]{3}[ .-]?[0-9]{4}\b/,                     // 555-123-4567
    /[^\s@]+@[^\s@]+\.[a-z]{2,}/i,                                              // email addresses
    /(https?:\/\/|www\.)/i,                                                     // web links
    /\b[0-9]{1,4}[a-z]?,?\s+([a-z'-]+\s+){0,2}(street|st|road|rd|avenue|ave|lane|ln|close|drive|dr|crescent|court|terrace|gardens|grove|mews|square|strasse|straße|gasse|allee|rue)(?![a-zß])/i,
    /(straße|strasse|gasse|allee|weg)\s*[0-9]{1,4}\b/i,                         // Hauptstraße 12
    /\b(flat|apartment|apt|unit)\s*[0-9]/i,                                     // Flat 3
    /\b[a-z]{1,2}[0-9][a-z0-9]?\s*[0-9][abd-hjlnp-uw-z]{2}\b/i,                 // a full UK postcode
    /\bmy\s+(house|home|flat|place|garden|address)\b/i                          // "my house"
  ];
  function hasContactDetails(text) {
    var t = String(text == null ? "" : text);
    if (!t) return false;
    for (var i = 0; i < CONTACT_PATTERNS.length; i++) if (CONTACT_PATTERNS[i].test(t)) return true;
    return false;
  }

  // An area as the database matches it: capitals, single spaces; a full UK postcode becomes its district.
  function areaKey(raw) {
    var v = String(raw == null ? "" : raw).slice(0, 60).toUpperCase()
      .replace(/[^A-Z0-9ÄÖÜÉÈÊÀÂÎÔÛÇ' -]/g, " ").replace(/\s+/g, " ").trim();
    var m = /^([A-Z]{1,2}[0-9][A-Z0-9]?) ?[0-9][A-Z]{2}$/.exec(v);
    return (m ? m[1] : v).slice(0, 40);
  }

  function meetupRow(r) {
    return {
      id: r.id, title: r.title, format: r.format, starts_at: r.starts_at, duration_minutes: r.duration_minutes,
      venue: r.venue, area: r.area, max_people: r.max_people, going: r.going, joined: r.joined === true,
      mine: r.mine === true, status: r.status,
      // First names of fellow attendees, only for meet-ups you have joined (null otherwise). A person either of you
      // blocked has no name (null).
      attendees: Array.isArray(r.attendees) ? r.attendees.map(function (a) {
        return { id: a.id, first_name: a.first_name, organiser: a.organiser === true, me: a.me === true };
      }) : null,
      // Second version (0030): absent from an older database.
      venue_type: r.venue_type || null, town: r.town || null, approval: r.approval || "approved",
      waitlist: Number(r.waitlist) || 0, on_waitlist: r.on_waitlist === true, waitlist_position: r.waitlist_position || null,
      cancelled_by: r.cancelled_by || null, cancel_note: r.cancel_note || null, checkin: r.checkin || null,
      checkin_open: r.checkin_open === true, ended: r.ended === true
    };
  }

  function rpcVoid(name, args) {
    return client.rpc(name, args).then(function (res) {
      if (res && res.error) return fail(classify(res.error, res.status));
      return { ok: true };
    });
  }

  // Your own profile: { ok, profile: { first_name, adult_confirmed, nation, plans_when } or null }.
  var getProfile = guarded(async function () {
    var res = await client.from("profiles").select("first_name, adult_confirmed, nation, plans_when").eq("id", currentUser.id).maybeSingle();
    if (res && res.error) return fail(classify(res.error, res.status));
    var p = res ? res.data : null;
    return { ok: true, profile: p ? { first_name: p.first_name || null, adult_confirmed: p.adult_confirmed === true, nation: p.nation || null, plans_when: p.plans_when || null } : null };
  }, { user: true });

  // Meet-ups in an area (postcode district or town), soonest first.
  var listMeetups = guarded(async function (area) {
    var k = areaKey(area);
    if (k.length < 2) return fail("area_required");
    var res = await client.rpc("list_meetups", { p_area: k });
    if (res && res.error) return fail(classify(res.error, res.status));
    return { ok: true, area: k, meetups: (res.data || []).map(meetupRow) };
  }, { user: true });

  // m: { title, format ("before" or "walk"), starts_at (Date or ISO text), venue, area, max_people (2-12),
  //      duration_minutes (15-120, default 60), conduct_version (must be TRCloud.CONDUCT_VERSION),
  //      venue_type (one of TRCloud.VENUE_TYPES) and town: optional here, required by the second version's rules }
  var createMeetup = guarded(async function (m) {
    m = m || {};
    if (m.conduct_version !== CONDUCT_VERSION) return fail("conduct_required");
    var title = clip(m.title, 80), venue = clip(m.venue, 80), area = areaKey(m.area), town = clip(m.town, 40);
    if (m.venue_type != null && VENUE_TYPES.indexOf(m.venue_type) < 0) return fail("invalid_input");
    if (town && town.length < 2) return fail("invalid_input");
    var when = m.starts_at instanceof Date ? m.starts_at : new Date(m.starts_at);
    var max = Number(m.max_people), mins = m.duration_minutes == null ? 60 : Number(m.duration_minutes);
    if (area.length < 2) return fail("area_required");
    if (!title || title.length < 3 || !venue || venue.length < 3 || FORMATS.indexOf(m.format) < 0 ||
        !(max >= 2 && max <= 12 && Math.floor(max) === max) || !(mins >= 15 && mins <= 120) || isNaN(when.getTime())) return fail("invalid_input");
    if (hasContactDetails(title) || hasContactDetails(venue) || hasContactDetails(area) || hasContactDetails(town)) return fail("contact_details");
    if (looksLikeAddress(venue) || looksLikeAddress(town)) return fail("venue_address");
    var args = {
      p_title: title, p_format: m.format, p_starts_at: when.toISOString(), p_venue: venue, p_area: area,
      p_max_people: max, p_conduct_version: CONDUCT_VERSION, p_duration_minutes: Math.round(mins)
    };
    if (m.venue_type != null) args.p_venue_type = m.venue_type;
    if (town) args.p_town = town;
    var res = await client.rpc("create_meetup", args);
    if (res && res.error) return fail(classify(res.error, res.status));
    return { ok: true, id: res.data };
  }, { user: true });

  function badId(id) { return !id || typeof id !== "string"; }

  var joinMeetup = guarded(function (id) {
    if (badId(id)) return fail("invalid_input");
    return rpcVoid("join_meetup", { p_meetup: id });
  }, { user: true });

  var leaveMeetup = guarded(function (id) {
    if (badId(id)) return fail("invalid_input");
    return rpcVoid("leave_meetup", { p_meetup: id });
  }, { user: true });

  // Organiser only. The meet-up stays listed as cancelled for the people who had joined, and they (and anyone waiting)
  // get an in-app notice. note: optional, up to 200 characters, no contact details.
  var cancelMeetup = guarded(function (id, note) {
    if (badId(id)) return fail("invalid_input");
    var n = clip(note, 200);
    if (n && hasContactDetails(n)) return fail("contact_details");
    return rpcVoid("cancel_meetup", n ? { p_meetup: id, p_note: n } : { p_meetup: id });
  }, { user: true });

  // Second version (0030_meetups2.sql): the rules, the organiser step, waitlists, my meet-ups, check-ins, notices.
  function rpcData(name, args, shape) {
    return client.rpc(name, args).then(function (res) {
      if (res && res.error) return fail(classify(res.error, res.status));
      return shape(res ? res.data : null);
    });
  }

  // { ok, rules: { conduct_version, venue_types, min_account_days, min_road_stops, winter: {from, to} or null, summer,
  //   max_duration_minutes, waitlist_max, checkin_days, require_verification, new_organiser_approval, ... } }
  var meetupRules = guarded(function () {
    return rpcData("meetup_rules", {}, function (d) { return { ok: true, rules: d && typeof d === "object" ? d : {} }; });
  }, { user: true });

  // { ok, status: { required, verified, account_days, min_account_days, account_ok, road_stops, min_road_stops, needs_approval, ... } }
  var organiserStatus = guarded(function () {
    return rpcData("organiser_status", {}, function (d) { return { ok: true, status: d && typeof d === "object" ? d : {} }; });
  }, { user: true });

  // The organiser step: accepts the code of conduct, with the number of Road stops done in a row from the first.
  var organiserVerify = guarded(function (roadStops) {
    var n = Math.max(0, Math.min(20, Math.floor(Number(roadStops) || 0)));
    return rpcData("organiser_verify", { p_conduct_version: CONDUCT_VERSION, p_road_stops: n },
      function (d) { return { ok: true, status: d && typeof d === "object" ? d : {} }; });
  }, { user: true });

  // Join, or wait for a place when it is full: { ok, state: "going" or "waitlist" }.
  var joinMeetupWaitlist = guarded(function (id) {
    if (badId(id)) return fail("invalid_input");
    return rpcData("join_meetup_waitlist", { p_meetup: id }, function (d) {
      return d === "going" || d === "waitlist" ? { ok: true, state: d } : fail("unknown");
    });
  }, { user: true });

  // The meet-ups you organise, are going to or waiting for, from a week ago (for the check-in) onwards.
  var myMeetups = guarded(function () {
    return rpcData("my_meetups", {}, function (d) { return { ok: true, meetups: (Array.isArray(d) ? d : []).map(meetupRow) }; });
  }, { user: true });

  // After a meet-up: answer "ok" or "not_ok" (with a reason from REPORT_REASONS and an optional note: a report).
  var meetupCheckin = guarded(function (id, answer, reason, note) {
    if (badId(id) || (answer !== "ok" && answer !== "not_ok")) return fail("invalid_input");
    if (answer === "ok") return rpcVoid("meetup_checkin", { p_meetup: id, p_answer: "ok" });
    if (REASONS.indexOf(reason || "unsafe") < 0) return fail("invalid_input");
    return rpcVoid("meetup_checkin", { p_meetup: id, p_answer: "not_ok", p_reason: reason || "unsafe", p_note: clip(note, 500) });
  }, { user: true });

  // { ok, notices: [{ id, kind (cancelled, promoted, approved, rejected, hidden), by, created_at, read, meetup: {...} }] }
  var meetupNotices = guarded(function () {
    return rpcData("my_meetup_notices", {}, function (d) { return { ok: true, notices: Array.isArray(d) ? d : [] }; });
  }, { user: true });

  var meetupNoticesSeen = guarded(function () { return rpcVoid("meetup_notices_seen", {}); }, { user: true });

  // reason: one of TRCloud.REPORT_REASONS. note: optional, up to 500 characters.
  var reportMeetup = guarded(function (id, reason, note) {
    if (badId(id) || REASONS.indexOf(reason) < 0) return fail("invalid_input");
    return rpcVoid("report_meetup", { p_meetup: id, p_reason: reason, p_note: clip(note, 500) });
  }, { user: true });

  // attendeeId: an attendee id from listMeetups() (only there once you have joined), or null for the organiser.
  var reportUser = guarded(function (meetupId, attendeeId, reason, note) {
    if (badId(meetupId) || REASONS.indexOf(reason) < 0) return fail("invalid_input");
    return rpcVoid("report_user", { p_meetup: meetupId, p_attendee: attendeeId || null, p_reason: reason, p_note: clip(note, 500) });
  }, { user: true });

  // Blocks the organiser (attendeeId null) or an attendee: you stop seeing each other's meet-ups, and you
  // leave any meet-up of theirs you had joined.
  var blockUser = guarded(function (meetupId, attendeeId) {
    if (badId(meetupId)) return fail("invalid_input");
    return rpcVoid("block_user", { p_meetup: meetupId, p_attendee: attendeeId || null });
  }, { user: true });

  /* ---------- Partner portal (supabase/migrations/0004_partners.sql) ----------
     Rescues, breeders, breed clubs and councils invite people about to adopt or buy. Staff functions are used by
     www/partners/; the person's functions by www/js/app/features/partners/. A partner sees a person's progress
     only while that person shares it, and only: road stops done, test parts passed, certificate code. */

  // Must match partner_share_version() in 0004_partners.sql. Bump both when the sharing wording changes.
  var PARTNER_SHARE_VERSION = "2026-12";
  var PARTNER_TYPES = ["rescue", "breeder", "club", "council"];
  var TEST_PARTS = ["theory", "hazards", "reading"];

  // The app's folder (where index.html is), also from inside www/partners/.
  function appFolder() {
    return cfg.siteUrl ? cfg.siteUrl.replace(/[?#].*$/, "").replace(/[^/]*$/, "") : siteFolder().replace(/partners\/$/, "");
  }
  // The link a person opens: the app with #partner=CODE.
  function partnerLink(code) { return appFolder() + "#partner=" + normaliseCode(code); }
  // The link a colleague opens: the partner portal with #join=CODE.
  function colleagueLink(code) { return appFolder() + "partners/#join=" + normaliseCode(code); }

  // Contrast ratio of white text on a #RRGGBB colour (WCAG). Same sums as partner_colour_ok() in the database.
  function contrastWithWhite(hex) {
    if (typeof hex !== "string" || !/^#[0-9a-f]{6}$/i.test(hex)) return 0;
    var lum = 0, w = [0.2126, 0.7152, 0.0722];
    for (var i = 0; i < 3; i++) {
      var v = parseInt(hex.substr(1 + i * 2, 2), 16) / 255;
      v = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      lum += w[i] * v;
    }
    return 1.05 / (lum + 0.05);
  }
  function partnerColourOk(hex) { return contrastWithWhite(hex) >= 4.5; }

  function orgRow(o, role) {
    o = o || {};
    return {
      id: o.id || o.org_id || null, name: o.name || o.org_name || null, type: o.type || o.org_type || null, area: o.area || null,
      website: o.website || null, reg_number: o.reg_number || null, verification: o.verification || null,
      verification_note: o.verification_note || null, plan: o.plan || null, plan_until: o.plan_until || null,
      logo_url: o.logo_url || null, colour: o.colour || null, welcome: o.welcome || null, my_role: role || null
    };
  }

  // Checks the editable details of an organisation; returns an error code, or null when fine.
  // Only the fields present in o are checked, so it works for partial updates too.
  function orgProblem(o, creating) {
    var has = function (k) { return creating || Object.prototype.hasOwnProperty.call(o, k); };
    if (has("name") && (!o.name || o.name.length < 2)) return "invalid_input";
    if (has("type") && PARTNER_TYPES.indexOf(o.type) < 0) return "invalid_input";
    if (has("area") && (!o.area || o.area.length < 2)) return "invalid_input";
    if (has("website") && o.website && !/^https?:\/\/[^\s"<>']+$/.test(o.website)) return "invalid_input";
    if (has("reg_number") && o.reg_number && !/^[A-Za-z0-9 /.-]+$/.test(o.reg_number)) return "invalid_input";
    if (has("logo_url") && o.logo_url && !/^https:\/\/[^\s"<>']+$/.test(o.logo_url)) return "invalid_input";
    if (has("colour") && o.colour && !partnerColourOk(o.colour)) return "colour_contrast";
    if (hasContactDetails(o.name) || hasContactDetails(o.area) || hasContactDetails(o.welcome)) return "contact_details";
    return null;
  }
  function orgFields(o, only) {
    o = o || {};
    var all = {
      name: clip(o.name, 80), type: o.type, area: clip(o.area, 60), website: clip(o.website, 200), reg_number: clip(o.reg_number, 40),
      logo_url: clip(o.logo_url, 300), colour: o.colour ? String(o.colour).trim().toUpperCase() : null, welcome: clip(o.welcome, 280)
    };
    if (!only) return all;
    var out = {};
    Object.keys(all).forEach(function (k) { if (Object.prototype.hasOwnProperty.call(o, k)) out[k] = all[k]; });
    return out;
  }

  // The organisations the caller belongs to: { ok, orgs: [{ id, name, type, area, website, reg_number, verification,
  // verification_note, plan, plan_until, logo_url, colour, welcome, my_role }] }.
  var partnerOrgs = guarded(async function () {
    var res = await client.from("partner_members")
      .select("role, joined_at, partner_orgs(id, name, type, area, website, reg_number, verification, verification_note, plan, plan_until, logo_url, colour, welcome)")
      .eq("user_id", currentUser.id).order("joined_at", { ascending: true });
    if (res && res.error) return fail(classify(res.error, res.status));
    return { ok: true, orgs: (res.data || []).filter(function (m) { return m.partner_orgs; }).map(function (m) { return orgRow(m.partner_orgs, m.role); }) };
  }, { user: true });

  // o: { name, type ("rescue", "breeder", "club" or "council"), area, website?, reg_number? }. The caller becomes owner.
  // The organisation starts as pending until Pawprentice checks it. Resolves to { ok, id }.
  var createPartnerOrg = guarded(async function (o, displayName) {
    var f = orgFields(o);
    var bad = orgProblem(f, true);
    if (bad) return fail(bad);
    var res = await client.rpc("create_partner_org", { p_name: f.name, p_type: f.type, p_area: f.area, p_website: f.website, p_reg_number: f.reg_number, p_display_name: clip(displayName, 40) });
    if (res && res.error) return fail(classify(res.error, res.status));
    return { ok: true, id: res.data };
  }, { user: true });

  // Owners change details and branding: any of name, type, area, website, reg_number, logo_url, colour (#RRGGBB, dark
  // enough for white text), welcome (up to 280 characters, no contact details). Renaming a verified organisation
  // sends it back to pending.
  var updatePartnerOrg = guarded(async function (orgId, changes) {
    if (badId(orgId)) return fail("invalid_input");
    var f = orgFields(changes || {}, true);
    if (!Object.keys(f).length) return { ok: true };
    var bad = orgProblem(f, false);
    if (bad) return fail(bad);
    var res = await client.from("partner_orgs").update(f).eq("id", orgId).select("id");
    if (res && res.error) return fail(classify(res.error, res.status));
    if (!res || !res.data || !res.data.length) return fail("not_partner_owner");
    return { ok: true };
  }, { user: true });

  // Colleagues: { ok, members: [{ user_id, display_name, role, joined_at, is_me }] }.
  var listPartnerMembers = guarded(async function (orgId) {
    if (badId(orgId)) return fail("invalid_input");
    var res = await client.from("partner_members").select("user_id, display_name, role, joined_at").eq("org_id", orgId).order("joined_at", { ascending: true });
    if (res && res.error) return fail(classify(res.error, res.status));
    return { ok: true, members: (res.data || []).map(function (m) {
      return { user_id: m.user_id, display_name: m.display_name || null, role: m.role, joined_at: m.joined_at, is_me: m.user_id === currentUser.id };
    }) };
  }, { user: true });

  // Owners only: a single-use link (7 days) that adds a colleague. role: "staff" (default) or "owner".
  // Resolves to { ok, code, expires_at, link }.
  var invitePartnerColleague = guarded(async function (orgId, role) {
    if (badId(orgId) || (role && ["staff", "owner"].indexOf(role) < 0)) return fail("invalid_input");
    var res = await client.rpc("create_partner_staff_invite", { p_org: orgId, p_role: role || "staff" });
    if (res && res.error) return fail(classify(res.error, res.status));
    var row = (Array.isArray(res.data) ? res.data[0] : res.data) || {};
    if (!row.code) return fail("unknown");
    return { ok: true, code: row.code, expires_at: row.expires_at, link: colleagueLink(row.code) };
  }, { user: true });

  // Join an organisation with a colleague link. Resolves to { ok, org_id, name }.
  var joinPartnerOrg = guarded(async function (code, displayName) {
    var c = normaliseCode(code);
    if (c.length < 6) return fail("invite_invalid");
    var res = await client.rpc("accept_partner_staff_invite", { p_code: c, p_display_name: clip(displayName, 40) });
    if (res && res.error) return fail(classify(res.error, res.status));
    var row = (Array.isArray(res.data) ? res.data[0] : res.data) || {};
    if (!row.org_id) return fail("invite_invalid");
    return { ok: true, org_id: row.org_id, name: row.org_name };
  }, { user: true });

  // Owners remove a colleague; anyone may remove themselves (leave).
  var removePartnerMember = guarded(function (orgId, userId) {
    if (badId(orgId) || badId(userId)) return fail("invalid_input");
    return rpcVoid("remove_partner_member", { p_org: orgId, p_user: userId });
  }, { user: true });

  // An invite for someone about to adopt or buy. invite: { reference (their first name or your own reference, up to
  // 60 characters), email (optional), emailConsent (true only if they agreed to give their email) }.
  // With no email, the invite is a share link and QR code only, and stores no email. Resolves to { ok, code, expires_at, link }.
  var createPartnerInvite = guarded(async function (orgId, invite) {
    invite = invite || {};
    if (badId(orgId)) return fail("invalid_input");
    var ref = clip(invite.reference, 60), email = clip(invite.email, 254);
    if (!ref) return fail("invalid_input");
    if (hasContactDetails(ref)) return fail("contact_details");
    if (email && invite.emailConsent !== true) return fail("email_consent");
    if (email && !validEmail(email)) return fail("invalid_email");
    var res = await client.rpc("create_partner_invite", { p_org: orgId, p_reference: ref, p_email: email, p_email_consent: !!email });
    if (res && res.error) return fail(classify(res.error, res.status));
    var row = (Array.isArray(res.data) ? res.data[0] : res.data) || {};
    if (!row.code) return fail("unknown");
    if (email) queueEmail("partner_invite", row.code);   // emails flag only; the database checks the email consent again
    return { ok: true, code: row.code, expires_at: row.expires_at, link: partnerLink(row.code) };
  }, { user: true });

  var revokePartnerInvite = guarded(function (code) {
    var c = normaliseCode(code);
    if (c.length < 6) return fail("invite_invalid");
    return rpcVoid("revoke_partner_invite", { p_code: c });
  }, { user: true });

  // The people an organisation invited, and totals.
  // Resolves to { ok, people: [{ code, link, reference, email, created_at, expires_at, status, shared, sharing_since,
  // stops_done, test_parts, certificate_code, progress_at }], counts: { invites, starts, completions } }.
  // status: "invited", "expired" or "revoked" (the same whether or not the person opened the link), or "shared".
  // Progress fields are null unless shared. A count is null when it is under 5 and includes people not sharing.
  var partnerDashboard = guarded(async function (orgId) {
    if (badId(orgId)) return fail("invalid_input");
    var both = await Promise.all([client.rpc("partner_dashboard", { p_org: orgId }), client.rpc("partner_counts", { p_org: orgId })]);
    var rows = both[0], counts = both[1];
    if (rows && rows.error) return fail(classify(rows.error, rows.status));
    if (counts && counts.error) return fail(classify(counts.error, counts.status));
    var c = (Array.isArray(counts.data) ? counts.data[0] : counts.data) || {};
    var num = function (x) { return typeof x === "number" ? x : null; };
    return {
      ok: true,
      people: (rows.data || []).map(function (r) {
        var shared = r.shared === true;
        return {
          code: r.code, link: partnerLink(r.code), reference: r.reference, email: r.email || null, created_at: r.created_at, expires_at: r.expires_at,
          status: r.status, shared: shared, sharing_since: shared ? r.sharing_since || null : null,
          stops_done: shared && typeof r.stops_done === "number" ? r.stops_done : null,
          test_parts: shared && Array.isArray(r.test_parts) ? r.test_parts.filter(function (p) { return TEST_PARTS.indexOf(p) >= 0; }) : null,
          certificate_code: shared ? r.certificate_code || null : null, progress_at: shared ? r.progress_at || null : null
        };
      }),
      counts: { invites: num(c.invites) || 0, starts: num(c.starts), completions: num(c.completions) }
    };
  }, { user: true });

  // Records a CSV download in the organisation's audit log.
  var logPartnerExport = guarded(function (orgId, rows) {
    if (badId(orgId)) return fail("invalid_input");
    return rpcVoid("log_partner_export", { p_org: orgId, p_rows: Math.max(0, Math.floor(Number(rows) || 0)) });
  }, { user: true });

  // Owners: the organisation's recent activity. { ok, items: [{ action, detail, actor_id, created_at }] }.
  var partnerActivity = guarded(async function (orgId) {
    if (badId(orgId)) return fail("invalid_input");
    var res = await client.from("partner_audit").select("action, detail, actor_id, created_at").eq("org_id", orgId)
      .order("created_at", { ascending: false }).limit(50);
    if (res && res.error) return fail(classify(res.error, res.status));
    return { ok: true, items: res.data || [] };
  }, { user: true });

  // What an invite link shows, before anyone signs in. Works without an account.
  // Resolves to { ok, valid, reason, org: { name, type, logo_url, colour, welcome } or null }. reason is null when the link
  // works, otherwise an error code (invite_invalid, invite_expired, invite_revoked, invite_used, org_pending).
  var partnerInviteInfo = guarded(async function (code) {
    var c = normaliseCode(code);
    if (c.length < 6) return { ok: true, valid: false, reason: "invite_invalid", org: null };
    var res = await client.rpc("partner_invite_info", { p_code: c });
    if (res && res.error) return fail(classify(res.error, res.status));
    var row = (Array.isArray(res.data) ? res.data[0] : res.data) || {};
    var valid = row.valid === true;
    return { ok: true, valid: valid, reason: valid ? null : row.reason || "invite_invalid",
      org: row.org_name ? orgRow(row) : null };
  });

  // Join the group of the organisation that sent the invite. Sharing starts off.
  // Resolves to { ok, org_id, org: { name, type, logo_url, colour, welcome }, sharing }.
  var joinPartnerCohort = guarded(async function (code) {
    var c = normaliseCode(code);
    if (c.length < 6) return fail("invite_invalid");
    var res = await client.rpc("accept_partner_invite", { p_code: c });
    if (res && res.error) return fail(classify(res.error, res.status));
    var row = (Array.isArray(res.data) ? res.data[0] : res.data) || {};
    if (!row.org_id) return fail("invite_invalid");
    return { ok: true, org_id: row.org_id, org: orgRow(row), sharing: row.sharing === true };
  }, { user: true });

  // Share (granted true) or stop sharing (false) progress with one organisation. wording: the exact words the person
  // saw, which the database keeps with the time. Stopping deletes what was shared.
  var setPartnerSharing = guarded(function (orgId, granted, wording) {
    if (badId(orgId) || typeof granted !== "boolean") return fail("invalid_input");
    var text = clip(wording, 2000);
    if (!text) return fail("consent_required");
    return rpcVoid("set_partner_sharing", { p_org: orgId, p_granted: granted, p_wording: text, p_version: PARTNER_SHARE_VERSION });
  }, { user: true });

  // Sends the shared progress, only while sharing is on: { stops_done (0-10), test_parts (some of "theory", "hazards",
  // "reading"), certificate_code (the code from issueCertificate, or null) }. Nothing else is ever sent.
  var sharePartnerProgress = guarded(function (orgId, p) {
    p = p || {};
    var stops = Number(p.stops_done);
    if (badId(orgId) || !(stops >= 0 && stops <= 10 && Math.floor(stops) === stops)) return fail("invalid_input");
    var parts = Array.isArray(p.test_parts) ? p.test_parts.filter(function (x) { return TEST_PARTS.indexOf(x) >= 0; }) : [];
    var cert = p.certificate_code ? normaliseCode(p.certificate_code) || null : null;
    return rpcVoid("share_partner_progress", { p_org: orgId, p_stops: stops, p_parts: parts, p_certificate: cert });
  }, { user: true });

  // The groups the caller has joined: { ok, cohorts: [{ org_id, org: {...}, joined_at, sharing, sharing_since }] }.
  var myPartnerCohorts = guarded(async function () {
    var res = await client.rpc("my_partner_cohorts");
    if (res && res.error) return fail(classify(res.error, res.status));
    return { ok: true, cohorts: (res.data || []).map(function (r) {
      return { org_id: r.org_id, org: orgRow(r), joined_at: r.joined_at, sharing: r.sharing === true, sharing_since: r.sharing_since || null };
    }) };
  }, { user: true });

  // Leave a group. If sharing was on, a withdrawal (with the given wording) is recorded first.
  var leavePartnerCohort = guarded(function (orgId, wording) {
    if (badId(orgId)) return fail("invalid_input");
    return rpcVoid("leave_partner_cohort", { p_org: orgId, p_wording: clip(wording, 2000) });
  }, { user: true });

  /* ---------- Right to erasure ---------- */

  // Deletes the account and everything stored online about it, then signs out on this device.
  // Progress saved on this device is NOT touched: ask the person whether to clear that too.
  var deleteAccount = guarded(async function () {
    dropPending();
    var res = await client.rpc("delete_my_account");
    if (res && res.error) return fail(classify(res.error, res.status));
    try { await client.auth.signOut({ scope: "local" }); } catch (e) { /* the account is already gone */ }
    forget(CHANGED_KEY);
    setUser(null, "SIGNED_OUT");
    return { ok: true };
  }, { user: true });

  // Download my data (supabase/migrations/0021_privacy.sql, export_my_data): everything the database holds about the
  // signed-in person, as one JSON object. Resolves to { ok, data }.
  var exportMyData = guarded(async function () {
    var res = await client.rpc("export_my_data");
    if (res && res.error) return fail(classify(res.error, res.status));
    return { ok: true, data: res ? res.data : null };
  }, { user: true });

  /* ---------- Passes (payments; supabase/migrations/0003_entitlements.sql) ---------- */
  // Rows in entitlements are written only by the payments Worker (Stripe and RevenueCat webhooks). People can
  // read their own rows and nothing else.

  // The caller's own passes that have not been refunded. Resolves to { ok, passes: [{ pass, source, granted_at }] }.
  var listEntitlements = guarded(async function () {
    var res = await client.from("entitlements").select("pass, source, granted_at").is("revoked_at", null);
    if (res.error) return fail(classify(res.error, res.status));
    return { ok: true, passes: (res.data || []).map(function (r) { return { pass: r.pass, source: r.source, granted_at: r.granted_at }; }) };
  }, { user: true });

  // Whether someone in one of the caller's households holds a household pass that covers them (it covers the
  // first four members). Resolves to { ok, covered: true | false }.
  var householdPass = guarded(async function () {
    var res = await client.rpc("household_pass_for_me");
    if (res.error) return fail(classify(res.error, res.status));
    return { ok: true, covered: res.data === true };
  }, { user: true });

  // The signed-in person's access token, sent only to the payments Worker so it can attach a purchase to the
  // account. Resolves to { ok, token }. Never stored or logged here.
  var accessToken = guarded(async function () {
    var got = await client.auth.getSession();
    var session = got && got.data && got.data.session;
    return session && session.access_token ? { ok: true, token: session.access_token } : fail("signed_out");
  }, { user: true, network: false });

  /* ---------- Emails (only with flags.emails in config.js) ---------- */
  // Asks the database to queue a lifecycle email (queue_email in supabase/migrations/0006_email.sql). The email
  // Worker sends it later, after checking preferences and the suppression list. Fire and forget: it never delays or
  // fails the action that asked for it. Resolves to true when queued.
  function emailsOn() { return !!(cfg.flags && cfg.flags.emails === true); }
  function emailLocale() {
    try {
      var d = JSON.parse(read("trialrun.v1") || "null"), l = d && d.locale;
      return typeof l === "string" && /^[a-z]{2}(-[a-z]{2})?$/.test(l) ? l : "en";
    } catch (e) { return "en"; }
  }
  function queueEmail(template, ref, to) {
    if (!emailsOn() || !client || !currentUser) return Promise.resolve(false);
    try {
      return Promise.resolve(client.rpc("queue_email", { p_template: template, p_ref: ref || null, p_to: to || null, p_locale: emailLocale() }))
        .then(function (r) { return !!(r && !r.error && r.data === true); }, function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  // Emails a household invite code to someone (the owner typed their address). Resolves to { ok } or an error,
  // e.g. invalid_email, invite_used, too_many_invites. The address is kept only until the email is sent.
  var emailHouseholdInvite = guarded(async function (code, email) {
    if (!emailsOn()) return fail("disabled");
    var c = normaliseCode(code), to = clip(email, 254);
    if (c.length < 6) return fail("invite_invalid");
    if (!validEmail(to)) return fail("invalid_email");
    var res = await client.rpc("queue_email", { p_template: "household_invite", p_ref: c, p_to: to, p_locale: emailLocale() });
    if (res && res.error) return fail(classify(res.error, res.status));
    return { ok: true };
  }, { user: true });

  /* ---------- Live households (supabase/migrations/0011_live_households.sql, liveHouseholds flag) ----------
     One shared live trial per household. Every change goes through live_act(), which applies it once and logs it;
     devices hear about new log rows through Supabase Realtime (postgres changes on live_actions) and see who is online
     through presence on the private channel "live:<household id>". Errors keep their own codes (LIVE_CODES), which the
     app words itself (strings-live.json, live.error.*). Members appear by first name only. */
  var LIVE_CODES = ["trial_running", "trial_ended", "trial_not_found", "not_household_member", "window_closed",
    "moment_not_found", "bad_time", "swap_open", "swap_not_found", "too_many_trials", "realtime_unavailable"];
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  var CLIENT_ID = /^[A-Za-z0-9_-]{6,60}$/;

  function liveFail(err) {
    var msg = String(typeof err === "string" ? err : (err && (err.message || err.msg)) || "").trim();
    if (LIVE_CODES.indexOf(msg) >= 0) return { ok: false, error: { code: msg, message: msg } };
    return fail(typeof err === "string" ? err : classify(err));   // the shared codes (offline, network, not_allowed...)
  }
  function liveCall(name, args) {
    return client.rpc(name, args).then(function (res) {
      if (res && res.error) return liveFail(res.error);
      return { ok: true, data: res ? res.data : null };
    });
  }

  // Everything needed to join the household's running trial: { ok, data: { me, trial, members, moments, swaps, actions } }.
  var liveLoad = guarded(function (householdId) {
    if (!UUID.test(String(householdId || ""))) return Promise.resolve(fail("invalid_input"));
    return liveCall("live_load", { p_household: householdId });
  }, { user: true });

  // Shares a live trial the app has just started: { ok, trial_id }.
  // config { days, quiet: { from, to }, breed, lid, species }; moments [{ id, kind, g, at, win }]; cover { morning: userId, ... }.
  var liveStart = guarded(function (householdId, config, moments, cover, clientId, actionId) {
    if (!UUID.test(String(householdId || "")) || !CLIENT_ID.test(String(clientId || "")) || !CLIENT_ID.test(String(actionId || ""))) return Promise.resolve(fail("invalid_input"));
    var list = (Array.isArray(moments) ? moments : []).map(function (x) { return { id: x.id, kind: x.kind, g: x.g, at: x.at, win: x.win }; });
    return liveCall("live_start", { p_household: householdId, p_config: config || {}, p_moments: list, p_cover: cover || {},
      p_client_id: clientId, p_client_action_id: actionId }).then(function (r) { return r.ok ? { ok: true, trial_id: r.data } : r; });
  }, { user: true });

  // One action: { kind, moment, payload, client_id, cid, at (ms) }. Resolves to { ok, result: { status, seq, ... } }.
  var liveAct = guarded(function (trialId, a) {
    a = a || {};
    if (!UUID.test(String(trialId || "")) || !CLIENT_ID.test(String(a.client_id || "")) || !CLIENT_ID.test(String(a.cid || ""))) return Promise.resolve(fail("invalid_input"));
    return liveCall("live_act", { p_trial: trialId, p_kind: String(a.kind || ""), p_moment: a.moment || null, p_payload: a.payload || {},
      p_client_id: a.client_id, p_client_action_id: a.cid, p_occurred_at: new Date(a.at || Date.now()).toISOString() })
      .then(function (r) { return r.ok ? { ok: true, result: r.data } : r; });
  }, { user: true });

  // One action replayed from the offline queue (supabase/migrations/0032_offline_households.sql, offlineHouseholds flag):
  // as liveAct, plus the phone's clock when sending (p_sent_at), so the server can move the action's time onto its own
  // clock before settling conflicts. Resolves to { ok, result: { status: applied | already_done | superseded | duplicate, ... } }.
  var liveReplay = guarded(function (trialId, a) {
    a = a || {};
    if (!UUID.test(String(trialId || "")) || !CLIENT_ID.test(String(a.client_id || "")) || !CLIENT_ID.test(String(a.cid || ""))) return Promise.resolve(fail("invalid_input"));
    return liveCall("live_replay", { p_trial: trialId, p_kind: String(a.kind || ""), p_moment: a.moment || null, p_payload: a.payload || {},
      p_client_id: a.client_id, p_client_action_id: a.cid, p_occurred_at: new Date(a.at || Date.now()).toISOString(), p_sent_at: new Date().toISOString() })
      .then(function (r) { return r.ok ? { ok: true, result: r.data } : r; });
  }, { user: true });

  // What happened after seq `after`: { ok, data: { status, seq, cover, swaps, actions } }.
  var liveSince = guarded(function (trialId, after) {
    if (!UUID.test(String(trialId || ""))) return Promise.resolve(fail("invalid_input"));
    return liveCall("live_since", { p_trial: trialId, p_after: Math.max(0, Math.floor(+after || 0)) });
  }, { user: true });

  // Saves this device's copy of the trial after applying the log up to seq: { ok, stored }.
  var liveSnapshot = guarded(function (trialId, seq, state) {
    if (!UUID.test(String(trialId || ""))) return Promise.resolve(fail("invalid_input"));
    var clean;
    try { clean = cleanState(state); } catch (e) { return Promise.resolve(fail("invalid_input")); }
    return liveCall("live_save_snapshot", { p_trial: trialId, p_seq: Math.floor(+seq || 0), p_state: clean })
      .then(function (r) { return r.ok ? { ok: true, stored: r.data === true } : r; });
  }, { user: true });

  // Listens to the household: handlers.action(row) for each new log row, handlers.presence([{ uid, name }]) when who is
  // online changes, handlers.status("live" | "error" | "closed"). meta { name } is shared with the other members (a
  // first name only; never a place). Resolves to { ok, close(), retrack(meta) }, or realtime_unavailable.
  var liveConnect = guarded(function (householdId, meta, handlers) {
    handlers = handlers || {};
    var hid = String(householdId || "");
    if (!UUID.test(hid)) return Promise.resolve(fail("invalid_input"));
    if (typeof client.channel !== "function") return Promise.resolve(liveFail("realtime_unavailable"));
    var call = function (name, value) { try { if (typeof handlers[name] === "function") handlers[name](value); } catch (e) { /* a broken handler must not stop the channel */ } };
    var first = function (m) { var n = String((m && m.name) || ""); if (typeof window.TRPlainText === "function") n = window.TRPlainText(n); return clip(n.trim().split(/\s+/)[0], 20) || ""; };   // first names only, plain text (presence goes over the socket, not timedFetch)
    var info = { uid: currentUser.id, name: first(meta) };
    var ch;
    try {
      if (client.realtime && typeof client.realtime.setAuth === "function") { var p = client.realtime.setAuth(); if (p && typeof p.catch === "function") p.catch(function () {}); }
      ch = client.channel("live:" + hid, { config: { private: true, presence: { key: currentUser.id } } });
      ch.on("postgres_changes", { event: "INSERT", schema: "public", table: "live_actions", filter: "household_id=eq." + hid }, function (p) {
        var r = p && p.new; if (!r) return;
        call("action", { seq: r.seq, actor: r.actor, kind: r.kind, moment_id: r.moment_id, payload: r.payload || {}, occurred_at: r.occurred_at, created_at: r.created_at, client_action_id: r.client_action_id });
      });
      ch.on("presence", { event: "sync" }, function () {
        var state = ch.presenceState() || {}, out = [];
        Object.keys(state).forEach(function (k) { var m = (state[k] || [])[0]; if (m && m.uid) out.push({ uid: m.uid, name: first(m) }); });
        call("presence", out);
      });
      ch.subscribe(function (status) {
        if (status === "SUBSCRIBED") { call("status", "live"); try { ch.track(info); } catch (e) { /* presence is a nicety */ } }
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") call("status", "error");
        else if (status === "CLOSED") call("status", "closed");
      });
    } catch (e) { return Promise.resolve(liveFail("realtime_unavailable")); }
    return Promise.resolve({
      ok: true,
      close: function () { try { client.removeChannel(ch); } catch (e) { /* already gone */ } },
      retrack: function (m) { info.name = first(m); try { ch.track(info); } catch (e) { /* presence is a nicety */ } }
    });
  }, { user: true });

  // Reminders from the server (worker/push). platform "web" with the browser's PushSubscription keys, or "apns" / "fcm"
  // with the device token from the native app.
  var pushSubscribe = guarded(function (platform, endpoint, p256dh, authKey) {
    return liveCall("push_subscribe", { p_platform: String(platform || ""), p_endpoint: String(endpoint || "").slice(0, 1000),
      p_p256dh: p256dh || null, p_auth: authKey || null }).then(function (r) { return r.ok ? { ok: true, id: r.data } : r; });
  }, { user: true });
  var pushUnsubscribe = guarded(function (endpoint) {
    return liveCall("push_unsubscribe", { p_endpoint: String(endpoint || "").slice(0, 1000) }).then(function (r) { return r.ok ? { ok: true } : r; });
  }, { user: true });
  // { live_reminders, quiet_from, quiet_to, tz } or null when never set.
  var pushPrefs = guarded(async function () {
    var res = await client.from("push_prefs").select("live_reminders, quiet_from, quiet_to, tz").limit(1);
    if (res && res.error) return fail(classify(res.error, res.status));
    return { ok: true, prefs: res.data && res.data[0] ? res.data[0] : null };
  }, { user: true });
  var pushSetPrefs = guarded(function (p) {
    p = p || {};
    var q = function (h) { return h == null || h === "" ? null : Math.max(0, Math.min(23, Math.floor(+h))); };
    return liveCall("push_set_prefs", { p_live_reminders: p.live_reminders !== false, p_quiet_from: q(p.quiet_from), p_quiet_to: q(p.quiet_to),
      p_tz: String(p.tz || "Europe/London").slice(0, 64) }).then(function (r) { return r.ok ? { ok: true } : r; });
  }, { user: true });

  /* ---------- Pilot kit (0018_pilot.sql; features/pilot) ---------- */

  // Join a pilot group with an invite code. Resolves to { ok, cohort (its name), joined_at, already }.
  // A wrong, cancelled, expired or used-up code is one answer: pilot_code_invalid (and counts towards the limit).
  var pilotJoin = guarded(async function (code) {
    var c = normaliseCode(code);
    if (c.length < 6) return fail("pilot_code_invalid");
    var res = await client.rpc("pilot_join", { p_code: c });
    if (res && res.error) return fail(classify(res.error, res.status));
    var r = res.data || {};
    if (r.ok !== true) return fail(r.error === "pilot_already_joined" ? "pilot_already_joined" : "pilot_code_invalid");
    return { ok: true, cohort: String(r.cohort || ""), joined_at: r.joined_at || null, already: r.already === true };
  }, { user: true });

  // Your pilot group: { ok, cohort: { label, joined_at } or null }.
  var pilotMe = guarded(async function () {
    var res = await client.rpc("pilot_me");
    if (res && res.error) return fail(classify(res.error, res.status));
    var r = res.data;
    return { ok: true, cohort: r && r.cohort ? { label: String(r.cohort), joined_at: r.joined_at || null } : null };
  }, { user: true });

  // Leave the pilot group. Feedback already sent stays until it is deleted.
  var pilotLeave = guarded(function () { return rpcVoid("pilot_leave", {}); }, { user: true });

  // Sends one piece of feedback, exactly as the person saw it before pressing Send:
  // { id (a random id made on the phone, so a retry is not saved twice), what, rating (1-5 or null), context, image }.
  var pilotSendFeedback = guarded(async function (item) {
    item = item || {};
    var id = String(item.id || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return fail("invalid_input");
    var rating = item.rating == null ? null : Math.round(+item.rating);
    if (rating != null && !(rating >= 1 && rating <= 5)) return fail("invalid_input");
    var what = clip(item.what, 4000);
    if (!what && rating == null) return fail("invalid_input");
    var image = typeof item.image === "string" && item.image ? item.image : null;
    var res = await client.rpc("pilot_send_feedback", { p_client_id: id, p_what: what, p_rating: rating,
      p_context: item.context && typeof item.context === "object" ? item.context : {}, p_image: image });
    if (res && res.error) return fail(classify(res.error, res.status));
    return { ok: true, id: res.data || null };
  }, { user: true });

  /* ---------- "Puppy's here" companion (0023_companion.sql; companion flag, docs/companion.md) ----------
     The records of the first weeks after the animal comes home. The app keeps them on the device and, signed in, a copy
     here: companionSavePet (add or update a record; only the owner shares it with the household), companionPush
     (entries changed on this device), companionPull (records and entries changed since a time) and companionDeletePet.
     Errors keep their own codes (COMPANION_CODES), which the app words itself (strings-companion.json, companion.error.*). */
  var COMPANION_CODES = ["not_household_member", "too_many_pets", "too_many_entries"];
  function companionFail(err) {
    var msg = String((err && (err.message || err.msg)) || "").trim();
    if (COMPANION_CODES.indexOf(msg) >= 0) return { ok: false, error: { code: msg, message: msg } };
    return fail(classify(err));
  }
  function companionCall(name, args) {
    return client.rpc(name, args).then(function (res) {
      if (res && res.error) return companionFail(res.error);
      return { ok: true, data: res ? res.data : null };
    });
  }
  // pet { id, species, name, born, age_weeks, arrived, household, updated (ms) }. Resolves to { ok, data: { id, mine, household_id } }.
  var companionSavePet = guarded(function (pet) {
    pet = pet || {};
    if (!UUID.test(String(pet.id || ""))) return Promise.resolve(fail("invalid_input"));
    return companionCall("companion_save_pet", { p_pet: { id: pet.id, species: pet.species, name: clip(pet.name, 40) || "", born: pet.born || null,
      age_weeks: pet.age_weeks == null ? null : Math.round(+pet.age_weeks), arrived: pet.arrived, household: pet.household || null, updated: Math.round(+pet.updated || Date.now()) } });
  }, { user: true });
  // Up to 200 entries [{ id, kind, at, data, deleted, updated }]. Resolves to { ok, data: number applied }.
  var companionPush = guarded(function (petId, entries) {
    if (!UUID.test(String(petId || "")) || !Array.isArray(entries) || !entries.length || entries.length > 200) return Promise.resolve(fail("invalid_input"));
    var list = entries.map(function (e) { return { id: e.id, kind: e.kind, at: Math.round(+e.at), data: e.data || {}, deleted: e.deleted === true, updated: Math.round(+e.updated || Date.now()) }; });
    return companionCall("companion_push", { p_pet: petId, p_entries: list });
  }, { user: true });
  // since: an ISO time or null. Resolves to { ok, data: { now, more, pets, entries } }.
  var companionPull = guarded(function (since) {
    return companionCall("companion_pull", { p_since: since || null });
  }, { user: true });
  var companionDeletePet = guarded(function (petId) {
    if (!UUID.test(String(petId || ""))) return Promise.resolve(fail("invalid_input"));
    return companionCall("companion_delete_pet", { p_pet: petId });
  }, { user: true });

  /* ---------- Upload waiting progress at the right moments ---------- */
  if (enabled && typeof window.addEventListener === "function") {
    window.addEventListener("online", function () { if (pending) flushPush(); });
    window.addEventListener("pagehide", function () { if (pending) flushPush(); });
    var doc = window.document;
    if (doc && typeof doc.addEventListener === "function") {
      doc.addEventListener("visibilitychange", function () { if (doc.visibilityState === "hidden" && pending) flushPush(); });
    }
  }

  window.TRCloud = {
    enabled: enabled,
    init: init,
    signIn: signIn,
    verifyCode: verifyCode,
    signInWithTokenHash: signInWithTokenHash,
    signOut: signOut,
    user: user,
    onChange: onChange,
    saveProfile: saveProfile,
    recordConsent: recordConsent,
    pushProgress: pushProgress,
    pullProgress: pullProgress,
    mergeOnFirstSignIn: mergeOnFirstSignIn,
    createHousehold: createHousehold,
    createInvite: createInvite,
    acceptInvite: acceptInvite,
    listHousehold: listHousehold,
    issueCertificate: issueCertificate,
    verifyCertificate: verifyCertificate,
    startTestAttempt: startTestAttempt,
    submitTestAttempt: submitTestAttempt,
    deleteAccount: deleteAccount,
    exportMyData: exportMyData,
    getProfile: getProfile,
    listMeetups: listMeetups,
    createMeetup: createMeetup,
    joinMeetup: joinMeetup,
    leaveMeetup: leaveMeetup,
    cancelMeetup: cancelMeetup,
    reportMeetup: reportMeetup,
    reportUser: reportUser,
    blockUser: blockUser,
    meetupRules: meetupRules,
    organiserStatus: organiserStatus,
    organiserVerify: organiserVerify,
    joinMeetupWaitlist: joinMeetupWaitlist,
    myMeetups: myMeetups,
    meetupCheckin: meetupCheckin,
    meetupNotices: meetupNotices,
    meetupNoticesSeen: meetupNoticesSeen,
    looksLikeAddress: looksLikeAddress,
    VENUE_TYPES: VENUE_TYPES.slice(),
    hasContactDetails: hasContactDetails,
    areaKey: areaKey,
    listEntitlements: listEntitlements,
    householdPass: householdPass,
    accessToken: accessToken,
    emailHouseholdInvite: emailHouseholdInvite,
    // Live households
    liveLoad: liveLoad,
    liveStart: liveStart,
    liveAct: liveAct,
    liveReplay: liveReplay,
    liveSince: liveSince,
    liveSnapshot: liveSnapshot,
    liveConnect: liveConnect,
    pushSubscribe: pushSubscribe,
    pushUnsubscribe: pushUnsubscribe,
    pushPrefs: pushPrefs,
    pushSetPrefs: pushSetPrefs,
    LIVE_CODES: LIVE_CODES.slice(),
    CONDUCT_VERSION: CONDUCT_VERSION,
    REPORT_REASONS: REASONS.slice(),
    // Partner portal
    partnerOrgs: partnerOrgs,
    createPartnerOrg: createPartnerOrg,
    updatePartnerOrg: updatePartnerOrg,
    listPartnerMembers: listPartnerMembers,
    invitePartnerColleague: invitePartnerColleague,
    joinPartnerOrg: joinPartnerOrg,
    removePartnerMember: removePartnerMember,
    createPartnerInvite: createPartnerInvite,
    revokePartnerInvite: revokePartnerInvite,
    partnerDashboard: partnerDashboard,
    logPartnerExport: logPartnerExport,
    partnerActivity: partnerActivity,
    partnerInviteInfo: partnerInviteInfo,
    joinPartnerCohort: joinPartnerCohort,
    setPartnerSharing: setPartnerSharing,
    sharePartnerProgress: sharePartnerProgress,
    myPartnerCohorts: myPartnerCohorts,
    leavePartnerCohort: leavePartnerCohort,
    partnerLink: partnerLink,
    colleagueLink: colleagueLink,
    partnerColourOk: partnerColourOk,
    contrastWithWhite: contrastWithWhite,
    PARTNER_SHARE_VERSION: PARTNER_SHARE_VERSION,
    PARTNER_TYPES: PARTNER_TYPES.slice(),
    // Pilot kit
    pilotJoin: pilotJoin,
    pilotMe: pilotMe,
    pilotLeave: pilotLeave,
    pilotSendFeedback: pilotSendFeedback,
    // "Puppy's here" companion
    companionSavePet: companionSavePet,
    companionPush: companionPush,
    companionPull: companionPull,
    companionDeletePet: companionDeletePet,
    COMPANION_CODES: COMPANION_CODES.slice()
  };
})();
