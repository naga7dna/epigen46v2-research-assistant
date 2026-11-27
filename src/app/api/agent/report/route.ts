import { NextRequest, NextResponse } from "next/server";
import { chatAI, handoffResponse } from "@/lib/ai";
import { db } from "@/lib/db";
import { getOrCreateUserProject, maybeUser } from "@/lib/auth";
import { barChartHtml, papersBarChart, citationsBarChart, gapSectionHtml, hypothesisSectionHtml } from "@/lib/chart-html";

export const maxDuration = 180;

type PaperLite = { title: string; authors?: string; year?: number; journal?: string; citationCount?: number; source?: string };
type CompareLite = { title?: string; columns?: { name: string }[]; rows?: { paper: { title: string }; cells: Record<string, string> }[]; summary?: string };
type GapLite = {
  question?: string;
  landscapeSummary?: string;
  findings?: {
    gapType?: string;
    description?: string;
    tier?: string;
    existingEvidence?: string;
    conflictingEvidence?: string;
    knowledgeLimitations?: string;
    potentialNovelty?: string;
    recommendedQuestions?: string[];
    suggestedDatasets?: string[];
    supportingPublications?: { title: string; year?: number | null }[];
  }[];
  sourcesScreened?: number;
};
type HypothesisLite = {
  question?: string;
  hypotheses?: {
    statement?: string;
    rationale?: string;
    mechanism?: string;
    expectedOutcomes?: string[];
    alternativeExplanations?: string[];
    confounders?: string[];
    validationStrategy?: string;
    limitations?: string;
    confidence?: string;
  }[];
};
type AnalysisLite = {
  profile?: { outcome?: string | null; groupColumn?: string | null; numericColumns?: number };
  executed?: string[];
  skipped?: { method: string; reasons: string[] }[];
  results?: Record<string, unknown>;
};

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function papersToHtml(papers: PaperLite[]): string {
  if (!papers.length) return "";
  return (
    `<h2>Key papers</h2><ul>` +
    papers
      .slice(0, 12)
      .map(
        (p) =>
          `<li><b>${esc(p.title)}</b> — ${esc(p.authors ?? "Unknown")} (${p.year ?? "n.d."})${
            p.journal ? `, <i>${esc(p.journal)}</i>` : ""
          }${p.citationCount ? ` · ${p.citationCount} citations` : ""}</li>`
      )
      .join("") +
    `</ul>`
  );
}

function compareToHtml(compare?: CompareLite): string {
  if (!compare?.rows?.length) return "";
  const cols = compare.columns ?? [];
  let html = `<h2>Comparison of studies</h2><p>${esc(compare.summary ?? "")}</p>`;
  html += `<table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;"><thead><tr><th>Study</th>`;
  for (const c of cols) html += `<th>${esc(c.name)}</th>`;
  html += `</tr></thead><tbody>`;
  for (const row of compare.rows.slice(0, 12)) {
    html += `<tr><td>${esc(row.paper.title)}</td>`;
    for (const c of cols) html += `<td>${esc(row.cells?.[c.name] ?? "—")}</td>`;
    html += `</tr>`;
  }
  html += `</tbody></table>`;
  return html;
}

/* chart helpers (barChartHtml, papersBarChart, citationsBarChart) are shared
 * from @/lib/chart-html — same renderer as pipeline outputs and Write docs. */

