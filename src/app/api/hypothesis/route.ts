import { NextRequest, NextResponse } from "next/server";
import { chatJSON, handoffResponse } from "@/lib/ai";
import { maybeUser } from "@/lib/auth";
import type { Hypothesis, HypothesisReport } from "@/lib/types";

export const maxDuration = 120;

/* ---------------------------------------------------------------- route --- */

/** POST { question, basis?, findings?, dataHints? } — hypothesis generation.
 *  Hypotheses are derived from literature, datasets, statistical findings,
 *  gene expression, networks, clinical observations and multiomics — whatever
 *  the caller supplies; every field is required from the model. */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      question?: string;
      basis?: string[];
      findings?: { title: string; year?: number | null; abstract?: string }[];
      dataHints?: string[];
      maxHypotheses?: number;
    };
    const question = (body.question ?? "").trim();
    if (!question) {
      return NextResponse.json({ error: "question required" }, { status: 400 });
    }
    const sessionUser = await maybeUser(req);
    const max = Math.min(6, Math.max(2, body.maxHypotheses ?? 4));

    const system = `You are a hypothesis-generation agent for scientists. Generate ${max} distinct, testable hypotheses for the research question, derived from the supplied evidence sources. Tag each hypothesis with the sources it draws on ("literature", "dataset", "statistical", "expression", "network", "clinical", "multiomics").

For EVERY hypothesis return ALL fields:
- statement: one crisp, falsifiable sentence (specify direction and, where possible, magnitude or population)
- rationale: why this follows from the evidence (2-3 sentences)
- supportingEvidence: what specifically in the supplied material supports it
- publications: up to 3 papers from the evidence (title + year)
- datasets: real, named datasets relevant to testing it (e.g. TCGA, GTEx, UK Biobank, GEO accession) — never invent accession numbers
- mechanism: the biological mechanism in one or two sentences
- expectedOutcomes: 2-3 measurable predictions
- alternativeExplanations: at least 2 rival accounts that could produce the same pattern
- confounders: at least 2 potential confounding factors
- validationStrategy: the discriminating experiment/analysis design that separates the hypothesis from the alternatives
- limitations: what this design cannot establish
- confidence: "high" | "moderate" | "low" — judged by evidence strength, not optimism

Rules: hypotheses must be distinguishable from each other (not rewordings); every claim traceable to the supplied evidence or clearly marked as proposed; no fabricated citations or dataset accessions.

Return JSON: { "hypotheses": [...] }`;

    const user = `Research question: "${question}"

Evidence sources:
- Literature findings:
${(body.findings ?? []).slice(0, 15).map((f) => `  - ${f.title} (${f.year ?? "n.d."})${f.abstract ? ` — ${f.abstract.slice(0, 180)}` : ""}`).join("\n") || "  (none supplied)"}
- Statistical findings / data hints:
${(body.dataHints ?? body.basis ?? []).slice(0, 10).map((s) => `  - ${s}`).join("\n") || "  (none supplied)"}`;

    const result = await chatJSON<{ hypotheses?: Hypothesis[] }>(system, user, {
      maxTokens: 3200,
      userId: sessionUser?.id,
      action: "hypothesis",
      detail: question,
      preferredModel: sessionUser?.preferredModel,
      bodyFlags: body,
    });

    const hypotheses: Hypothesis[] = ((result?.data?.hypotheses ?? []) as Hypothesis[])
      .filter((h) => h && h.statement)
      .slice(0, max)
      .map((h) => ({
        statement: String(h.statement ?? ""),
        rationale: String(h.rationale ?? ""),
        supportingEvidence: String(h.supportingEvidence ?? ""),
        publications: (h.publications ?? []).slice(0, 3).map((p) => ({ title: String(p.title ?? ""), year: p.year ?? null })),
        datasets: (h.datasets ?? []).slice(0, 5).map(String),
        mechanism: String(h.mechanism ?? ""),
        expectedOutcomes: (h.expectedOutcomes ?? []).slice(0, 4).map(String),
        alternativeExplanations: (h.alternativeExplanations ?? []).slice(0, 4).map(String),
        confounders: (h.confounders ?? []).slice(0, 5).map(String),
        validationStrategy: String(h.validationStrategy ?? ""),
        limitations: String(h.limitations ?? ""),
        confidence: h.confidence === "high" || h.confidence === "low" ? h.confidence : "moderate",
        sources: (h.sources ?? ["literature"]).map(String).filter((s) =>
          ["literature", "dataset", "statistical", "expression", "network", "clinical", "multiomics"].includes(s)
        ),
      }));

    return NextResponse.json({ report: { question, basis: body.basis ?? [], hypotheses } satisfies HypothesisReport });
  } catch (e) {
    const handoff = handoffResponse(e);
    if (handoff) return handoff;
    const msg = e instanceof Error ? e.message : "Hypothesis generation failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
