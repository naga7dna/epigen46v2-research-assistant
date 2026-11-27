import { NextRequest, NextResponse } from "next/server";
import { chatJSON, handoffResponse } from "@/lib/ai";
import { db } from "@/lib/db";
import { getOrCreateUserProject, maybeUser } from "@/lib/auth";

export const maxDuration = 120;

/** POST { title, abstract } → { summary, keyFindings, quotes, methods, thinking } */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { title?: string; abstract?: string };
    const title = (body.title ?? "").trim();
    const abstract = (body.abstract ?? "").trim();
    if (!title) return NextResponse.json({ error: "title is required" }, { status: 400 });
    const sessionUser = await maybeUser(req);

    const system = `You are a research-paper analyst. Given a paper title and abstract, extract its essence for a literature review.

Return JSON: { "thinking": "<1-2 sentences on how you read the paper>", "summary": "<2-3 sentence plain summary of what was done and found>", "keyFindings": ["<finding 1>", "<finding 2>", "<finding 3>"], "quotes": ["<short verbatim-style phrase worth quoting>"], "methods": "<one sentence on the methods/design>" }

Rules: only use information present in the title/abstract; 2-4 key findings; 1-2 quotes; never invent results.`;

    const user = `Title: "${title}"
Abstract: ${abstract || "(no abstract provided — infer conservatively from the title only, and say so in the summary if evidence is thin)"}`;

    const result = await chatJSON<{
      thinking?: string;
      summary?: string;
      keyFindings?: string[];
      quotes?: string[];
      methods?: string;
    }>(system, user, {
      maxTokens: 1200,
      userId: sessionUser?.id,
      action: "review-analyze",
      detail: title,
      preferredModel: sessionUser?.preferredModel,
      bodyFlags: body,
    });

    const analysis = {
      title,
      summary: result?.data.summary?.trim() || "No summary available — try again in a moment.",
      keyFindings: (result?.data.keyFindings ?? []).slice(0, 5).map(String),
      quotes: (result?.data.quotes ?? []).slice(0, 3).map(String),
      methods: result?.data.methods?.trim(),
      thinking: result?.data.thinking,
      provider: result?.provider,
      model: result?.model,
    };

    return NextResponse.json(analysis);
  } catch (e) {
    const handoff = handoffResponse(e);
    if (handoff) return handoff;
    const msg = e instanceof Error ? e.message : "Analysis failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
