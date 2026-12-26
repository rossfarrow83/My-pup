/* Privacy (docs/security-review.md, "Privacy hardening"; supabase/README.md section 15).

   - Download my data: in the account card when signed in. One JSON file with everything the database holds about the
     person (export_my_data, supabase/migrations/0021_privacy.sql) and what this device keeps (the trialrun.* keys,
     except the sign-in session). Made on the device; nothing is uploaded.
   - Error reports (www/js/telemetry.js) are rebuilt from an allow-list before they are sent. This adds the names and
     other words people type that the app keeps (their name, household, puppy, area, account email and household
     member names), so they are blanked wherever they turn up in an error message, even outside a form field. */
import { addStrings } from "../core/content.js";
import { plainJson, t } from "../core/i18n.js";
import { registerAction } from "../core/registry.js";
import { render } from "../core/router.js";
import { S } from "../core/state.js";
import { $ } from "../core/ui.js";
import { acct, cloudOn } from "./account.js";

addStrings("privacy");

/* ---------- Error reports: the words to keep out ---------- */
export function sensitiveValues() {
  const out = [];
  const add = (v) => { if (typeof v === "string" && v.trim()) out.push(v.trim()); };
  try {
    add(S.name); (S.house && S.house.people || []).forEach(add); add(S.pup && S.pup.name);
    add(S.local && S.local.area); add(S.local && S.local.conduct); add(S.share && S.share.me);
    add(acct.email);
    const h = acct.house; if (h) { add(h.name); (h.members || []).forEach((m) => add(m && m.display_name)); }
  } catch (e) { /* state not ready: the scrubber still drops typed text and patterns */ }
  return out;
}
if (window.TRTelemetry && TRTelemetry.configure) TRTelemetry.configure({ sensitive: sensitiveValues });

/* ---------- Download my data ---------- */
const SKIP = /^trialrun\.auth/;   // the sign-in session: a key to the account, not data about the person
export function deviceData() {
  const out = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !/^trialrun[.-]/.test(k) || SKIP.test(k)) continue;
      const v = localStorage.getItem(k);
      try { out[k] = JSON.parse(v); } catch (e) { out[k] = v; }
    }
  } catch (e) { /* storage blocked */ }
  return out;
}
/* The button is in the account card (account.js, data-act="aexport"). */
let busy = false;
async function download() {
  if (busy || !cloudOn() || !TRCloud.user()) return;
  busy = true;
  const say = (m) => { acct.msg = m; const el = $("#acct-msg"); if (el) el.textContent = m; };
  say(t("privacy.getting_your_data"));
  try {
    const r = await TRCloud.exportMyData();
    if (!r.ok) { say(r.error.message); return; }
    const file = { online: r.data, on_this_device: deviceData() };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([plainJson(file, 2)], { type: "application/json" }));
    a.download = "pawprentice-my-data.json"; a.hidden = true;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    acct.msg = t("privacy.downloaded");
  } finally { busy = false; }
  render();
}
registerAction(["aexport"], () => download());
