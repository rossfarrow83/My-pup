/* "Puppy's here" companion (companion flag; docs/companion.md): the records, kept on this device.

   One animal's record at a time, under its own key (trialrun.companion.v1), apart from the course's progress
   (trialrun.v1), so starting the course again never touches it and Download my data picks it up as it is:
     pet       { id, species: "dog" | "cat", name, born: "YYYY-MM-DD" | "", ageWeeks (estimated age on arrival, when
                 the date of birth is not known) | null, arrived: "YYYY-MM-DD", household (shared with, when signed in)
                 | null, upd (ms) }
     entries   [{ id, kind, at (ms), data, upd (ms), del, mine }]: toilet trips, sleep, meals, weights, checklist ticks
                 and the dates the person enters. Shapes in cleanData() below; the server keeps the same keys
                 (companion_data_ok in supabase/migrations/0023_companion.sql).
     sync      what still has to go to the account (features/companion/sync.js), when accounts are on.
     rem       the reminder settings for the dates (features/companion/dates.js).
     gone      [{ id, at (ms) }]: entries taken off this device altogether (removed before the account had them, or
               once the account has the removal), for 60 days, so another tab's copy does not bring them back.
   Everything read from storage or from the server goes through cleanPet / cleanEntry first.
   Records only: nothing here works out a schedule, a dose or what anything means for the animal's health. */
import { onOtherTab, parseRaw, same, unionById, unionOf } from "../../core/tabs.js";
import { pad2, ymd } from "../../core/util.js";

export const CKEY = "trialrun.companion.v1";
export const KINDS = ["toilet", "sleep", "meal", "weight", "social", "date"];
export const DATE_TYPES = ["vaccination", "worming", "flea", "vet", "microchip", "insurance", "other"];
export const REMIND = ["day", "before", "none"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 864e5;

const DEF = () => ({ v: 1, pet: null, entries: [], sync: { dirty: [], petDirty: false, cursor: null, onServer: false, mine: true, gone: false },
  rem: { native: "off", web: "off", inexact: false, seen: [] }, gone: [] });
const GONE_MAX = 500;

export function newId() {
  try { if (crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID(); } catch (e) { /* older browser */ }
  const b = new Uint8Array(16);
  try { crypto.getRandomValues(b); } catch (e) { for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256); }
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
}

/* ---------- Cleaning (storage and the server are both untrusted) ---------- */
const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const okYmd = (v) => typeof v === "string" && YMD.test(v) && !isNaN(Date.parse(v + "T12:00:00"));
const okMs = (v) => typeof v === "number" && isFinite(v) && v > 946684800000 && v < 4102444800000;
export function cleanPet(p) {
  if (!p || typeof p !== "object" || !UUID.test(String(p.id || ""))) return null;
  const arrived = okYmd(p.arrived) ? p.arrived : null; if (!arrived) return null;
  const born = okYmd(p.born) && p.born <= arrived ? p.born : "";
  const w = Number.isInteger(p.ageWeeks) && p.ageWeeks >= 0 && p.ageWeeks <= 520 ? p.ageWeeks : null;
  return { id: p.id, species: p.species === "cat" ? "cat" : "dog", name: str(p.name, 40), born, ageWeeks: born ? null : w, arrived,
    household: UUID.test(String(p.household || "")) ? p.household : null, upd: okMs(p.upd) ? p.upd : Date.now() };
}
const pick = (v, list) => (list.includes(v) ? v : null);
export function cleanData(kind, d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) d = {};
  const o = {}, note = str(d.note, 300);
  switch (kind) {
    case "toilet": { const what = pick(d.what, ["wee", "poo"]), place = pick(d.place, ["outside", "inside", "tray", "elsewhere"]); if (!what || !place) return null;
      Object.assign(o, { what, place, ok: d.ok === true }); break; }
    case "sleep": { const type = pick(d.type, ["nap", "night", "waking"]); if (!type) return null; o.type = type; if (type !== "waking") o.end = okMs(d.end) ? d.end : null; break; }
    case "meal": { const ate = pick(d.ate, ["all", "some", "none"]); if (!ate) return null; o.ate = ate; break; }
    case "weight": { const kg = Number(d.kg); if (!(isFinite(kg) && kg > 0 && kg <= 150)) return null; o.kg = Math.round(kg * 100) / 100; break; }
    case "social": { const item = str(d.item, 60); if (!/^[a-z0-9-]+$/.test(item)) return null; o.item = item; break; }
    case "date": { const type = pick(d.type, DATE_TYPES); if (!type || !okYmd(d.on)) return null;
      Object.assign(o, { type, label: str(d.label, 60), on: d.on, time: /^([01]\d|2[0-3]):[0-5]\d$/.test(d.time || "") ? d.time : "", remind: pick(d.remind, REMIND) || "none", done: d.done === true }); break; }
    default: return null;
  }
  if (note) o.note = note;
  return o;
}
export function cleanEntry(e) {
  if (!e || typeof e !== "object" || !UUID.test(String(e.id || "")) || !KINDS.includes(e.kind) || !okMs(e.at)) return null;
  const upd = okMs(e.upd) ? e.upd : e.at;
  if (e.del === true) return { id: e.id, kind: e.kind, at: e.at, data: {}, upd, del: true, mine: e.mine !== false };
  const data = cleanData(e.kind, e.data); if (!data) return null;
  return { id: e.id, kind: e.kind, at: e.at, data, upd, del: false, mine: e.mine !== false };
}
function clean(d) {
  const o = DEF();
  if (!d || typeof d !== "object" || d.v !== 1) return o;
  o.pet = cleanPet(d.pet);
  if (o.pet && Array.isArray(d.entries)) {
    const seen = new Set(), old = Date.now() - 60 * DAY;
    for (const e of d.entries) { const c = cleanEntry(e); if (c && !seen.has(c.id) && !(c.del && c.upd < old)) { seen.add(c.id); o.entries.push(c); } }
  }
  const s = d.sync || {};
  o.sync = { dirty: Array.isArray(s.dirty) ? s.dirty.filter((x) => UUID.test(String(x))) : [], petDirty: s.petDirty === true, cursor: typeof s.cursor === "string" && !isNaN(Date.parse(s.cursor)) ? s.cursor : null,
    onServer: s.onServer === true, mine: s.mine !== false, gone: s.gone === true };
  const r = d.rem || {}, st = (v) => (["on", "off", "denied"].includes(v) ? v : "off");
  o.rem = { native: st(r.native), web: st(r.web), inexact: r.inexact === true, seen: Array.isArray(r.seen) ? r.seen.filter((x) => typeof x === "string").slice(-200) : [] };
  const since = Date.now() - 60 * DAY;
  o.gone = Array.isArray(d.gone) ? d.gone.filter((g) => g && UUID.test(String(g.id)) && okMs(g.at) && g.at > since).map((g) => ({ id: g.id, at: g.at })).slice(-GONE_MAX) : [];
  return o;
}

