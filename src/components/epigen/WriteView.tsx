"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bold,
  BookMarked,
  Brain,
  Check,
  ChevronDown,
  Columns3,
  Download,
  FileText,
  Highlighter,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Minus,
  NotebookPen,
  Palette,
  Plus,
  Quote,
  Sparkles,
  Strikethrough,
  Table as TableIcon,
  Trash2,
  Underline,
  Undo2,
  Redo2,
  Wand2,
  X,
} from "lucide-react";
import { useEpigenStore } from "@/lib/store";
import { apiPost } from "@/lib/client-ai";
import { buildVizSuite, cellValue, chartPapersByYear, chartScreening, chartSources, chartTopPapers, chartCompareNumeric, vizMindMap } from "@/lib/visualizations";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { CompareTableData, DocSummary, Paper } from "@/lib/types";

/* ------------------------------- utilities -------------------------------- */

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

function docWrapper(title: string, body: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title><style>
body{font-family:Georgia,'Times New Roman',serif;max-width:820px;margin:40px auto;padding:0 24px;color:#1f2937;line-height:1.7}
h1{font-size:26px}h2{font-size:20px;margin-top:1.5em}h3{font-size:16px}
blockquote{border-left:3px solid #9ca3af;margin:1em 0;padding-left:14px;color:#4b5563}
table{border-collapse:collapse;width:100%;margin:1em 0}th,td{border:1px solid #d1d5db;padding:6px 10px;text-align:left;font-size:13px}
th{background:#f3f4f6}
.epi-cite{background:#eff6ff;color:#1d4ed8;border-radius:4px;padding:0 3px;font-size:0.9em}
</style></head><body>${body}</body></html>`;
}

function htmlToMd(html: string): string {
  return html
    .replace(/<h1[^>]*>(.*?)<\/h1>/gis, "\n# $1\n")
    .replace(/<h2[^>]*>(.*?)<\/h2>/gis, "\n## $1\n")
    .replace(/<h3[^>]*>(.*?)<\/h3>/gis, "\n### $1\n")
    .replace(/<(b|strong)[^>]*>(.*?)<\/\1>/gis, "**$2**")
    .replace(/<(i|em)[^>]*>(.*?)<\/\1>/gis, "_$2_")
    .replace(/<li[^>]*>(.*?)<\/li>/gis, "- $1\n")
    .replace(/<blockquote[^>]*>(.*?)<\/blockquote>/gis, "> $1\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|ul|ol|table|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function kindLabel(kind: string): { label: string; cls: string } {
  switch (kind) {
    case "agent-report":
      return { label: "Agent report", cls: "bg-fuchsia-100 text-fuchsia-700" };
    case "draft":
      return { label: "AI draft", cls: "bg-amber-100 text-amber-700" };
    case "paper":
      return { label: "Research paper", cls: "bg-emerald-100 text-emerald-700" };
    default:
      return { label: "Document", cls: "bg-blue-100 text-blue-700" };
  }
}

const AI_MODES: { mode: string; label: string; hint: string; needsSelection: boolean }[] = [
  { mode: "continue", label: "Continue writing", hint: "Write what comes next", needsSelection: false },
  { mode: "improve", label: "Improve", hint: "Clearer, better structured", needsSelection: true },
  { mode: "expand", label: "Expand", hint: "Add detail and nuance", needsSelection: true },
  { mode: "shorten", label: "Shorten", hint: "Keep the essentials", needsSelection: true },
  { mode: "grammar", label: "Fix grammar", hint: "Grammar, spelling, punctuation", needsSelection: true },
  { mode: "simplify", label: "Simplify", hint: "Plain language", needsSelection: true },
  { mode: "academic", label: "Make academic", hint: "Formal register", needsSelection: true },
  { mode: "summarize", label: "Summarize", hint: "2-4 bullets", needsSelection: true },
];

/* ------------------------- citation formatting (R3) ------------------------ */

type CiteStyle = "author" | "apa" | "mla" | "ieee";

const CITE_STYLES: { key: CiteStyle; label: string }[] = [
  { key: "author", label: "(Author, Year)" },
  { key: "apa", label: "APA 7" },
  { key: "mla", label: "MLA 9" },
  { key: "ieee", label: "IEEE" },
];

function authorLastName(p: Paper): string {
  const a = (p.authors ?? "Unknown").split(/[;]|,| and /)[0].trim();
  return a.split(/\s+/).slice(-1)[0] || "Unknown";
}

function initials(p: Paper): string {
  return (p.authors ?? "")
    .split(/[;]|,/)[0]
    .split(/\s+/)
    .filter((w) => w && w.length > 1 && /^[A-Za-z]/.test(w) && !/^(et|al|and)$/i.test(w))
    .slice(0, 2)
    .map((w) => `${w[0]}.`)
    .join(" ");
}

/** inline citation markup for one paper, in the selected style */
function citeMarkup(p: Paper, style: CiteStyle, indexOneBased: number): string {
  const last = authorLastName(p);
  const y = p.year ?? "n.d.";
  const esc = (s: string) => s.replace(/"/g, "&quot;").replace(/</g, "&lt;");
  let text: string;
  if (style === "apa") text = `(${last} et al., ${y})`;
  else if (style === "mla") text = `(${last} et al. ${y})`;
  else if (style === "ieee") text = `[${indexOneBased}]`;
  else text = `(${last} et al., ${y})`;
  return ` <span class="epi-cite" data-cite-style="${style}" data-paper-index="${indexOneBased}" title="${esc(p.title)}">${text}</span> `;
}

/** reference-list entry for one paper, in the selected style */
function referenceEntry(p: Paper, style: CiteStyle, n: number): string {
  const last = authorLastName(p);
  const init = initials(p);
  const t = (p.title ?? "").replace(/"/g, "");
  const j = p.journal ? `<i>${p.journal}</i>` : "";
  const y = p.year ?? "n.d.";
  if (style === "apa")
    return `<li>${last}, ${init} et al. (${y}). ${t}. <i>${p.journal ?? ""}</i>${p.journal ? "." : ""}</li>`;
  if (style === "mla")
    return `<li>${last}, ${init} et al. “${t}.” <i>${p.journal ?? ""}</i>, ${y}.</li>`;
  if (style === "ieee")
    return `<li>[${n}] ${init} ${last} et al., “${t},” <i>${p.journal ?? ""}</i>, ${y}.</li>`;
  return `<li>${last} et al. (${y}). ${t}.${j ? ` <i>${j}</i>.` : ""}</li>`;
}

/** comparison table → HTML <table> for the editor (R3) */
function compareToHtml(t: CompareTableData): string {
  const head = `<tr><th>Study</th>${t.columns.map((c) => `<th>${c.name}</th>`).join("")}</tr>`;
  const body = t.rows
    .map((r) => `<tr><td><b>${r.paper.title.replace(/</g, "&lt;")}</b></td>${t.columns.map((c) => `<td>${cellValue(r, c)}</td>`).join("")}</tr>`)
    .join("");
  return `<h2>${t.title.replace(/</g, "&lt;")}</h2><p><i>${t.sourcesScreened} sources screened</i></p><table><thead>${head}</thead><tbody>${body}</tbody></table>${
    t.summary ? `<p><b>AI synthesis:</b> ${t.summary.replace(/</g, "&lt;")}</p>` : ""
  }`;
}

/* =============================== docs home ================================= */

function DocsHome() {
  const documents = useEpigenStore((s) => s.documents);
  const setDocuments = useEpigenStore((s) => s.setDocuments);
  const currentDocId = useEpigenStore((s) => s.currentDocId);
  const setCurrentDocId = useEpigenStore((s) => s.setCurrentDocId);
  const removeDocument = useEpigenStore((s) => s.removeDocument);
  const sidebarMode = useEpigenStore((s) => s.sidebarMode);
  const setView = useEpigenStore((s) => s.setView);
  const savedPapers = useEpigenStore((s) => s.savedPapers);

  const [loading, setLoading] = useState(true);
  const [genOpen, setGenOpen] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/documents");
        const data = await res.json();
        setDocuments(data.documents ?? []);
      } catch {
        /* offline */
      } finally {
        setLoading(false);
      }
    })();
  }, [setDocuments]);

  async function createDoc(title: string, content = "", kind = "doc"): Promise<string | null> {
    try {
      const res = await fetch("/api/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, content, kind }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setCurrentDocId(data.document.id);
      return data.document.id;
    } catch {
      toast.error("Could not create document");
      return null;
    }
  }

  async function deleteDoc(id: string) {
    try {
      await fetch(`/api/documents/${id}`, { method: "DELETE" });
      removeDocument(id);
      toast.success("Document deleted");
    } catch {
      toast.error("Could not delete");
    }
  }

  return (
    <div className="flex-1 overflow-y-auto epi-scroll">
      <div className={`${sidebarMode === "rail" ? "max-w-6xl" : "max-w-4xl"} mx-auto p-5 sm:p-7 transition-all`}>
        <div className="flex items-center gap-2.5 mb-1">
          <span className="bg-amber-100 text-amber-600 w-9 h-9 rounded-xl flex items-center justify-center">
            <NotebookPen className="w-5 h-5" />
          </span>
          <h1 className="font-serif-epi text-3xl font-semibold text-gray-800">Write</h1>
          <span className="bg-amber-100 text-amber-600 text-[10px] font-bold px-2.5 py-1 rounded uppercase tracking-wide mt-1">
            Stage 3 of 3
          </span>
        </div>
        <p className="text-sm text-gray-500 mt-2 leading-relaxed max-w-xl mb-5">
          A full rich-text editor — like Google Docs — with AI built in. Generate from your
          reviewed papers, edit everything freely, and download in any format.
        </p>

        {/* actions */}
        <div className="flex flex-wrap gap-2.5 mb-6">
          <button
            onClick={() => createDoc("Untitled document")}
            className="bg-[#F59E0B] hover:bg-[#D97706] text-white text-sm font-semibold px-4 py-2.5 rounded-xl flex items-center gap-2 transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" /> Blank document
          </button>
          <button
            onClick={() => setGenOpen(true)}
            data-tour="write-generate"
            className="bg-white border border-gray-200 hover:border-amber-300 text-gray-700 text-sm font-semibold px-4 py-2.5 rounded-xl flex items-center gap-2 transition-colors shadow-sm"
          >
            <Wand2 className="w-4 h-4 text-amber-500" /> Generate — pick papers
            <span className="text-[10px] font-bold bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded">
              {savedPapers.length}
            </span>
          </button>
          <button
            onClick={() => setView("review")}
            className="text-sm font-semibold text-gray-500 hover:text-gray-700 px-3 py-2.5"
          >
            ← Back to Review
          </button>
        </div>

        {genOpen && (
          <GenerateDialog
            onClose={() => setGenOpen(false)}
            onDrafted={(docId) => {
              setGenOpen(false);
              if (docId) setCurrentDocId(docId);
            }}
          />
        )}

        {/* list */}
        {loading ? (
          <div className="py-14 text-center text-sm text-gray-400">Loading documents…</div>
        ) : documents.length === 0 ? (
          <div className="bg-white border border-dashed border-gray-300 rounded-xl py-14 text-center px-6">
            <FileText className="w-10 h-10 text-gray-300 mb-3 mx-auto" />
            <p className="text-base font-medium text-gray-600">No documents yet</p>
            <p className="text-sm text-gray-400 mt-1 max-w-md mx-auto">
              Create a blank document, generate a review from selected papers, or let the AI
              write a full research paper.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {documents.map((d) => {
              const k = kindLabel(d.kind);
              return (
                <div
                  key={d.id}
                  className="group bg-white border border-gray-200 rounded-xl p-4 shadow-sm hover:border-amber-300 hover:shadow-md transition-all cursor-pointer flex flex-col"
                  onClick={() => setCurrentDocId(d.id)}
                >
                  <div className="flex items-center gap-2 mb-2">
                    <span className={cn("text-[9px] font-bold px-2 py-0.5 rounded uppercase", k.cls)}>
                      {k.label}
                    </span>
                    <span className="text-[10px] text-gray-400 ml-auto">
                      {new Date(d.updatedAt).toLocaleDateString()}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-gray-800 leading-snug line-clamp-2">
                    {d.title}
                  </h3>
                  <p className="text-[12px] text-gray-400 leading-relaxed mt-1.5 line-clamp-3 flex-1">
                    {d.preview || "Empty document"}
                  </p>
                  <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-gray-100">
                    <span className="text-[11px] text-gray-400 font-medium">{d.words} words</span>
                    <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          download(
                            `${d.title.replace(/[^\w\s-]/g, "").slice(0, 60) || "document"}.html`,
                            docWrapper(d.title, d.content ?? ""),
                            "text/html"
                          );
                        }}
                        className="p-1.5 text-gray-400 hover:text-[#2563EB] hover:bg-blue-50 rounded-md"
                        title="Download HTML"
                        aria-label="Download HTML"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteDoc(d.id);
                        }}
                        className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-md"
                        title="Delete"
                        aria-label="Delete document"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/* ===================== generate dialog (R1 + R2) =========================== */

function GenerateDialog({
  onClose,
  onDrafted,
}: {
  onClose: () => void;
  onDrafted: (docId: string | null) => void;
}) {
  const topic = useEpigenStore((s) => s.topic);
  const savedPapers = useEpigenStore((s) => s.savedPapers);
  const compareTable = useEpigenStore((s) => s.compareTable);
  const outline = useEpigenStore((s) => s.outline);
  const upsertDocument = useEpigenStore((s) => s.upsertDocument);

  const [draftTopic, setDraftTopic] = useState(topic);
  const [instructions, setInstructions] = useState("");
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<"all" | "included" | "maybe" | "excluded" | "unscreened">("all");
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(savedPapers.filter((p) => p.screenStatus === "included").map((p) => p.id))
  );

  const papers = useMemo(() => {
    if (tab === "all") return savedPapers;
    if (tab === "unscreened") return savedPapers.filter((p) => !p.screenStatus);
    return savedPapers.filter((p) => p.screenStatus === tab);
  }, [savedPapers, tab]);

  const selectedPapers = useMemo(
    () => savedPapers.filter((p) => selected.has(p.id)),
    [savedPapers, selected]
  );
  const selectedIncluded = selectedPapers.filter((p) => p.screenStatus !== "excluded").length;

  function toggle(id: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function selectAllVisible() {
    setSelected((s) => {
      const next = new Set(s);
      papers.forEach((p) => next.add(p.id));
      return next;
    });
  }
  function noneVisible() {
    setSelected((s) => {
      const next = new Set(s);
      papers.forEach((p) => next.delete(p.id));
      return next;
    });
  }

  async function generate(type: "literature" | "paper") {
    if (!draftTopic.trim()) {
      toast.error("What should the document cover?");
      return;
    }
    if (selected.size === 0) {
      toast.error("Select at least one paper to build on");
      return;
    }
    setLoading(true);
    try {
      const chosen = selectedPapers;
      const data = await apiPost<{
        html?: string;
        documentId?: string;
        title?: string;
        error?: string;
      }>("/api/write/draft", {
        topic: draftTopic.trim(),
        instructions: instructions.trim() || undefined,
        type,
        papers: chosen,
        compare: compareTable ?? undefined,
        outline: outline ?? undefined,
      });
      if (data.error || !data.html) {
        toast.error(data.error ?? "Draft failed");
        return;
      }
      if (data.documentId) {
        const res = await fetch(`/api/documents/${data.documentId}`);
        const dd = await res.json();
        if (dd.document) upsertDocument(dd.document);
      }
      toast.success(
        type === "paper" ? "Research paper ready — edit it freely below" : "Draft ready — edit it freely below"
      );
      onDrafted(data.documentId ?? null);
    } catch {
      toast.error("Draft failed");
    } finally {
      setLoading(false);
    }
  }

  const TABS: { key: typeof tab; label: string; count: number }[] = [
    { key: "all", label: "All", count: savedPapers.length },
    { key: "included", label: "Included", count: savedPapers.filter((p) => p.screenStatus === "included").length },
    { key: "maybe", label: "Maybe", count: savedPapers.filter((p) => p.screenStatus === "maybe").length },
    { key: "excluded", label: "Excluded", count: savedPapers.filter((p) => p.screenStatus === "excluded").length },
    { key: "unscreened", label: "Unscreened", count: savedPapers.filter((p) => !p.screenStatus).length },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-label="Generate document">
      <div className="absolute inset-0 bg-black/25" onClick={loading ? undefined : onClose} />
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-2xl p-5 epi-fade-up max-h-[92vh] overflow-y-auto epi-scroll">
        <div className="flex items-center gap-2.5 mb-4">
          <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center">
            <Wand2 className="w-4.5 h-4.5 text-white" />
          </span>
          <div className="flex-1">
            <h3 className="text-sm font-bold text-gray-800">Generate from your research</h3>
            <p className="text-[11px] text-gray-500">
              {savedPapers.length} saved papers
              {compareTable ? " + your comparison table" : ""}
              {outline ? " + your outline" : ""} — pick the evidence
            </p>
          </div>
          {!loading && (
            <button onClick={onClose} className="p-1.5 text-gray-400 hover:text-gray-600" aria-label="Close">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wide mb-1.5">
          Topic
        </label>
        <input
          value={draftTopic}
          onChange={(e) => setDraftTopic(e.target.value)}
          placeholder="e.g. SGLT2 inhibitors in heart failure"
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-amber-400 mb-3"
        />
        <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wide mb-1.5">
          Instructions (optional)
        </label>
        <textarea
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder="e.g. Focus on clinical trials, include a methods section, formal tone…"
          rows={2}
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-amber-400 resize-y mb-3"
        />

        {/* paper picker */}
        <div className="border border-gray-200 rounded-xl overflow-hidden mb-3">
          <div className="flex items-center gap-1 px-2.5 py-2 bg-gray-50 border-b border-gray-100 flex-wrap">
            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wide mr-1">
              Papers
            </span>
            {TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={cn(
                  "text-[11px] font-semibold px-2 py-1 rounded-md transition-colors",
                  tab === t.key ? "bg-amber-100 text-amber-700" : "text-gray-500 hover:bg-gray-100"
                )}
              >
                {t.label}
                <span className="ml-1 text-gray-400">{t.count}</span>
              </button>
            ))}
            <div className="ml-auto flex gap-1">
              <button onClick={selectAllVisible} className="text-[10px] font-bold text-[#2563EB] hover:bg-blue-50 px-2 py-1 rounded-md">
                All in view
              </button>
              <button onClick={noneVisible} className="text-[10px] font-bold text-gray-400 hover:bg-gray-100 px-2 py-1 rounded-md">
                None
              </button>
            </div>
          </div>
          <div className="max-h-56 overflow-y-auto epi-scroll">
            {papers.length === 0 ? (
              <p className="text-[12px] text-gray-400 px-3 py-6 text-center">
                No papers in this group — save papers in Find and screen them in Review.
              </p>
            ) : (
              papers.map((p) => {
                const on = selected.has(p.id);
                return (
                  <button
                    key={p.id}
                    onClick={() => toggle(p.id)}
                    className={cn(
                      "w-full text-left flex items-start gap-2.5 px-3 py-2 border-b border-gray-50 last:border-0 transition-colors",
                      on ? "bg-amber-50/70" : "hover:bg-gray-50"
                    )}
                  >
                    <span
                      className={cn(
                        "w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 mt-0.5",
                        on ? "bg-amber-500 border-amber-500" : "border-gray-300 bg-white"
                      )}
                    >
                      {on && <Check className="w-3 h-3 text-white" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12px] font-semibold text-gray-800 leading-snug line-clamp-2">
                        {p.title}
                      </span>
                      <span className="block text-[10px] text-gray-400 mt-0.5">
                        {p.authors.split(",")[0]} · {p.year}
                        {p.screenStatus ? ` · ${p.screenStatus}` : " · unscreened"}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
          <div className="px-3 py-2 bg-gray-50/70 border-t border-gray-100 text-[11px] text-gray-500">
            <b className="text-amber-700">{selected.size} selected</b>
            {selectedIncluded !== selected.size ? ` (${selectedIncluded} non-excluded)` : ""} —
            the AI will cite exactly these papers
          </div>
        </div>

        {/* generate buttons */}
        <div className="flex flex-col sm:flex-row gap-2">
          <button
            onClick={() => generate("literature")}
            disabled={loading}
            className="flex-1 bg-[#F59E0B] hover:bg-[#D97706] disabled:opacity-60 text-white text-sm font-bold py-2.5 rounded-xl flex items-center justify-center gap-2 transition-colors"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
            {loading ? "Reading your evidence and writing…" : "Literature review"}
          </button>
          <button
            onClick={() => generate("paper")}
            disabled={loading}
            className="flex-1 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:opacity-60 text-white text-sm font-bold py-2.5 rounded-xl flex items-center justify-center gap-2 transition-colors"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <BookMarked className="w-4 h-4" />}
            Research paper (IMRaD)
          </button>
        </div>
        <p className="text-[10px] text-gray-400 mt-2 text-center">
          Both land in Write as fully editable documents — keep editing, cite, download.
        </p>
      </div>
    </div>
  );
}

/* ================================ editor =================================== */

function ToolButton({
  onClick,
  title,
  active,
  children,
}: {
  onClick: () => void;
  title: string;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onMouseDown={(e) => e.preventDefault() /* keep selection */}
      onClick={onClick}
      title={title}
      aria-label={title}
      className={cn(
        "w-7 h-7 rounded-md flex items-center justify-center transition-colors",
        active ? "bg-amber-100 text-amber-700" : "text-gray-500 hover:bg-gray-100 hover:text-gray-700"
      )}
    >
      {children}
    </button>
  );
}

function Editor({ doc }: { doc: DocSummary & { content: string } }) {
  const editorRef = useRef<HTMLDivElement>(null);
  const savedRange = useRef<Range | null>(null);
  const dirtyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const contentRef = useRef<string>(doc.content);
  const [saveState, setSaveState] = useState<"saved" | "dirty" | "saving">("saved");
  const [words, setWords] = useState(doc.words);
  const [title, setTitle] = useState(doc.title);
  const [aiMenuOpen, setAiMenuOpen] = useState(false);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [customInstruction, setCustomInstruction] = useState("");
  const [citeOpen, setCiteOpen] = useState(false);
  const [insertOpen, setInsertOpen] = useState(false);
  const [citeStyle, setCiteStyle] = useState<CiteStyle>("author");
  const [styleOpen, setStyleOpen] = useState(false);
  const [aiTableBusy, setAiTableBusy] = useState(false);
  const [aiTablePrompt, setAiTablePrompt] = useState("");
  const [aiTableOpen, setAiTableOpen] = useState(false);

  const savedPapers = useEpigenStore((s) => s.savedPapers);
  const compareTable = useEpigenStore((s) => s.compareTable);
  const setCompareTable = useEpigenStore((s) => s.setCompareTable);
  const upsertDocument = useEpigenStore((s) => s.upsertDocument);
  const removeDocument = useEpigenStore((s) => s.removeDocument);
  const setCurrentDocId = useEpigenStore((s) => s.setCurrentDocId);

  /* load content into the contentEditable (uncontrolled) */
  useEffect(() => {
    if (editorRef.current) {
      editorRef.current.innerHTML = doc.content || "<p><br></p>";
      contentRef.current = doc.content;
    }
    setTitle(doc.title);
    setWords(doc.words);
    setSaveState("saved");
  }, [doc.id]);

  const scheduleSave = useCallback(() => {
    if (dirtyTimer.current) clearTimeout(dirtyTimer.current);
    setSaveState("dirty");
    dirtyTimer.current = setTimeout(async () => {
      const content = editorRef.current?.innerHTML ?? "";
      contentRef.current = content;
      setSaveState("saving");
      try {
        const res = await fetch(`/api/documents/${doc.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content }),
        });
        const data = await res.json();
        if (res.ok && data.document) upsertDocument(data.document);
        setSaveState("saved");
      } catch {
        setSaveState("dirty");
      }
    }, 1200);
  }, [doc.id, upsertDocument]);

  function onInput() {
    const text = editorRef.current?.innerText ?? "";
    setWords(text.split(/\s+/).filter(Boolean).length);
    scheduleSave();
  }

  async function saveTitle(newTitle: string) {
    try {
      const res = await fetch(`/api/documents/${doc.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: newTitle }),
      });
      const data = await res.json();
      if (res.ok && data.document) upsertDocument(data.document);
    } catch {
      toast.error("Could not rename");
    }
  }

  function exec(cmd: string, val?: string) {
    editorRef.current?.focus();
    restoreSelection();
    document.execCommand("styleWithCSS", false, "true");
    document.execCommand(cmd, false, val);
    onInput();
  }

  function rememberSelection() {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      savedRange.current = sel.getRangeAt(0).cloneRange();
    }
  }

  function restoreSelection() {
    const sel = window.getSelection();
    if (sel && savedRange.current) {
      sel.removeAllRanges();
      sel.addRange(savedRange.current);
    }
  }

  function insertHtmlAtEnd(html: string) {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    document.execCommand("insertHTML", false, html);
    onInput();
  }

  function replaceSelection(html: string) {
    editorRef.current?.focus();
    restoreSelection();
    const ok = document.execCommand("insertHTML", false, html);
    if (!ok) insertHtmlAtEnd(html);
    else onInput();
  }

  async function runAssist(mode: string, instruction?: string) {
    setAiMenuOpen(false);
    const selectionText = (savedRange.current?.toString() ?? "").trim() ||
      (window.getSelection()?.toString() ?? "").trim();
    const modeDef = AI_MODES.find((m) => m.mode === mode);
    if (modeDef?.needsSelection && !selectionText) {
      toast.error("Select some text in the document first");
      return;
    }
    setAiBusy(mode);
    try {
      const context = (editorRef.current?.innerText ?? "").slice(-2200);
      const data = await apiPost<{ html?: string; error?: string }>("/api/write/assist", {
        mode,
        instruction,
        selection: selectionText || undefined,
        docTitle: title,
        context,
      });
      if (data.error || !data.html) {
        toast.error(data.error ?? "AI assist failed");
        return;
      }
      if (mode === "continue" && !selectionText) {
        insertHtmlAtEnd(data.html);
      } else if (selectionText) {
        replaceSelection(data.html);
      } else {
        insertHtmlAtEnd(data.html);
      }
      toast.success("AI edit applied");
    } catch {
      toast.error("AI assist failed");
    } finally {
      setAiBusy(null);
    }
  }

  /* ------- researcher functions: citations, tables, AI table (R3) ------- */

  function insertCitation(p: Paper) {
    setCiteOpen(false);
    editorRef.current?.focus();
    restoreSelection();
    document.execCommand("insertHTML", false, citeMarkup(p, citeStyle, savedPapers.indexOf(p) + 1));
    onInput();
  }

  function insertReferences() {
    if (savedPapers.length === 0) {
      toast.error("No saved papers yet — bookmark papers in Find first");
      return;
    }
    const label = CITE_STYLES.find((s) => s.key === citeStyle)?.label ?? "";
    const items = savedPapers
      .slice(0, 25)
      .map((p, i) => referenceEntry(p, citeStyle, i + 1))
      .join("");
    insertHtmlAtEnd(
      `<h2>References <span style="font-size:0.7em;color:#6b7280">(${label})</span></h2><ol>${items}</ol>`
    );
    toast.success(`References inserted — ${label} style`);
  }

  function insertCompareTable(custom?: CompareTableData) {
    setInsertOpen(false);
    const t = custom ?? compareTable;
    if (!t || t.rows.length === 0) {
      toast.error("No comparison table yet — build one in Find → Compare Papers, or use AI table");
      return;
    }
    replaceSelection(compareToHtml(t));
    toast.success("Comparison table inserted");
  }

  function insertBlankTable(rows = 3, cols = 3) {
    setInsertOpen(false);
    const head = Array.from({ length: cols }, (_, i) => `<th>Column ${i + 1}</th>`).join("");
    const body = Array.from(
      { length: rows },
      () => `<tr>${Array.from({ length: cols }, () => `<td>—</td>`).join("")}</tr>`
    ).join("");
    replaceSelection(
      `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`
    );
    toast.success("Table inserted — click a cell to edit");
  }

  /* ------- visualize: insert SVG figures from real project data (R3) ------- */

  const mindmap = useEpigenStore((s) => s.mindmap);

  type VizKind = "all" | "year" | "sources" | "screening" | "citations" | "compare" | "mindmap";

  /** every figure is computed from the live store — saved papers, the active
   *  comparison table, screening statuses and the topic mind map */
  function vizFigures(kind: VizKind): string {
    const screening = {
      included: savedPapers.filter((p) => p.screenStatus === "included").length,
      maybe: savedPapers.filter((p) => p.screenStatus === "maybe").length,
      excluded: savedPapers.filter((p) => p.screenStatus === "excluded").length,
      unscreened: savedPapers.filter((p) => !p.screenStatus).length,
    };
    const pick: Record<Exclude<VizKind, "all">, () => string> = {
      year: () => chartPapersByYear(savedPapers),
      sources: () => chartSources(savedPapers),
      screening: () => chartScreening(screening),
      citations: () => chartTopPapers(savedPapers),
      compare: () => (compareTable ? chartCompareNumeric(compareTable) : ""),
      mindmap: () => (mindmap ? vizMindMap(mindmap) : ""),
    };
    if (kind === "all") return buildVizSuite({ papers: savedPapers, screening, compare: compareTable, mindmap }).html;
    return pick[kind]();
  }

  function insertViz(kind: VizKind) {
    setInsertOpen(false);
    const html = vizFigures(kind).trim();
    if (!html) {
      toast.error("Not enough data for this figure yet — save papers, build a comparison or a topic map first");
      return;
    }
    replaceSelection(html);
    toast.success("Figure inserted — editable like any content");
  }

  async function generateAiTable() {
    const prompt = aiTablePrompt.trim();
    if (!prompt) {
      toast.error("Describe what the table should compare");
      return;
    }
    setAiTableBusy(true);
    try {
      const data = await apiPost<{ table?: CompareTableData; error?: string }>("/api/compare", {
        prompt,
      });
      if (data.error || !data.table) {
        toast.error(data.error ?? "AI table failed");
        return;
      }
      setCompareTable(data.table);
      insertCompareTable(data.table);
      setAiTableOpen(false);
      setAiTablePrompt("");
      toast.success(`AI table built — ${data.table.rows.length} studies × ${data.table.columns.length} columns`);
    } catch {
      toast.error("AI table failed");
    } finally {
      setAiTableBusy(false);
    }
  }

  async function deleteDoc() {
    if (!confirm("Delete this document?")) return;
    try {
      await fetch(`/api/documents/${doc.id}`, { method: "DELETE" });
      removeDocument(doc.id);
      setCurrentDocId(null);
      toast.success("Document deleted");
    } catch {
      toast.error("Could not delete");
    }
  }

  const savingLabel =
    saveState === "saving" ? "Saving…" : saveState === "dirty" ? "Unsaved edits" : "Saved";

  const styleLabel = CITE_STYLES.find((s) => s.key === citeStyle)?.label ?? "(Author, Year)";

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#F3F4F6]">
      {/* doc header */}
      <div className="bg-white border-b border-gray-200 px-4 py-2.5 flex items-center gap-3 flex-wrap">
        <button
          onClick={() => setCurrentDocId(null)}
          className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
          title="All documents"
          aria-label="All documents"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title.trim() && title !== doc.title && saveTitle(title.trim())}
          className="flex-1 min-w-[160px] max-w-md text-[15px] font-bold text-gray-800 bg-transparent border border-transparent hover:border-gray-200 focus:border-amber-300 rounded-lg px-2 py-1.5 focus:outline-none transition-colors"
          aria-label="Document title"
        />
        <span
          className={cn(
            "text-[11px] font-semibold px-2 py-1 rounded-md",
            saveState === "saved" ? "text-green-600 bg-green-50" : "text-amber-600 bg-amber-50"
          )}
        >
          {savingLabel}
        </span>
        <span className="text-[11px] text-gray-400">{words} words</span>
        <div className="flex items-center gap-1 ml-auto">
          <button
            onClick={() =>
              download(
                `${title.replace(/[^\w\s-]/g, "").slice(0, 60) || "document"}.doc`,
                `\ufeff${docWrapper(title, editorRef.current?.innerHTML ?? "")}`,
                "application/msword"
              )
            }
            className="text-[11px] font-semibold text-gray-600 hover:bg-gray-100 px-2.5 py-1.5 rounded-lg transition-colors"
            title="Download as Word"
          >
            Word
          </button>
          <button
            onClick={() =>
              download(
                `${title.replace(/[^\w\s-]/g, "").slice(0, 60) || "document"}.html`,
                docWrapper(title, editorRef.current?.innerHTML ?? ""),
                "text/html"
              )
            }
            className="text-[11px] font-semibold text-gray-600 hover:bg-gray-100 px-2.5 py-1.5 rounded-lg transition-colors"
            title="Download as HTML"
          >
            HTML
          </button>
          <button
            onClick={() =>
              download(
                `${title.replace(/[^\w\s-]/g, "").slice(0, 60) || "document"}.md`,
                `# ${title}\n\n${htmlToMd(editorRef.current?.innerHTML ?? "")}`,
                "text/markdown"
              )
            }
            className="text-[11px] font-semibold text-gray-600 hover:bg-gray-100 px-2.5 py-1.5 rounded-lg transition-colors"
            title="Download as Markdown"
          >
            Markdown
          </button>
          <button
            onClick={deleteDoc}
            className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
            title="Delete document"
            aria-label="Delete document"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* toolbar */}
      <div className="bg-white border-b border-gray-200 px-3 py-1.5 flex items-center gap-0.5 flex-wrap sticky top-0 z-10">
        <select
          onMouseDown={(e) => e.stopPropagation()}
          onChange={(e) => {
            if (e.target.value) exec("formatBlock", e.target.value);
            e.target.value = "";
          }}
          className="text-[11px] font-semibold text-gray-600 border border-gray-200 rounded-md px-1.5 py-1 bg-white hover:bg-gray-50 mr-1 cursor-pointer"
          aria-label="Text style"
          defaultValue=""
        >
          <option value="" disabled>
            Styles
          </option>
          <option value="p">Normal text</option>
          <option value="h1">Heading 1</option>
          <option value="h2">Heading 2</option>
          <option value="h3">Heading 3</option>
          <option value="blockquote">Quote</option>
          <option value="pre">Code block</option>
        </select>
        <ToolButton onClick={() => exec("undo")} title="Undo">
          <Undo2 className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton onClick={() => exec("redo")} title="Redo">
          <Redo2 className="w-3.5 h-3.5" />
        </ToolButton>
        <span className="w-px h-5 bg-gray-200 mx-1" />
        <ToolButton onClick={() => exec("bold")} title="Bold">
          <Bold className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton onClick={() => exec("italic")} title="Italic">
          <Italic className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton onClick={() => exec("underline")} title="Underline">
          <Underline className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton onClick={() => exec("strikeThrough")} title="Strikethrough">
          <Strikethrough className="w-3.5 h-3.5" />
        </ToolButton>
        <span className="w-px h-5 bg-gray-200 mx-1" />
        <ToolButton onClick={() => exec("hiliteColor", "#FEF08A")} title="Highlight">
          <Highlighter className="w-3.5 h-3.5" />
        </ToolButton>
        <div className="relative flex items-center group/color">
          <label
            className="w-7 h-7 rounded-md flex items-center justify-center text-gray-500 hover:bg-gray-100 hover:text-gray-700 transition-colors cursor-pointer"
            title="Text color"
            aria-label="Text color"
          >
            <Palette className="w-3.5 h-3.5" />
            <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-3.5 h-1 rounded-full bg-gradient-to-r from-red-500 via-green-500 to-blue-500" />
          </label>
          <input
            type="color"
            defaultValue="#1f2937"
            onChange={(e) => exec("foreColor", e.target.value)}
            className="absolute inset-0 w-7 h-7 opacity-0 cursor-pointer"
            aria-label="Pick text color"
          />
        </div>
        <span className="w-px h-5 bg-gray-200 mx-1" />
        <ToolButton onClick={() => exec("insertUnorderedList")} title="Bullet list">
          <List className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton onClick={() => exec("insertOrderedList")} title="Numbered list">
          <ListOrdered className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton onClick={() => exec("formatBlock", "blockquote")} title="Quote">
          <Quote className="w-3.5 h-3.5" />
        </ToolButton>
        {/* researcher insert group */}
        <div className="relative">
          <ToolButton onClick={() => setInsertOpen((o) => !o)} title="Insert table">
            <TableIcon className="w-3.5 h-3.5" />
          </ToolButton>
          {insertOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setInsertOpen(false)} />
              <div className="absolute left-0 top-full mt-1.5 z-20 w-60 bg-white border border-gray-200 rounded-xl shadow-xl p-1.5 epi-fade-up">
                <button
                  onClick={() => insertBlankTable(3, 3)}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-gray-50"
                >
                  <div className="text-[12.5px] font-semibold text-gray-800">Blank table</div>
                  <div className="text-[11px] text-gray-400">3×3, click cells to edit</div>
                </button>
                <button
                  onClick={() => insertBlankTable(4, 5)}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-gray-50"
                >
                  <div className="text-[12.5px] font-semibold text-gray-800">Blank table 4×5</div>
                  <div className="text-[11px] text-gray-400">bigger study table</div>
                </button>
                {compareTable && (
                  <button
                    onClick={() => insertCompareTable()}
                    className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-blue-50"
                  >
                    <div className="text-[12.5px] font-semibold text-gray-800">
                      Your comparison table
                    </div>
                    <div className="text-[11px] text-gray-400">
                      {compareTable.rows.length} studies × {compareTable.columns.length} columns
                    </div>
                  </button>
                )}
                <button
                  onClick={() => {
                    setInsertOpen(false);
                    setAiTableOpen(true);
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-emerald-50"
                >
                  <div className="text-[12.5px] font-semibold text-gray-800 flex items-center gap-1.5">
                    <Brain className="w-3.5 h-3.5 text-emerald-600" /> AI comparison table
                  </div>
                  <div className="text-[11px] text-gray-400">
                    Describe it — the AI builds & inserts it
                  </div>
                </button>
                <div className="border-t border-gray-100 my-1" />
                <div className="px-2.5 pt-1 pb-0.5 text-[10px] font-bold text-gray-400 uppercase tracking-wide">
                  Visualize — figures from your data
                </div>
                {(
                  [
                    { k: "all", t: "All figures", d: "the full visual suite in one insert" },
                    { k: "year", t: "Papers per year", d: "publication timeline (bar chart)" },
                    { k: "sources", t: "Sources", d: "where the papers came from" },
                    { k: "screening", t: "Screening outcome", d: "included / maybe / excluded donut" },
                    { k: "citations", t: "Most cited papers", d: "top papers by citations" },
                    { k: "compare", t: "Metric by study", d: `${compareTable ? compareTable.columns.length : 0} columns available` },
                    { k: "mindmap", t: "Topic mind map", d: mindmap ? mindmap.topic.slice(0, 34) : "generate one in Find first" },
                  ] as { k: VizKind; t: string; d: string }[]
                ).map((v) => (
                  <button
                    key={v.k}
                    onClick={() => insertViz(v.k)}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-violet-50"
                  >
                    <div className="text-[12px] font-semibold text-gray-800 flex items-center gap-1.5">
                      <BarChart3 className="w-3.5 h-3.5 text-violet-600" /> {v.t}
                    </div>
                    <div className="text-[10.5px] text-gray-400">{v.d}</div>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        <ToolButton onClick={() => exec("justifyLeft")} title="Align left">
          <AlignLeft className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton onClick={() => exec("justifyCenter")} title="Align center">
          <AlignCenter className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton onClick={() => exec("justifyRight")} title="Align right">
          <AlignRight className="w-3.5 h-3.5" />
        </ToolButton>
        <span className="w-px h-5 bg-gray-200 mx-1" />
        <ToolButton
          onClick={() => {
            const url = prompt("Link URL:");
            if (url) exec("createLink", url);
          }}
          title="Insert link"
        >
          <Link2 className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton onClick={() => exec("insertHorizontalRule")} title="Divider">
          <Minus className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton onClick={() => exec("removeFormat")} title="Clear formatting">
          <X className="w-3.5 h-3.5" />
        </ToolButton>
      </div>

      {/* AI bar */}
      <div className="bg-gradient-to-r from-violet-50 via-white to-amber-50 border-b border-gray-200 px-3 py-1.5 flex items-center gap-2 flex-wrap sticky top-[42px] z-10">
        <span className="flex items-center gap-1.5 text-[11px] font-bold text-violet-700 uppercase tracking-wide">
          <Sparkles className="w-3.5 h-3.5" /> AI
        </span>
        <div className="relative">
          <button
            onClick={() => setAiMenuOpen((o) => !o)}
            disabled={aiBusy !== null}
            className="flex items-center gap-1.5 bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-[12px] font-semibold px-3 py-1.5 rounded-lg transition-colors"
          >
            {aiBusy === "custom" || aiBusy ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Thinking…
              </>
            ) : (
              <>
                <Brain className="w-3.5 h-3.5" /> Assist
                <ChevronDown className="w-3 h-3" />
              </>
            )}
          </button>
          {aiMenuOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setAiMenuOpen(false)} />
              <div className="absolute left-0 top-full mt-1.5 z-20 w-64 bg-white border border-gray-200 rounded-xl shadow-xl p-1.5 epi-fade-up">
                {AI_MODES.map((m) => (
                  <button
                    key={m.mode}
                    onClick={() => runAssist(m.mode)}
                    className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-violet-50 transition-colors"
                  >
                    <div className="text-[12.5px] font-semibold text-gray-800">{m.label}</div>
                    <div className="text-[11px] text-gray-400">{m.hint}</div>
                  </button>
                ))}
                <div className="border-t border-gray-100 mt-1 pt-1.5 px-2.5 pb-1">
                  <input
                    value={customInstruction}
                    onChange={(e) => setCustomInstruction(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && customInstruction.trim()) {
                        runAssist("custom", customInstruction.trim());
                        setCustomInstruction("");
                      }
                    }}
                    placeholder="Custom instruction… (Enter)"
                    className="w-full text-[12px] border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-violet-400"
                  />
                </div>
              </div>
            </>
          )}
        </div>

        {/* citation picker with style switch */}
        <div className="relative">
          <button
            onClick={() => setCiteOpen((o) => !o)}
            className="flex items-center gap-1.5 border border-gray-200 bg-white hover:border-violet-300 text-gray-700 text-[12px] font-semibold px-3 py-1.5 rounded-lg transition-colors"
          >
            <Quote className="w-3.5 h-3.5" /> Cite paper
          </button>
          {citeOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setCiteOpen(false)} />
              <div className="absolute left-0 top-full mt-1.5 z-20 w-80 bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden epi-fade-up">
                <div className="flex items-center gap-1 px-2.5 py-2 bg-gray-50 border-b border-gray-100">
                  <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wide mr-1">
                    Style
                  </span>
                  {CITE_STYLES.map((s) => (
                    <button
                      key={s.key}
                      onClick={() => setCiteStyle(s.key)}
                      className={cn(
                        "text-[10.5px] font-semibold px-2 py-1 rounded-md transition-colors",
                        citeStyle === s.key ? "bg-violet-100 text-violet-700" : "text-gray-500 hover:bg-gray-100"
                      )}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
                <div className="max-h-64 overflow-y-auto epi-scroll p-1.5">
                  {savedPapers.length === 0 ? (
                    <p className="text-[12px] text-gray-400 px-2.5 py-3">
                      No saved papers — bookmark papers in Find first.
                    </p>
                  ) : (
                    savedPapers.slice(0, 15).map((p) => (
                      <button
                        key={p.id}
                        onClick={() => insertCitation(p)}
                        className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-blue-50 transition-colors"
                      >
                        <div className="text-[12px] font-semibold text-gray-800 leading-snug line-clamp-2">
                          {p.title}
                        </div>
                        <div className="text-[10px] text-gray-400">
                          {p.authors.split(",")[0]} · {p.year} · {styleLabel}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        <button
          onClick={insertReferences}
          className="flex items-center gap-1.5 border border-gray-200 bg-white hover:border-violet-300 text-gray-700 text-[12px] font-semibold px-3 py-1.5 rounded-lg transition-colors"
          title={`References list — ${styleLabel} (currently selected papers)`}
        >
          <ListOrdered className="w-3.5 h-3.5" /> References — {citeStyle.toUpperCase()}
        </button>

        <span className="text-[10px] text-gray-400 ml-auto hidden sm:block">
          Select text → AI acts on it · no selection → AI continues
        </span>
      </div>

      {/* AI table dialog */}
      {aiTableOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-label="AI table">
          <div className="absolute inset-0 bg-black/25" onClick={aiTableBusy ? undefined : () => setAiTableOpen(false)} />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md p-5 epi-fade-up">
            <div className="flex items-center gap-2.5 mb-3">
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center">
                <Columns3 className="w-4.5 h-4.5 text-white" />
              </span>
              <div className="flex-1">
                <h3 className="text-sm font-bold text-gray-800">AI comparison table</h3>
                <p className="text-[11px] text-gray-500">
                  Describe it — the AI researches, builds and inserts the table here
                </p>
              </div>
              {!aiTableBusy && (
                <button onClick={() => setAiTableOpen(false)} className="p-1.5 text-gray-400 hover:text-gray-600" aria-label="Close">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <textarea
              value={aiTablePrompt}
              onChange={(e) => setAiTablePrompt(e.target.value)}
              placeholder="e.g. Compare SGLT2 inhibitors vs GLP-1 agonists in heart failure: sample size, endpoint, effect size, safety"
              rows={3}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-emerald-400 resize-y mb-3"
            />
            <button
              onClick={generateAiTable}
              disabled={aiTableBusy}
              className="w-full bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:opacity-60 text-white text-sm font-bold py-2.5 rounded-xl flex items-center justify-center gap-2 transition-colors"
            >
              {aiTableBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {aiTableBusy ? "Screening sources & building…" : "Build table with AI"}
            </button>
          </div>
        </div>
      )}

      {/* canvas */}
      <div className="flex-1 overflow-y-auto epi-scroll py-8" data-tour="write-editor">
        <div
          className="bg-white shadow-sm border border-gray-200 mx-auto w-full max-w-[820px] min-h-[900px] px-12 py-10 sm:px-16 sm:py-14"
          style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
        >
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            onInput={onInput}
            onMouseUp={rememberSelection}
            onKeyUp={rememberSelection}
            onBlur={rememberSelection}
            className="epi-doc-editor min-h-[780px] outline-none text-[15.5px] leading-[1.75] text-gray-800"
            role="textbox"
            aria-multiline="true"
            aria-label="Document body"
            data-placeholder="Start writing — or use the AI bar above to draft from your research…"
          />
        </div>
      </div>
    </div>
  );
}

/* ================================= WRITE =================================== */

export function WriteView() {
  const currentDocId = useEpigenStore((s) => s.currentDocId);
  const documents = useEpigenStore((s) => s.documents);
  const [fullDoc, setFullDoc] = useState<(DocSummary & { content: string }) | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);

  useEffect(() => {
    if (!currentDocId) {
      setFullDoc(null);
      return;
    }
    let cancelled = false;
    setLoadingDoc(true);
    (async () => {
      try {
        const res = await fetch(`/api/documents/${currentDocId}`);
        const data = await res.json();
        if (!cancelled) {
          if (res.ok && data.document) setFullDoc(data.document);
          else {
            toast.error("Document not found");
            useEpigenStore.getState().setCurrentDocId(null);
          }
        }
      } finally {
        if (!cancelled) setLoadingDoc(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentDocId]);

  if (currentDocId) {
    if (loadingDoc && !fullDoc) {
      return (
        <div className="flex-1 flex items-center justify-center text-sm text-gray-400">
          <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading document…
        </div>
      );
    }
    if (fullDoc && fullDoc.id === currentDocId) return <Editor doc={fullDoc} />;
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-gray-400">
        <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading document…
      </div>
    );
  }
  return <DocsHome />;
}
