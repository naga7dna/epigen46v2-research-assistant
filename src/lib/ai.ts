/**
 * AI provider layer for epigen46 v2.
 *
 * - Groq keys and models are managed in the database (admin tab + user-added keys)
 * - Every user can pick a preferred model; requests try it first
 * - If a model hits its rate limit (HTTP 429) the layer AUTOMATICALLY SWITCHES
 *   to the next enabled model, then the next key, then finally GLM
 * - Every call records token usage (from API `usage` when available, estimated
 *   otherwise) into ActivityLog for the per-user consumption tables
 *
 * BROWSER-HANDOFF PROTOCOL
 *   The hosting sandbox's egress IP is blocked by Groq's CDN (HTTP 403 on
 *   every request, even unauthenticated ones), so the server can never talk
 *   to api.groq.com directly. The USER'S browser, however, can. API routes
 *   therefore support a 3-leg flow when the request carries `clientAI: true`:
 *
 *   1. client  → POST /api/xyz  { …body, clientAI: true }
 *      server tries Groq (fails fast: IP-blocked) and, instead of silently
n *      falling back to GLM, throws GroqHandoffSignal → route answers
n *      202 { __groqHandoff: true, messages, maxTokens }
 *   2. client runs the SAME messages against api.groq.com from the browser
 *      (src/lib/client-ai.ts) with the same model/key rotation + 429
 *      auto-switching, then re-POSTs:
 *      { …body, clientAI: true, groqCompletion: { content, model, … } }
 *   3. server uses the provided completion (provider "groq"), logs real token
 *      usage + activity, and returns the normal response.
 *
 *   If the browser also fails (offline / blocked region), the client re-POSTs
 *   with glmDirect: true and the server falls back to the built-in GLM model.
 *   Users can also pin GLM 4.6 as their preferred model — those requests skip
 *   Groq entirely.
 */

import { NextResponse } from "next/server";
import { db } from "./db";
import { logActivity } from "./auth";
import { DEFAULT_GROQ_KEY } from "./auth";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODELS_URL = "https://api.groq.com/openai/v1/models";
const FALLBACK_MODELS = [
  "llama-3.3-70b-versatile",
  "openai/gpt-oss-120b",
  "llama-3.1-8b-instant",
];

type AIMessage = { role: "system" | "user" | "assistant"; content: string };

/** selectable id of the always-available built-in GLM model */
export const GLM_MODEL_ID = "glm-4.6";

/** completion produced by the browser against api.groq.com (leg 2 of handoff) */
export type GroqCompletion = {
  content: string;
  model: string;
  tokensIn?: number;
  tokensOut?: number;
  autoSwitched?: boolean;
};

/** AI-related flags carried inside normal route bodies */
export type AIBodyFlags = {
  /* client understands the 202 handoff protocol */
  clientAI?: boolean;
  /* browser Groq already failed → go straight to GLM */
  glmDirect?: boolean;
  /* browser-produced Groq completion (leg 2 result) */
  groqCompletion?: GroqCompletion | null;
  /* routes pass their whole body object here — extra fields are ignored */
  [key: string]: unknown;
};

/** thrown when Groq is unreachable server-side and the client offered handoff */
export class GroqHandoffSignal extends Error {
  payload: { messages: AIMessage[]; maxTokens: number };
  constructor(payload: { messages: AIMessage[]; maxTokens: number }) {
    super("GROQ_HANDOFF");
    this.name = "GroqHandoffSignal";
    this.payload = payload;
  }
}

/** helper for routes: turns a caught error into a 202 handoff response */
export function handoffResponse(e: unknown): NextResponse | null {
  if (e instanceof GroqHandoffSignal) {
    return NextResponse.json(
      { __groqHandoff: true, ...e.payload },
      { status: 202 }
    );
  }
  return null;
}

export type AIResult = {
  text: string;
  provider: "groq" | "glm";
  /* exact model id that answered (for groq) */
  model?: string;
  /* true when a rate limit forced a switch to a different model */
  autoSwitched?: boolean;
  tokensIn: number;
  tokensOut: number;
};

export type AICallOpts = {
  maxTokens?: number;
  /* session user for activity/token logging */
  userId?: string;
  /* e.g. search-papers, compare-papers, brainstorm… */
  action?: string;
  /* short human detail, e.g. the query */
  detail?: string;
  /* user's preferred model id (tried first; GLM_MODEL_ID pins GLM) */
  preferredModel?: string | null;
  /* handoff flags from the route body (clientAI / glmDirect / groqCompletion) */
  bodyFlags?: AIBodyFlags;
};

/* ------------------------- in-memory caches/state ------------------------- */

type GroqCache = {
  keys?: { keyValue: string; id: string }[];
  models?: string[];
  fetchedAt?: number;
};