/* ---------- The record on this device ---------- */
function load() { try { return clean(JSON.parse(localStorage.getItem(CKEY) || "null")); } catch (e) { return DEF(); } }
export let D = load();
/* Called after every change: sync.js pushes it to the account, views re-render. */
export const LISTEN = [];
export function store() { try { localStorage.setItem(CKEY, JSON.stringify(D)); } catch (e) { /* storage full or blocked: carry on in memory */ } }
function changed() { store(); for (const fn of LISTEN) { try { fn(); } catch (e) { /* a listener must not break logging */ } } }
/* Replaces everything (sync.js, when adopting a household's record; tests). */
export function setD(v) { D = clean(v); store(); }
export const pet = () => D.pet;
export const species = () => (D.pet ? D.pet.species : "dog");

export function savePet(p) {
  const next = cleanPet(Object.assign({}, D.pet || { id: newId() }, p, { upd: Date.now() }));
  if (!next) return null;
  D.pet = next; D.sync.petDirty = true; changed();
  return next;
}
/* Deletes the record from this device (sync.js deletes the account's copy first, when there is one). */
export function forget() { D = DEF(); try { localStorage.removeItem(CKEY); } catch (e) { /* nothing stored */ } for (const fn of LISTEN) { try { fn(); } catch (e) { /* ignore */ } } }

const dirty = (id) => { if (!D.sync.dirty.includes(id)) D.sync.dirty.push(id); };
export function addEntry(kind, data, at = Date.now()) {
  if (!D.pet) return null;
  const e = cleanEntry({ id: newId(), kind, at, data, upd: Date.now() });
  if (!e) return null;
  D.entries.push(e); dirty(e.id); changed();
  return e;
}
export function updateEntry(id, data, at) {
  const e = D.entries.find((x) => x.id === id && !x.del); if (!e) return null;
  const c = cleanEntry({ id, kind: e.kind, at: at == null ? e.at : at, data: Object.assign({}, e.data, data), upd: Date.now(), mine: e.mine });
  if (!c) return null;
  Object.assign(e, c); dirty(id); changed();
  return e;
}
/* A removed entry stays as an empty tombstone until the account has it (so other phones learn it went). */
export function removeEntry(id) {
  const i = D.entries.findIndex((x) => x.id === id); if (i < 0) return;
  if (D.sync.onServer) { Object.assign(D.entries[i], { data: {}, del: true, upd: Date.now() }); dirty(id); }
  else { D.entries.splice(i, 1); D.sync.dirty = D.sync.dirty.filter((x) => x !== id); noteGone([id]); }
  changed();
}
/* Entries taken off this device altogether (sync.js, once the account has their removal): remembered for a while, so
   another tab's copy does not bring them back. */
