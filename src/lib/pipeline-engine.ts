"use client";

/**
 * Shared workflow execution engine for epigen46 v2.
 *
 * Runs one step of a research workflow (search, compare, mindmap, screen,
 * draft, export…) against the real APIs. Used by BOTH:
 *  - the DESIGN stage's visual pipeline runner
 *  - the RESEARCH AGENT's autonomous executor
 *
 * Upstream data (papers found by a search step, a comparison table produced by
 * a compare step…) flows into downstream steps.
 */

import { apiPost } from "./client-ai";
import { useEpigenStore } from "./store";
import { cellValue } from "./visualizations";
import { analysisSectionHtml, barChartHtml, citationsBarChart, compareMetricCharts, gapSectionHtml, hypothesisSectionHtml, papersBarChart } from "./chart-html";
import type { CompareTableData, GapReport, HypothesisReport, MindMapData, Paper, PipelineToolId } from "./types";

/** HTML section describing an attached CSV/XLSX: profile + head-of-data table */
function datasetSectionHtml(ds: NonNullable<UpstreamData["dataset"]> | null | undefined): string {
  if (!ds) return "";
  const cols = ds.columns.slice(0, 10);
  const head = ds.rows
    .slice(0, 8)
    .map((r) => `<tr>${cols.map((c) => `<td>${r[c.name] ?? ""}</td>`).join("")}</tr>`)
    .join("");
  return (
    `<h2>Attached dataset — ${ds.name}</h2>` +
    `<p><i>${ds.rowCount} rows × ${ds.columnCount} columns</i></p>` +
    `<table><thead><tr>${cols.map((c) => `<th>${c.name}</th>`).join("")}</tr></thead><tbody>${head}</tbody></table>` +
    (ds.columnCount > 10 ? `<p><i>…and ${ds.columnCount - 10} more columns</i></p>` : "")
  );
}

export type UpstreamData = {
  papers?: Paper[];
  compare?: CompareTableData | null;
  /* every comparison table produced in the run (multiple compare steps =
   * multiple dimension families); compare above stays the LATEST table */
  compares?: CompareTableData[];
  mindmap?: MindMapData | null;
  text?: string;
  documentId?: string;
  docTitle?: string;
  gap?: GapReport | null;
  hypotheses?: HypothesisReport | null;
  analysis?: Record<string, unknown> | null;
  /* user-attached CSV/XLSX dataset (parsed client-side, injected by the runner) */
  dataset?: {
    name: string;
    rowCount: number;
    columnCount: number;
    columns: { name: string; type: string }[];
    rows: Record<string, number | string | null>[];
    profileText: string;
  } | null;
};

export type StepSpec = {
  tool: PipelineToolId;
  input: string;
  title?: string;
  config?: Record<string, string | boolean | number>;
};

export type StepOutcome = {
  summary: string;
  artifacts: string[];
  data: UpstreamData;
};

/* --------------------- fuzzy title matching (AI echoes) -------------------- */

