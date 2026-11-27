"use client";

import { useEffect, useRef } from "react";
import { Loader2, Network, Search } from "lucide-react";
import { useEpigenStore } from "@/lib/store";
import { apiPost } from "@/lib/client-ai";
import { EmptyPapers, PaperCard, PapersLoading } from "./PaperList";
import { toast } from "@/hooks/use-toast";

export default function RelatedPapersView() {
  const {
    relatedSeed,
    relatedPapers,
    setRelatedPapers,
    relatedLoading,
    setRelatedLoading,
    goToSearch,
    sidebarMode,
  } = useEpigenStore();

  const autoRan = useRef(false);

  async function findRelated(seed: { title: string; abstract?: string }) {
    setRelatedLoading(true);
    setRelatedPapers([]);
    try {
      const data = await apiPost<{ papers?: typeof relatedPapers; error?: string }>(
        "/api/papers/related",
        seed
      );
      if (data.papers) setRelatedPapers(data.papers);
      else toast({ title: "Could not find related papers", variant: "destructive" });
    } catch {
      toast({ title: "Network error", variant: "destructive" });
    } finally {
      setRelatedLoading(false);
    }
  }

  useEffect(() => {
    if (relatedSeed && !autoRan.current) {
      autoRan.current = true;
      void findRelated(relatedSeed);
    }
     
  }, [relatedSeed]);

  return (
    <div className="flex-1 overflow-y-auto epi-scroll">
      <div
        className={`${sidebarMode === "rail" ? "max-w-6xl" : "max-w-4xl"} mx-auto p-5 sm:p-7 transition-all`}
      >
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h1 className="font-serif-epi text-3xl font-semibold text-gray-800">
              Related Papers
            </h1>
            <p className="text-sm text-gray-500 mt-1 leading-relaxed max-w-xl">
              Papers that cite, extend, or closely relate to your seed paper — a
              citation-neighbourhood view powered by AI.
            </p>
          </div>
          <span className="hidden sm:flex items-center gap-1.5 bg-violet-50 text-violet-700 text-xs font-semibold px-3 py-1.5 rounded-full">
            <Network className="w-3.5 h-3.5" /> Citation graph
          </span>
        </div>

        {/* Seed paper */}
        {relatedSeed && (
          <div className="bg-white border border-violet-200 rounded-xl p-4 shadow-sm mb-5">
            <div className="text-[10px] font-bold text-violet-500 uppercase tracking-wider mb-1.5">
              Seed paper
            </div>
            <h3 className="text-[15px] font-semibold text-gray-800 leading-snug">
              {relatedSeed.title}
            </h3>
            {relatedSeed.abstract && (
              <p className="text-xs text-gray-500 leading-relaxed mt-2 line-clamp-2">
                {relatedSeed.abstract}
              </p>
            )}
            <div className="flex items-center gap-2 mt-3">
              <button
                onClick={() => goToSearch(relatedSeed.title)}
                className="text-xs font-semibold text-[#2563EB] hover:underline flex items-center gap-1"
              >
                <Search className="w-3.5 h-3.5" /> Search this title
              </button>
              <button
                onClick={() => findRelated(relatedSeed)}
                className="text-xs font-semibold text-gray-500 hover:text-gray-700 flex items-center gap-1"
                disabled={relatedLoading}
              >
                {relatedLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Network className="w-3.5 h-3.5" />
                )}
                Refresh related
              </button>
            </div>
          </div>
        )}

        {relatedLoading ? (
          <PapersLoading label="Walking the citation graph…" />
        ) : relatedPapers.length > 0 ? (
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold text-gray-500 uppercase tracking-wide">
                Related Research Papers
              </h2>
              <span className="text-xs text-gray-400">{relatedPapers.length} results</span>
            </div>
            <div className="space-y-3">
              {relatedPapers.map((p, i) => (
                <PaperCard key={p.id} paper={p} index={i} />
              ))}
            </div>
          </div>
        ) : (
          <EmptyPapers icon="network" />
        )}
      </div>
    </div>
  );
}
