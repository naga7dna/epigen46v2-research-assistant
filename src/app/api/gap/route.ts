import { NextRequest, NextResponse } from "next/server";
import { chatJSON, handoffResponse } from "@/lib/ai";
import { db } from "@/lib/db";
import { getOrCreateUserProject, maybeUser } from "@/lib/auth";
import type { EvidenceTier, GapFinding, GapReport, Paper } from "@/lib/types";

export const maxDuration = 120;

/* --------------------------------------------------------------- types ---- */
/* EvidenceTier, GapFinding and GapReport live in src/lib/types.ts (shared with
 * the pipeline engine and the agent) — only local aliases here. */

/* ---------------------------------------------------- Semantic Scholar ----- */

type S2Paper = {
  paperId?: string;
  title?: string;
  year?: number | null;
  citationCount?: number | null;
  venue?: string | null;
  journal?: { name?: string } | null;
  abstract?: string | null;
};

async function searchS2(query: string, limit = 20): Promise<S2Paper[]> {
  const url =
    `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}` +
    `&limit=${limit}&fields=title,year,citationCount,venue,journal,abstract`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (res.status === 429) {
        await new Promise((r) => setTimeout(r, 1500 + attempt * 1500));
        continue;
      }
      if (!res.ok) return [];
      const json = (await res.json()) as { data?: S2Paper[] };
      return json.data ?? [];
    } catch {
      /* retry */
    }
  }
  return [];
}

/* ---------------------------------------------------------------- route --- */