export function normalizeTitle(t: string): string {
  return t
    .toLowerCase()
    .replace(/\((?:19|20)\d{2}[a-z]?\)/g, " ") // strip (2019) style years
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Match an AI-returned title (which may carry echoed metadata) to a paper. */
export function findPaperByTitle<T extends { title: string }>(
  title: string,
  papers: T[]
): T | undefined {
  const nt = normalizeTitle(title);
  if (!nt) return undefined;
  let hit = papers.find((p) => normalizeTitle(p.title) === nt);
  if (hit) return hit;
  hit = papers.find((p) => {
    const np = normalizeTitle(p.title);
    if (!np) return false;
    return np.includes(nt) || nt.includes(np);
  });
  return hit;
}

function mergeUpstream(list: UpstreamData[]): UpstreamData {
  const merged: UpstreamData = {};
  for (const u of list) {
    if (u.papers?.length) merged.papers = [...(merged.papers ?? []), ...u.papers];
    if (u.compare) {
      merged.compare = u.compare;
      /* keep EVERY comparison table (multi-angle comparisons from several
       * compare steps all land in the final document) */
      merged.compares = [...(merged.compares ?? []), u.compare];
    }
    if (u.mindmap) merged.mindmap = u.mindmap;
    if (u.text) merged.text = `${merged.text ?? ""}\n\n${u.text}`.trim();
    if (u.documentId) merged.documentId = u.documentId;
    if (u.docTitle) merged.docTitle = u.docTitle;
    if (u.gap) merged.gap = u.gap;
    if (u.hypotheses) merged.hypotheses = u.hypotheses;
    if (u.analysis) merged.analysis = u.analysis;
    if (u.dataset) merged.dataset = u.dataset;
  }
  /* de-duplicate papers by title */
  if (merged.papers) {
    const seen = new Set<string>();
    merged.papers = merged.papers.filter((p) => {
      const k = p.title.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }
  return merged;
}

async function savePaper(p: Paper): Promise<void> {
  try {
    await fetch("/api/project", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(p),
    });
  } catch {
    /* best effort */
  }
}

/**
 * Execute one workflow step. Throws Error with a readable message on failure.
 *
 * `input` may be empty: then the step infers its input from upstream results
 * (search query ← topic text, compare prompt ← upstream topic, screen criteria
 * ← nothing sensible → error), so users can wire Topic → Search → Compare
 * without typing the same text three times.
 */
export function inferInput(
  tool: PipelineToolId,
  input: string,
  up: UpstreamData,
  storeTopic: string
): string {
  if (input.trim()) return input.trim();
  switch (tool) {
    case "search":
    case "compare":
    case "mindmap":
    case "brainstorm":
    case "trends":
    case "topic":
    case "outline":
    case "gap":
    case "hypothesis":
      return (up.text ?? "").trim() || storeTopic;
    case "related":
      return (up.papers ?? [])[0]?.title ?? "";
    case "screen":
      return (up.text ?? "").split("\n")[0]?.slice(0, 200) ?? "";
    case "summarize":
    case "draft":
    case "note":
      return (up.text ?? "").trim() || storeTopic;
    case "analyze":
      return (up.text ?? "").trim() || storeTopic;
    case "dataset":
      return (up.dataset?.profileText ?? "").trim() || storeTopic;
    default:
      return "";
  }
}

export async function executeStep(
  step: StepSpec,
  upstreamList: UpstreamData[]
): Promise<StepOutcome> {
  const up = mergeUpstream(upstreamList);
  const input = inferInput(step.tool, step.input, up, useEpigenStore.getState().topic);
  const store = useEpigenStore.getState();
  const cfg = step.config ?? {};

  switch (step.tool) {
    case "topic": {
      if (!input) throw new Error("Set the topic text in the node");
      store.setTopic(input);
      return {
        summary: `Topic set: “${input}”`,
        artifacts: [`Topic: ${input}`],
        data: { text: input },
      };
    }

    case "search": {
      if (!input) throw new Error("Set a search query in the node");
      const data = await apiPost<{ papers?: Paper[]; error?: string }>("/api/papers/search", {
        query: input,
      });
      const papers = data.papers ?? [];
      if (papers.length === 0) throw new Error(data.error ?? "No papers found");
      let saved = 0;
      if (cfg.autoSave === true) {
        const max = Number(cfg.maxSave ?? 5);
        for (const p of papers.slice(0, max)) {
          await savePaper(p);
          saved++;
        }
        await useEpigenStore.getState().refreshProject();
      }
      return {
        summary: `${papers.length} papers found${saved ? ` · ${saved} saved to Review` : ""}`,
        artifacts: papers.slice(0, 5).map((p) => p.title),
        data: { papers },
      };
    }

    case "related": {
      if (!input) throw new Error("Set the seed paper title");
      const data = await apiPost<{ papers?: Paper[]; error?: string }>("/api/papers/related", {
        title: input,
      });
      const papers = data.papers ?? [];
      if (papers.length === 0) throw new Error(data.error ?? "No related papers found");
      return {
        summary: `${papers.length} papers related to “${input.slice(0, 50)}”`,
        artifacts: papers.slice(0, 5).map((p) => p.title),
        data: { papers },
      };
    }

    case "compare": {
      if (!input) throw new Error("Set the comparison prompt");
      const data = await apiPost<{ table?: CompareTableData; error?: string }>("/api/compare", {
        prompt: input,
      });
      if (!data.table) throw new Error(data.error ?? "Comparison failed");
      useEpigenStore.getState().setCompareTable(data.table);
      return {
        summary: `Table “${data.table.title}” — ${data.table.rows.length} studies × ${data.table.columns.length} columns (${data.table.sourcesScreened} sources screened)`,
        artifacts: data.table.rows.slice(0, 5).map((r) => r.paper.title),
        data: { compare: data.table },
      };
    }

    case "mindmap": {
      if (!input) throw new Error("Set the topic");
      const data = await apiPost<{ mindmap?: MindMapData; error?: string }>("/api/mindmap", {
        topic: input,
      });
      if (!data.mindmap) throw new Error(data.error ?? "Topic map failed");
      useEpigenStore.getState().setMindmap(data.mindmap);
      useEpigenStore.getState().setTopic(input);
      return {
        summary: `Mapped “${input}” — ${data.mindmap.branches?.length ?? 0} clusters, ${data.mindmap.displayCount}`,
        artifacts: (data.mindmap.branches ?? []).slice(0, 6).map((b) => b.label),
        data: { mindmap: data.mindmap, text: input },
      };
    }

    case "brainstorm": {
      if (!input) throw new Error("Set the topic");
      const data = await apiPost<{
        cards?: { letter: string; title: string; idea: string }[];
        error?: string;
      }>("/api/brainstorm", { topic: input });
      const cards = data.cards ?? [];
      if (cards.length === 0) throw new Error(data.error ?? "Brainstorm failed");
      return {
        summary: `${cards.length} SCAMPER ideas for “${input}”`,
        artifacts: cards.map((c) => `${c.letter} — ${c.title}`),
        data: { text: cards.map((c) => c.idea).join("\n") },
      };
    }

    case "trends": {
      if (!input) throw new Error("Set the topic");
      const data = await apiPost<{ synthesis?: string; error?: string }>("/api/trends", {
        topic: input,
      });
      if (!data.synthesis) throw new Error(data.error ?? "Trends failed");
      return {
        summary: `Trend synthesis for “${input}” ready`,
        artifacts: [data.synthesis.slice(0, 120) + "…"],
        data: { text: data.synthesis },
      };
    }

    case "screen": {
      const papers = (up.papers ?? store.savedPapers).slice(0, 20);
      if (papers.length === 0) throw new Error("No papers to screen — run a search step first");
      if (!input) throw new Error("Set the inclusion criteria");
      const data = await apiPost<{
        decisions?: { title: string; decision: "included" | "excluded" | "maybe"; rationale: string; confidence: number }[];
        error?: string;
      }>("/api/review/screen", {
        criteria: input,
        papers: papers.map((p) => ({
          title: p.title,
          authors: p.authors,
          year: p.year,
          journal: p.journal,
          abstract: p.abstract,
        })),
      });
      const decisions = data.decisions ?? [];
      if (decisions.length === 0) throw new Error(data.error ?? "Screening failed");
      const counts = {
        included: decisions.filter((d) => d.decision === "included").length,
        maybe: decisions.filter((d) => d.decision === "maybe").length,
        excluded: decisions.filter((d) => d.decision === "excluded").length,
      };
      /* apply to saved papers when asked */
      if (cfg.apply === true) {
        for (const d of decisions) {
          const paper = findPaperByTitle(
            d.title,
            useEpigenStore.getState().savedPapers
          );
          if (paper) {
            useEpigenStore.getState().setSavedPaperScreen(paper.id, d.decision);
            fetch("/api/papers/screen", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ paperId: paper.id, screenStatus: d.decision }),
            }).catch(() => {});
          }
        }
      }
      return {
        summary: `${decisions.length} papers screened — ${counts.included} in, ${counts.maybe} maybe, ${counts.excluded} out${cfg.apply === true ? " (applied to Review)" : ""}`,
        artifacts: decisions
          .slice(0, 5)
          .map((d) => `${d.decision.toUpperCase()} (${d.confidence}%) — ${d.title.slice(0, 70)}`),
        data: {
          papers: papers.filter((p) => {
            const d = decisions.find((x) => findPaperByTitle(x.title, [p]));
            return !d || d.decision !== "excluded";
          }),
          text: decisions.map((d) => `${d.decision}: ${d.title} — ${d.rationale}`).join("\n"),
        },
      };
    }

    case "summarize": {
      const source =
        up.text ??
        (up.papers ?? [])
          .map((p) => `${p.title} (${p.authors}, ${p.year}): ${p.abstract ?? ""}`)
          .join("\n\n");
      if (!source.trim()) throw new Error("Nothing to summarize — connect a step with content first");
      const data = await apiPost<{ html?: string; error?: string }>("/api/write/assist", {
        mode: "summarize",
        selection: source.slice(0, 6000),
        docTitle: step.title ?? "Pipeline summary",
      });
      if (!data.html) throw new Error(data.error ?? "Summarization failed");
      const text = data.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      return {
        summary: text.slice(0, 140) + "…",
        artifacts: [text.slice(0, 200) + "…"],
        data: { text },
      };
    }

    case "draft": {
      const topic = input || up.text || store.topic;
      if (!topic) throw new Error("Set what the document should cover (or connect a Topic node)");
      const papers = up.papers ?? store.savedPapers.filter((p) => p.screenStatus !== "excluded");
      const type = cfg.type === "paper" ? "paper" : "literature";
      /* structured record appended after the AI prose: gap findings (tiered),
       * hypotheses, analysis results + inline bar charts under the headers */
      const appendSections = [
        up.papers?.length ? papersBarChart(up.papers) + citationsBarChart(up.papers) : "",
        /* every comparison table from the run, each with its own charts */
        ...(up.compares ?? (up.compare ? [up.compare] : [])).map((t) =>
          `<h2>Comparison — ${t.title}</h2>` +
          compareMetricCharts(t) +
          `<table><thead><tr><th>Study</th>${t.columns.map((c) => `<th>${c.name}</th>`).join("")}</tr></thead><tbody>${t.rows
            .slice(0, 10)
            .map((r) => `<tr><td>${r.paper.title}</td>${t.columns.map((c) => `<td>${cellValue(r, c)}</td>`).join("")}</tr>`)
            .join("")}</tbody></table>` +
          (t.summary ? `<p><b>AI synthesis:</b> ${t.summary}</p>` : "")
        ),
        gapSectionHtml(up.gap),
        hypothesisSectionHtml(up.hypotheses),
        analysisSectionHtml(up.analysis),
        datasetSectionHtml(up.dataset),
      ].filter((s) => s && s.trim());
      const data = await apiPost<{
        html?: string;
        documentId?: string;
        title?: string;
        error?: string;
      }>("/api/write/draft", {
        topic,
        instructions: typeof cfg.instructions === "string" ? cfg.instructions : undefined,
        type,
        papers: papers.slice(0, 10),
        compare: up.compare ?? (store.compareTable ?? undefined),
        gap: up.gap ?? undefined,
        hypotheses: up.hypotheses ?? undefined,
        appendSections,
      });
      if (!data.html) throw new Error(data.error ?? "Draft failed");
      if (data.documentId) {
        try {
          const res = await fetch(`/api/documents/${data.documentId}`);
          const dd = await res.json();
          if (dd.document) useEpigenStore.getState().upsertDocument(dd.document);
        } catch {
          /* best effort */
        }
      }
      return {
        summary: `${type === "paper" ? "Research paper" : "Document"} “${data.title ?? topic}” drafted (${papers.length} papers as evidence)`,
        artifacts: [`Open in Write → ${data.title ?? topic}`],
        data: { documentId: data.documentId, docTitle: data.title ?? topic, text: data.html.replace(/<[^>]+>/g, " ") },
      };
    }

    case "document": {
      /* gather EVERYTHING upstream produced into one editable Write document */
      const title = (typeof cfg.title === "string" && cfg.title.trim()) || step.title || "Pipeline results";
      const sections: string[] = [];
      if (up.text) sections.push(`<h2>Summary</h2><p>${up.text.slice(0, 3000).replace(/</g, "&lt;").replace(/\n/g, "<br>")}</p>`);
      if (up.compare?.rows?.length || up.compares?.length) {
        const tables = up.compares ?? (up.compare ? [up.compare] : []);
        for (const t of tables) {
          sections.push(
            `<h2>Comparison — ${t.title}</h2>` +
              compareMetricCharts(t) + /* inline bar charts under the section header (#3) */
              `<table><thead><tr><th>Study</th>${t.columns.map((c) => `<th>${c.name}</th>`).join("")}</tr></thead><tbody>${t.rows
                .slice(0, 10)
                .map((r) => `<tr><td>${r.paper.title}</td>${t.columns.map((c) => `<td>${r.cells[c.name] ?? "—"}</td>`).join("")}</tr>`)
                .join("")}</tbody></table>${t.summary ? `<p><b>AI synthesis:</b> ${t.summary}</p>` : ""}`
          );
        }
      }
      sections.push(datasetSectionHtml(up.dataset));
      if (up.papers?.length) {
        sections.push(
          `<h2>Papers (${up.papers.length})</h2>` +
            papersBarChart(up.papers) + citationsBarChart(up.papers) +
            `<ol>${up.papers.slice(0, 15).map((p) => `<li>${p.title} (${p.authors ?? "?"}, ${p.year ?? "n.d."})</li>`).join("")}</ol>`
        );
      }
      if (up.mindmap) {
        sections.push(
          `<h2>Topic map — ${up.mindmap.topic}</h2><ul>${(up.mindmap.branches ?? []).slice(0, 8).map((b) => `<li><b>${b.label}</b><ul>${(b.children ?? []).slice(0, 5).map((c) => `<li>${c.label}</li>`).join("")}</ul></li>`).join("")}</ul>`
        );
      }
      /* structured sections via shared renderers (chart-html.ts) */
      const gapDoc = gapSectionHtml(up.gap);
      if (gapDoc) sections.push(gapDoc);
      const hypDoc = hypothesisSectionHtml(up.hypotheses);
      if (hypDoc) sections.push(hypDoc);
      if (up.analysis && typeof up.analysis === "object" && Object.keys(up.analysis).length) {
        const analysisDoc = analysisSectionHtml(up.analysis as Record<string, unknown>);
        if (analysisDoc) sections.push(analysisDoc);
      }
      if (sections.length === 0) throw new Error("Nothing to export into Write — connect result nodes first");
      const html = `<h1>${title}</h1><p><i>Generated by pipeline · ${new Date().toLocaleString()}</i></p>${sections.join("")}`;
      try {
        const res = await fetch("/api/documents", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, content: html, kind: "doc" }),
        });
        const data = await res.json();
        if (data.document) useEpigenStore.getState().upsertDocument(data.document);
        return {
          summary: `Saved to Write as “${title}” (${sections.length} sections)`,
          artifacts: [`Open in Write → ${title}`],
          data: { documentId: data.document?.id, docTitle: title, text: html.replace(/<[^>]+>/g, " ") },
        };
      } catch {
        throw new Error("Could not save the document");
      }
    }

    case "note": {
      /* Save a note to the Review stage (content = own text or upstream text) */
      const content = (typeof cfg.content === "string" && cfg.content.trim())
        ? cfg.content.trim()
        : input;
      if (!content) throw new Error("Write the note text (or connect a step with content)");
      const noteTitle = (typeof cfg.title === "string" && cfg.title.trim()) || `Pipeline note — ${(up.text ?? content).slice(0, 60)}`;
      const kind = typeof cfg.kind === "string" ? cfg.kind : "note";
      try {
        const res = await fetch("/api/notes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: noteTitle, content, kind }),
        });
        if (!res.ok) throw new Error();
        await useEpigenStore.getState().refreshProject();
        return {
          summary: `Note saved to Review — “${noteTitle.slice(0, 60)}”`,
          artifacts: [noteTitle],
          data: { text: content },
        };
      } catch {
        throw new Error("Could not save the note");
      }
    }

    case "outline": {
      /* Generate a structured outline; persisted as a Write document (editable) */
      const topic = input || up.text || store.topic;
      if (!topic) throw new Error("Set what to outline (or connect a Topic node)");
      const papers = up.papers ?? [];
      const data = await apiPost<{
        outline?: { topic: string; sections: { heading: string; points: string[] }[] };
        error?: string;
      }>("/api/outline", { topic, papers: papers.slice(0, 8).map((p) => p.title) });
      const outline = data.outline;
      if (!outline?.sections?.length) throw new Error(data.error ?? "Outline failed");
      useEpigenStore.getState().setOutline(outline);
      /* persist into Write as an editable document */
      const title = `Outline — ${topic.slice(0, 70)}`;
      const html =
        `<h1>${title}</h1>` +
        outline.sections
          .map(
            (s) =>
              `<h2>${s.heading}</h2><ul>${(s.points ?? []).map((p) => `<li>${p}</li>`).join("") || "<li>—</li>"}</ul>`
          )
          .join("");
      let documentId: string | undefined;
      try {
        const res = await fetch("/api/documents", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, content: html, kind: "outline" }),
        });
        const dd = await res.json();
        if (dd.document) {
          documentId = dd.document.id;
          useEpigenStore.getState().upsertDocument(dd.document);
        }
      } catch {
        /* best effort */
      }
      return {
        summary: `Outline for “${topic}” — ${outline.sections.length} sections${documentId ? " · saved to Write" : ""}`,
        artifacts: outline.sections.map((s) => s.heading),
        data: { text: outline.sections.map((s) => `${s.heading}: ${s.points.join("; ")}`).join("\n"), documentId, docTitle: title },
      };
    }

    case "output": {
      /* Output block: multiple formats AT ONCE, and ONLY the selected elements.
       * cfg.formats: "html" | "doc" | "md" | "json" | "write" (comma-free — one
       * pick per node; use several Output nodes for several formats).
       * cfg.include: comma-separated subset of {papers,compare,map,summary,notes,documents}
       *   — defaults to whatever exists upstream. Unselected elements are omitted.
       * "write" format saves the selection as an editable document instead of a download. */
      const wanted = (typeof cfg.include === "string" && cfg.include.trim())
        ? cfg.include.split(",").map((s) => s.trim()).filter(Boolean)
        : ["papers", "compare", "map", "summary", "viz"];
      /* graphs saved before the Visualizations element existed store exactly
       * this string — nobody chose to exclude viz back then, so opt them in */
      if (wanted.join(",") === "papers,compare,map,summary") wanted.push("viz");
      const has = (key: string) => wanted.includes(key);

      const selPapers = has("papers") ? up.papers ?? [] : [];
      const selCompare = has("compare") ? up.compare ?? null : null;
      const selMap = has("map") ? up.mindmap ?? null : null;
      const selSummary = has("summary") ? up.text ?? "" : "";
      const selGap = has("papers") || has("compare") ? up.gap ?? null : null; /* gap rides with the evidence elements */
      const selHyp = has("summary") ? up.hypotheses ?? null : null;
      const selAnalysis = has("summary") ? up.analysis ?? null : null;

      /* ---------- build the shared HTML body (clean, Word-safe tables) ---------- */
      const esc = (s: string) => (s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const title = (typeof cfg.title === "string" && cfg.title.trim()) || "Pipeline output";
      const parts: string[] = [];

      if (selSummary) {
        parts.push(
          `<h2>Summary</h2><p>${esc(selSummary).slice(0, 4000).replace(/\n/g, "<br>")}</p>`
        );
      }
      if (selCompare?.rows?.length || up.compares?.length) {
        /* every comparison table from the run (multi-angle comparisons) */
        const tables = has("compare") ? up.compares ?? (selCompare ? [selCompare] : []) : selCompare ? [selCompare] : [];
        for (const t of tables) {
          if (!t?.rows?.length) continue;
          const headerCells = [`<th>Study</th>`, ...t.columns.map((c) => `<th>${esc(c.name)}</th>`)].join("");
          /* full fidelity: every row, every cell — values are only escaped for
           * HTML safety, never stripped (p > 0.05, #16, 2×3 designs all survive) */
          const bodyRows = t.rows
            .map(
              (r) =>
                `<tr><td>${esc(r.paper.title)}</td>${t.columns
                  .map((c) => `<td>${esc(cellValue(r, c))}</td>`)
                  .join("")}</tr>`
            )
            .join("");
          parts.push(
            `<h2>${esc(t.title)}</h2><p><i>${t.sourcesScreened} sources screened · ${t.rows.length} studies × ${t.columns.length} columns</i></p>` +
              `<table><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table>` +
              (t.summary ? `<p><b>AI synthesis:</b> ${esc(t.summary)}</p>` : "") +
              /* inline bar charts under the table header — numeric columns of the
               * comparison itself, no separate Visualizations section (#3) */
              (has("viz") ? compareMetricCharts(t) : "")
          );
        }
      }
      if (selPapers.length) {
        parts.push(
          `<h2>Papers (${selPapers.length})</h2>` +
            (has("viz") ? papersBarChart(selPapers) + citationsBarChart(selPapers) : "") +
            `<ol>${selPapers
              .slice(0, 15)
              .map((p) => `<li>${esc(p.title)} (${esc(p.authors ?? "?")}, ${p.year ?? "n.d."}${p.journal ? `, ${esc(p.journal)}` : ""})</li>`)
              .join("")}</ol>`
        );
      }
      if (selMap) {
        parts.push(
          `<h2>Topic map — ${esc(selMap.topic)}</h2><ul>${(selMap.branches ?? [])
            .slice(0, 8)
            .map(
              (b) =>
                `<li><b>${esc(b.label)}</b>${b.count ? ` (${esc(b.count)})` : ""}<ul>${(b.children ?? [])
                  .slice(0, 5)
                  .map((c) => `<li>${esc(c.label)}</li>`)
                  .join("")}</ul></li>`
            )
            .join("")}</ul>`
        );
      }
      /* ---- research gaps / hypotheses / analysis: shared structured renderers
       *     (chart-html.ts) with inline bar charts under section headers ---- */
      const gapHtml = gapSectionHtml(selGap);
      if (gapHtml) parts.push(gapHtml);
      const hypHtml = hypothesisSectionHtml(selHyp);
      if (hypHtml) parts.push(hypHtml);
      if (selAnalysis && typeof selAnalysis === "object" && Object.keys(selAnalysis).length) {
        const analysisHtml = analysisSectionHtml(selAnalysis as Record<string, unknown>);
        if (analysisHtml) parts.push(analysisHtml);
      }
      const dsHtml = datasetSectionHtml(up.dataset);
      if (dsHtml) parts.push(dsHtml);
      if (parts.length === 0) {
        throw new Error("Nothing selected — tick at least one element and connect result nodes");
      }
      const htmlBody = `<h1>${esc(title)}</h1><p><i>Pipeline output · ${new Date().toLocaleString()} · elements: ${wanted.join(", ")}</i></p>${parts.join("")}`;

      const format = (typeof cfg.format === "string" ? cfg.format : "html").toLowerCase();

      /* "write" → save as editable document (no download) */
      if (format === "write") {
        try {
          const res = await fetch("/api/documents", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title, content: htmlBody, kind: "output" }),
          });
          const dd = await res.json();
          if (dd.document) useEpigenStore.getState().upsertDocument(dd.document);
          return {
            summary: `Saved to Write as “${title}” (${wanted.join(", ")})`,
            artifacts: [`Open in Write → ${title}`],
            data: { documentId: dd.document?.id, docTitle: title, text: htmlBody.replace(/<[^>]+>/g, " ") },
          };
        } catch {
          throw new Error("Could not save to Write");
        }
      }

      /* file formats — generated right here so the content is EXACTLY the selection */
      const stamp = new Date().toISOString().slice(0, 10);
      const ext = format === "doc" ? "doc" : format === "md" ? "md" : format === "json" ? "json" : "html";
      let content: string;
      let mime: string;

      if (format === "json") {
        const bundle = {
          title,
          generatedAt: new Date().toISOString(),
          elements: wanted,
          papers: selPapers.map((p) => ({ title: p.title, authors: p.authors, year: p.year, journal: p.journal ?? null, citations: p.citationCount })),
          compare: selCompare
            ? {
                title: selCompare.title,
                columns: selCompare.columns.map((c) => c.name),
                rows: selCompare.rows.map((r) => ({ study: r.paper.title, cells: r.cells })),
                summary: selCompare.summary,
              }
            : null,
          map: selMap
            ? { topic: selMap.topic, branches: (selMap.branches ?? []).map((b) => ({ label: b.label, count: b.count ?? null, children: (b.children ?? []).map((c) => c.label) })) }
            : null,
          summary: selSummary || null,
        };
        content = JSON.stringify(bundle, null, 2);
        mime = "application/json; charset=utf-8";
      } else if (format === "md") {
        const md: string[] = [`# ${title}`, `_Pipeline output · ${new Date().toLocaleString()} · elements: ${wanted.join(", ")}_`];
        if (selSummary) md.push(`\n## Summary\n${selSummary.slice(0, 4000)}`);
        if (selCompare?.rows?.length) {
          md.push(`\n## ${selCompare.title}`);
          md.push(`_${selCompare.sourcesScreened} sources screened_\n`);
          const header = ["Study", ...selCompare.columns.map((c) => c.name)];
          md.push(`| ${header.join(" | ")} |`);
          md.push(`| ${header.map(() => "---").join(" | ")} |`);
          for (const r of selCompare.rows) {
            const cells = [r.paper.title, ...selCompare.columns.map((c) => cellValue(r, c))];
            md.push(`| ${cells.map((v) => v.replace(/\|/g, "/")).join(" | ")} |`);
          }
          if (selCompare.summary) md.push(`\n**AI synthesis:** ${selCompare.summary}`);
        }
        if (selPapers.length) {
          md.push(`\n## Papers (${selPapers.length})`);
          for (const p of selPapers.slice(0, 15)) md.push(`- **${p.title}** — ${p.authors} (${p.year ?? "n.d."}${p.journal ? `, *${p.journal}*` : ""})`);
        }
        if (selMap) {
          md.push(`\n## Topic map — ${selMap.topic}`);
          for (const b of (selMap.branches ?? []).slice(0, 8)) {
            md.push(`- **${b.label}**${b.count ? ` (${b.count})` : ""}`);
            for (const c of (b.children ?? []).slice(0, 5)) md.push(`  - ${c.label}`);
          }
        }
        content = md.join("\n");
        mime = "text/markdown; charset=utf-8";
      } else {
        /* html + doc: identical styled document, doc gets a BOM for Word */
        const styled =
          `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>` +
          `body{font-family:Georgia,'Times New Roman',serif;max-width:860px;margin:40px auto;padding:0 24px;color:#1f2937;line-height:1.7}` +
          `h1{font-size:26px}h2{font-size:20px;margin-top:1.5em}` +
          `table{border-collapse:collapse;width:100%;margin:1em 0}` +
          `th,td{border:1px solid #d1d5db;padding:6px 10px;text-align:left;vertical-align:top;font-size:13px}` +
          `th{background:#f3f4f6}` +
          `blockquote{border-left:3px solid #9ca3af;margin:1em 0;padding-left:14px;color:#4b5563}` +
          `</style></head><body>${htmlBody}</body></html>`;
        content = format === "doc" ? `\ufeff${styled}` : styled;
        mime = format === "doc" ? "application/msword; charset=utf-8" : "text/html; charset=utf-8";
      }

      /* download it in the browser */
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `pipeline-output-${stamp}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return {
        summary: `Output (${wanted.join(", ")}) downloaded as ${ext.toUpperCase()}`,
        artifacts: [`Downloaded: pipeline-output-${stamp}.${ext}`],
        data: { text: content.replace(/<[^>]+>/g, " ").slice(0, 4000) },
      };
    }

    /* ------------------- Research Agent: advanced functions ------------------ */

    case "gap": {
      /* Research Gap Detection — needs a question; the papers found upstream
       * (and the user's saved papers) become the evidence base. */
      if (!input.trim()) throw new Error("Set the research question (or connect a Topic/Search block)");
      const data = await apiPost<{ report?: GapReport; error?: string }>("/api/gap", {
        question: input,
        papers: up.papers ?? [],
      });
      if (data.error || !data.report) throw new Error(data.error ?? "Gap analysis failed");
      useEpigenStore.getState().setGapReport?.(data.report);
      return {
        summary: `${data.report.findings.length} research gaps identified · ${data.report.sourcesScreened} sources screened`,
        artifacts: data.report.findings.map((f) => `${f.gapType}: ${f.description.slice(0, 80)}`),
        data: { gap: data.report, text: data.report.findings.map((f) => `${f.gapType} — ${f.description}`).join("\n") },
      };
    }

    case "hypothesis": {
      /* Hypothesis generation — question + upstream findings; feeds on gap
       * output when connected after a gap block. */
      if (!input.trim()) throw new Error("Set the research question (or connect a Topic block)");
      const gapHints = up.gap
        ? up.gap.findings.flatMap((f) => f.recommendedQuestions).slice(0, 6)
        : [];
      const findings = (up.papers ?? []).slice(0, 12).map((p) => ({
        title: p.title,
        year: p.year ?? null,
        abstract: p.abstract?.slice(0, 200),
      }));
      const data = await apiPost<{ report?: HypothesisReport; error?: string }>("/api/hypothesis", {
        question: input,
        findings,
        basis: gapHints.length ? gapHints : up.text ? [up.text.slice(0, 300)] : [],
      });
      if (data.error || !data.report) throw new Error(data.error ?? "Hypothesis generation failed");
      useEpigenStore.getState().setHypothesisReport?.(data.report);
      return {
        summary: `${data.report.hypotheses.length} hypotheses generated (confidence: ${data.report.hypotheses.map((h) => h.confidence).join(", ")})`,
        artifacts: data.report.hypotheses.map((h) => h.statement.slice(0, 90)),
        data: { hypotheses: data.report, text: data.report.hypotheses.map((h, i) => `H${i + 1}: ${h.statement}`).join("\n") },
      };
    }

    case "analyze": {
      /* MODULE 8 — scientific data analysis. Accepts a dataset description or
       * inline rows in config.dataset (JSON text); the engine computes, the AI
       * only interprets. Assumption checks gate every statistical choice.
       * A CSV/XLSX the user attached to the agent run wins over the config. */
      const attached = up.dataset;
      const datasetRaw = typeof cfg.dataset === "string" ? cfg.dataset.trim() : "";
      let parsed: unknown = null;
      if (datasetRaw.startsWith("{") || datasetRaw.startsWith("[")) {
        try {
          parsed = JSON.parse(datasetRaw);
        } catch {
          throw new Error("Dataset JSON is invalid — fix the JSON in the block config");
        }
      }
      if (!attached && !parsed && !datasetRaw) {
        throw new Error("Provide a dataset (JSON with columns/rows) or a description in the block config");
      }
      const body = parsed && typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) && "columns" in (parsed as object)
        ? (parsed as { columns?: unknown; rows?: unknown; outcome?: string; groupColumn?: string })
        : null;
      const payload: Record<string, unknown> = {
        objective: input || "analysis",
      };
      if (attached) {
        /* attached file → rows-mode dataset the analysis engine understands */
        payload.dataset = {
          name: attached.name,
          rows: attached.rows,
          columns: attached.columns.map((c) => ({ name: c.name, type: c.type })),
        };
        payload.objective = `${input || "analysis"} (dataset: ${attached.name}, ${attached.rowCount} rows × ${attached.columnCount} columns)`;
      } else if (body) {
        payload.dataset = body;
      } else if (Array.isArray(parsed)) {
        payload.dataset = { rows: parsed };
      } else if (datasetRaw) {
        /* free-text data description — let the profile+recommend layer work,
         * with the text as objective context */
        payload.objective = `${input || "analysis"} — data: ${datasetRaw.slice(0, 400)}`;
      }
      if (typeof cfg.request === "string" && cfg.request.trim()) payload.request = cfg.request.trim();
      const data = await apiPost<{ executed?: string[]; skipped?: unknown[]; interpretation?: string; error?: string; results?: Record<string, unknown> }>("/api/analysis/run", payload);
      if (data.error) throw new Error(data.error);
      const executed = data.executed ?? [];
      const skipped = Array.isArray(data.skipped) ? data.skipped : [];
      return {
        summary: `Analysis: ${executed.join(", ") || "descriptive stats only"}${skipped.length ? ` · skipped ${skipped.length} (assumptions)` : ""}`,
        artifacts: executed.map((e) => e),
        data: {
          analysis: data.results ?? null,
          text: [data.interpretation || "", JSON.stringify(data.results ?? {}).slice(0, 2000)].filter(Boolean).join("\n\n"),
        },
      };
    }

    case "dataset": {
      /* user-attached CSV/XLSX injected by the agent runner — emit the
       * profile + a preview table so it lands in the written document */
      const ds = up.dataset;
      if (!ds) throw new Error("No CSV/XLSX file attached to this run");
      const colHeaders = ds.columns.map((c) => `<th>${c.name}</th>`).join("");
      const previewRows = ds.rows
        .slice(0, 8)
        .map((r) => `<tr>${ds.columns.map((c) => `<td>${r[c.name] ?? ""}</td>`).join("")}</tr>`)
        .join("");
      const typeCounts = ds.columns.reduce<Record<string, number>>((acc, c) => {
        acc[c.type] = (acc[c.type] ?? 0) + 1;
        return acc;
      }, {});
      const typeSummary = Object.entries(typeCounts)
        .map(([t, n]) => `${n} ${t}`)
        .join(", ");
      return {
        summary: `Understood ${ds.name}: ${ds.rowCount} rows × ${ds.columnCount} columns (${typeSummary})`,
        artifacts: ds.columns.slice(0, 8).map((c) => `${c.name} (${c.type})`),
        data: {
          dataset: ds,
          text: ds.profileText,
        },
      };
    }

    case "export": {
      const format = (typeof cfg.format === "string" ? cfg.format : "doc") as "json" | "md" | "html" | "doc" | "standalone";
      const res = await fetch("/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format,
          current: {
            compareTable: up.compare ?? useEpigenStore.getState().compareTable,
            mindmap: up.mindmap ?? useEpigenStore.getState().mindmap,
            topic: useEpigenStore.getState().topic,
          },
        }),
      });
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `epigen46-findings-${new Date().toISOString().slice(0, 10)}.${format === "standalone" ? "html" : format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return {
        summary: `Findings exported as ${format === "standalone" ? "single HTML" : format.toUpperCase()}`,
        artifacts: [`Downloaded: ${a.download}`],
        data: {},
      };
    }

    default:
      throw new Error(`Unknown tool: ${step.tool}`);
  }
}

/** Topological order of pipeline nodes (throws on cycles). */
export function topoSort(graph: { nodes: { id: string }[]; edges: { from: string; to: string }[] }): string[] {
  const indeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const n of graph.nodes) {
    indeg.set(n.id, 0);
    adj.set(n.id, []);
  }
  for (const e of graph.edges) {
    if (!indeg.has(e.from) || !indeg.has(e.to)) continue;
    adj.get(e.from)!.push(e.to);
    indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
  }
  const queue = [...indeg.entries()].filter(([, d]) => d === 0).map(([id]) => id);
  const order: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    for (const next of adj.get(id) ?? []) {
      indeg.set(next, (indeg.get(next) ?? 1) - 1);
      if (indeg.get(next) === 0) queue.push(next);
    }
  }
  if (order.length !== graph.nodes.length) throw new Error("The pipeline contains a cycle");
  return order;
}
