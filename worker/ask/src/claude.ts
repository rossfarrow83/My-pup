/* The Claude API call.

   - Model: claude-opus-5-5, chosen by the owner for safety-sensitive answers.
   - Refusals: Claude Opus 5.5's safety classifiers can decline a request. The request opts into server-side
     fallbacks (`fallbacks: "default"`, beta server-side-fallback-2026-07-01), so a declined request is re-run on
     the model Anthropic recommends for that refusal category inside the same call. If the whole chain still
     declines, the final message has stop_reason "refusal" and we return a safe canned answer.
   - Thinking: adaptive (thinking is always on for Opus 5.5; effort is the only control).
   - Effort: "medium" by default (EFFORT var). See README for why.
   - Tools: the web search server tool, restricted with allowed_domains to trusted UK/IE welfare and government sites.
   - Caching: one explicit cache breakpoint on the system prompt, which holds the fixed instructions and the
     whole course. The tool list is fixed too, so tools + system form a stable cached prefix; the per-request
     place and question come after it in `messages`. */
import Anthropic from "@anthropic-ai/sdk";
import type {
  BetaContentBlock,
  BetaContentBlockParam,
  BetaMessage,
  BetaMessageParam,
  BetaToolUnion
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { SYSTEM_PROMPT, userTurn, type Safety } from "./prompt";
import { extractFlag, keywordSafety, maxSafety } from "./safety";
import type { AskInput } from "./validate";

export const MODEL = "claude-opus-5-5";
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";
export const MAX_RESUMES = 3;

export const ALLOWED_DOMAINS = [
  "rspca.org.uk",
  "dogstrust.org.uk",
  "pdsa.org.uk",
  "bluecross.org.uk",
  "battersea.org.uk",
  "thekennelclub.org.uk",
  "gov.uk",
  "gov.scot",
  "gov.wales",
  "nidirect.gov.uk",
  "scottishspca.org",
  "ispca.ie",
  "gov.ie",
  "bva.co.uk",
  "rcvs.org.uk"
] as const;

// Fixed object: changing it (even reordering domains) changes the cached prefix.
export const WEB_SEARCH_TOOL: BetaToolUnion = {
  type: "web_search_20260318",
  name: "web_search",
  max_uses: 3,
  allowed_domains: [...ALLOWED_DOMAINS]
};

export type Effort = "low" | "medium";
export const effortFrom = (v: string | undefined): Effort => (v === "low" ? "low" : "medium");

export interface Source { title: string; url: string }

export interface AskResult {
  answer: string;
  sources: Source[];
  safety: Safety;
  meta: {
    model: string; // model that produced the answer (differs from MODEL when a fallback served it)
    stopReason: string | null;
    fallbackUsed: boolean;
    refusalCategory: string | null;
    searchErrors: string[];
    resumes: number;
    usage: { input: number; output: number; cacheRead: number; cacheWrite: number; webSearches: number };
  };
}

export class AskTimeout extends Error {}

export const REFUSAL_ANSWER =
  "Sorry, I can't help with that one here. If it's about your puppy's health or behaviour, please ask your vet: they know your puppy and can give proper advice.";
export const EMPTY_ANSWER =
  "Sorry, I couldn't put an answer together for that. Please try asking in a different way. If you're worried about your puppy's health, call your vet.";

const hostAllowed = (url: string): boolean => {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    return ALLOWED_DOMAINS.some((d) => h === d || h.endsWith("." + d));
  } catch {
    return false;
  }
};

/** After a mid-output fallback, blocks before the last `fallback` block that the next model cannot accept are left out when echoing. */
export function echoable(content: BetaContentBlock[]): BetaContentBlockParam[] {
  const last = content.map((b) => b.type).lastIndexOf("fallback");
  if (last < 0) return content as unknown as BetaContentBlockParam[];
  const answered = new Set(
    content.filter((b) => "tool_use_id" in b).map((b) => (b as { tool_use_id: string }).tool_use_id)
  );
  return content.filter((b, i) => {
    if (i >= last) return true;
    if (b.type === "thinking" || b.type === "redacted_thinking" || b.type === "tool_use") return false;
    if (b.type === "server_tool_use") return answered.has(b.id);
    return true;
  }) as unknown as BetaContentBlockParam[];
}

