/* Admin console calls (supabase/migrations/0005_admin.sql). Used by www/admin/ only; never loaded by the app.

   Every function returns a Promise that never rejects, in the same style as TRCloud (www/js/cloud.js):
     success  -> { ok: true, ...data }
     problem  -> { ok: false, error: { code: "not_admin", message: "A sentence to show the admin." } }

   Sign-in is TRCloud's magic link (the same as the app). Calls go straight to Supabase's REST endpoint for database
   functions (POST /rest/v1/rpc/<name>) with the admin's own session token, so the database checks admin_users itself:
   nothing here is trusted. Each admin_* function records the action and the reason in admin_audit.

   createAdminApi({ url, anonKey, token, fetch }) makes an instance (tests pass their own fetch); pageApi() makes one
   from window.TR_CONFIG and TRCloud.accessToken(). */

export const MESSAGES = {
  disabled: "Accounts are not switched on (no Supabase address in config.js), so the admin console cannot work here.",
  offline: "You seem to be offline.",
  network: "We could not reach the server. Check your connection and try again.",
  signed_out: "Please sign in first.",
  session_expired: "Your sign-in has expired. Please sign in again.",
  not_signed_in: "Please sign in first.",
  not_admin: "Your account does not have access to this. Admins are added in the Supabase dashboard (see supabase/README.md).",
  not_set_up: "The admin functions are not in the database yet. Run supabase/migrations/0005_admin.sql first.",
  reason_required: "Please give a reason (at least 3 characters). It goes in the audit log.",
  confirm_required: "The confirmation you typed does not match.",
  note_required: "Please write a short note for the organisation saying why.",
  invalid_input: "Something in that form is not right. Check it and try again.",
  invalid_email: "That email address does not look right.",
  not_found: "That was not found. It may already have been dealt with.",
  already_closed: "That report has already been dealt with. Reload the queue.",
  user_not_found: "That account no longer exists.",
  meetup_not_found: "That meet-up no longer exists.",
  not_allowed: "That is not allowed (for example on your own account, or on another admin).",
  too_many_requests: "Too many requests. Please wait a minute and try again.",
  org_not_allowed: "That organisation cannot take this licence (a sponsored licence goes on a rescue).",
  contact_details: "Names cannot contain email addresses, phone numbers or links.",
  /* the verified provider directory (js/admin/directory.js, 0026_directory.sql) */
  checks_incomplete: "Every check on the list must be ticked (or marked not needed) before approving.",
  body_not_accepted: "The membership body they named is not on the accepted list, so this cannot be ticked or approved.",
  licence_expired: "Their licence has expired: ask for the renewed licence before approving.",
  /* the expert Q&A board (js/admin/qa.js, 0036_expert_qa.sql) */
  question_not_found: "That question no longer exists (the person who asked may have deleted it).",
  answer_not_found: "That answer no longer exists (the expert may have deleted it).",
  already_expert: "That account is already an expert. Use Re-check on their card instead.",
  expert_not_found: "That expert record no longer exists, or was revoked (grant again with new evidence).",
  listing_not_found: "No approved, in-date directory listing has that reference.",
  /* the micro-video hub (js/admin/videos.js, 0037_video.sql) */
  video_not_staff: "Your account is not a video editor or reviewer for this (video_staff, docs/video.md).",
  video_wrong_state: "That clip is not at the right step for this any more. Reload it.",
  video_files_missing: "Upload the clip, its captions and the poster first (they must be in storage).",
  video_files_invalid: "The files do not meet the video rules (docs/video.md). Check them again.",
  video_details_missing: "Fill in every detail first: the alt description, and, where they apply, who appears with the release on file, and the welfare check.",
  video_not_your_review: "This clip does not need a review from your role, or you made it.",
  video_note_required: "Please write a note saying what to change, or why.",
  video_storage_not_empty: "Its files are still in storage, so it was kept. Try again: the console deletes the files first.",
  /* research data (js/admin/research.js, 0038_research.sql) */
  too_few_people: "Too few people could be included without anyone standing out (fewer than k), so nothing was exported.",
  /* councils and examiners (js/admin/council.js, 0035_council.sql) */
  has_individual_invites: "This council has invited people one by one in the partner portal, so it cannot move to the council portal (aggregate totals only).",
  unknown: "Something went wrong. Please try again."
};
const KNOWN = new Set(Object.keys(MESSAGES));

export function fail(code) {
  if (!KNOWN.has(code)) code = "unknown";
  return { ok: false, error: { code, message: MESSAGES[code] } };
}

