/**
 * Pure-HTML/CSS bar charts for final outputs (Write docs, pipeline HTML,
 * agent reports). No SVG, no scripts, no internet images — just styled divs
 * that render everywhere, including Word exports and static HTML files.
 * Charts are meant to sit INLINE under their section subheaders.
 */

function esc(s: string): string {
  return (s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function barChartHtml(title: string, bars: { label: string; value: number; display?: string }[], unit = ""): string {
  if (!bars.length) return "";
  const max = Math.max(...bars.map((b) => Math.abs(b.value)), 1e-9);
  const rows = bars
    .map((b) => {
      const pct = Math.max(1.5, Math.round((Math.abs(b.value) / max) * 100));
      const shown = b.display ?? (Number.isInteger(b.value) ? String(b.value) : b.value.toFixed(2));
      return `<tr><td style="padding:2px 8px 2px 0;font-size:12px;color:#374151;white-space:nowrap;">${esc(b.label)}</td>` +
        `<td style="padding:2px 0;width:100%;">` +
        `<div style="background:#E5E7EB;border-radius:4px;height:14px;width:100%;">` +
        `<div style="background:#2563EB;border-radius:4px;height:14px;width:${pct}%;"></div></div></td>` +
        `<td style="padding:2px 0 2px 8px;font-size:12px;color:#1F2937;font-weight:600;white-space:nowrap;">${esc(shown)}${esc(unit)}</td></tr>`;
    })
    .join("");
  return (
    `<div style="margin:14px 0;">` +
    `<p style="font-size:12.5px;font-weight:700;color:#374151;margin:0 0 6px 0;">${esc(title)}</p>` +
    `<table style="border-collapse:collapse;width:100%;max-width:640px;">${rows}</table>` +
    `</div>`
  );
}

/** papers-per-year bar chart */
export function papersBarChart(papers: { title: string; year?: number | null }[]): string {
  if (papers.length < 2) return "";
  const byYear = new Map<number, number>();
  for (const p of papers) if (p.year) byYear.set(p.year, (byYear.get(p.year) ?? 0) + 1);
  const years = [...byYear.entries()].sort((a, b) => a[0] - b[0]).slice(-8);
  if (years.length < 2) return "";
  return barChartHtml(
    `Papers per year (${papers.length} gathered)`,
    years.map(([y, n]) => ({ label: String(y), value: n }))
  );
}

/** most-cited papers bar chart */
export function citationsBarChart(papers: { title: string; citationCount?: number | null }[]): string {
  const withCites = papers
    .filter((p) => (p.citationCount ?? 0) > 0)
    .sort((a, b) => (b.citationCount ?? 0) - (a.citationCount ?? 0))
    .slice(0, 6);
  if (withCites.length < 2) return "";
  return barChartHtml(
    "Most-cited papers",
    withCites.map((p) => ({ label: p.title.slice(0, 44) + (p.title.length > 44 ? "…" : ""), value: p.citationCount ?? 0 }))
  );
}

/**
 * Numeric cells extracted from a comparison table, charted per column —
 * "Sample Size by study" style figures computed from the real cell values.
 */
export function compareMetricCharts(
  compare: {
    title?: string;
    columns: { name: string }[];
    rows: { paper: { title: string }; cells: Record<string, string> }[];
  } | null
): string {
  if (!compare?.rows?.length) return "";
  const out: string[] = [];
  const seen = new Set<string>();
  for (const col of compare.columns) {
    const key = col.name;
    if (seen.has(key)) continue;
    seen.add(key);
    const bars: { label: string; value: number }[] = [];
    for (const row of compare.rows) {
      const raw = (row.cells[key] ?? "").toString();
      /* first number in the cell (handles "n=350", "51 tissues", "r=0.96") */
      const m = raw.match(/-?\d+(?:\.\d+)?/);
      if (m) {
        const v = Number(m[0]);
        if (Number.isFinite(v) && Math.abs(v) > 0) {
          bars.push({ label: row.paper.title.slice(0, 30) + (row.paper.title.length > 30 ? "…" : ""), value: v });
        }
      }
    }
    /* only chart if ≥3 studies expose a numeric value and they differ */
    const uniqueVals = new Set(bars.map((b) => b.value));
    if (bars.length >= 3 && uniqueVals.size > 1) {
      out.push(barChartHtml(`${key} by study — ${bars.length} studies · from the comparison table`, bars.slice(0, 10)));
    }
  }
  return out.slice(0, 3).join(""); // at most 3 metric charts to keep the doc tidy
}

/* ---- structured sections for gap / hypothesis / analysis results ---------- */
/* Shared by the pipeline draft block and the agent runner so every final
 * document (Write doc, pipeline output, agent report) carries the same
 * structured record with inline charts under section headers. */

type GapLike = {
  landscapeSummary?: string;
  sourcesScreened?: number;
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
  }[];
};

type HypLike = {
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

export function gapSectionHtml(gap: GapLike | null | undefined): string {
  const fs = gap?.findings ?? [];
  if (!fs.length) return "";
  const tierLabel: Record<string, string> = {
    established: "Established finding",
    "previously-reported": "Previously reported",
    preliminary: "Preliminary evidence",
    "potentially-unexplored": "Potentially unexplored",
    "unvalidated-hypothesis": "Unvalidated hypothesis",
  };
  /* findings-per-evidence-tier bar chart — always computable, and it makes
   * the confidence of the gap map visible at a glance */
  const tierCounts = new Map<string, number>();
  for (const f of fs) {
    const key = tierLabel[f.tier ?? ""] ?? f.tier ?? "unclassified";
    tierCounts.set(key, (tierCounts.get(key) ?? 0) + 1);
  }
  const tierChart = tierCounts.size >= 2
    ? barChartHtml(
        `Gap findings by evidence tier (${fs.length} findings)`,
        [...tierCounts.entries()].map(([label, n]) => ({ label, value: n }))
      )
    : "";
  return (
    `<h2>Research gaps identified</h2>` +
    tierChart +
    (gap?.landscapeSummary ? `<p>${esc(gap.landscapeSummary)}</p>` : "") +
    `<p><i>${gap?.sourcesScreened ?? 0} sources screened · a missing search hit is never reported as novelty</i></p>` +
    fs.slice(0, 8)
      .map(
        (f) =>
          `<h3>${esc(f.gapType ?? "Gap")}</h3><p>${esc(f.description ?? "")}</p>` +
          (f.tier ? `<p><b>Evidence tier:</b> ${esc(tierLabel[f.tier] ?? f.tier)}</p>` : "") +
          (f.existingEvidence ? `<p><b>Existing evidence:</b> ${esc(f.existingEvidence)}</p>` : "") +
          (f.conflictingEvidence ? `<p><b>Conflicting evidence:</b> ${esc(f.conflictingEvidence)}</p>` : "") +
          (f.knowledgeLimitations ? `<p><b>Knowledge limitations:</b> ${esc(f.knowledgeLimitations)}</p>` : "") +
          (f.potentialNovelty ? `<p><b>Potential novelty:</b> ${esc(f.potentialNovelty)}</p>` : "") +
          (f.recommendedQuestions?.length
            ? `<p><b>Recommended questions:</b></p><ul>${f.recommendedQuestions.map((q) => `<li>${esc(q)}</li>`).join("")}</ul>`
            : "") +
          (f.suggestedDatasets?.length ? `<p><b>Suggested datasets:</b> ${f.suggestedDatasets.map(esc).join(", ")}</p>` : "")
      )
      .join("")
  );
}

export function hypothesisSectionHtml(h: HypLike | null | undefined): string {
  const hs = h?.hypotheses ?? [];
  if (!hs.length) return "";
  /* confidence distribution bar chart */
  const confCounts = new Map<string, number>();
  for (const hyp of hs) {
    const key = (hyp.confidence ?? "unrated").toLowerCase();
    confCounts.set(key, (confCounts.get(key) ?? 0) + 1);
  }
  const confChart = confCounts.size >= 2
    ? barChartHtml(
        `Hypotheses by evidence confidence (${hs.length} total)`,
        ["high", "moderate", "low", "unrated"]
          .filter((k) => confCounts.has(k))
          .map((k) => ({ label: k, value: confCounts.get(k) ?? 0 }))
      )
    : "";
  return (
    `<h2>Generated hypotheses</h2>` +
    confChart +
    hs
      .map(
        (hyp, i) =>
          `<h3>H${i + 1}. ${esc(hyp.statement ?? "")}</h3>` +
          (hyp.confidence ? `<p><b>Confidence:</b> ${esc(hyp.confidence)}</p>` : "") +
          (hyp.rationale ? `<p>${esc(hyp.rationale)}</p>` : "") +
          (hyp.mechanism ? `<p><b>Mechanism:</b> ${esc(hyp.mechanism)}</p>` : "") +
          (hyp.expectedOutcomes?.length
            ? `<p><b>Expected outcomes:</b></p><ul>${hyp.expectedOutcomes.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>`
            : "") +
          (hyp.alternativeExplanations?.length
            ? `<p><b>Alternative explanations:</b></p><ul>${hyp.alternativeExplanations.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>`
            : "") +
          (hyp.confounders?.length ? `<p><b>Confounders:</b> ${hyp.confounders.map(esc).join(", ")}</p>` : "") +
          (hyp.validationStrategy ? `<p><b>Validation strategy:</b> ${esc(hyp.validationStrategy)}</p>` : "") +
          (hyp.limitations ? `<p><b>Limitations:</b> ${esc(hyp.limitations)}</p>` : "")
      )
      .join("")
  );
}

export function analysisSectionHtml(analysis: Record<string, unknown> | null | undefined): string {
  if (!analysis || !Object.keys(analysis).length) return "";
  const r = analysis;
  const charts: string[] = [];
  const desc = (r.descriptive as { column?: string; mean?: number }[] | undefined) ?? [];
  if (desc.length >= 2) {
    charts.push(
      barChartHtml(
        "Mean by column — from the analysis engine",
        desc.slice(0, 8).filter((d) => Number.isFinite(d.mean)).map((d) => ({ label: d.column ?? "?", value: d.mean ?? 0 }))
      )
    );
  }
  const corrs = (r.correlations as { a?: string; b?: string; r?: number; q?: number }[] | undefined) ?? [];
  const corrTable = corrs.length
    ? `<table><thead><tr><th>Pair</th><th>r</th><th>q (BH)</th></tr></thead><tbody>${corrs
        .slice(0, 10)
        .map((c) => `<tr><td>${esc(c.a ?? "")} × ${esc(c.b ?? "")}</td><td>${(c.r ?? 0).toFixed(3)}</td><td>${(c.q ?? 0).toFixed(4)}</td></tr>`)
        .join("")}</tbody></table>`
    : "";
  const ml = r.ml as { model?: string; cvAuc?: number; holdoutAuc?: number; trainAuc?: number; metrics?: { precision?: number; recall?: number; f1?: number } } | undefined;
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
      charts.push(barChartHtml(`Model performance — ${ml.model ?? "model"}`, bars.map((b) => ({ ...b, display: b.value.toFixed(3) }))));
    }
  }
  const meta = r.meta as { model?: string; pooled?: number; i2?: number; effects?: { study?: string; effect?: number }[] } | undefined;
  if (meta?.effects?.length) {
    charts.push(
      barChartHtml(
        `Study effects (${meta.model ?? "meta"} · pooled ${(meta.pooled ?? 0).toFixed(2)}, I²=${(meta.i2 ?? 0).toFixed(0)}%)`,
        meta.effects.slice(0, 10).map((e) => ({ label: e.study ?? "?", value: e.effect ?? 0 }))
      )
    );
  }
  return `<h2>Statistical analysis</h2>${corrTable}${charts.join("")}`;
}
