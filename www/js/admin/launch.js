/* The admin console's "Launch" tab (admins only, with flags.launchKit; supabase/migrations/0042_launch_kit.sql;
   docs/launch-kit.md). Fetched only when the tab is opened with the flag on (js/admin/console.js). Wording is English
   only, like the rest of the console.

   1. The waitlist: sign-ups (rows), different addresses, confirmed (the queue), joined through an invite.
   2. Where people came from: campaign source and source / campaign, from consented tags only; any count under 5, and
      any count that would let one be worked out from the total, shows as "fewer than 5".
   3. Referral leaderboard: the top 20 invite codes (never an address or a name), confirmed friends and place.
   4. Joins and confirmations per day, the last 30 days (UK dates), as a table.
   5. The referral rule and the public sign-up limit: shown with "Assumption" until an admin saves them, with a reason.

   createLaunch(deps) returns { view, load, reset, actions, forms, onChange, clear }. */
import { esc, when } from "./util.js";

const fewer = "fewer than 5";
const shown = (n) => (n == null ? fewer : esc(Number(n).toLocaleString("en-GB")));
const NOT_RUN = "The launch kit's functions could not be read. Has supabase/migrations/0042_launch_kit.sql been run?";

export function createLaunch({ api, render, flash, msg, ask }) {
  const M = { data: null };
  const errText = (r) => {
    const m = (r.error && (r.error.message || r.error.code)) || "";
    if (/does not exist|not_set_up/.test(m)) return NOT_RUN;
    return { invalid_input: "Check the numbers: a bonus and a cap from 0 to 1,000, and an hourly limit from 50 to 100,000.", reason_required: "Give a reason (at least 3 characters)." }[m] || m || "That did not work.";
  };
  async function loadAll() {
    M.data = null; render();
    const r = await api.rpc("admin_launch_overview", {});
    M.data = r.ok && r.data ? r.data : false;
    if (!r.ok) flash(errText(r), "bad"); else render();
  }
  const table = (id, caption, head, rows, empty) => `<div class="tablewrap" tabindex="0" role="region" aria-label="${esc(caption)}"><table class="atable" id="${id}"><caption class="sr">${esc(caption)}</caption>
    <thead><tr>${head.map((h, i) => `<th scope="col" ${i ? 'class="num"' : ""}>${esc(h)}</th>`).join("")}</tr></thead>
    <tbody>${rows.length ? rows.join("") : `<tr><td colspan="${head.length}">${esc(empty)}</td></tr>`}</tbody></table></div>`;

  function view() {
    const d = M.data;
    const head = `<div class="row wrap"><h2 class="grow">Launch</h2><button class="btn ghost" data-act="lk-reload">Reload</button></div>${msg()}`;
    if (d === null) return head + `<p class="loading" role="status">Loading…</p>`;
    if (d === false) return head + `<div class="card"><p>${esc(NOT_RUN)}</p></div>`;
    const s = d.settings || {};
    const totals = `<section class="card" id="lk-totals" aria-labelledby="lk-totals-h"><h3 id="lk-totals-h">The waitlist</h3>
      <dl class="adl lk-adl">
        <dt>Sign-ups</dt><dd id="lk-rows">${shown(d.rows)}</dd>
        <dt>Different addresses</dt><dd id="lk-people">${shown(d.people)}</dd>
        <dt>Confirmed (in the queue)</dt><dd id="lk-confirmed">${shown(d.confirmed)}</dd>
        <dt>Confirmed through a friend's invite</dt><dd id="lk-referred">${shown(d.referred)}</dd>
        <dt>Confirmed with a campaign tag (consented)</dt><dd id="lk-tagged">${shown(d.tagged)}</dd>
      </dl>
      <p class="small">Only confirmed sign-ups (double opt-in) are in the queue, each address once. Campaign tags are kept only when the person agreed (usage statistics in the app, or the box on the waitlist form), so the tagged count is a part of the whole, not all of it.</p></section>`;
    const sources = `<section class="card" id="lk-sources" aria-labelledby="lk-sources-h"><h3 id="lk-sources-h">Where confirmed people came from</h3>
      <p class="small">From consented campaign tags only. Counts under 5, and counts that would let one under 5 be worked out from the total, show as “${fewer}”.</p>
      ${table("lk-source-table", "Confirmed people by campaign source", ["Source", "People"], (d.sources || []).map((x) => `<tr><th scope="row"><code>${esc(x.source)}</code></th><td class="num">${shown(x.people)}</td></tr>`), "No tagged sign-ups yet")}
      ${table("lk-campaign-table", "Confirmed people by source and campaign", ["Source / campaign", "People"], (d.campaigns || []).map((x) => `<tr><th scope="row"><code>${esc(x.campaign)}</code></th><td class="num">${shown(x.people)}</td></tr>`), "No tagged sign-ups yet")}</section>`;
    const board = `<section class="card" id="lk-board" aria-labelledby="lk-board-h"><h3 id="lk-board-h">Referral leaderboard</h3>
      <p class="small">The top 20 invite codes by confirmed friends. Codes only: the console never links a code to an address here.</p>
      ${table("lk-board-table", "Invite codes with the most confirmed friends", ["Invite code", "Confirmed friends", "Place"], (d.leaderboard || []).map((x) => `<tr><th scope="row"><code>${esc(x.code)}</code></th><td class="num">${shown(x.referrals)}</td><td class="num">${shown(x.place)}</td></tr>`), "No confirmed referrals yet")}</section>`;
    const daily = `<section class="card" id="lk-daily" aria-labelledby="lk-daily-h"><h3 id="lk-daily-h">Joins per day (last 30 days, UK dates)</h3>
      ${table("lk-daily-table", "Sign-ups and confirmations per day", ["Day", "Sign-ups", "Confirmed"], (d.daily || []).map((x) => `<tr><th scope="row">${esc(x.day)}</th><td class="num">${shown(x.joined)}</td><td class="num">${shown(x.confirmed)}</td></tr>`), "No days")}</section>`;
    const rule = `<section class="card" id="lk-rule" aria-labelledby="lk-rule-h"><h3 id="lk-rule-h">Referral rule and sign-up limit</h3>
      ${s.placeholder ? `<p><span class="chip warn" id="lk-assumption">Assumption: not decided yet</span></p>` : `<p class="small">Last saved ${esc(when(s.updated_at))}.</p>`}
      <p>Each confirmed friend moves someone up <b id="lk-bonus">${shown(s.referral_bonus)}</b> places, for up to <b id="lk-cap">${shown(s.referral_cap)}</b> friends. Sign-ups through the public key (no Worker): at most <b id="lk-hourly">${shown(s.anon_hourly_limit)}</b> an hour in all.</p>
      <p class="small">The waitlist page shows the rule to everyone who joins, marked “not final” until it is saved here. Changing it changes everyone's place at once (docs/launch-kit.md, LEGAL P131 and P132). Sign-ups through the email Worker (Turnstile) are not limited by the hourly number.</p>
      <button class="btn ghost" data-act="lk-settings">Change…</button></section>`;
    return head + totals + sources + board + daily + rule;
  }
  const actions = {
    "lk-reload": () => loadAll(),
    "lk-settings": async () => {
      const s = (M.data && M.data.settings) || {};
      const r0 = await ask({ title: "Referral rule and sign-up limit", intro: "Everyone's place is worked out again with the new numbers. Tell people on the waitlist if the rule changes after they have joined.", okLabel: "Save",
        fields: [{ id: "bonus", label: "Places moved up per confirmed friend (0 to 1,000)", type: "number", min: 0, max: 1000, value: s.referral_bonus },
          { id: "cap", label: "Most friends that count (0 to 1,000)", type: "number", min: 0, max: 1000, value: s.referral_cap },
          { id: "hourly", label: "Sign-ups an hour through the public key (50 to 100,000)", type: "number", min: 50, max: 100000, value: s.anon_hourly_limit }] });
      if (!r0) return;
      const n = (k) => Number.parseInt(r0.values[k], 10);
      const r = await api.rpc("admin_launch_settings", { p_bonus: n("bonus"), p_cap: n("cap"), p_hourly: n("hourly"), p_reason: r0.reason });
      if (!r.ok) return flash(errText(r), "bad");
      await loadAll(); flash("Saved.", "good");
    }
  };
  const load = () => loadAll();
  function reset(tab) { if (tab === "launch") M.data = null; }
  function clear() { M.data = null; }
  return { M, view, load, reset, actions, forms: {}, onChange: () => false, clear };
}
