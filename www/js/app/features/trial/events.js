/* Decisions that come up during a trial: insurance, chocolate, the vet... */
import { onContent } from "../../core/content.js";
import { money } from "../../core/format.js";
import { fill, t } from "../../core/i18n.js";
import { RENDER, registerAction, registerClick } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { fx } from "../../core/ui.js";
import { breed } from "../match.js";
import { livePop } from "./live.js";
import { accident, chew, cost, credit } from "./quick.js";

/* When each decision comes up and what each option does. The wording (title, text, option labels and results)
   is in content/en/trial-events.json, matched by id; text can use {cost} and {hours}. */
const RULES = [
  { id: "insure", day: 1, hour: 9, vars: () => ({ cost: money(20 + breed().health * 8) }), opts: [
    { good: true, run: (tt) => { tt.insured = true; cost(t("trial.events.insurance_first_month"), 20 + breed().health * 8); } },
    { good: null, run: (t) => { t.insured = false; } }] },
  { id: "alone", day: 1, hour: 12, cond: () => (S.match.a.alone || 0) >= 2, vars: (x) => ({ hours: x.hours[S.match.a.alone] }), opts: [
    { good: true, run: () => { cost(t("trial.events.dog_walker"), 15); S.trial.m.toilet = 90; S.trial.m.company = 70; } },
    { good: false, run: (tt) => { tt.m.company = 5; accident(t("trial.events.while_you_were_out")); chew(); } }] },
  { id: "choc", day: 1, hour: 15, opts: [
    { good: true, run: () => {} },
    { good: false, run: (tt) => { cost(t("trial.events.emergency_vet_call_after_eating"), tt.insured ? 90 : 280); } }] },
  { id: "night1", day: 2, hour: 3, opts: "night" },
  { id: "vet", day: 2, hour: 11, opts: [
    { good: true, run: () => { cost(t("trial.events.vet_check_and_vaccination"), 75); } }] },
  { id: "child", day: 2, hour: 17, opts: [
    { good: true, run: () => {} },
    { good: false, run: () => {} }] },
  { id: "night2", day: 3, hour: 3, opts: "night" },
  { id: "groom", day: 3, hour: 10, cond: () => breed().groom >= 4, opts: [
    { good: true, run: () => { cost(t("trial.events.groomer"), 45); } },
    { good: false, run: () => {} }] },
  { id: "cable", day: 3, hour: 10, cond: () => breed().groom < 4, opts: [
    { good: true, run: () => {} },
    { good: false, run: () => {} }] },
  { id: "stomach", day: 3, hour: 16, opts: [
    { good: true, run: (tt) => { cost(t("trial.events.vet_visit_for_upset_stomach"), tt.insured ? 90 : 220); } }] }
];
const NIGHT = [
  { good: true, run: (t) => { t.m.toilet = 100; t.st.nightOk++; } },
  { good: false, run: (tt) => { tt.st.nightBad++; accident(t("trial.events.in_the_crate_overnight")); } },
  { good: false, run: (t) => { t.st.nightBad++; t.m.rest = Math.max(0, t.m.rest - 20); t.m.toilet = Math.max(5, t.m.toilet - 10); } }
];
let WORDS = { night: [], items: [] };
const withWords = (rules, words) => rules.map((r, i) => ({ label: words[i].label, good: r.good, run: r.run, res: words[i].result }));
export const EVENTS = [];
onContent("trial-events", (c) => {
  WORDS = c;
  for (const r of RULES) {
    const x = c.items.find((w) => w.id === r.id), ev = { id: r.id, day: r.day, hour: r.hour };
    if (r.cond) ev.cond = r.cond;
    ev.title = x.title; ev.text = () => fill(x.text, r.vars ? r.vars(x) : {});
    ev.opts = r.opts === "night" ? nightOpts() : withWords(r.opts, x.options);
    EVENTS.push(ev);
  }
});
export function nightOpts() { return withWords(NIGHT, WORDS.night); }
export function chooseEvent(i) {
  const t = S.trial, ev = EVENTS.find((e) => e.id === t.pending), o = ev.opts[i];
  o.run(t); credit(ev.id.startsWith("night") ? "nights" : "calls");
  if (o.good === true) { addXp(15); if (["choc", "child", "cable"].includes(ev.id)) t.st.hazOk++; }
  if (o.good === false && ["choc", "child", "cable"].includes(ev.id)) t.st.hazBad++;
  let res = o.res;
  if (ev.id === "stomach") { const w = WORDS.items.find((x) => x.id === "stomach"); res = t.insured ? w.resultInsured : w.resultUninsured; }
  t.result = { good: o.good, text: res };
  if (o.good != null) fx(o.good ? "good" : "bad");
  save(); render();
}
registerClick((d) => d.ev != null, (d, b, e) => {
  return chooseEvent(+d.ev);
}, 200);
registerAction("evdone", (d, b, e) => {
  const t = S.trial;
  t.pending = null; t.result = null; livePop(); return RENDER;
});
