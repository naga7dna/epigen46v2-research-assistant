import { NextRequest, NextResponse } from "next/server";
import { chatAI, handoffResponse } from "@/lib/ai";
import { maybeUser } from "@/lib/auth";

export const maxDuration = 120;

/**
 * ChatGPT-style quick answer for the Research Agent (non-Full-Agent mode).
 *
 * The user asks a question → we fetch REAL papers from Semantic Scholar →
 * the model answers in markdown grounded in those papers, citing them
 * inline. An attached CSV/XLSX profile (parsed client-side) is included as
 * context so data questions can be answered too.
 */

type S2Paper = {
  title?: string;
  year?: number | null;
  citationCount?: number | null;
  venue?: string | null;
  journal?: { name?: string } | null;
  authors?: { name?: string }[] | null;
  abstract?: string | null;
  externalIds?: Record<string, string> | null;
  url?: string | null;
};

/** Europe PMC fallback when Semantic Scholar is rate-limited (common). */
async function searchEuropePmc(query: string): Promise<S2Paper[]> {
  const url =
    `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}` +
    `&format=json&pageSize=8&resultType=core`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return [];
    const json = (await res.json()) as {
      resultList?: {
        result?: {
          title?: string;
          authorString?: string;
          pubYear?: string;
          journalTitle?: string;
          citedByCount?: number;
          abstractText?: string;
          doi?: string;
        }[];
      };
    };
    return (json.resultList?.result ?? []).map((r) => ({
      title: r.title ?? undefined,
      year: r.pubYear ? Number(r.pubYear) : null,
      citationCount: r.citedByCount ?? null,
      journal: r.journalTitle ? { name: r.journalTitle } : null,
      authors: r.authorString
        ? r.authorString.split(",").slice(0, 6).map((a) => ({ name: a.trim().replace(/\.$/, "") }))
        : null,
      abstract: r.abstractText ?? null,
      externalIds: r.doi ? { DOI: r.doi } : null,
      url: r.doi ? `https://doi.org/${r.doi}` : null,
    }));
  } catch {
    return [];
  }
}

/** real papers for the answer: Semantic Scholar first, Europe PMC fallback. */
async function searchPapers(query: string): Promise<S2Paper[]> {
  const run = async (q: string): Promise<S2Paper[]> => {
    const url =
      `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(q)}` +
      `&limit=8&fields=title,year,citationCount,venue,journal,authors,abstract,externalIds,url`;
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
  };

  /* long natural-language questions often return nothing on S2 — try a
   * shortened keyword query (first ~8 significant words) */
  const direct = await run(query);
  if (direct.length > 0) return direct;
  const short = query
    .replace(/[?.,!]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !/^(what|which|how|does|the|and|for|about|recent|studies|say|tell|best|most|from|with|that|this|are|into|their)$/i.test(w))
    .slice(0, 8)
    .join(" ");

  const s2 = short && short.toLowerCase() !== query.toLowerCase() ? await run(short) : [];
  if (s2.length > 0) return s2;
  /* S2 exhausted (often 429 rate limits) → Europe PMC, a different database */
  const epmc = await searchEuropePmc(short || query);
  if (epmc.length > 0) return epmc;
  return short ? searchEuropePmc(query) : [];
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      question?: string;
      history?: { role: "user" | "assistant"; content: string }[];
      datasetProfile?: string;
    };
    const question = (body.question ?? "").trim();
    if (!question) return NextResponse.json({ error: "question is required" }, { status: 400 });
    const sessionUser = await maybeUser(req);

    /* 1) real papers for grounding */
    const papers = await searchPapers(question.slice(0, 200));
    const papersCtx = papers
      .filter((p) => p.title)
      .slice(0, 6)
      .map(
        (p, i) =>
          `[${i + 1}] "${p.title}" (${p.authors?.[0]?.name ?? "Unknown"}${(p.authors?.length ?? 0) > 1 ? " et al." : ""}, ${p.year ?? "n.d."}${p.journal?.name || p.venue ? `, ${p.journal?.name ?? p.venue}` : ""}; citations: ${p.citationCount ?? 0})${p.abstract ? ` abstract: ${p.abstract.replace(/\s+/g, " ").slice(0, 300)}` : ""}`
      )
      .join("\n");

    /* 2) answer grounded in the papers (+ attached dataset if any) */
    const noPapers = "NO papers were retrieved from the databases for this question. Answer from your own knowledge, do NOT use [n] citations, and say plainly that you could not retrieve papers right now.";
    const system = `You are the quick-answer mode of a research agent — like ChatGPT, but every claim about research is grounded in REAL papers you are given. Respond in English only.

Rules:
- Answer directly and helpfully in MARKDOWN: short intro, then the substance. Use **bold** for key terms, bullet lists for enumerations, and a markdown table when comparing things.
- Ground research claims in the provided papers and cite them inline as [1], [2]… matching the numbered list. Do NOT invent papers, numbers or citations.
${papersCtx ? "" : `- ${noPapers}\n`}- If an attached dataset profile is provided, use its real column names, types and statistics when answering data questions.
- Keep it conversational and concise: 150-350 words unless the question genuinely needs more. No meta commentary, no "As an AI".`;

    const history = (body.history ?? []).slice(-6);
    const userParts = [`Question: ${question}`];
    if (papersCtx) userParts.push(`\nReal papers from academic databases (cite these as [n]):\n${papersCtx}`);
    if (body.datasetProfile) userParts.push(`\nUser's attached dataset (CSV/XLSX parsed in their browser):\n${body.datasetProfile}`);

    const result = await chatAI(
      [
        { role: "system", content: system },
        ...history,
        { role: "user", content: userParts.join("\n") },
      ],
      {
        maxTokens: 2200,
        userId: sessionUser?.id,
        action: "agent-chat",
        detail: question,
        preferredModel: sessionUser?.preferredModel,
        bodyFlags: body,
      }
    );

    if (!result) return NextResponse.json({ error: "The answer service is unavailable right now." }, { status: 503 });

    /* 3) paper cards for the UI (title/authors/year/journal/link) */
    const cards = papers
      .filter((p) => p.title)
      .slice(0, 5)
      .map((p) => ({
        title: p.title as string,
        authors: p.authors?.slice(0, 3).map((a) => a.name).filter(Boolean).join(", ") || undefined,
        year: p.year ?? null,
        journal: p.journal?.name ?? p.venue ?? undefined,
        citationCount: p.citationCount ?? null,
        url: p.url ?? (p.externalIds?.DOI ? `https://doi.org/${p.externalIds.DOI}` : null),
      }));

    return NextResponse.json({
      answer: result.text.trim(),
      papers: cards,
      provider: result.provider,
      model: result.model,
    });
  } catch (e) {
    const handoff = handoffResponse(e);
    if (handoff) return handoff;
    const msg = e instanceof Error ? e.message : "Answer failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
