/* Review packs: how each content item is shown to a reviewer (as it appears in the app), how items are grouped
   into packs and in what order, and the HTML of the packs, the index page and the guide. */

export const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const yes = (b) => (b ? "Yes" : "No");

/* ---------- Packs ---------- */
/* One pack per area, except the law: the rules and steps for each place get their own pack, so each can go to a
   lawyer who knows that place. */
export function packOf(u) {
  if (u.file === "places" && u.key !== "general") return "law-" + (u.top.id);
  return u.area;
}
export function packList(P, content, units) {
  const places = (content.places && content.places.items) || [];
  const out = [];
  P.AREAS.forEach((a, i) => {
    out.push({ id: a.id, title: a.title, rank: i * 100 });
    if (a.id === "law") places.forEach((p, k) => out.push({ id: "law-" + p.id, title: "The law in " + p.name + (p.region && p.region !== p.name && p.id !== "other" ? " (" + p.region + ")" : ""), rank: i * 100 + 1 + k, place: p.id }));
  });
  const used = new Set(units.map(packOf));
  return out.filter((p) => used.has(p.id)).map((p, i) => Object.assign(p, { n: String(i + 1).padStart(2, "0"), file: String(i + 1).padStart(2, "0") + "-" + p.id }));
}

/* ---------- Context: group and order inside a pack ---------- */
const FILE_TITLES = { "game-food": "Game: Safe to eat?", "game-advert": "Game: Spot the dodgy advert", "game-walk": "Game: A short walk", hazards: "Test part 2: Spot the hazards", "reading-clips": "Test part 3: Reading your dog", breeds: "Breeds the matcher can suggest", matcher: "Breed matcher questions", badges: "Badges", road: "The road to your P-plate", skills: "The skill board", puppy: "The puppy", cohort: "Sample weekly ranking (prototype data)", local: "Local help", access: "Payments: what is free (payments flag)", "live-schedule": "Live trial: the daily routine" };
const FILE_RANK = ["lessons", "lesson-try", "check-questions", "question-bank", "hazards", "reading-clips", "places", "breeds", "matcher", "game-food", "game-advert", "game-walk", "trial-events", "live-schedule", "local", "road", "badges", "skills", "puppy", "cohort", "access"];
const fileRank = (f) => { const i = FILE_RANK.indexOf(f); return i < 0 ? 99 : i; };

