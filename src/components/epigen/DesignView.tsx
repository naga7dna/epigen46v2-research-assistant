"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Boxes,
  Check,
  ChevronDown,
  Columns3,
  Copy,
  Download,
  FileOutput,
  Filter,
  FlaskConical,
  Lightbulb,
  ListTree,
  Loader2,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Network,
  NotebookPen,
  PenLine,
  Play,
  Plus,
  Save,
  Search,
  Sigma,
  Sparkles,
  Square,
  Target,
  Trash2,
  TrendingUp,
  Type,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useEpigenStore } from "@/lib/store";
import { executeStep, topoSort } from "@/lib/pipeline-engine";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type {
  NodeRunState,
  PipelineEdge,
  PipelineGraph,
  PipelineNode,
  PipelineSummary,
  PipelineToolId,
} from "@/lib/types";

/* ------------------------------ tool catalog ------------------------------- */

type ToolDef = {
  id: PipelineToolId;
  label: string;
  icon: React.ElementType;
  color: string; // bg
  ring: string; // border/text
  desc: string;
};

const TOOLS: ToolDef[] = [
  { id: "topic", label: "Topic", icon: Type, color: "bg-blue-500", ring: "border-blue-300 text-blue-700", desc: "Set the research topic" },
  { id: "search", label: "Search Papers", icon: Search, color: "bg-[#2563EB]", ring: "border-blue-300 text-blue-700", desc: "Find academic papers" },
  { id: "related", label: "Related Papers", icon: Network, color: "bg-cyan-500", ring: "border-cyan-300 text-cyan-700", desc: "Citation-neighbours of a paper" },
  { id: "compare", label: "Compare Papers", icon: Columns3, color: "bg-emerald-500", ring: "border-emerald-300 text-emerald-700", desc: "AI comparison table" },
  { id: "mindmap", label: "Topic Map", icon: MapIcon, color: "bg-violet-500", ring: "border-violet-300 text-violet-700", desc: "Landscape mind map" },
  { id: "brainstorm", label: "Brainstorm", icon: Lightbulb, color: "bg-amber-500", ring: "border-amber-300 text-amber-700", desc: "SCAMPER research ideas" },
  { id: "trends", label: "Trends", icon: TrendingUp, color: "bg-sky-500", ring: "border-sky-300 text-sky-700", desc: "Trend synthesis" },
  { id: "screen", label: "Screen Papers", icon: Filter, color: "bg-rose-500", ring: "border-rose-300 text-rose-700", desc: "AI include/exclude vs criteria" },
  { id: "summarize", label: "Summarize", icon: Sparkles, color: "bg-fuchsia-500", ring: "border-fuchsia-300 text-fuchsia-700", desc: "Summarize upstream content" },
  { id: "gap", label: "Research Gaps", icon: Target, color: "bg-red-600", ring: "border-red-300 text-red-700", desc: "Gap detection with evidence tiers" },
  { id: "hypothesis", label: "Hypotheses", icon: FlaskConical, color: "bg-pink-600", ring: "border-pink-300 text-pink-700", desc: "Structured testable hypotheses" },
  { id: "analyze", label: "Analyze Data", icon: Sigma, color: "bg-emerald-700", ring: "border-emerald-300 text-emerald-700", desc: "Statistics + ML engine (assumption-gated)" },
  { id: "note", label: "Note", icon: NotebookPen, color: "bg-yellow-500", ring: "border-yellow-300 text-yellow-700", desc: "Save a note to the Review stage" },
  { id: "outline", label: "Outline", icon: ListTree, color: "bg-teal-500", ring: "border-teal-300 text-teal-700", desc: "AI outline → editable in Write" },
  { id: "draft", label: "Draft Document", icon: PenLine, color: "bg-orange-500", ring: "border-orange-300 text-orange-700", desc: "AI writes a full draft" },
  { id: "document", label: "Save to Write", icon: Save, color: "bg-indigo-500", ring: "border-indigo-300 text-indigo-700", desc: "Export all results into a Write document" },
  { id: "output", label: "Output", icon: FileOutput, color: "bg-lime-600", ring: "border-lime-300 text-lime-700", desc: "Pick elements & format — download or Write" },
  { id: "export", label: "Export", icon: Download, color: "bg-slate-500", ring: "border-slate-300 text-slate-700", desc: "Download all findings" },
];

const TOOL_MAP = Object.fromEntries(TOOLS.map((t) => [t.id, t]));

const NODE_W = 216;
const NODE_H = 72;

