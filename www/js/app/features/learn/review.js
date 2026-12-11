/* Puppy remembers: wrong answers come back after 1, 3 and 7 days until answered right twice. */
import { registerAction, registerClick } from "../../core/registry.js";
import { render, setHash } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { esc, focusView, fx } from "../../core/ui.js";
import { addDays, shuffle, today, track } from "../../core/util.js";
import { LESSONS } from "./lessons.js";
import { LSK, QSK, SK_NAMES } from "../skills.js";
import { bankQ } from "../test/theory.js";

export const REVIEW_GAPS = [1, 3, 7];

/* ---------- Questions, skills and Puppy remembers ---------- */
export function qOf(id) {
  const m = /^L(\d+)\.(\d)$/.exec(id || "");
  if (m) { const L = LESSONS[+m[1]], q = L && L.quiz[+m[2]]; return q ? Object.assign({ id, b: -1 }, q) : null; }
  const q = bankQ(id); return q || null;
}
export const skOfQ = (id) => { const m = /^L(\d+)\./.exec(id || ""); return m ? LSK[+m[1]] : QSK[id] || (/^[ls]\d/.test(id || "") ? "law" : null); };
export const qRight = (sk) => Object.keys(S.qr).filter((id) => skOfQ(id) === sk).length;
/* Every answer passes through here. A wrong answer comes back after 1 day; each review when due moves it on to 3, then 7 days;
   two right answers on review days clear it. Answering early does not count, so the spacing holds. */
export function noteAnswer(id, right) {
  if (!qOf(id)) return;
  const R = S.review, td = today(), it = R[id];
  if (right) S.qr[id] = true;
  if (!it) { if (!right) R[id] = { sk: skOfQ(id), due: addDays(td, 1), step: 0, n: 0, last: td }; return; }
  if (it.due > td || it.last === td) return;
  it.last = td; if (right) it.n++;
  if (it.n >= 2) { delete R[id]; S.revCleared = (S.revCleared || 0) + 1; return; }
  it.step = Math.min(it.step + 1, REVIEW_GAPS.length - 1); it.due = addDays(td, REVIEW_GAPS[it.step]);
}
export const reviewDue = () => Object.keys(S.review).filter((id) => S.review[id].due <= today() && S.review[id].last !== today() && qOf(id)).sort((a, b) => (S.review[a].due < S.review[b].due ? -1 : 1));
export function reviewCardHtml() {
  const due = reviewDue(); if (!due.length) return "";
  return `<div class="card rev"><div class="row"><div class="grow"><h3>Puppy remembers</h3><p class="small">${due.length === 1 ? "One question" : due.length + " questions"} you found hard, back for another go. A minute or two.</p></div><span class="chip warn">${due.length}</span></div><button class="btn" data-act="revgo">Look again</button></div>`;
}
export function vReview() {
  const V = S.rev || {};
  if (!V.ids || !V.ids.length) return `<h2>Puppy remembers</h2><div class="ok"><p>Nothing to look at again today.</p></div><button class="btn ghost" data-act="lclose">Back to Learn</button>`;
  if (V.i >= V.ids.length) return `<h2>Puppy remembers</h2><div class="ok"><p><b>${V.right} of ${V.ids.length} right.</b> Questions you get right on two review days are cleared. The rest come back in a few days.</p></div><button class="btn" data-go="road">Back to the road</button><button class="btn ghost" data-act="lclose">Back to Learn</button>`;
  const id = V.ids[V.i], q = qOf(id);
  return `<div class="row"><h2 class="grow">Puppy remembers</h2><span class="chip">${V.i + 1} of ${V.ids.length}</span></div><p class="small">${esc(SK_NAMES[skOfQ(id)] || "")}</p>
    <div class="card"><h3>${esc(q.q)}</h3><div class="stack">${V.o.map((oi) => `<button class="btn opt ${V.picked == null ? "" : oi === q.a ? "right" : oi === V.picked ? "wrong" : ""}" data-rq="${oi}" ${V.picked == null ? "" : "disabled"}>${esc(q.opts[oi])}${V.picked != null && oi === q.a ? " (correct)" : ""}</button>`).join("")}</div>
    ${V.picked == null ? "" : `<div class="${V.picked === q.a ? "ok" : "alert"}" role="status"><p><b>${V.picked === q.a ? "Correct." : "Not quite."}</b> ${esc(q.why)}</p></div><button class="btn" data-act="revnext">${V.i + 1 < V.ids.length ? "Next" : "Finish"}</button>`}</div>`;
}
export function revStart() {
  const ids = reviewDue().slice(0, 5);
  S.rev = { ids, i: 0, picked: null, right: 0, o: ids.length ? shuffle(qOf(ids[0]).opts.map((x, k) => k)) : [] };
  S.learn.open = "review"; S.view = "learn"; save(); render(); setHash("learn"); focusView();
}
registerClick((d) => d.rq != null, (d, b, e) => {
  const V = S.rev, id = V.ids[V.i], q = qOf(id); if (V.picked != null || !q) return; V.picked = +d.rq; const ok = V.picked === q.a; if (ok) V.right++; noteAnswer(id, ok); fx(ok ? "good" : "bad"); save(); return render();
}, 300);
registerAction("revgo", (d, b, e) => {
  return revStart();
});
registerAction("revnext", (d, b, e) => {
  { const V = S.rev; V.i++; V.picked = null; if (V.i < V.ids.length) V.o = shuffle(qOf(V.ids[V.i]).opts.map((x, k) => k)); else track("review_done", { count: V.ids.length, right: V.right }); save(); render(); return focusView(); }
});