export function noteGone(ids) {
  const now = Date.now(), had = new Set(D.gone.map((g) => g.id));
  for (const id of ids) if (!had.has(id)) { D.gone.push({ id, at: now }); had.add(id); }
  if (D.gone.length > GONE_MAX) D.gone.splice(0, D.gone.length - GONE_MAX);
}

/* ---------- Another tab or window saved the record (core/tabs.js) ----------
   The same animal: entries are the union of both by id, the more recently changed copy of each winning (removals
   included), less those taken off either device; the record's details, the newer; what still has to go to the
   account, both tabs' (an entry only while the copy kept is this tab's). Another animal: the newer record. Deleted
   in the other tab: deleted here too. What this tab adds to the other's copy is saved, so the other tab gets it. */
export function takeOtherTab(raw) {
  if (raw == null) { D = DEF(); return true; }
  const d = parseRaw(raw);
  if (d === undefined) return false;
  const th = clean(d), mi = D;
  if (!mi.pet || (th.pet && th.pet.id !== mi.pet.id && th.pet.upd >= mi.pet.upd)) { D = th; return true; }
  if (!th.pet || th.pet.id !== mi.pet.id) { store(); return false; }   /* ours is the one to keep: the other tab takes it */
  const gone = new Set([...th.gone, ...mi.gone].map((g) => g.id));
  const ours = new Set();
  const entries = unionById(th.entries, mi.entries, { gone, keep: (a, b) => { if (b.upd > a.upd) { ours.add(b.id); return b; } return a; } });
  const inTheirs = new Set(th.entries.map((e) => e.id));
  for (const e of entries) if (!inTheirs.has(e.id)) ours.add(e.id);
  const petOurs = mi.pet.upd > th.pet.upd;
  const next = {
    v: 1, pet: petOurs ? mi.pet : th.pet, entries,
    sync: Object.assign({}, th.sync, {
      dirty: unionOf(th.sync.dirty, mi.sync.dirty.filter((id) => ours.has(id))).filter((id) => !gone.has(id)),
      petDirty: th.sync.petDirty || (petOurs && mi.sync.petDirty),
      cursor: [th.sync.cursor, mi.sync.cursor].filter(Boolean).sort((a, b) => Date.parse(a) - Date.parse(b)).pop() || null,
      onServer: th.sync.onServer || mi.sync.onServer
    }),
    rem: Object.assign({}, th.rem, { seen: unionOf(th.rem.seen, mi.rem.seen).slice(-200) }),
    gone: unionById(th.gone, mi.gone).slice(-GONE_MAX)
  };
  D = next;
  if (!same(next, th)) store();
  return true;
}
onOtherTab(CKEY, takeOtherTab);
/* The entries of one kind (or all), not removed, oldest first. */
export const entries = (kind) => D.entries.filter((e) => !e.del && (!kind || e.kind === kind)).sort((a, b) => a.at - b.at);
export const inRange = (list, from, to) => list.filter((e) => e.at >= from && e.at < to);

/* ---------- Dates and age ---------- */
export const dayStart = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const msOf = (on, time) => { const [y, m, d] = on.split("-").map(Number); const [h, mi] = (time || "00:00").split(":").map(Number); return new Date(y, m - 1, d, h, mi).getTime(); };
const days = (a, b) => Math.round((dayStart(msOf(b)) - dayStart(msOf(a))) / DAY);
/* Age in days on a given day (ms), from the date of birth or the estimated age on arrival; null when neither is known. */
export function petDays(at = Date.now()) {
  const p = D.pet; if (!p) return null;
  const on = ymd(new Date(at));
  if (p.born) return days(p.born, on);
  if (p.ageWeeks != null) return p.ageWeeks * 7 + days(p.arrived, on);
  return null;
}
export const petWeeks = (at) => { const d = petDays(at); return d == null ? null : Math.floor(d / 7); };
export const daysHome = (at = Date.now()) => (D.pet ? days(D.pet.arrived, ymd(new Date(at))) : 0);
export const clock = (ms) => { const d = new Date(ms); return pad2(d.getHours()) + ":" + pad2(d.getMinutes()); };
/* The open sleep (fell asleep, not yet woken), if one was started in the last 18 hours. */
export function openSleep(now = Date.now()) {
  const s = entries("sleep").filter((e) => e.data.type !== "waking" && e.data.end == null && e.at <= now && now - e.at < 18 * 36e5);
  return s.length ? s[s.length - 1] : null;
}
