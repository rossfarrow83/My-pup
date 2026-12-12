/* "Puppy's here" companion (companion flag, off by default; docs/companion.md): the entry points and the main screens.

   - Me, and the certificate once it is earned: "Has your puppy arrived?" (or the record's card once there is one).
   - companion-setup: name, species (puppy or kitten), date of birth or estimated age, arrival date.
   - companion: today: quick logging, this week of the plan, dates coming up, recent entries, the record's settings
     (sharing with the household when accounts are on, change details, delete).
   - companion-plan: the week-by-week plan to 16 weeks old; companion-social: the socialisation checklist, ticked
     with an optional note. Both are draft content for vet and behaviourist review (content/en/companion.json).
   The logs, dates and vet summary screens are logs.js, dates.js and summary.js. Records only: never advice. */
import { t } from "../../core/i18n.js";
import { onAfterRender, registerAction, registerMeCard, registerView, showMeCard } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { $, esc, toast } from "../../core/ui.js";
import { ymd } from "../../core/util.js";
import { acct, cloudOn } from "../account.js";
import { certReady } from "../certificate.js";
import { upcomingHtml } from "./dates.js";
import { LOGUI, quickHtml, recentHtml, worryHtml } from "./logs.js";
import { D, addEntry, petWeeks, daysHome, entries, msOf, removeEntry, savePet, updateEntry } from "./store.js";
import { SYNC, canSync, deleteRecord, keepAsMine, setShared } from "./sync.js";
import { PLAN, draftHtml, fmtDate, navHtml, nm, petName, sp, ts, vetNoteHtml } from "./words.js";
registerMeCard("cmp-me", "progress");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

const SET = { species: null, unknownBorn: null, msg: "" };

/* ---------- Set-up ---------- */
function vSetup() {
  const p = D.pet || {}, species = SET.species || p.species || sp(), unknown = SET.unknownBorn != null ? SET.unknownBorn : (!!D.pet && !p.born && p.ageWeeks != null);
  const today = ymd(new Date());
  return `${D.pet ? navHtml() : ""}<h1 class="h2">${D.pet ? t("companion.setup.title_edit", { name: nm() }) : ts("setup_title")}</h1>
    ${D.pet ? "" : `<p>${ts("setup_intro")}</p><p class="note">${t("companion.setup.records_only")}</p>`}
    <div class="card" id="cmp-setup">
      <fieldset class="cmp-fieldset"><legend>${t("companion.setup.species")}</legend><div class="seg">
        ${["dog", "cat"].map((s) => `<button class="btn ghost" data-act="cmpspecies" data-sp="${s}" aria-pressed="${species === s}">${t("companion.setup.species." + s)}</button>`).join("")}</div></fieldset>
      <label for="cmp-name">${t("companion.setup.name")}</label><input type="text" id="cmp-name" maxlength="40" value="${esc(p.name || (D.pet ? "" : S.pup.name || ""))}" autocomplete="off" required>
      <label for="cmp-arrived">${t("companion.setup.arrived")}</label><input type="date" id="cmp-arrived" class="cmp-input" value="${esc(p.arrived || today)}" required>
      ${unknown ? `<label for="cmp-age">${t("companion.setup.age_weeks")}</label><input type="number" id="cmp-age" class="cmp-input" min="0" max="520" step="1" inputmode="numeric" value="${p.ageWeeks != null ? p.ageWeeks : ""}">
          <button class="btn ghost" data-act="cmpborn" data-known="1">${t("companion.setup.know_born")}</button>`
        : `<label for="cmp-born">${t("companion.setup.born")}</label><input type="date" id="cmp-born" class="cmp-input" value="${esc(p.born || "")}" max="${today}">
          <button class="btn ghost" data-act="cmpborn" data-known="0">${t("companion.setup.dont_know_born")}</button>`}
      <button class="btn" data-act="cmpsetup">${D.pet ? t("companion.setup.save_changes") : t("companion.setup.start")}</button>
      ${D.pet ? `<button class="btn ghost" data-go="companion">${t("companion.setup.cancel")}</button>` : ""}
      <p class="small" id="cmp-setup-msg" role="status">${esc(SET.msg)}</p></div>`;
}
registerAction("cmpspecies", (d) => { keep(); SET.species = d.sp === "cat" ? "cat" : "dog"; render(); });
registerAction("cmpborn", (d) => { keep(); SET.unknownBorn = d.known === "0"; render(); });
/* Keep what was typed across a re-render of the set-up form. */
const typed = {};
function keep() { for (const id of ["cmp-name", "cmp-arrived", "cmp-born", "cmp-age"]) { const el = $("#" + id); if (el) typed[id] = el.value; } }
onAfterRender(() => { if (!$("#cmp-setup")) return; for (const [id, v] of Object.entries(typed)) { const el = $("#" + id); if (el && v != null) el.value = v; } });
registerAction("cmpsetup", () => {
  const v = (id) => (($("#" + id) || {}).value || "").trim(), say = (m, id) => { SET.msg = m; const el = $("#cmp-setup-msg"); if (el) el.textContent = m; const f = id && $("#" + id); if (f) f.focus(); };
  const name = v("cmp-name"), arrived = v("cmp-arrived"), born = v("cmp-born"), ageRaw = v("cmp-age");
  const species = SET.species || (D.pet ? D.pet.species : sp());
  if (!name) return say(t("companion.setup.need_name"), "cmp-name");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(arrived)) return say(t("companion.setup.need_arrived"), "cmp-arrived");
  if (msOf(arrived) > Date.now() + 60 * 864e5) return say(t("companion.setup.arrived_far"), "cmp-arrived");
  const unknown = !!$("#cmp-age");
  if (!unknown && born && born > arrived) return say(t("companion.setup.born_after"), "cmp-born");
  const age = unknown && ageRaw !== "" ? Math.round(Number(ageRaw)) : null;
  if (unknown && ageRaw !== "" && !(Number.isFinite(age) && age >= 0 && age <= 520)) return say(t("companion.setup.age_wrong"), "cmp-age");
  const first = !D.pet;
  const p = savePet({ name, species, arrived, born: unknown ? "" : born, ageWeeks: unknown ? age : null });
  if (!p) return say(t("companion.setup.not_saved"));
  SET.species = null; SET.unknownBorn = null; SET.msg = ""; for (const k of Object.keys(typed)) delete typed[k];
  toast(first ? t("companion.setup.started", { name: petName() }) : t("companion.setup.saved"));
  go("companion");
});
registerView("companion-setup", vSetup, { tab: "me" });

