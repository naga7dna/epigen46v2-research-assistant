"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Bot,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Columns3,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Loader2,
  Map as MapIcon,
  Maximize2,
  MessageSquare,
  Paperclip,
  PenLine,
  Play,
  Search,
  Send,
  Sigma,
  Sparkles,
  Table2,
  Target,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { useEpigenStore } from "@/lib/store";
import { apiPost } from "@/lib/client-ai";
import { startAgentRun } from "@/lib/agent-runner";
import { parseFileToDataset } from "@/lib/dataset-parse";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type {
  AgentChatMessage,
  AgentCycleState,
  AgentPlan,
  AgentRunSummary,
  AgentStep,
  AgentStepLog,
  CompareTableData,
  GapReport,
  HypothesisReport,
  Paper,
  PipelineToolId,
} from "@/lib/types";

/* ------------------------------ small pieces ------------------------------- */

const TOOL_ICON: Partial<Record<PipelineToolId, React.ElementType>> = {
  topic: MessageSquare,
  search: Search,
  related: FileText,
  compare: Columns3,
  mindmap: MapIcon,
  brainstorm: Sparkles,
  trends: TrendingUp,
  screen: Check,
  summarize: Brain,
  gap: Target,
  hypothesis: FlaskConical,
  analyze: Sigma,
  dataset: FileSpreadsheet,
  draft: PenLine,
  export: Download,
};

/* ---------------------- quick-mode chat (ChatGPT-style) -------------------- */

/** minimal safe markdown → JSX (bold/italic/code, lists, tables, headings).
 *  Everything renders as React nodes; no dangerouslySetInnerHTML. */