const g = globalThis as unknown as {
  __epigenGroqCache?: GroqCache;
  /* modelId -> epoch ms until which the model is skipped (429 backoff) */
  __epigenRateLimited?: Map<string, number>;
  /* key fingerprint -> consecutive failures */
  __epigenKeyFailures?: Map<string, number>;
  /* key fingerprint -> skip until epoch ms */
  __epigenKeySkip?: Map<string, number>;
};
g.__epigenRateLimited = g.__epigenRateLimited ?? new Map();
g.__epigenKeyFailures = g.__epigenKeyFailures ?? new Map();
g.__epigenKeySkip = g.__epigenKeySkip ?? new Map();

const CACHE_TTL_MS = 5000;

function fingerprint(key: string): string {
  return key.slice(-8) + key.length;
}

async function getGroqKeys(): Promise<string[]> {
  const cache = (g.__epigenGroqCache ??= {});
  if (cache.keys && cache.fetchedAt && Date.now() - cache.fetchedAt < CACHE_TTL_MS) {
    return cache.keys.map((k) => k.keyValue);
  }
  try {
    const rows = await db.aIKey.findMany({
      where: { provider: "groq", isActive: true },
      orderBy: [{ addedById: "asc" }, { createdAt: "asc" }],
      select: { id: true, keyValue: true },
    });
    const keys =
      rows.length > 0 ? rows.map((r) => r.keyValue) : DEFAULT_GROQ_KEY ? [DEFAULT_GROQ_KEY] : [];
    cache.keys =
      rows.length > 0
        ? rows
        : DEFAULT_GROQ_KEY
          ? [{ id: "environment", keyValue: DEFAULT_GROQ_KEY }]
          : [];
    cache.fetchedAt = Date.now();
    return keys;
  } catch {
    return DEFAULT_GROQ_KEY ? [DEFAULT_GROQ_KEY] : [];
  }
}

