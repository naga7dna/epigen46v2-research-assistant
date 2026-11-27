import { NextRequest, NextResponse } from "next/server";
import { chatJSON, handoffResponse } from "@/lib/ai";
import { maybeUser } from "@/lib/auth";

export const maxDuration = 180;

type PaperLite = {
  title: string;
  authors?: string;
  year?: number;
  journal?: string;
  citationCount?: number;
  abstract?: string;
};

/** POST { criteria, papers } → { decisions: [{title, decision, rationale, confidence}], thinking } */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { criteria?: string; papers?: PaperLite[] };
    const criteria = (body.criteria ?? "").trim();
    const papers = body.papers ?? [];
    if (!criteria) return NextResponse.json({ error: "criteria are required" }, { status: 400 });
    if (!papers.length)
      return NextResponse.json({ error: "no papers to screen — save papers in Find first" }, { status: 400 });
    const sessionUser = await maybeUser(req);

    const system = `You are a systematic-review screening assistant. For each paper, judge whether it should be INCLUDED in a literature review based on the researcher's inclusion criteria.

Return JSON: { "thinking": "<2-3 sentences: how you interpreted the criteria and any trade-offs>", "decisions": [ { "title": "<exact paper title as given>", "decision": "included" | "excluded" | "maybe", "rationale": "<1-2 sentences grounded in the title/abstract>", "confidence": <0-100 integer> } ] }

Rules: one decision per paper, in the same order; "maybe" when the abstract leaves the criteria genuinely unclear; be conservative — only exclude when clearly out of scope.`;

    const user = `Inclusion criteria: "${criteria}"

Papers:
${papers
  .slice(0, 20)
  .map(
    (p, i) =>
      `${i + 1}. ${p.title} (${p.authors ?? "?"}, ${p.year ?? "n.d."}${p.journal ? `, ${p.journal}` : ""})\n   Abstract: ${(p.abstract ?? "(no abstract)").slice(0, 600)}`
  )
  .join("\n")}`;

    const result = await chatJSON<{
      thinking?: string;
      decisions?: { title?: string; decision?: string; rationale?: string; confidence?: number }[];
    }>(system, user, {
      maxTokens: 3000,
      userId: sessionUser?.id,
      action: "review-screen",
      detail: criteria,
      preferredModel: sessionUser?.preferredModel,
      bodyFlags: body,
    });

    const valid = new Set(["included", "excluded", "maybe"]);
    const decisions =
      result?.data.decisions
        ?.filter((d) => d.title && d.decision && valid.has(String(d.decision)))
        .map((d) => ({
          title: String(d.title),
          decision: String(d.decision) as "included" | "excluded" | "maybe",
          rationale: String(d.rationale ?? ""),
          confidence: Math.max(0, Math.min(100, Math.round(Number(d.confidence ?? 70)))),
        })) ?? [];

    if (!decisions.length) {
      return NextResponse.json(
        { error: "The AI could not screen these papers — try more specific criteria." },
        { status: 502 }
      );
    }

    return NextResponse.json({
      decisions,
      thinking:
        result?.data.thinking ||
        `Judged each paper against your criteria — relevance first, then population/outcome fit — and marked borderline cases as "maybe".`,
      provider: result?.provider,
      model: result?.model,
    });
  } catch (e) {
    const handoff = handoffResponse(e);
    if (handoff) return handoff;
    const msg = e instanceof Error ? e.message : "Screening failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
