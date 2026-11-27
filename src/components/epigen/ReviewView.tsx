"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Bookmark,
  BookMarked,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  FileText,
  HelpCircle,
  Loader2,
  NotebookPen,
  Pencil,
  Plus,
  Quote,
  Save,
  Sparkles,
  StickyNote,
  Trash2,
  Wand2,
  X,
  XCircle,
} from "lucide-react";
import { useEpigenStore } from "@/lib/store";
import { apiPost } from "@/lib/client-ai";
import { findPaperByTitle } from "@/lib/pipeline-engine";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { SourceBadge } from "./PaperList";
import type { NoteItem, Paper, PaperAnalysis, ScreenDecision } from "@/lib/types";

/* =============================== helpers ================================== */

type Screen = "included" | "excluded" | "maybe" | null;

const COLUMNS: { key: Screen; label: string; color: string; dot: string }[] = [
  { key: null, label: "Unscreened", color: "text-gray-600", dot: "bg-gray-300" },
  { key: "included", label: "Included", color: "text-green-700", dot: "bg-green-500" },
  { key: "maybe", label: "Maybe", color: "text-amber-700", dot: "bg-amber-400" },
  { key: "excluded", label: "Excluded", color: "text-red-700", dot: "bg-red-400" },
];

function kindBadge(kind: string): { label: string; cls: string } {
  switch (kind) {
    case "analysis":
      return { label: "AI Analysis", cls: "bg-blue-100 text-blue-700" };
    case "brainstorm":
      return { label: "Brainstorm", cls: "bg-amber-100 text-amber-700" };
    case "outline":
      return { label: "Outline", cls: "bg-sky-100 text-sky-700" };
    case "paper-note":
      return { label: "Paper note", cls: "bg-violet-100 text-violet-700" };
    default:
      return { label: "Note", cls: "bg-gray-100 text-gray-600" };
  }
}

/* ============================ paper analysis =============================== */