/** POST { question, papers? } — Research Gap Detection.
 *  Every finding carries an evidence tier, and "no search hit" is NEVER
 *  reported as novelty: absent evidence is labeled potentially-unexplored or
 *  unvalidated-hypothesis, with the reason stated. */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { question?: string; papers?: Paper[]; scope?: string };
    const question = (body.question ?? "").trim();
    if (!question) {
      return NextResponse.json({ error: "question required" }, { status: 400 });
    }
    const sessionUser = await maybeUser(req);
    const project = await getOrCreateUserProject(sessionUser);

    /* literature: user's saved papers (their workspace) + fresh S2 sweep */
    let saved: Paper[] = [];
    try {
      const rows = await db.savedPaper.findMany({ where: { projectId: project.id }, take: 30 });
      saved = rows.map((p) => ({
        id: p.id,
        title: p.title,
        authors: p.authors,
        year: p.year ?? 2022,
        citationCount: p.citationCount ?? 0,
        journal: p.journal ?? "",
        abstract: p.abstract ?? undefined,
        source: p.source ?? undefined,
      })) as Paper[];
    } catch {
      /* best effort */
    }
    const supplied = (body.papers ?? saved).slice(0, 25);
    const sweep = await searchS2(question, 20);
    const s2AsPaper: { title: string; year: number | null; venue: string | null; citations: number | null; abstract: string | null }[] = sweep.map((p) => ({
      title: p.title ?? "",
      year: p.year ?? null,
      venue: p.journal?.name ?? p.venue ?? null,
      citations: p.citationCount ?? null,
      abstract: p.abstract ? p.abstract.slice(0, 400) : null,
    }));

    const system = `You are a research-gap detection agent for scientists. Compare the existing literature below against the proposed research question and identify genuine gaps.

You MUST classify every finding with exactly one tier:
- "established": replicated across many studies (textbook-level)
- "previously-reported": claimed in at least one peer-reviewed paper
- "preliminary": single small study, preprint, conference talk
- "potentially-unexplored": no direct hit BUT adjacent evidence exists — say what the adjacent evidence is
- "unvalidated-hypothesis": proposed here; no supporting literature found

HARD RULES:
1. NEVER claim novelty just because the search returned no matching paper. Absence of evidence is not evidence of absence. If nothing was found, tier must be "potentially-unexplored" (with the adjacent evidence named) or "unvalidated-hypothesis" — and the knowledgeLimitations field must say explicitly that the absence may reflect search coverage.
2. Distinguish established findings from preliminary ones by replication and venue quality, not by how recent they are.
3. Conflicting evidence must be stated as conflicting, not averaged away.

Find 4-7 gaps covering, where they genuinely exist: understudied areas, unexplored biological mechanisms, missing populations, missing experimental conditions, contradictory findings, understudied genes, unexplored pathways, methodological limitations, dataset limitations, opportunities for independent validation.

For each gap return: gapType (one of the categories above), description, supportingPublications (up to 3 from the evidence, with year and venue), existingEvidence, conflictingEvidence (empty string if none), knowledgeLimitations, tier, potentialNovelty (what would be genuinely new — must follow the tier rules), recommendedQuestions (2-3), experimentalApproaches (2-3 concrete designs), suggestedDatasets (2-3 real, named resources).

Return JSON: { "landscapeSummary": "<3-4 sentences>", "findings": [...] }`;

    const user = `Research question: "${question}"${body.scope ? `\nScope: ${body.scope}` : ""}

EVIDENCE — user's saved papers:
${supplied.length ? supplied.map((p) => `- ${p.title} (${p.year}${p.journal ? `, ${p.journal}` : ""})${p.abstract ? ` — ${p.abstract.slice(0, 160)}` : ""}`).join("\n") : "(none saved)"}

EVIDENCE — fresh literature sweep (top ${s2AsPaper.length}):
${s2AsPaper.map((p) => `- ${p.title} (${p.year ?? "n.d."}${p.venue ? `, ${p.venue}` : ""}${p.citations ? `, ${p.citations} cites` : ""})${p.abstract ? ` — ${p.abstract.slice(0, 160)}` : ""}`).join("\n") || "(no results returned)"}`;

    const result = await chatJSON<{ landscapeSummary?: string; findings?: Omit<GapFinding, "supportingPublications">[] & { supportingPublications?: GapFinding["supportingPublications"] }[]; error?: string }>(
      system,
      user,
      {
        maxTokens: 3000,
        userId: sessionUser?.id,
        action: "gap",
        detail: question,
        preferredModel: sessionUser?.preferredModel,
        bodyFlags: body,
      }
    );

    const raw = ((result?.data ?? {}) as { landscapeSummary?: string; findings?: GapFinding[] });
    const findings: GapFinding[] = (raw.findings ?? [])
      .filter((f) => f && f.description)
      .slice(0, 8)
      .map((f) => ({
        gapType: String(f.gapType ?? "understudied area"),
        description: String(f.description ?? ""),
        supportingPublications: (f.supportingPublications ?? []).slice(0, 3).map((p) => ({
          title: String(p.title ?? ""),
          year: p.year ?? null,
          venue: p.venue ?? null,
        })),
        existingEvidence: String(f.existingEvidence ?? ""),
        conflictingEvidence: String(f.conflictingEvidence ?? ""),
        knowledgeLimitations: String(f.knowledgeLimitations ?? ""),
        tier: (["established", "previously-reported", "preliminary", "potentially-unexplored", "unvalidated-hypothesis"] as const).includes(f.tier as never)
          ? (f.tier as EvidenceTier)
          : "preliminary",
        potentialNovelty: String(f.potentialNovelty ?? ""),
        recommendedQuestions: (f.recommendedQuestions ?? []).slice(0, 4).map(String),
        experimentalApproaches: (f.experimentalApproaches ?? []).slice(0, 4).map(String),
        suggestedDatasets: (f.suggestedDatasets ?? []).slice(0, 4).map(String),
      }));

    const report: GapReport = {
      question,
      landscapeSummary: raw.landscapeSummary ?? "",
      findings,
      noveltyDiscipline:
        "Tiers separate replicated knowledge from single-study claims and from absence-of-evidence. A missing search hit is reported as potentially-unexplored or unvalidated-hypothesis — never as novel.",
      sourcesScreened: supplied.length + s2AsPaper.length,
    };
    return NextResponse.json({ report });
  } catch (e) {
    const handoff = handoffResponse(e);
    if (handoff) return handoff;
    const msg = e instanceof Error ? e.message : "Gap analysis failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