function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`|\[\d+\])/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("**")) out.push(<b key={`${keyPrefix}-b${k++}`}>{tok.slice(2, -2)}</b>);
    else if (tok.startsWith("`")) out.push(<code key={`${keyPrefix}-c${k++}`} className="px-1 py-0.5 bg-gray-100 rounded text-[11.5px]">{tok.slice(1, -1)}</code>);
    else if (tok.startsWith("[")) out.push(<sup key={`${keyPrefix}-s${k++}`} className="text-[#2563EB] font-semibold">{tok.slice(1, -1)}</sup>);
    else out.push(<i key={`${keyPrefix}-i${k++}`}>{tok.slice(1, -1)}</i>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function MarkdownAnswer({ text }: { text: string }) {
  const lines = text.split("\n");
  const nodes: React.ReactNode[] = [];
  let listItems: React.ReactNode[] = [];
  let tableRows: string[][] = [];

  const flushList = (key: string) => {
    if (listItems.length) {
      nodes.push(<ul key={`ul-${key}`} className="list-disc pl-5 space-y-1 my-1.5">{listItems}</ul>);
      listItems = [];
    }
  };
  const flushTable = (key: string) => {
    if (tableRows.length > 1) {
      const [head, ...body] = tableRows;
      nodes.push(
        <div key={`tbl-${key}`} className="overflow-x-auto my-2">
          <table className="w-full text-[12px] border-collapse">
            <thead>
              <tr>{head.map((h, i) => <th key={i} className="border border-gray-200 bg-gray-50 px-2 py-1 text-left font-semibold">{renderInline(h, `th${i}`)}</th>)}</tr>
            </thead>
            <tbody>
              {body.map((r, ri) => (
                <tr key={ri}>{r.map((c, ci) => <td key={ci} className="border border-gray-200 px-2 py-1">{renderInline(c, `td${ri}${ci}`)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    tableRows = [];
  };

  lines.forEach((raw, idx) => {
    const line = raw.trimEnd();
    const key = String(idx);
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const cells = line.trim().slice(1, -1).split("|").map((c) => c.trim());
      if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) tableRows.push(cells);
      return;
    }
    flushTable(key);
    if (/^\s*[-*]\s+/.test(line)) {
      listItems.push(<li key={`li-${key}`}>{renderInline(line.replace(/^\s*[-*]\s+/, ""), `li${key}`)}</li>);
      return;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      listItems.push(<li key={`li-${key}`} className="list-decimal">{renderInline(line.replace(/^\s*\d+\.\s+/, ""), `ol${key}`)}</li>);
      return;
    }
    flushList(key);
    if (/^###\s+/.test(line)) nodes.push(<h4 key={key} className="font-bold text-[13px] text-gray-800 mt-2 mb-0.5">{renderInline(line.replace(/^###\s+/, ""), key)}</h4>);
    else if (/^##\s+/.test(line)) nodes.push(<h3 key={key} className="font-bold text-[14px] text-gray-800 mt-2.5 mb-1">{renderInline(line.replace(/^##\s+/, ""), key)}</h3>);
    else if (/^#\s+/.test(line)) nodes.push(<h3 key={key} className="font-bold text-[15px] text-gray-900 mt-2.5 mb-1">{renderInline(line.replace(/^#\s+/, ""), key)}</h3>);
    else if (line.trim() === "") nodes.push(<div key={key} className="h-1.5" />);
    else nodes.push(<p key={key} className="my-1 leading-relaxed">{renderInline(line, key)}</p>);
  });
  flushList("end");
  flushTable("end");
  return <div className="text-[13px] text-gray-800">{nodes}</div>;
}

function ChatBubble({ msg, pending }: { msg: AgentChatMessage; pending: boolean }) {
  return (
    <div className="space-y-2.5">
      {/* user question */}
      <div className="flex justify-end">
        <div className="max-w-[85%] bg-[#2563EB] text-white rounded-2xl rounded-br-md px-3.5 py-2.5 shadow-sm">
          <p className="text-[13px] font-medium whitespace-pre-wrap">{msg.question}</p>
          {msg.datasetSummary && (
            <p className="text-[10.5px] mt-1 flex items-center gap-1 text-blue-100">
              <FileSpreadsheet className="w-3 h-3" /> {msg.datasetSummary}
            </p>
          )}
        </div>
      </div>
      {/* agent answer */}
      <div className="flex gap-2">
        <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#2563EB] via-violet-500 to-fuchsia-500 flex items-center justify-center shrink-0 mt-0.5">
          <Bot className="w-3.5 h-3.5 text-white" />
        </span>
        <div className="max-w-[88%] bg-white border border-gray-200 rounded-2xl rounded-tl-md px-4 py-3 shadow-sm">
          {pending && !msg.answer ? (
            <div className="flex items-center gap-2 text-[12.5px] text-gray-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Searching research papers and thinking…
            </div>
          ) : (
            <>
              <MarkdownAnswer text={msg.answer} />
              {!!msg.papers?.length && (
                <div className="mt-3 pt-3 border-t border-gray-100 space-y-1.5">
                  <p className="text-[10.5px] font-bold text-gray-400 uppercase tracking-wide flex items-center gap-1">
                    <FileText className="w-3 h-3" /> Research papers ({msg.papers.length})
                  </p>
                  {msg.papers.map((p, i) => (
                    <div key={i} className="flex items-start gap-2 text-[11.5px] leading-snug">
                      <span className="text-[#2563EB] font-bold shrink-0">[{i + 1}]</span>
                      <div className="min-w-0">
                        {p.url ? (
                          <a href={p.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-gray-700 hover:text-[#2563EB] hover:underline inline-flex items-center gap-0.5">
                            {p.title} <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                          </a>
                        ) : (
                          <span className="font-semibold text-gray-700">{p.title}</span>
                        )}
                        <span className="text-gray-400">
                          {" "}— {p.authors || "Unknown"}{p.year ? ` (${p.year})` : ""}{p.journal ? `, ${p.journal}` : ""}
                          {p.citationCount != null ? ` · ${p.citationCount} citations` : ""}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ThinkingBlock({
  text,
  done,
  seconds,
}: {
  text: string;
  done: boolean;
  seconds?: number;
}) {
  const [open, setOpen] = useState(!done);
  return (
    <div className="border border-gray-200 rounded-xl overflow-hidden bg-white">
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-2 px-3 py-2.5 hover:bg-gray-50 transition-colors text-left"
      >
        <Brain className={cn("w-4 h-4", done ? "text-gray-400" : "text-violet-500")} />
        {done ? (
          <span className="text-[12.5px] font-semibold text-gray-500">
            Thought{seconds ? ` for ${seconds}s` : ""}
          </span>
        ) : (
          <span className="text-[13px] font-medium epi-thinking">Thinking…</span>
        )}
        <span className="ml-auto">
          {open ? (
            <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-gray-400" />
          )}
        </span>
      </button>
      {open && (
        <p className="px-4 pb-3.5 text-[12.5px] text-gray-600 leading-relaxed border-t border-gray-100 pt-2.5">
          {text}
        </p>
      )}
    </div>
  );
}

function StepCard({ log }: { log: AgentStepLog }) {
  const [open, setOpen] = useState(false);
  const Icon = TOOL_ICON[log.step.tool] ?? Sparkles;
  return (
    <div
      className={cn(
        "border rounded-xl overflow-hidden bg-white transition-colors",
        log.status === "error"
          ? "border-red-200"
          : log.status === "done"
            ? "border-green-200"
            : log.status === "running"
              ? "border-blue-300"
              : "border-gray-200"
      )}
    >
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-gray-50 transition-colors text-left"
      >
        <span
          className={cn(
            "w-7 h-7 rounded-lg flex items-center justify-center shrink-0 text-white",
            log.status === "done"
              ? "bg-green-500"
              : log.status === "error"
                ? "bg-red-400"
                : log.status === "running"
                  ? "bg-blue-500"
                  : "bg-gray-300"
          )}
        >
          {log.status === "running" ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : log.status === "done" ? (
            <Check className="w-4 h-4" />
          ) : log.status === "error" ? (
            <X className="w-4 h-4" />
          ) : (
            <Icon className="w-4 h-4" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-gray-800">{log.step.title}</p>
          <p className="text-[11px] text-gray-400 truncate">
            {log.summary ?? log.step.input.slice(0, 80) ?? log.step.why}
          </p>
        </div>
        {log.durationMs !== undefined && (
          <span className="text-[10px] text-gray-400 shrink-0 flex items-center gap-1">
            <Clock className="w-3 h-3" />
            {(log.durationMs / 1000).toFixed(1)}s
          </span>
        )}
      </button>
      {open && (
        <div className="border-t border-gray-100 bg-gray-50/70 px-3.5 py-3">
          <p className="text-[11px] text-gray-500 mb-2">
            <span className="font-bold uppercase tracking-wide text-gray-400">Why: </span>
            {log.step.why}
          </p>
          <p className="text-[11px] text-gray-500 mb-2">
            <span className="font-bold uppercase tracking-wide text-gray-400">Input: </span>
            {log.step.input}
          </p>
          {log.error && <p className="text-[12px] text-red-600">{log.error}</p>}
          {log.artifacts && log.artifacts.length > 0 && (
            <ul className="space-y-1">
              {log.artifacts.slice(0, 8).map((a, i) => (
                <li key={i} className="text-[11.5px] text-gray-600 flex items-start gap-1.5">
                  <span className="w-1 h-1 rounded-full bg-violet-400 mt-1.5 shrink-0" />
                  {a}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------ run (one goal) ----------------------------- */
/* AgentCycleState (the run's shape) lives in types.ts; the run loop itself
 * lives in src/lib/agent-runner.ts (module level) so it survives the view
 * switches Full Agent mode performs. This component only renders cycles. */

function AgentRunner({
  cycle,
  onFinish,
}: {
  cycle: AgentCycleState;
  onFinish: (c: AgentCycleState) => void;
}) {
  return (
    <div className="space-y-2.5">
      {/* user bubble */}
      <div className="flex justify-end">
        <div className="bg-[#2563EB] text-white rounded-2xl rounded-br-md px-4 py-2.5 max-w-[85%] shadow-sm">
          <p className="text-[13.5px] font-medium leading-relaxed">{cycle.goal}</p>
        </div>
      </div>

      {/* thinking */}
      {(cycle.phase === "planning" || cycle.planThinking) && (
        <ThinkingBlock
          text={
            cycle.planThinking ||
            "Understanding the goal, checking what evidence exists in the workspace, and designing the shortest path to an answer…"
          }
          done={cycle.phase !== "planning"}
          seconds={cycle.planSeconds}
        />
      )}

      {/* plan + steps */}
      {cycle.steps.map((log, i) => (
        <StepCard key={i} log={log} />
      ))}

      {/* reporting */}
      {cycle.phase === "reporting" && (
        <div className="border border-blue-200 rounded-xl bg-white px-3 py-2.5 flex items-center gap-2.5">
          <Loader2 className="w-4 h-4 text-blue-500 animate-spin" />
          <span className="text-[13px] font-medium epi-thinking">
            Writing the final report from everything I found…
          </span>
        </div>
      )}

      {/* done card */}
      {cycle.phase === "done" && (
        <div className="bg-gradient-to-r from-emerald-50 to-blue-50 border border-emerald-200 rounded-2xl p-4 epi-fade-up">
          <div className="flex items-center gap-2 mb-1.5">
            <span className="w-7 h-7 rounded-full bg-emerald-500 flex items-center justify-center">
              <Check className="w-4 h-4 text-white" />
            </span>
            <h4 className="text-sm font-bold text-gray-800">
              {cycle.documentId ? "Research complete — report ready" : "Research complete"}
            </h4>
          </div>
          <p className="text-[12px] text-gray-600 leading-relaxed mb-3">
            {cycle.steps.filter((s) => s.status === "done").length} steps finished
            {cycle.documentId ? ` · document “${cycle.docTitle ?? "report"}” saved in Write` : ""}.
            Every AI call is logged in the thinking panel (bottom-right).
          </p>
          {cycle.documentId && (
            <div className="flex gap-2 flex-wrap">
              <button
                onClick={() => useEpigenStore.getState().openDocument(cycle.documentId!)}
                className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[12px] font-semibold px-3.5 py-2 rounded-lg transition-colors flex items-center gap-1.5"
              >
                <PenLine className="w-3.5 h-3.5" /> Open & edit document
              </button>
              <button
                onClick={() => useEpigenStore.getState().setView("export")}
                className="border border-gray-200 bg-white hover:border-blue-300 text-gray-700 text-[12px] font-semibold px-3.5 py-2 rounded-lg transition-colors flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Download everything
              </button>
            </div>
          )}
        </div>
      )}

      {/* error */}
      {cycle.phase === "error" && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 flex items-start gap-2.5">
          <X className="w-4 h-4 text-red-500 mt-0.5 shrink-0" />
          <div>
            <p className="text-[13px] font-semibold text-red-700">Something went wrong</p>
            <p className="text-[12px] text-red-600 mt-0.5">{cycle.error}</p>
          </div>
        </div>
      )}

      {cycle.phase === "executing" && cycle.steps.every((s) => s.status === "done") && (
        <p className="text-[11px] text-gray-400 text-center">Finishing up…</p>
      )}

      {/* signal completion once */}
      <FinishSignal cycle={cycle} onFinish={onFinish} />
    </div>
  );
}

function FinishSignal({ cycle, onFinish }: { cycle: AgentCycleState; onFinish: (c: AgentCycleState) => void }) {
  const fired = useRef(false);
  useEffect(() => {
    if ((cycle.phase === "done" || cycle.phase === "error") && !fired.current) {
      fired.current = true;
      onFinish(cycle);
    }
  }, [cycle, onFinish]);
  return null;
}

/* ================================= AGENT =================================== */
/* (tool→view mapping for Full Agent mode lives in src/lib/agent-runner.ts) */

const EXAMPLES = [
  "Survey recent research on SGLT2 inhibitors in heart failure and draft a literature review",
  "Compare anticholinergic medications for Alzheimer's biomarkers in a table, then summarize",
  "Find gaps in DNA methylation research in colorectal cancer and propose study ideas",
  "Map the landscape of gut microbiome and depression, screen key papers, and write a report",
];

export default function AgentView() {
  const sidebarMode = useEpigenStore((s) => s.sidebarMode);
  const agentRuns = useEpigenStore((s) => s.agentRuns);
  const setAgentRuns = useEpigenStore((s) => s.setAgentRuns);
  const upsertAgentRun = useEpigenStore((s) => s.upsertAgentRun);
  const lastAgentGoal = useEpigenStore((s) => s.lastAgentGoal);
  const setLastAgentGoal = useEpigenStore((s) => s.setLastAgentGoal);
  /* live run state lives in the STORE: the module-level runner keeps going
   * while Full Agent mode switches views (which unmounts this component) */
  const cycles = useEpigenStore((s) => s.agentCycles);
  const busy = useEpigenStore((s) => s.agentBusy);
  const gapReport = useEpigenStore((s) => s.gapReport);
  const hypothesisReport = useEpigenStore((s) => s.hypothesisReport);
  /* quick-mode chat + attached dataset */
  const agentChat = useEpigenStore((s) => s.agentChat);
  const agentDataset = useEpigenStore((s) => s.agentDataset);
  const setAgentDataset = useEpigenStore((s) => s.setAgentDataset);
  const [goal, setGoal] = useState(lastAgentGoal);
  const [fullAgent, setFullAgent] = useState(true);
  const [parsingFile, setParsingFile] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/agent");
        const data = await res.json();
        setAgentRuns(data.runs ?? []);
      } catch {
        /* offline */
      }
    })();
  }, [setAgentRuns]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [cycles, agentChat]);

  /** parse an attached CSV/XLSX in the browser and stage it for the next run */
  async function onAttachFile(file: File | undefined) {
    if (!file) return;
    if (!/\.(csv|xlsx|xls|tsv)$/i.test(file.name)) {
      toast.error("Only .csv, .xlsx and .xls files are supported");
      return;
    }
    setParsingFile(true);
    try {
      const ds = await parseFileToDataset(file);
      setAgentDataset(ds);
      toast.success(`Understood ${file.name}: ${ds.rowCount} rows × ${ds.columnCount} columns`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not read that file");
    } finally {
      setParsingFile(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function runAgent(rawGoal: string) {
    const trimmed = rawGoal.trim();
    if (!trimmed || busy) return;
    /* guests get the login gate once; accounts and chosen guests run through */
    if (!useEpigenStore.getState().user && !useEpigenStore.getState().gateDismissed) {
      useEpigenStore.getState().openLoginGate(
        "Sign in to launch the Research Agent — guests can continue too.",
        () => void startAgentRun(trimmed, fullAgent)
      );
      return;
    }
    setGoal("");
    void startAgentRun(trimmed, fullAgent);
  }

  async function deleteRun(id: string) {
    try {
      await fetch(`/api/agent?id=${id}`, { method: "DELETE" });
      setAgentRuns(useEpigenStore.getState().agentRuns.filter((r) => r.id !== id));
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="flex-1 overflow-y-auto epi-scroll">
      <div className={`${sidebarMode === "rail" ? "max-w-4xl" : "max-w-3xl"} mx-auto p-5 sm:p-7 transition-all`}>
        {/* header */}
        <div className="flex items-start gap-3 mb-5">
          <span className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#2563EB] via-violet-500 to-fuchsia-500 flex items-center justify-center shadow-md shrink-0">
            <Bot className="w-5 h-5 text-white" />
          </span>
          <div className="flex-1">
            <div className="flex items-center gap-2.5">
              <h1 className="font-serif-epi text-3xl font-semibold text-gray-800">Research Agent</h1>
              <span className="bg-gradient-to-r from-blue-600 to-fuchsia-600 bg-clip-text text-transparent text-[10px] font-bold uppercase tracking-wide mt-1">
                autonomous
              </span>
            </div>
            <p className="text-sm text-gray-500 mt-1.5 leading-relaxed">
              Give it one goal — it plans the workflow, searches, compares, screens, and writes
              the report. Every step runs live in front of you.
            </p>
            <div className="flex flex-wrap gap-1.5 mt-3">
              {[
                { icon: Search, label: "literature search" },
                { icon: Columns3, label: "study comparison" },
                { icon: Target, label: "research gaps" },
                { icon: FlaskConical, label: "hypotheses" },
                { icon: Sigma, label: "statistics & ML" },
                { icon: PenLine, label: "report writing" },
              ].map(({ icon: Ico, label }) => (
                <span
                  key={label}
                  className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-gray-500 bg-gray-50 border border-gray-100 rounded-full px-2.5 py-1"
                >
                  <Ico className="w-3 h-3 text-[#2563EB]" /> {label}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* ChatGPT-style quick answers (non-Full-Agent mode) */}
        {agentChat.length > 0 && (
          <div className="space-y-6 mb-6">
            {agentChat.map((m) => (
              <ChatBubble key={m.id} msg={m} pending={busy && !m.answer} />
            ))}
          </div>
        )}

        {/* empty state: examples + history */}
        {cycles.length === 0 && agentChat.length === 0 && (
          <div className="space-y-5">
            <div className="bg-white border border-gray-200 rounded-2xl p-4 shadow-sm">
              <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide mb-2.5">
                Try something like
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex}
                    onClick={() => runAgent(ex)}
                    className="text-left text-[12.5px] text-gray-600 bg-gray-50 hover:bg-blue-50 hover:text-[#2563EB] border border-gray-100 hover:border-blue-200 rounded-xl px-3.5 py-3 leading-snug transition-colors"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>

            {agentRuns.length > 0 && (
              <div>
                <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide mb-2">
                  Previous runs
                </p>
                <div className="space-y-2">
                  {agentRuns.slice(0, 6).map((r: AgentRunSummary) => (
                    <div
                      key={r.id}
                      className="bg-white border border-gray-200 rounded-xl px-4 py-3 shadow-sm flex items-center gap-3"
                    >
                      <span
                        className={cn(
                          "w-2 h-2 rounded-full shrink-0",
                          r.status === "done" ? "bg-green-500" : r.status === "error" ? "bg-red-400" : "bg-amber-400"
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold text-gray-700 truncate">{r.goal}</p>
                        <p className="text-[11px] text-gray-400">
                          {r.stepCount} steps · {new Date(r.createdAt).toLocaleString()}
                        </p>
                      </div>
                      {r.documentId && (
                        <button
                          onClick={() => useEpigenStore.getState().openDocument(r.documentId!)}
                          className="text-[11px] font-semibold text-[#2563EB] hover:underline flex items-center gap-1 shrink-0"
                        >
                          <FileText className="w-3.5 h-3.5" /> Report
                        </button>
                      )}
                      <button
                        onClick={() => deleteRun(r.id)}
                        className="p-1.5 text-gray-300 hover:text-red-500 rounded-md shrink-0"
                        aria-label="Delete run"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* chat */}
        <div className="space-y-5">
          {cycles.map((c, i) => (
            <AgentRunner
              key={i}
              cycle={c}
              onFinish={() => {
                /* refresh docs & project counters after a run */
                fetch("/api/documents")
                  .then((r) => r.json())
                  .then((d) => useEpigenStore.getState().setDocuments(d.documents ?? []))
                  .catch(() => {});
                useEpigenStore.getState().refreshProject();
              }}
            />
          ))}
        </div>

        {/* latest gap & hypothesis results (produced by the agent's own steps) */}
        {(gapReport || hypothesisReport) && (
          <div className="mt-5 space-y-3">
            {gapReport && (
              <div className="bg-white border border-red-100 rounded-2xl p-4 shadow-sm">
                <div className="flex items-center gap-2 mb-2">
                  <Target className="w-4 h-4 text-red-500" />
                  <h3 className="text-[13px] font-bold text-gray-800">
                    Research gaps — {gapReport.findings.length} findings · {gapReport.sourcesScreened} sources screened
                  </h3>
                </div>
                <p className="text-[12px] text-gray-600 leading-relaxed mb-2.5">{gapReport.landscapeSummary}</p>
                <div className="space-y-2">
                  {gapReport.findings.slice(0, 5).map((f, k) => (
                    <div key={k} className="border border-gray-100 rounded-xl px-3 py-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-bold text-gray-700">{f.gapType}</span>
                        <span
                          className={cn(
                            "text-[10px] font-bold px-2 py-0.5 rounded-full",
                            f.tier === "established" || f.tier === "previously-reported"
                              ? "bg-emerald-50 text-emerald-700"
                              : f.tier === "preliminary"
                                ? "bg-amber-50 text-amber-700"
                                : "bg-gray-100 text-gray-500"
                          )}
                        >
                          {f.tier}
                        </span>
                      </div>
                      <p className="text-[12px] text-gray-600 leading-relaxed mt-1">{f.description}</p>
                      {f.potentialNovelty && (
                        <p className="text-[11px] text-gray-500 mt-1"><b>Novelty:</b> {f.potentialNovelty}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {hypothesisReport && (
              <div className="bg-white border border-pink-100 rounded-2xl p-4 shadow-sm">
                <div className="flex items-center gap-2 mb-2">
                  <FlaskConical className="w-4 h-4 text-pink-500" />
                  <h3 className="text-[13px] font-bold text-gray-800">
                    Hypotheses — {hypothesisReport.hypotheses.length} generated
                  </h3>
                </div>
                <div className="space-y-2">
                  {hypothesisReport.hypotheses.map((h, k) => (
                    <div key={k} className="border border-gray-100 rounded-xl px-3 py-2">
                      <p className="text-[12.5px] font-semibold text-gray-700">
                        H{k + 1}. {h.statement}
                      </p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <span
                          className={cn(
                            "text-[10px] font-bold px-2 py-0.5 rounded-full",
                            h.confidence === "high"
                              ? "bg-emerald-50 text-emerald-700"
                              : h.confidence === "moderate"
                                ? "bg-blue-50 text-blue-700"
                                : "bg-gray-100 text-gray-500"
                          )}
                        >
                          {h.confidence} confidence
                        </span>
                        {h.confounders?.length ? (
                          <span className="text-[10.5px] text-gray-400">{h.confounders.length} confounders flagged</span>
                        ) : null}
                      </div>
                      {h.validationStrategy && (
                        <p className="text-[11.5px] text-gray-500 mt-1"><b>Validation:</b> {h.validationStrategy}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
        <div ref={bottomRef} />

        {/* input */}
        <div className="sticky bottom-0 mt-6 pb-1 pt-4 bg-gradient-to-t from-[#F9FAFB] via-[#F9FAFB] to-transparent">
          <div className="bg-white border border-gray-200 rounded-2xl shadow-lg p-2.5">
            <div className="flex items-center gap-2 mb-2 px-0.5">
              <button
                type="button"
                onClick={() => setFullAgent((v) => !v)}
                aria-label="Toggle Full Agent mode"
                className={cn(
                  "flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full border transition-colors",
                  fullAgent
                    ? "bg-violet-50 border-violet-300 text-violet-700"
                    : "bg-gray-50 border-gray-200 text-gray-400"
                )}
              >
                <Maximize2 className="w-3 h-3" />
                {fullAgent ? "Full Agent" : "Quick chat"}
                <span
                  className={cn(
                    "w-6 h-3 rounded-full relative transition-colors",
                    fullAgent ? "bg-violet-500" : "bg-gray-300"
                  )}
                >
                  <span
                    className={cn(
                      "absolute top-0.5 w-2 h-2 rounded-full bg-white transition-all",
                      fullAgent ? "left-3.5" : "left-0.5"
                    )}
                  />
                </span>
              </button>
              <span className="text-[10.5px] text-gray-400 truncate">
                {fullAgent
                  ? "opens each workspace tab as it works and loads every value into the final report"
                  : "answers right here like ChatGPT — grounded in real research papers"}
              </span>
            </div>
            {/* attached dataset chip */}
            {agentDataset && (
              <div className="flex items-center gap-2 mb-2 bg-emerald-50 border border-emerald-200 rounded-xl px-2.5 py-1.5">
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11.5px] font-semibold text-emerald-800 truncate">{agentDataset.name}</p>
                  <p className="text-[10px] text-emerald-600 truncate">
                    {agentDataset.rowCount} rows × {agentDataset.columnCount} columns
                    {agentDataset.sheetName ? ` · sheet: ${agentDataset.sheetName}` : ""}
                  </p>
                </div>
                <span className="text-[9.5px] font-bold text-emerald-700 bg-emerald-100 rounded-full px-1.5 py-0.5 shrink-0">
                  will be {fullAgent ? "profiled & analyzed" : "included in the answer"}
                </span>
                <button
                  type="button"
                  aria-label="Remove attached file"
                  onClick={() => setAgentDataset(null)}
                  className="text-emerald-500 hover:text-emerald-700 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {parsingFile && (
              <div className="flex items-center gap-2 mb-2 text-[11.5px] text-gray-500 px-0.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading the file…
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.xlsx,.xls,.tsv"
              className="hidden"
              onChange={(e) => void onAttachFile(e.target.files?.[0])}
            />
            <div className="flex items-end gap-2">
              <button
                type="button"
                aria-label="Attach CSV or XLSX file"
                onClick={() => fileRef.current?.click()}
                disabled={busy || parsingFile}
                className="text-gray-400 hover:text-[#2563EB] disabled:opacity-40 rounded-xl p-2 transition-colors shrink-0"
                title="Attach a CSV or XLSX file"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#2563EB] to-violet-500 flex items-center justify-center shrink-0 mb-0.5">
                <Bot className="w-4 h-4 text-white" />
              </span>
              <textarea
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    runAgent(goal);
                  }
                }}
                rows={2}
                placeholder={
                  fullAgent
                    ? "What should I research? One goal — I'll plan and do the rest…"
                    : "Ask me anything — I'll answer with real research papers…"
                }
                className="flex-1 resize-none border-0 focus:outline-none text-[13.5px] text-gray-800 placeholder:text-gray-400 py-1.5"
                aria-label="Research goal"
              />
              <button
                onClick={() => runAgent(goal)}
                disabled={busy || !goal.trim()}
                data-tour="agent-goal"
                aria-label={fullAgent ? "Run agent" : "Ask"}
                className="bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 text-white rounded-xl px-4 py-2.5 text-[13px] font-bold flex items-center gap-1.5 transition-colors shrink-0"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                {busy ? "Working…" : fullAgent ? "Run" : "Ask"}
              </button>
            </div>
          </div>
          <p className="text-[10.5px] text-gray-400 text-center mt-2 flex items-center justify-center gap-1 flex-wrap">
            <Sparkles className="w-3 h-3" />
            Gap detection · hypothesis generation · statistics & ML — the agent picks the right tool for the goal
            <span className="text-gray-300">·</span>
            <Table2 className="w-3 h-3" />
            attach a CSV/XLSX and ask about your own data
          </p>
        </div>
      </div>
    </div>
  );
}