export function context(u, content) {
  const lessons = (content.lessons && content.lessons.items) || [];
  const lessonOf = (n) => lessons.find((l) => l.n === n);
  const lessonGroup = (n, order) => { const l = lessonOf(n); return { key: "lesson-" + n, title: l ? `Lesson ${n}: ${l.title}` : `Lesson ${n}`, rank: n, order }; };
  const idx = (arr, x) => Math.max(0, Array.isArray(arr) ? arr.indexOf(x) : 0);
  switch (u.file) {
    case "lessons": {
      const l = u.top;
      if (!u.parent) return lessonGroup(l.n, 0);
      if (u.key === "eyes") return lessonGroup(l.n, 1 + l.eyes.at + 0.5);
      return lessonGroup(l.n, 1 + idx(l.cards, u.item));
    }
    case "lesson-try": return lessonGroup(u.item.lesson, 80);
    case "check-questions": return lessonGroup(u.item.lesson, 90 + idx(content["check-questions"].items, u.item) / 1000);
    case "question-bank": {
      const qb = content["question-bank"], blocks = qb.blocks || [];
      if (u.key === "blocks") return { key: "qb-blocks", title: "Theory test: block titles", rank: 1100, order: idx(blocks, u.item) };
      const b = blocks[u.item.block];
      return { key: "qb-" + u.item.block, title: "Theory test questions: " + (b ? b.title : "block " + u.item.block), rank: 1000 + 1 + u.item.block, order: idx(qb.items, u.item) };
    }
    case "places": {
      if (u.key === "general") return { key: "general", title: "Every place: the handover checklist", rank: 1, order: idx(content.places.general, u.item) };
      const p = u.top, order = !u.parent ? 0 : u.key === "rules" ? 1 + idx(p.rules, u.item) : 100 + idx(p.steps, u.item);
      return { key: "place-" + p.id, title: `${p.name}${p.region && p.region !== p.name ? " (" + p.region + ")" : ""}`, rank: 2 + idx(content.places.items, p), order };
    }
    case "trial-events": {
      const te = content["trial-events"];
      if (u.key === "night") return { key: "te-night", title: "The trial: what to do at 3am (choices shared by both night events)", rank: 5000 + 50, order: idx(te.night, u.item) };
      const e = u.top, order = !u.parent ? 0 : 1 + idx(e.options, u.item);
      return { key: "te-" + e.id, title: "The trial: " + e.title, rank: 5000 + idx(te.items, e), order };
    }
    case "live-schedule": {
      const ls = content["live-schedule"];
      if (u.key === "cover") return { key: "ls-cover", title: "Live trial: parts of the day a household can share", rank: 6001, order: idx(ls.cover, u.item) };
      return { key: "ls", title: "Live trial: the daily routine", rank: 6000, order: idx(ls.items, u.item) };
    }
    case "local": {
      const lc = content.local, k = u.key;
      const titles = { linkTypes: "Local help: link groups", partnerCriteria: "Local help: how partners are vetted", choose: "Local help: how to choose", conduct: "Puppy prep circles: the organiser code of conduct", formats: "Puppy prep circles: kinds of meet-up", reasons: "Puppy prep circles: report reasons" };
      return { key: "local-" + k, title: titles[k] || "Local help", rank: 7000 + Object.keys(lc).indexOf(k), order: idx(lc[k], u.item) };
    }
    default: {
      const data = content[u.file] || {}, list = u.key === "items" || !u.key ? data.items : data[u.key];
      const top = u.top, topIdx = idx(data.items, top);
      const key = u.file + (u.key && u.key !== "items" && !u.parent ? "-" + u.key : "");
      return { key, title: (FILE_TITLES[u.file] || u.file) + (u.key && u.key !== "items" && !u.parent ? ": " + u.key : ""), rank: 8000 + fileRank(u.file) * 10 + (u.key === "items" || u.parent ? 0 : 1), order: u.parent ? topIdx + 0.001 * (1 + idx(u.parent.item[u.key] || [], u.item)) : idx(list, u.item) };
    }
  }
}

/* ---------- How an item looks in the app ---------- */
/* A small view model: kicker, title, paras, options ({ text, right, note }), answer, explain, facts ([label, value]),
   shows (what kind of thing it is in the app). Both the HTML pack and the sheet are made from it. */
