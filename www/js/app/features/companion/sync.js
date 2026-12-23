/* "Puppy's here" companion: the account's copy (companion flag; accounts on; docs/companion.md, "Data and privacy").

   On the device by default. Signed in, the record also goes to the account (supabase/migrations/0023_companion.sql,
   TRCloud.companion* in js/cloud.js): the record's details when they change, then every entry changed on this device
   (in batches of 200), then whatever changed on the account since the last time (other phones, household members).
   The later change of an entry wins, on both sides. It runs a few seconds after a change, when the app starts or comes
   back to the front, and when the connection comes back. Without accounts, or signed out, nothing here does anything.

   Household: the owner can share the record with their household (one household); its members then see it and add to
   it. A phone with no record of its own adopts the first record the account can see (its own first, then a shared
   one). A phone that already has a record keeps it, and the other records stay on the account. */
import { t } from "../../core/i18n.js";
import { onBoot } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { acct, cloudOn } from "../account.js";
import { D, LISTEN, cleanEntry, cleanPet, forget, noteGone, setD, store, newId } from "./store.js";

export const SYNC = { busy: false, msg: "", last: 0, timer: null, others: [] };
const OVERLAP = 5 * 60000;   // pull a little before the last cursor: a change saved while we pulled is not missed
export const canSync = () => !!(cloudOn() && window.TRCloud && TRCloud.user() && typeof TRCloud.companionPull === "function");
const rerender = () => { if (/^companion/.test(S.view)) render(); };
export const errText = (r) => {
  const c = r && r.error && r.error.code;
  return c && window.TRCloud && (TRCloud.COMPANION_CODES || []).includes(c) ? t("companion.error." + c) : (r && r.error && r.error.message) || "";
};

const petPayload = (p) => ({ id: p.id, species: p.species, name: p.name, born: p.born || null, age_weeks: p.ageWeeks, arrived: p.arrived, household: p.household, updated: p.upd });
const entryPayload = (e) => ({ id: e.id, kind: e.kind, at: e.at, data: e.data, deleted: e.del, updated: e.upd });
function fromServerPet(x) { return cleanPet({ id: x.id, species: x.species, name: x.name, born: x.born || "", ageWeeks: x.age_weeks == null ? null : x.age_weeks, arrived: x.arrived, household: x.household_id, upd: x.updated }); }
function fromServerEntry(x) { return cleanEntry({ id: x.id, kind: x.kind, at: x.at, data: x.data, upd: x.updated, del: x.deleted === true, mine: x.mine !== false }); }

/* Brings the account's changes into the record on this device; the later change of each entry wins. */
function merge(list) {
  const byId = new Map(D.entries.map((e) => [e.id, e]));
  let n = 0;
  for (const x of list) {
    if (!D.pet || x.pet !== D.pet.id) continue;
    const e = fromServerEntry(x); if (!e) continue;
    const mine = byId.get(e.id);
    if (!mine) { D.entries.push(e); byId.set(e.id, e); n++; continue; }
    if (D.sync.dirty.includes(e.id) && mine.upd > e.upd) continue;   // ours is newer and still to go
    if (e.upd >= mine.upd || e.del) { Object.assign(mine, e); D.sync.dirty = D.sync.dirty.filter((id) => id !== e.id); n++; }
  }
  return n;
}

