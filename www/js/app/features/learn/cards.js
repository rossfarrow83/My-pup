/* Lessons as swipeable cards: idea cards, Through your puppy's eyes, one thing to try and a check question. */
import { onContent } from "../../core/content.js";
import { RENDER, onAfterRender, onBoot, registerAction, registerClick } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { $, RM, esc, fx } from "../../core/ui.js";
import { shuffle, track } from "../../core/util.js";
import { puppy } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";
import { LESSONS, MODULES, lessonsDone } from "./lessons.js";
import { videoHtml, videoWire } from "./media.js";
import { noteAnswer } from "./review.js";
import { TRY, tryHtml } from "./try.js";

/* ---------- Lesson cards (draft for vet review) ----------
   Each lesson becomes about seven cards: its four idea cards, one "Through your puppy's eyes" card, one thing to try,
   and one check question. Wording comes from the lesson content above; nothing here adds new facts or figures. */
export const EYES = {};
onContent("lessons", (c) => { c.items.forEach((l) => { EYES[l.n] = { at: l.eyes.at, mood: l.eyes.mood, t: l.eyes.text }; }); });
/* ---------- Lesson decks ---------- */
export const CARD_MEDIA = {};
 /* card id -> video, filled from www/media/manifest.json */
export function deck(n) {
  const L = LESSONS[n]; if (!L) return [];
  const ideas = L.cards.map((c, i) => ({ id: "l" + n + "-c" + (i + 1), k: "idea", t: c[0], b: c[1] }));
  const E = EYES[n], out = ideas.slice(0, E.at).concat([{ id: "l" + n + "-eyes", k: "eyes", t: "Through your puppy’s eyes", b: E.t, mood: E.mood }], ideas.slice(E.at),
    [{ id: "l" + n + "-try", k: "try", t: "Try it" }, { id: "l" + n + "-check", k: "check", t: "Quick check" }]);
  out.forEach((c) => { if (CARD_MEDIA[c.id]) c.video = CARD_MEDIA[c.id]; });
  return out;
}
export const checkIndex = (n) => (S.learn.seen[n] || 0) % LESSONS[n].quiz.length;
export const checkQ = (n) => LESSONS[n].quiz[checkIndex(n)];
export function openLesson() {
  const L = S.learn; L.tr = { n: L.open, a: {}, sel: [], seq: [], checked: false, ord: null };
  if (TRY[L.open] && TRY[L.open].kind === "order") L.tr.ord = shuffle(TRY[L.open].items.map((x, i) => i));
}
export function vDeck(n) {
  const L = S.learn, D = deck(n);
  if (L.card >= D.length) {
    const next = MODULES.findIndex((m, i) => !L.done[i + 1]) + 1;
    return `<p class="small">Lesson ${n} · ${esc(MODULES[n - 1])}</p><h2>Lesson complete</h2><div class="ok"><p>${esc(MODULES[n - 1])} is done. ${lessonsDone()} of 12 lessons finished.</p></div>
      ${next ? `<button class="btn" data-lesson="${next}">Next lesson: ${esc(MODULES[next - 1])}</button>` : `<button class="btn" data-go="test">Go to the test</button>`}
      <button class="btn ghost" data-go="road">Back to the road</button><button class="btn ghost" data-act="lclose">All lessons</button>`;
  }
  const i = Math.max(0, L.card), c = D[i], q = checkQ(n);
  let body;
  if (c.k === "idea") body = `<p class="kicker">${esc(MODULES[n - 1])}</p><h2>${esc(c.t)}</h2><p>${esc(c.b)}</p>${videoHtml(c.video)}`;
  else if (c.k === "eyes") body = `<p class="kicker">Through your puppy’s eyes</p><div class="puppy eyes-pup">${puppy(pupDog(), c.mood)}</div><p class="eyes-t">${esc(c.b)}</p>${videoHtml(c.video)}`;
  else if (c.k === "try") body = tryHtml(n);
  else body = `<p class="kicker">Quick check</p><h2>${esc(q.q)}</h2><div class="stack">${q.opts.map((o, k) => `<button class="btn opt ${L.picked == null ? "" : k === q.a ? "right" : k === L.picked ? "wrong" : ""}" data-lq="${k}" ${L.picked == null ? "" : "disabled"}>${esc(o)}${L.picked != null && k === q.a ? " (correct)" : ""}</button>`).join("")}</div>
    ${L.picked == null ? "" : `<div class="${L.picked === q.a ? "ok" : "alert"}" role="status"><p><b>${L.picked === q.a ? "Correct." : "Not quite."}</b> ${esc(q.why)}${L.picked === q.a ? "" : " This one will come back in Puppy remembers."}</p></div>`}`;
  const canNext = c.k === "try" ? !!L.tr.checked : c.k === "check" ? L.picked != null : true;
  return `<div class="row"><p class="small grow">Lesson ${n} of 12 · card ${i + 1} of ${D.length}</p><button class="btn ghost" data-act="lclose" style="min-height:40px;padding:6px 12px">Close</button></div>
    <div class="dots" aria-hidden="true">${D.map((x, k) => `<i class="${k === i ? "on" : k < i ? "past" : ""}"></i>`).join("")}</div>
    <section class="card dcard ${c.k}" id="dcard" aria-roledescription="card" aria-label="Card ${i + 1} of ${D.length}">${body}</section>
    <div class="deck-nav"><button class="btn ghost" data-act="lprev" ${i === 0 ? "disabled" : ""}>Back</button><button class="btn" data-act="lnext" ${canNext ? "" : "disabled"}>${i === D.length - 1 ? "Finish lesson" : "Next"}</button></div>
    <p class="small" style="text-align:center">Swipe, or use the arrow keys.</p>
    <p class="note">Draft lesson content, to be reviewed by a vet and a clinical animal behaviourist before launch.</p>`;
}
export function deckMove(d) {
  const L = S.learn, n = L.open; if (!LESSONS[n]) return;
  const D = deck(n), c = D[L.card];
  if (d < 0) { if (L.card > 0) { L.card = Math.min(L.card, D.length) - 1; save(); render(); deckFocus(); } return; }
  if (!c) return;
  if (c.k === "try" && !L.tr.checked) return;
  if (c.k === "check" && L.picked == null) return;
  track("lesson_card_completed", { lesson: n, card: L.card + 1, kind: c.k });
  L.card++;
  if (L.card >= D.length) finishLesson(n);
  save(); render(); deckFocus();
}
export function finishLesson(n) {
  const L = S.learn;
  if (!L.done[n]) { L.done[n] = true; addXp(20); }
  L.seen[n] = (L.seen[n] || 0) + 1; L.picked = null;
  track("lesson_completed", { lesson: n });
}
export function deckFocus() { const h = $("#dcard h2") || $("#dcard .kicker") || $("#view h2"); if (h) { h.setAttribute("tabindex", "-1"); try { h.focus({ preventScroll: true }); } catch (e) { /* ignore */ } } $("#view").scrollTop = 0; }
export function deckWire() {
  const c = document.getElementById("dcard"); if (!c || c.dataset.wired) return; c.dataset.wired = "1";
  let x0 = null, y0 = 0, dx = 0;
  c.addEventListener("pointerdown", (e) => { if (e.target.closest("button, a, video, [data-drag]")) return; x0 = e.clientX; y0 = e.clientY; dx = 0; });
  c.addEventListener("pointermove", (e) => { if (x0 == null) return; dx = e.clientX - x0; if (Math.abs(dx) > Math.abs(e.clientY - y0) && !RM()) c.style.transform = `translateX(${dx / 3}px)`; });
  const end = () => { if (x0 == null) return; x0 = null; c.style.transform = ""; if (dx < -60) deckMove(1); else if (dx > 60) deckMove(-1); };
  c.addEventListener("pointerup", end); c.addEventListener("pointercancel", end); c.addEventListener("pointerleave", end);
  /* Sorting by drag: drag an item's text onto one of the two groups */
  c.querySelectorAll("[data-drag]").forEach((it) => {
    it.addEventListener("pointerdown", (e) => {
      const i = +it.dataset.drag; let ghost = null; const bins = [...c.querySelectorAll(".bin")];
      try { it.setPointerCapture(e.pointerId); } catch (err) { /* synthetic */ }
      const hit = (ev) => bins.find((bn) => { const r = bn.getBoundingClientRect(); return ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom; });
      const move = (ev) => { if (!ghost) { ghost = it.cloneNode(true); ghost.className = "chiptext ghost-item"; document.body.appendChild(ghost); } ghost.style.left = ev.clientX + "px"; ghost.style.top = ev.clientY + "px"; bins.forEach((bn) => bn.classList.toggle("over", bn === hit(ev))); };
      const up = (ev) => { it.removeEventListener("pointermove", move); it.removeEventListener("pointerup", up); it.removeEventListener("pointercancel", up); if (ghost) ghost.remove(); bins.forEach((bn) => bn.classList.remove("over")); const bn = ghost && hit(ev); if (bn && !S.learn.tr.checked) { S.learn.tr.a[i] = +bn.dataset.bin; save(); render(); } };
      it.addEventListener("pointermove", move); it.addEventListener("pointerup", up); it.addEventListener("pointercancel", up);
    });
  });
}
registerClick((d) => d.lq != null, (d, b, e) => {
  const L = S.learn, n = L.open, q = checkQ(n); if (L.picked != null) return; L.picked = +d.lq; const ok = L.picked === q.a; if (ok && !L.done[n]) addXp(5); noteAnswer("L" + n + "." + checkIndex(n), ok); fx(ok ? "good" : "bad"); save(); render(); const f = $("#dcard [role=status]"); if (f) { f.setAttribute("tabindex", "-1"); f.focus(); } return;
}, 280);
registerAction("lnext", (d, b, e) => {
  return deckMove(1);
});
registerAction("lprev", (d, b, e) => {
  return deckMove(-1);
});
registerAction("lclose", (d, b, e) => {
  const L = S.learn;
  L.open = null; return RENDER;
});
onAfterRender(() => { if (S.view === "learn" && LESSONS[S.learn.open]) { deckWire(); videoWire(); } }, 52);
/* Arrow keys move through a lesson's cards (not while typing). */
onBoot(() => document.addEventListener("keydown", (e) => {
  if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  if (S.view !== "learn" || !LESSONS[S.learn.open] || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === "ArrowRight") { e.preventDefault(); deckMove(1); } else if (e.key === "ArrowLeft") { e.preventDefault(); deckMove(-1); }
}));
