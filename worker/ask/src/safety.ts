/* Safety flag handling.
   The model sets the flag on the last line of its answer ("SAFETY: ok|vet|emergency"). As a backstop that does
   not depend on the model, the question itself is also checked against a short list of emergency and symptom
   phrases. The final flag is the more serious of the two: the backstop can raise the flag, never lower it.
   The phrases live in one file shared with the app's expert Q&A board (its screen before a question can be posted), so
   both use exactly the same rules: www/js/app/features/qa/screen.js. Wrangler and vitest bundle it in. */
import type { Safety } from "./prompt";
import { EMERGENCY, VET } from "../../../www/js/app/features/qa/screen.js";

const RANK: Record<Safety, number> = { ok: 0, vet: 1, emergency: 2 };
export const maxSafety = (...xs: Safety[]): Safety => xs.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), "ok");

/** The most serious flag the question alone justifies, without asking the model. */
export function keywordSafety(text: string): Safety {
  if (EMERGENCY.some((r) => r.test(text))) return "emergency";
  if (VET.some((r) => r.test(text))) return "vet";
  return "ok";
}

const FLAG_LINE = /^[ \t]*\**SAFETY\**\s*:\s*\**\s*(ok|vet|emergency)\b.*$/gim;

/** Pulls the model's flag out of its answer. Returns the answer without the flag line(s). */
export function extractFlag(answer: string): { text: string; flag: Safety | null } {
  let flag: Safety | null = null;
  for (const m of answer.matchAll(FLAG_LINE)) flag = m[1].toLowerCase() as Safety;
  const text = answer.replace(FLAG_LINE, "").replace(/\n{3,}/g, "\n\n").trim();
  return { text, flag };
}
