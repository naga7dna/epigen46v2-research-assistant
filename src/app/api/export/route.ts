import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getOrCreateUserProject, maybeUser } from "@/lib/auth";
import { buildVizSuite, cellValue } from "@/lib/visualizations";
import type { CompareTableData, MindMapData } from "@/lib/types";

export const maxDuration = 60;

function esc(s: string): string {
  return (s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Standalone "one file = whole research workspace" HTML.
 * Self-contained: all CSS inlined, no scripts, printable, opens in any browser.
 * Every section is included — papers, screening, comparison, maps, notes,
 * documents (full content), agent runs, pipelines.
 */
function standaloneHtml(payload: {
  projectName: string;
  topic: string;
  exportedAt: string;
  papers: {
    title: string; authors: string; year: number | null; journal: string | null;
    citationCount: number | null; source: string | null; url: string | null;
    screenStatus: string | null; abstract: string | null;
  }[];
  compare: CompareTableData | null;
  mindmap: MindMapData | null;
  mindMapHistory: { topic: string; graph: string; analysis: string | null }[];
  notes: { title: string; content: string; kind: string; createdAt: Date }[];
  documents: { title: string; kind: string; content: string; updatedAt: Date }[];
  agentRuns: { goal: string; status: string; log: string; createdAt: Date }[];
  pipelines: { name: string; graph: string; updatedAt: Date }[];
}): string {
  const { papers, compare, mindmap, notes, documents, agentRuns, pipelines } = payload;

  /* ---------- collapsible <details> helpers ---------- */
  const paperRows = papers
    .map((p) => {
      const status = p.screenStatus
        ? `<span class="badge ${p.screenStatus}">${p.screenStatus}</span>`
        : `<span class="badge unscreened">unscreened</span>`;
      const src = p.source ? `<span class="badge src">${esc(p.source)}</span>` : "";
      return `<tr>
<td><details class="paper"><summary>${esc(p.title)}</summary>
${p.abstract ? `<p class="abstract"><b>Abstract</b><br>${esc(p.abstract).slice(0, 1200)}${(p.abstract.length ?? 0) > 1200 ? "…" : ""}</p>` : ""}
${p.url ? `<p><a href="${esc(p.url)}">${esc(p.url)}</a></p>` : ""}
</details></td>
<td class="small">${esc(p.authors)}</td>
<td class="small">${p.year ?? ""}</td>
<td class="small">${esc(p.journal ?? "")}</td>
<td class="small">${esc(String(p.citationCount ?? 0))}</td>
<td class="small">${src}</td>
<td class="small">${status}</td>
</tr>`;
    })
    .join("");

  const compareHtml = compare?.rows?.length
    ? `<section id="compare">
<h2>Comparison — ${esc(compare.title)}</h2>
<p class="meta">${compare.sourcesScreened} sources screened · ${compare.rows.length} studies × ${compare.columns.length} columns</p>
<div class="tablewrap"><table>
<thead><tr><th>Study</th>${compare.columns.map((c) => `<th>${esc(c.name)}</th>`).join("")}</tr></thead>
<tbody>
${compare.rows
  .map(
    (r) =>
      `<tr><td><b>${esc(r.paper.title)}</b></td>${compare.columns
        .map((c) => `<td>${esc(cellValue(r, c))}</td>`)
        .join("")}</tr>`
  )
  .join("\n")}
</tbody></table></div>
${compare.summary ? `<p class="synth"><b>AI synthesis:</b> ${esc(compare.summary)}</p>` : ""}
${compare.citations?.length ? `<p class="meta small">Sources: ${compare.citations.slice(0, 10).map(esc).join(" · ")}</p>` : ""}
</section>`
    : "";

  const mapBranches = (mm: MindMapData) =>
    (mm.branches ?? [])
      .map((b) => {
        const kids = (b.children ?? []).map((c) => `<li>${esc(c.label)}</li>`).join("");
        return `<li><b>${esc(b.label)}</b>${b.count ? ` <span class="meta">(${esc(b.count)})</span>` : ""}${
          kids ? `<ul>${kids}</ul>` : ""
        }</li>`;
      })
      .join("");

  const mapHtml = mindmap
    ? `<section id="topicmap">
<h2>Topic map — ${esc(mindmap.topic)}</h2>
<p class="meta">${(mindmap.branches ?? []).length} clusters · ${esc(mindmap.displayCount)}</p>
<ul class="map">${mapBranches(mindmap)}</ul>
</section>`
    : "";

  const notesHtml = notes.length
    ? `<section id="notes">
<h2>Notes (${notes.length})</h2>
${notes
  .map(
    (n) => `<details class="note"><summary>${esc(n.title)} <span class="badge kind">${esc(n.kind)}</span></summary>
<p class="pre">${esc(n.content).slice(0, 2500)}</p>
<p class="meta small">${new Date(n.createdAt).toLocaleString()}</p></details>`
  )
  .join("\n")}
</section>`
    : "";

  const docsHtml = documents.length
    ? `<section id="documents">
<h2>Documents (${documents.length})</h2>
${documents
  .map(
    (d) => `<details class="doc" open>
<summary>${esc(d.title)} <span class="badge kind">${esc(d.kind)}</span> <span class="meta">${new Date(d.updatedAt).toLocaleString()}</span></summary>
<div class="docbody">${d.content}</div>
</details>`
  )
  .join("\n")}
</section>`
    : "";

  const runsHtml = agentRuns.length
    ? `<section id="agent">
<h2>Agent runs (${agentRuns.length})</h2>
${agentRuns
  .map((r) => {
    let steps: { step?: { tool?: string; title?: string }; summary?: string; status?: string }[] = [];
    try {
      steps = JSON.parse(r.log || "[]");
    } catch {
      /* keep [] */
    }
    return `<details class="run"><summary>${esc(r.goal)} <span class="badge ${r.status === "done" ? "included" : "unscreened"}">${esc(r.status)}</span></summary>
${steps.length ? `<ol class="runsteps">${steps
      .map(
        (s) =>
          `<li><b>${esc(s.step?.title ?? s.step?.tool ?? "step")}</b> — ${esc(s.summary ?? s.status ?? "")}</li>`
      )
      .join("")}</ol>` : "<p class='meta'>No step log.</p>"}
<p class="meta small">${new Date(r.createdAt).toLocaleString()}</p></details>`;
  })
  .join("\n")}
</section>`
    : "";

  const pipesHtml = pipelines.length
    ? `<section id="pipelines">
<h2>Pipelines (${pipelines.length})</h2>
${pipelines
  .map((p) => {
    let nodes: { title?: string; tool?: string }[] = [];
    try {
      nodes = (JSON.parse(p.graph || "{}")?.nodes ?? []) as typeof nodes;
    } catch {
      /* keep [] */
    }
    return `<details class="pipe"><summary>${esc(p.name)} <span class="meta">${nodes.length} blocks · ${new Date(p.updatedAt).toLocaleString()}</span></summary>
<ol>${nodes.map((n) => `<li><b>${esc(n.title ?? n.tool ?? "block")}</b> <span class="meta small">(${esc(n.tool ?? "")})</span></li>`).join("") || "<li class='meta'>Empty</li>"}</ol>
</details>`;
  })
  .join("\n")}
</section>`
    : "";

  /* ---- Visualizations: SVG charts from the same data (papers, screening,
   *     comparison, topic map) — inline styles, print-safe ------------------- */
  const screeningCounts = {
    included: papers.filter((p) => p.screenStatus === "included").length,
    maybe: papers.filter((p) => p.screenStatus === "maybe").length,
    excluded: papers.filter((p) => p.screenStatus === "excluded").length,
    unscreened: papers.filter((p) => !p.screenStatus).length,
  };
  const vizHtml = buildVizSuite({
    papers: papers.map((p) => ({
      title: p.title,
      year: p.year,
      source: p.source,
      citationCount: p.citationCount,
      screenStatus: p.screenStatus,
    })),
    screening: screeningCounts,
    compare,
    mindmap,
  }).html;
  const vizSection = vizHtml
    ? `<section id="viz">
<h2>Visualizations</h2>
<p class="meta">Charts generated from the same data as the tables above — print-safe, self-contained.</p>
${vizHtml}
</section>`
    : "";

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>epigen46 — ${esc(payload.projectName)}</title>
<style>
:root{--ink:#1f2937;--muted:#6b7280;--line:#e5e7eb;--blue:#2563eb;--violet:#7c3aed}
*{box-sizing:border-box}
body{margin:0;color:var(--ink);font:15px/1.7 Georgia,'Times New Roman',serif;background:#f9fafb}
.wrap{max-width:960px;margin:0 auto;padding:0 20px 80px}
header{background:linear-gradient(120deg,#1e3a8a,#2563eb 45%,#7c3aed);color:#fff;padding:34px 0 30px;margin-bottom:26px}
header .wrap{padding-bottom:0}
header h1{margin:0;font-size:26px;letter-spacing:.2px}
header .sub{opacity:.85;font-size:13px;margin-top:6px}
header .sub b{opacity:1}
nav.toc{background:#fff;border:1px solid var(--line);border-radius:12px;padding:10px 14px;margin-bottom:22px;display:flex;flex-wrap:wrap;gap:4px 14px;font-family:system-ui,sans-serif;font-size:12px}
nav.toc a{color:var(--blue);text-decoration:none;font-weight:600}
nav.toc a:hover{text-decoration:underline}
section{background:#fff;border:1px solid var(--line);border-radius:12px;padding:18px 22px;margin-bottom:18px}
h2{font-size:19px;margin:0 0 10px}
h3{font-size:15px}
.meta{color:var(--muted);font-size:12.5px}
.small{font-size:11.5px}
.tablewrap{overflow-x:auto}
table{border-collapse:collapse;width:100%;margin:10px 0;font-family:system-ui,sans-serif;font-size:12.5px}
th,td{border:1px solid #d1d5db;padding:6px 9px;text-align:left;vertical-align:top}
th{background:#f3f4f6}
tr:nth-child(even) td{background:#fafafa}
.badge{display:inline-block;font-family:system-ui,sans-serif;font-size:10px;font-weight:700;text-transform:uppercase;padding:1px 7px;border-radius:99px;margin-left:6px;vertical-align:1px}
.badge.included,.badge.done{background:#dcfce7;color:#15803d}
.badge.maybe{background:#fef3c7;color:#b45309}
.badge.excluded{background:#fee2e2;color:#b91c1c}
.badge.unscreened,.badge.src{background:#e0e7ff;color:#3730a3}
.badge.src{background:#f0fdf4;color:#166534}
.badge.kind{background:#ede9fe;color:#6d28d9}
details{margin:8px 0}
details summary{cursor:pointer;font-family:system-ui,sans-serif;font-size:13px;font-weight:600;color:#111827}
details summary:hover{color:var(--blue)}
details.paper{margin:0}
details.paper summary{font-weight:500;font-size:12.5px}
details.note,details.run,details.pipe,details.doc{border:1px solid var(--line);border-radius:10px;padding:10px 14px;background:#fcfcfd}
details.doc{margin:12px 0}
.docbody{border-top:1px dashed var(--line);margin-top:10px;padding-top:10px}
.docbody h1{font-size:22px}.docbody h2{font-size:18px}.docbody h3{font-size:15px}
.docbody table{font-family:Georgia,serif}
.abstract{font-size:12px;color:#374151;margin:6px 0 0}
.pre{white-space:pre-wrap;font-size:13px}
.synth{background:#f5f3ff;border:1px solid #ede9fe;border-radius:10px;padding:10px 14px;font-size:13.5px}
ul.map{line-height:1.9}
ul.map ul{margin-top:2px}
ol.runsteps{font-size:13px}
.epi-cite{background:#eff6ff;color:#1d4ed8;border-radius:4px;padding:0 3px;font-size:.9em}
blockquote{border-left:3px solid #c4b5fd;margin:.8em 0;padding-left:12px;color:#4b5563}
footer{color:var(--muted);text-align:center;font-family:system-ui,sans-serif;font-size:11.5px;padding-top:8px}
@media print{header{padding:18px 0}section{break-inside:avoid;border:none;padding:0 0 14px}body{background:#fff}}
</style></head>
<body>
<header><div class="wrap">
<h1>epigen46 — ${esc(payload.projectName)}</h1>
<div class="sub">Complete research workspace export · <b>${new Date(payload.exportedAt).toLocaleString()}</b>${payload.topic ? ` · Topic: <b>${esc(payload.topic)}</b>` : ""}</div>
</div></header>
<div class="wrap">
<nav class="toc">
<a href="#papers">Papers (${papers.length})</a>
${compare ? `<a href="#compare">Comparison</a>` : ""}
${vizSection ? `<a href="#viz">Visualizations</a>` : ""}
${mindmap ? `<a href="#topicmap">Topic map</a>` : ""}
${notes.length ? `<a href="#notes">Notes (${notes.length})</a>` : ""}
${documents.length ? `<a href="#documents">Documents (${documents.length})</a>` : ""}
${agentRuns.length ? `<a href="#agent">Agent runs (${agentRuns.length})</a>` : ""}
${pipelines.length ? `<a href="#pipelines">Pipelines (${pipelines.length})</a>` : ""}
</nav>

<section id="papers">
<h2>Saved papers (${papers.length})</h2>
<p class="meta">Screening status is carried over from your Review board.</p>
<div class="tablewrap"><table>
<thead><tr><th>Title</th><th>Authors</th><th>Year</th><th>Journal</th><th>Cites</th><th>Source</th><th>Screening</th></tr></thead>
<tbody>${paperRows || `<tr><td colspan="7" class="meta">No papers saved yet.</td></tr>`}</tbody>
</table></div>
</section>

${compareHtml}
${vizSection}
${mapHtml}
${notesHtml}
${docsHtml}
${runsHtml}
${pipesHtml}

<footer>Self-contained export · opens and prints anywhere · generated by epigen46 v2</footer>
</div>
</body></html>`;
}

function dateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

function safeJSON(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

function htmlToMd(html: string): string {
  return html
    .replace(/<h1[^>]*>/gi, "\n# ")
    .replace(/<h2[^>]*>/gi, "\n## ")
    .replace(/<h3[^>]*>/gi, "\n### ")
    .replace(/<\/h[1-6]>/gi, "\n")
    .replace(/<(b|strong)[^>]*>/gi, "**")
    .replace(/<\/(b|strong)>/gi, "**")
    .replace(/<(i|em)[^>]*>/gi, "_")
    .replace(/<\/(i|em)>/gi, "_")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<\/li>/gi, "\n")
    .replace(/<\/(p|div|ul|ol|blockquote|table|tr)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * POST { format: "json" | "md" | "html" | "doc" | "standalone", current?: {...} }
 * "standalone" → one self-contained styled HTML file with EVERYTHING
 * (papers + screening + comparison + maps + notes + full documents +
 *  agent runs + pipelines).
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      format?: string;
      current?: {
        compareTable?: CompareTableData | null;
        mindmap?: MindMapData | null;
        topic?: string;
      };
    };
    const format = body.format ?? "json";
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);

    const [papers, notes, documents, mindMaps, agentRuns, pipelines] = await Promise.all([
      db.savedPaper.findMany({ where: { projectId: project.id }, orderBy: { createdAt: "desc" } }),
      db.note.findMany({ where: { projectId: project.id }, orderBy: { createdAt: "desc" } }),
      db.document.findMany({ where: { projectId: project.id }, orderBy: { updatedAt: "desc" } }),
      db.mindMap.findMany({ where: { projectId: project.id }, orderBy: { createdAt: "desc" }, take: 10 }),
      db.agentRun.findMany({ where: { projectId: project.id }, orderBy: { createdAt: "desc" }, take: 20 }),
      db.pipeline.findMany({ where: { projectId: project.id }, orderBy: { updatedAt: "desc" }, take: 20 }),
    ]);

    const compare = body.current?.compareTable ?? null;
    const topic = body.current?.topic ?? "";

    /* ---------- standalone: the single-file everything export ---------- */
    if (format === "standalone") {
      const html = standaloneHtml({
        projectName: project.name,
        topic,
        exportedAt: new Date().toISOString(),
        papers: papers.map((p) => ({
          title: p.title,
          authors: p.authors,
          year: p.year,
          journal: p.journal,
          citationCount: p.citationCount,
          source: p.source,
          url: p.url,
          screenStatus: p.screenStatus,
          abstract: p.abstract,
        })),
        compare,
        mindmap: body.current?.mindmap ?? null,
        mindMapHistory: mindMaps.map((m) => ({ topic: m.topic, graph: m.graph, analysis: m.analysis })),
        notes: notes.map((n) => ({ title: n.title, content: n.content, kind: n.kind, createdAt: n.createdAt })),
        documents: documents.map((d) => ({ title: d.title, kind: d.kind, content: d.content, updatedAt: d.updatedAt })),
        agentRuns: agentRuns.map((r) => ({ goal: r.goal, status: r.status, log: r.log, createdAt: r.createdAt })),
        pipelines: pipelines.map((p) => ({ name: p.name, graph: p.graph, updatedAt: p.updatedAt })),
      });
      return new NextResponse(html, {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Disposition": `attachment; filename="epigen46-workspace-${dateStamp()}.html"`,
        },
      });
    }

    if (format === "json") {
      const bundle = {
        app: "epigen46 v2",
        exportedAt: new Date().toISOString(),
        project: { id: project.id, name: project.name },
        topic,
        papers: papers.map((p) => ({
          title: p.title,
          authors: p.authors,
          year: p.year,
          journal: p.journal,
          citations: p.citationCount,
          source: p.source,
          url: p.url,
          screenStatus: p.screenStatus,
          abstract: p.abstract,
        })),
        compareTable: compare,
        mindMaps: mindMaps.map((m) => ({ topic: m.topic, graph: safeJSON(m.graph), analysis: m.analysis })),
        currentMindmap: body.current?.mindmap ?? null,
        notes: notes.map((n) => ({ title: n.title, content: n.content, kind: n.kind, createdAt: n.createdAt })),
        documents: documents.map((d) => ({
          title: d.title,
          kind: d.kind,
          content: d.content,
          updatedAt: d.updatedAt,
        })),
        agentRuns: agentRuns.map((r) => ({ goal: r.goal, status: r.status, log: safeJSON(r.log), createdAt: r.createdAt })),
        pipelines: pipelines.map((p) => ({ name: p.name, graph: safeJSON(p.graph), updatedAt: p.updatedAt })),
      };
      return new NextResponse(JSON.stringify(bundle, null, 2), {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="epigen46-findings-${dateStamp()}.json"`,
        },
      });
    }

    /* ---------- markdown ---------- */
    if (format === "md") {
      const md: string[] = [];
      md.push(`# Research findings — ${project.name}`);
      md.push(`_Exported from epigen46 v2 on ${new Date().toLocaleString()}_`);
      if (topic) md.push(`\n**Active topic:** ${topic}`);
      md.push(`\n## Saved papers (${papers.length})`);
      for (const p of papers) {
        md.push(
          `- **${p.title}** — ${p.authors} (${p.year ?? "n.d."})${p.journal ? `, *${p.journal}*` : ""}${
            p.citationCount ? `, ${p.citationCount} citations` : ""
          }${p.source ? ` \`${p.source}\`` : ""}${
            p.screenStatus ? ` — screening: ${p.screenStatus}` : ""
          }`
        );
      }
      if (compare) {
        md.push(`\n## Comparison — ${compare.title}`);
        md.push(`_${compare.sourcesScreened} sources screened_\n`);
        const header = ["Study", ...compare.columns.map((c) => c.name)];
        md.push(`| ${header.join(" | ")} |`);
        md.push(`| ${header.map(() => "---").join(" | ")} |`);
        for (const row of compare.rows) {
          md.push(
            `| ${[row.paper.title, ...compare.columns.map((c) => cellValue(row, c))]
              .map((v) => v.replace(/\|/g, "\\|"))
              .join(" | ")} |`
          );
        }
        if (compare.summary) md.push(`\n**AI synthesis:** ${compare.summary}`);
      }
      if (body.current?.mindmap) {
        const mm = body.current.mindmap;
        md.push(`\n## Topic map — ${mm.topic}`);
        for (const b of mm.branches ?? []) {
          md.push(`- **${b.label}**${b.count ? ` (${b.count})` : ""}`);
          for (const c of b.children ?? []) md.push(`  - ${c.label}`);
        }
      }
      if (notes.length) {
        md.push(`\n## Notes (${notes.length})`);
        for (const n of notes) md.push(`\n### ${n.title}\n\n${n.content.slice(0, 2000)}`);
      }
      for (const d of documents) {
        md.push(`\n---\n\n# Document: ${d.title}`);
        md.push(htmlToMd(d.content));
      }
      return new NextResponse(md.join("\n"), {
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": `attachment; filename="epigen46-findings-${dateStamp()}.md"`,
        },
      });
    }

    /* ---------- html / doc (Word-compatible) ---------- */
    let html = `<h1>Research findings — ${esc(project.name)}</h1>
<p class="meta">Exported from epigen46 v2 on ${esc(new Date().toLocaleString())}${topic ? ` · Topic: ${esc(topic)}` : ""}</p>`;

    html += `<h2>Saved papers (${papers.length})</h2><table><thead><tr><th>Title</th><th>Authors</th><th>Year</th><th>Source</th><th>Citations</th><th>Screening</th></tr></thead><tbody>`;
    for (const p of papers) {
      html += `<tr><td>${esc(p.title)}</td><td>${esc(p.authors)}</td><td>${p.year ?? ""}</td><td>${esc(p.source ?? "")}</td><td>${p.citationCount ?? 0}</td><td>${esc(p.screenStatus ?? "—")}</td></tr>`;
    }
    html += `</tbody></table>`;

    if (compare?.rows?.length) {
      html += `<h2>Comparison — ${esc(compare.title)}</h2><p class="meta">${compare.sourcesScreened} sources screened</p><table><thead><tr><th>Study</th>`;
      for (const c of compare.columns) html += `<th>${esc(c.name)}</th>`;
      html += `</tr></thead><tbody>`;
      for (const row of compare.rows) {
        html += `<tr><td>${esc(row.paper.title)}</td>`;
        for (const c of compare.columns) html += `<td>${esc(row.cells[c.name] ?? "—")}</td>`;
        html += `</tr>`;
      }
      html += `</tbody></table>`;
      if (compare.summary) html += `<p><b>AI synthesis:</b> ${esc(compare.summary)}</p>`;
    }

    if (body.current?.mindmap) {
      const mm = body.current.mindmap;
      html += `<h2>Topic map — ${esc(mm.topic)}</h2><ul>`;
      for (const b of mm.branches ?? []) {
        html += `<li><b>${esc(b.label)}</b>${b.count ? ` (${esc(b.count)})` : ""}<ul>`;
        for (const c of (b.children ?? []).slice(0, 6)) html += `<li>${esc(c.label)}</li>`;
        html += `</ul></li>`;
      }
      html += `</ul>`;
    }

    if (notes.length) {
      html += `<h2>Notes (${notes.length})</h2>`;
      for (const n of notes) {
        html += `<h3>${esc(n.title)}</h3><blockquote>${esc(n.content).slice(0, 1500)}</blockquote>`;
      }
    }

    for (const d of documents) {
      html += `<hr><h2>Document: ${esc(d.title)}</h2>${d.content}`;
    }

    const docBody = (t: string, b: string) =>
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(t)}</title><style>
body{font-family:Georgia,'Times New Roman',serif;max-width:820px;margin:40px auto;padding:0 24px;color:#1f2937;line-height:1.65}
h1{font-size:26px}h2{font-size:20px;margin-top:1.6em}h3{font-size:16px}
table{border-collapse:collapse;width:100%;margin:1em 0}th,td{border:1px solid #d1d5db;padding:6px 10px;font-size:13px;text-align:left;vertical-align:top}
th{background:#f3f4f6}blockquote{border-left:3px solid #9ca3af;margin:1em 0;padding-left:14px;color:#4b5563}
.meta{color:#6b7280;font-size:12px}hr{border:none;border-top:1px solid #e5e7eb;margin:2em 0}
</style></head><body>${b}</body></html>`;

    const isDoc = format === "doc";
    const payload = isDoc
      ? `\ufeff${docBody(`Findings — ${project.name}`, html)}`
      : docBody(`Findings — ${project.name}`, html);

    return new NextResponse(payload, {
      headers: {
        "Content-Type": isDoc ? "application/msword; charset=utf-8" : "text/html; charset=utf-8",
        "Content-Disposition": `attachment; filename="epigen46-findings-${dateStamp()}.${isDoc ? "doc" : "html"}"`,
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Export failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
