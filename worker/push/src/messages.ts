/* The reminder's wording. English only for now, from the same content as the app: the moment's label from
   www/content/en/live-schedule.json (the puppy's routine) or cat-live-schedule.json (the kitten's: litter checks,
   play, the bedtime game, the first vet visit and the night of zoomies; migration 0021), the product name from
   www/brand.json, and sentences that match the app's own reminders (trial.reminders.* in strings.json and live.* in
   strings-live.json). */
import brand from "../../../www/brand.json";
import catSchedule from "../../../www/content/en/cat-live-schedule.json";
import schedule from "../../../www/content/en/live-schedule.json";
import type { Ping } from "./plan";

export interface Message {
  title: string; body: string; tag: string; url: string; ttl: number;
  /** The app's screen to open when the reminder is tapped (features/notify, ntRouteTo), and its category. */
  route?: string; cat?: string;
}

const LABELS: Record<string, string> = {}, CAT_LABELS: Record<string, string> = {};
for (const it of (schedule as { items: { id: string; label: string }[] }).items) LABELS[it.id] = it.label;
for (const it of (catSchedule as { items: { id: string; label: string }[] }).items) CAT_LABELS[it.id] = it.label;
/* Kinds of moment only the kitten's routine has. Its meals share the puppy's keys (breakfast, lunch, dinner). */
const KITTEN_KINDS = new Set(["litter", "play", "bedtime", "vet"]);

/** "2026-12-14-breakfast" -> "breakfast". */
export const momentKey = (id: string) => id.replace(/^\d{4}-\d{2}-\d{2}-/, "");

/** A moment of the kitten's routine (a kind only kittens have, or a key only the kitten's routine has). */
export function isKitten(momentId: string, kind: string): boolean {
  const k = momentKey(momentId);
  return KITTEN_KINDS.has(kind) || (!(k in LABELS) && k in CAT_LABELS);
}

export function label(momentId: string, kind: string): string {
  const k = momentKey(momentId);
  if (isKitten(momentId, kind)) return CAT_LABELS[k] || "";
  return LABELS[k] || LABELS[kind] || "";
}

export function compose(p: Ping): Message {
  const name = (brand as { name: string }).name;
  const what = label(p.moment_id, p.kind);
  /* As the app's own reminders: the puppy's night trip says why; the kitten's night of zoomies needs no reason. */
  const night = p.kind === "night" && !isKitten(p.moment_id, p.kind) ? "The puppy is awake and crying. " : "";
  let body: string;
  if (p.stage === "duty") body = `Your turn. ${night}You have ${p.left} minutes.`;
  else if (p.has_duty && p.duty_name) body = `${p.duty_name}’s turn, and it is not done yet. ${night}${p.left} minutes left.`;
  else if (p.has_duty) body = `Not done yet. ${night}${p.left} minutes left.`;
  else body = `Nobody is on duty for this. ${night}${p.left} minutes left.`;
  return {
    title: what ? `${name}: ${what}` : name,
    body,
    tag: "trialrun-" + p.moment_id,
    url: "./#trial",
    route: "trial",
    cat: p.cat,
    /* No use after the window closes. */
    ttl: p.left * 60
  };
}
