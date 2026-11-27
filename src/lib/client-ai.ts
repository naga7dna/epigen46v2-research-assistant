"use client";

import { toast } from "sonner";
import { useEpigenStore } from "./store";
import type { AITrace } from "./types";

/**
 * Browser-side AI runner for epigen46 v2.
 *
 * The hosting server's egress IP is blocked by Groq's CDN, so Groq requests
 * are executed HERE, in the user's browser, using the keys/models fetched
 * from /api/ai/credentials. `apiPost()` wraps every AI route call and runs
 * the 3-leg handoff protocol transparently:
 *
 *   1. POST route with clientAI:true → server can't reach Groq → 202 handoff
 *   2. run the returned messages against api.groq.com right here
 *      (model auto-switch on 429, key rotation on auth failures)
 *   3. re-POST with the completion → server logs provider "groq" + tokens
 *
 * If the browser also fails (offline / blocked region), the wrapper re-POSTs
 * with glmDirect:true and the built-in GLM model answers instead.
 */

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODELS_URL = "https://api.groq.com/openai/v1/models";

type AIMessage = { role: "system" | "user" | "assistant"; content: string };

export type BrowserGroqResult = {
  content: string;
  model: string;
  tokensIn?: number;
  tokensOut?: number;
  autoSwitched?: boolean;
};

type Credentials = {
  keys: string[];
  models: string[];
  preferredModel: string | null;
};

/* ------------------------------- state cache ------------------------------- */

let credCache: (Credentials & { at: number }) | null = null;
const CRED_TTL = 30_000;

/* keys the browser has seen rejected (401/403) — skip for this session */
const badKeys = new Set<string>();
/* modelId -> epoch ms until which it is skipped after a 429 */
const rateLimitedModels = new Map<string, number>();
/* last provider/model actually used, for the TopBar indicator */
let lastAI: { provider: "groq" | "glm"; model: string; at: number } | null = null;

export function getLastAIInfo() {
  return lastAI;
}

