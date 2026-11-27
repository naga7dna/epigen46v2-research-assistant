"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileText,
  Hash,
  Info,
  LayoutGrid,
  ListTree,
  Loader2,
  Maximize2,
  Minimize2,
  Network,
  PenLine,
  Search,
  Share2,
  Waypoints,
  Workflow,
  FolderTree,
} from "lucide-react";
import { useEpigenStore } from "@/lib/store";
import { apiPost } from "@/lib/client-ai";
import MindMapCanvas from "./MindMapCanvas";
import ClusterGraphCanvas from "./ClusterGraphCanvas";
import TreeCanvas from "./TreeCanvas";
import BentoResults from "./BentoResults";
import { deriveClusters } from "./map-utils";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import type { MapStyle, MindMapData, TopicAnalysis } from "@/lib/types";

const STYLE_OPTIONS: { key: MapStyle; label: string; icon: React.ElementType }[] = [
  { key: "cluster", label: "Cluster Map", icon: Network },
  { key: "tree", label: "Tree", icon: FolderTree },
  { key: "radial", label: "Radial", icon: Waypoints },
  { key: "bento", label: "Bento Grid", icon: LayoutGrid },
];

export default function TopicMapView() {
  const {
    topic,
    setTopic,
    mindmap,
    mindmapLoading,
    setMindmapLoading,
    setMindmap,
    analysis,
    setAnalysis,
    analysisLoading,
    setAnalysisLoading,
    selectedNodeLabel,
    selectNode,
    goToSearch,
    setView,
    mapStyle,
    setMapStyle,
    setOutline,
    setNotesCount,
    notesCount,
  } = useEpigenStore();

  const [queryInput, setQueryInput] = useState(topic);
  const [nodeDescription, setNodeDescription] = useState<string | null>(null);
  const [nodeLoading, setNodeLoading] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [overviewOpen, setOverviewOpen] = useState(true);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    setQueryInput(topic);
  }, [topic]);

  /* leave fullscreen with Escape */
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [fullscreen]);

  /* Generate (or regenerate) the map for the current query */
  async function generateMap(q?: string) {
    const target = (q ?? queryInput).trim();
    if (!target) return;
    /* guests are asked once — accounts and guests-who-chose continue run through */
    if (!useEpigenStore.getState().user && !useEpigenStore.getState().gateDismissed) {
      useEpigenStore.getState().openLoginGate(
        "Sign in to generate your mindmap — guests can continue too.",
        () => void generateMapAfter(target)
      );
      return;
    }
    await generateMapAfter(target);
  }

  async function generateMapAfter(target: string) {
    setTopic(target);
    setMindmapLoading(true);
    setMindmap(null);
    setAnalysis(null);
    selectNode(null);
    setNodeDescription(null);
    setFullscreen(false);
    try {
      const data = await apiPost<{
        mindmap?: MindMapData;
        analysis?: TopicAnalysis;
        error?: string;
      }>("/api/mindmap", { topic: target });
      if (data.mindmap) setMindmap(data.mindmap);
      if (data.analysis) setAnalysis(data.analysis);
      if (data.error)
        toast({ title: "Generation failed", description: data.error, variant: "destructive" });
    } catch {
      toast({
        title: "Network error",
        description: "Could not reach the AI engine.",
        variant: "destructive",
      });
    } finally {
      setMindmapLoading(false);
    }
  }

  /* Click on a map node / cluster -> describe the subtopic */
  async function handleSelectNode(label: string | null) {
    selectNode(label);
    setNodeDescription(null);
    if (!label) return;
    setNodeLoading(true);
    try {
      const data = await apiPost<{ description?: string }>("/api/analysis", {
        subtopic: label,
        topic,
      });
      setNodeDescription(data.description ?? null);
    } catch {
      setNodeDescription(null);
    } finally {
      setNodeLoading(false);
    }
  }

  /* "Generate content" → create a real draft in Write (opens the editor) */
  async function generateContent() {
    if (!topic) return;
    setGenerating(true);
    try {
      const data = await apiPost<{
        documentId?: string;
        html?: string;
        error?: string;
      }>("/api/write/draft", { topic, type: "literature" });
      if (data.error || !data.documentId) {
        toast({ title: "Could not generate the draft", description: data.error, variant: "destructive" });
        return;
      }
      const res = await fetch(`/api/documents/${data.documentId}`);
      const dd = await res.json();
      if (dd.document) useEpigenStore.getState().upsertDocument(dd.document);
      useEpigenStore.getState().openDocument(data.documentId);
      toast({ title: "Draft opened in Write", description: "Fully editable — keep going there." });
    } catch {
      toast({ title: "Could not generate the draft", variant: "destructive" });
    } finally {
      setGenerating(false);
    }
  }

  /* Outline (kept in state + Write outline doc is created by the pipeline
     "outline" tool; here we generate and route to Write home) */
  async function generateOutline() {
    if (!topic) return;
    setGenerating(true);
    try {
      const data = await apiPost<{
        outline?: { topic: string; sections: { heading: string; points: string[] }[] };
      }>("/api/outline", { topic });
      if (data.outline) {
        setOutline(data.outline);
        const notesRes = await fetch("/api/project");
        const pj = await notesRes.json();
        if (pj.notesCount !== undefined) setNotesCount(pj.notesCount);
        setView("write");
        toast({ title: "Outline ready", description: "Saved as a note — continue in Write." });
      }
    } catch {
      toast({ title: "Could not generate outline", variant: "destructive" });
    } finally {
      setGenerating(false);
    }
  }

  /* Save analysis as a note */
  async function saveNote() {
    if (!analysis) return;
    try {
      const res = await fetch("/api/project/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `AI Analysis — ${topic}`,
          content: `${analysis.summary}\n\n${analysis.example}\n\n${analysis.relevance}`,
          kind: "analysis",
        }),
      });
      const data = await res.json();
      if (data.noteCount !== undefined) setNotesCount(data.noteCount);
      toast({ title: "Saved to project", description: "Analysis added as a note (Review stage)." });
    } catch {
      toast({ title: "Could not save note", variant: "destructive" });
    }
  }

  const clusters = mindmap ? deriveClusters(mindmap) : [];
  const selectedCluster = clusters.find((c) => c.label === selectedNodeLabel) ?? null;
  const isCanvasStyle = mapStyle !== "bento";

  /* ----------------------------- canvas renderer ---------------------------- */

  function renderCanvas(hFull = false) {
    if (!mindmap) return null;
    if (mapStyle === "cluster")
      return (
        <ClusterGraphCanvas
          data={mindmap}
          selected={selectedNodeLabel}
          onSelect={handleSelectNode}
        />
      );
    if (mapStyle === "tree")
      return <TreeCanvas data={mindmap} selected={selectedNodeLabel} onSelect={handleSelectNode} />;
    return (
      <div className={cn("w-full", hFull ? "h-full" : "h-full min-h-[480px]")}>
        <MindMapCanvas data={mindmap} selected={selectedNodeLabel} onSelect={handleSelectNode} />
      </div>
    );
  }

  /* ------------------------------ style selector ---------------------------- */

  function renderStyleSelector(dark = false) {
    return (
      <div
        className={cn(
          "flex items-center gap-0.5 rounded-xl p-1 border",
          dark ? "bg-black/25 border-white/10" : "bg-white border-gray-200 shadow-sm"
        )}
        role="tablist"
        aria-label="Map style"
      >
        {STYLE_OPTIONS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            role="tab"
            aria-selected={mapStyle === key}
            onClick={() => setMapStyle(key)}
            title={`${label} view`}
            className={cn(
              "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all",
              mapStyle === key
                ? dark
                  ? "bg-white text-[#0B5E5A] shadow"
                  : "bg-[#2563EB] text-white shadow-sm"
                : dark
                  ? "text-teal-100/60 hover:text-white"
                  : "text-gray-500 hover:text-gray-800 hover:bg-gray-50"
            )}
          >
            <Icon className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">{label}</span>
          </button>
        ))}
      </div>
    );
  }

  /* --------------------------- fullscreen overview -------------------------- */

  function renderOverviewContent() {
    if (selectedCluster) {
      return (
        <div className="p-5 epi-fade-up">
          <button
            onClick={() => handleSelectNode(null)}
            className="flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline mb-4"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Back to overview
          </button>
          <div className="flex items-center gap-1.5 text-[11px] font-bold rounded-md px-2 py-1 w-fit mb-3 text-white" style={{ background: selectedCluster.color }}>
            <Hash className="w-3 h-3" /> SELECTED CLUSTER
          </div>
          <h2 className="font-serif-epi text-xl font-semibold text-gray-800 leading-snug">
            {selectedCluster.label}
          </h2>
          <div className="flex items-center gap-2.5 mt-2.5 flex-wrap">
            <span className="text-sm font-bold" style={{ color: selectedCluster.color }}>
              {selectedCluster.count} papers
            </span>
            <span className="text-[10px] font-bold text-white px-2 py-0.5 rounded-full" style={{ background: selectedCluster.color }}>
              {selectedCluster.matchPct}% match
            </span>
            {selectedCluster.relation && (
              <span className="text-[10px] font-bold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">
                {selectedCluster.relation}
              </span>
            )}
          </div>

          {/* gene/concept tags like the reference panel */}
          <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wide mt-5 mb-2">
            Key concepts &amp; markers
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {selectedCluster.tags.map((t) => (
              <button
                key={t}
                onClick={() => handleSelectNode(t)}
                className="text-[11px] font-medium bg-gray-100 hover:bg-blue-50 hover:text-[#2563EB] text-gray-600 rounded-md px-2 py-1 transition-colors"
              >
                {t}
              </button>
            ))}
          </div>

          {nodeLoading ? (
            <div className="flex items-center gap-2 text-sm text-gray-400 mt-4">
              <Loader2 className="w-4 h-4 animate-spin" /> Analyzing cluster…
            </div>
          ) : nodeDescription ? (
            <p className="text-sm text-gray-600 leading-relaxed mt-4">{nodeDescription}</p>
          ) : null}

          <button
            onClick={() => goToSearch(selectedCluster.label)}
            className="mt-5 w-full bg-white border border-[#2563EB] text-[#2563EB] hover:bg-blue-50 text-sm font-semibold px-4 py-2 rounded-lg transition-colors flex items-center justify-center gap-1.5"
          >
            <FileText className="w-4 h-4" /> Search papers in this cluster
          </button>
        </div>
      );
    }

    /* default overview: topic + analysis */
    return (
      <div className="p-5 epi-fade-up">
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-blue-700 bg-blue-50 rounded-md px-2 py-1 w-fit mb-3">
          <Hash className="w-3 h-3" /> OVERVIEW
        </div>
        <h2 className="font-serif-epi text-lg font-semibold text-gray-800 leading-snug">
          {analysis?.title ?? topic}
        </h2>
        <div className="flex items-center gap-2 mt-3 flex-wrap">
          <span className="text-2xl font-extrabold text-gray-900">{mindmap?.displayCount}</span>
          <span className="text-xs font-semibold text-gray-500">papers</span>
          <span className="text-[10px] font-bold bg-teal-600 text-white px-2 py-1 rounded-full">
            100% FOCUS
          </span>
        </div>
        {analysisLoading || analysis === null ? (
          <div className="animate-pulse space-y-3 mt-4">
            <div className="h-4 w-full bg-gray-100 rounded" />
            <div className="h-4 w-5/6 bg-gray-100 rounded" />
            <div className="h-4 w-4/6 bg-gray-100 rounded" />
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <p className="text-sm text-gray-600 leading-relaxed">{analysis.summary}</p>
            <div>
              <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">
                Example
              </h3>
              <p className="text-sm text-gray-600 leading-relaxed">{analysis.example}</p>
            </div>
            <div>
              <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">
                Relevance to research
              </h3>
              <p className="text-sm text-gray-600 leading-relaxed">{analysis.relevance}</p>
            </div>
          </div>
        )}

        {/* forwarding actions — every next stage, pre-filled with this topic */}
        <div className="mt-5 space-y-2" data-tour="tm-actions">
          <button
            onClick={generateContent}
            disabled={generating}
            className="w-full bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors flex items-center justify-center gap-1.5"
          >
            {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <PenLine className="w-4 h-4" />}
            Generate content → Write
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => goToSearch(topic)}
              className="bg-white border border-gray-200 hover:border-blue-300 text-gray-700 text-xs font-semibold px-2 py-2 rounded-lg transition-colors flex items-center justify-center gap-1"
              title="Search papers on this topic in Find"
            >
              <Search className="w-3.5 h-3.5 text-[#2563EB]" /> Find papers
            </button>
            <button
              onClick={() => setView("review")}
              className="bg-white border border-gray-200 hover:border-blue-300 text-gray-700 text-xs font-semibold px-2 py-2 rounded-lg transition-colors flex items-center justify-center gap-1"
              title="Screen your saved papers"
            >
              <ClipboardCheck className="w-3.5 h-3.5 text-[#2563EB]" /> Review
            </button>
            <button
              onClick={generateOutline}
              disabled={generating}
              className="bg-white border border-gray-200 hover:border-blue-300 text-gray-700 text-xs font-semibold px-2 py-2 rounded-lg transition-colors flex items-center justify-center gap-1"
              title="Generate an outline and continue in Write"
            >
              <ListTree className="w-3.5 h-3.5 text-[#2563EB]" /> Outline → Write
            </button>
            <button
              onClick={() => setView("design")}
              className="bg-white border border-gray-200 hover:border-blue-300 text-gray-700 text-xs font-semibold px-2 py-2 rounded-lg transition-colors flex items-center justify-center gap-1"
              title="Build a pipeline for this topic"
            >
              <Workflow className="w-3.5 h-3.5 text-[#2563EB]" /> Pipeline
            </button>
            <button
              onClick={() => {
                useEpigenStore.getState().setLastAgentGoal(`Research ${topic} — find papers, compare studies and write a report`);
                setView("agent");
              }}
              className="bg-white border border-gray-200 hover:border-blue-300 text-gray-700 text-xs font-semibold px-2 py-2 rounded-lg transition-colors flex items-center justify-center gap-1 col-span-2"
              title="Send this topic to the autonomous Research Agent"
            >
              <Bot className="w-3.5 h-3.5 text-[#2563EB]" /> Run the Research Agent on this topic
            </button>
          </div>
          <button
            onClick={saveNote}
            className="w-full bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 text-xs font-semibold px-4 py-2 rounded-lg transition-colors"
          >
            Save analysis to Review stage ({notesCount} notes)
          </button>
        </div>
      </div>
    );
  }

  /* --------------------------------- render --------------------------------- */

  return (
    <div className="flex-1 flex min-h-0">
      {/* Main column */}
      <div className="flex-1 min-w-0 flex flex-col p-5 gap-4 overflow-y-auto epi-scroll">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-serif-epi text-3xl font-semibold text-gray-800">Topic Map</h1>
            <p className="text-sm text-gray-500 mt-1 max-w-2xl leading-relaxed">
              Enter keywords to map your ideas, discover relevant papers and select subtopics to
              prepare your outline and draft.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {renderStyleSelector()}
            {mindmap && isCanvasStyle && (
              <button
                onClick={() => {
                  setFullscreen(true);
                  setOverviewOpen(true);
                }}
                title="Full screen map"
                className="flex items-center gap-1.5 bg-white border border-gray-200 shadow-sm hover:bg-gray-50 text-gray-700 text-xs font-semibold px-3 py-2.5 rounded-xl transition-colors"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Full screen</span>
              </button>
            )}
          </div>
        </div>

        {/* Query bar */}
        <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-3 flex flex-col sm:flex-row gap-2.5">
          <div className="flex-1 flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
            <Search className="w-4 h-4 text-gray-400 shrink-0" />
            <input
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && generateMap()}
              placeholder="Enter your research topic or question…"
              className="flex-1 bg-transparent outline-none text-sm text-gray-800 min-w-0"
              aria-label="Topic"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => generateMap()}
              disabled={mindmapLoading}
              className="bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold px-4 py-2 rounded-lg flex items-center gap-1.5 transition-colors"
            >
              {mindmapLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Search className="w-4 h-4" />
              )}
              Search
            </button>
            <button
              onClick={() => {
                if (topic)
                  navigator.clipboard?.writeText(`${topic} — mapped on epigen46 v2`);
                toast({
                  title: "Link copied",
                  description: "Share this topic map with collaborators.",
                });
              }}
              className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white p-2 rounded-lg transition-colors"
              aria-label="Share"
            >
              <Share2 className="w-4 h-4" />
            </button>
            <button
              onClick={() => handleSelectNode(null)}
              className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white p-2 rounded-lg transition-colors"
              aria-label="Reset to overview"
              title="Reset to overview"
            >
              <Info className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Canvas / bento / loading / empty */}
        <div className={cn(mapStyle === "bento" ? "" : "flex-1 min-h-[480px] relative")}>
          {mindmapLoading ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-white rounded-xl border border-gray-200 min-h-[420px]">
              <div className="flex items-center gap-1.5 mb-3">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="w-2.5 h-2.5 rounded-full bg-[#2563EB] epi-dot"
                    style={{ animationDelay: `${i * 0.2}s` }}
                  />
                ))}
              </div>
              <p className="text-sm font-medium text-gray-600">
                Mapping “{topic}” across the research graph…
              </p>
              <p className="text-xs text-gray-400 mt-1">
                Fetching subtopics, paper counts and AI analysis
              </p>
            </div>
          ) : mindmap ? (
            mapStyle === "bento" ? (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="w-full"
              >
                <BentoResults
                  data={mindmap}
                  analysis={analysis}
                  selected={selectedNodeLabel}
                  onSelect={handleSelectNode}
                  onSearch={goToSearch}
                  onGenerateContent={generateContent}
                  onSaveNote={saveNote}
                  notesCount={notesCount}
                />
              </motion.div>
            ) : (
              <motion.div
                initial={{ opacity: 0, scale: 0.985 }}
                animate={{ opacity: 1, scale: 1 }}
                className="w-full h-full min-h-[480px]"
              >
                {renderCanvas()}
              </motion.div>
            )
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-white rounded-xl border border-dashed border-gray-300 text-center px-6 min-h-[420px]">
              <Search className="w-10 h-10 text-gray-300 mb-3" />
              <p className="text-base font-medium text-gray-600">
                Enter a topic to generate your map
              </p>
              <p className="text-sm text-gray-400 mt-1 max-w-sm">
                Try “Gene expression profiles of endometrium across the menstrual cycle” — or any
                question you&apos;re exploring.
              </p>
              <button
                onClick={() =>
                  generateMap(
                    "Gene expression profiles of endometrium from women across the menstrual cycle"
                  )
                }
                className="mt-4 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors"
              >
                Try an example
              </button>
            </div>
          )}
        </div>

        {/* Results bento grid (below the canvas; hidden in bento mode to avoid duplication) */}
        {mindmap && !mindmapLoading && mapStyle !== "bento" && (
          <div className="pt-1">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold text-gray-800 flex items-center gap-1.5">
                <LayoutGrid className="w-4 h-4 text-[#2563EB]" /> Results
              </h2>
              <span className="text-xs text-gray-400">
                {clusters.length} clusters · {mindmap.displayCount} papers
              </span>
            </div>
            <BentoResults
              data={mindmap}
              analysis={analysis}
              selected={selectedNodeLabel}
              onSelect={handleSelectNode}
              onSearch={goToSearch}
              onGenerateContent={generateContent}
              onSaveNote={saveNote}
              notesCount={notesCount}
            />
          </div>
        )}
      </div>

      {/* Right analysis panel (inline view) */}
      <aside className="hidden xl:flex w-[360px] shrink-0 border-l border-gray-200 bg-white flex-col overflow-y-auto epi-scroll">
        {renderOverviewContent()}
      </aside>

      {/* ------------------------------ FULLSCREEN ----------------------------- */}
      {fullscreen && mindmap && (
        <div className="fixed inset-0 z-[70] bg-white flex flex-col">
          {/* top bar */}
          <div className="h-14 shrink-0 border-b border-gray-200 flex items-center gap-3 px-4">
            <button
              onClick={() => setFullscreen(false)}
              className="flex items-center gap-1.5 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 text-xs font-semibold px-3 py-2 rounded-lg transition-colors"
            >
              <Minimize2 className="w-3.5 h-3.5" /> Exit full screen
            </button>
            <div className="hidden sm:block text-sm font-semibold text-gray-800 truncate max-w-[40vw]">
              {topic}
            </div>
            <div className="ml-auto flex items-center gap-2">
              {renderStyleSelector()}
            </div>
          </div>

          <div className="flex-1 min-h-0 flex">
            {/* map */}
            <div className="flex-1 min-w-0 p-3">
              <div className="w-full h-full rounded-xl border border-gray-200 overflow-hidden">
                {renderCanvas(true)}
              </div>
            </div>

            {/* hideable overview panel */}
            <div className="relative flex">
              <div
                className={cn(
                  "h-full w-[380px] border-l border-gray-200 bg-white overflow-y-auto epi-scroll transition-all duration-200",
                  overviewOpen ? "block" : "hidden"
                )}
              >
                {renderOverviewContent()}
              </div>
              {/* toggle */}
              <button
                onClick={() => setOverviewOpen((o) => !o)}
                title={overviewOpen ? "Hide overview panel" : "Show overview panel"}
                className="absolute -left-4 top-1/2 -translate-y-1/2 z-10 w-8 h-14 bg-white border border-gray-200 rounded-l-lg shadow-md flex items-center justify-center text-gray-500 hover:text-[#2563EB] hover:bg-gray-50 transition-colors"
              >
                {overviewOpen ? (
                  <ChevronRight className="w-4 h-4" />
                ) : (
                  <ChevronLeft className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
