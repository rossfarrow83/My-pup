/* The demo's banner and presenter panel (docs/demo.md), on every page of the demo build (scripts/demo.mjs). Never part
   of www/: the shipped app does not load it.
   - The banner: "Demo with sample data. Draft content, not yet reviewed by a vet. Nothing you enter is sent anywhere."
     in English, German or Welsh, at the top of every page, in the page's flow (it never covers the app's controls).
   - "Demo tour": a panel under the banner with the key moments, a language switch (en, de, cy) and "Reset demo". A stop
     on another page (the partner portal, the admin console) opens that page with ?tour=<stop>, and the stop runs there.
     Stops set the state through the app's own helpers (window.TR: S, DEF, merge, save, go, addWebPass), the way the
     tests do (tests/all-flags.js passed(); tests/lib/sim.js; scripts/store/screenshots.json demoState as the seed).
   - Stops added on 25 December 2026: the adult rescue dog and an older dog (the rescue course, its own art), a game
     open in another tab, large text (24 px, emulated), a busy service said plainly, and the topic guide pages and their
     index (the demo's copies of www/guides/, which stay noindex). The ones that pretend something ("another tab", "large
     text", "busy") say "simulated" in their label, and undo it when another stop is chosen.
   - Email and name fields are filled with obvious sample values (sam@example.test, Sam) when they are empty.
   The demo's own settings (the language) are kept under trialrun.demo.v1 (inside the demo's storage, demo-kit/net.js). */