/** chart: analysis-engine numeric results (group means, correlations, model metrics) */
function analysisCharts(a?: AnalysisLite): string {
  if (!a?.results) return "";
  const out: string[] = [];
  const r = a.results as Record<string, unknown>;

  /* group means */
  const gt = r.groupTest as { test?: string; n1?: number; n2?: number; groups?: string[]; effect?: number } | undefined;
  const desc = (r.descriptive as { column?: string; mean?: number; n?: number }[] | undefined) ?? [];
  const groupMeans = desc.filter((d) => Number.isFinite(d.mean)).slice(0, 8);
  if (groupMeans.length >= 2) {
    out.push(
      barChartHtml(
        `Mean by column${gt?.test ? ` (${esc(gt.test)})` : ""}`,
        groupMeans.map((d) => ({ label: d.column ?? "?", value: d.mean ?? 0 }))
      )
    );
  }

  /* correlations */
  const corrs = (r.correlations as { a?: string; b?: string; r?: number }[] | undefined) ?? [];
  const corrBars = corrs.filter((c) => Number.isFinite(c.r)).slice(0, 8);
  if (corrBars.length) {
    out.push(
      barChartHtml(
        "Correlation strength (|r|)",
        corrBars.map((c) => ({ label: `${c.a} × ${c.b}`.slice(0, 40), value: Math.abs(c.r ?? 0), display: (c.r ?? 0).toFixed(2) }))
      )
    );
  }

  /* ML metrics */
  const ml = r.ml as { model?: string; cvAuc?: number; holdoutAuc?: number; trainAuc?: number; metrics?: { precision?: number; recall?: number; f1?: number; accuracy?: number } } | undefined;
  if (ml) {
    const bars = [
      { label: "CV AUC", value: ml.cvAuc ?? NaN },
      { label: "Holdout AUC", value: ml.holdoutAuc ?? NaN },
      { label: "Train AUC", value: ml.trainAuc ?? NaN },
      { label: "Precision", value: ml.metrics?.precision ?? NaN },
      { label: "Recall", value: ml.metrics?.recall ?? NaN },
      { label: "F1", value: ml.metrics?.f1 ?? NaN },
    ].filter((b) => Number.isFinite(b.value));
    if (bars.length) {
      out.push(barChartHtml(`Model performance — ${esc(ml.model ?? "model")}`, bars.map((b) => ({ ...b, display: b.value.toFixed(3) }))));
    }
  }

  /* meta-analysis */
  const meta = r.meta as { model?: string; pooled?: number; i2?: number; effects?: { study?: string; effect?: number; wPct?: number }[] } | undefined;
  if (meta?.effects?.length) {
    out.push(
      barChartHtml(
        `Study effects (${esc(meta.model ?? "meta")} · pooled ${(meta.pooled ?? 0).toFixed(2)}, I²=${(meta.i2 ?? 0).toFixed(0)}%)`,
        meta.effects.slice(0, 10).map((e) => ({ label: e.study ?? "?", value: e.effect ?? 0 }))
      )
    );
  }
  return out.join("");
}

/* gap / hypothesis sections share the pipeline renderers (chart-html.ts) so
 * every final document — Write, pipeline output, agent report — shows the
 * same structured record with the same inline bar charts. */
function gapToHtml(gap?: GapLite): string {
  const fs = gap?.findings ?? [];
  if (!fs.length) return "";
  let html = gapSectionHtml(gap);
  if (gap?.sourcesScreened) html += `<p><i>${gap.sourcesScreened} sources screened by the gap agent.</i></p>`;
  for (const f of fs.slice(0, 8)) {
    if (f.supportingPublications?.length) {
      html += `<p><b>Supporting publications:</b></p><ul>${f.supportingPublications.map((p) => `<li>${esc(p.title)}${p.year ? ` (${p.year})` : ""}</li>`).join("")}</ul>`;
    }
  }
  return html;
}

function hypothesisToHtml(h?: HypothesisLite): string {
  return hypothesisSectionHtml(h);
}

function analysisToHtml(a?: AnalysisLite): string {
  if (!a) return "";
  const out: string[] = [`<h2>Statistical analysis</h2>`];
  if (a.executed?.length) out.push(`<p><b>Methods run:</b> ${a.executed.map(esc).join("; ")}</p>`);
  if (a.skipped?.length) {
    out.push(
      `<p><b>Skipped (assumption checks failed):</b></p><ul>` +
        a.skipped.map((s) => `<li>${esc(s.method)} — ${s.reasons.map(esc).join("; ")}</li>`).join("") +
        `</ul>`
    );
  }
  const r = (a.results ?? {}) as Record<string, unknown>;
  const gt = r.groupTest as { test?: string; statistic?: number; p?: number; effect?: number; note?: string } | undefined;
  if (gt) {
    out.push(
      `<p><b>${esc(gt.test ?? "Group test")}:</b> statistic ${Number(gt.statistic ?? 0).toFixed(3)}, p ${Number(gt.p ?? 0).toFixed(4)}${Number.isFinite(gt.effect ?? NaN) ? `, effect ${Number(gt.effect ?? 0).toFixed(3)}` : ""}.</p>`
    );
    if (gt.note) out.push(`<p><i>${esc(gt.note)}</i></p>`);
  }
  const ml = r.ml as { model?: string; cvAuc?: number; holdoutAuc?: number; overfit?: boolean; confusion?: { tp?: number; fp?: number; fn?: number; tn?: number } } | undefined;
  if (ml) {
    out.push(
      `<p><b>ML model (${esc(ml.model ?? "")}):</b> cross-validated AUC ${Number(ml.cvAuc ?? 0).toFixed(3)}, holdout AUC ${Number(ml.holdoutAuc ?? 0).toFixed(3)}${ml.overfit ? " (overfitting detected)" : ""}; confusion TP/FP/FN/TN = ${ml.confusion?.tp ?? 0}/${ml.confusion?.fp ?? 0}/${ml.confusion?.fn ?? 0}/${ml.confusion?.tn ?? 0}.</p>`
    );
  }
  /* charts inline under the section header (#3) */
  out.push(analysisCharts(a));
  return out.join("");
}