function uid(): string {
  return `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function starterGraph(topic: string): { name: string; graph: PipelineGraph } {
  return {
    name: "Literature review pipeline",
    graph: {
      nodes: [
        { id: "a", tool: "topic", title: "Research topic", x: 30, y: 200, config: { text: topic } },
        { id: "b", tool: "search", title: "Find key papers", x: 300, y: 60, config: { query: "", autoSave: true, maxSave: 5 } },
        { id: "c", tool: "compare", title: "Compare studies", x: 300, y: 340, config: { prompt: "" } },
        { id: "o", tool: "outline", title: "Paper outline", x: 580, y: 480, config: { topic: "" } },
        { id: "d", tool: "draft", title: "Draft the review", x: 580, y: 120, config: { title: `Literature review — ${topic}`, instructions: "", type: "literature" } },
        { id: "out", tool: "output", title: "Output — selected results", x: 860, y: 200, config: { format: "html", include: "papers,compare,map,summary,viz", title: "Pipeline output" } },
      ],
      edges: [
        { id: "e1", from: "a", to: "b" },
        { id: "e2", from: "a", to: "c" },
        { id: "e3", from: "b", to: "d" },
        { id: "e4", from: "c", to: "d" },
        { id: "e5", from: "b", to: "out" },
        { id: "e6", from: "c", to: "out" },
        { id: "e7", from: "c", to: "o" },
        { id: "e8", from: "b", to: "o" },
        { id: "e9", from: "d", to: "out" },
      ],
    },
  };
}

/* --------------------------------- canvas ---------------------------------- */

function DesignCanvas({
  fullscreen,
  onToggleFullscreen,
}: {
  fullscreen: boolean;
  onToggleFullscreen: () => void;
}) {
  const topic = useEpigenStore((s) => s.topic);
  const pipelines = useEpigenStore((s) => s.pipelines);
  const setPipelines = useEpigenStore((s) => s.setPipelines);
  const currentPipelineId = useEpigenStore((s) => s.currentPipelineId);
  const setCurrentPipelineId = useEpigenStore((s) => s.setCurrentPipelineId);

  const [name, setName] = useState("Untitled pipeline");
  const [graph, setGraph] = useState<PipelineGraph>({ nodes: [], edges: [] });
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<{ node?: string; edge?: string }>({});
  const [pan, setPan] = useState({ x: 20, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [saving, setSaving] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(true);
  const [runStates, setRunStates] = useState<Record<string, NodeRunState>>({});
  const [running, setRunning] = useState(false);
  const [stopRequested, setStopRequested] = useState(false);

  const canvasRef = useRef<HTMLDivElement>(null);
  const dragNode = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const panning = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const connecting = useRef<{ from: string; x: number; y: number } | null>(null);
  const [connectLine, setConnectLine] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const results = useRef<Record<string, { summary: string; artifacts: string[] }>>({});
  const runIdRef = useRef<string | null>(currentPipelineId);

  /* load pipelines + current */
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/pipelines");
        const data = await res.json();
        setPipelines(data.pipelines ?? []);
        const id = useEpigenStore.getState().currentPipelineId;
        const exists = (data.pipelines ?? []).some((p: PipelineSummary) => p.id === id);
        if (id && exists) {
          const r2 = await fetch(`/api/pipelines?id=${id}`);
          const d2 = await r2.json();
          if (d2.pipeline) {
            setName(d2.pipeline.name);
            setGraph(safeGraph(d2.pipeline.graph));
            setCurrentPipelineId(id);
            return;
          }
        }
        /* no pipeline selected → starter template */
        const starter = starterGraph(topic || "DNA methylation in colorectal cancer");
        setName(starter.name);
        setGraph(starter.graph);
        setCurrentPipelineId(null);
      } catch {
        const starter = starterGraph(topic || "DNA methylation in colorectal cancer");
        setName(starter.name);
        setGraph(starter.graph);
      }
    })();
     
  }, []);

  function safeGraph(raw: unknown): PipelineGraph {
    try {
      const g = typeof raw === "string" ? JSON.parse(raw) : raw;
      return {
        nodes: Array.isArray(g?.nodes) ? g.nodes : [],
        edges: Array.isArray(g?.edges) ? g.edges : [],
      };
    } catch {
      return { nodes: [], edges: [] };
    }
  }

  const markDirty = useCallback(() => setDirty(true), []);

  /* ------------------------------ persistence ------------------------------ */

  async function save() {
    setSaving(true);
    try {
      const payload = { name: name.trim() || "Untitled pipeline", graph };
      const res = currentPipelineId
        ? await fetch("/api/pipelines", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: currentPipelineId, ...payload }),
          })
        : await fetch("/api/pipelines", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setCurrentPipelineId(data.pipeline.id);
      setName(data.pipeline.name);
      setDirty(false);
      const list = await fetch("/api/pipelines").then((r) => r.json());
      setPipelines(list.pipelines ?? []);
      toast.success("Pipeline saved");
    } catch {
      toast.error("Could not save pipeline");
    } finally {
      setSaving(false);
    }
  }

  async function loadPipeline(id: string) {
    try {
      const res = await fetch(`/api/pipelines?id=${id}`);
      const data = await res.json();
      if (data.pipeline) {
        setName(data.pipeline.name);
        setGraph(safeGraph(data.pipeline.graph));
        setCurrentPipelineId(id);
        setDirty(false);
        setSelected({});
        setRunStates({});
      }
    } catch {
      toast.error("Could not load pipeline");
    } finally {
      setListOpen(false);
    }
  }

  function newPipeline() {
    setListOpen(false);
    const starter = starterGraph(topic || "a new research question");
    setName(starter.name);
    setGraph(starter.graph);
    setCurrentPipelineId(null);
    setDirty(true);
    setSelected({});
    setRunStates({});
    toast.success("New pipeline — drag nodes, connect them, run");
  }

  /* ------------------------------- mutations ------------------------------- */

  function addNode(tool: PipelineToolId) {
    const def = TOOL_MAP[tool];
    const defaults: Record<string, string | boolean | number> =
      tool === "search" || tool === "mindmap" || tool === "brainstorm" || tool === "trends" || tool === "compare"
        ? { ["search" === tool ? "query" : tool === "compare" ? "prompt" : "topic"]: "" }
        : tool === "export"
          ? { format: "doc" }
          : tool === "output"
            ? { format: "html", include: "papers,compare,map,summary,viz", title: "Pipeline output" }
            : tool === "note"
              ? { title: "", content: "", kind: "note" }
              : tool === "outline"
                ? { topic: "" }
                : tool === "gap"
                  ? { question: "" }
                  : tool === "hypothesis"
                    ? { question: "", count: 4 }
                    : tool === "analyze"
                      ? { objective: "", dataset: "", request: "auto" }
                      : {};
    const node: PipelineNode = {
      id: uid(),
      tool,
      title: def.label,
      x: 80 + ((graph.nodes.length * 60) % 420) - pan.x / zoom,
      y: 60 + ((graph.nodes.length * 90) % 420) - pan.y / zoom,
      config: defaults,
    };
    setGraph((g) => ({ ...g, nodes: [...g.nodes, node] }));
    setSelected({ node: node.id });
    markDirty();
  }

  function updateNode(id: string, patch: Partial<PipelineNode>) {
    setGraph((g) => ({
      ...g,
      nodes: g.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
    }));
    markDirty();
  }

  function deleteNode(id: string) {
    setGraph((g) => ({
      nodes: g.nodes.filter((n) => n.id !== id),
      edges: g.edges.filter((e) => e.from !== id && e.to !== id),
    }));
    setSelected({});
    markDirty();
  }

  function duplicateNode(id: string) {
    const src = graph.nodes.find((n) => n.id === id);
    if (!src) return;
    const copy: PipelineNode = { ...src, id: uid(), x: src.x + 40, y: src.y + 60, config: { ...src.config } };
    setGraph((g) => ({ ...g, nodes: [...g.nodes, copy] }));
    setSelected({ node: copy.id });
    markDirty();
  }

  function deleteEdge(id: string) {
    setGraph((g) => ({ ...g, edges: g.edges.filter((e) => e.id !== id) }));
    setSelected({});
    markDirty();
  }

  function autoLayout() {
    try {
      const order = topoSort(graph);
      const depth = new Map<string, number>();
      for (const id of order) {
        const incoming = graph.edges.filter((e) => e.to === id);
        const d = incoming.length ? Math.max(...incoming.map((e) => (depth.get(e.from) ?? 0) + 1)) : 0;
        depth.set(id, d);
      }
      const byDepth = new Map<number, PipelineNode[]>();
      for (const n of graph.nodes) {
        const d = depth.get(n.id) ?? 0;
        byDepth.set(d, [...(byDepth.get(d) ?? []), n]);
      }
      setGraph((g) => ({
        ...g,
        nodes: g.nodes.map((n) => {
          const d = depth.get(n.id) ?? 0;
          const idx = byDepth.get(d)?.findIndex((x) => x.id === n.id) ?? 0;
          return { ...n, x: 40 + d * 280, y: 60 + idx * 130 };
        }),
      }));
      setPan({ x: 10, y: 0 });
      markDirty();
      toast.success("Layout tidied");
    } catch {
      toast.error("Cannot layout — the pipeline has a cycle");
    }
  }

  /* --------------------------------- run ----------------------------------- */

  async function run() {
    if (running) {
      setStopRequested(true);
      return;
    }
    if (graph.nodes.length === 0) return;
    const myRun = uid();
    runIdRef.current = myRun;
    setRunning(true);
    setStopRequested(false);
    let order: string[];
    try {
      order = topoSort(graph);
    } catch {
      toast.error("The pipeline contains a cycle — remove a connection");
      setRunning(false);
      return;
    }
    const states: Record<string, NodeRunState> = {};
    for (const id of order) states[id] = { status: "queued" };
    setRunStates({ ...states });

    const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
    const stepResults: Record<string, unknown> = {};
    try {
      for (const id of order) {
        if (stopRequested || runIdRef.current !== myRun) break;
        const node = nodeById.get(id)!;
        setRunStates((s) => ({ ...s, [id]: { status: "running", startedAt: Date.now() } }));
        const upstream = graph.edges
          .filter((e) => e.to === id)
          .map((e) => stepResults[e.from])
          .filter(Boolean);
        try {
          /* input keys per tool; empty values are fine — the engine infers
             them from upstream results (e.g. search ← topic text) */
          const inputKey =
            node.tool === "search"
              ? "query"
              : node.tool === "related"
                ? "title"
                : node.tool === "compare"
                  ? "prompt"
                  : node.tool === "screen"
                    ? "criteria"
                    : node.tool === "gap" || node.tool === "hypothesis"
                      ? "question"
                      : node.tool === "analyze"
                        ? "objective"
                        : node.tool === "topic" || node.tool === "draft" || node.tool === "outline"
                          ? "text"
                          : node.tool === "note"
                            ? "content"
                            : "topic";
          const input =
            (node.config?.[inputKey] as string) ??
            (node.config?.text as string) ??
            (node.config?.content as string) ??
            (node.tool === "draft" ? (node.config?.title as string) : undefined) ??
            (node.tool === "outline" ? (node.config?.topic as string) : undefined) ??
            "";
          const outcome = await executeStep(
            { tool: node.tool, input: String(input ?? ""), title: node.title, config: node.config },
            upstream as never[]
          );
          stepResults[id] = outcome.data;
          results.current[id] = { summary: outcome.summary, artifacts: outcome.artifacts };
          setRunStates((s) => ({
            ...s,
            [id]: { status: "done", durationMs: Date.now() - (s[id]?.startedAt ?? Date.now()), summary: outcome.summary },
          }));
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Step failed";
          results.current[id] = { summary: msg, artifacts: [] };
          setRunStates((s) => ({
            ...s,
            [id]: { status: "error", error: msg, durationMs: Date.now() - (s[id]?.startedAt ?? Date.now()) },
          }));
          toast.error(`${node.title}: ${msg}`);
          break;
        }
      }
    } finally {
      setRunning(false);
      setStopRequested(false);
      /* anything still queued → idle */
      setRunStates((s) => {
        const next = { ...s };
        for (const [id, st] of Object.entries(next)) {
          if (st.status === "queued") next[id] = { status: "idle" };
        }
        return next;
      });
    }
  }

  /* ------------------------------ interactions ----------------------------- */

  function canvasCoords(e: React.PointerEvent | PointerEvent): { x: number; y: number } {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (e.clientX - rect.left - pan.x) / zoom,
      y: (e.clientY - rect.top - pan.y) / zoom,
    };
  }

  function onCanvasPointerDown(e: React.PointerEvent) {
    if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset.canvasbg) return;
    setSelected({});
    panning.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  }

  useEffect(() => {
    function onMove(e: PointerEvent) {
      if (dragNode.current) {
        const { x, y } = canvasCoords(e);
        const n = dragNode.current;
        setGraph((g) => ({
          ...g,
          nodes: g.nodes.map((node) =>
            node.id === n.id ? { ...node, x: Math.round(x - n.dx), y: Math.round(y - n.dy) } : node
          ),
        }));
      } else if (panning.current) {
        setPan({
          x: panning.current.px + (e.clientX - panning.current.x),
          y: panning.current.py + (e.clientY - panning.current.y),
        });
      } else if (connecting.current) {
        const { x, y } = canvasCoords(e);
        setConnectLine({ x1: connecting.current.x, y1: connecting.current.y, x2: x, y2: y });
      }
    }
    function onUp(e: PointerEvent) {
      if (connecting.current) {
        /* drop on an input port? */
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const port = el?.closest("[data-port-in]") as HTMLElement | null;
        const to = port?.dataset.portIn;
        const from = connecting.current.from;
        if (to && to !== from) {
          setGraph((g) => {
            if (g.edges.some((x) => x.from === from && x.to === to)) return g;
            const edge: PipelineEdge = { id: uid(), from, to };
            return { ...g, edges: [...g.edges, edge] };
          });
          markDirty();
        }
        connecting.current = null;
        setConnectLine(null);
      }
      if (dragNode.current) markDirty();
      dragNode.current = null;
      panning.current = null;
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
     
  }, [pan, zoom, markDirty]);

  /* delete key removes selection */
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (selected.node) deleteNode(selected.node);
      else if (selected.edge) deleteEdge(selected.edge);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
     
  }, [selected]);

  /* --------------------------------- edges --------------------------------- */

  function edgePath(e: PipelineEdge): string {
    const a = graph.nodes.find((n) => n.id === e.from);
    const b = graph.nodes.find((n) => n.id === e.to);
    if (!a || !b) return "";
    const x1 = a.x + NODE_W;
    const y1 = a.y + NODE_H / 2;
    const x2 = b.x;
    const y2 = b.y + NODE_H / 2;
    const mx = Math.max(40, (x2 - x1) / 2);
    return `M ${x1} ${y1} C ${x1 + mx} ${y1}, ${x2 - mx} ${y2}, ${x2} ${y2}`;
  }

  const selectedNode = selected.node ? graph.nodes.find((n) => n.id === selected.node) : null;

  /* --------------------------------- render -------------------------------- */

  const canvasArea = (
    <div
      ref={canvasRef}
      data-canvasbg="1"
      className="pipeline-canvas relative flex-1 min-h-0 overflow-hidden bg-[#FBFBFD]"
      onPointerDown={onCanvasPointerDown}
      onWheel={(e) => {
        e.preventDefault();
        setZoom((z) => Math.min(1.6, Math.max(0.45, z - e.deltaY * 0.0012)));
      }}
    >
      <div
        className="absolute inset-0 origin-top-left"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
      >
        {/* edges */}
        <svg className="absolute inset-0 overflow-visible pointer-events-none" width="100%" height="100%">
          {graph.edges.map((e) => (
            <g key={e.id} className="pointer-events-auto">
              <path
                d={edgePath(e)}
                fill="none"
                stroke="transparent"
                strokeWidth={14}
                style={{ cursor: "pointer" }}
                onPointerDown={(ev) => {
                  ev.stopPropagation();
                  setSelected({ edge: e.id });
                }}
              />
              <path
                d={edgePath(e)}
                fill="none"
                stroke={selected.edge === e.id ? "#2563EB" : "#94a3b8"}
                strokeWidth={selected.edge === e.id ? 2.5 : 1.8}
                className={runStates[e.from]?.status === "done" && runStates[e.to]?.status !== "idle" ? "epi-edge-anim" : ""}
                strokeDasharray={selected.edge === e.id ? "5 4" : undefined}
              />
            </g>
          ))}
          {connectLine && (
            <path
              d={`M ${connectLine.x1} ${connectLine.y1} L ${connectLine.x2} ${connectLine.y2}`}
              fill="none"
              stroke="#2563EB"
              strokeWidth={2}
              strokeDasharray="5 4"
            />
          )}
        </svg>

        {/* nodes */}
        {graph.nodes.map((node) => {
          const def = TOOL_MAP[node.tool];
          const Icon = def?.icon ?? Boxes;
          const st = runStates[node.id]?.status ?? "idle";
          const err = runStates[node.id]?.error;
          return (
            <div
              key={node.id}
              className={cn(
                "pipeline-node absolute select-none",
                selected.node === node.id && "z-10"
              )}
              style={{ left: node.x, top: node.y, width: NODE_W }}
            >
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const { x, y } = canvasCoords(e);
                  dragNode.current = { id: node.id, dx: x - node.x, dy: y - node.y };
                  setSelected({ node: node.id });
                }}
                className={cn(
                  "bg-white rounded-xl border-2 shadow-sm hover:shadow-md transition-shadow",
                  selected.node === node.id
                    ? "border-[#2563EB] shadow-[0_0_0_4px_rgba(37,99,235,0.12)]"
                    : st === "error"
                      ? "border-red-300"
                      : st === "done"
                        ? "border-green-300"
                        : st === "running"
                          ? "border-blue-400"
                          : "border-gray-200"
                )}
              >
                <div className="flex items-center gap-2 px-2.5 pt-2.5 pb-1">
                  <span
                    className={cn(
                      "w-7 h-7 rounded-lg flex items-center justify-center text-white shrink-0",
                      def?.color ?? "bg-gray-400"
                    )}
                  >
                    {st === "running" ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : st === "done" ? (
                      <Check className="w-4 h-4" />
                    ) : st === "error" ? (
                      <X className="w-4 h-4" />
                    ) : (
                      <Icon className="w-4 h-4" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-bold text-gray-800 truncate">{node.title}</p>
                    <p className="text-[9.5px] font-semibold text-gray-400 uppercase tracking-wide">
                      {def?.label ?? node.tool}
                      {runStates[node.id]?.durationMs
                        ? ` · ${(runStates[node.id]!.durationMs! / 1000).toFixed(1)}s`
                        : st === "queued"
                          ? " · queued"
                          : ""}
                    </p>
                  </div>
                </div>
                <p className="px-2.5 pb-2.5 pt-0.5 text-[10.5px] text-gray-500 leading-snug line-clamp-2">
                  {err ?? results.current[node.id]?.summary ?? nodeSummaryPreview(node)}
                </p>
                {/* ports */}
                <div
                  data-port-in={node.id}
                  className="absolute -left-[7px] top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 border-gray-300 hover:border-[#2563EB] transition-colors"
                  title="Input"
                />
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const n = graph.nodes.find((x) => x.id === node.id)!;
                    connecting.current = { from: node.id, x: n.x + NODE_W, y: n.y + NODE_H / 2 };
                    setConnectLine({ x1: n.x + NODE_W, y1: n.y + NODE_H / 2, x2: n.x + NODE_W + 20, y2: n.y + NODE_H / 2 });
                  }}
                  className="absolute -right-[7px] top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-[#2563EB] border-2 border-white shadow cursor-crosshair hover:scale-125 transition-transform"
                  title="Drag to connect"
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* zoom hint */}
      <div className="absolute bottom-3 left-3 flex items-center gap-1 bg-white/90 backdrop-blur border border-gray-200 rounded-lg px-1 py-1 shadow-sm">
        <button
          onClick={() => setZoom((z) => Math.max(0.45, z - 0.1))}
          className="p-1.5 text-gray-500 hover:bg-gray-100 rounded"
          title="Zoom out"
          aria-label="Zoom out"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <span className="text-[11px] font-semibold text-gray-600 w-10 text-center">
          {Math.round(zoom * 100)}%
        </span>
        <button
          onClick={() => setZoom((z) => Math.min(1.6, z + 0.1))}
          className="p-1.5 text-gray-500 hover:bg-gray-100 rounded"
          title="Zoom in"
          aria-label="Zoom in"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );

  return (
    <div className={cn("flex flex-col min-h-0", fullscreen ? "fixed inset-0 z-50 bg-white" : "flex-1")}>
      {/* toolbar */}
      <div className="bg-white border-b border-gray-200 px-3 py-2 flex items-center gap-2 flex-wrap shrink-0">
        <span className="bg-emerald-100 text-emerald-700 w-8 h-8 rounded-xl flex items-center justify-center shrink-0">
          <Boxes className="w-4.5 h-4.5" />
        </span>

        {/* pipelines dropdown */}
        <div className="relative">
          <button
            onClick={() => setListOpen((o) => !o)}
            className="flex items-center gap-1.5 text-[13px] font-semibold text-gray-700 border border-gray-200 hover:border-blue-300 rounded-lg px-2.5 py-1.5 transition-colors"
          >
            Pipelines <ChevronDown className="w-3.5 h-3.5" />
          </button>
          {listOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setListOpen(false)} />
              <div className="absolute left-0 top-full mt-1.5 z-20 w-64 bg-white border border-gray-200 rounded-xl shadow-xl p-1.5">
                <button
                  onClick={newPipeline}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-blue-50 text-[13px] font-semibold text-[#2563EB]"
                >
                  <Plus className="w-4 h-4" /> New pipeline
                </button>
                {pipelines.length === 0 ? (
                  <p className="text-[12px] text-gray-400 px-2.5 py-2">No saved pipelines yet</p>
                ) : (
                  pipelines.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => loadPipeline(p.id)}
                      className={cn(
                        "w-full text-left px-2.5 py-2 rounded-lg hover:bg-gray-50 transition-colors",
                        p.id === currentPipelineId && "bg-blue-50"
                      )}
                    >
                      <div className="text-[12.5px] font-semibold text-gray-800 truncate">{p.name}</div>
                      <div className="text-[10px] text-gray-400">
                        {p.nodeCount} nodes · {new Date(p.updatedAt).toLocaleDateString()}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </>
          )}
        </div>

        <input
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setDirty(true);
          }}
          className="text-[14px] font-bold text-gray-800 bg-transparent border border-transparent hover:border-gray-200 focus:border-blue-300 rounded-lg px-2 py-1.5 focus:outline-none min-w-[140px] max-w-[260px]"
          aria-label="Pipeline name"
        />
        {dirty && <span className="text-[10px] font-semibold text-amber-600">unsaved</span>}

        <div className="flex-1" />

        <button
          onClick={autoLayout}
          className="text-[12px] font-semibold text-gray-600 border border-gray-200 hover:border-blue-300 rounded-lg px-2.5 py-1.5 transition-colors flex items-center gap-1.5"
          title="Tidy layout"
        >
          <Wand2 className="w-3.5 h-3.5" /> Tidy
        </button>
        <button
          onClick={save}
          disabled={saving}
          className="text-[12px] font-semibold text-gray-700 border border-gray-200 hover:border-emerald-400 rounded-lg px-2.5 py-1.5 transition-colors flex items-center gap-1.5 disabled:opacity-60"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Save
        </button>
        <button
          onClick={run}
          data-tour="design-run"
          aria-label="Run pipeline"
          className={cn(
            "text-[12px] font-bold text-white rounded-lg px-3.5 py-1.5 transition-colors flex items-center gap-1.5",
            running ? "bg-red-500 hover:bg-red-600" : "bg-[#2563EB] hover:bg-[#1D4ED8]"
          )}
        >
          {running ? (
            <>
              <Square className="w-3.5 h-3.5" /> Stop
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5" /> Run pipeline
            </>
          )}
        </button>
        <button
          onClick={onToggleFullscreen}
          className="hidden sm:flex p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
          title={fullscreen ? "Exit fullscreen (Esc)" : "Enter fullscreen"}
          aria-label="Toggle fullscreen"
        >
          {fullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
      </div>

      <div className="flex-1 flex min-h-0">
        {/* palette */}
        <div
          data-tour="design-palette"
          className={cn(
            "bg-white border-r border-gray-200 overflow-y-auto epi-scroll transition-all shrink-0",
            paletteOpen ? "w-[178px]" : "w-[44px]"
          )}
        >
          <button
            onClick={() => setPaletteOpen((o) => !o)}
            className="w-full flex items-center justify-between px-3 py-2.5 text-[10px] font-bold text-gray-400 uppercase tracking-wide hover:text-gray-600"
          >
            {paletteOpen ? "Blocks" : <Plus className="w-3.5 h-3.5 mx-auto" />}
            {paletteOpen && <ChevronDown className="w-3.5 h-3.5 -rotate-90" />}
          </button>
          {paletteOpen &&
            TOOLS.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => addNode(t.id)}
                  className="w-full flex items-center gap-2.5 px-3 py-2 hover:bg-gray-50 transition-colors text-left group"
                  title={t.desc}
                >
                  <span className={cn("w-7 h-7 rounded-lg flex items-center justify-center text-white shrink-0", t.color)}>
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[12px] font-semibold text-gray-700 group-hover:text-gray-900 truncate">
                      {t.label}
                    </span>
                    <span className="block text-[9px] text-gray-400 truncate">{t.desc}</span>
                  </span>
                </button>
              );
            })}
        </div>

        {canvasArea}

        {/* properties */}
        {selectedNode && (
          <div className="w-[280px] bg-white border-l border-gray-200 overflow-y-auto epi-scroll p-4 shrink-0">
            <div className="flex items-center gap-2 mb-3">
              <span
                className={cn(
                  "w-8 h-8 rounded-lg flex items-center justify-center text-white",
                  TOOL_MAP[selectedNode.tool]?.color
                )}
              >
                {(() => {
                  const Icon = TOOL_MAP[selectedNode.tool]?.icon ?? Boxes;
                  return <Icon className="w-4 h-4" />;
                })()}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-bold text-gray-800 truncate">{selectedNode.title}</p>
                <p className="text-[10px] font-semibold text-gray-400 uppercase">
                  {TOOL_MAP[selectedNode.tool]?.label}
                </p>
              </div>
              <button
                onClick={() => setSelected({})}
                className="p-1 text-gray-400 hover:text-gray-600"
                aria-label="Close properties"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
              Node name
            </label>
            <input
              value={selectedNode.title}
              onChange={(e) => updateNode(selectedNode.id, { title: e.target.value })}
              className="w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold focus:outline-none focus:border-blue-400 mb-3"
            />

            <NodeConfig node={selectedNode} onChange={(cfg) => updateNode(selectedNode.id, { config: cfg })} />

            {/* last run */}
            {results.current[selectedNode.id] && (
              <div className="mt-4 bg-gray-50 border border-gray-200 rounded-xl p-3">
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
                  Last run
                </p>
                <p className="text-[12px] text-gray-700 leading-snug">
                  {results.current[selectedNode.id].summary}
                </p>
                {results.current[selectedNode.id].artifacts.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {results.current[selectedNode.id].artifacts.slice(0, 6).map((a, i) => (
                      <li key={i} className="text-[11px] text-gray-500 flex items-start gap-1.5">
                        <span className="w-1 h-1 rounded-full bg-blue-400 mt-1.5 shrink-0" />
                        {a}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="flex gap-2 mt-4">
              <button
                onClick={() => duplicateNode(selectedNode.id)}
                className="flex-1 text-[12px] font-semibold border border-gray-200 hover:border-blue-300 text-gray-600 rounded-lg py-2 flex items-center justify-center gap-1.5 transition-colors"
              >
                <Copy className="w-3.5 h-3.5" /> Duplicate
              </button>
              <button
                onClick={() => deleteNode(selectedNode.id)}
                className="flex-1 text-[12px] font-semibold border border-red-100 hover:border-red-300 text-red-600 rounded-lg py-2 flex items-center justify-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </button>
            </div>
            <p className="text-[10px] text-gray-300 mt-3 text-center">
              Drag from the blue dot → connect · Del key deletes
            </p>
          </div>
        )}
      </div>

      {/* empty state */}
      {graph.nodes.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="text-center pointer-events-auto">
            <Boxes className="w-12 h-12 text-gray-200 mx-auto mb-3" />
            <p className="text-sm font-semibold text-gray-500">Empty canvas</p>
            <p className="text-xs text-gray-400 mt-1">
              Add blocks from the left palette, connect them, and press Run
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function nodeSummaryPreview(node: PipelineNode): string {
  const v =
    (node.config?.query as string) ||
    (node.config?.prompt as string) ||
    (node.config?.question as string) ||
    (node.config?.objective as string) ||
    (node.config?.topic as string) ||
    (node.config?.criteria as string) ||
    (node.config?.text as string) ||
    (node.config?.title as string) ||
    (node.config?.content as string) ||
    (node.config?.instructions as string) ||
    "";
  if (node.tool === "output") {
    const el = ((node.config?.include as string) ?? "papers,compare,map,summary,viz")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const fmt = String(node.config?.format ?? "html").toUpperCase();
    return `${el.length ? el.join(", ") : "nothing"} → ${fmt === "WRITE" ? "Write doc" : fmt}`;
  }
  if (v) return v;
  const inferrable = ["search", "compare", "mindmap", "brainstorm", "trends", "topic", "summarize", "draft", "note", "outline"];
  if (inferrable.includes(node.tool))
    return "Auto — inferred from connected nodes";
  return TOOL_MAP[node.tool]?.desc || "";
}

function NodeConfig({
  node,
  onChange,
}: {
  node: PipelineNode;
  onChange: (cfg: Record<string, string | boolean | number>) => void;
}) {
  const cfg = node.config ?? {};
  const set = (k: string, v: string | boolean | number) => onChange({ ...cfg, [k]: v });

  const textField = (key: string, label: string, placeholder: string, textarea = false) => (
    <div className="mb-3">
      <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
        {label}
      </label>
      {textarea ? (
        <textarea
          value={(cfg[key] as string) ?? ""}
          onChange={(e) => set(key, e.target.value)}
          placeholder={placeholder}
          rows={3}
          className="w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-[12px] focus:outline-none focus:border-blue-400 resize-y"
        />
      ) : (
        <input
          value={(cfg[key] as string) ?? ""}
          onChange={(e) => set(key, e.target.value)}
          placeholder={placeholder}
          className="w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-[12px] focus:outline-none focus:border-blue-400"
        />
      )}
    </div>
  );

  switch (node.tool) {
    case "topic":
      return textField("text", "Topic text", "e.g. SGLT2 inhibitors in heart failure", true);
    case "search":
      return (
        <>
          {textField("query", "Search query (empty = use upstream topic)", "e.g. SGLT2 inhibitors heart failure trials", true)}
          <label className="flex items-center gap-2 mb-2 cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.autoSave === true}
              onChange={(e) => set("autoSave", e.target.checked)}
              className="accent-blue-600"
            />
            <span className="text-[12px] text-gray-600 font-medium">Auto-save results to Review</span>
          </label>
          {cfg.autoSave === true && (
            <div className="mb-3">
              <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
                Save top N
              </label>
              <input
                type="number"
                min={1}
                max={10}
                value={Number(cfg.maxSave ?? 5)}
                onChange={(e) => set("maxSave", Number(e.target.value))}
                className="w-20 border border-gray-200 rounded-lg px-2.5 py-1.5 text-[12px] focus:outline-none focus:border-blue-400"
              />
            </div>
          )}
        </>
      );
    case "related":
      return textField("title", "Seed paper (empty = first upstream paper)", "Paste a paper title", true);
    case "compare":
      return textField("prompt", "What to compare (empty = upstream topic)", "e.g. sample size, endpoint, effect size", true);
    case "mindmap":
    case "brainstorm":
    case "trends":
      return textField("topic", "Topic (empty = upstream topic)", "e.g. epigenetic biomarkers");
    case "screen":
      return (
        <>
          {textField("criteria", "Inclusion criteria", "e.g. human cohorts, n > 50, clinical endpoints", true)}
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.apply === true}
              onChange={(e) => set("apply", e.target.checked)}
              className="accent-rose-600"
            />
            <span className="text-[12px] text-gray-600 font-medium">Apply decisions to Review board</span>
          </label>
        </>
      );
    case "summarize":
      return <p className="text-[12px] text-gray-500 leading-relaxed">Summarizes everything connected upstream (papers, comparisons, notes).</p>;
    case "gap":
      return (
        <>
          {textField("question", "Research question (empty = upstream topic)", "e.g. role of DNMT3A in clonal hematopoiesis")}
          <p className="text-[11px] text-gray-400 leading-relaxed">
            Compares the literature (your papers + a live sweep) against the question. Every finding gets an
            evidence tier (established → unvalidated hypothesis); a missing search hit is never reported as novelty.
          </p>
        </>
      );
    case "hypothesis":
      return (
        <>
          {textField("question", "Research question (empty = upstream topic)", "e.g. does methylation drive X?")}
          <div className="mb-3">
            <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1.5">
              Hypotheses to generate
            </label>
            <div className="flex gap-1.5">
              {[3, 4, 5].map((n) => (
                <button
                  key={n}
                  onClick={() => set("count", n)}
                  className={cn(
                    "text-[11.5px] font-semibold w-10 py-1.5 rounded-lg border transition-colors",
                    Number(cfg.count ?? 4) === n
                      ? "bg-pink-100 border-pink-300 text-pink-700"
                      : "border-gray-200 text-gray-500 hover:bg-gray-50"
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <p className="text-[11px] text-gray-400 leading-relaxed">
            Each hypothesis comes with rationale, evidence, mechanism, expected outcomes, alternatives,
            confounders, a validation strategy and a confidence grade.
          </p>
        </>
      );
    case "analyze":
      return (
        <>
          {textField("objective", "Analysis objective (empty = upstream text)", "e.g. compare treatment effect between groups")}
          <div className="mb-3">
            <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1.5">
              Analysis type
            </label>
            <select
              value={String(cfg.request ?? "auto")}
              onChange={(e) => set("request", e.target.value)}
              className="w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-[12px] focus:outline-none focus:border-emerald-400 bg-white"
            >
              {[
                ["auto", "Auto — recommend from the data"],
                ["describe", "Descriptive statistics only"],
                ["compare-groups", "Compare groups (t / ANOVA / non-parametric)"],
                ["correlate", "Correlations + multiple-testing correction"],
                ["regress", "Regression (OLS / logistic)"],
                ["chi-square", "Categorical association"],
                ["pca", "PCA"],
                ["cluster", "Clustering (k-means)"],
                ["meta", "Meta-analysis (needs effect+SE rows)"],
                ["ml", "Machine learning + CV"],
              ].map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="mb-3">
            <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
              Dataset (JSON: columns/rows/outcome/groupColumn)
            </label>
            <textarea
              value={String(cfg.dataset ?? "")}
              onChange={(e) => set("dataset", e.target.value)}
              placeholder={'{"outcome":"score","groupColumn":"arm","columns":[{"name":"score","values":[3,4,5]},{"name":"arm","values":["drug","drug","placebo"]}]}'}
              rows={4}
              className="w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-[11px] font-mono focus:outline-none focus:border-emerald-400 bg-white"
            />
          </div>
          <p className="text-[11px] text-gray-400 leading-relaxed">
            The engine checks assumptions (normality, variance, expected counts) BEFORE selecting a test —
            nothing is auto-chosen without them. Statistics and ML are computed deterministically; AI only interprets.
          </p>
        </>
      );
    case "draft":
      return (
        <>
          <div className="mb-3">
            <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
              Output type
            </label>
            <div className="flex gap-1.5">
              {(["literature", "paper"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => set("type", t)}
                  className={cn(
                    "text-[11.5px] font-semibold px-3 py-1.5 rounded-lg transition-colors border",
                    (cfg.type ?? "literature") === t
                      ? "bg-orange-100 border-orange-300 text-orange-700"
                      : "border-gray-200 text-gray-500 hover:bg-gray-50"
                  )}
                >
                  {t === "literature" ? "Literature review" : "Research paper (IMRaD)"}
                </button>
              ))}
            </div>
          </div>
          {textField("title", "Document title", "Literature review — …")}
          {textField("instructions", "Instructions (optional)", "e.g. focus on clinical trials", true)}
          <p className="text-[11px] text-gray-400 leading-relaxed">
            Uses papers + comparison connected upstream (or your Review-included papers).
          </p>
        </>
      );
    case "note":
      return (
        <>
          {textField("title", "Note title (empty = auto)", "e.g. Key insight from screening")}
          {textField("content", "Note text (empty = use upstream content)", "Write the note…", true)}
          <p className="text-[11px] text-gray-400 leading-relaxed">
            Saved to the Review stage — appears with your other notes.
          </p>
        </>
      );
    case "outline":
      return (
        <>
          {textField("topic", "Topic (empty = upstream topic)", "e.g. SGLT2 inhibitors in heart failure")}
          <p className="text-[11px] text-gray-400 leading-relaxed">
            Generates a structured outline — also saved to Write as an editable document.
          </p>
        </>
      );
    case "output": {
      const ELEMENTS = [
        { key: "papers", label: "Papers" },
        { key: "compare", label: "Comparison table" },
        { key: "map", label: "Topic map" },
        { key: "summary", label: "Summary text" },
        { key: "viz", label: "Visualizations" },
      ];
      const formats = [
        { key: "html", label: "HTML (.html)" },
        { key: "doc", label: "Word (.doc)" },
        { key: "md", label: "Markdown (.md)" },
        { key: "json", label: "JSON (.json)" },
        { key: "write", label: "Save to Write (editable)" },
      ];
      const picked = ((cfg.include as string) ?? "papers,compare,map,summary")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const toggleEl = (key: string) => {
        const next = picked.includes(key) ? picked.filter((k) => k !== key) : [...picked, key];
        set("include", next.join(","));
      };
      const cur = ((cfg.format as string) ?? "html").toLowerCase();
      return (
        <div>
          <div className="mb-3">
            <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1.5">
              Elements to include (only these appear in the output)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ELEMENTS.map((el) => (
                <button
                  key={el.key}
                  onClick={() => toggleEl(el.key)}
                  className={cn(
                    "text-[11px] font-semibold px-2.5 py-1 rounded-lg border transition-colors",
                    picked.includes(el.key)
                      ? "bg-lime-100 border-lime-400 text-lime-800"
                      : "border-gray-200 text-gray-400 hover:bg-gray-50"
                  )}
                >
                  {picked.includes(el.key) && <Check className="w-3 h-3 inline mr-0.5" />}
                  {el.label}
                </button>
              ))}
            </div>
            {picked.length === 0 && (
              <p className="text-[10px] text-amber-600 mt-1.5">Pick at least one element.</p>
            )}
          </div>
          <div className="mb-3">
            <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1.5">
              File format
            </label>
            <select
              value={cur}
              onChange={(e) => set("format", e.target.value)}
              className="w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-[12px] focus:outline-none focus:border-lime-400 bg-white"
            >
              {formats.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
          {textField("title", "Output title", "Pipeline output")}
          <p className="text-[11px] text-gray-400 leading-relaxed">
            Only the ticked elements are written, in clean tables — nothing else. “Save to Write”
            stores the same selection as an editable document. Use several Output nodes for several
            formats at once.
          </p>
        </div>
      );
    }
    case "document":
      return (
        <>
          {textField("title", "Document title", "Pipeline results")}
          <p className="text-[11px] text-gray-400 leading-relaxed leading-snug">
            Gathers everything from connected nodes (papers, comparison table, map, summary) and
            saves it as one editable document in Write.
          </p>
        </>
      );
    case "export":
      return (
        <div className="mb-3">
          <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
            Format
          </label>
          <select
            value={(cfg.format as string) ?? "doc"}
            onChange={(e) => set("format", e.target.value)}
            className="w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-[12px] focus:outline-none focus:border-blue-400 bg-white"
          >
            <option value="doc">Word (.doc)</option>
            <option value="md">Markdown (.md)</option>
            <option value="html">HTML (.html)</option>
            <option value="json">JSON bundle (.json)</option>
            <option value="standalone">Single HTML — everything, styled</option>
          </select>
          <p className="text-[11px] text-gray-400 mt-2 leading-relaxed">
            The download automatically carries the pipeline&apos;s results (comparison table, map) wherever the columns were placed.
          </p>
        </div>
      );
    default:
      return null;
  }
}

/* ================================= DESIGN ================================== */

export default function DesignView() {
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setFullscreen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      {/* fullscreen launcher strip */}
      {!fullscreen && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="bg-white border-b border-gray-200 px-5 py-2.5 flex items-center gap-3 shrink-0">
            <span className="bg-emerald-100 text-emerald-700 w-8 h-8 rounded-xl flex items-center justify-center">
              <Boxes className="w-4.5 h-4.5" />
            </span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-serif-epi text-xl font-semibold text-gray-800">Design</h1>
                <span className="bg-emerald-100 text-emerald-600 text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wide">
                  Visual pipeline
                </span>
              </div>
              <p className="text-[11px] text-gray-400">
                Place blocks on the canvas, connect them into your research pipeline, edit anything — then run it end to end
              </p>
            </div>
            <button
              onClick={() => setFullscreen(true)}
              className="text-[12px] font-semibold text-gray-600 border border-gray-200 hover:border-emerald-300 rounded-lg px-3 py-1.5 transition-colors flex items-center gap-1.5 shrink-0"
            >
              <Maximize2 className="w-3.5 h-3.5" /> Fullscreen
            </button>
          </div>
          <DesignCanvas fullscreen={false} onToggleFullscreen={() => setFullscreen(true)} />
        </div>
      )}
      {fullscreen && (
        <DesignCanvasFullscreen onExit={() => setFullscreen(false)} />
      )}
    </>
  );
}

function DesignCanvasFullscreen({ onExit }: { onExit: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-white flex flex-col">
      <div className="bg-white border-b border-gray-200 px-4 py-2 flex items-center gap-2 shrink-0">
        <span className="text-[12px] font-bold text-gray-500 uppercase tracking-wide">
          Pipeline designer — fullscreen
        </span>
        <span className="text-[11px] text-gray-300">Esc to exit</span>
        <div className="flex-1" />
        <button
          onClick={onExit}
          className="text-[12px] font-semibold text-gray-600 border border-gray-200 hover:border-emerald-300 rounded-lg px-3 py-1.5 flex items-center gap-1.5 transition-colors"
        >
          <Minimize2 className="w-3.5 h-3.5" /> Exit fullscreen
        </button>
      </div>
      <DesignCanvas fullscreen onToggleFullscreen={onExit} />
    </div>
  );
}
