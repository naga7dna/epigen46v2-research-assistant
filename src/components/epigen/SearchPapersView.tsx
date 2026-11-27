"use client";

import { useEffect, useRef } from "react";
import { Lightbulb, Loader2, Search, Sparkles } from "lucide-react";
import { useEpigenStore } from "@/lib/store";
import { apiPost } from "@/lib/client-ai";
import { EmptyPapers, PaperCard, PapersLoading } from "./PaperList";
import { toast } from "@/hooks/use-toast";

export default function SearchPapersView() {
  const {
    papersQuery,
    setPapersQuery,
    papers,
    setPapers,
    papersLoading,
    setPapersLoading,
    papersSearched,
    setPapersSearched,
    setView,
    setBrainstormTopic,
    sidebarMode,
  } = useEpigenStore();

  const autoRan = useRef(false);

  async function runSearch(q?: string) {
    const query = (q ?? papersQuery).trim();
    if (!query) {
      toast({ title: "Enter a search query first" });
      return;
    }
    /* guests get the login gate once; accounts and chosen guests run through */
    if (!useEpigenStore.getState().user && !useEpigenStore.getState().gateDismissed) {
      useEpigenStore.getState().openLoginGate(
        "Sign in to search 460M papers — guests can continue too.",
        () => void runSearchAfter(query)
      );
      return;
    }
    await runSearchAfter(query);
  }

  async function runSearchAfter(query: string) {
    setPapersQuery(query);
    setPapersLoading(true);
    setPapers([]);
    try {
      const data = await apiPost<{ papers?: typeof papers; error?: string }>(
        "/api/papers/search",
        { query }
      );
      if (data.papers) {
        setPapers(data.papers);
        setPapersSearched(true);
      } else {
        toast({ title: "Search failed", description: data.error ?? "Try again.", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error", description: "Could not search papers.", variant: "destructive" });
    } finally {
      setPapersLoading(false);
    }
  }

  /* Auto-run ONCE on mount when arriving with a query from another view
     (mount-only deps so typing in the input never triggers a search) */
  useEffect(() => {
    if (papersQuery && !papersSearched && !papersLoading && !autoRan.current) {
      autoRan.current = true;
      void runSearch(papersQuery);
    }
  }, []);

  return (
    <div className="flex-1 overflow-y-auto epi-scroll">
      <div
        className={`${sidebarMode === "rail" ? "max-w-6xl" : "max-w-4xl"} mx-auto p-5 sm:p-7 transition-all`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h1 className="font-serif-epi text-3xl font-semibold text-gray-800">
              Search Papers
            </h1>
            <p className="text-sm text-gray-500 mt-1 leading-relaxed max-w-xl">
              Search across 460M indexed papers. Save what matters — everything you
              save flows into the Review stage and boosts your project.
            </p>
          </div>
          <span className="hidden sm:flex items-center gap-1.5 bg-blue-50 text-blue-700 text-xs font-semibold px-3 py-1.5 rounded-full">
            <Sparkles className="w-3.5 h-3.5" /> AI + Semantic Scholar
          </span>
        </div>

        {/* Search bar */}
        <div
          className="bg-white border border-gray-200 rounded-xl shadow-sm p-3 mb-5 flex flex-col sm:flex-row gap-2.5"
          data-tour="search-input"
        >
          <div className="flex-1 flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
            <Search className="w-4 h-4 text-gray-400 shrink-0" />
            <input
              value={papersQuery}
              onChange={(e) => setPapersQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  autoRan.current = true;
                  runSearch();
                }
              }}
              placeholder="Search papers — e.g. gene expression profiles of endometrium"
              className="flex-1 bg-transparent outline-none text-sm text-gray-800 min-w-0"
              aria-label="Search papers"
            />
          </div>
          <button
            onClick={() => {
              autoRan.current = true;
              runSearch();
            }}
            disabled={papersLoading}
            className="bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold px-5 py-2 rounded-lg flex items-center justify-center gap-1.5 transition-colors"
          >
            {papersLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            Search
          </button>
          <button
            onClick={() => {
              if (papersQuery.trim()) {
                setBrainstormTopic(papersQuery.trim());
                setView("brainstorm");
              }
            }}
            className="bg-white border border-[#2563EB] text-[#2563EB] hover:bg-blue-50 text-sm font-semibold px-4 py-2 rounded-lg flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            title="Brainstorm angles on this query"
          >
            <Lightbulb className="w-4 h-4" /> Brainstorm
          </button>
        </div>

        {/* Status / results */}
        {papersLoading ? (
          <PapersLoading label={`Searching academic databases for “${papersQuery}”…`} />
        ) : papers.length > 0 ? (
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold text-gray-500 uppercase tracking-wide">
                Top Research Papers
              </h2>
              <span className="text-xs text-gray-400">{papers.length} results</span>
            </div>
            <div className="space-y-3">
              {papers.map((p, i) => (
                <PaperCard key={p.id} paper={p} index={i} />
              ))}
            </div>
          </div>
        ) : papersSearched ? (
          <EmptyPapers />
        ) : (
          <EmptyPapers />
        )}
      </div>
    </div>
  );
}