async function getGroqModels(): Promise<string[]> {
  const cache = (g.__epigenGroqCache ??= {});
  if (cache.models && cache.fetchedAt && Date.now() - cache.fetchedAt < CACHE_TTL_MS) {
    return cache.models;
  }
  try {
    const rows = await db.modelConfig.findMany({
      where: { provider: "groq", enabled: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { modelId: true },
    });
    const models = rows.length > 0 ? rows.map((r) => r.modelId) : FALLBACK_MODELS;
    cache.models = models;
    cache.fetchedAt = Date.now();
    return models;
  } catch {
    return FALLBACK_MODELS;
  }
}

/* invalidate caches after admin changes (imported by admin routes) */
export function invalidateGroqCache(): void {
  g.__epigenGroqCache = {};
}

function modelRateLimited(model: string): boolean {
  const until = g.__epigenRateLimited?.get(model) ?? 0;
  return Date.now() < until;
}

function markModelRateLimited(model: string, seconds = 60): void {
  g.__epigenRateLimited?.set(model, Date.now() + seconds * 1000);
}

function keySkipped(key: string): boolean {
  const until = g.__epigenKeySkip?.get(fingerprint(key)) ?? 0;
  return Date.now() < until;
}

function recordKeyFailure(key: string): void {
  const fp = fingerprint(key);
  const fails = (g.__epigenKeyFailures?.get(fp) ?? 0) + 1;
  g.__epigenKeyFailures?.set(fp, fails);
  if (fails >= 3) {
    // skip this key for 5 minutes after 3 consecutive failures
    g.__epigenKeySkip?.set(fp, Date.now() + 5 * 60 * 1000);
    g.__epigenKeyFailures?.set(fp, 0);
  }
}

function recordKeySuccess(key: string): void {
  const fp = fingerprint(key);
  g.__epigenKeyFailures?.set(fp, 0);
  g.__epigenKeySkip?.delete(fp);
}

/* ------------------------------- token utils ------------------------------ */

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function estimateInput(messages: AIMessage[]): number {
  return messages.reduce((sum, m) => sum + estimateTokens(m.content), 0);
}

/* --------------------------------- Groq ----------------------------------- */

type GroqCallOutcome =
  | { status: "ok"; text: string; tokensIn: number; tokensOut: number; model: string }
  | { status: "rate-limited" }
  | { status: "bad-key" }
  | { status: "error" };

async function callGroqOnce(
  key: string,
  model: string,
  messages: AIMessage[],
  maxTokens: number,
  timeoutMs = 45000
): Promise<GroqCallOutcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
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
        temperature: 0.7,
        /* reasoning models burn the budget on thinking — keep it low so JSON
           answers fit inside max_tokens (param only valid for gpt-oss) */
        ...(model.includes("gpt-oss") ? { reasoning_effort: "low" } : {}),
      }),
      signal: controller.signal,
    });

    if (res.status === 429) return { status: "rate-limited" };
    if (res.status === 401 || res.status === 403) return { status: "bad-key" };
    if (!res.ok) return { status: "error" };

    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      error?: { message?: string };
    };
    if (json.error?.message) return { status: "error" };
    const text = json.choices?.[0]?.message?.content;
    if (!text || text.trim().length === 0) return { status: "error" };
    return {
      status: "ok",
      text,
      tokensIn: json.usage?.prompt_tokens ?? estimateInput(messages),
      tokensOut: json.usage?.completion_tokens ?? estimateTokens(text),
      model,
    };
  } catch {
    return { status: "error" };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Try Groq with every active key × enabled model.
 * Auto-switches models on 429 and keys on auth failures.
 */
async function callGroq(
  messages: AIMessage[],
  maxTokens: number,
  preferredModel?: string | null
): Promise<AIResult | null> {
  const [keys, models] = await Promise.all([getGroqKeys(), getGroqModels()]);

  /* user's preferred model goes first, then the enabled catalog order */
  let order = models;
  if (preferredModel && models.includes(preferredModel)) {
    order = [preferredModel, ...models.filter((m) => m !== preferredModel)];
  }

  let sawRateLimit = false;

  for (const key of keys) {
    if (keySkipped(key)) continue;
    for (const model of order) {
      if (modelRateLimited(model) && model !== preferredModel) continue;
      const outcome = await callGroqOnce(key, model, messages, maxTokens);
      if (outcome.status === "ok") {
        recordKeySuccess(key);
        return {
          text: outcome.text,
          provider: "groq",
          model: outcome.model,
          autoSwitched: sawRateLimit,
          tokensIn: outcome.tokensIn,
          tokensOut: outcome.tokensOut,
        };
      }
      if (outcome.status === "rate-limited") {
        sawRateLimit = true;
        markModelRateLimited(model);
        continue; // → auto-switch to the next model
      }
      if (outcome.status === "bad-key") {
        recordKeyFailure(key);
        break; // → try the next key
      }
      recordKeyFailure(key);
      // transient/other error → try next model with this key
    }
  }
  return null;
}

/* ---------------------------------- GLM ----------------------------------- */

async function callGLM(messages: AIMessage[], maxTokens: number): Promise<AIResult | null> {
  try {
    const { default: ZAI } = await import("z-ai-web-dev-sdk");
    const zai = await ZAI.create();
    let text = "";
    let usage: { prompt_tokens?: number; completion_tokens?: number } | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await zai.chat.completions.create({
        messages:
          attempt === 0
            ? messages
            : [
                ...messages,
                { role: "system" as const, content: "Your previous answer was not in English. Rewrite your ENTIRE answer in English now. Output English only." },
              ],
        max_tokens: maxTokens,
        thinking: { type: "disabled" },
      });
      text = response.choices?.[0]?.message?.content ?? "";
      usage = (response as { usage?: { prompt_tokens?: number; completion_tokens?: number } }).usage;
      if (!text || text.trim().length === 0) return null;
      /* GLM sometimes answers in Chinese despite the system prompt — if the
       * answer is majority CJK, ask once more with an explicit rewrite order */
      const cjk = (text.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) ?? []).length;
      if (cjk < text.length * 0.05) break; // mostly non-CJK → accept
      // else loop once more
    }
    if (!text || text.trim().length === 0) return null;

    return {
      text,
      provider: "glm",
      model: "glm-4.6",
      tokensIn: usage?.prompt_tokens ?? estimateInput(messages),
      tokensOut: usage?.completion_tokens ?? estimateTokens(text),
    };
  } catch {
    return null;
  }
}

/* --------------------------- language enforcement -------------------------- */

/** The app's UI and every user-facing output are English-only. Prepended to
 *  every system prompt so the GLM fallback (which may otherwise answer in
 *  Chinese) and Groq models always respond in English. */
const ENGLISH_RULE =
  "LANGUAGE: Always respond in English only. Every word of your output — including thinking, labels, tables, summaries and JSON values — must be in English, regardless of the language of the input or the user's locale. Never output Chinese or any other language.";

/* ------------------------------- public API ------------------------------- */

/**
 * Call the AI stack: Groq (preferred model → auto-switch on rate limit →
 * next key) with GLM as the always-available fallback. Logs tokens + activity
 * when userId is provided.
 */
