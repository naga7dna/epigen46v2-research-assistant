"use client";

import { motion } from "framer-motion";
import {
  ArrowUpRight,
  BookOpen,
  FileText,
  Layers,
  Network,
  PenLine,
  Sparkles,
  StickyNote,
} from "lucide-react";
import type { MindMapData, TopicAnalysis } from "@/lib/types";
import { countConcepts, deriveClusters } from "./map-utils";
import { cn } from "@/lib/utils";

/**
 * BentoResults — modern bento-grid layout for the topic map results:
 * overview, AI analysis, cluster cards with tags, stats and the recommended
 * paper, all clickable and cross-linked to the other FIND tools.
 */

type Props = {
  data: MindMapData;
  analysis: TopicAnalysis | null;
  selected: string | null;
  onSelect: (label: string | null) => void;
  onSearch: (q: string) => void;
  onGenerateContent: () => void;
  onSaveNote: () => void;
  notesCount: number;
};

const card =
  "bg-white border border-gray-200 rounded-2xl shadow-sm hover:shadow-md transition-all overflow-hidden";

export default function BentoResults({
  data,
  analysis,
  selected,
  onSelect,
  onSearch,
  onGenerateContent,
  onSaveNote,
  notesCount,
}: Props) {
  const clusters = deriveClusters(data);
  const concepts = countConcepts(data);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4">
      {/* ---------- overview (large) ---------- */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className={`${card} lg:col-span-4 p-5 relative`}
      >
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-teal-500 via-blue-500 to-emerald-400" />
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-teal-700 bg-teal-50 rounded-md px-2 py-1 w-fit mb-3">
          <Sparkles className="w-3 h-3" /> OVERVIEW
        </div>
        <h3 className="font-serif-epi text-xl font-semibold text-gray-900 leading-snug">
          {analysis?.title ?? data.topic}
        </h3>
        <p className="text-sm text-gray-600 leading-relaxed mt-2 line-clamp-4">
          {analysis?.summary ?? `Research landscape of ${data.topic}.`}
        </p>
        <div className="flex items-center gap-3 mt-4 flex-wrap">
          <div className="flex items-baseline gap-1.5">
            <span className="text-3xl font-extrabold text-gray-900">{data.displayCount}</span>
            <span className="text-xs font-semibold text-gray-500">papers</span>
          </div>
          <span className="text-[10px] font-bold bg-teal-600 text-white px-2 py-1 rounded-full">
            100% FOCUS
          </span>
          <span className="text-[10px] font-bold bg-blue-50 text-blue-700 px-2 py-1 rounded-full">
            {clusters.length} CLUSTERS
          </span>
          <span className="text-[10px] font-bold bg-amber-50 text-amber-700 px-2 py-1 rounded-full">
            {concepts} CONCEPTS
          </span>
        </div>
      </motion.div>

      {/* ---------- AI analysis / actions ---------- */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.05 }}
        className={`${card} lg:col-span-2 p-5 flex flex-col`}
      >
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-blue-700 bg-blue-50 rounded-md px-2 py-1 w-fit mb-3">
          <Network className="w-3 h-3" /> NEXT STEPS
        </div>
        <p className="text-[13px] text-gray-600 leading-relaxed flex-1">
          {analysis?.relevance ??
            "Turn this map into a literature search, save the analysis to Review, or generate a paper outline."}
        </p>
        <div className="mt-4 space-y-2">
          <button
            onClick={onGenerateContent}
            className="w-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[13px] font-semibold px-3 py-2 rounded-lg transition-colors flex items-center justify-center gap-1.5"
          >
            <PenLine className="w-3.5 h-3.5" /> Generate outline → Write
          </button>
          <button
            onClick={onSaveNote}
            className="w-full bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 text-[13px] font-semibold px-3 py-2 rounded-lg transition-colors flex items-center justify-center gap-1.5"
          >
            <StickyNote className="w-3.5 h-3.5" /> Save to Review ({notesCount} notes)
          </button>
        </div>
      </motion.div>

      {/* ---------- cluster cards ---------- */}
      {clusters.map((c, i) => {
        const isSel = selected === c.label;
        return (
          <motion.button
            key={c.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.08 + i * 0.04 }}
            onClick={() => onSelect(isSel ? null : c.label)}
            className={cn(
              card,
              "lg:col-span-2 p-4 text-left group",
              isSel && "ring-2 ring-offset-1"
            )}
            style={isSel ? ({ ["--tw-ring-color" as string]: c.color } as React.CSSProperties) : undefined}
          >
            <div
              className="h-1.5 w-10 rounded-full mb-3"
              style={{ background: c.color }}
            />
            <div className="flex items-start justify-between gap-2">
              <h4 className="text-[15px] font-bold text-gray-900 leading-snug">{c.label}</h4>
              <span
                className="text-[10px] font-bold text-white px-2 py-0.5 rounded-full shrink-0"
                style={{ background: c.color }}
              >
                {c.matchPct}%
              </span>
            </div>
            <p className="text-xs font-semibold mt-1" style={{ color: c.color }}>
              {c.count} papers
            </p>
            <div className="flex flex-wrap gap-1.5 mt-3">
              {c.tags.slice(0, 5).map((t) => (
                <span
                  key={t}
                  className="text-[10px] font-medium bg-gray-100 text-gray-600 rounded-md px-1.5 py-0.5 truncate max-w-[120px]"
                >
                  {t}
                </span>
              ))}
              {c.tags.length > 5 && (
                <span className="text-[10px] font-medium text-gray-400">+{c.tags.length - 5}</span>
              )}
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-400 group-hover:text-[#2563EB] mt-3 transition-colors">
              Search papers <ArrowUpRight className="w-3 h-3" />
            </span>
          </motion.button>
        );
      })}

      {/* ---------- stats ---------- */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
        className={`${card} lg:col-span-2 p-5 flex flex-col justify-center gap-3`}
      >
        {[
          { icon: BookOpen, label: "Papers indexed", value: data.displayCount },
          { icon: Layers, label: "Subtopic clusters", value: String(clusters.length) },
          { icon: Network, label: "Mapped concepts", value: String(concepts) },
        ].map(({ icon: Icon, label, value }) => (
          <div key={label} className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gray-50 border border-gray-100 flex items-center justify-center shrink-0">
              <Icon className="w-4 h-4 text-[#2563EB]" />
            </div>
            <div className="min-w-0">
              <div className="text-lg font-extrabold text-gray-900 leading-none">{value}</div>
              <div className="text-[11px] text-gray-400 mt-0.5">{label}</div>
            </div>
          </div>
        ))}
      </motion.div>

      {/* ---------- recommended paper ---------- */}
      <motion.button
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.24 }}
        onClick={() => onSearch(data.topic)}
        className={`${card} lg:col-span-4 p-5 text-left group`}
      >
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-700 bg-amber-50 rounded-md px-2 py-1 w-fit mb-3">
          <FileText className="w-3 h-3" /> TOP RESEARCH PAPER
        </div>
        <div className="flex items-start justify-between gap-3">
          <p className="text-[15px] font-semibold text-gray-800 leading-snug group-hover:text-[#2563EB] transition-colors">
            {analysis?.recommendedPaper.title ?? `Key papers on ${data.topic}`}
          </p>
          <span className="bg-green-100 text-green-700 text-[10px] font-bold px-2 py-1 rounded-md shrink-0">
            {analysis?.recommendedPaper.citations ?? "—"} citations
          </span>
        </div>
        <p className="text-xs text-gray-400 mt-2">
          {analysis?.recommendedPaper.journal ?? "Journal"} ·{" "}
          {analysis?.recommendedPaper.year ?? 2023} · find more like this
        </p>
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-400 group-hover:text-[#2563EB] mt-3 transition-colors">
          Search all papers <ArrowUpRight className="w-3 h-3" />
        </span>
      </motion.button>
    </div>
  );
}