(function () {
  "use strict";
  var STR = window.TR_DEMO_STRINGS || {};
  var SEED = window.TR_DEMO_SEED || {};
  var LANGS = ["en", "de", "cy"], NAMES = { en: "English", de: "Deutsch", cy: "Cymraeg" };
  var KEY = "trialrun.demo.v1";
  var me = document.currentScript && document.currentScript.src;
  var BASE = new URL("../", me || location.href).href;           /* the demo's root (demo-kit/ sits in it) */
  var here = location.href.slice(BASE.length).split(/[?#]/)[0];
  var PAGE = here === "" || here === "index.html" ? "app" : /^partners\//.test(here) ? "partners" : /^admin\//.test(here) ? "admin" :
    /^guides\/((de|cy)\/)?(index\.html)?$/.test(here) ? "guides" : /^guides\/((de|cy)\/)?how-to-toilet-train-a-puppy\.html$/.test(here) ? "guide" : "other";
  var params = new URLSearchParams(location.search);

  /* ---------- settings ---------- */
  var store = { get: function () { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { return {}; } },
    set: function (o) { try { localStorage.setItem(KEY, JSON.stringify(Object.assign(store.get(), o))); } catch (e) { /* no storage: this page only */ } } };
  var lang = function () { var l = store.get().lang; return LANGS.indexOf(l) >= 0 ? l : "en"; };
  var t = function (k, vars) {
    var s = (STR[lang()] && STR[lang()][k]) || (STR.en && STR.en[k]) || k;
    return String(s).replace(/\{(\w+)\}/g, function (m, n) { return vars && vars[n] != null ? vars[n] : m; });
  };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };

  /* ---------- reset: before the app reads anything ---------- */
  function clearAll() {
    var keep = store.get().lang;
    try { localStorage.clear(); sessionStorage.clear(); } catch (e) { /* nothing stored */ }
    if (keep) {
      store.set({ lang: keep });
      /* The app starts in the demo's language, not the browser's: the language is the one thing of the app's own state
         a reset keeps (read by the app's content loader; without a version the rest of the app starts from scratch). */
      try { localStorage.setItem("trialrun.v1", JSON.stringify({ locale: keep })); } catch (e) { /* nothing stored */ }
    }
  }
  var wasReset = params.get("reset") === "1";
  if (wasReset) {
    /* Cleared again here, as the page that asked may have saved something on its way out. */
    clearAll();
    params.delete("reset");
    history.replaceState(null, "", location.pathname + (params.toString() ? "?" + params : "") + location.hash);
  }

  /* ---------- the stops ---------- */
  var wait = function (test, ms) {
    return new Promise(function (res, rej) {
      var until = Date.now() + (ms || 15000);
      (function again() { var v; try { v = test(); } catch (e) { v = null; } if (v) return res(v); if (Date.now() > until) return rej(new Error("Demo: timed out")); setTimeout(again, 80); })();
    });
  };
  var $ = function (sel) { return document.querySelector(sel); };
  var click = function (sel, ms) { return wait(function () { return $(sel); }, ms).then(function (el) { el.click(); return el; }); };
  var appReady = function () { return wait(function () { return window.TR && window.TR.ready === true && window.TR.S; }, 30000); };
  var TR = function () { return window.TR; };
  /* The sample learner: scripts/store/screenshots.json demoState (the App Review demo account's progress), the puppy
     course chosen, through the app's own DEF() and merge(). Returns true when it had to be put in place (a reload). */
  function seeded(id, course) {
    var T = TR();
    pass();
    if (T.S.onboard && T.S.onboard.done && T.S.trackSet) {
      /* The dog course the stop needs (the adult rescue dog's stops need the rescue course; every other stop the puppy
         course): switched with the app's own swapTrack (the other course's progress waits in S.spare), then reloaded,
         as the app does, since the course is fixed for a page load. */
      var want = course === "rescue" ? "rescue" : "puppy", now = T.S.track === "rescue" ? "rescue" : "puppy";
      if (now === want || T.S.species === "cat" || typeof T.swapTrack !== "function") return Promise.resolve();
      T.swapTrack(want);
      if (want === "rescue") {
        /* The sample rescue learner: past the first run, a sample adult dog called Rex (as tests/adultdog.js has it). */
        T.S.onboard = Object.assign({}, T.S.onboard, { done: true, step: "done" });
        if (!T.S.pup || !T.S.pup.name) T.S.pup = Object.assign({}, T.S.pup, { name: "Rex", look: 1 });
        if (!T.S.match || !T.S.match.done) T.S.match = { step: 0, a: {}, done: true };
      }
      T.S.track = want; T.S.view = "road"; T.save();
      location.replace(BASE + "index.html?tour=" + id);
      return new Promise(function () { /* the page is reloading */ });
    }
    var s = T.merge(T.DEF(), SEED);
    /* Sound on, with sound captions (docs/sound.md), so the new sounds can be heard after the presenter's first tap and
       read in a room with the sound off; the app's own default stays off. Turned off in Me, Settings, as usual. */
    Object.assign(s, { speciesSet: true, species: "dog", trackSet: true, locale: T.S.locale, sound: true });
    T.setS(s); T.save();
    try { localStorage.setItem("trialrun.sound.v1", JSON.stringify({ v: 1, vol: { master: 0.8, ambience: 0.5, puppy: 0.8, ui: 0.6 }, fewer: false, captions: true, vibrate: "auto", asked: true, stored: true })); } catch (e) { /* no storage */ }
    location.replace(BASE + "index.html?tour=" + id);
    return new Promise(function () { /* the page is reloading */ });
  }
  /* A learner pass, as tests/all-flags.js gives one (payments is on: without one, the trial and the test open the
     paywall). The paywall itself is one tap away: Me, the pass card. */
  var pass = function () { var T = TR(); if (typeof T.addWebPass === "function") T.addWebPass("learner", "cs_demo_sample", "uk"); };
  /* Scrolls the app's screen (not the page) to an element. */
  var into = function (el) { el = typeof el === "string" ? $(el) : el; var v = $("#view"); if (el && v) v.scrollTop += el.getBoundingClientRect().top - v.getBoundingClientRect().top - 8; };
  /* The realistic game's first key day, played on to just after noon: the clock runs through the game's own engine
     (TR.sim()), and each card that comes up on the way is answered with its first choice, through the screen, as
     tests/lib/sim.js answers them. */
  function midDay() {
    var m = TR().sim && TR().sim(); if (!m) return;
    var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    var guard = 0;
    var step = function () {
      var v = m.getView({});
      if (v.clock.minuteOfDay >= 12 * 60 + 10 || guard++ > 1500) { TR().rerender(); var main = $("#view"); if (main) main.scrollTop = 0; return; }
      if (v.decision) {
        TR().rerender();
        return sleep(60).then(function () { var o = $("#sim-card [data-sim-opt]"); if (o) o.click(); return sleep(40); })
          .then(function () { var c = $('[data-sim="choose"]'); if (c) c.click(); return sleep(80); }).then(step);
      }
      m.step(1);
      return guard % 50 ? step() : sleep(0).then(step);
    };
    return step();
  }
  /* The realistic puppy game under way (the sample learner's quick game, its first key day), as the sim stop starts it. */
  function gameOn(id) {
    return seeded(id).then(function () { return show("trial"); })
      .then(function () { return wait(function () { return $('[data-sim="start"]') || $("#sim-session") || $("#sim-bar"); }, 20000); })
      .then(function () { if ($("#sim-bar [data-sim-act]")) return; return Promise.resolve($('[data-sim-mode="quick"][aria-pressed="false"]') && click('[data-sim-mode="quick"]'))
        .then(function () { return $('[data-sim="start"]') ? click('[data-sim="start"]') : null; })
        .then(function () { return click('[data-sim-session="0"]', 20000); })
        .then(function () { return wait(function () { return $("#sim-bar [data-sim-act]"); }, 20000); }); });
  }
  var show = function (view) { TR().go(view); return wait(function () { return TR().S.view === view && $("#view h1, #view h2"); }); };
  var focusView = function () { var v = $("#view h1") || $("#view"); if (v) { if (!v.hasAttribute("tabindex")) v.setAttribute("tabindex", "-1"); v.focus({ preventScroll: true }); } };

  var STOPS = [
    /* A fresh start: everything the demo saved is cleared (as Reset demo), then the app's first screen. */
    { id: "first", page: "app", run: function () {
      if (!TR().S.trackSet && !TR().S.speciesSet && !TR().S.onboard.done) return Promise.resolve();
      location.replace(BASE + "index.html?reset=1&tour=first"); return new Promise(function () {});
    } },
    { id: "sim", page: "app", run: function () { return gameOn("sim").then(midDay); } },
    { id: "lesson", page: "app", run: function () {
      return seeded("lesson").then(function () { return show("learn"); }).then(function () { return click('#view [data-lesson="1"]'); });
    } },
    /* The draft lesson clip (lessonClips, docs/lesson-clips.md) on lesson 1's first card, started as the person's own
       "Watch" would (the tap on this stop asked for it). Only English has clips: in German and Welsh the card shows none. */
    { id: "clip", page: "app", run: function () {
      return seeded("clip").then(function () { TR().S.learn.open = null; return show("learn"); }).then(function () { return click('#view [data-lesson="1"]'); })
        .then(function () { return wait(function () { return $('#view [data-act="lcplay"]'); }, 6000).catch(function () { return null; }); })
        .then(function (b) {
          if (!b) return;
          into(".lclip"); b.click();
          return wait(function () { return $("#view .lclip video"); }, 6000).then(function (v) { into(".lclip"); var p = v.play && v.play(); if (p && p.catch) p.catch(function () { /* the player waits for a press */ }); }, function () {});
        });
    } },
    { id: "theory", page: "app", run: function () {
      return seeded("theory").then(function () { return show("test"); }).then(function () { return click('#view [data-act="mcstart"]'); });
    } },
    { id: "certificate", page: "app", run: function () {
      return seeded("certificate").then(function () {
        /* As tests/all-flags.js passed(): the three test parts and the trial done, a learner pass, a certificate code. */
        var T = TR(), X = T.S.test;
        Object.assign(X.mc, { status: "done", passed: true, score: 18, total: 20 });
        Object.assign(X.hz, { status: "done", passed: true, found: [1, 2, 3, 4, 5, 6] });
        Object.assign(X.rd, { status: "done", passed: true, score: 2 });
        T.S.trial.status = "done"; T.S.road.trialDone = true; T.S.certOnline = T.S.certOnline || { code: "TRDEMO0SAMPLE", link: "" };
        /* The seed has the breed questions done but no answers kept (the certificate would say "Not answered"), so the
           sample learner gets sample answers (option numbers in content/<lang>/matcher.json) for the tour. */
        if (T.S.match && T.S.match.done && (!T.S.match.a || T.S.match.a.alone === undefined)) T.S.match.a = Object.assign({ alone: 1, ex: 1, home: 1, groom: 1, budget: 1, exp: 0, kids: 1 }, T.S.match.a);
        T.save();
        return show("pass");
      });
    } },
    /* Me in sections (meGroups, docs/me-groups.md): the contents list and the five sections, the first open. The sample
       learner is in a sample pilot group (TRDemoSample pilotMe), so the Community section has the pilot and the pilot
       surveys cards; the group's name shows once the app has asked for it. */
    { id: "me", page: "app", run: function () {
      return seeded("me").then(function () { return show("me"); })
        .then(function () { return wait(function () { return $("#view #me-toc") && $("#view .me-sec"); }, 10000); })
        .then(function () { return wait(function () { var c = $("#me-pilot"); return c && /\(sample\)/.test(c.textContent); }, 6000).catch(function () { return null; }); })
        .then(function () { var v = $("#view"); if (v) v.scrollTop = 0; });
    } },
    /* The pilot's entry survey (pilotSurveys, docs/pilot-surveys.md), opened from its offer on the Road with the offer's
       own Start button. Once the tour has finished the course (the certificate stop) the Road offers the exit survey
       instead, so the entry survey is opened from Me's Pilot surveys card, as a participant would. */
    { id: "psurvey", page: "app", run: function () {
      var joined = function () { try { var p = JSON.parse(localStorage.getItem("trialrun.pilot.v1") || "null"); return !!(p && p.joined); } catch (e) { return false; } };
      return seeded("psurvey")
        .then(function () { return wait(joined, 10000).catch(function () { return null; }); })
        .then(function () { return show("road"); })
        .then(function () { TR().rerender(); return wait(function () { return $('#psv-offer [data-act="psvopen"][data-survey="entry"]'); }, 5000).catch(function () { return null; }); })
        .then(function (b) {
          if (b) { into("#psv-offer"); b.click(); return; }
          return show("me").then(function () { return click('#me-psv [data-act="psvopen"][data-survey="entry"]', 10000); });
        })
        .then(function () { return wait(function () { return TR().S.view === "psurvey" && $("#view #psv-form"); }, 10000); });
    } },
    { id: "household", page: "app", run: function () {
      return seeded("household").then(function () {
        var T = TR(); T.S.house.people = ["Sam", "Alex", "Jo"];
        /* the trial's set-up screen, where the household shares a live trial: a sample trial under way is put back */
        if (T.S.sim && T.S.sim.phase && T.S.sim.phase !== "idle" && typeof T.resetTrial === "function") T.resetTrial();
        T.save();
        return show("trial");
      }).then(function () { return wait(function () { return $('[data-sim-mode="live"]') || $("#lh-panel"); }, 20000); })
        .then(function () { if ($('[data-sim-mode="live"][aria-pressed="false"]')) $('[data-sim-mode="live"]').click(); return wait(function () { return $("#lh-panel") || $("#view [data-carer]"); }); });
    } },
    { id: "companion", page: "app", run: function () { return seeded("companion").then(function () { return show("companion"); }); } },
    { id: "meetups", page: "app", run: function () {
      return seeded("meetups").then(function () { TR().S.local.area = TR().S.local.area || "Sampleton"; TR().save(); return show("local"); })
        .then(function () { return wait(function () { return $("#meetups .meetups, #no-meetups"); }, 10000).catch(function () { return null; }); })
        .then(function () { into("#meetups"); });
    } },
    { id: "qa", page: "app", run: function () {
      return seeded("qa").then(function () { return show("qa"); })
        .then(function () { return wait(function () { return $("#view [data-qaq]") || $("#view .qa-list"); }, 10000).catch(function () { return null; }); })
        .then(function (el) { if (el) into(el); });
    } },
    /* The adult rescue dog (art2 with the rescue course, docs/adult-dog-art.md): the rescue course's dog tab, its own
       adult dog alive in its room, drawn in the puppy's style (a stand-in drawing, draft art). The rescue flag is off in the app as
       shipped; the demo has every flag on. */
    { id: "rescue", page: "app", run: function () {
      return seeded("rescue", "rescue").then(function () {
        var T = TR();
        /* the older dog (the next stop) put back to the adult first, as a person would in Me */
        if (T.S.pup && T.S.pup.greyMuzzle) return show("me").then(function () { return click('[data-act="a2grey"][aria-pressed="true"]', 8000); });
      }).then(function () { return show("trial"); })
        .then(function () { return wait(function () { return $("#view svg.pr-adult"); }, 10000); })
        .then(function () { var v = $("#view"); if (v) v.scrollTop = 0; });
    } },
    /* An older dog: Me's "Grey muzzle (an older dog)" choice in the rescue course, pressed with the app's own button. */
    { id: "older", page: "app", run: function () {
      /* The choice sits after the coat patterns, in Me's section with the looks (meGroups: opened with its own button
         when closed; in a <details> without meGroups). */
      var reveal = function () {
        var g = $("#a2-grey"); if (!g) return null;
        var det = g.closest("details"); if (det) det.open = true;
        var body = g.closest(".me-sec-body"), btn = body && body.hidden && document.querySelector('[aria-controls="' + body.id + '"]');
        if (btn) btn.click();
        return $("#a2-grey");
      };
      return seeded("older", "rescue").then(function () { return show("me"); })
        .then(function () { return wait(reveal, 8000); })
        .then(function () {
          var b = $('[data-act="a2grey"]');
          if (b && b.getAttribute("aria-pressed") !== "true") b.click();
          return wait(function () { var x = $('[data-act="a2grey"]'); return x && x.getAttribute("aria-pressed") === "true" && reveal(); }, 8000);
        })
        .then(function () {
          /* the choice at the bottom of the screen, the looks and coat patterns (drawn as the older dog now) above it */
          var g = $("#a2-grey"), v = $("#view"); if (g && v) v.scrollTop += g.getBoundingClientRect().bottom - v.getBoundingClientRect().bottom + 16;
        });
    } },
    /* The game open in another tab (docs/robustness.md), simulated in this one tab: the demo writes the lock another tab
       would hold (trialrun.simtab.v1, a made-up tab id) and keeps it fresh, as that tab would, until "Play here instead"
       takes the game over (or another stop is chosen). */
    { id: "tabs", page: "app", run: function () {
      return gameOn("tabs").then(function () { fakeTab(true); TR().go("trial"); return wait(function () { return $('#view [data-act="simhere"]'); }, 8000); })
        .then(function () { var v = $("#view"); if (v) v.scrollTop = 0; });
    } },
    /* Large text: the browser's text size at 24 px, emulated in the page (html font-size 150%, which is what a 24 px
       default does to the app's rem sizes, and its one em-sized media query, the action bar's fold at 43.75em, read as
       1050 px). The puppy game's action bar folds into one row and More. Undone by any other stop. */
    { id: "bigtext", page: "app", run: function () {
      setBig(true);
      return gameOn("bigtext").then(midDay).then(function () { TR().rerender(); return wait(function () { return $("#sim-bar .sim-acts.folded"); }, 8000).catch(function () { return null; }); })
        .then(function () { var v = $("#view"); if (v) v.scrollTop = 0; });
    } },
    /* A busy service, said plainly (docs/robustness.md): a sample question to the AI helper in Learn, answered by the
       demo's stand-in as the helper's Worker answers when it is busy (503, code "busy"), so the app shows its own
       wording for it, in the app's language. The sample learner's consent to the helper is recorded in the demo's
       consent (the AI consent screen, aiConsent) is given first with its own button. Nothing is sent anywhere. */
    { id: "askerror", page: "app", run: function () {
      return seeded("askerror").then(function () { TR().S.learn.open = null; return show("learn"); })
        /* the AI helper's consent screen (aiConsent) first, if the sample learner has not agreed yet: agreed with its own
           button, as a person would (recorded in the demo's storage and by the stand-in accounts service) */
        .then(function () { return wait(function () { return $("#ask-box textarea") || $('#ask-box [data-act="aiagree"]'); }, 10000); })
        .then(function (el) { if (el.matches('[data-act="aiagree"]')) el.click(); })
        .then(function () { return wait(function () { return $("#ask-box textarea"); }, 10000); })
        .then(function (ta) {
          if (window.TRDemoSample) window.TRDemoSample.askBusy = true;
          ta.value = t("ask.sample"); ta.dispatchEvent(new Event("input", { bubbles: true }));
          var f = ta.closest("form"), b = f && f.querySelector('button[type="submit"]'); if (b) b.click();
          return wait(function () { return $("#ask-box .alert"); }, 10000);
        })
        .then(function () { into("#ask-box"); });
    } },
    { id: "cohort", page: "partners", run: function () { return portal(window.TRStandIns.ORG.id, "cohort"); } },
    { id: "council", page: "partners", run: function () { return portal(window.TRStandIns.COUNCIL.id, "area"); } },
    { id: "insights", page: "admin", run: function () { return click('.anav .tab[data-tab="insights"]', 20000); } },
    /* The Pilot tab's Trends (docs/pilot-trends.md): the two sample groups' weekly snapshots, scrolled to. */
    { id: "pilottrends", page: "admin", run: function () {
      return click('.anav .tab[data-tab="pilot"]', 20000)
        .then(function () { return wait(function () { return $("#pi-trends table"); }, 20000); })
        /* the Surveys section and the feedback load after Trends: scrolled once everything has loaded and the page's
           height has stayed the same for a moment */
        .then(function () { return wait(function () { return $("#pi-sv-entry") && !$("#tab-pilot .loading"); }, 15000).catch(function () { return null; }); })
        .then(function () { var h = -1, same = 0; return wait(function () { var n = document.documentElement.scrollHeight; same = n === h ? same + 1 : 0; h = n; return same >= 6; }, 6000).catch(function () { return null; }); })
        .then(function () { pageInto("#pi-trends"); });
    } },
    /* The Retention tab (docs/retention.md): the deletion schedule, off, with the stand-in's dry run. */
    { id: "retention", page: "admin", run: function () {
      return click('.anav .tab[data-tab="retention"]', 20000).then(function () { return wait(function () { return $("#rt-state"); }, 20000); })
        .then(function () { window.scrollTo(0, 0); });   /* from Trends, the page would stay scrolled down */
    } },
    /* A topic guide page (docs/seo.md, "Topic guides"): How to toilet train a puppy, made from the lesson cards word for
       word, with the lesson's draft clip (English only). The demo's copy of www/guides/; the pages are not published
       (noindex, nothing in the sitemap). In German and Welsh, the guide in that language. */
    { id: "guide", page: "guide", run: function () { window.scrollTo(0, 0); return wait(function () { return $("main h1, h1"); }, 10000); } },
    /* The guides index: the topic guides first, then "Coming soon" and the breed and place checklists. */
    { id: "guides", page: "guides", run: function () { window.scrollTo(0, 0); return wait(function () { return $("main h1, h1"); }, 10000); } }
  ];
  /* Scrolls a page that scrolls as a whole (the admin console) to an element, just under the banner, which sticks to the
     top there. */
  function pageInto(sel) {
    var el = $(sel); if (!el) return;
    window.scrollBy(0, el.getBoundingClientRect().top - (bar ? bar.getBoundingClientRect().bottom : 0) - 8);
  }
  function portal(org, tab) {
    return wait(function () { return $("#org-pick"); }, 20000).then(function (sel) {
      if (sel.value !== org) { sel.value = org; sel.dispatchEvent(new Event("change", { bubbles: true })); }
      return click('.ptabs .tab[data-tab="' + tab + '"]', 20000);
    });
  }
  /* Where each kind of stop is. The guides are in the demo's language (guides/de/, guides/cy/: the same pages). */
  var guideDir = function () { var l = lang(); return "guides/" + (l === "en" ? "" : l + "/"); };
  var PAGES = { app: "index.html", partners: "partners/", admin: "admin/", guide: function () { return guideDir() + "how-to-toilet-train-a-puppy.html"; }, guides: function () { return guideDir(); } };
  var pathOf = function (page) { var x = PAGES[page]; return typeof x === "function" ? x() : x; };
  var onPage = function (s) { return s.page === PAGE && (!/^guides?$/.test(s.page) || here.replace(/index\.html$/, "") === pathOf(s.page)); };

  /* ---------- what some stops pretend, undone by any other stop ---------- */
  /* Large text (the bigtext stop): the html element's class, and the action bar's fold read at a 24 px default. */
  var bigOn = !!store.get().big;
  var applyBig = function () { document.documentElement.classList.toggle("demo-bigtext", bigOn && PAGE === "app"); };
  function setBig(on) { bigOn = !!on; store.set({ big: bigOn }); applyBig(); }
  if (window.matchMedia) {
    var realMM = window.matchMedia.bind(window);
    window.matchMedia = function (q) { return realMM(bigOn && PAGE === "app" ? String(q).replace(/43\.75em/g, "1050px") : q); };
  }
  applyBig();
  /* Another tab (the tabs stop): the lock that tab would hold, kept fresh until this tab takes the game over. */
  var LOCK = "trialrun.simtab.v1", FAKE = "demo-other-tab", fakeBeat = 0;
  var lockNow = function () { try { return JSON.parse(localStorage.getItem(LOCK) || "null"); } catch (e) { return null; } };
  function fakeTab(on) {
    clearInterval(fakeBeat); fakeBeat = 0;
    var l = lockNow();
    if (!on) { if (l && l.tab === FAKE) { try { localStorage.removeItem(LOCK); } catch (e) { /* no storage */ } } return; }
    var put = function () { try { localStorage.setItem(LOCK, JSON.stringify({ tab: FAKE, at: Date.now() })); } catch (e) { /* no storage */ } };
    put();
    fakeBeat = setInterval(function () { var x = lockNow(); if (!x || x.tab !== FAKE) { clearInterval(fakeBeat); fakeBeat = 0; return; } put(); }, 2000);
  }
  function undoPretend(id) {
    if (id !== "tabs") fakeTab(false);
    if (id !== "bigtext" && bigOn) { setBig(false); if (PAGE === "app" && window.TR && window.TR.ready && typeof window.TR.rerender === "function") window.TR.rerender(); }
  }
  var stopById = function (id) { for (var i = 0; i < STOPS.length; i++) if (STOPS[i].id === id) return STOPS[i]; return null; };

  function go(id) {
    var s = stopById(id); if (!s) return;
    closePanel(false);
    status(t("opening", { stop: t("stop." + id) }));
    undoPretend(id);
    if (!onPage(s)) { location.assign(BASE + pathOf(s.page) + "?tour=" + id); return; }
    run(s);
  }
  function run(s) {
    var ready = s.page === "app" ? appReady() : Promise.resolve();
    document.documentElement.setAttribute("data-demo-busy", s.id);
    return ready.then(function () { return s.run(); }).then(function () {
      document.documentElement.removeAttribute("data-demo-busy");
      document.documentElement.setAttribute("data-demo-stop", s.id);
      if (s.page === "app") focusView();
      status("");
    }).catch(function (e) {
      document.documentElement.removeAttribute("data-demo-busy");
      console.warn("Demo: the stop " + s.id + " could not be set up (" + (e && e.message) + ")");
      status("");
    });
  }

  /* ---------- the banner ---------- */
  var bar, panel, btn, live;
  function status(msg) { if (live) live.textContent = msg; }
  function stopsHtml(page) {
    return STOPS.filter(function (s) { return s.page === page; }).map(function (s) {
      return '<li><button type="button" class="demo-stop" data-demo-stop="' + s.id + '">' + esc(t("stop." + s.id)) + "</button></li>";
    }).join("");
  }
  function draw() {
    var l = lang();
    bar.setAttribute("lang", l);
    bar.setAttribute("aria-label", t("region"));
    bar.innerHTML = '<div class="demo-row"><p class="demo-text">' + esc(t("banner")) + "</p>" +
      '<button type="button" class="demo-btn" id="demo-tour-btn" aria-expanded="false" aria-controls="demo-panel">' + esc(t("tour")) + "</button></div>" +
      '<div id="demo-panel" class="demo-panel" hidden>' +
        '<h2 class="demo-h">' + esc(t("tour")) + "</h2><p>" + esc(t("intro")) + "</p>" +
        '<h3 class="demo-g">' + esc(t("group.app")) + '</h3><ol class="demo-stops">' + stopsHtml("app") + "</ol>" +
        '<h3 class="demo-g">' + esc(t("group.partners")) + '</h3><ol class="demo-stops">' + stopsHtml("partners") + "</ol>" +
        '<h3 class="demo-g">' + esc(t("group.admin")) + '</h3><ol class="demo-stops">' + stopsHtml("admin") + "</ol>" +
        '<h3 class="demo-g">' + esc(t("group.guides")) + '</h3><ol class="demo-stops">' + stopsHtml("guide") + stopsHtml("guides") + "</ol>" +
        '<div class="demo-tools"><label for="demo-lang">' + esc(t("language")) + '</label> <select id="demo-lang">' +
          LANGS.map(function (x) { return '<option value="' + x + '" lang="' + x + '"' + (x === l ? " selected" : "") + ">" + NAMES[x] + "</option>"; }).join("") + "</select>" +
          '<button type="button" class="demo-btn" id="demo-reset" aria-describedby="demo-reset-note">' + esc(t("reset")) + "</button>" +
          '<p class="demo-note" id="demo-reset-note">' + esc(t("reset.note")) + "</p>" +
          '<button type="button" class="demo-btn" id="demo-close">' + esc(t("close")) + "</button></div>" +
      "</div>" + '<p class="demo-live" role="status" aria-live="polite"></p>';
    panel = bar.querySelector("#demo-panel"); btn = bar.querySelector("#demo-tour-btn"); live = bar.querySelector(".demo-live");
  }
  /* While the panel is open the rest of the page is inert: the panel lies over it (at 320 px over most of it), so
     nothing behind can be reached half covered, by pointer or keyboard. A click there still closes the panel. */
  function behind(on) {
    Array.prototype.forEach.call(document.body.children, function (el) {
      if (el === bar || /^(SCRIPT|STYLE|TEMPLATE)$/.test(el.tagName)) return;
      if (on && !el.inert) { el.inert = true; el.setAttribute("data-demo-inert", ""); }
      else if (!on && el.hasAttribute("data-demo-inert")) { el.inert = false; el.removeAttribute("data-demo-inert"); }
    });
  }
  function openPanel() { panel.hidden = false; btn.setAttribute("aria-expanded", "true"); behind(true); var f = panel.querySelector(".demo-stop"); if (f) f.focus(); }
  function closePanel(refocus) { if (!panel || panel.hidden) return; panel.hidden = true; btn.setAttribute("aria-expanded", "false"); behind(false); if (refocus !== false) btn.focus(); }
  /* Set once the presenter picks a language here, so the app's earlier choice does not undo it on the way out. */
  var chosen = false;
  function setLang(l) {
    if (LANGS.indexOf(l) < 0) return;
    store.set({ lang: l });
    chosen = true;
    var T = window.TR;
    if (PAGE === "app" && T && T.S && T.FLAGS && T.FLAGS.locales.indexOf(l) >= 0 && ((T.LOCALE && T.LOCALE.id) || T.S.locale) !== l) { T.S.locale = l; T.save(); location.reload(); return; }
    draw(); openPanel(); var s = bar.querySelector("#demo-lang"); if (s) s.focus();
  }
  function reset() {
    clearAll();
    location.replace(BASE + "index.html?reset=1");
  }

  function mount() {
    bar = document.createElement("section");
    bar.id = "demo-banner";
    document.documentElement.classList.add("demo", "demo-" + PAGE);
    draw();
    document.body.insertBefore(bar, document.body.firstChild);
    bar.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (b.id === "demo-tour-btn") { if (panel.hidden) openPanel(); else closePanel(); }
      else if (b.id === "demo-close") closePanel();
      else if (b.id === "demo-reset") reset();
      else if (b.dataset.demoStop) go(b.dataset.demoStop);
    });
    bar.addEventListener("change", function (e) { if (e.target.id === "demo-lang") setLang(e.target.value); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && panel && !panel.hidden) { e.stopPropagation(); closePanel(); } }, true);
    document.addEventListener("click", function (e) { if (panel && !panel.hidden && !bar.contains(e.target)) closePanel(false); });

    /* A stop asked for by another page (or by a stop that reloaded this one). */
    var want = params.get("tour");
    if (want) {
      params.delete("tour");
      history.replaceState(null, "", location.pathname + (params.toString() ? "?" + params : "") + location.hash);
    }
    /* The app page's language: the app's own choice (Me, Settings) wins and the banner follows it. */
    var settled = PAGE !== "app" ? Promise.resolve(true) : appReady().then(function () {
      var T = window.TR, cur = (T.LOCALE && T.LOCALE.id) || T.S.locale;
      if (!chosen && cur && LANGS.indexOf(cur) >= 0 && cur !== lang()) { store.set({ lang: cur }); var open = !panel.hidden; draw(); if (open) openPanel(); }
      return true;
    }, function () { return true; });
    settled.then(function (go) { if (go && want && stopById(want)) run(stopById(want)); });
    sampleFields();
  }

  /* ---------- sample values in email and name fields ---------- */
  var NAME_IDS = /^(comm-first|first_name|contact_name|owner-name|share-me|c-you|cmp-name|i-name|u-name|p-name)$/;
  var filled = {};
  function sampleFields() {
    var fill = function () {
      var list = document.querySelectorAll('input[type="email"], input[autocomplete="name"], input[autocomplete="given-name"], input[autocomplete="family-name"], input[type="text"][id]');
      for (var i = 0; i < list.length; i++) {
        var el = list[i], k = el.id || el.name || "";
        if (el.value || el.readOnly || el.disabled || !k || filled[k] || el.closest("#demo-banner")) continue;
        var v = el.type === "email" ? "sam@example.test" : /^(name|given-name)$/.test(el.autocomplete) || NAME_IDS.test(el.id) ? "Sam" : el.autocomplete === "family-name" ? "Sample" : "";
        if (!v) continue;
        filled[k] = true;
        el.value = v;
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }
    };
    fill();
    new MutationObserver(function () { clearTimeout(sampleFields.t); sampleFields.t = setTimeout(fill, 50); }).observe(document.body, { childList: true, subtree: true });
  }

  /* ---------- the stand-in household's live connection (demo-kit/net.js answers it; this adds the handlers) ---------- */
  if (window.TRCloud && typeof window.TRCloud.liveConnect === "function") {
    var lc = window.TRCloud.liveConnect;
    window.TRCloud.liveConnect = function (h, meta, handlers) {
      return lc(h, meta).then(function (r) {
        if (!r || !r.ok) return r;
        var A = window.TRStandIns;
        setTimeout(function () {
          if (handlers && handlers.status) handlers.status("live");
          if (handlers && handlers.presence) handlers.presence([{ uid: A.USER.id, name: "Sam" }, { uid: "00000000-0000-4000-8000-0000000000b2", name: "Alex" }]);
        }, 60);
        return Object.assign({}, r, { close: function () {}, retrack: function () {} });
      });
    };
  }

  /* Forms that would post somewhere: kept on the page. */
  document.addEventListener("submit", function (e) {
    var f = e.target; if (!f || !f.getAttribute || !f.getAttribute("action")) return;
    e.preventDefault(); status(t("sent"));
  }, true);

  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);
  window.TRDemo = { stops: STOPS.map(function (s) { return { id: s.id, page: s.page }; }), go: go, reset: reset, setLang: setLang, lang: lang };
})();
