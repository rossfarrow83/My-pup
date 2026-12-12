/* The admin console's Backers tab (admins only, with the backers flag): Kickstarter backer rewards
   (supabase/migrations/0019_backers.sql, docs/backers.md).

   1. Import: the backer report CSV from Kickstarter (Backer report, "Export all"). Column names vary between exports
      and surveys, so the admin maps them first: backer number (or UID), email, reward title, pledge amount, pledge
      status and, if the survey asked, the name for the credits, the rescue to sponsor and household emails. The
      console guesses the mapping; the admin checks it. Then each reward title gets a tier (guessed from the names and
      prices in data/backers.json; reward titles the console cannot place fall back to the pledge amount, or are
      skipped). Only the mapped columns are read; the rest of the file never leaves the browser.
      Rows with a problem (no backer number, an email that is not an email, the same backer twice, a dropped pledge, a
      reward set to skip) are listed with the reason before anything is sent. The file may use commas, semicolons or
      tabs, and amounts like "£1,234.50", "45,00" or "EUR 25".
      Two ways (0028_kickops.sql): "Make codes now" (below), or "Import only", which stores the backers with no code; their
      codes are then downloaded or emailed from the Campaign tab (js/admin/kickops.js). Re-importing a later export of
      the same report adds only new backers and fills in pledges, corrected emails and survey answers. Without 0028 on
      the database, "Make codes now" uses 0019's import.
   2. The database makes one code per backer and returns the codes ONCE. The admin downloads them as CSV for the
      mailing (with the redeem link, household emails from the survey and the early access flag). The database keeps
      only a hash, and household emails are never sent to it.
   3. Backers: search, reissue a lost code, revoke a refunded pledge, put a sponsored licence on the chosen rescue.
   4. Names: approve or reject each name before it is shown (the word filter's hits are a hint, not a decision).
   5. The founding backers' vote: create, open and close polls, and see the results.
   6. Retention: delete every backer email address once the codes are mailed.

   Pure helpers (CSV parsing, guessing columns and tiers, the rows to import, the codes CSV) are exported for
   tests/backers.js. */
import { day, esc, toCsv } from "./util.js";

/* ---------- CSV ---------- */
/* RFC 4180: quoted fields with "" for a quote, commas and new lines inside quotes; a byte order mark is ignored. A file
   saved by a spreadsheet set to another country may use semicolons or tabs instead of commas: the header line decides. */
export function sniffDelimiter(s) {
  const head = String(s || "").split(/\r?\n/)[0].replace(/"[^"]*"/g, "");
  const n = (c) => head.split(c).length - 1;
  const best = [",", ";", "\t"].sort((a, b) => n(b) - n(a))[0];
  return n(best) > 0 ? best : ",";
}
export function parseCsv(text) {
  const s = String(text || "").replace(/^\ufeff/, "");
  const d = sniffDelimiter(s);
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === d) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const clean = rows.filter((r) => r.some((x) => x.trim() !== ""));
  return { headers: (clean[0] || []).map((h) => h.trim()), rows: clean.slice(1) };
}

