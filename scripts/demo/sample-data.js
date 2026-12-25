/* The demo's sample data (docs/demo.md): richer answers laid over the stand-ins' (tests/lib/standin-answers.js, whose
   answers are deliberately empty so the tests stay simple), so the presenter's tour has something to show: a household,
   meet-ups, an answered expert question, a partner cohort, admin insights and the closed pilot (two sample groups, their
   weekly trends and survey counts; the sample learner in one of them). Loaded by the demo build only, before
   demo-kit/net.js, which lays it over the stand-ins with TRStandIns.overlay(). Never part of www/.
   Every name, organisation, place and figure here is made up for the demo and says so on screen (the banner). No real
   people, contacts or statistics. The shapes are the ones each feature's own suite uses (tests/live-households.js,
   tests/meetups.js, tests/expert-qa.js, tests/partners2.js, tests/analytics.js, tests/pilot-trends.js,
   tests/pilot-surveys.js), and the AI helper's error answers (worker/ask). */
(function () {
  "use strict";
  var A = window.TRStandIns;
  if (!A) return;
  var day = 864e5;
  var at = function (days, h, m) { var d = new Date(Date.now() + days * day); d.setHours(h, m || 0, 0, 0); return d.toISOString(); };
  var ymd = function (days) { return new Date(Date.now() + days * day).toISOString().slice(0, 10); };
  var ok = function (x) { return Object.assign({ ok: true }, x || {}); };
  var me = A.USER.id;

  /* A household of three: the demo admin and two others (tests/live-households.js's shape). */
  var HOUSE = { id: "00000000-0000-4000-8000-0000000000b1", name: "Sample household", my_role: "owner",
    members: [
      { user_id: me, display_name: "Sam", role: "owner", is_me: true, joined_at: "2026-11-01T10:00:00Z" },
      { user_id: "00000000-0000-4000-8000-0000000000b2", display_name: "Alex", role: "member", is_me: false, joined_at: "2026-11-02T10:00:00Z" },
      { user_id: "00000000-0000-4000-8000-0000000000b3", display_name: "Jo", role: "member", is_me: false, joined_at: "2026-11-03T10:00:00Z" }
    ] };

  /* Meet-ups near the sample area (tests/meetups.js's view shape). */
  var M = function (x) {
    return Object.assign({ format: "before", duration_minutes: 60, area: "ZZ1", town: "Sampleton", status: "open", approval: "approved", waitlist: 0, on_waitlist: false, waitlist_position: null,
      cancel_note: null, cancelled_by: null, ended: false, checkin_open: false, checkin: null, joined: false, mine: false, attendees: null }, x);
  };
  var MEETUPS = function () {
    return [
      M({ id: "dm1", title: "Before your puppy: kit and questions (sample)", starts_at: at(3, 10, 30), venue_type: "library", venue: "Sampleton Library", max_people: 8, going: 4 }),
      M({ id: "dm2", title: "Sunday puppy-free practice walk (sample)", format: "walk", starts_at: at(5, 11, 0), venue_type: "park_entrance", venue: "Sample Park, north gate", max_people: 6, going: 2 }),
      M({ id: "dm3", title: "Questions for a vet nurse (sample)", starts_at: at(9, 12, 0), venue_type: "cafe", venue: "The Sample Café", max_people: 6, going: 6, waitlist: 1 })
    ];
  };

  /* Expert Q&A: one answered question (tests/expert-qa.js's shapes). The answer is general and labelled as a sample. */
  var EXPERT = { name: "Sample Trainer", profession: "trainer", verified_on: ymd(-30), current: true, conflicts_none: true, conflicts: null, body: "Example Trainers Guild", listing: null };
  var Q1 = { id: "00000000-0000-4000-8000-0000000000d1", title: "How do I get my puppy used to a crate? (sample question)", body: "We collect our puppy in three weeks. Friends say to use a crate at night. How do we start so it is a calm place and not a punishment? (A sample question for the demo.)",
    topic: "sleep", age_band: "not_home", health: false, published_at: at(-4, 9, 0) };
  var A1 = { id: "00000000-0000-4000-8000-0000000000e1", created_at: at(-3, 15, 0), helpful: 7, voted: false, mine: false, expert: EXPERT,
    body: "This is a sample answer for the demo, not advice. In the real board, answers come from verified vets and trainers and are checked before they show. A typical answer would talk about short, positive sessions, leaving the door open at first, and asking your own vet or a qualified trainer if your puppy seems distressed." };
  var Q2 = { id: "00000000-0000-4000-8000-0000000000d2", title: "Which questions should I ask a breeder? (sample question)", body: "A sample question for the demo, waiting for an expert's answer.",
    topic: "getting_ready", age_band: "not_home", health: false, published_at: at(-1, 18, 0) };
  var row = function (q, answers) { return { id: q.id, title: q.title, excerpt: q.body.slice(0, 160), topic: q.topic, age_band: q.age_band, health: q.health, published_at: q.published_at, answers: answers.length, professions: answers.length ? ["trainer"] : [] }; };
  var question = function (q, answers) { return Object.assign({}, q, { mine: false, status: null, reject_category: null, answers: answers, answered_by_me: false }); };

  /* Partner cohort, weekly (tests/partners2.js's shape; fewer than 5 shows as null, as the database does). */
  var weeks = function () {
    var out = [];
    for (var i = 0; i < 12; i++) { var d = new Date(Date.now() - (11 - i) * 7 * day); out.push({ week: "W" + (i + 1), from: d.toISOString().slice(0, 10), started: [0, null, 5, 6, null, 7, 8, 6, 9, 7, 8, 10][i], test_passed: [0, 0, null, null, 5, null, 6, 5, 7, 6, 6, 8][i], certificate: [0, 0, 0, null, null, 5, null, 5, 6, 5, 6, 7][i] }); }
    return out;
  };

  /* Admin insights for the chosen dates (tests/analytics.js's shape), made-up round figures. */
  var insights = function (a) {
    var from = a.p_from, to = a.p_to, days = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / day) + 1);
    var f = function (v) { return Math.max(0, Math.round(v * Math.min(days, 90) / 30)); };
    var seg = function (k, s) { return { k: k, installs: f(120 * s), onboarding: f(110 * s), first_stop: f(90 * s), lesson: f(80 * s), test: f(45 * s), trial: f(38 * s), certificate: f(30 * s), purchase: f(12 * s) }; };
    return {
      from: from, to: to, min_group: 5, installs: f(120), events: f(5200),
      funnel: [["onboarding", 110], ["first_stop", 90], ["lesson", 80], ["test", 45], ["trial", 38], ["certificate", 30], ["purchase", 12]].map(function (x) { return { step: x[0], installs: f(x[1]) }; }),
      first_action: { installs: f(115), median_seconds: 24, p75_seconds: 40 }, onboarding_done: f(110), lessons_completed: f(320), certificate_issued: f(30),
      retention: { cohort: f(120), d1_eligible: f(110), d1: f(60), d7_eligible: f(80), d7: f(30) },
      tests: [{ part: "theory", done: f(60), passed: f(45), installs: f(50) }, { part: "hazards", done: f(55), passed: f(44), installs: f(48) }, { part: "reading", done: f(50), passed: f(40), installs: f(45) }],
      paywall: { shown_installs: f(60), shown: f(90), started_installs: f(20), started: f(22), completed_installs: f(12), completed: f(12), restored: 0 },
      partners: { opened: f(25), joined: f(18), sharing: f(15) },
      ai: { installs: f(40), questions: f(120), answered: f(115), failed: f(5), vet_or_emergency: f(10), consent_yes: f(42), consent_no: f(5), reported: f(2) },
      sim: { installs: f(50), sessions: f(140), session_ends: f(130), median_real_seconds: 540, scenes: f(120), accidents: f(170), accidents_signalled: f(100), accidents_punished: f(6),
        decisions: f(240), hints: f(160), hints_resolved: f(110), vet_calls: f(18), vet_calls_needed: f(8), marks_hit: f(400), marks_late: f(120), debriefs: f(60) },
      sim_grades: [{ grade: "good", n: f(140) }, { grade: "ok", n: f(70) }, { grade: "poor", n: f(30) }],
      sim_perf: [{ device: "high", n: f(20), median_fps: 60 }, { device: "mid", n: f(18), median_fps: 57 }, { device: "low", n: f(12), median_fps: 42 }],
      segments: { species: [seg("dog", 0.8), seg("cat", 0.2)], place: [seg("eng", 0.5), seg("sco", 0.2), seg("wal", 0.15), seg("_small", 0.15)], locale: [seg("en", 0.8), seg("de", 0.12), seg("cy", 0.08)] },
      daily: Array.from({ length: Math.min(days, 30) }, function (_, i) { return { day: new Date(Date.parse(to) - (Math.min(days, 30) - 1 - i) * day).toISOString().slice(0, 10), installs: 3 + ((i * 7) % 6) }; }),
      records: { certificates_issued: f(30), passes: [{ channel: "stripe", n: f(12) }], partner_invites_created: f(40), partner_invites_accepted: f(22), partner_joins: f(18) }
    };
  };

  /* The household's shared live trial (live households): a small one-phone version of the server's rules (live_start,
     live_load, live_act, live_since, live_save_snapshot in supabase/migrations/0011_live_households.sql; the shapes are
     tests/live-households.js's fake server), so "Share with the household" and the shared trial work in the demo.
     Kept under the demo's own storage prefix (demo-kit/net.js), so it survives a reload and "Reset demo" clears it.
     demo-kit/net.js hands each new log row to the open live connection, as Realtime would. */
  var LIVE_KEY = "trialrun.demo.live.v1", GROUPS = ["morning", "day", "evening", "night"];
  var liveGet = function () { try { return JSON.parse(localStorage.getItem(LIVE_KEY) || "null"); } catch (e) { return null; } };
  var livePut = function (t) { try { localStorage.setItem(LIVE_KEY, JSON.stringify(t)); } catch (e) { /* kept for this page only */ } };
  var liveErr = function (code) { return { ok: false, error: { code: code, message: code } }; };
  var firstName = function (uid) { var m = HOUSE.members.filter(function (x) { return x.user_id === uid; })[0]; return m ? m.display_name : null; };
  var liveAppend = function (t, kind, moment, payload, cid, at) {
    var iso = new Date(at || Date.now()).toISOString(), row = { seq: ++t.seq, actor: me, kind: kind, moment_id: moment || null, payload: payload || {}, occurred_at: iso, created_at: iso, client_action_id: cid };
    t.log.push(row); return row.seq;
  };
  var liveSwaps = function (t) { return t.swaps.filter(function (x) { return x.status === "open"; }).map(function (x) { return { id: x.id, grp: x.grp, from: x.from, to: x.to }; }); };
  var LIVE = {
    load: function () {
      var t = liveGet();
      if (!t || t.status !== "running") return ok({ data: { me: me, trial: null } });
      return ok({ data: { me: me,
        trial: { id: t.id, household_id: HOUSE.id, status: t.status, config: t.config, cover: t.cover, seq: t.seq, snapshot: t.snapshot, snapshot_seq: t.snapSeq, started_by: t.started_by },
        members: HOUSE.members.map(function (m) { return { id: m.user_id, name: m.display_name, is_me: m.user_id === me, owner: m.role === "owner" }; }),
        moments: Object.keys(t.moments).map(function (k) { var m = t.moments[k]; return { id: m.id, status: m.status, done_by: m.done_by, done_at: m.done_at, seq: m.seq }; }),
        swaps: liveSwaps(t), actions: t.log.filter(function (x) { return x.seq > t.snapSeq; }) } });
    },
    start: function (hid, config, moments, cover, clientId, cid) {
      var t = liveGet();
      if (t && t.status === "running") return liveErr("trial_running");
      var ids = HOUSE.members.map(function (m) { return m.user_id; }), cov = {};
      GROUPS.forEach(function (g) { cov[g] = cover && ids.indexOf(cover[g]) >= 0 ? cover[g] : me; });
      t = { id: "00000000-0000-4000-8000-0000000000c" + (Date.now() % 1000 + 1000), config: config || {}, cover: cov, seq: 0, log: [], swaps: [], status: "running", snapshot: null, snapSeq: 0, started_by: me, moments: {} };
      (moments || []).forEach(function (m) { t.moments[m.id] = { id: m.id, at: m.at, win: m.win, status: "due", done_by: null, done_at: null, seq: null }; });
      liveAppend(t, "start", null, { days: t.config.days }, cid, Date.now());
      livePut(t);
      return ok({ trial_id: t.id });
    },
    act: function (tid, a) {
      var t = liveGet(); a = a || {};
      if (!t || t.id !== tid) return liveErr("trial_not_found");
      var prev = t.log.filter(function (x) { return x.client_action_id === a.cid; })[0];
      if (prev) return ok({ result: { status: "duplicate", seq: prev.seq } });
      if (t.status !== "running") return liveErr("trial_ended");
      var p = a.payload || {}, seq;
      if (a.kind === "moment") {
        var m = t.moments[a.moment]; if (!m) return liveErr("moment_not_found");
        if (m.status === "done") return ok({ result: { status: "already_done", done_by: m.done_by, done_at: m.done_at, seq: m.seq, name: firstName(m.done_by) } });
        seq = liveAppend(t, "moment", m.id, { opt: p.opt || 0 }, a.cid, a.at);
        m.status = "done"; m.done_by = me; m.done_at = new Date(a.at || Date.now()).toISOString(); m.seq = seq;
      } else if (a.kind === "cover") { t.cover[p.grp] = p.to; seq = liveAppend(t, "cover", null, { grp: p.grp, to: p.to }, a.cid, a.at); }
      else if (a.kind === "swap_request") {
        var sw = { id: "00000000-0000-4000-8000-0000000005" + String(100 + t.swaps.length).slice(-2), grp: p.grp, from: me, to: p.to || null, status: "open" };
        t.swaps.push(sw); seq = liveAppend(t, "swap_request", null, { swap: sw.id, grp: p.grp, to: p.to || null }, a.cid, a.at);
      } else if (a.kind === "swap_cancel") {
        t.swaps.forEach(function (x) { if (x.id === p.swap) x.status = "cancelled"; }); seq = liveAppend(t, "swap_cancel", null, { swap: p.swap }, a.cid, a.at);
      } else if (a.kind === "end") { seq = liveAppend(t, "end", null, {}, a.cid, a.at); t.status = "ended"; }
      else return liveErr("invalid_input");
      livePut(t);
      return ok({ result: { status: "applied", seq: seq } });
    },
    since: function (tid, after) {
      var t = liveGet(); if (!t || t.id !== tid) return liveErr("trial_not_found");
      return ok({ data: { status: t.status, seq: t.seq, cover: t.cover, swaps: liveSwaps(t), actions: t.log.filter(function (x) { return x.seq > (+after || 0); }) } });
    },
    snapshot: function (tid, seq, state) {
      var t = liveGet(); if (!t || t.id !== tid) return liveErr("trial_not_found");
      if (seq <= t.snapSeq || seq > t.seq) return ok({ stored: false });
      t.snapshot = state; t.snapSeq = seq; livePut(t);
      return ok({ stored: true });
    },
    /* One log row, for demo-kit/net.js to hand to the open connection after live_act (as Realtime would). */
    row: function (seq) { var t = liveGet(); return t ? t.log.filter(function (x) { return x.seq === seq; })[0] || null : null; }
  };

  /* The closed pilot, for the admin console's Pilot tab (the report, Trends and Surveys) and the sample learner's pilot
     group. Two made-up groups; every count is invented for the demo. The shapes are tests/pilot-trends.js's
     (admin_pilot_report, admin_pilot_snapshots, 0046) and tests/pilot-surveys.js's (admin_pilot_surveys, 0043). */
  var monday = function (n) { var d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - 7 * n); return d.toISOString().slice(0, 10); };
  var PILOT_GROUPS = [{ id: "00000000-0000-4000-8000-0000000000a1", label: "Sampleton rescue group (sample)" }, { id: "00000000-0000-4000-8000-0000000000a2", label: "Example vets group (sample)" }];
  var PG1 = PILOT_GROUPS[0].id, PG2 = PILOT_GROUPS[1].id;
  /* One group's counts (the measures of 0046's snapshots). */
  var PC = function (joined, started, finished, test, feedback, entry, exit) {
    return { joined: joined, with_progress: joined, trial_started: started, trial_finished: finished, lesson_any: joined, lessons_all: finished,
      test_passed: test, certificate: test, feedback: feedback, rated: feedback, survey_entry: entry, survey_exit: exit, survey_both: exit };
  };
  var PSUMS = ["joined", "with_progress", "trial_started", "trial_finished", "lesson_any", "lessons_all", "test_passed", "certificate", "feedback", "rated", "survey_entry", "survey_exit", "survey_both"];
  var pAll = function (rows, extra) { var o = {}; PSUMS.forEach(function (m) { o[m] = rows.reduce(function (a, r) { return a + (r ? r[m] || 0 : 0); }, 0); }); return Object.assign(o, extra); };
  /* Five saved weeks (oldest first, weeks 5 to 1 before this one) and the counts now; the second group starts a week later. */
  var PK1 = [PC(3, 1, 0, 0, 1, 3, 0), PC(6, 3, 0, 0, 2, 5, 0), PC(8, 5, 1, 1, 4, 7, 0), PC(10, 7, 3, 2, 5, 9, 1), PC(12, 9, 5, 4, 7, 10, 2)];
  var PK2 = [null, PC(2, 1, 0, 0, 1, 2, 0), PC(3, 2, 0, 0, 1, 3, 0), PC(5, 3, 1, 0, 2, 4, 0), PC(6, 4, 2, 1, 3, 5, 1)];
  var PNOW = {}; PNOW[PG1] = PC(13, 10, 6, 5, 8, 11, 3); PNOW[PG2] = PC(7, 5, 3, 2, 4, 6, 2);
  /* Usage statistics for all groups, each week: installs active in the last 7 days, then [cohort, day-1 eligible, back on
     day 1, day-7 eligible, back on day 7]. */
  var PRET = [[5, 4, 3, 2, 0, 0], [9, 7, 6, 4, 3, 2], [12, 9, 8, 6, 6, 4], [15, 12, 11, 8, 9, 5], [18, 15, 14, 11, 12, 7]];
  var pRet = function (r, noGroup) { return { feedback_no_group: noGroup, installs_7_days: r[0], return_cohort: r[1], return_d1_eligible: r[2], return_d1: r[3], return_d7_eligible: r[4], return_d7: r[5] }; };
  var pilotSnapshots = function () {
    var out = [], snap = function (week, cid, counts) { return { week: week, cohort_id: cid, taken_on: new Date(Date.parse(week) + 6 * day).toISOString().slice(0, 10), via: "database", counts: counts }; };
    for (var i = 0; i < 5; i++) {
      var wk = monday(5 - i);
      out.push(snap(wk, PG1, PK1[i]));
      if (PK2[i]) out.push(snap(wk, PG2, PK2[i]));
      out.push(snap(wk, null, pAll([PK1[i], PK2[i]], pRet(PRET[i], i < 2 ? 0 : 1))));
    }
    return { generated_at: new Date().toISOString(), week: monday(0), pg_cron: true, scheduled: true, cohorts: PILOT_GROUPS,
      current: [{ cohort_id: PG1, counts: PNOW[PG1] }, { cohort_id: PG2, counts: PNOW[PG2] }, { cohort_id: null, counts: pAll([PNOW[PG1], PNOW[PG2]], pRet([22, 19, 18, 14, 15, 9], 1)) }],
      snapshots: out };
  };
  /* The last 8 weeks for each group (oldest first): new joins, feedback and its average rating. */
  var PWEEKS = {}; PWEEKS[PG1] = [[0, 0], [0, 0], [3, 1], [3, 1], [2, 2], [2, 1], [2, 2], [1, 1]]; PWEEKS[PG2] = [[0, 0], [0, 0], [0, 0], [2, 1], [1, 0], [2, 1], [1, 1], [1, 1]];
  var pWeeks = function (id) { return PWEEKS[id].map(function (w, i) { return { week: monday(7 - i), joined: w[0], feedback: w[1], avg_rating: w[1] ? [4, 4.5, 4, 5][i % 4] : null }; }); };
  /* Survey answers (choices only), one row per survey, numbered people (never accounts), as admin_pilot_surveys gives
     them since 0049 (the day finished, no time, no language; the languages as counts per group): the first 3 people of
     group 1 and 2 of group 2 did both surveys. */
  var PTOPICS = ["toilet", "nights", "alone", "body", "vet", "safe"];
  var grid = function (base, k) { var g = {}; PTOPICS.forEach(function (tp, i) { g[tp] = Math.max(1, Math.min(5, base + ((i + k) % 3) - 1)); }); return g; };
  var pilotSurveyData = function () {
    var rows = [], langs = [], n = 0, LIK = ["definitely", "probably", "not_sure", "probably", "probably_not"], PICK = ["learner", "household", "learner", "neither", "learner"];
    [[PG1, 11, 3], [PG2, 6, 2]].forEach(function (g, gi) {
      var label = PILOT_GROUPS[gi].label;
      for (var i = 0; i < g[1]; i++) {
        n++;
        var lang = i % 5 === 4 ? "cy" : "en";
        rows.push({ respondent: n, cohort_id: g[0], cohort: label, survey: "entry", answers: { S1: i % 4 === 3 ? "rescue" : "puppy", S2: "no", S3: i % 3 ? "no" : "yes", S6: grid(2, i) },
          quote_consent: null, has_free_text: i % 2 === 0, completed_on: at(-(30 - i - gi * 7), 10).slice(0, 10) });
        langs.push([g[0], label, lang]);
        if (i < g[2]) rows.push({ respondent: n, cohort_id: g[0], cohort: label, survey: "exit",
          answers: { E1: "puppy", E2: i ? "most" : "all", E4: { lessons: 4, sim: 5, test: 4, plate: 3, clips: "not_tried" }, E5: "probably", E6: grid(4, i), E8: LIK[(i + gi) % 5], E9: LIK[(i + gi + 2) % 5], E10: PICK[(i + gi) % 5] },
          quote_consent: i === 0 ? "yes" : "no", has_free_text: i === 0, completed_on: at(-(3 - i), 15).slice(0, 10) });
        if (i < g[2]) langs.push([g[0], label, lang]);
      }
    });
    /* The languages only as counts per group (0049): no row carries its own. */
    var counts = {};
    langs.forEach(function (x) { var k = x[0] + "|" + x[2]; counts[k] = counts[k] || { cohort_id: x[0], cohort: x[1], locale: x[2], surveys: 0 }; counts[k].surveys++; });
    return { rows: rows, locales: Object.keys(counts).sort().map(function (k) { return counts[k]; }) };
  };
  var pilotSurveyRows = function () { return pilotSurveyData().rows; };
  var pilotSurveyLocales = function () { return pilotSurveyData().locales; };
  var pilotReport = function () {
    var rows = pilotSurveyRows();
    var sv = PILOT_GROUPS.map(function (k) {
      var mine = rows.filter(function (r) { return r.cohort_id === k.id; }), recent = function (s) { return mine.filter(function (r) { return r.survey === s && Date.parse(r.completed_on) > Date.now() - 7 * day; }).length; };
      var e = mine.filter(function (r) { return r.survey === "entry"; }).length, x = mine.filter(function (r) { return r.survey === "exit"; }).length;
      return { id: k.id, label: k.label, entry: e, exit: x, both: x, entry_7_days: recent("entry"), exit_7_days: recent("exit") };
    });
    return { generated_at: new Date().toISOString(),
      cohorts: PILOT_GROUPS.map(function (k, i) {
        return Object.assign({ id: k.id, label: k.label, created_at: monday(6) + "T09:00:00Z", joined_7_days: 1, avg_rating: i ? 4.3 : 4.4, feedback_7_days: 1, codes: 15, codes_open: 15 - PNOW[k.id].joined,
          last_stop: i ? [0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 2] : [1, 0, 1, 2, 1, 1, 0, 2, 1, 1, 3], weeks: pWeeks(k.id) }, PNOW[k.id]);
      }),
      no_cohort_feedback: { feedback: 1, avg_rating: 4, feedback_7_days: 0 }, usage_7_days: { installs: 22, joined: 2, feedback_opened: 7, feedback_sent: 3 },
      surveys: { cohorts: sv, no_cohort: { entry: 0, exit: 0 } } };
  };

  window.TRDemoSample = {
    LIVE: LIVE,
    /* Who the household panel shows online once the demo's live connection is up (demo-kit/net.js): two of the three. */
    ONLINE: [{ uid: me, name: "Sam" }, { uid: HOUSE.members[1].user_id, name: "Alex" }],
    /* The payments Worker: the tour's sample pass checks out; paying is not possible in the demo (no checkout page). */
    HTTP: {
      "GET pay.example.test/session": function () { return { paid: true, refunded: false, pass: "learner", market: "uk" }; },
      "POST pay.example.test/claim": function (b) { return { ok: true, claimed: (b && b.refs ? b.refs.length : 0) }; },
      "POST pay.example.test/checkout": function () { return { status: 503, body: { error: "demo_no_checkout" } }; },
      "POST pay.example.test/gift": function () { return { status: 503, body: { error: "demo_no_checkout" } }; },
      /* The AI helper's Worker (worker/ask): the demo has no helper, so a question is answered as the Worker answers when
         it is not set up (503, code not_set_up); the "busy service" stop (askBusy, for its one question) as it answers
         when the AI service is busy (503, code busy). The app shows its own wording for each code (js/ask.js). */
      "POST ask.example.test/ask": function () {
        var S = window.TRDemoSample;
        if (S && S.askBusy) { S.askBusy = false; return { status: 503, body: { error: "Lots of people are asking right now. Please try again in a minute.", code: "busy" } }; }
        return { status: 503, body: { error: "The question service is not set up yet.", code: "not_set_up" } };
      }
    },
    CLOUD: {
      getProfile: function () { return ok({ profile: { first_name: "Sam", adult_confirmed: true, nation: "eng", plans_when: "soon" } }); },
      listHousehold: function () { return ok({ household: HOUSE, households: [HOUSE] }); },
      /* no shared trial at first: the household panel offers to share one (LIVE above) */
      liveLoad: function () { return LIVE.load(); },
      liveStart: function (h, config, moments, cover, clientId, cid) { return LIVE.start(h, config, moments, cover, clientId, cid); },
      liveAct: function (tid, a) { return LIVE.act(tid, a); },
      /* With offline households on (every flag is, in the demo) the queue is sent with the phone's clock (live_replay,
         0032); on one phone nothing is merged, so it is applied as liveAct and answered the same way. */
      liveReplay: function (tid, a) { return LIVE.act(tid, a); },
      liveSince: function (tid, after) { return LIVE.since(tid, after); },
      liveSnapshot: function (tid, seq, state) { return LIVE.snapshot(tid, seq, state); },
      liveConnect: function () { return ok({}); },
      /* The AI helper's consent (aiConsent), kept by the stand-in accounts service as the real one keeps it in consents. */
      recordConsent: function () { return ok({}); },
      listMeetups: function (area) { return ok({ area: area || "ZZ1", meetups: MEETUPS() }); },
      myMeetups: function () { return ok({ meetups: [] }); },
      /* Server marking (serverMarking): the demo's "server" draws and marks with the app's own question bank. */
      startTestAttempt: function () {
        var T = window.TR, qs = T && typeof T.drawTest === "function" ? T.drawTest() : [];
        return qs.length ? ok({ attempt_id: "00000000-0000-4000-8000-0000000000f9", expires_at: new Date(Date.now() + 2 * 3600e3).toISOString(), question_ids: qs.map(function (q) { return q.id; }) })
          : { ok: false, error: { code: "network", message: "We could not reach the server." } };
      },
      submitTestAttempt: function (att, answers) {
        var T = window.TR, blocks = [0, 0, 0, 0], score = 0, total = 0;
        Object.keys(answers || {}).forEach(function (id) { var q = T.bankQ(id); total++; if (q && answers[id] === q.a) { score++; blocks[q.b]++; } });
        var passed = score >= (T.MC_PASS || 0) && blocks.every(function (n) { return n >= (T.MC_BLOCK_PASS || 0); });
        return ok({ score: score, blocks: blocks, passed: passed, total: total });
      },
      partnerDashboard: function () { return ok({ counts: { invites: 24, starts: 18, completions: 11 }, people: [] }); },
      /* The sample learner is in a pilot group (made up), so the pilot's entry survey is offered on the Road and the
         Pilot surveys card is in Me (features/pilotsurveys; docs/pilot-surveys.md). */
      pilotMe: function () { return ok({ cohort: { label: PILOT_GROUPS[0].label, joined_at: at(-2, 9) } }); }
    },
    RPC: {
      qa_me: function () { return { adult: true, suspended: false, questions_per_day: 3, pending_max: 3, pending: 0, expert: null }; },
      qa_board: function () { return { items: [row(Q1, [A1]), row(Q2, [])], more: false }; },
      qa_question: function (a) { return a.p_id === Q2.id ? question(Q2, []) : question(Q1, [A1]); },
      partners2_cohort: function () { return { sharing: 18, started: 18, halfway: 14, all_stops: 11, test_passed: 9, certificate: 8, weeks: weeks(), named: [{ name: "Sam (sample)", stops_done: 10, test_passed: true, certificate: true }, { name: "Alex (sample)", stops_done: 6, test_passed: false, certificate: false }] }; },
      admin_insights: insights,
      /* The Pilot tab: the report, Trends (weekly snapshots) and Surveys, for the two sample groups. */
      admin_pilot_report: pilotReport,
      admin_pilot_snapshots: pilotSnapshots,
      admin_pilot_surveys: function () { return { generated_at: new Date().toISOString(), rows: pilotSurveyRows(), locales: pilotSurveyLocales() }; },
      admin_pilot_survey_quotes: function () { return [{ cohort: PILOT_GROUPS[0].label, survey: "exit", question: "E7", text: "A sample comment for the demo, not a real participant's words.", completed_at: at(-3, 15) }]; },
      /* Two sample listings in Local help's directory (tests/directory.js's shape), with no contact details. */
      directory_listings: function () {
        var L = function (o) { return Object.assign({ description: null, website: null, phone: null, email: null, nation: "eng", body: null, checked: ["identity", "not_breeder"], verified_on: ymd(-20), paid: false, referral: false, town: "Sampleton", areas: ["Sampleton"] }, o); };
        return [L({ ref: "DDEMO001", type: "vet", name: "Sample Vets (demo listing)", checked: ["rcvs", "identity", "not_breeder"] }),
          L({ ref: "DDEMO002", type: "trainer", name: "Sample Training (demo listing)", body: "Example Trainers Guild", checked: ["body_accepted", "membership", "insurance", "identity", "not_breeder", "methods"] })];
      }
    }
  };
})();