export async function syncNow() {
  if (!canSync() || SYNC.busy || D.sync.gone) return { ok: true, skipped: true };
  SYNC.busy = true;
  let changed = false;
  try {
    /* 1. The record's details, and the first upload of a record made before signing in. */
    if (D.pet && (D.sync.petDirty || !D.sync.onServer)) {
      const r = await TRCloud.companionSavePet(petPayload(D.pet));
      if (!r.ok) { SYNC.msg = errText(r); return r; }
      const first = !D.sync.onServer;
      D.sync.petDirty = false; D.sync.onServer = true; D.sync.mine = r.data ? r.data.mine !== false : true;
      if (r.data && "household_id" in r.data) D.pet.household = r.data.household_id || null;
      if (first) for (const e of D.entries) if (!D.sync.dirty.includes(e.id)) D.sync.dirty.push(e.id);
      store();
    }
    /* 2. Entries changed here. */
    while (D.pet && D.sync.dirty.length) {
      const ids = D.sync.dirty.slice(0, 200), list = ids.map((id) => D.entries.find((e) => e.id === id)).filter(Boolean);
      if (list.length) { const r = await TRCloud.companionPush(D.pet.id, list.map(entryPayload)); if (!r.ok) { SYNC.msg = errText(r); return r; } }
      D.sync.dirty = D.sync.dirty.filter((id) => !ids.includes(id));
      noteGone(D.entries.filter((e) => e.del && ids.includes(e.id)).map((e) => e.id));   // for another tab's copy (store.js)
      D.entries = D.entries.filter((e) => !(e.del && ids.includes(e.id)));   // the account has the removal now
      store();
    }
    /* 3. What changed on the account. */
    for (let round = 0; round < 20; round++) {
      const since = D.sync.cursor ? new Date(Date.parse(D.sync.cursor) - OVERLAP).toISOString() : null;
      const r = await TRCloud.companionPull(since);
      if (!r.ok) { SYNC.msg = errText(r); return r; }
      const data = r.data || {}, pets = Array.isArray(data.pets) ? data.pets : [];
      if (!D.pet) {
        /* No record here: take the account's (its own first, then one shared by the household). */
        const pick = pets.find((p) => p.mine) || pets[0];
        const p = pick && fromServerPet(pick);
        if (p) { setD({ v: 1, pet: p, entries: [], sync: { dirty: [], petDirty: false, cursor: null, onServer: true, mine: pick.mine !== false }, rem: D.rem }); changed = true; round = -1; continue; }
      } else {
        const here = pets.find((p) => p.id === D.pet.id);
        if (!here && D.sync.onServer) { D.sync.gone = true; store(); changed = true; break; }   // deleted, or no longer shared with us
        if (here) {
          const p = fromServerPet(here);
          D.sync.mine = here.mine !== false;
          if (p && !D.sync.petDirty && p.upd >= D.pet.upd) { D.pet = p; changed = true; }
          else if (p) D.pet.household = p.household;
        }
      }
      SYNC.others = pets.filter((p) => !D.pet || p.id !== D.pet.id).map((p) => ({ id: p.id, name: p.name, mine: p.mine !== false }));
      if (merge(Array.isArray(data.entries) ? data.entries : [])) changed = true;
      if (typeof data.now === "string") D.sync.cursor = data.now;
      store();
      if (!data.more) break;
    }
    SYNC.msg = ""; SYNC.last = Date.now();
    return { ok: true };
  } finally {
    SYNC.busy = false;
    if (changed) rerender();
  }
}
export function syncSoon(ms = 3000) { if (!canSync()) return; clearTimeout(SYNC.timer); SYNC.timer = setTimeout(() => { syncNow(); }, ms); }

/* Share the record with the household this account belongs to, or stop (the owner only). */
export async function setShared(on) {
  if (!D.pet || !canSync()) return;
  const h = acct.house; if (on && !(h && h.id)) return;
  D.pet.household = on ? h.id : null; D.pet.upd = Date.now(); D.sync.petDirty = true; store();
  return syncNow();
}
/* Deletes the record: the account's copy first (the owner's), then this device's. A member's phone only forgets it. */
export async function deleteRecord() {
  if (D.pet && D.sync.onServer && D.sync.mine && !D.sync.gone) {
    if (!canSync()) return { ok: false, error: { code: "signed_out", message: t("companion.sync.sign_in_to_delete") } };
    const r = await TRCloud.companionDeletePet(D.pet.id);
    if (!r.ok) return Object.assign(r, { error: Object.assign({}, r.error, { message: errText(r) }) });
  }
  forget();
  return { ok: true };
}
/* After "no longer shared with you": keep this phone's copy as a record of its own (a new id, uploaded afresh). */
export function keepAsMine() {
  if (!D.pet) return;
  /* Entries get new ids too: the old ones belong to the other record on the account. */
  setD(Object.assign({}, D, { pet: Object.assign({}, D.pet, { id: newId(), household: null, upd: Date.now() }),
    entries: D.entries.filter((e) => !e.del).map((e) => Object.assign({}, e, { id: newId(), mine: true, upd: Date.now() })),
    sync: { dirty: [], petDirty: true, cursor: null, onServer: false, mine: true, gone: false } }));
  syncSoon(10);
}

LISTEN.push(() => syncSoon());
onBoot(() => {
  if (!cloudOn() || !window.TRCloud) return;
  TRCloud.onChange((u) => { if (u) syncSoon(500); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") syncSoon(500); });
  window.addEventListener("online", () => syncSoon(500));
  syncSoon(1500);
});
