/* The admin console's "Codes and referrals" tab (admins only, with flags.referrals; supabase/migrations/0033_referrals.sql;
   docs/referrals.md). Wording is English only, like the rest of the console.

   1. Overview: referrals by state, why some were blocked, refused invites in the last 30 days, thank-yous this month,
      gifts by state and gifts refunded after they were used (to settle by hand).
   2. The reward rule: shown as a placeholder until the owner decides; saving it records the decision.
   3. Partner codes for rescues, breeders, clubs, councils and vets: issue one (with a use limit and an expiry date; the
      code is shown once, the database keeps a hash), see uses against the limit, revoke. Partners themselves may only ever
      see counts (partners2_code_counts, 0039: in the partner portal's Cohort tab, 1 to 4 as "fewer than 5").
   4. Referrals: newest first, by state, with the account ids only. Revoke one (and its reward), or switch off a person's
      invite link.
   5. Gifts: find one by the last four characters of its code (a reason is recorded), revoke it.
   6. The referral log: the last 100 lines (append-only; account ids and actions, no names, emails or messages).

   createReferrals(deps) returns { tabs, views, load, reset, actions, forms, onChange, clear }, wired in js/admin/console.js. */
import { day, esc, when } from "./util.js";

const NOT_RUN = "The referral functions are not in the database yet. Run supabase/migrations/0033_referrals.sql on the project.";
const STATES = [["", "All"], ["pending", "Waiting for the step"], ["rewarded", "Rewarded"], ["capped", "Over a limit"], ["blocked", "Blocked"], ["revoked", "Revoked"]];
const REWARDS = [["badge", "A badge (Good neighbour); no money involved"], ["lesson_pack", "An extra lesson pack"], ["discount", "A discount (needs a payments change first)"]];
const STEPS = [["certificate_issued", "Their certificate is issued"], ["theory_passed", "They pass the theory test"], ["pass_held", "They hold a pass"]];
const KINDS = [["rescue", "Rescue"], ["breeder", "Breeder"], ["club", "Club"], ["council", "Council"], ["vet", "Vet practice"], ["other", "Other"]];
const PASSES = [["learner", "Learner pass"], ["household", "Household pass"]];
const BLOCKS = { same_household: "Same household as the person who invited them", household_already_rewarded: "Their household already earned a thank-you",
  reward_off: "Rewards switched off at the time" };
const label = (list, v) => (list.find(([x]) => x === v) || [v, v])[1];
const chip = (text, kind) => `<span class="chip ${kind || ""}">${esc(text)}</span>`;
const short = (id) => String(id || "").slice(0, 8);

