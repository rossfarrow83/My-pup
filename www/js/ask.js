/* "Ask about your puppy": the question box that talks to the Cloudflare Worker in worker/ask.
   Plain script, no build step. Exposes window.TRAsk.

     TRAsk.mount(containerEl, { nation: "sco" })  -> true when mounted, false when switched off
     TRAsk.setHooks({ gate, answerFooter })       -> optional, set by the app (features/store/ai.js, aiConsent flag)
       gate()                  a DOM node to show instead of the question box (the consent screen), or null
       answerFooter(turn, nation)  a DOM node to add under an answer ("Report this answer"), or null
     TRAsk.refresh()                               -> redraws the box where it is mounted

   It is switched off (renders nothing, returns false) while TR_CONFIG.askUrl is empty, so the app works
   exactly as before until the Worker is deployed.

   The app redraws whole screens, so the conversation lives here at module level, not in the DOM: calling
   mount() again after a redraw shows the same questions and answers, the half-typed question, and any answer
   still on its way. The last four questions and answers are kept in memory only: nothing is saved to the
   device, and everything is gone when the page is closed. */
(function () {
  "use strict";

  // Wording: from content/<locale>/strings.json (ask.*) through window.TRI18n when the app has loaded it;
  // the English here is the fallback.
  function L(key, en, vars) {
    var i = window.TRI18n;
    if (i && i.has(key)) return i.t(key, vars);
    return vars ? en.replace(/\{(\w+)\}/g, function (m, k) { return k in vars ? String(vars[k]) : m; }) : en;
  }

  var MAX_LEN = 500;
  var MAX_TURNS = 4;
  var TIMEOUT_MS = 90000;

  var hooks = {}; // see setHooks above; empty unless the app sets them, and then the box is exactly as before
  var state = {
    turns: [], // [{ id, question, answer, sources: [{title,url}], safety }], oldest first, at most MAX_TURNS
    draft: "",
    pending: null, // the question being asked, while waiting
    error: "",
    el: null, // the container currently mounted
    nation: undefined
  };

  function askUrl() {
    var cfg = window.TR_CONFIG || {};
    var raw = typeof cfg.askUrl === "string" ? cfg.askUrl.trim() : "";
    if (!raw) return "";
    try {
      var u = new URL(raw, location.href);
      if (u.pathname === "/" || u.pathname === "") u.pathname = "/ask"; // accept the bare Worker address too
      return u.toString();
    } catch (e) {
      return "";
    }
  }

  var CSS = [
    ".tr-ask textarea{font:inherit;width:100%;min-height:88px;resize:vertical;padding:12px;border-radius:10px;border:2px solid var(--line);background:var(--surface);color:var(--ink);}",
    ".tr-ask textarea:focus-visible{outline:3px solid var(--sun);outline-offset:2px;}",
    ".tr-ask .tr-ask-bar{display:flex;align-items:center;gap:10px;}",
    ".tr-ask .tr-ask-bar .btn{flex:1;}",
    ".tr-ask .tr-ask-count{font-size:0.75rem;color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap;}",
    ".tr-ask .tr-ask-count.over{color:var(--red);font-weight:700;}",
    ".tr-ask .tr-ask-turn{display:flex;flex-direction:column;gap:8px;padding-top:10px;border-top:1px solid var(--line);}",
    ".tr-ask .tr-ask-q{font-weight:700;}",
    ".tr-ask .tr-ask-a p,.tr-ask .tr-ask-a ul{margin:0 0 8px;}",
    ".tr-ask .tr-ask-a p:last-child,.tr-ask .tr-ask-a ul:last-child{margin-bottom:0;}",
    ".tr-ask .tr-ask-a ul{padding-left:20px;}",
    ".tr-ask sup a{font-size:0.6875rem;font-weight:700;color:var(--green);text-decoration:none;padding:0 1px;}",
    ".tr-ask ol.tr-ask-src{margin:0;padding-left:22px;font-size:0.8125rem;color:var(--muted);display:flex;flex-direction:column;gap:4px;}",
    ".tr-ask ol.tr-ask-src a{color:var(--ink);word-break:break-word;}",
    ".tr-ask .tr-ask-emerg b{display:block;margin-bottom:2px;}",
    ".tr-ask .tr-ask-disclaimer{color:var(--ink);font-weight:700;}",
    ".tr-ask .tr-ask-wait{display:flex;align-items:center;gap:10px;color:var(--muted);font-size:0.875rem;}",
    ".tr-ask .tr-ask-dot{width:16px;height:16px;border-radius:50%;border:3px solid var(--line);border-top-color:var(--green);animation:tr-ask-spin 0.9s linear infinite;flex:none;}",
    "@keyframes tr-ask-spin{to{transform:rotate(360deg);}}",
    "@media (prefers-reduced-motion: reduce){.tr-ask .tr-ask-dot{animation:none;border-top-color:var(--line);}}"
  ].join("\n");

  function addStyle() {
    if (document.getElementById("tr-ask-style")) return;
    var s = document.createElement("style");
    s.id = "tr-ask-style";
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function h(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "class") n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }

  function safeUrl(u) {
    return typeof u === "string" && /^https:\/\//i.test(u) ? u : "";
  }

  /* Text with [n] markers turned into small links to source n. Built from text nodes only: never innerHTML. */
  function inline(text, sources) {
    var frag = document.createDocumentFragment();
    var re = /\s?\[(\d+)\]/g, last = 0, m;
    while ((m = re.exec(text))) {
      var n = +m[1], src = sources[n - 1], href = src && safeUrl(src.url);
      if (!href) continue;
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      frag.appendChild(h("sup", null, [h("a", { href: href, target: "_blank", rel: "noopener noreferrer", "aria-label": L("ask.source_n", "Source {n}", { n: n }), text: String(n) })]));
      last = m.index + m[0].length;
    }
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    return frag;
  }

  /* Paragraphs split on blank lines; runs of lines starting "- " become a list. */
  function answerBody(text, sources) {
    var box = h("div", { class: "tr-ask-a" });
    String(text).split(/\n{2,}/).forEach(function (block) {
      var lines = block.split("\n"), list = null, para = [];
      function flush() { if (para.length) { var p = h("p"); p.appendChild(inline(para.join(" "), sources)); box.appendChild(p); para = []; } }
      lines.forEach(function (line) {
        var item = /^\s*[-•*]\s+(.*)$/.exec(line);
        if (item) {
          flush();
          if (!list) { list = h("ul"); box.appendChild(list); }
          var li = h("li"); li.appendChild(inline(item[1], sources)); list.appendChild(li);
        } else {
          list = null;
          if (line.trim()) para.push(line.trim());
        }
      });
      flush();
    });
    return box;
  }

  function turnView(t) {
    var kids = [h("p", { class: "tr-ask-q", text: t.question })];
    if (t.safety === "emergency") {
      kids.push(h("div", { class: "alert tr-ask-emerg", role: "alert" }, [
        h("b", { text: L("ask.this_could_be_an_emergency", "This could be an emergency.") }),
        L("ask.call_your_vet_now_if", "Call your vet now. If they are closed, call an out-of-hours emergency vet. Do not wait to see if your puppy gets better.")
      ]));
    }
    kids.push(answerBody(t.answer, t.sources || []));
    if (t.safety === "vet") kids.push(h("p", { class: "note", text: L("ask.this_needs_a_vets_judgement", "This needs a vet's judgement. Ring your vet practice for advice about your own puppy.") }));
    var srcs = (t.sources || []).filter(function (s) { return safeUrl(s.url); });
    if (srcs.length) {
      kids.push(h("p", { class: "small", text: L("ask.sources", "Sources") }));
      kids.push(h("ol", { class: "tr-ask-src" }, srcs.map(function (s) {
        return h("li", null, [h("a", { href: s.url, target: "_blank", rel: "noopener noreferrer", text: s.title || s.url })]);
      })));
    }
    if (typeof hooks.answerFooter === "function") { var foot = hooks.answerFooter(t, state.nation); if (foot) kids.push(foot); }
    return h("div", { class: "tr-ask-turn" }, kids);
  }

  function render() {
    var el = state.el;
    if (!el) return;
    el.textContent = "";
    var gate = typeof hooks.gate === "function" ? hooks.gate() : null;
    if (gate) { el.appendChild(gate); return; }
    var card = h("div", { class: "card tr-ask" });
    card.appendChild(h("h3", { text: L("ask.ask_about_your_puppy", "Ask about your puppy") }));
    card.appendChild(h("p", { class: "small", text: L("ask.short_answers_from_the_course", "Short answers from the course and trusted UK and Irish welfare and government sites.") }));
    card.appendChild(h("p", { class: "note tr-ask-disclaimer", text: L("ask.not_veterinary_advice_for_health", "Not veterinary advice — for health worries call your vet.") }));

    var log = h("div", { class: "stack", "aria-live": "polite" });
    state.turns.forEach(function (t) { log.appendChild(turnView(t)); });
    if (state.pending) {
      log.appendChild(h("div", { class: "tr-ask-turn" }, [
        h("p", { class: "tr-ask-q", text: state.pending }),
        h("div", { class: "tr-ask-wait", role: "status" }, [h("span", { class: "tr-ask-dot", "aria-hidden": "true" }), L("ask.looking_that_up", "Looking that up…")])
      ]));
    }
    if (state.error) log.appendChild(h("div", { class: "alert", role: "alert" }, [h("p", { text: state.error })]));
    card.appendChild(log);

    var form = h("form", { class: "stack", novalidate: "" });
    var id = "tr-ask-q";
    form.appendChild(h("label", { for: id, class: "small", text: state.turns.length ? L("ask.ask_another_question", "Ask another question") : L("ask.your_question", "Your question") }));
    var ta = h("textarea", { id: id, name: "question", rows: "3", maxlength: String(MAX_LEN), placeholder: L("ask.for_example_how_do_i", "For example: how do I get my puppy used to a crate?"), autocomplete: "off" });
    ta.value = state.draft;
    if (state.pending) ta.disabled = true;
    var count = h("span", { class: "tr-ask-count", "aria-live": "off" });
    var send = h("button", { type: "submit", class: "btn", text: state.pending ? L("ask.asking", "Asking…") : L("ask.ask", "Ask") });
    function sync() {
      var n = ta.value.length;
      count.textContent = n + " / " + MAX_LEN;
      count.className = "tr-ask-count" + (n > MAX_LEN ? " over" : "");
      send.disabled = !!state.pending || !ta.value.trim() || n > MAX_LEN;
    }
    ta.addEventListener("input", function () { state.draft = ta.value; sync(); });
    ta.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (!send.disabled) ask(); }
    });
    form.addEventListener("submit", function (e) { e.preventDefault(); if (!send.disabled) ask(); });
    form.appendChild(ta);
    var bar = h("div", { class: "tr-ask-bar" }, [send, count]);
    if (state.turns.length && !state.pending) {
      var clear = h("button", { type: "button", class: "btn ghost", text: L("ask.clear", "Clear") });
      clear.style.flex = "none";
      clear.addEventListener("click", function () { state.turns = []; state.error = ""; render(); });
      bar.appendChild(clear);
    }
    form.appendChild(bar);
    card.appendChild(form);
    card.appendChild(h("p", { class: "small", text: L("ask.answers_can_be_wrong_dont", "Answers can be wrong. Don't type names, addresses or other personal details. Questions are logged without your IP address to help us improve answers.") }));
    el.appendChild(card);
    sync();
  }

  /* The Worker's errors (worker/ask/src/index.ts and validate.ts) come with English wording. The app shows its own
     wording instead, chosen first by the Worker's stable error code (its "code" field, worker/ask ERROR_CODES), with
     the values that wording needs (max, limit) from the answer. A Worker deployed before the codes (or one that
     answers without a code) is matched as before: by the HTTP status, the resting flag, and for a status that covers
     several cases the Worker's (fixed) English. The English here matches the Worker's, so English is unchanged; German
     and Welsh get their translations (content/<locale>/strings.json, ask.err_*). An error neither knows falls back to
     the plain wording for its status, never to the Worker's English in another language. */
  var BY_CODE = {
    no_question: function () { return L("ask.err_no_question", "Please type a question."); },
    question_too_long: function (b) { var n = +b.max; return n > 0 ? L("ask.err_question_too_long", "Please keep your question under {n} characters.", { n: n }) : L("ask.err_bad_request", "That question could not be sent. Please try again."); },
    bad_json: function () { return L("ask.err_bad_request", "That question could not be sent. Please try again."); },
    unknown_place: function () { return L("ask.err_bad_request", "That question could not be sent. Please try again."); },
    bad_history: function () { return L("ask.err_bad_request", "That question could not be sent. Please try again."); },
    origin_not_allowed: function () { return L("ask.err_not_allowed", "This site is not allowed to use this service."); },
    too_large: function () { return L("ask.err_too_large", "That request is too large."); },
    rate_limited: function (b) { var n = +b.limit; return n > 0 ? L("ask.err_rate_limited", "You've asked {n} questions this hour. Please try again later. If you're worried about your puppy's health, call your vet.", { n: n }) : L("ask.youve_asked_a_lot_of", "You've asked a lot of questions this hour. Please try again later."); },
    resting: function () { return L("ask.helper_resting", "The helper is resting right now. Please try again later. If you're worried about your pet's health, call your vet."); },
    busy: function () { return L("ask.err_busy", "Lots of people are asking right now. Please try again in a minute."); },
    set_up_wrong: function () { return L("ask.err_set_up_wrong", "The question service is not set up correctly."); },
    not_set_up: function () { return L("ask.err_not_set_up", "The question service is not set up yet."); },
    timeout: function () { return L("ask.that_took_too_long_please", "That took too long. Please try again."); },
    failed: function () { return L("ask.sorry_something_went_wrong_please", "Sorry, something went wrong. Please try again in a minute."); }
  };
  function errorText(status, body) {
    var code = body && typeof body.code === "string" ? body.code : "";
    if (code && Object.prototype.hasOwnProperty.call(BY_CODE, code)) return BY_CODE[code](body);
    return byStatus(status, body);
  }
  /* Before the codes: by the status and the Worker's English. */
  function byStatus(status, body) {
    var said = body && typeof body.error === "string" ? body.error : "";
    // The Worker's overall spend cap (worker/ask/src/budget.ts).
    if (body && body.resting === true) return L("ask.helper_resting", "The helper is resting right now. Please try again later. If you're worried about your pet's health, call your vet.");
    if (status === 400) {
      var max = /under (\d+) characters/.exec(said);
      if (max) return L("ask.err_question_too_long", "Please keep your question under {n} characters.", { n: +max[1] });
      if (/type a question/i.test(said)) return L("ask.err_no_question", "Please type a question.");
      return L("ask.err_bad_request", "That question could not be sent. Please try again.");
    }
    if (status === 403) return L("ask.err_not_allowed", "This site is not allowed to use this service.");
    if (status === 413) return L("ask.err_too_large", "That request is too large.");
    if (status === 429) {
      var n = /asked (\d+) questions/.exec(said);
      return n ? L("ask.err_rate_limited", "You've asked {n} questions this hour. Please try again later. If you're worried about your puppy's health, call your vet.", { n: +n[1] })
        : L("ask.youve_asked_a_lot_of", "You've asked a lot of questions this hour. Please try again later.");
    }
    if (status === 504) return L("ask.that_took_too_long_please", "That took too long. Please try again.");
    if (status === 503) {
      if (/lots of people/i.test(said)) return L("ask.err_busy", "Lots of people are asking right now. Please try again in a minute.");
      if (/not set up correctly/i.test(said)) return L("ask.err_set_up_wrong", "The question service is not set up correctly.");
      if (/not set up yet/i.test(said)) return L("ask.err_not_set_up", "The question service is not set up yet.");
    }
    if (status >= 500) return L("ask.sorry_something_went_wrong_please", "Sorry, something went wrong. Please try again in a minute.");
    return L("ask.sorry_that_didnt_work_please", "Sorry, that didn't work. Please try again.");
  }
  /* An answer that is not an answer: the wording above, carried on the error so the catch below shows it as it is. */
  function workerError(status, body) { var e = new Error(errorText(status, body)); e.fromWorker = true; return e; }

  // Usage statistics (js/telemetry.js; sent only with consent): the outcome only, never the question or the answer.
  function tel(props) { try { if (window.TRTelemetry) window.TRTelemetry.track("ai_question", props); } catch (e) { /* never break the box */ } }

  function ask() {
    var url = askUrl();
    var question = state.draft.trim();
    if (!url || !question || state.pending) return;
    if (typeof hooks.gate === "function" && hooks.gate()) { render(); return; }   // no consent: nothing is sent
    if (question.length > MAX_LEN) return;
    if (navigator.onLine === false) { state.error = L("ask.youre_offline_connect_to_the", "You're offline. Connect to the internet to ask a question."); render(); return; }

    state.pending = question;
    state.error = "";
    render();

    var ctrl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, TIMEOUT_MS);
    var payload = {
      question: question,
      history: state.turns.map(function (t) { return { question: t.question, answer: t.answer.replace(/\s?\[\d+\]/g, "") }; })
    };
    if (state.nation) payload.nation = state.nation;

    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof window.TRPlainText === "function" ? window.TRPlainText(JSON.stringify(payload)) : JSON.stringify(payload),   // no word joiner (core/i18n.js plainText)
      credentials: "omit",
      signal: ctrl ? ctrl.signal : undefined
    })
      .then(function (res) {
        return res.json().catch(function () { return null; }).then(function (body) {
          if (!res.ok || !body || typeof body.answer !== "string") throw workerError(res.ok ? 0 : res.status, body);
          return body;
        });
      })
      .then(function (body) {
        var safety = body.safety === "emergency" || body.safety === "vet" ? body.safety : "ok";
        var sources = Array.isArray(body.sources) ? body.sources.filter(function (s) { return s && safeUrl(s.url); }).slice(0, 6) : [];
        var id = typeof body.id === "string" && /^[0-9a-f-]{36}$/.test(body.id) ? body.id : "";
        state.turns.push({ id: id, question: question, answer: body.answer, sources: sources, safety: safety });
        tel({ result: "answered", safety: safety, turn: state.turns.length });
        while (state.turns.length > MAX_TURNS) state.turns.shift();
        state.draft = "";
      })
      .catch(function (err) {
        tel({ result: err && err.name === "AbortError" ? "timeout" : "error", turn: state.turns.length });
        state.error = err && err.name === "AbortError"
          ? L("ask.that_took_too_long_please", "That took too long. Please try again.")
          : err && err.fromWorker
            ? err.message
            : L("ask.couldnt_reach_the_question_service", "Couldn't reach the question service. Check your connection and try again.");
      })
      .then(function () {
        clearTimeout(timer);
        state.pending = null;
        if (state.el && state.el.isConnected) {
          render();
          var ta = state.el.querySelector("textarea");
          if (ta && !state.error) ta.focus({ preventScroll: true });
        }
      });
  }

  window.TRAsk = {
    /** Renders the question box into containerEl. Returns false (and renders nothing) when askUrl is not set. */
    mount: function (containerEl, opts) {
      if (!containerEl || !askUrl()) return false;
      addStyle();
      state.el = containerEl;
      state.nation = opts && typeof opts.nation === "string" ? opts.nation : undefined;
      render();
      return true;
    },
    setHooks: function (h) { hooks = h && typeof h === "object" ? h : {}; },
    refresh: function () { if (state.el && state.el.isConnected) render(); }
  };
})();
