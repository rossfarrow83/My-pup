/* Usage analytics (PostHog, EU hosting) and error reports (Sentry).
   Both stay off until their keys are set in config.js, so the prototype sends nothing anywhere.
   Privacy choices:
   - PostHog keeps its ID in memory only (no cookies, no local storage), so there is no cookie banner to show.
     Turn on "Discard client IP data" in the PostHog project settings as well.
   - Session recording and autocapture of typed text are off.
   - Sentry sends no IP address or personal data (sendDefaultPii: false).
   Only send event names and small, non-personal properties through TRTelemetry.track(). Never names or emails. */
(function () {
  "use strict";
  var cfg = window.TR_CONFIG || {};
  var queue = [];
  var ph = null;

  function load(src, onload) {
    var s = document.createElement("script");
    s.src = src; s.async = true; s.crossOrigin = "anonymous"; s.onload = onload;
    s.onerror = function () { /* blocked or offline: carry on silently */ };
    document.head.appendChild(s);
  }

  if (cfg.posthogKey) {
    var host = cfg.posthogHost || "https://eu.i.posthog.com";
    load(host.replace(".i.posthog.com", "-assets.i.posthog.com") + "/static/array.js", function () {
      if (!window.posthog || typeof window.posthog.init !== "function") return;
      window.posthog.init(cfg.posthogKey, {
        api_host: host,
        persistence: "memory",
        autocapture: false,
        capture_pageview: false,
        disable_session_recording: true,
        mask_all_text: true
      });
      ph = window.posthog;
      queue.splice(0).forEach(function (e) { ph.capture(e[0], e[1]); });
    });
  }

  if (cfg.sentryDsn) {
    load("https://browser.sentry-cdn.com/11.24.0/bundle.min.js", function () {
      if (!window.Sentry || typeof window.Sentry.init !== "function") return;
      window.Sentry.init({ dsn: cfg.sentryDsn, sendDefaultPii: false, tracesSampleRate: 0 });
    });
  }

  window.TRTelemetry = {
    enabled: !!cfg.posthogKey,
    // Record a product event, e.g. track("trial_finished", { days: 3, passed: true }).
    track: function (name, props) {
      if (!cfg.posthogKey) return;
      var safe = {};
      for (var k in props || {}) {
        var v = props[k];
        if (typeof v === "number" || typeof v === "boolean" || (typeof v === "string" && v.length <= 40)) safe[k] = v;
      }
      if (ph) ph.capture(name, safe); else if (queue.length < 50) queue.push([name, safe]);
    }
  };
})();