function AnalysisPanel({ paper, onClose }: { paper: Paper; onClose: () => void }) {
  const [loading, setLoading] = useState(false);
  const [analysis, setAnalysis] = useState<PaperAnalysis | null>(null);
  const refreshProject = useEpigenStore((s) => s.refreshProject);

  useEffect(() => {
    setAnalysis(null);
  }, [paper.id]);

  async function analyze() {
    setLoading(true);
    try {
      const data = await apiPost<PaperAnalysis & { error?: string }>("/api/review/analyze", {
        title: paper.title,
        abstract: paper.abstract ?? "",
      });
      if (data.error) {
        toast.error(data.error);
      } else {
        setAnalysis(data);
      }
    } catch {
      toast.error("Analysis failed");
    } finally {
      setLoading(false);
    }
  }

  async function saveAsNote() {
    if (!analysis) return;
    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `Analysis — ${paper.title.slice(0, 90)}`,
          kind: "analysis",
          content: [
            `Summary: ${analysis.summary}`,
            analysis.methods ? `Methods: ${analysis.methods}` : "",
            `Key findings:\n- ${(analysis.keyFindings ?? []).join("\n- ")}`,
            `Quotes:\n- ${(analysis.quotes ?? []).join("\n- ")}`,
          ]
            .filter(Boolean)
            .join("\n\n"),
        }),
      });
      if (!res.ok) throw new Error();
      toast.success("Saved to Notes");
      refreshProject();
    } catch {
      toast.error("Could not save note");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-label="Paper analysis">
      <div className="absolute inset-0 bg-black/20" onClick={onClose} />
      <div className="relative w-full max-w-lg bg-white shadow-2xl flex flex-col h-full">
        <div className="flex items-start gap-3 px-5 py-4 border-b border-gray-200">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <span className="bg-violet-100 text-violet-700 text-[10px] font-bold px-2 py-0.5 rounded uppercase">
                Paper analysis
              </span>
              {paper.source && <SourceBadge source={paper.source} size="xs" />}
            </div>
            <h3 className="text-sm font-bold text-gray-800 leading-snug">{paper.title}</h3>
            <p className="text-xs text-gray-400 mt-1">
              {paper.authors} · {paper.year} · {paper.citationCount} citations
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg"
            aria-label="Close analysis"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto epi-scroll p-5 space-y-4">
          {paper.abstract && (
            <div>
              <h4 className="text-[11px] font-bold text-gray-400 uppercase tracking-wide mb-1.5">
                Abstract
              </h4>
              <p className="text-[13px] text-gray-600 leading-relaxed bg-gray-50 border border-gray-100 rounded-lg p-3">
                {paper.abstract}
              </p>
            </div>
          )}

          {!analysis ? (
            <div className="py-8 text-center">
              <button
                onClick={analyze}
                disabled={loading}
                className="inline-flex items-center gap-2 bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-700 hover:to-blue-700 text-white text-sm font-semibold px-5 py-2.5 rounded-xl transition-all shadow-sm"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                {loading ? "Reading the paper…" : "AI analyze this paper"}
              </button>
              <p className="text-xs text-gray-400 mt-3">
                Summary · key findings · quotable lines · methods
              </p>
            </div>
          ) : (
            <div className="space-y-4 epi-fade-up">
              <div>
                <h4 className="text-[11px] font-bold text-gray-400 uppercase tracking-wide mb-1.5">
                  Summary
                </h4>
                <p className="text-[13px] text-gray-700 leading-relaxed">{analysis.summary}</p>
              </div>
              {analysis.methods && (
                <div>
                  <h4 className="text-[11px] font-bold text-gray-400 uppercase tracking-wide mb-1.5">
                    Methods
                  </h4>
                  <p className="text-[13px] text-gray-600 leading-relaxed">{analysis.methods}</p>
                </div>
              )}
              {analysis.keyFindings.length > 0 && (
                <div>
                  <h4 className="text-[11px] font-bold text-gray-400 uppercase tracking-wide mb-1.5">
                    Key findings
                  </h4>
                  <ul className="space-y-1.5">
                    {analysis.keyFindings.map((f, i) => (
                      <li key={i} className="text-[13px] text-gray-700 flex items-start gap-2">
                        <span className="w-4 h-4 rounded-full bg-violet-100 text-violet-700 text-[9px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                          {i + 1}
                        </span>
                        {f}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {analysis.quotes.length > 0 && (
                <div>
                  <h4 className="text-[11px] font-bold text-gray-400 uppercase tracking-wide mb-1.5">
                    Worth quoting
                  </h4>
                  <div className="space-y-1.5">
                    {analysis.quotes.map((q, i) => (
                      <p
                        key={i}
                        className="text-[13px] text-gray-600 italic border-l-2 border-violet-300 pl-3 flex items-start gap-1.5"
                      >
                        <Quote className="w-3 h-3 text-violet-300 shrink-0 mt-1" />
                        {q}
                      </p>
                    ))}
                  </div>
                </div>
              )}
              <button
                onClick={saveAsNote}
                className="w-full flex items-center justify-center gap-2 border border-violet-200 text-violet-700 hover:bg-violet-50 text-sm font-semibold py-2.5 rounded-xl transition-colors"
              >
                <Save className="w-4 h-4" /> Save analysis to Notes
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ======================= generate → write bridge (R1) ====================== */

function GenerateFromReview({
  initialPapers,
  onClose,
}: {
  initialPapers: Paper[];
  onClose: () => void;
}) {
  const topic = useEpigenStore((s) => s.topic);
  const savedPapers = useEpigenStore((s) => s.savedPapers);
  const compareTable = useEpigenStore((s) => s.compareTable);
  const outline = useEpigenStore((s) => s.outline);
  const upsertDocument = useEpigenStore((s) => s.upsertDocument);
  const openDocument = useEpigenStore((s) => s.openDocument);

  const [draftTopic, setDraftTopic] = useState(topic || (initialPapers[0]?.title ?? "").slice(0, 80));
  const [instructions, setInstructions] = useState("");
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<"all" | "included" | "maybe" | "excluded" | "unscreened">("all");
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(initialPapers.map((p) => p.id))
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

  function toggle(id: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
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
      const data = await apiPost<{
        html?: string;
        documentId?: string;
        title?: string;
        error?: string;
      }>("/api/write/draft", {
        topic: draftTopic.trim(),
        instructions: instructions.trim() || undefined,
        type,
        papers: selectedPapers,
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
        toast.success(
          type === "paper" ? "Research paper ready in Write" : "Draft ready in Write"
        );
        onClose();
        openDocument(data.documentId);
      }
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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-label="Generate for Write">
      <div className="absolute inset-0 bg-black/25" onClick={loading ? undefined : onClose} />
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-2xl p-5 epi-fade-up max-h-[92vh] overflow-y-auto epi-scroll">
        <div className="flex items-center gap-2.5 mb-4">
          <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-500 to-blue-600 flex items-center justify-center">
            <Wand2 className="w-4.5 h-4.5 text-white" />
          </span>
          <div className="flex-1">
            <h3 className="text-sm font-bold text-gray-800">Review → Write</h3>
            <p className="text-[11px] text-gray-500">
              Pick the papers to carry into Write — every subcategory is here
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
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-violet-400 mb-3"
        />
        <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wide mb-1.5">
          Instructions (optional)
        </label>
        <textarea
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder="e.g. Focus on clinical trials, include a methods section…"
          rows={2}
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-violet-400 resize-y mb-3"
        />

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
                  tab === t.key ? "bg-violet-100 text-violet-700" : "text-gray-500 hover:bg-gray-100"
                )}
              >
                {t.label}
                <span className="ml-1 text-gray-400">{t.count}</span>
              </button>
            ))}
          </div>
          <div className="max-h-56 overflow-y-auto epi-scroll">
            {papers.length === 0 ? (
              <p className="text-[12px] text-gray-400 px-3 py-6 text-center">No papers in this group.</p>
            ) : (
              papers.map((p) => {
                const on = selected.has(p.id);
                return (
                  <button
                    key={p.id}
                    onClick={() => toggle(p.id)}
                    className={cn(
                      "w-full text-left flex items-start gap-2.5 px-3 py-2 border-b border-gray-50 last:border-0 transition-colors",
                      on ? "bg-violet-50/70" : "hover:bg-gray-50"
                    )}
                  >
                    <span
                      className={cn(
                        "w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 mt-0.5",
                        on ? "bg-violet-500 border-violet-500" : "border-gray-300 bg-white"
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
            <b className="text-violet-700">{selected.size} selected</b> — the AI will cite exactly these papers
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <button
            onClick={() => generate("literature")}
            disabled={loading}
            className="flex-1 bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-sm font-bold py-2.5 rounded-xl flex items-center justify-center gap-2 transition-colors"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
            Literature review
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
          Both open in Write as fully editable documents.
        </p>
      </div>
    </div>
  );
}

/* ============================ screening board ============================== */

function PaperCard({
  paper,
  onSetScreen,
  onAnalyze,
  onDelete,
  aiDecision,
}: {
  paper: Paper;
  onSetScreen: (s: Screen) => void;
  onAnalyze: () => void;
  onDelete: () => void;
  aiDecision?: ScreenDecision;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
      <h4 className="text-[12.5px] font-semibold text-gray-800 leading-snug">{paper.title}</h4>
      <p className="text-[11px] text-gray-400 mt-1 truncate">
        {paper.authors} · {paper.year} · {paper.citationCount} cites
      </p>
      <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
        {paper.source && <SourceBadge source={paper.source} size="xs" />}
        {aiDecision && (
          <span
            className={cn(
              "text-[9px] font-bold px-1.5 py-0.5 rounded flex items-center gap-0.5",
              aiDecision.decision === "included"
                ? "bg-green-100 text-green-700"
                : aiDecision.decision === "maybe"
                  ? "bg-amber-100 text-amber-700"
                  : "bg-red-100 text-red-700"
            )}
            title={aiDecision.rationale}
          >
            <Brain className="w-2.5 h-2.5" /> AI: {aiDecision.decision} ({aiDecision.confidence}%)
          </span>
        )}
      </div>

      {paper.abstract && (
        <>
          <button
            onClick={() => setExpanded((e) => !e)}
            className="mt-2 text-[11px] font-semibold text-[#2563EB] hover:underline flex items-center gap-1"
          >
            {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            {expanded ? "Hide abstract" : "Abstract"}
          </button>
          {expanded && (
            <p className="text-[11.5px] text-gray-500 leading-relaxed mt-1.5 bg-gray-50 rounded-lg p-2">
              {paper.abstract.slice(0, 600)}
              {paper.abstract.length > 600 ? "…" : ""}
            </p>
          )}
        </>
      )}

      <div className="flex items-center gap-1 mt-2.5">
        <button
          onClick={() => onSetScreen(paper.screenStatus === "included" ? null : "included")}
          title="Include"
          aria-label="Include paper"
          className={cn(
            "flex-1 h-7 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-colors",
            paper.screenStatus === "included"
              ? "bg-green-500 text-white"
              : "bg-green-50 text-green-700 hover:bg-green-100"
          )}
        >
          <Check className="w-3.5 h-3.5" /> In
        </button>
        <button
          onClick={() => onSetScreen(paper.screenStatus === "maybe" ? null : "maybe")}
          title="Maybe"
          aria-label="Mark as maybe"
          className={cn(
            "flex-1 h-7 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-colors",
            paper.screenStatus === "maybe"
              ? "bg-amber-400 text-white"
              : "bg-amber-50 text-amber-700 hover:bg-amber-100"
          )}
        >
          <HelpCircle className="w-3.5 h-3.5" /> Maybe
        </button>
        <button
          onClick={() => onSetScreen(paper.screenStatus === "excluded" ? null : "excluded")}
          title="Exclude"
          aria-label="Exclude paper"
          className={cn(
            "flex-1 h-7 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-colors",
            paper.screenStatus === "excluded"
              ? "bg-red-500 text-white"
              : "bg-red-50 text-red-700 hover:bg-red-100"
          )}
        >
          <XCircle className="w-3.5 h-3.5" /> Out
        </button>
        <button
          onClick={onAnalyze}
          title="AI analysis"
          aria-label="AI analysis"
          className="w-7 h-7 rounded-lg bg-violet-50 text-violet-600 hover:bg-violet-100 flex items-center justify-center transition-colors shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={onDelete}
          title="Delete from Review"
          aria-label="Delete paper from Review"
          className="w-7 h-7 rounded-lg bg-red-50 text-red-500 hover:bg-red-100 flex items-center justify-center transition-colors shrink-0"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

function ScreeningTab() {
  const savedPapers = useEpigenStore((s) => s.savedPapers);
  const setSavedPaperScreen = useEpigenStore((s) => s.setSavedPaperScreen);
  const removeSavedPaper = useEpigenStore((s) => s.removeSavedPaper);
  const refreshProject = useEpigenStore((s) => s.refreshProject);
  const topic = useEpigenStore((s) => s.topic);
  const setView = useEpigenStore((s) => s.setView);
  const goToSearch = useEpigenStore((s) => s.goToSearch);

  const [criteria, setCriteria] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiDecisions, setAiDecisions] = useState<ScreenDecision[] | null>(null);
  const [aiReviewOpen, setAiReviewOpen] = useState(false);
  const [analysisPaper, setAnalysisPaper] = useState<Paper | null>(null);
  const [genOpen, setGenOpen] = useState(false);

  /* AI titles can come back with echoed metadata — match fuzzily */
  function decisionFor(paper: Paper): ScreenDecision | undefined {
    if (!aiDecisions) return undefined;
    return aiDecisions.find((d) => findPaperByTitle(d.title, [paper]));
  }

  const screened = savedPapers.filter((p) => p.screenStatus).length;
  const included = savedPapers.filter((p) => p.screenStatus === "included").length;
  const progress = savedPapers.length ? Math.round((screened / savedPapers.length) * 100) : 0;

  async function setScreen(paper: Paper, status: Screen) {
    setSavedPaperScreen(paper.id, status);
    try {
      await fetch("/api/papers/screen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paperId: paper.id, screenStatus: status }),
      });
    } catch {
      /* optimistic update stays */
    }
  }

  /* permanently remove a saved paper from the project (any column) */
  async function deletePaper(paper: Paper) {
    if (!confirm(`Remove “${paper.title.slice(0, 80)}” from your project?`)) return;
    removeSavedPaper(paper.id);
    try {
      const res = await fetch(`/api/project?id=${encodeURIComponent(paper.id)}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      const data = await res.json();
      useEpigenStore.getState().setProject({
        ...useEpigenStore.getState().project,
        paperCount: data.paperCount ?? 0,
      });
      toast.success("Paper removed from Review");
    } catch {
      toast.error("Could not remove the paper");
      refreshProject();
    }
  }

  async function runAIScreen() {
    if (!criteria.trim()) {
      toast.error("Describe your inclusion criteria first");
      return;
    }
    if (savedPapers.length === 0) {
      toast.error("Save some papers in Find first");
      return;
    }
    setAiLoading(true);
    setAiDecisions(null);
    try {
      const data = await apiPost<{ decisions?: ScreenDecision[]; error?: string }>(
        "/api/review/screen",
        {
          criteria: criteria.trim(),
          papers: savedPapers.slice(0, 20).map((p) => ({
            title: p.title,
            authors: p.authors,
            year: p.year,
            journal: p.journal,
            abstract: p.abstract,
          })),
        }
      );
      if (data.error || !data.decisions?.length) {
        toast.error(data.error ?? "AI screening failed");
        return;
      }
      setAiDecisions(data.decisions);
      setAiReviewOpen(true);
      toast.success(`${data.decisions.length} papers screened by AI — review the suggestions`);
    } catch {
      toast.error("AI screening failed");
    } finally {
      setAiLoading(false);
    }
  }

  async function applyAllAIDecisions() {
    if (!aiDecisions) return;
    let applied = 0;
    for (const p of savedPapers) {
      const d = decisionFor(p);
      if (d) {
        await setScreen(p, d.decision);
        applied++;
      }
    }
    setAiReviewOpen(false);
    toast.success(`Applied ${applied} AI screening decisions`);
  }

  return (
    <>
      {/* stats + progress */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm mb-4">
        <div className="flex items-center justify-between mb-2 gap-3 flex-wrap">
          <div className="flex items-center gap-4 text-sm">
            <span className="font-semibold text-gray-700">
              {screened}/{savedPapers.length} screened
            </span>
            <span className="text-green-600 font-bold">✓ {included} included</span>
            <span className="text-amber-600 font-bold">? {savedPapers.filter((p) => p.screenStatus === "maybe").length} maybe</span>
            <span className="text-red-500 font-bold">✗ {savedPapers.filter((p) => p.screenStatus === "excluded").length} excluded</span>
          </div>
          {savedPapers.length > 0 && (
            <button
              onClick={() => setGenOpen(true)}
              className="text-xs font-semibold text-violet-700 hover:text-violet-800 bg-violet-50 hover:bg-violet-100 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5"
              title="Pick papers and generate a document in Write"
            >
              <Wand2 className="w-3.5 h-3.5" /> Generate — pick papers
              {included > 0 ? ` (${included} included)` : ""}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-violet-500 to-blue-500 rounded-full transition-all duration-500"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      {/* AI screening */}
      <div
        className="bg-gradient-to-r from-violet-50 to-blue-50 border border-violet-100 rounded-xl p-4 shadow-sm mb-4"
        data-tour="screen-criteria"
      >
        <div className="flex items-center gap-2 mb-2">
          <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-violet-500 to-blue-500 flex items-center justify-center">
            <Brain className="w-4 h-4 text-white" />
          </span>
          <div className="flex-1">
            <h3 className="text-sm font-bold text-gray-800">AI screening</h3>
            <p className="text-[11px] text-gray-500">
              Describe your inclusion criteria — the AI judges every paper with a rationale
            </p>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={criteria}
            onChange={(e) => setCriteria(e.target.value)}
            placeholder={
              topic
                ? `e.g. Studies on ${topic} with human samples and clinical endpoints`
                : "e.g. Peer-reviewed studies with human cohorts, n > 50, published after 2015"
            }
            className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-violet-400 bg-white"
          />
          <button
            onClick={runAIScreen}
            disabled={aiLoading || savedPapers.length === 0}
            data-tour="ai-screen"
            aria-label="Run AI screening"
            className="bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-sm font-semibold px-4 py-2 rounded-lg flex items-center justify-center gap-1.5 transition-colors shrink-0"
          >
            {aiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {aiLoading ? "Screening…" : `Screen ${Math.min(savedPapers.length, 20)} papers`}
          </button>
        </div>

        {aiDecisions && !aiReviewOpen && (
          <button
            onClick={() => setAiReviewOpen(true)}
            className="mt-2.5 text-xs font-semibold text-violet-700 hover:underline flex items-center gap-1"
          >
            <Brain className="w-3.5 h-3.5" /> Review {aiDecisions.length} AI suggestions
          </button>
        )}

        {aiDecisions && aiReviewOpen && (
          <div className="mt-3 bg-white border border-violet-100 rounded-xl p-3 epi-fade-up">
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs font-bold text-gray-700 uppercase tracking-wide">
                AI suggestions — review before applying
              </h4>
              <div className="flex items-center gap-2">
                <button
                  onClick={applyAllAIDecisions}
                  className="text-[11px] font-bold bg-violet-600 hover:bg-violet-700 text-white px-3 py-1.5 rounded-lg transition-colors"
                >
                  Apply all
                </button>
                <button
                  onClick={() => setAiReviewOpen(false)}
                  className="text-[11px] font-semibold text-gray-500 hover:text-gray-700"
                >
                  Hide
                </button>
              </div>
            </div>
            <div className="max-h-56 overflow-y-auto epi-scroll space-y-1.5">
              {(aiDecisions ?? []).map((d) => (
                <div key={d.title} className="flex items-start gap-2.5 border border-gray-100 rounded-lg p-2">
                  <span
                    className={cn(
                      "text-[9px] font-bold px-1.5 py-0.5 rounded uppercase shrink-0 mt-0.5",
                      d.decision === "included"
                        ? "bg-green-100 text-green-700"
                        : d.decision === "maybe"
                          ? "bg-amber-100 text-amber-700"
                          : "bg-red-100 text-red-700"
                    )}
                  >
                    {d.decision} {d.confidence}%
                  </span>
                  <div className="min-w-0">
                    <p className="text-[12px] font-semibold text-gray-800 leading-snug">{d.title}</p>
                    <p className="text-[11px] text-gray-500 mt-0.5">{d.rationale}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* board */}
      {savedPapers.length === 0 ? (
        <div className="bg-white border border-dashed border-gray-300 rounded-xl py-12 text-center px-6">
          <Bookmark className="w-10 h-10 text-gray-300 mb-3 mx-auto" />
          <p className="text-base font-medium text-gray-600">Nothing saved yet</p>
          <p className="text-sm text-gray-400 mt-1 max-w-md mx-auto">
            Bookmark papers in Search Papers or Related Papers — they land here for screening.
          </p>
          <button
            onClick={() => (topic ? goToSearch(topic) : setView("search-papers"))}
            className="mt-4 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors inline-flex items-center gap-1.5"
          >
            <FileText className="w-4 h-4" /> Find papers
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {COLUMNS.map((col) => {
            const list = savedPapers.filter((p) => (p.screenStatus ?? null) === col.key);
            return (
              <div key={String(col.key)} className="bg-gray-50/70 border border-gray-200 rounded-xl p-2.5 min-w-0">
                <div className="flex items-center gap-2 px-1 pb-2">
                  <span className={cn("w-2 h-2 rounded-full", col.dot)} />
                  <span className={cn("text-xs font-bold", col.color)}>{col.label}</span>
                  <span className="text-[10px] font-semibold text-gray-400 ml-auto">{list.length}</span>
                </div>
                <div className="space-y-2 max-h-[62vh] overflow-y-auto epi-scroll pr-0.5">
                  {list.length === 0 ? (
                    <p className="text-[11px] text-gray-400 text-center py-6">Empty</p>
                  ) : (
                    list.map((p) => (
                      <PaperCard
                        key={p.id}
                        paper={p}
                        aiDecision={decisionFor(p)}
                        onSetScreen={(s) => setScreen(p, s)}
                        onAnalyze={() => setAnalysisPaper(p)}
                        onDelete={() => deletePaper(p)}
                      />
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {analysisPaper && (
        <AnalysisPanel paper={analysisPaper} onClose={() => setAnalysisPaper(null)} />
      )}

      {genOpen && (
        <GenerateFromReview
          initialPapers={savedPapers.filter((p) => p.screenStatus === "included")}
          onClose={() => setGenOpen(false)}
        />
      )}
    </>
  );
}

/* ================================ notes =================================== */

function NotesTab() {
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ title: string; content: string }>({ title: "", content: "" });
  const [creating, setCreating] = useState(false);
  const refreshProject = useEpigenStore((s) => s.refreshProject);

  async function load() {
    try {
      const res = await fetch("/api/notes");
      const data = await res.json();
      setNotes(data.notes ?? []);
    } catch {
      /* offline */
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
     
  }, []);

  async function createNote() {
    if (!draft.title.trim()) {
      toast.error("Give the note a title");
      return;
    }
    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: draft.title, content: draft.content, kind: "note" }),
      });
      if (!res.ok) throw new Error();
      setDraft({ title: "", content: "" });
      setCreating(false);
      await load();
      refreshProject();
      toast.success("Note created");
    } catch {
      toast.error("Could not create note");
    }
  }

  async function saveNote(n: NoteItem) {
    try {
      const res = await fetch("/api/notes", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: n.id, title: n.title, content: n.content }),
      });
      if (!res.ok) throw new Error();
      setEditingId(null);
      refreshProject();
      toast.success("Note saved");
    } catch {
      toast.error("Could not save note");
    }
  }

  async function deleteNote(id: string) {
    try {
      await fetch(`/api/notes?id=${id}`, { method: "DELETE" });
      setNotes((ns) => ns.filter((n) => n.id !== id));
      refreshProject();
    } catch {
      toast.error("Could not delete note");
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs text-gray-500">
          Everything you saved from Topic Map analyses, Brainstorm ideas, AI paper analyses and
          your own notes.
        </p>
        <button
          onClick={() => setCreating(true)}
          className="text-xs font-semibold text-[#2563EB] hover:bg-blue-50 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1 shrink-0"
        >
          <Plus className="w-3.5 h-3.5" /> New note
        </button>
      </div>

      {creating && (
        <div className="bg-white border border-blue-200 rounded-xl p-4 shadow-sm mb-3 epi-fade-up">
          <input
            value={draft.title}
            onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
            placeholder="Note title"
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none focus:border-blue-400 mb-2"
          />
          <textarea
            value={draft.content}
            onChange={(e) => setDraft((d) => ({ ...d, content: e.target.value }))}
            placeholder="Write your note…"
            rows={3}
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-400 mb-2 resize-y"
          />
          <div className="flex gap-2 justify-end">
            <button
              onClick={() => setCreating(false)}
              className="text-xs font-semibold text-gray-500 hover:text-gray-700 px-3 py-1.5"
            >
              Cancel
            </button>
            <button
              onClick={createNote}
              className="text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white px-4 py-1.5 rounded-lg transition-colors"
            >
              Save note
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="py-14 text-center text-sm text-gray-400">Loading notes…</div>
      ) : notes.length === 0 ? (
        <div className="bg-white border border-dashed border-gray-300 rounded-xl py-12 text-center px-6">
          <StickyNote className="w-10 h-10 text-gray-300 mb-3 mx-auto" />
          <p className="text-base font-medium text-gray-600">No notes yet</p>
          <p className="text-sm text-gray-400 mt-1">
            Save AI analyses from papers, brainstorm ideas, or create your own note.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {notes.map((n) => {
            const badge = kindBadge(n.kind);
            const editing = editingId === n.id;
            return (
              <div key={n.id} className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <span className={cn("text-[9px] font-bold px-2 py-0.5 rounded uppercase", badge.cls)}>
                      {badge.label}
                    </span>
                    {editing ? (
                      <input
                        value={n.title}
                        onChange={(e) =>
                          setNotes((ns) =>
                            ns.map((x) => (x.id === n.id ? { ...x, title: e.target.value } : x))
                          )
                        }
                        className="flex-1 min-w-[180px] border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm font-semibold focus:outline-none focus:border-blue-400"
                      />
                    ) : (
                      <h4 className="text-sm font-semibold text-gray-800 leading-snug">{n.title}</h4>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {editing ? (
                      <button
                        onClick={() => saveNote(n)}
                        className="p-1.5 text-green-600 hover:bg-green-50 rounded-lg"
                        title="Save"
                        aria-label="Save note"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        onClick={() => setEditingId(n.id)}
                        className="p-1.5 text-gray-400 hover:text-[#2563EB] hover:bg-blue-50 rounded-lg"
                        title="Edit"
                        aria-label="Edit note"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      onClick={() => deleteNote(n.id)}
                      className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg"
                      title="Delete"
                      aria-label="Delete note"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                {editing ? (
                  <textarea
                    value={n.content}
                    onChange={(e) =>
                      setNotes((ns) =>
                        ns.map((x) => (x.id === n.id ? { ...x, content: e.target.value } : x))
                      )
                    }
                    rows={Math.min(10, Math.max(3, Math.ceil(n.content.length / 90)))}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-[13px] focus:outline-none focus:border-blue-400 resize-y"
                  />
                ) : (
                  <p className="text-[13px] text-gray-600 leading-relaxed whitespace-pre-wrap">
                    {n.content.length > 420 ? `${n.content.slice(0, 420)}…` : n.content}
                  </p>
                )}
                <p className="text-[10px] text-gray-300 mt-2">
                  {new Date(n.createdAt).toLocaleString()}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* =============================== REVIEW ================================== */

export function ReviewView() {
  const sidebarMode = useEpigenStore((s) => s.sidebarMode);
  const [tab, setTab] = useState<"screening" | "notes">("screening");

  return (
    <div className="flex-1 overflow-y-auto epi-scroll">
      <div
        className={`${sidebarMode === "rail" ? "max-w-[1800px]" : "max-w-6xl"} mx-auto p-5 sm:p-7 transition-all`}
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="bg-violet-100 text-violet-700 w-9 h-9 rounded-xl flex items-center justify-center">
                <ClipboardList className="w-5 h-5" />
              </span>
              <h1 className="font-serif-epi text-3xl font-semibold text-gray-800">Review</h1>
              <span className="bg-violet-100 text-violet-600 text-[10px] font-bold px-2.5 py-1 rounded uppercase tracking-wide mt-1">
                Stage 2 of 3
              </span>
            </div>
            <p className="text-sm text-gray-500 mt-2 leading-relaxed max-w-xl">
              Screen your saved papers with AI assistance, analyze each study, and keep all
              notes in one place — then carry the evidence into Write.
            </p>
          </div>
          {/* tabs */}
          <div className="flex bg-gray-100 rounded-xl p-1 shrink-0">
            {(
              [
                { key: "screening", label: "Screening", icon: ClipboardList },
                { key: "notes", label: "Notes", icon: NotebookPen },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={cn(
                  "px-4 py-2 rounded-lg text-[13px] font-semibold flex items-center gap-1.5 transition-colors",
                  tab === t.key ? "bg-white text-violet-700 shadow-sm" : "text-gray-500 hover:text-gray-700"
                )}
              >
                <t.icon className="w-4 h-4" />
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {tab === "screening" ? <ScreeningTab /> : <NotesTab />}
      </div>
    </div>
  );
}