/* Turns a PostgREST error body and HTTP status into one of the codes above. Our own database errors arrive as the
   message ("not_admin"); never show the server's raw text. */
export function classify(status, body) {
  const msg = body && typeof body.message === "string" ? body.message.trim() : "";
  const code = body && typeof body.code === "string" ? body.code : "";
  if (KNOWN.has(msg)) return msg;
  if (status === 404 || code === "PGRST202") return "not_set_up";
  if (status === 401 || code === "PGRST301" || code === "PGRST303" || /jwt/i.test(msg)) return "session_expired";
  if (code === "42501" || status === 403) return "not_admin";
  if (status === 429) return "too_many_requests";
  if (code === "23514" || code === "22P02" || code === "22001" || code === "23502" || code === "22007") return "invalid_input";
  return "unknown";
}

const reasonOk = (r) => typeof r === "string" && r.trim().length >= 3;
const trimmed = (v, max) => (v == null ? null : String(v).trim().slice(0, max) || null);

export function createAdminApi({ url, anonKey, token, fetch: fetchFn, timeout = 20000 }) {
  const base = String(url || "").replace(/\/+$/, "");
  const enabled = !!(base && anonKey);

  async function rpc(name, args) {
    if (!enabled) return fail("disabled");
    if (typeof navigator !== "undefined" && navigator.onLine === false) return fail("offline");
    let t = null;
    try { t = await token(); } catch (e) { t = null; }
    if (!t) return fail("signed_out");
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), timeout) : 0;
    let res;
    try {
      res = await fetchFn(base + "/rest/v1/rpc/" + name, {
        method: "POST",
        headers: { apikey: anonKey, Authorization: "Bearer " + t, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(args || {}), credentials: "omit", cache: "no-store", signal: ctl ? ctl.signal : undefined
      });
    } catch (e) {
      return fail("network");
    } finally {
      clearTimeout(timer);
    }
    let body = null;
    try { const text = await res.text(); body = text ? JSON.parse(text) : null; } catch (e) { body = null; }
    if (!res.ok) return fail(classify(res.status, body));
    return { ok: true, data: body };
  }
  const call = async (name, args, shape) => { const r = await rpc(name, args); return r.ok ? Object.assign({ ok: true }, shape ? shape(r.data) : {}) : r; };
  const needReason = (reason, fn) => (reasonOk(reason) ? fn() : Promise.resolve(fail("reason_required")));

  return {
    enabled,
    rpc,
    /* The caller's role: "moderator", "admin" or null. */
    role: () => call("my_admin_role", {}, (d) => ({ role: d === "moderator" || d === "admin" ? d : null })),
    dashboard: () => call("admin_dashboard", {}, (d) => ({ stats: d || {} })),

    /* Moderation */
    reports: (status = "open") => call("admin_report_queue", { p_status: status, p_limit: 200 }, (d) => ({ reports: d || [] })),
    reportAction: (id, action, reason, opts = {}) => needReason(reason, () =>
      (action === "ban" && opts.confirm !== "BAN" ? Promise.resolve(fail("confirm_required")) :
        call("admin_report_action", { p_report: id, p_action: action, p_reason: reason.trim(), p_days: opts.days == null ? null : Number(opts.days), p_confirm: opts.confirm || null }))),
    addNote: (kind, id, note, noteKind = "note") => needReason(note, () => call("admin_add_note", { p_kind: kind, p_id: id, p_note: note.trim(), p_note_kind: noteKind })),
    hideMeetup: (id, hidden, reason) => needReason(reason, () => call("admin_hide_meetup", { p_meetup: id, p_hidden: !!hidden, p_reason: reason.trim(), p_report: null })),
    sanction: (userId, kind, reason, opts = {}) => needReason(reason, () =>
      (kind === "ban" && opts.confirm !== "BAN" ? Promise.resolve(fail("confirm_required")) :
        call("admin_sanction_user", { p_user: userId, p_kind: kind, p_reason: reason.trim(), p_days: opts.days == null ? null : Number(opts.days), p_confirm: opts.confirm || null, p_report: null }, (d) => ({ id: d })))),
    liftSanction: (id, reason) => needReason(reason, () => call("admin_lift_sanction", { p_sanction: id, p_reason: reason.trim() })),
    contactEmail: (userId, reason) => needReason(reason, () => call("admin_contact_email", { p_user: userId, p_reason: reason.trim() }, (d) => ({ email: d }))),
    concerns: (status = "open") => call("admin_concerns", { p_status: status }, (d) => ({ concerns: d || [] })),
    concernAction: (id, status, reason) => needReason(reason, () => call("admin_concern_action", { p_concern: id, p_status: status, p_reason: reason.trim() })),
    aiReports: (status = "open") => call("admin_ai_reports", { p_status: status }, (d) => ({ reports: d || [] })),
    aiReportAction: (id, status, reason) => needReason(reason, () => call("admin_ai_report_action", { p_report: id, p_status: status, p_reason: reason.trim() })),
    filterQueue: (status = "open") => call("admin_filter_queue", { p_status: status }, (d) => ({ items: d || [] })),
    filterDecision: (id, decision, reason) => needReason(reason, () => call("admin_filter_decision", { p_review: id, p_decision: decision, p_reason: reason.trim() })),
    testFilter: (text) => call("admin_word_filter_test", { p_text: String(text || "").slice(0, 2000) }, (d) => ({ block: (d && d.block) || [], review: (d && d.review) || [], normalised: (d && d.normalised) || "" })),
    filterTerms: () => call("admin_word_filter_terms", {}, (d) => ({ terms: d || [] })),

    /* Partners (admins) */
    partnerOrgs: (status = "pending") => call("admin_partner_orgs", { p_status: status }, (d) => ({ orgs: d || [] })),
    verifyPartner: (orgId, status, reason, note) => needReason(reason, () =>
      (status === "rejected" && !reasonOk(note) ? Promise.resolve(fail("note_required")) :
        call("admin_partner_verify", { p_org: orgId, p_status: status, p_reason: reason.trim(), p_note: trimmed(note, 500) }))),
    partnerPlan: (orgId, plan, until, seats, reason) => needReason(reason, () => call("admin_partner_plan", {
      p_org: orgId, p_plan: plan, p_until: until || null, p_seats: seats === "" || seats == null ? null : Number(seats), p_reason: reason.trim() })),

    /* People and data requests (admins) */
    findUser: (email, reason) => needReason(reason, () => {
      const e = String(email || "").trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 254) return Promise.resolve(fail("invalid_email"));
      return call("admin_find_user", { p_email: e, p_reason: reason.trim() }, (d) => ({ user: d || null }));
    }),
    revokeCertificate: (code, reason, confirm) => needReason(reason, () => {
      const norm = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (!norm(code) || norm(confirm) !== norm(code)) return Promise.resolve(fail("confirm_required"));
      return call("admin_revoke_certificate", { p_code: code, p_reason: reason.trim(), p_confirm: confirm });
    }),
    grantPass: (userId, pass, reason) => needReason(reason, () => call("admin_grant_pass", { p_user: userId, p_pass: pass, p_reason: reason.trim() }, (d) => ({ id: d }))),
    revokePass: (id, reason, confirm) => needReason(reason, () =>
      (confirm !== "REVOKE" ? Promise.resolve(fail("confirm_required")) : call("admin_revoke_pass", { p_entitlement: id, p_reason: reason.trim(), p_confirm: confirm }))),
    exportUser: (userId, reason) => needReason(reason, () => call("admin_export_user", { p_user: userId, p_reason: reason.trim() }, (d) => ({ data: d }))),
    deleteUser: (userId, reason, confirmEmail, email) => needReason(reason, () =>
      (email && String(confirmEmail || "").trim().toLowerCase() !== String(email).toLowerCase() ? Promise.resolve(fail("confirm_required")) :
        call("admin_delete_user", { p_user: userId, p_reason: reason.trim(), p_confirm_email: String(confirmEmail || "").trim() }))),

    /* Waitlist, exports and the audit log (admins) */
    waitlist: (consentedOnly) => call("admin_waitlist", { p_consented_only: !!consentedOnly }, (d) => ({ rows: d || [] })),
    logExport: (kind, rows, reason) => needReason(reason, () => call("admin_log_export", { p_kind: kind, p_rows: rows, p_reason: reason.trim() })),
    audit: (limit = 200, target = null) => call("admin_audit_log", { p_limit: limit, p_target: trimmed(target, 100) }, (d) => ({ items: d || [] }))
  };
}

/* The instance the admin page uses: the project from config.js, the admin's session from TRCloud. */
export function pageApi() {
  const cfg = window.TR_CONFIG || {};
  return createAdminApi({
    url: cfg.supabaseUrl, anonKey: cfg.supabaseAnonKey, fetch: (...a) => window.fetch(...a),
    token: async () => { if (!window.TRCloud || !TRCloud.enabled) return null; const r = await TRCloud.accessToken(); return r && r.ok ? r.token : null; }
  });
}