/* ---------- Today ---------- */
const weekOf = (sp_, w) => { const L = PLAN[sp_].weeks; if (!L.length) return null; return L.find((x) => x.week === w) || (w < L[0].week ? L[0] : null); };
function ageLine() {
  const now = Date.now(), home = daysHome(now), age = petWeeks(now);
  if (home < 0) return t("companion.today.coming", { date: fmtDate(msOf(D.pet.arrived)) });
  return [age != null ? t("companion.age_weeks", { count: age }) : "", t("companion.today.home_days", { count: home })].filter(Boolean).join(" · ");
}
function weekCardHtml() {
  const age = petWeeks(), w = age == null ? null : weekOf(sp(), age);
  if (age == null) return `<div class="card"><h2 class="h3">${t("companion.plan.this_week")}</h2><p class="small">${t("companion.plan.no_age")}</p><button class="btn ghost" data-go="companion-plan">${t("companion.plan.open")}</button></div>`;
  if (!w) return `<div class="card"><h2 class="h3">${t("companion.plan.this_week")}</h2><p>${t("companion.plan.after_16", { name: nm() })}</p><button class="btn ghost" data-go="companion-plan">${t("companion.plan.open")}</button></div>`;
  return `<div class="card"><h2 class="h3">${t("companion.plan.this_week")}: ${esc(w.title)}</h2>${draftHtml()}<p>${esc(w.focus)}</p><ul>${w.tries.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
    <button class="btn ghost" data-go="companion-plan">${t("companion.plan.open")}</button><button class="btn ghost" data-go="companion-social">${t("companion.social.open")}</button></div>`;
}
function recordCardHtml() {
  const h = acct.house, signed = canSync(), mine = D.sync.mine !== false;
  let sync = "";
  if (D.sync.gone) sync = `<p class="small">${t("companion.sync.gone")}</p><button class="btn ghost" data-act="cmpkeep">${t("companion.sync.keep")}</button>`;
  else if (!cloudOn()) sync = `<p class="small">${t("companion.sync.device_only")}</p>`;
  else if (!signed) sync = `<p class="small">${t("companion.sync.sign_in")}</p>`;
  else {
    sync = `<p class="small">${SYNC.busy ? t("companion.sync.saving") : SYNC.msg ? esc(SYNC.msg) : t("companion.sync.saved")}</p>`;
    if (!mine) sync += `<p class="small">${t("companion.sync.shared_with_you")}</p>`;
    else if (h && h.id) sync += D.pet.household ? `<p class="small">${t("companion.sync.shared", { house: esc(h.name || t("account.your_household")) })}</p><button class="btn ghost" data-act="cmpshare-off">${t("companion.sync.stop_sharing")}</button>`
      : `<p class="small">${t("companion.sync.share_how")}</p><button class="btn ghost" data-act="cmpshare-on">${t("companion.sync.share", { house: esc(h.name || t("account.your_household")) })}</button>`;
  }
  return `<div class="card" id="cmp-record"><h2 class="h3">${t("companion.record.title")}</h2>${sync}
    <button class="btn ghost" data-go="companion-setup">${t("companion.record.change")}</button>
    <button class="btn ghost" data-act="cmpforget">${mine || !D.sync.onServer ? t("companion.record.delete") : t("companion.record.remove_here")}</button>
    <p class="small" id="cmp-record-msg" role="status"></p></div>`;
}
function vToday() {
  if (!D.pet) return vSetup();
  return `${navHtml()}<h1 class="h2">${t("companion.today.title", { name: nm() })}</h1><p class="small" id="cmp-ageline">${esc(ageLine())}</p>
    ${quickHtml()}
    <div class="card"><h2 class="h3">${t("companion.today.recent")}</h2>${recentHtml(6)}<button class="btn ghost" data-go="companion-logs">${t("companion.today.all_logs")}</button></div>
    ${weekCardHtml()}
    <div class="card"><h2 class="h3">${t("companion.today.coming_up")}</h2>${upcomingHtml(3)}<button class="btn ghost" data-go="companion-dates">${t("companion.today.add_date")}</button></div>
    <div class="card"><h2 class="h3">${t("companion.worry.card_title", { name: nm() })}</h2>${vetNoteHtml()}<button class="btn ghost" data-act="cmpworry">${t("companion.worry.button", { name: nm() })}</button>${LOGUI.worry ? worryHtml() : ""}</div>
    ${recordCardHtml()}`;
}
registerView("companion", vToday, { tab: "me" });
registerAction("cmpshare-on", async () => { await setShared(true); render(); });
registerAction("cmpshare-off", async () => { await setShared(false); render(); });
registerAction("cmpkeep", () => { keepAsMine(); toast(t("companion.sync.kept")); render(); });
registerAction("cmpforget", async () => {
  const sure = typeof window.confirm !== "function" || window.confirm(D.sync.mine !== false || !D.sync.onServer ? t("companion.record.delete_confirm", { name: petName() }) : t("companion.record.remove_confirm", { name: petName() }));
  if (!sure) return;
  const r = await deleteRecord();
  if (!r.ok) { const el = $("#cmp-record-msg"); if (el) el.textContent = r.error.message; return; }
  toast(t("companion.record.deleted")); go("me"); showMeCard("cmp-me");
});