export async function chatAI(messages: AIMessage[], opts: AICallOpts = {}): Promise<AIResult | null> {
  const maxTokens = opts.maxTokens ?? 2048;
  const flags = opts.bodyFlags ?? {};

  /* every call speaks English — prepend the rule to the system message */
  const enforced: AIMessage[] =
    messages[0]?.role === "system"
      ? [{ role: "system", content: `${ENGLISH_RULE}\n\n${messages[0].content}` }, ...messages.slice(1)]
      : [{ role: "system", content: ENGLISH_RULE }, ...messages];

  /* leg 2 of the handoff: the browser already produced the Groq completion */
  if (flags.groqCompletion?.content) {
    const gc = flags.groqCompletion;
    const result: AIResult = {
      text: gc.content,
      provider: "groq",
      model: gc.model,
      autoSwitched: gc.autoSwitched,
      tokensIn: gc.tokensIn ?? estimateInput(enforced),
      tokensOut: gc.tokensOut ?? estimateTokens(gc.content),
    };
    if (opts.userId && opts.action) {
      await logActivity({
        userId: opts.userId,
        action: opts.action,
        detail: opts.detail,
        provider: result.provider,
        model: result.model,
        autoSwitched: result.autoSwitched,
        tokensIn: result.tokensIn,
        tokensOut: result.tokensOut,
      });
    }
    return result;
  }

  const wantsGLM = opts.preferredModel === GLM_MODEL_ID || flags.glmDirect === true;

  let result: AIResult | null = null;
  if (!wantsGLM) {
    result = await callGroq(enforced, maxTokens, opts.preferredModel);
    /* server can't reach Groq (sandbox IP blocked) → offer the handoff to a
       client that understands it, instead of silently dropping to GLM */
    if (!result && flags.clientAI) {
      throw new GroqHandoffSignal({ messages: enforced, maxTokens });
    }
  }
  if (!result) result = await callGLM(enforced, maxTokens);
  if (!result) return null;

  if (opts.userId && opts.action) {
    await logActivity({
      userId: opts.userId,
      action: opts.action,
      detail: opts.detail,
      provider: result.provider,
      model: result.model,
      autoSwitched: result.autoSwitched,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
    });
  }
  return result;
}

/* ------------------------------ JSON helpers ----------------------------- */

/** Robustly extract a JSON object/array from an LLM response. */
export function extractJSON<T>(raw: string): T | null {
  if (!raw) return null;
  let text = raw.trim();

  // Strip markdown code fences.
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();

  // Direct parse attempt.
  try {
    return JSON.parse(text) as T;
  } catch {
    // fall through
  }

  // Find the outermost { ... } or [ ... ].
  const startBrace = text.indexOf("{");
  const startBracket = text.indexOf("[");
  let start = -1;
  let openChar = "";
  let closeChar = "";
  if (startBrace >= 0 && (startBracket < 0 || startBrace < startBracket)) {
    start = startBrace;
    openChar = "{";
    closeChar = "}";
  } else if (startBracket >= 0) {
    start = startBracket;
    openChar = "[";
    closeChar = "]";
  }
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        const candidate = text.slice(start, i + 1);
        try {
          return JSON.parse(candidate) as T;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/**
 * Ask the AI for structured JSON. Returns null if every provider fails or the
 * output can't be parsed — callers should then use their deterministic
 * fallback so the UI always renders something useful.
 */
export async function chatJSON<T>(
  system: string,
  user: string,
  opts: AICallOpts = {}
): Promise<
  | {
      data: T;
      provider: "groq" | "glm";
      model?: string;
      autoSwitched?: boolean;
      tokensIn: number;
      tokensOut: number;
    }
  | null
> {
  const result = await chatAI(
    [
      {
        role: "system",
        content: `${system}\n\nIMPORTANT: Respond with valid JSON only. No markdown fences, no commentary, no explanations — JSON only.`,
      },
      { role: "user", content: user },
    ],
    opts
  );
  if (!result) return null;
  const data = extractJSON<T>(result.text);
  if (!data) return null;
  return {
    data,
    provider: result.provider,
    model: result.model,
    autoSwitched: result.autoSwitched,
    tokensIn: result.tokensIn,
    tokensOut: result.tokensOut,
  };
}

/* --------------------------- key validation (admin) ----------------------- */

/** Validate a Groq key against the public models endpoint. */
export async function validateGroqKey(
  key: string
): Promise<{ valid: boolean; models?: string[]; reason?: string }> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(GROQ_MODELS_URL, {
      headers: { Authorization: `Bearer ${key}` },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.status === 401 || res.status === 403) {
      return { valid: false, reason: "Key rejected (401/403)" };
    }
    if (!res.ok) return { valid: false, reason: `HTTP ${res.status}` };
    const json = (await res.json()) as { data?: { id?: string }[] };
    const models = (json.data ?? []).map((m) => m.id ?? "").filter(Boolean).sort();
    return { valid: true, models };
  } catch (e) {
    return { valid: false, reason: e instanceof Error ? e.message : "network error" };
  }
}