/** Turns the content blocks into answer text with [n] markers, and the numbered list of cited sources. */
export function buildAnswer(blocks: BetaContentBlock[]): { text: string; sources: Source[]; searchErrors: string[] } {
  const seen = new Map<string, Source>(); // every allowed page the search returned, by url
  const cited: Source[] = [];
  const searchErrors: string[] = [];
  const parts: string[] = [];

  for (const b of blocks) {
    if (b.type === "web_search_tool_result") {
      // Errors come back as a result block whose content is an object, not a list. They never throw.
      if (Array.isArray(b.content)) {
        for (const r of b.content) {
          if (r.type === "web_search_result" && hostAllowed(r.url) && !seen.has(r.url)) {
            seen.set(r.url, { title: (r.title || r.url).trim(), url: r.url });
          }
        }
      } else {
        searchErrors.push(b.content.error_code);
      }
    }
  }

  for (const b of blocks) {
    if (b.type !== "text") continue;
    let text = b.text;
    const marks: number[] = [];
    for (const c of b.citations ?? []) {
      if (c.type !== "web_search_result_location" || !hostAllowed(c.url)) continue;
      let n = cited.findIndex((s) => s.url === c.url);
      if (n < 0) {
        cited.push({ title: (c.title || seen.get(c.url)?.title || c.url).trim(), url: c.url });
        n = cited.length - 1;
      }
      if (!marks.includes(n + 1)) marks.push(n + 1);
    }
    if (marks.length) text = text.replace(/\s+$/, "") + " " + marks.map((m) => `[${m}]`).join("");
    parts.push(text);
  }

  // If the model searched but did not attach citations, list the top pages it read so the user can check them.
  const sources = cited.length ? cited : [...seen.values()].slice(0, 3);
  const text = parts
    .join("")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .trim();
  return { text, sources: sources.slice(0, 6), searchErrors };
}

export async function askClaude(client: Anthropic, input: AskInput, effort: Effort): Promise<AskResult> {
  const messages: BetaMessageParam[] = [];
  for (const t of input.history) {
    messages.push({ role: "user", content: userTurn(t.question, input.nation) });
    messages.push({ role: "assistant", content: t.answer });
  }
  messages.push({ role: "user", content: userTurn(input.question, input.nation) });

  const all: BetaContentBlock[] = [];
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, webSearches: 0 };
  let containerId: string | undefined;
  let resumes = 0;
  let fallbackUsed = false;
  let msg: BetaMessage;

  for (;;) {
    msg = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: [FALLBACK_BETA],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort },
      system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
      tools: [WEB_SEARCH_TOOL],
      messages,
      ...(containerId ? { container: containerId } : {})
    });

    usage.input += msg.usage.input_tokens;
    usage.output += msg.usage.output_tokens;
    usage.cacheRead += msg.usage.cache_read_input_tokens ?? 0;
    usage.cacheWrite += msg.usage.cache_creation_input_tokens ?? 0;
    usage.webSearches += msg.usage.server_tool_use?.web_search_requests ?? 0;
    if ((msg.usage.iterations ?? []).some((it) => it.type === "fallback_message")) fallbackUsed = true;
    if (msg.container?.id) containerId = msg.container.id;
    all.push(...msg.content);

    // A long server-side search loop can pause. Send the paused turn back unchanged and the server carries on.
    if (msg.stop_reason === "pause_turn" && resumes < MAX_RESUMES) {
      resumes++;
      messages.push({ role: "assistant", content: echoable(msg.content) });
      continue;
    }
    break;
  }

  const fromQuestion = keywordSafety(input.question);
  const base = {
    model: msg.model,
    stopReason: msg.stop_reason,
    fallbackUsed,
    refusalCategory: null as string | null,
    resumes,
    usage
  };

  // Read the stop reason before using the content.
  if (msg.stop_reason === "refusal") {
    // The whole fallback chain declined. Any partial text is discarded.
    return {
      answer: REFUSAL_ANSWER,
      sources: [],
      safety: maxSafety("vet", fromQuestion),
      meta: { ...base, refusalCategory: msg.stop_details?.category ?? null, searchErrors: [] }
    };
  }

  const built = buildAnswer(all);
  const { text, flag } = extractFlag(built.text);

  if (msg.stop_reason === "pause_turn" && !text) throw new AskTimeout("Still searching after the resume limit");

  if (!text) {
    return { answer: EMPTY_ANSWER, sources: [], safety: maxSafety("vet", fromQuestion), meta: { ...base, searchErrors: built.searchErrors } };
  }

  // No flag (for example the answer was cut off at max_tokens): treat it as needing a vet, to be safe.
  const safety = maxSafety(flag ?? "vet", fromQuestion);
  return { answer: text, sources: built.sources, safety, meta: { ...base, searchErrors: built.searchErrors } };
}