/* ---------- Plan ---------- */
function vPlan() {
  if (!D.pet) return vSetup();
  const age = petWeeks(), L = PLAN[sp()].weeks, cur = age == null ? null : weekOf(sp(), age);
  return `${navHtml()}<h1 class="h2">${t("companion.plan.title", { name: nm() })}</h1>${draftHtml()}
    <p>${ts("plan_intro")}</p>
    ${age == null ? `<p class="note">${t("companion.plan.no_age")}</p>` : age > 16 ? `<p class="note">${t("companion.plan.after_16", { name: nm() })}</p>` : ""}
    <ol class="cmp-weeks">${L.map((w) => `<li class="card${cur && cur.id === w.id ? " cmp-now" : ""}"${cur && cur.id === w.id ? ' aria-current="true"' : ""}><h2 class="h3">${t("companion.plan.week", { week: w.week })}: ${esc(w.title)}${cur && cur.id === w.id ? ` <span class="chip good">${t("companion.plan.now")}</span>` : ""}</h2>
      <p>${esc(w.focus)}</p><ul>${w.tries.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></li>`).join("")}</ol>
    <button class="btn" data-go="companion-social">${t("companion.social.open")}</button>`;
}
registerView("companion-plan", vPlan, { tab: "me" });

/* ---------- Socialisation checklist ---------- */
const tickOf = (id) => entries("social").find((e) => e.data.item === id);
function vSocial() {
  if (!D.pet) return vSetup();
  const G = PLAN[sp()].groups, total = G.reduce((s, g) => s + g.items.length, 0), done = G.reduce((s, g) => s + g.items.filter((i) => tickOf(i.id)).length, 0);
  return `${navHtml()}<h1 class="h2">${t("companion.social.title", { name: nm() })}</h1>${draftHtml()}
    <p>${ts("social_intro")}</p><p class="small">${t("companion.social.how")}</p>
    <p><b id="cmp-social-count">${t("companion.social.count", { n: done, total })}</b></p>
    ${G.map((g) => `<div class="card"><h2 class="h3">${t("companion.group." + g.group)}</h2><ul class="cmp-checks">${g.items.map((it) => {
      const e = tickOf(it.id);
      return `<li><button class="btn opt${e ? " sel" : ""}" role="checkbox" aria-checked="${!!e}" data-act="cmptick" data-item="${it.id}">${e ? "✓ " : ""}${esc(it.text)}</button>
        ${e ? `<div class="cmp-tick"><span class="small">${t("companion.social.ticked_on", { date: esc(fmtDate(e.at)) })}${e.mine === false ? " · " + t("companion.by_household") : ""}</span>
          <label for="cmp-tn-${it.id}" class="sr-only">${t("companion.social.note_for", { item: esc(it.text) })}</label>
          <div class="row"><input type="text" id="cmp-tn-${it.id}" class="grow" maxlength="300" value="${esc(e.data.note || "")}" placeholder="${t("companion.social.note_placeholder")}" autocomplete="off">
          <button class="btn ghost cmp-small" data-act="cmptnote" data-id="${e.id}" data-item="${it.id}" aria-label="${esc(t("companion.social.save_note_for", { item: it.text }))}">${t("companion.social.save_note")}</button></div></div>` : ""}</li>`;
    }).join("")}</ul></div>`).join("")}
    ${vetNoteHtml()}`;
}
registerView("companion-social", vSocial, { tab: "me" });
registerAction("cmptick", (d) => {
  const e = tickOf(d.item);
  if (e) removeEntry(e.id); else addEntry("social", { item: d.item });
  render();
  const c = $("#cmp-social-count"); if (c) toast(c.textContent);
});
registerAction("cmptnote", (d) => {
  const el = $("#cmp-tn-" + d.item); if (!el) return;
  if (updateEntry(d.id, { note: el.value.trim().slice(0, 300) })) toast(t("companion.social.note_saved"));
});

/* ---------- Me, and the certificate ---------- */
function meCardHtml() {
  if (!D.pet) return `<div class="card" id="cmp-me"><h2 class="h3">${ts("me_title")}</h2><p class="small">${ts("me_text")}</p><button class="btn" data-go="companion-setup">${t("companion.me.start")}</button></div>`;
  return `<div class="card" id="cmp-me"><h2 class="h3">${t("companion.me.title_pet", { name: nm() })}</h2><p class="small">${esc(ageLine())}</p><button class="btn" data-go="companion">${t("companion.open")}</button></div>`;
}
onAfterRender(() => {
  const view = $("#view"); if (!view) return;
  if (S.view === "me" && !$("#cmp-me")) { const first = view.querySelector(":scope > .card"); if (first) first.insertAdjacentHTML("afterend", meCardHtml()); else view.insertAdjacentHTML("beforeend", meCardHtml()); }
  if (S.view === "pass" && certReady() && !D.pet && !$("#cmp-pass")) view.insertAdjacentHTML("beforeend", `<div class="card" id="cmp-pass"><h2 class="h3">${ts("pass_title")}</h2><p class="small">${ts("pass_text")}</p><button class="btn ghost" data-go="companion-setup">${t("companion.me.start")}</button></div>`);
});

/* Names and notes typed here stay out of error reports (features/privacy.js, js/telemetry.js). */
if (window.TRTelemetry && TRTelemetry.configure) TRTelemetry.configure({ sensitive: () => [D.pet && D.pet.name].concat(D.entries.map((e) => e.data && (e.data.note || e.data.label))).filter((x) => typeof x === "string" && x.trim()) });
