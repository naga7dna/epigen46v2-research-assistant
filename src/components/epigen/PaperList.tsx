"use client";

import { useState } from "react";
import { Bookmark, BookmarkCheck, Database, FileText, Network } from "lucide-react";
import type { Paper } from "@/lib/types";
import { useEpigenStore } from "@/lib/store";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

/* -------------------- source (origin database) badge -------------------- */

const SOURCE_STYLES: Record<string, string> = {
  PubMed: "bg-teal-50 text-teal-700 border-teal-200",
  GEO: "bg-emerald-50 text-emerald-700 border-emerald-200",
  arXiv: "bg-red-50 text-red-700 border-red-200",
  bioRxiv: "bg-orange-50 text-orange-700 border-orange-200",
  medRxiv: "bg-amber-50 text-amber-700 border-amber-200",
  "Semantic Scholar": "bg-blue-50 text-blue-700 border-blue-200",
  "Europe PMC": "bg-violet-50 text-violet-700 border-violet-200",
  OpenAlex: "bg-rose-50 text-rose-700 border-rose-200",
  DBLP: "bg-slate-50 text-slate-700 border-slate-200",
};

export function SourceBadge({ source, size = "sm" }: { source?: string; size?: "sm" | "xs" }) {
  if (!source) return null;
  const style = SOURCE_STYLES[source] ?? "bg-gray-50 text-gray-600 border-gray-200";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 border rounded font-bold uppercase tracking-wide",
        style,
        size === "sm" ? "text-[9px] px-1.5 py-0.5" : "text-[8px] px-1 py-px"
      )}
      title={`Paper sourced from ${source}`}
    >
      <Database className={size === "sm" ? "w-2.5 h-2.5" : "w-2 h-2"} />
      {source}
    </span>
  );
}

export function PaperCard({ paper, index }: { paper: Paper; index: number }) {
  const savedPapers = useEpigenStore((s) => s.savedPapers);
  const setProject = useEpigenStore((s) => s.setProject);
  const setSavedPapers = useEpigenStore((s) => s.setSavedPapers);
  const setRelatedSeed = useEpigenStore((s) => s.setRelatedSeed);
  const setView = useEpigenStore((s) => s.setView);
  const [saving, setSaving] = useState(false);

  const isSaved = savedPapers.some((p) => p.title === paper.title);

  async function toggleSave() {
    if (isSaved) {
      /* un-save */
      try {
        const existing = savedPapers.find((p) => p.title === paper.title);
        const res = await fetch(`/api/project?id=${existing?.id}`, { method: "DELETE" });
        const data = await res.json();
        const refreshed = await fetch("/api/project").then((r) => r.json());
        if (refreshed.project) setProject(refreshed.project);
        if (refreshed.savedPapers) setSavedPapers(refreshed.savedPapers);
        toast({ title: "Removed from project" });
        void data;
      } catch {
        toast({ title: "Could not remove", variant: "destructive" });
      }
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(paper),
      });
      const data = await res.json();
      if (data.ok) {
        const refreshed = await fetch("/api/project").then((r) => r.json());
        if (refreshed.project) setProject(refreshed.project);
        if (refreshed.savedPapers) setSavedPapers(refreshed.savedPapers);
        toast({ title: "Saved to project", description: "Available in the Review stage." });
      }
    } catch {
      toast({ title: "Could not save paper", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  function findRelated() {
    setRelatedSeed({ title: paper.title, abstract: paper.abstract });
    setView("related-papers");
  }

  return (
    <div
      className="epi-fade-up bg-white border border-gray-200 rounded-xl p-4 shadow-sm hover:border-blue-200 transition-colors"
      style={{ animationDelay: `${Math.min(index * 0.04, 0.4)}s` }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="text-sm font-bold text-gray-300 mt-0.5 w-6 shrink-0">
            {String(index + 1).padStart(2, "0")}
          </span>
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold text-gray-800 leading-snug">
              {paper.title}
              {paper.isNew && (
                <span className="ml-2 text-[9px] font-bold text-blue-600 border border-blue-200 rounded px-1.5 py-0.5 uppercase tracking-wide align-middle">
                  New
                </span>
              )}
            </h3>
            <p className="text-xs text-gray-500 mt-1.5">
              {paper.authors} · <span className="font-medium text-gray-600">{paper.year}</span>
              {paper.journal ? ` · ${paper.journal}` : ""}
            </p>
            <div className="flex items-center gap-2 mt-2 flex-wrap">
              {paper.openAccess && (
                <span className="bg-green-100 text-green-700 text-[9px] font-bold px-2 py-0.5 rounded uppercase tracking-wide">
                  Open Access
                </span>
              )}
              <SourceBadge source={paper.source} />
              <span className="text-xs text-gray-500">
                <span className="font-bold text-gray-700">{paper.citationCount}</span> citations
              </span>
            </div>
            {paper.abstract && (
              <p className="text-xs text-gray-500 leading-relaxed mt-2 line-clamp-2">
                {paper.abstract}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1.5 shrink-0">
          <button
            onClick={toggleSave}
            disabled={saving}
            className={cn(
              "p-2 rounded-lg border transition-colors",
              isSaved
                ? "bg-green-50 border-green-200 text-green-600"
                : "bg-white border-gray-200 text-gray-400 hover:text-[#2563EB] hover:border-blue-200"
            )}
            aria-label={isSaved ? "Remove from project" : "Save to project"}
            title={isSaved ? "Remove from project" : "Save to project"}
          >
            {isSaved ? (
              <BookmarkCheck className="w-4 h-4" />
            ) : (
              <Bookmark className="w-4 h-4" />
            )}
          </button>
          <button
            onClick={findRelated}
            className="p-2 rounded-lg border border-gray-200 bg-white text-gray-400 hover:text-[#2563EB] hover:border-blue-200 transition-colors"
            aria-label="Find related papers"
            title="Find related papers"
          >
            <Network className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function PapersLoading({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 bg-white rounded-xl border border-gray-200">
      <div className="flex items-center gap-1.5 mb-4">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="w-2.5 h-2.5 rounded-full bg-[#2563EB] epi-dot"
            style={{ animationDelay: `${i * 0.2}s` }}
          />
        ))}
      </div>
      <p className="text-sm font-medium text-gray-600">{label}</p>
      <p className="text-xs text-gray-400 mt-1">Results will be saved to Nagaraj&apos;s project</p>
      <div className="mt-6 w-full max-w-xl space-y-3 px-6">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="animate-pulse flex gap-3">
            <div className="w-6 h-4 bg-gray-100 rounded" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 bg-gray-100 rounded w-full" />
              <div className="h-3 bg-gray-100 rounded w-2/3" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function EmptyPapers({ icon }: { icon?: "search" | "network" }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 bg-white rounded-xl border border-dashed border-gray-300 text-center px-6">
      {icon === "network" ? (
        <Network className="w-10 h-10 text-gray-300 mb-3" />
      ) : (
        <FileText className="w-10 h-10 text-gray-300 mb-3" />
      )}
      <p className="text-base font-medium text-gray-600">No results yet</p>
      <p className="text-sm text-gray-400 mt-1 max-w-sm">
        Run a search to populate this list — papers you save here flow into the
        Review stage automatically.
      </p>
    </div>
  );
}
