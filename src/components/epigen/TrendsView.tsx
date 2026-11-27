"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  FileText,
  Landmark,
  Lightbulb,
  ListOrdered,
  Loader2,
  Map as MapIcon,
  Network,
  Plus,
  Rocket,
  Search,
  TrendingUp,
  User,
} from "lucide-react";
import { useEpigenStore } from "@/lib/store";
import { apiPost } from "@/lib/client-ai";
import { BADGE_CLASSES, TRENDS } from "@/lib/trends-data";
import type { Trend } from "@/lib/types";
import { cn } from "@/lib/utils";

function Sparkline({ data, color = "#F59E0B" }: { data: number[]; color?: string }) {
  const w = 60;
  const h = 22;
  const max = Math.max(...data, 1);
  const min = Math.min(...data);
  const range = Math.max(max - min, 1);
  const pts = data
    .map((v, i) => `${(i / (data.length - 1)) * w},${h - 2 - ((v - min) / range) * (h - 4)}`)
    .join(" ");
  return (
    <svg width={w} height={h} className="shrink-0" aria-hidden="true">
      <polyline
        points={pts}
        fill="none"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* ------------------------------ list view --------------------------------- */

function TrendRow({ trend, onOpen }: { trend: Trend; onOpen: () => void }) {
  const setTopic = useEpigenStore((s) => s.setTopic);
  const setMindmap = useEpigenStore((s) => s.setMindmap);
  const setMindmapLoading = useEpigenStore((s) => s.setMindmapLoading);
  const setView = useEpigenStore((s) => s.setView);
  const goToSearch = useEpigenStore((s) => s.goToSearch);
  const setBrainstormTopic = useEpigenStore((s) => s.setBrainstormTopic);
  const setRelatedSeed = useEpigenStore((s) => s.setRelatedSeed);

  async function openInTopicMap() {
    setTopic(trend.topic);
    setMindmap(null);
    setMindmapLoading(true);
    setView("topic-map");
    try {
      const data = await apiPost<{ mindmap?: unknown; analysis?: unknown }>(
        "/api/mindmap",
        { topic: trend.topic }
      );
      if (data.mindmap) setMindmap(data.mindmap as never);
      if (data.analysis) useEpigenStore.getState().setAnalysis(data.analysis as never);
    } finally {
      setMindmapLoading(false);
    }
  }

  return (
    <div
      className="epi-fade-up group bg-white border border-gray-200 rounded-xl p-4 shadow-sm hover:border-blue-300 hover:shadow transition-all cursor-pointer flex items-center gap-4"
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}
    >
      <span
        className={cn(
          "w-11 h-11 rounded-xl flex items-center justify-center font-bold text-lg shrink-0",
          BADGE_CLASSES[trend.badgeColor] ?? "bg-gray-100 text-gray-600"
        )}
      >
        {String(trend.rank).padStart(2, "0")}
      </span>

      <div className="min-w-0 flex-1">
        <h3 className="text-[15px] font-semibold text-gray-800 truncate">
          {trend.topic}
        </h3>
        <p className="text-xs text-gray-500 mt-0.5">
          {trend.prevPapers.toLocaleString()} → {trend.currentPapers.toLocaleString()} papers
        </p>
      </div>

      <div className="text-right shrink-0">
        <div className="text-orange-500 font-bold text-lg leading-tight">
          ↑ {trend.growthText.replace("+", "")}
        </div>
        <div className="text-[10px] font-semibold text-gray-400 uppercase">YOY</div>
      </div>

      {/* Lens actions */}
      <div className="hidden md:flex items-center gap-1 shrink-0 opacity-60 group-hover:opacity-100 transition-opacity">
        <button
          onClick={(e) => {
            e.stopPropagation();
            void openInTopicMap();
          }}
          className="p-2 rounded-lg text-gray-400 hover:text-[#2563EB] hover:bg-blue-50"
          title="Open in Topic Map"
          aria-label="Open in Topic Map"
        >
          <MapIcon className="w-4 h-4" />
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            goToSearch(trend.topic);
          }}
          className="p-2 rounded-lg text-gray-400 hover:text-[#2563EB] hover:bg-blue-50"
          title="Search Papers"
          aria-label="Search Papers"
        >
          <Search className="w-4 h-4" />
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            setRelatedSeed({ title: trend.topPapers[0].title });
            setView("related-papers");
          }}
          className="p-2 rounded-lg text-gray-400 hover:text-[#2563EB] hover:bg-blue-50"
          title="Related Papers"
          aria-label="Related Papers"
        >
          <Network className="w-4 h-4" />
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            setBrainstormTopic(trend.topic);
            setView("brainstorm");
          }}
          className="p-2 rounded-lg text-gray-400 hover:text-[#2563EB] hover:bg-blue-50"
          title="Brainstorm this topic"
          aria-label="Brainstorm this topic"
        >
          <Lightbulb className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

/* ------------------------------ detail view -------------------------------- */

