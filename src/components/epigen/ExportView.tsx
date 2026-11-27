"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight,
  Bot,
  Brain,
  Columns3,
  Download,
  FileCode2,
  FileJson,
  FileText,
  FileType,
  Map as MapIcon,
  NotebookPen,
  PenLine,
  Plus,
  StickyNote,
  Trash2,
} from "lucide-react";
import { useEpigenStore } from "@/lib/store";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { SourceBadge } from "./PaperList";
import type { DocSummary, NoteItem } from "@/lib/types";

function download(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function stamp(): string {
  return new Date().toISOString().slice(0, 10);
}

async function exportBundle(format: "doc" | "md" | "html" | "json" | "standalone") {
  const store = useEpigenStore.getState();
  try {
    const res = await fetch("/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        format,
        current: {
          compareTable: store.compareTable,
          mindmap: store.mindmap,
          topic: store.topic,
        },
      }),
    });
    if (!res.ok) throw new Error();
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download =
      format === "standalone"
        ? `epigen46-workspace-${stamp()}.html`
        : `epigen46-findings-${stamp()}.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast.success(
      format === "standalone"
        ? "Downloaded — one self-contained HTML file with everything"
        : `Downloaded all findings as ${format.toUpperCase()}`
    );
  } catch {
    toast.error("Export failed");
  }
}

function Section({
  icon: Icon,
  title,
  count,
  children,
}: {
  icon: React.ElementType;
  title: string;
  count?: string | number;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
      <div className="flex items-center gap-2.5 px-5 py-3.5 border-b border-gray-100 bg-gray-50/60">
        <span className="w-8 h-8 rounded-lg bg-white border border-gray-200 flex items-center justify-center">
          <Icon className="w-4 h-4 text-[#2563EB]" />
        </span>
        <h2 className="text-sm font-bold text-gray-800 flex-1">{title}</h2>
        {count !== undefined && (
          <span className="text-[11px] font-bold text-gray-400">{count}</span>
        )}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

export default function ExportView() {
  const sidebarMode = useEpigenStore((s) => s.sidebarMode);
  const documents = useEpigenStore((s) => s.documents);
  const setDocuments = useEpigenStore((s) => s.setDocuments);
  const removeDocument = useEpigenStore((s) => s.removeDocument);
  const savedPapers = useEpigenStore((s) => s.savedPapers);
  const compareTable = useEpigenStore((s) => s.compareTable);
  const mindmap = useEpigenStore((s) => s.mindmap);
  const agentRuns = useEpigenStore((s) => s.agentRuns);
  const openDocument = useEpigenStore((s) => s.openDocument);
  const setView = useEpigenStore((s) => s.setView);
  const [notes, setNotes] = useState<NoteItem[]>([]);

  useEffect(() => {
    (async () => {
      try {
        const [docsRes, notesRes, runsRes] = await Promise.all([
          fetch("/api/documents"),
          fetch("/api/notes"),
          fetch("/api/agent"),
        ]);
        const docs = await docsRes.json();
        const ns = await notesRes.json();
        const runs = await runsRes.json();
        setDocuments(docs.documents ?? []);
        setNotes(ns.notes ?? []);
        if (runs.runs) useEpigenStore.getState().setAgentRuns(runs.runs);
      } catch {
        /* offline */
      }
    })();
  }, [setDocuments]);

  async function downloadDoc(d: DocSummary, format: "doc" | "md") {
    try {
      const res = await fetch(`/api/documents/${d.id}`);
      const data = await res.json();
      const content: string = data.document?.content ?? "";
      const base = d.title.replace(/[^\w\s-]/g, "").slice(0, 60) || "document";
      if (format === "doc") {
        download(
          `${base}.doc`,
          `\ufeff<!DOCTYPE html><html><head><meta charset="utf-8"><title>${d.title}</title></head><body style="font-family:Georgia,serif;line-height:1.7;max-width:800px;margin:40px auto">${content}</body></html>`,
          "application/msword"
        );
      } else {
        const md = content
          .replace(/<h1[^>]*>(.*?)<\/h1>/gis, "\n# $1\n")
          .replace(/<h2[^>]*>(.*?)<\/h2>/gis, "\n## $1\n")
          .replace(/<h3[^>]*>(.*?)<\/h3>/gis, "\n### $1\n")
          .replace(/<(b|strong)[^>]*>(.*?)<\/\1>/gis, "**$2**")
          .replace(/<(i|em)[^>]*>(.*?)<\/\1>/gis, "_$2_")
          .replace(/<li[^>]*>(.*?)<\/li>/gis, "- $1\n")
          .replace(/<br\s*\/?>/gi, "\n")
          .replace(/<\/(p|div|ul|ol)>/gi, "\n")
          .replace(/<[^>]+>/g, "");
        download(`${base}.md`, `# ${d.title}\n\n${md}`, "text/markdown");
      }
      toast.success(`Downloaded “${d.title}”`);
    } catch {
      toast.error("Download failed");
    }
  }

  function downloadPapersCsv() {
    const header = ["Title", "Authors", "Year", "Journal", "Citations", "Source", "Screening", "URL"];
    const rows = savedPapers.map((p) => [
      p.title,
      p.authors,
      String(p.year),
      p.journal ?? "",
      String(p.citationCount),
      p.source ?? "",
      p.screenStatus ?? "unscreened",
      p.url ?? "",
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(","))
      .join("\n");
    download(`papers-${stamp()}.csv`, `\ufeff${csv}`, "text/csv");
    toast.success(`Downloaded ${savedPapers.length} papers as CSV`);
  }

  function downloadCompareCsv() {
    if (!compareTable) return;
    const header = ["Study", ...compareTable.columns.map((c) => c.name)];
    const rows = compareTable.rows.map((r) => [
      r.paper.title,
      ...compareTable.columns.map((c) => r.cells[c.name] ?? "—"),
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    download(`comparison-${stamp()}.csv`, `\ufeff${csv}`, "text/csv");
    toast.success("Comparison table downloaded");
  }

  function downloadMindmap() {
    if (!mindmap) return;
    const md = [
      `# Topic map — ${mindmap.topic}`,
      `_${mindmap.displayCount}_`,
      "",
      ...(mindmap.branches ?? []).flatMap((b) => [
        `## ${b.label}${b.count ? ` (${b.count})` : ""}`,
        ...(b.children ?? []).map((c) => `- ${c.label}`),
        "",
      ]),
    ].join("\n");
    download(`topic-map-${stamp()}.md`, md, "text/markdown");
    toast.success("Topic map downloaded");
  }

  function downloadNotes() {
    const md = notes.map((n) => `## ${n.title}\n\n${n.content}`).join("\n\n---\n\n");
    download(`notes-${stamp()}.md`, `# Research notes\n\n${md}`, "text/markdown");
    toast.success(`${notes.length} notes downloaded`);
  }

  async function createDoc() {
    try {
      const res = await fetch("/api/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Untitled document" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error();
      openDocument(data.document.id);
    } catch {
      toast.error("Could not create document");
    }
  }

  async function deleteDoc(id: string) {
    try {
      await fetch(`/api/documents/${id}`, { method: "DELETE" });
      removeDocument(id);
    } catch {
      toast.error("Could not delete");
    }
  }

  return (
    <div className="flex-1 overflow-y-auto epi-scroll">
      <div className={`${sidebarMode === "rail" ? "max-w-5xl" : "max-w-4xl"} mx-auto p-5 sm:p-7 transition-all space-y-5`}>
        {/* header */}
        <div>
          <div className="flex items-center gap-2.5">
            <span className="bg-sky-100 text-sky-700 w-9 h-9 rounded-xl flex items-center justify-center">
              <Download className="w-5 h-5" />
            </span>
            <h1 className="font-serif-epi text-3xl font-semibold text-gray-800">Findings & Export</h1>
          </div>
          <p className="text-sm text-gray-500 mt-2 leading-relaxed max-w-2xl">
            Everything your research produced — papers, comparisons, maps, notes, documents and
            agent reports — in one place. Edit any piece, download individual items, or take the
            whole workspace with you.
          </p>
        </div>

        {/* download everything */}
        <div className="bg-gradient-to-r from-blue-600 via-violet-600 to-fuchsia-600 rounded-2xl p-5 text-white shadow-md">
          <div className="flex items-center gap-2.5 mb-1.5">
            <Download className="w-5 h-5" />
            <h2 className="text-base font-bold">Download everything</h2>
          </div>
          <p className="text-[12.5px] text-white/80 mb-4 leading-relaxed">
            One file with all {savedPapers.length} papers
            {compareTable ? ", your comparison table" : ""}
            {mindmap ? ", the topic map" : ""}
            {notes.length ? `, ${notes.length} notes` : ""} and {documents.length} document
            {documents.length === 1 ? "" : "s"} — openable and editable.
          </p>
          <button
            onClick={() => exportBundle("standalone")}
            data-tour="export-html"
            aria-label="Download single HTML file"
            className="w-full mb-3 bg-white text-violet-700 hover:bg-violet-50 text-[13px] font-bold py-3 rounded-xl transition-colors flex items-center justify-center gap-2 shadow-sm"
          >
            <FileCode2 className="w-4.5 h-4.5" /> Single HTML file — everything, styled, standalone
          </button>
          <p className="text-[11px] text-white/70 mb-3">
            Self-contained: papers, screening, comparison, topic map, notes, full documents,
            agent runs and pipelines — opens and prints in any browser, no internet needed.
          </p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { f: "doc" as const, label: "Word (.doc)", icon: FileType },
                { f: "md" as const, label: "Markdown", icon: FileText },
                { f: "html" as const, label: "HTML", icon: FileText },
                { f: "json" as const, label: "JSON bundle", icon: FileJson },
              ]
            ).map((b) => (
              <button
                key={b.f}
                onClick={() => exportBundle(b.f)}
                className="bg-white/15 hover:bg-white/25 backdrop-blur border border-white/25 text-white text-[12.5px] font-semibold px-4 py-2.5 rounded-xl transition-colors flex items-center gap-2"
              >
                <b.icon className="w-4 h-4" /> {b.label}
              </button>
            ))}
          </div>
        </div>

        {/* documents */}
        <Section icon={PenLine} title="Documents" count={documents.length}>
          <div className="flex items-center justify-between mb-3">
            <p className="text-[12px] text-gray-400">
              Google-Docs-style documents & agent reports — fully editable in Write.
            </p>
            <button
              onClick={createDoc}
              className="text-[12px] font-semibold text-[#2563EB] hover:bg-blue-50 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> New
            </button>
          </div>
          {documents.length === 0 ? (
            <p className="text-[13px] text-gray-400 py-6 text-center">No documents yet</p>
          ) : (
            <div className="space-y-2">
              {documents.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center gap-3 border border-gray-100 rounded-xl px-3.5 py-2.5 hover:border-blue-200 transition-colors"
                >
                  <span
                    className={cn(
                      "text-[9px] font-bold px-2 py-0.5 rounded uppercase shrink-0",
                      d.kind === "agent-report"
                        ? "bg-fuchsia-100 text-fuchsia-700"
                        : d.kind === "draft"
                          ? "bg-amber-100 text-amber-700"
                          : "bg-blue-100 text-blue-700"
                    )}
                  >
                    {d.kind === "agent-report" ? "Agent" : d.kind === "draft" ? "Draft" : "Doc"}
                  </span>
                  <button
                    onClick={() => openDocument(d.id)}
                    className="min-w-0 flex-1 text-left group"
                  >
                    <p className="text-[13px] font-semibold text-gray-800 truncate group-hover:text-[#2563EB] transition-colors">
                      {d.title}
                    </p>
                    <p className="text-[11px] text-gray-400">
                      {d.words} words · {new Date(d.updatedAt).toLocaleString()}
                    </p>
                  </button>
                  <button
                    onClick={() => downloadDoc(d, "doc")}
                    className="text-[11px] font-semibold text-gray-500 hover:text-[#2563EB] px-2 py-1 rounded-md hover:bg-blue-50 transition-colors shrink-0"
                  >
                    Word
                  </button>
                  <button
                    onClick={() => downloadDoc(d, "md")}
                    className="text-[11px] font-semibold text-gray-500 hover:text-[#2563EB] px-2 py-1 rounded-md hover:bg-blue-50 transition-colors shrink-0"
                  >
                    MD
                  </button>
                  <button
                    onClick={() => deleteDoc(d.id)}
                    className="p-1.5 text-gray-300 hover:text-red-500 rounded-md shrink-0"
                    aria-label="Delete document"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </Section>

        {/* papers */}
        <Section icon={FileText} title="Saved papers" count={savedPapers.length}>
          {savedPapers.length === 0 ? (
            <p className="text-[13px] text-gray-400 py-6 text-center">
              No saved papers — bookmark papers in the Find stage.
            </p>
          ) : (
            <>
              <div className="space-y-1.5 mb-3 max-h-64 overflow-y-auto epi-scroll">
                {savedPapers.slice(0, 10).map((p) => (
                  <div key={p.id} className="flex items-center gap-2.5 text-[12.5px]">
                    {p.source && <SourceBadge source={p.source} size="xs" />}
                    <span className="text-gray-700 truncate flex-1">{p.title}</span>
                    <span className="text-gray-400 text-[11px] shrink-0">{p.year}</span>
                    {p.screenStatus && (
                      <span
                        className={cn(
                          "text-[9px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0",
                          p.screenStatus === "included"
                            ? "bg-green-100 text-green-700"
                            : p.screenStatus === "maybe"
                              ? "bg-amber-100 text-amber-700"
                              : "bg-red-100 text-red-700"
                        )}
                      >
                        {p.screenStatus}
                      </span>
                    )}
                  </div>
                ))}
                {savedPapers.length > 10 && (
                  <p className="text-[11px] text-gray-400 pt-1">+ {savedPapers.length - 10} more…</p>
                )}
              </div>
              <button
                onClick={downloadPapersCsv}
                className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[12px] font-semibold px-4 py-2 rounded-lg transition-colors flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Download all as CSV
              </button>
            </>
          )}
        </Section>

        {/* compare */}
        <Section icon={Columns3} title="Comparison table" count={compareTable ? compareTable.rows.length : 0}>
          {compareTable ? (
            <div>
              <p className="text-[13px] font-semibold text-gray-800 mb-1">{compareTable.title}</p>
              <p className="text-[12px] text-gray-400 mb-3">
                {compareTable.sourcesScreened} sources screened · {compareTable.columns.length} columns
                (Artifacts)
              </p>
              <div className="flex gap-2 flex-wrap">
                <button
                  onClick={downloadCompareCsv}
                  className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[12px] font-semibold px-4 py-2 rounded-lg transition-colors flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </button>
                <button
                  onClick={() => setView("compare-papers")}
                  className="border border-gray-200 hover:border-blue-300 text-gray-600 text-[12px] font-semibold px-4 py-2 rounded-lg transition-colors flex items-center gap-1.5"
                >
                  Open & edit <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <p className="text-[13px] text-gray-400 py-6 text-center">
              No comparison yet — build one in Find → Compare Papers.
            </p>
          )}
        </Section>

        {/* topic map */}
        <Section icon={MapIcon} title="Topic map" count={mindmap ? 1 : 0}>
          {mindmap ? (
            <div>
              <p className="text-[13px] font-semibold text-gray-800 mb-1">{mindmap.topic}</p>
              <p className="text-[12px] text-gray-400 mb-3">
                {(mindmap.branches ?? []).length} clusters · {mindmap.displayCount}
              </p>
              <div className="flex gap-2 flex-wrap">
                <button
                  onClick={downloadMindmap}
                  className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[12px] font-semibold px-4 py-2 rounded-lg transition-colors flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Markdown outline
                </button>
                <button
                  onClick={() => setView("topic-map")}
                  className="border border-gray-200 hover:border-blue-300 text-gray-600 text-[12px] font-semibold px-4 py-2 rounded-lg transition-colors flex items-center gap-1.5"
                >
                  Open map <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <p className="text-[13px] text-gray-400 py-6 text-center">
              No topic map yet — generate one from the Find stage.
            </p>
          )}
        </Section>

        {/* notes */}
        <Section icon={StickyNote} title="Notes" count={notes.length}>
          {notes.length === 0 ? (
            <p className="text-[13px] text-gray-400 py-6 text-center">No notes yet</p>
          ) : (
            <>
              <div className="space-y-1.5 mb-3 max-h-52 overflow-y-auto epi-scroll">
                {notes.slice(0, 8).map((n) => (
                  <div key={n.id} className="flex items-center gap-2 text-[12.5px]">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                    <span className="text-gray-700 truncate">{n.title}</span>
                    <span className="text-[10px] text-gray-300 uppercase ml-auto shrink-0">{n.kind}</span>
                  </div>
                ))}
              </div>
              <div className="flex gap-2 flex-wrap">
                <button
                  onClick={downloadNotes}
                  className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[12px] font-semibold px-4 py-2 rounded-lg transition-colors flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Download notes
                </button>
                <button
                  onClick={() => setView("review")}
                  className="border border-gray-200 hover:border-blue-300 text-gray-600 text-[12px] font-semibold px-4 py-2 rounded-lg transition-colors flex items-center gap-1.5"
                >
                  <NotebookPen className="w-3.5 h-3.5" /> Edit in Review
                </button>
              </div>
            </>
          )}
        </Section>

        {/* agent runs */}
        {agentRuns.length > 0 && (
          <Section icon={Bot} title="Agent runs" count={agentRuns.length}>
            <div className="space-y-1.5">
              {agentRuns.slice(0, 8).map((r) => (
                <div key={r.id} className="flex items-center gap-2.5 text-[12.5px]">
                  <Brain className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                  <span className="text-gray-700 truncate flex-1">{r.goal}</span>
                  <span className="text-[11px] text-gray-400 shrink-0">{r.stepCount} steps</span>
                  {r.documentId && (
                    <button
                      onClick={() => openDocument(r.documentId!)}
                      className="text-[11px] font-semibold text-[#2563EB] hover:underline shrink-0"
                    >
                      Report
                    </button>
                  )}
                </div>
              ))}
            </div>
          </Section>
        )}
      </div>
    </div>
  );
}
