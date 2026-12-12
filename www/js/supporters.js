/* supporters.html: the names of Kickstarter backers who chose to be listed, once an admin approved them.
   Read from the backer_supporters view with the public key (supabase/migrations/0019_backers.sql): group, name and,
   for rescue sponsors, the rescue. Nothing else is in the view. Groups: founding (Founding household and the founding
   licence), sponsor (Sponsor a rescue, with the rescue) and thanks (Thank you).
   No backend (no Supabase in config.js), or the backers flag off: "Names appear here after the campaign", and nothing
   is fetched. Nothing is stored in the browser. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var raw = window.TR_CONFIG || {};
  var cfg = window.TRPages.config();
  var on = !!(raw.flags && raw.flags.backers === true);
  var status = $("status");

  function later() { status.hidden = true; $("later").hidden = false; }
  function fill(rows) {
    var groups = { founding: [], sponsor: [], thanks: [] };
    rows.forEach(function (r) {
      if (!r || typeof r.name !== "string" || !groups[r.grp]) return;
      groups[r.grp].push(r);
    });
    var shown = 0;
    Object.keys(groups).forEach(function (g) {
      var list = groups[g].sort(function (a, b) { return a.name.localeCompare(b.name, "en-GB", { sensitivity: "base" }); });
      if (!list.length) return;
      var sec = $("g-" + g), ul = sec.querySelector(".names");
      list.forEach(function (r) {
        var li = document.createElement("li"), b = document.createElement("b");
        b.textContent = r.name.slice(0, 60);
        li.appendChild(b);
        if (g === "sponsor" && typeof r.rescue === "string" && r.rescue) {
          var s = document.createElement("span");
          s.className = "small";
          s.textContent = " sponsored " + r.rescue.slice(0, 80);
          li.appendChild(s);
        }
        ul.appendChild(li);
      });
      sec.hidden = false;
      shown += list.length;
    });
    if (!shown) return later();
    status.textContent = shown === 1 ? "1 supporter." : shown + " supporters.";
  }

  window.TRPages.campaignUpdates($("updates"));   // only with the backers flag (data/campaign-updates.json)
  if (!on || !cfg.ready) return later();
  var ctl = typeof AbortController === "function" ? new AbortController() : null;
  var timer = ctl ? setTimeout(function () { ctl.abort(); }, 15000) : 0;
  fetch(cfg.supabaseUrl + "/rest/v1/backer_supporters?select=grp,name,rescue&order=name.asc", {
    headers: { "apikey": cfg.anonKey, "Authorization": "Bearer " + cfg.anonKey, "Accept": "application/json" },
    credentials: "omit", cache: "no-store", signal: ctl ? ctl.signal : undefined
  }).then(function (res) {
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }).then(function (rows) {
    fill(Array.isArray(rows) ? rows : []);
  }).catch(function () {
    status.hidden = true;
    $("fail").hidden = false;
  }).finally(function () { clearTimeout(timer); });
})();