function TrendDetail({ trend, onBack }: { trend: Trend; onBack: () => void }) {
  const [synthesis, setSynthesis] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const goToSearch = useEpigenStore((s) => s.goToSearch);
  const setTopic = useEpigenStore((s) => s.setTopic);
  const setMindmap = useEpigenStore((s) => s.setMindmap);
  const setMindmapLoading = useEpigenStore((s) => s.setMindmapLoading);
  const setView = useEpigenStore((s) => s.setView);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setSynthesis(null);
    (async () => {
      try {
        const data = await apiPost<{ synthesis?: string }>("/api/trends", {
          topic: trend.topic,
        });
        if (!cancelled) setSynthesis(data.synthesis ?? null);
      } catch {
        /* fallback below */
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [trend.topic]);

  async function openInTopicMap() {
    setTopic(trend.topic);
    setMindmap(null);
    setMindmapLoading(true);
    setView("topic-map");
    try {
      const data = await apiPost<{ mindmap?: unknown; analysis?: unknown }>(
        "/api/mindmap",
        { topic: trend.topic }
      );
      if (data.mindmap) setMindmap(data.mindmap as never);
      if (data.analysis) useEpigenStore.getState().setAnalysis(data.analysis as never);
    } finally {
      setMindmapLoading(false);
    }
  }

  return (
    <div className="epi-fade-up">
      <button
        onClick={onBack}
        className="flex items-center gap-1.5 text-sm font-semibold text-[#2563EB] hover:underline mb-4"
      >
        <ArrowLeft className="w-4 h-4" /> Back to all trends
      </button>

      <div className="grid lg:grid-cols-[1fr_300px] gap-5">
        {/* Main card */}
        <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-5 sm:p-6">
          <div className="flex items-start gap-4">
            <span
              className={cn(
                "w-14 h-14 rounded-xl flex items-center justify-center font-bold text-xl shrink-0",
                BADGE_CLASSES[trend.badgeColor] ?? "bg-gray-100 text-gray-600"
              )}
            >
              {String(trend.rank).padStart(2, "0")}
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-xl sm:text-2xl font-bold text-gray-800 leading-snug">
                {trend.topic}
              </h2>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 mt-2">
                <span className="text-orange-500 font-bold text-xl leading-tight">
                  {trend.growthText}
                </span>
                <span className="text-[10px] font-semibold text-gray-400 uppercase">
                  Year-over-year
                </span>
                <span className="text-sm text-gray-600">
                  <span className="font-semibold">{trend.prevPapers.toLocaleString()}</span>
                  <span className="text-gray-400"> → </span>
                  <span className="font-semibold text-gray-800">
                    {trend.currentPapers.toLocaleString()}
                  </span>{" "}
                  papers <span className="text-gray-400">— prev yr — this yr</span>
                </span>
              </div>
            </div>
          </div>

          {/* AI synthesis */}
          <div className="mt-6">
            <button className="inline-flex items-center gap-1.5 bg-[#2563EB] text-white text-xs font-bold px-3 py-1.5 rounded-full mb-3">
              <Plus className="w-3.5 h-3.5" /> AI SYNTHESIS
            </button>
            {loading ? (
              <div className="flex items-center gap-2 text-sm text-gray-400">
                <Loader2 className="w-4 h-4 animate-spin" /> Synthesizing what&apos;s driving this surge…
              </div>
            ) : (
              <p className="text-sm text-gray-600 leading-relaxed italic border-l-4 border-blue-100 pl-4">
                {synthesis ??
                  `The year-over-year growth in ${trend.topic.toLowerCase()} was ${trend.growthText}, driven by ${trend.institutions
                    .slice(0, 3)
                    .join(", ")} and a surge of work on ${trend.themes
                    .slice(0, 2)
                    .map((t) => t.label)
                    .join(" and ")}.`}
              </p>
            )}
          </div>

          {/* Themes */}
          <div className="mt-6">
            <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2.5">
              Themes inside this topic
            </h3>
            <div className="flex flex-wrap gap-2">
              {trend.themes.map((t) => (
                <button
                  key={t.label}
                  onClick={() => goToSearch(t.label)}
                  className="bg-gray-100 hover:bg-blue-100 hover:text-blue-700 text-blue-700 text-xs font-medium px-3 py-1.5 rounded-full transition-colors flex items-center gap-1.5"
                >
                  {t.label}
                  <span className="text-[9px] font-bold text-gray-400">{t.count}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Top papers */}
          <div className="mt-6">
            <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2.5">
              Top papers driving this surge
            </h3>
            <div className="space-y-1">
              {trend.topPapers.map((p) => (
                <button
                  key={p.rank}
                  onClick={() => goToSearch(p.title)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-gray-50 text-left transition-colors"
                >
                  <span className="text-xs font-bold text-gray-300 w-6 shrink-0">
                    {String(p.rank).padStart(2, "0")}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-gray-800 leading-snug truncate">
                      {p.title}
                    </p>
                    <p className="text-[11px] text-gray-400 mt-0.5">
                      <span className="italic">{p.journal}</span> · {p.year} ·{" "}
                      <span className="font-bold text-gray-600">{p.citations} citations</span>
                    </p>
                  </div>
                  <Sparkline data={p.spark} />
                </button>
              ))}
            </div>
          </div>

          {/* Open with actions */}
          <div className="mt-6 pt-5 border-t border-gray-100 flex flex-wrap gap-2.5">
            <button
              onClick={() => void openInTopicMap()}
              className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold px-4 py-2 rounded-full flex items-center gap-1.5 transition-colors"
            >
              <MapIcon className="w-3.5 h-3.5" /> Open in Topic Map
            </button>
            <button
              onClick={() => goToSearch(trend.topic)}
              className="border border-[#2563EB] text-[#2563EB] hover:bg-blue-50 text-xs font-semibold px-4 py-2 rounded-full flex items-center gap-1.5 transition-colors"
            >
              <Search className="w-3.5 h-3.5" /> Search papers
            </button>
            <button
              onClick={() => goToSearch(trend.topPapers[0].title)}
              className="border border-gray-200 text-gray-600 hover:bg-gray-50 text-xs font-semibold px-4 py-2 rounded-full flex items-center gap-1.5 transition-colors"
            >
              <ListOrdered className="w-3.5 h-3.5" /> Papers driving the surge
            </button>
          </div>
        </div>

        {/* Right column */}
        <div className="space-y-4">
          <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
            <h3 className="text-sm font-bold text-gray-800 flex items-center gap-2 mb-3">
              <Landmark className="w-4 h-4 text-gray-400" /> Top Institutions · 2025
            </h3>
            <div className="space-y-1">
              {trend.institutions.map((inst, i) => (
                <div
                  key={inst}
                  className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-gray-50"
                >
                  <span className="text-[11px] font-bold text-gray-300 w-5">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="text-[13px] text-gray-700 truncate">{inst}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
            <h3 className="text-sm font-bold text-gray-800 flex items-center gap-2 mb-3">
              <User className="w-4 h-4 text-gray-400" /> Top Authors · 2025
            </h3>
            <div className="space-y-1">
              {trend.authors.map((a, i) => (
                <div key={a.name} className="px-2.5 py-2 rounded-lg hover:bg-gray-50">
                  <div className="flex items-center gap-2.5">
                    <span className="text-[11px] font-bold text-gray-300 w-5">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-gray-800 truncate">
                        {a.name}
                      </p>
                      <p className="text-[11px] text-gray-400 truncate">
                        {a.affiliation} · {a.papers} paper{a.papers > 1 ? "s" : ""}
                        {a.cites ? ` · ${a.cites} cites` : ""}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------- container -------------------------------- */

export default function TrendsView() {
  const trendDetailRank = useEpigenStore((s) => s.trendDetailRank);
  const openTrendDetail = useEpigenStore((s) => s.openTrendDetail);
  const sidebarMode = useEpigenStore((s) => s.sidebarMode);

  const trend = TRENDS.find((t) => t.rank === trendDetailRank);

  return (
    <div className="flex-1 overflow-y-auto epi-scroll">
      <div
        className={`${sidebarMode === "rail" ? "max-w-7xl" : "max-w-5xl"} mx-auto p-5 sm:p-7 transition-all`}
      >
        {trend ? (
          <TrendDetail trend={trend} onBack={() => openTrendDetail(null)} />
        ) : (
          <>
            {/* Header */}
            <div className="flex flex-wrap items-center gap-3 mb-4">
              <h1 className="font-serif-epi text-3xl font-semibold text-gray-800 flex items-center gap-2.5">
                <TrendingUp className="w-7 h-7 text-[#2563EB]" /> Research Trends
              </h1>
              <span className="bg-orange-100 text-orange-600 text-[10px] font-bold px-2.5 py-1 rounded uppercase tracking-wide">
                Refreshed Oct 26, 2026
              </span>
              <span className="bg-blue-100 text-blue-700 text-[10px] font-bold px-2.5 py-1 rounded uppercase tracking-wide">
                Primary topic · Year-over-year
              </span>
            </div>

            {/* Info box */}
            <div className="bg-blue-50 border border-blue-100 rounded-xl p-4 flex items-start gap-3 mb-6">
              <Rocket className="w-5 h-5 text-[#2563EB] shrink-0 mt-0.5" />
              <p className="text-sm text-gray-600 leading-relaxed">
                <span className="font-semibold text-gray-800">
                  The fields below grew dramatically while you were heads-down.
                </span>{" "}
                Open any topic in your favourite tool — Topic Map, Search Papers,
                Related Papers, or Brainstorm. Hover the icons on any row to pick a
                lens. Click the row itself for the full breakdown.
              </p>
            </div>

            {/* List */}
            <h2 className="text-sm font-bold text-gray-500 uppercase tracking-wide mb-3 flex items-center gap-2">
              <FileText className="w-4 h-4" /> Top movers · Year over year
            </h2>
            <div className="space-y-3">
              {TRENDS.map((t) => (
                <TrendRow key={t.rank} trend={t} onOpen={() => openTrendDetail(t.rank)} />
              ))}
            </div>

            <p className="text-xs text-gray-400 mt-5 flex items-center gap-1.5">
              <ArrowRight className="w-3.5 h-3.5" />
              Trends refresh weekly from the epigen46 research index (460M papers).
            </p>
          </>
        )}
      </div>
    </div>
  );
}