export function view(u, content) {
  const it = u.item, f = u.file;
  const lessons = (content.lessons && content.lessons.items) || [];
  const lessonTitle = (n) => { const l = lessons.find((x) => x.n === n); return l ? `Lesson ${n}: ${l.title}` : `Lesson ${n}`; };
  const q = (shows, kicker) => ({ shows, kicker, title: it.q, options: (it.opts || []).map((o, i) => ({ text: o, right: i === it.a })), answer: (it.opts || [])[it.a], explain: it.why });
  switch (f) {
    case "lessons":
      if (!u.parent) return { shows: "Lesson title (Learn tab and the Road)", kicker: "Lesson " + it.n, title: it.title, facts: [["Skill on the skill board", it.skill]] };
      if (u.key === "eyes") return { shows: "Lesson card: Through your puppy’s eyes", kicker: "Through your puppy’s eyes", paras: [it.text], facts: [["Puppy’s face", it.mood], ["Shown after card", it.at]] };
      return { shows: "Lesson card", kicker: u.top.title, title: it.title, paras: [it.text] };
    case "check-questions": return q("Lesson check question (last card of the lesson)", "Quick check · " + lessonTitle(it.lesson));
    case "question-bank":
      if (u.key === "blocks") return { shows: "Theory test block title", title: it.title };
      return Object.assign(q("Theory test and practice question", "Theory test" + (it.nation ? " · only shown in " + it.nation : "")), it.skill ? { facts: [["Skill", it.skill]] } : {});
    case "lesson-try": {
      const base = { shows: "Lesson card: Try it (" + it.kind + ")", kicker: "Try it · " + lessonTitle(it.lesson), title: it.q, explain: it.why };
      if (it.kind === "sort") return Object.assign(base, { options: it.items.map((x) => ({ text: x.text, note: "→ " + it.bins[x.bin] })), answer: it.items.map((x) => `${x.text} → ${it.bins[x.bin]}`).join("; ") });
      if (it.kind === "spot") return Object.assign(base, { options: it.items.map((x) => ({ text: x.text, right: !!x.problem, note: (x.problem ? "A problem. " : "Fine. ") + (x.why || "") })), answer: "Problems: " + it.items.filter((x) => x.problem).map((x) => x.text).join("; ") });
      if (it.kind === "order") return Object.assign(base, { options: it.items.map((x, i) => ({ text: (i + 1) + ". " + x })), answer: "In this order: " + it.items.join(" → ") });
      if (it.kind === "feel") return Object.assign(base, { options: it.items.map((x) => ({ text: x.text, note: "→ " + (it.opts ? it.opts[x.answer] : x.answer) + (x.mood ? " (face: " + x.mood + ")" : "") })), answer: it.items.map((x) => `${x.text} → ${it.opts ? it.opts[x.answer] : x.answer}`).join("; ") });
      return base;
    }
    case "places":
      if (u.key === "general") return { shows: "Handover checklist step (every place, Pass screen)", options: [{ text: "☐ " + it.text }] };
      if (!u.parent) return { shows: "Place in Where you live", title: it.name, facts: [["Region", it.region], ["UK law questions apply", yes(it.uk)]], paras: it.stepsNote ? [it.stepsNote] : [] };
      if (u.key === "rules") return { shows: "Rule where you live (Learn tab)", kicker: "Rules in " + u.top.name, options: [{ text: it.text, note: it.checked ? "Marked Checked (found on an official or primary source)" : "Marked To check" }] };
      return { shows: "Handover checklist step for " + u.top.name + " (Pass screen)", options: [{ text: "☐ " + it.text }] };
    case "breeds": return { shows: "Breed suggested by the matcher", title: it.name, paras: [it.note], facts: [["Size", it.size], ["Exercise need (1-5)", it.ex], ["Grooming need (1-5)", it.groom], ["Health risk (1-5)", it.health]] };
    case "matcher": return { shows: "Breed matcher question", title: it.q, options: (it.opts || []).map((o) => ({ text: o })) };
    case "game-food": return { shows: "Safe to eat? (one food)", title: it.t, answer: it.safe ? "Safe" : "Not safe", explain: it.why, options: [{ text: it.safe ? "Safe to eat" : "Not safe", right: true }] };
    case "game-advert": return { shows: "Spot the dodgy advert (one line of the advert)", paras: ["“" + it.t + "”"], answer: it.flag ? "Warning sign" : "Not a warning sign", explain: it.why, options: [{ text: it.flag ? "Warning sign" : "Fine", right: true }] };
    case "game-walk": {
      if (u.key === "calls") return { shows: "A short walk: a choice button", title: it.label };
      const calls = (content["game-walk"].calls || []);
      const label = (id) => { const c = calls.find((x) => x.id === id); return c ? c.label : id; };
      return { shows: "A short walk (one moment)", paras: [it.cap], answer: label(it.good), options: Object.entries(it.fb || {}).map(([k, v]) => ({ text: label(k), right: k === it.good, note: v })) };
    }
    case "hazards": return { shows: "Spot the hazards (one thing in the room)", title: it.label, answer: it.hz ? "A hazard" : "Not a hazard", explain: it.why, options: [{ text: it.hz ? "Hazard" : "Not a hazard", right: true }] };
    case "reading-clips": return { shows: "Reading your dog (one scene)", title: it.title, options: (it.frames || []).map((fr, i) => ({ text: (i + 1) + ". " + fr.c, right: i === it.first, note: (fr.s ? "Sign: " + fr.s : "") + (i === it.first ? " (the first warning sign: the right moment to act)" : "") })), answer: "First warning sign at frame " + ((it.first || 0) + 1) + ": " + ((it.frames || [])[it.first] || {}).c, explain: it.after };
    case "trial-events": {
      if (u.key === "night") return { shows: "Trial: a choice at 3am, and its result", title: it.label, explain: it.result };
      if (u.parent) return { shows: "Trial: a choice, and its result", kicker: u.top.title, title: it.label, explain: it.result };
      const opts = Array.isArray(it.options) ? it.options.map((o) => ({ text: o.label, note: o.result })) : [{ text: "(the 3am choices, listed in their own group)" }];
      const paras = [it.text].concat(it.hours ? ["{hours} is " + Object.values(it.hours).join(" or ") + ", from the matcher answers"] : [], it.resultInsured ? ["If insured: " + it.resultInsured, "If not insured: " + it.resultUninsured] : []);
      return { shows: "Trial event (a decision during the trial)", title: it.title, paras, options: opts };
    }
    case "live-schedule":
      if (u.key === "cover") return { shows: "Live trial: a part of the day a household member covers", title: it.name, paras: [it.what] };
      return { shows: "Live trial: a moment in the daily routine", title: it.label, paras: [it.what], facts: [["Button", it.button]] };
    case "local":
      if (u.key === "choose") return { shows: "Local help: How to choose card", title: it.title, options: (it.tips || []).map((t) => ({ text: t })) };
      return { shows: "Local help: " + u.key, paras: [it.text || it.label] };
    case "badges": return { shows: "Badge (shelf in Me)", title: it.title, paras: [it.description] };
    case "road": return u.key === "roadItems" ? { shows: "Road: a tick-box title", title: it.title } : { shows: "Road stop " + it.n, title: it.title, paras: [it.description] };
    case "skills": return u.key === "levels" ? { shows: "Skill level", title: it.title } : u.parent ? { shows: "Skill evidence (" + u.top.name + ")", title: it.label } : { shows: "Skill", title: it.name };
    case "puppy": return { shows: "The puppy: " + u.key, title: it.name, paras: it.say ? ["“Biscuit " + it.say + "”"] : [] };
    case "access": return { shows: "Paywall: what is free and what needs a pass (payments flag)", title: it.title, paras: [it.note] };
    case "cohort": return { shows: "Sample ranking name (prototype data)", title: it.name, facts: [["Points", it.points]] };
    default: {
      const o = {}; for (const [k, v] of Object.entries(it)) if (!["id", "status", "reviewer", "reviewedAt", "sources"].includes(k) && (typeof v !== "object" || v === null)) o[k] = v;
      return { shows: "Content item (" + f + ")", facts: Object.entries(o) };
    }
  }
}