/* The fields the import reads, and how the console guesses each from the header. */
export const FIELDS = [
  ["ref", "Backer number (or UID)", true, [/^backer\s*(number|no\.?|#)$/i, /^backer\s*uid$/i, /backer.*(number|uid|id)/i]],
  ["email", "Email", true, [/^e-?mail$/i, /e-?mail/i]],
  ["reward", "Reward title", false, [/^reward\s*title$/i, /^reward$/i, /reward.*(title|name)/i]],
  ["pledge", "Pledge amount", false, [/^pledge\s*amount$/i, /pledge.*amount|amount.*pledged/i, /^reward\s*minimum$/i]],
  ["currency", "Pledge currency", false, [/^(pledge\s*)?currency$/i, /currency/i]],
  ["status", "Pledge status", false, [/^pledged?\s*status$/i, /pledge.*status/i]],
  ["name", "Name for the credits (survey)", false, [/credit/i, /supporters?\s*page/i, /name.*(show|display|list)/i]],
  ["rescue", "Rescue to sponsor (survey)", false, [/rescue/i]],
  ["household", "Household emails (survey)", false, [/household/i]]
];
export function guessColumns(headers) {
  const map = {}, used = new Set();
  for (const [id, , , rxs] of FIELDS) {
    for (const rx of rxs) {
      const i = headers.findIndex((h, j) => !used.has(j) && rx.test(h) && !(id === "name" && /^backer\s*name$/i.test(h)));
      if (i >= 0) { map[id] = i; used.add(i); break; }
    }
    if (!(id in map)) map[id] = -1;
  }
  return map;
}

/* Tiers come from data/backers.json: [{ id, price, name }]. A reward title matches a tier's name (ignoring case,
   punctuation and a leading "£12 –"); otherwise the pledge amount decides: the tier with exactly that price, or the
   highest regular (not early bird) tier at or below it. */
const norm = (s) => String(s || "").toLowerCase().replace(/£\s*\d+(\.\d+)?/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
/* An amount from the file: "£45.00", "45", "1,234.50", or with a comma for the decimals ("45,00", "1.234,50"). */
export function pounds(v) {
  let s = String(v == null ? "" : v).replace(/[^0-9.,]/g, "");
  if (/^\d+,\d{1,2}$/.test(s) || /^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = parseFloat(s); return isFinite(n) && /^\d+(\.\d+)?$/.test(s) ? n : NaN;
}
/* The currency: the currency column if it holds a three-letter code, else a code or symbol in the amount itself. */
export function currencyOf(amountText, column) {
  const c = String(column || "").trim().toUpperCase();
  if (/^[A-Z]{3}$/.test(c)) return c;
  const t = String(amountText || "");
  const code = /\b([A-Z]{3})\b/.exec(t.toUpperCase());
  if (code) return code[1];
  return /£/.test(t) ? "GBP" : /€/.test(t) ? "EUR" : null;
}
const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:.]{2,}$/;
export function tierForTitle(title, tiers) {
  const t = norm(title); if (!t) return "";
  const exact = tiers.find((x) => norm(x.name) === t); if (exact) return exact.id;
  const inside = tiers.filter((x) => t.includes(norm(x.name))).sort((a, b) => norm(b.name).length - norm(a.name).length);
  return inside.length ? inside[0].id : "";
}
export function tierForAmount(amount, tiers) {
  if (!isFinite(amount)) return "";
  const same = tiers.find((x) => x.price === amount); if (same) return same.id;
  const fit = tiers.filter((x) => !/^early-/.test(x.id) && x.price <= amount).sort((a, b) => b.price - a.price);
  return fit.length ? fit[0].id : "";
}

/* The rows to import, from the parsed CSV, the column map, the tier chosen for each reward title ("" = skip) and the
   options. Returns { rows: [{ ref, tier, email, name, rescue, pledge, currency }], extra: { ref: { household, reward } },
   skipped: [{ line, ref, why }], warnings: [{ line, ref, why }] } (warnings are imported anyway).
   Household emails stay here (for the codes CSV): they are never sent to the database. */
export function importRows(csv, map, titleTiers, tiers, opts = {}) {
  const get = (r, k) => (map[k] >= 0 ? String(r[map[k]] == null ? "" : r[map[k]]).trim() : "");
  const rows = [], extra = {}, skipped = [], warnings = [], seen = new Set();
  csv.rows.forEach((r, i) => {
    const line = i + 2, ref = get(r, "ref").slice(0, 80);
    if (!ref) return skipped.push({ line, ref: "", why: "no backer number" });
    if (seen.has(ref)) return skipped.push({ line, ref, why: "the same backer twice" });
    const st = get(r, "status").toLowerCase();
    if (opts.collectedOnly && map.status >= 0 && st && st !== "collected") return skipped.push({ line, ref, why: "pledge " + st });
    const title = get(r, "reward");
    let tier = title && Object.prototype.hasOwnProperty.call(titleTiers, title) ? titleTiers[title] : "";
    if (!title || (!tier && !Object.prototype.hasOwnProperty.call(titleTiers, title))) tier = tierForAmount(pounds(get(r, "pledge")), tiers);
    if (!tier) return skipped.push({ line, ref, why: title ? "reward set to skip" : "no reward and no pledge amount" });
    const email = get(r, "email").toLowerCase();
    if (email && (email.length > 254 || !EMAIL_RE.test(email))) return skipped.push({ line, ref, why: "email not valid" });
    seen.add(ref);
    const ptext = get(r, "pledge"), amount = pounds(ptext), currency = currencyOf(ptext, get(r, "currency"));
    if (!email) warnings.push({ line, ref, why: "no email: their code can only go out by CSV or a Kickstarter message" });
    if (ptext && !isFinite(amount)) warnings.push({ line, ref, why: "pledge amount not understood" });
    if (currency && currency !== "GBP") warnings.push({ line, ref, why: "pledge in " + currency + " (not counted in the pounds total)" });
    rows.push({ ref, tier, email: email || null, name: get(r, "name").slice(0, 60) || null, rescue: get(r, "rescue").slice(0, 80) || null,
      pledge: isFinite(amount) && amount < 100000 ? amount.toFixed(2) : null, currency });
    const hh = get(r, "household").split(/[\s,;]+/).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)).slice(0, 3).join(" ");
    extra[ref] = { household: hh, reward: title };
  });
  return { rows, extra, skipped, warnings };
}

/* The codes CSV for the mailing. created: [{ ref, tier, email, code }] from admin_backers_import. */
export const CODE_COLUMNS = ["backer_number", "email", "tier", "reward", "code", "redeem_link", "household_emails", "early_access"];
export function codesCsv(created, extra, tiers, siteUrl) {
  const site = /^https:\/\/[^\s"<>]+$/.test(siteUrl || "") ? siteUrl.replace(/#.*$/, "") : "";
  const name = (id) => (tiers.find((x) => x.id === id) || {}).name || id;
  const rows = created.map((c) => {
    const x = extra[c.ref] || {};
    return [c.ref, c.email || "", c.tier, x.reward || name(c.tier), c.code, site ? site + "#redeem=" + c.code : "", x.household || "",
      ["founding-household", "founding-licence", "sponsor-rescue"].includes(c.tier) ? "yes" : "no"];
  });
  return { text: toCsv(CODE_COLUMNS, rows), rows: rows.length };
}

/* ---------- The tab ---------- */
export function createBackers({ api, render, flash, download, msg, ask }) {
  const BK = { tiers: [], data: null, search: "", credits: null, polls: null, csv: null, file: "", map: null, titles: {}, collectedOnly: true, mode: "codes", batch: "", plan: null, created: null, extra: {}, exported: false, busy: false };
  const on = !!(window.TR_CONFIG && TR_CONFIG.flags && TR_CONFIG.flags.backers === true);
  if (on) fetch("../data/backers.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((j) => { BK.tiers = ((j && j.items) || []).map((x) => ({ id: x.id, price: x.price, name: x.name })); }).catch(() => {});
  const tierName = (id) => (BK.tiers.find((x) => x.id === id) || {}).name || id;
  const tierOpts = (sel) => `<option value="">Skip (no code)</option>` + BK.tiers.map((x) => `<option value="${esc(x.id)}" ${x.id === sel ? "selected" : ""}>£${esc(x.price)} ${esc(x.name)}</option>`).join("");
  const fail = (r) => { flash(r.error.message, "bad"); return false; };

  function titlesFrom() {
    const out = {}, m = BK.map;
    if (!BK.csv || !m || m.reward < 0) return out;
    for (const r of BK.csv.rows) {
      const t = String(r[m.reward] || "").trim(); if (!t || t in out) continue;
      out[t] = BK.titles[t] !== undefined ? BK.titles[t] : tierForTitle(t, BK.tiers) || tierForAmount(pounds(m.pledge >= 0 ? r[m.pledge] : ""), BK.tiers);
    }
    return out;
  }
  function importHtml() {
    if (BK.created) {
      return `<section class="card" id="bk-created"><h3>Codes made: ${esc(BK.created.length)}</h3>
        <p><b>Download the codes now.</b> They are shown only this once: the database keeps a hash, not the code. If a file is lost, reissue codes one by one below.</p>
        <div class="acts"><button class="btn" data-act="bk-codes">Download codes CSV…</button><button class="btn ghost" data-act="bk-newimport" ${BK.exported ? "" : "disabled"}>Start another import</button></div>
        ${BK.exported ? `<p class="small">Downloaded. Send each backer their code from your mailing tool, then delete the file. When every code is sent, use "Delete all backer emails" below.</p>` : ""}</section>`;
    }
    const csv = BK.csv, m = BK.map;
    let body = `<p class="small">From Kickstarter: Backer report, "Export all" (CSV). Only the columns you map below are read; nothing else leaves this browser. The column names the console looks for are the ones Kickstarter's export is expected to use: check them against your file.</p>
      <div class="field"><label for="bk-file">Backer report CSV</label><input type="file" id="bk-file" accept=".csv,text/csv"></div>`;
    if (csv) {
      const sample = (i) => (i >= 0 ? csv.rows.slice(0, 3).map((r) => r[i] || "").filter(Boolean).slice(0, 2).join(", ") : "");
      body += `<p class="small" id="bk-file-info">${esc(BK.file)}: ${esc(csv.rows.length)} row(s), ${esc(csv.headers.length)} column(s).</p>
        <h4>1. Match the columns</h4><table class="atable" id="bk-map"><thead><tr><th scope="col">We need</th><th scope="col">Column in the file</th><th scope="col">Example</th></tr></thead><tbody>
        ${FIELDS.map(([id, label, req]) => `<tr><th scope="row"><label for="bk-col-${id}">${esc(label)}${req ? " (required)" : ""}</label></th>
          <td><select class="sel" id="bk-col-${id}" data-col="${id}"><option value="-1">Not in this file</option>${csv.headers.map((h, i) => `<option value="${i}" ${m[id] === i ? "selected" : ""}>${esc(h)}</option>`).join("")}</select></td>
          <td class="small">${esc(sample(m[id]))}</td></tr>`).join("")}</tbody></table>
        <label class="choice"><input type="checkbox" id="bk-collected" ${BK.collectedOnly ? "checked" : ""}> Only pledges with status "collected" (leave out dropped and errored pledges)</label>`;
      const titles = titlesFrom();
      if (m.reward >= 0) {
        body += `<h4>2. Match each reward to a tier</h4><table class="atable" id="bk-tiers"><thead><tr><th scope="col">Reward title in the file</th><th scope="col">Tier</th></tr></thead><tbody>
          ${Object.keys(titles).map((t, i) => `<tr><th scope="row"><label for="bk-title-${i}">${esc(t)}</label></th><td><select class="sel" id="bk-title-${i}" data-title="${esc(t)}">${tierOpts(titles[t])}</select></td></tr>`).join("") || `<tr><td colspan="2">No reward titles in that column</td></tr>`}</tbody></table>
          <p class="small">Rows with no reward title use the pledge amount.</p>`;
      } else body += `<p class="small">No reward title column: each row's tier comes from the pledge amount (an exact tier price, or the highest regular tier at or below it).</p>`;
      const plan = importRows(csv, m, titles, BK.tiers, { collectedOnly: BK.collectedOnly });
      BK.plan = plan;
      const by = {}; plan.rows.forEach((r) => { by[r.tier] = (by[r.tier] || 0) + 1; });
      const ready = m.ref >= 0 && m.email >= 0 && plan.rows.length > 0, codesNow = BK.mode === "codes";
      body += `<h4>3. Check and import</h4><div id="bk-preview"><p><b>${esc(plan.rows.length)}</b> backer(s) will ${codesNow ? "get a code" : "be imported"}${plan.skipped.length ? `, <b>${esc(plan.skipped.length)}</b> row(s) left out` : ""}.</p>
          <ul class="alist">${BK.tiers.filter((x) => by[x.id]).map((x) => `<li>${esc(x.name)}: ${esc(by[x.id])}</li>`).join("")}</ul>
          ${plan.skipped.length ? `<details id="bk-skipped" ${plan.skipped.length <= 20 ? "open" : ""}><summary>Rows left out</summary><ul class="alist small">${plan.skipped.slice(0, 200).map((s) => `<li>Line ${esc(s.line)} ${esc(s.ref)}: ${esc(s.why)}</li>`).join("")}</ul></details>` : ""}
          ${(plan.warnings || []).length ? `<details id="bk-warnings"><summary>Imported, but check (${esc(plan.warnings.length)})</summary><ul class="alist small">${plan.warnings.slice(0, 200).map((s) => `<li>Line ${esc(s.line)} ${esc(s.ref)}: ${esc(s.why)}</li>`).join("")}</ul></details>` : ""}</div>
        <fieldset class="field" id="bk-mode"><legend>Codes</legend>
          <label class="choice"><input type="radio" name="bk-mode" value="codes" ${codesNow ? "checked" : ""}> Make codes now and download them once, for a mail-merge from your own email tool</label>
          <label class="choice"><input type="radio" name="bk-mode" value="later" ${codesNow ? "" : "checked"}> Import only: download or email the codes later from the Campaign tab</label></fieldset>
        <div class="field"><label for="bk-batch">Batch label</label><input type="text" id="bk-batch" maxlength="60" value="${esc(BK.batch || "Kickstarter " + new Date().getFullYear())}"></div>
        ${m.ref < 0 || m.email < 0 ? `<p class="alert">Choose the backer number and email columns first.</p>` : ""}
        <button class="btn" data-act="bk-import" ${ready && !BK.busy ? "" : "disabled"}>${codesNow ? "Make codes…" : "Import…"}</button>`;
    }
    return `<section class="card" id="bk-import"><h3>Import backers</h3>${body}</section>`;
  }
  function listHtml() {
    const d = BK.data;
    if (!d) return `<p class="loading" role="status">Loading…</p>`;
    const b = d.backers || [];
    return `<section class="card" id="bk-summary"><h3>Tiers</h3><table class="atable"><thead><tr><th scope="col">Tier</th><th scope="col">Backers</th><th scope="col">Redeemed</th></tr></thead>
        <tbody>${(d.tiers || []).map((x) => `<tr><th scope="row">£${esc(x.pledge_gbp)} ${esc(tierName(x.tier))}</th><td class="num">${esc(x.backers)}</td><td class="num">${esc(x.redeemed)}</td></tr>`).join("")}</tbody></table>
        <p class="small" id="bk-emails">Email addresses held: <b>${esc(d.emails_held)}</b>. Each is deleted 30 days after its code is redeemed, or 18 months after import if never redeemed.</p>
        <button class="btn danger" data-act="bk-forget" ${d.emails_held ? "" : "disabled"}>Delete all backer emails…</button></section>
      <section class="card"><form class="row wrap" data-form="bk-search"><label for="bk-q">Find a backer (number, email or the last 4 of a code)</label><input type="search" id="bk-q" maxlength="120" value="${esc(BK.search)}"><button class="btn ghost" type="submit">Find</button></form>
        <table class="atable" id="bk-list"><thead><tr><th scope="col">Backer</th><th scope="col">Tier</th><th scope="col">Email</th><th scope="col">Code ends</th><th scope="col">Status</th><th scope="col"><span class="sr">Actions</span></th></tr></thead>
        <tbody>${b.map((x) => `<tr data-backer="${esc(x.id)}"><td>${esc(x.ref)}<br><span class="small">${esc(x.batch)}</span></td><td>${esc(tierName(x.tier))}${x.rescue_name ? `<br><span class="small">Rescue: ${esc(x.rescue_name)}</span>` : ""}</td><td>${esc(x.email || "deleted")}</td><td><code>${esc(x.code_hint)}</code>${x.reissues ? ` <span class="small">(reissued ${esc(x.reissues)})</span>` : ""}</td>
          <td>${x.revoked_at ? "Revoked " + esc(day(x.revoked_at)) : x.redeemed_at ? "Redeemed " + esc(day(x.redeemed_at)) : "Not redeemed"}${x.tier === "sponsor-rescue" ? `<br><span class="small">${x.licence_at ? "Licence given " + esc(day(x.licence_at)) : "Licence not given yet"}</span>` : ""}</td>
          <td>${x.revoked_at ? "" : `${x.redeemed_at ? "" : `<button class="linkbtn" data-act="bk-reissue" data-id="${esc(x.id)}">New code…</button>`}
            ${x.tier === "sponsor-rescue" && !x.licence_at ? `<button class="linkbtn" data-act="bk-licence" data-id="${esc(x.id)}">Give the licence…</button>` : ""}
            <button class="linkbtn" data-act="bk-revoke" data-id="${esc(x.id)}">Revoke…</button>`}</td></tr>`).join("") || `<tr><td colspan="6">No backers${BK.search ? " match" : " yet"}</td></tr>`}</tbody></table></section>`;
  }
  const hits = (f) => {
    const block = (f && f.block) || [], review = (f && f.review) || [];
    return block.length || review.length ? block.map((w) => `<span class="chip warn">${esc(w)}</span>`).concat(review.map((w) => `<span class="chip">${esc(w)}</span>`)).join(" ") : "None";
  };
  function creditsHtml() {
    const c = BK.credits;
    return `<section class="card" id="bk-credits"><h3>Names waiting for a decision</h3>
      <p class="small">Shown in the app's credits and on supporters.html only once approved. Read each one: the word filter's hits are a hint, not a decision. Reject anything abusive, rude, a real person's name used as a joke, or an advert.</p>
      ${c === null ? `<p class="loading" role="status">Loading…</p>` : c.length ? `<table class="atable" id="bk-credit-list"><thead><tr><th scope="col">Name</th><th scope="col">Backer</th><th scope="col">Filter</th><th scope="col"><span class="sr">Actions</span></th></tr></thead>
        <tbody>${c.map((x) => `<tr data-credit="${esc(x.id)}"><td><b>${esc(x.name)}</b>${x.rescue ? `<br><span class="small">Rescue: ${esc(x.rescue)}</span>` : ""}</td><td>${esc(x.ref)} · ${esc(tierName(x.tier))}</td>
          <td>${hits(x.filter)}</td>
          <td><button class="btn ghost" data-act="bk-approve" data-id="${esc(x.id)}">Approve…</button><button class="btn ghost" data-act="bk-edit" data-id="${esc(x.id)}">Edit and approve…</button><button class="btn ghost" data-act="bk-reject" data-id="${esc(x.id)}">Reject…</button></td></tr>`).join("")}</tbody></table>` : `<p id="bk-no-credits">Nothing waiting.</p>`}</section>`;
  }
  function pollsHtml() {
    const p = BK.polls;
    return `<section class="card" id="bk-polls"><h3>The founding backers' vote</h3>
      ${p === null ? `<p class="loading" role="status">Loading…</p>` : `<p class="small">Founding backers who redeemed a code: <b id="bk-voters">${esc(p.voters)}</b>. Each founding code has one vote per poll. Voters see percentages after voting; you see counts.</p>
      ${(p.polls || []).map((x) => `<article class="acard" data-poll="${esc(x.id)}"><header class="row wrap"><h4 class="grow">${esc(x.question)}</h4><span class="chip ${x.status === "open" ? "good" : ""}">${esc(x.status)}</span><span class="small">${esc(x.votes)} vote(s)</span></header>
        <table class="atable"><tbody>${(x.results || []).map((o) => `<tr><th scope="row">${esc(o.label)}</th><td class="num">${esc(o.votes)}</td><td class="num">${esc(o.pct)}%</td></tr>`).join("")}</tbody></table>
        <div class="acts">${x.status !== "open" && x.status !== "closed" ? `<button class="btn" data-act="bk-poll" data-id="${esc(x.id)}" data-status="open">Open the vote…</button>` : ""}${x.status === "open" ? `<button class="btn ghost" data-act="bk-poll" data-id="${esc(x.id)}" data-status="closed">Close the vote…</button>` : ""}</div></article>`).join("")}
      <form class="aform" data-form="bk-newpoll" novalidate><h4>New poll</h4><div class="field"><label for="bk-pq">Question</label><input type="text" id="bk-pq" maxlength="200" placeholder="What should we build next?"></div>
        <div class="field"><label for="bk-po">Options, one per line (2 to 10)</label><textarea id="bk-po" rows="5" maxlength="2000"></textarea></div><button class="btn ghost" type="submit">Create as a draft…</button></form>`}</section>`;
  }
  const view = () => `<h2>Kickstarter backers</h2><p class="small">Codes, names and the vote for Kickstarter rewards (docs/backers.md). Every action is recorded in the audit log with its reason.</p>${msg()}
    ${importHtml()}${listHtml()}<div class="agrid two">${creditsHtml()}${pollsHtml()}</div>`;

  async function load() {
    const [a, c, p] = await Promise.all([api.rpc("admin_backers", { p_search: BK.search || null, p_limit: 200 }), api.rpc("admin_backer_credits", { p_status: "pending" }), api.rpc("admin_backer_polls", {})]);
    BK.data = a.ok ? a.data : { tiers: [], emails_held: 0, backers: [] };
    BK.credits = c.ok ? c.data || [] : [];
    BK.polls = p.ok ? p.data || { voters: 0, polls: [] } : { voters: 0, polls: [] };
    const bad = [a, c, p].find((r) => !r.ok); if (bad) flash(bad.error.message, "bad");
    render();
  }
  const reset = () => { BK.data = null; BK.credits = null; BK.polls = null; };
  const backer = (id) => ((BK.data && BK.data.backers) || []).find((x) => x.id === id) || {};
  const credit = (id) => (BK.credits || []).find((x) => x.id === id) || {};

  async function readFile(input) {
    const f = input.files && input.files[0]; if (!f) return;
    if (f.size > 20e6) return flash("That file is over 20 MB. Export the backer report again, or split it.", "bad");
    const text = await f.text();
    const csv = parseCsv(text);
    if (!csv.headers.length || !csv.rows.length) return flash("That file has no rows. Choose the backer report CSV from Kickstarter.", "bad");
    Object.assign(BK, { csv, file: f.name, map: guessColumns(csv.headers), titles: {}, plan: null, created: null, exported: false });
    flash("");
    render();
  }
  function onChange(el) {
    if (el.id === "bk-file") { readFile(el); return true; }
    if (el.dataset && el.dataset.col && BK.map) { BK.map[el.dataset.col] = Number(el.value); render(); return true; }
    if (el.dataset && el.dataset.title !== undefined && el.id && el.id.startsWith("bk-title-")) { BK.titles[el.dataset.title] = el.value; render(); return true; }
    if (el.id === "bk-collected") { BK.collectedOnly = el.checked; render(); return true; }
    if (el.name === "bk-mode") { BK.mode = el.value === "later" ? "later" : "codes"; render(); return true; }
    if (el.id === "bk-batch") { BK.batch = el.value; return true; }
    return false;
  }

  const actions = {
    "bk-import": async () => {
      const plan = BK.plan; if (!plan || !plan.rows.length || BK.busy) return;
      const batch = ((document.getElementById("bk-batch") || {}).value || "").trim().slice(0, 60);
      if (!batch) return flash("Give the batch a label.", "bad");
      const codesNow = BK.mode === "codes";
      const a = await ask({ title: codesNow ? "Make backer codes" : "Import backers", okLabel: codesNow ? "Make codes" : "Import",
        intro: codesNow ? `This makes <b>${plan.rows.length}</b> single-use code(s) in batch <b>${esc(batch)}</b>. You can download them once, straight after.`
          : `This imports <b>${plan.rows.length}</b> backer(s) in batch <b>${esc(batch)}</b> with no codes yet. Download or email their codes from the Campaign tab.`,
        reasonHint: "Required, e.g. Kickstarter campaign ended, rewards sent." });
      if (!a) return;
      BK.busy = true; BK.batch = batch; render();
      const created = [], invalid = [], skipped = [], updated = [], conflicts = [];
      let legacy = false;
      try {
        for (let i = 0; i < plan.rows.length; i += 1000) {
          const chunk = plan.rows.slice(i, i + 1000);
          /* 0028's import (pledges, import only, re-imports fill in what is new); 0019's when 0028 is not run yet. */
          let r = legacy ? null : await api.rpc("admin_kickops_import", { p_batch: batch, p_rows: chunk, p_reason: a.reason, p_codes: codesNow });
          if (!legacy && !r.ok && r.error.code === "not_set_up" && codesNow) legacy = true;
          if (legacy) r = await api.rpc("admin_backers_import", { p_batch: batch, p_rows: chunk.map(({ ref, tier, email, name, rescue }) => ({ ref, tier, email, name, rescue })), p_reason: a.reason });
          if (!r.ok) { if (r.error.code === "not_set_up") flash("Import only needs supabase/migrations/0028_kickops.sql on the database. Run it, or choose Make codes now.", "bad"); else fail(r); break; }
          created.push(...(r.data.created || [])); invalid.push(...(r.data.invalid || [])); skipped.push(...(r.data.unchanged || r.data.skipped || []));
          updated.push(...(r.data.updated || [])); conflicts.push(...(r.data.conflicts || []));
        }
      } finally { BK.busy = false; }
      if (codesNow && created.length) { BK.created = created; BK.extra = plan.extra; BK.csv = null; BK.map = null; BK.plan = null; BK.exported = false; }
      else if (created.length || updated.length) { BK.csv = null; BK.map = null; BK.plan = null; }
      const done = codesNow ? `${created.length} code(s) made.` : `${created.length} backer(s) imported with no code yet: download or email their codes in the Campaign tab.`;
      flash(`${done}${skipped.length ? ` ${skipped.length} backer(s) were already imported${updated.length ? "" : " (use New code if they lost theirs)"}.` : ""}${updated.length ? ` ${updated.length} already imported were updated (${[...new Set(updated.flatMap((x) => x.fields || []))].join(", ")}).` : ""}${conflicts.length ? ` ${conflicts.length} already imported with another tier, not changed: ${conflicts.slice(0, 5).map((x) => x.ref).join(", ")}.` : ""}${invalid.length ? ` ${invalid.length} row(s) not imported: ${invalid.slice(0, 5).map((x) => (x.ref || "line " + x.row) + " " + x.problem).join("; ")}.` : ""}`, created.length || updated.length ? "good" : "bad");
      reset(); load();
    },
    "bk-codes": async () => {
      if (!BK.created) return;
      const out = codesCsv(BK.created, BK.extra, BK.tiers, (window.TR_CONFIG || {}).siteUrl);
      const a = await ask({ title: "Download backer codes", okLabel: "Download", intro: `${out.rows} row(s): backer number, email, tier, code and redeem link, and household emails from the survey. Keep the file safe and delete it once the codes are sent.`, reasonHint: "Required, e.g. Mailing the codes to backers." });
      if (!a) return;
      const r = await api.rpc("admin_backers_exported", { p_rows: out.rows, p_reason: a.reason });
      if (!r.ok) return fail(r);
      download(`trial-run-backer-codes-${new Date().toISOString().slice(0, 10)}.csv`, out.text, "text/csv;charset=utf-8");
      BK.exported = true; flash(`Downloaded ${out.rows} code(s). The download is recorded in the audit log.`, "good"); render();
    },
    "bk-newimport": () => { BK.created = null; BK.extra = {}; BK.exported = false; render(); },
    "bk-reissue": async (b) => {
      const x = backer(b.dataset.id);
      const a = await ask({ title: "New code for " + (x.ref || "this backer"), okLabel: "Make a new code", intro: "The old code stops working. The new code is shown once, here: send it to the backer yourself." });
      if (!a) return;
      const r = await api.rpc("admin_backer_reissue", { p_backer: b.dataset.id, p_reason: a.reason });
      if (!r.ok) return fail(r);
      const site = (window.TR_CONFIG || {}).siteUrl || "";
      flash(`New code for ${x.ref}: ${r.data}${/^https:/.test(site) ? "  Link: " + site.replace(/#.*$/, "") + "#redeem=" + r.data : ""}`, "good");
      reset(); load();
    },
    "bk-revoke": async (b) => {
      const x = backer(b.dataset.id);
      const a = await ask({ title: "Revoke " + (x.ref || "this code"), okLabel: "Revoke", danger: true, confirmWord: "REVOKE", intro: "For a refunded or cancelled pledge. The code stops working and any pass it gave is revoked. A partner licence it gave stays: change the plan in Partners if needed." });
      if (!a) return;
      const r = await api.rpc("admin_backer_revoke", { p_backer: b.dataset.id, p_reason: a.reason, p_confirm: a.confirm });
      if (!r.ok) return fail(r);
      flash("Revoked.", "good"); reset(); load();
    },
    "bk-licence": async (b) => {
      const x = backer(b.dataset.id);
      const o = await api.partnerOrgs("all");
      if (!o.ok) return fail(o);
      const rescues = (o.orgs || []).filter((g) => g.type === "rescue");
      if (!rescues.length) return flash("No rescue has a partner account yet. Ask the rescue to sign up in the partner portal, verify it in Partners, then come back.", "bad");
      const a = await ask({ title: "Give the sponsored licence", okLabel: "Give the licence", intro: `Backer ${esc(x.ref)} chose: <b>${esc(x.rescue_name || "no rescue named")}</b>. A year of the rescue plan, added after any plan the rescue already has.`,
        fields: [{ id: "org", label: "Rescue", type: "select", options: rescues.map((g) => [g.id, g.name + (g.area ? ", " + g.area : "") + " (" + g.verification + ")"]) }] });
      if (!a) return;
      const r = await api.rpc("admin_backer_sponsor_licence", { p_backer: b.dataset.id, p_org: a.values.org, p_reason: a.reason });
      if (!r.ok) return fail(r);
      flash(`Licence given: rescue plan until ${day(r.data)}.`, "good"); reset(); load();
    },
    "bk-approve": async (b) => decide(b.dataset.id, "approve", false),
    "bk-edit": async (b) => decide(b.dataset.id, "approve", true),
    "bk-reject": async (b) => decide(b.dataset.id, "reject", false),
    "bk-poll": async (b) => {
      const open = b.dataset.status === "open";
      const a = await ask({ title: open ? "Open the vote" : "Close the vote", okLabel: open ? "Open" : "Close", intro: open ? "Founding backers can vote straight away. The options cannot be changed once open." : "No more votes. Voters keep seeing the results." });
      if (!a) return;
      const r = await api.rpc("admin_backer_poll_status", { p_poll: b.dataset.id, p_status: b.dataset.status, p_reason: a.reason });
      if (!r.ok) return fail(r);
      flash(open ? "The vote is open." : "The vote is closed.", "good"); reset(); load();
    },
    "bk-forget": async () => {
      const a = await ask({ title: "Delete all backer emails", okLabel: "Delete", danger: true, confirmWord: "DELETE", intro: "Once every code is mailed. Codes keep working; you just cannot look a backer up by email or resend to them any more." });
      if (!a) return;
      const r = await api.rpc("admin_backers_forget_emails", { p_reason: a.reason, p_confirm: a.confirm });
      if (!r.ok) return fail(r);
      flash(`Deleted ${r.data} email address(es).`, "good"); reset(); load();
    }
  };
  async function decide(id, decision, edit) {
    const x = credit(id);
    const a = await ask({ title: (decision === "approve" ? "Approve " : "Reject ") + JSON.stringify(x.name || ""), okLabel: decision === "approve" ? "Approve" : "Reject",
      intro: decision === "approve" ? "The name appears in the app's credits and on supporters.html." : "The backer sees that the name was not shown, and can choose another.",
      fields: edit ? [{ id: "name", label: "Name to show", value: x.name || "" }].concat(x.rescue != null ? [{ id: "rescue", label: "Rescue", value: x.rescue || "" }] : []) : [] });
    if (!a) return;
    const r = await api.rpc("admin_backer_credit", { p_backer: id, p_decision: decision, p_reason: a.reason, p_name: edit ? a.values.name || null : null, p_rescue: edit ? a.values.rescue || null : null });
    if (!r.ok) return fail(r);
    flash(decision === "approve" ? "Approved." : "Rejected.", "good"); BK.credits = null; load();
  }
  const forms = {
    "bk-search": async (f) => { BK.search = ((f.querySelector("#bk-q") || {}).value || "").trim(); BK.data = null; render(); await load(); },
    "bk-newpoll": async (f) => {
      const q = ((f.querySelector("#bk-pq") || {}).value || "").trim(), opts = ((f.querySelector("#bk-po") || {}).value || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      if (q.length < 3 || opts.length < 2 || opts.length > 10) return flash("Give a question and 2 to 10 options, one per line.", "bad");
      const a = await ask({ title: "Create a poll", okLabel: "Create", intro: `${esc(q)}: ${opts.map(esc).join(", ")}. It starts as a draft; open it when you are ready.` });
      if (!a) return;
      const r = await api.rpc("admin_backer_poll_create", { p_question: q, p_options: opts, p_reason: a.reason });
      if (!r.ok) return fail(r);
      flash("Poll created as a draft.", "good"); BK.polls = null; load();
    }
  };
  return { BK, view, load, actions, forms, reset, onChange };
}
