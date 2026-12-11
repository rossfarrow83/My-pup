/* The reminder's wording. English only for now, from the same content as the app: the moment's label from
   www/content/en/live-schedule.json, the product name from www/brand.json, and sentences that match the app's own
   reminders (trial.reminders.* in strings.json and live.* in strings-live.json). */
import brand from "../../../www/brand.json";
import schedule from "../../../www/content/en/live-schedule.json";
import type { Ping } from "./plan";

export interface Message { title: string; body: string; tag: string; url: string; ttl: number }

const LABELS: Record<string, string> = {};
for (const it of (schedule as { items: { id: string; label: string }[] }).items) LABELS[it.id] = it.label;

/** "2026-12-14-breakfast" -> "breakfast". */
export const momentKey = (id: string) => id.replace(/^\d{4}-\d{2}-\d{2}-/, "");

export function label(momentId: string, kind: string): string {
  return LABELS[momentKey(momentId)] || LABELS[kind] || "";
}

export function compose(p: Ping): Message {
  const name = (brand as { name: string }).name;
  const what = label(p.moment_id, p.kind);
  const night = p.kind === "night" ? "The puppy is awake and crying. " : "";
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
    /* No use after the window closes. */
    ttl: p.left * 60
  };
}