/* Plain text of a view, for the sheet. */
export function viewText(v) {
  const parts = [];
  if (v.kicker) parts.push(v.kicker);
  if (v.title) parts.push(v.title);
  for (const p of v.paras || []) if (p) parts.push(p);
  for (const o of v.options || []) parts.push("• " + o.text + (o.right ? " ✓" : "") + (o.note ? " — " + o.note : ""));
  for (const [k, val] of v.facts || []) parts.push(k + ": " + val);
  return parts.join("\n");
}

function viewHtml(v) {
  return `<div class="app">${v.kicker ? `<p class="kicker">${esc(v.kicker)}</p>` : ""}${v.title ? `<h3>${esc(v.title)}</h3>` : ""}${(v.paras || []).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join("")}
${(v.options || []).length ? `<ul class="opts">${v.options.map((o) => `<li class="${o.right ? "right" : ""}">${esc(o.text)}${o.right ? ' <b class="tick">✓ right answer</b>' : ""}${o.note ? `<span class="note">${esc(o.note)}</span>` : ""}</li>`).join("")}</ul>` : ""}
${v.explain ? `<p class="why"><b>Explanation shown:</b> ${esc(v.explain)}</p>` : ""}${(v.facts || []).length ? `<dl class="facts">${v.facts.map(([k, val]) => `<dt>${esc(k)}</dt><dd>${esc(val)}</dd>`).join("")}</dl>` : ""}</div>`;
}