function estimate(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

async function getCredentials(force = false): Promise<Credentials> {
  if (!force && credCache && Date.now() - credCache.at < CRED_TTL) {
    return credCache;
  }
  try {
    const res = await fetch("/api/ai/credentials");
    if (!res.ok) return { keys: [], models: [], preferredModel: null };
    const data = (await res.json()) as Credentials;
    credCache = { ...data, at: Date.now() };
    return data;
  } catch {
    return { keys: [], models: [], preferredModel: null };
  }
}

/** invalidate cached credentials (after adding/removing keys or models) */
export function invalidateCredentials(): void {
  credCache = null;
  badKeys.clear();
}

/* --------------------------- browser Groq runner --------------------------- */

/**
 * Run a chat completion against api.groq.com from the browser.
 * Mirrors the server logic: preferred model first → 429 auto-switches to the
 * next enabled model → 401/403 rotates to the next key.
 * Returns null when every combination fails (caller falls back to GLM).
 */
export async function browserGroqChat(
  messages: AIMessage[],
  maxTokens = 2048,
  temperature = 0.7
): Promise<BrowserGroqResult | null> {
  const cred = await getCredentials();
  if (cred.keys.length === 0 || cred.models.length === 0) return null;

  const preferred = cred.preferredModel;
  const order =
    preferred && cred.models.includes(preferred)
      ? [preferred, ...cred.models.filter((m) => m !== preferred)]
      : cred.models;

  let sawRateLimit = false;

  for (const key of cred.keys) {
    if (badKeys.has(key)) continue;
    for (const model of order) {
      const limitedUntil = rateLimitedModels.get(model) ?? 0;
      if (Date.now() < limitedUntil && model !== preferred) continue;
      try {
        const res = await fetch(GROQ_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${key}`,
          },
          body: JSON.stringify({
            model,
            messages,
            max_tokens: maxTokens,
            temperature,
            /* gpt-oss reasoning models: keep thinking short so the JSON answer
               fits inside max_tokens (param only valid for gpt-oss) */
            ...(model.includes("gpt-oss") ? { reasoning_effort: "low" } : {}),
          }),
        });

        if (res.status === 429) {
          /* rate limit → auto-switch to the next model for 60s */
          sawRateLimit = true;
          rateLimitedModels.set(model, Date.now() + 60_000);
          continue;
        }
        if (res.status === 401 || res.status === 403) {
          /* key rejected → rotate to the next key */
          badKeys.add(key);
          break;
        }
        if (!res.ok) continue; // transient/model error → next model

        const json = (await res.json()) as {
          choices?: { message?: { content?: string } }[];
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };
        const content = json.choices?.[0]?.message?.content;
        if (!content || content.trim().length === 0) continue;
        return {
          content,
          model,
          tokensIn: json.usage?.prompt_tokens,
          tokensOut: json.usage?.completion_tokens,
          autoSwitched: sawRateLimit,
        };
      } catch {
        /* network/CORS failure with this key → try the next key */
        break;
      }
    }
  }
  return null;
}

/* ------------------------------- key checking ------------------------------ */

export type KeyCheckOutcome =
  | { outcome: "valid"; modelCount: number }
  | { outcome: "invalid"; reason: string }
  | { outcome: "unreachable"; reason: string };

/** Validate a Groq key from the browser (server cannot reach Groq at all). */
export async function validateKeyInBrowser(key: string): Promise<KeyCheckOutcome> {
  try {
    const res = await fetch(GROQ_MODELS_URL, {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (res.status === 401 || res.status === 403) {
      return { outcome: "invalid", reason: `Groq rejected the key (HTTP ${res.status})` };
    }
    if (!res.ok) return { outcome: "invalid", reason: `HTTP ${res.status}` };
    const json = (await res.json()) as { data?: { id?: string }[] };
    return { outcome: "valid", modelCount: (json.data ?? []).length };
  } catch (e) {
    return {
      outcome: "unreachable",
      reason: e instanceof Error ? e.message : "network error",
    };
  }
}

/* ------------------------------ route wrapper ------------------------------ */

/* one heads-up per session when the browser itself can't reach Groq */
let groqWarned = false;
function warnGroqUnreachable(): void {
  if (groqWarned) return;
  groqWarned = true;
  toast.warning(
    "Groq is unreachable from this network — using the built-in GLM model instead. Your Groq keys will be used automatically once reachable.",
    { duration: 8000 }
  );
}

/* --------------------------- AI thinking trace ----------------------------- */

/** friendly labels + fallback narration per AI route (ChatGPT/Gemini style) */
const ROUTE_META: Record<
  string,
  { action: string; narrate: (d: Record<string, unknown>) => string }
> = {
  "/api/mindmap": {
    action: "Topic Map",
    narrate: (d) =>
      `Breaking the topic into thematic clusters, sizing each by literature volume, then linking related concepts into a navigable map${(d.paperCount as number) ? ` (${d.paperCount} papers mapped)` : ""}.`,
  },
  "/api/analysis": {
    action: "Topic Analysis",
    narrate: () =>
      "Reading the subtopic against the literature, gauging relevance, and picking the single best example paper to ground it.",
  },
  "/api/papers/search": {
    action: "Search Papers",
    narrate: (d) =>
      `Querying academic databases, de-duplicating and ranking by relevance & citations, returning the strongest ${Array.isArray(d.papers) ? (d.papers as unknown[]).length : 10} papers.`,
  },
  "/api/papers/related": {
    action: "Related Papers",
    narrate: () =>
      "Tracing citation links outward from the seed paper and ranking neighbours by shared references and recency.",
  },
  "/api/compare": {
    action: "Compare Papers",
    narrate: (d) =>
      `Screening ${d.sourcesScreened ?? "hundreds of"} sources, extracting the exact data dimensions you asked for, and filling one row per study.`,
  },
  "/api/compare/column": {
    action: "Compare Column",
    narrate: () =>
      "Re-reading each study for the new dimension and filling the column value by value.",
  },
  "/api/compare/paper": {
    action: "Compare Paper",
    narrate: () => "Finding that study and filling every column for the new row.",
  },
  "/api/brainstorm": {
    action: "Brainstorm",
    narrate: () =>
      "Running SCAMPER lenses over the topic — substitute, combine, adapt, modify, put to other uses, eliminate, reverse.",
  },
  "/api/trends": {
    action: "Research Trends",
    narrate: () =>
      "Comparing publication velocity year over year to surface the fastest-moving topics.",
  },
  "/api/outline": {
    action: "Outline",
    narrate: () =>
      "Structuring the paper: Introduction → Background → Methods → Results → Discussion → Conclusion, with domain-specific talking points.",
  },
  "/api/agent/plan": {
    action: "Agent Plan",
    narrate: () => "Decomposing the goal into a runnable research workflow.",
  },
  "/api/agent/report": {
    action: "Agent Report",
    narrate: () => "Synthesizing every artifact into a single structured report.",
  },
  "/api/write/assist": {
    action: "Write AI",
    narrate: () => "Working on your text — keeping your voice and the document's context.",
  },
  "/api/write/draft": {
    action: "Draft Document",
    narrate: () => "Drafting the document section by section from your evidence.",
  },
  "/api/review/screen": {
    action: "AI Screening",
    narrate: () =>
      "Judging each paper against your criteria — relevance, population, outcomes — with a rationale for every decision.",
  },
  "/api/review/analyze": {
    action: "Paper Analysis",
    narrate: () =>
      "Reading the abstract closely: what was done, what was found, which quotes are worth keeping.",
  },
};

function pick<T>(d: unknown, key: string): T | undefined {
  if (d && typeof d === "object" && key in (d as Record<string, unknown>)) {
    return (d as Record<string, unknown>)[key] as T;
  }
  return undefined;
}

/** Push one trace entry into the global AI-activity feed. */
function emitTrace(t: {
  url: string;
  body: Record<string, unknown>;
  data: unknown;
  provider: "groq" | "glm";
  model: string;
  tokensIn?: number;
  tokensOut?: number;
  autoSwitched?: boolean;
  startedAt: number;
}) {
  try {
    const meta = ROUTE_META[t.url] ?? {
      action: "AI Call",
      narrate: () => "Processing your request.",
    };
    const data = (t.data ?? {}) as Record<string, unknown>;
    const detail =
      (typeof t.body.topic === "string" && t.body.topic) ||
      (typeof t.body.prompt === "string" && t.body.prompt) ||
      (typeof t.body.query === "string" && t.body.query) ||
      (typeof t.body.goal === "string" && t.body.goal) ||
      (typeof t.body.title === "string" && t.body.title) ||
      "";
    const trace: AITrace = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      at: Date.now(),
      action: meta.action,
      detail: String(detail).slice(0, 120),
      provider: t.provider,
      model: t.model,
      autoSwitched: t.autoSwitched,
      tokensIn:
        t.tokensIn ?? Math.max(1, Math.ceil(JSON.stringify(t.body).length / 4)),
      tokensOut:
        t.tokensOut ?? Math.max(1, Math.ceil(JSON.stringify(data).length / 4)),
      durationMs: Math.round(performance.now() - t.startedAt),
      thinking: pick<string>(data, "thinking") || meta.narrate(data),
      steps: pick<string[]>(data, "workflowSteps"),
    };
    useEpigenStore.getState().addAITrace(trace);
  } catch {
    /* tracing is best-effort — never break the app */
  }
}

function recordFromData(data: unknown, fallback: { provider: "groq" | "glm"; model: string }) {
  lastAI = { ...fallback, at: Date.now() };
  /* also pick up provider/model embedded in route payloads */
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    for (const key of ["provider", "model"]) {
      const v = d[key] ?? (d.analysis as Record<string, unknown> | undefined)?.[key];
      if (typeof v === "string") {
        if (key === "provider" && (v === "groq" || v === "glm")) lastAI.provider = v;
        if (key === "model" && typeof v === "string" && v.length > 0) lastAI.model = v;
      }
    }
  }
}

/**
 * POST to an epigen46 AI route with transparent Groq-in-browser handoff.
 * Returns the parsed JSON of the FINAL response (normal shape — views keep
 * their existing `data.error` handling).
 */
export async function apiPost<T = Record<string, unknown>>(
  url: string,
  body: Record<string, unknown> = {}
): Promise<T> {
  const startedAt = performance.now();
  /* leg 1: normal request, but tell the server we speak handoff */
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, clientAI: true }),
  });

  if (res.status === 202) {
    const data = (await res.json()) as {
      __groqHandoff?: boolean;
      messages?: AIMessage[];
      maxTokens?: number;
    };
    if (data.__groqHandoff && Array.isArray(data.messages)) {
      /* leg 2: run Groq here in the browser */
      const groq = await browserGroqChat(
        data.messages,
        data.maxTokens ?? 2048
      );
      if (groq) {
        recordFromData(null, { provider: "groq", model: groq.model });
        groqWarned = false; /* Groq reachable again — re-arm the warning */
        /* leg 3a: hand the completion back to the route */
        const res2 = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...body,
            clientAI: true,
            groqCompletion: {
              content: groq.content,
              model: groq.model,
              tokensIn: groq.tokensIn,
              tokensOut: groq.tokensOut,
              autoSwitched: groq.autoSwitched,
            },
          }),
        });
        const final = (await res2.json()) as T;
        recordFromData(final, { provider: "groq", model: groq.model });
        emitTrace({
          url,
          body,
          data: final,
          provider: "groq",
          model: groq.model,
          tokensIn: groq.tokensIn,
          tokensOut: groq.tokensOut,
          autoSwitched: groq.autoSwitched,
          startedAt,
        });
        return final;
      }
      /* leg 3b: browser Groq failed too → GLM fallback on the server */
      warnGroqUnreachable();
      const res3 = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, clientAI: true, glmDirect: true }),
      });
      const final = (await res3.json()) as T;
      recordFromData(final, { provider: "glm", model: "glm-4.6" });
      emitTrace({
        url,
        body,
        data: final,
        provider: "glm",
        model: "glm-4.6",
        startedAt,
      });
      return final;
    }
  }

  const data = (await res.json()) as T;
  /* direct 200 (GLM-pinned preference or cached path) — sniff provider */
  recordFromData(data, { provider: "glm", model: "glm-4.6" });
  const sniffed = data as Record<string, unknown>;
  emitTrace({
    url,
    body,
    data,
    provider: sniffed?.provider === "groq" ? "groq" : "glm",
    model: typeof sniffed?.model === "string" ? sniffed.model : "glm-4.6",
    autoSwitched: sniffed?.autoSwitched === true,
    startedAt,
  });
  return data;
}