export function createReferrals({ api, render, flash, msg, ask }) {
  const R = { over: null, rows: null, state: "", gifts: null, issued: null, busy: false };
  const fail = (r) => { flash(r.error && r.error.code === "not_set_up" ? NOT_RUN : r.error.message, "bad"); return false; };

  async function loadOver() { const r = await api.rpc("admin_referrals_overview", {}); R.over = r.ok ? r.data : false; if (!r.ok) fail(r); }
  async function loadRows() { const r = await api.rpc("admin_referrals_list", { p_status: R.state || null, p_limit: 300 }); R.rows = r.ok ? r.data || [] : []; if (!r.ok) fail(r); }
  async function load() { await Promise.all([loadOver(), loadRows()]); render(); }
  const refresh = load;

  /* ---------- Views ---------- */
  const counts = (o) => Object.entries(o || {}).map(([k, n]) => `${esc(k.replace(/_/g, " "))}: <b>${esc(n)}</b>`).join(", ") || "none";
  function overHtml() {
    const o = R.over;
    if (o === null) return `<p class="loading" role="status">Loading…</p>`;
    if (o === false) return `<div class="card"><p>${esc(NOT_RUN)}</p></div>`;
    return `<section class="card" id="rr-over" aria-labelledby="rr-over-h"><h3 id="rr-over-h">Overview</h3>
      <ul class="alist">
        <li>Referrals: ${counts(o.referrals)}</li>
        <li>Blocked, by reason: ${counts(o.blocked)}</li>
        <li>Invites refused in the last 30 days, by reason: ${counts(o.refused)}</li>
        <li>Thank-yous this month: <b>${esc(o.rewards_month || 0)}</b></li>
        <li>Gifts: ${counts(o.gifts)}</li>
        <li>Gifts refunded after they were used: <b>${esc(o.refund_after_redeem || 0)}</b>${o.refund_after_redeem ? " (the pass was kept: decide by hand, then revoke below if needed)" : ""}</li>
      </ul></section>`;
  }
  function ruleHtml() {
    const r = R.over && R.over.rule;
    if (!r) return "";
    const opts = (list, v) => list.map(([x, l]) => `<option value="${esc(x)}" ${x === v ? "selected" : ""}>${esc(l)}</option>`).join("");
    return `<section class="card" id="rr-rule" aria-labelledby="rr-rule-h"><h3 id="rr-rule-h">The reward rule ${r.placeholder ? chip("Placeholder: the owner decides", "warn") : chip("Decided", "good")}</h3>
      <p class="small">A thank-you is only ever given after the friend reaches the step below, never for signing up. One per household, within the limits. ${r.note ? "Note: " + esc(r.note) : ""}</p>
      <form class="aform" data-form="rr-rule" novalidate>
        <div class="field"><label for="rr-reward">Reward</label><select class="sel" id="rr-reward">${opts(REWARDS, r.reward_kind)}</select></div>
        <div class="field"><label for="rr-step">Qualifying step</label><select class="sel" id="rr-step">${opts(STEPS, r.qualifying_step)}</select></div>
        <div class="field"><label for="rr-month">Most thank-yous per person per month (0 to 50)</label><input type="number" id="rr-month" min="0" max="50" value="${esc(r.monthly_cap)}"></div>
        <div class="field"><label for="rr-total">Most thank-yous per person in all (0 to 500)</label><input type="number" id="rr-total" min="0" max="500" value="${esc(r.total_cap)}"></div>
        <div class="field"><label for="rr-age">An invite can be linked up to this many days after the account was made (1 to 365)</label><input type="number" id="rr-age" min="1" max="365" value="${esc(r.max_account_age_days)}"></div>
        <label class="choice"><input type="checkbox" id="rr-store" ${r.store_ok ? "checked" : ""}> Show Invite a friend in the iOS and Android apps (check the store rules first: docs/store-review.md, item 10)</label>
        <div class="field"><label for="rr-note">Note (optional, shown to admins only)</label><textarea id="rr-note" rows="2" maxlength="500">${esc(r.note || "")}</textarea></div>
        <div class="acts"><button class="btn" type="submit">Save the rule…</button></div></form></section>`;
  }
  function partnerHtml() {
    const list = (R.over && R.over.partner_codes) || [], today = new Date().toISOString().slice(0, 10);
    const in90 = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
    const state = (c) => (c.revoked_at ? chip("Revoked") : Date.parse(c.expires_at) <= Date.now() ? chip("Expired") : c.uses >= c.max_uses ? chip("Used up") : chip("Active", "good"));
    return `<section class="card" id="rr-partner" aria-labelledby="rr-partner-h"><h3 id="rr-partner-h">Partner codes</h3>
      <p class="small">One code for a partner to hand out: each account can use it once, up to the limit, until the expiry date. The partner is told only how many times it was used, never by whom.</p>
      ${R.issued ? `<div class="card" id="rr-issued" role="status"><p><b>New code for ${esc(R.issued.label)}:</b> <code id="rr-issued-code">${esc(R.issued.code)}</code></p><p class="small">Shown this once. The database keeps only a hash. Send it to the partner now.</p><button class="btn ghost" data-act="rr-issued-done">I have sent it</button></div>` : ""}
      <table class="atable" id="rr-codes"><caption class="sr">Partner codes</caption><thead><tr><th scope="col">Partner</th><th scope="col">Code ends</th><th scope="col">Pass</th><th scope="col">Used</th><th scope="col">Expires</th><th scope="col">State</th><th scope="col"><span class="sr">Actions</span></th></tr></thead>
        <tbody>${list.map((c) => `<tr><td>${esc(c.label)} <span class="small">(${esc(label(KINDS, c.kind))}${c.org_name ? ", " + esc(c.org_name) : ""})</span></td><td>${esc(c.hint)}</td><td>${esc(label(PASSES, c.pass))}</td><td>${esc(c.uses)} of ${esc(c.max_uses)}</td><td>${esc(day(c.expires_at))}</td><td>${state(c)}</td>
          <td>${c.revoked_at ? "" : `<button class="linkbtn" data-act="rr-code-revoke" data-id="${esc(c.id)}" aria-label="Revoke the code for ${esc(c.label)}">Revoke…</button>`}</td></tr>`).join("") || `<tr><td colspan="7">No partner codes yet</td></tr>`}</tbody></table>
      <form class="aform" data-form="rr-issue" novalidate><h4>Issue a partner code</h4>
        <div class="field"><label for="rr-i-label">Partner name (an organisation, not a person)</label><input type="text" id="rr-i-label" maxlength="80"></div>
        <div class="field"><label for="rr-i-kind">Kind</label><select class="sel" id="rr-i-kind">${KINDS.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></div>
        <div class="field"><label for="rr-i-pass">Pass it gives</label><select class="sel" id="rr-i-pass">${PASSES.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></div>
        <div class="field"><label for="rr-i-max">Most uses (1 to 10,000)</label><input type="number" id="rr-i-max" min="1" max="10000" value="25"></div>
        <div class="field"><label for="rr-i-exp">Last day it works</label><input type="date" id="rr-i-exp" min="${today}" value="${in90}"></div>
        <div class="field"><label for="rr-i-org">Partner organisation id (optional: links the code to an organisation in Partners)</label><input type="text" id="rr-i-org" maxlength="36" spellcheck="false"></div>
        <div class="acts"><button class="btn" type="submit">Issue the code…</button></div></form></section>`;
  }
  function rowsHtml() {
    const rows = R.rows;
    return `<section class="card" id="rr-list" aria-labelledby="rr-list-h"><h3 id="rr-list-h">Referrals</h3>
      <p class="small">Account ids only. To see who someone is, look them up in People and data (the lookup is recorded).</p>
      <div class="field"><label for="rr-state">Show</label><select class="sel" id="rr-state">${STATES.map(([v, l]) => `<option value="${v}" ${v === R.state ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div>
      ${rows === null ? `<p class="loading" role="status">Loading…</p>` : `<table class="atable"><caption class="sr">Referrals</caption><thead><tr><th scope="col">When</th><th scope="col">Invited by</th><th scope="col">Invited</th><th scope="col">State</th><th scope="col">Reward</th><th scope="col"><span class="sr">Actions</span></th></tr></thead>
        <tbody>${rows.map((x) => `<tr><td>${esc(day(x.created_at))}</td><td><code title="${esc(x.referrer || "")}">${esc(short(x.referrer) || "deleted")}</code></td><td><code title="${esc(x.referred || "")}">${esc(short(x.referred) || "deleted")}</code></td>
          <td>${esc(label(STATES, x.status))}${x.block_reason ? `<br><span class="small">${esc(BLOCKS[x.block_reason] || x.block_reason)}</span>` : ""}</td>
          <td>${x.reward ? esc(label(REWARDS, x.reward.kind).split(" (")[0]) + (x.reward.revoked ? " (revoked)" : "") : ""}</td>
          <td>${x.status !== "revoked" ? `<button class="linkbtn" data-act="rr-revoke" data-id="${esc(x.id)}">Revoke…</button>` : ""}${x.referrer ? `<button class="linkbtn" data-act="rr-link-revoke" data-user="${esc(x.referrer)}">Switch off their link…</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="6">None</td></tr>`}</tbody></table>`}
    </section>`;
  }
  function giftsHtml() {
    const g = R.gifts;
    return `<section class="card" id="rr-gifts" aria-labelledby="rr-gifts-h"><h3 id="rr-gifts-h">Find a gift</h3>
      <p class="small">By the last four characters of its code (the buyer can read them in Your gifts). The lookup is recorded. Messages are never shown here.</p>
      <form class="aform" data-form="rr-gift-find" novalidate>
        <div class="field"><label for="rr-g-hint">Last four characters</label><input type="text" id="rr-g-hint" maxlength="4" autocomplete="off" spellcheck="false" autocapitalize="characters"></div>
        <div class="field"><label for="rr-g-reason">Reason</label><input type="text" id="rr-g-reason" maxlength="200"></div>
        <div class="acts"><button class="btn ghost" type="submit">Find</button></div></form>
      ${g ? `<table class="atable" id="rr-gift-list"><caption class="sr">Gifts found</caption><thead><tr><th scope="col">Bought</th><th scope="col">Pass</th><th scope="col">State</th><th scope="col">Used</th><th scope="col">Test mode</th><th scope="col"><span class="sr">Actions</span></th></tr></thead>
        <tbody>${g.map((x) => `<tr><td>${esc(day(x.created_at))}</td><td>${esc(label(PASSES, x.pass))}</td><td>${esc(x.status)}${x.refund_after_redeem ? `<br><span class="small">Refunded after use</span>` : ""}</td><td>${esc(x.redeemed_at ? day(x.redeemed_at) : "")}</td><td>${x.sandbox ? "Yes" : "No"}</td>
          <td>${x.status === "paid" || x.status === "redeemed" ? `<button class="linkbtn" data-act="rr-gift-revoke" data-id="${esc(x.id)}">Revoke…</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="6">No gift ends with that</td></tr>`}</tbody></table>` : ""}
    </section>`;
  }
  function auditHtml() {
    const a = (R.over && R.over.audit) || [];
    return `<section class="card" id="rr-audit" aria-labelledby="rr-audit-h"><h3 id="rr-audit-h">Referral log</h3>
      <p class="small">The last 100 lines. Lines cannot be changed or deleted; they are removed after 24 months.</p>
      <table class="atable"><caption class="sr">Referral log</caption><thead><tr><th scope="col">When</th><th scope="col">What</th><th scope="col">On</th><th scope="col">Detail</th></tr></thead>
        <tbody>${a.map((x) => `<tr><td>${esc(when(x.at))}</td><td>${esc(String(x.action || "").replace(/_/g, " "))}</td><td>${esc(x.subject_type || "")} <code>${esc(short(x.subject_id))}</code></td><td class="small">${esc(x.detail && Object.keys(x.detail).length ? JSON.stringify(x.detail) : "")}</td></tr>`).join("") || `<tr><td colspan="4">Nothing yet</td></tr>`}</tbody></table></section>`;
  }
  const vReferrals = () => `<h2>Codes and referrals</h2><p class="small">Gift codes, invite-a-friend and partner codes (docs/referrals.md). Every change needs a reason and is recorded in the audit log.</p>${msg()}
    ${overHtml()}${R.over ? `<div class="agrid two">${ruleHtml()}${giftsHtml()}</div>${partnerHtml()}${rowsHtml()}${auditHtml()}` : ""}`;

  /* ---------- Actions ---------- */
  const actions = {
    "rr-issued-done": () => { R.issued = null; render(); },
    "rr-code-revoke": async (b) => {
      const c = ((R.over && R.over.partner_codes) || []).find((x) => x.id === b.dataset.id) || {};
      const a = await ask({ title: "Revoke the code for " + (c.label || "this partner"), okLabel: "Revoke", danger: true, intro: "The code stops working at once. Passes already given with it stay." });
      if (!a) return;
      const r = await api.rpc("admin_partner_code_revoke", { p_code: b.dataset.id, p_reason: a.reason });
      if (!r.ok) return fail(r);
      flash("Code revoked.", "good"); await refresh();
    },
    "rr-revoke": async (b) => {
      const a = await ask({ title: "Revoke this referral", okLabel: "Revoke", danger: true, confirmWord: "REVOKE", intro: "The referral and any thank-you it earned are revoked. Use this for abuse, for example accounts made only to earn rewards." });
      if (!a) return;
      const r = await api.rpc("admin_referral_revoke", { p_referral: b.dataset.id, p_reason: a.reason, p_confirm: a.confirm });
      if (!r.ok) return fail(r);
      flash("Referral revoked.", "good"); await refresh();
    },
    "rr-link-revoke": async (b) => {
      const a = await ask({ title: "Switch off this person's invite link", okLabel: "Switch off", danger: true, intro: "Their link stops working and they cannot make another. Referrals already linked stay as they are (revoke them one by one if needed)." });
      if (!a) return;
      const r = await api.rpc("admin_referral_link_revoke", { p_user: b.dataset.user, p_reason: a.reason });
      if (!r.ok) return fail(r);
      flash("Invite link switched off.", "good"); await refresh();
    },
    "rr-gift-revoke": async (b) => {
      const a = await ask({ title: "Revoke this gift", okLabel: "Revoke", danger: true, confirmWord: "REVOKE", intro: "The code stops working. If it was already used, the pass it gave is revoked too. Refund the buyer in Stripe separately if that is the decision." });
      if (!a) return;
      const r = await api.rpc("admin_gift_revoke", { p_gift: b.dataset.id, p_reason: a.reason, p_confirm: a.confirm });
      if (!r.ok) return fail(r);
      flash("Gift revoked.", "good"); R.gifts = null; await refresh();
    }
  };
  const val = (f, id) => ((f.querySelector("#" + id) || {}).value || "").trim();
  const num = (f, id) => { const v = val(f, id); return /^\d{1,5}$/.test(v) ? Number(v) : NaN; };
  const forms = {
    "rr-rule": async (f) => {
      const v = { reward: val(f, "rr-reward"), step: val(f, "rr-step"), month: num(f, "rr-month"), total: num(f, "rr-total"), age: num(f, "rr-age"), store: !!(f.querySelector("#rr-store") || {}).checked, note: val(f, "rr-note") };
      const bad = [!(v.month >= 0 && v.month <= 50) && "a monthly limit from 0 to 50", !(v.total >= 0 && v.total <= 500) && "an overall limit from 0 to 500", !(v.age >= 1 && v.age <= 365) && "a number of days from 1 to 365"].filter(Boolean);
      if (bad.length) return flash("Give " + bad.join(", ") + ".", "bad");
      const a = await ask({ title: "Save the reward rule", okLabel: "Save", intro: `${esc(label(REWARDS, v.reward))}, after: ${esc(label(STEPS, v.step).toLowerCase())}. At most ${v.month} a month and ${v.total} in all. ${v.store ? "Shown in the apps." : "Not shown in the apps."} This replaces the placeholder: people see the new rule straight away.`, reasonHint: "Required, e.g. Owner's decision of 1 March." });
      if (!a) return;
      const r = await api.rpc("admin_referral_rule_set", { p_reward: v.reward, p_step: v.step, p_monthly_cap: v.month, p_total_cap: v.total, p_max_age_days: v.age, p_store_ok: v.store, p_note: v.note || null, p_reason: a.reason });
      if (!r.ok) return fail(r);
      flash("Rule saved.", "good"); await refresh();
    },
    "rr-issue": async (f) => {
      const v = { label: val(f, "rr-i-label"), kind: val(f, "rr-i-kind"), pass: val(f, "rr-i-pass"), max: num(f, "rr-i-max"), exp: val(f, "rr-i-exp"), org: val(f, "rr-i-org") };
      const bad = [v.label.length < 2 && "the partner's name", !(v.max >= 1 && v.max <= 10000) && "a number of uses from 1 to 10,000", !/^\d{4}-\d{2}-\d{2}$/.test(v.exp) && "the last day it works",
        v.org && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.org) && "the organisation id as it appears in Partners (or leave it empty)"].filter(Boolean);
      if (bad.length) return flash("Give " + bad.join(", ") + ".", "bad");
      const a = await ask({ title: "Issue a code for " + v.label, okLabel: "Issue", intro: `${esc(label(PASSES, v.pass))}, up to ${v.max} uses, until ${esc(v.exp)}. The code is shown once.`, reasonHint: "Required, e.g. Partnership agreed by email on 1 March." });
      if (!a) return;
      const r = await api.rpc("admin_partner_code_issue", { p_label: v.label, p_kind: v.kind, p_pass: v.pass, p_max_uses: v.max, p_expires: v.exp, p_reason: a.reason, p_org: v.org || null });
      if (!r.ok) return fail(r);
      R.issued = { label: v.label, code: r.data.code }; f.reset();
      flash("Code issued. Copy it now: it is shown once.", "good"); await refresh();
      const c = document.getElementById("rr-issued"); if (c) { c.tabIndex = -1; c.focus(); }
    },
    "rr-gift-find": async (f) => {
      const hint = val(f, "rr-g-hint").toUpperCase(), reason = val(f, "rr-g-reason");
      if (!/^[A-Z0-9]{4}$/.test(hint)) return flash("Give the last four letters or digits of the code.", "bad");
      if (reason.length < 3) return flash("Give a reason (at least 3 characters). It goes in the audit log.", "bad");
      const r = await api.rpc("admin_gifts_find", { p_hint: hint, p_reason: reason });
      if (!r.ok) return fail(r);
      R.gifts = r.data || []; render();
    }
  };
  function onChange(el) {
    if (el.id === "rr-state") { R.state = el.value; R.rows = null; render(); loadRows().then(render); return true; }
    return false;
  }
  const tabs = [["referrals", "Codes and referrals", "admin", "referrals", "audit"]];
  const views = { referrals: vReferrals };
  function reset(tab) { if (tab === "referrals") { R.over = null; R.rows = null; R.gifts = null; } else R.issued = null; }
  /* On sign-out: no codes, account ids or gift details stay in memory. */
  function clear() { R.over = null; R.rows = null; R.gifts = null; R.issued = null; }
  return { R, tabs, views, load, reset, actions, forms, onChange, clear };
}