/* ---------- Pack page ---------- */
const CSS = `:root{--ink:#16211b;--muted:#5d6b63;--line:#d5ddd7;--bg:#f4f6f2;--card:#fff;--accent:#1f6f4a;--warn:#a5520c;--bad:#9b1c1c}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:var(--bg)}
main{max-width:980px;margin:0 auto;padding:24px 16px 80px}h1{font-size:28px;margin:0 0 4px}h2{font-size:21px;margin:36px 0 10px;padding-top:12px;border-top:2px solid var(--line)}
.lede{color:var(--muted)}.box{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin:12px 0}
.who{position:sticky;top:0;z-index:5;background:#fffbe8;border-color:#e8d48a}.who label{display:inline-block;margin:4px 12px 4px 0}.who input,.who select{font:inherit;padding:4px 6px}
.item{background:var(--card);border:1px solid var(--line);border-radius:12px;margin:14px 0;overflow:hidden}.item.hide{display:none}
.meta{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:8px 12px;background:#eef2ee;font-size:13px}
.meta code{font-size:12px;background:#fff;border:1px solid var(--line);border-radius:6px;padding:1px 5px}
.tag{border-radius:99px;padding:1px 8px;font-size:12px;font-weight:600;border:1px solid var(--line);background:#fff;white-space:nowrap}
.tag.vet{background:#e4f0fb}.tag.behaviourist{background:#f3e8fb}.tag.legal{background:#fdeedd}.tag.native{background:#eef3e1}.tag.block{background:var(--bad);color:#fff;border-color:var(--bad)}
.st-draft{background:#fff;color:var(--warn)}.st-in_review{background:#fff6d6}.st-approved{background:#dff3e6;color:var(--accent)}
.body{display:grid;grid-template-columns:1fr 330px;gap:0}.app{padding:12px 16px}.app h3{margin:2px 0 6px;font-size:18px}.kicker{margin:0;color:var(--muted);font-size:13px;text-transform:uppercase;letter-spacing:.04em}
.opts{padding-left:18px}.opts li{margin:4px 0}.opts li.right{font-weight:600}.tick{color:var(--accent);font-size:13px}.note{display:block;font-weight:400;color:var(--muted);font-size:14px}
.why{background:#f6f8f5;border-left:3px solid var(--accent);padding:6px 10px}.facts{display:grid;grid-template-columns:max-content 1fr;gap:2px 12px;font-size:14px;color:var(--muted)}.facts dd{margin:0}
.src{font-size:14px;padding:0 16px 10px}.src.warn{color:var(--warn)}.prev{font-size:14px;padding:0 16px 10px;color:var(--muted)}
.decide{border-left:1px solid var(--line);padding:12px;background:#fafbf9}.decide fieldset{border:0;padding:0;margin:0 0 8px}.decide label{display:block;margin:2px 0}.decide fieldset label{display:inline-block;margin-right:10px}
.decide textarea,.decide input[type=text]{width:100%;font:inherit;font-size:14px;padding:6px}.decide textarea{min-height:54px}
.done .meta{background:#dff3e6}button.main{font:inherit;font-weight:600;background:var(--accent);color:#fff;border:0;border-radius:8px;padding:8px 14px;cursor:pointer}
table{border-collapse:collapse;width:100%;background:#fff}th,td{border:1px solid var(--line);padding:6px 8px;text-align:left;font-size:14px;vertical-align:top}th{background:#eef2ee}td.n{text-align:right}
@media (max-width:760px){.body{grid-template-columns:1fr}.decide{border-left:0;border-top:1px solid var(--line)}}
@media print{.who,.decide{display:none}.body{grid-template-columns:1fr}.item{break-inside:avoid}}`;

