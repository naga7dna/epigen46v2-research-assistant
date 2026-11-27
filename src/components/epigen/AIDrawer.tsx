"use client";

import { useState } from "react";
import {
  ArrowDownUp,
  ArrowUpRight,
  Brain,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { useEpigenStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { AITrace } from "@/lib/types";

function fmtTime(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function fmtTokens(n?: number): string {
  if (n === undefined) return "—";
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function ProviderChip({ t }: { t: AITrace }) {
  const groq = t.provider === "groq";
  return (
    <span
      className={cn(
        "text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wide flex items-center gap-1",
        groq ? "bg-orange-100 text-orange-700" : "bg-violet-100 text-violet-700"
      )}
    >
      <Cpu className="w-2.5 h-2.5" />
      {groq ? "GROQ" : "GLM"}
    </span>
  );
}

function TraceItem({ t }: { t: AITrace }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border border-gray-200 rounded-xl bg-white overflow-hidden">
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-2 px-3 py-2.5 hover:bg-gray-50 transition-colors text-left"
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-gray-400 shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-gray-400 shrink-0" />
        )}
        <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-blue-500 to-violet-500 flex items-center justify-center shrink-0">
          <Brain className="w-3.5 h-3.5 text-white" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[13px] font-semibold text-gray-800">{t.action}</span>
            <ProviderChip t={t} />
            {t.autoSwitched && (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase bg-amber-100 text-amber-700 flex items-center gap-0.5">
                <Zap className="w-2.5 h-2.5" /> auto-switch
              </span>
            )}
          </div>
          {t.detail && (
            <p className="text-[11px] text-gray-400 truncate mt-0.5">“{t.detail}”</p>
          )}
        </div>
        <div className="text-right shrink-0 leading-tight">
          <div className="text-[10px] text-gray-400 flex items-center gap-1 justify-end">
            <Clock className="w-2.5 h-2.5" />
            {fmtTime(t.at)}
          </div>
          <div className="text-[10px] font-semibold text-gray-500">
            {t.durationMs ? `${(t.durationMs / 1000).toFixed(1)}s · ` : ""}
            ↑{fmtTokens(t.tokensIn)} ↓{fmtTokens(t.tokensOut)}
          </div>
        </div>
      </button>

      {open && (
        <div className="border-t border-gray-100 bg-gray-50/70 px-3.5 py-3">
          {/* model */}
          <div className="flex items-center gap-2 mb-2 flex-wrap">
            <span className="text-[10px] font-mono text-gray-500 bg-white border border-gray-200 px-1.5 py-0.5 rounded">
              {t.model}
            </span>
          </div>
          {/* thinking */}
          <div className="flex items-start gap-2">
            <Brain className="w-3.5 h-3.5 text-violet-500 mt-0.5 shrink-0" />
            <div>
              <div className="text-[10px] font-bold text-violet-600 uppercase tracking-wide mb-1">
                Thinking
              </div>
              <p className="text-[12px] text-gray-600 leading-relaxed whitespace-pre-wrap">
                {t.thinking ?? "…"}
              </p>
            </div>
          </div>
          {t.steps && t.steps.length > 0 && (
            <div className="mt-3">
              <div className="text-[10px] font-bold text-gray-500 uppercase tracking-wide mb-1.5">
                Workflow steps
              </div>
              <ol className="space-y-1">
                {t.steps.map((s, i) => (
                  <li key={i} className="text-[12px] text-gray-600 flex items-start gap-1.5">
                    <span className="w-4 h-4 rounded-full bg-blue-100 text-blue-700 text-[9px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      {i + 1}
                    </span>
                    {s}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function AIDrawer() {
  const traces = useEpigenStore((s) => s.aiTraces);
  const open = useEpigenStore((s) => s.aiTraceOpen);
  const setOpen = useEpigenStore((s) => s.setAiTraceOpen);
  const clear = useEpigenStore((s) => s.clearAITraces);

  const totalTokens = traces.reduce((sum, t) => sum + (t.tokensOut ?? 0), 0);

  return (
    <>
      {/* floating small button — "see all AI thinking" */}
      {!open && (
        <button
          onClick={() => setOpen(true)}
          title="AI thinking — see every AI call, model and reasoning"
          aria-label="Open AI thinking panel"
          className="fixed bottom-5 right-5 z-40 flex items-center gap-2 bg-white/95 backdrop-blur border border-gray-200 shadow-lg hover:shadow-xl rounded-full pl-3 pr-4 py-2.5 transition-all group"
        >
          <span className="relative">
            <span className="w-7 h-7 rounded-full bg-gradient-to-br from-blue-500 via-violet-500 to-fuchsia-500 flex items-center justify-center">
              <Brain className="w-4 h-4 text-white" />
            </span>
            {traces.length > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#F59E0B] text-white text-[9px] font-bold flex items-center justify-center">
                {traces.length}
              </span>
            )}
          </span>
          <span className="text-[12px] font-semibold text-gray-700 group-hover:text-gray-900">
            AI thinking
          </span>
        </button>
      )}

      {/* drawer */}
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-label="AI thinking panel">
          <div
            className="absolute inset-0 bg-black/20 backdrop-blur-[1px]"
            onClick={() => setOpen(false)}
          />
          <div className="relative w-full max-w-md bg-white shadow-2xl flex flex-col h-full epi-fade-up">
            {/* header */}
            <div className="flex items-center gap-2.5 px-4 py-3.5 border-b border-gray-200 bg-gradient-to-r from-blue-50 via-violet-50 to-fuchsia-50">
              <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-500 via-violet-500 to-fuchsia-500 flex items-center justify-center shadow-sm">
                <Brain className="w-4 h-4 text-white" />
              </span>
              <div className="flex-1 min-w-0">
                <h2 className="text-sm font-bold text-gray-800">AI thinking</h2>
                <p className="text-[11px] text-gray-500">
                  {traces.length} call{traces.length === 1 ? "" : "s"} this session ·{" "}
                  {fmtTokens(totalTokens)} tokens out
                </p>
              </div>
              {traces.length > 0 && (
                <button
                  onClick={clear}
                  className="p-2 text-gray-400 hover:text-red-500 hover:bg-white rounded-lg transition-colors"
                  title="Clear activity"
                  aria-label="Clear activity"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                onClick={() => setOpen(false)}
                className="p-2 text-gray-400 hover:text-gray-700 hover:bg-white rounded-lg transition-colors"
                title="Close"
                aria-label="Close AI thinking panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* list */}
            <div className="flex-1 overflow-y-auto epi-scroll p-3 space-y-2">
              {traces.length === 0 ? (
                <div className="py-16 text-center px-6">
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-100 to-violet-100 flex items-center justify-center mx-auto mb-3">
                    <Sparkles className="w-7 h-7 text-violet-400" />
                  </div>
                  <p className="text-sm font-semibold text-gray-600">No AI activity yet</p>
                  <p className="text-xs text-gray-400 mt-1.5 max-w-[260px] mx-auto leading-relaxed">
                    Every AI call in the app — searches, comparisons, drafting, the research
                    agent — appears here with its model, tokens and reasoning.
                  </p>
                </div>
              ) : (
                traces.map((t) => <TraceItem key={t.id} t={t} />)
              )}
            </div>

            {/* footer legend */}
            {traces.length > 0 && (
              <div className="border-t border-gray-200 px-4 py-2.5 flex items-center gap-3 text-[10px] text-gray-400">
                <span className="flex items-center gap-1">
                  <Cpu className="w-3 h-3 text-orange-500" /> Groq (your keys, in-browser)
                </span>
                <span className="flex items-center gap-1">
                  <Cpu className="w-3 h-3 text-violet-500" /> GLM fallback
                </span>
                <span className="ml-auto flex items-center gap-1">
                  <ArrowDownUp className="w-3 h-3" /> tokens in / out
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
