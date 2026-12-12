/* Kitten games and the "Which cat suits you?" questions, with their road items, skill evidence and badges.
   Games (content/en/cat-games.json): the litter tray game, Scratch here not there, the wand toy game (hunt, catch,
   eat, groom, sleep) and Reading your cat. "Is it safe?" and the dodgy advert reuse the puppy games with kitten
   content. Only with the cats flag and a kitten. */
import { onContent, plain } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { RENDER, noteLearning, registerAction, registerBadge, registerClick, registerRoadItem, registerSkillSource, registerView, whyLink } from "../../core/registry.js";
import { render, setHash } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { $, esc, focusView, fx } from "../../core/ui.js";
import { shuffle, track } from "../../core/util.js";
import { pupDog } from "../puppy/growth.js";
import { kittenBody, kittenFace } from "./drawing.js";
import { catMode } from "./species.js";

export const CAT_GAMES = {};
export const CAT_TYPES = [];
if (catMode) {
  onContent("cat-games", (c) => { for (const g of c.items) CAT_GAMES[g.id] = plain(g); });
  onContent("cat-types", (c) => { CAT_TYPES.push(...c.items.map(plain)); });
}
const STAGES = ["hunt", "catch", "eat", "groom", "sleep"];

/* ---------- One game run, kept in S.cat.g ---------- */
export function catGameStart(id) {
  const G = CAT_GAMES[id]; if (!G) return;
  S.cat.g = { id, i: 0, pick: null, sel: [], checked: false, right: 0, o: null };
  S.view = "cgame"; save(); render(); $("#view").scrollTop = 0; setHash("cgame"); focusView();
}
const order = (g, step) => { if (!g.o || g.o.length !== step.opts.length) g.o = shuffle(step.opts.map((x, i) => i)); return g.o; };
export function vCatGame() {
  const g = S.cat.g, G = g && CAT_GAMES[g.id];
  if (!G) return `<p>${t("cats.games.none")}</p><button class="btn" data-go="trial">${t("cats.games.back")}</button>`;
  const total = G.steps.length, pd = pupDog();
  if (g.i >= total) {
    const full = g.right === total;
    return `<p class="small">${esc(G.title)}</p><h1 class="h2">${t("cats.games.score", { n: g.right, of: total })}</h1><div class="${full ? "ok" : "alert"}" role="status"><p><b>${full ? t("cats.games.all_right") : t("cats.games.another_go")}</b> ${esc(G.end)}</p></div>
      <div class="card stage"><div class="puppy" style="width:150px">${kittenBody(pd, g.id === "wand" ? "lie" : full ? "loaf" : "sit")}</div></div>
      ${G.sources && G.sources.length ? `<p class="small">${t("cats.games.sources")} ${G.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>`).join(" · ")}</p>` : ""}
      <button class="btn" data-act="kgagain">${t("cats.games.again")}</button><button class="btn ghost" data-go="trial">${t("cats.games.back")}</button><button class="btn ghost" data-go="road">${t("cats.games.road")}</button>`;
  }
  const st = G.steps[g.i], dots = `<div class="dots" aria-hidden="true">${G.steps.map((x, k) => `<i class="${k === g.i ? "on" : k < g.i ? "past" : ""}"></i>`).join("")}</div>`;
  const stages = g.id === "wand" ? `<div class="stages" role="group" aria-label="${t("cats.games.cycle")}">${STAGES.map((s) => `<span class="chip ${s === st.stage ? "good" : STAGES.indexOf(s) < STAGES.indexOf(st.stage) ? "" : "dim"}"${s === st.stage ? ' aria-current="step"' : ""}>${t("cats.games.stage." + s)}</span>`).join("")}</div>` : "";
  let body;
  if (st.kind === "spot") {
    const cell = (x, k) => { const on = g.sel.includes(k), cls = g.checked ? (x.good === on ? (on ? "right" : "") : "wrong") : on ? "found" : "";
      return `<button class="${g.checked ? "btn opt" : "obj"} ${cls}" ${g.checked ? "" : `style="left:${x.x}%;top:${x.y}%"`} data-kspot="${k}" aria-pressed="${on}" ${g.checked ? "disabled" : ""}>${esc(x.text)}${g.checked ? `<span class="why"><b>${x.good ? (on ? t("cats.games.good_spot") : t("cats.games.missed")) : on ? t("cats.games.poor_spot") : t("cats.games.fine")}</b> ${esc(x.why)}</span>` : ""}</button>`; };
    body = `<h2>${esc(st.q)}</h2><p class="small">${esc(st.c)}</p>${g.checked ? `<div class="stack">${st.spots.map(cell).join("")}</div>${st.spots.every((x, k) => !!x.good === g.sel.includes(k)) ? "" : whyLink("catgame:" + g.id + ":" + g.i)}` : `<div class="room house" id="k-house">${st.spots.map(cell).join("")}</div>`}
      ${g.checked ? `<button class="btn" data-act="kgnext">${t("cats.games.next")}</button>` : `<button class="btn" data-act="kgcheck" ${g.sel.length ? "" : "disabled"}>${t("cats.games.check")}</button>`}`;
  } else {
    const o = order(g, st);
    body = `<div class="card stage"><div class="puppy kscene">${kittenBody(pd, st.pose)}</div><div class="puppy kface">${kittenFace(pd, st.mood)}</div><p class="cap">${esc(st.c)}</p></div><h2>${esc(st.q)}</h2>
      <div class="stack">${o.map((k) => { const x = st.opts[k]; return `<button class="btn opt ${g.pick == null ? "" : x.good ? "right" : k === g.pick ? "wrong" : ""}" data-kgo="${k}" ${g.pick == null ? "" : "disabled"}>${esc(x.text)}</button>`; }).join("")}</div>
      ${g.pick == null ? "" : `<div class="${st.opts[g.pick].good ? "ok" : "alert"}" role="status"><p><b>${st.opts[g.pick].good ? t("cats.games.right") : t("cats.games.not_quite")}</b> ${esc(st.opts[g.pick].why)}${st.opts[g.pick].good ? "" : " " + esc(st.opts.find((x) => x.good).text) + "."}</p>${st.opts[g.pick].good ? "" : whyLink("catgame:" + g.id + ":" + g.i)}</div><button class="btn" data-act="kgnext">${g.i + 1 < total ? t("cats.games.next") : t("cats.games.see_score")}</button>`}`;
  }
  return `<h1 class="sr-only">${esc(G.title)}</h1><div class="row"><p class="small grow">${t("cats.games.step_of", { title: esc(G.title), n: g.i + 1, of: total })}</p><button class="btn ghost" data-go="trial" style="min-height:40px;padding:6px 12px">${t("cats.games.close")}</button></div>${dots}${g.i === 0 && g.pick == null && !g.sel.length ? `<p class="lede">${esc(G.intro)}</p>` : ""}${stages}${body}<p class="note">${t("cats.games.draft")}</p>`;
}
function finishGame() {
  const g = S.cat.g, G = CAT_GAMES[g.id], total = G.steps.length, R = S.cat.games[g.id] || { best: 0, of: total, done: false, full: false };
  R.best = Math.max(R.best, g.right); R.of = total; if (!R.done) addXp(15); R.done = true; if (g.right === total) R.full = true;
  S.cat.games[g.id] = R; track("game_finished", { game: "cat-" + g.id, score: g.right });
}

/* ---------- Which cat suits you? ---------- */
export function vCatType() {
  const C = S.cat.ctype, all = CAT_TYPES.every((q) => C.a[q.id] != null);
  const notes = CAT_TYPES.map((q) => (C.a[q.id] != null ? q.opts[C.a[q.id]].note : "")).filter(Boolean);
  return `<button class="btn ghost" data-go="road" style="align-self:flex-start">${t("cats.types.back")}</button><h1 class="h2">${t("cats.types.title")}</h1><p class="lede">${t("cats.types.intro")}</p>
    ${CAT_TYPES.map((q) => `<div class="card"><h3>${esc(q.q)}</h3><div class="stack" role="group" aria-label="${esc(q.q)}">${q.opts.map((o, k) => `<button class="btn opt ${C.a[q.id] === k ? "sel" : ""}" data-ktype="${q.id}:${k}" aria-pressed="${C.a[q.id] === k}">${esc(o.text)}</button>`).join("")}</div></div>`).join("")}
    ${all ? `<div class="card" id="k-type-result"><div class="row"><div class="puppy" style="width:84px">${kittenFace(pupDog(), "slowblink")}</div><h3 class="grow">${t("cats.types.result")}</h3></div><ul class="rules-list">${notes.map((n) => `<li>${esc(n)}</li>`).join("")}<li>${t("cats.types.always")}</li></ul><p class="small">${t("cats.types.guide")}</p></div><button class="btn" data-go="road">${t("cats.types.done")}</button>` : `<p class="small">${t("cats.types.answer_all")}</p>`}`;
}

if (catMode) {
  registerView("cgame", vCatGame, { tab: "trial" });
  registerView("ctype", vCatType);
  /* Games open from the road, the Learn tab and the Kitten tab with data-lesson="cat-<id>" (the paywall reads it as gate cat-<id>). */
  registerClick((d) => d.lesson && /^cat-\w+$/.test(d.lesson), (d) => catGameStart(d.lesson.slice(4)), 250);
  registerClick((d) => d.kgo != null, (d) => {
    const g = S.cat.g, st = CAT_GAMES[g.id].steps[g.i]; if (g.pick != null) return;
    g.pick = +d.kgo; const ok = !!st.opts[g.pick].good; noteLearning("catgame:" + g.id + ":" + g.i, ok); if (ok) { g.right++; addXp(2); } fx(ok ? "good" : "bad"); save(); render();
    const n = $(".ok, .alert"); if (n) n.setAttribute("tabindex", "-1");
  }, 150);
  registerClick((d) => d.kspot != null, (d) => { const g = S.cat.g; if (g.checked) return; const k = +d.kspot; g.sel = g.sel.includes(k) ? g.sel.filter((x) => x !== k) : g.sel.concat(k); save(); render(); const f = $(`[data-kspot="${k}"]`); if (f) f.focus(); }, 151);
  registerAction("kgcheck", () => { const g = S.cat.g, st = CAT_GAMES[g.id].steps[g.i]; if (g.checked || !g.sel.length) return; g.checked = true; const ok = st.spots.every((x, k) => !!x.good === g.sel.includes(k)); noteLearning("catgame:" + g.id + ":" + g.i, ok); if (ok) { g.right++; addXp(3); } fx(ok ? "good" : "bad"); return RENDER; });
  registerAction("kgnext", () => { const g = S.cat.g; g.i++; g.pick = null; g.sel = []; g.checked = false; g.o = null; if (g.i >= CAT_GAMES[g.id].steps.length) finishGame(); return RENDER; }, { top: true });
  registerAction("kgagain", () => { catGameStart(S.cat.g.id); });
  registerClick((d) => d.ktype, (d) => { const [id, k] = d.ktype.split(":"); const q = CAT_TYPES.find((x) => x.id === id); if (!q || !q.opts[+k]) return; const C = S.cat.ctype; C.a[id] = +k; if (CAT_TYPES.every((x) => C.a[x.id] != null) && !C.done) { C.done = true; addXp(10); } save(); render(); const f = $(`[data-ktype="${d.ktype}"]`); if (f) f.focus(); }, 152);

  /* Road items (titles: cat-road.json roadItems). */
  const gameDone = (id) => () => !!(S.cat && S.cat.games[id] && S.cat.games[id].done);
  const gameFull = (id) => () => !!(S.cat && S.cat.games[id] && S.cat.games[id].full);
  registerRoadItem("ctype", { done: () => !!(S.cat && S.cat.ctype.done), attrs: 'data-go="ctype"' });
  for (const id of ["litter", "scratch", "wand", "read"]) registerRoadItem("cat-" + id, { done: gameDone(id), attrs: `data-lesson="cat-${id}"` });

  /* Skill evidence (labels: cat-skills.json). */
  const B = () => (S.cat && S.cat.best) || {};
  const ev = (skill, list) => Object.entries(list).forEach(([id, fn]) => registerSkillSource(skill, id, fn));
  ev("toilet", { "cat-lesson-7": () => !!S.learn.done[7], "cat-litter-game": gameFull("litter"), "cat-litter-question": () => !!(S.qr["L7.0"] || S.qr["L7.1"]), "cat-trial-litter": () => B().litters >= 6 });
  ev("feeding", { "cat-trial-meals": () => B().meals >= 8 });
  ev("sleep", { "lesson-10": () => !!S.learn.done[10], "cat-night-calm": () => B().nightOk > 0, "cat-hide-ok": () => !!B().hideOk });
  ev("play", { "cat-wand-game": gameFull("wand"), "cat-scratch-game": gameFull("scratch"), "cat-trial-plays": () => B().plays >= 6 });
  ev("health", { "cat-read-game": gameFull("read") });
  ev("law", { "cat-place": () => !!S.road.place });

  /* Badges (words: cat-badges.json). */
  registerBadge("cleantray", { ok: gameFull("litter") });
  registerBadge("fullhunt", { ok: gameFull("wand") });
  registerBadge("scratchpost", { ok: gameFull("scratch") });
  registerBadge("slowblink", { ok: gameFull("read") });
  registerBadge("nightcalm", { ok: () => B().nightOk > 0 && !B().nightBad });
}