/* rows: [{ u, v, ctx, src, prev, csv }] already sorted. meta: { pack, generated, version, roles, packs, ROLES } */
export function packHtml(pack, rows, meta) {
  const { ROLES } = meta;
  const roleCounts = Object.keys(ROLES).map((r) => [r, rows.filter((x) => x.u.roles.includes(r)).length]).filter(([, n]) => n);
  const blocking = rows.filter((x) => x.u.blocking).length;
  let lastGroup = "";
  const items = rows.map((x, i) => {
    const u = x.u, head = x.ctx.key !== lastGroup ? `<h2>${esc(x.ctx.title)}</h2>` : "";
    lastGroup = x.ctx.key;
    const tags = u.roles.map((r) => `<span class="tag ${r}">${esc(ROLES[r])}</span>`).join("") + (u.blocking ? '<span class="tag block">Blocks launch</span>' : "");
    const src = x.src.links.length ? `<p class="src">Sources: ${x.src.links.map((l) => `<a href="${esc(l.url)}">${esc(l.title || l.url)}</a>`).join(", ")}</p>`
      : x.src.named.length ? `<p class="src warn">Names a source but gives no link: ${esc(x.src.named.join(", "))}. Please check the claim, and suggest a link if you know one.</p>`
      : x.src.factual ? '<p class="src warn">Makes a factual claim with no source given. Please check it, and suggest a source if you know one.</p>' : "";
    const prev = x.prev.length ? `<div class="prev"><b>Earlier review notes:</b><ul>${x.prev.map((e) => `<li>${esc(e.reviewedAt)} ${esc(e.reviewer)}: ${esc(e.decision)}${e.comment ? " — " + esc(e.comment) : ""}${e.version !== u.version ? " (on an earlier version)" : ""}</li>`).join("")}</ul></div>` : "";
    return `${head}<section class="item" id="i${i}" data-id="${esc(u.ref)}" data-roles="${esc(u.roles.join(" "))}">
<div class="meta"><code>${esc(u.ref)}</code><span class="tag st-${esc(u.status)}">${esc(u.status.replace("_", " "))}</span>${tags}<span>${esc(x.v.shows)}</span><span style="margin-left:auto">version ${esc(u.version)}</span></div>
<div class="body"><div>${viewHtml(x.v)}${src}${prev}</div><div class="decide">
<fieldset><legend><b>Your decision</b></legend><label><input type="radio" name="d${i}" value="approve"> Approve</label><label><input type="radio" name="d${i}" value="change"> Change needed</label><label><input type="radio" name="d${i}" value="reject"> Reject (remove or rewrite)</label></fieldset>
<label>Comment <textarea name="c${i}" placeholder="What is wrong, and what it should say"></textarea></label>
<label>Suggested source (optional) <input type="text" name="s${i}" placeholder="https://…"></label></div></div></section>`;
  }).join("\n");
  const data = JSON.stringify(rows.map((x) => x.csv)).replace(/</g, "\\u003c");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Review pack ${esc(pack.n)}: ${esc(pack.title)}</title><style>${CSS}</style></head><body><main>
<p class="lede">Pawprentice content review · pack ${esc(pack.n)} of ${meta.packs} · made ${esc(meta.generated)}${meta.version ? " from version " + esc(meta.version) : ""}</p>
<h1>${esc(pack.title)}</h1>
<div class="box"><p>${rows.length} items. ${roleCounts.map(([r, n]) => `${esc(ROLES[r])}: ${n}`).join(" · ")}. ${blocking} must be approved before launch (marked <span class="tag block">Blocks launch</span>).</p>
<p>Each item is shown as it appears in the app, with the right answer and explanation where there is one. Review the items tagged with your role; the reviewer guide says what to check and what “approve” means. Decide on each item here, then press <b>Download my review</b> and email the file back. Your answers are kept in this browser until you download them, also if we send you a newer copy of this pack (answers on items whose wording changed are cleared). You can also fill in the matching sheet (<code>${esc(pack.file)}.csv</code>) instead.</p></div>
<div class="box who"><label>Your name <input id="who-name" autocomplete="name"></label><label>Your role <select id="who-role"><option value="">Choose…</option>${Object.entries(ROLES).map(([r, n]) => `<option value="${r}">${esc(n)}</option>`).join("")}</select></label>
<label><input type="checkbox" id="mine"> Only items for my role</label> <span id="count"></span> <button class="main" id="dl">Download my review</button></div>
${items}
<script type="application/json" id="rows">${data}</script>
<script>
(function(){
var KEY="trialrun-review:${esc(pack.id)}", COLS=${JSON.stringify(meta.columns)};
var rows=JSON.parse(document.getElementById("rows").textContent), st={};
try{st=JSON.parse(localStorage.getItem(KEY)||"{}")}catch(e){}
st.who=st.who||{};st.d=st.d||{};
var $=function(s){return document.querySelector(s)};
var items=[].slice.call(document.querySelectorAll(".item"));
$("#who-name").value=st.who.name||"";$("#who-role").value=st.who.role||"";$("#mine").checked=!!st.who.mine;
function k(r){return r.id+"|"+r.version}
items.forEach(function(el,i){var d=st.d[k(rows[i])]||{};
  if(d.decision){var r=el.querySelector('input[value="'+d.decision+'"]');if(r)r.checked=true}
  el.querySelector("textarea").value=d.comment||"";el.querySelector("input[type=text]").value=d.source||"";});
function save(){try{localStorage.setItem(KEY,JSON.stringify(st))}catch(e){}}
function sync(){var role=st.who.role,n=0,done=0;items.forEach(function(el,i){var mine=!role||el.dataset.roles.split(" ").indexOf(role)>=0;
  el.classList.toggle("hide",!!st.who.mine&&!mine);var d=st.d[k(rows[i])];var has=!!(d&&d.decision);el.classList.toggle("done",has);if(mine){n++;if(has)done++}});
  $("#count").textContent=done+" of "+n+" decided"+(role?" for your role":"");}
document.addEventListener("input",function(e){var el=e.target.closest(".item");
  if(!el){st.who={name:$("#who-name").value,role:$("#who-role").value,mine:$("#mine").checked};save();return sync();}
  var i=items.indexOf(el),id=k(rows[i]),c=el.querySelector('input[type=radio]:checked');
  st.d[id]={decision:c?c.value:"",comment:el.querySelector("textarea").value,source:el.querySelector("input[type=text]").value};save();sync();});
document.addEventListener("change",function(e){if(e.target.type==="radio"||e.target.type==="checkbox"||e.target.tagName==="SELECT")e.target.dispatchEvent(new Event("input",{bubbles:true}));});
function cell(v){v=v==null?"":String(v);return /[",\\r\\n;]/.test(v)||/^\\s|\\s$/.test(v)?'"'+v.replace(/"/g,'""')+'"':v}
$("#dl").addEventListener("click",function(){
  if(!st.who.name||!st.who.role){alert("Please fill in your name and role first.");return}
  var miss=[];rows.forEach(function(r){var d=st.d[k(r)];if(d&&(d.decision==="change"||d.decision==="reject")&&!d.comment.trim())miss.push(r.id)});
  if(miss.length){alert("Please add a comment to every item you marked Change or Reject ("+miss.length+" left).");return}
  var today=new Date().toISOString().slice(0,10),out=[COLS.join(",")];
  rows.forEach(function(r){var d=st.d[k(r)]||{},o=Object.assign({},r,{decision:d.decision||"",comment:d.comment||"",suggested_source:d.source||""});
    if(o.decision||o.comment){o.reviewer_name=st.who.name;o.reviewer_role=st.who.role;o.review_date=today}
    out.push(COLS.map(function(c){return cell(o[c])}).join(","))});
  var blob=new Blob(["\\ufeff"+out.join("\\r\\n")+"\\r\\n"],{type:"text/csv;charset=utf-8"}),a=document.createElement("a");
  a.href=URL.createObjectURL(blob);a.download="${esc(pack.file)}-"+st.who.role+"-"+today+".csv";document.body.appendChild(a);a.click();a.remove();});
sync();
})();
</script></main></body></html>`;
}

/* ---------- Index page and the guide ---------- */
export function indexHtml(meta) {
  const { ROLES, packs, hoursBy, counts, generated, version } = meta;
  const roles = Object.keys(ROLES);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Pawprentice content review packs</title><style>${CSS}</style></head><body><main>
<p class="lede">Made ${esc(generated)}${version ? " from version " + esc(version) : ""}</p><h1>Pawprentice content review packs</h1>
<div class="box"><p>Start with the <a href="reviewer-guide.html">reviewer guide</a>. Then open the packs for your role below. Each pack shows the items as they appear in the app; decide on each item in the pack and press <b>Download my review</b>, or fill in the matching sheet. Email the file back.</p></div>
<h2>Packs</h2><table><tr><th>Pack</th><th>Items</th>${roles.map((r) => `<th>${esc(ROLES[r])}</th>`).join("")}<th>Blocks launch</th><th>Sheet</th></tr>
${packs.map((p) => `<tr><td><a href="packs/${esc(p.file)}.html">${esc(p.n)}. ${esc(p.title)}</a></td><td class="n">${p.count}</td>${roles.map((r) => `<td class="n">${p.roles[r] || ""}</td>`).join("")}<td class="n">${p.blocking}</td><td><a href="sheets/${esc(p.file)}.csv">${esc(p.file)}.csv</a></td></tr>`).join("\n")}
<tr><th>All packs</th><th class="n">${counts.total}</th>${roles.map((r) => `<th class="n">${counts.roles[r] || 0}</th>`).join("")}<th class="n">${counts.blocking}</th><th></th></tr></table>
<h2>One sheet per reviewer</h2><p>Every row for one role, across all packs: ${roles.filter((r) => counts.roles[r]).map((r) => `<a href="sheets/for-${r}.csv">for-${r}.csv</a>`).join(" · ")}</p>
<h2>Estimated hours</h2><table><tr><th>Reviewer</th><th>Items</th><th>Packs</th><th>Estimated hours</th></tr>${roles.filter((r) => counts.roles[r]).map((r) => `<tr><td>${esc(ROLES[r])}</td><td class="n">${counts.roles[r]}</td><td class="n">${hoursBy[r].packs}</td><td class="n">${hoursBy[r].hours}</td></tr>`).join("")}</table>
<p class="lede">Also here: <a href="sources-report.html">the sources report</a> (every source the content cites, and claims with no source).</p>
</main></body></html>`;
}

/* A small Markdown to HTML for the reviewer guide: headings, paragraphs, lists, tables, bold, italics, code, links. */
export function markdown(md, title) {
  const inline = (s) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*([^*]+)\*/g, "$1<i>$2</i>").replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  const out = []; let list = null, para = [], table = null;
  const flush = () => { if (para.length) out.push("<p>" + inline(para.join(" ")) + "</p>"); para = []; if (list) { out.push(`</${list}>`); list = null; } if (table) { out.push("<table>" + table.join("") + "</table>"); table = null; } };
  for (const line of md.split(/\r?\n/)) {
    let m;
    if (!line.trim()) { flush(); continue; }
    if ((m = /^(#{1,4})\s+(.*)$/.exec(line))) { flush(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); continue; }
    if (/^\|/.test(line)) { if (para.length || list) flush(); if (/^\|[\s:|-]+\|$/.test(line)) continue; const cells = line.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()); table = table || []; table.push("<tr>" + cells.map((c) => (table.length ? `<td>${inline(c)}</td>` : `<th>${inline(c)}</th>`)).join("") + "</tr>"); continue; }
    if ((m = /^\s*([-*]|\d+\.)\s+(.*)$/.exec(line))) { const kind = /\d/.test(m[1]) ? "ol" : "ul"; if (para.length || table) flush(); if (list !== kind) { if (list) out.push(`</${list}>`); out.push(`<${kind}>`); list = kind; } out.push(`<li>${inline(m[2])}</li>`); continue; }
    if (list && /^\s{2,}/.test(line)) { out[out.length - 1] = out[out.length - 1].replace(/<\/li>$/, " " + inline(line.trim()) + "</li>"); continue; }
    if (list || table) flush();
    para.push(line.trim());
  }
  flush();
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body><main>${out.join("\n")}</main></body></html>`;
}

export function sourcesHtml(rep, generated) {
  const list = (refs) => refs.map((r) => `<code>${esc(r)}</code>`).join(" ");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Pawprentice: sources report</title><style>${CSS}</style></head><body><main>
<p class="lede">Made ${esc(generated)}</p><h1>Sources report</h1>
<div class="box"><p>${rep.total} items. ${rep.withLinks} cite a source link. ${rep.factual} make a factual claim (figures, dates, the law, studies, what is toxic). ${rep.namedOnly.length} name a source in the text without a link. ${rep.unsourced.length} make a factual claim and name no source at all.</p></div>
<h2>Source links cited in the content (${rep.urls.length})</h2>${rep.urls.length ? `<table><tr><th>Link</th><th>Used by</th></tr>${rep.urls.map((x) => `<tr><td><a href="${esc(x.url)}">${esc(x.title || x.url)}</a><br><small>${esc(x.url)}</small></td><td>${list(x.refs)}</td></tr>`).join("")}</table>` : "<p>None yet. Content items can cite sources in a <code>sources</code> field; reviewers can suggest them in the sheet.</p>"}
<h2>Sources named in the text (${rep.named.length})</h2><table><tr><th>Source</th><th>Items</th></tr>${rep.named.map((x) => `<tr><td>${esc(x.name)}</td><td>${list(x.refs)}</td></tr>`).join("")}</table>
<h2>Factual claims with no source (${rep.unsourced.length})</h2><table><tr><th>Item</th><th>Text</th></tr>${rep.unsourced.map((x) => `<tr><td><code>${esc(x.u.ref)}</code></td><td>${esc(x.text)}</td></tr>`).join("")}</table>
<h2>Links shown in the app: Local help (${rep.appLinks.length})</h2><p>From <code>www/data/local-links.json</code>. Open each one and check it is the right, official page.</p><table><tr><th>Link</th><th>Type</th><th>Used for</th></tr>${rep.appLinks.map((x) => `<tr><td><a href="${esc(x.url)}">${esc(x.name)}</a> (${esc(x.by)})<br><small>${esc(x.url)}</small></td><td>${esc(x.type)}</td><td>${esc(x.used.join("; "))}</td></tr>`).join("")}</table>
</main></body></html>`;
}
