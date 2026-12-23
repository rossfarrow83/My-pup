/* Input checks for POST /ask. Everything from the browser is untrusted. */
import { PLACE_IDS } from "./prompt";

export const MAX_QUESTION = 500;
export const MAX_HISTORY = 4;
export const MAX_HISTORY_ANSWER = 2000;
export const MAX_BODY_BYTES = 16_000;

export interface Turn { question: string; answer: string }
export interface AskInput { question: string; nation?: string; history: Turn[] }
/** A refused question: the HTTP status, a stable machine-readable code (the app chooses its own wording by it; never
    change one, add a new one instead), the English message (kept for older app builds, which match on it) and any
    values the wording needs (max: the longest question allowed). */
export type Checked = { ok: true; value: AskInput } | { ok: false; status: number; code: string; error: string; max?: number };

const CONTROL_CHARS = new RegExp("[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F\\u200B-\\u200F\\u2028\\u2029\\uFEFF]", "g");
const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " " };

/** Removes HTML tags and control characters, decodes the common entities, and tidies whitespace. */
export function stripHtml(input: string): string {
  return input
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (e) => ENTITIES[e])
    .replace(/[<>]/g, " ") // anything that still looks like markup after decoding
    .replace(CONTROL_CHARS, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const bad = (code: string, error: string, extra: { max?: number } = {}): Checked => ({ ok: false, status: 400, code, error, ...extra });

export function checkInput(body: unknown): Checked {
  if (!body || typeof body !== "object" || Array.isArray(body)) return bad("bad_json", "Send a JSON object with a question.");
  const b = body as Record<string, unknown>;

  if (typeof b.question !== "string") return bad("no_question", "Please type a question.");
  if (b.question.length > MAX_QUESTION) return bad("question_too_long", `Please keep your question under ${MAX_QUESTION} characters.`, { max: MAX_QUESTION });
  const question = stripHtml(b.question);
  if (!question) return bad("no_question", "Please type a question.");

  let nation: string | undefined;
  if (b.nation !== undefined && b.nation !== null && b.nation !== "") {
    if (typeof b.nation !== "string" || !PLACE_IDS.has(b.nation)) return bad("unknown_place", "Unknown place.");
    nation = b.nation;
  }

  const history: Turn[] = [];
  if (b.history !== undefined && b.history !== null) {
    if (!Array.isArray(b.history)) return bad("bad_history", "History must be a list.");
    if (b.history.length > MAX_HISTORY) return bad("bad_history", `Send at most ${MAX_HISTORY} earlier questions.`);
    for (const t of b.history) {
      if (!t || typeof t !== "object") return bad("bad_history", "Each earlier question needs a question and an answer.");
      const { question: q, answer: a } = t as Record<string, unknown>;
      if (typeof q !== "string" || typeof a !== "string") return bad("bad_history", "Each earlier question needs a question and an answer.");
      if (q.length > MAX_QUESTION || a.length > MAX_HISTORY_ANSWER) return bad("bad_history", "An earlier question or answer is too long.");
      const qq = stripHtml(q), aa = stripHtml(a);
      if (qq && aa) history.push({ question: qq, answer: aa });
    }
  }

  return { ok: true, value: { question, nation, history } };
}