/** POST { goal, artifacts } → { html, title } — final agent report */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      goal?: string;
      artifacts?: {
        topic?: string;
        papers?: PaperLite[];
        compare?: CompareLite;
        /* multi-angle comparisons: every table the agent produced */
        compares?: CompareLite[];
        mindmap?: { topic: string; branches?: { label: string }[] };
        summaries?: string[];
        notes?: string[];
        gap?: GapLite;
        hypotheses?: HypothesisLite;
        analysis?: AnalysisLite;
        /* the CSV/XLSX the user attached to the run (if any) */
        dataset?: {
          name: string;
          rowCount: number;
          columnCount: number;
          columns?: { name: string; type?: string }[];
          rows?: Record<string, number | string | null>[];
          profileText?: string;
        };
      };
    };
    const goal = (body.goal ?? "").trim();
    if (!goal) return NextResponse.json({ error: "goal is required" }, { status: 400 });
    const sessionUser = await maybeUser(req);
    const art = body.artifacts ?? {};
    /* every comparison table (multi-angle comparisons), latest last */
    const compareTables = art.compares?.length ? art.compares : art.compare ? [art.compare] : [];

    const system = `You are the reporting module of a research agent. You are given a research goal and the evidence the agent gathered (papers, a comparison table, a topic map, notes, research gaps, hypotheses, statistical analysis results). Write the BODY of the final research report as clean HTML.

Rules:
- Use only <h2>, <h3>, <p>, <ul>, <li>, <b>, <i> tags. No markdown, no <style>, no scripts.
- Structure: Executive summary → Key findings (3-6 bullets) → Detailed synthesis (2-4 paragraphs) → Gaps & future directions (integrate the gap findings with their evidence tiers if provided) → short Conclusion.
- If hypotheses were generated, weave the strongest ones into the future-directions section with their confidence levels.
- If statistical analysis was run, state its methods and the exact numbers given; respect methods listed as skipped (assumption failures).
- Ground every claim in the gathered evidence; cite papers inline as (Author, Year) or (First author et al., Year) when the title implies it; never invent numbers that are not in the evidence.
- 400-700 words. Professional, precise, no filler.`;

    const evidence = `Goal: "${goal}"
Topic map branches: ${(art.mindmap?.branches ?? []).map((b) => b.label).slice(0, 10).join("; ") || "(none)"}
Comparison tables: ${compareTables.length}${compareTables.map((t, i) => `\n  Table ${i + 1} (${t.rows?.length ?? 0} studies; columns: ${(t.columns ?? []).map((c) => c.name).join(", ")}) — ${t.summary ?? ""}`).join("")}
Papers gathered:\n${(art.papers ?? []).slice(0, 12).map((p) => `- ${p.title} (${p.authors ?? "?"}, ${p.year ?? "n.d."}${p.journal ? `, ${p.journal}` : ""})`).join("\n") || "(none)"}
${art.gap?.findings?.length ? `Research gaps identified (${art.gap.findings.length}, screened ${art.gap.sourcesScreened ?? 0} sources):\n${art.gap.findings.slice(0, 6).map((f) => `- [${f.tier ?? "?"}] ${f.gapType ?? "gap"}: ${f.description ?? ""}${f.potentialNovelty ? ` (novelty: ${f.potentialNovelty})` : ""}`).join("\n")}` : ""}
${art.hypotheses?.hypotheses?.length ? `Hypotheses generated:\n${art.hypotheses.hypotheses.map((h, i) => `- H${i + 1} (${h.confidence ?? "?"}): ${h.statement ?? ""}`).join("\n")}` : ""}
${art.analysis?.executed?.length ? `Statistical analysis executed: ${art.analysis.executed.join("; ")}${art.analysis.skipped?.length ? `; skipped: ${art.analysis.skipped.map((s) => `${s.method} (${s.reasons.join("; ")})`).join(", ")}` : ""}` : ""}
${art.dataset ? `User-attached dataset: ${art.dataset.name} — ${art.dataset.rowCount} rows × ${art.dataset.columnCount} columns\n${art.dataset.profileText ?? ""}` : ""}
${(art.summaries ?? []).length ? `Working notes:\n- ${(art.summaries ?? []).slice(0, 6).join("\n- ")}` : ""}`;

    const result = await chatAI(
      [
        { role: "system", content: system },
        { role: "user", content: evidence },
      ],
      {
        maxTokens: 3000,
        userId: sessionUser?.id,
        action: "agent-report",
        detail: goal,
        preferredModel: sessionUser?.preferredModel,
        bodyFlags: body,
      }
    );

    let aiHtml = result?.text ?? "";
    /* strip code fences if the model added them */
    aiHtml = aiHtml.replace(/```(?:html)?/g, "").trim();

    const fallbackHtml = `<h2>Executive summary</h2><p>This report was assembled for the goal “${esc(goal)}”. The agent gathered ${
      art.papers?.length ?? 0
    } papers${compareTables.length ? ` across ${compareTables.length} comparison table${compareTables.length > 1 ? "s" : ""}` : ""}.</p><h2>Evidence gathered</h2>${papersToHtml(
      art.papers ?? []
    )}${compareTables.map((t) => compareToHtml(t)).join("")}<h2>Conclusion</h2><p>Review the evidence above and use the Write stage to expand this draft.</p>`;

    const html = aiHtml || fallbackHtml;
    /* append the structured sections the agent actually produced — charts sit
     * inline under their section headers (#3), no separate viz tab */
    const sections: string[] = [];
    if (art.papers?.length) sections.push(papersToHtml(art.papers ?? []));
    if (art.papers?.length) sections.push(papersBarChart(art.papers) + citationsBarChart(art.papers));
    /* every comparison table (multi-angle comparisons from several steps) */
    for (const t of compareTables) sections.push(compareToHtml(t));
    /* the attached dataset: profile + head-of-data table */
    if (art.dataset) {
      const cols = (art.dataset.columns ?? []).slice(0, 10);
      const head = (art.dataset.rows ?? [])
        .slice(0, 8)
        .map((r) => `<tr>${cols.map((c) => `<td>${esc(String(r[c.name] ?? ""))}</td>`).join("")}</tr>`)
        .join("");
      sections.push(
        `<h2>Attached dataset — ${esc(art.dataset.name)}</h2>` +
          `<p><i>${art.dataset.rowCount} rows × ${art.dataset.columnCount} columns</i></p>` +
          (cols.length
            ? `<table><thead><tr>${cols.map((c) => `<th>${esc(c.name)}${c.type ? ` <i>(${esc(c.type)})</i>` : ""}</th>`).join("")}</tr></thead><tbody>${head}</tbody></table>`
            : "") +
          (art.dataset.columnCount > 10 ? `<p><i>…and ${art.dataset.columnCount - 10} more columns</i></p>` : "")
      );
    }
    if (art.gap?.findings?.length) sections.push(gapToHtml(art.gap));
    if (art.hypotheses?.hypotheses?.length) sections.push(hypothesisToHtml(art.hypotheses));
    if (art.analysis?.executed?.length || art.analysis?.results) sections.push(analysisToHtml(art.analysis));
    const withSections = html + sections.filter(Boolean).join("\n");
    const withReferences =
      withSections +
      (art.papers?.length
        ? `<h2>References</h2><ol>${art.papers
            .slice(0, 12)
            .map(
              (p) =>
                `<li>${esc(p.title)}. ${esc(p.authors ?? "Unknown")} (${p.year ?? "n.d."})${
                  p.journal ? `, ${esc(p.journal)}` : ""
                }.</li>`
            )
            .join("")}</ol>`
        : "");

    /* persist as an agent-report document so it lands in the Write stage */
    let documentId: string | null = null;
    try {
      const project = await getOrCreateUserProject(sessionUser);
      const title = `Agent report — ${goal.slice(0, 80)}`;
      const doc = await db.document.create({
        data: {
          projectId: project.id,
          title,
          content: withReferences,
          kind: "agent-report",
        },
      });
      documentId = doc.id;
    } catch {
      /* best-effort */
    }

    return NextResponse.json({
      html: withReferences,
      documentId,
      provider: result?.provider,
      model: result?.model,
      thinking:
        "Reviewed every artifact the agent gathered, grouped findings by theme, flagged what the evidence does and does not support, then wrote the synthesis with inline citations.",
    });
  } catch (e) {
    const handoff = handoffResponse(e);
    if (handoff) return handoff;
    const msg = e instanceof Error ? e.message : "Report failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
